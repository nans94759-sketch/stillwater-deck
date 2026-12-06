import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  UsageActionStat,
  UsageDailyPoint,
  UsageEventInput,
  UsageEventRecord,
  UsageModuleStat,
  UsageStatsRange,
  UsageStatsReport,
} from '../shared/types.js';
import { resolveProjectRoot } from './store.js';

const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const TELEMETRY_PATH = path.join(DATA_DIR, 'usage-telemetry.json');

const MAX_RECENT_EVENTS = 1200;
const MAX_SINGLE_DURATION_MS = 30 * 60 * 1000; // cap a single foreground slice at 30m

export const MODULE_LABELS: Record<string, string> = {
  overview: '总览看板',
  tasks: '任务看板',
  progress: '项目进度',
  ai_projects: 'AI 项目雷达',
  daily_digest: '每日日报',
  weekly_summary: '每周总结',
  memos: '随手备忘录',
  personal_memory: '个人信息与记忆',
  experts: '专家智库',
  workflows: '方法论与工作流',
  bookmarks: '网址导航',
  servers: '云主机监控',
  local_services: '本地服务',
  websites: '网站监控',
  software: '软件管理',
  files: '文件工作区',
  skills: '技能中心',
  accounts: '账号台账与接口',
  api_relays: 'API 中转站',
  github: 'GitHub 账号',
  social_accounts: '社媒矩阵',
  weather: '天气与环境',
};

export const TRACKABLE_MODULE_IDS = Object.keys(MODULE_LABELS);

interface DailyBucket {
  views: number;
  actions: number;
  durationMs: number;
  modules: Record<
    string,
    {
      views: number;
      durationMs: number;
      actions: number;
      lastUsedAt: string;
    }
  >;
  actionsById: Record<
    string,
    {
      label: string;
      moduleId?: string;
      count: number;
      lastUsedAt: string;
    }
  >;
}

export interface TelemetryStoreData {
  version: 1;
  enabled: boolean;
  firstRecordedAt: string | null;
  lastRecordedAt: string | null;
  days: Record<string, DailyBucket>;
  recentEvents: UsageEventRecord[];
}

function createEmptyTelemetryStore(enabled = true): TelemetryStoreData {
  return {
    version: 1,
    enabled,
    firstRecordedAt: null,
    lastRecordedAt: null,
    days: {},
    recentEvents: [],
  };
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function clampDurationMs(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(Math.round(raw), MAX_SINGLE_DURATION_MS);
}

function sanitizeId(raw: unknown, maxLen = 64): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned || undefined;
}

function sanitizeLabel(raw: unknown, maxLen = 80): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  return cleaned || undefined;
}

function getOrCreateBucket(store: TelemetryStoreData, dateKey: string): DailyBucket {
  if (!store.days[dateKey]) {
    store.days[dateKey] = {
      views: 0,
      actions: 0,
      durationMs: 0,
      modules: {},
      actionsById: {},
    };
  }
  return store.days[dateKey];
}

export function applyTelemetryEvents(
  store: TelemetryStoreData,
  events: UsageEventInput[],
  now = new Date()
): number {
  if (!store.enabled || !Array.isArray(events) || events.length === 0) return 0;

  let accepted = 0;
  for (const raw of events.slice(0, 100)) {
    if (!raw || typeof raw !== 'object') continue;
    if (
      raw.type !== 'module_view' &&
      raw.type !== 'module_duration' &&
      raw.type !== 'feature_action'
    ) {
      continue;
    }

    const parsedDate =
      typeof raw.ts === 'string' && !Number.isNaN(Date.parse(raw.ts))
        ? new Date(raw.ts)
        : now;
    const ts = parsedDate.toISOString();
    const dateKey = formatLocalDateKey(parsedDate);
    const bucket = getOrCreateBucket(store, dateKey);

    const moduleId = sanitizeId(raw.moduleId, 48);
    const actionId = sanitizeId(raw.actionId, 64);
    const label = sanitizeLabel(raw.label, 80);
    const durationMs = clampDurationMs(raw.durationMs);

    if (raw.type === 'module_view') {
      if (!moduleId) continue;
      bucket.views += 1;
      const mod = bucket.modules[moduleId] || {
        views: 0,
        durationMs: 0,
        actions: 0,
        lastUsedAt: ts,
      };
      mod.views += 1;
      if (ts > mod.lastUsedAt) mod.lastUsedAt = ts;
      bucket.modules[moduleId] = mod;
      store.recentEvents.push({
        type: 'module_view',
        moduleId,
        label: label || MODULE_LABELS[moduleId] || moduleId,
        ts,
      });
      accepted += 1;
    } else if (raw.type === 'module_duration') {
      if (!moduleId || durationMs < 500) continue;
      bucket.durationMs += durationMs;
      const mod = bucket.modules[moduleId] || {
        views: 0,
        durationMs: 0,
        actions: 0,
        lastUsedAt: ts,
      };
      mod.durationMs += durationMs;
      if (ts > mod.lastUsedAt) mod.lastUsedAt = ts;
      bucket.modules[moduleId] = mod;
      accepted += 1;
    } else if (raw.type === 'feature_action') {
      if (!actionId) continue;
      bucket.actions += 1;
      const act = bucket.actionsById[actionId] || {
        label: label || actionId,
        moduleId,
        count: 0,
        lastUsedAt: ts,
      };
      act.count += 1;
      if (label) act.label = label;
      if (moduleId) act.moduleId = moduleId;
      if (ts > act.lastUsedAt) act.lastUsedAt = ts;
      bucket.actionsById[actionId] = act;

      if (moduleId) {
        const mod = bucket.modules[moduleId] || {
          views: 0,
          durationMs: 0,
          actions: 0,
          lastUsedAt: ts,
        };
        mod.actions += 1;
        if (ts > mod.lastUsedAt) mod.lastUsedAt = ts;
        bucket.modules[moduleId] = mod;
      }

      store.recentEvents.push({
        type: 'feature_action',
        moduleId,
        actionId,
        label: label || actionId,
        ts,
      });
      accepted += 1;
    }

    if (!store.firstRecordedAt || ts < store.firstRecordedAt) {
      store.firstRecordedAt = ts;
    }
    if (!store.lastRecordedAt || ts > store.lastRecordedAt) {
      store.lastRecordedAt = ts;
    }
  }

  if (store.recentEvents.length > MAX_RECENT_EVENTS) {
    store.recentEvents = store.recentEvents.slice(-MAX_RECENT_EVENTS);
  }

  return accepted;
}

export function buildUsageStatsReport(
  store: TelemetryStoreData,
  range: UsageStatsRange = '7d',
  now = new Date()
): UsageStatsReport {
  const todayKey = formatLocalDateKey(now);
  let cutoffKey: string | null = null;
  if (range === 'today') {
    cutoffKey = todayKey;
  } else if (range === '7d' || range === '30d') {
    const daysBack = range === '7d' ? 6 : 29;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);
    cutoffKey = formatLocalDateKey(d);
  }

  const moduleAgg = new Map<
    string,
    { views: number; durationMs: number; actions: number; lastUsedAt: string | null }
  >();
  const actionAgg = new Map<
    string,
    { label: string; moduleId?: string; count: number; lastUsedAt: string | null }
  >();

  let totalViews = 0;
  let totalActions = 0;
  let totalDurationMs = 0;
  let activeDays = 0;

  const sortedDateKeys = Object.keys(store.days).sort();
  for (const dateKey of sortedDateKeys) {
    if (cutoffKey && dateKey < cutoffKey) continue;
    const bucket = store.days[dateKey];
    if (!bucket) continue;

    if (bucket.views > 0 || bucket.actions > 0 || bucket.durationMs > 0) {
      activeDays += 1;
    }
    totalViews += bucket.views;
    totalActions += bucket.actions;
    totalDurationMs += bucket.durationMs;

    for (const [modId, stat] of Object.entries(bucket.modules)) {
      const existing = moduleAgg.get(modId) || {
        views: 0,
        durationMs: 0,
        actions: 0,
        lastUsedAt: null,
      };
      existing.views += stat.views;
      existing.durationMs += stat.durationMs;
      existing.actions += stat.actions;
      if (!existing.lastUsedAt || stat.lastUsedAt > existing.lastUsedAt) {
        existing.lastUsedAt = stat.lastUsedAt;
      }
      moduleAgg.set(modId, existing);
    }

    for (const [actId, stat] of Object.entries(bucket.actionsById)) {
      const existing = actionAgg.get(actId) || {
        label: stat.label,
        moduleId: stat.moduleId,
        count: 0,
        lastUsedAt: null,
      };
      existing.count += stat.count;
      if (stat.label) existing.label = stat.label;
      if (stat.moduleId) existing.moduleId = stat.moduleId;
      if (!existing.lastUsedAt || stat.lastUsedAt > existing.lastUsedAt) {
        existing.lastUsedAt = stat.lastUsedAt;
      }
      actionAgg.set(actId, existing);
    }
  }

  const modules: UsageModuleStat[] = Array.from(moduleAgg.entries())
    .map(([moduleId, s]) => ({
      moduleId,
      label: MODULE_LABELS[moduleId] || moduleId,
      views: s.views,
      durationMs: s.durationMs,
      actions: s.actions,
      sharePct: totalViews > 0 ? Math.round((s.views / totalViews) * 1000) / 10 : 0,
      lastUsedAt: s.lastUsedAt,
    }))
    .sort((a, b) => {
      if (b.views !== a.views) return b.views - a.views;
      if (b.durationMs !== a.durationMs) return b.durationMs - a.durationMs;
      return b.actions - a.actions;
    });

  const usedSet = new Set(modules.filter((m) => m.views > 0 || m.actions > 0).map((m) => m.moduleId));
  const unusedModuleIds = TRACKABLE_MODULE_IDS.filter((id) => !usedSet.has(id));

  const topActions: UsageActionStat[] = Array.from(actionAgg.entries())
    .map(([actionId, s]) => ({
      actionId,
      label: s.label,
      moduleId: s.moduleId,
      count: s.count,
      lastUsedAt: s.lastUsedAt,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  // Build continuous 14-day daily trend ending today
  const trendDays = range === '30d' ? 30 : 14;
  const dailyTrend: UsageDailyPoint[] = [];
  for (let i = trendDays - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = formatLocalDateKey(d);
    const b = store.days[key];
    dailyTrend.push({
      date: key,
      views: b?.views ?? 0,
      actions: b?.actions ?? 0,
      durationMs: b?.durationMs ?? 0,
    });
  }

  const recentEvents = [...store.recentEvents].reverse().slice(0, 40);

  return {
    enabled: store.enabled,
    range,
    storagePath: 'data/usage-telemetry.json',
    firstRecordedAt: store.firstRecordedAt,
    lastRecordedAt: store.lastRecordedAt,
    totals: {
      views: totalViews,
      actions: totalActions,
      durationMs: totalDurationMs,
      activeDays,
      usedModuleCount: usedSet.size,
    },
    modules,
    unusedModuleIds,
    topActions,
    dailyTrend,
    recentEvents,
  };
}

// ---------------- Cached In-Memory Store + Debounced Atomic Disk Flush ----------------
let cachedStore: TelemetryStoreData | null = null;
let flushTimer: NodeJS.Timeout | null = null;
let flushChain: Promise<void> = Promise.resolve();

async function loadTelemetryStore(): Promise<TelemetryStoreData> {
  if (cachedStore) return cachedStore;
  try {
    const raw = await fs.readFile(TELEMETRY_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TelemetryStoreData>;
    cachedStore = {
      version: 1,
      enabled: parsed.enabled !== false,
      firstRecordedAt: parsed.firstRecordedAt ?? null,
      lastRecordedAt: parsed.lastRecordedAt ?? null,
      days: parsed.days && typeof parsed.days === 'object' ? parsed.days : {},
      recentEvents: Array.isArray(parsed.recentEvents) ? parsed.recentEvents : [],
    };
  } catch {
    cachedStore = createEmptyTelemetryStore(true);
  }
  return cachedStore;
}

async function writeTelemetryDisk(data: TelemetryStoreData): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${TELEMETRY_PATH}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, TELEMETRY_PATH);
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!cachedStore) return;
    const snapshot = cachedStore;
    flushChain = flushChain.then(() => writeTelemetryDisk(snapshot)).catch(() => undefined);
  }, 1500);
}

export async function flushTelemetryImmediately(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!cachedStore) return;
  const snapshot = cachedStore;
  flushChain = flushChain.then(() => writeTelemetryDisk(snapshot));
  await flushChain;
}

export async function recordTelemetryEvents(
  events: UsageEventInput[]
): Promise<{ accepted: number; enabled: boolean }> {
  const store = await loadTelemetryStore();
  if (!store.enabled) return { accepted: 0, enabled: false };
  const accepted = applyTelemetryEvents(store, events);
  if (accepted > 0) {
    scheduleFlush();
  }
  return { accepted, enabled: store.enabled };
}

export async function getTelemetryReport(range: UsageStatsRange): Promise<UsageStatsReport> {
  const store = await loadTelemetryStore();
  return buildUsageStatsReport(store, range);
}

export async function setTelemetryEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
  const store = await loadTelemetryStore();
  store.enabled = Boolean(enabled);
  await flushTelemetryImmediately();
  return { enabled: store.enabled };
}

export async function resetTelemetryStore(): Promise<void> {
  const current = await loadTelemetryStore();
  cachedStore = createEmptyTelemetryStore(current.enabled);
  await flushTelemetryImmediately();
}
