import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Download,
  Flame,
  MousePointerClick,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { ModuleId, UsageStatsRange, UsageStatsReport } from '../../shared/types';
import { api } from '../lib/api';
import { flushTelemetryQueue } from '../lib/telemetry';
import { AppTabs, Badge, Button, Modal } from './ui';

const MODULE_LABELS_FALLBACK: Record<string, string> = {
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
  social_accounts: '社媒运营中枢',
  weather: '天气与环境',
};

function formatDuration(ms: number): string {
  if (!ms || ms < 1000) return '0 秒';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec} 秒`;
  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 60) return remSec > 0 ? `${totalMin} 分 ${remSec} 秒` : `${totalMin} 分钟`;
  const hrs = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hrs} 小时 ${remMin} 分` : `${hrs} 小时`;
}

function formatShortTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}-${day}`;
}

export function UsageStatsModal({
  open,
  onClose,
  onNavigateModule,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  onNavigateModule: (moduleId: ModuleId) => void;
  onNotify: (msg: string) => void;
}) {
  const [range, setRange] = useState<UsageStatsRange>('7d');
  const [rankBy, setRankBy] = useState<'views' | 'duration'>('views');
  const [report, setReport] = useState<UsageStatsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);

  const loadStats = useCallback(async (targetRange: UsageStatsRange) => {
    setLoading(true);
    try {
      await flushTelemetryQueue(false);
      const data = await api.getUsageStats(targetRange);
      setReport(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载本地使用统计失败');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (!open) return;
    void loadStats(range);
  }, [open, range, loadStats]);

  async function handleToggleEnabled() {
    if (!report || toggling) return;
    setToggling(true);
    try {
      const res = await api.setUsageTelemetryEnabled(!report.enabled);
      setReport((prev) => (prev ? { ...prev, enabled: res.enabled } : prev));
      onNotify(res.enabled ? '已恢复本地埋点记录' : '已暂停本地埋点记录');
    } finally {
      setToggling(false);
    }
  }

  async function handleReset() {
    if (!window.confirm('确认清空全部本地使用统计与埋点记录？此操作不可撤销。')) return;
    await api.resetUsageTelemetry();
    await loadStats(range);
    onNotify('已清空本地埋点数据');
  }

  function handleExportJson() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stillwater-usage-${report.range}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('已导出本地使用统计 JSON');
  }

  const sortedModules = report
    ? [...report.modules].sort((a, b) =>
        rankBy === 'duration' ? b.durationMs - a.durationMs || b.views - a.views : b.views - a.views || b.durationMs - a.durationMs
      )
    : [];

  const maxModuleMetric = Math.max(
    1,
    ...sortedModules.map((m) => (rankBy === 'duration' ? m.durationMs : m.views))
  );
  const topModule = sortedModules[0];
  const maxDailyActivity = Math.max(
    1,
    ...(report?.dailyTrend.map((d) => d.views + d.actions) ?? [1])
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="使用统计"
      widthClass="max-w-4xl"
      dialogClassName="h-[min(680px,84vh)]"
    >
      <div className="space-y-4">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AppTabs
            ariaLabel="切换使用统计时间范围"
            value={range}
            onChange={(v) => setRange(v as UsageStatsRange)}
            items={[
              { id: 'today', label: '今日' },
              { id: '7d', label: '近 7 天' },
              { id: '30d', label: '近 30 天' },
              { id: 'all', label: '全部' },
            ]}
          />

          <div className="flex flex-wrap items-center gap-1.5">
            {report && (
              <Badge tone={report.enabled ? 'success' : 'warning'}>
                {report.enabled ? '本机记录中' : '已暂停记录'}
              </Badge>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleToggleEnabled()}
              disabled={toggling || !report}
            >
              {report?.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {report?.enabled ? '暂停' : '恢复'}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void loadStats(range)} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button variant="ghost" size="sm" onClick={handleExportJson} disabled={!report}>
              <Download className="h-3.5 w-3.5" />
              导出
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void handleReset()} disabled={!report}>
              <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
              清空
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <BarChart3 className="h-3.5 w-3.5" />
              模块访问次数
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {report ? report.totals.views : '--'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              活跃 {report?.totals.activeDays ?? 0} 天 · 用过 {report?.totals.usedModuleCount ?? 0} 个模块
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Clock className="h-3.5 w-3.5" />
              前台停留时长
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {report ? formatDuration(report.totals.durationMs) : '--'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">切到后台自动暂停计时</div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <MousePointerClick className="h-3.5 w-3.5" />
              功能操作次数
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {report ? report.totals.actions : '--'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">搜索 / AI / 任务 / 打开等</div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Flame className="h-3.5 w-3.5 text-amber-500" />
              最常用模块
            </div>
            <div className="mt-1 truncate text-base font-semibold text-[var(--text-primary)]">
              {topModule ? topModule.label : '暂无数据'}
            </div>
            <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {topModule ? `${topModule.views} 次（占 ${topModule.sharePct}%）` : '多逛几个页面即自动统计'}
            </div>
          </div>
        </div>

        {/* Two-column body: Module Ranking + High-frequency Actions */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Module Ranking */}
          <div className="lg:col-span-7 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/40 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">模块使用排行</div>
              <AppTabs
                ariaLabel="切换模块排行排序依据"
                value={rankBy}
                onChange={(v) => setRankBy(v as 'views' | 'duration')}
                items={[
                  { id: 'views', label: '按次数' },
                  { id: 'duration', label: '按时长' },
                ]}
              />
            </div>

            {sortedModules.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                该时间段内暂无模块访问记录
              </div>
            ) : (
              <div className="space-y-2 max-h-[290px] overflow-y-auto pr-1">
                {sortedModules.map((mod, idx) => {
                  const val = rankBy === 'duration' ? mod.durationMs : mod.views;
                  const widthPct = Math.max(4, Math.round((val / maxModuleMetric) * 100));
                  return (
                    <button
                      key={mod.moduleId}
                      type="button"
                      onClick={() => {
                        onNavigateModule(mod.moduleId as ModuleId);
                        onClose();
                      }}
                      className="block w-full rounded-md px-2 py-1.5 text-left hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-4 text-[11px] tabular-nums text-[var(--text-muted)]">
                            {idx + 1}.
                          </span>
                          <span className="font-medium text-[var(--text-primary)] truncate">
                            {mod.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-2.5 shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                          <span className="font-medium text-[var(--text-primary)]">
                            {mod.views} 次
                          </span>
                          <span>{formatDuration(mod.durationMs)}</span>
                          <span className="hidden sm:inline">{formatShortTime(mod.lastUsedAt)}</span>
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-all"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Unused modules hint */}
            {report && report.unusedModuleIds.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-default)] space-y-1.5">
                <div className="text-[11px] text-[var(--text-muted)]">
                  该时段未使用模块（{report.unusedModuleIds.length} 个，可作为后续精简参考）：
                </div>
                <div className="flex flex-wrap gap-1">
                  {report.unusedModuleIds.map((id) => (
                    <span
                      key={id}
                      className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                    >
                      {MODULE_LABELS_FALLBACK[id] || id}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right column: Top Feature Actions + Daily Trend */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                <span>高频功能动作 Top</span>
                <span className="text-[11px] font-normal text-[var(--text-muted)]">不含隐私内容</span>
              </div>

              {!report || report.topActions.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                  暂无功能操作记录（如 ⌘K 搜索、任务编辑、AI 参谋、打开链接等）
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[190px] overflow-y-auto pr-1">
                  {report.topActions.map((act, idx) => (
                    <div
                      key={act.actionId}
                      className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs border border-[var(--border-default)]/70"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                          #{idx + 1}
                        </span>
                        <span className="truncate text-[var(--text-primary)]">{act.label}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-[var(--accent)]">
                        {act.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Daily Activity Bar Chart */}
            {report && report.dailyTrend.length > 0 && (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                    <Activity className="h-3.5 w-3.5 text-[var(--accent)]" />
                    近 {report.dailyTrend.length} 天每日活跃度
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">访问 + 操作次数</span>
                </div>
                <div className="flex h-20 items-end gap-1 pt-2">
                  {report.dailyTrend.map((pt) => {
                    const total = pt.views + pt.actions;
                    const hPct = total === 0 ? 4 : Math.max(12, Math.round((total / maxDailyActivity) * 100));
                    return (
                      <div
                        key={pt.date}
                        className="group relative flex-1 h-full flex items-end"
                        title={`${pt.date}：访问 ${pt.views} 次 · 操作 ${pt.actions} 次 · 停留 ${formatDuration(pt.durationMs)}`}
                      >
                        <div
                          className={`w-full rounded-t transition-colors ${
                            total > 0
                              ? 'bg-[var(--accent)]/80 group-hover:bg-[var(--accent)]'
                              : 'bg-[var(--bg-subtle)]'
                          }`}
                          style={{ height: `${hPct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[10px] tabular-nums text-[var(--text-muted)]">
                  <span>{report.dailyTrend[0]?.date.slice(5)}</span>
                  <span>{report.dailyTrend[report.dailyTrend.length - 1]?.date.slice(5)}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)] text-[11px] text-[var(--text-muted)]">
          <span>
            100% 仅保存在本机 <code className="text-[10px]">{report?.storagePath || 'data/usage-telemetry.json'}</code>，不上传任何云端，不记录搜索词或文本内容。
          </span>
          {report?.firstRecordedAt && (
            <span className="tabular-nums">
              始于 {report.firstRecordedAt.slice(0, 10)}
            </span>
          )}
        </div>
      </div>
    </Modal>
  );
}
