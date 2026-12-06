import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  FolderOpen,
  Lightbulb,
  Newspaper,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  AiIntegrationStatus,
  DailyDigestIssueDetail,
  DailyDigestSnapshot,
  DeepSeekModelId,
  TaskPriority,
} from '../../shared/types';
import { api } from '../lib/api';
import {
  AppFilterPills,
  AppSearchField,
  AppSelect,
  Badge,
  Button,
  Card,
  EmptyState,
  SectionHeader,
} from '../components/ui';
import { InlineMarkdown, MarkdownView } from '../components/MarkdownView';

function formatBriefTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(
    2,
    '0'
  )} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function DailyDigestModule({
  snapshot,
  loadingList,
  generatingDigest,
  aiStatus,
  onRefreshList,
  onGenerateToday,
  onOpenSettings,
  onGenerateAiBrief,
  onAddActionToTask,
  onOpenPath,
}: {
  snapshot: DailyDigestSnapshot | null;
  loadingList: boolean;
  generatingDigest?: boolean;
  aiStatus: AiIntegrationStatus | null;
  onRefreshList: () => Promise<void>;
  onGenerateToday?: () => Promise<void>;
  onOpenSettings?: () => void;
  onGenerateAiBrief: (issueId: string, model: DeepSeekModelId) => Promise<void>;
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
  const [detail, setDetail] = useState<DailyDigestIssueDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeSectionIdx, setActiveSectionIdx] = useState<number | 'all'>('all');
  const [model, setModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [addedTitles, setAddedTitles] = useState<Record<string, boolean>>({});

  const issues = snapshot?.issues ?? [];

  const filteredIssues = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return issues;
    return issues.filter(
      (item) =>
        item.date.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.preview.toLowerCase().includes(q) ||
        item.actionPreview.some((a) => a.toLowerCase().includes(q))
    );
  }, [issues, query]);

  // Auto-select latest issue on first load
  useEffect(() => {
    if (!selectedId && issues.length > 0) {
      setSelectedId(issues[0].id);
    }
  }, [issues, selectedId]);

  // Load issue detail when selectedId changes
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    setActiveSectionIdx('all');
    api
      .getDailyDigestDetail(selectedId)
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
  }, [selectedId]);

  async function handleRunAiBrief() {
    if (!detail || generatingAi) return;
    setGeneratingAi(true);
    try {
      await onGenerateAiBrief(detail.id, model);
      const updated = await api.getDailyDigestDetail(detail.id);
      setDetail(updated);
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleQuickTask(title: string, notes: string, priority: TaskPriority = 'p1') {
    await onAddActionToTask({ title, notes, priority, tag: '内容' });
    setAddedTitles((prev) => ({ ...prev, [title]: true }));
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="每日日报"
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              汇总订阅源与本机动态生成每日晨报，支持行动点转待办与 AI 速读。
            </span>
            {snapshot?.config && (
              <Badge tone="neutral">
                {snapshot.config.mode === 'external_dir'
                  ? '外部目录'
                  : snapshot.config.generatorEngine === 'local_cli_agent'
                    ? `${snapshot.config.cliAgentPreset} CLI`
                    : 'AI 模型'}
              </Badge>
            )}
          </span>
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSettings && (
              <Button variant="ghost" size="sm" onClick={onOpenSettings}>
                <SlidersHorizontal className="h-3.5 w-3.5" />
                日报设置
              </Button>
            )}
            {snapshot?.sourceDir && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenPath(snapshot.sourceDir.split(' | ')[0], false)}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                打开目录
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void onRefreshList()}
              disabled={loadingList}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            {onGenerateToday && snapshot?.config?.mode !== 'external_dir' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void onGenerateToday()}
                disabled={Boolean(generatingDigest)}
              >
                <Sparkles className={`h-3.5 w-3.5 ${generatingDigest ? 'animate-spin' : ''}`} />
                {generatingDigest ? '生成中...' : '生成今日日报'}
              </Button>
            )}
          </div>
        }
      />

      {!snapshot || !snapshot.sourceFound || issues.length === 0 ? (
        <EmptyState
          icon={<Newspaper className="h-5 w-5" />}
          title="暂无每日日报"
          description="点击「生成今日日报」立即生成，或在设置中配置订阅源与外部目录。"
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onGenerateToday && snapshot?.config?.mode !== 'external_dir' && (
                <Button
                  variant="primary"
                  onClick={() => void onGenerateToday()}
                  disabled={Boolean(generatingDigest)}
                >
                  <Sparkles className={`h-3.5 w-3.5 ${generatingDigest ? 'animate-spin' : ''}`} />
                  {generatingDigest ? '生成中...' : '生成今日日报'}
                </Button>
              )}
              {onOpenSettings && (
                <Button variant="secondary" onClick={onOpenSettings}>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  日报设置
                </Button>
              )}
              <Button variant="ghost" onClick={() => void onRefreshList()}>
                刷新
              </Button>
            </div>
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
                  历史归档
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  共 {issues.length} 期
                </span>
              </div>
              <AppSearchField
                ariaLabel="搜索日报日期、关键词或行动点"
                value={query}
                onChange={setQuery}
                placeholder="搜索日期、关键词或行动点..."
                className="w-full"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain max-h-[260px] lg:max-h-none divide-y divide-[var(--border-default)]">
              {filteredIssues.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--text-muted)]">
                  没有匹配的日报期数
                </div>
              ) : (
                filteredIssues.map((item) => {
                  const active = item.id === selectedId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)]'
                          : 'hover:bg-[var(--bg-subtle)]'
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
                          {item.weekday}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-[var(--text-secondary)]">
                        {item.preview}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                        <span>{item.sectionCount} 板块</span>
                        <span>·</span>
                        <span>{item.actionCount} 行动点</span>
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
                正在读取晨报正文...
              </Card>
            ) : !detail ? (
              <Card className="p-8 text-center text-xs text-[var(--text-muted)]">
                请从左侧选择一期日报开始阅读
              </Card>
            ) : (
              <>
                {/* Issue Header + AI 30s Brief Controls */}
                <Card className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="accent">{detail.date} {detail.weekday}</Badge>
                      <Badge tone="neutral">{detail.sectionCount} 大板块</Badge>
                      <Badge tone="neutral">{Math.round(detail.charCount / 1000)}k 字</Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <AppSelect
                        ariaLabel="选择 DeepSeek 模型"
                        size="xs"
                        value={model}
                        onChange={(v) => setModel(v as DeepSeekModelId)}
                        className="min-w-[172px]"
                        triggerClassName="text-xs"
                        options={[
                          { value: 'deepseek-chat', label: 'DeepSeek Chat（极速）' },
                          { value: 'deepseek-reasoner', label: 'DeepSeek Reasoner（深度）' },
                        ]}
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleRunAiBrief()}
                        disabled={generatingAi || !aiStatus?.deepseekConfigured}
                        title={
                          aiStatus?.deepseekConfigured
                            ? '按需调用 DeepSeek，结合你当前活跃项目提炼本期 30 秒速读'
                            : '请先在 .env.local 配置 DEEPSEEK_API_KEY'
                        }
                      >
                        <Sparkles className={`h-3.5 w-3.5 ${generatingAi ? 'animate-spin' : ''}`} />
                        {generatingAi
                          ? 'AI 提炼中...'
                          : detail.aiBrief
                            ? '重新 AI 速读'
                            : 'AI 30 秒速读'}
                      </Button>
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
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-base sm:text-lg font-semibold leading-snug text-[var(--text-primary)]">
                      {detail.title}
                    </h2>
                    {detail.positioning && (
                      <p className="text-xs text-[var(--text-muted)]">{detail.positioning}</p>
                    )}
                  </div>

                  {/* AI 30-Second Brief Panel */}
                  {detail.aiBrief && (
                    <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)]/35 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>
                            AI 30 秒速读 · <InlineMarkdown text={detail.aiBrief.headline} />
                          </span>
                        </div>
                        <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                          {detail.aiBrief.model} · {detail.aiBrief.usage.totalTokens} tokens（≈¥
                          {detail.aiBrief.usage.estimatedCostRmb.toFixed(4)}）·{' '}
                          {formatBriefTime(detail.aiBrief.generatedAt)}
                        </span>
                      </div>

                      {detail.aiBrief.keySignals.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                            核心硬信号
                          </div>
                          <ul className="space-y-1 text-xs text-[var(--text-primary)]">
                            {detail.aiBrief.keySignals.map((sig, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="text-[var(--accent)]">•</span>
                                <span>
                                  <InlineMarkdown text={sig} />
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {detail.aiBrief.relevanceToMyWork.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                            与你当前项目的直接关联
                          </div>
                          <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                            {detail.aiBrief.relevanceToMyWork.map((rel, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
                                <span>
                                  <InlineMarkdown text={rel} />
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {detail.aiBrief.recommendedActions.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                            建议落地动作
                          </div>
                          <div className="space-y-1.5">
                            {detail.aiBrief.recommendedActions.map((act, idx) => (
                              <div
                                key={idx}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium text-[var(--text-primary)]">
                                    <InlineMarkdown text={act.title} />
                                  </div>
                                  {act.detail && (
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      <InlineMarkdown text={act.detail} />
                                    </div>
                                  )}
                                </div>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={Boolean(addedTitles[act.title])}
                                  onClick={() =>
                                    void handleQuickTask(
                                      act.title,
                                      `来自 ${detail.date} 日报 AI 速读：${act.detail}`,
                                      act.priority
                                    )
                                  }
                                >
                                  <Plus className="h-3 w-3" />
                                  {addedTitles[act.title] ? '已加入' : '转入任务'}
                                </Button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </Card>

                {/* Actionable Follow-ups Extracted from Briefing */}
                {detail.actionItems.length > 0 && (
                  <Card className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                        <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
                        本期参谋行动点 ({detail.actionItems.length})
                      </h3>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        点击右侧可直接转入任务看板
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {detail.actionItems.map((act, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 p-3"
                        >
                          <div className="space-y-1">
                            {act.tag && <Badge tone="accent">{act.tag}</Badge>}
                            <div className="text-xs font-semibold text-[var(--text-primary)] leading-5">
                              {act.title}
                            </div>
                            {act.detail && (
                              <p className="text-[11px] leading-4 text-[var(--text-secondary)]">
                                {act.detail}
                              </p>
                            )}
                          </div>
                          <div className="flex justify-end">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={Boolean(addedTitles[act.title])}
                              onClick={() =>
                                void handleQuickTask(
                                  act.title,
                                  `来自 ${detail.date} 每日日报【${act.tag || '行动点'}】：${act.detail}`,
                                  act.tag.includes('今日') || act.tag.includes('止血') ? 'p0' : 'p1'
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

                {/* Section Navigation + Full Formatted Markdown Reader */}
                <Card className="p-4 sm:p-5 space-y-4">
                  {detail.sections.length > 0 && (
                    <div className="pb-3 border-b border-[var(--border-default)]">
                      <AppFilterPills
                        ariaLabel="切换日报章节"
                        value={String(activeSectionIdx)}
                        onChange={(v) => setActiveSectionIdx(v === 'all' ? 'all' : Number(v))}
                        items={[
                          { id: 'all', label: '完整全文' },
                          ...detail.sections.map((sec, idx) => ({
                            id: String(idx),
                            label: `${idx + 1}. ${sec.categoryName}`,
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
