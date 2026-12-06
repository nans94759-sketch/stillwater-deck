import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isStandaloneDesktopMode, resolveProjectRoot } from './store.js';
import { APP_CATEGORY_ORDER, guessAppCategory, guessAppDescription } from './appCatalog.js';
export { APP_CATEGORY_ORDER };
import type {
  AppMeta,
  BookmarkMeta,
  BrowserBookmarkSourceInfo,
  CustomBookmark,
  CustomSkillDirConfig,
  DirectoryListing,
  FileEntry,
  ScannedApp,
  ScannedBookmark,
  ScannedSkill,
  SkillMeta,
  SkillSource,
  SocialLoginApp,
  VaultApp,
  VaultCapabilities,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);
const HOME = os.homedir();

const APP_ROOTS: Array<{ dir: string; label: ScannedApp['source'] }> = [
  { dir: '/Applications', label: '/Applications' },
  { dir: path.join(HOME, 'Applications'), label: '~/Applications' },
  { dir: '/System/Applications', label: '/System/Applications' },
];

export const BUILTIN_SKILL_ROOTS: Array<{ source: SkillSource; label: string; dir: string }> = [
  { source: 'gemini', label: 'Gemini / Antigravity', dir: path.join(HOME, '.gemini', 'config', 'skills') },
  { source: 'claude', label: 'Claude Code', dir: path.join(HOME, '.claude', 'skills') },
  { source: 'codex', label: 'Codex', dir: path.join(HOME, '.codex', 'skills') },
  { source: 'agents', label: 'Agents 通用目录', dir: path.join(HOME, '.agents', 'skills') },
  { source: 'openclaw', label: 'OpenClaw (小龙虾)', dir: path.join(HOME, '.openclaw', 'skills') },
  { source: 'workbuddy', label: 'WorkBuddy', dir: path.join(HOME, '.workbuddy', 'skills') },
  { source: 'trae', label: 'Trae', dir: path.join(HOME, '.trae', 'skills') },
  { source: 'cursor', label: 'Cursor', dir: path.join(HOME, '.cursor', 'skills') },
  { source: 'aider', label: 'Aider Desk', dir: path.join(HOME, '.aider-desk', 'skills') },
];

export function resolveEffectiveSkillRoots(
  customSkillDirs?: CustomSkillDirConfig[]
): Array<{ source: SkillSource; label: string; dir: string; builtIn?: boolean }> {
  const seenDirs = new Set<string>();
  const resolved: Array<{ source: SkillSource; label: string; dir: string; builtIn?: boolean }> = [];
  for (const r of BUILTIN_SKILL_ROOTS) {
    const norm = path.resolve(r.dir);
    if (seenDirs.has(norm)) continue;
    seenDirs.add(norm);
    resolved.push({ ...r, dir: norm, builtIn: true });
  }
  for (const c of customSkillDirs ?? []) {
    if (!c || c.enabled === false || !c.dir?.trim()) continue;
    const norm = expandHomePath(c.dir);
    if (seenDirs.has(norm)) continue;
    seenDirs.add(norm);
    resolved.push({
      source: c.id || `custom_${seenDirs.size}`,
      label: c.label?.trim() || path.basename(norm),
      dir: norm,
      builtIn: false,
    });
  }
  return resolved;
}

export function detectDefaultSkillDirs(): Array<{
  id: string;
  label: string;
  dir: string;
  exists: boolean;
  builtIn: boolean;
}> {
  return BUILTIN_SKILL_ROOTS.map((r) => ({
    id: r.source,
    label: r.label,
    dir: r.dir,
    exists: fsSync.existsSync(r.dir),
    builtIn: true,
  }));
}

const APP_ICON_CACHE_DIR = path.join(resolveProjectRoot(), 'data', 'app-icons');
const JXA_EXTRACT_ICONS_SCRIPT = `
ObjC.import('AppKit');
ObjC.import('Foundation');
function run(argv) {
  const pairs = JSON.parse(argv[0]);
  const ws = $.NSWorkspace.sharedWorkspace;
  const px = 128;
  const size = $.NSMakeSize(px, px);
  let ok = 0;
  for (const item of pairs) {
    try {
      const icon = ws.iconForFile($(item.app));
      icon.setSize(size);
      const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
        null, px, px, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0
      );
      rep.setSize(size);
      $.NSGraphicsContext.saveGraphicsState;
      const ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
      $.NSGraphicsContext.setCurrentContext(ctx);
      icon.drawInRectFromRectOperationFraction(
        $.NSMakeRect(0, 0, px, px),
        $.NSZeroRect,
        $.NSCompositingOperationSourceOver,
        1.0
      );
      $.NSGraphicsContext.restoreGraphicsState;
      const png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({}));
      if (png && png.writeToFileAtomically($(item.out), true)) {
        ok++;
      }
    } catch (e) {}
  }
  return String(ok);
}
`;

const inflightIconExtractions = new Map<string, Promise<string | null>>();
let batchWarmPromise: Promise<void> | null = null;

function isAllowedAppBundlePath(rawPath: string): string | null {
  if (!rawPath || !rawPath.endsWith('.app')) return null;
  const resolved = path.resolve(rawPath);
  const allowed = APP_ROOTS.some((r) => resolved.startsWith(path.resolve(r.dir) + path.sep));
  return allowed ? resolved : null;
}

function iconCacheFileFor(appPath: string): string {
  const hash = crypto.createHash('sha1').update(appPath).digest('hex').slice(0, 16);
  return path.join(APP_ICON_CACHE_DIR, `${hash}.png`);
}

async function runJxaIconExtraction(pairs: Array<{ app: string; out: string }>): Promise<void> {
  if (pairs.length === 0) return;
  await fs.mkdir(APP_ICON_CACHE_DIR, { recursive: true });
  await execFileAsync(
    '/usr/bin/osascript',
    ['-l', 'JavaScript', '-e', JXA_EXTRACT_ICONS_SCRIPT, JSON.stringify(pairs)],
    { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 }
  );
}

export async function warmAppIcons(appPaths: string[]): Promise<void> {
  if (batchWarmPromise) return batchWarmPromise;
  batchWarmPromise = (async () => {
    try {
      await fs.mkdir(APP_ICON_CACHE_DIR, { recursive: true });
      const missing: Array<{ app: string; out: string }> = [];
      for (const raw of appPaths) {
        const resolved = isAllowedAppBundlePath(raw);
        if (!resolved) continue;
        const out = iconCacheFileFor(resolved);
        try {
          const stat = await fs.stat(out);
          if (stat.size > 100) continue;
        } catch {
          missing.push({ app: resolved, out });
        }
      }
      // Extract in chunks of 40 so JXA never times out
      for (let i = 0; i < missing.length; i += 40) {
        await runJxaIconExtraction(missing.slice(i, i + 40));
      }
    } catch {
      // non-fatal background warm-up
    } finally {
      batchWarmPromise = null;
    }
  })();
  return batchWarmPromise;
}

export async function getAppIconPngPath(rawAppPath: string): Promise<string | null> {
  const resolved = isAllowedAppBundlePath(rawAppPath);
  if (!resolved) return null;

  const out = iconCacheFileFor(resolved);
  try {
    const stat = await fs.stat(out);
    if (stat.size > 100) return out;
  } catch {
    // cache miss
  }

  const existing = inflightIconExtractions.get(resolved);
  if (existing) return existing;

  const task = (async () => {
    try {
      await fs.access(resolved);
      await runJxaIconExtraction([{ app: resolved, out }]);
      const stat = await fs.stat(out);
      return stat.size > 100 ? out : null;
    } catch {
      return null;
    } finally {
      inflightIconExtractions.delete(resolved);
    }
  })();
  inflightIconExtractions.set(resolved, task);
  return task;
}

const SCAN_CACHE_TTL_MS = 60_000;

interface TtlCacheEntry<T> {
  value: T;
  expiresAt: number;
}

let appsScanCache: TtlCacheEntry<ScannedApp[]> | null = null;
let skillsScanCache: TtlCacheEntry<ScannedSkill[]> | null = null;
let bookmarksScanCache: TtlCacheEntry<{
  bookmarks: ScannedBookmark[];
  sourcePath: string;
  sourceFound: boolean;
}> | null = null;

export function invalidateSystemScanCache(target?: 'apps' | 'skills' | 'bookmarks'): void {
  if (!target || target === 'apps') appsScanCache = null;
  if (!target || target === 'skills') skillsScanCache = null;
  if (!target || target === 'bookmarks') bookmarksScanCache = null;
}

export async function scanApps(
  appMetaMap: Record<string, AppMeta>,
  force = false
): Promise<ScannedApp[]> {
  if (!force && appsScanCache && Date.now() < appsScanCache.expiresAt) {
    return appsScanCache.value;
  }
  const results: ScannedApp[] = [];
  const seen = new Set<string>();

  for (const root of APP_ROOTS) {
    let entries;
    try {
      entries = await fs.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.name.endsWith('.app')) continue;
      const fullPath = path.join(root.dir, entry.name);
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);

      let modifiedAt = new Date().toISOString();
      try {
        const stat = await fs.stat(fullPath);
        modifiedAt = stat.mtime.toISOString();
      } catch {
        // ignore stat errors
      }

      const name = entry.name.replace(/\.app$/i, '');
      const saved = appMetaMap[fullPath];
      const meta: AppMeta = {
        pinned: saved?.pinned ?? false,
        category: saved?.category || guessAppCategory(name, root.label),
        note: saved?.note ?? '',
        lastLaunchedAt: saved?.lastLaunchedAt,
      };

      results.push({
        id: fullPath,
        name,
        path: fullPath,
        source: root.label,
        iconUrl: `/api/system/apps/icon?path=${encodeURIComponent(fullPath)}`,
        description: guessAppDescription(name, root.label),
        modifiedAt,
        meta,
      });
    }
  }

  void warmAppIcons(results.map((r) => r.path));

  const sorted = results.sort((a, b) => {
    if (a.meta.pinned !== b.meta.pinned) return a.meta.pinned ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  appsScanCache = { value: sorted, expiresAt: Date.now() + SCAN_CACHE_TTL_MS };
  return sorted;
}

function parseFrontmatter(content: string): { name?: string; description?: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const yaml = match[1];
  const lines = yaml.split(/\r?\n/);

  let name: string | undefined;
  let description: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nameMatch = line.match(/^name:\s*(.*)$/);
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^['"]|['"]$/g, '');
      continue;
    }
    const descMatch = line.match(/^description:\s*(.*)$/);
    if (descMatch) {
      const rest = descMatch[1].trim();
      if (rest === '|' || rest === '>' || rest === '|-' || rest === '>-' || rest === '') {
        const blockLines: string[] = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (/^[a-zA-Z0-9_-]+:\s*/.test(lines[j])) break;
          blockLines.push(lines[j].trim());
          i = j;
        }
        description = blockLines.filter(Boolean).join(' ');
      } else {
        description = rest.replace(/^['"]|['"]$/g, '');
      }
    }
  }

  return { name, description };
}

export async function scanSkills(
  skillMetaMap: Record<string, SkillMeta>,
  force = false,
  customSkillDirs?: CustomSkillDirConfig[]
): Promise<ScannedSkill[]> {
  if (!force && !customSkillDirs?.length && skillsScanCache && Date.now() < skillsScanCache.expiresAt) {
    return skillsScanCache.value;
  }
  const skills: ScannedSkill[] = [];
  const roots = resolveEffectiveSkillRoots(customSkillDirs);

  for (const root of roots) {
    let entries;
    try {
      entries = await fs.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const dirPath = path.join(root.dir, entry.name);
      const skillFilePath = path.join(dirPath, 'SKILL.md');

      let stat;
      try {
        stat = await fs.stat(skillFilePath);
      } catch {
        continue;
      }

      let rawContent = '';
      try {
        rawContent = await fs.readFile(skillFilePath, 'utf-8');
      } catch {
        continue;
      }

      const fm = parseFrontmatter(rawContent);
      const id = `${root.source}:${entry.name}`;
      const saved = skillMetaMap[id];

      skills.push({
        id,
        slug: entry.name,
        name: fm.name || entry.name,
        description: fm.description || '未在 SKILL.md frontmatter 中提供描述',
        source: root.source,
        dirPath,
        skillFilePath,
        modifiedAt: stat.mtime.toISOString(),
        meta: {
          starred: saved?.starred ?? false,
          tags: saved?.tags ?? [],
          note: saved?.note ?? '',
          category: saved?.category,
          summary: saved?.summary,
        },
      });
    }
  }

  const sorted = skills.sort((a, b) => {
    if (a.meta.starred !== b.meta.starred) return a.meta.starred ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  if (!customSkillDirs?.length) {
    skillsScanCache = { value: sorted, expiresAt: Date.now() + SCAN_CACHE_TTL_MS };
  }
  return sorted;
}

export async function readSkillMarkdown(
  skillId: string,
  customSkillDirs?: CustomSkillDirConfig[]
): Promise<{ skillId: string; content: string; path: string } | null> {
  const [source, ...slugParts] = skillId.split(':');
  const slug = slugParts.join(':');
  const roots = resolveEffectiveSkillRoots(customSkillDirs);
  const root = roots.find((r) => r.source === source);
  if (!root || !slug || slug.includes('..') || slug.includes('/')) {
    return null;
  }

  const skillFilePath = path.resolve(root.dir, slug, 'SKILL.md');
  if (!skillFilePath.startsWith(path.resolve(root.dir) + path.sep)) {
    return null;
  }

  try {
    const content = await fs.readFile(skillFilePath, 'utf-8');
    return { skillId, content, path: skillFilePath };
  } catch {
    return null;
  }
}

export function expandHomePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === '~') return HOME;
  if (trimmed.startsWith('~/')) return path.join(HOME, trimmed.slice(2));
  return path.resolve(trimmed);
}

export async function listDirectory(rawPath: string): Promise<DirectoryListing> {
  const currentPath = expandHomePath(rawPath || HOME);
  try {
    const stat = await fs.stat(currentPath);
    if (!stat.isDirectory()) {
      return {
        currentPath,
        parentPath: path.dirname(currentPath),
        exists: false,
        entries: [],
      };
    }

    const dirEntries = await fs.readdir(currentPath, { withFileTypes: true });
    const items: FileEntry[] = [];

    for (const entry of dirEntries) {
      if (entry.name === '.DS_Store') continue;
      const fullPath = path.join(currentPath, entry.name);
      let size = 0;
      let modifiedAt = '';
      let isDirectory = entry.isDirectory();

      try {
        const entryStat = await fs.stat(fullPath);
        size = entryStat.size;
        modifiedAt = entryStat.mtime.toISOString();
        isDirectory = entryStat.isDirectory();
      } catch {
        // symlink or permission restricted
      }

      items.push({
        name: entry.name,
        path: fullPath,
        isDirectory,
        size,
        modifiedAt,
        extension: isDirectory ? '' : path.extname(entry.name).toLowerCase(),
      });
    }

    items.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });

    const parent = path.dirname(currentPath);
    return {
      currentPath,
      parentPath: parent === currentPath ? null : parent,
      exists: true,
      entries: items,
    };
  } catch {
    return {
      currentPath,
      parentPath: path.dirname(currentPath),
      exists: false,
      entries: [],
    };
  }
}

export async function launchMacApp(appPath: string): Promise<void> {
  const resolved = expandHomePath(appPath);
  const allowed = APP_ROOTS.some((root) => resolved.startsWith(path.resolve(root.dir) + path.sep));
  if (!allowed || !resolved.endsWith('.app')) {
    throw new Error('仅允许启动系统或用户 Applications 目录下的 .app 应用');
  }
  await fs.access(resolved);
  await execFileAsync('/usr/bin/open', ['-a', resolved]);
}

export async function openLocalPath(targetPath: string, reveal = false): Promise<void> {
  const resolved = expandHomePath(targetPath);
  await fs.access(resolved);
  const args = reveal ? ['-R', resolved] : [resolved];
  await execFileAsync('/usr/bin/open', args);
}

export async function openExternalUrl(
  rawUrl: string,
  options?: { browserApp?: SocialLoginApp; browserProfile?: string }
): Promise<{ launchedWith: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('无效的链接格式');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('仅允许打开 http/https 链接');
  }

  const targetUrl = parsed.toString();
  const browserApp = options?.browserApp;
  const profile = options?.browserProfile?.trim();

  if (browserApp === 'chrome' && (await pathExists('/Applications/Google Chrome.app'))) {
    if (profile && /^[A-Za-z0-9 _.-]{1,64}$/.test(profile)) {
      await execFileAsync('/usr/bin/open', [
        '-a',
        '/Applications/Google Chrome.app',
        '--args',
        `--profile-directory=${profile}`,
        targetUrl,
      ]);
      return { launchedWith: `Google Chrome (${profile})` };
    }
    await execFileAsync('/usr/bin/open', ['-a', '/Applications/Google Chrome.app', targetUrl]);
    return { launchedWith: 'Google Chrome' };
  }

  if (browserApp === 'egolite' && (await pathExists('/Applications/ego lite.app'))) {
    await execFileAsync('/usr/bin/open', ['-a', '/Applications/ego lite.app', targetUrl]);
    return { launchedWith: 'Ego Lite' };
  }

  if (browserApp === 'safari' && (await pathExists('/Applications/Safari.app'))) {
    await execFileAsync('/usr/bin/open', ['-a', '/Applications/Safari.app', targetUrl]);
    return { launchedWith: 'Safari' };
  }

  await execFileAsync('/usr/bin/open', [targetUrl]);
  return { launchedWith: '系统默认浏览器' };
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function detectVaultCapabilities(): Promise<VaultCapabilities> {
  const [passwordsApp, keychainAccess, onePassword, bitwarden] = await Promise.all([
    pathExists('/System/Applications/Passwords.app'),
    pathExists('/System/Applications/Utilities/Keychain Access.app').then(
      async (ok) => ok || (await pathExists('/System/Library/CoreServices/Applications/Keychain Access.app'))
    ),
    pathExists('/Applications/1Password.app'),
    pathExists('/Applications/Bitwarden.app'),
  ]);
  return { passwordsApp, keychainAccess, onePassword, bitwarden };
}

export async function openVaultApp(vault: VaultApp): Promise<void> {
  switch (vault) {
    case 'passwords':
      await execFileAsync('/usr/bin/open', ['-a', '/System/Applications/Passwords.app']);
      return;
    case 'keychain':
      await execFileAsync('/usr/bin/open', ['-b', 'com.apple.keychainaccess']);
      return;
    case '1password':
      await execFileAsync('/usr/bin/open', ['-a', '/Applications/1Password.app']);
      return;
    case 'bitwarden':
      await execFileAsync('/usr/bin/open', ['-a', '/Applications/Bitwarden.app']);
      return;
    default:
      await execFileAsync('/usr/bin/open', ['-a', '/System/Applications/Passwords.app']);
  }
}

const EGO_LITE_BOOKMARKS_PATH = path.join(
  HOME,
  'Library',
  'Application Support',
  'Citro Labs',
  'ego lite',
  'Default',
  'Bookmarks'
);

const BUILTIN_BROWSER_BOOKMARK_CANDIDATES: Array<{ id: string; label: string; path: string }> = [
  {
    id: 'egolite',
    label: 'Ego Lite',
    path: EGO_LITE_BOOKMARKS_PATH,
  },
  {
    id: 'chrome',
    label: 'Google Chrome',
    path: path.join(HOME, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Bookmarks'),
  },
  {
    id: 'arc',
    label: 'Arc',
    path: path.join(HOME, 'Library', 'Application Support', 'Arc', 'User Data', 'Default', 'Bookmarks'),
  },
  {
    id: 'edge',
    label: 'Microsoft Edge',
    path: path.join(HOME, 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'Bookmarks'),
  },
  {
    id: 'brave',
    label: 'Brave Browser',
    path: path.join(HOME, 'Library', 'Application Support', 'BraveSoftware', 'Brave-Browser', 'Default', 'Bookmarks'),
  },
];

function canReadBookmarkFileSync(filePath: string): boolean {
  let fd: number | undefined;
  try {
    fd = fsSync.openSync(filePath, fsSync.constants.O_RDONLY);
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fsSync.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

export function detectBrowserBookmarkSources(): BrowserBookmarkSourceInfo[] {
  return BUILTIN_BROWSER_BOOKMARK_CANDIDATES.map((c) => ({
    id: c.id,
    label: c.label,
    path: c.path,
    exists: canReadBookmarkFileSync(c.path),
  }));
}

interface ChromeBookmarkNode {
  id?: string;
  guid?: string;
  name?: string;
  type?: 'url' | 'folder';
  url?: string;
  children?: ChromeBookmarkNode[];
}

function parseBookmarkUrlInfo(rawUrl: string): { scheme: 'http' | 'https' | 'file'; domain: string } | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return {
        scheme: parsed.protocol === 'https:' ? 'https' : 'http',
        domain: parsed.hostname.replace(/^www\./i, ''),
      };
    }
    if (parsed.protocol === 'file:') {
      return {
        scheme: 'file',
        domain: '本地文件',
      };
    }
    return null;
  } catch {
    return null;
  }
}

interface CuratedBookmarkInfo {
  name: string;
  summary: string;
  topCategory: string;
  subCategory: string;
}

export function inferBookmarkCategory(
  name: string,
  url: string,
  rawTop: string,
  rawSub: string
): { topCategory: string; subCategory: string } {
  const genericFolders = new Set(['未分类书签', '影视动漫与阅读', '其他书签', '书签栏', '']);
  const isGeneric = genericFolders.has(rawTop) || genericFolders.has(rawSub);
  if (!isGeneric) {
    return { topCategory: rawTop, subCategory: rawSub };
  }

  const hay = `${name} ${url}`.toLowerCase();
  if (/(minimax|hailuo|h3|sora|veo|kling|seedance|runway|luma|vidu|视频创作|视频生成|生视频|ai_video|byy\.jj|zhongbiao\.cloud|rb\.coolhs)/i.test(hay)) {
    return { topCategory: 'AI 音视频与生图', subCategory: 'AI 视频生成与剪辑' };
  }
  if (/(newapi|oneapi|openrouter|中转|aigc-token|pockgo|x-llm|tokenshop|packyapi|chancexj|lk888|lk666)/i.test(hay)) {
    return { topCategory: 'AI 大模型与中转', subCategory: '全模型 API 中转站' };
  }
  if (/(生图|绘图|midjourney|flux|ideogram|recraft|lovart|vector|svg)/i.test(hay)) {
    return { topCategory: 'AI 音视频与生图', subCategory: 'AI 生图与矢量转换' };
  }
  if (/(tts|配音|elevenlabs|aixingtts|3d|meshy|tripo|hyper3d)/i.test(hay)) {
    return { topCategory: 'AI 音视频与生图', subCategory: 'AI 配音与 3D 生成' };
  }
  if (/(product & brand design|ui design|ux design|dribbble|mobbin|behance|figma|heartbeat\.ua)/i.test(hay)) {
    return { topCategory: '设计与前端动效', subCategory: 'UI 灵感与案例库' };
  }
  if (/(地址生成|身份生成|id-card|接码|临时邮箱|2fa|proxy|住宅代理)/i.test(hay)) {
    return { topCategory: '账号·IP·接码', subCategory: '临时邮箱、接码与 2FA' };
  }
  if (/(learn japanese|language learning|语言学习|外语|marumori)/i.test(hay)) {
    return { topCategory: '语言与学习', subCategory: '语言学习与参考' };
  }

  return { topCategory: rawTop, subCategory: rawSub };
}

async function loadCuratedBookmarks(): Promise<Record<string, CuratedBookmarkInfo>> {
  const curatedPath = path.join(resolveProjectRoot(), 'data', 'bookmarks-curated.json');
  try {
    const raw = await fs.readFile(curatedPath, 'utf-8');
    return JSON.parse(raw) as Record<string, CuratedBookmarkInfo>;
  } catch {
    return {};
  }
}

export async function scanEgoLiteBookmarks(
  bookmarkMetaMap: Record<string, BookmarkMeta>,
  customBookmarks: CustomBookmark[],
  force = false,
  customSourcePath?: string,
  options?: { skipBrowserScan?: boolean }
): Promise<{
  bookmarks: ScannedBookmark[];
  sourcePath: string;
  sourceFound: boolean;
  sourceLabel?: string;
  detectedSources?: BrowserBookmarkSourceInfo[];
}> {
  const customTrimmed = customSourcePath?.trim();
  const useCustomOverride = Boolean(customTrimmed && customTrimmed !== 'auto');
  if (
    !options?.skipBrowserScan &&
    !force &&
    !useCustomOverride &&
    bookmarksScanCache &&
    Date.now() < bookmarksScanCache.expiresAt
  ) {
    return bookmarksScanCache.value;
  }
  const results: ScannedBookmark[] = [];
  let sourceFound = false;

  // Custom bookmarks first (explicitly saved by user)
  for (const cb of customBookmarks) {
    const urlInfo = parseBookmarkUrlInfo(cb.url);
    if (!urlInfo) continue;
    const saved = bookmarkMetaMap[cb.id];
    const meta: BookmarkMeta = {
      pinned: saved?.pinned ?? true,
      note: saved?.note ?? cb.note ?? '',
      customName: saved?.customName,
      customSummary: saved?.customSummary,
      customTopCategory: saved?.customTopCategory,
      customSubCategory: saved?.customSubCategory,
    };
    results.push({
      id: cb.id,
      name: meta.customName?.trim() || cb.name,
      summary: meta.customSummary?.trim() || meta.note || cb.note || urlInfo.domain,
      url: cb.url,
      domain: urlInfo.domain,
      scheme: urlInfo.scheme,
      topCategory: meta.customTopCategory?.trim() || cb.topCategory || '自定义收藏',
      subCategory: meta.customSubCategory?.trim() || cb.subCategory || '常用站点',
      source: 'custom',
      meta,
    });
  }

  if (options?.skipBrowserScan) {
    return {
      bookmarks: results,
      sourcePath: '',
      sourceFound: false,
      sourceLabel: '',
    };
  }

  const curatedMap = await loadCuratedBookmarks();

  const detectedSources = detectBrowserBookmarkSources();
  const candidatesToTry: Array<{ path: string; label: string }> = [];
  if (useCustomOverride && customTrimmed) {
    const resolved = expandHomePath(customTrimmed);
    const label =
      detectedSources.find((s) => path.resolve(s.path) === resolved)?.label || '自定义书签文件';
    candidatesToTry.push({ path: resolved, label });
  } else {
    const preferenceOrder = isStandaloneDesktopMode()
      ? ['chrome', 'arc', 'edge', 'brave', 'egolite']
      : ['egolite', 'chrome', 'arc', 'edge', 'brave'];
    for (const id of preferenceOrder) {
      const hit = detectedSources.find((s) => s.id === id && s.exists);
      if (hit) candidatesToTry.push({ path: hit.path, label: hit.label });
    }
    if (candidatesToTry.length === 0) {
      candidatesToTry.push({ path: EGO_LITE_BOOKMARKS_PATH, label: 'Ego Lite' });
    }
  }

  let resolvedPath = candidatesToTry[0].path;
  let sourceLabel = candidatesToTry[0].label;

  let parsedJson: { roots?: Record<string, ChromeBookmarkNode> } | null = null;
  for (const candidate of candidatesToTry) {
    try {
      const raw = await fs.readFile(candidate.path, 'utf-8');
      parsedJson = JSON.parse(raw) as { roots?: Record<string, ChromeBookmarkNode> };
      resolvedPath = candidate.path;
      sourceLabel = candidate.label;
      sourceFound = true;
      break;
    } catch {
      // Try next readable browser bookmark source (e.g. macOS TCC EPERM on Chrome -> Ego Lite)
    }
  }

  if (parsedJson) {
    const ROOT_IGNORE = new Set([
      '书签栏',
      'Bookmarks Bar',
      'Bookmarks bar',
      '其他书签',
      'Other Bookmarks',
      '移动设备书签',
      'Mobile Bookmarks',
    ]);

    const walk = (node: ChromeBookmarkNode | undefined, trail: string[]) => {
      if (!node) return;
      if (node.type === 'url' && node.url) {
        const urlInfo = parseBookmarkUrlInfo(node.url);
        if (!urlInfo) return;
        const cleanTrail = trail.filter((t) => !ROOT_IGNORE.has(t));
        const rawTop = cleanTrail[0] || '未分类书签';
        const rawSub = cleanTrail.slice(1).join(' · ') || rawTop;
        const rawName = (node.name || '').trim() || urlInfo.domain;
        const id = `ego:${node.guid || node.id || node.url}`;
        const curated = curatedMap[id];
        const saved = bookmarkMetaMap[id];
        const meta: BookmarkMeta = {
          pinned: saved?.pinned ?? false,
          note: saved?.note ?? '',
          customName: saved?.customName,
          customSummary: saved?.customSummary,
          customTopCategory: saved?.customTopCategory,
          customSubCategory: saved?.customSubCategory,
        };

        const inferred = curated
          ? { topCategory: curated.topCategory, subCategory: curated.subCategory }
          : inferBookmarkCategory(rawName, node.url, rawTop, rawSub);

        results.push({
          id,
          name: meta.customName?.trim() || curated?.name || rawName,
          summary:
            meta.customSummary?.trim() ||
            meta.note?.trim() ||
            curated?.summary ||
            (rawName !== urlInfo.domain ? rawName : urlInfo.domain),
          url: node.url,
          domain: urlInfo.domain,
          scheme: urlInfo.scheme,
          topCategory: meta.customTopCategory?.trim() || inferred.topCategory,
          subCategory: meta.customSubCategory?.trim() || inferred.subCategory,
          source: 'egolite',
          meta,
        });
        return;
      }
      if (Array.isArray(node.children)) {
        const nextTrail = node.name ? [...trail, node.name] : trail;
        for (const child of node.children) {
          walk(child, nextTrail);
        }
      }
    };

    for (const rootNode of Object.values(parsedJson.roots ?? {})) {
      walk(rootNode, []);
    }
  }

  const payload = {
    bookmarks: results,
    sourcePath: resolvedPath,
    sourceFound,
    sourceLabel,
    detectedSources,
  };
  if (!useCustomOverride) {
    bookmarksScanCache = { value: payload, expiresAt: Date.now() + SCAN_CACHE_TTL_MS };
  }
  return payload;
}

export async function pickLocalPath(options: {
  mode: 'folder' | 'file';
  title?: string;
  defaultPath?: string;
  extensions?: string[];
}): Promise<{ cancelled: boolean; path: string | null }> {
  const mode = options.mode === 'file' ? 'file' : 'folder';
  const prompt = (options.title || (mode === 'folder' ? '选择文件夹' : '选择文件')).replace(/"/g, '\\"');
  const rawDefault = options.defaultPath?.trim();
  const expandedDefault = rawDefault ? expandHomePath(rawDefault) : '';
  let defaultClause = '';
  if (expandedDefault) {
    try {
      const stat = fsSync.statSync(expandedDefault);
      const dirToUse = stat.isDirectory() ? expandedDefault : path.dirname(expandedDefault);
      const safeDir = dirToUse.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      defaultClause = ` default location (POSIX file "${safeDir}")`;
    } catch {
      // ignore missing default location
    }
  }
  let typeClause = '';
  if (mode === 'file' && Array.isArray(options.extensions) && options.extensions.length > 0) {
    const cleanExts = options.extensions
      .map((e) => e.replace(/^\./, '').trim())
      .filter((e) => /^[A-Za-z0-9]+$/.test(e))
      .slice(0, 12);
    if (cleanExts.length > 0) {
      typeClause = ` of type {${cleanExts.map((e) => `"${e}"`).join(', ')}}`;
    }
  }

  const chooseCmd =
    mode === 'folder'
      ? `choose folder with prompt "${prompt}"${defaultClause} with invisibles`
      : `choose file with prompt "${prompt}"${defaultClause}${typeClause} with invisibles`;

  const script = [
    'try',
    `  set pickedItem to ${chooseCmd}`,
    '  return POSIX path of pickedItem',
    'on error number -128',
    '  return "__STILLWATER_PICK_CANCELLED__"',
    'end try',
  ].join('\n');

  const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script], {
    timeout: 120_000,
  });
  const rawOut = stdout.trim();
  if (!rawOut || rawOut === '__STILLWATER_PICK_CANCELLED__') {
    return { cancelled: true, path: null };
  }
  const normalized = rawOut.length > 1 ? rawOut.replace(/\/+$/, '') : rawOut;
  const compact = normalized.startsWith(`${HOME}/`)
    ? `~/${normalized.slice(HOME.length + 1)}`
    : normalized === HOME
      ? '~'
      : normalized;
  return { cancelled: false, path: compact };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

export function parseNetscapeBookmarksHtml(
  html: string
): Array<{ name: string; url: string; topCategory: string; subCategory: string }> {
  const results: Array<{ name: string; url: string; topCategory: string; subCategory: string }> = [];
  const seenUrls = new Set<string>();
  const ROOT_IGNORE = new Set([
    '书签栏',
    'Bookmarks Bar',
    'Bookmarks bar',
    'Bookmarks Menu',
    '个人收藏',
    'Favorites',
    'Favorites Bar',
    'Other Bookmarks',
    '其他书签',
  ]);
  const folderStack: string[] = [];
  let pendingFolderName: string | null = null;

  const tokenRe = /<H3\b[^>]*>([\s\S]*?)<\/H3>|<DL\b[^>]*>|<\/DL>|<A\b([^>]*)>([\s\S]*?)<\/A>/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const token = m[0];
    if (/^<H3\b/i.test(token)) {
      const folderText = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '').trim());
      pendingFolderName = folderText || '未分类书签';
    } else if (/^<DL\b/i.test(token)) {
      if (pendingFolderName !== null) {
        folderStack.push(pendingFolderName);
        pendingFolderName = null;
      } else {
        folderStack.push('');
      }
    } else if (/^<\/DL>/i.test(token)) {
      folderStack.pop();
      pendingFolderName = null;
    } else if (/^<A\b/i.test(token)) {
      const attrs = m[2] || '';
      const hrefMatch = attrs.match(/\bHREF\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const rawUrl = decodeHtmlEntities((hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim());
      if (!rawUrl) continue;
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        continue;
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') continue;
      const canonical = parsedUrl.toString();
      if (seenUrls.has(canonical)) continue;
      seenUrls.add(canonical);

      const rawTitle = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, '').trim());
      const meaningTrail = folderStack.filter((f) => Boolean(f) && !ROOT_IGNORE.has(f));
      const rawTop = meaningTrail[0] || '未分类书签';
      const rawSub = meaningTrail[1] || '默认分组';
      const inferred = inferBookmarkCategory(rawTitle, canonical, rawTop, rawSub);
      results.push({
        name: rawTitle || parsedUrl.hostname.replace(/^www\./i, ''),
        url: canonical,
        topCategory: inferred.topCategory,
        subCategory: inferred.subCategory,
      });
    }
  }
  return results;
}
