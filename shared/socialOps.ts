import type {
  SocialAccount,
  SocialContentFormat,
  SocialContentPillar,
  SocialContentStatus,
  SocialPlan,
  SocialPlanHorizon,
  SocialPlanStatus,
  SocialScheduleItem,
  SocialScheduleMetrics,
} from './types.js';
import { computeFollowerDelta, computePostingHealth } from './socialCatalog.js';
import { detectSuspectedSecret } from './secretGuard.js';

export const SOCIAL_CONTENT_STATUS_META: Record<
  SocialContentStatus,
  {
    label: string;
    shortLabel: string;
    tone: 'neutral' | 'accent' | 'warning' | 'success';
    chipClass: string;
    dotClass: string;
  }
> = {
  idea: {
    label: '灵感选题',
    shortLabel: '灵感',
    tone: 'neutral',
    chipClass: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-default)]',
    dotClass: 'bg-zinc-400 dark:bg-zinc-500',
  },
  drafting: {
    label: '撰写/制作中',
    shortLabel: '撰写中',
    tone: 'accent',
    chipClass: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent-border)]',
    dotClass: 'bg-blue-500',
  },
  ready: {
    label: '待发布',
    shortLabel: '待发布',
    tone: 'warning',
    chipClass: 'bg-[var(--warning-soft)] text-[var(--warning)] border-amber-500/25',
    dotClass: 'bg-amber-500',
  },
  published: {
    label: '已发布',
    shortLabel: '已发布',
    tone: 'success',
    chipClass: 'bg-[var(--success-soft)] text-[var(--success)] border-teal-500/25',
    dotClass: 'bg-teal-500',
  },
  archived: {
    label: '已归档',
    shortLabel: '归档',
    tone: 'neutral',
    chipClass: 'bg-[var(--bg-subtle)]/70 text-[var(--text-muted)] border-[var(--border-default)]',
    dotClass: 'bg-zinc-300 dark:bg-zinc-600',
  },
};

export const SOCIAL_CONTENT_STATUS_ORDER: SocialContentStatus[] = [
  'idea',
  'drafting',
  'ready',
  'published',
  'archived',
];

export const SOCIAL_CONTENT_BOARD_STATUSES: SocialContentStatus[] = [
  'idea',
  'drafting',
  'ready',
  'published',
];

export const SOCIAL_CONTENT_NEXT_STATUS: Partial<Record<SocialContentStatus, SocialContentStatus>> = {
  idea: 'drafting',
  drafting: 'ready',
  ready: 'published',
};

export const SOCIAL_CONTENT_FORMAT_META: Record<
  SocialContentFormat,
  { label: string; shortLabel: string }
> = {
  image_text: { label: '图文笔记', shortLabel: '图文' },
  short_video: { label: '短视频', shortLabel: '短视频' },
  long_article: { label: '长文深度', shortLabel: '长文' },
  live: { label: '直播', shortLabel: '直播' },
  thread: { label: '串推/短动态', shortLabel: '短动态' },
};

export const SOCIAL_CONTENT_PILLAR_META: Record<
  SocialContentPillar,
  { label: string; shortLabel: string; tone: 'accent' | 'success' | 'warning' | 'neutral' }
> = {
  ai_build: { label: 'AI 实战 / 效率工具', shortLabel: 'AI 实战', tone: 'accent' },
  edu_vertical: { label: '专业垂类 / 知识科普', shortLabel: '专业垂类', tone: 'success' },
  personal_review: { label: '个人复盘 / 方法论', shortLabel: '复盘思考', tone: 'neutral' },
  offer_promo: { label: '产品转化 / 获客', shortLabel: '转化引流', tone: 'warning' },
  other: { label: '其他选题', shortLabel: '其他', tone: 'neutral' },
};

export const SOCIAL_PLAN_STATUS_META: Record<
  SocialPlanStatus,
  { label: string; tone: 'accent' | 'success' | 'neutral' }
> = {
  active: { label: '进行中', tone: 'accent' },
  completed: { label: '已完成', tone: 'success' },
  paused: { label: '已暂停', tone: 'neutral' },
};

export const SOCIAL_PLAN_HORIZON_META: Record<
  SocialPlanHorizon,
  { label: string; shortLabel: string }
> = {
  weekly: { label: '周计划', shortLabel: '周' },
  monthly: { label: '月计划', shortLabel: '月' },
  sprint: { label: '30天冲刺', shortLabel: '冲刺' },
  quarterly: { label: '季度目标', shortLabel: '季度' },
};

export function createEmptySocialMetrics(): SocialScheduleMetrics {
  return {
    views: null,
    likes: null,
    comments: null,
    saves: null,
    leads: null,
  };
}

export function formatIsoDateUtc(year: number, month1To12: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month1To12).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIsoLocal(now = new Date()): string {
  return formatIsoDateUtc(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function parseIsoDateUtc(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const parsed = parseIsoDateUtc(iso);
  if (!parsed) return iso;
  const shifted = new Date(parsed.getTime() + deltaDays * 86_400_000);
  return formatIsoDateUtc(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

export function getMondayWeekRange(todayIso: string): { weekStart: string; weekEnd: string } {
  const parsed = parseIsoDateUtc(todayIso);
  if (!parsed) return { weekStart: todayIso, weekEnd: todayIso };
  const mondayOffset = (parsed.getUTCDay() + 6) % 7;
  const weekStart = addDaysIso(todayIso, -mondayOffset);
  const weekEnd = addDaysIso(weekStart, 6);
  return { weekStart, weekEnd };
}

export function computeSocialPlanProgress(
  plan: Pick<SocialPlan, 'status' | 'keyResults'>
): number {
  const krs = plan.keyResults ?? [];
  if (krs.length === 0) {
    return plan.status === 'completed' ? 100 : 0;
  }
  let total = 0;
  for (const kr of krs) {
    if (!Number.isFinite(kr.target) || kr.target <= 0) {
      total += 0;
    } else {
      const pct = Math.min(100, Math.max(0, (kr.current / kr.target) * 100));
      total += pct;
    }
  }
  return Math.round(total / krs.length);
}

export interface SocialOpsSummary {
  totalAccounts: number;
  activeAccounts: number;
  overdueAccounts: number;
  dueSoonAccounts: number;
  issueAccounts: number;
  totalFollowers: number;
  followerDelta: number;
  hasFollowerDelta: boolean;

  activePlansCount: number;
  completedPlansCount: number;
  avgPlanProgress: number;

  funnel: Record<SocialContentStatus, number>;
  pendingScheduleCount: number;

  todayIso: string;
  weekStartIso: string;
  weekEndIso: string;
  todayDueCount: number;
  overdueScheduleCount: number;
  weekScheduledCount: number;
  weekPublishedCount: number;
  upcomingSchedule: SocialScheduleItem[];
  overdueSchedule: SocialScheduleItem[];

  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalSaves: number;
  totalLeads: number;
}

function compareScheduleAscending(a: SocialScheduleItem, b: SocialScheduleItem): number {
  const dateCmp = a.scheduledDate.localeCompare(b.scheduledDate);
  if (dateCmp !== 0) return dateCmp;
  const timeCmp = (a.scheduledTime || '99:99').localeCompare(b.scheduledTime || '99:99');
  if (timeCmp !== 0) return timeCmp;
  return a.title.localeCompare(b.title, 'zh-CN');
}

export function computeSocialOpsSummary(
  accounts: SocialAccount[],
  plans: SocialPlan[],
  schedule: SocialScheduleItem[],
  todayIso?: string
): SocialOpsSummary {
  const resolvedToday = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : getTodayIsoLocal();
  const { weekStart, weekEnd } = getMondayWeekRange(resolvedToday);
  const next7End = addDaysIso(resolvedToday, 7);

  let activeAccounts = 0;
  let overdueAccounts = 0;
  let dueSoonAccounts = 0;
  let issueAccounts = 0;
  let totalFollowers = 0;
  let followerDelta = 0;
  let hasFollowerDelta = false;

  for (const acc of accounts) {
    if (acc.status === 'active' || acc.status === 'warming') activeAccounts += 1;
    if (acc.status === 'restricted' || acc.status === 'banned') issueAccounts += 1;
    const health = computePostingHealth(acc, resolvedToday);
    if (health.state === 'overdue') overdueAccounts += 1;
    if (health.state === 'due_soon') dueSoonAccounts += 1;
    if (typeof acc.followers === 'number' && Number.isFinite(acc.followers)) {
      totalFollowers += acc.followers;
    }
    const delta = computeFollowerDelta(acc.followerHistory);
    if (delta !== null) {
      followerDelta += delta;
      hasFollowerDelta = true;
    }
  }

  const activePlans = plans.filter((p) => p.status === 'active');
  const completedPlansCount = plans.filter((p) => p.status === 'completed').length;
  const avgPlanProgress =
    activePlans.length === 0
      ? 0
      : Math.round(
          activePlans.reduce((sum, p) => sum + computeSocialPlanProgress(p), 0) / activePlans.length
        );

  const funnel: Record<SocialContentStatus, number> = {
    idea: 0,
    drafting: 0,
    ready: 0,
    published: 0,
    archived: 0,
  };

  let todayDueCount = 0;
  let weekScheduledCount = 0;
  let weekPublishedCount = 0;
  const overdueSchedule: SocialScheduleItem[] = [];
  const upcomingSchedule: SocialScheduleItem[] = [];

  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let totalSaves = 0;
  let totalLeads = 0;

  for (const item of schedule) {
    if (item.status in funnel) {
      funnel[item.status] += 1;
    }

    const isPending = item.status !== 'published' && item.status !== 'archived';
    const schedDate = item.scheduledDate || '';

    if (isPending && schedDate) {
      if (schedDate < resolvedToday) {
        overdueSchedule.push(item);
      } else {
        if (schedDate === resolvedToday) {
          todayDueCount += 1;
        }
        if (schedDate <= next7End) {
          upcomingSchedule.push(item);
        }
      }
    }

    if (item.status !== 'archived' && schedDate && schedDate >= weekStart && schedDate <= weekEnd) {
      weekScheduledCount += 1;
    }

    if (item.status === 'published') {
      const pubDate = item.publishedAt || schedDate;
      if (pubDate && pubDate >= weekStart && pubDate <= weekEnd) {
        weekPublishedCount += 1;
      }
      const m = item.metrics;
      if (m) {
        if (typeof m.views === 'number' && Number.isFinite(m.views)) totalViews += m.views;
        if (typeof m.likes === 'number' && Number.isFinite(m.likes)) totalLikes += m.likes;
        if (typeof m.comments === 'number' && Number.isFinite(m.comments)) totalComments += m.comments;
        if (typeof m.saves === 'number' && Number.isFinite(m.saves)) totalSaves += m.saves;
        if (typeof m.leads === 'number' && Number.isFinite(m.leads)) totalLeads += m.leads;
      }
    }
  }

  overdueSchedule.sort(compareScheduleAscending);
  upcomingSchedule.sort(compareScheduleAscending);

  return {
    totalAccounts: accounts.length,
    activeAccounts,
    overdueAccounts,
    dueSoonAccounts,
    issueAccounts,
    totalFollowers,
    followerDelta,
    hasFollowerDelta,
    activePlansCount: activePlans.length,
    completedPlansCount,
    avgPlanProgress,
    funnel,
    pendingScheduleCount: funnel.idea + funnel.drafting + funnel.ready,
    todayIso: resolvedToday,
    weekStartIso: weekStart,
    weekEndIso: weekEnd,
    todayDueCount,
    overdueScheduleCount: overdueSchedule.length,
    weekScheduledCount,
    weekPublishedCount,
    upcomingSchedule,
    overdueSchedule,
    totalViews,
    totalLikes,
    totalComments,
    totalSaves,
    totalLeads,
  };
}

export interface MonthCalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export function buildMonthCalendarCells(
  year: number,
  month1To12: number,
  todayIso?: string
): MonthCalendarCell[] {
  const resolvedToday = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : getTodayIsoLocal();

  const firstOfMonth = new Date(Date.UTC(year, month1To12 - 1, 1));
  const leadingOffset = (firstOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const totalCells = leadingOffset + daysInMonth <= 35 ? 35 : 42;

  const startMs = Date.UTC(year, month1To12 - 1, 1 - leadingOffset);
  const cells: MonthCalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(startMs + i * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const iso = formatIsoDateUtc(y, m, d);
    cells.push({
      iso,
      day: d,
      inCurrentMonth: y === year && m === month1To12,
      isToday: iso === resolvedToday,
    });
  }
  return cells;
}

export function checkSocialOpsSecrets(
  fields: Array<string | undefined | null>
): string | null {
  return detectSuspectedSecret(fields.map((f) => (f == null ? undefined : f)));
}
