import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AgentAdapterDriver,
  AgentSourceColor,
  AgentSourceConfig,
  AgentSourceProbeResult,
  AiProjectDomainCategory,
  AiProjectSourceSummary,
  AiSourceTool,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

export interface RawAgentConvEntry {
  id: string;
  source: AiSourceTool;
  sourceLabel?: string;
  projectPath: string;
  title: string;
  preview: string;
  updatedAtMs: number;
  stepCount?: number;
}

export interface AgentSourceDriverResult {
  exists: boolean;
  entries: RawAgentConvEntry[];
  error?: string;
}

export interface InstalledAgentDetection {
  source: AgentSourceConfig;
  installedOnDisk: boolean;
  skillsInstalled: boolean;
  mcpInstalled: boolean;
}

const VALID_COLORS = new Set<AgentSourceColor>([
  'indigo',
  'emerald',
  'amber',
  'sky',
  'rose',
  'violet',
  'slate',
]);

const VALID_DRIVERS = new Set<AgentAdapterDriver>([
  'antigravity_sqlite',
  'codex_sqlite',
  'claude_projects_jsonl',
  'cursor_transcripts_jsonl',
  'generic_jsonl_dir',
  'generic_markdown_dir',
]);

export function expandUserPath(raw: string, homeDir = os.homedir()): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(homeDir, trimmed.slice(2));
  }
  return trimmed;
}

export function normalizeAgentProjectPath(raw: string): string {
  let p = (raw || '').trim();
  if (!p) return '';
  if (p.startsWith('file://')) {
    p = p.slice('file://'.length);
    try {
      p = decodeURIComponent(p);
    } catch {
      // keep raw
    }
  }
  if (p.length > 1 && p.endsWith('/')) {
    p = p.replace(/\/+$/, '');
  }
  return p;
}

export function cleanAgentConversationTitle(raw: string): string {
  let text = (raw || '')
    .replace(/<environment_context>[\s\S]*?<\/environment_context>/gi, '')
    .replace(/<user_query>|<\/user_query>/gi, '')
    .replace(/^#\s*Files mentioned by the user[\s\S]*?(?=\n\n|$)/im, '')
    .replace(/^#\s*AGENTS\.md instructions[^\n]*/im, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (text.length > 140) text = `${text.slice(0, 137)}...`;
  return text;
}

export function parseAgentTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      return n > 1e12 ? n : n * 1000;
    }
    const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
    const parsed = Date.parse(normalized);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

/**
 * Decode hyphen-encoded project folder names used by Claude Code / WorkBuddy / Cursor
 * (e.g. `Users-alice-Downloads-my-app`) back to a filesystem path by greedily matching
 * existing directory names so hyphenated folder names such as `my-app` remain intact.
 */
export function decodeEncodedProjectDirName(encoded: string): string {
  const clean = encoded.replace(/^-+/, '');
  if (!clean) return '';
  const parts = clean.split('-').filter(Boolean);
  if (parts.length === 0) return '';

  let cur = '/';
  let i = 0;
  while (i < parts.length) {
    // Try longest contiguous hyphen-joined segment that exists on disk
    let matchedEnd = -1;
    const maxJoin = Math.min(parts.length, i + 6);
    for (let end = maxJoin; end > i; end--) {
      const candidateName = parts.slice(i, end).join('-');
      const candidatePath = path.join(cur, candidateName);
      if (fsSync.existsSync(candidatePath)) {
        matchedEnd = end;
        cur = candidatePath;
        break;
      }
    }
    if (matchedEnd === -1) {
      cur = path.join(cur, parts[i]);
      i += 1;
    } else {
      i = matchedEnd;
    }
  }
  return normalizeAgentProjectPath(cur);
}

async function querySqliteJson<T>(dbPath: string, sql: string): Promise<T[]> {
  if (!fsSync.existsSync(dbPath)) return [];
  const runOnce = async (args: string[]): Promise<T[]> => {
    const { stdout } = await execFileAsync('/usr/bin/sqlite3', args, {
      maxBuffer: 32 * 1024 * 1024,
      timeout: 12_000,
    });
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  };

  try {
    return await runOnce(['-readonly', '-cmd', '.timeout 4000', '-json', dbPath, sql]);
  } catch {
    await new Promise((r) => setTimeout(r, 250));
    try {
      return await runOnce(['-readonly', '-cmd', '.timeout 5000', '-json', dbPath, sql]);
    } catch {
      return [];
    }
  }
}

export function getBuiltinAgentSources(homeDir = os.homedir()): AgentSourceConfig[] {
  return [
    {
      id: 'antigravity',
      label: 'Antigravity',
      color: 'indigo',
      driver: 'antigravity_sqlite',
      rootPath: path.join(homeDir, '.gemini', 'antigravity', 'conversation_summaries.db'),
      enabled: true,
      builtIn: true,
      skillsPath: path.join(homeDir, '.gemini', 'antigravity', 'skills'),
      mcpConfigPath: path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
    },
    {
      id: 'codex',
      label: 'Codex',
      color: 'emerald',
      driver: 'codex_sqlite',
      rootPath: path.join(homeDir, '.codex', 'state_5.sqlite'),
      enabled: true,
      builtIn: true,
      skillsPath: path.join(homeDir, '.codex', 'skills'),
      mcpConfigPath: path.join(homeDir, '.codex', 'config.toml'),
    },
    {
      id: 'claude',
      label: 'Claude Code',
      color: 'amber',
      driver: 'claude_projects_jsonl',
      rootPath: path.join(homeDir, '.claude', 'projects'),
      enabled: true,
      builtIn: true,
      skillsPath: path.join(homeDir, '.claude', 'skills'),
      mcpConfigPath: path.join(homeDir, '.claude.json'),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      color: 'sky',
      driver: 'cursor_transcripts_jsonl',
      rootPath: path.join(homeDir, '.cursor', 'projects'),
      enabled: true,
      builtIn: true,
      skillsPath: path.join(homeDir, '.cursor', 'skills'),
      mcpConfigPath: path.join(homeDir, '.cursor', 'mcp.json'),
    },
    {
      id: 'workbuddy',
      label: 'WorkBuddy',
      color: 'violet',
      driver: 'claude_projects_jsonl',
      rootPath: path.join(homeDir, '.workbuddy', 'projects'),
      enabled: true,
      builtIn: true,
      skillsPath: path.join(homeDir, '.workbuddy', 'skills'),
      mcpConfigPath: path.join(homeDir, '.workbuddy', 'mcp.json'),
    },
    {
      id: 'openclaw',
      label: 'OpenClaw (小龙虾)',
      color: 'rose',
      driver: 'generic_jsonl_dir',
      rootPath: path.join(homeDir, '.openclaw'),
      enabled: true,
      builtIn: true,
      skillsPath: path.join(homeDir, '.openclaw', 'skills'),
    },
  ];
}

export function sanitizeAgentSourceConfig(
  raw: Partial<AgentSourceConfig>,
  fallbackColor: AgentSourceColor = 'slate'
): AgentSourceConfig | null {
  const id = String(raw.id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  const rootPath = String(raw.rootPath || '').trim();
  if (!id || !rootPath) return null;
  const driver: AgentAdapterDriver =
    raw.driver && VALID_DRIVERS.has(raw.driver) ? raw.driver : 'generic_jsonl_dir';
  const color: AgentSourceColor =
    raw.color && VALID_COLORS.has(raw.color) ? raw.color : fallbackColor;
  return {
    id,
    label: String(raw.label || id).trim().slice(0, 40) || id,
    color,
    driver,
    rootPath,
    enabled: raw.enabled !== false,
    builtIn: Boolean(raw.builtIn),
    ...(raw.skillsPath?.trim() ? { skillsPath: raw.skillsPath.trim() } : {}),
    ...(raw.mcpConfigPath?.trim() ? { mcpConfigPath: raw.mcpConfigPath.trim() } : {}),
  };
}

export function mergeConfiguredAgentSources(
  configured?: AgentSourceConfig[],
  homeDir = os.homedir()
): AgentSourceConfig[] {
  const builtins = getBuiltinAgentSources(homeDir);
  if (!Array.isArray(configured) || configured.length === 0) {
    return builtins;
  }

  const byId = new Map<string, AgentSourceConfig>();
  for (const item of configured) {
    const clean = sanitizeAgentSourceConfig(item);
    if (clean) byId.set(clean.id, clean);
  }

  const merged: AgentSourceConfig[] = [];
  const seen = new Set<string>();
  for (const b of builtins) {
    seen.add(b.id);
    const override = byId.get(b.id);
    if (override) {
      merged.push({
        ...b,
        label: override.label || b.label,
        color: override.color || b.color,
        driver: override.driver || b.driver,
        rootPath: override.rootPath || b.rootPath,
        enabled: override.enabled,
        builtIn: true,
        skillsPath: override.skillsPath ?? b.skillsPath,
        mcpConfigPath: override.mcpConfigPath ?? b.mcpConfigPath,
      });
    } else {
      merged.push(b);
    }
  }

  for (const [id, custom] of byId.entries()) {
    if (seen.has(id)) continue;
    merged.push({ ...custom, builtIn: false });
  }

  return merged;
}

// ---------------- Drivers ----------------

async function scanAntigravitySqlite(
  source: AgentSourceConfig,
  dbPath: string
): Promise<AgentSourceDriverResult> {
  if (!fsSync.existsSync(dbPath)) {
    return { exists: false, entries: [] };
  }
  interface AgRow {
    conversation_id: string;
    title: string;
    preview: string;
    step_count: number;
    last_modified_time: string;
    workspace_uris: string;
  }
  const rows = await querySqliteJson<AgRow>(
    dbPath,
    `SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris
     FROM conversation_summaries
     WHERE parent_conversation_id = '' AND workspace_uris != '' AND workspace_uris != '[]'
     ORDER BY last_modified_time DESC;`
  );
  const entries: RawAgentConvEntry[] = [];
  for (const row of rows) {
    let uris: string[] = [];
    try {
      const parsed = JSON.parse(row.workspace_uris);
      if (Array.isArray(parsed)) uris = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      if (row.workspace_uris.startsWith('file://') || row.workspace_uris.startsWith('/')) {
        uris = [row.workspace_uris];
      }
    }
    const primaryPath = uris.map(normalizeAgentProjectPath).find(Boolean);
    if (!primaryPath) continue;
    entries.push({
      id: row.conversation_id,
      source: source.id,
      sourceLabel: source.label,
      projectPath: primaryPath,
      title: cleanAgentConversationTitle(row.title) || cleanAgentConversationTitle(row.preview) || '未命名对话',
      preview: cleanAgentConversationTitle(row.preview),
      updatedAtMs: parseAgentTimestampMs(row.last_modified_time),
      stepCount: Number(row.step_count) || 0,
    });
  }
  return { exists: true, entries };
}

async function scanCodexSqlite(
  source: AgentSourceConfig,
  dbPath: string
): Promise<AgentSourceDriverResult> {
  if (!fsSync.existsSync(dbPath)) {
    return { exists: false, entries: [] };
  }
  interface CodexRow {
    id: string;
    title: string;
    cwd: string;
    updated_at: number | string;
    created_at: number | string;
  }
  const rows = await querySqliteJson<CodexRow>(
    dbPath,
    `SELECT id, title, cwd, updated_at, created_at
     FROM threads
     WHERE cwd != ''
     ORDER BY updated_at DESC;`
  );
  const entries: RawAgentConvEntry[] = [];
  for (const row of rows) {
    const projectPath = normalizeAgentProjectPath(row.cwd);
    if (!projectPath) continue;
    entries.push({
      id: row.id,
      source: source.id,
      sourceLabel: source.label,
      projectPath,
      title: cleanAgentConversationTitle(row.title) || `${source.label} 会话`,
      preview: '',
      updatedAtMs: parseAgentTimestampMs(row.updated_at) || parseAgentTimestampMs(row.created_at),
    });
  }
  return { exists: true, entries };
}

function extractMessageText(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
          return (item as { text: string }).text;
        }
        return '';
      })
      .join(' ');
  }
  if (rawContent && typeof rawContent === 'object' && typeof (rawContent as { text?: unknown }).text === 'string') {
    return (rawContent as { text: string }).text;
  }
  return '';
}

async function parseJsonlSessionHead(
  fullPath: string
): Promise<{ cwd: string; firstUser: string; tsMs: number; titleHint: string }> {
  const fh = await fs.open(fullPath, 'r');
  try {
    const buf = Buffer.alloc(64 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const chunk = buf.subarray(0, bytesRead).toString('utf-8');
    let cwd = '';
    let firstUser = '';
    let tsMs = 0;
    let titleHint = '';

    for (const line of chunk.split('\n')) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line) as Record<string, unknown>;
        if (!cwd) {
          const rawCwd =
            (typeof obj.cwd === 'string' && obj.cwd) ||
            (typeof obj.workspacePath === 'string' && obj.workspacePath) ||
            (typeof obj.projectPath === 'string' && obj.projectPath) ||
            '';
          if (rawCwd.trim()) cwd = rawCwd.trim();
        }
        if (!titleHint && typeof obj.title === 'string' && obj.title.trim()) {
          titleHint = cleanAgentConversationTitle(obj.title);
        }
        if (!tsMs) {
          tsMs = parseAgentTimestampMs(obj.timestamp ?? obj.created_at ?? obj.updated_at);
        }
        const kind = String(obj.type ?? obj.role ?? '').toUpperCase();
        if (!firstUser && (kind === 'USER' || kind === 'USER_INPUT' || kind === 'HUMAN')) {
          const msg = obj.message as Record<string, unknown> | undefined;
          const rawContent = msg?.content ?? obj.content ?? obj.text ?? obj.prompt ?? '';
          const cleaned = cleanAgentConversationTitle(extractMessageText(rawContent));
          if (
            cleaned &&
            cleaned !== '你好' &&
            !cleaned.startsWith('This session is being continued')
          ) {
            firstUser = cleaned;
          }
        }
        if (cwd && firstUser) break;
      } catch {
        // partial last line in 64KB chunk
      }
    }
    return { cwd, firstUser, tsMs, titleHint };
  } finally {
    await fh.close();
  }
}

async function scanClaudeProjectsJsonl(
  source: AgentSourceConfig,
  projectsDir: string
): Promise<AgentSourceDriverResult> {
  if (!fsSync.existsSync(projectsDir)) {
    return { exists: false, entries: [] };
  }
  let projectDirs: fsSync.Dirent[];
  try {
    projectDirs = await fs.readdir(projectsDir, { withFileTypes: true });
  } catch (err) {
    return { exists: true, entries: [], error: err instanceof Error ? err.message : '读取目录失败' };
  }

  const entries: RawAgentConvEntry[] = [];
  for (const dir of projectDirs) {
    if (!dir.isDirectory() || dir.name.startsWith('.')) continue;
    const dirFull = path.join(projectsDir, dir.name);
    let files: string[];
    try {
      files = (await fs.readdir(dirFull)).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }

    for (const file of files) {
      const fullPath = path.join(dirFull, file);
      try {
        const stat = await fs.stat(fullPath);
        const head = await parseJsonlSessionHead(fullPath);
        const projectPath =
          normalizeAgentProjectPath(head.cwd) || decodeEncodedProjectDirName(dir.name);
        if (!projectPath) continue;
        entries.push({
          id: file.replace(/\.jsonl$/, ''),
          source: source.id,
          sourceLabel: source.label,
          projectPath,
          title: head.firstUser || head.titleHint || `${source.label} 会话`,
          preview: '',
          updatedAtMs: stat.mtimeMs || head.tsMs,
        });
      } catch {
        // skip unreadable session file
      }
    }
  }
  return { exists: true, entries };
}

async function scanCursorTranscriptsJsonl(
  source: AgentSourceConfig,
  projectsDir: string
): Promise<AgentSourceDriverResult> {
  if (!fsSync.existsSync(projectsDir)) {
    return { exists: false, entries: [] };
  }
  let projectDirs: fsSync.Dirent[];
  try {
    projectDirs = await fs.readdir(projectsDir, { withFileTypes: true });
  } catch (err) {
    return { exists: true, entries: [], error: err instanceof Error ? err.message : '读取目录失败' };
  }

  const entries: RawAgentConvEntry[] = [];
  for (const dir of projectDirs) {
    if (!dir.isDirectory() || dir.name.startsWith('.')) continue;
    const transcriptsDir = path.join(projectsDir, dir.name, 'agent-transcripts');
    if (!fsSync.existsSync(transcriptsDir)) continue;

    let subItems: fsSync.Dirent[];
    try {
      subItems = await fs.readdir(transcriptsDir, { withFileTypes: true });
    } catch {
      continue;
    }

    const decodedFallback = decodeEncodedProjectDirName(dir.name);
    for (const sub of subItems) {
      if (sub.name.startsWith('.')) continue;
      const candidateFiles: string[] = [];
      const subFull = path.join(transcriptsDir, sub.name);
      if (sub.isDirectory()) {
        try {
          const inner = await fs.readdir(subFull);
          for (const f of inner) {
            if (f.endsWith('.jsonl')) candidateFiles.push(path.join(subFull, f));
          }
        } catch {
          // ignore
        }
      } else if (sub.isFile() && sub.name.endsWith('.jsonl')) {
        candidateFiles.push(subFull);
      }

      for (const fullPath of candidateFiles) {
        try {
          const stat = await fs.stat(fullPath);
          const head = await parseJsonlSessionHead(fullPath);
          const projectPath = normalizeAgentProjectPath(head.cwd) || decodedFallback;
          if (!projectPath) continue;
          entries.push({
            id: path.basename(fullPath, '.jsonl'),
            source: source.id,
            sourceLabel: source.label,
            projectPath,
            title: head.firstUser || head.titleHint || 'Cursor 会话',
            preview: '',
            updatedAtMs: stat.mtimeMs || head.tsMs,
          });
        } catch {
          // skip unreadable transcript
        }
      }
    }
  }
  return { exists: true, entries };
}

const GENERIC_SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'skills',
  'cache',
  'tmp',
  'temp',
  '__pycache__',
  'dist',
  'target',
]);

async function walkMatchingFiles(
  rootDir: string,
  ext: '.jsonl' | '.md',
  maxDepth = 4,
  maxFiles = 400
): Promise<string[]> {
  const results: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth || results.length >= maxFiles) return;
    let ents: fsSync.Dirent[];
    try {
      ents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      if (results.length >= maxFiles) break;
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!GENERIC_SKIP_DIRS.has(ent.name)) {
          await walk(full, depth + 1);
        }
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith(ext)) {
        results.push(full);
      }
    }
  }
  await walk(rootDir, 0);
  return results;
}

async function scanGenericJsonlDir(
  source: AgentSourceConfig,
  rootDir: string
): Promise<AgentSourceDriverResult> {
  if (!fsSync.existsSync(rootDir)) {
    return { exists: false, entries: [] };
  }
  const files = await walkMatchingFiles(rootDir, '.jsonl', 4, 400);
  const entries: RawAgentConvEntry[] = [];
  for (const fullPath of files) {
    try {
      const stat = await fs.stat(fullPath);
      const head = await parseJsonlSessionHead(fullPath);
      const parentDir = path.dirname(fullPath);
      const projectPath = normalizeAgentProjectPath(head.cwd) || normalizeAgentProjectPath(parentDir);
      if (!projectPath) continue;
      entries.push({
        id: path.basename(fullPath, '.jsonl'),
        source: source.id,
        sourceLabel: source.label,
        projectPath,
        title: head.firstUser || head.titleHint || path.basename(fullPath, '.jsonl'),
        preview: '',
        updatedAtMs: stat.mtimeMs || head.tsMs,
      });
    } catch {
      // skip
    }
  }
  return { exists: true, entries };
}

async function scanGenericMarkdownDir(
  source: AgentSourceConfig,
  rootDir: string
): Promise<AgentSourceDriverResult> {
  if (!fsSync.existsSync(rootDir)) {
    return { exists: false, entries: [] };
  }
  const files = await walkMatchingFiles(rootDir, '.md', 3, 400);
  const entries: RawAgentConvEntry[] = [];
  for (const fullPath of files) {
    try {
      const [stat, content] = await Promise.all([
        fs.stat(fullPath),
        fs.readFile(fullPath, 'utf-8'),
      ]);
      const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
      const projectMatch = content.match(/^(?:project|workspace|cwd):\s*(.+)$/im)?.[1]?.trim();
      const firstBody = content
        .replace(/^---[\s\S]*?---/, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith('#') && !l.startsWith('>'));

      const projectPath = normalizeAgentProjectPath(projectMatch || path.dirname(fullPath));
      if (!projectPath) continue;
      entries.push({
        id: path.basename(fullPath, '.md'),
        source: source.id,
        sourceLabel: source.label,
        projectPath,
        title: cleanAgentConversationTitle(heading || path.basename(fullPath, '.md')),
        preview: cleanAgentConversationTitle(firstBody || ''),
        updatedAtMs: stat.mtimeMs,
      });
    } catch {
      // skip
    }
  }
  return { exists: true, entries };
}

export async function runAgentDriver(
  source: AgentSourceConfig,
  homeDir = os.homedir()
): Promise<AgentSourceDriverResult> {
  const expanded = expandUserPath(source.rootPath, homeDir);
  if (!expanded) {
    return { exists: false, entries: [], error: '未填写对话路径' };
  }
  switch (source.driver) {
    case 'antigravity_sqlite':
      return scanAntigravitySqlite(source, expanded);
    case 'codex_sqlite':
      return scanCodexSqlite(source, expanded);
    case 'claude_projects_jsonl':
      return scanClaudeProjectsJsonl(source, expanded);
    case 'cursor_transcripts_jsonl':
      return scanCursorTranscriptsJsonl(source, expanded);
    case 'generic_jsonl_dir':
      return scanGenericJsonlDir(source, expanded);
    case 'generic_markdown_dir':
      return scanGenericMarkdownDir(source, expanded);
  }
}

export async function probeAgentSource(
  input: Pick<AgentSourceConfig, 'id' | 'label' | 'driver' | 'rootPath'>,
  homeDir = os.homedir()
): Promise<AgentSourceProbeResult> {
  const normalized: AgentSourceConfig = {
    id: input.id || 'probe',
    label: input.label || input.id || '自定义来源',
    color: 'slate',
    driver: VALID_DRIVERS.has(input.driver) ? input.driver : 'generic_jsonl_dir',
    rootPath: input.rootPath,
    enabled: true,
  };
  const res = await runAgentDriver(normalized, homeDir);
  const sorted = [...res.entries].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return {
    ok: !res.error,
    exists: res.exists,
    count: sorted.length,
    samples: sorted.slice(0, 5).map((e) => ({
      title: e.title,
      projectPath: e.projectPath,
      updatedAt: e.updatedAtMs > 0 ? new Date(e.updatedAtMs).toISOString() : '',
    })),
    ...(res.error ? { error: res.error } : {}),
  };
}

export function detectInstalledAgentSources(
  configured?: AgentSourceConfig[],
  homeDir = os.homedir()
): InstalledAgentDetection[] {
  const merged = mergeConfiguredAgentSources(configured, homeDir);
  return merged.map((source) => ({
    source,
    installedOnDisk: Boolean(source.rootPath && fsSync.existsSync(expandUserPath(source.rootPath, homeDir))),
    skillsInstalled: Boolean(
      source.skillsPath && fsSync.existsSync(expandUserPath(source.skillsPath, homeDir))
    ),
    mcpInstalled: Boolean(
      source.mcpConfigPath && fsSync.existsSync(expandUserPath(source.mcpConfigPath, homeDir))
    ),
  }));
}

export async function scanAllAgentSources(
  configured?: AgentSourceConfig[],
  homeDir = os.homedir()
): Promise<{
  entries: RawAgentConvEntry[];
  sourcesAvailable: Record<string, boolean>;
  sources: AiProjectSourceSummary[];
}> {
  const merged = mergeConfiguredAgentSources(configured, homeDir);
  const enabledSources = merged.filter((s) => s.enabled);

  const results = await Promise.all(
    enabledSources.map(async (source) => {
      const res = await runAgentDriver(source, homeDir);
      return { source, res };
    })
  );

  const entries: RawAgentConvEntry[] = [];
  const sourcesAvailable: Record<string, boolean> = {};
  const sources: AiProjectSourceSummary[] = [];

  for (const { source, res } of results) {
    sourcesAvailable[source.id] = res.exists;
    entries.push(...res.entries);
    sources.push({
      id: source.id,
      label: source.label,
      color: source.color,
      available: res.exists,
      count: res.entries.length,
      driver: source.driver,
      rootPath: source.rootPath,
    });
  }

  // Ensure disabled built-ins still appear in sourcesAvailable as false for UI compatibility
  for (const s of merged) {
    if (!(s.id in sourcesAvailable)) {
      sourcesAvailable[s.id] = false;
    }
  }

  return { entries, sourcesAvailable, sources };
}

export function inferUniversalProjectCategory(
  name: string,
  projectPath: string,
  recentSummary: string,
  customCategories?: string[]
): AiProjectDomainCategory {
  const haystack = `${name} ${projectPath} ${recentSummary}`.toLowerCase();

  if (Array.isArray(customCategories) && customCategories.length > 0) {
    for (const cat of customCategories) {
      const clean = cat.trim();
      if (!clean) continue;
      if (haystack.includes(clean.toLowerCase())) return clean;
    }
  }

  if (
    /\b(mcp|agent|llm|ai|prompt|rag|workflow|automation|openclaw|workbuddy|claude|codex)\b|智能|自动化|工作台|知识库/.test(
      haystack
    )
  ) {
    return 'AI 与自动化';
  }
  if (
    /\b(src|app|web|server|api|cli|sdk|ui|frontend|backend|tauri|react|next|vite|ios|android|rust|python|go)\b|工程|开发|重构|客户端/.test(
      haystack
    )
  ) {
    return '工程开发';
  }
  if (
    /\b(doc|docs|markdown|blog|note|notes|writing|video|ppt|slide|design|figma)\b|文档|内容|写作|教程|PPT|视频/.test(
      haystack
    )
  ) {
    return '内容与文档';
  }
  if (
    /\b(research|study|analysis|eval|benchmark|paper|survey|data|report)\b|调研|分析|研究|报告|实验/.test(
      haystack
    )
  ) {
    return '调研与实验';
  }
  return '综合工作区';
}
