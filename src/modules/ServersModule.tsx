import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  HardDrive,
  Layers,
  MemoryStick,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { DiscoveredSshHost, ServerConfig, ServerMetrics, ServerServiceTag } from '../../shared/types';
import { api } from '../lib/api';
import { daysUntil } from '../lib/format';
import {
  AppSwitch,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  ProgressBar,
  SectionHeader,
} from '../components/ui';
import { PathPickerInput } from '../components/PathPickerInput';

function formatUptime(seconds: number): string {
  if (seconds <= 0) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`;
  return `${mins} 分钟`;
}

function usageTone(pct: number): 'accent' | 'warning' | 'danger' {
  if (pct >= 90) return 'danger';
  if (pct >= 78) return 'warning';
  return 'accent';
}

const EMPTY_FORM: Omit<ServerConfig, 'id'> = {
  name: '',
  provider: '阿里云',
  region: '',
  host: '',
  port: 22,
  user: 'root',
  identityFile: '',
  consoleUrl: '',
  specs: '',
  expiryDate: '',
  note: '',
  services: [],
};

export function ServersModule({
  servers,
  metrics,
  loadingAll,
  onRefreshAll,
  onRefreshOne,
  onOpenTerminal,
  onOpenUrl,
  onCreate,
  onUpdate,
  onDelete,
  onNotify,
}: {
  servers: ServerConfig[];
  metrics: Record<string, ServerMetrics>;
  loadingAll: boolean;
  onRefreshAll: (force?: boolean) => Promise<void>;
  onRefreshOne: (id: string) => Promise<void>;
  onOpenTerminal: (server: ServerConfig) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onCreate: (item: Omit<ServerConfig, 'id'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<ServerConfig>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServerConfig | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [sshModalOpen, setSshModalOpen] = useState(false);
  const [sshLoading, setSshLoading] = useState(false);
  const [sshHosts, setSshHosts] = useState<DiscoveredSshHost[]>([]);

  async function openSshDiscoverModal() {
    setSshModalOpen(true);
    setSshLoading(true);
    try {
      const res = await api.discoverSshServers();
      setSshHosts(res.hosts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '读取 ~/.ssh/config 失败');
      setSshHosts([]);
    } finally {
      setSshLoading(false);
    }
  }

  // Auto refresh every 30s only when explicitly toggled on while viewing this module
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void onRefreshAll(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, onRefreshAll]);

  const onlineCount = servers.filter((s) => metrics[s.id]?.online).length;
  const unhealthyContainers = servers.reduce((acc, s) => {
    const c = metrics[s.id]?.containers ?? [];
    return acc + c.filter((x) => !x.healthy).length;
  }, 0);
  const publicPortsTotal = servers.reduce((acc, s) => {
    const p = metrics[s.id]?.ports ?? [];
    return acc + p.filter((x) => x.scope === 'public').length;
  }, 0);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(srv: ServerConfig) {
    setEditing(srv);
    setForm({
      name: srv.name,
      provider: srv.provider,
      region: srv.region,
      host: srv.host,
      port: srv.port,
      user: srv.user,
      identityFile: srv.identityFile,
      consoleUrl: srv.consoleUrl,
      specs: srv.specs,
      expiryDate: srv.expiryDate,
      note: srv.note,
      services: (srv.services ?? []).map((s) => ({ ...s })),
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!form.name.trim() || !form.host.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await onUpdate(editing.id, form);
      } else {
        await onCreate(form);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function copyHost(host: string) {
    try {
      await navigator.clipboard.writeText(host);
      onNotify(`已复制主机 IP：${host}`);
    } catch {
      onNotify('复制失败');
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="云主机监控"
        description="通过本机 SSH 私钥直连只读巡检云主机 CPU、内存、磁盘、开放端口、进程与 Docker 容器状态，支持一键拉起本地终端。"
        action={
          <>
            <div className="inline-flex items-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 shadow-2xs">
              <AppSwitch
                checked={autoRefresh}
                onChange={setAutoRefresh}
                label={
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <Activity className={`h-3.5 w-3.5 shrink-0 ${autoRefresh ? 'animate-pulse text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
                    {autoRefresh ? '自动巡检中 (30s)' : '自动巡检'}
                  </span>
                }
              />
            </div>
            <Button
              variant="secondary"
              onClick={() => void onRefreshAll(true)}
              disabled={loadingAll}
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loadingAll ? 'animate-spin' : ''}`} />
              全量巡检
            </Button>
            <Button variant="secondary" onClick={() => void openSshDiscoverModal()}>
              <Search className="h-3.5 w-3.5 shrink-0" />
              从 SSH 发现
            </Button>
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4 shrink-0" />
              添加主机
            </Button>
          </>
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">纳管主机</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {onlineCount} / {servers.length}
            </span>
            <span className="text-xs text-[var(--success)]">在线</span>
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">公网监听端口</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {publicPortsTotal}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">容器告警</div>
          <div
            className={`mt-1 text-xl font-semibold tabular-nums ${
              unhealthyContainers > 0 ? 'text-[var(--danger)]' : 'text-[var(--success)]'
            }`}
          >
            {unhealthyContainers > 0 ? `${unhealthyContainers} 个异常` : '全部正常'}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">认证方式</div>
          <div className="mt-1 text-sm font-medium text-[var(--text-primary)]">
            本机 SSH 密钥（只读探测）
          </div>
        </Card>
      </div>

      {servers.length === 0 ? (
        <EmptyState
          icon={<Server className="h-5 w-5" />}
          title="尚未接入云服务器"
          description="添加你的京东云、阿里云或其他 Linux 服务器 SSH 配置（仅存私钥路径，不存明文密码），即可实时监控运行状态。"
          action={
            <Button variant="primary" onClick={openCreate}>
              添加主机
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {servers.map((srv) => {
            const m = metrics[srv.id];
            const isProbing = loadingAll || refreshingId === srv.id;
            const leftDays = daysUntil(srv.expiryDate);
            const publicPorts = (m?.ports ?? []).filter((p) => p.scope === 'public');
            const localPorts = (m?.ports ?? []).filter((p) => p.scope === 'local');
            const livePortSet = new Set((m?.ports ?? []).map((p) => p.port));
            const serviceByPort = new Map<number, ServerServiceTag>();
            for (const svc of srv.services ?? []) {
              if (svc.port && !serviceByPort.has(svc.port)) {
                serviceByPort.set(svc.port, svc);
              }
            }

            return (
              <Card key={srv.id} className="p-4 sm:p-5 flex flex-col gap-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          !m
                            ? 'bg-slate-400 animate-pulse'
                            : m.online
                              ? 'bg-emerald-500'
                              : 'bg-rose-500'
                        }`}
                        title={!m ? '巡检中' : m.online ? '在线' : '离线'}
                      />
                      <h2 className="text-base font-semibold text-[var(--text-primary)]">
                        {srv.name}
                      </h2>
                      <Badge tone="accent">{srv.provider}</Badge>
                      {srv.region && <Badge tone="neutral">{srv.region}</Badge>}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                      <button
                        type="button"
                        onClick={() => void copyHost(srv.host)}
                        className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
                        title="点击复制公网 IP"
                      >
                        {srv.user}@{srv.host}:{srv.port}
                        <Copy className="h-3 w-3" />
                      </button>
                      {srv.specs && <span>· {srv.specs}</span>}
                      {m?.online && (
                        <span className="tabular-nums text-[var(--success)]">
                          · {m.latencyMs} ms
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void onOpenTerminal(srv)}
                      title="在 macOS 终端中一键打开 SSH 会话"
                    >
                      <Terminal className="h-3.5 w-3.5 shrink-0" />
                      SSH 终端
                    </Button>
                    {srv.consoleUrl && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpenUrl(srv.consoleUrl)}
                        title="打开云厂商网页控制台"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        控制台
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isProbing}
                      onClick={async () => {
                        setRefreshingId(srv.id);
                        try {
                          await onRefreshOne(srv.id);
                        } finally {
                          setRefreshingId(null);
                        }
                      }}
                      ariaLabel="重新巡检此主机"
                      title="立即刷新此主机指标"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isProbing ? 'animate-spin' : ''}`} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(srv)}
                      ariaLabel="编辑主机配置"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void onDelete(srv.id)}
                      ariaLabel="移除主机"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                {/* System Info & Expiry Banner */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>{m?.os || '等待首次巡检...'}</span>
                    {m?.online && (
                      <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-muted)]">
                        <Clock className="h-3 w-3" />
                        已连续运行 {formatUptime(m.uptimeSeconds)}
                      </span>
                    )}
                  </div>
                  {srv.expiryDate && (
                    <span
                      className={`tabular-nums ${
                        leftDays !== null && leftDays <= 30
                          ? 'font-medium text-[var(--warning)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      到期 {srv.expiryDate}
                      {leftDays !== null && `（剩 ${leftDays} 天）`}
                    </span>
                  )}
                </div>

                {/* Error State */}
                {m && !m.online && (
                  <div className="flex items-start gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger)]">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{m.error || '主机离线或 SSH 无法连接'}</span>
                  </div>
                )}

                {/* Resource Gauges */}
                {m?.online && (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1 text-[var(--text-muted)]">
                            <Cpu className="h-3.5 w-3.5" />
                            CPU ({m.cpuCores} 核)
                          </span>
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {m.cpuPercent}%
                          </span>
                        </div>
                        <ProgressBar value={m.cpuPercent} tone={usageTone(m.cpuPercent)} />
                        <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                          负载 {m.loadAvg.join(' / ')}
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1 text-[var(--text-muted)]">
                            <MemoryStick className="h-3.5 w-3.5" />
                            内存
                          </span>
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {m.memPercent}%
                          </span>
                        </div>
                        <ProgressBar value={m.memPercent} tone={usageTone(m.memPercent)} />
                        <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                          {m.memUsedMb} / {m.memTotalMb} MB
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1 text-[var(--text-muted)]">
                            <HardDrive className="h-3.5 w-3.5" />
                            系统盘 (/)
                          </span>
                          <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                            {m.diskPercent}%
                          </span>
                        </div>
                        <ProgressBar value={m.diskPercent} tone={usageTone(m.diskPercent)} />
                        <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                          {m.diskUsedGb} / {m.diskTotalGb} GB
                        </div>
                      </div>
                    </div>

                    {/* Docker Containers */}
                    {m.containers.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                          <Box className="h-3.5 w-3.5 text-[var(--accent)]" />
                          Docker 容器 ({m.containers.length})
                        </div>
                        <div className="space-y-1.5">
                          {m.containers.map((c) => (
                            <div
                              key={c.name}
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs ${
                                c.healthy
                                  ? 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
                                  : 'border-[var(--danger)]/35 bg-[var(--danger-soft)]'
                              }`}
                            >
                              <span className="font-mono font-medium text-[var(--text-primary)]">
                                {c.name}
                              </span>
                              <Badge tone={c.healthy ? 'success' : 'danger'}>{c.status}</Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Annotated Deployed Projects (Live Port Cross-Checked) */}
                    {(srv.services?.length ?? 0) > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                            <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                            部署项目清单 ({srv.services!.length})
                          </div>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            按端口自动核验运行态
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {srv.services!.map((svc) => {
                            const isUp = svc.port ? livePortSet.has(svc.port) : m.online;
                            const cardInner = (
                              <div className="flex flex-col gap-1 min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={`h-2 w-2 shrink-0 rounded-full ${
                                        isUp ? 'bg-emerald-500' : 'bg-rose-500'
                                      }`}
                                      title={isUp ? '端口运行中' : '端口未监听'}
                                    />
                                    <span className="truncate text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                                      {svc.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {svc.port && (
                                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
                                        :{svc.port}
                                      </span>
                                    )}
                                    {svc.url && (
                                      <ExternalLink className="h-3 w-3 text-[var(--text-muted)] group-hover:text-[var(--accent)]" />
                                    )}
                                  </div>
                                </div>
                                <p className="text-[11px] leading-4 text-[var(--text-secondary)] line-clamp-2">
                                  {svc.description}
                                </p>
                                {svc.path && (
                                  <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                                    {svc.path}
                                  </div>
                                )}
                              </div>
                            );

                            return svc.url ? (
                              <a
                                key={svc.id}
                                href={svc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`group flex rounded-lg border p-2.5 text-left no-underline transition-colors ${
                                  isUp
                                    ? 'border-[var(--border-default)] bg-[var(--bg-canvas)] hover:border-[var(--accent-border)]'
                                    : 'border-[var(--danger)]/35 bg-[var(--danger-soft)]'
                                }`}
                              >
                                {cardInner}
                              </a>
                            ) : (
                              <div
                                key={svc.id}
                                className={`flex rounded-lg border p-2.5 ${
                                  isUp
                                    ? 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
                                    : 'border-[var(--danger)]/35 bg-[var(--danger-soft)]'
                                }`}
                              >
                                {cardInner}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Listening Ports */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                        <Network className="h-3.5 w-3.5 text-[var(--accent)]" />
                        监听端口与服务（公网 {publicPorts.length} · 本机 {localPorts.length}）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {publicPorts.map((p) => {
                          const tagged = serviceByPort.get(p.port);
                          const isWebPort = p.port !== 22;
                          return isWebPort ? (
                            <a
                              key={`pub-${p.port}`}
                              href={tagged?.url || `http://${srv.host}:${p.port}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={tagged ? `${tagged.name} · ${tagged.description}` : `打开 http://${srv.host}:${p.port}`}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] no-underline hover:opacity-85"
                            >
                              <span className="tabular-nums font-semibold">:{p.port}</span>
                              <span className="opacity-90">{tagged ? tagged.name : p.process}</span>
                            </a>
                          ) : (
                            <span
                              key={`pub-${p.port}`}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                            >
                              <span className="tabular-nums font-semibold">:{p.port}</span>
                              <span>{p.process}</span>
                            </span>
                          );
                        })}
                        {localPorts.map((p) => {
                          const tagged = serviceByPort.get(p.port);
                          return (
                            <span
                              key={`loc-${p.port}`}
                              title={tagged ? `${tagged.name}（仅本机回环监听）` : '仅监听 127.0.0.1 本机回环'}
                              className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--border-default)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                            >
                              <span className="tabular-nums">127:{p.port}</span>
                              <span>{tagged ? tagged.name : p.process}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* Top Processes */}
                    {m.topProcesses.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-[var(--text-secondary)]">
                          内存占用 Top 进程
                        </div>
                        <div className="overflow-x-auto rounded-lg border border-[var(--border-default)]">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                              <tr>
                                <th className="px-2.5 py-1.5 font-medium">进程</th>
                                <th className="px-2.5 py-1.5 font-medium w-20">PID</th>
                                <th className="px-2.5 py-1.5 font-medium w-16 text-right">CPU</th>
                                <th className="px-2.5 py-1.5 font-medium w-16 text-right">内存</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-default)]">
                              {m.topProcesses.map((proc) => (
                                <tr key={`${proc.pid}-${proc.command}`}>
                                  <td className="px-2.5 py-1 font-mono text-[var(--text-primary)] truncate max-w-[180px]">
                                    {proc.command}
                                  </td>
                                  <td className="px-2.5 py-1 tabular-nums text-[var(--text-muted)]">
                                    {proc.pid}
                                  </td>
                                  <td className="px-2.5 py-1 tabular-nums text-right text-[var(--text-secondary)]">
                                    {proc.cpu}%
                                  </td>
                                  <td className="px-2.5 py-1 tabular-nums text-right font-medium text-[var(--text-primary)]">
                                    {proc.mem}%
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {srv.note && (
                  <p className="border-t border-[var(--border-default)] pt-2.5 text-xs text-[var(--text-muted)]">
                    {srv.note}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Server Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `编辑主机 · ${editing.name}` : '接入新云服务器'}
        onClose={() => setModalOpen(false)}
        widthClass="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          {formError && (
            <div className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-name">
                主机名称 *
              </label>
              <input
                id="srv-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={INPUT_CLASS}
                placeholder="例如：京东云轻量云主机"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-provider">
                云厂商
              </label>
              <input
                id="srv-provider"
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                className={INPUT_CLASS}
                placeholder="京东云 / 阿里云 / 腾讯云 / VPS"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS} htmlFor="srv-host">
                公网 IP / 域名 *
              </label>
              <input
                id="srv-host"
                required
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                className={`${INPUT_CLASS} font-mono`}
                placeholder="例如：47.100.50.47"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-port">
                SSH 端口
              </label>
              <input
                id="srv-port"
                type="number"
                value={form.port}
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 22 })}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-user">
                SSH 用户名
              </label>
              <input
                id="srv-user"
                value={form.user}
                onChange={(e) => setForm({ ...form, user: e.target.value })}
                className={INPUT_CLASS}
                placeholder="root"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-region">
                地域
              </label>
              <input
                id="srv-region"
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                className={INPUT_CLASS}
                placeholder="华北-北京 / 华东2-上海"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="srv-key">
              本机 SSH 私钥文件路径（仅填路径，不填私钥内容）
            </label>
            <PathPickerInput
              id="srv-key"
              mode="file"
              title="选择本机 SSH 私钥文件"
              value={form.identityFile}
              onChange={(val) => setForm({ ...form, identityFile: val })}
              placeholder="~/.ssh/id_ed25519 或 /Users/.../xxx.pem"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-specs">
                硬件规格
              </label>
              <input
                id="srv-specs"
                value={form.specs}
                onChange={(e) => setForm({ ...form, specs: e.target.value })}
                className={INPUT_CLASS}
                placeholder="例如：2核 / 2GB / 40GB SSD"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="srv-expiry">
                到期日期
              </label>
              <input
                id="srv-expiry"
                type="date"
                value={form.expiryDate}
                onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="srv-console">
              云厂商控制台直达链接
            </label>
            <input
              id="srv-console"
              type="url"
              value={form.consoleUrl}
              onChange={(e) => setForm({ ...form, consoleUrl: e.target.value })}
              className={INPUT_CLASS}
              placeholder="https://..."
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={LABEL_CLASS}>部署项目标注</span>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    services: [
                      ...(form.services ?? []),
                      { id: `svc-${Date.now()}`, name: '', port: undefined, url: '', path: '', description: '' },
                    ],
                  })
                }
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                + 添加项目标注
              </button>
            </div>
            {(form.services ?? []).map((svc, idx) => (
              <div
                key={svc.id}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    value={svc.name}
                    onChange={(e) => {
                      const next = [...(form.services ?? [])];
                      next[idx] = { ...svc, name: e.target.value };
                      setForm({ ...form, services: next });
                    }}
                    className={INPUT_CLASS}
                    placeholder="项目名称（如：AI 生图工作台）"
                  />
                  <input
                    type="number"
                    value={svc.port ?? ''}
                    onChange={(e) => {
                      const next = [...(form.services ?? [])];
                      next[idx] = { ...svc, port: e.target.value ? Number(e.target.value) : undefined };
                      setForm({ ...form, services: next });
                    }}
                    className={`${INPUT_CLASS} max-w-[96px]`}
                    placeholder="端口"
                  />
                  <button
                    type="button"
                    aria-label="移除项目标注"
                    onClick={() =>
                      setForm({
                        ...form,
                        services: (form.services ?? []).filter((x) => x.id !== svc.id),
                      })
                    }
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    value={svc.description}
                    onChange={(e) => {
                      const next = [...(form.services ?? [])];
                      next[idx] = { ...svc, description: e.target.value };
                      setForm({ ...form, services: next });
                    }}
                    className={INPUT_CLASS}
                    placeholder="用途说明"
                  />
                  <input
                    value={svc.url ?? ''}
                    onChange={(e) => {
                      const next = [...(form.services ?? [])];
                      next[idx] = { ...svc, url: e.target.value };
                      setForm({ ...form, services: next });
                    }}
                    className={INPUT_CLASS}
                    placeholder="访问链接（可选 https://...）"
                  />
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="srv-note">
              部署服务与用途备注
            </label>
            <textarea
              id="srv-note"
              rows={2}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              className={INPUT_CLASS}
              placeholder="例如：生产 Web 服务、静态站点、定时任务等"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '保存中...' : '保存主机'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={sshModalOpen}
        onClose={() => setSshModalOpen(false)}
        title="从 ~/.ssh/config 发现主机"
        widthClass="max-w-lg"
      >
        <div className="space-y-3">
          {sshLoading ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">正在扫描本机 SSH 配置...</div>
          ) : sshHosts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-default)] py-8 text-center text-xs text-[var(--text-muted)]">
              未在 ~/.ssh/config 中发现可用主机条目。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] max-h-[320px] overflow-y-auto">
              {sshHosts.map((h) => {
                const alreadyAdded = servers.some((s) => s.host === h.host && s.user === h.user);
                return (
                  <div key={`${h.name}-${h.host}`} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[var(--text-primary)]">{h.name}</div>
                      <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        {h.user}@{h.host}:{h.port}
                        {h.keyPath ? ` · ${h.keyPath}` : ''}
                      </div>
                    </div>
                    <Button
                      variant={alreadyAdded ? 'ghost' : 'secondary'}
                      size="sm"
                      disabled={alreadyAdded}
                      onClick={() =>
                        void onCreate({
                          name: h.name,
                          provider: 'SSH 导入',
                          region: '',
                          host: h.host,
                          port: h.port,
                          user: h.user,
                          identityFile: h.keyPath,
                          specs: '',
                          expiryDate: '',
                          consoleUrl: '',
                          note: '',
                          services: [],
                        })
                      }
                    >
                      {alreadyAdded ? '已导入' : '导入'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex justify-end">
            <Button variant="secondary" size="sm" onClick={() => setSshModalOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
