import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Coins,
  Copy,
  ExternalLink,
  KeyRound,
  Layers,
  LayoutGrid,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  RelayCapabilityStatus,
  RelayMonitorPayload,
  RelayProtocol,
  RelayProviderConfig,
} from '../../shared/types';
import { RelayModelPlaza } from '../components/RelayModelPlaza';
import {
  AppSearchField,
  AppSelect,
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

type RelayTab = 'overview' | 'compare' | 'usage';

const PROTOCOL_LABEL: Record<RelayProtocol, string> = {
  deepseek: 'DeepSeek 官方',
  openrouter: 'OpenRouter',
  zhihe: '智核 AI 原生',
  starlink: 'StarLink API',
  sub2api: 'Sub2API 网关',
  byy: 'BYY H3 原生',
  juhaozhen: '聚好帧 H3',
  newapi: 'NewAPI / OneAPI',
  elevenlabs: 'ElevenLabs',
  generic_openai: 'OpenAI 兼容',
};

function formatRmb(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  if (val === 0) return '¥0';
  if (val < 0.01) return `¥${val.toFixed(4)}`;
  if (val < 1 && Math.abs(val * 100 - Math.round(val * 100)) > 1e-6) {
    return `¥${Number(val.toFixed(4))}`;
  }
  return `¥${val.toFixed(digits)}`;
}

function capTone(st: RelayCapabilityStatus): 'success' | 'warning' | 'neutral' {
  if (st === 'live') return 'success';
  if (st === 'needs_access_token' || st === 'manual') return 'warning';
  return 'neutral';
}

function capText(name: string, st: RelayCapabilityStatus): string {
  if (st === 'live') return `${name}✓`;
  if (st === 'needs_access_token') return `${name}(需令牌)`;
  if (st === 'manual') return `${name}(手动)`;
  return `${name}—`;
}

export function RelayMonitorModule({
  payload,
  loading,
  probingId,
  onDiscover,
  onProbeAll,
  onProbeOne,
  onCreateProvider,
  onUpdateProvider,
  onDeleteProvider,
  onAddKey,
  onSetPrimaryKey,
  onDeleteKey,
  onOpenUrl,
  onNotify,
}: {
  payload: RelayMonitorPayload | null;
  loading: boolean;
  probingId: string | null;
  onDiscover: () => Promise<void>;
  onProbeAll: () => Promise<void>;
  onProbeOne: (id: string) => Promise<void>;
  onCreateProvider: (input: {
    name: string;
    protocol: RelayProtocol;
    baseUrl: string;
    consoleUrl?: string;
    rmbPerUsdQuota?: number;
    lowBalanceThresholdRmb?: number;
    note?: string;
    apiKey?: string;
    accessToken?: string;
    userId?: string;
  }) => Promise<void>;
  onUpdateProvider: (
    id: string,
    patch: Partial<RelayProviderConfig> & {
      apiKey?: string;
      accessToken?: string;
      clearAccessToken?: boolean;
    }
  ) => Promise<void>;
  onDeleteProvider: (id: string) => Promise<void>;
  onAddKey: (
    providerId: string,
    input: { label: string; apiKey: string; makePrimary?: boolean }
  ) => Promise<void>;
  onSetPrimaryKey: (providerId: string, keyId: string) => Promise<void>;
  onDeleteKey: (providerId: string, keyId: string) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<RelayTab>('overview');
  const [providerQuery, setProviderQuery] = useState('');
  const [plazaProviderId, setPlazaProviderId] = useState<string>('all');
  const [expandedModelsId, setExpandedModelsId] = useState<string | null>(null);

  // Edit / Config Modal
  const [editingProvider, setEditingProvider] = useState<RelayProviderConfig | null>(null);
  const [editName, setEditName] = useState('');
  const [editProtocol, setEditProtocol] = useState<RelayProtocol>('newapi');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [editConsoleUrl, setEditConsoleUrl] = useState('');
  const [editRate, setEditRate] = useState('7.25');
  const [editThreshold, setEditThreshold] = useState('10');
  const [editAccessToken, setEditAccessToken] = useState('');
  const [editUserId, setEditUserId] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editManualModelsText, setEditManualModelsText] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeySecret, setNewKeySecret] = useState('');
  const [addingKey, setAddingKey] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProtocol, setNewProtocol] = useState<RelayProtocol>('newapi');
  const [newBaseUrl, setNewBaseUrl] = useState('');
  const [newConsoleUrl, setNewConsoleUrl] = useState('');
  const [newRate, setNewRate] = useState('7.25');
  const [newApiKey, setNewApiKey] = useState('');
  const [newAccessToken, setNewAccessToken] = useState('');
  const [newUserId, setNewUserId] = useState('');
  const [newNote, setNewNote] = useState('');
  const [creating, setCreating] = useState(false);

  const providers = payload?.providers ?? [];
  const editingProviderLive = useMemo(
    () => (editingProvider ? providers.find((p) => p.config.id === editingProvider.id)?.config ?? editingProvider : null),
    [editingProvider, providers]
  );

  const filteredProviders = useMemo(() => {
    const q = providerQuery.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter(({ config, snapshot }) => {
      const hay = [
        config.name,
        config.baseUrl,
        config.sourceDetail,
        config.note,
        ...(snapshot?.models ?? []).slice(0, 60),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [providers, providerQuery]);

  function openStationInPlaza(providerId: string) {
    setPlazaProviderId(providerId);
    setActiveTab('compare');
  }

  const usageProviders = useMemo(
    () =>
      providers
        .filter((p) => p.snapshot && (p.snapshot.usedRmb !== null || p.snapshot.usageSummary || p.snapshot.rawUsedDisplay))
        .sort((a, b) => (b.snapshot?.usedRmb ?? 0) - (a.snapshot?.usedRmb ?? 0)),
    [providers]
  );

  function openConfigModal(cfg: RelayProviderConfig) {
    setEditingProvider(cfg);
    setEditName(cfg.name);
    setEditProtocol(cfg.protocol);
    setEditBaseUrl(cfg.baseUrl);
    setEditConsoleUrl(cfg.consoleUrl);
    setEditRate(String(cfg.rmbPerUsdQuota || 7.25));
    setEditThreshold(String(cfg.lowBalanceThresholdRmb ?? 10));
    setEditAccessToken('');
    setNewKeyLabel('');
    setNewKeySecret('');
    setEditUserId(cfg.userId || '');
    setEditNote(cfg.note || '');
    setEditManualModelsText(
      (cfg.manualModels ?? [])
        .map((m) =>
          m.pricingType === 'per_call'
            ? `${m.modelId}, per_call, ${m.perCallRmb ?? 0}`
            : `${m.modelId}, token, ${m.inputRmbPerM ?? 0}, ${m.outputRmbPerM ?? 0}`
        )
        .join('\n')
    );
  }

  function parseManualModelsLines(raw: string): RelayProviderConfig['manualModels'] {
    const out: NonNullable<RelayProviderConfig['manualModels']> = [];
    for (const line of raw.split(/\r?\n/)) {
      const parts = line
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length < 3) continue;
      const [modelId, kind, p1, p2] = parts;
      if (kind === 'per_call' || kind === '按次') {
        const val = Number(p1);
        if (Number.isFinite(val) && val >= 0) {
          out.push({ modelId, pricingType: 'per_call', perCallRmb: val });
        }
      } else {
        const inp = Number(p1);
        const outp = Number(p2 ?? p1);
        if (Number.isFinite(inp) && inp >= 0) {
          out.push({
            modelId,
            pricingType: 'token',
            inputRmbPerM: inp,
            outputRmbPerM: Number.isFinite(outp) && outp >= 0 ? outp : inp,
          });
        }
      }
    }
    return out;
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProvider) return;
    setSavingConfig(true);
    try {
      await onUpdateProvider(editingProvider.id, {
        name: editName.trim() || editingProvider.name,
        protocol: editProtocol,
        baseUrl: editBaseUrl.trim() || editingProvider.baseUrl,
        consoleUrl: editConsoleUrl.trim(),
        rmbPerUsdQuota: Number(editRate) > 0 ? Number(editRate) : 7.25,
        lowBalanceThresholdRmb: Number(editThreshold) >= 0 ? Number(editThreshold) : 10,
        userId: editUserId.trim(),
        note: editNote.trim(),
        manualModels: parseManualModelsLines(editManualModelsText),
        ...(editAccessToken.trim() ? { accessToken: editAccessToken.trim() } : {}),
      });
      setEditingProvider(null);
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newBaseUrl.trim()) return;
    setCreating(true);
    try {
      await onCreateProvider({
        name: newName.trim(),
        protocol: newProtocol,
        baseUrl: newBaseUrl.trim(),
        consoleUrl: newConsoleUrl.trim() || newBaseUrl.trim(),
        rmbPerUsdQuota: Number(newRate) > 0 ? Number(newRate) : 7.25,
        apiKey: newApiKey.trim() || undefined,
        accessToken: newAccessToken.trim() || undefined,
        userId: newUserId.trim() || undefined,
        note: newNote.trim(),
      });
      setCreateOpen(false);
      setNewName('');
      setNewBaseUrl('');
      setNewConsoleUrl('');
      setNewApiKey('');
      setNewAccessToken('');
      setNewUserId('');
      setNewNote('');
    } finally {
      setCreating(false);
    }
  }

  async function copyModelId(modelId: string) {
    try {
      await navigator.clipboard.writeText(modelId);
      onNotify(`已复制模型 ID：${modelId}`);
    } catch {
      onNotify('复制失败');
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="中转站与模型监控"
        description="自动聚合 Skills 与「接口」目录中的各中转站及官方 API，按需发起免费只读探测，统一监控余额、可用模型、折合单价与用量分布。"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => void onDiscover()} disabled={loading}>
              重新发现站点
            </Button>
            <Button variant="secondary" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              添加中转站
            </Button>
            <Button
              variant="primary"
              onClick={() => void onProbeAll()}
              disabled={loading || probingId !== null}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${probingId === '__all__' ? 'animate-spin' : ''}`}
              />
              {probingId === '__all__' ? '正在免费探测...' : '探测全部站点'}
            </Button>
          </div>
        }
      />

      {/* Security & Zero-Cost Note (shown on Overview tab to maximize Model Plaza viewport) */}
      {activeTab === 'overview' && (
        <Card className="p-3.5 bg-[var(--bg-subtle)]/70 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <div className="flex items-start gap-2 max-w-3xl">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--success)] mt-0.5" />
            <span>
              <strong className="text-[var(--text-primary)]">零生成扣费 · 密钥零下发：</strong>
              探测仅请求 <code>/user/balance</code>、<code>/v1/models</code>、<code>/api/pricing</code>、
              <code>/api/usage/token</code> 等只读元数据接口；原始 Key 仅留本机后端与 <code>0600</code> 隔离文件，页面仅展示脱敏指纹。国产中转站可在单站「配置」里修改实付充值汇率（如 ¥1 = $1）以算清真实成本。
            </span>
          </div>
        </Card>
      )}

      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">已纳管中转站 / API</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums">
              {payload?.totals.providerCount ?? 0}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              已连通 {payload?.totals.healthyCount ?? 0} / 已探测 {payload?.totals.probedCount ?? 0}
            </span>
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <Coins className="h-3.5 w-3.5 text-[var(--accent)]" />
            可查余额汇总（折合 RMB）
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {formatRmb(payload?.totals.totalBalanceRmb ?? 0)}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <Layers className="h-3.5 w-3.5 text-emerald-500" />
            去重可用模型数
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {payload?.totals.uniqueModelCount ?? 0}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            低余额预警站点
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-xl font-semibold tabular-nums ${
                (payload?.totals.lowBalanceCount ?? 0) > 0
                  ? 'text-amber-600 dark:text-amber-300'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {payload?.totals.lowBalanceCount ?? 0}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">低于设定阈值</span>
          </div>
        </Card>
      </div>

      {/* View Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <AppTabs
          ariaLabel="切换 API 中转站监控视图"
          value={activeTab}
          onChange={(v) => setActiveTab(v as RelayTab)}
          items={[
            {
              id: 'overview',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5" />
                  站点与余额 ({providers.length})
                </span>
              ),
            },
            {
              id: 'compare',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <LayoutGrid className="h-3.5 w-3.5" />
                  模型广场与比价 ({payload?.totals.uniqueModelCount ?? 0})
                </span>
              ),
            },
            {
              id: 'usage',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5" />
                  用量明细 ({usageProviders.length})
                </span>
              ),
            },
          ]}
        />

        {activeTab === 'overview' && (
          <AppSearchField
            ariaLabel="搜索中转站点名、域名、Skill 来源或模型"
            value={providerQuery}
            onChange={setProviderQuery}
            placeholder="搜索站点名、域名、Skill 来源或模型..."
            className="w-full sm:w-72"
          />
        )}
      </div>

      {/* TAB 1: Providers Overview & Balances */}
      {activeTab === 'overview' &&
        (filteredProviders.length === 0 ? (
          <EmptyState
            icon={<Activity className="h-5 w-5" />}
            title="未匹配到中转站配置"
            description="点击「重新发现站点」扫描本地 Skills 与接口目录，或手动添加新中转站。"
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredProviders.map(({ config, snapshot }) => {
              const isProbing = probingId === config.id || probingId === '__all__';
              const isLowBalance =
                snapshot &&
                typeof snapshot.balanceRmb === 'number' &&
                snapshot.balanceRmb <= config.lowBalanceThresholdRmb;
              const isExpanded = expandedModelsId === config.id;
              const usageRatio =
                snapshot &&
                typeof snapshot.usedRmb === 'number' &&
                typeof snapshot.totalRmb === 'number' &&
                snapshot.totalRmb > 0
                  ? Math.min(100, Math.round((snapshot.usedRmb / snapshot.totalRmb) * 100))
                  : null;

              return (
                <Card key={config.id} className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                            {config.name}
                          </h3>
                          <Badge tone="neutral">{PROTOCOL_LABEL[config.protocol]}</Badge>
                          {snapshot && (
                            <Badge tone={snapshot.reachable ? 'success' : 'danger'}>
                              {snapshot.reachable ? `在线 ${snapshot.latencyMs}ms` : '探测异常'}
                            </Badge>
                          )}
                          {isLowBalance && <Badge tone="warning">余额偏低</Badge>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                          <span className="font-mono truncate max-w-[230px]">{config.baseUrl}</span>
                          <span>·</span>
                          <span>Key: <code className="font-mono">{config.keyFingerprint}</code></span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          来源：{config.sourceDetail} ·{' '}
                          {config.protocol === 'zhihe'
                            ? '人民币算力计价（1 算力 = ¥1）'
                            : config.protocol === 'byy'
                              ? '人民币积分计价（1 积分 = ¥0.01）'
                              : config.protocol === 'juhaozhen'
                                ? '人民币积分计价（1 积分 = ¥0.02）'
                                : config.baseUrl.includes('rb.coolhs.com')
                                  ? '卡密按次计价（¥0.20 / 次）'
                                  : config.protocol === 'deepseek' ||
                                      config.baseUrl.includes('stepfun.com') ||
                                      config.baseUrl.includes('xiaomimimo.com')
                                    ? '官方人民币计价'
                                    : `换算汇率 ¥${config.rmbPerUsdQuota}/$1`}
                          {config.hasAccessToken && (
                            <span className="ml-1.5 text-emerald-600 dark:text-emerald-300 font-medium">
                              · 已配访问令牌
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openConfigModal(config)}
                          title="配置汇率、访问令牌或手动模型价"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void onDeleteProvider(config.id)}
                          title="移除/隐藏此站点"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                        </Button>
                      </div>
                    </div>

                    {/* Balance & Models Snapshot Box */}
                    <div className="rounded-lg bg-[var(--bg-subtle)]/65 p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-[var(--text-muted)]">当前余额</div>
                          <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                            {snapshot ? snapshot.rawBalanceDisplay : '尚未探测（点击下方「立即探测」）'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-[var(--text-muted)]">支持模型 / 已标价</div>
                          <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                            {snapshot
                              ? `${snapshot.modelCount} 个 / ${snapshot.modelPrices.length} 个`
                              : '—'}
                          </div>
                        </div>
                      </div>

                      {usageRatio !== null && snapshot && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                            <span>已用 {formatRmb(snapshot.usedRmb)} ({snapshot.rawUsedDisplay})</span>
                            <span>总额 {formatRmb(snapshot.totalRmb)} ({usageRatio}%)</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-default)]">
                            <div
                              className="h-full rounded-full bg-[var(--accent)]"
                              style={{ width: `${usageRatio}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {snapshot && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Badge tone={capTone(snapshot.capabilities.balance)}>
                            {capText('余额', snapshot.capabilities.balance)}
                          </Badge>
                          <Badge tone={capTone(snapshot.capabilities.models)}>
                            {capText('模型', snapshot.capabilities.models)}
                          </Badge>
                          <Badge tone={capTone(snapshot.capabilities.pricing)}>
                            {capText('标价', snapshot.capabilities.pricing)}
                          </Badge>
                          <Badge tone={capTone(snapshot.capabilities.usage)}>
                            {capText('用量', snapshot.capabilities.usage)}
                          </Badge>
                        </div>
                      )}

                      {snapshot?.error && (
                        <div className="text-[11px] text-[var(--danger)]">{snapshot.error}</div>
                      )}

                      {config.balanceGuide && (
                        <div className="text-[11px] leading-relaxed text-[var(--text-muted)] border-t border-[var(--border-default)]/60 pt-1.5">
                          查账说明：{config.balanceGuide}
                        </div>
                      )}
                    </div>

                    {/* Multi-Key Strip when provider has multiple managed keys */}
                    {config.keys && config.keys.length > 1 && (
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <KeyRound className="h-3 w-3 text-[var(--accent)]" />
                            本站纳管多 Key ({config.keys.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => openConfigModal(config)}
                            className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            管理 / 新增
                          </button>
                        </div>
                        <div className="space-y-1">
                          {config.keys.map((k) => {
                            const ks = snapshot?.keySnapshots?.find((s) => s.keyId === k.id);
                            return (
                              <div
                                key={k.id}
                                className="flex flex-wrap items-center justify-between gap-1.5 rounded bg-[var(--bg-surface)] px-2 py-1 text-[11px] border border-[var(--border-default)]/60"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {k.isPrimary ? (
                                    <Badge tone="accent">主</Badge>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void onSetPrimaryKey(config.id, k.id)}
                                      title="设为主 Key"
                                      className="rounded border border-[var(--border-default)] px-1 py-0.25 text-[10px] text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                                    >
                                      设为主
                                    </button>
                                  )}
                                  <code className="font-mono text-[var(--text-primary)]">{k.fingerprint}</code>
                                  <span className="truncate max-w-[140px] text-[var(--text-muted)]">
                                    {k.label}
                                  </span>
                                </div>
                                <div className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                                  {ks ? (
                                    ks.error && !ks.reachable ? (
                                      <span className="text-[var(--danger)]">{ks.error}</span>
                                    ) : (
                                      <span>
                                        {typeof ks.balanceRmb === 'number'
                                          ? `余 ${formatRmb(ks.balanceRmb)}`
                                          : ks.rawBalanceDisplay && ks.rawBalanceDisplay !== '不限额令牌（跟随账户余额）' && !ks.rawBalanceDisplay.includes('需配置')
                                            ? ks.rawBalanceDisplay
                                            : ''}
                                        {typeof ks.usedRmb === 'number'
                                          ? `${typeof ks.balanceRmb === 'number' ? ' · ' : ''}已用 ${formatRmb(ks.usedRmb)}`
                                          : ''}
                                        {typeof ks.usageRequests === 'number'
                                          ? ` (${ks.usageRequests}次)`
                                          : ''}
                                        {typeof ks.balanceRmb !== 'number' &&
                                        typeof ks.usedRmb !== 'number' &&
                                        (!ks.rawBalanceDisplay || ks.rawBalanceDisplay.includes('需配置'))
                                          ? ks.reachable
                                            ? '已连通'
                                            : '待探测'
                                          : ''}
                                      </span>
                                    )
                                  ) : (
                                    <span className="text-[var(--text-muted)]">待探测</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Expandable Model Chips */}
                    {isExpanded && snapshot && snapshot.models.length > 0 && (
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 flex flex-wrap gap-1.5">
                        {snapshot.models.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => void copyModelId(m)}
                            title="点击复制模型 ID"
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            {m}
                            <Copy className="h-2.5 w-2.5 opacity-60" />
                          </button>
                        ))}
                      </div>
                    )}

                    {config.note && (
                      <p className="text-xs text-[var(--text-secondary)]">{config.note}</p>
                    )}
                  </div>

                  {/* Card Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isProbing}
                        onClick={() => void onProbeOne(config.id)}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isProbing ? 'animate-spin' : ''}`} />
                        {isProbing ? '探测中...' : '立即探测'}
                      </Button>
                      {snapshot && (snapshot.models.length > 0 || snapshot.modelPrices.length > 0) && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openStationInPlaza(config.id)}
                          >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            模型广场 ({Math.max(snapshot.models.length, snapshot.modelPrices.length)})
                          </Button>
                          {snapshot.models.length > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setExpandedModelsId(isExpanded ? null : config.id)}
                            >
                              {isExpanded ? '收起快览' : '快览'}
                            </Button>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {(snapshot?.detectedDocsUrl || config.docsUrl) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            onOpenUrl((snapshot?.detectedDocsUrl || config.docsUrl) as string)
                          }
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          文档
                        </Button>
                      )}
                      {config.consoleUrl && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onOpenUrl(config.consoleUrl)}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          控制台
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        ))}

      {/* TAB 2: DragonAPI-style Model Plaza & Cross-Site Comparison */}
      {activeTab === 'compare' && (
        <RelayModelPlaza
          providers={providers}
          selectedProviderId={plazaProviderId}
          onSelectProviderId={setPlazaProviderId}
          probingId={probingId}
          onProbeOne={onProbeOne}
          onOpenConfig={openConfigModal}
          onOpenUrl={onOpenUrl}
          onNotify={onNotify}
        />
      )}

      {/* TAB 3: Usage Breakdown */}
      {activeTab === 'usage' && (
        <div className="space-y-3">
          {usageProviders.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="暂无中转站用量记录"
              description="先点击「探测全部站点」拉取支持直查用量的站点（如 OpenRouter / ElevenLabs / 开启令牌统计的 NewAPI 站）；若需按日/按模型消费明细，请在对应站点「配置」中填入站内系统访问令牌（Access Token + User ID）。"
              action={
                <Button variant="primary" onClick={() => void onProbeAll()}>
                  立即探测全部站点
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {usageProviders.map(({ config, snapshot }) => (
                <Card key={config.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {config.name}
                        </h3>
                        <Badge tone="neutral">{PROTOCOL_LABEL[config.protocol]}</Badge>
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                        累计已用：{snapshot?.usedRmb !== null ? formatRmb(snapshot?.usedRmb) : snapshot?.rawUsedDisplay || '—'}
                        {snapshot?.balanceRmb !== null && (
                          <span className="ml-3">当前余额：{formatRmb(snapshot?.balanceRmb)}</span>
                        )}
                      </div>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => openConfigModal(config)}>
                      <Settings2 className="h-3.5 w-3.5" />
                      配置访问令牌
                    </Button>
                  </div>

                  {snapshot?.usageSummary ? (
                    <div
                      className={`grid grid-cols-1 gap-3 ${
                        snapshot.usageSummary.byDay.length > 0 ? 'lg:grid-cols-2' : ''
                      }`}
                    >
                      {/* By Model */}
                      <div className="rounded-lg bg-[var(--bg-subtle)]/55 p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                          <span>按模型消耗（{snapshot.usageSummary.periodLabel}）</span>
                          <span className="tabular-nums text-[var(--text-muted)]">
                            共 {snapshot.usageSummary.totalRequests} 次 ·{' '}
                            {formatRmb(snapshot.usageSummary.totalCostRmb)}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {snapshot.usageSummary.byModel.slice(0, 8).map((m) => (
                            <div
                              key={m.modelId}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-mono truncate text-[var(--text-secondary)]">
                                {m.modelId}
                              </span>
                              <span className="shrink-0 tabular-nums text-[var(--text-primary)]">
                                {m.requests} 次 · {formatRmb(m.costRmb)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* By Day */}
                      {snapshot.usageSummary.byDay.length > 0 && (
                        <div className="rounded-lg bg-[var(--bg-subtle)]/55 p-3 space-y-2">
                          <div className="text-xs font-medium text-[var(--text-primary)]">
                            按日消费趋势
                          </div>
                          <div className="space-y-1.5">
                            {snapshot.usageSummary.byDay.map((d) => (
                              <div
                                key={d.date}
                                className="flex items-center justify-between gap-2 text-xs tabular-nums"
                              >
                                <span className="text-[var(--text-muted)]">{d.date}</span>
                                <span className="text-[var(--text-secondary)]">
                                  {d.requests} 次 · {(d.promptTokens + d.completionTokens).toLocaleString('zh-CN')} tok
                                </span>
                                <span className="font-medium text-[var(--text-primary)]">
                                  {formatRmb(d.costRmb)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-muted)]">
                      当前展示站点级已用额度汇总。如需查看按日与按模型详细日志，可点击右侧「配置访问令牌」补充 NewAPI 系统访问令牌（Access Token）与 User ID。
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit / Configure Provider Modal */}
      <Modal
        open={Boolean(editingProvider)}
        title={`配置中转站：${editingProvider?.name || ''}`}
        onClose={() => setEditingProvider(null)}
        widthClass="max-w-xl"
      >
        <form onSubmit={handleSaveConfig} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>站点名称</label>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>协议适配器</label>
              <AppSelect
                ariaLabel="协议适配器"
                size="md"
                fullWidth
                value={editProtocol}
                onChange={(v) => setEditProtocol(v as RelayProtocol)}
                options={(Object.keys(PROTOCOL_LABEL) as RelayProtocol[]).map((p) => ({
                  value: p,
                  label: PROTOCOL_LABEL[p],
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>API Base URL</label>
              <input
                value={editBaseUrl}
                onChange={(e) => setEditBaseUrl(e.target.value)}
                className={`${INPUT_CLASS} font-mono text-xs`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>控制台链接</label>
              <input
                value={editConsoleUrl}
                onChange={(e) => setEditConsoleUrl(e.target.value)}
                className={`${INPUT_CLASS} font-mono text-xs`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>实付充值汇率（RMB / $1 额度）</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={editRate}
                onChange={(e) => setEditRate(e.target.value)}
                className={INPUT_CLASS}
                placeholder="如：7.25 / 2.0 / 1.0"
              />
              <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                国产中转站若按 ¥1=$1 或 ¥2=$1 卖额度，填真实折算系数即可精准比价。
              </p>
            </div>
            <div>
              <label className={LABEL_CLASS}>低余额预警阈值（RMB）</label>
              <input
                type="number"
                step="1"
                min="0"
                value={editThreshold}
                onChange={(e) => setEditThreshold(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 space-y-2.5">
            <div className="text-xs font-medium text-[var(--text-primary)]">
              本机隔离凭证（仅存于 0600 权限 <code>data/relay-secrets.json</code>，支持同站多 Key）
            </div>

            {/* Managed keys list */}
            {editingProviderLive?.keys && editingProviderLive.keys.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--text-muted)]">
                  当前纳管 API Keys ({editingProviderLive.keys.length})
                </div>
                {editingProviderLive.keys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {k.isPrimary ? (
                        <Badge tone="accent">
                          <Star className="mr-0.5 inline h-2.5 w-2.5" />
                          主 Key
                        </Badge>
                      ) : (
                        <Badge tone="neutral">子 Key</Badge>
                      )}
                      <code className="font-mono text-[var(--text-primary)]">{k.fingerprint}</code>
                      <span className="truncate text-[11px] text-[var(--text-muted)]">{k.label}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!k.isPrimary && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void onSetPrimaryKey(editingProviderLive.id, k.id)}
                        >
                          设为主
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void onDeleteKey(editingProviderLive.id, k.id)}
                        title="移除此 Key"
                      >
                        <Trash2 className="h-3 w-3 text-[var(--danger)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Add additional key inline */}
            {editingProviderLive && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto] items-end pt-1">
                <div>
                  <label className={LABEL_CLASS}>新增 Key 备注</label>
                  <input
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="如：主力 Key / 生产子 Key"
                    className={`${INPUT_CLASS} text-xs`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>新增 API Key</label>
                  <input
                    type="password"
                    value={newKeySecret}
                    onChange={(e) => setNewKeySecret(e.target.value)}
                    placeholder="sk-..."
                    className={`${INPUT_CLASS} font-mono text-xs`}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={addingKey || !newKeySecret.trim()}
                  onClick={async () => {
                    if (!editingProviderLive || !newKeySecret.trim()) return;
                    setAddingKey(true);
                    try {
                      await onAddKey(editingProviderLive.id, {
                        label: newKeyLabel.trim() || '手动添加 Key',
                        apiKey: newKeySecret.trim(),
                        makePrimary: !editingProviderLive.keys?.length,
                      });
                      setNewKeyLabel('');
                      setNewKeySecret('');
                    } finally {
                      setAddingKey(false);
                    }
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addingKey ? '添加中' : '添加 Key'}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 border-t border-[var(--border-default)]/70 pt-2.5">
              <div>
                <label className={LABEL_CLASS}>系统访问令牌 Access Token（查余额/明细）</label>
                <input
                  type="password"
                  value={editAccessToken}
                  onChange={(e) => setEditAccessToken(e.target.value)}
                  placeholder={editingProviderLive?.hasAccessToken ? '已配置（留空保持）' : 'NewAPI 个人设置生成'}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>New-Api-User ID（可选）</label>
                <input
                  value={editUserId}
                  onChange={(e) => setEditUserId(e.target.value)}
                  placeholder="如：1024"
                  className={`${INPUT_CLASS} font-mono text-xs`}
                />
              </div>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>
              手动补充模型价格（每行一条：<code>模型名, token, 输入RMB/1M, 输出RMB/1M</code> 或{' '}
              <code>模型名, per_call, 元/次</code>）
            </label>
            <textarea
              rows={3}
              value={editManualModelsText}
              onChange={(e) => setEditManualModelsText(e.target.value)}
              placeholder="gpt-image-2.5, per_call, 0.01&#10;claude-sonnet-4, token, 18, 90"
              className={`${INPUT_CLASS} font-mono text-xs`}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>备注</label>
            <input
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              className={INPUT_CLASS}
              placeholder="如：主力生图站 / 仅用于语音合成"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditingProvider(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingConfig}>
              {savingConfig ? '保存中...' : '保存配置'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Custom Relay Modal */}
      <Modal
        open={createOpen}
        title="添加自定义中转站 / API"
        onClose={() => setCreateOpen(false)}
        widthClass="max-w-xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>站点名称 *</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className={INPUT_CLASS}
                placeholder="如：XX 中转站"
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>协议类型</label>
              <AppSelect
                ariaLabel="协议类型"
                size="md"
                fullWidth
                value={newProtocol}
                onChange={(v) => setNewProtocol(v as RelayProtocol)}
                options={(Object.keys(PROTOCOL_LABEL) as RelayProtocol[]).map((p) => ({
                  value: p,
                  label: PROTOCOL_LABEL[p],
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>API Base URL *</label>
              <input
                required
                type="url"
                value={newBaseUrl}
                onChange={(e) => setNewBaseUrl(e.target.value)}
                className={`${INPUT_CLASS} font-mono text-xs`}
                placeholder="https://api.example.com"
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>实付充值汇率（RMB / $1）</label>
              <input
                type="number"
                step="0.01"
                value={newRate}
                onChange={(e) => setNewRate(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>API Key（仅存本机 0600 隔离文件）</label>
            <input
              type="password"
              value={newApiKey}
              onChange={(e) => setNewApiKey(e.target.value)}
              className={`${INPUT_CLASS} font-mono text-xs`}
              placeholder="sk-..."
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>系统访问令牌（可选）</label>
              <input
                type="password"
                value={newAccessToken}
                onChange={(e) => setNewAccessToken(e.target.value)}
                className={`${INPUT_CLASS} font-mono text-xs`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>User ID（可选）</label>
              <input
                value={newUserId}
                onChange={(e) => setNewUserId(e.target.value)}
                className={`${INPUT_CLASS} font-mono text-xs`}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>控制台网址 & 备注</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={newConsoleUrl}
                onChange={(e) => setNewConsoleUrl(e.target.value)}
                placeholder="控制台 URL（可选）"
                className={INPUT_CLASS}
              />
              <input
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="用途备注"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={creating}>
              {creating ? '添加中...' : '添加站点'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
