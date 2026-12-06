import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Plug,
  Plus,
  Power,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  ExternalAiConfigResponse,
  ExternalAiScope,
  McpClientId,
  McpClientSummary,
} from '../../shared/types';
import { api } from '../lib/api';
import { AppAlert, AppCheckbox, AppTabs, Badge, Button, INPUT_CLASS, LABEL_CLASS, Modal } from './ui';

type AccessTab = 'mcp' | 'http';

export function ExternalAiAccessModal({
  open,
  onClose,
  onNotify,
  onOpenUrl,
}: {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onOpenUrl: (url: string) => void;
}) {
  const [tab, setTab] = useState<AccessTab>('mcp');
  const [config, setConfig] = useState<ExternalAiConfigResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // New token form
  const [tokenName, setTokenName] = useState('');
  const [tokenScopes, setTokenScopes] = useState<ExternalAiScope[]>([
    'personal_memory',
    'tasks_projects',
    'daily_digest',
    'relays',
  ]);
  const [createdPlaintext, setCreatedPlaintext] = useState<{
    name: string;
    token: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mcpClients, setMcpClients] = useState<McpClientSummary[]>([]);
  const [selectedMcpClients, setSelectedMcpClients] = useState<McpClientId[]>([]);
  const [installingMcp, setInstallingMcp] = useState(false);
  const [installReport, setInstallReport] = useState<{
    writtenClients: string[];
    failedClients: Array<{ id: McpClientId; error: string }>;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, hubRes] = await Promise.allSettled([
        api.getExternalAiConfig(),
        api.getMcpHub(),
      ]);
      if (cfgRes.status === 'fulfilled') {
        setConfig(cfgRes.value);
      } else {
        throw cfgRes.reason;
      }
      if (hubRes.status === 'fulfilled') {
        setMcpClients(hubRes.value.clients);
        setSelectedMcpClients((prev) =>
          prev.length > 0
            ? prev
            : hubRes.value.clients.filter((c) => c.exists).map((c) => c.id),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? `读取接入配置失败：${err.message}` : '读取接入配置失败');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (open) {
      setCreatedPlaintext(null);
      setInstallReport(null);
      void loadConfig();
    }
  }, [open, loadConfig]);

  async function handleInstallMcp() {
    if (selectedMcpClients.length === 0 || installingMcp) return;
    setInstallingMcp(true);
    setInstallReport(null);
    try {
      const res = await api.installStillwaterMcp(selectedMcpClients);
      setInstallReport(res);
      if (res.writtenClients.length > 0) {
        onNotify(`已写入 ${res.writtenClients.join('、')} 的 MCP 配置，重启对应客户端即可生效`);
      }
      if (res.failedClients.length > 0) {
        onNotify(`${res.failedClients.length} 个客户端写入失败，请查看提示`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? `安装 MCP 失败：${err.message}` : '安装 MCP 失败');
    } finally {
      setInstallingMcp(false);
    }
  }

  async function copyText(key: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(`已复制${label}`);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      onNotify('复制失败，请手动选中复制');
    }
  }

  async function toggleMcpScope(scope: ExternalAiScope) {
    if (!config || saving) return;
    const exists = config.mcpAllowedScopes.includes(scope);
    const next = exists
      ? config.mcpAllowedScopes.filter((s) => s !== scope)
      : [...config.mcpAllowedScopes, scope];
    setSaving(true);
    try {
      const updated = await api.updateExternalAiConfig({ mcpAllowedScopes: next });
      setConfig(updated);
      onNotify('已更新 MCP 授权范围（下次调用立即生效）');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新失败');
    } finally {
      setSaving(false);
    }
  }

  async function toggleHttpEnabled() {
    if (!config || saving) return;
    setSaving(true);
    try {
      const updated = await api.updateExternalAiConfig({ httpEnabled: !config.httpEnabled });
      setConfig(updated);
      onNotify(updated.httpEnabled ? '已开启只读 HTTP API' : '已暂停外部只读 HTTP API');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '操作失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenName.trim() || tokenScopes.length === 0 || saving) return;
    setSaving(true);
    try {
      const res = await api.createExternalAiToken({
        name: tokenName.trim(),
        scopes: tokenScopes,
      });
      setCreatedPlaintext({ name: res.token.name, token: res.plaintextToken });
      setTokenName('');
      await loadConfig();
      onNotify(`已创建只读令牌「${res.token.name}」，请立即复制保存`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '创建令牌失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleToken(id: string, enabled: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      await api.updateExternalAiToken(id, { enabled: !enabled });
      await loadConfig();
      onNotify(!enabled ? '已启用该令牌' : '已停用该令牌');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '操作失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteToken(id: string, name: string) {
    if (!window.confirm(`确定永久吊销只读令牌「${name}」吗？吊销后使用该令牌的 AI 将立刻失去访问权限。`)) {
      return;
    }
    setSaving(true);
    try {
      await api.deleteExternalAiToken(id);
      await loadConfig();
      onNotify(`已吊销令牌「${name}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '吊销失败');
    } finally {
      setSaving(false);
    }
  }

  const curlSample = config
    ? `curl -H "Authorization: Bearer ${createdPlaintext?.token || 'sw_ro_你的只读令牌'}" \\\n  "${config.httpBaseUrl}/overview"`
    : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="外部 AI 接入"
      widthClass="max-w-3xl"
      dialogClassName="h-[min(660px,84vh)]"
    >
      <div className="space-y-4">
        {/* Security Guarantee Banner */}
        <AppAlert
          status={config?.mcpAllowedScopes.includes('write_organize') ? 'warning' : 'success'}
          title={config?.mcpAllowedScopes.includes('write_organize') ? '已开启受控写入整理' : '只读安全访问'}
          description={
            config?.mcpAllowedScopes.includes('write_organize')
              ? '当前允许外部 MCP 写入或批量整理任务、备忘、书签与记忆（自动拦截敏感密钥）；关闭该项即可恢复纯只读。'
              : '所有接入默认均为只读，支持按模块授权，自动隐藏密钥与敏感信息。'
          }
        />

        {/* Mode Switch Tabs */}
        <div className="border-b border-[var(--border-default)] pb-2.5">
          <AppTabs
            ariaLabel="外部 AI 接入方式"
            value={tab}
            onChange={(v) => setTab(v as AccessTab)}
            items={[
              {
                id: 'mcp',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Plug className="h-3.5 w-3.5" />
                    本地 MCP Server（Claude / Cursor / Codex / Antigravity）
                  </span>
                ),
              },
              {
                id: 'http',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="h-3.5 w-3.5" />
                    本机只读 HTTP API（脚本 / n8n / Dify）
                  </span>
                ),
              },
            ]}
          />
        </div>

        {loading && !config ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">正在加载接入配置...</div>
        ) : !config ? (
          <div className="py-8 text-center text-xs text-[var(--danger)]">未能加载外部 AI 接入配置</div>
        ) : tab === 'mcp' ? (
          <div className="space-y-4">
            {/* MCP Allowed Scopes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  MCP 允许读取的模块范围（{config.mcpAllowedScopes.length}/{config.availableScopes.length}）
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  勾选变更即时生效，无需重启客户端；未开止水台网页也能独立读取
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {config.availableScopes.map((sc) => {
                  const checked = config.mcpAllowedScopes.includes(sc.id);
                  return (
                    <div
                      key={sc.id}
                      onClick={() => !saving && void toggleMcpScope(sc.id)}
                      className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35'
                          : 'border-[var(--border-default)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]/50'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        <AppCheckbox
                          checked={checked}
                          disabled={saving}
                          stopPropagation
                          onChange={() => void toggleMcpScope(sc.id)}
                          ariaLabel={sc.label}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)]">{sc.label}</div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                          {sc.description}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* MCP JSON Config Snippet */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  MCP 客户端配置片段（粘贴到 Claude Desktop / Cursor / Codex / Antigravity MCP 配置）
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyText('mcp-json', config.mcpConfigSnippet, 'MCP 配置 JSON')}
                >
                  {copiedKey === 'mcp-json' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'mcp-json' ? '已复制' : '复制 JSON'}
                </Button>
              </div>
              <pre className="max-h-48 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                {config.mcpConfigSnippet}
              </pre>
              <div className="text-[11px] text-[var(--text-muted)]">
                提示：也可通过环境变量 <code className="font-mono">STILLWATER_SCOPES=personal_memory,tasks_projects</code>{' '}
                给单个客户端进一步收紧可读范围（与上方勾选范围取交集）。
              </div>
            </div>

            {/* One-Click Install Stillwater MCP into Local Agents */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    一键安装到本机 Agent
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    自动写入选中客户端的本地 MCP 配置（仅添加 stillwater-deck，不覆盖已有服务）
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={selectedMcpClients.length === 0 || installingMcp}
                  onClick={() => void handleInstallMcp()}
                >
                  <Plug className="h-3.5 w-3.5" />
                  {installingMcp ? '正在写入...' : `一键安装 (${selectedMcpClients.length})`}
                </Button>
              </div>
              {mcpClients.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {mcpClients.map((client) => {
                    const active = selectedMcpClients.includes(client.id);
                    return (
                      <button
                        key={client.id}
                        type="button"
                        onClick={() =>
                          setSelectedMcpClients((prev) =>
                            prev.includes(client.id)
                              ? prev.filter((id) => id !== client.id)
                              : [...prev, client.id],
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45 text-[var(--accent)] font-medium'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span>{client.label}</span>
                        {client.exists && (
                          <span className="rounded bg-emerald-500/15 px-1 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                            已安装
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-muted)]">
                  暂未发现本地 Agent 配置，也可复制上方 JSON 手动粘贴。
                </div>
              )}
              {installReport && (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 text-[11px] space-y-1">
                  {installReport.writtenClients.length > 0 && (
                    <div className="text-emerald-700 dark:text-emerald-300">
                      已写入：{installReport.writtenClients.join('、')}（重启对应客户端生效）
                    </div>
                  )}
                  {installReport.failedClients.map((f) => (
                    <div key={f.id} className="text-[var(--danger)]">
                      {f.id} 写入失败：{f.error}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Prompt Examples */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                常用协同指令示例（点击复制）
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {[
                  {
                    key: 'prompt-organize',
                    label: '整理分类书签',
                    text: '通过 stillwater-deck 读取我的网址导航，帮我归纳未分类书签并调用 stillwater_batch_organize 写回分类。',
                  },
                  {
                    key: 'prompt-capture',
                    label: '沉淀任务与备忘',
                    text: '把刚才讨论的待办和结论，分别通过 stillwater_upsert_task 和 stillwater_upsert_memo 记录到止水台。',
                  },
                ].map((ex) => (
                  <button
                    key={ex.key}
                    type="button"
                    onClick={() => void copyText(ex.key, ex.text, ex.label)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 text-left text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] cursor-pointer"
                  >
                    <span className="truncate">{ex.text}</span>
                    {copiedKey === ex.key ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* HTTP Master Toggle & OpenAPI */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <span>只读 HTTP 接口总开关</span>
                  <Badge tone={config.httpEnabled ? 'success' : 'neutral'}>
                    {config.httpEnabled ? '已开启' : '已暂停'}
                  </Badge>
                </div>
                <div className="font-mono text-[11px] text-[var(--text-muted)]">
                  Base URL: {config.httpBaseUrl}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onOpenUrl(config.openApiUrl)}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  OpenAPI Schema
                </Button>
                <Button
                  size="sm"
                  variant={config.httpEnabled ? 'secondary' : 'primary'}
                  disabled={saving}
                  onClick={() => void toggleHttpEnabled()}
                >
                  <Power className="h-3.5 w-3.5" />
                  {config.httpEnabled ? '暂停接口' : '启用接口'}
                </Button>
              </div>
            </div>

            {/* Newly Created One-Time Plaintext Token Callout */}
            {createdPlaintext && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    新只读令牌「{createdPlaintext.name}」已生成（仅展示一次，关闭后不可再看明文）
                  </span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void copyText('new-token', createdPlaintext.token, '只读令牌')}
                  >
                    {copiedKey === 'new-token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    复制令牌
                  </Button>
                </div>
                <div className="break-all rounded bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]">
                  {createdPlaintext.token}
                </div>
              </div>
            )}

            {/* Create New Token Form */}
            <form
              onSubmit={(e) => void handleCreateToken(e)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-3"
            >
              <div className="text-xs font-semibold text-[var(--text-primary)]">新建只读访问令牌</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={tokenName}
                  onChange={(e) => setTokenName(e.target.value)}
                  placeholder="用途名称（例如：n8n 日报同步 / 本地脚本 / Dify Agent）"
                  className={`${INPUT_CLASS} flex-1 min-w-[220px]`}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!tokenName.trim() || tokenScopes.length === 0 || saving}
                >
                  <Plus className="h-3.5 w-3.5" />
                  生成令牌
                </Button>
              </div>
              <div>
                <div className={LABEL_CLASS}>该令牌允许读取的模块</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {config.availableScopes.map((sc) => {
                    const active = tokenScopes.includes(sc.id);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() =>
                          setTokenScopes((prev) =>
                            prev.includes(sc.id) ? prev.filter((x) => x !== sc.id) : [...prev, sc.id]
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </form>

            {/* Existing Tokens List */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                已签发的只读令牌（{config.tokens.length}）
              </div>
              {config.tokens.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-default)] py-5 text-center text-xs text-[var(--text-muted)]">
                  尚未创建 HTTP 只读令牌；在上方填写名称并勾选权限即可生成。
                </div>
              ) : (
                <div className="space-y-2">
                  {config.tokens.map((tok) => (
                    <div
                      key={tok.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span className="font-medium text-[var(--text-primary)]">{tok.name}</span>
                          <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                            {tok.prefix}
                          </code>
                          <Badge tone={tok.enabled ? 'success' : 'neutral'}>
                            {tok.enabled ? '启用中' : '已停用'}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-muted)]">
                          <span>已调用 {tok.callCount} 次</span>
                          {tok.lastUsedAt && <span>· 最近调用 {tok.lastUsedAt.slice(0, 16).replace('T', ' ')}</span>}
                          <span>· 权限：{tok.scopes.join(', ')}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={saving}
                          onClick={() => void handleToggleToken(tok.id, tok.enabled)}
                        >
                          {tok.enabled ? '停用' : '启用'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={saving}
                          onClick={() => void handleDeleteToken(tok.id, tok.name)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          吊销
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick curl example */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">快速调用示例</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyText('curl-sample', curlSample, 'curl 示例')}
                >
                  {copiedKey === 'curl-sample' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  复制命令
                </Button>
              </div>
              <pre className="overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                {curlSample}
              </pre>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
