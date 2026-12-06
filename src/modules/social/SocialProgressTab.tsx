import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  SocialAccount,
  SocialPlan,
  SocialScheduleItem,
} from '../../../shared/types';
import {
  computePostingHealth,
  formatFollowerCount,
} from '../../../shared/socialCatalog';
import {
  SOCIAL_CONTENT_BOARD_STATUSES,
  SOCIAL_CONTENT_NEXT_STATUS,
  SOCIAL_CONTENT_STATUS_META,
  SOCIAL_PLAN_HORIZON_META,
  computeSocialOpsSummary,
  computeSocialPlanProgress,
} from '../../../shared/socialOps';
import { Badge, Button, Card, EmptyState, ProgressBar } from '../../components/ui';
import { SocialPlatformIcon } from '../../components/SocialPlatformIcon';

export type SocialHubTabId = 'progress' | 'schedule' | 'plans' | 'accounts';

export interface SocialProgressTabProps {
  accounts: SocialAccount[];
  plans: SocialPlan[];
  schedule: SocialScheduleItem[];
  onSwitchTab: (tab: SocialHubTabId) => void;
  onCreateSchedule: (prefillDate?: string) => void;
  onEditSchedule: (item: SocialScheduleItem) => void;
  onAdvanceScheduleStatus: (item: SocialScheduleItem) => Promise<void>;
  onCreatePlan: () => void;
  onEditPlan: (plan: SocialPlan) => void;
  onIncrementPlanKr: (plan: SocialPlan, krId: string, delta: number) => Promise<void>;
  onCheckinAccount: (accountId: string) => Promise<void>;
}

export function SocialProgressTab({
  accounts,
  plans,
  schedule,
  onSwitchTab,
  onCreateSchedule,
  onEditSchedule,
  onAdvanceScheduleStatus,
  onCreatePlan,
  onEditPlan,
  onIncrementPlanKr,
  onCheckinAccount,
}: SocialProgressTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const summary = useMemo(
    () => computeSocialOpsSummary(accounts, plans, schedule),
    [accounts, plans, schedule]
  );

  const activePlans = useMemo(
    () => plans.filter((p) => p.status === 'active'),
    [plans]
  );

  const attentionAccounts = useMemo(() => {
    return accounts
      .map((acc) => ({
        account: acc,
        health: computePostingHealth(acc, summary.todayIso),
      }))
      .filter(
        ({ account, health }) =>
          health.state === 'overdue' ||
          health.state === 'due_soon' ||
          account.status === 'restricted' ||
          account.status === 'banned'
      )
      .sort((a, b) => {
        const rank = (s: typeof a) => {
          if (s.account.status === 'restricted' || s.account.status === 'banned') return 0;
          if (s.health.state === 'overdue') return 1;
          return 2;
        };
        return rank(a) - rank(b);
      });
  }, [accounts, summary.todayIso]);

  const maxFunnelCount = useMemo(
    () =>
      Math.max(
        1,
        ...SOCIAL_CONTENT_BOARD_STATUSES.map((status) => summary.funnel[status])
      ),
    [summary.funnel]
  );

  async function runBusy(key: string, fn: () => Promise<void>) {
    if (busyId) return;
    setBusyId(key);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onSwitchTab('accounts')}
          className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/40 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>账号与总粉丝</span>
            <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {formatFollowerCount(summary.totalFollowers)}
            </span>
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {summary.totalAccounts} 个账号
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
            {summary.hasFollowerDelta && summary.followerDelta !== 0 ? (
              <span
                className={
                  summary.followerDelta > 0
                    ? 'font-medium text-[var(--success)]'
                    : 'font-medium text-[var(--danger)]'
                }
              >
                {summary.followerDelta > 0 ? `+${summary.followerDelta}` : summary.followerDelta} 粉丝变化
              </span>
            ) : (
              <span className="text-[var(--text-muted)]">活跃 {summary.activeAccounts} 个</span>
            )}
            {summary.overdueAccounts > 0 && (
              <span className="font-medium text-[var(--warning)]">
                · 断更 {summary.overdueAccounts}
              </span>
            )}
            {summary.issueAccounts > 0 && (
              <span className="font-medium text-[var(--danger)]">
                · 异常 {summary.issueAccounts}
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab('schedule')}
          className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/40 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>本周排期进度</span>
            <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.weekPublishedCount}
            </span>
            <span className="text-sm tabular-nums text-[var(--text-muted)]">
              / {summary.weekScheduledCount} 篇
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
            <span>今日待发 {summary.todayDueCount}</span>
            {summary.overdueScheduleCount > 0 && (
              <span className="font-medium text-[var(--danger)]">
                · 逾期 {summary.overdueScheduleCount}
              </span>
            )}
            <span>· 池中待发 {summary.pendingScheduleCount}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab('plans')}
          className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/40 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>进行中计划平均进度</span>
            <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.avgPlanProgress}%
            </span>
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {summary.activePlansCount} 进行中 · {summary.completedPlansCount} 已完成
            </span>
          </div>
          <div className="mt-2">
            <ProgressBar
              value={summary.avgPlanProgress}
              tone={summary.avgPlanProgress >= 100 ? 'success' : 'accent'}
              heightClass="h-1.5"
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab('schedule')}
          className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/40 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>已发布内容数据汇总</span>
            <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {formatFollowerCount(summary.totalViews)}
            </span>
            <span className="text-xs text-[var(--text-muted)]">累计浏览</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
            <span>点赞 {formatFollowerCount(summary.totalLikes)}</span>
            <span>· 收藏 {formatFollowerCount(summary.totalSaves)}</span>
            <span className="font-medium text-[var(--accent)]">
              · 线索 {summary.totalLeads}
            </span>
          </div>
        </button>
      </div>

      {/* Main 2-column monitoring grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: Upcoming & Overdue + Content Funnel */}
        <div className="space-y-4 lg:col-span-7">
          <Card className="p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  近期日程与待发布提醒
                </h2>
                {summary.overdueScheduleCount > 0 && (
                  <Badge tone="danger">逾期 {summary.overdueScheduleCount}</Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onSwitchTab('schedule')}
                >
                  全部排期
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onCreateSchedule(summary.todayIso)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  排一条
                </Button>
              </div>
            </div>

            {summary.overdueSchedule.length === 0 && summary.upcomingSchedule.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="h-5 w-5" />}
                title="近 7 天暂无待发布排期"
                description="添加内容排期后，这里会自动聚合今日待发、逾期提醒与一键推进状态按钮。"
                action={
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onCreateSchedule(summary.todayIso)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新建内容排期
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {summary.overdueSchedule.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-rose-500/25 bg-[var(--danger-soft)]/50 p-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--danger)]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      已逾期未发布（{summary.overdueSchedule.length}）
                    </div>
                    <div className="space-y-1.5">
                      {summary.overdueSchedule.slice(0, 5).map((item) => {
                        const nextStatus = SOCIAL_CONTENT_NEXT_STATUS[item.status];
                        const statusMeta = SOCIAL_CONTENT_STATUS_META[item.status];
                        return (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <SocialPlatformIcon
                                  platform={item.platform}
                                  label={item.platformLabel}
                                  size="xs"
                                />
                                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {item.title}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                                <span className="text-[var(--danger)] font-medium">
                                  原定 {item.scheduledDate}
                                  {item.scheduledTime ? ` ${item.scheduledTime}` : ''}
                                </span>
                                <span>· {item.project}</span>
                                <span>· {statusMeta.shortLabel}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {nextStatus && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busyId === `sched-${item.id}`}
                                  onClick={() =>
                                    void runBusy(`sched-${item.id}`, () =>
                                      onAdvanceScheduleStatus(item)
                                    )
                                  }
                                >
                                  <ArrowRight className="h-3 w-3" />
                                  {SOCIAL_CONTENT_STATUS_META[nextStatus].shortLabel}
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onEditSchedule(item)}
                                title="编辑排期"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {summary.upcomingSchedule.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">
                      未来 7 天排期（{summary.upcomingSchedule.length}）
                    </div>
                    <div className="space-y-1.5">
                      {summary.upcomingSchedule.slice(0, 8).map((item) => {
                        const nextStatus = SOCIAL_CONTENT_NEXT_STATUS[item.status];
                        const statusMeta = SOCIAL_CONTENT_STATUS_META[item.status];
                        const isToday = item.scheduledDate === summary.todayIso;
                        return (
                          <div
                            key={item.id}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                              isToday
                                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35'
                                : 'border-[var(--border-default)] bg-[var(--bg-canvas)]/50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <SocialPlatformIcon
                                  platform={item.platform}
                                  label={item.platformLabel}
                                  size="xs"
                                />
                                {isToday && <Badge tone="accent">今日</Badge>}
                                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {item.title}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                                <span>
                                  {item.scheduledDate}
                                  {item.scheduledTime ? ` ${item.scheduledTime}` : ''}
                                </span>
                                <span>· {item.project}</span>
                                <span>· {statusMeta.shortLabel}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {nextStatus && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busyId === `sched-${item.id}`}
                                  onClick={() =>
                                    void runBusy(`sched-${item.id}`, () =>
                                      onAdvanceScheduleStatus(item)
                                    )
                                  }
                                >
                                  <ArrowRight className="h-3 w-3" />
                                  {SOCIAL_CONTENT_STATUS_META[nextStatus].shortLabel}
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onEditSchedule(item)}
                                title="编辑排期"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Content Production Funnel */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">内容生产漏斗</h2>
              </div>
              <span className="text-xs tabular-nums text-[var(--text-muted)]">
                总计 {schedule.length} 条（含归档 {summary.funnel.archived}）
              </span>
            </div>

            <div className="space-y-2.5">
              {SOCIAL_CONTENT_BOARD_STATUSES.map((status) => {
                const count = summary.funnel[status];
                const meta = SOCIAL_CONTENT_STATUS_META[status];
                const pct = count === 0 ? 0 : Math.max(8, Math.round((count / maxFunnelCount) * 100));
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => onSwitchTab('schedule')}
                    className="block w-full rounded-md px-2 py-1 text-left transition-colors hover:bg-[var(--bg-subtle)]/70 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                        <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </span>
                      <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                        {count} 篇
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          status === 'published'
                            ? 'bg-[var(--success)]'
                            : status === 'ready'
                              ? 'bg-[var(--warning)]'
                              : status === 'drafting'
                                ? 'bg-[var(--accent)]'
                                : 'bg-zinc-400 dark:bg-zinc-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>

        {/* Right Column: Active Plans Progress + Account Cadence Health */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">阶段计划进度</h2>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => onSwitchTab('plans')}>
                  管理计划
                </Button>
                <Button size="sm" variant="secondary" onClick={onCreatePlan}>
                  <Plus className="h-3.5 w-3.5" />
                  新建
                </Button>
              </div>
            </div>

            {activePlans.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-5 text-center space-y-2">
                <p className="text-xs text-[var(--text-muted)]">
                  还没有进行中的社媒阶段计划（周/月/30天冲刺）
                </p>
                <Button size="sm" variant="secondary" onClick={onCreatePlan}>
                  <Plus className="h-3.5 w-3.5" />
                  创建首个运营计划
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {activePlans.slice(0, 4).map((plan) => {
                  const pct = computeSocialPlanProgress(plan);
                  const horizonMeta = SOCIAL_PLAN_HORIZON_META[plan.horizon];
                  return (
                    <div
                      key={plan.id}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="accent">{horizonMeta.label}</Badge>
                            {plan.periodLabel && (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                {plan.periodLabel}
                              </span>
                            )}
                            <span className="text-[11px] text-[var(--text-muted)]">
                              · {plan.project}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onEditPlan(plan)}
                            className="mt-1 block truncate text-left text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            {plan.title}
                          </button>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--accent)]">
                          {pct}%
                        </span>
                      </div>

                      <ProgressBar value={pct} tone={pct >= 100 ? 'success' : 'accent'} />

                      {plan.keyResults.length > 0 && (
                        <div className="space-y-1.5 pt-0.5">
                          {plan.keyResults.slice(0, 3).map((kr) => {
                            const krBusyKey = `kr-${plan.id}-${kr.id}`;
                            return (
                              <div
                                key={kr.id}
                                className="flex items-center justify-between gap-2 text-[11px]"
                              >
                                <span className="truncate text-[var(--text-secondary)]">
                                  {kr.title}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="tabular-nums text-[var(--text-muted)]">
                                    {kr.current}/{kr.target}
                                    {kr.unit}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyId === krBusyKey}
                                    onClick={() =>
                                      void runBusy(krBusyKey, () =>
                                        onIncrementPlanKr(plan, kr.id, 1)
                                      )
                                    }
                                    className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] disabled:opacity-45 cursor-pointer"
                                    title="快捷进度 +1"
                                  >
                                    +1
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Account Posting Health */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  账号更新节奏健康
                </h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onSwitchTab('accounts')}>
                账号矩阵
              </Button>
            </div>

            {accounts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-5 text-center space-y-2">
                <p className="text-xs text-[var(--text-muted)]">
                  尚未录入社媒账号，前往账号矩阵添加后可自动监控断更节奏。
                </p>
                <Button size="sm" variant="secondary" onClick={() => onSwitchTab('accounts')}>
                  前往账号矩阵
                </Button>
              </div>
            ) : attentionAccounts.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-lg bg-[var(--success-soft)] px-3.5 py-3 text-xs text-[var(--success)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>全部 {accounts.length} 个账号更新节奏良好，暂无断更或限流预警。</span>
              </div>
            ) : (
              <div className="space-y-2">
                {attentionAccounts.slice(0, 6).map(({ account, health }) => {
                  const isIssue = account.status === 'restricted' || account.status === 'banned';
                  const accBusyKey = `acc-${account.id}`;
                  return (
                    <div
                      key={account.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SocialPlatformIcon
                            platform={account.platform}
                            label={account.platformLabel}
                            size="xs"
                          />
                          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {account.nickname}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {account.project}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] ${
                            isIssue || health.state === 'overdue'
                              ? 'text-[var(--warning)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {isIssue
                            ? `状态异常（${account.status === 'banned' ? '封禁/废弃' : '限流/异常'}）`
                            : health.label}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyId === accBusyKey}
                        onClick={() =>
                          void runBusy(accBusyKey, () => onCheckinAccount(account.id))
                        }
                      >
                        打卡更新
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
