import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  ExternalLink,
  FolderSearch,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  LocalDockerContainer,
  LocalServiceItem,
  LocalServicesSnapshot,
  StopLocalServiceResult,
  StopLocalServiceTarget,
} from '../../shared/types';
import {
  AppCheckbox,
  AppSearchField,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  ProgressBar,
  SectionHeader,
} from '../components/ui';

function formatMemory(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb} MB`;
}

function formatCheckedTime(iso?: string): string {
  if (!iso) return '未扫描';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`;
}

export function LocalServicesModule({
  snapshot,
  loading,
  onRefresh,
  onStopTargets,
  onStopDocker,
  onOpenUrl,
  onOpenPath,
}: {
  snapshot: LocalServicesSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onStopTargets: (targets: StopLocalServiceTarget[]) => Promise<StopLocalServiceResult[]>;
  onStopDocker: (container: LocalDockerContainer) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onOpenPath: (targetPath: string, reveal?: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedPids, setSelectedPids] = useState<Set<number>>(new Set());
  const [expandedCmdPids, setExpandedCmdPids] = useState<Set<number>>(new Set());
  const [showProtected, setShowProtected] = useState(false);
  const [busyPids, setBusyPids] = useState<Set<number>>(new Set());
  const [busyDockerId, setBusyDockerId] = useState<string | null>(null);
  const [needsForcePids, setNeedsForcePids] = useState<Set<number>>(new Set());

  // Confirmation modal states
  const [confirmItem, setConfirmItem] = useState<{
    service: LocalServiceItem;
    force: boolean;
  } | null>(null);
  const [confirmDocker, setConfirmDocker] = useState<LocalDockerContainer | null>(null);
  const [confirmBatch, setConfirmBatch] = useState<LocalServiceItem[] | null>(null);

  const services = snapshot?.services ?? [];
  const dockerContainers = snapshot?.dockerContainers ?? [];
  const host = snapshot?.host;

  const matchesQuery = (s: LocalServiceItem) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.projectName.toLowerCase().includes(q) ||
      s.framework.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.command.toLowerCase().includes(q) ||
      s.cwd.toLowerCase().includes(q) ||
      String(s.pid).includes(q) ||
      s.ports.some((p) => String(p.port).includes(q))
    );
  };

  const safeDevServices = useMemo(
    () => services.filter((s) => s.safety === 'safe_dev' && matchesQuery(s)),
    [services, query]
  );
  const cautionServices = useMemo(
    () => services.filter((s) => s.safety === 'caution' && matchesQuery(s)),
    [services, query]
  );
  const protectedServices = useMemo(
    () => services.filter((s) => s.safety === 'protected' && matchesQuery(s)),
    [services, query]
  );

  const allSafeDev = useMemo(
    () => services.filter((s) => s.safety === 'safe_dev'),
    [services]
  );

  const activeSelectedDev = useMemo(
    () => allSafeDev.filter((s) => selectedPids.has(s.pid)),
    [allSafeDev, selectedPids]
  );

  function toggleSelect(pid: number) {
    setSelectedPids((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }

  function toggleCmd(pid: number) {
    setExpandedCmdPids((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }

  async function executeStop(targets: StopLocalServiceTarget[]) {
    const pids = targets.map((t) => t.pid);
    setBusyPids((prev) => {
      const next = new Set(prev);
      for (const p of pids) next.add(p);
      return next;
    });
    try {
      const results = await onStopTargets(targets);
      setNeedsForcePids((prev) => {
        const next = new Set(prev);
        for (const r of results) {
          if (r.stillAlive) next.add(r.pid);
          else if (r.ok) next.delete(r.pid);
        }
        return next;
      });
      setSelectedPids((prev) => {
        const next = new Set(prev);
        for (const r of results) {
          if (r.ok) next.delete(r.pid);
        }
        return next;
      });
    } finally {
      setBusyPids((prev) => {
        const next = new Set(prev);
        for (const p of pids) next.delete(p);
        return next;
      });
    }
  }

  function handleStopClick(service: LocalServiceItem) {
    const isForce = needsForcePids.has(service.pid);
    if (service.safety === 'caution' || isForce) {
      setConfirmItem({ service, force: isForce });
      return;
    }
    void executeStop([
      { pid: service.pid, expectedCommand: service.command, force: false },
    ]);
  }

  async function handleConfirmSingle() {
    if (!confirmItem) return;
    const { service, force } = confirmItem;
    setConfirmItem(null);
    await executeStop([{ pid: service.pid, expectedCommand: service.command, force }]);
  }

  async function handleConfirmBatch() {
    if (!confirmBatch || confirmBatch.length === 0) return;
    const targets: StopLocalServiceTarget[] = confirmBatch.map((s) => ({
      pid: s.pid,
      expectedCommand: s.command,
      force: false,
    }));
    setConfirmBatch(null);
    await executeStop(targets);
  }

  async function handleConfirmDocker() {
    if (!confirmDocker) return;
    const target = confirmDocker;
    setConfirmDocker(null);
    setBusyDockerId(target.id);
    try {
      await onStopDocker(target);
    } finally {
      setBusyDockerId(null);
    }
  }

  function renderServiceCard(service: LocalServiceItem, allowSelect: boolean) {
    const isBusy = busyPids.has(service.pid);
    const needsForce = needsForcePids.has(service.pid);
    const cmdExpanded = expandedCmdPids.has(service.pid);
    const isCaution = service.safety === 'caution';
    const isProtected = service.safety === 'protected';
    const highMem = service.memoryMb >= 300;

    return (
      <Card
        key={service.pid}
        className={`p-3.5 transition-colors ${
          isCaution
            ? 'border-amber-500/30 bg-amber-500/[0.02]'
            : isProtected
              ? 'bg-[var(--bg-subtle)]/50'
              : ''
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {allowSelect && (
              <div className="mt-0.5 shrink-0">
                <AppCheckbox
                  checked={selectedPids.has(service.pid)}
                  onChange={() => toggleSelect(service.pid)}
                  ariaLabel={`选择 ${service.projectName}`}
                />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1.5">
              {/* Title + Framework + Port pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="truncate text-sm font-semibold text-[var(--text-primary)] max-w-full">
                  {service.projectName}
                </h3>
                <Badge tone={isCaution ? 'warning' : isProtected ? 'neutral' : 'accent'}>
                  {service.framework}
                </Badge>
                {service.ports.map((p) =>
                  service.safety === 'safe_dev' ? (
                    <button
                      key={`${service.pid}-${p.port}`}
                      type="button"
                      onClick={() => onOpenUrl(`http://127.0.0.1:${p.port}`)}
                      title={`在浏览器中打开 http://127.0.0.1:${p.port}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent)] hover:opacity-85 cursor-pointer"
                    >
                      :{p.port}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  ) : (
                    <span
                      key={`${service.pid}-${p.port}`}
                      className="inline-flex items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                    >
                      :{p.port}
                    </span>
                  )
                )}
              </div>

              {/* Metrics Row */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--text-muted)]">
                <span className={highMem ? 'font-semibold text-[var(--warning)]' : 'text-[var(--text-secondary)]'}>
                  内存 {formatMemory(service.memoryMb)}
                </span>
                <span>CPU {service.cpuPercent.toFixed(1)}%</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  已运行 {service.elapsed || '-'}
                </span>
                <span className="font-mono text-[11px]">PID {service.pid}</span>
              </div>

              {/* CWD or Safety Reason */}
              {service.cwd && service.cwd !== '/' && !isProtected && (
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <span className="truncate font-mono" title={service.cwd}>
                    {service.cwd}
                  </span>
                </div>
              )}

              {(isCaution || isProtected) && (
                <div
                  className={`flex items-center gap-1.5 text-[11px] ${
                    isCaution ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {isCaution ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Lock className="h-3 w-3 shrink-0" />
                  )}
                  <span>{service.safetyReason}</span>
                </div>
              )}

              {/* Expandable Full Command */}
              {!isProtected && (
                <div>
                  <button
                    type="button"
                    onClick={() => toggleCmd(service.pid)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Terminal className="h-3 w-3" />
                    <span>{cmdExpanded ? '收起启动命令' : '查看完整命令'}</span>
                  </button>
                  {cmdExpanded && (
                    <pre className="mt-1.5 overflow-x-auto rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap break-all">
                      {service.command}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          {!isProtected ? (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0 sm:justify-end">
              {service.previewUrl && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenUrl(service.previewUrl!)}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  预览
                </Button>
              )}
              {service.cwd && service.cwd !== '/' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenPath(service.cwd, true)}
                  title="在访达中打开项目目录"
                >
                  <FolderSearch className="h-3.5 w-3.5" />
                  目录
                </Button>
              )}
              <Button
                variant={needsForce ? 'danger' : isCaution ? 'secondary' : 'danger'}
                size="sm"
                disabled={isBusy}
                onClick={() => handleStopClick(service)}
              >
                <Square className="h-3 w-3 fill-current" />
                {isBusy ? '停止中...' : needsForce ? '强制结束' : '停止'}
              </Button>
            </div>
          ) : (
            <div className="shrink-0">
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--success)]" />
                受保护
              </span>
            </div>
          )}
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="本地服务"
        description="实时盘点本机项目拉起的后台端口与高占用进程，系统与桌面核心应用已由服务端强校验锁定防误杀，点击「立即刷新」手动巡检。"
        action={
          <div className="flex items-center gap-2">
            {host?.checkedAt && (
              <span className="hidden sm:inline text-xs tabular-nums text-[var(--text-muted)]">
                上次刷新 {formatCheckedTime(host.checkedAt)}
              </span>
            )}
            <Button variant="primary" onClick={() => void onRefresh()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? '扫描中...' : '立即刷新'}
            </Button>
          </div>
        }
      />

      {/* Host Resource Summary */}
      {host && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-[var(--accent)]" />
                Mac 内存使用
              </span>
              <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                {host.memPercent}%
              </span>
            </div>
            <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {host.memUsedGb} / {host.memTotalGb} GB
            </div>
            <ProgressBar
              value={host.memPercent}
              tone={host.memPercent >= 85 ? 'danger' : host.memPercent >= 70 ? 'warning' : 'accent'}
            />
          </Card>

          <Card className="p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" />
              CPU 负载 ({host.cpuCores} 核)
            </div>
            <div className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {host.loadAvg[0]}
            </div>
            <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
              5m {host.loadAvg[1]} · 15m {host.loadAvg[2]}
            </div>
          </Card>

          <Card className="p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Activity className="h-3.5 w-3.5 text-[var(--success)]" />
              项目本地服务
            </div>
            <div className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {host.devServiceCount} 个
            </div>
            <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
              合计占用 {formatMemory(host.devMemoryMb)} · 可安全停止
            </div>
          </Card>

          <Card className="p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--warning)]" />
              安全分级统计
            </div>
            <div className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {host.cautionCount + host.dockerRunningCount} 谨慎
            </div>
            <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
              已锁定保护 {host.protectedCount} 个系统/桌面进程
            </div>
          </Card>
        </div>
      )}

      {/* Search + Batch Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AppSearchField
          ariaLabel="搜索本地服务项目名、端口号、框架或命令"
          value={query}
          onChange={setQuery}
          placeholder="搜索项目名、端口号、框架或命令..."
          className="w-full sm:max-w-xs"
        />

        {allSafeDev.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeSelectedDev.length > 0 && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmBatch(activeSelectedDev)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                停止已选 ({activeSelectedDev.length})
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmBatch(allSafeDev)}
            >
              <Square className="h-3 w-3" />
              一键停止全部项目服务 ({allSafeDev.length})
            </Button>
          </div>
        )}
      </div>

      {/* Section 1: Safe Project Dev Services */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[var(--success)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              项目本地服务（可安全停止）
            </h2>
            <Badge tone="success">{safeDevServices.length}</Badge>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            默认发送 SIGTERM 优雅关闭
          </span>
        </div>

        {!snapshot && loading ? (
          <Card className="p-8 text-center text-xs text-[var(--text-muted)]">
            正在扫描本机监听端口与开发进程...
          </Card>
        ) : safeDevServices.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-5 w-5" />}
            title={query ? '没有匹配的项目本地服务' : '当前没有滞留的项目本地服务'}
            description={
              query
                ? '可以清空搜索词查看其他分区。'
                : '当你用 Vite / Next.js / FastAPI / Python / Node 启动本地开发项目后，点击右上角「立即刷新」即可在这里看到并一键停止。'
            }
          />
        ) : (
          <div className="space-y-2.5">
            {safeDevServices.map((svc) => renderServiceCard(svc, true))}
          </div>
        )}
      </section>

      {/* Section 2: Caution Services (Ollama / MCP / DB / Heavy Scripts / Docker) */}
      {(cautionServices.length > 0 || dockerContainers.length > 0) && (
        <section className="space-y-2.5 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[var(--warning)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                谨慎服务（本地模型 / MCP / 数据库 / 高耗进程 / Docker）
              </h2>
              <Badge tone="warning">{cautionServices.length + dockerContainers.length}</Badge>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              操作前均需二次确认，避免误停当前会话工具
            </span>
          </div>

          <div className="space-y-2.5">
            {cautionServices.map((svc) => renderServiceCard(svc, false))}

            {dockerContainers.map((c) => (
              <Card
                key={c.id}
                className="border-amber-500/30 bg-amber-500/[0.02] p-3.5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Box className="h-4 w-4 text-sky-500 shrink-0" />
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{c.name}</h3>
                      <Badge tone="warning">本地 Docker 容器</Badge>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {c.id.slice(0, 12)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                      <span>镜像：{c.image}</span>
                      <span>状态：{c.status}</span>
                      {c.ports && <span className="font-mono">{c.ports}</span>}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyDockerId === c.id}
                    onClick={() => setConfirmDocker(c)}
                  >
                    <Square className="h-3 w-3 fill-current" />
                    {busyDockerId === c.id ? '停止中...' : '停止容器'}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Section 3: Protected System & Desktop Processes (Read-Only, Collapsed by Default) */}
      <section className="space-y-2.5 pt-2">
        <button
          type="button"
          onClick={() => setShowProtected((v) => !v)}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--success)]" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              已受保护的系统与桌面进程（只读展示，禁止停止）
            </span>
            <Badge tone="neutral">{protectedServices.length}</Badge>
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
            {showProtected ? (
              <>
                收起 <ChevronDown className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                展开查看 <ChevronRight className="h-3.5 w-3.5" />
              </>
            )}
          </span>
        </button>

        {showProtected && (
          <div className="space-y-2">
            {protectedServices.map((svc) => renderServiceCard(svc, false))}
          </div>
        )}
      </section>

      {/* Caution / Force-Kill Confirmation Modal */}
      <Modal
        open={Boolean(confirmItem)}
        title={
          confirmItem?.force
            ? `强制结束进程 · ${confirmItem.service.projectName}`
            : `二次确认停止 · ${confirmItem?.service.projectName ?? ''}`
        }
        onClose={() => setConfirmItem(null)}
      >
        {confirmItem && (
          <div className="space-y-3.5">
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
              {confirmItem.force
                ? '该进程在 2.5 秒内未响应优雅退出（SIGTERM）。强制结束（SIGKILL）会立即终止进程，未保存的内存状态将丢失。'
                : confirmItem.service.safetyReason}
            </div>
            <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
              <div>
                <span className="text-[var(--text-muted)]">进程 / PID：</span>
                <span className="font-mono">
                  {confirmItem.service.name} (PID {confirmItem.service.pid})
                </span>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">占用资源：</span>
                <span>
                  内存 {formatMemory(confirmItem.service.memoryMb)} · CPU{' '}
                  {confirmItem.service.cpuPercent.toFixed(1)}%
                </span>
              </div>
              {confirmItem.service.cwd && (
                <div className="break-all">
                  <span className="text-[var(--text-muted)]">工作目录：</span>
                  <span className="font-mono text-[11px]">{confirmItem.service.cwd}</span>
                </div>
              )}
              <div>
                <div className="mb-1 text-[var(--text-muted)]">完整命令行：</div>
                <pre className="max-h-28 overflow-auto rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] whitespace-pre-wrap break-all">
                  {confirmItem.service.command}
                </pre>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setConfirmItem(null)}>
                取消
              </Button>
              <Button variant="danger" onClick={() => void handleConfirmSingle()}>
                {confirmItem.force ? '确认强制结束 (SIGKILL)' : '确认停止 (SIGTERM)'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Batch Stop Confirmation Modal */}
      <Modal
        open={Boolean(confirmBatch)}
        title={`批量停止项目本地服务 (${confirmBatch?.length ?? 0})`}
        onClose={() => setConfirmBatch(null)}
      >
        {confirmBatch && (
          <div className="space-y-3.5">
            <p className="text-xs text-[var(--text-secondary)]">
              将仅对以下 <strong>{confirmBatch.length}</strong> 个可安全停止的项目服务发送优雅退出信号（SIGTERM），预计释放约{' '}
              <strong>
                {formatMemory(confirmBatch.reduce((sum, s) => sum + s.memoryMb, 0))}
              </strong>
              内存。不会影响任何系统、代理或受保护进程。
            </p>
            <ul className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 text-xs">
              {confirmBatch.map((s) => (
                <li key={s.pid} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {s.projectName}{' '}
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {s.ports.map((p) => `:${p.port}`).join(' ')}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                    {formatMemory(s.memoryMb)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setConfirmBatch(null)}>
                取消
              </Button>
              <Button variant="danger" onClick={() => void handleConfirmBatch()}>
                确认全部优雅停止
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Docker Stop Confirmation Modal */}
      <Modal
        open={Boolean(confirmDocker)}
        title={`停止本地 Docker 容器 · ${confirmDocker?.name ?? ''}`}
        onClose={() => setConfirmDocker(null)}
      >
        {confirmDocker && (
          <div className="space-y-3.5">
            <p className="text-xs text-[var(--text-secondary)]">
              将执行 <code className="font-mono">docker stop {confirmDocker.id.slice(0, 12)}</code>{' '}
              优雅停止容器（不会删除容器数据卷）。
            </p>
            <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5 text-xs text-[var(--text-secondary)] space-y-1">
              <div>名称：{confirmDocker.name}</div>
              <div>镜像：{confirmDocker.image}</div>
              {confirmDocker.ports && <div className="font-mono">端口：{confirmDocker.ports}</div>}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setConfirmDocker(null)}>
                取消
              </Button>
              <Button variant="danger" onClick={() => void handleConfirmDocker()}>
                确认停止容器
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
