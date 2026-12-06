import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Edit3,
  ExternalLink,
  FolderOpen,
  Lock,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Globe,
} from 'lucide-react';
import type {
  McpAggregatedServer,
  McpCategory,
  McpClientId,
  McpHubSnapshot,
  McpServerWriteSpec,
  McpTemplateItem,
  McpTransport,
} from '../../shared/types';
import { AiOrganizeModal } from '../components/AiOrganizeModal';
import { api } from '../lib/api';
import {
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppSwitch,
  AppTabs,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
  Tip,
} from '../components/ui';

const DEFAULT_MCP_CATEGORIES: McpCategory[] = [
  'UI 与设计',
  '浏览器与桌面自动化',
  '检索与研究',
  '开发与调试',
  '本地与效率',
  '其他',
];

function parseKvLines(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(sep);
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function formatKvLines(items: Array<{ key: string; masked: string }>, sep: '=' | ':'): string {
  return items.map((item) => `${item.key}${sep}${sep === ':' ? ' ' : ''}${item.masked}`).join('\n');
}

export function McpHubModule({
  snapshot,
  loading,
  savedCategories,
  onUpdateCategories,
  onSnapshotChange,
  onRefresh,
  onOpenPath,
  onOpenUrl,
  onOpenAiSettings,
  onNotify,
}: {
  snapshot: McpHubSnapshot | null;
  loading: boolean;
  savedCategories?: string[];
  onUpdateCategories?: (next: string[]) => Promise<void>;
  onSnapshotChange: (next: McpHubSnapshot) => void;
  onRefresh: () => Promise<void>;
  onOpenPath: (targetPath: string, reveal?: boolean) => void;
  onOpenUrl: (url: string) => void;
  onOpenAiSettings?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedClient, setSelectedClient] = useState<'all' | McpClientId>('all');
  const [selectedCategory, setSelectedCategory] = useState<'全部' | McpCategory>('全部');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paused' | 'starred'>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [newCatDraft, setNewCatDraft] = useState('');
  const [catBusy, setCatBusy] = useState(false);

  // Add / Template Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<'templates' | 'custom'>('templates');
  const [activeTemplate, setActiveTemplate] = useState<McpTemplateItem | null>(null);
  const [tplEnvValues, setTplEnvValues] = useState<Record<string, string>>({});
  const [tplTargetClients, setTplTargetClients] = useState<McpClientId[]>(['antigravity']);

  // Custom / Edit form state
  const [editServer, setEditServer] = useState<McpAggregatedServer | null>(null);
  const [formName, setFormName] = useState('');
  const [formTransport, setFormTransport] = useState<McpTransport>('stdio');
  const [formCommand, setFormCommand] = useState('npx');
  const [formArgsText, setFormArgsText] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formCwd, setFormCwd] = useState('');
  const [formEnvText, setFormEnvText] = useState('');
  const [formHeadersText, setFormHeadersText] = useState('');
  const [formCategory, setFormCategory] = useState<McpCategory>('UI 与设计');
  const [formNote, setFormNote] = useState('');
  const [formTargets, setFormTargets] = useState<McpClientId[]>(['antigravity']);
  const [jsonPasteText, setJsonPasteText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Batch Sync Modal
  const [syncServer, setSyncServer] = useState<McpAggregatedServer | null>(null);
  const [syncSource, setSyncSource] = useState<McpClientId>('antigravity');
  const [syncTargets, setSyncTargets] = useState<McpClientId[]>([]);

  // Delete Modal
  const [deleteServer, setDeleteServer] = useState<McpAggregatedServer | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<McpClientId[]>([]);

  const clients = snapshot?.clients ?? [];
  const servers = snapshot?.servers ?? [];
  const templates = snapshot?.templates ?? [];

  const filteredServers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return servers.filter((srv) => {
      if (selectedClient !== 'all' && !srv.installedClients.includes(selectedClient)) {
        return false;
      }
      if (selectedCategory !== '全部' && srv.category !== selectedCategory) {
        return false;
      }
      if (statusFilter === 'paused' && srv.disabledClients.length === 0) {
        return false;
      }
      if (statusFilter === 'starred' && !srv.meta.starred) {
        return false;
      }
      if (q) {
        const hay = [
          srv.name,
          srv.category,
          srv.commandPreview,
          srv.argsPreview.join(' '),
          srv.urlPreview || '',
          srv.envKeys.map((e) => e.key).join(' '),
          srv.meta.note,
          srv.meta.tags.join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [servers, selectedClient, selectedCategory, statusFilter, query]);

  async function handleRefreshClick() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggle(serverName: string, clientId: McpClientId, nextEnabled: boolean) {
    const key = `toggle:${serverName}:${clientId}`;
    setBusyKey(key);
    try {
      const res = await api.toggleMcpServer({ clientId, name: serverName, enabled: nextEnabled });
      onSnapshotChange(res.snapshot);
      const label = clients.find((c) => c.id === clientId)?.label || clientId;
      onNotify(
        nextEnabled
          ? `已在 ${label} 启用 ${serverName}（重启对应客户端生效）`
          : `已在 ${label} 停用 ${serverName}（原配置已安全保留，可随时一键恢复）`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleQuickSync(server: McpAggregatedServer, targetClientId: McpClientId) {
    const key = `sync:${server.name}:${targetClientId}`;
    setBusyKey(key);
    try {
      const res = await api.syncMcpServer({
        name: server.name,
        sourceClientId: server.primaryClientId,
        targetClientIds: [targetClientId],
      });
      onSnapshotChange(res.snapshot);
      const targetLabel = clients.find((c) => c.id === targetClientId)?.label || targetClientId;
      onNotify(`已将 ${server.name} 同步写入 ${targetLabel}（已自动备份原配置）`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '跨端同步失败');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleStar(server: McpAggregatedServer) {
    try {
      const res = await api.updateMcpMeta({
        name: server.name,
        starred: !server.meta.starred,
      });
      onSnapshotChange(res.snapshot);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新星标失败');
    }
  }

  function openAddModal(initialTab: 'templates' | 'custom' = 'templates') {
    setEditServer(null);
    setAddTab(initialTab);
    setActiveTemplate(templates[0] || null);
    setTplEnvValues({});
    setTplTargetClients(templates[0]?.recommendedClients.slice(0, 2) || ['antigravity']);
    setFormName('');
    setFormTransport('stdio');
    setFormCommand('npx');
    setFormArgsText('-y\n');
    setFormUrl('');
    setFormCwd('');
    setFormEnvText('');
    setFormHeadersText('');
    setFormCategory('UI 与设计');
    setFormNote('');
    setFormTargets(['antigravity']);
    setJsonPasteText('');
    setAddOpen(true);
  }

  function openEditModal(server: McpAggregatedServer) {
    const inst = server.instances[server.primaryClientId];
    setEditServer(server);
    setAddTab('custom');
    setFormName(server.name);
    setFormTransport(server.transport);
    setFormCommand(inst?.command || server.commandPreview || '');
    setFormArgsText((inst?.argsPreview || server.argsPreview).join('\n'));
    setFormUrl(inst?.url || server.urlPreview || '');
    setFormCwd(inst?.cwd || '');
    setFormEnvText(formatKvLines(inst?.env || server.envKeys, '='));
    setFormHeadersText(formatKvLines(inst?.headers || server.headerKeys, ':'));
    setFormCategory(server.category);
    setFormNote(server.meta.note || '');
    setFormTargets([...server.installedClients]);
    setJsonPasteText('');
    setAddOpen(true);
  }

  function openSyncModal(server: McpAggregatedServer) {
    setSyncServer(server);
    setSyncSource(server.primaryClientId);
    const missing = clients
      .map((c) => c.id)
      .filter((cid) => !server.installedClients.includes(cid));
    setSyncTargets(missing);
  }

  function openDeleteModal(server: McpAggregatedServer) {
    setDeleteServer(server);
    setDeleteTargets([...server.installedClients]);
  }

  function selectTemplate(tpl: McpTemplateItem) {
    setActiveTemplate(tpl);
    setTplEnvValues({});
    setTplTargetClients([...tpl.recommendedClients]);
  }

  function toggleClientInList(list: McpClientId[], cid: McpClientId): McpClientId[] {
    return list.includes(cid) ? list.filter((x) => x !== cid) : [...list, cid];
  }

  async function handleInstallTemplate() {
    if (!activeTemplate) return;
    if (tplTargetClients.length === 0) {
      onNotify('请至少勾选一个目标客户端');
      return;
    }
    const env: Record<string, string> = {};
    for (const req of activeTemplate.requiredEnv || []) {
      const val = (tplEnvValues[req.key] || '').trim();
      if (!val && !req.optional) {
        onNotify(`请先填写必填环境变量 ${req.key}`);
        return;
      }
      if (val) env[req.key] = val;
    }

    setSubmitting(true);
    try {
      const spec: McpServerWriteSpec = {
        name: activeTemplate.name,
        transport: activeTemplate.transport,
        command: activeTemplate.command,
        args: activeTemplate.args || [],
        url: activeTemplate.url,
        ...(Object.keys(env).length > 0 ? { env } : {}),
      };
      const res = await api.upsertMcpServer({
        spec,
        clientIds: tplTargetClients,
        category: activeTemplate.category,
        note: activeTemplate.description,
      });
      onSnapshotChange(res.snapshot);
      setAddOpen(false);
      onNotify(`已将 ${activeTemplate.name} 安装到 ${res.result.writtenClients.length} 个客户端`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '安装模板失败');
    } finally {
      setSubmitting(false);
    }
  }

  function handleParseJsonSnippet() {
    const raw = jsonPasteText.trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      let entryName = formName;
      let entryObj: Record<string, unknown> = parsed;

      if (parsed.mcpServers && typeof parsed.mcpServers === 'object') {
        const entries = Object.entries(parsed.mcpServers as Record<string, unknown>);
        if (entries.length > 0) {
          entryName = entries[0][0];
          entryObj = (entries[0][1] || {}) as Record<string, unknown>;
        }
      } else if (!parsed.command && !parsed.url && !parsed.serverUrl) {
        const entries = Object.entries(parsed);
        if (entries.length === 1 && typeof entries[0][1] === 'object' && entries[0][1] !== null) {
          entryName = entries[0][0];
          entryObj = entries[0][1] as Record<string, unknown>;
        }
      }

      if (entryName && !editServer) setFormName(entryName);
      const urlVal = String(entryObj.url || entryObj.serverUrl || '');
      if (urlVal) {
        setFormTransport(entryObj.type === 'sse' ? 'sse' : 'http');
        setFormUrl(urlVal);
        if (entryObj.headers && typeof entryObj.headers === 'object') {
          setFormHeadersText(
            Object.entries(entryObj.headers as Record<string, string>)
              .map(([k, v]) => `${k}: ${v}`)
              .join('\n')
          );
        }
      } else {
        setFormTransport('stdio');
        if (entryObj.command) setFormCommand(String(entryObj.command));
        if (Array.isArray(entryObj.args)) {
          setFormArgsText(entryObj.args.map((a) => String(a)).join('\n'));
        }
        if (entryObj.cwd) setFormCwd(String(entryObj.cwd));
        if (entryObj.env && typeof entryObj.env === 'object') {
          setFormEnvText(
            Object.entries(entryObj.env as Record<string, string>)
              .map(([k, v]) => `${k}=${v}`)
              .join('\n')
          );
        }
      }
      onNotify('已解析 JSON 片段并自动填充表单');
    } catch {
      onNotify('JSON 格式解析失败，请检查引号或逗号');
    }
  }

  async function handleSubmitCustomForm(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim()) {
      onNotify('请填写 MCP 服务名称');
      return;
    }
    if (formTargets.length === 0) {
      onNotify('请至少勾选一个目标客户端');
      return;
    }

    const args = formArgsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const env = parseKvLines(formEnvText, '=');
    const headers = parseKvLines(formHeadersText, ':');

    const spec: McpServerWriteSpec = {
      name: formName.trim(),
      transport: formTransport,
      ...(formTransport === 'stdio'
        ? {
            command: formCommand.trim(),
            args,
            ...(formCwd.trim() ? { cwd: formCwd.trim() } : {}),
            ...(Object.keys(env).length > 0 ? { env } : {}),
          }
        : {
            url: formUrl.trim(),
            ...(Object.keys(headers).length > 0 ? { headers } : {}),
          }),
    };

    setSubmitting(true);
    try {
      const res = await api.upsertMcpServer({
        spec,
        clientIds: formTargets,
        preserveExistingSecrets: Boolean(editServer),
        category: formCategory,
        note: formNote,
      });
      onSnapshotChange(res.snapshot);
      setAddOpen(false);
      setEditServer(null);
      onNotify(
        editServer
          ? `已更新 ${res.result.name}（同步至 ${res.result.writtenClients.length} 个客户端）`
          : `已新增 ${res.result.name} 到 ${res.result.writtenClients.length} 个客户端`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmBatchSync() {
    if (!syncServer) return;
    const targets = syncTargets.filter((cid) => cid !== syncSource);
    if (targets.length === 0) {
      onNotify('请选择至少一个要同步的目标客户端');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.syncMcpServer({
        name: syncServer.name,
        sourceClientId: syncSource,
        targetClientIds: targets,
      });
      onSnapshotChange(res.snapshot);
      setSyncServer(null);
      onNotify(`已将 ${syncServer.name} 同步至 ${res.result.syncedClients.length} 个客户端`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '同步失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteServer || deleteTargets.length === 0) {
      onNotify('请勾选要移除的客户端');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.deleteMcpServer({
        name: deleteServer.name,
        clientIds: deleteTargets,
      });
      onSnapshotChange(res.snapshot);
      setDeleteServer(null);
      onNotify(
        `已从 ${res.result.removedClients.length} 个客户端移除 ${deleteServer.name}（原配置已备份）`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="MCP 接口中心"
        description="统一管理 6 大 AI 客户端的 MCP 配置：支持一键跨端同步、无损停用/启用、UI 数据库模板直装与自定义写入。所有写入自动留存备份，密钥全程本地脱敏。"
        action={
          <>
            {snapshot?.backupDir && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenPath(snapshot.backupDir, false)}
                title="在访达中打开自动配置备份目录"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                备份目录
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setOrganizeOpen(true)}
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI 智能分类
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={refreshing || loading}
              onClick={() => void handleRefreshClick()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing || loading ? 'animate-spin' : ''}`} />
              重新扫描
            </Button>
            <Button variant="primary" size="sm" onClick={() => openAddModal('templates')}>
              <Plus className="h-3.5 w-3.5" />
              新增 / 模板一键装
            </Button>
          </>
        }
      />

      {/* 6-Client Matrix Overview */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {clients.map((c) => {
          const isSelected = selectedClient === c.id;
          return (
            <div
              key={c.id}
              onClick={() => setSelectedClient(isSelected ? 'all' : c.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedClient(isSelected ? 'all' : c.id);
                }
              }}
              className={`rounded-[10px] border p-3 text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {c.label}
                </span>
                <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                  {c.format}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                  {c.enabledCount}
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  启用{c.disabledCount > 0 ? ` · ${c.disabledCount} 停用` : ''}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1">
                <span className="truncate text-[10.5px] text-[var(--text-muted)]">
                  {c.parseError ? '解析异常' : c.exists ? '已发现配置' : '待创建'}
                </span>
                {c.exists && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenPath(c.configPath, true);
                    }}
                    title={`在访达中定位 ${c.configPath}`}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <FolderOpen className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <Card className="p-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <AppSearchField
            ariaLabel="搜索 MCP 名称、启动命令、URL、环境变量或备注"
            value={query}
            onChange={setQuery}
            placeholder="搜索 MCP 名称、启动命令、URL、环境变量或备注..."
            className="flex-1 max-w-md"
          />
          <AppTabs
            ariaLabel="按状态筛选 MCP 服务"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as 'all' | 'paused' | 'starred')}
            items={[
              { id: 'all', label: '全部状态' },
              { id: 'paused', label: '含已停用' },
              { id: 'starred', label: '仅星标' },
            ]}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-3">
          {(() => {
            const baseCats = savedCategories !== undefined ? savedCategories : DEFAULT_MCP_CATEGORIES;
            const visibleSet = new Set<string>(baseCats);
            for (const s of servers) {
              if (s.category) visibleSet.add(s.category);
            }
            const catList: Array<'全部' | McpCategory> = ['全部', ...Array.from(visibleSet)];
            return (
              <AppFilterPills
                ariaLabel="按分类筛选 MCP 服务"
                value={selectedCategory}
                onChange={(v) => setSelectedCategory(v as '全部' | McpCategory)}
                items={catList.map((cat) => ({
                  id: cat,
                  label: cat,
                  count:
                    cat === '全部'
                      ? servers.length
                      : servers.filter((s) => s.category === cat).length,
                }))}
              />
            );
          })()}
          {onUpdateCategories && (
            <Button variant="ghost" size="sm" onClick={() => setCatManagerOpen(true)}>
              <Pencil className="h-3 w-3" />
              管理分类
            </Button>
          )}
          {selectedClient !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedClient('all')}
              className="ml-auto text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              清除客户端筛选（当前：{clients.find((c) => c.id === selectedClient)?.label}）
            </button>
          )}
        </div>
      </Card>

      {/* Server Cards */}
      {loading && !snapshot ? (
        <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
          正在扫描本机 6 个 AI 客户端的 MCP 配置...
        </Card>
      ) : filteredServers.length === 0 ? (
        <EmptyState
          icon={<Plug className="h-5 w-5" />}
          title="当前筛选条件下暂无 MCP 服务"
          description="可清空筛选条件，或点右上角「新增 / 模板一键装」快速接入 shadcn / 21st.dev / Magic UI / Context7 等 MCP 数据库。"
          action={
            <Button variant="primary" size="sm" onClick={() => openAddModal('templates')}>
              <Sparkles className="h-3.5 w-3.5" />
              浏览精选 MCP 模板
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
          {filteredServers.map((srv) => (
            <Card key={srv.name} className="flex flex-col justify-between p-4">
              <div>
                {/* Card Top Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleStar(srv)}
                        title={srv.meta.starred ? '取消星标' : '设为星标置顶'}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--warning)] cursor-pointer"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            srv.meta.starred ? 'fill-[var(--warning)] text-[var(--warning)]' : ''
                          }`}
                        />
                      </button>
                      <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {srv.name}
                      </h3>
                      <Badge tone="accent">{srv.category}</Badge>
                      <Badge tone="neutral">
                        {srv.transport === 'stdio' ? (
                          <Terminal className="h-3 w-3" />
                        ) : (
                          <Globe className="h-3 w-3" />
                        )}
                        {srv.transport.toUpperCase()}
                      </Badge>
                      {srv.hasSecrets && (
                        <Badge tone="warning">
                          <Lock className="h-3 w-3" />
                          含脱敏密钥
                        </Badge>
                      )}
                    </div>
                    {srv.meta.note && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {srv.meta.note}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      title="跨客户端批量同步"
                      onClick={() => openSyncModal(srv)}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="编辑配置与备注"
                      onClick={() => openEditModal(srv)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="从指定客户端删除"
                      onClick={() => openDeleteModal(srv)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                {/* Command / URL Preview */}
                <div className="mt-2.5 rounded-[7px] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 font-mono text-[11.5px] text-[var(--text-secondary)] break-all">
                  {srv.transport === 'stdio' ? (
                    <span>
                      <strong className="text-[var(--text-primary)]">{srv.commandPreview}</strong>
                      {srv.argsPreview.length > 0 ? ` ${srv.argsPreview.join(' ')}` : ''}
                    </span>
                  ) : (
                    <span>{srv.urlPreview}</span>
                  )}
                </div>

                {/* Masked Env / Header Pills */}
                {(srv.envKeys.length > 0 || srv.headerKeys.length > 0) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {srv.envKeys.slice(0, 5).map((kv) => (
                      <span
                        key={kv.key}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
                      >
                        {kv.isSecret && <Lock className="h-2.5 w-2.5 text-[var(--warning)]" />}
                        {kv.key}={kv.masked}
                      </span>
                    ))}
                    {srv.envKeys.length > 5 && (
                      <span className="text-[10.5px] text-[var(--text-muted)] self-center">
                        +{srv.envKeys.length - 5} 项环境变量
                      </span>
                    )}
                    {srv.headerKeys.map((kv) => (
                      <span
                        key={kv.key}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
                      >
                        <Lock className="h-2.5 w-2.5 text-[var(--warning)]" />
                        Header {kv.key}: {kv.masked}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Per-Client Direct Toggle / Quick-Sync Matrix */}
              <div className="mt-3.5 border-t border-[var(--border-default)] pt-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>各客户端状态（点击已装项直接启停 · 点击未装项一键同步）</span>
                  <span className="tabular-nums">
                    已启用 {srv.enabledClients.length} / {clients.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {clients.map((c) => {
                    const inst = srv.instances[c.id];
                    const isBusy =
                      busyKey === `toggle:${srv.name}:${c.id}` ||
                      busyKey === `sync:${srv.name}:${c.id}`;

                    if (inst) {
                      const isEnabled = Boolean(inst.enabled);
                      return (
                        <Tip
                          key={c.id}
                          wrapTrigger
                          content={
                            isEnabled
                              ? `当前已在 ${c.label} 启用；切换开关即可停用（无损保留原配置）`
                              : `当前在 ${c.label} 已停用；切换开关即可恢复启用`
                          }
                        >
                          <div
                            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                              isEnabled
                                ? 'border-success/35 bg-success-soft text-success-soft-foreground'
                                : 'border-warning/40 bg-warning-soft text-warning-soft-foreground'
                            }`}
                          >
                            <AppSwitch
                              size="sm"
                              checked={isEnabled}
                              disabled={Boolean(busyKey)}
                              onChange={(next) => void handleToggle(srv.name, c.id, next)}
                              label={
                                <span className="text-[11.5px] font-medium">
                                  {isBusy ? '处理中...' : isEnabled ? c.label : `${c.label} · 停用`}
                                </span>
                              }
                            />
                          </div>
                        </Tip>
                      );
                    }

                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void handleQuickSync(srv, c.id)}
                        title={`尚未接入 ${c.label}；点击直接从 ${srv.primaryClientId} 一键同步过来`}
                        className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" />
                        {isBusy ? '同步中...' : c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Template / Edit Modal */}
      <Modal
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setEditServer(null);
        }}
        title={editServer ? `编辑 MCP 服务：${editServer.name}` : '新增 MCP 服务 / 精选模板一键装'}
        widthClass="max-w-2xl"
      >
        {!editServer && (
          <div className="mb-4 flex gap-2 border-b border-[var(--border-default)] pb-3">
            <Button
              variant={addTab === 'templates' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setAddTab('templates')}
            >
              <Sparkles className="h-3.5 w-3.5" />
              精选模板库（含 UI 数据库）
            </Button>
            <Button
              variant={addTab === 'custom' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setAddTab('custom')}
            >
              <Terminal className="h-3.5 w-3.5" />
              自定义 / 粘贴 JSON
            </Button>
          </div>
        )}

        {addTab === 'templates' && !editServer ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {templates.map((tpl) => {
                const selected = activeTemplate?.id === tpl.id;
                const alreadyInstalled = servers.find((s) => s.name === tpl.name);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => selectTemplate(tpl)}
                    className={`rounded-[8px] border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {tpl.title}
                      </span>
                      {alreadyInstalled && <Badge tone="success">已装 {alreadyInstalled.installedClients.length} 端</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                      {tpl.description}
                    </p>
                    <div className="mt-2 flex items-center gap-1.5">
                      <Badge tone="neutral">{tpl.category}</Badge>
                      <Badge tone="accent">{tpl.pricingNote}</Badge>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeTemplate && (
              <div className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {activeTemplate.title}（<span className="font-mono">{activeTemplate.name}</span>）
                    </div>
                    <div className="mt-1 font-mono text-xs text-[var(--text-muted)]">
                      {activeTemplate.command} {(activeTemplate.args || []).join(' ')}
                    </div>
                  </div>
                  {activeTemplate.docUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenUrl(activeTemplate.docUrl!)}
                    >
                      文档 <ExternalLink className="h-3 w-3" />
                    </Button>
                  )}
                </div>

                {(activeTemplate.requiredEnv || []).length > 0 && (
                  <div className="space-y-2">
                    {activeTemplate.requiredEnv!.map((req) => (
                      <div key={req.key}>
                        <label className={LABEL_CLASS}>
                          {req.label}（<span className="font-mono">{req.key}</span>）
                        </label>
                        <input
                          type="password"
                          value={tplEnvValues[req.key] || ''}
                          onChange={(e) =>
                            setTplEnvValues((prev) => ({ ...prev, [req.key]: e.target.value }))
                          }
                          placeholder={req.placeholder}
                          className={INPUT_CLASS}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label className={LABEL_CLASS}>选择要写入的客户端（可多选）</label>
                  <div className="flex flex-wrap gap-2">
                    {clients.map((c) => {
                      const checked = tplTargetClients.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setTplTargetClients((prev) => toggleClientInList(prev, c.id))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                            checked
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                    取消
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={submitting}
                    onClick={() => void handleInstallTemplate()}
                  >
                    {submitting ? '写入中...' : `一键安装到 ${tplTargetClients.length} 个客户端`}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmitCustomForm(e)} className="space-y-3.5">
            {!editServer && (
              <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">
                    快捷粘贴官方 JSON 配置片段（可选）
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleParseJsonSnippet}
                    disabled={!jsonPasteText.trim()}
                  >
                    解析自动填表
                  </Button>
                </div>
                <textarea
                  rows={3}
                  value={jsonPasteText}
                  onChange={(e) => setJsonPasteText(e.target.value)}
                  placeholder='粘贴如 {"mcpServers": {"shadcn": {"command": "npx", "args": ["-y", "shadcn@latest", "mcp"]}}}'
                  className={`${INPUT_CLASS} font-mono text-xs`}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS}>服务名称（唯一标识）</label>
                <input
                  value={formName}
                  disabled={Boolean(editServer)}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="例如：shadcn / context7 / figma"
                  className={`${INPUT_CLASS} font-mono disabled:opacity-60`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>传输协议</label>
                <AppSelect
                  ariaLabel="传输协议"
                  size="md"
                  fullWidth
                  value={formTransport}
                  onChange={(v) => setFormTransport(v as McpTransport)}
                  options={[
                    { value: 'stdio', label: 'stdio（本地命令行启动）' },
                    { value: 'http', label: 'HTTP / Streamable HTTP' },
                    { value: 'sse', label: 'SSE（Server-Sent Events）' },
                  ]}
                />
              </div>
            </div>

            {formTransport === 'stdio' ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS}>启动命令（command）</label>
                    <input
                      value={formCommand}
                      onChange={(e) => setFormCommand(e.target.value)}
                      placeholder="npx / node / uvx / 绝对路径"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>工作目录 cwd（可选）</label>
                    <input
                      value={formCwd}
                      onChange={(e) => setFormCwd(e.target.value)}
                      placeholder="留空默认继承"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLASS}>
                    启动参数 args（每行一个参数{editServer ? '；含 •••• 脱敏段若不改将保留原密钥' : ''}）
                  </label>
                  <textarea
                    rows={3}
                    value={formArgsText}
                    onChange={(e) => setFormArgsText(e.target.value)}
                    placeholder={'-y\nshadcn@latest\nmcp'}
                    className={`${INPUT_CLASS} font-mono text-xs`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>
                    环境变量 env（每行 KEY=VALUE{editServer ? '；含 •••• 项若不修改将自动保留原值' : ''}）
                  </label>
                  <textarea
                    rows={3}
                    value={formEnvText}
                    onChange={(e) => setFormEnvText(e.target.value)}
                    placeholder="API_KEY=your_key_here"
                    className={`${INPUT_CLASS} font-mono text-xs`}
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className={LABEL_CLASS}>服务端 URL</label>
                  <input
                    value={formUrl}
                    onChange={(e) => setFormUrl(e.target.value)}
                    placeholder="http://127.0.0.1:54345/mcp 或 https://..."
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>
                    请求头 Headers（每行 Header-Name: Value，可选）
                  </label>
                  <textarea
                    rows={3}
                    value={formHeadersText}
                    onChange={(e) => setFormHeadersText(e.target.value)}
                    placeholder="Authorization: Bearer your_token"
                    className={`${INPUT_CLASS} font-mono text-xs`}
                  />
                </div>
              </>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS}>业务分类</label>
                <AppSelect
                  ariaLabel="业务分类"
                  size="md"
                  fullWidth
                  value={formCategory}
                  onChange={(v) => setFormCategory(v as McpCategory)}
                  options={(savedCategories !== undefined ? savedCategories : DEFAULT_MCP_CATEGORIES).map((c) => ({
                    value: c,
                    label: c,
                  }))}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>备注说明（勿填密钥）</label>
                <input
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="用途说明或使用注意事项"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>写入目标客户端（支持多选批量写入）</label>
              <div className="flex flex-wrap gap-2">
                {clients.map((c) => {
                  const checked = formTargets.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setFormTargets((prev) => toggleClientInList(prev, c.id))}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        checked
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setAddOpen(false);
                  setEditServer(null);
                }}
              >
                取消
              </Button>
              <Button variant="primary" size="sm" type="submit" disabled={submitting}>
                {submitting
                  ? '写入中...'
                  : editServer
                    ? `保存并更新 ${formTargets.length} 个客户端`
                    : `写入 ${formTargets.length} 个客户端`}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Batch Cross-Client Sync Modal */}
      <Modal
        open={Boolean(syncServer)}
        onClose={() => setSyncServer(null)}
        title={`跨客户端同步：${syncServer?.name || ''}`}
      >
        {syncServer && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              同步操作在本地服务端直接完成原始配置拷贝与 JSON/TOML 格式互转（原环境变量与密钥会安全透传，不会明文经过浏览器），写入前自动备份目标配置文件。
            </p>
            <div>
              <label className={LABEL_CLASS}>选择来源客户端</label>
              <AppSelect
                ariaLabel="选择来源客户端"
                size="md"
                fullWidth
                value={syncSource}
                onChange={(v) => setSyncSource(v as McpClientId)}
                options={syncServer.installedClients.map((cid) => ({
                  value: cid,
                  label: clients.find((c) => c.id === cid)?.label || cid,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>选择要同步到的目标客户端</label>
              <div className="flex flex-wrap gap-2">
                {clients
                  .filter((c) => c.id !== syncSource)
                  .map((c) => {
                    const checked = syncTargets.includes(c.id);
                    const already = syncServer.installedClients.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSyncTargets((prev) => toggleClientInList(prev, c.id))}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                          checked
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                        {c.label}
                        {already ? '（覆盖更新）' : ''}
                      </button>
                    );
                  })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => setSyncServer(null)}>
                取消
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting || syncTargets.filter((x) => x !== syncSource).length === 0}
                onClick={() => void handleConfirmBatchSync()}
              >
                {submitting ? '同步中...' : '确认同步'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteServer)}
        onClose={() => setDeleteServer(null)}
        title={`移除 MCP 服务：${deleteServer?.name || ''}`}
      >
        {deleteServer && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              请选择要彻底移除 <strong>{deleteServer.name}</strong> 的客户端。删除前会自动将目标配置文件备份至{' '}
              <span className="font-mono">data/mcp-backups/</span>；如果只是临时不用，建议直接点击卡片上的客户端标签「停用」。
            </p>
            <div className="flex flex-wrap gap-2">
              {deleteServer.installedClients.map((cid) => {
                const checked = deleteTargets.includes(cid);
                const label = clients.find((c) => c.id === cid)?.label || cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setDeleteTargets((prev) => toggleClientInList(prev, cid))}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      checked
                        ? 'border-[var(--danger)] bg-[var(--danger)] text-white'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => setDeleteServer(null)}>
                取消
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={submitting || deleteTargets.length === 0}
                onClick={() => void handleConfirmDelete()}
              >
                {submitting ? '移除中...' : `确认从 ${deleteTargets.length} 个客户端移除`}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={catManagerOpen}
        onClose={() => setCatManagerOpen(false)}
        title="管理 MCP 分类"
        widthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              value={newCatDraft}
              onChange={(e) => setNewCatDraft(e.target.value)}
              className={INPUT_CLASS}
              placeholder="输入新分类名称..."
            />
            <Button
              variant="primary"
              disabled={!newCatDraft.trim() || catBusy || !onUpdateCategories}
              onClick={() => {
                if (!onUpdateCategories || !newCatDraft.trim()) return;
                const base = savedCategories !== undefined ? savedCategories : DEFAULT_MCP_CATEGORIES;
                setCatBusy(true);
                void onUpdateCategories(Array.from(new Set([...base, newCatDraft.trim()])))
                  .then(() => setNewCatDraft(''))
                  .finally(() => setCatBusy(false));
              }}
            >
              添加
            </Button>
          </div>
          <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] max-h-[260px] overflow-y-auto">
            {(savedCategories !== undefined ? savedCategories : DEFAULT_MCP_CATEGORIES).map((cat) => (
              <div key={cat} className="flex items-center justify-between px-3 py-2 text-xs">
                <span>{cat}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  ariaLabel={`删除 ${cat}`}
                  disabled={catBusy || !onUpdateCategories}
                  onClick={() => {
                    if (!onUpdateCategories) return;
                    const base = savedCategories !== undefined ? savedCategories : DEFAULT_MCP_CATEGORIES;
                    setCatBusy(true);
                    void onUpdateCategories(base.filter((c) => c !== cat))
                      .then(() => {
                        if (selectedCategory === cat) setSelectedCategory('全部');
                      })
                      .finally(() => setCatBusy(false));
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                </Button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)]">
            <Button
              variant="ghost"
              size="sm"
              disabled={catBusy || !onUpdateCategories}
              onClick={() => {
                if (!onUpdateCategories) return;
                setCatBusy(true);
                void onUpdateCategories(DEFAULT_MCP_CATEGORIES).finally(() => setCatBusy(false));
              }}
            >
              恢复默认
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setCatManagerOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>

      <AiOrganizeModal
        open={organizeOpen}
        domain="mcp"
        categories={savedCategories !== undefined ? savedCategories : DEFAULT_MCP_CATEGORIES}
        onClose={() => setOrganizeOpen(false)}
        onOpenAiSettings={() => {
          setOrganizeOpen(false);
          onOpenAiSettings?.();
        }}
        onApplied={async (count) => {
          await onRefresh();
          onNotify(`已完成 MCP 智能分类与备注更新（${count} 项）`);
        }}
      />
    </div>
  );
}
