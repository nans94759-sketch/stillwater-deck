import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CustomMcpClientConfig,
  McpAggregatedServer,
  McpCategory,
  McpClientId,
  McpClientInstance,
  McpClientSummary,
  McpHubSnapshot,
  McpMaskedKv,
  McpServerMeta,
  McpServerWriteSpec,
  McpTemplateItem,
  McpTransport,
} from '../shared/types.js';
import { expandUserPath } from './agentAdapters.js';
import { resolveProjectRoot } from './store.js';

export interface McpClientDef {
  id: McpClientId;
  label: string;
  configPath: string;
  format: 'json' | 'toml';
}

export interface RawMcpServerEntry {
  command?: string;
  args?: string[];
  url?: string;
  serverUrl?: string;
  type?: string;
  cwd?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  http_headers?: Record<string, string>;
  timeout?: number;
  startup_timeout_sec?: number;
  disabled?: boolean;
  enabled?: boolean;
  [key: string]: unknown;
}

export interface McpHubOptions {
  clients?: McpClientDef[];
  customClients?: CustomMcpClientConfig[];
  dataDir?: string;
  mcpMeta?: Record<string, McpServerMeta>;
}

const MAX_BACKUPS_PER_CLIENT = 30;
const VALID_SERVER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$/;

export function getDefaultMcpClients(homeDir = os.homedir()): McpClientDef[] {
  return [
    {
      id: 'antigravity',
      label: 'Antigravity',
      configPath: path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
      format: 'json',
    },
    {
      id: 'codex',
      label: 'Codex',
      configPath: path.join(homeDir, '.codex', 'config.toml'),
      format: 'toml',
    },
    {
      id: 'cursor',
      label: 'Cursor',
      configPath: path.join(homeDir, '.cursor', 'mcp.json'),
      format: 'json',
    },
    {
      id: 'claude_desktop',
      label: 'Claude Desktop',
      configPath: path.join(
        homeDir,
        'Library',
        'Application Support',
        'Claude',
        'claude_desktop_config.json'
      ),
      format: 'json',
    },
    {
      id: 'claude_code',
      label: 'Claude Code',
      configPath: path.join(homeDir, '.claude.json'),
      format: 'json',
    },
    {
      id: 'gemini',
      label: 'Gemini CLI',
      configPath: path.join(homeDir, '.gemini', 'settings.json'),
      format: 'json',
    },
    {
      id: 'workbuddy',
      label: 'WorkBuddy',
      configPath: path.join(homeDir, '.workbuddy', 'mcp.json'),
      format: 'json',
    },
  ];
}

export function resolveMcpClients(options?: McpHubOptions, homeDir = os.homedir()): McpClientDef[] {
  const base = options?.clients ? [...options.clients] : getDefaultMcpClients(homeDir);
  if (!Array.isArray(options?.customClients) || options.customClients.length === 0) {
    return base;
  }
  const seen = new Set(base.map((c) => c.id));
  for (const item of options.customClients) {
    if (item.enabled === false) continue;
    const id = String(item.id || '').trim();
    const configPath = expandUserPath(item.configPath || '', homeDir);
    if (!id || !configPath || seen.has(id)) continue;
    seen.add(id);
    base.push({
      id,
      label: String(item.label || id).trim() || id,
      configPath,
      format: item.format === 'toml' ? 'toml' : 'json',
    });
  }
  return base;
}

export function getBuiltinMcpTemplates(): McpTemplateItem[] {
  const stillwaterMcpPath =
    process.env.STILLWATER_MCP_SCRIPT?.trim() ||
    path.join(resolveProjectRoot(), 'dist-server', 'server', 'mcp.js');
  return [
    {
      id: 'tpl-shadcn',
      name: 'shadcn',
      title: 'shadcn/ui 官方组件库 MCP',
      category: 'UI 与设计',
      description:
        '直连 shadcn/ui 官方及社区 Registry（支持 Origin UI / Magic UI / Aceternity 等多源组件检索与源码安装）。',
      pricingNote: '完全开源免费',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'shadcn@latest', 'mcp'],
      recommendedClients: ['antigravity', 'cursor', 'claude_code', 'codex'],
      docUrl: 'https://ui.shadcn.com/docs/mcp',
    },
    {
      id: 'tpl-21st-magic',
      name: '21st-dev-magic',
      title: '21st.dev (Magic MCP) 12,000+ UI 区块库',
      category: 'UI 与设计',
      description:
        '搜索并拉取 12,000+ 高质感 React / Tailwind / shadcn 组件、营销区块、定价表与品牌 SVG Logo。',
      pricingNote: '含免费额度 · 需 API Key',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@21st-dev/magic@latest'],
      requiredEnv: [
        {
          key: 'API_KEY',
          label: '21st.dev API Key',
          placeholder: '在 21st.dev/magic 控制台生成后填入',
        },
      ],
      recommendedClients: ['antigravity', 'cursor', 'claude_code'],
      docUrl: 'https://21st.dev/magic',
    },
    {
      id: 'tpl-magic-ui',
      name: 'magic-ui',
      title: 'Magic UI 动效与 Bento 组件 MCP',
      category: 'UI 与设计',
      description:
        '专为高质感落地页与微交互打造的 React + Tailwind + Motion 组件数据库，消除通用 AI 模板感。',
      pricingNote: '核心库开源免费',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@magicuidesign/mcp@latest'],
      recommendedClients: ['antigravity', 'cursor', 'claude_code'],
      docUrl: 'https://magicui.design/docs/mcp',
    },
    {
      id: 'tpl-context7',
      name: 'context7',
      title: 'Context7 实时开源文档库 MCP',
      category: '检索与研究',
      description:
        '实时拉取最新版 React 19、Tailwind v4、Vite、Next.js、Supabase 等官方 API 文档与示例代码，避免模型幻觉。',
      pricingNote: '免费免 Key 即用',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@upstash/context7-mcp@latest'],
      recommendedClients: ['antigravity', 'cursor', 'claude_code', 'codex'],
      docUrl: 'https://github.com/upstash/context7',
    },
    {
      id: 'tpl-playwright',
      name: 'playwright',
      title: 'Playwright 官方浏览器自动化 MCP',
      category: '浏览器与桌面自动化',
      description:
        '基于无障碍快照树驱动真实浏览器测试、页面截图与交互验收，适合全自动前端联调。',
      pricingNote: '微软开源免费',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@playwright/mcp@latest'],
      recommendedClients: ['antigravity', 'cursor', 'claude_code', 'codex'],
      docUrl: 'https://github.com/microsoft/playwright-mcp',
    },
    {
      id: 'tpl-sequential-thinking',
      name: 'sequential-thinking',
      title: 'Sequential Thinking 结构化推理 MCP',
      category: '检索与研究',
      description:
        'Anthropic 官方分步推理工具，适合复杂架构设计、多约束规划与根因排查。',
      pricingNote: '官方开源免费',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
      recommendedClients: ['antigravity', 'claude_desktop', 'claude_code', 'cursor'],
      docUrl: 'https://github.com/modelcontextprotocol/servers',
    },
    {
      id: 'tpl-stillwater-deck',
      name: 'stillwater-deck',
      title: '止水台本机只读记忆与总控 MCP',
      category: '本地与效率',
      description:
        '将止水台自身的个人记忆、任务、项目、日报、书签与中转站台账安全只读暴露给任意 AI 客户端。',
      pricingNote: '本机自带 · 零费用',
      transport: 'stdio',
      command: 'node',
      args: [stillwaterMcpPath],
      recommendedClients: ['antigravity', 'claude_desktop', 'claude_code', 'cursor', 'codex'],
    },
  ];
}

// ---------------- Secret Redaction Helpers ----------------

const SECRET_KEY_RE =
  /(key|token|secret|auth|pass|cookie|bearer|private|credential|signature|session)/i;
const SECRET_VALUE_PREFIX_RE =
  /^(sk-|pk-|figd_|fc-|ghp_|gho_|github_pat_|AIza|xox[baprs]-|Bearer\s+|eyJ[A-Za-z0-9_-]{12,})/i;
const INLINE_ARG_SECRET_RE =
  /^(--?[A-Za-z0-9_-]*(?:key|token|secret|pass|auth|cookie)[A-Za-z0-9_-]*=)(.+)$/i;
const PREV_ARG_SECRET_FLAG_RE =
  /^(--?[A-Za-z0-9_-]*(?:api-?key|token|secret|password|auth)|-k)$/i;

export function maskSecretValue(val: string): string {
  const s = String(val ?? '');
  if (!s) return '';
  if (s.length <= 8) return '••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function isSensitiveKv(key: string, value: string, forceSecret = false): boolean {
  if (forceSecret) return true;
  if (SECRET_KEY_RE.test(key)) return true;
  if (SECRET_VALUE_PREFIX_RE.test(value)) return true;
  if (value.length >= 32 && !/\s/.test(value) && !value.startsWith('/') && !value.startsWith('http')) {
    return true;
  }
  return false;
}

export function maskKvRecord(
  rec: Record<string, string> | undefined,
  forceSecret = false
): McpMaskedKv[] {
  if (!rec || typeof rec !== 'object') return [];
  return Object.entries(rec)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rawVal]) => {
      const val = String(rawVal ?? '');
      const secret = isSensitiveKv(key, val, forceSecret);
      return {
        key,
        masked: secret ? maskSecretValue(val) : val,
        isSecret: secret,
      };
    });
}

export function maskArgsPreview(args: string[] | undefined): { preview: string[]; hadSecret: boolean } {
  if (!Array.isArray(args)) return { preview: [], hadSecret: false };
  let hadSecret = false;
  const preview: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i] ?? '');
    const inlineMatch = a.match(INLINE_ARG_SECRET_RE);
    if (inlineMatch) {
      hadSecret = true;
      preview.push(`${inlineMatch[1]}${maskSecretValue(inlineMatch[2])}`);
      continue;
    }
    if (i > 0 && PREV_ARG_SECRET_FLAG_RE.test(String(args[i - 1] ?? ''))) {
      hadSecret = true;
      preview.push(maskSecretValue(a));
      continue;
    }
    if (SECRET_VALUE_PREFIX_RE.test(a)) {
      hadSecret = true;
      preview.push(maskSecretValue(a));
      continue;
    }
    preview.push(a);
  }
  return { preview, hadSecret };
}

export function inferMcpCategory(name: string, entry: RawMcpServerEntry): McpCategory {
  const hay = `${name} ${entry.command || ''} ${(entry.args || []).join(' ')} ${entry.url || entry.serverUrl || ''}`.toLowerCase();
  if (/(kimi-cu|cua-driver|computer-use|browser|playwright|bitbrowser|pinky|nectarlink|phone|chrome|puppeteer)/.test(hay)) {
    return '浏览器与桌面自动化';
  }
  if (/(xcode|rea\b|node_repl|cc-wf-studio|github|git\b|postgres|sqlite|supabase|docker|debug|sentry)/.test(hay)) {
    return '开发与调试';
  }
  if (/(figma|framelink|excalidraw|blender|\brive\b|pencil|shadcn|21st|magic-ui|magicui|mobbin|design|\bui\b)/.test(hay)) {
    return 'UI 与设计';
  }
  if (/(firecrawl|context7|search|tavily|brave|fetch|rag|thinking|memory|wiki|docs)/.test(hay)) {
    return '检索与研究';
  }
  if (/(stillwater|notion|feishu|lark|slack|linear|obsidian|calendar|mail)/.test(hay)) {
    return '本地与效率';
  }
  return '其他';
}

function inferTransport(entry: RawMcpServerEntry): McpTransport {
  const t = String(entry.type || '').toLowerCase();
  if (t === 'sse') return 'sse';
  if (t === 'http' || t === 'streamable-http' || t === 'streamable_http') return 'http';
  if (entry.url || entry.serverUrl) return 'http';
  return 'stdio';
}

// ---------------- Surgical Codex TOML Parser & Editor ----------------

function isBareTomlKey(key: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(key);
}

function formatTomlKey(key: string): string {
  if (isBareTomlKey(key)) return key;
  return `"${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function formatTomlString(val: string): string {
  return `"${String(val)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}"`;
}

function parseTomlHeaderPath(headerContent: string): string[] {
  const parts: string[] = [];
  let i = 0;
  const s = headerContent.trim();
  while (i < s.length) {
    while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '.')) i++;
    if (i >= s.length) break;
    if (s[i] === '"' || s[i] === "'") {
      const q = s[i++];
      let buf = '';
      while (i < s.length && s[i] !== q) {
        if (q === '"' && s[i] === '\\' && i + 1 < s.length) {
          i++;
          buf += s[i++];
        } else {
          buf += s[i++];
        }
      }
      if (i < s.length && s[i] === q) i++;
      parts.push(buf);
    } else {
      let buf = '';
      while (i < s.length && s[i] !== '.') {
        buf += s[i++];
      }
      parts.push(buf.trim());
    }
  }
  return parts;
}

function stripTomlInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inDouble) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
    } else if (inSingle) {
      if (ch === "'") inSingle = false;
    } else {
      if (ch === '"') inDouble = true;
      else if (ch === "'") inSingle = true;
      else if (ch === '#') return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function parseTomlValue(rawVal: string): unknown {
  const v = stripTomlInlineComment(rawVal);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) {
    return v.slice(1, -1);
  }
  if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
    try {
      return JSON.parse(v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    const items: string[] = [];
    let i = 0;
    while (i < inner.length) {
      while (i < inner.length && /[\s,]/.test(inner[i])) i++;
      if (i >= inner.length) break;
      const q = inner[i];
      if (q === '"' || q === "'") {
        i++;
        let buf = '';
        while (i < inner.length && inner[i] !== q) {
          if (q === '"' && inner[i] === '\\' && i + 1 < inner.length) {
            const next = inner[i + 1];
            if (next === 'n') buf += '\n';
            else if (next === 't') buf += '\t';
            else if (next === 'r') buf += '\r';
            else buf += next;
            i += 2;
          } else {
            buf += inner[i++];
          }
        }
        if (i < inner.length && inner[i] === q) i++;
        items.push(buf);
      } else {
        let buf = '';
        while (i < inner.length && inner[i] !== ',') buf += inner[i++];
        items.push(buf.trim());
      }
    }
    return items;
  }
  return v;
}

export function parseCodexTomlMcpServers(content: string): Record<string, RawMcpServerEntry> {
  const servers: Record<string, RawMcpServerEntry> = {};
  const lines = content.split(/\r?\n/);

  let currentServer: string | null = null;
  let currentSubtable: string | null = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const trimmed = lines[idx].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('[') && !trimmed.startsWith('[[')) {
      const closeBracket = trimmed.indexOf(']');
      if (closeBracket !== -1) {
        const parts = parseTomlHeaderPath(trimmed.slice(1, closeBracket));
        if (parts[0] === 'mcp_servers' && parts.length >= 2) {
          currentServer = parts[1];
          currentSubtable = parts.length >= 3 ? parts.slice(2).join('.') : null;
          if (!servers[currentServer]) {
            servers[currentServer] = {};
          }
        } else {
          currentServer = null;
          currentSubtable = null;
        }
        continue;
      }
    }

    if (!currentServer) continue;

    // Parse key = value (with basic multiline array support)
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const rawKey = trimmed.slice(0, eqIdx).trim();
    const key = parseTomlHeaderPath(rawKey)[0] || rawKey;
    let rawVal = trimmed.slice(eqIdx + 1).trim();

    if (rawVal.startsWith('[') && !stripTomlInlineComment(rawVal).endsWith(']')) {
      while (idx + 1 < lines.length && !stripTomlInlineComment(rawVal).endsWith(']')) {
        idx++;
        rawVal += ' ' + lines[idx].trim();
      }
    }

    const parsed = parseTomlValue(rawVal);
    const target = servers[currentServer];
    if (!currentSubtable) {
      target[key] = parsed;
    } else if (currentSubtable === 'env') {
      if (!target.env) target.env = {};
      target.env[key] = String(parsed ?? '');
    } else if (currentSubtable === 'http_headers' || currentSubtable === 'headers') {
      if (!target.http_headers) target.http_headers = {};
      target.http_headers[key] = String(parsed ?? '');
    }
  }

  return servers;
}

interface TomlSectionRange {
  headerParts: string[];
  startLine: number;
  endLine: number; // exclusive
}

function splitTomlSections(lines: string[]): TomlSectionRange[] {
  const ranges: TomlSectionRange[] = [];
  let current: TomlSectionRange | null = null;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('[') && !trimmed.startsWith('[[')) {
      const close = trimmed.indexOf(']');
      if (close !== -1) {
        if (current) current.endLine = i;
        current = {
          headerParts: parseTomlHeaderPath(trimmed.slice(1, close)),
          startLine: i,
          endLine: lines.length,
        };
        ranges.push(current);
      }
    }
  }
  return ranges;
}

export function setCodexTomlServerEnabled(
  content: string,
  serverName: string,
  enabled: boolean
): { updated: string; found: boolean } {
  const lines = content.split(/\r?\n/);
  const sections = splitTomlSections(lines);
  const target = sections.find(
    (s) => s.headerParts.length === 2 && s.headerParts[0] === 'mcp_servers' && s.headerParts[1] === serverName
  );
  if (!target) {
    return { updated: content, found: false };
  }

  let enabledLineIdx = -1;
  for (let i = target.startLine + 1; i < target.endLine; i++) {
    if (/^\s*enabled\s*=/.test(lines[i])) {
      enabledLineIdx = i;
      break;
    }
  }

  if (enabledLineIdx !== -1) {
    lines[enabledLineIdx] = `enabled = ${enabled ? 'true' : 'false'}`;
  } else {
    // Insert right before trailing blank lines of this section
    let insertAt = target.endLine;
    while (insertAt > target.startLine + 1 && lines[insertAt - 1].trim() === '') {
      insertAt--;
    }
    lines.splice(insertAt, 0, `enabled = ${enabled ? 'true' : 'false'}`);
  }

  return { updated: lines.join('\n'), found: true };
}

export function removeCodexTomlServer(content: string, serverName: string): string {
  const lines = content.split(/\r?\n/);
  const sections = splitTomlSections(lines);
  const toRemove = sections.filter(
    (s) => s.headerParts.length >= 2 && s.headerParts[0] === 'mcp_servers' && s.headerParts[1] === serverName
  );
  if (toRemove.length === 0) return content;

  const removeSet = new Set<number>();
  for (const sec of toRemove) {
    for (let i = sec.startLine; i < sec.endLine; i++) {
      removeSet.add(i);
    }
  }

  const kept = lines.filter((_, idx) => !removeSet.has(idx));
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

export function serializeCodexTomlServerBlock(name: string, entry: RawMcpServerEntry): string {
  const key = formatTomlKey(name);
  const out: string[] = [`[mcp_servers.${key}]`];

  const transport = inferTransport(entry);
  if (transport === 'http' || transport === 'sse') {
    const url = entry.url || entry.serverUrl || '';
    if (url) out.push(`url = ${formatTomlString(url)}`);
  } else {
    if (entry.command) out.push(`command = ${formatTomlString(entry.command)}`);
    if (Array.isArray(entry.args)) {
      out.push(`args = [${entry.args.map((a) => formatTomlString(String(a))).join(', ')}]`);
    }
    if (entry.cwd) out.push(`cwd = ${formatTomlString(entry.cwd)}`);
  }

  if (typeof entry.startup_timeout_sec === 'number' && Number.isFinite(entry.startup_timeout_sec)) {
    out.push(`startup_timeout_sec = ${Math.round(entry.startup_timeout_sec)}`);
  } else if (typeof entry.timeout === 'number' && Number.isFinite(entry.timeout)) {
    const secs = entry.timeout > 1000 ? Math.round(entry.timeout / 1000) : Math.round(entry.timeout);
    out.push(`startup_timeout_sec = ${secs}`);
  }

  if (entry.enabled === false || entry.disabled === true) {
    out.push('enabled = false');
  }

  const envObj = entry.env && typeof entry.env === 'object' ? entry.env : null;
  if (envObj && Object.keys(envObj).length > 0) {
    out.push('');
    out.push(`[mcp_servers.${key}.env]`);
    for (const [ek, ev] of Object.entries(envObj)) {
      out.push(`${formatTomlKey(ek)} = ${formatTomlString(String(ev ?? ''))}`);
    }
  }

  const headersObj =
    (entry.http_headers && typeof entry.http_headers === 'object' ? entry.http_headers : null) ||
    (entry.headers && typeof entry.headers === 'object' ? entry.headers : null);
  if (headersObj && Object.keys(headersObj).length > 0) {
    out.push('');
    out.push(`[mcp_servers.${key}.http_headers]`);
    for (const [hk, hv] of Object.entries(headersObj)) {
      out.push(`${formatTomlKey(hk)} = ${formatTomlString(String(hv ?? ''))}`);
    }
  }

  return out.join('\n');
}

export function upsertCodexTomlServer(
  content: string,
  serverName: string,
  entry: RawMcpServerEntry
): string {
  const cleaned = removeCodexTomlServer(content, serverName).trimEnd();
  const block = serializeCodexTomlServerBlock(serverName, entry);
  if (!cleaned) return `${block}\n`;
  return `${cleaned}\n\n${block}\n`;
}

// ---------------- Backup, Atomic Write & Lossless Stash ----------------

interface DisabledStashStore {
  version: 1;
  updatedAt: string;
  entries: Partial<Record<McpClientId, Record<string, { entry: RawMcpServerEntry; disabledAt: string }>>>;
}

let mcpWriteLock: Promise<void> = Promise.resolve();

function withMcpWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = mcpWriteLock.then(fn, fn);
  mcpWriteLock = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function resolveDataDir(options?: McpHubOptions): string {
  return options?.dataDir || path.join(resolveProjectRoot(), 'data');
}

function getStashPath(dataDir: string): string {
  return path.join(dataDir, 'mcp-disabled-stash.json');
}

function getBackupDir(dataDir: string): string {
  return path.join(dataDir, 'mcp-backups');
}

async function atomicWriteFile(filePath: string, content: string, mode?: number): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.stillwater.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, content, { encoding: 'utf8', ...(mode ? { mode } : {}) });
  if (mode) {
    await fs.chmod(tmpPath, mode).catch(() => undefined);
  }
  await fs.rename(tmpPath, filePath);
}

async function backupClientConfig(client: McpClientDef, dataDir: string): Promise<string | null> {
  if (!fsSync.existsSync(client.configPath)) return null;
  const backupDir = getBackupDir(dataDir);
  await fs.mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const ext = client.format === 'toml' ? 'toml' : 'json';
  const backupFile = path.join(backupDir, `${client.id}_${stamp}.${ext}.bak`);
  const raw = await fs.readFile(client.configPath, 'utf8');
  await fs.writeFile(backupFile, raw, { encoding: 'utf8', mode: 0o600 });

  // Prune old backups for this client beyond MAX_BACKUPS_PER_CLIENT
  try {
    const all = (await fs.readdir(backupDir))
      .filter((f) => f.startsWith(`${client.id}_`) && f.endsWith('.bak'))
      .sort();
    if (all.length > MAX_BACKUPS_PER_CLIENT) {
      const toDelete = all.slice(0, all.length - MAX_BACKUPS_PER_CLIENT);
      await Promise.all(toDelete.map((f) => fs.unlink(path.join(backupDir, f)).catch(() => undefined)));
    }
  } catch {
    // non-fatal
  }

  return backupFile;
}

async function readStash(dataDir: string): Promise<DisabledStashStore> {
  const p = getStashPath(dataDir);
  if (!fsSync.existsSync(p)) {
    return { version: 1, updatedAt: new Date().toISOString(), entries: {} };
  }
  try {
    const parsed = JSON.parse(await fs.readFile(p, 'utf8')) as Partial<DisabledStashStore>;
    return {
      version: 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      entries: parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {},
    };
  } catch {
    return { version: 1, updatedAt: new Date().toISOString(), entries: {} };
  }
}

async function writeStash(dataDir: string, stash: DisabledStashStore): Promise<void> {
  stash.updatedAt = new Date().toISOString();
  await atomicWriteFile(getStashPath(dataDir), JSON.stringify(stash, null, 2) + '\n', 0o600);
}

// ---------------- Client Read / Write Primitives ----------------

interface ClientReadResult {
  exists: boolean;
  liveServers: Record<string, RawMcpServerEntry>;
  rawDoc?: Record<string, unknown>;
  rawText?: string;
  parseError?: string;
}

async function readClientRaw(client: McpClientDef): Promise<ClientReadResult> {
  if (!fsSync.existsSync(client.configPath)) {
    return { exists: false, liveServers: {} };
  }
  try {
    const rawText = await fs.readFile(client.configPath, 'utf8');
    if (client.format === 'toml') {
      return {
        exists: true,
        liveServers: parseCodexTomlMcpServers(rawText),
        rawText,
      };
    }
    const rawDoc = JSON.parse(rawText) as Record<string, unknown>;
    const rawMap =
      rawDoc.mcpServers && typeof rawDoc.mcpServers === 'object' && !Array.isArray(rawDoc.mcpServers)
        ? (rawDoc.mcpServers as Record<string, RawMcpServerEntry>)
        : {};
    return {
      exists: true,
      liveServers: rawMap,
      rawDoc,
      rawText,
    };
  } catch (err) {
    return {
      exists: true,
      liveServers: {},
      parseError: err instanceof Error ? err.message : '解析失败',
    };
  }
}

function buildJsonServerEntry(spec: McpServerWriteSpec, existing?: RawMcpServerEntry): RawMcpServerEntry {
  const next: RawMcpServerEntry = {};
  if (spec.transport === 'http' || spec.transport === 'sse') {
    if (spec.url) next.url = spec.url.trim();
    if (spec.transport === 'sse') next.type = 'sse';
    if (spec.headers && Object.keys(spec.headers).length > 0) {
      next.headers = { ...spec.headers };
    }
  } else {
    if (spec.command) next.command = spec.command.trim();
    next.args = Array.isArray(spec.args) ? spec.args.map((a) => String(a)) : [];
    if (spec.cwd?.trim()) next.cwd = spec.cwd.trim();
    if (spec.env && Object.keys(spec.env).length > 0) {
      next.env = { ...spec.env };
    }
  }
  if (typeof spec.timeoutSec === 'number' && spec.timeoutSec > 0) {
    next.timeout = Math.round(spec.timeoutSec * 1000);
  } else if (existing && typeof existing.timeout === 'number') {
    next.timeout = existing.timeout;
  }
  return next;
}

function convertRawEntryForTarget(
  sourceEntry: RawMcpServerEntry,
  targetClient: McpClientDef
): RawMcpServerEntry {
  const clone: RawMcpServerEntry = JSON.parse(JSON.stringify(sourceEntry));
  delete clone.disabled;
  delete clone.enabled;

  if (targetClient.format === 'toml') {
    if (clone.serverUrl && !clone.url) {
      clone.url = clone.serverUrl;
      delete clone.serverUrl;
    }
    if (clone.headers && !clone.http_headers) {
      clone.http_headers = clone.headers;
      delete clone.headers;
    }
    return clone;
  }

  // JSON target
  if (clone.http_headers && !clone.headers) {
    clone.headers = clone.http_headers;
    delete clone.http_headers;
  }
  if (clone.serverUrl && !clone.url) {
    clone.url = clone.serverUrl;
    delete clone.serverUrl;
  }
  if (typeof clone.startup_timeout_sec === 'number' && !clone.timeout) {
    clone.timeout = clone.startup_timeout_sec * 1000;
    delete clone.startup_timeout_sec;
  }
  delete clone.env_vars;
  return clone;
}

function toClientInstance(
  client: McpClientDef,
  entry: RawMcpServerEntry,
  storageSource: 'live' | 'stash' | 'native_disabled'
): McpClientInstance {
  const transport = inferTransport(entry);
  const { preview: argsPreview, hadSecret: argSecret } = maskArgsPreview(entry.args);
  const env = maskKvRecord(entry.env, false);
  const rawHeaders = entry.headers || entry.http_headers;
  const headers = maskKvRecord(rawHeaders, true);
  const hasSecrets =
    argSecret || env.some((e) => e.isSecret) || headers.some((h) => h.isSecret);

  let timeoutSec: number | undefined;
  if (typeof entry.startup_timeout_sec === 'number') {
    timeoutSec = entry.startup_timeout_sec;
  } else if (typeof entry.timeout === 'number') {
    timeoutSec = entry.timeout > 1000 ? Math.round(entry.timeout / 1000) : entry.timeout;
  }

  return {
    clientId: client.id,
    clientLabel: client.label,
    installed: true,
    enabled: storageSource === 'live',
    transport,
    command: entry.command,
    argsPreview,
    url: entry.url || entry.serverUrl,
    cwd: entry.cwd,
    timeoutSec,
    env,
    headers,
    hasSecrets,
    storageSource,
  };
}

// ---------------- Public Hub Operations ----------------

export function validateServerName(name: string): string {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('MCP 服务名称不能为空');
  if (!VALID_SERVER_NAME_RE.test(trimmed)) {
    throw new Error('MCP 服务名称仅支持字母、数字及 . _ - : @，且须以字母或数字开头');
  }
  return trimmed;
}

export async function scanMcpHub(options?: McpHubOptions): Promise<McpHubSnapshot> {
  const clients = resolveMcpClients(options);
  const dataDir = resolveDataDir(options);
  const metaMap = options?.mcpMeta || {};
  const stash = await readStash(dataDir);

  const clientSummaries: McpClientSummary[] = [];
  const serverNames = new Set<string>();
  const instancesByServer = new Map<string, Partial<Record<McpClientId, McpClientInstance>>>();
  const rawByServer = new Map<string, RawMcpServerEntry>();

  for (const client of clients) {
    const readRes = await readClientRaw(client);
    const stashedForClient = stash.entries[client.id] || {};
    let enabledCount = 0;
    let disabledCount = 0;

    // Live entries in client config
    for (const [name, rawEntry] of Object.entries(readRes.liveServers)) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const isNativeDisabled = rawEntry.disabled === true || rawEntry.enabled === false;
      const source: 'live' | 'native_disabled' = isNativeDisabled ? 'native_disabled' : 'live';
      const inst = toClientInstance(client, rawEntry, source);

      if (inst.enabled) enabledCount++;
      else disabledCount++;

      serverNames.add(name);
      if (!instancesByServer.has(name)) instancesByServer.set(name, {});
      instancesByServer.get(name)![client.id] = inst;
      if (!rawByServer.has(name)) rawByServer.set(name, rawEntry);
    }

    // Stashed (paused) entries for JSON clients (if not also live)
    for (const [name, stashItem] of Object.entries(stashedForClient)) {
      if (readRes.liveServers[name]) continue;
      if (!stashItem?.entry) continue;
      const inst = toClientInstance(client, stashItem.entry, 'stash');
      disabledCount++;

      serverNames.add(name);
      if (!instancesByServer.has(name)) instancesByServer.set(name, {});
      instancesByServer.get(name)![client.id] = inst;
      if (!rawByServer.has(name)) rawByServer.set(name, stashItem.entry);
    }

    clientSummaries.push({
      id: client.id,
      label: client.label,
      configPath: client.configPath,
      format: client.format,
      exists: readRes.exists,
      enabledCount,
      disabledCount,
      totalCount: enabledCount + disabledCount,
      ...(readRes.parseError ? { parseError: readRes.parseError } : {}),
    });
  }

  const allClientIds = clients.map((c) => c.id);
  const servers: McpAggregatedServer[] = [];

  for (const name of serverNames) {
    const instMap = instancesByServer.get(name) || {};
    const installedClients: McpClientId[] = [];
    const enabledClients: McpClientId[] = [];
    const disabledClients: McpClientId[] = [];
    const fullInstances = {} as Record<McpClientId, McpClientInstance | null>;

    for (const cid of allClientIds) {
      const inst = instMap[cid] || null;
      fullInstances[cid] = inst;
      if (inst) {
        installedClients.push(cid);
        if (inst.enabled) enabledClients.push(cid);
        else disabledClients.push(cid);
      }
    }

    const primaryClientId = enabledClients[0] || installedClients[0] || allClientIds[0] || 'antigravity';
    const primary = instMap[primaryClientId]!;
    const rawPrimary = rawByServer.get(name) || {};
    const savedMeta = metaMap[name];
    const meta: McpServerMeta = {
      starred: Boolean(savedMeta?.starred),
      category: savedMeta?.category,
      tags: Array.isArray(savedMeta?.tags) ? savedMeta.tags : [],
      note: typeof savedMeta?.note === 'string' ? savedMeta.note : '',
    };

    servers.push({
      name,
      category: meta.category || inferMcpCategory(name, rawPrimary),
      transport: primary.transport,
      primaryClientId,
      commandPreview: primary.command || '',
      argsPreview: primary.argsPreview,
      urlPreview: primary.url,
      envKeys: primary.env,
      headerKeys: primary.headers,
      hasSecrets: installedClients.some((cid) => Boolean(instMap[cid]?.hasSecrets)),
      enabledClients,
      disabledClients,
      installedClients,
      instances: fullInstances,
      meta,
    });
  }

  servers.sort((a, b) => {
    if (a.meta.starred !== b.meta.starred) return a.meta.starred ? -1 : 1;
    if (b.enabledClients.length !== a.enabledClients.length) {
      return b.enabledClients.length - a.enabledClients.length;
    }
    if (b.installedClients.length !== a.installedClients.length) {
      return b.installedClients.length - a.installedClients.length;
    }
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  const enabledInstances = clientSummaries.reduce((acc, c) => acc + c.enabledCount, 0);
  const disabledInstances = clientSummaries.reduce((acc, c) => acc + c.disabledCount, 0);

  return {
    scannedAt: new Date().toISOString(),
    clients: clientSummaries,
    servers,
    templates: getBuiltinMcpTemplates(),
    backupDir: getBackupDir(dataDir),
    totals: {
      uniqueServers: servers.length,
      enabledInstances,
      disabledInstances,
      detectedClients: clientSummaries.filter((c) => c.exists).length,
    },
  };
}

function findClientDef(clients: McpClientDef[], clientId: McpClientId): McpClientDef {
  const found = clients.find((c) => c.id === clientId);
  if (!found) throw new Error(`不支持的客户端 ID: ${clientId}`);
  return found;
}

export async function toggleMcpServerOnClient(
  clientId: McpClientId,
  rawName: string,
  enabled: boolean,
  options?: McpHubOptions
): Promise<{ ok: boolean; clientId: McpClientId; name: string; enabled: boolean; backupPath: string | null }> {
  const name = validateServerName(rawName);
  const clients = resolveMcpClients(options);
  const dataDir = resolveDataDir(options);
  const client = findClientDef(clients, clientId);

  return withMcpWriteLock(async () => {
    const readRes = await readClientRaw(client);
    if (readRes.parseError) {
      throw new Error(`${client.label} 配置文件存在语法错误，已中止写入：${readRes.parseError}`);
    }

    const backupPath = await backupClientConfig(client, dataDir);

    if (client.format === 'toml') {
      const rawText = readRes.rawText || '';
      const { updated, found } = setCodexTomlServerEnabled(rawText, name, enabled);
      if (!found) {
        throw new Error(`在 ${client.label} 中未找到 MCP 服务 "${name}"`);
      }
      await atomicWriteFile(client.configPath, updated);
      return { ok: true, clientId, name, enabled, backupPath };
    }

    // JSON client: lossless stash pause/resume (and clear native `disabled` if present)
    const stash = await readStash(dataDir);
    const clientStash = stash.entries[client.id] || {};
    const doc: Record<string, unknown> = readRes.rawDoc ? { ...readRes.rawDoc } : {};
    const mcpServers: Record<string, RawMcpServerEntry> =
      doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
        ? { ...(doc.mcpServers as Record<string, RawMcpServerEntry>) }
        : {};

    if (!enabled) {
      const liveEntry = mcpServers[name];
      if (!liveEntry) {
        if (clientStash[name]) {
          return { ok: true, clientId, name, enabled: false, backupPath };
        }
        throw new Error(`在 ${client.label} 中未找到 MCP 服务 "${name}"`);
      }
      const cleanEntry: RawMcpServerEntry = { ...liveEntry };
      delete cleanEntry.disabled;
      clientStash[name] = { entry: cleanEntry, disabledAt: new Date().toISOString() };
      stash.entries[client.id] = clientStash;
      delete mcpServers[name];
      doc.mcpServers = mcpServers;
      await writeStash(dataDir, stash);
      await atomicWriteFile(client.configPath, JSON.stringify(doc, null, 2) + '\n');
      return { ok: true, clientId, name, enabled: false, backupPath };
    }

    // Re-enable
    if (mcpServers[name]) {
      const cleanEntry: RawMcpServerEntry = { ...mcpServers[name] };
      delete cleanEntry.disabled;
      delete cleanEntry.enabled;
      mcpServers[name] = cleanEntry;
    } else if (clientStash[name]?.entry) {
      mcpServers[name] = { ...clientStash[name].entry };
      delete clientStash[name];
      stash.entries[client.id] = clientStash;
      await writeStash(dataDir, stash);
    } else {
      throw new Error(`在 ${client.label} 及其停用暂存中均未找到 "${name}"`);
    }

    doc.mcpServers = mcpServers;
    await atomicWriteFile(client.configPath, JSON.stringify(doc, null, 2) + '\n');
    return { ok: true, clientId, name, enabled: true, backupPath };
  });
}

export async function upsertMcpServerToClients(
  spec: McpServerWriteSpec,
  targetClientIds: McpClientId[],
  options?: McpHubOptions & { preserveExistingSecrets?: boolean }
): Promise<{ ok: boolean; name: string; writtenClients: McpClientId[]; backups: Record<string, string | null> }> {
  const name = validateServerName(spec.name);
  if (!Array.isArray(targetClientIds) || targetClientIds.length === 0) {
    throw new Error('请至少选择一个目标客户端');
  }
  if (spec.transport === 'stdio' && !spec.command?.trim()) {
    throw new Error('stdio 类型必须填写启动命令（command）');
  }
  if ((spec.transport === 'http' || spec.transport === 'sse') && !spec.url?.trim()) {
    throw new Error('HTTP/SSE 类型必须填写服务端地址（url）');
  }

  const clients = resolveMcpClients(options);
  const dataDir = resolveDataDir(options);
  const uniqueTargets = [...new Set(targetClientIds)];
  const backups: Record<string, string | null> = {};

  return withMcpWriteLock(async () => {
    const stash = await readStash(dataDir);
    let stashDirty = false;

    for (const cid of uniqueTargets) {
      const client = findClientDef(clients, cid);
      const readRes = await readClientRaw(client);
      if (readRes.parseError) {
        throw new Error(`${client.label} 配置文件存在语法错误，已中止写入：${readRes.parseError}`);
      }

      const existingEntry = readRes.liveServers[name] || stash.entries[cid]?.[name]?.entry;
      const mergedSpec: McpServerWriteSpec = { ...spec };

      // Preserve existing secret values when editing if caller passed blank or masked placeholder
      if (options?.preserveExistingSecrets && existingEntry) {
        if (existingEntry.env && mergedSpec.env) {
          const nextEnv: Record<string, string> = {};
          for (const [k, v] of Object.entries(mergedSpec.env)) {
            if ((v === '' || v.includes('••••')) && existingEntry.env[k] !== undefined) {
              nextEnv[k] = existingEntry.env[k];
            } else {
              nextEnv[k] = v;
            }
          }
          mergedSpec.env = nextEnv;
        }
        const existingHeaders = existingEntry.headers || existingEntry.http_headers;
        if (existingHeaders && mergedSpec.headers) {
          const nextHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(mergedSpec.headers)) {
            if ((v === '' || v.includes('••••')) && existingHeaders[k] !== undefined) {
              nextHeaders[k] = existingHeaders[k];
            } else {
              nextHeaders[k] = v;
            }
          }
          mergedSpec.headers = nextHeaders;
        }
        if (Array.isArray(existingEntry.args) && Array.isArray(mergedSpec.args)) {
          mergedSpec.args = mergedSpec.args.map((a, idx) =>
            a.includes('••••') && existingEntry.args?.[idx] !== undefined ? existingEntry.args[idx] : a
          );
        }
      }

      backups[cid] = await backupClientConfig(client, dataDir);
      const entryObj = buildJsonServerEntry(mergedSpec, existingEntry);

      if (client.format === 'toml') {
        const tomlEntry = convertRawEntryForTarget(entryObj, client);
        const updatedToml = upsertCodexTomlServer(readRes.rawText || '', name, tomlEntry);
        await atomicWriteFile(client.configPath, updatedToml);
      } else {
        const doc: Record<string, unknown> = readRes.rawDoc ? { ...readRes.rawDoc } : {};
        const mcpServers: Record<string, RawMcpServerEntry> =
          doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
            ? { ...(doc.mcpServers as Record<string, RawMcpServerEntry>) }
            : {};
        mcpServers[name] = entryObj;
        doc.mcpServers = mcpServers;
        await atomicWriteFile(client.configPath, JSON.stringify(doc, null, 2) + '\n');
      }

      if (stash.entries[cid]?.[name]) {
        delete stash.entries[cid]![name];
        stashDirty = true;
      }
    }

    if (stashDirty) {
      await writeStash(dataDir, stash);
    }

    return { ok: true, name, writtenClients: uniqueTargets, backups };
  });
}

export async function syncMcpServerAcrossClients(
  rawName: string,
  sourceClientId: McpClientId,
  targetClientIds: McpClientId[],
  options?: McpHubOptions
): Promise<{ ok: boolean; name: string; syncedClients: McpClientId[]; backups: Record<string, string | null> }> {
  const name = validateServerName(rawName);
  const clients = resolveMcpClients(options);
  const dataDir = resolveDataDir(options);
  const sourceClient = findClientDef(clients, sourceClientId);
  const uniqueTargets = [...new Set(targetClientIds)].filter((cid) => cid !== sourceClientId);
  if (uniqueTargets.length === 0) {
    throw new Error('请选择至少一个不同于来源端的目标客户端');
  }

  return withMcpWriteLock(async () => {
    const stash = await readStash(dataDir);
    const sourceRead = await readClientRaw(sourceClient);
    const sourceEntry = sourceRead.liveServers[name] || stash.entries[sourceClientId]?.[name]?.entry;
    if (!sourceEntry) {
      throw new Error(`来源客户端 ${sourceClient.label} 中未找到 "${name}"`);
    }

    const backups: Record<string, string | null> = {};
    let stashDirty = false;

    for (const targetId of uniqueTargets) {
      const targetClient = findClientDef(clients, targetId);
      const targetRead = await readClientRaw(targetClient);
      if (targetRead.parseError) {
        throw new Error(`${targetClient.label} 配置文件存在语法错误，已中止同步：${targetRead.parseError}`);
      }

      backups[targetId] = await backupClientConfig(targetClient, dataDir);
      const converted = convertRawEntryForTarget(sourceEntry, targetClient);

      if (targetClient.format === 'toml') {
        const updatedToml = upsertCodexTomlServer(targetRead.rawText || '', name, converted);
        await atomicWriteFile(targetClient.configPath, updatedToml);
      } else {
        const doc: Record<string, unknown> = targetRead.rawDoc ? { ...targetRead.rawDoc } : {};
        const mcpServers: Record<string, RawMcpServerEntry> =
          doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
            ? { ...(doc.mcpServers as Record<string, RawMcpServerEntry>) }
            : {};
        mcpServers[name] = converted;
        doc.mcpServers = mcpServers;
        await atomicWriteFile(targetClient.configPath, JSON.stringify(doc, null, 2) + '\n');
      }

      if (stash.entries[targetId]?.[name]) {
        delete stash.entries[targetId]![name];
        stashDirty = true;
      }
    }

    if (stashDirty) {
      await writeStash(dataDir, stash);
    }

    return { ok: true, name, syncedClients: uniqueTargets, backups };
  });
}

export async function deleteMcpServerFromClients(
  rawName: string,
  targetClientIds: McpClientId[],
  options?: McpHubOptions
): Promise<{ ok: boolean; name: string; removedClients: McpClientId[]; backups: Record<string, string | null> }> {
  const name = validateServerName(rawName);
  if (!Array.isArray(targetClientIds) || targetClientIds.length === 0) {
    throw new Error('请指定要删除的目标客户端');
  }

  const clients = resolveMcpClients(options);
  const dataDir = resolveDataDir(options);
  const uniqueTargets = [...new Set(targetClientIds)];
  const backups: Record<string, string | null> = {};
  const removedClients: McpClientId[] = [];

  return withMcpWriteLock(async () => {
    const stash = await readStash(dataDir);
    let stashDirty = false;

    for (const cid of uniqueTargets) {
      const client = findClientDef(clients, cid);
      const readRes = await readClientRaw(client);
      if (readRes.parseError) {
        throw new Error(`${client.label} 配置文件存在语法错误，已中止删除：${readRes.parseError}`);
      }

      const existedLive = Boolean(readRes.liveServers[name]);
      const existedStash = Boolean(stash.entries[cid]?.[name]);
      if (!existedLive && !existedStash) continue;

      if (existedLive) {
        backups[cid] = await backupClientConfig(client, dataDir);
        if (client.format === 'toml') {
          const updated = removeCodexTomlServer(readRes.rawText || '', name);
          await atomicWriteFile(client.configPath, updated);
        } else {
          const doc: Record<string, unknown> = readRes.rawDoc ? { ...readRes.rawDoc } : {};
          const mcpServers: Record<string, RawMcpServerEntry> =
            doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
              ? { ...(doc.mcpServers as Record<string, RawMcpServerEntry>) }
              : {};
          delete mcpServers[name];
          doc.mcpServers = mcpServers;
          await atomicWriteFile(client.configPath, JSON.stringify(doc, null, 2) + '\n');
        }
      }

      if (existedStash) {
        delete stash.entries[cid]![name];
        stashDirty = true;
      }

      removedClients.push(cid);
    }

    if (stashDirty) {
      await writeStash(dataDir, stash);
    }

    return { ok: true, name, removedClients, backups };
  });
}
