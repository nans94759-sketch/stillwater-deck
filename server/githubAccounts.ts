import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveProjectRoot } from './store.js';
import type {
  GithubAccountMeta,
  GithubAccountSource,
  GithubAccountSummary,
  GithubAccountsSnapshot,
  GithubGlobalGitStatus,
  GithubRepoItem,
  GithubRepoLocalMatch,
  UnlinkedLocalGithubRepo,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = resolveProjectRoot();
const WORKSPACE_PARENT = path.resolve(PROJECT_ROOT, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const CACHE_PATH = path.join(DATA_DIR, 'github-accounts-cache.json');
const CACHE_TTL_MS = 5 * 60 * 1000;

function getReadonlyProtectedPrefixes(): string[] {
  const raw = process.env.STILLWATER_READONLY_REPOS?.trim() || '';
  if (!raw) return [];
  return raw
    .split(/[:\n]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => path.resolve(p));
}

const SKIP_SCAN_DIRS = new Set([
  'node_modules',
  '.venv',
  'venv',
  'dist',
  'dist-server',
  'build',
  '.next',
  '.nuxt',
  '.cache',
  'target',
  'Pods',
  'DerivedData',
]);

const VALID_GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

interface GhStatusHostEntry {
  state?: string;
  active?: boolean;
  host?: string;
  login?: string;
  tokenSource?: string;
  scopes?: string;
  gitProtocol?: string;
}

interface RawGithubUser {
  id: number;
  login: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string;
  html_url?: string;
}

interface RawGithubRepo {
  id: number;
  name: string;
  full_name: string;
  description?: string | null;
  html_url: string;
  clone_url?: string;
  private?: boolean;
  archived?: boolean;
  fork?: boolean;
  default_branch?: string;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  size?: number;
  pushed_at?: string | null;
  updated_at?: string | null;
  owner?: {
    login?: string;
    type?: string;
  };
  permissions?: {
    admin?: boolean;
    maintain?: boolean;
    push?: boolean;
    triage?: boolean;
    pull?: boolean;
  };
}

interface LocalGitScanEntry {
  ownerLogin: string;
  repoName: string;
  fullName: string;
  match: GithubRepoLocalMatch;
}

interface CachedState {
  expiresAt: number;
  snapshot: GithubAccountsSnapshot;
}

let memoryCache: CachedState | null = null;
let cachedProxyUrl: { expiresAt: number; url: string | null } | null = null;

export function isValidGithubLogin(login: string): boolean {
  return VALID_GITHUB_LOGIN_RE.test(login.trim());
}

export function isReadonlyProtectedRepoPath(
  targetPath: string,
  customPrefixes?: string[]
): boolean {
  const resolved = path.resolve(targetPath);
  const prefixes =
    customPrefixes && customPrefixes.length > 0
      ? customPrefixes.map((p) => path.resolve(p))
      : getReadonlyProtectedPrefixes();
  return prefixes.some(
    (prefix) => resolved === prefix || resolved.startsWith(`${prefix}${path.sep}`)
  );
}

/**
 * Parses a git remote URL pointing to github.com and strips any embedded credentials.
 * Never returns raw credential substrings.
 */
export function parseGithubRemoteUrl(rawUrl: string): {
  owner: string;
  repo: string;
  fullName: string;
  hasEmbeddedCredential: boolean;
} | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  // HTTPS / HTTP: https://[user[:pass]@]github.com/owner/repo[.git]
  const httpsMatch = trimmed.match(
    /^https?:\/\/(?:([^/@\s]+)@)?github\.com\/([^/\s]+)\/([^/\s?#]+?)(?:\.git)?\/?$/i
  );
  if (httpsMatch) {
    const authPart = httpsMatch[1] || '';
    const owner = httpsMatch[2];
    const repo = httpsMatch[3];
    if (!owner || !repo) return null;
    return {
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      hasEmbeddedCredential: Boolean(authPart),
    };
  }

  // SSH SCP-like: git@github.com:owner/repo[.git]
  const scpMatch = trimmed.match(/^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (scpMatch) {
    const owner = scpMatch[1];
    const repo = scpMatch[2];
    return {
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      hasEmbeddedCredential: false,
    };
  }

  // SSH URL: ssh://git@github.com[:port]/owner/repo[.git]
  const sshUrlMatch = trimmed.match(
    /^ssh:\/\/(?:[^/@\s]+@)?(?:ssh\.)?github\.com(?::\d+)?\/([^/\s]+)\/([^/\s?#]+?)(?:\.git)?\/?$/i
  );
  if (sshUrlMatch) {
    const owner = sshUrlMatch[1];
    const repo = sshUrlMatch[2];
    return {
      owner,
      repo,
      fullName: `${owner}/${repo}`,
      hasEmbeddedCredential: false,
    };
  }

  return null;
}

/**
 * Parses stdout of `git config --get-all` preserving intentional empty reset lines
 * while stripping only the single trailing newline emitted by git.
 */
export function parseGitConfigGetAllLines(stdout: string): string[] {
  if (!stdout) return [];
  return stdout.replace(/\r?\n$/, '').split(/\r?\n/);
}

/**
 * Evaluates Git's credential helper precedence rules (an empty helper value clears
 * all previously inherited helpers) to identify which helper handles github.com HTTPS.
 */
export function resolveCredentialHelperMode(
  globalHelpers: string[],
  githubSpecificHelpers: string[]
): { mode: 'gh' | 'osxkeychain' | 'other'; effectiveHelpers: string[] } {
  const combined = [...globalHelpers, ...githubSpecificHelpers];
  const effective: string[] = [];
  for (const raw of combined) {
    const h = raw.trim();
    if (!h) {
      effective.length = 0;
    } else {
      effective.push(h);
    }
  }
  const activeHelper = effective[effective.length - 1] || '';
  if (/gh\s+auth\s+git-credential/i.test(activeHelper)) {
    return { mode: 'gh', effectiveHelpers: effective };
  }
  if (/osxkeychain/i.test(activeHelper)) {
    return { mode: 'osxkeychain', effectiveHelpers: effective };
  }
  return { mode: 'other', effectiveHelpers: effective };
}

export function resolveGhBinaryPath(): string | null {
  const candidates = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh'];
  for (const p of candidates) {
    if (fsSync.existsSync(p)) return p;
  }
  return null;
}

function buildCliEnv(): NodeJS.ProcessEnv {
  const extraPaths = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];
  const currentPath = process.env.PATH || '';
  const merged = Array.from(new Set([...extraPaths, ...currentPath.split(':').filter(Boolean)])).join(
    ':'
  );
  return {
    ...process.env,
    PATH: merged,
    GH_PROMPT_DISABLED: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
}

async function execSpawnWithInput(
  bin: string,
  args: string[],
  stdinText: string,
  timeoutMs = 15000
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env: buildCliEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        reject(new Error(`执行 ${path.basename(bin)} 超时`));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, code: code ?? 1 });
      }
    });

    child.stdin.write(stdinText);
    child.stdin.end();
  });
}

async function detectMacSystemProxyUrl(): Promise<string | null> {
  const now = Date.now();
  if (cachedProxyUrl && cachedProxyUrl.expiresAt > now) {
    return cachedProxyUrl.url;
  }
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy;
  if (envProxy?.trim()) {
    cachedProxyUrl = { expiresAt: now + 60_000, url: envProxy.trim() };
    return cachedProxyUrl.url;
  }
  try {
    const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--proxy'], { timeout: 3000 });
    const httpsEnable = /HTTPSEnable\s*:\s*1/.test(stdout);
    const httpsHost = stdout.match(/HTTPSProxy\s*:\s*(\S+)/)?.[1];
    const httpsPort = stdout.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
    if (httpsEnable && httpsHost && httpsPort) {
      const url = `http://${httpsHost}:${httpsPort}`;
      cachedProxyUrl = { expiresAt: now + 60_000, url };
      return url;
    }
    const httpEnable = /HTTPEnable\s*:\s*1/.test(stdout);
    const httpHost = stdout.match(/HTTPProxy\s*:\s*(\S+)/)?.[1];
    const httpPort = stdout.match(/HTTPPort\s*:\s*(\d+)/)?.[1];
    if (httpEnable && httpHost && httpPort) {
      const url = `http://${httpHost}:${httpPort}`;
      cachedProxyUrl = { expiresAt: now + 60_000, url };
      return url;
    }
  } catch {
    // ignore
  }
  cachedProxyUrl = { expiresAt: now + 60_000, url: null };
  return null;
}

async function githubApiGet<T>(
  apiPath: string,
  token: string,
  timeoutMs = 10000
): Promise<{ status: number; data: T | null; scopes: string[]; error?: string }> {
  const url = `https://api.github.com${apiPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'StillwaterDeck/1.0',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    const scopesHeader = res.headers.get('x-oauth-scopes') || '';
    const scopes = scopesHeader
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const text = await res.text();
    if (!res.ok) {
      let msg = `GitHub API 返回 HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { message?: string };
        if (parsed.message) msg = `${parsed.message} (HTTP ${res.status})`;
      } catch {
        // ignore
      }
      return { status: res.status, data: null, scopes, error: msg };
    }
    return {
      status: res.status,
      data: text ? (JSON.parse(text) as T) : null,
      scopes,
    };
  } catch (directErr) {
    // Fallback to curl via macOS system proxy if direct fetch fails.
    // Pass Authorization header via stdin (--config -) so the token never appears in process args.
    const proxyUrl = await detectMacSystemProxyUrl();
    if (!proxyUrl) {
      return {
        status: 0,
        data: null,
        scopes: [],
        error: directErr instanceof Error ? directErr.message : 'GitHub API 网络请求失败',
      };
    }
    try {
      const curlConfig = [
        `url = "${url}"`,
        `proxy = "${proxyUrl}"`,
        `header = "Authorization: token ${token.replace(/"/g, '')}"`,
        `header = "Accept: application/vnd.github+json"`,
        `header = "User-Agent: StillwaterDeck/1.0"`,
        `header = "X-GitHub-Api-Version: 2022-11-28"`,
        `max-time = ${Math.ceil(timeoutMs / 1000)}`,
        `silent`,
        `show-error`,
        `include`,
      ].join('\n');
      const res = await execSpawnWithInput('/usr/bin/curl', ['--config', '-'], curlConfig, timeoutMs + 2000);
      if (res.code !== 0) {
        return {
          status: 0,
          data: null,
          scopes: [],
          error: res.stderr.trim() || '经代理请求 GitHub API 失败',
        };
      }
      // Split last HTTP header block from response body (handles proxy CONNECT 200 header)
      const splitIdx = res.stdout.lastIndexOf('\r\n\r\n');
      const altIdx = splitIdx >= 0 ? splitIdx : res.stdout.lastIndexOf('\n\n');
      const rawHeaders = altIdx >= 0 ? res.stdout.slice(0, altIdx) : '';
      const body = altIdx >= 0 ? res.stdout.slice(altIdx + (splitIdx >= 0 ? 4 : 2)) : res.stdout;
      const statusMatches = [...rawHeaders.matchAll(/HTTP\/[\d.]+\s+(\d{3})/g)];
      const status = statusMatches.length
        ? Number(statusMatches[statusMatches.length - 1][1])
        : 0;
      const scopeMatch = rawHeaders.match(/^x-oauth-scopes:\s*(.+)$/im);
      const scopes = scopeMatch
        ? scopeMatch[1]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      if (status < 200 || status >= 300) {
        let msg = `GitHub API 返回 HTTP ${status}`;
        try {
          const parsed = JSON.parse(body) as { message?: string };
          if (parsed.message) msg = `${parsed.message} (HTTP ${status})`;
        } catch {
          // ignore
        }
        return { status, data: null, scopes, error: msg };
      }
      return {
        status,
        data: body.trim() ? (JSON.parse(body) as T) : null,
        scopes,
      };
    } catch (proxyErr) {
      return {
        status: 0,
        data: null,
        scopes: [],
        error: proxyErr instanceof Error ? proxyErr.message : 'GitHub API 请求失败',
      };
    }
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAllReposForToken(
  token: string
): Promise<{ repos: RawGithubRepo[]; error?: string }> {
  const all: RawGithubRepo[] = [];
  const maxPages = 5;
  for (let page = 1; page <= maxPages; page++) {
    const res = await githubApiGet<RawGithubRepo[]>(
      `/user/repos?per_page=100&sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member&page=${page}`,
      token
    );
    if (res.error || !Array.isArray(res.data)) {
      if (page === 1) {
        return { repos: [], error: res.error || '无法读取仓库列表' };
      }
      break;
    }
    all.push(...res.data);
    if (res.data.length < 100) break;
  }
  return { repos: all };
}

async function readGhHosts(): Promise<{
  ghInstalled: boolean;
  ghVersion: string;
  entries: GhStatusHostEntry[];
}> {
  const ghBin = resolveGhBinaryPath();
  if (!ghBin) {
    return { ghInstalled: false, ghVersion: '', entries: [] };
  }
  let ghVersion = '';
  try {
    const { stdout } = await execFileAsync(ghBin, ['--version'], {
      env: buildCliEnv(),
      timeout: 4000,
    });
    ghVersion = stdout.split(/\r?\n/)[0]?.replace(/^gh version\s+/i, '').trim() || '';
  } catch {
    // ignore
  }

  try {
    const { stdout } = await execFileAsync(ghBin, ['auth', 'status', '--json', 'hosts'], {
      env: buildCliEnv(),
      timeout: 8000,
    });
    const parsed = JSON.parse(stdout) as { hosts?: Record<string, GhStatusHostEntry[]> };
    const entries = Array.isArray(parsed.hosts?.['github.com'])
      ? parsed.hosts['github.com']
      : [];
    return { ghInstalled: true, ghVersion, entries };
  } catch (err) {
    // gh auth status exits 1 if not logged in, still may print JSON to stdout
    const stdout = (err as { stdout?: string })?.stdout || '';
    try {
      const parsed = JSON.parse(stdout) as { hosts?: Record<string, GhStatusHostEntry[]> };
      const entries = Array.isArray(parsed.hosts?.['github.com'])
        ? parsed.hosts['github.com']
        : [];
      return { ghInstalled: true, ghVersion, entries };
    } catch {
      return { ghInstalled: true, ghVersion, entries: [] };
    }
  }
}

async function readGhTokenForUser(login: string): Promise<string | null> {
  const ghBin = resolveGhBinaryPath();
  if (!ghBin || !isValidGithubLogin(login)) return null;
  try {
    const { stdout } = await execFileAsync(
      ghBin,
      ['auth', 'token', '--hostname', 'github.com', '--user', login],
      { env: buildCliEnv(), timeout: 5000 }
    );
    const token = stdout.trim();
    return token || null;
  } catch {
    return null;
  }
}

async function readOsxKeychainGithubToken(): Promise<{ username: string; token: string } | null> {
  try {
    const res = await execSpawnWithInput(
      '/usr/bin/git',
      ['credential-osxkeychain', 'get'],
      'protocol=https\nhost=github.com\n\n',
      5000
    );
    if (res.code !== 0) return null;
    const map: Record<string, string> = {};
    for (const line of res.stdout.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
    if (!map.password) return null;
    return {
      username: map.username || '',
      token: map.password,
    };
  } catch {
    return null;
  }
}

async function readGitGlobalConfig(): Promise<{
  userName: string;
  userEmail: string;
  globalHelpers: string[];
  githubHelpers: string[];
}> {
  const env = buildCliEnv();
  const safeGit = async (args: string[]): Promise<string> => {
    try {
      const { stdout } = await execFileAsync('/usr/bin/git', args, { env, timeout: 4000 });
      return stdout;
    } catch {
      return '';
    }
  };
  const [userNameRaw, userEmailRaw, globalHelpersRaw, githubHelpersRaw] = await Promise.all([
    safeGit(['config', '--global', '--get', 'user.name']),
    safeGit(['config', '--global', '--get', 'user.email']),
    safeGit(['config', '--get-all', 'credential.helper']),
    safeGit(['config', '--get-all', 'credential.https://github.com.helper']),
  ]);
  return {
    userName: userNameRaw.trim(),
    userEmail: userEmailRaw.trim(),
    globalHelpers: parseGitConfigGetAllLines(globalHelpersRaw),
    githubHelpers: parseGitConfigGetAllLines(githubHelpersRaw),
  };
}

async function scanLocalGithubRepos(workspaceRoots: string[]): Promise<LocalGitScanEntry[]> {
  const gitDirs = new Set<string>();
  const uniqueRoots = Array.from(
    new Set(workspaceRoots.map((r) => path.resolve(r)).filter((r) => fsSync.existsSync(r)))
  );

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 2) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const hasGit = entries.some((e) => e.name === '.git');
    if (hasGit) {
      gitDirs.add(dir);
    }
    if (depth >= 2) return;
    await Promise.all(
      entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_SCAN_DIRS.has(e.name))
        .map((e) => walk(path.join(dir, e.name), depth + 1))
    );
  }

  await Promise.all(uniqueRoots.map((root) => walk(root, 0)));

  const env = buildCliEnv();
  const results: LocalGitScanEntry[] = [];
  const dirs = Array.from(gitDirs);
  const concurrency = 8;

  for (let i = 0; i < dirs.length; i += concurrency) {
    const batch = dirs.slice(i, i + concurrency);
    const batchOut = await Promise.all(
      batch.map(async (repoDir): Promise<LocalGitScanEntry[]> => {
        const safeGit = async (args: string[]): Promise<string> => {
          try {
            const { stdout } = await execFileAsync('/usr/bin/git', ['-C', repoDir, ...args], {
              env,
              timeout: 4000,
              maxBuffer: 2 * 1024 * 1024,
            });
            return stdout;
          } catch {
            return '';
          }
        };

        const remotesOut = await safeGit(['remote', '-v']);
        if (!remotesOut.trim()) return [];

        const repoMap = new Map<
          string,
          { owner: string; repo: string; fullName: string; hasEmbeddedCredential: boolean }
        >();
        for (const line of remotesOut.split(/\r?\n/)) {
          const parts = line.trim().split(/\s+/);
          if (parts.length < 2) continue;
          const parsed = parseGithubRemoteUrl(parts[1]);
          if (!parsed) continue;
          const key = parsed.fullName.toLowerCase();
          const prev = repoMap.get(key);
          if (!prev) {
            repoMap.set(key, parsed);
          } else if (parsed.hasEmbeddedCredential) {
            prev.hasEmbeddedCredential = true;
          }
        }
        if (repoMap.size === 0) return [];

        const [branchRaw, statusRaw, logRaw, localNameRaw, localEmailRaw] = await Promise.all([
          safeGit(['rev-parse', '--abbrev-ref', 'HEAD']),
          safeGit(['status', '--porcelain']),
          safeGit(['log', '-1', '--format=%cI\x1f%s']),
          safeGit(['config', '--local', '--get', 'user.name']),
          safeGit(['config', '--local', '--get', 'user.email']),
        ]);

        const dirtyCount = statusRaw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean).length;
        const [lastCommitAt, lastCommitSubject] = logRaw.trim().split('\x1f');
        const readonlyProtected = isReadonlyProtectedRepoPath(repoDir);
        const folderName = path.basename(repoDir);

        return Array.from(repoMap.values()).map((r) => ({
          ownerLogin: r.owner,
          repoName: r.repo,
          fullName: r.fullName,
          match: {
            path: repoDir,
            folderName,
            branch: branchRaw.trim() || 'HEAD',
            dirtyCount,
            lastCommitAt: lastCommitAt || undefined,
            lastCommitSubject: lastCommitSubject || undefined,
            localGitUserName: localNameRaw.trim() || undefined,
            localGitUserEmail: localEmailRaw.trim() || undefined,
            hasEmbeddedCredential: r.hasEmbeddedCredential || undefined,
            readonlyProtected: readonlyProtected || undefined,
          },
        }));
      })
    );
    for (const items of batchOut) {
      results.push(...items);
    }
  }

  return results;
}

async function readDiskCache(): Promise<GithubAccountsSnapshot | null> {
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as GithubAccountsSnapshot;
    if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.repos) && parsed.gitStatus) {
      return parsed;
    }
  } catch {
    // ignore missing or malformed cache
  }
  return null;
}

async function writeDiskCache(snapshot: GithubAccountsSnapshot): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ ...snapshot, fromCache: true }, null, 2), 'utf-8');
    await fs.rename(tmp, CACHE_PATH);
  } catch {
    // non-fatal
  }
}

export function invalidateGithubAccountsCache(): void {
  memoryCache = null;
}

function applyAccountMeta(
  snapshot: GithubAccountsSnapshot,
  metaMap: Record<string, GithubAccountMeta>
): GithubAccountsSnapshot {
  const accounts = snapshot.accounts.map((acc) => ({
    ...acc,
    meta: metaMap[acc.login.toLowerCase()] ?? metaMap[acc.login] ?? {},
  }));
  return { ...snapshot, accounts };
}

export async function getGithubAccountsSnapshot(
  metaMap: Record<string, GithubAccountMeta>,
  options: { refresh?: boolean; workspaceRoot?: string } = {}
): Promise<GithubAccountsSnapshot> {
  const workspaceRoot = options.workspaceRoot?.trim() || WORKSPACE_PARENT;
  const now = Date.now();

  if (!options.refresh) {
    if (memoryCache && memoryCache.expiresAt > now) {
      return applyAccountMeta({ ...memoryCache.snapshot, fromCache: true }, metaMap);
    }
    const disk = await readDiskCache();
    if (disk) {
      const ageMs = now - new Date(disk.checkedAt).getTime();
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < CACHE_TTL_MS) {
        memoryCache = { expiresAt: now + (CACHE_TTL_MS - ageMs), snapshot: disk };
        return applyAccountMeta({ ...disk, fromCache: true }, metaMap);
      }
    }
  }

  const [ghInfo, gitCfg, osxCred, localScans] = await Promise.all([
    readGhHosts(),
    readGitGlobalConfig(),
    readOsxKeychainGithubToken(),
    scanLocalGithubRepos([WORKSPACE_PARENT, workspaceRoot]),
  ]);

  // Index local scans by lowercase fullName
  const localByFullName = new Map<string, GithubRepoLocalMatch[]>();
  for (const entry of localScans) {
    const key = entry.fullName.toLowerCase();
    const list = localByFullName.get(key) ?? [];
    if (!list.some((m) => m.path === entry.match.path)) {
      list.push(entry.match);
    }
    localByFullName.set(key, list);
  }

  interface CandidateAccount {
    login: string;
    token: string | null;
    sources: Set<GithubAccountSource>;
    ghActive: boolean;
    ghStateOk: boolean;
    scopes: string[];
    gitProtocol: string;
    prefetchedUser?: RawGithubUser;
    prefetchedError?: string;
  }

  const candidates = new Map<string, CandidateAccount>();
  let ghActiveLogin: string | null = null;

  // 1) Accounts from gh CLI
  for (const entry of ghInfo.entries) {
    const login = (entry.login || '').trim();
    if (!login) continue;
    const key = login.toLowerCase();
    if (entry.active) {
      ghActiveLogin = login;
    }
    const token = await readGhTokenForUser(login);
    const scopes = (entry.scopes || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    candidates.set(key, {
      login,
      token,
      sources: new Set<GithubAccountSource>(['gh']),
      ghActive: Boolean(entry.active),
      ghStateOk: entry.state === 'success',
      scopes,
      gitProtocol: entry.gitProtocol || 'https',
    });
  }

  // 2) Account from macOS osxkeychain (if present and valid)
  let osxKeychainLogin: string | null = null;
  if (osxCred?.token) {
    const userRes = await githubApiGet<RawGithubUser>('/user', osxCred.token);
    if (userRes.data?.login) {
      osxKeychainLogin = userRes.data.login;
      const key = userRes.data.login.toLowerCase();
      const existing = candidates.get(key);
      if (existing) {
        existing.sources.add('osxkeychain');
        if (!existing.token) existing.token = osxCred.token;
        if (!existing.prefetchedUser) existing.prefetchedUser = userRes.data;
        if (existing.scopes.length === 0 && userRes.scopes.length > 0) {
          existing.scopes = userRes.scopes;
        }
      } else {
        candidates.set(key, {
          login: userRes.data.login,
          token: osxCred.token,
          sources: new Set<GithubAccountSource>(['osxkeychain']),
          ghActive: false,
          ghStateOk: true,
          scopes: userRes.scopes,
          gitProtocol: 'https',
          prefetchedUser: userRes.data,
        });
      }
    }
  }

  const helperInfo = resolveCredentialHelperMode(gitCfg.globalHelpers, gitCfg.githubHelpers);
  const gitEffectiveLogin =
    helperInfo.mode === 'gh'
      ? ghActiveLogin
      : helperInfo.mode === 'osxkeychain'
        ? osxKeychainLogin
        : null;

  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const matchedFullNames = new Set<string>();
  const accounts: GithubAccountSummary[] = [];
  const allRepos: GithubRepoItem[] = [];

  await Promise.all(
    Array.from(candidates.values()).map(async (cand) => {
      let userProfile = cand.prefetchedUser ?? null;
      let scopes = [...cand.scopes];
      let authError = cand.prefetchedError;
      let rawRepos: RawGithubRepo[] = [];

      if (cand.token) {
        if (!userProfile) {
          const uRes = await githubApiGet<RawGithubUser>('/user', cand.token);
          if (uRes.data) {
            userProfile = uRes.data;
            if (uRes.scopes.length > 0) scopes = uRes.scopes;
          } else if (uRes.error) {
            authError = uRes.error;
          }
        }
        const reposRes = await fetchAllReposForToken(cand.token);
        if (reposRes.error) {
          authError = authError || reposRes.error;
        } else {
          rawRepos = reposRes.repos;
        }
      } else {
        authError = '未读取到可用凭据，请重新登录该账号';
      }

      const login = userProfile?.login || cand.login;
      const loginLower = login.toLowerCase();
      const meta = metaMap[loginLower] ?? metaMap[login] ?? {};

      let privateRepoCount = 0;
      let publicRepoCount = 0;
      let ownedRepoCount = 0;
      let collaboratorRepoCount = 0;
      let localClonedCount = 0;
      let recentActive7dCount = 0;
      let totalStars = 0;

      for (const r of rawRepos) {
        const ownerLogin = r.owner?.login || r.full_name.split('/')[0] || login;
        const isOwner = ownerLogin.toLowerCase() === loginLower;
        const relation: GithubRepoItem['relation'] = isOwner
          ? 'owner'
          : r.owner?.type === 'Organization'
            ? 'org'
            : 'collaborator';
        const key = r.full_name.toLowerCase();
        const localMatches = localByFullName.get(key) ?? [];
        if (localMatches.length > 0) {
          matchedFullNames.add(key);
          localClonedCount += 1;
        }
        if (r.private) privateRepoCount += 1;
        else publicRepoCount += 1;
        if (isOwner) ownedRepoCount += 1;
        else collaboratorRepoCount += 1;
        const pushedMs = r.pushed_at ? new Date(r.pushed_at).getTime() : 0;
        if (pushedMs >= sevenDaysAgoMs) recentActive7dCount += 1;
        totalStars += r.stargazers_count || 0;

        allRepos.push({
          id: r.id,
          accountLogin: login,
          ownerLogin,
          name: r.name,
          fullName: r.full_name,
          description: (r.description || '').trim(),
          htmlUrl: r.html_url,
          cloneUrl: r.clone_url || `https://github.com/${r.full_name}.git`,
          private: Boolean(r.private),
          archived: Boolean(r.archived),
          fork: Boolean(r.fork),
          defaultBranch: r.default_branch || 'main',
          language: r.language || '',
          stargazersCount: r.stargazers_count || 0,
          forksCount: r.forks_count || 0,
          openIssuesCount: r.open_issues_count || 0,
          sizeKb: r.size || 0,
          pushedAt: r.pushed_at || r.updated_at || '',
          updatedAt: r.updated_at || '',
          relation,
          permissions: {
            admin: Boolean(r.permissions?.admin),
            maintain: Boolean(r.permissions?.maintain),
            push: Boolean(r.permissions?.push),
            triage: Boolean(r.permissions?.triage),
            pull: Boolean(r.permissions?.pull),
          },
          localMatches,
        });
      }

      accounts.push({
        login,
        id: userProfile?.id ?? null,
        name: (userProfile?.name || '').trim(),
        email: (userProfile?.email || '').trim(),
        avatarUrl: userProfile?.avatar_url || '',
        htmlUrl: userProfile?.html_url || `https://github.com/${login}`,
        sources: Array.from(cand.sources),
        ghActive: cand.ghActive,
        gitEffective: Boolean(
          gitEffectiveLogin && gitEffectiveLogin.toLowerCase() === loginLower
        ),
        authState: authError ? 'error' : 'ok',
        authError,
        scopes,
        gitProtocol: cand.gitProtocol,
        repoCount: rawRepos.length,
        privateRepoCount,
        publicRepoCount,
        ownedRepoCount,
        collaboratorRepoCount,
        localClonedCount,
        recentActive7dCount,
        totalStars,
        meta,
      });
    })
  );

  // Sort accounts: active git effective first, then ghActive, then repoCount desc
  accounts.sort((a, b) => {
    if (a.gitEffective !== b.gitEffective) return a.gitEffective ? -1 : 1;
    if (a.ghActive !== b.ghActive) return a.ghActive ? -1 : 1;
    return b.repoCount - a.repoCount || a.login.localeCompare(b.login);
  });

  // Sort repos by pushedAt descending
  allRepos.sort((a, b) => (b.pushedAt || '').localeCompare(a.pushedAt || ''));

  // Build unlinked local repos list
  const unlinkedSeen = new Set<string>();
  const unlinkedLocalRepos: UnlinkedLocalGithubRepo[] = [];
  for (const scan of localScans) {
    const key = scan.fullName.toLowerCase();
    if (matchedFullNames.has(key)) continue;
    const dedupeKey = `${key}::${scan.match.path}`;
    if (unlinkedSeen.has(dedupeKey)) continue;
    unlinkedSeen.add(dedupeKey);
    unlinkedLocalRepos.push({
      ownerLogin: scan.ownerLogin,
      repoName: scan.repoName,
      fullName: scan.fullName,
      localPath: scan.match.path,
      folderName: scan.match.folderName,
      branch: scan.match.branch,
      dirtyCount: scan.match.dirtyCount,
      lastCommitAt: scan.match.lastCommitAt,
      hasEmbeddedCredential: scan.match.hasEmbeddedCredential,
      readonlyProtected: scan.match.readonlyProtected,
    });
  }
  unlinkedLocalRepos.sort((a, b) => (b.lastCommitAt || '').localeCompare(a.lastCommitAt || ''));

  // Detect identity / credential mismatches
  let hasIdentityWarning = false;
  let warningMessage: string | undefined;

  const effectiveAccount = accounts.find((a) => a.gitEffective);
  const osxOnlyAccounts = accounts.filter(
    (a) => a.sources.includes('osxkeychain') && !a.sources.includes('gh')
  );
  if (effectiveAccount && osxOnlyAccounts.length > 0 && gitCfg.userName) {
    const matchedOther = osxOnlyAccounts.find(
      (a) =>
        a.name &&
        a.name.toLowerCase() === gitCfg.userName.toLowerCase() &&
        a.login.toLowerCase() !== effectiveAccount.login.toLowerCase()
    );
    if (matchedOther) {
      hasIdentityWarning = true;
      warningMessage = `全局 git user.name（${gitCfg.userName}）对应账号 @${matchedOther.login}（仅存于 macOS 钥匙串），但当前 git/gh 推送实际生效的是 @${effectiveAccount.login}。点下方「切到此账号」可一键纳管并统一身份。`;
    }
  }
  if (!hasIdentityWarning && osxOnlyAccounts.length > 0) {
    hasIdentityWarning = true;
    warningMessage = `检测到 macOS 钥匙串中有未纳管进 gh CLI 的账号（${osxOnlyAccounts.map((a) => `@${a.login}`).join('、')}），点击「切到此账号」可一键纳入 gh 多账号切换。`;
  }
  if (!hasIdentityWarning && effectiveAccount) {
    const expectedName = effectiveAccount.meta.gitName?.trim();
    const expectedEmail = effectiveAccount.meta.gitEmail?.trim();
    if (
      (expectedName && gitCfg.userName && expectedName !== gitCfg.userName) ||
      (expectedEmail && gitCfg.userEmail && expectedEmail !== gitCfg.userEmail)
    ) {
      hasIdentityWarning = true;
      warningMessage = `当前全局 git 提交身份（${gitCfg.userName || '未设置'} / ${gitCfg.userEmail || '未设置'}）与 @${effectiveAccount.login} 预设身份不一致，可在切换时一键同步。`;
    }
  }

  const gitStatus: GithubGlobalGitStatus = {
    ghInstalled: ghInfo.ghInstalled,
    ghVersion: ghInfo.ghVersion,
    ghActiveLogin,
    gitEffectiveLogin,
    credentialHelperMode: helperInfo.mode,
    credentialHelpers: helperInfo.effectiveHelpers,
    gitUserName: gitCfg.userName,
    gitUserEmail: gitCfg.userEmail,
    hasIdentityWarning,
    warningMessage,
  };

  const snapshot: GithubAccountsSnapshot = {
    checkedAt: new Date().toISOString(),
    fromCache: false,
    workspaceRoot,
    gitStatus,
    accounts,
    repos: allRepos,
    unlinkedLocalRepos,
  };

  memoryCache = { expiresAt: Date.now() + CACHE_TTL_MS, snapshot };
  await writeDiskCache(snapshot);
  return snapshot;
}

/**
 * Switches the active GitHub CLI & Git HTTPS credential account to `targetLogin`.
 * If `targetLogin` currently exists only in macOS osxkeychain, securely imports it
 * into gh's keyring via stdin (never touching disk or CLI arguments) before switching.
 */
export async function switchGithubAccount(
  targetLogin: string,
  metaMap: Record<string, GithubAccountMeta>,
  options: {
    syncGitIdentity?: boolean;
    gitName?: string;
    gitEmail?: string;
    workspaceRoot?: string;
  } = {}
): Promise<{
  snapshot: GithubAccountsSnapshot;
  importedFromKeychain: boolean;
  syncedGitIdentity: boolean;
}> {
  const login = targetLogin.trim();
  if (!isValidGithubLogin(login)) {
    throw new Error('无效的 GitHub 用户名');
  }
  const ghBin = resolveGhBinaryPath();
  if (!ghBin) {
    throw new Error('本机未检测到 gh CLI，请先安装 GitHub CLI（brew install gh）');
  }

  const ghInfo = await readGhHosts();
  const inGh = ghInfo.entries.find(
    (e) => (e.login || '').toLowerCase() === login.toLowerCase()
  );
  let importedFromKeychain = false;
  let resolvedLogin = inGh?.login || login;
  let profileName = '';
  let profileEmail = '';

  if (!inGh) {
    // Check whether this account is available in macOS osxkeychain
    const osxCred = await readOsxKeychainGithubToken();
    if (!osxCred?.token) {
      throw new Error(`账号 @${login} 未在 gh CLI 或 macOS 钥匙串中登录，请先接入该账号`);
    }
    const userRes = await githubApiGet<RawGithubUser>('/user', osxCred.token);
    if (!userRes.data?.login || userRes.data.login.toLowerCase() !== login.toLowerCase()) {
      throw new Error(`macOS 钥匙串中的凭证与 @${login} 不匹配，请重新登录该账号`);
    }
    resolvedLogin = userRes.data.login;
    profileName = (userRes.data.name || '').trim();
    profileEmail = (userRes.data.email || '').trim();

    const importRes = await execSpawnWithInput(
      ghBin,
      ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--with-token'],
      `${osxCred.token}\n`,
      15000
    );
    if (importRes.code !== 0) {
      throw new Error(
        `将 @${resolvedLogin} 从 macOS 钥匙串纳管到 gh 失败：${importRes.stderr.trim() || '未知错误'}`
      );
    }
    importedFromKeychain = true;
  }

  // Switch active gh account if not already active
  if (!inGh?.active) {
    await execFileAsync(
      ghBin,
      ['auth', 'switch', '--hostname', 'github.com', '--user', resolvedLogin],
      {
        env: buildCliEnv(),
        timeout: 10000,
      }
    );
  }

  // Ensure git HTTPS credential helper points to gh so git push/pull stays aligned with gh
  await execFileAsync(ghBin, ['auth', 'setup-git', '--hostname', 'github.com'], {
    env: buildCliEnv(),
    timeout: 10000,
  });

  // Optionally synchronize global git user.name / user.email
  let syncedGitIdentity = false;
  if (options.syncGitIdentity !== false) {
    const meta = metaMap[resolvedLogin.toLowerCase()] ?? metaMap[resolvedLogin] ?? {};
    const nextName = (options.gitName ?? meta.gitName ?? profileName ?? '').trim();
    const nextEmail = (options.gitEmail ?? meta.gitEmail ?? profileEmail ?? '').trim();
    const env = buildCliEnv();
    if (nextName) {
      await execFileAsync('/usr/bin/git', ['config', '--global', 'user.name', nextName], {
        env,
        timeout: 4000,
      });
      syncedGitIdentity = true;
    }
    if (nextEmail) {
      await execFileAsync('/usr/bin/git', ['config', '--global', 'user.email', nextEmail], {
        env,
        timeout: 4000,
      });
      syncedGitIdentity = true;
    }
  }

  invalidateGithubAccountsCache();
  const snapshot = await getGithubAccountsSnapshot(metaMap, {
    refresh: true,
    workspaceRoot: options.workspaceRoot,
  });
  return { snapshot, importedFromKeychain, syncedGitIdentity };
}

/**
 * Authenticates a new GitHub account into gh CLI keyring via Personal Access Token (stdin only).
 * Never persists or echoes the token.
 */
export async function loginGithubWithToken(rawToken: string): Promise<{
  login: string;
  name: string;
  email: string;
  scopes: string[];
}> {
  const token = rawToken.trim();
  if (!token || /[\r\n]/.test(token)) {
    throw new Error('请输入有效的 GitHub Personal Access Token（单行）');
  }
  const ghBin = resolveGhBinaryPath();
  if (!ghBin) {
    throw new Error('本机未检测到 gh CLI，请先安装 GitHub CLI（brew install gh）');
  }

  // Validate token first so we give clear feedback before mutating gh keyring
  const userRes = await githubApiGet<RawGithubUser>('/user', token);
  if (userRes.error || !userRes.data?.login) {
    throw new Error(`Token 验证失败：${userRes.error || '无法识别账号身份'}`);
  }

  const loginRes = await execSpawnWithInput(
    ghBin,
    ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--with-token'],
    `${token}\n`,
    15000
  );
  if (loginRes.code !== 0) {
    throw new Error(`gh 登录失败：${loginRes.stderr.trim() || '未知错误'}`);
  }

  await execFileAsync(ghBin, ['auth', 'setup-git', '--hostname', 'github.com'], {
    env: buildCliEnv(),
    timeout: 10000,
  });

  invalidateGithubAccountsCache();
  return {
    login: userRes.data.login,
    name: (userRes.data.name || '').trim(),
    email: (userRes.data.email || '').trim(),
    scopes: userRes.scopes,
  };
}

/**
 * Opens macOS Terminal to run interactive browser-based OAuth login (`gh auth login --web`).
 */
export async function openGithubLoginTerminal(): Promise<void> {
  const ghBin = resolveGhBinaryPath() || 'gh';
  const cmd = `${ghBin} auth login --hostname github.com --git-protocol https --web`;
  const appleScript = `
tell application "Terminal"
  activate
  do script "${cmd.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"
end tell
`;
  await execFileAsync('/usr/bin/osascript', ['-e', appleScript], { timeout: 6000 });
}

/**
 * Logs an account out from gh CLI keyring (does not touch macOS osxkeychain entries).
 */
export async function logoutGithubAccount(login: string): Promise<void> {
  const trimmed = login.trim();
  if (!isValidGithubLogin(trimmed)) {
    throw new Error('无效的 GitHub 用户名');
  }
  const ghBin = resolveGhBinaryPath();
  if (!ghBin) {
    throw new Error('本机未检测到 gh CLI');
  }
  const res = await execSpawnWithInput(
    ghBin,
    ['auth', 'logout', '--hostname', 'github.com', '--user', trimmed],
    'Y\n',
    10000
  );
  if (res.code !== 0) {
    throw new Error(res.stderr.trim() || `退出 @${trimmed} 失败`);
  }
  invalidateGithubAccountsCache();
}

/**
 * Applies repo-local git user.name / user.email to an existing local clone.
 * Strictly blocks writes to readonly-protected repositories.
 */
export async function applyLocalRepoGitIdentity(
  repoPath: string,
  gitName: string,
  gitEmail: string
): Promise<{ path: string; gitName: string; gitEmail: string }> {
  const resolved = path.resolve(repoPath.trim().replace(/^~(?=\/|$)/, os.homedir()));
  if (isReadonlyProtectedRepoPath(resolved)) {
    throw new Error('该仓库处于只读保护名单内，禁止修改任何配置或源码');
  }
  if (!fsSync.existsSync(path.join(resolved, '.git'))) {
    throw new Error('目标目录不是有效的本地 Git 仓库');
  }
  const name = gitName.trim();
  const email = gitEmail.trim();
  if (!name && !email) {
    throw new Error('请至少提供 git user.name 或 user.email');
  }
  const env = buildCliEnv();
  if (name) {
    await execFileAsync('/usr/bin/git', ['-C', resolved, 'config', '--local', 'user.name', name], {
      env,
      timeout: 4000,
    });
  }
  if (email) {
    await execFileAsync('/usr/bin/git', ['-C', resolved, 'config', '--local', 'user.email', email], {
      env,
      timeout: 4000,
    });
  }
  invalidateGithubAccountsCache();
  return { path: resolved, gitName: name, gitEmail: email };
}
