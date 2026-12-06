import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CalendarRange,
  Clock,
  FolderOpen,
  History,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Target,
} from 'lucide-react';
import type {
  AiIntegrationStatus,
  DeepSeekModelId,
  TaskPriority,
  WeeklySummaryIssueDetail,
  WeeklySummaryScheduleConfig,
  WeeklySummarySnapshot,
} from '../../shared/types';
import { api } from '../lib/api';
import {
  AppAlert,
  AppDisclosure,
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppSwitch,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  SectionHeader,
} from '../components/ui';
import { MarkdownView } from '../components/MarkdownView';

const WEEKDAY_OPTIONS = [
  { value: '1', label: '每周一' },
  { value: '2', label: '每周二' },
  { value: '3', label: '每周三' },
  { value: '4', label: '每周四' },
  { value: '5', label: '每周五' },
  { value: '6', label: '每周六' },
  { value: '0', label: '每周日' },
];

const PRIORITY_TONE: Record<TaskPriority, 'danger' | 'warning' | 'accent' | 'neutral'> = {
  p0: 'danger',
  p1: 'warning',
  p2: 'accent',
  p3: 'neutral',
};

const PHASE_LABELS: Record<string, string> = {
  scanning: '扫描过去 7 天对话与产出中',
  generating: 'DeepSeek 正在撰写周度复盘',
  saving: '原子落盘 Markdown 报告中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已中止',
};

function formatShortDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(
    2,
    '0'
  )}`;
}

function formatTimeInput(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function WeeklySummaryModule({
  snapshot,
  loadingList,
  aiStatus,
  onRefreshList,
  onUpdateSchedule,
  onDismissMissed,
  onGenerate,
  onCancelGenerate,
  onAddActionToTask,
  onOpenPath,
}: {
  snapshot: WeeklySummarySnapshot | null;
  loadingList: boolean;
  aiStatus: AiIntegrationStatus | null;
  onRefreshList: () => Promise<void>;
  onUpdateSchedule: (patch: Partial<WeeklySummaryScheduleConfig>) => Promise<void>;
  onDismissMissed: (slotKey?: string) => Promise<void>;
  onGenerate: (options?: { model?: DeepSeekModelId; slotKey?: string; targetDate?: string }) => Promise<void>;
  onCancelGenerate: () => Promise<void>;
  onAddActionToTask: (payload: {
    title: string;
    notes: string;
    priority: TaskPriority;
    tag: string;
  }) => Promise<void>;
  onOpenPath: (path: string, reveal?: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [detail, setDetail] = useState<WeeklySummaryIssueDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeSectionIdx, setActiveSectionIdx] = useState<number | 'all'>('all');
  const [addedTitles, setAddedTitles] = useState<Record<string, boolean>>({});
  const [savingSchedule, setSavingSchedule] = useState(false);

  const schedule = snapshot?.schedule;
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftDay, setDraftDay] = useState('5');
  const [draftTime, setDraftTime] = useState('22:00');
  const [draftModel, setDraftModel] = useState<DeepSeekModelId>('deepseek-reasoner');
  const [draftLookback, setDraftLookback] = useState('7');

  useEffect(() => {
    if (!schedule) return;
    setDraftEnabled(schedule.enabled);
    setDraftDay(String(schedule.dayOfWeek));
    setDraftTime(formatTimeInput(schedule.hour, schedule.minute));
    setDraftModel(schedule.model);
    setDraftLookback(String(schedule.lookbackDays));
  }, [schedule]);

  const scheduleDirty = useMemo(() => {
    if (!schedule) return false;
    const [hStr, mStr] = draftTime.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    return (
      draftEnabled !== schedule.enabled ||
      Number(draftDay) !== schedule.dayOfWeek ||
      h !== schedule.hour ||
      m !== schedule.minute ||
      draftModel !== schedule.model ||
      Number(draftLookback) !== schedule.lookbackDays
    );
  }, [schedule, draftEnabled, draftDay, draftTime, draftModel, draftLookback]);

  const reports = snapshot?.reports ?? [];
  const activeRun = snapshot?.activeRun ?? null;

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (item) =>
        item.date.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q)
    );
  }, [reports, query]);

  useEffect(() => {
    if (!selectedId && reports.length > 0) {
      setSelectedId(reports[0].id);
    } else if (selectedId && reports.length > 0 && !reports.some((r) => r.id === selectedId)) {
      setSelectedId(reports[0].id);
    }
  }, [reports, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    setActiveSectionIdx('all');
    api
      .getWeeklySummaryDetail(selectedId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, snapshot?.latestDate, snapshot?.totalReports]);

  async function handleSaveSchedule() {
    const [hStr, mStr] = draftTime.split(':');
    const hour = Number(hStr);
    const minute = Number(mStr);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      return;
    }
    setSavingSchedule(true);
    try {
      await onUpdateSchedule({
        enabled: draftEnabled,
        dayOfWeek: Number(draftDay),
        hour,
        minute,
        model: draftModel,
        lookbackDays: Number(draftLookback) || 7,
      });
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleQuickTask(title: string, notes: string, priority: TaskPriority = 'p1') {
    await onAddActionToTask({ title, notes, priority, tag: '周复盘' });
    setAddedTitles((prev) => ({ ...prev, [title]: true }));
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="每周总结"
        description="止水台内置每周工作总结与改进复盘引擎：自动扫描 Antigravity 过去 7 天对话、Artifacts 与 Scratch 产出，每周五 22:00 定时生成并同步归档；错过窗口仅横幅提示手动补跑。"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {snapshot?.sourceDir && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenPath(snapshot.sourceDir, false)}
                title="在访达中打开 weekly-reports 目录"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                周报目录
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void onRefreshList()}
              disabled={loadingList}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              刷新目录
            </Button>
            {activeRun ? (
              <Button variant="danger" size="sm" onClick={() => void onCancelGenerate()}>
                <Square className="h-3.5 w-3.5" />
                停止生成
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={!aiStatus?.deepseekConfigured}
                onClick={() => void onGenerate({ model: draftModel })}
                title={
                  aiStatus?.deepseekConfigured
                    ? `调用 ${draftModel} 立即汇总过去 ${draftLookback} 天工作生成本周总结`
                    : '请先在 .env.local 配置 DEEPSEEK_API_KEY'
                }
              >
                <Play className="h-3.5 w-3.5" />
                立即生成本周总结
              </Button>
            )}
          </div>
        }
      />

      {snapshot?.missedSlot && !activeRun && (
        <AppAlert
          status="warning"
          title={`本周总结待补生成（原定 ${snapshot.missedSlot.label}）`}
          description="由于定时窗口期间止水台未运行或电脑处于休眠状态，按「仅横幅提示手动补跑」策略未自动静默扣费。"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={!aiStatus?.deepseekConfigured}
                onClick={() =>
                  void onGenerate({
                    model: draftModel,
                    slotKey: snapshot.missedSlot?.slotKey,
                    targetDate: snapshot.missedSlot?.slotKey,
                  })
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                立即补生成
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onDismissMissed(snapshot.missedSlot?.slotKey)}
              >
                本周忽略
              </Button>
            </div>
          }
        />
      )}

      {/* Scheduler & Run Status Card */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--accent)]" />
            <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-primary)]">
              止水台定时调度（Asia/Shanghai）
            </span>
            <Badge tone={draftEnabled ? 'success' : 'neutral'}>
              {draftEnabled ? '定时已开启' : '定时已暂停'}
            </Badge>
            <Badge tone="neutral">漏跑策略：仅横幅提示</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <span>
              下次触发：<strong className="text-[var(--text-primary)] tabular-nums">{formatShortDateTime(snapshot?.nextRunAt)}</strong>
            </span>
            <AppSwitch
              checked={draftEnabled}
              onChange={(checked) => {
                setDraftEnabled(checked);
                void onUpdateSchedule({ enabled: checked });
              }}
              label="自动触发"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12 items-end">
          <div className="lg:col-span-2">
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">触发日</label>
            <AppSelect
              ariaLabel="选择每周触发日"
              size="sm"
              value={draftDay}
              onChange={setDraftDay}
              options={WEEKDAY_OPTIONS}
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">触发时间</label>
            <input
              type="time"
              aria-label="选择触发时间"
              value={draftTime}
              onChange={(e) => setDraftTime(e.target.value)}
              className={`${INPUT_CLASS} h-9 text-xs tabular-nums`}
            />
          </div>

          <div className="lg:col-span-4">
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">生成模型（DeepSeek 官方）</label>
            <AppSelect
              ariaLabel="选择周总结模型"
              size="sm"
              value={draftModel}
              onChange={(v) => setDraftModel(v as DeepSeekModelId)}
              options={[
                {
                  value: 'deepseek-reasoner',
                  label: 'DeepSeek Reasoner（深度复盘）',
                  description: '默认推荐 · 约 ¥0.18–0.35/次',
                },
                {
                  value: 'deepseek-chat',
                  label: 'DeepSeek Chat（极速省钱）',
                  description: '约 ¥0.06–0.12/次',
                },
              ]}
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">回溯窗口</label>
            <AppSelect
              ariaLabel="选择回溯天数"
              size="sm"
              value={draftLookback}
              onChange={setDraftLookback}
              options={[
                { value: '7', label: '过去 7 天' },
                { value: '14', label: '过去 14 天' },
                { value: '30', label: '过去 30 天' },
              ]}
            />
          </div>

          <div className="lg:col-span-2 flex justify-end">
            <Button
              variant={scheduleDirty ? 'primary' : 'secondary'}
              size="sm"
              disabled={!scheduleDirty || savingSchedule}
              onClick={() => void handleSaveSchedule()}
              className="w-full sm:w-auto"
            >
              <Save className="h-3.5 w-3.5" />
              {savingSchedule ? '保存中...' : '保存定时配置'}
            </Button>
          </div>
        </div>

        {activeRun && (
          <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[var(--accent)] font-medium">
              <Sparkles className="h-3.5 w-3.5 animate-spin" />
              <span>
                {PHASE_LABELS[activeRun.phase] || activeRun.phase} · {activeRun.model}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 tabular-nums text-[var(--text-secondary)]">
              {activeRun.stats && (
                <span>
                  已扫描 {activeRun.stats.mainConvs} 对话 / {activeRun.stats.userInputs} 轮 /{' '}
                  {activeRun.stats.artifacts} Artifacts
                </span>
              )}
              <span>已输出 {activeRun.streamedChars ?? 0} 字</span>
            </div>
          </div>
        )}

        {(snapshot?.recentRuns?.length ?? 0) > 0 && (
          <AppDisclosure
            title="近期执行记录"
            subtitle={`最近 ${snapshot?.recentRuns.length ?? 0} 次`}
            leading={<History className="h-3.5 w-3.5 text-[var(--text-muted)]" />}
          >
            <div className="space-y-1.5 text-xs">
              {snapshot?.recentRuns.slice(0, 6).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        r.phase === 'completed'
                          ? 'success'
                          : r.phase === 'failed'
                            ? 'danger'
                            : 'neutral'
                      }
                    >
                      {PHASE_LABELS[r.phase] || r.phase}
                    </Badge>
                    <span className="font-medium tabular-nums text-[var(--text-primary)]">
                      {r.targetDate}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {r.trigger === 'scheduled' ? '定时触发' : '手动触发'} · {r.model}
                    </span>
                  </div>
                  <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                    {r.usage
                      ? `${r.usage.totalTokens} tokens (¥${r.usage.estimatedCostRmb.toFixed(4)}) · `
                      : ''}
                    {r.error ? <span className="text-[var(--danger)]">{r.error} · </span> : null}
                    {formatShortDateTime(r.finishedAt || r.startedAt)}
                  </div>
                </div>
              ))}
            </div>
          </AppDisclosure>
        )}
      </Card>

      {!snapshot || !snapshot.sourceFound || reports.length === 0 ? (
        <EmptyState
          icon={<CalendarRange className="h-5 w-5" />}
          title="尚未发现本地周报文件"
          description={
            snapshot?.sourceDir
              ? `未在 ${snapshot.sourceDir} 中找到 YYYY-MM-DD-weekly-summary.md 文件，可点击右上角「立即生成本周总结」。`
              : '正在加载本地周报目录...'
          }
          action={
            <Button variant="primary" onClick={() => void onRefreshList()}>
              重新扫描
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left Archive Rail */}
          <Card className="lg:col-span-4 xl:col-span-3 flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-120px)] overflow-hidden">
            <div className="p-3 border-b border-[var(--border-default)] space-y-2 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[var(--accent)]" />
                  历史周报归档
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  共 {reports.length} 期
                </span>
              </div>
              <AppSearchField
                ariaLabel="搜索周报日期或关键词"
                value={query}
                onChange={setQuery}
                placeholder="搜索日期或关键词..."
                className="w-full"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain max-h-[260px] lg:max-h-none divide-y divide-[var(--border-default)]">
              {filteredReports.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--text-muted)]">
                  没有匹配的周报期数
                </div>
              ) : (
                filteredReports.map((item) => {
                  const active = item.id === selectedId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.date}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {item.generatedByStillwater ? '止水台生成' : item.weekday}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-[var(--text-secondary)]">
                        {item.preview}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                        <span>{item.sectionCount} 板块</span>
                        <span>·</span>
                        <span>{item.actionCount} 行动项</span>
                        <span>·</span>
                        <span>{Math.round(item.charCount / 1000)}k 字</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          {/* Right Reading Pane */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-4 min-w-0">
            {loadingDetail ? (
              <Card className="p-8 text-center text-xs text-[var(--text-muted)]">
                正在读取周报正文...
              </Card>
            ) : !detail ? (
              <Card className="p-8 text-center text-xs text-[var(--text-muted)]">
                请从左侧选择一期周报开始阅读
              </Card>
            ) : (
              <>
                <Card className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="accent">
                        {detail.date} {detail.weekday}
                      </Badge>
                      <Badge tone="neutral">{detail.sectionCount} 大板块</Badge>
                      <Badge tone="neutral">{Math.round(detail.charCount / 1000)}k 字</Badge>
                      {detail.generatedByStillwater && (
                        <Badge tone="success">
                          止水台 · {detail.model || 'deepseek-reasoner'}
                        </Badge>
                      )}
                    </div>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenPath(detail.filePath, false)}
                      title="用本地默认应用打开原始 Markdown 文件"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      原文件
                    </Button>
                  </div>

                  <h2 className="text-base sm:text-lg font-semibold leading-snug text-[var(--text-primary)]">
                    {detail.title}
                  </h2>
                </Card>

                {detail.actionItems.length > 0 && (
                  <Card className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                        <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
                        下周行动建议 ({detail.actionItems.length})
                      </h3>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        点击可直接转入任务看板
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {detail.actionItems.map((act, idx) => (
                        <div
                          key={`${detail.id}-${idx}`}
                          className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 p-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <Badge tone={PRIORITY_TONE[act.priority]}>
                                {act.priority.toUpperCase()}
                              </Badge>
                              <Badge tone="neutral">{act.area}</Badge>
                            </div>
                            <div className="text-xs font-semibold text-[var(--text-primary)] leading-5">
                              {act.title}
                            </div>
                            <p className="text-[11px] leading-4 text-[var(--text-secondary)] whitespace-pre-line">
                              {act.detail}
                            </p>
                          </div>
                          <div className="flex justify-end">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={Boolean(addedTitles[act.title])}
                              onClick={() =>
                                void handleQuickTask(
                                  act.title,
                                  `来自 ${detail.date} 每周总结【${act.area}】：\n${act.detail}`,
                                  act.priority
                                )
                              }
                            >
                              <Plus className="h-3 w-3" />
                              {addedTitles[act.title] ? '已加入任务' : '加入任务'}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                <Card className="p-4 sm:p-5 space-y-4">
                  {detail.sections.length > 0 && (
                    <div className="pb-3 border-b border-[var(--border-default)]">
                      <AppFilterPills
                        ariaLabel="切换周报章节"
                        value={String(activeSectionIdx)}
                        onChange={(v) => setActiveSectionIdx(v === 'all' ? 'all' : Number(v))}
                        items={[
                          { id: 'all', label: '完整全文' },
                          ...detail.sections.map((sec, idx) => ({
                            id: String(idx),
                            label: `${idx + 1}. ${sec.shortTitle}`,
                          })),
                        ]}
                      />
                    </div>
                  )}

                  {activeSectionIdx === 'all' ? (
                    <MarkdownView content={detail.rawMarkdown} />
                  ) : detail.sections[activeSectionIdx] ? (
                    <div className="space-y-3">
                      <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                        {detail.sections[activeSectionIdx].title}
                      </h3>
                      <MarkdownView content={detail.sections[activeSectionIdx].rawMd} />
                    </div>
                  ) : null}
                </Card>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
