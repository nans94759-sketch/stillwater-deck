import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mutateStore, readStore, resolveProjectRoot } from './store.js';
import { sanitizeForLlm } from './aiClient.js';
import { scoreCorpusCandidates, type RetrievalCandidate } from './aiAssistant.js';
import {
  createVaultMemoryDoc,
  getPersonalMemoriesForAiContext,
  readPersonalMemoryDetail,
  scanPersonalMemories,
} from './personalMemory.js';
import { getDailyDigestDetail, scanDailyDigests } from './dailyDigest.js';
import { getRelayMonitorState } from './relayMonitor.js';
import { getCachedAiProjects } from './aiProjects.js';
import { invalidateSystemScanCache, scanEgoLiteBookmarks, scanSkills } from './system.js';
import { applyOrganizeProposals } from './aiOrganize.js';
import { detectSuspectedSecret } from '../shared/secretGuard.js';
import { getWeatherForCity } from './weather.js';
import { getCachedWebsiteSnapshots } from './websites.js';
import { computePostingHealth, maskPhoneIfPlain } from '../shared/socialCatalog.js';
import type {
  AiOrganizeDomain,
  AiOrganizeProposalItem,
  ExternalAiConfigResponse,
  ExternalAiCreatedTokenResponse,
  ExternalAiScope,
  ExternalAiScopeMeta,
  ExternalAiTokenSummary,
  ModuleId,
  TaskPriority,
  TaskStatus,
} from '../shared/types.js';

const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'external-ai-config.json');

export const EXTERNAL_AI_SCOPES: ExternalAiScopeMeta[] = [
  {
    id: 'personal_memory',
    label: '个人信息与记忆',
    description: 'Markdown 档案、置顶原则与多源记忆文档（自动脱敏）',
  },
  {
    id: 'tasks_projects',
    label: '任务、项目与工作流',
    description: '任务看板、项目进度里程碑、计划与方法论工作流',
  },
  {
    id: 'daily_digest',
    label: '每日日报',
    description: '本地日报索引与单篇全文阅读',
  },
  {
    id: 'ai_projects',
    label: 'AI 项目雷达',
    description: '已发现本地项目阶段、焦点与近期对话标题',
  },
  {
    id: 'relays',
    label: 'API 中转站与比价',
    description: '站点余额、连通状态与分清晰度/按秒/按次/Token 比价（零明文密钥）',
  },
  {
    id: 'bookmarks',
    label: '网址导航书签',
    description: '已精校分类的 Ego Lite 与自定义书签搜索',
  },
  {
    id: 'skills_assets',
    label: '技能中心与运维环境',
    description: '本地 Skills 清单、网站/服务器只读健康状态与天气',
  },
  {
    id: 'social_accounts',
    label: '社媒矩阵（脱敏）',
    description: '平台分布、更新健康度与粉丝趋势（强制打码手机与邮箱，零密码）',
  },
  {
    id: 'write_organize',
    label: '受控写入与整理（默认关闭）',
    description: '允许外部 Agent 新增任务、备忘、网址、记忆，及批量更新分类与中文简介；严禁读写密码/密钥',
  },
];

export const ALL_EXTERNAL_AI_SCOPE_IDS: ExternalAiScope[] = EXTERNAL_AI_SCOPES.map((s) => s.id);

export const DEFAULT_MCP_SCOPES: ExternalAiScope[] = [
  'personal_memory',
  'tasks_projects',
  'daily_digest',
  'ai_projects',
  'relays',
  'bookmarks',
  'skills_assets',
];

const VALID_SCOPE_SET = new Set<string>(ALL_EXTERNAL_AI_SCOPE_IDS);

interface StoredExternalAiToken {
  id: string;
  name: string;
  prefix: string;
  tokenHash: string;
  scopes: ExternalAiScope[];
  enabled: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  callCount: number;
}

interface StoredExternalAiConfig {
  httpEnabled: boolean;
  mcpAllowedScopes: ExternalAiScope[];
  tokens: StoredExternalAiToken[];
}

export class ExternalAiAccessError extends Error {
  statusCode: number;
  code: string;
  requiredScope?: ExternalAiScope;

  constructor(statusCode: number, code: string, message: string, requiredScope?: ExternalAiScope) {
    super(message);
    this.name = 'ExternalAiAccessError';
    this.statusCode = statusCode;
    this.code = code;
    this.requiredScope = requiredScope;
  }
}

let configWriteQueue: Promise<void> = Promise.resolve();

export function sanitizeScopes(input: unknown, fallback: ExternalAiScope[] = []): ExternalAiScope[] {
  if (!Array.isArray(input)) return [...fallback];
  const dedup = new Set<ExternalAiScope>();
  for (const item of input) {
    const val = String(item || '').trim();
    if (VALID_SCOPE_SET.has(val)) {
      dedup.add(val as ExternalAiScope);
    }
  }
  return Array.from(dedup);
}

export function hashExternalAiToken(plaintext: string): string {
  return crypto.createHash('sha256').update(plaintext, 'utf-8').digest('hex');
}

function makeTokenPrefix(plaintext: string): string {
  if (plaintext.length <= 14) return `${plaintext.slice(0, 6)}****`;
  return `${plaintext.slice(0, 10)}****${plaintext.slice(-4)}`;
}

function maskEmailAddress(raw: string): string {
  const s = (raw || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return s ? '***' : '';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

/**
 * Defense-in-depth redaction applied to EVERY string returned to external AI clients.
 * Extends sanitizeForLlm with Stillwater/NewAPI/BYY/ZIKL token prefixes.
 */
export function redactTextForExternalAi(input: string): string {
  if (!input) return '';
  return sanitizeForLlm(input)
    .replace(/\b(?:nap|sc_live|sc_test|sw_ro)_[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_TOKEN]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\b(?:xoxb|xoxp|xoxa|xoxr)-[A-Za-z0-9-]{16,}\b/g, '[REDACTED_TOKEN]');
}

export function deepRedactForExternalAi<T>(value: T): T {
  if (typeof value === 'string') {
    return redactTextForExternalAi(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepRedactForExternalAi(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Never leak raw secret field names even if accidentally present
      if (/^(apiKey|accessToken|tokenHash|password|secret|privateKey)$/i.test(k)) {
        continue;
      }
      out[k] = deepRedactForExternalAi(v);
    }
    return out as T;
  }
  return value;
}

async function readRawConfig(): Promise<StoredExternalAiConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredExternalAiConfig>;
    return {
      httpEnabled: parsed.httpEnabled !== false,
      mcpAllowedScopes: Array.isArray(parsed.mcpAllowedScopes)
        ? sanitizeScopes(parsed.mcpAllowedScopes)
        : [...DEFAULT_MCP_SCOPES],
      tokens: Array.isArray(parsed.tokens)
        ? parsed.tokens
            .filter((t) => t && typeof t.id === 'string' && typeof t.tokenHash === 'string')
            .map((t) => ({
              id: t.id,
              name: String(t.name || '未命名只读令牌').trim(),
              prefix: String(t.prefix || 'sw_ro_****'),
              tokenHash: t.tokenHash,
              scopes: sanitizeScopes(t.scopes),
              enabled: t.enabled !== false,
              createdAt: String(t.createdAt || new Date().toISOString()),
              lastUsedAt: typeof t.lastUsedAt === 'string' ? t.lastUsedAt : null,
              callCount: Number(t.callCount) || 0,
            }))
        : [],
    };
  } catch {
    return {
      httpEnabled: true,
      mcpAllowedScopes: [...DEFAULT_MCP_SCOPES],
      tokens: [],
    };
  }
}

async function writeRawConfig(config: StoredExternalAiConfig): Promise<void> {
  configWriteQueue = configWriteQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${CONFIG_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(config, null, 2), { encoding: 'utf-8', mode: 0o600 });
    await fs.chmod(tmp, 0o600).catch(() => undefined);
    await fs.rename(tmp, CONFIG_PATH);
  });
  await configWriteQueue;
}

function toTokenSummary(t: StoredExternalAiToken): ExternalAiTokenSummary {
  return {
    id: t.id,
    name: t.name,
    prefix: t.prefix,
    scopes: t.scopes,
    enabled: t.enabled,
    createdAt: t.createdAt,
    lastUsedAt: t.lastUsedAt,
    callCount: t.callCount,
  };
}

export function getMcpCompiledScriptPath(): string {
  return (
    process.env.STILLWATER_MCP_SCRIPT?.trim() ||
    path.join(PROJECT_ROOT, 'dist-server', 'server', 'mcp.js')
  );
}

export function getMcpInstallSpec(): {
  command: string;
  args: string[];
  env?: Record<string, string>;
} {
  const mcpScriptPath = getMcpCompiledScriptPath();
  const mcpNodeBin = process.env.STILLWATER_NODE_BIN?.trim() || 'node';
  const dataRootEnv = process.env.STILLWATER_DATA_ROOT?.trim();
  return {
    command: mcpNodeBin,
    args: [mcpScriptPath],
    ...(dataRootEnv ? { env: { STILLWATER_DATA_ROOT: dataRootEnv } } : {}),
  };
}

export async function getExternalAiConfigForUi(port = 4318): Promise<ExternalAiConfigResponse> {
  const cfg = await readRawConfig();
  const httpBaseUrl = `http://127.0.0.1:${port}/api/v1/ai`;
  const openApiUrl = `${httpBaseUrl}/openapi.json`;
  const mcpScriptPath = getMcpCompiledScriptPath();
  const mcpNodeBin = process.env.STILLWATER_NODE_BIN?.trim() || 'node';
  const dataRootEnv = process.env.STILLWATER_DATA_ROOT?.trim();
  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'stillwater-deck': {
          command: mcpNodeBin,
          args: [mcpScriptPath],
          ...(dataRootEnv ? { env: { STILLWATER_DATA_ROOT: dataRootEnv } } : {}),
        },
      },
    },
    null,
    2
  );
  return {
    httpEnabled: cfg.httpEnabled,
    mcpAllowedScopes: cfg.mcpAllowedScopes,
    availableScopes: EXTERNAL_AI_SCOPES,
    tokens: cfg.tokens.map(toTokenSummary),
    httpBaseUrl,
    openApiUrl,
    mcpScriptPath,
    mcpConfigSnippet,
  };
}

export async function updateExternalAiConfig(patch: {
  httpEnabled?: boolean;
  mcpAllowedScopes?: ExternalAiScope[];
}): Promise<ExternalAiConfigResponse> {
  const cfg = await readRawConfig();
  if (typeof patch.httpEnabled === 'boolean') {
    cfg.httpEnabled = patch.httpEnabled;
  }
  if (Array.isArray(patch.mcpAllowedScopes)) {
    cfg.mcpAllowedScopes = sanitizeScopes(patch.mcpAllowedScopes);
  }
  await writeRawConfig(cfg);
  return getExternalAiConfigForUi();
}

export async function createExternalAiToken(input: {
  name: string;
  scopes: ExternalAiScope[];
}): Promise<ExternalAiCreatedTokenResponse> {
  const name = (input.name || '').trim();
  if (!name) {
    throw new ExternalAiAccessError(400, 'INVALID_NAME', '令牌名称不能为空');
  }
  const scopes = sanitizeScopes(input.scopes);
  if (scopes.length === 0) {
    throw new ExternalAiAccessError(400, 'EMPTY_SCOPES', '请至少勾选一个允许读取的模块范围');
  }

  const plaintextToken = `sw_ro_${crypto.randomBytes(24).toString('hex')}`;
  const record: StoredExternalAiToken = {
    id: `aitok-${crypto.randomBytes(4).toString('hex')}`,
    name,
    prefix: makeTokenPrefix(plaintextToken),
    tokenHash: hashExternalAiToken(plaintextToken),
    scopes,
    enabled: true,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    callCount: 0,
  };

  const cfg = await readRawConfig();
  cfg.tokens.unshift(record);
  await writeRawConfig(cfg);

  return {
    token: toTokenSummary(record),
    plaintextToken,
  };
}

export async function updateExternalAiToken(
  id: string,
  patch: { name?: string; scopes?: ExternalAiScope[]; enabled?: boolean }
): Promise<ExternalAiTokenSummary> {
  const cfg = await readRawConfig();
  const idx = cfg.tokens.findIndex((t) => t.id === id);
  if (idx === -1) {
    throw new ExternalAiAccessError(404, 'TOKEN_NOT_FOUND', '令牌不存在');
  }
  const prev = cfg.tokens[idx];
  const nextScopes = Array.isArray(patch.scopes) ? sanitizeScopes(patch.scopes) : prev.scopes;
  if (nextScopes.length === 0) {
    throw new ExternalAiAccessError(400, 'EMPTY_SCOPES', '请至少保留一个允许读取的模块范围');
  }
  cfg.tokens[idx] = {
    ...prev,
    name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : prev.name,
    scopes: nextScopes,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
  };
  await writeRawConfig(cfg);
  return toTokenSummary(cfg.tokens[idx]);
}

export async function deleteExternalAiToken(id: string): Promise<void> {
  const cfg = await readRawConfig();
  cfg.tokens = cfg.tokens.filter((t) => t.id !== id);
  await writeRawConfig(cfg);
}

export async function authenticateExternalAiBearer(
  authHeader: string | undefined
): Promise<{ token: ExternalAiTokenSummary; allowedScopes: Set<ExternalAiScope> }> {
  const cfg = await readRawConfig();
  if (!cfg.httpEnabled) {
    throw new ExternalAiAccessError(
      403,
      'HTTP_API_DISABLED',
      '止水台外部只读 HTTP API 已关闭，可在「AI 接入」面板重新开启'
    );
  }
  const raw = (authHeader || '').trim();
  const match = raw.match(/^Bearer\s+(.+)$/i);
  const candidate = match ? match[1].trim() : '';
  if (!candidate || !candidate.startsWith('sw_ro_')) {
    throw new ExternalAiAccessError(
      401,
      'UNAUTHORIZED',
      '缺少有效的只读 Bearer Token（格式：Authorization: Bearer sw_ro_...）'
    );
  }

  const candidateHashBuf = Buffer.from(hashExternalAiToken(candidate), 'hex');
  const matched = cfg.tokens.find((t) => {
    const storedBuf = Buffer.from(t.tokenHash, 'hex');
    if (storedBuf.length !== candidateHashBuf.length) return false;
    return crypto.timingSafeEqual(storedBuf, candidateHashBuf);
  });

  if (!matched) {
    throw new ExternalAiAccessError(401, 'INVALID_TOKEN', '无效或已吊销的只读令牌');
  }
  if (!matched.enabled) {
    throw new ExternalAiAccessError(403, 'TOKEN_DISABLED', '该只读令牌已被停用');
  }

  // Non-blocking audit counter update
  matched.lastUsedAt = new Date().toISOString();
  matched.callCount += 1;
  void writeRawConfig(cfg).catch(() => undefined);

  return {
    token: toTokenSummary(matched),
    allowedScopes: new Set<ExternalAiScope>(matched.scopes),
  };
}

export async function getMcpEffectiveScopes(envScopesRaw?: string): Promise<Set<ExternalAiScope>> {
  const cfg = await readRawConfig();
  const base = new Set<ExternalAiScope>(cfg.mcpAllowedScopes);
  const raw = (envScopesRaw ?? process.env.STILLWATER_SCOPES ?? '').trim();
  if (!raw) return base;
  const requested = sanitizeScopes(raw.split(',').map((x) => x.trim()));
  return new Set<ExternalAiScope>(requested.filter((s) => base.has(s)));
}

function requireScope(allowedScopes: Set<ExternalAiScope>, scope: ExternalAiScope): void {
  if (!allowedScopes.has(scope)) {
    const meta = EXTERNAL_AI_SCOPES.find((s) => s.id === scope);
    throw new ExternalAiAccessError(
      403,
      'SCOPE_FORBIDDEN',
      `当前凭证未授权访问「${meta?.label || scope}」模块（需要权限：${scope}）`,
      scope
    );
  }
}

function formatLocalYmd(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// =========================================================================
// Shared Read-Only Query Operations (used by BOTH HTTP API & MCP Server)
// =========================================================================

export async function readStillwaterOverview(allowedScopes: Set<ExternalAiScope>) {
  const store = await readStore();
  const overview: Record<string, unknown> = {
    deckName: store.settings.deckName || '止水台',
    date: formatLocalYmd(),
    readOnly: true,
    grantedScopes: Array.from(allowedScopes),
  };

  if (allowedScopes.has('personal_memory')) {
    const mem = await getPersonalMemoriesForAiContext(store.settings, 1200).catch(() => null);
    overview.personalMemory = mem
      ? {
          totalDocs: mem.allDocs.length,
          pinnedPrinciples: mem.pinnedSnippets.map((p) => ({
            title: p.title,
            source: p.sourceLabel,
            excerpt: p.content.slice(0, 450),
          })),
        }
      : null;
  }

  if (allowedScopes.has('tasks_projects')) {
    const counts = {
      todo: store.tasks.filter((t) => t.status === 'todo').length,
      in_progress: store.tasks.filter((t) => t.status === 'in_progress').length,
      done: store.tasks.filter((t) => t.status === 'done').length,
      backlog: store.tasks.filter((t) => t.status === 'backlog').length,
    };
    const activeTasks = store.tasks
      .filter((t) => t.status === 'in_progress' || t.status === 'todo')
      .slice(0, 12)
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        tag: t.tag,
        dueDate: t.dueDate,
      }));
    overview.tasks = { total: store.tasks.length, counts, activeTasks };
    overview.projects = store.projects.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      status: p.status,
      doneMilestones: p.milestones.filter((m) => m.done).length,
      totalMilestones: p.milestones.length,
      summary: p.summary,
    }));
  }

  if (allowedScopes.has('daily_digest')) {
    const dig = await scanDailyDigests().catch(() => null);
    overview.dailyDigest = dig
      ? {
          totalIssues: dig.issues.length,
          latest: dig.issues.slice(0, 3).map((d) => ({
            id: d.id,
            date: d.date,
            title: d.title,
            actionPreview: d.actionPreview.slice(0, 5),
          })),
        }
      : null;
  }

  if (allowedScopes.has('relays')) {
    const relays = await getRelayMonitorState().catch(() => null);
    overview.relays = relays
      ? {
          totals: relays.totals,
          stations: relays.providers.map((p) => ({
            id: p.config.id,
            name: p.config.name,
            protocol: p.config.protocol,
            reachable: p.snapshot?.reachable ?? false,
            balanceRmb: p.snapshot?.balanceRmb ?? null,
            rawBalanceDisplay: p.snapshot?.rawBalanceDisplay ?? '',
            modelCount: p.snapshot?.modelCount ?? 0,
          })),
        }
      : null;
  }

  if (allowedScopes.has('ai_projects')) {
    const ai = await getCachedAiProjects().catch(() => null);
    overview.aiProjects = ai
      ? {
          totals: ai.totals,
          active: ai.projects
            .filter((p) => !p.isScratch && p.stage === 'active')
            .slice(0, 8)
            .map((p) => ({
              name: p.name,
              stageLabel: p.stageLabel,
              totalConversations: p.totalConversations,
              latestSummary: p.latestSummary,
            })),
        }
      : null;
  }

  if (allowedScopes.has('skills_assets')) {
    const city =
      store.settings.savedCities.find((c) => c.id === store.settings.activeCityId) ??
      store.settings.savedCities[0];
    const [weather, websitesData] = await Promise.all([
      city ? getWeatherForCity(city).catch(() => null) : Promise.resolve(null),
      getCachedWebsiteSnapshots().catch(() => null),
    ]);
    const wsMap = websitesData?.snapshots ?? {};
    overview.environment = {
      weather: weather
        ? {
            city: weather.city.name,
            temperature: weather.current.temperature,
            feelsLike: weather.current.apparentTemperature,
          }
        : null,
      websites: store.websites.map((w) => ({
        name: w.name,
        url: w.url,
        online: wsMap[w.id]?.online ?? null,
      })),
    };
  }

  if (allowedScopes.has('social_accounts')) {
    overview.socialAccounts = {
      total: store.socialAccounts.length,
      byStatus: {
        active: store.socialAccounts.filter((a) => a.status === 'active').length,
        warming: store.socialAccounts.filter((a) => a.status === 'warming').length,
        paused: store.socialAccounts.filter((a) => a.status === 'paused').length,
        restricted: store.socialAccounts.filter((a) => a.status === 'restricted').length,
      },
    };
  }

  return deepRedactForExternalAi(overview);
}

export async function searchStillwaterReadOnly(
  allowedScopes: Set<ExternalAiScope>,
  options: { query: string; scopes?: ExternalAiScope[]; limit?: number }
) {
  const query = (options.query || '').trim();
  if (!query) {
    throw new ExternalAiAccessError(400, 'EMPTY_QUERY', '搜索关键词不能为空');
  }
  const limit = Math.max(1, Math.min(30, Number(options.limit) || 12));
  const requested = options.scopes && options.scopes.length > 0
    ? sanitizeScopes(options.scopes)
    : Array.from(allowedScopes);
  const effective = new Set<ExternalAiScope>(requested.filter((s) => allowedScopes.has(s)));
  if (effective.size === 0) {
    throw new ExternalAiAccessError(403, 'SCOPE_FORBIDDEN', '请求的搜索范围未获授权');
  }

  const store = await readStore();
  const candidates: RetrievalCandidate[] = [];

  if (effective.has('personal_memory')) {
    const mem = await getPersonalMemoriesForAiContext(store.settings, 1500).catch(() => null);
    for (const doc of mem?.allDocs ?? []) {
      candidates.push({
        module: 'personal_memory',
        moduleLabel: '个人信息与记忆',
        title: doc.title,
        text: `${doc.sourceLabel} ${doc.category} ${doc.content.slice(0, 1200)}`,
        boost: 1.5,
      });
    }
  }

  if (effective.has('tasks_projects')) {
    for (const t of store.tasks) {
      candidates.push({
        module: 'tasks',
        moduleLabel: '任务看板',
        title: t.title,
        text: `id:${t.id} 状态:${t.status} 优先级:${t.priority} 类型:${t.tag} 截止:${t.dueDate} 备注:${t.notes}`,
        boost: t.status === 'in_progress' ? 1.2 : 0.4,
      });
    }
    for (const p of store.projects) {
      candidates.push({
        module: 'progress',
        moduleLabel: '项目进度',
        title: p.name,
        text: `分类:${p.category} 状态:${p.status} 概要:${p.summary} 里程碑:${p.milestones
          .map((m) => `${m.done ? '✓' : '○'}${m.title}`)
          .join(',')}`,
        boost: 1.0,
      });
    }
    for (const wf of store.workflows) {
      candidates.push({
        module: 'workflows',
        moduleLabel: '方法论与工作流',
        title: wf.title,
        text: `${wf.category} ${wf.summary} ${wf.triggerContext} ${wf.steps.map((s) => s.text).join(' ')}`,
      });
    }
  }

  if (effective.has('daily_digest')) {
    const dig = await scanDailyDigests().catch(() => null);
    for (const issue of (dig?.issues ?? []).slice(0, 20)) {
      candidates.push({
        module: 'daily_digest',
        moduleLabel: '每日日报',
        title: `${issue.date} ${issue.title}`,
        text: `${issue.preview} 行动点:${issue.actionPreview.join(' ; ')}`,
      });
    }
  }

  if (effective.has('ai_projects')) {
    const ai = await getCachedAiProjects().catch(() => null);
    for (const proj of (ai?.projects ?? []).filter((p) => !p.isScratch).slice(0, 60)) {
      candidates.push({
        module: 'ai_projects',
        moduleLabel: 'AI 项目雷达',
        title: proj.name,
        text: `${proj.stageLabel} 焦点:${proj.latestSummary} 对话:${proj.recentConversations
          .slice(0, 4)
          .map((c) => c.title)
          .join(' | ')}`,
      });
    }
  }

  if (effective.has('relays')) {
    const relays = await getRelayMonitorState().catch(() => null);
    for (const p of relays?.providers ?? []) {
      const topModels = (p.snapshot?.modelPrices ?? [])
        .slice(0, 25)
        .map((m) => {
          const v = m.variant ? `(${m.variant})` : '';
          const cost =
            m.perSecondRmb !== undefined
              ? `¥${m.perSecondRmb}/秒(5秒¥${m.perCallRmb})`
              : m.pricingType === 'per_call'
                ? `¥${m.perCallRmb}/${m.priceUnit || '次'}`
                : `入¥${m.inputRmbPerM}/出¥${m.outputRmbPerM}`;
          return `${m.modelId}${v}:${cost}`;
        })
        .join(' ; ');
      candidates.push({
        module: 'api_relays',
        moduleLabel: 'API 中转站',
        title: p.config.name,
        text: `协议:${p.config.protocol} 域名:${p.config.baseUrl} 余额:${p.snapshot?.rawBalanceDisplay || '未知'} 模型数:${p.snapshot?.modelCount || 0} 标价:${topModels}`,
      });
    }
  }

  if (effective.has('bookmarks')) {
    const bm = await scanEgoLiteBookmarks(store.bookmarkMeta, store.customBookmarks).catch(() => null);
    for (const b of bm?.bookmarks ?? []) {
      candidates.push({
        module: 'bookmarks',
        moduleLabel: '网址导航',
        title: b.name,
        text: `${b.topCategory}/${b.subCategory} ${b.domain} ${b.url} ${b.summary}`,
      });
    }
  }

  if (effective.has('skills_assets')) {
    const skills = await scanSkills(store.skillMeta).catch(() => []);
    for (const s of skills.slice(0, 200)) {
      candidates.push({
        module: 'skills',
        moduleLabel: '技能中心',
        title: s.name,
        text: `${s.source} ${s.description}`,
      });
    }
  }

  if (effective.has('social_accounts')) {
    for (const acc of store.socialAccounts) {
      candidates.push({
        module: 'social_accounts',
        moduleLabel: '社媒矩阵',
        title: `${acc.project} / ${acc.platform} · ${acc.nickname}`,
        text: `状态:${acc.status} 定位:${acc.role} 粉丝:${acc.followers} 登录端:${acc.loginApp} 备注:${acc.note}`,
      });
    }
  }

  const hits = scoreCorpusCandidates(query, candidates, limit).map((h) => ({
    module: h.module as ModuleId,
    moduleLabel: h.moduleLabel,
    title: h.title,
    snippet: h.text.slice(0, 420),
    score: Math.round(h.score * 100) / 100,
  }));

  return deepRedactForExternalAi({
    query,
    searchedScopes: Array.from(effective),
    totalHits: hits.length,
    hits,
  });
}

export async function readStillwaterTasks(
  allowedScopes: Set<ExternalAiScope>,
  options: { status?: string; priority?: string; tag?: string; query?: string; limit?: number } = {}
) {
  requireScope(allowedScopes, 'tasks_projects');
  const store = await readStore();
  const q = (options.query || '').trim().toLowerCase();
  const projectMap = new Map(store.projects.map((p) => [p.id, p.name]));

  let items = store.tasks.filter((t) => {
    if (options.status && options.status !== 'all' && t.status !== options.status) return false;
    if (options.priority && options.priority !== 'all' && t.priority !== options.priority) return false;
    if (options.tag && options.tag !== 'all' && t.tag !== options.tag) return false;
    if (q) {
      const hay = `${t.title} ${t.tag} ${t.notes} ${projectMap.get(t.projectId) || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const limit = Math.max(1, Math.min(200, Number(options.limit) || 100));
  const totalMatched = items.length;
  items = items.slice(0, limit);

  return deepRedactForExternalAi({
    total: store.tasks.length,
    totalMatched,
    counts: {
      todo: store.tasks.filter((t) => t.status === 'todo').length,
      in_progress: store.tasks.filter((t) => t.status === 'in_progress').length,
      done: store.tasks.filter((t) => t.status === 'done').length,
      backlog: store.tasks.filter((t) => t.status === 'backlog').length,
    },
    tasks: items.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      tag: t.tag,
      projectName: projectMap.get(t.projectId) || '',
      dueDate: t.dueDate,
      completedAt: t.completedAt || '',
      notes: t.notes,
      updatedAt: t.updatedAt,
    })),
  });
}

export async function readStillwaterProjects(
  allowedScopes: Set<ExternalAiScope>,
  options: { includeWorkflows?: boolean; includePlans?: boolean } = {}
) {
  requireScope(allowedScopes, 'tasks_projects');
  const store = await readStore();
  const payload: Record<string, unknown> = {
    projects: store.projects.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      status: p.status,
      targetDate: p.targetDate,
      summary: p.summary,
      milestones: p.milestones,
      updatedAt: p.updatedAt,
    })),
  };
  if (options.includePlans !== false) {
    payload.plans = store.plans;
  }
  if (options.includeWorkflows !== false) {
    payload.workflows = store.workflows;
  }
  return deepRedactForExternalAi(payload);
}

export async function readStillwaterMemoriesList(
  allowedScopes: Set<ExternalAiScope>,
  options: { category?: string; query?: string } = {}
) {
  requireScope(allowedScopes, 'personal_memory');
  const store = await readStore();
  const snap = await scanPersonalMemories(store.settings);
  const q = (options.query || '').trim().toLowerCase();
  const cat = (options.category || '').trim().toLowerCase();

  const docs = snap.docs
    .filter((d) => {
      if (cat && !d.category.toLowerCase().includes(cat)) return false;
      if (q) {
        const hay = `${d.title} ${d.category} ${d.tags.join(' ')} ${d.preview}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((d) => ({
      id: d.id,
      slug: d.slug,
      title: d.title,
      category: d.category,
      source: d.source,
      sourceLabel: d.sourceLabel,
      pinnedForAi: d.pinnedForAi,
      tags: d.tags,
      preview: d.preview,
      charCount: d.charCount,
      updatedAt: d.updatedAt,
    }));

  return deepRedactForExternalAi({
    totals: snap.totals,
    docs,
  });
}

export async function readStillwaterMemoryDoc(
  allowedScopes: Set<ExternalAiScope>,
  idOrSlug: string
) {
  requireScope(allowedScopes, 'personal_memory');
  const needle = (idOrSlug || '').trim();
  if (!needle) {
    throw new ExternalAiAccessError(400, 'MISSING_DOC_ID', '请提供记忆文档 id 或 slug');
  }
  const store = await readStore();
  const snap = await scanPersonalMemories(store.settings);
  const matched = snap.docs.find(
    (d) =>
      d.id === needle ||
      d.slug === needle ||
      d.title.toLowerCase() === needle.toLowerCase()
  );
  if (!matched) {
    throw new ExternalAiAccessError(404, 'MEMORY_NOT_FOUND', `未找到记忆文档：${needle}`);
  }
  const detail = await readPersonalMemoryDetail(matched.id, store.settings);
  if (!detail) {
    throw new ExternalAiAccessError(404, 'MEMORY_NOT_FOUND', `记忆文档无法读取：${needle}`);
  }
  return deepRedactForExternalAi({
    id: detail.id,
    slug: detail.slug,
    title: detail.title,
    category: detail.category,
    sourceLabel: detail.sourceLabel,
    pinnedForAi: detail.pinnedForAi,
    tags: detail.tags,
    updatedAt: detail.updatedAt,
    content: detail.content,
  });
}

export async function readStillwaterDigestsList(
  allowedScopes: Set<ExternalAiScope>,
  options: { limit?: number } = {}
) {
  requireScope(allowedScopes, 'daily_digest');
  const limit = Math.max(1, Math.min(60, Number(options.limit) || 15));
  const snap = await scanDailyDigests();
  return deepRedactForExternalAi({
    total: snap.issues.length,
    issues: snap.issues.slice(0, limit).map((i) => ({
      id: i.id,
      date: i.date,
      title: i.title,
      preview: i.preview,
      actionPreview: i.actionPreview,
      charCount: i.charCount,
    })),
  });
}

export async function readStillwaterDigestDoc(
  allowedScopes: Set<ExternalAiScope>,
  idOrDate: string
) {
  requireScope(allowedScopes, 'daily_digest');
  const needle = (idOrDate || '').trim();
  if (!needle) {
    throw new ExternalAiAccessError(400, 'MISSING_DIGEST_ID', '请提供日报 id 或日期（YYYY-MM-DD）');
  }
  const snap = await scanDailyDigests();
  const matched =
    needle === 'latest'
      ? snap.issues[0]
      : snap.issues.find((i) => i.id === needle || i.date === needle);
  if (!matched) {
    throw new ExternalAiAccessError(404, 'DIGEST_NOT_FOUND', `未找到日报：${needle}`);
  }
  const detail = await getDailyDigestDetail(matched.id);
  if (!detail) {
    throw new ExternalAiAccessError(404, 'DIGEST_NOT_FOUND', `日报详情读取失败：${needle}`);
  }
  return deepRedactForExternalAi({
    id: detail.id,
    date: detail.date,
    title: detail.title,
    charCount: detail.charCount,
    content: detail.rawMarkdown,
  });
}

export async function readStillwaterRelays(
  allowedScopes: Set<ExternalAiScope>,
  options: { modelQuery?: string; pricingType?: string; limit?: number } = {}
) {
  requireScope(allowedScopes, 'relays');
  const payload = await getRelayMonitorState();
  const mq = (options.modelQuery || '').trim().toLowerCase();
  const tokens = mq ? mq.split(/\s+/).filter(Boolean) : [];
  const pType = (options.pricingType || 'all').trim();
  const limit = Math.max(1, Math.min(150, Number(options.limit) || 50));

  const matchedPrices: Array<{
    modelId: string;
    variant?: string;
    providerName: string;
    pricingType: string;
    priceUnit?: string;
    perSecondRmb?: number;
    perCallRmb?: number;
    inputRmbPerM?: number;
    outputRmbPerM?: number;
    groupName?: string;
    source: string;
    sortCost: number;
  }> = [];

  for (const p of payload.providers) {
    for (const mp of p.snapshot?.modelPrices ?? []) {
      if (pType !== 'all' && mp.pricingType !== pType) continue;
      if (tokens.length > 0) {
        const hay = `${mp.modelId} ${mp.variant || ''} ${mp.groupName || ''} ${mp.providerName}`.toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) continue;
      }
      const sortCost =
        mp.pricingType === 'per_call'
          ? mp.perCallRmb ?? 999999
          : (mp.inputRmbPerM ?? 999999) + (mp.outputRmbPerM ?? 0) * 0.5;
      matchedPrices.push({
        modelId: mp.modelId,
        variant: mp.variant,
        providerName: mp.providerName,
        pricingType: mp.perSecondRmb !== undefined ? 'per_second' : mp.pricingType,
        priceUnit: mp.priceUnit,
        perSecondRmb: mp.perSecondRmb,
        perCallRmb: mp.perCallRmb,
        inputRmbPerM: mp.inputRmbPerM,
        outputRmbPerM: mp.outputRmbPerM,
        groupName: mp.groupName,
        source: mp.source,
        sortCost,
      });
    }
  }
  matchedPrices.sort((a, b) => a.sortCost - b.sortCost);

  return deepRedactForExternalAi({
    totals: payload.totals,
    stations: payload.providers.map((p) => ({
      id: p.config.id,
      name: p.config.name,
      protocol: p.config.protocol,
      baseUrl: p.config.baseUrl,
      consoleUrl: p.config.consoleUrl,
      docsUrl: p.snapshot?.detectedDocsUrl || p.config.docsUrl || '',
      rmbPerUsdQuota: p.config.rmbPerUsdQuota,
      reachable: p.snapshot?.reachable ?? false,
      balanceRmb: p.snapshot?.balanceRmb ?? null,
      rawBalanceDisplay: p.snapshot?.rawBalanceDisplay || '',
      modelCount: p.snapshot?.modelCount ?? 0,
      pricedModelCount: p.snapshot?.modelPrices?.length ?? 0,
      checkedAt: p.snapshot?.checkedAt ?? null,
    })),
    priceComparison: matchedPrices.slice(0, limit).map(({ sortCost: _s, ...rest }) => rest),
  });
}

export async function readStillwaterAiProjects(
  allowedScopes: Set<ExternalAiScope>,
  options: { stage?: string; query?: string; limit?: number } = {}
) {
  requireScope(allowedScopes, 'ai_projects');
  const snap = await getCachedAiProjects();
  if (!snap) {
    return { totals: null, projects: [] };
  }
  const q = (options.query || '').trim().toLowerCase();
  const stage = (options.stage || 'all').trim();
  const limit = Math.max(1, Math.min(100, Number(options.limit) || 30));

  const projects = snap.projects
    .filter((p) => !p.isScratch)
    .filter((p) => (stage === 'all' ? true : p.stage === stage))
    .filter((p) =>
      !q
        ? true
        : `${p.name} ${p.latestSummary} ${p.recentConversations.map((c) => c.title).join(' ')}`
            .toLowerCase()
            .includes(q)
    )
    .slice(0, limit)
    .map((p) => ({
      name: p.name,
      stage: p.stage,
      stageLabel: p.stageLabel,
      totalConversations: p.totalConversations,
      lastActiveAt: p.lastActiveAt,
      latestSummary: p.latestSummary,
      recentConversations: p.recentConversations.slice(0, 5).map((c) => ({
        title: c.title,
        updatedAt: c.updatedAt,
      })),
    }));

  return deepRedactForExternalAi({
    scannedAt: snap.scannedAt,
    totals: snap.totals,
    projects,
  });
}

export async function readStillwaterBookmarks(
  allowedScopes: Set<ExternalAiScope>,
  options: { category?: string; query?: string; limit?: number } = {}
) {
  requireScope(allowedScopes, 'bookmarks');
  const store = await readStore();
  const snap = await scanEgoLiteBookmarks(store.bookmarkMeta, store.customBookmarks);
  const q = (options.query || '').trim().toLowerCase();
  const cat = (options.category || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(options.limit) || 60));

  const items = snap.bookmarks
    .filter((b) => {
      if (cat && !`${b.topCategory}/${b.subCategory}`.toLowerCase().includes(cat)) return false;
      if (q) {
        const hay = `${b.name} ${b.summary} ${b.domain} ${b.url} ${b.topCategory} ${b.subCategory}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .slice(0, limit)
    .map((b) => ({
      name: b.name,
      url: b.url,
      domain: b.domain,
      topCategory: b.topCategory,
      subCategory: b.subCategory,
      summary: b.summary,
    }));

  return deepRedactForExternalAi({
    total: snap.bookmarks.length,
    matched: items.length,
    items,
  });
}

export async function readStillwaterSkillsAndOps(
  allowedScopes: Set<ExternalAiScope>,
  options: { query?: string } = {}
) {
  requireScope(allowedScopes, 'skills_assets');
  const store = await readStore();
  const q = (options.query || '').trim().toLowerCase();
  const city =
    store.settings.savedCities.find((c) => c.id === store.settings.activeCityId) ??
    store.settings.savedCities[0];
  const [skills, websitesData, weather] = await Promise.all([
    scanSkills(store.skillMeta).catch(() => []),
    getCachedWebsiteSnapshots().catch(() => null),
    city ? getWeatherForCity(city).catch(() => null) : Promise.resolve(null),
  ]);
  const wsMap = websitesData?.snapshots ?? {};

  const filteredSkills = skills
    .filter((s) => (!q ? true : `${s.name} ${s.description} ${s.source}`.toLowerCase().includes(q)))
    .slice(0, 120)
    .map((s) => ({
      name: s.name,
      source: s.source,
      description: s.description,
    }));

  return deepRedactForExternalAi({
    skills: {
      total: skills.length,
      items: filteredSkills,
    },
    websites: store.websites.map((w) => ({
      name: w.name,
      url: w.url,
      online: wsMap[w.id]?.online ?? null,
      avgLatencyMs: wsMap[w.id]?.avgLatencyMs ?? null,
      checkedAt: wsMap[w.id]?.checkedAt ?? null,
    })),
    servers: store.servers.map((s) => ({
      name: s.name,
      provider: s.provider,
      region: s.region,
      specs: s.specs,
      expiryDate: s.expiryDate,
    })),
    weather: weather
      ? {
          city: weather.city.name,
          temperature: weather.current.temperature,
          feelsLike: weather.current.apparentTemperature,
          humidity: weather.current.humidity,
        }
      : null,
  });
}

export async function readStillwaterSocial(
  allowedScopes: Set<ExternalAiScope>,
  options: { project?: string; platform?: string; status?: string } = {}
) {
  requireScope(allowedScopes, 'social_accounts');
  const store = await readStore();
  const proj = (options.project || '').trim().toLowerCase();
  const plat = (options.platform || '').trim().toLowerCase();
  const st = (options.status || 'all').trim();

  const items = store.socialAccounts
    .filter((a) => {
      if (proj && !a.project.toLowerCase().includes(proj)) return false;
      if (plat && !a.platform.toLowerCase().includes(plat)) return false;
      if (st !== 'all' && a.status !== st) return false;
      return true;
    })
    .map((a) => ({
      id: a.id,
      project: a.project,
      platform: a.platform,
      region: a.region,
      nickname: a.nickname,
      handle: a.handle,
      status: a.status,
      role: a.role,
      followers: a.followers,
      cadenceDays: a.cadenceDays,
      lastPostedAt: a.lastPostedAt,
      postingHealth: computePostingHealth(a),
      loginApp: a.loginApp,
      bindPhoneMasked: a.bindPhone ? maskPhoneIfPlain(a.bindPhone) : '',
      bindEmailMasked: a.bindEmail ? maskEmailAddress(a.bindEmail) : '',
      profileUrl: a.profileUrl,
      note: a.note,
    }));

  return deepRedactForExternalAi({
    total: store.socialAccounts.length,
    matched: items.length,
    accounts: items,
  });
}

export function buildExternalAiOpenApiSpec(port = 4318) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Stillwater Deck (止水台) Read-Only AI Gateway',
      version: '1.0.0',
      description:
        'Strictly read-only local API for external AI agents, scripts, and workflows. Requires Bearer token (`sw_ro_...`) with per-module scopes; all responses are automatically redacted for secrets.',
    },
    servers: [{ url: `http://127.0.0.1:${port}/api/v1/ai` }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'sw_ro_<hex>',
        },
      },
    },
    security: [{ BearerAuth: [] }],
    paths: {
      '/me': { get: { summary: 'Check token identity and granted scopes' } },
      '/overview': { get: { summary: 'Executive summary across all granted modules' } },
      '/search': {
        get: {
          summary: 'Cross-module keyword search across granted modules',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'scopes', in: 'query', schema: { type: 'string', description: 'Comma-separated scopes' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 12 } },
          ],
        },
      },
      '/tasks': {
        get: {
          summary: 'List tasks (requires tasks_projects)',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'todo', 'in_progress', 'done', 'backlog'] } },
            { name: 'priority', in: 'query', schema: { type: 'string', enum: ['all', 'p0', 'p1', 'p2', 'p3'] } },
            { name: 'tag', in: 'query', schema: { type: 'string' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
          ],
        },
      },
      '/projects': { get: { summary: 'List projects, milestones, plans, and workflows (requires tasks_projects)' } },
      '/memories': {
        get: {
          summary: 'List personal memory documents (requires personal_memory)',
          parameters: [
            { name: 'category', in: 'query', schema: { type: 'string' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
          ],
        },
      },
      '/memories/{idOrSlug}': {
        get: {
          summary: 'Read a single personal memory document (requires personal_memory)',
          parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' } }],
        },
      },
      '/digests': { get: { summary: 'List daily digests (requires daily_digest)' } },
      '/digests/{idOrDate}': {
        get: {
          summary: 'Read a daily digest by id, YYYY-MM-DD, or "latest" (requires daily_digest)',
          parameters: [{ name: 'idOrDate', in: 'path', required: true, schema: { type: 'string' } }],
        },
      },
      '/relays': {
        get: {
          summary: 'Read API relay balances and cross-site model pricing (requires relays)',
          parameters: [
            { name: 'model', in: 'query', schema: { type: 'string', description: 'Multi-keyword filter, e.g. "h3 768p"' } },
            { name: 'pricingType', in: 'query', schema: { type: 'string', enum: ['all', 'token', 'per_call'] } },
          ],
        },
      },
      '/ai-projects': { get: { summary: 'List discovered AI projects (requires ai_projects)' } },
      '/bookmarks': { get: { summary: 'Search curated bookmarks (requires bookmarks)' } },
      '/skills-ops': { get: { summary: 'List local skills and read-only ops/weather summary (requires skills_assets)' } },
      '/social': { get: { summary: 'List redacted social media matrix (requires social_accounts)' } },
    },
  };
}

// ---------------- Controlled External Write & Organize Handlers ----------------

function assertNoWriteSecrets(fields: Array<string | undefined>): void {
  const hit = detectSuspectedSecret(fields);
  if (hit) {
    throw new ExternalAiAccessError(
      400,
      'SECRET_REJECTED',
      `安全拦截：检测到疑似明文密钥/密码（${hit}），严禁通过外部 AI 写入敏感凭证。`,
      'write_organize'
    );
  }
}

export async function upsertTaskViaExternalAi(
  allowedScopes: Set<ExternalAiScope>,
  input: {
    id?: string;
    title: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    tag?: string;
    dueDate?: string;
    notes?: string;
  }
) {
  requireScope(allowedScopes, 'write_organize');
  const title = (input.title || '').trim();
  if (!title) {
    throw new ExternalAiAccessError(400, 'INVALID_INPUT', '任务标题不能为空', 'write_organize');
  }
  assertNoWriteSecrets([title, input.tag, input.notes]);
  const now = new Date().toISOString();
  const validStatus: TaskStatus = ['todo', 'in_progress', 'done', 'backlog'].includes(
    String(input.status)
  )
    ? (input.status as TaskStatus)
    : 'todo';
  const validPriority: TaskPriority = ['p0', 'p1', 'p2', 'p3'].includes(String(input.priority))
    ? (input.priority as TaskPriority)
    : 'p1';

  const saved = await mutateStore((store) => {
    const existing = input.id ? store.tasks.find((t) => t.id === input.id) : undefined;
    if (existing) {
      existing.title = title;
      if (input.status) existing.status = validStatus;
      if (input.priority) existing.priority = validPriority;
      if (typeof input.tag === 'string') existing.tag = input.tag.trim() || existing.tag;
      if (typeof input.dueDate === 'string') existing.dueDate = input.dueDate.trim();
      if (typeof input.notes === 'string') existing.notes = input.notes.trim();
      existing.updatedAt = now;
      return existing;
    }
    const created = {
      id: `task-${crypto.randomBytes(4).toString('hex')}`,
      title,
      status: validStatus,
      priority: validPriority,
      dueDate: (input.dueDate || '').trim(),
      completedAt: validStatus === 'done' ? now.slice(0, 10) : '',
      tag: (input.tag || '个人').trim(),
      projectId: '',
      notes: (input.notes || '').trim(),
      createdAt: now,
      updatedAt: now,
    };
    store.tasks.unshift(created);
    return created;
  });

  return { ok: true, task: saved };
}

export async function upsertMemoViaExternalAi(
  allowedScopes: Set<ExternalAiScope>,
  input: {
    id?: string;
    title?: string;
    content: string;
    tags?: string[];
    pinned?: boolean;
  }
) {
  requireScope(allowedScopes, 'write_organize');
  const content = (input.content || '').trim();
  if (!content) {
    throw new ExternalAiAccessError(400, 'INVALID_INPUT', '备忘内容不能为空', 'write_organize');
  }
  const cleanTags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
    : [];
  assertNoWriteSecrets([input.title, content, ...cleanTags]);
  const now = new Date().toISOString();

  const saved = await mutateStore((store) => {
    const existing = input.id ? store.memos.find((m) => m.id === input.id) : undefined;
    if (existing) {
      if (typeof input.title === 'string') existing.title = input.title.trim();
      existing.content = content;
      if (Array.isArray(input.tags)) existing.tags = cleanTags;
      if (typeof input.pinned === 'boolean') existing.pinned = input.pinned;
      existing.updatedAt = now;
      return existing;
    }
    const created = {
      id: `memo-${crypto.randomBytes(4).toString('hex')}`,
      title: (input.title || '').trim(),
      content,
      tags: cleanTags,
      color: 'default' as const,
      pinned: Boolean(input.pinned),
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    store.memos.unshift(created);
    return created;
  });

  return { ok: true, memo: saved };
}

export async function upsertBookmarkViaExternalAi(
  allowedScopes: Set<ExternalAiScope>,
  input: {
    name: string;
    url: string;
    topCategory?: string;
    subCategory?: string;
    note?: string;
  }
) {
  requireScope(allowedScopes, 'write_organize');
  const name = (input.name || '').trim();
  let normalizedUrl = (input.url || '').trim();
  if (!name || !normalizedUrl) {
    throw new ExternalAiAccessError(400, 'INVALID_INPUT', '网站名称与 URL 不能为空', 'write_organize');
  }
  if (!/^https?:\/\//i.test(normalizedUrl)) normalizedUrl = `https://${normalizedUrl}`;
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    throw new ExternalAiAccessError(400, 'INVALID_INPUT', 'URL 格式无效', 'write_organize');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ExternalAiAccessError(400, 'INVALID_INPUT', '仅支持 http/https 网址', 'write_organize');
  }
  assertNoWriteSecrets([name, normalizedUrl, input.topCategory, input.subCategory, input.note]);

  const saved = await mutateStore((store) => {
    const canonical = parsed.toString();
    const existing = store.customBookmarks.find((b) => b.url === canonical);
    if (existing) {
      existing.name = name;
      if (input.topCategory?.trim()) existing.topCategory = input.topCategory.trim();
      if (input.subCategory?.trim()) existing.subCategory = input.subCategory.trim();
      if (typeof input.note === 'string') existing.note = input.note.trim();
      return existing;
    }
    const created = {
      id: `bm-${crypto.randomBytes(4).toString('hex')}`,
      name,
      url: canonical,
      topCategory: (input.topCategory || 'AI 整理收藏').trim(),
      subCategory: (input.subCategory || '常用站点').trim(),
      note: (input.note || '').trim(),
      createdAt: new Date().toISOString(),
    };
    store.customBookmarks.unshift(created);
    return created;
  });
  invalidateSystemScanCache('bookmarks');
  return { ok: true, bookmark: saved };
}

export async function upsertMemoryViaExternalAi(
  allowedScopes: Set<ExternalAiScope>,
  input: {
    title: string;
    category?: string;
    tags?: string[];
    content: string;
  }
) {
  requireScope(allowedScopes, 'write_organize');
  assertNoWriteSecrets([input.title, input.category, input.content, ...(input.tags ?? [])]);
  const doc = await createVaultMemoryDoc({
    title: input.title,
    category: input.category,
    tags: input.tags,
    content: input.content,
  });
  return { ok: true, id: doc.id, title: doc.title, path: doc.path };
}

export async function batchOrganizeViaExternalAi(
  allowedScopes: Set<ExternalAiScope>,
  input: {
    domain: AiOrganizeDomain;
    proposals: AiOrganizeProposalItem[];
  }
) {
  requireScope(allowedScopes, 'write_organize');
  if (!['bookmarks', 'apps', 'skills', 'mcp', 'ai_projects'].includes(input.domain)) {
    throw new ExternalAiAccessError(400, 'INVALID_INPUT', '无效的 domain', 'write_organize');
  }
  const result = await applyOrganizeProposals(input.domain, input.proposals || []);
  return { ok: true, domain: input.domain, updatedCount: result.updatedCount };
}
