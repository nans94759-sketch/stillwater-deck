import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileKey2,
  FolderKey,
  FolderOpen,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AccountRecord,
  AccountStatus,
  ApiVaultCategory,
  ApiVaultItem,
  ApiVaultOwner,
  ApiVaultSnapshot,
  VaultApp,
  VaultCapabilities,
} from '../../shared/types';
import { detectSuspectedSecret } from '../../shared/secretGuard';
import { daysUntil, formatShortDate } from '../lib/format';
import {
  AppFilterPills,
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

type AccountsTab = 'all' | 'vault' | 'accounts';

const STATUS_META: Record<
  AccountStatus,
  { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }
> = {
  active: { label: '正常使用', tone: 'success' },
  expiring: { label: '即将到期', tone: 'warning' },
  free: { label: '免费版', tone: 'neutral' },
  paused: { label: '已停用', tone: 'danger' },
};

const VAULT_LABEL: Record<VaultApp, string> = {
  passwords: 'Apple 密码',
  keychain: '钥匙串访问',
  '1password': '1Password',
  bitwarden: 'Bitwarden',
  other: '本地接口目录 / 其他',
};

const OWNER_META: Record<
  ApiVaultOwner,
  { label: string; tone: 'accent' | 'warning' | 'neutral' }
> = {
  personal: { label: '个人', tone: 'accent' },
  company: { label: '公司', tone: 'warning' },
  shared: { label: '通用', tone: 'neutral' },
};

const VAULT_CATEGORIES: Array<'全部' | ApiVaultCategory> = [
  '全部',
  'AI 大模型',
  '生图与音视频',
  '云主机与存储',
  '代码与监控',
];

const EMPTY_ACCOUNT: Omit<AccountRecord, 'id' | 'updatedAt'> = {
  platform: '',
  category: 'AI 服务',
  identifier: '',
  loginUrl: '',
  vaultApp: 'passwords',
  vaultHint: '',
  status: 'active',
  renewalDate: '',
  costNote: '',
  note: '',
};

function shortenHome(fullPath: string): string {
  return fullPath.replace(/^\/Users\/[^/]+/, '~');
}

function badgeToneForCredential(label: string): 'accent' | 'warning' | 'success' | 'neutral' {
  if (label === 'PEM 私钥' || label === '恢复码') return 'warning';
  if (label === '.env 凭证' || label === 'JSON 凭证' || label === 'CSV 密钥') return 'accent';
  if (label === '含文档') return 'success';
  return 'neutral';
}

export function AccountsModule({
  accounts,
  apiVault,
  loadingApiVault,
  vaultCapabilities,
  onRefreshApiVault,
  onCreate,
  onUpdate,
  onDelete,
  onOpenVault,
  onOpenPath,
  onOpenUrl,
  onOpenMcpHub,
  onNotify,
}: {
  accounts: AccountRecord[];
  apiVault: ApiVaultSnapshot | null;
  loadingApiVault: boolean;
  vaultCapabilities: VaultCapabilities;
  onRefreshApiVault: () => Promise<void>;
  onCreate: (item: Omit<AccountRecord, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<AccountRecord>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onOpenVault: (vault: VaultApp) => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onOpenUrl: (url: string) => void;
  onOpenMcpHub?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<AccountsTab>('all');
  const [query, setQuery] = useState('');
  const [accountCategory, setAccountCategory] = useState('全部');
  const [vaultOwner, setVaultOwner] = useState<'all' | ApiVaultOwner>('all');
  const [vaultCategory, setVaultCategory] = useState<'全部' | ApiVaultCategory>('全部');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AccountRecord | null>(null);
  const [form, setForm] = useState(EMPTY_ACCOUNT);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const vaultItems = apiVault?.items ?? [];

  const vaultOwnerCounts = useMemo(() => {
    let personal = 0;
    let company = 0;
    let shared = 0;
    for (const item of vaultItems) {
      if (item.owner === 'personal') personal += 1;
      else if (item.owner === 'company') company += 1;
      else shared += 1;
    }
    return { personal, company, shared };
  }, [vaultItems]);

  const linkedAccountLookup = useMemo(() => {
    const names = new Set<string>();
    const paths = new Set<string>();
    for (const acc of accounts) {
      names.add(acc.platform.trim().toLowerCase());
      if (acc.note) paths.add(acc.note);
      if (acc.vaultHint) paths.add(acc.vaultHint);
    }
    return { names, paths };
  }, [accounts]);

  const accountCategories = useMemo(() => {
    const set = new Set<string>(['全部']);
    for (const a of accounts) set.add(a.category);
    return Array.from(set);
  }, [accounts]);

  const filteredVaultItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vaultItems.filter((item) => {
      if (vaultOwner !== 'all' && item.owner !== vaultOwner) return false;
      if (vaultCategory !== '全部' && item.category !== vaultCategory) return false;
      if (q) {
        const matchName = item.name.toLowerCase().includes(q);
        const matchCat = item.category.toLowerCase().includes(q);
        const matchOwner = OWNER_META[item.owner].label.includes(q);
        const matchFile = item.files.some((fn) => fn.toLowerCase().includes(q));
        const matchBadge = item.credentialBadges.some((b) => b.toLowerCase().includes(q));
        if (!matchName && !matchCat && !matchOwner && !matchFile && !matchBadge) {
          return false;
        }
      }
      return true;
    });
  }, [vaultItems, vaultOwner, vaultCategory, query]);

  const filteredAccounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accounts.filter((a) => {
      if (accountCategory !== '全部' && a.category !== accountCategory) return false;
      if (
        q &&
        !a.platform.toLowerCase().includes(q) &&
        !a.identifier.toLowerCase().includes(q) &&
        !a.category.toLowerCase().includes(q) &&
        !a.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [accounts, accountCategory, query]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_ACCOUNT);
    setFormError('');
    setModalOpen(true);
  }

  function openCreateFromVault(item: ApiVaultItem) {
    setEditing(null);
    setForm({
      ...EMPTY_ACCOUNT,
      platform: item.name,
      category: item.category,
      vaultApp: 'other',
      vaultHint: `本地接口目录：${item.name}`,
      status: 'active',
      note: `归属：${OWNER_META[item.owner].label}｜本地目录：${item.path}`,
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(acc: AccountRecord) {
    setEditing(acc);
    setForm({
      platform: acc.platform,
      category: acc.category,
      identifier: acc.identifier,
      loginUrl: acc.loginUrl,
      vaultApp: acc.vaultApp,
      vaultHint: acc.vaultHint,
      status: acc.status,
      renewalDate: acc.renewalDate,
      costNote: acc.costNote,
      note: acc.note,
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!form.platform.trim()) return;

    const suspected = detectSuspectedSecret([
      form.platform,
      form.identifier,
      form.vaultHint,
      form.costNote,
      form.note,
    ]);
    if (suspected) {
      setFormError(
        `安全拦截：检测到疑似敏感凭证（${suspected}）。此处仅记录非敏感索引，密码/API Key 请存放在 Apple 密码、钥匙串或本地接口目录。`
      );
      return;
    }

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

  async function copyText(text: string, label: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`已复制${label}`);
    } catch {
      onNotify('复制失败');
    }
  }

  const showVaultSection = activeTab === 'all' || activeTab === 'vault';
  const showAccountsSection = activeTab === 'all' || activeTab === 'accounts';

  return (
    <div className="space-y-5">
      <SectionHeader
        title="账号台账"
        description="统一管理平台账号、订阅续费日与本地「接口」凭证目录索引；一键唤起访达或系统密码管理器，严禁在此保存或读取明文密钥。"
        action={
          <>
            {onOpenMcpHub && (
              <Button variant="secondary" onClick={onOpenMcpHub}>
                MCP 接口中心 →
              </Button>
            )}
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              新增账号台账
            </Button>
          </>
        }
      />

      {/* Security & Vault Launcher Bar */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-subtle)]">
        <div className="flex items-start gap-2.5 max-w-2xl">
          <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-[var(--success)] mt-0.5" />
          <div className="text-xs leading-5 text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)]">零明文密码策略：</span>
            本地接口凭证库仅扫描目录名、文件名与更新时间，
            <span className="font-medium text-[var(--text-primary)]">绝不读取任何密钥或文件内容</span>
            ；平台台账前后端均开启敏感密钥自动拦截。查看真实密钥请直达本地目录或唤起系统密码库：
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {apiVault?.sourceFound && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenPath(apiVault.rootPath, false)}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              打开接口总目录
            </Button>
          )}
          {vaultCapabilities.passwordsApp && (
            <Button variant="secondary" size="sm" onClick={() => onOpenVault('passwords')}>
              <Lock className="h-3.5 w-3.5" />
              打开 Apple 密码
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => onOpenVault('keychain')}>
            <KeyRound className="h-3.5 w-3.5" />
            打开钥匙串访问
          </Button>
          {vaultCapabilities.onePassword && (
            <Button variant="secondary" size="sm" onClick={() => onOpenVault('1password')}>
              1Password
            </Button>
          )}
          {vaultCapabilities.bitwarden && (
            <Button variant="secondary" size="sm" onClick={() => onOpenVault('bitwarden')}>
              Bitwarden
            </Button>
          )}
        </div>
      </Card>

      {/* Top View Tabs + Shared Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AppTabs
          ariaLabel="切换账号台账与本地接口视图"
          value={activeTab}
          onChange={(v) => setActiveTab(v as AccountsTab)}
          items={[
            { id: 'all', label: `全部 (${vaultItems.length + accounts.length})` },
            { id: 'vault', label: `本地接口凭证库 (${vaultItems.length})` },
            { id: 'accounts', label: `平台账号台账 (${accounts.length})` },
          ]}
        />

        <AppSearchField
          ariaLabel="搜索接口目录、文件名、平台账号或备注"
          value={query}
          onChange={setQuery}
          placeholder="搜索接口目录、文件名、平台账号或备注..."
          className="w-full max-w-sm"
        />
      </div>

      {/* Section 1: Local API Vault (接口文件夹只读索引) */}
      {showVaultSection && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  本地接口凭证库
                </h2>
                <Badge tone="neutral">{vaultItems.length} 项</Badge>
                <span className="text-xs text-[var(--text-muted)]">
                  个人 {vaultOwnerCounts.personal} · 公司 {vaultOwnerCounts.company} · 通用{' '}
                  {vaultOwnerCounts.shared}
                </span>
              </div>
              {apiVault && (
                <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {shortenHome(apiVault.rootPath)}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void onRefreshApiVault()}
                disabled={loadingApiVault}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingApiVault ? 'animate-spin' : ''}`}
                />
                {loadingApiVault ? '扫描中...' : '刷新目录'}
              </Button>
            </div>
          </div>

          {/* Owner + Category Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AppFilterPills
              ariaLabel="按归属筛选接口目录"
              value={vaultOwner}
              onChange={(v) => setVaultOwner(v as 'all' | ApiVaultOwner)}
              items={[
                { id: 'all', label: '全部归属', count: vaultItems.length },
                { id: 'personal', label: '个人', count: vaultOwnerCounts.personal },
                { id: 'company', label: '公司', count: vaultOwnerCounts.company },
                { id: 'shared', label: '通用', count: vaultOwnerCounts.shared },
              ]}
            />

            <AppFilterPills
              ariaLabel="按接口分类筛选"
              value={vaultCategory}
              onChange={(v) => setVaultCategory(v as '全部' | ApiVaultCategory)}
              items={VAULT_CATEGORIES.map((cat) => ({ id: cat, label: cat }))}
            />
          </div>

          {!apiVault || !apiVault.sourceFound ? (
            <EmptyState
              icon={<FolderKey className="h-5 w-5" />}
              title="未检测到本地接口目录"
              description={
                apiVault
                  ? `未找到目录：${apiVault.rootPath}`
                  : '正在扫描本地接口目录元数据...'
              }
              action={
                <Button variant="secondary" onClick={() => void onRefreshApiVault()}>
                  重新扫描
                </Button>
              }
            />
          ) : filteredVaultItems.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[var(--text-muted)]">
              当前筛选条件下没有匹配的本地接口目录或凭证文件
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredVaultItems.map((item) => {
                const ownerMeta = OWNER_META[item.owner];
                const isLinked =
                  linkedAccountLookup.names.has(item.name.trim().toLowerCase()) ||
                  Array.from(linkedAccountLookup.paths).some((text) => text.includes(item.path));
                const visibleFiles = item.files.slice(0, 6);
                const hiddenFileCount = Math.max(0, item.fileCount - visibleFiles.length);

                return (
                  <Card key={item.id} className="p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                            {item.kind === 'dir' ? (
                              <FolderKey className="h-4 w-4" />
                            ) : (
                              <FileKey2 className="h-4 w-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-sm font-semibold text-[var(--text-primary)] break-all">
                                {item.name}
                              </h3>
                              <Badge tone={ownerMeta.tone}>{ownerMeta.label}</Badge>
                              <Badge tone="neutral">{item.category}</Badge>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-muted)]">
                              <span>
                                {item.kind === 'dir' ? `${item.fileCount} 个文件` : '独立文件'}
                              </span>
                              <span>·</span>
                              <span className="tabular-nums">
                                更新于 {formatShortDate(item.updatedAt)}
                              </span>
                              {isLinked && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 text-[var(--success)] font-medium">
                                    <CheckCircle2 className="h-3 w-3" />
                                    已建台账
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {item.credentialBadges.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.credentialBadges.map((badge) => (
                            <Badge key={badge} tone={badgeToneForCredential(badge)}>
                              {badge}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {visibleFiles.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibleFiles.map((fn) => {
                            const targetPath =
                              item.kind === 'dir' ? `${item.path}/${fn}` : item.path;
                            return (
                              <button
                                key={fn}
                                type="button"
                                onClick={() => onOpenPath(targetPath, false)}
                                title={`点击打开：${fn}`}
                                className="max-w-full truncate rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--accent)] transition-colors cursor-pointer"
                              >
                                {fn}
                              </button>
                            );
                          })}
                          {hiddenFileCount > 0 && (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              +{hiddenFileCount} 项
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onOpenPath(item.path, item.kind === 'file')}
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          访达打开
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void copyText(item.path, `目录路径：${item.name}`)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          复制路径
                        </Button>
                        {item.docFilePath && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onOpenPath(item.docFilePath!, false)}
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            查看说明
                          </Button>
                        )}
                      </div>

                      {!isLinked && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openCreateFromVault(item)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          转为台账
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 2: Manual Platform Accounts Ledger */}
      {showAccountsSection && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">平台账号台账</h2>
              <Badge tone="neutral">{accounts.length} 条</Badge>
            </div>

            <AppFilterPills
              ariaLabel="按平台账号分类筛选"
              value={accountCategory}
              onChange={setAccountCategory}
              items={accountCategories.map((cat) => ({ id: cat, label: cat }))}
            />
          </div>

          {filteredAccounts.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="暂无匹配的平台账号台账"
              description="记录你常用的 AI 服务、云平台、开发账号与续费周期，不再遗忘到期日。"
              action={
                <Button variant="primary" onClick={openCreate}>
                  新增账号台账
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredAccounts.map((acc) => {
                const leftDays = daysUntil(acc.renewalDate);
                const expiringSoon = leftDays !== null && leftDays <= 14;

                return (
                  <Card key={acc.id} className="p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                              {acc.platform}
                            </h3>
                            <Badge tone="neutral">{acc.category}</Badge>
                            <Badge tone={STATUS_META[acc.status].tone}>
                              {STATUS_META[acc.status].label}
                            </Badge>
                          </div>
                          {acc.identifier && (
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                              <span className="truncate font-mono">{acc.identifier}</span>
                              <button
                                type="button"
                                onClick={() => void copyText(acc.identifier, `账号标识：${acc.identifier}`)}
                                title="复制账号名"
                                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(acc)}
                            ariaLabel="编辑账号"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void onDelete(acc.id)}
                            ariaLabel="删除账号"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                          </Button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span>凭证位置：{VAULT_LABEL[acc.vaultApp]}</span>
                        {acc.vaultHint && <span>检索词：{acc.vaultHint}</span>}
                        {acc.costNote && <span>费用：{acc.costNote}</span>}
                      </div>

                      {acc.renewalDate && (
                        <div className="flex items-center gap-1.5 text-xs">
                          {expiringSoon && (
                            <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning)]" />
                          )}
                          <span
                            className={`tabular-nums ${
                              expiringSoon
                                ? 'font-medium text-[var(--warning)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            续费 / 到期日：{acc.renewalDate}
                            {leftDays !== null &&
                              (leftDays < 0
                                ? `（已过期 ${Math.abs(leftDays)} 天）`
                                : `（剩余 ${leftDays} 天）`)}
                          </span>
                        </div>
                      )}

                      {acc.note && (
                        <p className="text-xs text-[var(--text-secondary)] break-all">{acc.note}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                      <div className="flex items-center gap-2">
                        {acc.loginUrl && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onOpenUrl(acc.loginUrl)}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            打开登录页
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onOpenVault(acc.vaultApp)}
                        >
                          <Lock className="h-3.5 w-3.5" />
                          唤起 {VAULT_LABEL[acc.vaultApp]}
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      <Modal
        open={modalOpen}
        title={editing ? '编辑账号台账' : '新增账号台账'}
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
              <label className={LABEL_CLASS} htmlFor="acc-platform">
                平台 / 服务名称 *
              </label>
              <input
                id="acc-platform"
                required
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
                className={INPUT_CLASS}
                placeholder="例如：GitHub / Cloudflare / OpenAI"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-cat">
                分类
              </label>
              <input
                id="acc-cat"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={INPUT_CLASS}
                placeholder="AI 大模型 / 生图与音视频 / 云主机与存储 / 订阅"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-id">
                登录账号标识（邮箱 / 用户名）
              </label>
              <input
                id="acc-id"
                value={form.identifier}
                onChange={(e) => setForm({ ...form, identifier: e.target.value })}
                className={INPUT_CLASS}
                placeholder="仅写用户名或邮箱，勿填密码"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-url">
                控制台 / 登录网址
              </label>
              <input
                id="acc-url"
                type="url"
                value={form.loginUrl}
                onChange={(e) => setForm({ ...form, loginUrl: e.target.value })}
                className={INPUT_CLASS}
                placeholder="https://..."
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-vault">
                密码存放位置
              </label>
              <AppSelect
                id="acc-vault"
                ariaLabel="密码管理工具"
                size="md"
                fullWidth
                value={form.vaultApp}
                onChange={(v) => setForm({ ...form, vaultApp: v as VaultApp })}
                options={[
                  { value: 'passwords', label: 'Apple 密码 (Passwords.app)' },
                  { value: 'keychain', label: 'macOS 钥匙串访问' },
                  { value: '1password', label: '1Password' },
                  { value: 'bitwarden', label: 'Bitwarden' },
                  { value: 'other', label: '本地接口目录 / 其他密码库' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-hint">
                密码库条目检索提示
              </label>
              <input
                id="acc-hint"
                value={form.vaultHint}
                onChange={(e) => setForm({ ...form, vaultHint: e.target.value })}
                className={INPUT_CLASS}
                placeholder="例如：Apple 密码搜索关键词或本地目录名"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-status">
                账号状态
              </label>
              <AppSelect
                id="acc-status"
                ariaLabel="账号状态"
                size="md"
                fullWidth
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v as AccountStatus })}
                options={[
                  { value: 'active', label: '正常使用' },
                  { value: 'expiring', label: '即将到期' },
                  { value: 'free', label: '免费版' },
                  { value: 'paused', label: '已停用' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-renew">
                续费 / 到期日
              </label>
              <input
                id="acc-renew"
                type="date"
                value={form.renewalDate}
                onChange={(e) => setForm({ ...form, renewalDate: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="acc-cost">
                订阅费用说明
              </label>
              <input
                id="acc-cost"
                value={form.costNote}
                onChange={(e) => setForm({ ...form, costNote: e.target.value })}
                className={INPUT_CLASS}
                placeholder="如：¥148/月"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="acc-note">
              非敏感备注（用途、绑定方式、账单说明）
            </label>
            <textarea
              id="acc-note"
              rows={2}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '保存中...' : '保存台账'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
