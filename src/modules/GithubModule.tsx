import { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitFork,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Star,
  Terminal,
  UserCheck,
} from 'lucide-react';
import type {
  GithubAccountMeta,
  GithubAccountSummary,
  GithubAccountsSnapshot,
  GithubRepoItem,
} from '../../shared/types';
import {
  AppAlert,
  AppCheckbox,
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

type RepoVisibilityFilter = 'all' | 'private' | 'public';
type RepoRelationFilter = 'all' | 'owner' | 'collab';
type RepoLocalFilter = 'all' | 'cloned' | 'remote_only';
type RepoSortKey = 'pushed' | 'name' | 'stars';

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Python: '#3572A5',
  Go: '#00ADD8',
  Rust: '#dea584',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Java: '#b07219',
  HTML: '#e34c26',
  CSS: '#563d7c',
  Vue: '#41b883',
  Shell: '#89e051',
  Dart: '#00B4AB',
  'C++': '#f34b7d',
  'C#': '#178600',
};

function formatRelativeTime(iso?: string): string {
  if (!iso) return '未知';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `${Math.floor(days / 30)} 个月前`;
  return `${Math.floor(days / 365)} 年前`;
}

function formatSizeKb(kb: number): string {
  if (!kb || kb <= 0) return '0 KB';
  if (kb >= 1024 * 1024) return `${(kb / (1024 * 1024)).toFixed(1)} GB`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb} KB`;
}

function formatCheckedAt(iso?: string): string {
  if (!iso) return '未刷新';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`;
}

function getPermissionLabel(repo: GithubRepoItem): { label: string; tone: 'accent' | 'success' | 'neutral' } {
  if (repo.permissions.admin) return { label: 'Admin', tone: 'accent' };
  if (repo.permissions.maintain || repo.permissions.push) return { label: '可推送', tone: 'success' };
  return { label: '只读', tone: 'neutral' };
}

export function GithubModule({
  snapshot,
  loading,
  switchingLogin,
  onRefresh,
  onSwitchAccount,
  onOpenLoginTerminal,
  onLoginWithToken,
  onUpdateAccountMeta,
  onLogoutAccount,
  onApplyLocalRepoIdentity,
  onOpenUrl,
  onOpenPath,
  onNotify,
}: {
  snapshot: GithubAccountsSnapshot | null;
  loading: boolean;
  switchingLogin: string | null;
  onRefresh: () => Promise<void>;
  onSwitchAccount: (
    login: string,
    options?: { syncGitIdentity?: boolean; gitName?: string; gitEmail?: string }
  ) => Promise<void>;
  onOpenLoginTerminal: () => Promise<void>;
  onLoginWithToken: (payload: {
    token: string;
    label?: string;
    gitName?: string;
    gitEmail?: string;
    note?: string;
  }) => Promise<void>;
  onUpdateAccountMeta: (login: string, meta: GithubAccountMeta) => Promise<void>;
  onLogoutAccount: (login: string) => Promise<void>;
  onApplyLocalRepoIdentity: (repoPath: string, gitName: string, gitEmail: string) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const [selectedTab, setSelectedTab] = useState<string>('all'); // 'all' | 'unlinked' | accountLogin
  const [syncGitOnSwitch, setSyncGitOnSwitch] = useState(true);
  const [query, setQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<RepoVisibilityFilter>('all');
  const [relationFilter, setRelationFilter] = useState<RepoRelationFilter>('all');
  const [localFilter, setLocalFilter] = useState<RepoLocalFilter>('all');
  const [sortBy, setSortBy] = useState<RepoSortKey>('pushed');
  const [unlinkedOwnerFilter, setUnlinkedOwnerFilter] = useState<string>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [applyingRepoPath, setApplyingRepoPath] = useState<string | null>(null);

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState<'oauth' | 'token'>('oauth');
  const [tokenInput, setTokenInput] = useState('');
  const [addLabel, setAddLabel] = useState('');
  const [addGitName, setAddGitName] = useState('');
  const [addGitEmail, setAddGitEmail] = useState('');
  const [addNote, setAddNote] = useState('');
  const [submittingToken, setSubmittingToken] = useState(false);
  const [addError, setAddError] = useState('');

  const [editingAccount, setEditingAccount] = useState<GithubAccountSummary | null>(null);
  const [metaLabel, setMetaLabel] = useState('');
  const [metaGitName, setMetaGitName] = useState('');
  const [metaGitEmail, setMetaGitEmail] = useState('');
  const [metaNote, setMetaNote] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState('');

  const [logoutTarget, setLogoutTarget] = useState<GithubAccountSummary | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const accounts = snapshot?.accounts ?? [];
  const repos = snapshot?.repos ?? [];
  const unlinkedRepos = snapshot?.unlinkedLocalRepos ?? [];
  const gitStatus = snapshot?.gitStatus;

  const accountByLogin = useMemo(() => {
    const m = new Map<string, GithubAccountSummary>();
    for (const a of accounts) {
      m.set(a.login.toLowerCase(), a);
    }
    return m;
  }, [accounts]);

  // Unique repo count across accounts (deduplicated by fullName for global metrics)
  const totals = useMemo(() => {
    const uniqueFullNames = new Set<string>();
    let privateCount = 0;
    let clonedCount = 0;
    for (const r of repos) {
      const key = r.fullName.toLowerCase();
      if (uniqueFullNames.has(key)) continue;
      uniqueFullNames.add(key);
      if (r.private) privateCount += 1;
      if (r.localMatches.length > 0) clonedCount += 1;
    }
    return {
      totalRepos: uniqueFullNames.size,
      privateCount,
      clonedCount,
    };
  }, [repos]);

  const filteredRepos = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = repos.filter((r) => {
      if (selectedTab !== 'all' && selectedTab !== 'unlinked') {
        if (r.accountLogin.toLowerCase() !== selectedTab.toLowerCase()) return false;
      }
      if (visibilityFilter === 'private' && !r.private) return false;
      if (visibilityFilter === 'public' && r.private) return false;
      if (relationFilter === 'owner' && r.relation !== 'owner') return false;
      if (relationFilter === 'collab' && r.relation === 'owner') return false;
      if (localFilter === 'cloned' && r.localMatches.length === 0) return false;
      if (localFilter === 'remote_only' && r.localMatches.length > 0) return false;
      if (q) {
        const hay = [
          r.fullName,
          r.description,
          r.language,
          r.accountLogin,
          r.defaultBranch,
          ...r.localMatches.map((m) => `${m.folderName} ${m.path} ${m.branch}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'name') {
      sorted.sort((a, b) => a.fullName.localeCompare(b.fullName));
    } else if (sortBy === 'stars') {
      sorted.sort(
        (a, b) =>
          b.stargazersCount - a.stargazersCount || (b.pushedAt || '').localeCompare(a.pushedAt || '')
      );
    } else {
      sorted.sort((a, b) => (b.pushedAt || '').localeCompare(a.pushedAt || ''));
    }
    return sorted;
  }, [repos, selectedTab, visibilityFilter, relationFilter, localFilter, query, sortBy]);

  const unlinkedOwners = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of unlinkedRepos) {
      counts.set(r.ownerLogin, (counts.get(r.ownerLogin) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [unlinkedRepos]);

  const filteredUnlinked = useMemo(() => {
    const q = query.trim().toLowerCase();
    return unlinkedRepos.filter((r) => {
      if (unlinkedOwnerFilter !== 'all' && r.ownerLogin !== unlinkedOwnerFilter) return false;
      if (q) {
        const hay = `${r.fullName} ${r.folderName} ${r.localPath} ${r.branch}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unlinkedRepos, unlinkedOwnerFilter, query]);

  async function copyText(key: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(`已复制：${label}`);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onNotify('复制失败，请检查剪贴板权限');
    }
  }

  function openEditModal(acc: GithubAccountSummary) {
    setEditingAccount(acc);
    setMetaLabel(acc.meta.label || '');
    setMetaGitName(acc.meta.gitName || acc.name || acc.login);
    setMetaGitEmail(acc.meta.gitEmail || acc.email || '');
    setMetaNote(acc.meta.note || '');
    setMetaError('');
  }

  async function handleSaveMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    setSavingMeta(true);
    setMetaError('');
    try {
      await onUpdateAccountMeta(editingAccount.login, {
        label: metaLabel.trim(),
        gitName: metaGitName.trim(),
        gitEmail: metaGitEmail.trim(),
        note: metaNote.trim(),
      });
      setEditingAccount(null);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleTokenSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) {
      setAddError('请粘贴 GitHub Personal Access Token');
      return;
    }
    setSubmittingToken(true);
    setAddError('');
    try {
      await onLoginWithToken({
        token: tokenInput.trim(),
        label: addLabel.trim() || undefined,
        gitName: addGitName.trim() || undefined,
        gitEmail: addGitEmail.trim() || undefined,
        note: addNote.trim() || undefined,
      });
      setTokenInput('');
      setAddLabel('');
      setAddGitName('');
      setAddGitEmail('');
      setAddNote('');
      setAddModalOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : '接入账号失败');
    } finally {
      setSubmittingToken(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="GitHub 账号与项目监控"
        description="统一管理本机多 GitHub 账号一键切换（同步 gh CLI 与 git HTTPS 凭证），实时盘点每个账号下的私有/公开仓库与本地克隆状态。"
        action={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading}
              onClick={() => void onRefresh()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? '同步中...' : '刷新监控'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setAddError('');
                setAddMode('oauth');
                setAddModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              接入新账号
            </Button>
          </>
        }
      />

      {/* Global Active Identity Status Banner */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <GitBranch className="h-4 w-4 text-[var(--accent)]" />
              当前终端生效身份
            </span>
            {gitStatus?.gitEffectiveLogin ? (
              <Badge tone="success">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                @{gitStatus.gitEffectiveLogin}
              </Badge>
            ) : (
              <Badge tone="warning">未检测到生效账号</Badge>
            )}
            <Badge tone="neutral">
              凭证通道：
              {gitStatus?.credentialHelperMode === 'gh'
                ? 'gh CLI'
                : gitStatus?.credentialHelperMode === 'osxkeychain'
                  ? 'macOS 钥匙串'
                  : '自定义'}
            </Badge>
            <span className="text-[var(--text-muted)]">
              git 全局提交：
              <code className="ml-1 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]">
                {gitStatus?.gitUserName || '未设置'}
                {gitStatus?.gitUserEmail ? ` <${gitStatus.gitUserEmail}>` : ''}
              </code>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <AppCheckbox
              checked={syncGitOnSwitch}
              onChange={setSyncGitOnSwitch}
              label="切换时同步全局 git user.name / email"
            />
            <span className="tabular-nums text-[11px]">
              更新于 {formatCheckedAt(snapshot?.checkedAt)}
              {snapshot?.fromCache ? '（缓存）' : ''}
            </span>
          </div>
        </div>

        {gitStatus?.hasIdentityWarning && gitStatus.warningMessage && (
          <AppAlert
            status="warning"
            title="Git 身份提示"
            description={gitStatus.warningMessage}
          />
        )}

        {/* Summary Strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-2 border-t border-[var(--border-default)]">
          <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">已识别 GitHub 账号</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {accounts.length}
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">监控仓库总数</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {totals.totalRepos}
              <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                私有 {totals.privateCount}
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">已关联本地克隆</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {totals.clonedCount}
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
            <div className="text-[11px] text-[var(--text-muted)]">本地未纳管仓库</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
              {unlinkedRepos.length}
            </div>
          </div>
        </div>
      </Card>

      {/* Account Switcher Cards */}
      {accounts.length === 0 ? (
        <EmptyState
          icon={<GitBranch className="h-5 w-5" />}
          title={loading ? '正在探测本机 GitHub 账号与仓库...' : '未检测到已登录的 GitHub 账号'}
          description="点击右上角「接入新账号」通过浏览器 OAuth 或 PAT 接入，凭证仅保存在本机系统钥匙串中。"
          action={
            !loading && (
              <Button variant="primary" size="sm" onClick={() => setAddModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                立即接入账号
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {accounts.map((acc) => {
            const isSwitching = switchingLogin === acc.login;
            const onlyKeychain = acc.sources.includes('osxkeychain') && !acc.sources.includes('gh');
            const isSelectedTab =
              selectedTab.toLowerCase() === acc.login.toLowerCase();

            return (
              <Card
                key={acc.login}
                className={`p-4 flex flex-col justify-between gap-3.5 transition-colors ${
                  acc.gitEffective
                    ? 'border-[var(--accent-border)] ring-1 ring-[var(--accent-border)]'
                    : ''
                }`}
              >
                <div className="space-y-3">
                  {/* Account Header */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      {acc.avatarUrl ? (
                        <img
                          src={acc.avatarUrl}
                          alt={acc.login}
                          className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-default)] object-cover bg-[var(--bg-subtle)]"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-sm font-semibold text-[var(--accent)]">
                          {acc.login.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            @{acc.login}
                          </span>
                          {acc.meta.label && <Badge tone="accent">{acc.meta.label}</Badge>}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                          {[acc.name, acc.meta.gitEmail || acc.email].filter(Boolean).join(' · ') ||
                            `ID ${acc.id ?? '-'}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {acc.gitEffective ? (
                        <Badge tone="success">
                          <CheckCircle2 className="h-3 w-3" />
                          当前生效
                        </Badge>
                      ) : onlyKeychain ? (
                        <Badge tone="warning">仅钥匙串</Badge>
                      ) : (
                        <Badge tone="neutral">已纳管</Badge>
                      )}
                      {acc.authState === 'error' && <Badge tone="danger">鉴权异常</Badge>}
                    </div>
                  </div>

                  {acc.authError && (
                    <div className="rounded-md bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
                      {acc.authError}
                    </div>
                  )}

                  {/* Per-account Stats */}
                  <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-[var(--bg-subtle)] p-2 text-center">
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">仓库</div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                        {acc.repoCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">私有</div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                        {acc.privateRepoCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">已克隆</div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                        {acc.localClonedCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">7日活跃</div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                        {acc.recentActive7dCount}
                      </div>
                    </div>
                  </div>

                  {/* Metadata & Scopes */}
                  <div className="space-y-1 text-[11px] text-[var(--text-muted)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>来源：</span>
                      {acc.sources.includes('gh') && (
                        <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          gh CLI
                        </span>
                      )}
                      {acc.sources.includes('osxkeychain') && (
                        <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          macOS 钥匙串
                        </span>
                      )}
                      {acc.scopes.length > 0 && (
                        <span className="truncate text-[10px] opacity-80">
                          · {acc.scopes.slice(0, 4).join(', ')}
                        </span>
                      )}
                    </div>
                    {(acc.meta.gitName || acc.meta.gitEmail) && (
                      <div className="truncate">
                        提交身份：{acc.meta.gitName || '-'}
                        {acc.meta.gitEmail ? ` <${acc.meta.gitEmail}>` : ''}
                      </div>
                    )}
                    {acc.meta.note && (
                      <div className="line-clamp-2 text-[var(--text-secondary)]">{acc.meta.note}</div>
                    )}
                  </div>
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-default)]">
                  <div className="flex items-center gap-1.5">
                    {!acc.gitEffective ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={Boolean(switchingLogin)}
                        onClick={() =>
                          void onSwitchAccount(acc.login, {
                            syncGitIdentity: syncGitOnSwitch,
                          })
                        }
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {isSwitching
                          ? '切换中...'
                          : onlyKeychain
                            ? '纳管并切换'
                            : '切到此账号'}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={Boolean(switchingLogin)}
                        onClick={() =>
                          void onSwitchAccount(acc.login, {
                            syncGitIdentity: true,
                          })
                        }
                        title="确认 gh 与 git 凭证一致，并按预设同步全局 git user.name/email"
                      >
                        <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                        {isSwitching ? '同步中...' : '当前使用中'}
                      </Button>
                    )}

                    <Button
                      variant={isSelectedTab ? 'secondary' : 'ghost'}
                      size="sm"
                      onClick={() =>
                        setSelectedTab((prev) =>
                          prev.toLowerCase() === acc.login.toLowerCase() ? 'all' : acc.login
                        )
                      }
                    >
                      看项目 ({acc.repoCount})
                    </Button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(acc)}
                      title="配置标签、Git 提交身份与备注"
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenUrl(acc.htmlUrl)}
                      title="在浏览器打开 GitHub 主页"
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    {acc.sources.includes('gh') && (
                      <button
                        type="button"
                        onClick={() => setLogoutTarget(acc)}
                        title="从 gh CLI 移除该账号登录"
                        className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Repository Monitoring Section */}
      <Card className="p-4 space-y-4">
        {/* Account Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-3">
          <AppTabs
            ariaLabel="切换 GitHub 账号与本地未纳管仓库"
            value={
              selectedTab === 'all' || selectedTab === 'unlinked'
                ? selectedTab
                : accounts.find((a) => a.login.toLowerCase() === selectedTab.toLowerCase())?.login ?? 'all'
            }
            onChange={setSelectedTab}
            items={[
              { id: 'all', label: `全部已纳管账号 (${repos.length})` },
              ...accounts.map((acc) => ({
                id: acc.login,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {acc.gitEffective && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    )}
                    <span>@{acc.login}</span>
                    <span className="tabular-nums opacity-70">({acc.repoCount})</span>
                  </span>
                ),
              })),
              {
                id: 'unlinked',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <FolderGit2 className="h-3.5 w-3.5" />
                    <span>本地未纳管仓库 ({unlinkedRepos.length})</span>
                  </span>
                ),
              },
            ]}
          />
        </div>

        {/* Filter Controls */}
        {selectedTab !== 'unlinked' ? (
          <div className="flex flex-wrap items-center gap-2">
            <AppSearchField
              ariaLabel="搜索仓库名、描述、语言或本地目录"
              value={query}
              onChange={setQuery}
              placeholder="搜索仓库名、描述、语言或本地目录..."
              className="flex-1 min-w-[200px] max-w-sm"
            />

            <AppSelect
              ariaLabel="可见性筛选"
              size="sm"
              value={visibilityFilter}
              onChange={(v) => setVisibilityFilter(v as RepoVisibilityFilter)}
              className="min-w-[116px]"
              options={[
                { value: 'all', label: '全部可见性' },
                { value: 'private', label: '仅私有库' },
                { value: 'public', label: '仅公开库' },
              ]}
            />

            <AppSelect
              ariaLabel="归属筛选"
              size="sm"
              value={relationFilter}
              onChange={(v) => setRelationFilter(v as RepoRelationFilter)}
              className="min-w-[120px]"
              options={[
                { value: 'all', label: '自有 + 协作' },
                { value: 'owner', label: '仅账号自有' },
                { value: 'collab', label: '仅协作 / 组织' },
              ]}
            />

            <AppSelect
              ariaLabel="本地状态筛选"
              size="sm"
              value={localFilter}
              onChange={(v) => setLocalFilter(v as RepoLocalFilter)}
              className="min-w-[132px]"
              options={[
                { value: 'all', label: '全部本地状态' },
                { value: 'cloned', label: '已克隆到本地' },
                { value: 'remote_only', label: '仅远端（未克隆）' },
              ]}
            />

            <AppSelect
              ariaLabel="排序方式"
              size="sm"
              value={sortBy}
              onChange={(v) => setSortBy(v as RepoSortKey)}
              className="min-w-[116px]"
              options={[
                { value: 'pushed', label: '按最近推送' },
                { value: 'name', label: '按名称' },
                { value: 'stars', label: '按 Star 数' },
              ]}
            />

            <span className="ml-auto text-xs tabular-nums text-[var(--text-muted)]">
              显示 {filteredRepos.length} 个项目
            </span>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <AppSearchField
                ariaLabel="搜索未纳管的本地 GitHub 仓库或 Owner"
                value={query}
                onChange={setQuery}
                placeholder="搜索未纳管的本地 GitHub 仓库或 Owner..."
                className="flex-1 min-w-[200px] max-w-sm"
              />
              <span className="text-xs text-[var(--text-muted)]">
                工作区中检测到的其他 GitHub 仓库（含其他未登录账号及克隆的开源项目）
              </span>
            </div>
            {unlinkedOwners.length > 0 && (
              <AppFilterPills
                ariaLabel="按 Owner 筛选未纳管仓库"
                value={unlinkedOwnerFilter}
                onChange={(v) => setUnlinkedOwnerFilter((prev) => (v !== 'all' && prev === v ? 'all' : v))}
                items={[
                  { id: 'all', label: '全部 Owner', count: unlinkedRepos.length },
                  ...unlinkedOwners.slice(0, 16).map(([owner, count]) => ({
                    id: owner,
                    label: `@${owner}`,
                    count,
                  })),
                ]}
              />
            )}
          </div>
        )}

        {/* Repo List Body */}
        {selectedTab !== 'unlinked' ? (
          filteredRepos.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              当前筛选条件下没有匹配的 GitHub 项目。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)]">
              {filteredRepos.map((repo) => {
                const perm = getPermissionLabel(repo);
                const acc = accountByLogin.get(repo.accountLogin.toLowerCase());
                const cloneKey = `clone-${repo.accountLogin}-${repo.id}`;
                const cloneCmd = `git clone ${repo.cloneUrl}`;

                return (
                  <div
                    key={`${repo.accountLogin}-${repo.id}`}
                    className="py-3.5 first:pt-1 last:pb-1 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenUrl(repo.htmlUrl)}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer text-left break-all"
                          >
                            {repo.fullName}
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                          </button>

                          {repo.private ? (
                            <Badge tone="warning">
                              <Lock className="h-3 w-3" />
                              私有
                            </Badge>
                          ) : (
                            <Badge tone="neutral">
                              <Globe className="h-3 w-3" />
                              公开
                            </Badge>
                          )}

                          <Badge tone={perm.tone}>{perm.label}</Badge>

                          {selectedTab === 'all' && (
                            <Badge tone="neutral">@{repo.accountLogin}</Badge>
                          )}

                          {repo.relation !== 'owner' && (
                            <Badge tone="neutral">
                              {repo.relation === 'org' ? '组织' : '协作'}
                            </Badge>
                          )}
                          {repo.fork && (
                            <Badge tone="neutral">
                              <GitFork className="h-3 w-3" />
                              Fork
                            </Badge>
                          )}
                          {repo.archived && (
                            <Badge tone="danger">
                              <Archive className="h-3 w-3" />
                              已归档
                            </Badge>
                          )}
                        </div>

                        {repo.description && (
                          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                            {repo.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                          {repo.language && (
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor:
                                    LANGUAGE_COLORS[repo.language] || 'var(--accent)',
                                }}
                              />
                              {repo.language}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 font-mono">
                            <GitBranch className="h-3 w-3" />
                            {repo.defaultBranch}
                          </span>
                          <span className="tabular-nums">
                            更新于 {formatRelativeTime(repo.pushedAt)}
                          </span>
                          {repo.stargazersCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              <Star className="h-3 w-3" />
                              {repo.stargazersCount}
                            </span>
                          )}
                          {repo.openIssuesCount > 0 && (
                            <span className="tabular-nums">Issues {repo.openIssuesCount}</span>
                          )}
                          <span className="tabular-nums">{formatSizeKb(repo.sizeKb)}</span>
                        </div>
                      </div>

                      {/* Quick Clone / Open Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void copyText(cloneKey, cloneCmd, `clone ${repo.fullName}`)
                          }
                        >
                          {copiedKey === cloneKey ? (
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          复制 Clone
                        </Button>
                      </div>
                    </div>

                    {/* Local Clone Link Bar */}
                    {repo.localMatches.length > 0 ? (
                      <div className="space-y-1.5">
                        {repo.localMatches.map((m) => {
                          const targetName = acc?.meta.gitName || acc?.name || acc?.login || '';
                          const targetEmail = acc?.meta.gitEmail || acc?.email || '';
                          const canBindLocal =
                            !m.readonlyProtected &&
                            Boolean(targetName || targetEmail) &&
                            (m.localGitUserName !== targetName ||
                              (Boolean(targetEmail) && m.localGitUserEmail !== targetEmail));

                          return (
                            <div
                              key={m.path}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--success)]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  已克隆
                                </span>
                                <span className="font-medium text-[var(--text-primary)]">
                                  {m.folderName}
                                </span>
                                <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                                  {m.branch}
                                </span>
                                {m.dirtyCount > 0 && (
                                  <Badge tone="warning">{m.dirtyCount} 处未提交</Badge>
                                )}
                                {m.localGitUserName && (
                                  <span className="text-[11px] text-[var(--text-muted)]">
                                    本仓作者：{m.localGitUserName}
                                    {m.localGitUserEmail ? ` <${m.localGitUserEmail}>` : ''}
                                  </span>
                                )}
                                {m.hasEmbeddedCredential && (
                                  <Badge tone="danger">
                                    <ShieldAlert className="h-3 w-3" />
                                    Remote URL 含内嵌凭证
                                  </Badge>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {canBindLocal && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={applyingRepoPath === m.path}
                                    onClick={async () => {
                                      setApplyingRepoPath(m.path);
                                      try {
                                        await onApplyLocalRepoIdentity(
                                          m.path,
                                          targetName,
                                          targetEmail
                                        );
                                      } finally {
                                        setApplyingRepoPath(null);
                                      }
                                    }}
                                    title={`仅为此本地目录设置 git config --local user.name=${targetName}${targetEmail ? ` user.email=${targetEmail}` : ''}`}
                                  >
                                    <UserCheck className="h-3.5 w-3.5" />
                                    {applyingRepoPath === m.path ? '写入中...' : '绑定本仓身份'}
                                  </Button>
                                )}
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => onOpenPath(m.path, false)}
                                >
                                  <FolderOpen className="h-3.5 w-3.5" />
                                  打开目录
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-[11px] text-[var(--text-muted)]">
                        本地工作区未检测到克隆目录（仅远端）
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : filteredUnlinked.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            没有未纳管的本地 GitHub 仓库。
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-default)]">
            {filteredUnlinked.map((item) => (
              <div
                key={`${item.fullName}-${item.localPath}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenUrl(`https://github.com/${item.fullName}`)}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      {item.fullName}
                      <ExternalLink className="h-3 w-3 opacity-60" />
                    </button>
                    <Badge tone="neutral">{item.folderName}</Badge>
                    <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                      {item.branch}
                    </span>
                    {item.dirtyCount > 0 && (
                      <Badge tone="warning">{item.dirtyCount} 处未提交</Badge>
                    )}
                    {item.hasEmbeddedCredential && (
                      <Badge tone="danger">
                        <ShieldAlert className="h-3 w-3" />
                        Remote URL 含内嵌凭证
                      </Badge>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-[var(--text-muted)]">
                    {item.localPath}
                    {item.lastCommitAt ? ` · 最近提交 ${formatRelativeTime(item.lastCommitAt)}` : ''}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenPath(item.localPath, false)}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  打开目录
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Add Account Modal */}
      <Modal
        open={addModalOpen}
        title="接入新 GitHub 账号"
        onClose={() => setAddModalOpen(false)}
        widthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--bg-subtle)] p-1">
            <button
              type="button"
              onClick={() => {
                setAddMode('oauth');
                setAddError('');
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                addMode === 'oauth'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              浏览器 OAuth 登录（推荐）
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMode('token');
                setAddError('');
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                addMode === 'token'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              通过 Personal Access Token
            </button>
          </div>

          {addMode === 'oauth' ? (
            <div className="space-y-3 text-xs text-[var(--text-secondary)]">
              <p className="leading-relaxed">
                将调用本机 Terminal 运行{' '}
                <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px]">
                  gh auth login --hostname github.com --git-protocol https --web
                </code>
                ，通过 GitHub 官方浏览器授权，Token 直接加密写入 macOS 系统钥匙串，不落盘明文。
              </p>
              <ol className="list-decimal list-inside space-y-1 text-[var(--text-muted)]">
                <li>点击下方按钮打开终端并按回车，在浏览器中登录目标 GitHub 账号</li>
                <li>完成浏览器一次性验证码授权</li>
                <li>回到止水台点击「刷新监控」，即可在列表中切换并查看该账号仓库</li>
              </ol>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setAddModalOpen(false)}>
                  取消
                </Button>
                <Button
                  variant="primary"
                  onClick={async () => {
                    await onOpenLoginTerminal();
                    setAddModalOpen(false);
                  }}
                >
                  <Terminal className="h-3.5 w-3.5" />
                  在终端打开 OAuth 登录
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleTokenSubmit} className="space-y-3">
              <div>
                <label className={LABEL_CLASS} htmlFor="gh-pat-input">
                  GitHub Personal Access Token（需勾选 repo 权限）
                </label>
                <input
                  id="gh-pat-input"
                  type="password"
                  autoComplete="off"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="ghp_... 或 github_pat_..."
                  className={INPUT_CLASS}
                />
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  安全说明：Token 仅通过内存管道写入本机 <code className="text-[10px]">gh</code>{' '}
                  系统钥匙串，不会存入 <code className="text-[10px]">data/store.json</code> 或前端缓存。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS} htmlFor="gh-add-label">
                    用途标签（可选）
                  </label>
                  <input
                    id="gh-add-label"
                    value={addLabel}
                    onChange={(e) => setAddLabel(e.target.value)}
                    placeholder="如：主力开发 / 公司项目"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="gh-add-name">
                    Git 提交名 user.name（可选）
                  </label>
                  <input
                    id="gh-add-name"
                    value={addGitName}
                    onChange={(e) => setAddGitName(e.target.value)}
                    placeholder="留空默认用 GitHub 名称"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div>
                <label className={LABEL_CLASS} htmlFor="gh-add-email">
                  Git 提交邮箱 user.email（可选）
                </label>
                <input
                  id="gh-add-email"
                  value={addGitEmail}
                  onChange={(e) => setAddGitEmail(e.target.value)}
                  placeholder="用于切换账号时自动同步 commit 邮箱"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className={LABEL_CLASS} htmlFor="gh-add-note">
                  备注（非敏感）
                </label>
                <input
                  id="gh-add-note"
                  value={addNote}
                  onChange={(e) => setAddNote(e.target.value)}
                  placeholder="该账号负责的业务或协作说明"
                  className={INPUT_CLASS}
                />
              </div>

              {addError && (
                <div className="rounded-md bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                  {addError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setAddModalOpen(false)}>
                  取消
                </Button>
                <Button type="submit" variant="primary" disabled={submittingToken}>
                  <KeyRound className="h-3.5 w-3.5" />
                  {submittingToken ? '验证并写入钥匙串...' : '验证并接入'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* Edit Account Metadata Modal */}
      <Modal
        open={Boolean(editingAccount)}
        title={editingAccount ? `配置 @${editingAccount.login} 身份与备注` : '配置账号'}
        onClose={() => setEditingAccount(null)}
        widthClass="max-w-md"
      >
        <form onSubmit={handleSaveMeta} className="space-y-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="gh-meta-label">
              用途标签
            </label>
            <input
              id="gh-meta-label"
              value={metaLabel}
              onChange={(e) => setMetaLabel(e.target.value)}
              placeholder="如：个人主号 / 数字员工 / 公司项目"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="gh-meta-name">
              切换时同步的 git user.name
            </label>
            <input
              id="gh-meta-name"
              value={metaGitName}
              onChange={(e) => setMetaGitName(e.target.value)}
              placeholder="如：octocat"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="gh-meta-email">
              切换时同步的 git user.email
            </label>
            <input
              id="gh-meta-email"
              value={metaGitEmail}
              onChange={(e) => setMetaGitEmail(e.target.value)}
              placeholder="如：name@example.com"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="gh-meta-note">
              备注（严禁填写密码或 Token）
            </label>
            <textarea
              id="gh-meta-note"
              rows={2}
              value={metaNote}
              onChange={(e) => setMetaNote(e.target.value)}
              placeholder="记录该账号的用途、主要仓库或协作者信息"
              className={INPUT_CLASS}
            />
          </div>

          {metaError && (
            <div className="rounded-md bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {metaError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditingAccount(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingMeta}>
              {savingMeta ? '保存中...' : '保存配置'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Logout Modal */}
      <Modal
        open={Boolean(logoutTarget)}
        title="从 gh CLI 移除账号登录"
        onClose={() => setLogoutTarget(null)}
        widthClass="max-w-sm"
      >
        {logoutTarget && (
          <div className="space-y-4 text-xs text-[var(--text-secondary)]">
            <p className="leading-relaxed">
              确认将 <strong className="text-[var(--text-primary)]">@{logoutTarget.login}</strong>{' '}
              从本机 <code className="rounded bg-[var(--bg-subtle)] px-1 py-0.5">gh CLI</code>{' '}
              退出登录吗？这不会删除 GitHub 远端仓库或本地代码目录，以后随时可以重新登录。
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setLogoutTarget(null)}>
                取消
              </Button>
              <Button
                variant="danger"
                disabled={loggingOut}
                onClick={async () => {
                  setLoggingOut(true);
                  try {
                    await onLogoutAccount(logoutTarget.login);
                    setLogoutTarget(null);
                  } finally {
                    setLoggingOut(false);
                  }
                }}
              >
                {loggingOut ? '退出中...' : '确认退出'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
