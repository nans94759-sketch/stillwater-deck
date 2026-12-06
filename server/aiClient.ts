import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { resolveProjectRoot } from './store.js';
import { parseEnvFile } from './websites.js';
import type {
  AiIntegrationStatus,
  AiProviderPresetId,
  AiProviderPresetMeta,
  AiProviderPublicConfig,
  AiProviderSavePayload,
  AiProviderTestResult,
  AiTokenUsage,
  DeepSeekModelId,
} from '../shared/types.js';

const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const ENV_LOCAL_PATH = path.join(PROJECT_ROOT, '.env.local');
const USAGE_CACHE_PATH = path.join(DATA_DIR, 'ai-usage-cache.json');
const AI_PROVIDER_SECRETS_PATH = path.join(DATA_DIR, 'ai-provider-secrets.json');

const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';

export const AI_PROVIDER_PRESETS: AiProviderPresetMeta[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com',
    chatModel: 'deepseek-chat',
    reasoningModel: 'deepseek-reasoner',
    requiresApiKey: true,
    hint: '官方高性价比主力模型，支持深度思考推理',
  },
  {
    id: 'openai',
    label: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    chatModel: 'gpt-4o-mini',
    reasoningModel: 'o3-mini',
    requiresApiKey: true,
    hint: 'OpenAI 官方接口，兼容所有 OpenAI SDK 模型',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter 聚合',
    baseUrl: 'https://openrouter.ai/api/v1',
    chatModel: 'deepseek/deepseek-chat',
    reasoningModel: 'deepseek/deepseek-r1',
    requiresApiKey: true,
    hint: '一个 Key 切换 Claude / GPT / Gemini / DeepSeek 等数百模型',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    chatModel: 'deepseek-ai/DeepSeek-V3',
    reasoningModel: 'deepseek-ai/DeepSeek-R1',
    requiresApiKey: true,
    hint: '国内高速直连，免代理稳定调用开源大模型',
  },
  {
    id: 'volcengine',
    label: '火山方舟 (豆包)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    chatModel: 'deepseek-v3-250324',
    reasoningModel: 'deepseek-r1-250120',
    requiresApiKey: true,
    hint: '字节跳动火山方舟接入点或推理端点 ID',
  },
  {
    id: 'dashscope',
    label: '阿里云百炼 (Qwen)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    chatModel: 'qwen-plus',
    reasoningModel: 'qwq-plus',
    requiresApiKey: true,
    hint: '通义千问 OpenAI 兼容接口',
  },
  {
    id: 'ollama',
    label: '本地 Ollama (免 API Key)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    chatModel: 'qwen2.5:14b',
    reasoningModel: 'deepseek-r1:14b',
    requiresApiKey: false,
    hint: '完全本机离线免费运行，适合隐私敏感与无网环境',
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容中转站',
    baseUrl: 'https://api.example.com/v1',
    chatModel: 'gpt-4o-mini',
    reasoningModel: 'deepseek-reasoner',
    requiresApiKey: true,
    hint: '支持 NewAPI / OneAPI / Sub2API / 任意企业内网代理',
  },
];

interface StoredAiProviderSecrets {
  preset: AiProviderPresetId;
  label: string;
  baseUrl: string;
  chatModel: string;
  reasoningModel: string;
  apiKey: string;
  updatedAt: string;
}

interface EffectiveAiEndpoint {
  preset: AiProviderPresetId;
  label: string;
  baseUrl: string;
  chatCompletionsUrl: string;
  modelsUrl: string;
  apiKey: string;
  requiresApiKey: boolean;
  chatModel: string;
  reasoningModel: string;
  actualModel: string;
  isReasoning: boolean;
  isDeepSeekNative: boolean;
  source: 'ui_config' | 'env_local' | 'none';
}

function getPresetMeta(id?: string): AiProviderPresetMeta {
  return AI_PROVIDER_PRESETS.find((p) => p.id === id) ?? AI_PROVIDER_PRESETS[0];
}

export function maskSecretValue(secret: string): string {
  const s = secret.trim();
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 3)}••••${s.slice(-4)}`;
}

function normalizeProviderBaseUrl(rawUrl: string): string {
  let u = rawUrl.trim().replace(/\/+$/, '');
  if (!u) return 'https://api.deepseek.com';
  u = u.replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
  return u;
}

function buildProviderEndpoints(baseUrl: string): {
  chatCompletionsUrl: string;
  modelsUrl: string;
} {
  const clean = normalizeProviderBaseUrl(baseUrl);
  if (/^https:\/\/api\.deepseek\.com$/i.test(clean)) {
    return {
      chatCompletionsUrl: DEEPSEEK_API_URL,
      modelsUrl: 'https://api.deepseek.com/models',
    };
  }
  const withV1 = /\/v\d+(?:alpha|beta)?$/i.test(clean) ? clean : `${clean}/v1`;
  return {
    chatCompletionsUrl: `${clean.endsWith('/v1') || /\/v\d+/i.test(clean) ? clean : withV1}/chat/completions`,
    modelsUrl: `${clean.endsWith('/v1') || /\/v\d+/i.test(clean) ? clean : withV1}/models`,
  };
}

async function readStoredAiProviderSecrets(): Promise<StoredAiProviderSecrets | null> {
  try {
    if (!fsSync.existsSync(AI_PROVIDER_SECRETS_PATH)) return null;
    const raw = await fs.readFile(AI_PROVIDER_SECRETS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredAiProviderSecrets>;
    if (!parsed || typeof parsed !== 'object' || !parsed.baseUrl) return null;
    const presetMeta = getPresetMeta(parsed.preset);
    return {
      preset: presetMeta.id,
      label: (parsed.label || presetMeta.label).trim(),
      baseUrl: normalizeProviderBaseUrl(parsed.baseUrl),
      chatModel: (parsed.chatModel || presetMeta.chatModel).trim(),
      reasoningModel: (parsed.reasoningModel || presetMeta.reasoningModel).trim(),
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

interface AiUsageDiskCache {
  date: string;
  calls: number;
  tokens: number;
  estimatedCostRmb: number;
}

let usageWriteQueue: Promise<void> = Promise.resolve();

function todayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function readUsageCache(): Promise<AiUsageDiskCache> {
  const today = todayDateKey();
  try {
    const raw = await fs.readFile(USAGE_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AiUsageDiskCache>;
    if (parsed && parsed.date === today) {
      return {
        date: today,
        calls: Number(parsed.calls) || 0,
        tokens: Number(parsed.tokens) || 0,
        estimatedCostRmb: Number(parsed.estimatedCostRmb) || 0,
      };
    }
  } catch {
    // ignore missing or malformed cache
  }
  return { date: today, calls: 0, tokens: 0, estimatedCostRmb: 0 };
}

async function recordUsage(usage: AiTokenUsage): Promise<void> {
  usageWriteQueue = usageWriteQueue
    .catch(() => undefined)
    .then(async () => {
      const cur = await readUsageCache();
      const next: AiUsageDiskCache = {
        date: todayDateKey(),
        calls: cur.calls + 1,
        tokens: cur.tokens + (Number(usage.totalTokens) || 0),
        estimatedCostRmb:
          Math.round((cur.estimatedCostRmb + (Number(usage.estimatedCostRmb) || 0)) * 10000) / 10000,
      };
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${USAGE_CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf-8');
      await fs.rename(tmp, USAGE_CACHE_PATH);
    });
  await usageWriteQueue;
}

export function normalizeDeepSeekModel(raw?: string): DeepSeekModelId {
  return raw === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat';
}

/**
 * Redacts API keys, tokens, private keys, JWTs, and password assignments
 * before any local text is sent to an external LLM API.
 */
export function sanitizeForLlm(input: string): string {
  if (!input) return '';
  return input
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{16,}\b/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_GOOGLE_KEY]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]')
    .replace(/(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|密码)\s*[:=：]\s*["']?([^\s"',;\n]{6,})["']?/gi, (m, secret) =>
      m.replace(secret, '[REDACTED]')
    );
}

/**
 * Estimates RMB cost based on DeepSeek official standard pricing.
 * deepseek-chat: ~¥2/1M input (cache hit ~¥0.2/1M), ~¥3/1M output
 * deepseek-reasoner: ~¥4/1M input (cache hit ~¥0.4/1M), ~¥16/1M output
 */
export function estimateDeepSeekCostRmb(
  model: DeepSeekModelId,
  promptTokens: number,
  completionTokens: number,
  cacheHitTokens = 0
): number {
  const inputRatePerM = model === 'deepseek-reasoner' ? 4 : 2;
  const outputRatePerM = model === 'deepseek-reasoner' ? 16 : 3;
  const safeHit = Math.max(0, Math.min(promptTokens, cacheHitTokens));
  const missTokens = Math.max(0, promptTokens - safeHit);
  const cost =
    (missTokens / 1_000_000) * inputRatePerM +
    (safeHit / 1_000_000) * (inputRatePerM * 0.1) +
    (completionTokens / 1_000_000) * outputRatePerM;
  return Math.round(cost * 10000) / 10000;
}

export interface DeepSeekToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const ABORTED_MARKER_RE = />\s*\*?\[已手动停止生成\]\*?/g;

function isAbortedNoiseAssistantReply(content: string): boolean {
  if (!ABORTED_MARKER_RE.test(content)) return false;
  const stripped = content
    .replace(ABORTED_MARKER_RE, '')
    .replace(/[#>*`_\-\s]/g, '')
    .trim();
  return stripped.length < 24;
}

function summarizeOlderAssistantReply(content: string, maxChars = 260): string {
  const clean = sanitizeForLlm(content).replace(/\r/g, '').trim();
  if (clean.length <= maxChars) return clean;

  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  const headings = lines
    .filter((l) => /^#{1,4}\s+/.test(l))
    .map((l) => l.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '').trim())
    .slice(0, 4);
  const firstProse =
    lines.find((l) => !/^#{1,4}\s+/.test(l) && !/^[-|>]/.test(l) && l.length >= 12) ||
    lines[0] ||
    '';

  const parts: string[] = [];
  if (firstProse) parts.push(firstProse.slice(0, 150));
  if (headings.length > 0) parts.push(`要点：${headings.join(' / ')}`);
  const digest = parts.join('；').slice(0, maxChars - 12);
  return `[早期回复摘要] ${digest}`;
}

/**
 * Context-engineered conversation history compaction:
 * 1. Drops manually-aborted empty/stub turns (plus their paired user prompt) to avoid poisoning later turns.
 * 2. Keeps the most recent 2 turns (4 messages) at high fidelity.
 * 3. Folds earlier turns (#3..#maxTurns) into compact extractive summaries.
 * 4. Enforces a strict total character budget while always preserving the latest turn.
 */
export function compactConversationHistory(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  options?: {
    maxTurns?: number;
    recentFullTurns?: number;
    maxTotalChars?: number;
  }
): {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  compacted: boolean;
  droppedAbortedCount: number;
} {
  const maxTurns = options?.maxTurns ?? 6;
  const recentFullTurns = options?.recentFullTurns ?? 2;
  const maxTotalChars = options?.maxTotalChars ?? 3800;

  if (!Array.isArray(history) || history.length === 0) {
    return { messages: [], compacted: false, droppedAbortedCount: 0 };
  }

  // Step 1: Drop aborted stub assistant turns (and their immediately preceding user prompt)
  const cleaned: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let droppedAbortedCount = 0;
  for (let i = 0; i < history.length; i += 1) {
    const m = history[i];
    if (m.role === 'assistant' && isAbortedNoiseAssistantReply(m.content || '')) {
      if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'user') {
        cleaned.pop();
      }
      droppedAbortedCount += 1;
      continue;
    }
    const text = (m.content || '').trim();
    if (!text) continue;
    cleaned.push({ role: m.role, content: text });
  }

  const maxMsgs = maxTurns * 2;
  let compacted = droppedAbortedCount > 0 || cleaned.length > maxMsgs;
  const windowed = cleaned.slice(-maxMsgs);
  const recentThreshold = Math.max(0, windowed.length - recentFullTurns * 2);

  // Step 2: Apply tiered truncation/folding
  const formatted = windowed.map((m, idx) => {
    const isRecent = idx >= recentThreshold;
    const safe = sanitizeForLlm(m.content);
    if (m.role === 'user') {
      const cap = isRecent ? 650 : 240;
      if (safe.length > cap) compacted = true;
      return { role: 'user' as const, content: safe.slice(0, cap) };
    }
    if (isRecent) {
      const cap = 1150;
      if (safe.length > cap) compacted = true;
      return { role: 'assistant' as const, content: safe.slice(0, cap) };
    }
    if (safe.length > 260) compacted = true;
    return { role: 'assistant' as const, content: summarizeOlderAssistantReply(safe, 260) };
  });

  // Step 3: Enforce total character budget by dropping oldest messages first (keep at least last 2)
  let totalChars = formatted.reduce((s, m) => s + m.content.length, 0);
  while (formatted.length > 2 && totalChars > maxTotalChars) {
    const removed = formatted.shift()!;
    totalChars -= removed.content.length;
    compacted = true;
  }

  return { messages: formatted, compacted, droppedAbortedCount };
}

/**
 * Extracts and parses a JSON object from DeepSeek responses, handling both
 * raw JSON and markdown ```json ... ``` fenced outputs.
 */
export function parseDeepSeekJsonOutput<T>(rawText: string): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error('DeepSeek 返回内容为空');
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('DeepSeek 返回的内容不是有效 JSON');
  }
}

async function getEnvDeepSeekApiKey(): Promise<string> {
  const fromEnv = process.env.DEEPSEEK_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = await fs.readFile(ENV_LOCAL_PATH, 'utf-8');
    const parsed = parseEnvFile(raw);
    return parsed.DEEPSEEK_API_KEY?.trim() || '';
  } catch {
    return '';
  }
}

export async function getAiProviderPublicConfig(): Promise<AiProviderPublicConfig> {
  const stored = await readStoredAiProviderSecrets();
  if (stored) {
    const meta = getPresetMeta(stored.preset);
    return {
      preset: stored.preset,
      label: stored.label,
      baseUrl: stored.baseUrl,
      chatModel: stored.chatModel,
      reasoningModel: stored.reasoningModel,
      hasApiKey: Boolean(stored.apiKey),
      maskedApiKey: maskSecretValue(stored.apiKey),
      source: 'ui_config',
      requiresApiKey: meta.requiresApiKey,
    };
  }
  const envKey = await getEnvDeepSeekApiKey();
  const ds = getPresetMeta('deepseek');
  return {
    preset: 'deepseek',
    label: ds.label,
    baseUrl: ds.baseUrl,
    chatModel: ds.chatModel,
    reasoningModel: ds.reasoningModel,
    hasApiKey: Boolean(envKey),
    maskedApiKey: envKey ? maskSecretValue(envKey) : '',
    source: envKey ? 'env_local' : 'none',
    requiresApiKey: true,
  };
}

export async function saveAiProviderConfig(
  payload: AiProviderSavePayload
): Promise<AiProviderPublicConfig> {
  const existing = await readStoredAiProviderSecrets();
  const meta = getPresetMeta(payload.preset);
  const baseUrl = normalizeProviderBaseUrl(payload.baseUrl || meta.baseUrl);
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('Base URL 必须以 http:// 或 https:// 开头');
    }
  } catch {
    throw new Error('Base URL 格式无效，请填写完整的 http(s):// 地址');
  }

  let nextApiKey = existing?.apiKey ?? '';
  if (payload.clearApiKey) {
    nextApiKey = '';
  } else if (typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
    nextApiKey = payload.apiKey.trim();
  }

  const next: StoredAiProviderSecrets = {
    preset: meta.id,
    label: (payload.label || meta.label).trim(),
    baseUrl,
    chatModel: (payload.chatModel || meta.chatModel).trim() || meta.chatModel,
    reasoningModel: (payload.reasoningModel || meta.reasoningModel).trim() || meta.reasoningModel,
    apiKey: nextApiKey,
    updatedAt: new Date().toISOString(),
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${AI_PROVIDER_SECRETS_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
  await fs.chmod(tmp, 0o600).catch(() => undefined);
  await fs.rename(tmp, AI_PROVIDER_SECRETS_PATH);
  return getAiProviderPublicConfig();
}

async function resolveEffectiveAiEndpoint(
  requestedModel?: DeepSeekModelId
): Promise<EffectiveAiEndpoint> {
  const isReasoning = requestedModel === 'deepseek-reasoner';
  const stored = await readStoredAiProviderSecrets();
  if (stored) {
    const meta = getPresetMeta(stored.preset);
    const endpoints = buildProviderEndpoints(stored.baseUrl);
    const actualModel = isReasoning ? stored.reasoningModel : stored.chatModel;
    return {
      preset: stored.preset,
      label: stored.label,
      baseUrl: stored.baseUrl,
      chatCompletionsUrl: endpoints.chatCompletionsUrl,
      modelsUrl: endpoints.modelsUrl,
      apiKey: stored.apiKey,
      requiresApiKey: meta.requiresApiKey,
      chatModel: stored.chatModel,
      reasoningModel: stored.reasoningModel,
      actualModel,
      isReasoning,
      isDeepSeekNative:
        stored.preset === 'deepseek' || /api\.deepseek\.com/i.test(stored.baseUrl),
      source: 'ui_config',
    };
  }

  const envKey = await getEnvDeepSeekApiKey();
  const ds = getPresetMeta('deepseek');
  return {
    preset: 'deepseek',
    label: ds.label,
    baseUrl: ds.baseUrl,
    chatCompletionsUrl: DEEPSEEK_API_URL,
    modelsUrl: 'https://api.deepseek.com/models',
    apiKey: envKey,
    requiresApiKey: true,
    chatModel: ds.chatModel,
    reasoningModel: ds.reasoningModel,
    actualModel: isReasoning ? ds.reasoningModel : ds.chatModel,
    isReasoning,
    isDeepSeekNative: true,
    source: envKey ? 'env_local' : 'none',
  };
}

export async function testAiProviderConnection(
  override?: Partial<AiProviderSavePayload>
): Promise<AiProviderTestResult> {
  const stored = await readStoredAiProviderSecrets();
  const presetMeta = getPresetMeta(override?.preset ?? stored?.preset ?? 'deepseek');
  const baseUrl = normalizeProviderBaseUrl(override?.baseUrl || stored?.baseUrl || presetMeta.baseUrl);
  const endpoints = buildProviderEndpoints(baseUrl);
  const envKey = await getEnvDeepSeekApiKey();
  const apiKey =
    typeof override?.apiKey === 'string' && override.apiKey.trim()
      ? override.apiKey.trim()
      : stored?.apiKey || envKey;

  if (presetMeta.requiresApiKey && !apiKey) {
    return {
      ok: false,
      message: '请先填写 API Key 再测试连通性',
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(endpoints.modelsUrl, {
      method: 'GET',
      signal: controller.signal,
      headers,
    });
    const latencyMs = Date.now() - startedAt;
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      let detail = text.slice(0, 180);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // ignore non-json error body
      }
      return {
        ok: false,
        latencyMs,
        message: `鉴权或连接失败 (HTTP ${res.status})${detail ? `：${detail}` : ''}`,
      };
    }
    let models: string[] = [];
    try {
      const parsed = JSON.parse(text) as { data?: Array<{ id?: string }> };
      if (Array.isArray(parsed.data)) {
        models = parsed.data
          .map((m) => String(m.id || '').trim())
          .filter(Boolean);
      }
    } catch {
      // some providers return minimal 200 OK
    }
    return {
      ok: true,
      latencyMs,
      modelCount: models.length,
      sampleModels: models.slice(0, 12),
      message:
        models.length > 0
          ? `连接成功（${latencyMs}ms · 发现 ${models.length} 个可用模型，本次测试零扣费）`
          : `连接成功（${latencyMs}ms · 接口可达，本次测试零扣费）`,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, message: '连接超时（>8s），请检查 Base URL 或网络代理' };
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : '连接失败',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getAiIntegrationStatus(): Promise<AiIntegrationStatus> {
  const [endpoint, usage] = await Promise.all([resolveEffectiveAiEndpoint(), readUsageCache()]);
  const configured = Boolean(endpoint.apiKey) || (endpoint.source === 'ui_config' && !endpoint.requiresApiKey);
  return {
    deepseekConfigured: configured,
    defaultModel: 'deepseek-chat',
    providerLabel: endpoint.label,
    baseUrl: endpoint.baseUrl,
    chatModel: endpoint.chatModel,
    reasoningModel: endpoint.reasoningModel,
    source: configured ? endpoint.source : 'none',
    usageDate: usage.date,
    callsToday: usage.calls,
    tokensToday: usage.tokens,
    estimatedCostTodayRmb: usage.estimatedCostRmb,
  };
}

export async function callDeepSeekJson<T>(options: {
  systemPrompt: string;
  userPrompt: string;
  model?: DeepSeekModelId;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ data: T; usage: AiTokenUsage; model: DeepSeekModelId }> {
  const endpoint = await resolveEffectiveAiEndpoint(options.model);
  if (endpoint.requiresApiKey && !endpoint.apiKey) {
    throw new Error('尚未配置 AI 模型密钥，请在左上角「工作台设置 -> AI 模型引擎」填入后重试。');
  }

  const logicalModel = normalizeDeepSeekModel(options.model);
  const safeSystem = sanitizeForLlm(options.systemPrompt);
  const safeUser = sanitizeForLlm(options.userPrompt);

  const sendRequest = async (useJsonFormat: boolean) => {
    const payload: Record<string, unknown> = {
      model: endpoint.actualModel,
      messages: [
        { role: 'system', content: safeSystem },
        { role: 'user', content: safeUser },
      ],
      max_tokens: options.maxTokens ?? (endpoint.isReasoning ? 4096 : 1600),
    };
    if (useJsonFormat) {
      payload.response_format = { type: 'json_object' };
    }
    if (!endpoint.isReasoning) {
      payload.temperature = options.temperature ?? 0.3;
    }

    const controller = new AbortController();
    const timeoutMs = endpoint.isReasoning ? 90_000 : 45_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;

    try {
      const res = await fetch(endpoint.chatCompletionsUrl, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      const rawResponse = (text ? JSON.parse(text) : {}) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        const detail = rawResponse.error?.message || text.slice(0, 180);
        const err = new Error(
          `${endpoint.label} 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`
        ) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return rawResponse;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`${endpoint.label} 请求超时（>${Math.round(timeoutMs / 1000)}s），请稍后重试`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let rawResponse;
  try {
    rawResponse = await sendRequest(true);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (!endpoint.isDeepSeekNative && status === 400) {
      rawResponse = await sendRequest(false);
    } else {
      throw err;
    }
  }

  const content = rawResponse.choices?.[0]?.message?.content || '';
  const data = parseDeepSeekJsonOutput<T>(content);

  const promptTokens = Number(rawResponse.usage?.prompt_tokens) || 0;
  const completionTokens = Number(rawResponse.usage?.completion_tokens) || 0;
  const totalTokens = Number(rawResponse.usage?.total_tokens) || promptTokens + completionTokens;
  const usage: AiTokenUsage = {
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostRmb: endpoint.isDeepSeekNative
      ? estimateDeepSeekCostRmb(logicalModel, promptTokens, completionTokens)
      : 0,
  };

  await recordUsage(usage);
  return { data, usage, model: logicalModel };
}

export async function runSimpleLlmMarkdown(options: {
  systemPrompt: string;
  userPrompt: string;
  model?: DeepSeekModelId;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ content: string; usage: AiTokenUsage; model: DeepSeekModelId }> {
  const endpoint = await resolveEffectiveAiEndpoint(options.model);
  if (endpoint.requiresApiKey && !endpoint.apiKey) {
    throw new Error('尚未配置 AI 模型密钥，请在左上角「工作台设置 -> AI 模型引擎」填入后重试。');
  }
  const logicalModel = normalizeDeepSeekModel(options.model);
  const safeSystem = sanitizeForLlm(options.systemPrompt);
  const safeUser = sanitizeForLlm(options.userPrompt);
  const timeoutMs = endpoint.isReasoning ? 120_000 : 75_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;

  const payload: Record<string, unknown> = {
    model: endpoint.actualModel,
    messages: [
      { role: 'system', content: safeSystem },
      { role: 'user', content: safeUser },
    ],
    max_tokens: options.maxTokens ?? 4096,
  };
  if (!endpoint.isReasoning) {
    payload.temperature = options.temperature ?? 0.35;
  }

  try {
    const res = await fetch(endpoint.chatCompletionsUrl, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    const rawResponse = (text ? JSON.parse(text) : {}) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      const detail = rawResponse.error?.message || text.slice(0, 180);
      throw new Error(`${endpoint.label} 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
    }
    const content = (rawResponse.choices?.[0]?.message?.content || '').trim();
    if (!content) {
      throw new Error(`${endpoint.label} 返回内容为空`);
    }
    const promptTokens = Number(rawResponse.usage?.prompt_tokens) || 0;
    const completionTokens = Number(rawResponse.usage?.completion_tokens) || 0;
    const totalTokens = Number(rawResponse.usage?.total_tokens) || promptTokens + completionTokens;
    const usage: AiTokenUsage = {
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostRmb: endpoint.isDeepSeekNative
        ? estimateDeepSeekCostRmb(logicalModel, promptTokens, completionTokens)
        : 0,
    };
    await recordUsage(usage);
    return { content, usage, model: logicalModel };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`${endpoint.label} 请求超时（>${Math.round(timeoutMs / 1000)}s），请稍后重试`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function formatHistoryForDeepSeekJson(
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const { messages } = compactConversationHistory(history);
  return messages.map((m) => {
    if (m.role === 'assistant') {
      // DeepSeek json_object mode can return empty content on turn 2+ when prior assistant turns
      // are plain Markdown instead of valid JSON matching the system schema.
      return { role: 'assistant', content: JSON.stringify({ reply: m.content }) };
    }
    return { role: 'user', content: m.content };
  });
}

export async function callDeepSeekMultiTurnJson<T>(options: {
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userPrompt: string;
  model?: DeepSeekModelId;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ data: T; usage: AiTokenUsage; model: DeepSeekModelId }> {
  const endpoint = await resolveEffectiveAiEndpoint(options.model);
  if (endpoint.requiresApiKey && !endpoint.apiKey) {
    throw new Error('尚未配置 AI 模型密钥，请在左上角「工作台设置 -> AI 模型引擎」填入后重试。');
  }

  const model = normalizeDeepSeekModel(options.model);
  const safeSystem = sanitizeForLlm(options.systemPrompt);
  const safeUser = sanitizeForLlm(options.userPrompt);
  const timeoutMs = endpoint.isReasoning ? 90_000 : 50_000;

  const sendOnce = async (useJsonMode: boolean) => {
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: safeSystem },
      ...(useJsonMode
        ? formatHistoryForDeepSeekJson(options.history)
        : compactConversationHistory(options.history).messages),
      { role: 'user', content: safeUser },
    ];

    const payload: Record<string, unknown> = {
      model: endpoint.actualModel,
      messages,
      max_tokens: options.maxTokens ?? (endpoint.isReasoning ? 4096 : 2048),
    };
    if (useJsonMode) {
      payload.response_format = { type: 'json_object' };
    }
    if (!endpoint.isReasoning) {
      payload.temperature = options.temperature ?? 0.35;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;

    try {
      const res = await fetch(endpoint.chatCompletionsUrl, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      const rawResponse = (text ? JSON.parse(text) : {}) as {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        const detail = rawResponse.error?.message || text.slice(0, 180);
        throw new Error(`${endpoint.label} 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
      }
      return rawResponse;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`${endpoint.label} 请求超时（>${Math.round(timeoutMs / 1000)}s），请稍后重试`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let rawResponse = await sendOnce(true).catch(async (err) => {
    if (!endpoint.isDeepSeekNative) return sendOnce(false);
    throw err;
  });
  let content = (rawResponse.choices?.[0]?.message?.content || '').trim();

  if (!content) {
    rawResponse = await sendOnce(false);
    content = (rawResponse.choices?.[0]?.message?.content || '').trim();
  }

  let data: T;
  if (!content) {
    throw new Error(`${endpoint.label} 返回内容为空，请重试或开启新对话`);
  }
  try {
    data = parseDeepSeekJsonOutput<T>(content);
  } catch {
    data = { reply: content } as unknown as T;
  }

  const promptTokens = Number(rawResponse.usage?.prompt_tokens) || 0;
  const completionTokens = Number(rawResponse.usage?.completion_tokens) || 0;
  const totalTokens = Number(rawResponse.usage?.total_tokens) || promptTokens + completionTokens;
  const usage: AiTokenUsage = {
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostRmb: endpoint.isDeepSeekNative
      ? estimateDeepSeekCostRmb(model, promptTokens, completionTokens)
      : 0,
  };

  await recordUsage(usage);
  return { data, usage, model };
}

export async function streamDeepSeekMultiTurn(options: {
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userPrompt: string;
  model?: DeepSeekModelId;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  tools?: DeepSeekToolDefinition[];
  maxToolRounds?: number;
  onToolCall?: (call: { id: string; name: string; argumentsJson: string }) => Promise<string>;
  onReasoningDelta?: (chunk: string) => void;
  onContentDelta?: (chunk: string) => void;
}): Promise<{
  content: string;
  reasoning: string;
  usage: AiTokenUsage;
  model: DeepSeekModelId;
  aborted: boolean;
  historyCompacted: boolean;
  toolRoundsUsed: number;
}> {
  const endpoint = await resolveEffectiveAiEndpoint(options.model);
  if (endpoint.requiresApiKey && !endpoint.apiKey) {
    throw new Error('尚未配置 AI 模型密钥，请在左上角「工作台设置 -> AI 模型引擎」填入后重试。');
  }

  const model = normalizeDeepSeekModel(options.model);
  const safeSystem = sanitizeForLlm(options.systemPrompt);
  const safeUser = sanitizeForLlm(options.userPrompt);
  const timeoutMs = options.timeoutMs ?? (endpoint.isReasoning ? 180_000 : 90_000);
  const maxToolRounds =
    options.tools && options.tools.length > 0 && options.onToolCall
      ? Math.max(0, Math.min(3, options.maxToolRounds ?? 2))
      : 0;

  const { messages: compactedHistory, compacted: historyCompacted } = compactConversationHistory(
    options.history
  );

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: safeSystem },
    ...compactedHistory.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: safeUser },
  ];

  const controller = new AbortController();
  let timedOut = false;
  let userAborted = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    userAborted = true;
    controller.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      return {
        content: '',
        reasoning: '',
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostRmb: 0 },
        model,
        aborted: true,
        historyCompacted,
        toolRoundsUsed: 0,
      };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let content = '';
  let reasoning = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let cacheHitTokens = 0;
  let toolRoundsUsed = 0;
  let toolsDisabledByFallback = false;

  const streamSingleRound = async (allowTools: boolean) => {
    const payload: Record<string, unknown> = {
      model: endpoint.actualModel,
      messages,
      stream: true,
      max_tokens: options.maxTokens ?? (endpoint.isReasoning ? 4096 : 2400),
    };
    if (endpoint.isDeepSeekNative) {
      payload.stream_options = { include_usage: true };
    }
    if (!endpoint.isReasoning) {
      payload.temperature = options.temperature ?? 0.35;
    }
    if (allowTools && options.tools && options.tools.length > 0) {
      payload.tools = options.tools;
      payload.tool_choice = 'auto';
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;

    const res = await fetch(endpoint.chatCompletionsUrl, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let detail = text.slice(0, 220);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // keep raw snippet
      }
      const err = new Error(`DeepSeek API 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`) as Error & {
        status?: number;
        detail?: string;
      };
      err.status = res.status;
      err.detail = detail;
      throw err;
    }

    if (!res.body) {
      throw new Error('DeepSeek 流式响应体为空');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let roundContent = '';
    let roundReasoning = '';
    let roundPrompt = 0;
    let roundCompletion = 0;
    let roundTotal = 0;
    let roundCacheHit = 0;

    const toolCallsByIdx = new Map<
      number,
      { id: string; type: 'function'; function: { name: string; arguments: string } }
    >();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nlIndex = buffer.indexOf('\n');
      while (nlIndex !== -1) {
        const rawLine = buffer.slice(0, nlIndex).replace(/\r$/, '');
        buffer = buffer.slice(nlIndex + 1);
        nlIndex = buffer.indexOf('\n');

        if (!rawLine.startsWith('data:')) continue;
        const dataStr = rawLine.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;

        let parsed: {
          choices?: Array<{
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                type?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            prompt_cache_hit_tokens?: number;
          };
        };
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          continue;
        }

        const delta = parsed.choices?.[0]?.delta;
        if (delta?.reasoning_content) {
          roundReasoning += delta.reasoning_content;
          reasoning += delta.reasoning_content;
          options.onReasoningDelta?.(delta.reasoning_content);
        }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = typeof tc.index === 'number' ? tc.index : toolCallsByIdx.size;
            const existing = toolCallsByIdx.get(idx) ?? {
              id: tc.id || `call_${idx}_${Date.now()}`,
              type: 'function' as const,
              function: { name: '', arguments: '' },
            };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.function.name += tc.function.name;
            if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
            toolCallsByIdx.set(idx, existing);
          }
        }
        if (delta?.content) {
          roundContent += delta.content;
          content += delta.content;
          options.onContentDelta?.(delta.content);
        }
        if (parsed.usage) {
          roundPrompt = Number(parsed.usage.prompt_tokens) || roundPrompt;
          roundCompletion = Number(parsed.usage.completion_tokens) || roundCompletion;
          roundTotal =
            Number(parsed.usage.total_tokens) || roundPrompt + roundCompletion || roundTotal;
          roundCacheHit = Number(parsed.usage.prompt_cache_hit_tokens) || roundCacheHit;
        }
      }
    }

    promptTokens += roundPrompt;
    completionTokens += roundCompletion;
    totalTokens += roundTotal;
    cacheHitTokens += roundCacheHit;

    const toolCalls = Array.from(toolCallsByIdx.entries())
      .sort(([a], [b]) => a - b)
      .map(([, tc]) => tc)
      .filter((tc) => tc.function.name.trim().length > 0);

    return { roundContent, roundReasoning, toolCalls };
  };

  try {
    for (let round = 0; round <= maxToolRounds; round += 1) {
      const allowTools = !toolsDisabledByFallback && round < maxToolRounds && maxToolRounds > 0;
      let resRound: {
        roundContent: string;
        roundReasoning: string;
        toolCalls: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
      };

      try {
        resRound = await streamSingleRound(allowTools);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        const detail = String((err as { detail?: string })?.detail || '');
        if (
          round === 0 &&
          allowTools &&
          status === 400 &&
          /tool|function/i.test(detail)
        ) {
          // Graceful compatibility fallback if upstream model rejects tool definitions
          toolsDisabledByFallback = true;
          resRound = await streamSingleRound(false);
        } else {
          throw err;
        }
      }

      if (!allowTools || resRound.toolCalls.length === 0 || !options.onToolCall) {
        break;
      }

      if (userAborted || options.signal?.aborted) {
        break;
      }

      toolRoundsUsed += 1;
      const assistantToolMsg: Record<string, unknown> = {
        role: 'assistant',
        content: resRound.roundContent || null,
        tool_calls: resRound.toolCalls,
      };
      if (model === 'deepseek-reasoner' && resRound.roundReasoning) {
        assistantToolMsg.reasoning_content = resRound.roundReasoning;
      }
      messages.push(assistantToolMsg);

      for (const tc of resRound.toolCalls) {
        if (userAborted || options.signal?.aborted) break;
        let toolOut = '';
        try {
          toolOut = await options.onToolCall({
            id: tc.id,
            name: tc.function.name,
            argumentsJson: tc.function.arguments || '{}',
          });
        } catch (toolErr) {
          toolOut = `工具执行失败：${toolErr instanceof Error ? toolErr.message : String(toolErr)}`;
        }
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: sanitizeForLlm(toolOut).slice(0, 6000),
        });
      }
    }
  } catch (err) {
    if (userAborted || options.signal?.aborted) {
      // Client cancelled stream: return partial cleanly without throwing
      const estPrompt = promptTokens || Math.ceil((safeSystem.length + safeUser.length) / 2);
      const estCompletion = completionTokens || Math.ceil((content.length + reasoning.length) / 2);
      const usage: AiTokenUsage = {
        promptTokens: estPrompt,
        completionTokens: estCompletion,
        totalTokens: estPrompt + estCompletion,
        estimatedCostRmb: estimateDeepSeekCostRmb(model, estPrompt, estCompletion, cacheHitTokens),
      };
      if (content.length > 0 || reasoning.length > 0) {
        await recordUsage(usage).catch(() => undefined);
      }
      return { content, reasoning, usage, model, aborted: true, historyCompacted, toolRoundsUsed };
    }
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      throw new Error(`DeepSeek 流式响应超时（>${Math.round(timeoutMs / 1000)}s），请稍后重试`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }

  // Estimate token usage if provider omitted final usage chunk
  if (totalTokens === 0) {
    promptTokens = Math.ceil((safeSystem.length + safeUser.length) / 2);
    completionTokens = Math.ceil((content.length + reasoning.length) / 2);
    totalTokens = promptTokens + completionTokens;
  }

  const usage: AiTokenUsage = {
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostRmb: estimateDeepSeekCostRmb(model, promptTokens, completionTokens, cacheHitTokens),
  };
  await recordUsage(usage);

  return {
    content: content.trim(),
    reasoning: reasoning.trim(),
    usage,
    model,
    aborted: false,
    historyCompacted,
    toolRoundsUsed,
  };
}
