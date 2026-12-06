import { useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type {
  WebsiteClarityWindowData,
  WebsiteConfig,
  WebsiteGscWindowData,
  WebsiteIntegrationsStatus,
  WebsiteSnapshot,
  WebsiteVercelHourlyPoint,
} from '../../shared/types';
import {
  AppTabs,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';
import { PathPickerInput } from '../components/PathPickerInput';

function formatCheckTime(iso?: string): string {
  if (!iso) return '尚未巡检';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${m}-${day} ${h}:${min}:${s}`;
}

function formatHourLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}

function formatHourRange(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const startH = String(d.getHours()).padStart(2, '0');
  const endD = new Date(d.getTime() + 60 * 60 * 1000);
  const endH = String(endD.getHours()).padStart(2, '0');
  return `${m}-${day} ${startH}:00~${endH}:00`;
}

function toLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function aggregateVercelDaily(
  points: WebsiteVercelHourlyPoint[],
  limitDays?: number
): Array<{ date: string; allow: number; deny: number; hours: number }> {
  const map = new Map<string, { date: string; allow: number; deny: number; hours: number }>();
  for (const pt of points) {
    const date = toLocalDateKey(pt.timestamp);
    const prev = map.get(date) ?? { date, allow: 0, deny: 0, hours: 0 };
    prev.allow += pt.allow;
    prev.deny += pt.deny;
    prev.hours += 1;
    map.set(date, prev);
  }
  const sorted = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  return limitDays ? sorted.slice(-limitDays) : sorted;
}

function shortPathLabel(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.pathname}${u.search}` || '/';
  } catch {
    return rawUrl;
  }
}

function RangeTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <AppTabs
      ariaLabel="切换统计时间范围"
      value={value}
      onChange={(next) => onChange(next as T)}
      items={options.map((opt) => ({
        id: opt.value,
        label: opt.label,
      }))}
    />
  );
}

const EMPTY_FORM = {
  name: '',
  url: 'https://',
  provider: 'Vercel',
  vercelCwd: '',
  checkPathsText: '/\n/sitemap.xml\n/robots.txt',
  clarityProjectId: '',
  clarityUrl: '',
  gscUrl: '',
  bingUrl: '',
  vercelUrl: '',
  note: '',
};

export function WebsitesModule({
  websites,
  snapshots,
  integrations,
  probingAll,
  onProbeAll,
  onProbeOne,
  onSyncClarity,
  onSyncBing,
  onSyncGsc,
  onOpenUrl,
  onCreate,
  onUpdate,
  onDelete,
  onNotify,
}: {
  websites: WebsiteConfig[];
  snapshots: Record<string, WebsiteSnapshot>;
  integrations: WebsiteIntegrationsStatus | null;
  probingAll: boolean;
  onProbeAll: () => Promise<void>;
  onProbeOne: (id: string) => Promise<void>;
  onSyncClarity: (id: string, numOfDays?: number) => Promise<void>;
  onSyncBing: (id: string) => Promise<void>;
  onSyncGsc: (id: string, numOfDays?: number) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onCreate: (item: Omit<WebsiteConfig, 'id'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<WebsiteConfig>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [probingId, setProbingId] = useState<string | null>(null);
  const [syncingClarityId, setSyncingClarityId] = useState<string | null>(null);
  const [syncingBingId, setSyncingBingId] = useState<string | null>(null);
  const [syncingGscId, setSyncingGscId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WebsiteConfig | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [hoveredHourly, setHoveredHourly] = useState<{ siteId: string; index: number } | null>(null);
  const [hoveredGscDay, setHoveredGscDay] = useState<{ siteId: string; index: number } | null>(null);
  const [vercelRangeBySite, setVercelRangeBySite] = useState<
    Record<string, '24h' | '7d' | 'all'>
  >({});
  const [clarityRangeBySite, setClarityRangeBySite] = useState<
    Record<string, '1' | '2' | '3' | 'archive'>
  >({});
  const [bingRangeBySite, setBingRangeBySite] = useState<Record<string, '7' | '28' | 'all'>>({});
  const [gscRangeBySite, setGscRangeBySite] = useState<
    Record<string, '7' | '28' | '90' | '480'>
  >({});

  const probedSites = websites.filter((w) => Boolean(snapshots[w.id]));
  const onlineCount = probedSites.filter((w) => snapshots[w.id]?.online).length;
  const healthyPathsTotal = probedSites.reduce(
    (acc, w) => acc + (snapshots[w.id]?.healthyPaths ?? 0),
    0
  );
  const totalPathsTotal = probedSites.reduce(
    (acc, w) => acc + (snapshots[w.id]?.totalPaths ?? 0),
    0
  );
  const vercelAllowTotal = probedSites.reduce(
    (acc, w) => acc + (snapshots[w.id]?.vercel?.allowTotal ?? 0),
    0
  );
  const vercelDenyTotal = probedSites.reduce(
    (acc, w) => acc + (snapshots[w.id]?.vercel?.denyTotal ?? 0),
    0
  );

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(site: WebsiteConfig) {
    setEditing(site);
    setForm({
      name: site.name,
      url: site.url,
      provider: site.provider,
      vercelCwd: site.vercelCwd || '',
      checkPathsText: (site.checkPaths || ['/']).join('\n'),
      clarityProjectId: site.clarityProjectId || '',
      clarityUrl: site.clarityUrl || '',
      gscUrl: site.gscUrl || '',
      bingUrl: site.bingUrl || '',
      vercelUrl: site.vercelUrl || '',
      note: site.note || '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.url.trim()) {
      setFormError('请填写网站名称与网址');
      return;
    }
    const checkPaths = form.checkPathsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    setSaving(true);
    setFormError('');
    try {
      const payload: Omit<WebsiteConfig, 'id'> = {
        name: form.name.trim(),
        url: form.url.trim(),
        provider: form.provider.trim() || 'Vercel',
        vercelCwd: form.vercelCwd.trim(),
        checkPaths: checkPaths.length > 0 ? checkPaths : ['/'],
        clarityProjectId: form.clarityProjectId.trim(),
        clarityUrl: form.clarityUrl.trim(),
        gscUrl: form.gscUrl.trim(),
        bingUrl: form.bingUrl.trim(),
        vercelUrl: form.vercelUrl.trim(),
        note: form.note.trim(),
      };
      if (editing) {
        await onUpdate(editing.id, payload);
      } else {
        await onCreate(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleProbeSingle(id: string) {
    setProbingId(id);
    try {
      await onProbeOne(id);
    } finally {
      setProbingId(null);
    }
  }

  async function handleSyncClaritySingle(id: string, explicitDays?: number) {
    setSyncingClarityId(id);
    try {
      const selected = clarityRangeBySite[id] ?? '3';
      const days =
        explicitDays ?? (selected === 'archive' ? 1 : Number(selected) || 3);
      await onSyncClarity(id, days);
    } finally {
      setSyncingClarityId(null);
    }
  }

  async function handleSyncBingSingle(id: string) {
    setSyncingBingId(id);
    try {
      await onSyncBing(id);
    } finally {
      setSyncingBingId(null);
    }
  }

  async function handleSyncGscSingle(id: string, explicitDays?: number) {
    setSyncingGscId(id);
    try {
      const selected = gscRangeBySite[id] ?? '28';
      const days = explicitDays ?? (Number(selected) || 28);
      await onSyncGsc(id, days);
    } finally {
      setSyncingGscId(null);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`已复制${label}`);
    } catch {
      onNotify('复制失败');
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="网站监控"
        description="纯按需手动刷新、零后台定时轮询；上次数据自动落盘缓存，按下“立即巡检”才实时探测线上页面、SSL 证书与 Vercel 24h 防火墙流量。"
        action={
          <>
            <Button
              variant="secondary"
              onClick={() => void onProbeAll()}
              disabled={probingAll || websites.length === 0}
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${probingAll ? 'animate-spin' : ''}`} />
              {probingAll ? '巡检中...' : '刷新全部站点'}
            </Button>
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4 shrink-0" />
              添加网站
            </Button>
          </>
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">纳管网站</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {probedSites.length > 0 ? `${onlineCount} / ${websites.length}` : websites.length}
            </span>
            <span
              className={`text-xs ${
                probedSites.length === 0
                  ? 'text-[var(--text-muted)]'
                  : onlineCount === websites.length
                    ? 'text-[var(--success)]'
                    : 'text-[var(--warning)]'
              }`}
            >
              {probedSites.length === 0 ? '待手动巡检' : '在线'}
            </span>
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">关键路径健康</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {totalPathsTotal > 0 ? `${healthyPathsTotal} / ${totalPathsTotal}` : '--'}
            </span>
            {totalPathsTotal > 0 && (
              <span
                className={`text-xs ${
                  healthyPathsTotal === totalPathsTotal
                    ? 'text-[var(--success)]'
                    : 'text-[var(--danger)]'
                }`}
              >
                {healthyPathsTotal === totalPathsTotal ? '全部 200' : '有异常'}
              </span>
            )}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Vercel 24h 流量</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {probedSites.some((w) => snapshots[w.id]?.vercel?.available)
                ? vercelAllowTotal
                : '--'}
            </span>
            {probedSites.some((w) => snapshots[w.id]?.vercel?.available) && (
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                放行 · {vercelDenyTotal} 拦截
              </span>
            )}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">资源占用策略</div>
          <div className="mt-1 text-sm font-medium text-[var(--text-primary)]">
            按按钮刷新 · 0 后台定时
          </div>
        </Card>
      </div>

      {websites.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-5 w-5" />}
          title="尚未接入监控网站"
          description="添加你的正式生产站点 URL 和重点页面路径，即可按需一键巡检在线状态、CDN 缓存、SSL 证书与 Vercel 流量。"
          action={
            <Button variant="primary" onClick={openCreate}>
              添加网站
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {websites.map((site) => {
            const snap = snapshots[site.id];
            const isProbing = probingAll || probingId === site.id;
            const isSyncingClarity = syncingClarityId === site.id;
            const isSyncingBing = syncingBingId === site.id;
            const isSyncingGsc = syncingGscId === site.id;
            const clarityUsed = integrations?.clarityDailyUsed ?? 0;
            const clarityLimit = integrations?.clarityDailyLimit ?? 10;
            const clarityConfigured = integrations?.clarityConfigured ?? false;
            const bingConfigured = integrations?.bingConfigured ?? false;
            const gscConfigured = integrations?.gscConfigured ?? false;

            const hourlySeries = snap?.vercel?.hourlySeries ?? [];
            const maxHourly = hourlySeries.reduce(
              (m, pt) => Math.max(m, pt.allow + pt.deny),
              1
            );

            return (
              <Card key={site.id} className="p-4 sm:p-5 space-y-4">
                {/* Site Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          !snap
                            ? 'bg-slate-400'
                            : snap.online
                              ? 'bg-emerald-500'
                              : 'bg-rose-500'
                        }`}
                        title={!snap ? '尚未巡检' : snap.online ? '在线' : '异常'}
                      />
                      <h2 className="text-base font-semibold text-[var(--text-primary)]">
                        {site.name}
                      </h2>
                      <Badge tone="accent">{site.provider}</Badge>
                      {snap && (
                        <Badge tone={snap.online ? 'success' : 'danger'}>
                          {snap.online ? `在线 · 均耗 ${snap.avgLatencyMs} ms` : '存在异常'}
                        </Badge>
                      )}
                      {snap?.ssl && (
                        <Badge
                          tone={
                            !snap.ssl.valid
                              ? 'danger'
                              : (snap.ssl.daysRemaining ?? 0) <= 14
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          <Lock className="h-3 w-3" />
                          {snap.ssl.valid && snap.ssl.daysRemaining !== undefined
                            ? `SSL 剩余 ${snap.ssl.daysRemaining} 天`
                            : snap.ssl.error || 'SSL 异常'}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                      <button
                        type="button"
                        onClick={() => onOpenUrl(site.url)}
                        className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        {site.url}
                        <ExternalLink className="h-3 w-3" />
                      </button>
                      <span>· 上次刷新：{formatCheckTime(snap?.checkedAt)}</span>
                    </div>

                    {site.note && (
                      <p className="text-xs text-[var(--text-muted)] pt-0.5">{site.note}</p>
                    )}
                  </div>

                  {/* Site Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleProbeSingle(site.id)}
                      disabled={isProbing}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isProbing ? 'animate-spin' : ''}`}
                      />
                      {isProbing ? '巡检中...' : '立即巡检'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleSyncClaritySingle(site.id)}
                      disabled={isSyncingClarity || (clarityConfigured && clarityUsed >= clarityLimit)}
                      title={
                        clarityConfigured
                          ? `点击手动同步最近 3 天 Clarity 数据（今日已用 ${clarityUsed}/${clarityLimit} 次）`
                          : '尚未配置 CLARITY_API_TOKEN，点击查看配置提示'
                      }
                    >
                      <Sparkles
                        className={`h-3.5 w-3.5 ${isSyncingClarity ? 'animate-spin' : ''}`}
                      />
                      {isSyncingClarity
                        ? '同步中...'
                        : `Clarity (${clarityUsed}/${clarityLimit})`}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleSyncBingSingle(site.id)}
                      disabled={isSyncingBing}
                      title={
                        bingConfigured
                          ? '点击手动同步 Bing 站长平台点击、曝光与收录数据'
                          : '尚未配置 BING_WEBMASTER_API_KEY'
                      }
                    >
                      <Search
                        className={`h-3.5 w-3.5 ${isSyncingBing ? 'animate-spin' : ''}`}
                      />
                      {isSyncingBing ? '同步中...' : '同步 Bing'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleSyncGscSingle(site.id)}
                      disabled={isSyncingGsc}
                      title={
                        gscConfigured
                          ? '点击手动同步 Google Search Console 近 28 天搜索表现'
                          : '尚未配置 GSC_CREDENTIALS_PATH'
                      }
                    >
                      <TrendingUp
                        className={`h-3.5 w-3.5 ${isSyncingGsc ? 'animate-spin' : ''}`}
                      />
                      {isSyncingGsc ? '同步中...' : '同步 GSC'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(site)}
                      title="编辑网站配置"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (window.confirm(`确定移除监控网站「${site.name}」吗？`)) {
                          void onDelete(site.id);
                        }
                      }}
                      title="移除网站"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                {/* Quick External Dashboard Links */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-default)]">
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">
                    官方后台直达：
                  </span>
                  {site.vercelUrl && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenUrl(site.vercelUrl!)}
                    >
                      Vercel 控制台
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  )}
                  {site.clarityUrl && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenUrl(site.clarityUrl!)}
                    >
                      Clarity 录屏与热力图
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  )}
                  {site.gscUrl && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenUrl(site.gscUrl!)}
                    >
                      Google Search Console
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  )}
                  {site.bingUrl && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenUrl(site.bingUrl!)}
                    >
                      Bing 站长平台
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  )}
                </div>

                {/* Empty First-Time Banner */}
                {!snap && (
                  <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-5 text-center space-y-2">
                    <p className="text-xs text-[var(--text-secondary)]">
                      为避免打开面板时消耗本机网络与 CPU，网站监控不会自动发起请求。
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      点击上方 <strong className="text-[var(--text-primary)]">「立即巡检」</strong>{' '}
                      即可拉取 {site.checkPaths.length} 个重点页面的实时状态、CDN 缓存命中、SSL
                      证书及 Vercel 24h 防火墙数据（并自动缓存在本地）。
                    </p>
                  </div>
                )}

                {/* Probed Details */}
                {snap && (
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                    {/* Left: Endpoint Health Matrix */}
                    <div className="xl:col-span-6 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                          <Activity className="h-3.5 w-3.5 text-[var(--accent)]" />
                          重点页面与 SEO 入口巡检 ({snap.healthyPaths}/{snap.totalPaths})
                        </h3>
                        {snap.ssl?.issuer && (
                          <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[200px]">
                            证书：{snap.ssl.issuer}
                          </span>
                        )}
                      </div>

                      <div className="rounded-lg border border-[var(--border-default)] divide-y divide-[var(--border-default)] overflow-hidden">
                        {snap.paths.map((p) => (
                          <div
                            key={p.path}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--bg-canvas)]/50 hover:bg-[var(--bg-subtle)]/60"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {p.ok ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenUrl(p.url)}
                                className="font-mono truncate text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                                title={p.url}
                              >
                                {p.path}
                              </button>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              {p.cacheStatus && (
                                <Badge
                                  tone={
                                    p.cacheStatus.toUpperCase() === 'HIT'
                                      ? 'success'
                                      : 'neutral'
                                  }
                                  className="text-[10px] px-1.5 py-0"
                                >
                                  CDN {p.cacheStatus}
                                </Badge>
                              )}
                              <span
                                className={`font-mono font-medium ${
                                  p.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                                }`}
                              >
                                {p.status > 0 ? p.status : 'ERR'}
                              </span>
                              <span className="w-14 text-right text-[var(--text-muted)]">
                                {p.latencyMs} ms
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Right: Vercel Traffic & Firewall (24h + Local Archive) */}
                    <div className="xl:col-span-6 space-y-2.5">
                      {(() => {
                        const vRange = vercelRangeBySite[site.id] ?? '24h';
                        const archivePts =
                          snap.vercel?.archivedHourly && snap.vercel.archivedHourly.length > 0
                            ? snap.vercel.archivedHourly
                            : hourlySeries;
                        const dailyBuckets = aggregateVercelDaily(
                          archivePts,
                          vRange === '7d' ? 7 : undefined
                        );
                        const dailyAllow = dailyBuckets.reduce((acc, d) => acc + d.allow, 0);
                        const dailyDeny = dailyBuckets.reduce((acc, d) => acc + d.deny, 0);
                        const showArchive = vRange !== '24h';

                        return (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                                <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
                                Vercel 边缘流量与防火墙
                              </h3>
                              <div className="flex flex-wrap items-center gap-2">
                                {snap.vercel?.available && (
                                  <RangeTabs
                                    value={vRange}
                                    onChange={(next) => {
                                      setVercelRangeBySite((prev) => ({
                                        ...prev,
                                        [site.id]: next,
                                      }));
                                      setHoveredHourly(null);
                                    }}
                                    options={[
                                      { value: '24h', label: '近 24h' },
                                      { value: '7d', label: '近 7 天' },
                                      { value: 'all', label: '累计已录' },
                                    ]}
                                  />
                                )}
                                {snap.vercel?.available && (
                                  <Badge tone={snap.vercel.firewallEnabled ? 'success' : 'warning'}>
                                    {snap.vercel.firewallEnabled ? '防火墙已启用' : '防火墙未启用'}
                                  </Badge>
                                )}
                              </div>
                            </div>

                            {!site.vercelCwd ? (
                              <div className="rounded-lg border border-dashed border-[var(--border-default)] p-4 text-xs text-[var(--text-muted)]">
                                未配置本地 Vercel 项目路径（编辑站点填入 `vercelCwd` 即可拉取 24h
                                边缘流量与限流规则状态）。
                              </div>
                            ) : !snap.vercel?.available ? (
                              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 text-xs text-[var(--warning)] flex items-start gap-2">
                                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                  <div className="font-medium">Vercel 流量暂未获取到</div>
                                  <p className="mt-0.5 text-[var(--text-muted)] break-all">
                                    {snap.vercel?.error || '请确认本机已登录 vercel CLI'}
                                  </p>
                                </div>
                              </div>
                            ) : (
                              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 p-3.5 space-y-3">
                                <div className="grid grid-cols-3 gap-2">
                                  <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-default)] px-2.5 py-2">
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      {showArchive ? '归档放行' : '放行请求'}
                                    </div>
                                    <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--success)]">
                                      {showArchive ? dailyAllow : snap.vercel.allowTotal}
                                    </div>
                                  </div>
                                  <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-default)] px-2.5 py-2">
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      {showArchive ? '归档拦截' : '边缘拦截'}
                                    </div>
                                    <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--warning)]">
                                      {showArchive ? dailyDeny : snap.vercel.denyTotal}
                                    </div>
                                  </div>
                                  <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-default)] px-2.5 py-2">
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      {showArchive ? '已录天数' : '攻击缓解'}
                                    </div>
                                    <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                      {showArchive
                                        ? `${dailyBuckets.length} 天`
                                        : snap.vercel.attacksMitigated}
                                    </div>
                                  </div>
                                </div>

                                {/* 24h Hourly Bar Chart */}
                                {!showArchive && hourlySeries.length > 0 && (() => {
                                  const activeIdx =
                                    hoveredHourly?.siteId === site.id &&
                                    hoveredHourly.index >= 0 &&
                                    hoveredHourly.index < hourlySeries.length
                                      ? hoveredHourly.index
                                      : null;
                                  const activePt =
                                    activeIdx !== null ? hourlySeries[activeIdx] : null;
                                  const firstLabel = formatHourLabel(hourlySeries[0].timestamp);
                                  const midLabel = formatHourLabel(
                                    hourlySeries[Math.floor(hourlySeries.length / 2)].timestamp
                                  );
                                  const lastLabel = formatHourLabel(
                                    hourlySeries[hourlySeries.length - 1].timestamp
                                  );

                                  return (
                                    <div className="space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                        {activePt ? (
                                          <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)] tabular-nums">
                                            <span>{formatHourRange(activePt.timestamp)}</span>
                                            <span className="text-[var(--accent)]">
                                              放行 {activePt.allow}
                                            </span>
                                            <span className="text-amber-600 dark:text-amber-400">
                                              拦截 {activePt.deny}
                                            </span>
                                            <span className="text-[var(--text-muted)]">
                                              合计 {activePt.allow + activePt.deny}
                                            </span>
                                          </span>
                                        ) : (
                                          <span>每小时请求趋势（悬停柱条查看明细）</span>
                                        )}
                                        <span className="inline-flex items-center gap-2">
                                          <span className="inline-flex items-center gap-1">
                                            <span className="h-2 w-2 rounded-xs bg-[var(--accent)]" />
                                            放行
                                          </span>
                                          <span className="inline-flex items-center gap-1">
                                            <span className="h-2 w-2 rounded-xs bg-amber-500" />
                                            拦截
                                          </span>
                                        </span>
                                      </div>

                                      <div
                                        className="relative"
                                        onMouseLeave={() =>
                                          setHoveredHourly((cur) =>
                                            cur?.siteId === site.id ? null : cur
                                          )
                                        }
                                      >
                                        {activePt && activeIdx !== null && (() => {
                                          const pctX =
                                            ((activeIdx + 0.5) / hourlySeries.length) * 100;
                                          const alignClass =
                                            pctX < 22
                                              ? 'translate-x-0'
                                              : pctX > 78
                                                ? '-translate-x-full'
                                                : '-translate-x-1/2';
                                          return (
                                            <div
                                              style={{ left: `${pctX}%` }}
                                              className={`pointer-events-none absolute -top-2 -translate-y-full z-20 ${alignClass} rounded-lg border border-slate-700/80 bg-slate-900/95 px-2.5 py-1.5 text-[11px] text-white shadow-lg whitespace-nowrap`}
                                            >
                                              <div className="font-semibold tabular-nums text-slate-100">
                                                {formatHourRange(activePt.timestamp)}
                                              </div>
                                              <div className="mt-0.5 flex items-center gap-2.5 tabular-nums text-[10px]">
                                                <span className="inline-flex items-center gap-1 text-sky-300">
                                                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                                                  放行 {activePt.allow}
                                                </span>
                                                <span className="inline-flex items-center gap-1 text-amber-300">
                                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                                  拦截 {activePt.deny}
                                                </span>
                                                <span className="text-slate-300">
                                                  共 {activePt.allow + activePt.deny}
                                                </span>
                                              </div>
                                            </div>
                                          );
                                        })()}

                                        <div className="flex items-end gap-0.5 h-20 pt-2 px-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-default)]">
                                          {hourlySeries.map((pt, idx) => {
                                            const total = pt.allow + pt.deny;
                                            const allowPct = Math.round(
                                              (pt.allow / maxHourly) * 100
                                            );
                                            const denyPct = Math.round((pt.deny / maxHourly) * 100);
                                            const isHovered = activeIdx === idx;
                                            return (
                                              <div
                                                key={pt.timestamp}
                                                onMouseEnter={() =>
                                                  setHoveredHourly({ siteId: site.id, index: idx })
                                                }
                                                onClick={() =>
                                                  setHoveredHourly((cur) =>
                                                    cur?.siteId === site.id && cur.index === idx
                                                      ? null
                                                      : { siteId: site.id, index: idx }
                                                  )
                                                }
                                                className={`flex-1 h-full flex flex-col justify-end items-stretch gap-px px-[1px] rounded-xs cursor-pointer transition-colors ${
                                                  isHovered ? 'bg-[var(--accent-soft)]/70' : ''
                                                }`}
                                              >
                                                {pt.deny > 0 && (
                                                  <div
                                                    className={`w-full rounded-t-[2px] ${
                                                      isHovered
                                                        ? 'bg-amber-500'
                                                        : 'bg-amber-500/85'
                                                    }`}
                                                    style={{ height: `${Math.max(4, denyPct)}%` }}
                                                  />
                                                )}
                                                <div
                                                  className={`w-full ${pt.deny === 0 ? 'rounded-t-[2px]' : ''} transition-colors ${
                                                    isHovered
                                                      ? 'bg-[var(--accent)]'
                                                      : total === 0
                                                        ? 'bg-[var(--border-default)]'
                                                        : 'bg-[var(--accent)]/80'
                                                  }`}
                                                  style={{
                                                    height:
                                                      total === 0
                                                        ? '2px'
                                                        : `${Math.max(pt.allow > 0 ? 5 : 0, allowPct)}%`,
                                                  }}
                                                />
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>

                                      <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] px-0.5 tabular-nums">
                                        <span>{firstLabel}</span>
                                        <span>{midLabel}</span>
                                        <span>{lastLabel}</span>
                                      </div>
                                    </div>
                                  );
                                })()}

                                {/* Daily Archive Bar Chart (7d / All recorded) */}
                                {showArchive && dailyBuckets.length > 0 && (() => {
                                  const maxDaily = dailyBuckets.reduce(
                                    (m, d) => Math.max(m, d.allow + d.deny),
                                    1
                                  );
                                  const activeIdx =
                                    hoveredHourly?.siteId === `${site.id}:daily` &&
                                    hoveredHourly.index >= 0 &&
                                    hoveredHourly.index < dailyBuckets.length
                                      ? hoveredHourly.index
                                      : null;
                                  const activeDay =
                                    activeIdx !== null ? dailyBuckets[activeIdx] : null;
                                  return (
                                    <div className="space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                        {activeDay ? (
                                          <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)] tabular-nums">
                                            <span>{activeDay.date}</span>
                                            <span className="text-[var(--accent)]">
                                              放行 {activeDay.allow}
                                            </span>
                                            <span className="text-amber-600 dark:text-amber-400">
                                              拦截 {activeDay.deny}
                                            </span>
                                            <span className="text-[var(--text-muted)]">
                                              (已录 {activeDay.hours}h)
                                            </span>
                                          </span>
                                        ) : (
                                          <span>
                                            本地按日归档趋势（每次点「立即巡检」自动去重累积）
                                          </span>
                                        )}
                                      </div>
                                      <div
                                        className="flex items-end gap-1.5 h-20 pt-2 px-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-default)]"
                                        onMouseLeave={() =>
                                          setHoveredHourly((cur) =>
                                            cur?.siteId === `${site.id}:daily` ? null : cur
                                          )
                                        }
                                      >
                                        {dailyBuckets.map((d, idx) => {
                                          const total = d.allow + d.deny;
                                          const allowPct = Math.round((d.allow / maxDaily) * 100);
                                          const denyPct = Math.round((d.deny / maxDaily) * 100);
                                          const isHovered = activeIdx === idx;
                                          return (
                                            <div
                                              key={d.date}
                                              onMouseEnter={() =>
                                                setHoveredHourly({
                                                  siteId: `${site.id}:daily`,
                                                  index: idx,
                                                })
                                              }
                                              title={`${d.date} · 放行 ${d.allow} / 拦截 ${d.deny}（已录 ${d.hours}h）`}
                                              className={`flex-1 h-full flex flex-col justify-end items-stretch gap-px rounded-xs px-[1px] cursor-pointer ${
                                                isHovered ? 'bg-[var(--accent-soft)]/70' : ''
                                              }`}
                                            >
                                              {d.deny > 0 && (
                                                <div
                                                  className="w-full rounded-t-[2px] bg-amber-500/85"
                                                  style={{ height: `${Math.max(5, denyPct)}%` }}
                                                />
                                              )}
                                              <div
                                                className={`w-full ${d.deny === 0 ? 'rounded-t-[2px]' : ''} bg-[var(--accent)]/80`}
                                                style={{
                                                  height:
                                                    total === 0
                                                      ? '2px'
                                                      : `${Math.max(d.allow > 0 ? 6 : 0, allowPct)}%`,
                                                }}
                                              />
                                            </div>
                                          );
                                        })}
                                      </div>
                                      <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] px-0.5 tabular-nums">
                                        <span>{dailyBuckets[0].date.slice(5)}</span>
                                        <span>
                                          {dailyBuckets[dailyBuckets.length - 1].date.slice(5)}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })()}

                                {/* Active & Triggered Rules */}
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  {snap.vercel.activeRules.map((rule) => (
                                    <Badge
                                      key={rule.id || rule.name}
                                      tone={rule.active ? 'accent' : 'neutral'}
                                    >
                                      规则：{rule.name}
                                    </Badge>
                                  ))}
                                  {snap.vercel.topRules.map((tr) => (
                                    <Badge key={tr.id || tr.name} tone="warning">
                                      {tr.name}: {tr.total} 次
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {/* Clarity Analytics Section (1d / 2d / 3d + Local Daily Archive) */}
                <div className="pt-3 border-t border-[var(--border-default)] space-y-2.5">
                  {(() => {
                    const cRange = clarityRangeBySite[site.id] ?? '3';
                    const clarityRoot = snap?.clarity;
                    const activeWindow: WebsiteClarityWindowData | undefined =
                      cRange === 'archive'
                        ? undefined
                        : clarityRoot?.byWindow?.[cRange] ??
                          (clarityRoot && String(clarityRoot.numOfDays) === cRange
                            ? clarityRoot
                            : undefined);
                    const archiveRows = clarityRoot?.dailyArchive ?? [];
                    const archiveSessionsTotal = archiveRows.reduce(
                      (acc, r) => acc + r.totalSessions,
                      0
                    );
                    const archiveUsersTotal = archiveRows.reduce(
                      (acc, r) => acc + r.distinctUsers,
                      0
                    );
                    const archiveDeadTotal = archiveRows.reduce(
                      (acc, r) => acc + r.deadClickSessions,
                      0
                    );

                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                              <BarChart3 className="h-3.5 w-3.5 text-[var(--accent)]" />
                              Microsoft Clarity 访客与体验摘要
                            </h3>
                            <RangeTabs
                              value={cRange}
                              onChange={(next) =>
                                setClarityRangeBySite((prev) => ({ ...prev, [site.id]: next }))
                              }
                              options={[
                                { value: '1', label: '近 1 天' },
                                { value: '2', label: '近 2 天' },
                                { value: '3', label: '近 3 天' },
                                {
                                  value: 'archive',
                                  label: `累计归档${archiveRows.length > 0 ? `(${archiveRows.length}天)` : ''}`,
                                },
                              ]}
                            />
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                            {cRange === 'archive' ? (
                              <span>
                                {archiveRows.length > 0
                                  ? `始于 ${archiveRows[0].date} · 本地每日记账`
                                  : '每次同步「近 1 天」自动记入本地账本'}
                              </span>
                            ) : activeWindow ? (
                              <span>
                                近 {activeWindow.numOfDays} 天 · 同步于{' '}
                                {formatCheckTime(activeWindow.fetchedAt)}
                              </span>
                            ) : (
                              <span>
                                {clarityConfigured
                                  ? `「近 ${cRange} 天」尚未拉取`
                                  : '可选免费扩展（每天限 10 次）'}
                              </span>
                            )}
                            {clarityConfigured && cRange !== 'archive' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isSyncingClarity || clarityUsed >= clarityLimit}
                                onClick={() =>
                                  void handleSyncClaritySingle(site.id, Number(cRange))
                                }
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${isSyncingClarity ? 'animate-spin' : ''}`}
                                />
                                拉取近{cRange}天
                              </Button>
                            )}
                          </div>
                        </div>

                        {cRange === 'archive' ? (
                          archiveRows.length > 0 ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    已归档天数
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {archiveRows.length} 天
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    累计会话数
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {archiveSessionsTotal}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    日活访客累计
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {archiveUsersTotal}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    累计死点击会话
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--warning)]">
                                    {archiveDeadTotal}
                                  </div>
                                </div>
                              </div>
                              {(() => {
                                const maxSess = archiveRows.reduce(
                                  (m, r) => Math.max(m, r.totalSessions),
                                  1
                                );
                                return (
                                  <div className="flex items-end gap-1.5 h-16 pt-2 px-2 rounded-md bg-[var(--bg-canvas)]/50 border border-[var(--border-default)]">
                                    {archiveRows.slice(-30).map((row) => (
                                      <div
                                        key={row.date}
                                        title={`${row.date} · 会话 ${row.totalSessions} / 独立访客 ${row.distinctUsers} / 死点击 ${row.deadClickSessions}`}
                                        className="flex-1 h-full flex flex-col justify-end"
                                      >
                                        <div
                                          className="w-full rounded-t-[2px] bg-[var(--accent)]/80 hover:bg-[var(--accent)]"
                                          style={{
                                            height:
                                              row.totalSessions === 0
                                                ? '2px'
                                                : `${Math.max(10, Math.round((row.totalSessions / maxSess) * 100))}%`,
                                          }}
                                        />
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                              <span>
                                Clarity 免费导出 API 上限为 3 天；点击「拉取近 1 天」时会自动按日期记入本地历史账本，逐步沉淀历史趋势与累计总访问。
                              </span>
                              {clarityConfigured && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={isSyncingClarity || clarityUsed >= clarityLimit}
                                  onClick={() => void handleSyncClaritySingle(site.id, 1)}
                                >
                                  立即记录今日 (近1天)
                                </Button>
                              )}
                            </div>
                          )
                        ) : activeWindow ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                <div className="text-[11px] text-[var(--text-muted)]">会话数</div>
                                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                  {activeWindow.totalSessions}
                                </div>
                              </div>
                              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                <div className="text-[11px] text-[var(--text-muted)]">独立访客</div>
                                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                  {activeWindow.distinctUsers}
                                </div>
                              </div>
                              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                <div className="text-[11px] text-[var(--text-muted)]">单次页数</div>
                                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                  {activeWindow.pagesPerSession}
                                </div>
                              </div>
                              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  死点击会话
                                </div>
                                <div
                                  className={`mt-0.5 text-base font-semibold tabular-nums ${
                                    activeWindow.deadClickSessions > 0
                                      ? 'text-[var(--warning)]'
                                      : 'text-[var(--success)]'
                                  }`}
                                >
                                  {activeWindow.deadClickSessions}
                                </div>
                              </div>
                              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                <div className="text-[11px] text-[var(--text-muted)]">愤怒点击</div>
                                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                  {activeWindow.rageClickSessions}
                                </div>
                              </div>
                              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-3 py-2">
                                <div className="text-[11px] text-[var(--text-muted)]">快速返回</div>
                                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                  {activeWindow.quickbackSessions}
                                </div>
                              </div>
                            </div>

                            {(activeWindow.topCountries.length > 0 ||
                              activeWindow.topDevices.length > 0) && (
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                {activeWindow.topCountries.map((c) => (
                                  <Badge key={c.name} tone="neutral">
                                    {c.name}: {c.sessions}
                                  </Badge>
                                ))}
                                {activeWindow.topDevices.map((d) => (
                                  <Badge key={d.name} tone="accent">
                                    {d.name}: {d.sessions}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : !clarityConfigured ? (
                          <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                            <span>
                              如需一键拉取 Clarity 访客与死点击指标，可在 Clarity 后台 Settings →
                              Data Export 生成免费 Token，并写入本机{' '}
                              <code className="font-mono text-[var(--text-secondary)]">
                                .env.local
                              </code>
                              （已纳入 `.gitignore`，绝不入库）：
                              <code className="ml-1 font-mono text-[var(--text-primary)]">
                                CLARITY_API_TOKEN=你的Token
                              </code>
                            </span>
                            {integrations?.envFilePath && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  void copyText(integrations.envFilePath, ' .env.local 路径')
                                }
                              >
                                <Copy className="h-3 w-3" />
                                复制文件路径
                              </Button>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                            <span>
                              「近 {cRange} 天」尚未拉取（切换后按需点一下才扣 1 次额度，避免误扣）。
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={isSyncingClarity || clarityUsed >= clarityLimit}
                              onClick={() => void handleSyncClaritySingle(site.id, Number(cRange))}
                            >
                              拉取 Clarity 近 {cRange} 天
                            </Button>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* Search Engine Analytics: Bing Webmaster + Google Search Console */}
                <div className="pt-3 border-t border-[var(--border-default)] grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {/* Bing Webmaster */}
                  <div className="space-y-2.5">
                    {(() => {
                      const bRange = bingRangeBySite[site.id] ?? '28';
                      const bing = snap?.bing;
                      const fullDaily = bing?.dailySeries ?? [];
                      const slicedDaily =
                        bRange === '7'
                          ? fullDaily.slice(-7)
                          : bRange === '28'
                            ? fullDaily.slice(-28)
                            : fullDaily;
                      const displayClicks =
                        fullDaily.length > 0
                          ? slicedDaily.reduce((acc, d) => acc + d.clicks, 0)
                          : bRange === 'all'
                            ? (bing?.allTimeClicks ?? bing?.totalClicks ?? 0)
                            : (bing?.totalClicks ?? 0);
                      const displayImpressions =
                        fullDaily.length > 0
                          ? slicedDaily.reduce((acc, d) => acc + d.impressions, 0)
                          : bRange === 'all'
                            ? (bing?.allTimeImpressions ?? bing?.totalImpressions ?? 0)
                            : (bing?.totalImpressions ?? 0);

                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                                <Search className="h-3.5 w-3.5 text-[var(--accent)]" />
                                Bing 站长平台
                              </h3>
                              {bing && (
                                <RangeTabs
                                  value={bRange}
                                  onChange={(next) =>
                                    setBingRangeBySite((prev) => ({ ...prev, [site.id]: next }))
                                  }
                                  options={[
                                    { value: '7', label: '近 7 天' },
                                    { value: '28', label: '近 28 天' },
                                    { value: 'all', label: '累计全部' },
                                  ]}
                                />
                              )}
                            </div>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {bing
                                ? `同步于 ${formatCheckTime(bing.fetchedAt)}`
                                : bingConfigured
                                  ? '已配置 Key，点击「同步 Bing」拉取'
                                  : '未配置 BING_WEBMASTER_API_KEY'}
                            </span>
                          </div>

                          {bing ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    {bRange === 'all' ? '累计点击' : `近${bRange}天点击`}
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {displayClicks}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    {bRange === 'all' ? '累计曝光' : `近${bRange}天曝光`}
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {displayImpressions}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    已收录页
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {bing.indexedPages ?? '--'}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    抓取错误
                                  </div>
                                  <div
                                    className={`mt-0.5 text-base font-semibold tabular-nums ${
                                      (bing.crawlErrors ?? 0) > 0
                                        ? 'text-[var(--warning)]'
                                        : 'text-[var(--success)]'
                                    }`}
                                  >
                                    {bing.crawlErrors ?? '--'}
                                  </div>
                                </div>
                              </div>

                              {slicedDaily.length > 0 && (() => {
                                const maxImp = slicedDaily.reduce(
                                  (m, d) => Math.max(m, d.impressions, d.clicks),
                                  1
                                );
                                return (
                                  <div className="space-y-1">
                                    <div className="flex items-end gap-0.5 h-12 pt-1 px-1.5 rounded-md bg-[var(--bg-canvas)]/50 border border-[var(--border-default)]">
                                      {slicedDaily.map((pt) => (
                                        <div
                                          key={pt.date}
                                          title={`${pt.date} · 曝光 ${pt.impressions} / 点击 ${pt.clicks}`}
                                          className="flex-1 h-full flex flex-col justify-end"
                                        >
                                          <div
                                            className="w-full rounded-t-[2px] bg-[var(--accent)]/75 hover:bg-[var(--accent)]"
                                            style={{
                                              height:
                                                pt.impressions === 0 && pt.clicks === 0
                                                  ? '2px'
                                                  : `${Math.max(10, Math.round((Math.max(pt.impressions, pt.clicks) / maxImp) * 100))}%`,
                                            }}
                                          />
                                        </div>
                                      ))}
                                    </div>
                                    <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
                                      <span>{slicedDaily[0].date.slice(5)}</span>
                                      <span>
                                        {slicedDaily[slicedDaily.length - 1].date.slice(5)}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })()}

                              {bing.topQueries.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  {bing.topQueries.slice(0, 6).map((q) => (
                                    <Badge key={q.query} tone="neutral">
                                      {q.query} · {q.clicks}点/{q.impressions}曝
                                    </Badge>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : !bingConfigured ? (
                            <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3 py-2.5 text-xs text-[var(--text-muted)]">
                              在 Bing Webmaster Settings → API Access 生成免费 Key，写入本机{' '}
                              <code className="font-mono text-[var(--text-secondary)]">
                                .env.local
                              </code>
                              ：
                              <code className="ml-1 font-mono text-[var(--text-primary)]">
                                BING_WEBMASTER_API_KEY=你的Key
                              </code>
                            </div>
                          ) : (
                            <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3 py-2.5 text-xs text-[var(--text-muted)]">
                              点击上方{' '}
                              <strong className="text-[var(--text-primary)]">「同步 Bing」</strong>{' '}
                              按需拉取点击、曝光与索引统计。
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* Google Search Console */}
                  <div className="space-y-2.5">
                    {(() => {
                      const gRange = gscRangeBySite[site.id] ?? '28';
                      const gscRoot = snap?.gsc;
                      const activeGsc: WebsiteGscWindowData | undefined =
                        gscRoot?.byWindow?.[gRange] ??
                        (gscRoot &&
                        ((gRange === '7' && gscRoot.numOfDays <= 7) ||
                          (gRange === '28' && gscRoot.numOfDays > 7 && gscRoot.numOfDays <= 28) ||
                          (gRange === '90' && gscRoot.numOfDays > 28 && gscRoot.numOfDays <= 90) ||
                          (gRange === '480' && gscRoot.numOfDays > 90))
                          ? gscRoot
                          : undefined);
                      const gscDaily = activeGsc?.dailySeries ?? [];
                      const gscMaxImp = gscDaily.reduce(
                        (m, d) => Math.max(m, d.impressions),
                        1
                      );
                      const activeDayIdx =
                        hoveredGscDay?.siteId === site.id &&
                        hoveredGscDay.index >= 0 &&
                        hoveredGscDay.index < gscDaily.length
                          ? hoveredGscDay.index
                          : null;
                      const activeDayPt =
                        activeDayIdx !== null ? gscDaily[activeDayIdx] : null;
                      const gRangeLabel =
                        gRange === '480' ? '全部累计(16月)' : `近 ${gRange} 天`;

                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                                <TrendingUp className="h-3.5 w-3.5 text-[var(--accent)]" />
                                Google Search Console
                              </h3>
                              <RangeTabs
                                value={gRange}
                                onChange={(next) => {
                                  setGscRangeBySite((prev) => ({ ...prev, [site.id]: next }));
                                  setHoveredGscDay(null);
                                }}
                                options={[
                                  { value: '7', label: '近 7 天' },
                                  { value: '28', label: '近 28 天' },
                                  { value: '90', label: '近 90 天' },
                                  { value: '480', label: '全部累计' },
                                ]}
                              />
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                              <span>
                                {activeGsc
                                  ? `同步于 ${formatCheckTime(activeGsc.fetchedAt)}`
                                  : gscConfigured
                                    ? `${gRangeLabel}尚未拉取`
                                    : '未配置 GSC_CREDENTIALS_PATH'}
                              </span>
                              {gscConfigured && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={isSyncingGsc}
                                  onClick={() =>
                                    void handleSyncGscSingle(site.id, Number(gRange))
                                  }
                                >
                                  <RefreshCw
                                    className={`h-3 w-3 ${isSyncingGsc ? 'animate-spin' : ''}`}
                                  />
                                  拉取
                                </Button>
                              )}
                            </div>
                          </div>

                          {activeGsc ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">总点击</div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {activeGsc.totalClicks}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">总曝光</div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {activeGsc.totalImpressions}
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    平均 CTR
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {activeGsc.avgCtrPct}%
                                  </div>
                                </div>
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-2.5 py-2">
                                  <div className="text-[11px] text-[var(--text-muted)]">
                                    平均排名
                                  </div>
                                  <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                                    {activeGsc.avgPosition > 0 ? activeGsc.avgPosition : '--'}
                                  </div>
                                </div>
                              </div>

                              {/* Daily Impressions & Clicks Chart */}
                              {gscDaily.length > 0 && (
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                                    {activeDayPt ? (
                                      <span className="font-medium text-[var(--text-primary)]">
                                        {activeDayPt.date} · 曝光 {activeDayPt.impressions} · 点击{' '}
                                        {activeDayPt.clicks}
                                        {activeDayPt.position
                                          ? ` · 均排 #${activeDayPt.position}`
                                          : ''}
                                      </span>
                                    ) : (
                                      <span>每日曝光趋势（悬停看明细，官方数据延迟 2–3 天）</span>
                                    )}
                                  </div>
                                  <div
                                    className="flex items-end gap-0.5 h-14 pt-1.5 px-1.5 rounded-md bg-[var(--bg-canvas)]/50 border border-[var(--border-default)]"
                                    onMouseLeave={() =>
                                      setHoveredGscDay((cur) =>
                                        cur?.siteId === site.id ? null : cur
                                      )
                                    }
                                  >
                                    {gscDaily.map((pt, idx) => {
                                      const impPct = Math.round(
                                        (pt.impressions / gscMaxImp) * 100
                                      );
                                      const isHov = activeDayIdx === idx;
                                      return (
                                        <div
                                          key={pt.date}
                                          onMouseEnter={() =>
                                            setHoveredGscDay({ siteId: site.id, index: idx })
                                          }
                                          className={`flex-1 h-full flex flex-col justify-end cursor-crosshair ${
                                            isHov ? 'bg-[var(--bg-subtle)]' : ''
                                          }`}
                                        >
                                          <div
                                            className={`w-full rounded-t-[2px] ${
                                              pt.clicks > 0
                                                ? 'bg-[var(--success)]'
                                                : isHov
                                                  ? 'bg-[var(--accent)]'
                                                  : 'bg-[var(--accent)]/75'
                                            }`}
                                            style={{
                                              height:
                                                pt.impressions === 0
                                                  ? '2px'
                                                  : `${Math.max(8, impPct)}%`,
                                            }}
                                          />
                                        </div>
                                      );
                                    })}
                                  </div>
                                  <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
                                    <span>{gscDaily[0].date.slice(5)}</span>
                                    <span>{gscDaily[gscDaily.length - 1].date.slice(5)}</span>
                                  </div>
                                </div>
                              )}

                              {activeGsc.topQueries.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  {activeGsc.topQueries.slice(0, 6).map((q) => (
                                    <Badge key={q.query} tone="accent">
                                      {q.query} · {q.clicks}点/{q.impressions}曝 · #{q.position}
                                    </Badge>
                                  ))}
                                </div>
                              )}

                              {activeGsc.topPages.length > 0 && (
                                <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/40 divide-y divide-[var(--border-default)] text-[11px]">
                                  {activeGsc.topPages.slice(0, 5).map((pg) => (
                                    <div
                                      key={pg.page}
                                      className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => onOpenUrl(pg.page)}
                                        className="font-mono truncate text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer text-left"
                                        title={pg.page}
                                      >
                                        {shortPathLabel(pg.page)}
                                      </button>
                                      <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                                        {pg.clicks} 点 / {pg.impressions} 曝
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : !gscConfigured ? (
                            <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3 py-2.5 text-xs text-[var(--text-muted)]">
                              将 Google Cloud 只读 Service Account JSON 授权给 Search Console，写入{' '}
                              <code className="font-mono text-[var(--text-secondary)]">
                                .env.local
                              </code>
                              ：
                              <code className="ml-1 font-mono text-[var(--text-primary)]">
                                GSC_CREDENTIALS_PATH=data/gsc-service-account.json
                              </code>
                            </div>
                          ) : (
                            <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)]/40 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                              <span>
                                {gRangeLabel}数据尚未拉取，点右侧按钮即可按需拉取（不消耗 Clarity 额度）。
                              </span>
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={isSyncingGsc}
                                onClick={() => void handleSyncGscSingle(site.id, Number(gRange))}
                              >
                                拉取 GSC {gRangeLabel}
                              </Button>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `编辑网站 · ${editing.name}` : '添加监控网站'}
        onClose={() => setModalOpen(false)}
        widthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {formError && (
            <div className="rounded-md bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>网站名称 *</label>
              <input
                className={INPUT_CLASS}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="例如：个人博客 / 产品官网"
                required
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>托管平台</label>
              <input
                className={INPUT_CLASS}
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                placeholder="Vercel / Cloudflare / 自建"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>站点根地址 *</label>
            <input
              className={`${INPUT_CLASS} font-mono`}
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder="https://example.com"
              required
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>重点巡检路径（每行一个，最多 16 个）</label>
            <textarea
              className={`${INPUT_CLASS} font-mono text-xs min-h-[88px]`}
              value={form.checkPathsText}
              onChange={(e) => setForm({ ...form, checkPathsText: e.target.value })}
              placeholder={'/\n/sitemap.xml\n/robots.txt'}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>本地 Vercel 项目目录（可选，用于拉取 24h 防火墙）</label>
            <PathPickerInput
              mode="folder"
              title="选择本地 Vercel 项目目录"
              value={form.vercelCwd}
              onChange={(val) => setForm({ ...form, vercelCwd: val })}
              placeholder="/Users/.../项目目录"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Vercel 控制台链接</label>
              <input
                className={INPUT_CLASS}
                value={form.vercelUrl}
                onChange={(e) => setForm({ ...form, vercelUrl: e.target.value })}
                placeholder="https://vercel.com/..."
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Clarity 面板链接</label>
              <input
                className={INPUT_CLASS}
                value={form.clarityUrl}
                onChange={(e) => setForm({ ...form, clarityUrl: e.target.value })}
                placeholder="https://clarity.microsoft.com/..."
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Google Search Console 链接</label>
              <input
                className={INPUT_CLASS}
                value={form.gscUrl}
                onChange={(e) => setForm({ ...form, gscUrl: e.target.value })}
                placeholder="https://search.google.com/search-console..."
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Bing 站长平台链接</label>
              <input
                className={INPUT_CLASS}
                value={form.bingUrl}
                onChange={(e) => setForm({ ...form, bingUrl: e.target.value })}
                placeholder="https://www.bing.com/webmasters"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>备注</label>
            <input
              className={INPUT_CLASS}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder="站点用途或运维注意事项（切勿填写 API Key）"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '保存中...' : editing ? '保存修改' : '确认添加'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
