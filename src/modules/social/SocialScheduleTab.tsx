import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Kanban,
  List,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  SocialAccount,
  SocialContentPillar,
  SocialContentStatus,
  SocialScheduleItem,
} from '../../../shared/types';
import {
  SOCIAL_PLATFORM_PRESETS,
  findPlatformPreset,
  formatFollowerCount,
} from '../../../shared/socialCatalog';
import {
  SOCIAL_CONTENT_BOARD_STATUSES,
  SOCIAL_CONTENT_FORMAT_META,
  SOCIAL_CONTENT_NEXT_STATUS,
  SOCIAL_CONTENT_PILLAR_META,
  SOCIAL_CONTENT_STATUS_META,
  SOCIAL_CONTENT_STATUS_ORDER,
  buildMonthCalendarCells,
  getTodayIsoLocal,
} from '../../../shared/socialOps';
import {
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppTabs,
  Badge,
  Button,
  Card,
  EmptyState,
} from '../../components/ui';
import { SocialPlatformIcon } from '../../components/SocialPlatformIcon';

type ScheduleViewMode = 'calendar' | 'board' | 'list';

const WEEKDAY_HEADERS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export interface SocialScheduleTabProps {
  schedule: SocialScheduleItem[];
  accounts: SocialAccount[];
  projectOptions: string[];
  onOpenCreate: (prefill?: { date?: string; status?: SocialContentStatus }) => void;
  onOpenEdit: (item: SocialScheduleItem) => void;
  onAdvanceStatus: (item: SocialScheduleItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onOpenUrl: (url: string) => void;
}

export function SocialScheduleTab({
  schedule,
  accounts,
  projectOptions,
  onOpenCreate,
  onOpenEdit,
  onAdvanceStatus,
  onDelete,
  onOpenUrl,
}: SocialScheduleTabProps) {
  const todayIso = getTodayIsoLocal();
  const [todayYear, todayMonth] = todayIso.split('-').map(Number);

  const [viewMode, setViewMode] = useState<ScheduleViewMode>('calendar');
  const [calYear, setCalYear] = useState(todayYear);
  const [calMonth, setCalMonth] = useState(todayMonth);

  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('全部');
  const [platformFilter, setPlatformFilter] = useState('全部');
  const [statusFilter, setStatusFilter] = useState<'all' | SocialContentStatus>('all');
  const [pillarFilter, setPillarFilter] = useState<'all' | SocialContentPillar>('all');
  const [advancingId, setAdvancingId] = useState<string | null>(null);

  const accountById = useMemo(() => {
    const map = new Map<string, SocialAccount>();
    for (const acc of accounts) map.set(acc.id, acc);
    return map;
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return schedule.filter((item) => {
      if (projectFilter !== '全部' && item.project !== projectFilter) return false;
      if (platformFilter !== '全部' && item.platform !== platformFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (pillarFilter !== 'all' && item.pillar !== pillarFilter) return false;
      if (q) {
        const linked = item.accountId ? accountById.get(item.accountId)?.nickname ?? '' : '';
        const hay = [
          item.title,
          item.project,
          item.platformLabel,
          item.hook,
          item.notes,
          linked,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [schedule, query, projectFilter, platformFilter, statusFilter, pillarFilter, accountById]);

  const calendarCells = useMemo(
    () => buildMonthCalendarCells(calYear, calMonth, todayIso),
    [calYear, calMonth, todayIso]
  );

  const scheduleByDate = useMemo(() => {
    const map = new Map<string, SocialScheduleItem[]>();
    for (const item of filtered) {
      const key = item.scheduledDate || item.publishedAt;
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        (a.scheduledTime || '99:99').localeCompare(b.scheduledTime || '99:99')
      );
    }
    return map;
  }, [filtered]);

  const undatedItems = useMemo(
    () => filtered.filter((item) => !item.scheduledDate && !item.publishedAt),
    [filtered]
  );

  const sortedList = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const aDate = a.scheduledDate || a.publishedAt || '9999-99-99';
      const bDate = b.scheduledDate || b.publishedAt || '9999-99-99';
      const cmp = bDate.localeCompare(aDate);
      if (cmp !== 0) return cmp;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [filtered]);

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
    setCalYear(d.getUTCFullYear());
    setCalMonth(d.getUTCMonth() + 1);
  }

  function jumpToday() {
    setCalYear(todayYear);
    setCalMonth(todayMonth);
  }

  async function handleAdvance(item: SocialScheduleItem) {
    if (advancingId) return;
    setAdvancingId(item.id);
    try {
      await onAdvanceStatus(item);
    } finally {
      setAdvancingId(null);
    }
  }

  function handleDeleteConfirm(item: SocialScheduleItem) {
    if (!window.confirm(`确认删除排期「${item.title}」？`)) return;
    void onDelete(item.id);
  }

  return (
    <div className="space-y-4">
      {/* Controls & Multi-filter Bar */}
      <Card className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AppTabs
            ariaLabel="切换内容排期视图"
            value={viewMode}
            onChange={(v) => setViewMode(v as ScheduleViewMode)}
            items={[
              {
                id: 'calendar',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5" />
                    月历日程
                  </span>
                ),
              },
              {
                id: 'board',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Kanban className="h-3.5 w-3.5" />
                    进度看板
                  </span>
                ),
              },
              {
                id: 'list',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <List className="h-3.5 w-3.5" />
                    列表视图
                  </span>
                ),
              },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[220px]">
            <AppSearchField
              ariaLabel="搜索排期标题、钩子或备注"
              value={query}
              onChange={setQuery}
              placeholder="搜索标题、钩子、备注..."
              className="min-w-[180px] max-w-xs flex-1"
            />

            <AppSelect
              ariaLabel="按平台筛选"
              size="xs"
              value={platformFilter}
              onChange={setPlatformFilter}
              className="min-w-[116px]"
              triggerClassName="text-xs"
              options={[
                { value: '全部', label: '全部平台' },
                ...SOCIAL_PLATFORM_PRESETS.map((p) => ({ value: p.id, label: p.label })),
              ]}
            />

            <AppSelect
              ariaLabel="按状态筛选"
              size="xs"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as 'all' | SocialContentStatus)}
              className="min-w-[108px]"
              triggerClassName="text-xs"
              options={[
                { value: 'all', label: '全部状态' },
                ...SOCIAL_CONTENT_STATUS_ORDER.map((st) => ({
                  value: st,
                  label: SOCIAL_CONTENT_STATUS_META[st].label,
                })),
              ]}
            />

            <AppSelect
              ariaLabel="按内容支柱筛选"
              size="xs"
              value={pillarFilter}
              onChange={(v) => setPillarFilter(v as 'all' | SocialContentPillar)}
              className="min-w-[108px]"
              triggerClassName="text-xs"
              options={[
                { value: 'all', label: '全部支柱' },
                ...(Object.keys(SOCIAL_CONTENT_PILLAR_META) as SocialContentPillar[]).map(
                  (pillar) => ({
                    value: pillar,
                    label: SOCIAL_CONTENT_PILLAR_META[pillar].shortLabel,
                  })
                ),
              ]}
            />
          </div>
        </div>

        {/* Project Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <AppFilterPills
            ariaLabel="按归属项目筛选排期"
            value={projectFilter}
            onChange={setProjectFilter}
            items={['全部', ...projectOptions].map((proj) => ({ id: proj, label: proj }))}
          />
          <span className="ml-auto text-[11px] tabular-nums text-[var(--text-muted)]">
            共匹配 {filtered.length} 条排期
          </span>
        </div>
      </Card>

      {/* View 1: Editorial Calendar */}
      {viewMode === 'calendar' && (
        <div className="space-y-3">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-3">
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => shiftMonth(-1)} ariaLabel="上个月">
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <span className="min-w-[108px] text-center text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {calYear} 年 {calMonth} 月
                </span>
                <Button size="sm" variant="secondary" onClick={() => shiftMonth(1)} ariaLabel="下个月">
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" onClick={jumpToday}>
                  今天
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                {SOCIAL_CONTENT_BOARD_STATUSES.map((st) => (
                  <span key={st} className="inline-flex items-center gap-1">
                    <span className={`h-2 w-2 rounded-full ${SOCIAL_CONTENT_STATUS_META[st].dotClass}`} />
                    {SOCIAL_CONTENT_STATUS_META[st].shortLabel}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50">
              {WEEKDAY_HEADERS.map((day) => (
                <div
                  key={day}
                  className="px-2 py-2 text-center text-[11px] font-medium text-[var(--text-muted)]"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border-default)]">
              {calendarCells.map((cell) => {
                const items = scheduleByDate.get(cell.iso) ?? [];
                return (
                  <div
                    key={cell.iso}
                    className={`group min-h-[108px] p-1.5 flex flex-col gap-1 transition-colors ${
                      cell.inCurrentMonth
                        ? 'bg-[var(--bg-surface)]'
                        : 'bg-[var(--bg-canvas)]/60 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] tabular-nums font-medium ${
                          cell.isToday
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {cell.day}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenCreate({ date: cell.iso })}
                        title={`在 ${cell.iso} 新建排期`}
                        aria-label={`在 ${cell.iso} 新建排期`}
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] transition-opacity cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="space-y-1 overflow-y-auto max-h-[112px]">
                      {items.map((item) => {
                        const statusMeta = SOCIAL_CONTENT_STATUS_META[item.status];
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onOpenEdit(item)}
                            className={`flex w-full items-center gap-1.5 rounded border px-1.5 py-0.5 text-left text-[11px] leading-4 transition-opacity hover:opacity-85 cursor-pointer ${statusMeta.chipClass}`}
                            title={`${item.platformLabel} · ${item.title}（${statusMeta.label}）`}
                          >
                            <SocialPlatformIcon
                              platform={item.platform}
                              label={item.platformLabel}
                              size="xs"
                              className="!h-3.5 !w-3.5 !rounded-[3px]"
                            />
                            <span className="truncate">{item.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {undatedItems.length > 0 && (
            <Card className="p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                未排定日期的选题/待排内容（{undatedItems.length}）
              </div>
              <div className="flex flex-wrap gap-2">
                {undatedItems.map((item) => {
                  const statusMeta = SOCIAL_CONTENT_STATUS_META[item.status];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onOpenEdit(item)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer hover:opacity-85 ${statusMeta.chipClass}`}
                    >
                      <SocialPlatformIcon
                        platform={item.platform}
                        label={item.platformLabel}
                        size="xs"
                      />
                      <span className="max-w-[220px] truncate">{item.title}</span>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* View 2: Kanban Board */}
      {viewMode === 'board' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {SOCIAL_CONTENT_BOARD_STATUSES.map((status) => {
            const colItems = filtered.filter((item) => item.status === status);
            const meta = SOCIAL_CONTENT_STATUS_META[status];
            return (
              <Card key={status} className="flex flex-col p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border-default)]">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {meta.label}
                    </span>
                    <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-muted)]">
                      {colItems.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCreate({ status })}
                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                    title={`新建${meta.shortLabel}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {colItems.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-[var(--text-muted)]">
                    暂无条目
                  </div>
                ) : (
                  <div className="space-y-2">
                    {colItems.map((item) => {
                      const preset = findPlatformPreset(item.platform);
                      const pillarMeta = SOCIAL_CONTENT_PILLAR_META[item.pillar];
                      const nextStatus = SOCIAL_CONTENT_NEXT_STATUS[item.status];
                      const linkedAcc = item.accountId ? accountById.get(item.accountId) : null;
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/55 p-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                              <SocialPlatformIcon
                                platform={item.platform}
                                label={item.platformLabel}
                                size="xs"
                              />
                              <span>{preset?.shortLabel || item.platformLabel}</span>
                            </span>
                            <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                              {item.scheduledDate || item.publishedAt || '未排期'}
                            </span>
                          </div>

                          <div>
                            <div className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                              {item.title}
                            </div>
                            {item.hook && (
                              <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                                {item.hook}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-muted)]">
                            <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">
                              {item.project}
                            </span>
                            <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">
                              {pillarMeta.shortLabel}
                            </span>
                            {linkedAcc && (
                              <span className="truncate max-w-[110px]">@{linkedAcc.nickname}</span>
                            )}
                          </div>

                          {item.status === 'published' && (
                            <div className="flex flex-wrap items-center gap-2 rounded bg-[var(--bg-surface)] px-2 py-1 text-[10px] tabular-nums text-[var(--text-secondary)] border border-[var(--border-default)]/70">
                              <span>浏览 {formatFollowerCount(item.metrics.views)}</span>
                              <span>赞 {formatFollowerCount(item.metrics.likes)}</span>
                              <span>线索 {item.metrics.leads ?? 0}</span>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-1 pt-0.5">
                            {nextStatus ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={advancingId === item.id}
                                onClick={() => void handleAdvance(item)}
                              >
                                <ArrowRight className="h-3 w-3" />
                                {SOCIAL_CONTENT_STATUS_META[nextStatus].shortLabel}
                              </Button>
                            ) : item.postUrl ? (
                              <button
                                type="button"
                                onClick={() => onOpenUrl(item.postUrl)}
                                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                              >
                                <ExternalLink className="h-3 w-3" />
                                查看原帖
                              </button>
                            ) : (
                              <span className="text-[10px] text-[var(--text-muted)]">已发布</span>
                            )}
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => onOpenEdit(item)}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                title="编辑"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteConfirm(item)}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                                title="删除"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* View 3: List View */}
      {viewMode === 'list' && (
        <Card className="overflow-hidden">
          {sortedList.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<CalendarDays className="h-5 w-5" />}
                title="暂无匹配的内容排期"
                description="新建一条内容排期，或放宽筛选条件查看全部选题与发布记录。"
                action={
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onOpenCreate({ date: todayIso })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新建排期
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50 text-[11px] text-[var(--text-muted)]">
                    <th className="px-3.5 py-2.5 font-medium">日期</th>
                    <th className="px-3.5 py-2.5 font-medium">平台 / 账号</th>
                    <th className="px-3.5 py-2.5 font-medium">标题与钩子</th>
                    <th className="px-3.5 py-2.5 font-medium">项目 / 支柱</th>
                    <th className="px-3.5 py-2.5 font-medium">状态</th>
                    <th className="px-3.5 py-2.5 font-medium">数据复盘</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {sortedList.map((item) => {
                    const preset = findPlatformPreset(item.platform);
                    const statusMeta = SOCIAL_CONTENT_STATUS_META[item.status];
                    const pillarMeta = SOCIAL_CONTENT_PILLAR_META[item.pillar];
                    const formatMeta = SOCIAL_CONTENT_FORMAT_META[item.format];
                    const linkedAcc = item.accountId ? accountById.get(item.accountId) : null;
                    const nextStatus = SOCIAL_CONTENT_NEXT_STATUS[item.status];
                    return (
                      <tr key={item.id} className="hover:bg-[var(--bg-subtle)]/35">
                        <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                          <div>{item.scheduledDate || item.publishedAt || '未排期'}</div>
                          {item.scheduledTime && (
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {item.scheduledTime}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <SocialPlatformIcon
                              platform={item.platform}
                              label={item.platformLabel}
                              size="sm"
                            />
                            <div>
                              <div className="text-xs font-medium text-[var(--text-primary)]">
                                {preset?.shortLabel || item.platformLabel}
                              </div>
                              {linkedAcc && (
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {linkedAcc.nickname}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 max-w-[300px]">
                          <div className="font-medium text-[var(--text-primary)] truncate">
                            {item.title}
                          </div>
                          {item.hook && (
                            <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                              {item.hook}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="text-[var(--text-primary)]">{item.project}</div>
                          <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                            {formatMeta.shortLabel} · {pillarMeta.shortLabel}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <Badge tone={statusMeta.tone}>{statusMeta.shortLabel}</Badge>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-[11px] text-[var(--text-muted)]">
                          {item.metrics.views !== null ||
                          item.metrics.likes !== null ||
                          item.metrics.leads !== null ? (
                            <div className="flex items-center gap-2">
                              <span>浏览 {formatFollowerCount(item.metrics.views)}</span>
                              <span>赞 {formatFollowerCount(item.metrics.likes)}</span>
                              <span>线索 {item.metrics.leads ?? 0}</span>
                            </div>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1">
                            {nextStatus && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={advancingId === item.id}
                                onClick={() => void handleAdvance(item)}
                                title={`推进至${SOCIAL_CONTENT_STATUS_META[nextStatus].label}`}
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {item.postUrl && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onOpenUrl(item.postUrl)}
                                title="打开原帖链接"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => onOpenEdit(item)}
                              title="编辑"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleDeleteConfirm(item)}
                              title="删除"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
