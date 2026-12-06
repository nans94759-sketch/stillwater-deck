import { useEffect, useMemo, useState } from 'react';
import { AppIcon } from '../components/AppIcon';
import { InlineMarkdown } from '../components/MarkdownView';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Compass,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  GitBranch,
  GripVertical,
  Lock,
  Maximize2,
  Minimize2,
  Newspaper,
  Play,
  Plus,
  RotateCcw,
  Server,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  TrendingUp,
  Wind,
} from 'lucide-react';
import {
  DEFAULT_SCAN_PERMISSIONS,
  type AiIntegrationStatus,
  type DailyDigestSnapshot,
  type DailyExecutiveBrief,
  type DeepSeekModelId,
  type GithubAccountsSnapshot,
  type LocalScanPermissions,
  type LocalServicesSnapshot,
  type ModuleId,
  type OverviewLayoutConfig,
  type OverviewWidgetId,
  type OverviewWidgetLayoutItem,
  type PinnedPath,
  type ProjectProgress,
  type ScannedApp,
  type ScannedBookmark,
  type ScannedSkill,
  type ServerConfig,
  type ServerMetrics,
  type SocialAccount,
  type TaskItem,
  type WeatherPayload,
  type WeeklySummarySnapshot,
} from '../../shared/types';
import {
  OVERVIEW_WIDGET_CATALOG,
  createDefaultOverviewLayout,
  moveOverviewWidgetByStep,
  normalizeOverviewLayout,
  reorderOverviewWidgets,
} from '../../shared/overviewLayout';
import { computePostingHealth } from '../../shared/socialCatalog';
import {
  AppAlert,
  AppProgressCircle,
  AppSelect,
  AppSeparator,
  AppSurface,
  Badge,
  Button,
  Card,
  INPUT_CLASS,
  ProgressBar,
} from '../components/ui';
import { WeatherIcon } from '../components/WeatherIcon';
import {
  computeClothingAdvice,
  computeProjectPercent,
  getWeatherInfo,
  hasValidWeatherData,
} from '../lib/format';
import { TASK_PRIORITY_META, TASK_STATUS_META, getTaskTypePillClass } from '../lib/taskMeta';

const CATALOG_MAP = new Map(OVERVIEW_WIDGET_CATALOG.map((c) => [c.id, c]));

export function OverviewModule({
  deckName,
  deckSubtitle,
  motto,
  overviewLayout,
  onUpdateOverviewLayout,
  apps,
  skills,
  skillCount,
  starredSkillCount,
  bookmarks,
  servers,
  serverMetrics,
  localServices,
  githubAccounts,
  switchingGithubLogin,
  onSwitchGithubAccount,
  pinnedPaths,
  tasks,
  projects,
  socialAccounts,
  weather,
  dailyDigest,
  weeklySummary,
  executiveBrief,
  aiStatus,
  onGenerateExecutiveBrief,
  onNavigate,
  onNavigateBookmarkCategory,
  onLaunchApp,
  onOpenPath,
  onToggleTask,
  onQuickAddTask,
  onboardingDismissed,
  onboardingCompleted,
  scanPermissions,
  onOpenSettings,
  onDismissOnboarding,
}: {
  deckName: string;
  deckSubtitle: string;
  motto: string;
  overviewLayout?: OverviewLayoutConfig;
  onUpdateOverviewLayout: (layout: OverviewLayoutConfig) => Promise<void>;
  apps: ScannedApp[];
  skills: ScannedSkill[];
  skillCount?: number;
  starredSkillCount?: number;
  bookmarks: ScannedBookmark[];
  servers: ServerConfig[];
  serverMetrics: Record<string, ServerMetrics>;
  localServices: LocalServicesSnapshot | null;
  githubAccounts: GithubAccountsSnapshot | null;
  switchingGithubLogin: string | null;
  onSwitchGithubAccount: (login: string) => Promise<void>;
  pinnedPaths: PinnedPath[];
  tasks: TaskItem[];
  projects: ProjectProgress[];
  socialAccounts: SocialAccount[];
  weather: WeatherPayload | null;
  dailyDigest: DailyDigestSnapshot | null;
  weeklySummary?: WeeklySummarySnapshot | null;
  executiveBrief: DailyExecutiveBrief | null;
  aiStatus: AiIntegrationStatus | null;
  onGenerateExecutiveBrief: (model: DeepSeekModelId) => Promise<void>;
  onNavigate: (m: ModuleId) => void;
  onNavigateBookmarkCategory: (category: string) => void;
  onLaunchApp: (app: ScannedApp) => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onToggleTask: (task: TaskItem) => void;
  onQuickAddTask: (title: string) => Promise<void>;
  onboardingDismissed?: boolean;
  onboardingCompleted?: boolean;
  scanPermissions?: LocalScanPermissions;
  onOpenSettings?: (tab?: 'privacy' | 'ai' | 'agents' | 'digest' | 'paths' | 'ui') => void;
  onDismissOnboarding?: () => Promise<void>;
}) {
  const perms = scanPermissions ?? DEFAULT_SCAN_PERMISSIONS;
  const [quickTitle, setQuickTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [briefModel, setBriefModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [generatingBrief, setGeneratingBrief] = useState(false);

  // Draggable & editable layout state
  const [editMode, setEditMode] = useState(false);
  const [draggingId, setDraggingId] = useState<OverviewWidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<OverviewWidgetId | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);

  const layout = useMemo(() => normalizeOverviewLayout(overviewLayout), [overviewLayout]);
  const [noteTitleDraft, setNoteTitleDraft] = useState(layout.customNoteTitle || '今日聚焦便签');
  const [noteContentDraft, setNoteContentDraft] = useState(layout.customNoteContent || '');

  useEffect(() => {
    setNoteTitleDraft(layout.customNoteTitle || '今日聚焦便签');
    setNoteContentDraft(layout.customNoteContent || '');
  }, [layout.customNoteTitle, layout.customNoteContent]);

  async function commitLayout(next: OverviewLayoutConfig) {
    setSavingLayout(true);
    try {
      await onUpdateOverviewLayout(next);
    } finally {
      setSavingLayout(false);
    }
  }

  function handleToggleWidgetVisible(id: OverviewWidgetId) {
    const nextWidgets = layout.widgets.map((w) =>
      w.id === id ? { ...w, visible: !w.visible } : w
    );
    void commitLayout({ ...layout, widgets: nextWidgets });
  }

  function handleToggleWidgetSpan(id: OverviewWidgetId) {
    const nextWidgets = layout.widgets.map((w) =>
      w.id === id ? { ...w, span: w.span === 'full' ? ('half' as const) : ('full' as const) } : w
    );
    void commitLayout({ ...layout, widgets: nextWidgets });
  }

  function handleRenameWidget(id: OverviewWidgetId, title: string) {
    const trimmed = title.trim();
    const defaultTitle = CATALOG_MAP.get(id)?.defaultTitle || '';
    const nextWidgets = layout.widgets.map((w) => {
      if (w.id !== id) return w;
      if (!trimmed || trimmed === defaultTitle) {
        const { customTitle: _omit, ...rest } = w;
        return rest;
      }
      return { ...w, customTitle: trimmed };
    });
    void commitLayout({ ...layout, widgets: nextWidgets });
  }

  function handleMoveStep(id: OverviewWidgetId, dir: -1 | 1) {
    const nextWidgets = moveOverviewWidgetByStep(layout.widgets, id, dir, true);
    if (nextWidgets !== layout.widgets) {
      void commitLayout({ ...layout, widgets: nextWidgets });
    }
  }

  function handleDropOn(targetId: OverviewWidgetId) {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    const nextWidgets = reorderOverviewWidgets(layout.widgets, draggingId, targetId);
    setDraggingId(null);
    setDragOverId(null);
    void commitLayout({ ...layout, widgets: nextWidgets });
  }

  function handleResetLayout() {
    void commitLayout({
      ...createDefaultOverviewLayout(),
      customNoteTitle: layout.customNoteTitle,
      customNoteContent: layout.customNoteContent,
    });
  }

  function handleSaveCustomNote() {
    if (
      noteTitleDraft === (layout.customNoteTitle || '今日聚焦便签') &&
      noteContentDraft === (layout.customNoteContent || '')
    ) {
      return;
    }
    void commitLayout({
      ...layout,
      customNoteTitle: noteTitleDraft.trim() || '今日聚焦便签',
      customNoteContent: noteContentDraft,
    });
  }

  const pinnedApps = apps.filter((a) => a.meta.pinned).slice(0, 12);
  const pinnedBookmarks = bookmarks.filter((b) => b.meta.pinned).slice(0, 8);
  const bookmarkTopCategories = Array.from(
    bookmarks.reduce((map, b) => {
      map.set(b.topCategory, (map.get(b.topCategory) || 0) + 1);
      return map;
    }, new Map<string, number>())
  );
  const activeTasks = tasks.filter((t) => t.status !== 'backlog');
  const doneTasks = activeTasks.filter((t) => t.status === 'done').length;
  const openTasks = [...activeTasks]
    .filter((t) => t.status !== 'done')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'in_progress' ? -1 : 1;
      return a.priority.localeCompare(b.priority);
    })
    .slice(0, 7);
  const taskCompletionRate =
    activeTasks.length > 0 ? Math.round((doneTasks / activeTasks.length) * 100) : 0;

  const avgProjectProgress =
    projects.length > 0
      ? Math.round(projects.reduce((acc, p) => acc + computeProjectPercent(p), 0) / projects.length)
      : 0;

  const validWeather = weather && hasValidWeatherData(weather) ? weather : null;
  const weatherInfo = validWeather ? getWeatherInfo(validWeather.current.weatherCode) : null;
  const clothingAdvice = validWeather ? computeClothingAdvice(validWeather) : null;
  const overdueSocialCount = socialAccounts.filter(
    (a) => computePostingHealth(a).state === 'overdue'
  ).length;
  const issueSocialCount = socialAccounts.filter(
    (a) => a.status === 'restricted' || a.status === 'banned'
  ).length;

  async function handleQuickSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) return;
    setAdding(true);
    try {
      await onQuickAddTask(trimmed);
      setQuickTitle('');
    } finally {
      setAdding(false);
    }
  }

  function widgetTitle(item: OverviewWidgetLayoutItem): string {
    return item.customTitle || CATALOG_MAP.get(item.id)?.defaultTitle || item.id;
  }

  function renderWidgetContent(item: OverviewWidgetLayoutItem) {
    const title = widgetTitle(item);

    switch (item.id) {
      case 'ai_brief':
        return (
          <Card className="p-4 space-y-3 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
                {executiveBrief && <Badge tone="accent">{executiveBrief.date}</Badge>}
                {dailyDigest?.latestDate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('daily_digest')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    <Newspaper className="h-3 w-3" />
                    最新晨报 {dailyDigest.latestDate}（共 {dailyDigest.totalIssues} 期）→
                  </button>
                )}
                {weeklySummary?.latestDate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('weekly_summary')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    最新周报 {weeklySummary.latestDate}（共 {weeklySummary.totalReports} 期）→
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <AppSelect
                  ariaLabel="选择简报模型"
                  size="xs"
                  value={briefModel}
                  onChange={(v) => setBriefModel(v as DeepSeekModelId)}
                  className="w-[144px]"
                  options={[
                    { value: 'deepseek-chat', label: 'DeepSeek Chat', description: '日常快速汇总' },
                    { value: 'deepseek-reasoner', label: 'DeepSeek Reasoner', description: '深度推理分析' },
                  ]}
                />
                <Button
                  variant={executiveBrief ? 'secondary' : 'primary'}
                  size="sm"
                  disabled={generatingBrief || !aiStatus?.deepseekConfigured}
                  onClick={async () => {
                    setGeneratingBrief(true);
                    try {
                      await onGenerateExecutiveBrief(briefModel);
                    } finally {
                      setGeneratingBrief(false);
                    }
                  }}
                  title={
                    aiStatus?.deepseekConfigured
                      ? '按需调用 DeepSeek 综合高优待办、活跃项目、今日晨报与站点状态生成今日聚焦简报'
                      : '请先在 .env.local 配置 DEEPSEEK_API_KEY'
                  }
                >
                  <Sparkles className={`h-3.5 w-3.5 ${generatingBrief ? 'animate-spin' : ''}`} />
                  {generatingBrief
                    ? '生成中...'
                    : executiveBrief
                      ? '刷新今日简报'
                      : '生成今日参谋简报'}
                </Button>
              </div>
            </div>

            {!executiveBrief ? (
              <p className="text-xs text-[var(--text-muted)]">
                按需手动生成，零后台扣费：点击右上角按钮即可综合你当前高优任务、活跃项目、最新晨报行动点与线上站点状态，提炼今天最值得推进的 3 件事。
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--accent-soft)]/35 border border-[var(--accent-border)] px-3 py-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    <InlineMarkdown text={executiveBrief.headline} />
                  </span>
                  <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                    {executiveBrief.model} · {executiveBrief.usage.totalTokens} tokens（≈¥
                    {executiveBrief.usage.estimatedCostRmb.toFixed(4)}）
                  </span>
                </div>

                {executiveBrief.topFocus.length > 0 && (
                  <div
                    className={`grid grid-cols-1 gap-2.5 ${
                      item.span === 'full' ? 'md:grid-cols-3' : 'grid-cols-1'
                    }`}
                  >
                    {executiveBrief.topFocus.map((f, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-semibold text-[var(--accent)]">
                            聚焦 #{idx + 1}
                          </span>
                          <Badge tone="neutral">{f.source}</Badge>
                        </div>
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          <InlineMarkdown text={f.title} />
                        </div>
                        <p className="text-[11px] leading-4 text-[var(--text-secondary)]">
                          <InlineMarkdown text={f.reason} />
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {(executiveBrief.digestHighlights.length > 0 ||
                  executiveBrief.watchouts.length > 0) && (
                  <div
                    className={`grid grid-cols-1 gap-2.5 text-xs ${
                      item.span === 'full' ? 'md:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {executiveBrief.digestHighlights.length > 0 && (
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3 py-2 space-y-1">
                        <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          晨报速览
                        </div>
                        {executiveBrief.digestHighlights.map((h, idx) => (
                          <div key={idx} className="text-[11px] text-[var(--text-secondary)]">
                            • <InlineMarkdown text={h} />
                          </div>
                        ))}
                      </div>
                    )}
                    {executiveBrief.watchouts.length > 0 && (
                      <AppAlert
                        status="warning"
                        title="风险提醒"
                        description={
                          <div className="space-y-1 mt-0.5">
                            {executiveBrief.watchouts.map((w, idx) => (
                              <div key={idx} className="text-[11px] leading-relaxed">
                                • <InlineMarkdown text={w} />
                              </div>
                            ))}
                          </div>
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>
        );

      case 'servers':
        if (servers.length === 0 && !editMode) return null;
        return (
          <Card className="p-4 space-y-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Server className="h-4 w-4 text-[var(--accent)]" />
                {title} ({servers.filter((s) => serverMetrics[s.id]?.online).length}/{servers.length}{' '}
                在线)
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('servers')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
              >
                进入监控台 →
              </button>
            </div>
            {servers.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">尚未配置云主机。</p>
            ) : (
              <div
                className={`grid grid-cols-1 gap-3 ${item.span === 'full' ? 'md:grid-cols-2' : ''}`}
              >
                {servers.map((srv) => {
                  const m = serverMetrics[srv.id];
                  const unhealthy = (m?.containers ?? []).filter((c) => !c.healthy).length;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => onNavigate('servers')}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-left transition-colors hover:border-[var(--accent-border)] cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              !m ? 'bg-slate-400' : m.online ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {srv.name}
                          </span>
                          <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                            {srv.host}
                          </span>
                        </div>
                        {unhealthy > 0 ? (
                          <Badge tone="danger">{unhealthy} 容器异常</Badge>
                        ) : m?.online ? (
                          <span className="shrink-0 tabular-nums text-[11px] text-[var(--success)]">
                            {m.latencyMs} ms
                          </span>
                        ) : (
                          <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                            {m ? '离线' : '按需探测'}
                          </span>
                        )}
                      </div>
                      {m?.online && (
                        <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums text-[var(--text-secondary)]">
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="text-[var(--text-muted)]">CPU</span>
                              <span>{m.cpuPercent}%</span>
                            </div>
                            <ProgressBar
                              value={m.cpuPercent}
                              tone={m.cpuPercent >= 85 ? 'warning' : 'accent'}
                            />
                          </div>
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="text-[var(--text-muted)]">内存</span>
                              <span>{m.memPercent}%</span>
                            </div>
                            <ProgressBar
                              value={m.memPercent}
                              tone={m.memPercent >= 80 ? 'warning' : 'accent'}
                            />
                          </div>
                          <div>
                            <div className="flex justify-between mb-1">
                              <span className="text-[var(--text-muted)]">磁盘</span>
                              <span>{m.diskPercent}%</span>
                            </div>
                            <ProgressBar
                              value={m.diskPercent}
                              tone={m.diskPercent >= 80 ? 'warning' : 'accent'}
                            />
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        );

      case 'local_services':
        if (!localServices && !editMode) return null;
        return (
          <Card className="p-4 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--accent)] shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
                {localServices ? (
                  <>
                    <Badge tone={localServices.host.devServiceCount > 0 ? 'accent' : 'success'}>
                      {localServices.host.devServiceCount} 个运行中
                    </Badge>
                    <span className="text-xs tabular-nums text-[var(--text-muted)]">
                      Mac 内存 {localServices.host.memUsedGb}/{localServices.host.memTotalGb} GB（
                      {localServices.host.memPercent}%）
                      {localServices.host.devServiceCount > 0
                        ? ` · 项目服务占 ${localServices.host.devMemoryMb} MB`
                        : ''}
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">进入「本地服务」后按需探测</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('local_services')}
                className="flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                管理与停止
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            {localServices && localServices.host.devServiceCount > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {localServices.services
                  .filter((s) => s.safety === 'safe_dev')
                  .slice(0, 6)
                  .map((svc) => (
                    <button
                      key={svc.pid}
                      type="button"
                      onClick={() => onNavigate('local_services')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:border-[var(--accent-border)] cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      <span className="max-w-[140px] truncate font-medium">{svc.projectName}</span>
                      {svc.ports[0] && (
                        <span className="font-mono text-[11px] text-[var(--accent)]">
                          :{svc.ports[0].port}
                        </span>
                      )}
                      <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                        {svc.memoryMb}M
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </Card>
        );

      case 'github':
        if (!perms.github) {
          if (!onOpenSettings && !editMode) return null;
          return (
            <Card className="p-4 flex flex-wrap items-center justify-between gap-2 h-full">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <GitBranch className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                <span className="font-medium text-[var(--text-primary)]">{title}</span>
                <span>· 未开启本机 `gh` 账号扫描</span>
              </div>
              {onOpenSettings && (
                <Button variant="secondary" size="sm" onClick={() => onOpenSettings('privacy')}>
                  按需授权
                </Button>
              )}
            </Card>
          );
        }
        if ((!githubAccounts || githubAccounts.accounts.length === 0) && !editMode) return null;
        return (
          <Card className="p-4 space-y-2.5 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <GitBranch className="h-4 w-4 text-[var(--accent)] shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
                {githubAccounts?.gitStatus.gitEffectiveLogin ? (
                  <Badge tone="success">当前 @{githubAccounts.gitStatus.gitEffectiveLogin}</Badge>
                ) : (
                  <Badge tone="warning">未检测生效账号</Badge>
                )}
                {githubAccounts?.gitStatus.hasIdentityWarning && (
                  <Badge tone="warning">
                    <AlertTriangle className="h-3 w-3" />
                    凭证待统一
                  </Badge>
                )}
                {githubAccounts && (
                  <span className="text-xs tabular-nums text-[var(--text-muted)]">
                    {githubAccounts.accounts.length} 个账号 · {githubAccounts.repos.length} 个仓库监控
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('github')}
                className="flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                账号切换与仓库
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {githubAccounts && githubAccounts.accounts.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {githubAccounts.accounts.map((acc) => {
                    const isSwitching = switchingGithubLogin === acc.login;
                    return (
                      <button
                        key={acc.login}
                        type="button"
                        disabled={Boolean(switchingGithubLogin)}
                        onClick={() => {
                          if (acc.gitEffective) {
                            onNavigate('github');
                          } else {
                            void onSwitchGithubAccount(acc.login);
                          }
                        }}
                        title={
                          acc.gitEffective
                            ? `当前全局生效账号 @${acc.login}，点击查看全部项目`
                            : `点击一键切换全局 GitHub 账号至 @${acc.login}`
                        }
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                          acc.gitEffective
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            acc.gitEffective ? 'bg-emerald-500' : 'bg-[var(--border-strong)]'
                          }`}
                        />
                        <span>{isSwitching ? `切换 @${acc.login}...` : `@${acc.login}`}</span>
                        <span className="tabular-nums text-[11px] opacity-75">
                          {acc.repoCount} 库
                          {acc.privateRepoCount > 0 ? `(${acc.privateRepoCount}私)` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {githubAccounts.repos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[var(--border-default)]">
                    {githubAccounts.repos.slice(0, 6).map((repo) => (
                      <a
                        key={`${repo.accountLogin}-${repo.id}`}
                        href={repo.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] no-underline hover:border-[var(--accent-border)] hover:text-[var(--accent)] transition-colors"
                      >
                        {repo.private && <Lock className="h-2.5 w-2.5 text-amber-500 shrink-0" />}
                        <span className="max-w-[180px] truncate">{repo.fullName}</span>
                        {repo.localMatches.length > 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="本地已克隆" />
                        )}
                      </a>
                    ))}
                  </div>
                )}
              </>
            )}
          </Card>
        );

      case 'bookmarks':
        if (!perms.bookmarks && bookmarks.length === 0) {
          if (!onOpenSettings && !editMode) return null;
          return (
            <Card className="p-4 flex flex-wrap items-center justify-between gap-2 h-full">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <Compass className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                <span className="font-medium text-[var(--text-primary)]">{title}</span>
                <span>· 未开启浏览器书签自动读取</span>
              </div>
              {onOpenSettings && (
                <Button variant="secondary" size="sm" onClick={() => onOpenSettings('privacy')}>
                  按需授权
                </Button>
              )}
            </Card>
          );
        }
        if (bookmarks.length === 0 && !editMode) return null;
        return (
          <Card className="p-4 space-y-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Compass className="h-4 w-4 text-[var(--accent)]" />
                {title} ({bookmarks.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('bookmarks')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
              >
                进入导航页 →
              </button>
            </div>

            {pinnedBookmarks.length > 0 && (
              <div
                className={`grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 ${
                  item.span === 'full' ? 'sm:grid-cols-4' : ''
                }`}
              >
                {pinnedBookmarks.map((bm) => (
                  <a
                    key={bm.id}
                    href={bm.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-left no-underline transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                        {bm.name}
                      </div>
                      <div className="truncate text-[11px] text-[var(--text-muted)]">
                        {bm.domain}
                      </div>
                    </div>
                    <ExternalLink className="h-3 w-3 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent)]" />
                  </a>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {bookmarkTopCategories.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onNavigateBookmarkCategory(cat)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <span>{cat}</span>
                  <span className="tabular-nums text-[11px] opacity-65">{count}</span>
                </button>
              ))}
            </div>
          </Card>
        );

      case 'pinned_apps':
        return (
          <Card className="p-4 h-full">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <AppWindow className="h-4 w-4 text-[var(--accent)]" />
                {title}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('software')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                管理全部 ({apps.length})
              </button>
            </div>
            {pinnedApps.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">
                尚未置顶软件，前往「软件管理」点击图钉即可固定在此。
              </p>
            ) : (
              <div
                className={`grid grid-cols-2 gap-2 ${
                  item.span === 'full' ? 'sm:grid-cols-4 lg:grid-cols-6' : 'sm:grid-cols-3'
                }`}
              >
                {pinnedApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => onLaunchApp(app)}
                    className="group flex items-center gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 text-left transition-all hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    <AppIcon
                      app={app}
                      size="md"
                      className="transition-transform group-hover:scale-105"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {app.name}
                        </span>
                        <Play className="h-3 w-3 shrink-0 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-hover:text-[var(--accent)]" />
                      </div>
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--text-muted)]">
                        {app.meta.category}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        );

      case 'pinned_files':
        return (
          <Card className="p-4 h-full">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <FolderOpen className="h-4 w-4 text-[var(--accent)]" />
                {title}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('files')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                浏览目录
              </button>
            </div>
            <div
              className={`grid grid-cols-1 gap-2 ${
                item.span === 'full' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
              }`}
            >
              {pinnedPaths.slice(0, 6).map((pin) => (
                <button
                  key={pin.id}
                  type="button"
                  onClick={() => onOpenPath(pin.path, false)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {pin.name}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {pin.category}
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-[var(--accent)]">打开</span>
                </button>
              ))}
            </div>
          </Card>
        );

      case 'recent_tasks':
        return (
          <Card className="p-4 flex flex-col h-full">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                打开任务看板 →
              </button>
            </div>

            <form onSubmit={handleQuickSubmit} className="mb-3 flex gap-2">
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="快速记一条新任务，回车立即保存..."
                className={INPUT_CLASS}
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={adding || !quickTitle.trim()}
              >
                <Plus className="h-3.5 w-3.5" />
                添加
              </Button>
            </form>

            {openTasks.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                当前没有待处理任务，节奏很稳。
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-default)]">
                {openTasks.map((task) => (
                  <li key={task.id} className="flex items-start gap-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => onToggleTask(task)}
                      aria-label={`切换任务状态：${task.title}`}
                      className="mt-0.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      {task.status === 'done' ? (
                        <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm leading-5 text-[var(--text-primary)] break-words">
                        {task.title}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-medium ${TASK_STATUS_META[task.status].pillClass}`}
                        >
                          {TASK_STATUS_META[task.status].label}
                        </span>
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-medium ${getTaskTypePillClass(
                            task.tag
                          )}`}
                        >
                          {task.tag}
                        </span>
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-medium ${TASK_PRIORITY_META[task.priority].pillClass}`}
                        >
                          {TASK_PRIORITY_META[task.priority].shortLabel}
                        </span>
                        {task.dueDate && (
                          <span className="tabular-nums text-[var(--text-muted)]">
                            预计 {task.dueDate}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );

      case 'active_projects':
        return (
          <Card className="p-4 h-full">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
                {title}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('progress')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                全部项目
              </button>
            </div>
            <div className="space-y-3.5">
              {projects.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3">
                  尚未添加项目，前往「项目进度」创建即可关联看板任务。
                </p>
              ) : (
                projects.slice(0, 5).map((proj) => {
                  const linked = tasks.filter((t) => t.projectId === proj.id);
                  const doneTaskCount = linked.filter((t) => t.status === 'done').length;
                  const doneMs = proj.milestones.filter((m) => m.done).length;
                  const pct = computeProjectPercent(proj, linked);
                  return (
                    <div key={proj.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {proj.name}
                        </span>
                        <span className="shrink-0 tabular-nums font-semibold text-[var(--text-secondary)]">
                          {pct}%
                        </span>
                      </div>
                      <ProgressBar
                        value={pct}
                        tone={
                          proj.status === 'at_risk'
                            ? 'warning'
                            : pct === 100 || proj.status === 'completed'
                              ? 'success'
                              : 'accent'
                        }
                      />
                      <div className="flex items-center gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                        <span>
                          里程碑 {doneMs}/{proj.milestones.length}
                        </span>
                        <span>·</span>
                        <span>
                          关联任务 {doneTaskCount}/{linked.length}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        );

      case 'custom_note':
        return (
          <Card className="p-4 flex flex-col gap-2.5 h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <StickyNote className="h-4 w-4 text-amber-500 shrink-0" />
                <input
                  value={noteTitleDraft}
                  onChange={(e) => setNoteTitleDraft(e.target.value)}
                  onBlur={handleSaveCustomNote}
                  aria-label="便签标题"
                  className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-[var(--text-primary)] outline-none border-b border-transparent focus:border-[var(--accent-border)]"
                />
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-[11px] text-[var(--text-muted)]">失焦自动保存</span>
                <button
                  type="button"
                  onClick={() => onNavigate('memos')}
                  className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
                >
                  全部备忘 →
                </button>
              </div>
            </div>
            <textarea
              value={noteContentDraft}
              onChange={(e) => setNoteContentDraft(e.target.value)}
              onBlur={handleSaveCustomNote}
              rows={5}
              placeholder="在这里随手记下本周主线、临时想法、灵感备忘或重点提醒..."
              className="w-full flex-1 resize-y rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-border)]"
            />
          </Card>
        );

      default:
        return null;
    }
  }

  const visibleWidgets = layout.widgets.filter((w) => w.visible);
  const showOnboardingCard =
    Boolean(onOpenSettings) &&
    onboardingCompleted !== false &&
    !onboardingDismissed &&
    (!aiStatus?.deepseekConfigured ||
      (tasks.length === 0 && (dailyDigest?.totalIssues ?? 0) === 0));

  return (
    <div className="space-y-5">
      {showOnboardingCard && onOpenSettings && (
        <Card className="p-4 border-[var(--accent-border)] bg-[var(--accent-soft)]/25 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  快速开始
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                按需完成以下配置或隐私授权，即可接入本机工具与数据。
              </p>
            </div>
            {onDismissOnboarding && (
              <Button variant="ghost" size="sm" onClick={() => void onDismissOnboarding()}>
                暂不需要
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onOpenSettings('privacy')}>
              本机数据授权
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenSettings('ai')}>
              AI 模型 ({aiStatus?.deepseekConfigured ? '已配置' : '去设置'})
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenSettings('agents')}>
              Agent 来源
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenSettings('digest')}>
              每日日报
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenSettings('paths')}>
              浏览器书签
            </Button>
          </div>
        </Card>
      )}
      {/* Top Hero Row: Daily Context + Weather */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {deckSubtitle || 'COMBO COMMAND DECK'}
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                {deckName}
              </h1>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {motto || '天下难事，必作于易；天下大事，必作于细。—— 老子'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant={editMode ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setEditMode((v) => !v)}
                title="拖动排序、切换模块显示/隐藏与全宽/半宽布局"
              >
                {editMode ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    完成编辑
                  </>
                ) : (
                  <>
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    编辑看板
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* 4 Compact Metrics */}
          <AppSeparator />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="group rounded-2xl bg-surface-secondary px-3.5 py-3 text-left transition-colors hover:bg-surface-hover cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs text-muted">任务完成率</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                  {taskCompletionRate}%
                </div>
                <div className="text-[11px] text-muted tabular-nums">
                  {doneTasks} / {activeTasks.length} 项
                </div>
              </div>
              <AppProgressCircle
                value={taskCompletionRate}
                tone="success"
                size="sm"
                ariaLabel="任务完成率"
                className="shrink-0"
              />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('progress')}
              className="group rounded-2xl bg-surface-secondary px-3.5 py-3 text-left transition-colors hover:bg-surface-hover cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs text-muted">项目平均进度</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                  {avgProjectProgress}%
                </div>
                <div className="text-[11px] text-muted tabular-nums">
                  {projects.length} 个活跃项目
                </div>
              </div>
              <AppProgressCircle
                value={avgProjectProgress}
                tone="accent"
                size="sm"
                ariaLabel="项目平均进度"
                className="shrink-0"
              />
            </button>
            <button
              type="button"
              onClick={() =>
                perms.skills || !onOpenSettings
                  ? onNavigate('skills')
                  : onOpenSettings('privacy')
              }
              className="rounded-2xl bg-surface-secondary px-3.5 py-3 text-left transition-colors hover:bg-surface-hover cursor-pointer"
            >
              <div className="text-xs text-muted">本地 AI Skills</div>
              {perms.skills ? (
                <>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {skills.length > 0 ? skills.length : (skillCount ?? 0)}
                  </div>
                  <div className="text-[11px] text-muted tabular-nums">
                    星标{' '}
                    {skills.length > 0
                      ? skills.filter((s) => s.meta.starred).length
                      : (starredSkillCount ?? 0)}{' '}
                    个
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-base font-semibold text-muted">未开启</div>
                  <div className="text-[11px] text-[var(--accent)]">点击按需授权</div>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                perms.apps || !onOpenSettings
                  ? onNavigate('software')
                  : onOpenSettings('privacy')
              }
              className="rounded-2xl bg-surface-secondary px-3.5 py-3 text-left transition-colors hover:bg-surface-hover cursor-pointer"
            >
              <div className="text-xs text-muted">已识别软件</div>
              {perms.apps ? (
                <>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {apps.length}
                  </div>
                  <div className="text-[11px] text-muted tabular-nums">
                    置顶 {apps.filter((a) => a.meta.pinned).length} 款
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-base font-semibold text-muted">未开启</div>
                  <div className="text-[11px] text-[var(--accent)]">点击按需授权</div>
                </>
              )}
            </button>
          </div>
          {socialAccounts.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('social_accounts')}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)]/70 px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <span>
                社媒矩阵：
                <strong className="text-[var(--text-primary)]">{socialAccounts.length}</strong>{' '}
                个账号
                {overdueSocialCount > 0 && (
                  <span className="ml-2 text-amber-600 dark:text-amber-300 font-medium">
                    · {overdueSocialCount} 个待更新
                  </span>
                )}
                {issueSocialCount > 0 && (
                  <span className="ml-2 text-[var(--danger)] font-medium">
                    · {issueSocialCount} 个限流/异常
                  </span>
                )}
              </span>
              <span className="font-medium text-[var(--accent)]">进入社媒运营中枢 →</span>
            </button>
          )}
        </Card>

        {/* Compact Weather Card */}
        <Card className="p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs font-medium text-[var(--text-muted)]">
                {weather ? `${weather.city.name} · 实时天气` : '天气加载中'}
              </div>
              {validWeather ? (
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tabular-nums tracking-tight">
                    {validWeather.current.temperature}°
                  </span>
                  <span className="text-sm text-[var(--text-secondary)]">
                    {weatherInfo?.label}
                  </span>
                  {validWeather.fromCache && <Badge tone="neutral">缓存</Badge>}
                </div>
              ) : (
                <div className="mt-2 text-sm text-[var(--text-muted)]">
                  {weather?.error || '正在拉取实时气象数据...'}
                </div>
              )}
            </div>
            {validWeather && (
              <WeatherIcon code={validWeather.current.weatherCode} className="h-8 w-8" />
            )}
          </div>

          {validWeather && (
            <div className="mt-4 space-y-3">
              <AppSurface variant="secondary" className="grid grid-cols-3 gap-2 rounded-xl px-3 py-2.5 text-xs">
                <div>
                  <div className="text-muted">体感</div>
                  <div className="mt-0.5 font-medium tabular-nums">
                    {validWeather.current.apparentTemperature}°C
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-muted">
                    <Droplets className="h-3 w-3" />
                    湿度
                  </div>
                  <div className="mt-0.5 font-medium tabular-nums">
                    {validWeather.current.humidity}%
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-muted">
                    <Wind className="h-3 w-3" />
                    风速
                  </div>
                  <div className="mt-0.5 font-medium tabular-nums">
                    {validWeather.current.windSpeed} km/h
                  </div>
                </div>
              </AppSurface>
              {clothingAdvice && (
                <div
                  className="truncate rounded-md bg-[var(--bg-canvas)] border border-[var(--border-default)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]"
                  title={clothingAdvice.headline}
                >
                  穿衣：{clothingAdvice.headline}
                </div>
              )}
              {validWeather.daily[0] && (
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="tabular-nums">
                    今日 {validWeather.daily[0].tempMin}° ~ {validWeather.daily[0].tempMax}°
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('weather')}
                    className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    7 日预报 →
                  </button>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Edit Mode Toolbar */}
      {editMode && (
        <Card className="p-3.5 border-[var(--accent-border)] bg-[var(--accent-soft)]/25 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
              <span className="font-semibold">看板编辑模式</span>
              <span className="text-[var(--text-muted)]">
                直接拖拽任意卡片调整顺序，或点下方标签增删模块、改标题、切换全宽/半宽（实时自动保存）
              </span>
              {savingLayout && <Badge tone="accent">保存中...</Badge>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="ghost" size="sm" onClick={handleResetLayout}>
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </Button>
              <Button variant="primary" size="sm" onClick={() => setEditMode(false)}>
                <Check className="h-3.5 w-3.5" />
                完成
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--accent-border)]/40">
            <span className="text-[11px] text-[var(--text-muted)] mr-1">模块开关：</span>
            {layout.widgets.map((w) => {
              const label = widgetTitle(w);
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => handleToggleWidgetVisible(w.id)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors cursor-pointer ${
                    w.visible
                      ? 'border-[var(--accent-border)] bg-[var(--bg-surface)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-muted)] line-through opacity-75 hover:opacity-100'
                  }`}
                >
                  {w.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  {label}
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Draggable & Editable Widgets Grid */}
      {visibleWidgets.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <p className="text-xs text-[var(--text-muted)]">
            当前已隐藏全部总览模块，点击「编辑看板」可随时重新勾选显示。
          </p>
          <Button variant="secondary" size="sm" onClick={() => setEditMode(true)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            打开看板编辑
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleWidgets.map((item, visibleIdx) => {
            const content = renderWidgetContent(item);
            if (!content) return null;
            const isDragging = draggingId === item.id;
            const isDropTarget = dragOverId === item.id && draggingId && draggingId !== item.id;

            return (
              <div
                key={item.id}
                draggable={editMode}
                onDragStart={(e) => {
                  if (!editMode) return;
                  setDraggingId(item.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', item.id);
                }}
                onDragOver={(e) => {
                  if (!editMode || !draggingId || draggingId === item.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverId !== item.id) setDragOverId(item.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === item.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  if (!editMode) return;
                  e.preventDefault();
                  handleDropOn(item.id);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                className={`flex flex-col transition-all ${
                  item.span === 'full' ? 'lg:col-span-2' : 'lg:col-span-1'
                } ${isDragging ? 'opacity-45 scale-[0.99]' : ''} ${
                  isDropTarget
                    ? 'rounded-xl ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
                    : ''
                }`}
              >
                {editMode && (
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--accent-border)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <GripVertical
                        className="h-4 w-4 text-[var(--accent)] shrink-0 cursor-grab active:cursor-grabbing"
                        aria-label="拖拽排序"
                      />
                      <input
                        defaultValue={widgetTitle(item)}
                        key={`${item.id}-${widgetTitle(item)}`}
                        aria-label={`编辑模块标题：${widgetTitle(item)}`}
                        onBlur={(e) => handleRenameWidget(item.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                        className="min-w-0 flex-1 max-w-[200px] rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-default)] focus:border-[var(--accent-border)] focus:bg-[var(--bg-canvas)] outline-none"
                        title="点击修改该模块标题，回车保存"
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={visibleIdx === 0}
                        onClick={() => handleMoveStep(item.id, -1)}
                        title="上移一位"
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={visibleIdx === visibleWidgets.length - 1}
                        onClick={() => handleMoveStep(item.id, 1)}
                        title="下移一位"
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleWidgetSpan(item.id)}
                        title={item.span === 'full' ? '切换为半宽（双列并排）' : '切换为全宽'}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        {item.span === 'full' ? (
                          <>
                            <Minimize2 className="h-3 w-3" />
                            半宽
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3 w-3" />
                            全宽
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleWidgetVisible(item.id)}
                        title="从总览看板隐藏此模块"
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex-1">{content}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
