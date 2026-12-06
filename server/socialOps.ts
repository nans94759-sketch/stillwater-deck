import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  SocialContentFormat,
  SocialContentPillar,
  SocialContentStatus,
  SocialOpsSnapshot,
  SocialPlan,
  SocialPlanHorizon,
  SocialPlanKeyResult,
  SocialPlanStatus,
  SocialScheduleItem,
  SocialScheduleMetrics,
} from '../shared/types.js';
import { findPlatformPreset } from '../shared/socialCatalog.js';
import {
  checkSocialOpsSecrets,
  createEmptySocialMetrics,
  getTodayIsoLocal,
} from '../shared/socialOps.js';
import { resolveProjectRoot } from './store.js';

const DEFAULT_SOCIAL_OPS_PATH = path.join(resolveProjectRoot(), 'data', 'social-ops.json');

const VALID_CONTENT_STATUS = new Set<SocialContentStatus>([
  'idea',
  'drafting',
  'ready',
  'published',
  'archived',
]);
const VALID_CONTENT_FORMAT = new Set<SocialContentFormat>([
  'image_text',
  'short_video',
  'long_article',
  'live',
  'thread',
]);
const VALID_CONTENT_PILLAR = new Set<SocialContentPillar>([
  'ai_build',
  'edu_vertical',
  'personal_review',
  'offer_promo',
  'other',
]);
const VALID_PLAN_HORIZON = new Set<SocialPlanHorizon>([
  'weekly',
  'monthly',
  'sprint',
  'quarterly',
]);
const VALID_PLAN_STATUS = new Set<SocialPlanStatus>(['active', 'completed', 'paused']);

export class SocialOpsValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'SocialOpsValidationError';
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex')}`;
}

function createEmptySnapshot(): SocialOpsSnapshot {
  return {
    version: 1,
    plans: [],
    schedule: [],
    updatedAt: '',
  };
}

function normalizeIsoDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
}

function normalizeTime(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : '';
}

function normalizeNonNegNumber(raw: unknown, fallback = 0): number {
  if (raw === null || raw === undefined || raw === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num * 100) / 100;
}

function normalizeMetricValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

function normalizeMetrics(
  raw: Partial<SocialScheduleMetrics> | undefined,
  base: SocialScheduleMetrics = createEmptySocialMetrics()
): SocialScheduleMetrics {
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    views: raw.views !== undefined ? normalizeMetricValue(raw.views) : base.views,
    likes: raw.likes !== undefined ? normalizeMetricValue(raw.likes) : base.likes,
    comments: raw.comments !== undefined ? normalizeMetricValue(raw.comments) : base.comments,
    saves: raw.saves !== undefined ? normalizeMetricValue(raw.saves) : base.saves,
    leads: raw.leads !== undefined ? normalizeMetricValue(raw.leads) : base.leads,
  };
}

function normalizeKeyResults(raw: unknown): SocialPlanKeyResult[] {
  if (!Array.isArray(raw)) return [];
  const results: SocialPlanKeyResult[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<SocialPlanKeyResult>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) continue;
    results.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeId('skr'),
      title,
      current: normalizeNonNegNumber(obj.current, 0),
      target: normalizeNonNegNumber(obj.target, 1),
      unit: typeof obj.unit === 'string' ? obj.unit.trim() : '',
    });
  }
  return results;
}

function normalizePlatformFields(
  platformRaw: unknown,
  platformLabelRaw: unknown
): { platform: string; platformLabel: string } {
  const rawPlatform = typeof platformRaw === 'string' ? platformRaw.trim() : '';
  const rawLabel = typeof platformLabelRaw === 'string' ? platformLabelRaw.trim() : '';
  const preset = findPlatformPreset(rawPlatform) ?? findPlatformPreset(rawLabel);
  if (preset) {
    return {
      platform: preset.id,
      platformLabel: rawLabel || preset.label,
    };
  }
  if (!rawPlatform && !rawLabel) {
    return { platform: 'xiaohongshu', platformLabel: '小红书' };
  }
  const slug =
    rawPlatform ||
    rawLabel
      .toLowerCase()
      .replace(/\s+/g, '_')
      .slice(0, 32) ||
    'other';
  return {
    platform: slug,
    platformLabel: rawLabel || rawPlatform || '其他平台',
  };
}

function assertPlanSecretsSafe(plan: Pick<SocialPlan, 'title' | 'project' | 'periodLabel' | 'notes' | 'keyResults'>): void {
  const suspected = checkSocialOpsSecrets([
    plan.title,
    plan.project,
    plan.periodLabel,
    plan.notes,
    ...plan.keyResults.flatMap((kr) => [kr.title, kr.unit]),
  ]);
  if (suspected) {
    throw new SocialOpsValidationError(
      `安全拦截：检测到疑似敏感凭证（${suspected}）。社媒运营计划仅保存非敏感目标与进度信息。`
    );
  }
}

function assertScheduleSecretsSafe(
  item: Pick<SocialScheduleItem, 'title' | 'project' | 'platformLabel' | 'hook' | 'notes' | 'postUrl'>
): void {
  const suspected = checkSocialOpsSecrets([
    item.title,
    item.project,
    item.platformLabel,
    item.hook,
    item.notes,
    item.postUrl,
  ]);
  if (suspected) {
    throw new SocialOpsValidationError(
      `安全拦截：检测到疑似敏感凭证（${suspected}）。内容排期仅保存非敏感选题与复盘信息。`
    );
  }
}

export interface SocialOpsRepo {
  readonly filePath: string;
  read: () => Promise<SocialOpsSnapshot>;
  createPlan: (input: Partial<SocialPlan>) => Promise<SocialPlan>;
  updatePlan: (id: string, patch: Partial<SocialPlan>) => Promise<SocialPlan | null>;
  deletePlan: (id: string) => Promise<boolean>;
  createScheduleItem: (input: Partial<SocialScheduleItem>) => Promise<SocialScheduleItem>;
  updateScheduleItem: (
    id: string,
    patch: Partial<SocialScheduleItem>
  ) => Promise<SocialScheduleItem | null>;
  deleteScheduleItem: (id: string) => Promise<boolean>;
}

export function createSocialOpsRepo(filePath = DEFAULT_SOCIAL_OPS_PATH): SocialOpsRepo {
  let writeQueue: Promise<void> = Promise.resolve();

  async function readDisk(): Promise<SocialOpsSnapshot> {
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<SocialOpsSnapshot>;
      return {
        version: typeof parsed.version === 'number' ? parsed.version : 1,
        plans: Array.isArray(parsed.plans) ? parsed.plans : [],
        schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        return createEmptySnapshot();
      }
      throw err;
    }
  }

  async function atomicWrite(snapshot: SocialOpsSnapshot): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const suffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
    const tempPath = `${filePath}.${suffix}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(snapshot, null, 2), 'utf-8');
    await fs.rename(tempPath, filePath);
  }

  function enqueue<T>(work: (snapshot: SocialOpsSnapshot) => T | Promise<T>): Promise<T> {
    const run = writeQueue.then(async () => {
      const snapshot = await readDisk();
      const result = await work(snapshot);
      snapshot.updatedAt = new Date().toISOString();
      await atomicWrite(snapshot);
      return result;
    });
    writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  return {
    filePath,
    read: () => readDisk(),

    async createPlan(input) {
      const title = typeof input.title === 'string' ? input.title.trim() : '';
      if (!title) {
        throw new SocialOpsValidationError('计划标题不能为空');
      }
      const plan: SocialPlan = {
        id: makeId('splan'),
        title,
        project: typeof input.project === 'string' && input.project.trim() ? input.project.trim() : '个人IP',
        horizon:
          input.horizon && VALID_PLAN_HORIZON.has(input.horizon) ? input.horizon : 'monthly',
        status: input.status && VALID_PLAN_STATUS.has(input.status) ? input.status : 'active',
        periodLabel: typeof input.periodLabel === 'string' ? input.periodLabel.trim() : '',
        startDate: normalizeIsoDate(input.startDate),
        endDate: normalizeIsoDate(input.endDate),
        targetCadencePerWeek: Math.round(normalizeNonNegNumber(input.targetCadencePerWeek, 3)),
        keyResults: normalizeKeyResults(input.keyResults),
        notes: typeof input.notes === 'string' ? input.notes.trim() : '',
        updatedAt: new Date().toISOString(),
      };
      assertPlanSecretsSafe(plan);

      return enqueue((snapshot) => {
        snapshot.plans.unshift(plan);
        return plan;
      });
    },

    async updatePlan(id, patch) {
      if (patch.title !== undefined && !String(patch.title).trim()) {
        throw new SocialOpsValidationError('计划标题不能为空');
      }
      return enqueue((snapshot) => {
        const idx = snapshot.plans.findIndex((p) => p.id === id);
        if (idx === -1) return null;
        const prev = snapshot.plans[idx];
        const next: SocialPlan = {
          ...prev,
          title: patch.title !== undefined ? String(patch.title).trim() : prev.title,
          project:
            patch.project !== undefined
              ? String(patch.project).trim() || '个人IP'
              : prev.project,
          horizon:
            patch.horizon && VALID_PLAN_HORIZON.has(patch.horizon)
              ? patch.horizon
              : prev.horizon,
          status:
            patch.status && VALID_PLAN_STATUS.has(patch.status)
              ? patch.status
              : prev.status,
          periodLabel:
            patch.periodLabel !== undefined
              ? String(patch.periodLabel).trim()
              : prev.periodLabel,
          startDate:
            patch.startDate !== undefined
              ? normalizeIsoDate(patch.startDate)
              : prev.startDate,
          endDate:
            patch.endDate !== undefined
              ? normalizeIsoDate(patch.endDate)
              : prev.endDate,
          targetCadencePerWeek:
            patch.targetCadencePerWeek !== undefined
              ? Math.round(normalizeNonNegNumber(patch.targetCadencePerWeek, prev.targetCadencePerWeek))
              : prev.targetCadencePerWeek,
          keyResults:
            patch.keyResults !== undefined
              ? normalizeKeyResults(patch.keyResults)
              : prev.keyResults,
          notes: patch.notes !== undefined ? String(patch.notes).trim() : prev.notes,
          id: prev.id,
          updatedAt: new Date().toISOString(),
        };
        assertPlanSecretsSafe(next);
        snapshot.plans[idx] = next;
        return next;
      });
    },

    async deletePlan(id) {
      return enqueue((snapshot) => {
        const before = snapshot.plans.length;
        snapshot.plans = snapshot.plans.filter((p) => p.id !== id);
        return snapshot.plans.length < before;
      });
    },

    async createScheduleItem(input) {
      const title = typeof input.title === 'string' ? input.title.trim() : '';
      if (!title) {
        throw new SocialOpsValidationError('排期标题不能为空');
      }
      const status: SocialContentStatus =
        input.status && VALID_CONTENT_STATUS.has(input.status) ? input.status : 'idea';
      const { platform, platformLabel } = normalizePlatformFields(
        input.platform,
        input.platformLabel
      );
      const rawPublishedAt = normalizeIsoDate(input.publishedAt);
      const item: SocialScheduleItem = {
        id: makeId('ssched'),
        title,
        project: typeof input.project === 'string' && input.project.trim() ? input.project.trim() : '个人IP',
        platform,
        platformLabel,
        accountId: typeof input.accountId === 'string' ? input.accountId.trim() : '',
        status,
        format:
          input.format && VALID_CONTENT_FORMAT.has(input.format) ? input.format : 'image_text',
        pillar:
          input.pillar && VALID_CONTENT_PILLAR.has(input.pillar) ? input.pillar : 'ai_build',
        scheduledDate: normalizeIsoDate(input.scheduledDate),
        scheduledTime: normalizeTime(input.scheduledTime),
        publishedAt:
          status === 'published' ? rawPublishedAt || getTodayIsoLocal() : rawPublishedAt,
        hook: typeof input.hook === 'string' ? input.hook.trim() : '',
        notes: typeof input.notes === 'string' ? input.notes.trim() : '',
        postUrl: typeof input.postUrl === 'string' ? input.postUrl.trim() : '',
        metrics: normalizeMetrics(input.metrics),
        updatedAt: new Date().toISOString(),
      };
      assertScheduleSecretsSafe(item);

      return enqueue((snapshot) => {
        snapshot.schedule.unshift(item);
        return item;
      });
    },

    async updateScheduleItem(id, patch) {
      if (patch.title !== undefined && !String(patch.title).trim()) {
        throw new SocialOpsValidationError('排期标题不能为空');
      }
      return enqueue((snapshot) => {
        const idx = snapshot.schedule.findIndex((s) => s.id === id);
        if (idx === -1) return null;
        const prev = snapshot.schedule[idx];
        const nextStatus: SocialContentStatus =
          patch.status && VALID_CONTENT_STATUS.has(patch.status) ? patch.status : prev.status;

        const platformChanged =
          patch.platform !== undefined || patch.platformLabel !== undefined;
        const nextPlatform = platformChanged
          ? normalizePlatformFields(
              patch.platform !== undefined ? patch.platform : prev.platform,
              patch.platformLabel !== undefined
                ? patch.platformLabel
                : patch.platform !== undefined
                  ? ''
                  : prev.platformLabel
            )
          : { platform: prev.platform, platformLabel: prev.platformLabel };

        let nextPublishedAt =
          patch.publishedAt !== undefined
            ? normalizeIsoDate(patch.publishedAt)
            : prev.publishedAt;
        if (nextStatus === 'published' && !nextPublishedAt) {
          nextPublishedAt = getTodayIsoLocal();
        }

        const next: SocialScheduleItem = {
          ...prev,
          id: prev.id,
          title: patch.title !== undefined ? String(patch.title).trim() : prev.title,
          project:
            patch.project !== undefined
              ? String(patch.project).trim() || '个人IP'
              : prev.project,
          platform: nextPlatform.platform,
          platformLabel: nextPlatform.platformLabel,
          accountId:
            patch.accountId !== undefined ? String(patch.accountId).trim() : prev.accountId,
          status: nextStatus,
          format:
            patch.format && VALID_CONTENT_FORMAT.has(patch.format) ? patch.format : prev.format,
          pillar:
            patch.pillar && VALID_CONTENT_PILLAR.has(patch.pillar) ? patch.pillar : prev.pillar,
          scheduledDate:
            patch.scheduledDate !== undefined
              ? normalizeIsoDate(patch.scheduledDate)
              : prev.scheduledDate,
          scheduledTime:
            patch.scheduledTime !== undefined
              ? normalizeTime(patch.scheduledTime)
              : prev.scheduledTime,
          publishedAt: nextPublishedAt,
          hook: patch.hook !== undefined ? String(patch.hook).trim() : prev.hook,
          notes: patch.notes !== undefined ? String(patch.notes).trim() : prev.notes,
          postUrl: patch.postUrl !== undefined ? String(patch.postUrl).trim() : prev.postUrl,
          metrics: normalizeMetrics(patch.metrics, prev.metrics),
          updatedAt: new Date().toISOString(),
        };
        assertScheduleSecretsSafe(next);
        snapshot.schedule[idx] = next;
        return next;
      });
    },

    async deleteScheduleItem(id) {
      return enqueue((snapshot) => {
        const before = snapshot.schedule.length;
        snapshot.schedule = snapshot.schedule.filter((s) => s.id !== id);
        return snapshot.schedule.length < before;
      });
    },
  };
}

const defaultRepo = createSocialOpsRepo();

export function readSocialOps(): Promise<SocialOpsSnapshot> {
  return defaultRepo.read();
}
export function createSocialPlan(input: Partial<SocialPlan>): Promise<SocialPlan> {
  return defaultRepo.createPlan(input);
}
export function updateSocialPlan(
  id: string,
  patch: Partial<SocialPlan>
): Promise<SocialPlan | null> {
  return defaultRepo.updatePlan(id, patch);
}
export function deleteSocialPlan(id: string): Promise<boolean> {
  return defaultRepo.deletePlan(id);
}
export function createSocialScheduleItem(
  input: Partial<SocialScheduleItem>
): Promise<SocialScheduleItem> {
  return defaultRepo.createScheduleItem(input);
}
export function updateSocialScheduleItem(
  id: string,
  patch: Partial<SocialScheduleItem>
): Promise<SocialScheduleItem | null> {
  return defaultRepo.updateScheduleItem(id, patch);
}
export function deleteSocialScheduleItem(id: string): Promise<boolean> {
  return defaultRepo.deleteScheduleItem(id);
}
