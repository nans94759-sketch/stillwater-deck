import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { isStandaloneDesktopMode, resolveProjectRoot } from './store.js';
import {
  normalizeDeepSeekModel,
  sanitizeForLlm,
  streamDeepSeekMultiTurn,
} from './aiClient.js';
import { expandUserPath, scanAllAgentSources } from './agentAdapters.js';
import type {
  AgentSourceConfig,
  AiTokenUsage,
  DailyDigestIssueSummary,
  DeepSeekModelId,
  ProjectProgress,
  TaskItem,
  TaskPriority,
  WeeklySummaryActionItem,
  WeeklySummaryIssueDetail,
  WeeklySummaryIssueSummary,
  WeeklySummaryMissedSlot,
  WeeklySummaryRunRecord,
  WeeklySummaryScheduleConfig,
  WeeklySummarySection,
  WeeklySummarySnapshot,
  WeeklySummaryTriggerSource,
} from '../shared/types.js';

const HOME = os.homedir();
const DATA_DIR = path.join(resolveProjectRoot(), 'data');
export const DEFAULT_WEEKLY_REPORTS_DIR = isStandaloneDesktopMode()
  ? path.join(DATA_DIR, 'weekly-reports')
  : path.join(HOME, '.gemini', 'antigravity', 'scratch', 'weekly-reports');
export const DEFAULT_BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');
export const DEFAULT_SCRATCH_DIR = path.join(HOME, '.gemini', 'antigravity', 'scratch');
export const WEEKLY_SUMMARY_STATE_PATH = path.join(DATA_DIR, 'weekly-summary-state.json');

const LIVE_WINDOW_MS = 15 * 60_000;
const MISSED_WINDOW_MAX_AGE_MS = 6 * 86_400_000;
const SCHEDULER_INTERVAL_MS = 60_000;
const MAX_RECENT_RUNS = 20;
const MAX_EVIDENCE_CHARS = 45_000;

const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const SHORT_WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export const DEFAULT_WEEKLY_SCHEDULE: WeeklySummaryScheduleConfig = {
  enabled: true,
  dayOfWeek: 5,
  hour: 22,
  minute: 0,
  timezone: 'Asia/Shanghai',
  model: 'deepseek-reasoner',
  lookbackDays: 7,
  missedWindowPolicy: 'banner_only',
};

export interface PersistedReportMeta {
  generatedByStillwater?: boolean;
  model?: DeepSeekModelId;
  trigger?: WeeklySummaryTriggerSource;
  usage?: AiTokenUsage;
  slotKey?: string;
}

export interface WeeklySummaryPersistedState {
  schedule: WeeklySummaryScheduleConfig;
  lastAttemptedSlotKey?: string;
  lastSuccessSlotKey?: string;
  dismissedMissedSlotKey?: string;
  recentRuns: WeeklySummaryRunRecord[];
  reportsMeta: Record<string, PersistedReportMeta>;
}

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dayOfWeek: number;
  dateStr: string;
}

export interface WeeklyScheduleEvaluation {
  latestSlotKey: string;
  latestSlotIso: string;
  latestSlotMs: number;
  nextRunAt: string | null;
  shouldTriggerNow: boolean;
  missedSlot: WeeklySummaryMissedSlot | null;
}

export type WeeklyLlmRunner = (options: {
  systemPrompt: string;
  userPrompt: string;
  model: DeepSeekModelId;
  signal: AbortSignal;
  onContentDelta: (chunk: string) => void;
}) => Promise<{
  content: string;
  usage: AiTokenUsage;
  model: DeepSeekModelId;
  aborted: boolean;
}>;

export interface CollectedWeeklyEvidence {
  generatedAt: string;
  targetDate: string;
  lookbackDays: number;
  cutoffIso: string;
  stats: {
    activeConvs: number;
    mainConvs: number;
    cronConvs: number;
    userInputs: number;
    artifacts: number;
    scratchFiles: number;
  };
  dailyCounts: Array<{ date: string; count: number }>;
  evidenceMarkdown: string;
}

let stateWriteQueue: Promise<void> = Promise.resolve();
let activeRun: WeeklySummaryRunRecord | null = null;
let activeAbortController: AbortController | null = null;
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerTickRunning = false;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dayOfWeek = SHORT_WEEKDAY_MAP[map.weekday || ''] ?? date.getUTCDay();
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dayOfWeek,
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

function zonedToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const targetUtcAsLocal = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetUtcAsLocal - 8 * 3_600_000;
  for (let i = 0; i < 3; i += 1) {
    const parts = getZonedParts(new Date(guess), timeZone);
    const actualAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0
    );
    const diff = targetUtcAsLocal - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

function addCalendarDays(year: number, month: number, day: number, deltaDays: number) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function formatIsoInTimezone(utcMs: number, timeZone: string): string {
  const d = new Date(utcMs);
  const parts = getZonedParts(d, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    0
  );
  const offsetMinutes = Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60_000);
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMinutes);
  const oh = pad2(Math.floor(absMin / 60));
  const om = pad2(absMin % 60);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(
    parts.minute
  )}:${pad2(parts.second)}${sign}${oh}:${om}`;
}

export function normalizeScheduleConfig(
  raw?: Partial<WeeklySummaryScheduleConfig> | null
): WeeklySummaryScheduleConfig {
  const day = Number(raw?.dayOfWeek);
  const hour = Number(raw?.hour);
  const minute = Number(raw?.minute);
  const lookback = Number(raw?.lookbackDays);
  const tz = typeof raw?.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : 'Asia/Shanghai';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
  } catch {
    return { ...DEFAULT_WEEKLY_SCHEDULE };
  }
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_WEEKLY_SCHEDULE.enabled,
    dayOfWeek: Number.isInteger(day) && day >= 0 && day <= 6 ? day : DEFAULT_WEEKLY_SCHEDULE.dayOfWeek,
    hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DEFAULT_WEEKLY_SCHEDULE.hour,
    minute:
      Number.isInteger(minute) && minute >= 0 && minute <= 59
        ? minute
        : DEFAULT_WEEKLY_SCHEDULE.minute,
    timezone: tz,
    model: normalizeDeepSeekModel(raw?.model),
    lookbackDays:
      Number.isInteger(lookback) && lookback >= 1 && lookback <= 30
        ? lookback
        : DEFAULT_WEEKLY_SCHEDULE.lookbackDays,
    missedWindowPolicy: 'banner_only',
  };
}

/**
 * Pure schedule evaluator for weekly summary triggers and Policy A missed-window detection.
 */
export function evaluateWeeklyScheduleSlot(
  config: WeeklySummaryScheduleConfig,
  now: Date,
  existingReportDates: string[],
  persisted: Pick<WeeklySummaryPersistedState, 'lastAttemptedSlotKey' | 'dismissedMissedSlotKey'>
): WeeklyScheduleEvaluation {
  const tz = config.timezone || 'Asia/Shanghai';
  const nowParts = getZonedParts(now, tz);
  const nowMs = now.getTime();
  const daysSince = (nowParts.dayOfWeek - config.dayOfWeek + 7) % 7;
  const candDate = addCalendarDays(nowParts.year, nowParts.month, nowParts.day, -daysSince);
  const candMs = zonedToUtcMs(
    candDate.year,
    candDate.month,
    candDate.day,
    config.hour,
    config.minute,
    tz
  );

  let latestDate = candDate;
  let latestMs = candMs;
  let nextDate = addCalendarDays(candDate.year, candDate.month, candDate.day, 7);
  let nextMs = zonedToUtcMs(nextDate.year, nextDate.month, nextDate.day, config.hour, config.minute, tz);

  if (candMs > nowMs) {
    nextDate = candDate;
    nextMs = candMs;
    latestDate = addCalendarDays(candDate.year, candDate.month, candDate.day, -7);
    latestMs = zonedToUtcMs(
      latestDate.year,
      latestDate.month,
      latestDate.day,
      config.hour,
      config.minute,
      tz
    );
  }

  const latestSlotKey = `${latestDate.year}-${pad2(latestDate.month)}-${pad2(latestDate.day)}`;
  const latestSlotIso = formatIsoInTimezone(latestMs, tz);
  const nextRunAt = config.enabled ? formatIsoInTimezone(nextMs, tz) : null;

  const hasReportForSlot = existingReportDates.some((d) => d >= latestSlotKey);
  const inLiveWindow = nowMs >= latestMs && nowMs < latestMs + LIVE_WINDOW_MS;
  const shouldTriggerNow =
    config.enabled &&
    inLiveWindow &&
    !hasReportForSlot &&
    persisted.lastAttemptedSlotKey !== latestSlotKey;

  const pastLiveWindow =
    nowMs >= latestMs + LIVE_WINDOW_MS && nowMs - latestMs <= MISSED_WINDOW_MAX_AGE_MS;
  const missedSlot: WeeklySummaryMissedSlot | null =
    config.enabled &&
    pastLiveWindow &&
    !hasReportForSlot &&
    persisted.dismissedMissedSlotKey !== latestSlotKey
      ? {
          slotKey: latestSlotKey,
          scheduledAt: latestSlotIso,
          label: `${latestSlotKey} ${pad2(config.hour)}:${pad2(config.minute)}`,
        }
      : null;

  return {
    latestSlotKey,
    latestSlotIso,
    latestSlotMs: latestMs,
    nextRunAt,
    shouldTriggerNow,
    missedSlot,
  };
}

function inferWeekdayFromDate(dateStr: string): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? '' : WEEKDAYS_ZH[d.getDay()] || '';
}

function stripMarkdownDecorators(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\r/g, '')
    .trim();
}

function normalizePriority(raw: string): TaskPriority {
  const lower = raw.toLowerCase();
  if (lower.includes('p0')) return 'p0';
  if (lower.includes('p2')) return 'p2';
  if (lower.includes('p3')) return 'p3';
  return 'p1';
}

export function parseWeeklySummaryMarkdown(
  filename: string,
  filePath: string,
  rawMarkdown: string,
  updatedAt: string,
  meta?: PersistedReportMeta
): WeeklySummaryIssueDetail {
  const dateMatch = filename.match(/^(\d{4}-\d{2}-\d{2})/);
  const date = dateMatch ? dateMatch[1] : filename.replace(/\.md$/i, '');
  const id = date;
  const lines = rawMarkdown.replace(/\r/g, '').split('\n');

  let title = `${date} 周度工作总结`;
  for (const line of lines.slice(0, 20)) {
    const t = line.trim();
    if (t.startsWith('# ')) {
      title = t.replace(/^#\s+/, '').trim();
      break;
    }
  }

  const headingIndices: Array<{ idx: number; heading: string }> = [];
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (/^##\s+/.test(trimmed)) {
      headingIndices.push({ idx, heading: trimmed.replace(/^##\s+/, '').trim() });
    }
  });

  const sections: WeeklySummarySection[] = [];
  for (let i = 0; i < headingIndices.length; i += 1) {
    const start = headingIndices[i].idx;
    const end = i + 1 < headingIndices.length ? headingIndices[i + 1].idx : lines.length;
    const body = lines.slice(start + 1, end).join('\n').trim();
    if (!body) continue;
    const heading = headingIndices[i].heading;
    const shortTitle = heading
      .replace(/^[一二三四五六七八九十]+[、.．]\s*/, '')
      .replace(/^\d+[、.．]\s*/, '')
      .slice(0, 18)
      .trim();
    sections.push({
      title: heading,
      shortTitle: shortTitle || heading.slice(0, 18),
      rawMd: body,
    });
  }

  const actionItems: WeeklySummaryActionItem[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 3) continue;
    const prioCell = stripMarkdownDecorators(cells[0]);
    if (!/^P[0-3]$/i.test(prioCell)) continue;
    const area = stripMarkdownDecorators(cells[1] || '综合');
    const actionRaw = stripMarkdownDecorators(cells[2] || '');
    const outcomeRaw = stripMarkdownDecorators(cells[3] || '');
    if (!actionRaw) continue;
    const firstLine =
      actionRaw
        .split('\n')
        .map((l) => l.replace(/^[①②③④⑤⑥⑦⑧⑨⑩\-\*\d\.\s]+/, '').trim())
        .find(Boolean) || actionRaw;
    const actionTitle = firstLine.length > 34 ? `${firstLine.slice(0, 34)}…` : firstLine;
    const detailParts = [actionRaw];
    if (outcomeRaw) detailParts.push(`预期结果：${outcomeRaw}`);
    actionItems.push({
      priority: normalizePriority(prioCell),
      area: area || '综合',
      title: `${area ? `[${area}] ` : ''}${actionTitle}`,
      detail: detailParts.join('\n'),
    });
  }

  const previewLine =
    lines.find((l) => {
      const t = l.trim();
      return (
        t.length >= 16 &&
        !t.startsWith('#') &&
        !t.startsWith('|') &&
        !t.startsWith('---') &&
        !t.startsWith('**统计周期**') &&
        !t.startsWith('**生成日期**') &&
        !t.startsWith('**数据来源**')
      );
    }) ||
    sections[0]?.title ||
    title;

  return {
    id,
    date,
    weekday: inferWeekdayFromDate(date),
    filename,
    filePath,
    title,
    sectionCount: sections.length,
    actionCount: actionItems.length,
    charCount: rawMarkdown.length,
    preview: stripMarkdownDecorators(previewLine).slice(0, 140),
    updatedAt,
    generatedByStillwater: meta?.generatedByStillwater,
    model: meta?.model,
    trigger: meta?.trigger,
    usage: meta?.usage,
    sections,
    actionItems,
    rawMarkdown,
  };
}

async function readPersistedState(
  statePath = WEEKLY_SUMMARY_STATE_PATH
): Promise<WeeklySummaryPersistedState> {
  try {
    const raw = await fs.readFile(statePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<WeeklySummaryPersistedState>;
    return {
      schedule: normalizeScheduleConfig(parsed.schedule),
      lastAttemptedSlotKey:
        typeof parsed.lastAttemptedSlotKey === 'string' ? parsed.lastAttemptedSlotKey : undefined,
      lastSuccessSlotKey:
        typeof parsed.lastSuccessSlotKey === 'string' ? parsed.lastSuccessSlotKey : undefined,
      dismissedMissedSlotKey:
        typeof parsed.dismissedMissedSlotKey === 'string'
          ? parsed.dismissedMissedSlotKey
          : undefined,
      recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns.slice(0, MAX_RECENT_RUNS) : [],
      reportsMeta:
        parsed.reportsMeta && typeof parsed.reportsMeta === 'object' ? parsed.reportsMeta : {},
    };
  } catch {
    return {
      schedule: isStandaloneDesktopMode()
        ? { ...DEFAULT_WEEKLY_SCHEDULE, enabled: false }
        : { ...DEFAULT_WEEKLY_SCHEDULE },
      recentRuns: [],
      reportsMeta: {},
    };
  }
}

async function mutatePersistedState(
  mutator: (cur: WeeklySummaryPersistedState) => WeeklySummaryPersistedState,
  statePath = WEEKLY_SUMMARY_STATE_PATH
): Promise<WeeklySummaryPersistedState> {
  let result!: WeeklySummaryPersistedState;
  stateWriteQueue = stateWriteQueue
    .catch(() => undefined)
    .then(async () => {
      const cur = await readPersistedState(statePath);
      result = mutator(cur);
      await fs.mkdir(path.dirname(statePath), { recursive: true });
      const tmp = `${statePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(result, null, 2), 'utf-8');
      await fs.rename(tmp, statePath);
    });
  await stateWriteQueue;
  return result;
}

async function scanWeeklyReportsOnDisk(
  reportsDir = DEFAULT_WEEKLY_REPORTS_DIR,
  reportsMeta: Record<string, PersistedReportMeta> = {}
): Promise<{ sourceFound: boolean; details: WeeklySummaryIssueDetail[] }> {
  const resolvedReportsDir = expandUserPath(reportsDir);
  if (!fsSync.existsSync(resolvedReportsDir)) {
    return { sourceFound: false, details: [] };
  }
  const entries = await fs.readdir(resolvedReportsDir);
  const mdFiles = entries
    .filter((name) => /^\d{4}-\d{2}-\d{2}-weekly-summary\.md$/i.test(name))
    .sort((a, b) => b.localeCompare(a));

  const details: WeeklySummaryIssueDetail[] = [];
  for (const filename of mdFiles) {
    const filePath = path.join(resolvedReportsDir, filename);
    try {
      const [stat, raw] = await Promise.all([
        fs.stat(filePath),
        fs.readFile(filePath, 'utf-8'),
      ]);
      const dateMatch = filename.match(/^(\d{4}-\d{2}-\d{2})/);
      const dateKey = dateMatch ? dateMatch[1] : filename;
      details.push(
        parseWeeklySummaryMarkdown(
          filename,
          filePath,
          raw,
          stat.mtime.toISOString(),
          reportsMeta[dateKey]
        )
      );
    } catch {
      // skip unreadable report
    }
  }
  details.sort((a, b) => b.date.localeCompare(a.date));
  return { sourceFound: true, details };
}

export async function getWeeklySummarySnapshot(options?: {
  reportsDir?: string;
  statePath?: string;
  now?: Date;
}): Promise<WeeklySummarySnapshot> {
  const reportsDir = expandUserPath(options?.reportsDir?.trim() || DEFAULT_WEEKLY_REPORTS_DIR);
  const statePath = options?.statePath ?? WEEKLY_SUMMARY_STATE_PATH;
  const now = options?.now ?? new Date();

  const state = await readPersistedState(statePath);
  const { sourceFound, details } = await scanWeeklyReportsOnDisk(reportsDir, state.reportsMeta);
  const existingDates = details.map((d) => d.date);
  const evaluation = evaluateWeeklyScheduleSlot(state.schedule, now, existingDates, state);

  const reports: WeeklySummaryIssueSummary[] = details.map((d) => ({
    id: d.id,
    date: d.date,
    weekday: d.weekday,
    filename: d.filename,
    filePath: d.filePath,
    title: d.title,
    sectionCount: d.sectionCount,
    actionCount: d.actionCount,
    charCount: d.charCount,
    preview: d.preview,
    updatedAt: d.updatedAt,
    generatedByStillwater: d.generatedByStillwater,
    model: d.model,
    trigger: d.trigger,
    usage: d.usage,
  }));

  return {
    sourceDir: reportsDir,
    sourceFound,
    scannedAt: now.toISOString(),
    totalReports: reports.length,
    latestDate: reports[0]?.date || '',
    reports,
    schedule: state.schedule,
    nextRunAt: evaluation.nextRunAt,
    missedSlot: evaluation.missedSlot,
    activeRun: activeRun ? { ...activeRun } : null,
    recentRuns: state.recentRuns,
  };
}

export async function getWeeklySummaryDetail(
  id: string,
  options?: { reportsDir?: string; statePath?: string }
): Promise<WeeklySummaryIssueDetail | null> {
  const reportsDir = expandUserPath(options?.reportsDir?.trim() || DEFAULT_WEEKLY_REPORTS_DIR);
  const statePath = options?.statePath ?? WEEKLY_SUMMARY_STATE_PATH;
  const state = await readPersistedState(statePath);
  const { details } = await scanWeeklyReportsOnDisk(reportsDir, state.reportsMeta);
  return details.find((d) => d.id === id || d.date === id) ?? null;
}

export async function updateWeeklySummarySchedule(
  patch: Partial<WeeklySummaryScheduleConfig>,
  options?: { reportsDir?: string; statePath?: string; now?: Date }
): Promise<WeeklySummarySnapshot> {
  const statePath = options?.statePath ?? WEEKLY_SUMMARY_STATE_PATH;
  await mutatePersistedState(
    (cur) => ({
      ...cur,
      schedule: normalizeScheduleConfig({ ...cur.schedule, ...patch }),
    }),
    statePath
  );
  return getWeeklySummarySnapshot(options);
}

export async function dismissWeeklySummaryMissed(options?: {
  slotKey?: string;
  reportsDir?: string;
  statePath?: string;
  now?: Date;
}): Promise<WeeklySummarySnapshot> {
  const statePath = options?.statePath ?? WEEKLY_SUMMARY_STATE_PATH;
  const snap = await getWeeklySummarySnapshot(options);
  const targetSlotKey = options?.slotKey || snap.missedSlot?.slotKey;
  if (targetSlotKey) {
    await mutatePersistedState(
      (cur) => ({
        ...cur,
        dismissedMissedSlotKey: targetSlotKey,
      }),
      statePath
    );
  }
  return getWeeklySummarySnapshot(options);
}

function cleanUserInputContent(raw: unknown): string {
  let text = '';
  if (typeof raw === 'string') {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const rec = part as Record<string, unknown>;
          return String(rec.text || rec.content || '');
        }
        return '';
      })
      .join('\n');
  } else if (raw && typeof raw === 'object') {
    text = JSON.stringify(raw);
  }

  const reqMatch = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  if (reqMatch) {
    text = reqMatch[1];
  } else {
    text = text.replace(/<ADDITIONAL_METADATA>[\s\S]*/i, '');
    text = text.replace(/<SYSTEM_MESSAGE>[\s\S]*/i, '');
  }
  return text.replace(/\s+/g, ' ').trim();
}

function extractPlannerResponseText(obj: Record<string, unknown>): string {
  const candidate = obj.response ?? obj.content ?? obj.text ?? '';
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }
  return '';
}

async function scanRecentScratchFiles(
  scratchDir: string,
  cutoffMs: number
): Promise<Array<{ relPath: string; mtimeIso: string; size: number }>> {
  if (!fsSync.existsSync(scratchDir)) return [];
  const results: Array<{ relPath: string; mtimeIso: string; size: number }> = [];
  const skipDirs = new Set(['venv', '.venv', 'node_modules', '.git', 'weekly-reports', '__pycache__']);

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 3 || results.length >= 60) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (results.length >= 60) break;
      if (ent.name === '.DS_Store') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (skipDirs.has(ent.name)) continue;
        await walk(full, depth + 1);
      } else if (ent.isFile()) {
        try {
          const st = await fs.stat(full);
          if (st.mtimeMs >= cutoffMs) {
            results.push({
              relPath: path.relative(scratchDir, full),
              mtimeIso: st.mtime.toISOString(),
              size: st.size,
            });
          }
        } catch {
          // ignore
        }
      }
    }
  }

  await walk(scratchDir, 1);
  return results.sort((a, b) => b.mtimeIso.localeCompare(a.mtimeIso));
}

export async function collectWeeklyEvidence(options?: {
  brainDir?: string;
  scratchDir?: string;
  agentSources?: AgentSourceConfig[];
  lookbackDays?: number;
  now?: Date;
  timezone?: string;
  activeTasks?: TaskItem[];
  projects?: ProjectProgress[];
  recentDigests?: DailyDigestIssueSummary[];
}): Promise<CollectedWeeklyEvidence> {
  const brainDir = options?.brainDir ?? DEFAULT_BRAIN_DIR;
  const scratchDir = options?.scratchDir ?? DEFAULT_SCRATCH_DIR;
  const lookbackDays = options?.lookbackDays ?? 7;
  const now = options?.now ?? new Date();
  const tz = options?.timezone || 'Asia/Shanghai';
  const cutoffMs = now.getTime() - lookbackDays * 86_400_000;
  const targetDate = getZonedParts(now, tz).dateStr;

  interface ConvSummary {
    convId: string;
    isCron: boolean;
    userInputs: Array<{ time: string; text: string }>;
    outcomes: string[];
    artifacts: Array<{ name: string; mtime: string; chars: number; preview: string }>;
    maxTime: string;
  }

  const convs: ConvSummary[] = [];
  const dailyCounter = new Map<string, number>();

  if (fsSync.existsSync(brainDir)) {
    const dirs = await fs.readdir(brainDir, { withFileTypes: true });
    for (const ent of dirs) {
      if (!ent.isDirectory() || ent.name === 'tempmediaStorage') continue;
      const convDir = path.join(brainDir, ent.name);
      const transcriptPath = path.join(convDir, '.system_generated', 'logs', 'transcript.jsonl');

      let recentDirMtime = 0;
      try {
        recentDirMtime = Math.max(recentDirMtime, (await fs.stat(convDir)).mtimeMs);
        if (fsSync.existsSync(transcriptPath)) {
          recentDirMtime = Math.max(recentDirMtime, (await fs.stat(transcriptPath)).mtimeMs);
        }
      } catch {
        continue;
      }

      let mdEntries: string[] = [];
      try {
        mdEntries = (await fs.readdir(convDir)).filter((f) => f.endsWith('.md')).sort();
        for (const mdName of mdEntries) {
          const st = await fs.stat(path.join(convDir, mdName));
          recentDirMtime = Math.max(recentDirMtime, st.mtimeMs);
        }
      } catch {
        mdEntries = [];
      }

      if (recentDirMtime < cutoffMs) continue;

      const userInputs: Array<{ time: string; text: string }> = [];
      const outcomes: string[] = [];

      if (fsSync.existsSync(transcriptPath)) {
        const rl = readline.createInterface({
          input: fsSync.createReadStream(transcriptPath, { encoding: 'utf-8' }),
          crlfDelay: Infinity,
        });
        for await (const line of rl) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let obj: Record<string, unknown>;
          try {
            obj = JSON.parse(trimmed) as Record<string, unknown>;
          } catch {
            continue;
          }
          const createdAt = typeof obj.created_at === 'string' ? obj.created_at : '';
          const tsMs = createdAt ? Date.parse(createdAt) : NaN;
          if (Number.isNaN(tsMs) || tsMs < cutoffMs) continue;

          const entryType = obj.type ?? obj.role;
          if (entryType === 'USER_INPUT') {
            const text = cleanUserInputContent(obj.content ?? obj.text ?? obj.message ?? '');
            if (!text) continue;
            const localParts = getZonedParts(new Date(tsMs), tz);
            dailyCounter.set(localParts.dateStr, (dailyCounter.get(localParts.dateStr) || 0) + 1);
            userInputs.push({
              time: `${localParts.dateStr.slice(5)} ${pad2(localParts.hour)}:${pad2(localParts.minute)}`,
              text,
            });
          } else if (entryType === 'PLANNER_RESPONSE' && !obj.tool_calls) {
            const resp = extractPlannerResponseText(obj);
            if (resp) {
              outcomes.push(resp.replace(/\s+/g, ' ').slice(0, 420));
              if (outcomes.length > 2) outcomes.shift();
            }
          }
        }
      }

      const artifacts: Array<{ name: string; mtime: string; chars: number; preview: string }> = [];
      for (const mdName of mdEntries) {
        const mdPath = path.join(convDir, mdName);
        try {
          const st = await fs.stat(mdPath);
          if (st.mtimeMs < cutoffMs) continue;
          const content = await fs.readFile(mdPath, 'utf-8');
          artifacts.push({
            name: mdName,
            mtime: st.mtime.toISOString(),
            chars: content.length,
            preview: content.replace(/\n{3,}/g, '\n\n').slice(0, 900).trim(),
          });
        } catch {
          // ignore
        }
      }

      if (userInputs.length > 0 || artifacts.length > 0) {
        const isCron =
          userInputs.length === 1 &&
          userInputs[0].text.includes('每天日报') &&
          artifacts.length === 0;
        const maxTime =
          userInputs[userInputs.length - 1]?.time ||
          artifacts[artifacts.length - 1]?.mtime.slice(5, 16) ||
          '';
        convs.push({
          convId: ent.name,
          isCron,
          userInputs,
          outcomes,
          artifacts,
          maxTime,
        });
      }
    }
  }

  const scratchFiles = await scanRecentScratchFiles(scratchDir, cutoffMs);

  // Merge multi-agent sessions unless isolated to a custom brainDir fixture without agentSources
  const shouldScanAgents = options?.agentSources !== undefined || !options?.brainDir;
  const agentScan = shouldScanAgents
    ? await scanAllAgentSources(options?.agentSources).catch(() => ({
        entries: [],
        sourcesAvailable: {},
        sources: [],
      }))
    : { entries: [], sourcesAvailable: {}, sources: [] };
  const multiAgentEntries = agentScan.entries
    .filter((e) => e.updatedAtMs >= cutoffMs && (convs.length === 0 || e.source !== 'antigravity'))
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, 60);

  for (const e of multiAgentEntries) {
    const localParts = getZonedParts(new Date(e.updatedAtMs), tz);
    if (e.source !== 'antigravity') {
      dailyCounter.set(localParts.dateStr, (dailyCounter.get(localParts.dateStr) || 0) + 1);
    }
  }

  convs.sort(
    (a, b) =>
      b.userInputs.length * 3 +
      b.artifacts.length * 5 -
      (a.userInputs.length * 3 + a.artifacts.length * 5)
  );

  const mainConvs = convs.filter((c) => !c.isCron);
  const cronConvs = convs.filter((c) => c.isCron);
  const totalUserInputs = convs.reduce((s, c) => s + c.userInputs.length, 0) + multiAgentEntries.length;
  const totalArtifacts = convs.reduce((s, c) => s + c.artifacts.length, 0);
  const dailyCounts = Array.from(dailyCounter.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  const lines: string[] = [
    `# 本周工作原始实证汇总（截至 ${targetDate}，近 ${lookbackDays} 天）`,
    `- 统计窗口：${new Date(cutoffMs).toISOString()} ～ ${now.toISOString()}`,
    `- 活跃对话：${convs.length + multiAgentEntries.length} 个（主业务对话 ${mainConvs.length} 个 + 多端 Agent 会话 ${multiAgentEntries.length} 条 + 定时任务 ${cronConvs.length} 个）`,
    `- 累计用户指令：${totalUserInputs} 轮`,
    `- 对话内 .md Artifacts：${totalArtifacts} 份`,
    `- Scratch 近期改动文件：${scratchFiles.length} 个`,
    `- 每日指令分布：${dailyCounts.map((d) => `${d.date}(${d.count})`).join('、') || '无'}`,
    '',
  ];

  if (options?.activeTasks && options.activeTasks.length > 0) {
    lines.push('## 止水台进行中与高优待办');
    for (const t of options.activeTasks.slice(0, 15)) {
      lines.push(`- [${t.priority}/${t.status}/${t.tag}] ${t.title}`);
    }
    lines.push('');
  }

  if (options?.projects && options.projects.length > 0) {
    lines.push('## 止水台追踪项目');
    for (const p of options.projects.slice(0, 10)) {
      lines.push(`- ${p.name} (${p.status})：${p.summary.slice(0, 120)}`);
    }
    lines.push('');
  }

  if (options?.recentDigests && options.recentDigests.length > 0) {
    lines.push('## 近 7 天每日晨报记录');
    for (const d of options.recentDigests.slice(0, 7)) {
      lines.push(`- ${d.date} ${d.title}`);
    }
    lines.push('');
  }

  if (scratchFiles.length > 0) {
    lines.push('## Scratch 工作区近期产出');
    for (const f of scratchFiles.slice(0, 20)) {
      lines.push(`- ${f.relPath} (${f.size} bytes, ${f.mtimeIso.slice(0, 16)})`);
    }
    lines.push('');
  }

  if (multiAgentEntries.length > 0) {
    lines.push('## 多端 AI Agent 近期会话记录');
    for (const e of multiAgentEntries.slice(0, 40)) {
      const localParts = getZonedParts(new Date(e.updatedAtMs), tz);
      const proj = path.basename(e.projectPath) || e.projectPath;
      lines.push(
        `- [${e.sourceLabel || e.source}] [${localParts.dateStr.slice(5)} ${pad2(localParts.hour)}:${pad2(localParts.minute)}] ${proj}: ${e.title.slice(0, 140)}`
      );
    }
    lines.push('');
  }

  lines.push('## 主业务对话与交付物明细（按交互密度排序）');
  for (const c of mainConvs) {
    if (lines.join('\n').length >= MAX_EVIDENCE_CHARS - 1200) break;
    lines.push(
      `### 对话 ${c.convId.slice(0, 8)} (${c.convId}) | 轮次=${c.userInputs.length} | Artifacts=${c.artifacts.length} | 最近=${c.maxTime}`
    );
    const maxInputs = c.userInputs.length > 20 ? 16 : c.userInputs.length;
    const sampledInputs =
      c.userInputs.length > maxInputs
        ? [...c.userInputs.slice(0, 8), ...c.userInputs.slice(-(maxInputs - 8))]
        : c.userInputs;
    for (const u of sampledInputs) {
      lines.push(`- [${u.time}] ${u.text.slice(0, 260)}`);
    }
    for (const art of c.artifacts) {
      lines.push(`- [Artifact: ${art.name} | ${art.chars} chars] ${art.preview.slice(0, 500).replace(/\n/g, ' ')}`);
    }
    for (const out of c.outcomes) {
      lines.push(`- [最终回复摘要] ${out}`);
    }
    lines.push('');
  }

  const sanitized = sanitizeForLlm(lines.join('\n'));
  const evidenceMarkdown =
    sanitized.length > MAX_EVIDENCE_CHARS
      ? `${sanitized.slice(0, MAX_EVIDENCE_CHARS)}\n\n[...已按字符预算截断]`
      : sanitized;

  return {
    generatedAt: now.toISOString(),
    targetDate,
    lookbackDays,
    cutoffIso: new Date(cutoffMs).toISOString(),
    stats: {
      activeConvs: convs.length + multiAgentEntries.length,
      mainConvs: mainConvs.length + multiAgentEntries.length,
      cronConvs: cronConvs.length,
      userInputs: totalUserInputs,
      artifacts: totalArtifacts,
      scratchFiles: scratchFiles.length,
    },
    dailyCounts,
    evidenceMarkdown,
  };
}

function buildWeeklySummaryPrompts(evidence: CollectedWeeklyEvidence): {
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt = `你是用户的个人工程与商业总参谋（止水台 Command Deck）。请严格基于提供的一手实证数据，撰写一份中文《周度工作总结、核心复盘与下周改进方案》Markdown 文档。

【写作铁律】
1. 100% 忠于输入证据：只能陈述在输入里看到的项目名、对话短 ID（如 \`048a49bb\`）、文件、指标和结论，严禁编造未出现的数字、成果或时间。
2. 禁止 AI 腔与空洞套话：直奔事实与工程/商业判断，禁用“不是A而是B”“赋能/抓手/组合拳”等空词，严禁生造抽象拼词，严禁奉承。
3. 必须严格输出以下 4 个一级/二级结构（可直接作为完整 \`.md\` 文件保存）：
   - 开头元信息：**统计周期**、**生成日期**（${evidence.targetDate}）、**数据来源**（引用真实统计数字）
   - \`## 一、 本周核心工作总览\`（含业务/项目专项汇总 Markdown 表格 + \`### 分专项详述\`）
   - \`## 二、 关键亮点与突破\`（提炼 3–4 条最高杠杆或商业/工程价值突破）
   - \`## 三、 问题诊断与瓶颈分析\`（结合对话中的具体返工、排错与纠偏轨迹，定位 3–5 项痛点与根因）
   - \`## 四、 具体改进方案与下周行动建议\`（包含可执行机制改进 + 一张标准 \`| 优先级 | 所属专项 | 下周核心动作 | 预期结果 |\` 表格，优先级用 \`**P0**\` / \`**P1**\` / \`**P2**\`）`;

  const userPrompt = `请根据以下过去 ${evidence.lookbackDays} 天的本地扫描实证生成 ${evidence.targetDate} 的周度总结报告（直接输出完整 Markdown 正文，不要在最外层包裹 \`\`\`markdown 代码块）：\n\n${evidence.evidenceMarkdown}`;

  return { systemPrompt, userPrompt };
}

export async function runWeeklySummaryGeneration(options: {
  trigger: WeeklySummaryTriggerSource;
  slotKey?: string;
  targetDate?: string;
  model?: DeepSeekModelId;
  reportsDir?: string;
  brainDir?: string;
  scratchDir?: string;
  agentSources?: AgentSourceConfig[];
  statePath?: string;
  lookbackDays?: number;
  now?: Date;
  activeTasks?: TaskItem[];
  projects?: ProjectProgress[];
  recentDigests?: DailyDigestIssueSummary[];
  llmRunner?: WeeklyLlmRunner;
}): Promise<WeeklySummaryRunRecord> {
  if (activeRun) {
    throw new Error('已有周报生成任务正在运行，请等待完成或先中止当前任务');
  }

  const reportsDir = expandUserPath(options.reportsDir?.trim() || DEFAULT_WEEKLY_REPORTS_DIR);
  const statePath = options.statePath ?? WEEKLY_SUMMARY_STATE_PATH;
  const now = options.now ?? new Date();
  const state = await readPersistedState(statePath);
  const model = normalizeDeepSeekModel(options.model ?? state.schedule.model);
  const lookbackDays = options.lookbackDays ?? state.schedule.lookbackDays ?? 7;
  const targetDate =
    options.targetDate ?? getZonedParts(now, state.schedule.timezone).dateStr;
  const slotKey = options.slotKey ?? targetDate;

  const controller = new AbortController();
  activeAbortController = controller;
  const run: WeeklySummaryRunRecord = {
    id: `ws-${crypto.randomBytes(4).toString('hex')}`,
    slotKey,
    targetDate,
    trigger: options.trigger,
    model,
    phase: 'scanning',
    startedAt: now.toISOString(),
    streamedChars: 0,
  };
  activeRun = run;

  if (options.trigger === 'scheduled') {
    await mutatePersistedState(
      (cur) => ({
        ...cur,
        lastAttemptedSlotKey: slotKey,
      }),
      statePath
    );
  }

  try {
    const evidence = await collectWeeklyEvidence({
      brainDir: options.brainDir,
      scratchDir: options.scratchDir,
      agentSources: options.agentSources,
      lookbackDays,
      now,
      timezone: state.schedule.timezone,
      activeTasks: options.activeTasks,
      projects: options.projects,
      recentDigests: options.recentDigests,
    });
    run.stats = {
      activeConvs: evidence.stats.activeConvs,
      mainConvs: evidence.stats.mainConvs,
      userInputs: evidence.stats.userInputs,
      artifacts: evidence.stats.artifacts,
      scratchFiles: evidence.stats.scratchFiles,
    };

    if (controller.signal.aborted) {
      throw new Error('已手动取消周报生成');
    }

    run.phase = 'generating';
    const { systemPrompt, userPrompt } = buildWeeklySummaryPrompts(evidence);

    const runner: WeeklyLlmRunner =
      options.llmRunner ??
      (async (req) => {
        const res = await streamDeepSeekMultiTurn({
          systemPrompt: req.systemPrompt,
          history: [],
          userPrompt: req.userPrompt,
          model: req.model,
          maxTokens: 8192,
          temperature: 0.3,
          timeoutMs: 240_000,
          signal: req.signal,
          onContentDelta: req.onContentDelta,
        });
        return {
          content: res.content,
          usage: res.usage,
          model: res.model,
          aborted: res.aborted,
        };
      });

    const llmRes = await runner({
      systemPrompt,
      userPrompt,
      model,
      signal: controller.signal,
      onContentDelta: (chunk) => {
        run.streamedChars = (run.streamedChars || 0) + chunk.length;
      },
    });

    if (llmRes.aborted || controller.signal.aborted) {
      run.phase = 'cancelled';
      run.finishedAt = new Date().toISOString();
      run.usage = llmRes.usage;
      await mutatePersistedState(
        (cur) => ({
          ...cur,
          recentRuns: [{ ...run }, ...cur.recentRuns].slice(0, MAX_RECENT_RUNS),
        }),
        statePath
      );
      return { ...run };
    }

    const cleanedMarkdown = llmRes.content
      .replace(/^```(?:markdown|md)?\s*\n/i, '')
      .replace(/\n```\s*$/i, '')
      .trim();

    if (!cleanedMarkdown) {
      throw new Error('模型返回周报内容为空');
    }

    run.phase = 'saving';
    await fs.mkdir(reportsDir, { recursive: true });
    const reportPath = path.join(reportsDir, `${targetDate}-weekly-summary.md`);
    const tmp = `${reportPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, `${cleanedMarkdown}\n`, 'utf-8');
    await fs.rename(tmp, reportPath);

    run.phase = 'completed';
    run.finishedAt = new Date().toISOString();
    run.reportPath = reportPath;
    run.usage = llmRes.usage;

    await mutatePersistedState(
      (cur) => ({
        ...cur,
        lastSuccessSlotKey: slotKey,
        dismissedMissedSlotKey:
          cur.dismissedMissedSlotKey === slotKey ? undefined : cur.dismissedMissedSlotKey,
        recentRuns: [{ ...run }, ...cur.recentRuns].slice(0, MAX_RECENT_RUNS),
        reportsMeta: {
          ...cur.reportsMeta,
          [targetDate]: {
            generatedByStillwater: true,
            model: llmRes.model,
            trigger: options.trigger,
            usage: llmRes.usage,
            slotKey,
          },
        },
      }),
      statePath
    );

    return { ...run };
  } catch (err) {
    const cancelled = controller.signal.aborted;
    run.phase = cancelled ? 'cancelled' : 'failed';
    run.finishedAt = new Date().toISOString();
    run.error = err instanceof Error ? err.message : String(err);
    await mutatePersistedState(
      (cur) => ({
        ...cur,
        recentRuns: [{ ...run }, ...cur.recentRuns].slice(0, MAX_RECENT_RUNS),
      }),
      statePath
    );
    if (cancelled) {
      return { ...run };
    }
    throw err;
  } finally {
    if (activeRun?.id === run.id) {
      activeRun = null;
      activeAbortController = null;
    }
  }
}

function getActiveRunSnapshot(): WeeklySummaryRunRecord | null {
  return activeRun ? { ...activeRun } : null;
}

export function startWeeklySummaryJob(options: {
  trigger: WeeklySummaryTriggerSource;
  slotKey?: string;
  targetDate?: string;
  model?: DeepSeekModelId;
  reportsDir?: string;
  agentSources?: AgentSourceConfig[];
  activeTasks?: TaskItem[];
  projects?: ProjectProgress[];
  recentDigests?: DailyDigestIssueSummary[];
}): WeeklySummaryRunRecord {
  if (activeRun) {
    throw new Error('已有周报生成任务正在运行');
  }
  const previewRun: WeeklySummaryRunRecord = {
    id: `pending-${Date.now()}`,
    slotKey: options.slotKey || '',
    targetDate: options.targetDate || getZonedParts(new Date(), 'Asia/Shanghai').dateStr,
    trigger: options.trigger,
    model: normalizeDeepSeekModel(options.model),
    phase: 'scanning',
    startedAt: new Date().toISOString(),
    streamedChars: 0,
  };

  void runWeeklySummaryGeneration(options).catch((err) => {
    console.error('[WeeklySummary] Generation failed:', err instanceof Error ? err.message : err);
  });

  return getActiveRunSnapshot() ?? previewRun;
}

export function cancelWeeklySummaryJob(): boolean {
  if (!activeRun || !activeAbortController) return false;
  activeAbortController.abort();
  return true;
}

export async function tickWeeklySummaryScheduler(
  loadContext?: () => Promise<{
    activeTasks?: TaskItem[];
    projects?: ProjectProgress[];
    recentDigests?: DailyDigestIssueSummary[];
    reportsDir?: string;
    agentSources?: AgentSourceConfig[];
  }>
): Promise<boolean> {
  if (schedulerTickRunning || activeRun) return false;
  schedulerTickRunning = true;
  try {
    const state = await readPersistedState();
    if (!state.schedule.enabled) return false;
    const ctx: {
      activeTasks?: TaskItem[];
      projects?: ProjectProgress[];
      recentDigests?: DailyDigestIssueSummary[];
      reportsDir?: string;
      agentSources?: AgentSourceConfig[];
    } = loadContext ? await loadContext().catch(() => ({})) : {};
    const reportsDir = expandUserPath(ctx.reportsDir?.trim() || DEFAULT_WEEKLY_REPORTS_DIR);
    const { details } = await scanWeeklyReportsOnDisk(reportsDir, state.reportsMeta);
    const evaluation = evaluateWeeklyScheduleSlot(
      state.schedule,
      new Date(),
      details.map((d) => d.date),
      state
    );
    if (!evaluation.shouldTriggerNow) return false;

    startWeeklySummaryJob({
      trigger: 'scheduled',
      slotKey: evaluation.latestSlotKey,
      targetDate: evaluation.latestSlotKey,
      model: state.schedule.model,
      ...ctx,
    });
    return true;
  } finally {
    schedulerTickRunning = false;
  }
}

export function startWeeklySummaryScheduler(
  loadContext?: () => Promise<{
    activeTasks?: TaskItem[];
    projects?: ProjectProgress[];
    recentDigests?: DailyDigestIssueSummary[];
    reportsDir?: string;
    agentSources?: AgentSourceConfig[];
  }>
): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void tickWeeklySummaryScheduler(loadContext).catch((err) => {
      console.error('[WeeklySummary] Scheduler tick error:', err instanceof Error ? err.message : err);
    });
  }, SCHEDULER_INTERVAL_MS);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}

export function stopWeeklySummaryScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
