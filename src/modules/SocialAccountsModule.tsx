import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Grid2x2,
  KeyRound,
  LayoutGrid,
  Lock,
  Monitor,
  Pencil,
  Pin,
  Plus,
  ShieldCheck,
  Smartphone,
  Table as TableIcon,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  SocialAccount,
  SocialAccountRole,
  SocialAccountStatus,
  SocialLoginApp,
  SocialRegion,
  SocialVaultStatus,
  VaultApp,
} from '../../shared/types';
import { detectSuspectedSecret } from '../../shared/secretGuard';
import {
  DEFAULT_SOCIAL_PROJECTS,
  SOCIAL_LOGIN_APP_META,
  SOCIAL_PLATFORM_PRESETS,
  SOCIAL_ROLE_META,
  SOCIAL_STATUS_META,
  computeFollowerDelta,
  computePostingHealth,
  findPlatformPreset,
  formatFollowerCount,
  maskPhoneIfPlain,
  parseBatchSocialText,
  type SocialAccountDraft,
} from '../../shared/socialCatalog';
import { api } from '../lib/api';
import {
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
import { SocialPlatformIcon } from '../components/SocialPlatformIcon';
import {
  SocialVaultSecretModal,
  SocialVaultUnlockModal,
  type VaultUnlockModalMode,
} from './social/SocialVaultModal';

type ViewMode = 'matrix' | 'cards' | 'table';
type QuickHealthFilter = 'all' | 'active' | 'overdue' | 'issues';

const IMPORT_TEMPLATE = [
  '平台\t项目\t昵称\t账号ID\t角色\t状态\t登录环境\t绑定手机\t绑定邮箱\t实名主体\t粉丝数\t更新周期\t备注',
  '小红书\t产品官号\t品牌官方号\t@brand_official\t主号\t正常运营\tChrome Profile 1\t138****5678\t\t公司主体\t2400\t3\t图文干货主阵地',
  'YouTube\t个人IP\t个人创作号\t@creator_notes\t主号\t正常运营\tChrome Profile 2\t\tops@example.com\t个人\t850\t7\t海外英文内容频道',
].join('\n');

function createEmptyDraft(overrides?: Partial<SocialAccountDraft>): SocialAccountDraft {
  const firstPreset = SOCIAL_PLATFORM_PRESETS[0];
  return {
    platform: firstPreset.id,
    platformLabel: firstPreset.label,
    region: firstPreset.region,
    project: DEFAULT_SOCIAL_PROJECTS[0],
    role: 'matrix',
    nickname: '',
    handle: '',
    profileUrl: '',
    studioUrl: firstPreset.defaultStudioUrl,
    status: 'active',
    loginApp: 'chrome',
    loginProfile: '',
    bindPhone: '',
    bindEmail: '',
    realNameHolder: '',
    vaultApp: 'passwords',
    vaultHint: '',
    cadenceDays: 7,
    lastPostedAt: '',
    followers: null,
    followerHistory: [],
    tags: [],
    note: '',
    pinned: false,
    ...overrides,
  };
}

function formatLoginEnvText(acc: Pick<SocialAccount, 'loginApp' | 'loginProfile'>): string {
  const base = SOCIAL_LOGIN_APP_META[acc.loginApp]?.label ?? '默认环境';
  if (!acc.loginProfile) return base;
  if (acc.loginApp === 'mobile' || acc.loginApp === 'fingerprint' || acc.loginApp === 'other') {
    return acc.loginProfile;
  }
  return `${base} · ${acc.loginProfile}`;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function SocialAccountsModule({
  accounts,
  savedProjects,
  embedded = false,
  onUpdateProjects,
  onRenameProject,
  onCreate,
  onUpdate,
  onCheckin,
  onDelete,
  onBatchUpdate,
  onBatchDelete,
  onImport,
  onOpenVault,
  onOpenUrl,
  onNotify,
}: {
  accounts: SocialAccount[];
  savedProjects?: string[];
  embedded?: boolean;
  onUpdateProjects?: (next: string[]) => Promise<void>;
  onRenameProject?: (oldName: string, newName: string) => Promise<void>;
  onCreate: (item: SocialAccountDraft) => Promise<void>;
  onUpdate: (id: string, patch: Partial<SocialAccount>) => Promise<void>;
  onCheckin: (id: string, payload?: { postedAt?: string; followers?: number | null }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onBatchUpdate: (
    ids: string[],
    patch: Partial<
      Pick<
        SocialAccount,
        'project' | 'status' | 'role' | 'loginApp' | 'loginProfile' | 'cadenceDays' | 'pinned'
      >
    >
  ) => Promise<void>;
  onBatchDelete: (ids: string[]) => Promise<void>;
  onImport: (items: SocialAccountDraft[], skipDuplicates: boolean) => Promise<{ createdCount: number; skipped: number }>;
  onOpenVault: (vault: VaultApp) => void;
  onOpenUrl: (
    url: string,
    options?: { browserApp?: SocialLoginApp; browserProfile?: string }
  ) => void;
  onNotify: (msg: string) => void;
}) {
  const [viewMode, setViewMode] = useState<ViewMode>(accounts.length > 0 ? 'cards' : 'matrix');
  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('全部');
  const [regionFilter, setRegionFilter] = useState<'all' | SocialRegion>('all');
  const [platformFilter, setPlatformFilter] = useState('全部');
  const [statusFilter, setStatusFilter] = useState<'all' | SocialAccountStatus>('all');
  const [healthFilter, setHealthFilter] = useState<QuickHealthFilter>('all');

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SocialAccount | null>(null);
  const [form, setForm] = useState<SocialAccountDraft>(createEmptyDraft());
  const [tagsDraft, setTagsDraft] = useState('');
  const [followersDraft, setFollowersDraft] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Project manager modal state
  const [projectManagerOpen, setProjectManagerOpen] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState('');
  const [editingProjectName, setEditingProjectName] = useState<string | null>(null);
  const [renameProjectDraft, setRenameProjectDraft] = useState('');
  const [projectBusy, setProjectBusy] = useState(false);

  // Batch selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchProject, setBatchProject] = useState('');
  const [batchStatus, setBatchStatus] = useState<'' | SocialAccountStatus>('');
  const [batchLoginApp, setBatchLoginApp] = useState<'' | SocialLoginApp>('');
  const [batchLoginProfile, setBatchLoginProfile] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);

  // Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);

  // Encrypted Social Credential Vault state
  const [vaultStatus, setVaultStatus] = useState<SocialVaultStatus | null>(null);
  const [vaultUnlockOpen, setVaultUnlockOpen] = useState(false);
  const [vaultUnlockMode, setVaultUnlockMode] = useState<VaultUnlockModalMode>('unlock');
  const [pendingVaultAccount, setPendingVaultAccount] = useState<SocialAccount | null>(null);
  const [activeVaultAccount, setActiveVaultAccount] = useState<SocialAccount | null>(null);
  const [vaultRemainingSec, setVaultRemainingSec] = useState(0);
  const [vaultLockoutSec, setVaultLockoutSec] = useState(0);
  const [lockingVault, setLockingVault] = useState(false);

  // Matrix cell detail panel selection
  const [selectedMatrixCell, setSelectedMatrixCell] = useState<{
    project: string;
    platformId: string;
    platformLabel: string;
  } | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const refreshVaultStatus = useCallback(async () => {
    try {
      const next = await api.getSocialVaultStatus();
      setVaultStatus(next);
    } catch {
      // Keep UI usable even if status poll transiently fails
    }
  }, []);

  useEffect(() => {
    void refreshVaultStatus();
  }, [refreshVaultStatus]);

  useEffect(() => {
    const expiresMs = vaultStatus?.unlocked && vaultStatus.expiresAt ? Date.parse(vaultStatus.expiresAt) : 0;
    const lockedMs = vaultStatus?.lockedUntil ? Date.parse(vaultStatus.lockedUntil) : 0;

    if (!expiresMs && !lockedMs) {
      setVaultRemainingSec(0);
      setVaultLockoutSec(0);
      return;
    }

    const tick = () => {
      const now = Date.now();
      const rem = expiresMs ? Math.max(0, Math.ceil((expiresMs - now) / 1000)) : 0;
      const lockRem = lockedMs ? Math.max(0, Math.ceil((lockedMs - now) / 1000)) : 0;
      setVaultRemainingSec(rem);
      setVaultLockoutSec(lockRem);
      if ((expiresMs > 0 && rem === 0) || (lockedMs > 0 && lockRem === 0)) {
        void refreshVaultStatus();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [vaultStatus?.unlocked, vaultStatus?.expiresAt, vaultStatus?.lockedUntil, refreshVaultStatus]);

  const savedVaultIdSet = useMemo(
    () => new Set(vaultStatus?.savedAccountIds ?? []),
    [vaultStatus?.savedAccountIds]
  );

  function openVaultUnlockModal(mode: VaultUnlockModalMode, targetAccount: SocialAccount | null = null) {
    setVaultUnlockMode(mode);
    setPendingVaultAccount(targetAccount);
    setVaultUnlockOpen(true);
  }

  function handleOpenAccountVault(acc: SocialAccount) {
    if (!vaultStatus || !vaultStatus.initialized) {
      openVaultUnlockModal('init', acc);
      return;
    }
    if (!vaultStatus.unlocked) {
      openVaultUnlockModal('unlock', acc);
      return;
    }
    setActiveVaultAccount(acc);
  }

  async function handleLockVaultNow() {
    setLockingVault(true);
    try {
      const next = await api.lockSocialVault();
      setVaultStatus(next);
      setActiveVaultAccount(null);
      setPendingVaultAccount(null);
      onNotify('加密凭证保险箱已立即锁定并清零内存密钥');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '锁定失败');
    } finally {
      setLockingVault(false);
    }
  }

  const editableProjects = useMemo(
    () => (savedProjects !== undefined ? savedProjects : DEFAULT_SOCIAL_PROJECTS),
    [savedProjects]
  );

  const allProjects = useMemo(() => {
    const set = new Set<string>(editableProjects);
    for (const acc of accounts) {
      if (acc.project.trim()) set.add(acc.project.trim());
    }
    return Array.from(set);
  }, [accounts, editableProjects]);

  async function handleAddProjectName() {
    const clean = newProjectDraft.trim();
    if (!clean || !onUpdateProjects) return;
    setProjectBusy(true);
    try {
      if (!editableProjects.includes(clean)) {
        await onUpdateProjects([...editableProjects, clean]);
      }
      setNewProjectDraft('');
      onNotify(`已添加项目「${clean}」`);
    } finally {
      setProjectBusy(false);
    }
  }

  async function handleConfirmRenameProject(oldName: string) {
    const clean = renameProjectDraft.trim();
    if (!clean || clean === oldName) {
      setEditingProjectName(null);
      return;
    }
    setProjectBusy(true);
    try {
      if (onRenameProject) {
        await onRenameProject(oldName, clean);
      } else if (onUpdateProjects) {
        const next = editableProjects.map((p) => (p === oldName ? clean : p));
        await onUpdateProjects(Array.from(new Set(next)));
      }
      if (projectFilter === oldName) setProjectFilter(clean);
      setEditingProjectName(null);
      onNotify(`已重命名为「${clean}」`);
    } finally {
      setProjectBusy(false);
    }
  }

  async function handleDeleteProjectName(name: string) {
    if (!onUpdateProjects) return;
    setProjectBusy(true);
    try {
      const next = editableProjects.filter((p) => p !== name);
      await onUpdateProjects(next);
      if (projectFilter === name) setProjectFilter('全部');
      const usedCount = accounts.filter((a) => a.project.trim() === name).length;
      onNotify(
        usedCount > 0
          ? `已从预设移除「${name}」（仍有 ${usedCount} 个账号使用）`
          : `已删除项目「${name}」`
      );
    } finally {
      setProjectBusy(false);
    }
  }

  const activePlatforms = useMemo(() => {
    const map = new Map<string, { id: string; label: string; shortLabel: string; region: SocialRegion; badgeClass: string }>();
    for (const acc of accounts) {
      if (!map.has(acc.platform)) {
        const preset = findPlatformPreset(acc.platform);
        map.set(acc.platform, {
          id: acc.platform,
          label: acc.platformLabel || preset?.label || acc.platform,
          shortLabel: preset?.shortLabel || acc.platformLabel || acc.platform,
          region: acc.region,
          badgeClass: preset?.badgeClass ?? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
        });
      }
    }
    return Array.from(map.values());
  }, [accounts]);

  const summary = useMemo(() => {
    let cn = 0;
    let global = 0;
    let activeOrWarming = 0;
    let overdue = 0;
    let issues = 0;
    let totalFollowers = 0;
    for (const acc of accounts) {
      if (acc.region === 'global') global += 1;
      else cn += 1;
      if (acc.status === 'active' || acc.status === 'warming') activeOrWarming += 1;
      if (acc.status === 'restricted' || acc.status === 'banned') issues += 1;
      if (computePostingHealth(acc, todayIso).state === 'overdue') overdue += 1;
      if (typeof acc.followers === 'number' && Number.isFinite(acc.followers)) {
        totalFollowers += acc.followers;
      }
    }
    return { total: accounts.length, cn, global, activeOrWarming, overdue, issues, totalFollowers };
  }, [accounts, todayIso]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...accounts]
      .filter((acc) => {
        if (projectFilter !== '全部' && acc.project !== projectFilter) return false;
        if (regionFilter !== 'all' && acc.region !== regionFilter) return false;
        if (platformFilter !== '全部' && acc.platform !== platformFilter) return false;
        if (statusFilter !== 'all' && acc.status !== statusFilter) return false;

        if (healthFilter === 'active' && acc.status !== 'active' && acc.status !== 'warming') {
          return false;
        }
        if (healthFilter === 'overdue' && computePostingHealth(acc, todayIso).state !== 'overdue') {
          return false;
        }
        if (
          healthFilter === 'issues' &&
          acc.status !== 'restricted' &&
          acc.status !== 'banned'
        ) {
          return false;
        }

        if (q) {
          const hay = [
            acc.nickname,
            acc.handle,
            acc.platformLabel,
            acc.project,
            acc.loginProfile,
            SOCIAL_LOGIN_APP_META[acc.loginApp]?.label,
            acc.bindPhone,
            acc.bindEmail,
            acc.realNameHolder,
            acc.note,
            ...acc.tags,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const aOverdue = computePostingHealth(a, todayIso).state === 'overdue' ? 1 : 0;
        const bOverdue = computePostingHealth(b, todayIso).state === 'overdue' ? 1 : 0;
        if (aOverdue !== bOverdue) return bOverdue - aOverdue;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [
    accounts,
    projectFilter,
    regionFilter,
    platformFilter,
    statusFilter,
    healthFilter,
    query,
    todayIso,
  ]);

  // Matrix rows & columns
  const matrixData = useMemo(() => {
    const rows =
      accounts.length > 0
        ? Array.from(new Set(filtered.map((a) => a.project))).sort((a, b) => {
            const countA = filtered.filter((x) => x.project === a).length;
            const countB = filtered.filter((x) => x.project === b).length;
            return countB - countA;
          })
        : projectFilter !== '全部'
          ? [projectFilter]
          : allProjects;

    const cols =
      activePlatforms.length > 0
        ? activePlatforms.filter((p) => regionFilter === 'all' || p.region === regionFilter)
        : SOCIAL_PLATFORM_PRESETS.filter(
            (p) =>
              (regionFilter === 'all' || p.region === regionFilter) &&
              ['xiaohongshu', 'douyin', 'wechat_channels', 'wechat_mp', 'youtube', 'tiktok', 'x', 'reddit'].includes(
                p.id
              )
          );

    const cellMap = new Map<string, SocialAccount[]>();
    for (const acc of filtered) {
      const key = `${acc.project}::${acc.platform}`;
      const list = cellMap.get(key) ?? [];
      list.push(acc);
      cellMap.set(key, list);
    }

    return { rows, cols, cellMap };
  }, [accounts.length, filtered, activePlatforms, regionFilter, projectFilter, allProjects]);

  const parsedImport = useMemo(
    () => parseBatchSocialText(importText, accounts),
    [importText, accounts]
  );

  function openCreate(prefill?: { project?: string; platformId?: string }) {
    const preset = prefill?.platformId
      ? findPlatformPreset(prefill.platformId)
      : SOCIAL_PLATFORM_PRESETS[0];
    setEditing(null);
    setForm(
      createEmptyDraft({
        project: prefill?.project || (projectFilter !== '全部' ? projectFilter : allProjects[0] || ''),
        platform: preset?.id || prefill?.platformId || 'xiaohongshu',
        platformLabel: preset?.label || prefill?.platformId || '小红书',
        region: preset?.region || 'cn',
        studioUrl: preset?.defaultStudioUrl || '',
      })
    );
    setTagsDraft('');
    setFollowersDraft('');
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(acc: SocialAccount) {
    setEditing(acc);
    setForm({
      platform: acc.platform,
      platformLabel: acc.platformLabel,
      region: acc.region,
      project: acc.project,
      role: acc.role,
      nickname: acc.nickname,
      handle: acc.handle,
      profileUrl: acc.profileUrl,
      studioUrl: acc.studioUrl,
      status: acc.status,
      loginApp: acc.loginApp,
      loginProfile: acc.loginProfile,
      bindPhone: acc.bindPhone,
      bindEmail: acc.bindEmail,
      realNameHolder: acc.realNameHolder,
      vaultApp: acc.vaultApp,
      vaultHint: acc.vaultHint,
      cadenceDays: acc.cadenceDays,
      lastPostedAt: acc.lastPostedAt,
      followers: acc.followers,
      followerHistory: acc.followerHistory,
      tags: acc.tags,
      note: acc.note,
      pinned: acc.pinned,
    });
    setTagsDraft(acc.tags.join(', '));
    setFollowersDraft(acc.followers !== null ? String(acc.followers) : '');
    setFormError('');
    setModalOpen(true);
  }

  function handleSelectPlatform(platformId: string) {
    if (platformId === 'custom') {
      setForm((prev) => ({ ...prev, platform: 'custom', platformLabel: '' }));
      return;
    }
    const preset = findPlatformPreset(platformId);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      platform: preset.id,
      platformLabel: preset.label,
      region: preset.region,
      studioUrl:
        !prev.studioUrl || SOCIAL_PLATFORM_PRESETS.some((p) => p.defaultStudioUrl === prev.studioUrl)
          ? preset.defaultStudioUrl
          : prev.studioUrl,
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!form.nickname.trim() || !form.platformLabel.trim()) {
      setFormError('请填写平台名称与账号昵称');
      return;
    }

    const tags = Array.from(
      new Set(
        tagsDraft
          .split(/[,，、]/)
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    const parsedFollowers = followersDraft.trim() === '' ? null : Number(followersDraft.trim());
    const followers =
      parsedFollowers !== null && Number.isFinite(parsedFollowers) && parsedFollowers >= 0
        ? Math.round(parsedFollowers)
        : null;

    const payload: SocialAccountDraft = {
      ...form,
      platform:
        form.platform === 'custom'
          ? form.platformLabel.trim().toLowerCase().replace(/\s+/g, '_')
          : form.platform,
      platformLabel: form.platformLabel.trim(),
      project: form.project.trim() || '未分组',
      nickname: form.nickname.trim(),
      handle: form.handle.trim(),
      profileUrl: form.profileUrl.trim(),
      studioUrl: form.studioUrl.trim(),
      loginProfile: form.loginProfile.trim(),
      bindPhone: form.bindPhone.trim(),
      bindEmail: form.bindEmail.trim(),
      realNameHolder: form.realNameHolder.trim(),
      vaultHint: form.vaultHint.trim(),
      note: form.note.trim(),
      followers,
      tags,
    };

    const suspected = detectSuspectedSecret([
      payload.platformLabel,
      payload.project,
      payload.nickname,
      payload.handle,
      payload.loginProfile,
      payload.bindPhone,
      payload.bindEmail,
      payload.realNameHolder,
      payload.vaultHint,
      payload.note,
      ...payload.tags,
    ]);
    if (suspected) {
      setFormError(
        `安全拦截：检测到疑似敏感凭证（${suspected}）。此处仅保存非敏感运营索引，密码/Cookie 请存于系统密码库。`
      );
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await onUpdate(editing.id, payload);
      } else {
        await onCreate(payload);
      }
      if (onUpdateProjects && payload.project && payload.project !== '未分组' && !editableProjects.includes(payload.project)) {
        await onUpdateProjects([...editableProjects, payload.project]);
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

  function handleLaunchAccountUrl(acc: SocialAccount, targetUrl: string, kindLabel: string) {
    if (acc.loginApp === 'mobile') {
      const device = acc.loginProfile || '对应手机设备';
      if (acc.handle) {
        void navigator.clipboard.writeText(acc.handle).catch(() => undefined);
      }
      onNotify(`该账号绑定在「${device}」上操作${acc.handle ? `（已复制账号 ID：${acc.handle}）` : ''}`);
      return;
    }
    if (!targetUrl) {
      onNotify(`该账号未配置${kindLabel}链接，请点击编辑补充`);
      return;
    }
    onOpenUrl(targetUrl, {
      browserApp: acc.loginApp,
      browserProfile: acc.loginProfile || undefined,
    });
  }

  useEffect(() => {
    if (viewMode !== 'table') {
      setSelectedIds((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const visibleSet = new Set(filtered.map((a) => a.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => visibleSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [filtered, viewMode]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAllVisible() {
    const visibleIds = filtered.map((a) => a.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : visibleIds);
  }

  async function applyBatchUpdate() {
    if (selectedIds.length === 0) return;
    const patch: Partial<
      Pick<
        SocialAccount,
        'project' | 'status' | 'role' | 'loginApp' | 'loginProfile' | 'cadenceDays' | 'pinned'
      >
    > = {};
    if (batchProject.trim()) patch.project = batchProject.trim();
    if (batchStatus) patch.status = batchStatus;
    if (batchLoginApp) patch.loginApp = batchLoginApp;
    if (batchLoginProfile.trim()) patch.loginProfile = batchLoginProfile.trim();
    if (Object.keys(patch).length === 0) {
      onNotify('请先选择至少一个要批量修改的字段');
      return;
    }
    setBatchBusy(true);
    try {
      await onBatchUpdate(selectedIds, patch);
      setSelectedIds([]);
      setBatchProject('');
      setBatchStatus('');
      setBatchLoginApp('');
      setBatchLoginProfile('');
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleConfirmImport() {
    const toImport = parsedImport.rows
      .filter((r) => !r.error && (!skipDuplicates || !r.duplicateOf))
      .map((r) => r.draft);
    if (toImport.length === 0) {
      onNotify('没有可导入的有效账号记录');
      return;
    }
    setImporting(true);
    try {
      const res = await onImport(toImport, skipDuplicates);
      setImportOpen(false);
      setImportText('');
      onNotify(
        `已批量导入 ${res.createdCount} 个社媒账号${res.skipped > 0 ? `（跳过 ${res.skipped} 条重复/无效）` : ''}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '批量导入失败');
    } finally {
      setImporting(false);
    }
  }

  function handleExportCsv() {
    if (accounts.length === 0) return;
    const headers = [
      '平台',
      '地区',
      '归属项目',
      '角色',
      '昵称',
      '账号ID',
      '状态',
      '登录环境',
      '绑定手机',
      '绑定邮箱',
      '实名主体',
      '粉丝数',
      '更新周期(天)',
      '最近发文',
      '创作后台',
      '主页链接',
      '备注',
    ];
    const escapeCell = (val: string | number | null | undefined) => {
      const s = val === null || val === undefined ? '' : String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.join(','),
      ...accounts.map((a) =>
        [
          a.platformLabel,
          a.region === 'global' ? '海外' : '国内',
          a.project,
          SOCIAL_ROLE_META[a.role].label,
          a.nickname,
          a.handle,
          SOCIAL_STATUS_META[a.status].label,
          formatLoginEnvText(a),
          a.bindPhone,
          a.bindEmail,
          a.realNameHolder,
          a.followers ?? '',
          a.cadenceDays,
          a.lastPostedAt,
          a.studioUrl,
          a.profileUrl,
          a.note,
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stillwater-social-matrix-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`已导出 ${accounts.length} 条非敏感社媒台账 CSV`);
  }

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={() => setImportOpen(true)}>
        <Upload className="h-3.5 w-3.5" />
        批量导入
      </Button>
      {accounts.length > 0 && (
        <Button variant="secondary" onClick={handleExportCsv}>
          <Download className="h-3.5 w-3.5" />
          导出 CSV
        </Button>
      )}
      <Button variant="primary" onClick={() => openCreate()}>
        <Plus className="h-4 w-4" />
        新增社媒账号
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-muted)]">
            按项目 × 平台统筹多账号资产、防串号登录环境、更新节奏与粉丝快照；严格零明文密码存储。
          </p>
          {actionButtons}
        </div>
      ) : (
        <SectionHeader
          title="社媒矩阵"
          description="按项目 × 平台统筹多账号资产、防串号登录环境、更新节奏与粉丝快照；严格零明文密码存储。"
          action={actionButtons}
        />
      )}

      {/* Encrypted Social Credential Vault Status Bar */}
      <Card
        className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 ${
          vaultStatus?.unlocked
            ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
            : 'border-[var(--border-default)] bg-[var(--bg-surface)]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              vaultStatus?.unlocked
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            {vaultStatus?.unlocked ? (
              <Unlock className="h-4 w-4" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                加密凭证保险箱
              </span>
              {!vaultStatus || !vaultStatus.initialized ? (
                <Badge tone="neutral">未启用</Badge>
              ) : vaultStatus.unlocked ? (
                <Badge tone="success">已解锁</Badge>
              ) : (
                <Badge tone="warning">已锁定</Badge>
              )}
              {vaultStatus?.initialized && (
                <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                  已加密保存 {vaultStatus.savedAccountIds.length} 个账号
                </span>
              )}
              {vaultStatus?.unlocked && vaultRemainingSec > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-300">
                  <Clock className="h-3 w-3" />
                  剩余 {formatCountdown(vaultRemainingSec)} 自动锁定
                </span>
              )}
              {vaultLockoutSec > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/12 px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--danger)]">
                  <AlertTriangle className="h-3 w-3" />
                  输错保护中（{vaultLockoutSec}s）
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              {!vaultStatus || !vaultStatus.initialized
                ? '独立 AES-256-GCM 本地加密保存密码、完整手机号与 2FA 动态验证码，不写入 store.json。'
                : vaultStatus.unlocked
                  ? '主密码派生密钥仅驻留服务端内存；点击任意账号的「加密凭证」即可查看或复制 2FA 动态码。'
                  : '点击任意账号的「加密凭证」或右侧按钮输入主密码解锁，默认全字段星号遮罩。'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {!vaultStatus || !vaultStatus.initialized ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => openVaultUnlockModal('init', null)}
            >
              <KeyRound className="h-3.5 w-3.5" />
              设置主密码启用
            </Button>
          ) : vaultStatus.unlocked ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openVaultUnlockModal('change', null)}
              >
                <KeyRound className="h-3.5 w-3.5" />
                修改主密码
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={lockingVault}
                onClick={() => void handleLockVaultNow()}
              >
                <Lock className="h-3.5 w-3.5" />
                {lockingVault ? '锁定中...' : '立即锁定'}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openVaultUnlockModal('change', null)}
              >
                修改主密码
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={vaultLockoutSec > 0}
                onClick={() => openVaultUnlockModal('unlock', null)}
              >
                <Unlock className="h-3.5 w-3.5" />
                解锁保险箱
              </Button>
            </>
          )}
        </div>
      </Card>

      {/* 4-Card Health Overview Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setHealthFilter('all')}
          className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
            healthFilter === 'all'
              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="text-xs text-[var(--text-muted)]">账号总数</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.total}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              国内 {summary.cn} · 海外 {summary.global}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHealthFilter(healthFilter === 'active' ? 'all' : 'active')}
          className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
            healthFilter === 'active'
              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="text-xs text-[var(--text-muted)]">正常运营 / 养号</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.activeOrWarming}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              总粉丝 {formatFollowerCount(summary.totalFollowers)}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHealthFilter(healthFilter === 'overdue' ? 'all' : 'overdue')}
          className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
            healthFilter === 'overdue'
              ? 'border-amber-500/45 bg-amber-500/12'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <Clock className="h-3.5 w-3.5 text-amber-500" />
            断更待发
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-xl font-semibold tabular-nums ${
                summary.overdue > 0 ? 'text-amber-600 dark:text-amber-300' : 'text-[var(--text-primary)]'
              }`}
            >
              {summary.overdue}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">超过更新周期</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHealthFilter(healthFilter === 'issues' ? 'all' : 'issues')}
          className={`rounded-[10px] border p-3.5 text-left transition-colors cursor-pointer ${
            healthFilter === 'issues'
              ? 'border-rose-500/45 bg-rose-500/10'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
            限流 / 异常
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-xl font-semibold tabular-nums ${
                summary.issues > 0 ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'
              }`}
            >
              {summary.issues}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">限流与封禁号</span>
          </div>
        </button>
      </div>

      {/* View Switcher & Multi-dimensional Filters */}
      <Card className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <AppTabs
            ariaLabel="切换社媒账号视图"
            value={viewMode}
            onChange={(v) => setViewMode(v as ViewMode)}
            items={[
              {
                id: 'matrix',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Grid2x2 className="h-3.5 w-3.5" />
                    矩阵视图
                  </span>
                ),
              },
              {
                id: 'cards',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <LayoutGrid className="h-3.5 w-3.5" />
                    账号卡片
                  </span>
                ),
              },
              {
                id: 'table',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <TableIcon className="h-3.5 w-3.5" />
                    表格与批量
                  </span>
                ),
              },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[260px]">
            <AppSearchField
              ariaLabel="搜索社媒账号"
              value={query}
              onChange={setQuery}
              placeholder="搜索昵称、ID、绑定手机/邮箱、登录环境或备注..."
              className="w-full sm:w-64 md:w-72"
            />
            <AppSelect
              ariaLabel="按平台筛选"
              size="sm"
              value={platformFilter}
              onChange={setPlatformFilter}
              className="min-w-[126px]"
              triggerClassName="bg-[var(--bg-surface)]"
              options={[
                { value: '全部', label: '全部平台' },
                ...SOCIAL_PLATFORM_PRESETS.map((p) => ({ value: p.id, label: p.label })),
                ...activePlatforms
                  .filter((p) => !SOCIAL_PLATFORM_PRESETS.some((preset) => preset.id === p.id))
                  .map((p) => ({ value: p.id, label: p.label })),
              ]}
            />
            <AppSelect
              ariaLabel="按状态筛选"
              size="sm"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as 'all' | SocialAccountStatus)}
              className="min-w-[116px]"
              triggerClassName="bg-[var(--bg-surface)]"
              options={[
                { value: 'all', label: '全部状态' },
                ...(Object.keys(SOCIAL_STATUS_META) as SocialAccountStatus[]).map((st) => ({
                  value: st,
                  label: SOCIAL_STATUS_META[st].label,
                })),
              ]}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <AppFilterPills
              ariaLabel="按归属项目筛选"
              value={projectFilter}
              onChange={setProjectFilter}
              items={['全部', ...allProjects].map((proj) => ({ id: proj, label: proj }))}
            />
            {onUpdateProjects && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingProjectName(null);
                  setNewProjectDraft('');
                  setProjectManagerOpen(true);
                }}
              >
                <Pencil className="h-3 w-3" />
                管理项目
              </Button>
            )}
          </div>

          <AppFilterPills
            ariaLabel="按地区筛选"
            value={regionFilter}
            onChange={(v) => setRegionFilter(v as 'all' | SocialRegion)}
            items={[
              { id: 'all', label: '全部地区' },
              { id: 'cn', label: '国内' },
              { id: 'global', label: '海外' },
            ]}
          />
        </div>
      </Card>

      {/* VIEW 1: Project x Platform Matrix */}
      {viewMode === 'matrix' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-3 bg-[var(--bg-subtle)]/50">
            <div className="text-xs text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">项目 × 平台布局矩阵</span>
              ：点击有号单元格可下钻查看明细；点击空白格 `+` 快速补建对应项目与平台的账号。
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> 正常
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-500" /> 养号
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> 断更
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-500" /> 异常
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-canvas)]/70">
                  <th className="sticky left-0 z-10 min-w-[140px] bg-[var(--bg-surface)] px-4 py-2.5 font-semibold text-[var(--text-secondary)] border-r border-[var(--border-default)]">
                    项目 / 品牌
                  </th>
                  {matrixData.cols.map((col) => (
                    <th
                      key={col.id}
                      className="min-w-[110px] px-3 py-2.5 text-center font-medium text-[var(--text-secondary)]"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                        <SocialPlatformIcon platform={col.id} label={col.label} size="xs" />
                        <span>{col.shortLabel}</span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {matrixData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={matrixData.cols.length + 1} className="p-6">
                      <EmptyState
                        icon={<Grid2x2 className="h-5 w-5" />}
                        title="暂无项目分组"
                        description="先创建一个项目或品牌分组，再按平台维护社媒账号。"
                        action={
                          <div className="flex items-center gap-2">
                            {onUpdateProjects && (
                              <Button variant="secondary" size="sm" onClick={() => setProjectManagerOpen(true)}>
                                <Plus className="h-3.5 w-3.5" />
                                添加项目
                              </Button>
                            )}
                            <Button variant="primary" size="sm" onClick={() => openCreate()}>
                              <Plus className="h-3.5 w-3.5" />
                              新增社媒账号
                            </Button>
                          </div>
                        }
                      />
                    </td>
                  </tr>
                ) : matrixData.rows.map((projectName) => (
                  <tr key={projectName} className="hover:bg-[var(--bg-subtle)]/30">
                    <td className="sticky left-0 z-10 bg-[var(--bg-surface)] px-4 py-3 font-semibold text-[var(--text-primary)] border-r border-[var(--border-default)]">
                      <div>{projectName}</div>
                      <div className="mt-0.5 text-[11px] font-normal text-[var(--text-muted)]">
                        {filtered.filter((a) => a.project === projectName).length} 个账号
                      </div>
                    </td>
                    {matrixData.cols.map((col) => {
                      const items = matrixData.cellMap.get(`${projectName}::${col.id}`) ?? [];
                      if (items.length === 0) {
                        return (
                          <td key={col.id} className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => openCreate({ project: projectName, platformId: col.id })}
                              title={`在「${projectName}」下新增 ${col.label} 账号`}
                              className="group mx-auto flex h-12 w-full items-center justify-center rounded-lg border border-dashed border-transparent text-[var(--text-muted)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]/30 hover:text-[var(--accent)] transition-colors cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5 opacity-35 group-hover:opacity-100" />
                            </button>
                          </td>
                        );
                      }

                      const cellFollowers = items.reduce((sum, x) => sum + (x.followers ?? 0), 0);
                      const hasIssues = items.some(
                        (x) => x.status === 'restricted' || x.status === 'banned'
                      );
                      const hasOverdue = items.some(
                        (x) => computePostingHealth(x, todayIso).state === 'overdue'
                      );
                      const hasVaultCount = items.filter((x) => savedVaultIdSet.has(x.id)).length;
                      const isSelectedCell =
                        selectedMatrixCell?.project === projectName &&
                        selectedMatrixCell?.platformId === col.id;

                      return (
                        <td key={col.id} className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMatrixCell((prev) =>
                                prev?.project === projectName && prev?.platformId === col.id
                                  ? null
                                  : {
                                      project: projectName,
                                      platformId: col.id,
                                      platformLabel: col.label,
                                    }
                              );
                            }}
                            className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 transition-colors cursor-pointer ${
                              isSelectedCell
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45 ring-1 ring-[var(--accent)]/40'
                                : hasIssues
                                  ? 'border-rose-500/30 bg-rose-500/8 hover:bg-rose-500/14'
                                  : hasOverdue
                                    ? 'border-amber-500/30 bg-amber-500/8 hover:bg-amber-500/14'
                                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)]/55 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]/30'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                                {items.length} 个
                              </span>
                              <div className="flex items-center gap-0.5">
                                {items.slice(0, 4).map((acc) => {
                                  const isIssue =
                                    acc.status === 'restricted' || acc.status === 'banned';
                                  const isOverdue =
                                    computePostingHealth(acc, todayIso).state === 'overdue';
                                  const dotCls = isIssue
                                    ? 'bg-rose-500'
                                    : isOverdue
                                      ? 'bg-amber-500'
                                      : acc.status === 'warming'
                                        ? 'bg-sky-500'
                                        : 'bg-emerald-500';
                                  return (
                                    <span
                                      key={acc.id}
                                      title={`${acc.nickname} (${SOCIAL_STATUS_META[acc.status].label})`}
                                      className={`h-2 w-2 rounded-full ${dotCls}`}
                                    />
                                  );
                                })}
                              </div>
                              {hasVaultCount > 0 && (
                                <span
                                  title={`含 ${hasVaultCount} 个已加密凭证账号`}
                                  className="inline-flex items-center text-emerald-600 dark:text-emerald-400"
                                >
                                  <Lock className="h-2.5 w-2.5" />
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                              {cellFollowers > 0 ? `${formatFollowerCount(cellFollowers)} 粉` : items[0].nickname.slice(0, 6)}
                            </span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Inline Matrix Cell Detail Panel */}
          {selectedMatrixCell && (() => {
            const cellAccounts =
              matrixData.cellMap.get(
                `${selectedMatrixCell.project}::${selectedMatrixCell.platformId}`
              ) ?? [];
            if (cellAccounts.length === 0) return null;
            return (
              <div className="border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <SocialPlatformIcon
                      platform={selectedMatrixCell.platformId}
                      label={selectedMatrixCell.platformLabel}
                      size="sm"
                    />
                    <span className="font-semibold text-[var(--text-primary)]">
                      {selectedMatrixCell.project} × {selectedMatrixCell.platformLabel}
                    </span>
                    <Badge tone="neutral">{cellAccounts.length} 个账号</Badge>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setProjectFilter(selectedMatrixCell.project);
                        setPlatformFilter(selectedMatrixCell.platformId);
                        setSelectedMatrixCell(null);
                        setViewMode('cards');
                      }}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      在卡片视图展开
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      ariaLabel="收起单元格明细"
                      onClick={() => setSelectedMatrixCell(null)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {cellAccounts.map((acc) => {
                    const hasSavedVault = savedVaultIdSet.has(acc.id);
                    const statusMeta = SOCIAL_STATUS_META[acc.status];
                    return (
                      <div
                        key={acc.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--text-primary)] truncate">
                              {acc.nickname}
                            </span>
                            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                            {acc.handle && <span className="font-mono">{acc.handle}</span>}
                            <span>{formatLoginEnvText(acc)}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenAccountVault(acc)}
                            className={
                              hasSavedVault
                                ? '!border-emerald-500/40 !bg-emerald-500/10 !text-emerald-700 dark:!text-emerald-300'
                                : ''
                            }
                          >
                            <Lock className="h-3 w-3" />
                            加密凭证
                            {hasSavedVault && (
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleLaunchAccountUrl(acc, acc.studioUrl, '创作后台')}
                          >
                            后台
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(acc)}
                            ariaLabel="编辑"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </Card>
      )}

      {/* VIEW 2: Account Cards */}
      {viewMode === 'cards' &&
        (filtered.length === 0 ? (
          <EmptyState
            icon={<Globe className="h-5 w-5" />}
            title={accounts.length === 0 ? '尚未录入社媒账号' : '当前筛选下无匹配账号'}
            description={
              accounts.length === 0
                ? '你可以点击「批量导入」直接从 Excel / 飞书表格粘贴几十个账号，或点击右上角逐条添加。'
                : '试试放宽项目、平台或状态筛选条件。'
            }
            action={
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setImportOpen(true)}>
                  <Upload className="h-3.5 w-3.5" />
                  粘贴表格批量导入
                </Button>
                <Button variant="primary" onClick={() => openCreate()}>
                  <Plus className="h-4 w-4" />
                  新增社媒账号
                </Button>
              </div>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filtered.map((acc) => {
              const health = computePostingHealth(acc, todayIso);
              const delta = computeFollowerDelta(acc.followerHistory);
              const roleMeta = SOCIAL_ROLE_META[acc.role];
              const statusMeta = SOCIAL_STATUS_META[acc.status];
              const isMobile = acc.loginApp === 'mobile';

              return (
                <Card key={acc.id} className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    {/* Top row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <SocialPlatformIcon
                          platform={acc.platform}
                          label={acc.platformLabel}
                          size="lg"
                          className="mt-0.5"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {acc.nickname}
                            </h3>
                            <Badge tone={roleMeta.tone}>{roleMeta.label}</Badge>
                            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
                            <span className="font-medium text-[var(--text-secondary)]">
                              {acc.project}
                            </span>
                            {acc.handle && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                {acc.handle}
                                <button
                                  type="button"
                                  onClick={() => void copyText(acc.handle, `账号 ID：${acc.handle}`)}
                                  title="复制账号 ID"
                                  className="hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void onUpdate(acc.id, { pinned: !acc.pinned })}
                          ariaLabel={acc.pinned ? '取消置顶' : '置顶账号'}
                        >
                          <Pin
                            className={`h-3.5 w-3.5 ${
                              acc.pinned ? 'text-[var(--accent)] fill-current' : ''
                            }`}
                          />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(acc)}
                          ariaLabel="编辑社媒账号"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void onDelete(acc.id)}
                          ariaLabel="删除社媒账号"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                        </Button>
                      </div>
                    </div>

                    {/* Environment & Binding Info */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        {isMobile ? (
                          <Smartphone className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        ) : (
                          <Monitor className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        )}
                        <span className="font-medium">{formatLoginEnvText(acc)}</span>
                      </span>
                      {acc.bindPhone && <span className="font-mono text-[var(--text-muted)]">手机 {acc.bindPhone}</span>}
                      {acc.bindEmail && <span className="font-mono text-[var(--text-muted)] truncate max-w-[200px]">{acc.bindEmail}</span>}
                      {acc.realNameHolder && (
                        <span className="text-[var(--text-muted)]">实名：{acc.realNameHolder}</span>
                      )}
                    </div>

                    {/* Followers & Posting Cadence Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)]/65 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <Users className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatFollowerCount(acc.followers)}
                        </span>
                        <span className="text-[var(--text-muted)]">粉丝</span>
                        {delta !== null && delta !== 0 && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                              delta > 0
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        )}
                      </div>

                      <div
                        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                          health.state === 'overdue'
                            ? 'text-amber-600 dark:text-amber-300'
                            : health.state === 'due_soon'
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        {health.label}
                        {acc.lastPostedAt && (
                          <span className="tabular-nums opacity-75">({acc.lastPostedAt})</span>
                        )}
                      </div>
                    </div>

                    {(acc.tags.length > 0 || acc.note) && (
                      <div className="space-y-1.5">
                        {acc.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {acc.tags.map((t) => (
                              <span
                                key={t}
                                className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                        {acc.note && (
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {acc.note}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleLaunchAccountUrl(acc, acc.studioUrl, '创作后台')}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {isMobile ? '查看手机设备' : '进创作后台'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void onCheckin(acc.id, { postedAt: todayIso })}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
                        今日已发
                      </Button>
                      {acc.profileUrl && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleLaunchAccountUrl(acc, acc.profileUrl, '公开主页')}
                        >
                          主页
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenAccountVault(acc)}
                        title={
                          savedVaultIdSet.has(acc.id)
                            ? '查看或复制加密凭证与 2FA 验证码'
                            : '在本地加密保险箱中录入此账号凭证'
                        }
                        className={
                          savedVaultIdSet.has(acc.id)
                            ? '!border-emerald-500/40 !bg-emerald-500/10 !text-emerald-700 dark:!text-emerald-300'
                            : ''
                        }
                      >
                        <Lock className="h-3.5 w-3.5" />
                        加密凭证
                        {savedVaultIdSet.has(acc.id) && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onOpenVault(acc.vaultApp)}
                        title={acc.vaultHint || '唤起外部系统密码库'}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        系统密码库
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        ))}

      {/* VIEW 3: Compact Table + Batch Operations */}
      {viewMode === 'table' && (
        <div className="space-y-3">
          {selectedIds.length > 0 && (
            <Card className="p-3 border-[var(--accent-border)] bg-[var(--accent-soft)]/30 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--accent)]">
                已选中 {selectedIds.length} 个账号
              </span>
              <input
                value={batchProject}
                onChange={(e) => setBatchProject(e.target.value)}
                list="social-project-suggestions"
                placeholder="批量改项目..."
                className="w-32 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <AppSelect
                ariaLabel="批量改状态"
                size="xs"
                value={batchStatus}
                onChange={(v) => setBatchStatus(v as '' | SocialAccountStatus)}
                className="min-w-[122px]"
                triggerClassName="bg-[var(--bg-surface)] text-xs"
                options={[
                  { value: '', label: '批量改状态...' },
                  ...(Object.keys(SOCIAL_STATUS_META) as SocialAccountStatus[]).map((st) => ({
                    value: st,
                    label: SOCIAL_STATUS_META[st].label,
                  })),
                ]}
              />
              <AppSelect
                ariaLabel="批量改登录端"
                size="xs"
                value={batchLoginApp}
                onChange={(v) => setBatchLoginApp(v as '' | SocialLoginApp)}
                className="min-w-[132px]"
                triggerClassName="bg-[var(--bg-surface)] text-xs"
                options={[
                  { value: '', label: '批量改登录端...' },
                  ...(Object.keys(SOCIAL_LOGIN_APP_META) as SocialLoginApp[]).map((app) => ({
                    value: app,
                    label: SOCIAL_LOGIN_APP_META[app].label,
                  })),
                ]}
              />
              <input
                value={batchLoginProfile}
                onChange={(e) => setBatchLoginProfile(e.target.value)}
                placeholder="Profile / 设备名..."
                className="w-36 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <Button variant="primary" size="sm" onClick={() => void applyBatchUpdate()} disabled={batchBusy}>
                <Check className="h-3.5 w-3.5" />
                应用修改
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={batchBusy}
                onClick={async () => {
                  if (
                    !window.confirm(
                      `确定永久删除已选的 ${selectedIds.length} 个社媒账号吗？此操作不可撤销。`
                    )
                  ) {
                    return;
                  }
                  setBatchBusy(true);
                  try {
                    await onBatchDelete(selectedIds);
                    setSelectedIds([]);
                  } finally {
                    setBatchBusy(false);
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                批量删除
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
                取消选择
              </Button>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)]">
                    <th className="w-9 px-3 py-2.5">
                      <AppCheckbox
                        checked={
                          filtered.length > 0 && filtered.every((a) => selectedIds.includes(a.id))
                        }
                        onChange={() => toggleSelectAllVisible()}
                        ariaLabel="全选"
                      />
                    </th>
                    <th className="px-3 py-2.5 font-medium">平台 / 昵称</th>
                    <th className="px-3 py-2.5 font-medium">归属项目</th>
                    <th className="px-3 py-2.5 font-medium">状态</th>
                    <th className="px-3 py-2.5 font-medium">登录环境</th>
                    <th className="px-3 py-2.5 font-medium">绑定信息</th>
                    <th className="px-3 py-2.5 font-medium">粉丝 / 更新节奏</th>
                    <th className="px-3 py-2.5 font-medium text-right">快捷操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-[var(--text-muted)]">
                        暂无匹配的社媒账号
                      </td>
                    </tr>
                  ) : (
                    filtered.map((acc) => {
                      const health = computePostingHealth(acc, todayIso);
                      const delta = computeFollowerDelta(acc.followerHistory);
                      return (
                        <tr key={acc.id} className="hover:bg-[var(--bg-subtle)]/35">
                          <td className="px-3 py-2.5">
                            <AppCheckbox
                              checked={selectedIds.includes(acc.id)}
                              onChange={() => toggleSelect(acc.id)}
                              ariaLabel={`选择 ${acc.nickname}`}
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <SocialPlatformIcon
                                platform={acc.platform}
                                label={acc.platformLabel}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-[var(--text-primary)]">
                                  {acc.nickname}
                                </div>
                                {acc.handle && (
                                  <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                                    {acc.handle}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-[var(--text-primary)]">{acc.project}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {SOCIAL_ROLE_META[acc.role].label}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge tone={SOCIAL_STATUS_META[acc.status].tone}>
                              {SOCIAL_STATUS_META[acc.status].label}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                            {formatLoginEnvText(acc)}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
                            <div>{acc.bindPhone || acc.bindEmail || '—'}</div>
                            {acc.realNameHolder && (
                              <div className="font-sans text-[10px]">实名：{acc.realNameHolder}</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium tabular-nums text-[var(--text-primary)]">
                              {formatFollowerCount(acc.followers)}
                              {delta !== null && delta !== 0 && (
                                <span
                                  className={`ml-1 text-[10px] ${
                                    delta > 0 ? 'text-emerald-600' : 'text-rose-600'
                                  }`}
                                >
                                  {delta > 0 ? `+${delta}` : delta}
                                </span>
                              )}
                            </div>
                            <div
                              className={`text-[11px] ${
                                health.state === 'overdue'
                                  ? 'text-amber-600 dark:text-amber-300 font-medium'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {health.label}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleOpenAccountVault(acc)}
                                title={
                                  savedVaultIdSet.has(acc.id)
                                    ? '查看加密凭证与 2FA'
                                    : '录入加密凭证'
                                }
                                className={
                                  savedVaultIdSet.has(acc.id)
                                    ? '!border-emerald-500/40 !bg-emerald-500/10 !text-emerald-700 dark:!text-emerald-300'
                                    : ''
                                }
                              >
                                <Lock className="h-3 w-3" />
                                加密凭证
                                {savedVaultIdSet.has(acc.id) && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                )}
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleLaunchAccountUrl(acc, acc.studioUrl, '创作后台')}
                              >
                                后台
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void onCheckin(acc.id, { postedAt: todayIso })}
                              >
                                打卡
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => openEdit(acc)} ariaLabel="编辑">
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Datalist for Project Suggestions */}
      <datalist id="social-project-suggestions">
        {allProjects.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? '编辑社媒账号' : '新增社媒账号'}
        onClose={() => setModalOpen(false)}
        widthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          {formError && (
            <div className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-platform">
                社媒平台 *
              </label>
              <AppSelect
                id="soc-platform"
                ariaLabel="选择平台"
                size="md"
                fullWidth
                value={
                  SOCIAL_PLATFORM_PRESETS.some((p) => p.id === form.platform)
                    ? form.platform
                    : 'custom'
                }
                onChange={handleSelectPlatform}
                options={[
                  ...SOCIAL_PLATFORM_PRESETS.filter((p) => p.region === 'cn').map((p) => ({
                    value: p.id,
                    label: p.label,
                    group: '国内平台',
                  })),
                  ...SOCIAL_PLATFORM_PRESETS.filter((p) => p.region === 'global').map((p) => ({
                    value: p.id,
                    label: p.label,
                    group: '海外平台',
                  })),
                  { value: 'custom', label: '其他自定义平台...', group: '自定义' },
                ]}
              />
            </div>

            {!SOCIAL_PLATFORM_PRESETS.some((p) => p.id === form.platform) ? (
              <div>
                <label className={LABEL_CLASS} htmlFor="soc-custom-platform">
                  自定义平台名 *
                </label>
                <input
                  id="soc-custom-platform"
                  required
                  value={form.platformLabel}
                  onChange={(e) => setForm({ ...form, platformLabel: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="如：Threads / Pinterest / 快手"
                />
              </div>
            ) : (
              <div>
                <label className={LABEL_CLASS} htmlFor="soc-project">
                  归属项目 / 品牌 *
                </label>
                <input
                  id="soc-project"
                  required
                  list="social-project-suggestions"
                  value={form.project}
                  onChange={(e) => setForm({ ...form, project: e.target.value })}
                  className={INPUT_CLASS}
                  placeholder="如：个人IP / 产品官号"
                />
              </div>
            )}

            <div>
              <label className={LABEL_CLASS} htmlFor="soc-region">
                地区分组
              </label>
              <AppSelect
                id="soc-region"
                ariaLabel="所属区域"
                size="md"
                fullWidth
                value={form.region}
                onChange={(v) => setForm({ ...form, region: v as SocialRegion })}
                options={[
                  { value: 'cn', label: '国内社媒' },
                  { value: 'global', label: '海外社媒' },
                ]}
              />
            </div>
          </div>

          {!SOCIAL_PLATFORM_PRESETS.some((p) => p.id === form.platform) && (
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-project-custom">
                归属项目 / 品牌 *
              </label>
              <input
                id="soc-project-custom"
                required
                list="social-project-suggestions"
                value={form.project}
                onChange={(e) => setForm({ ...form, project: e.target.value })}
                className={INPUT_CLASS}
                placeholder="如：个人IP / 产品官号 / 内容矩阵"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-nick">
                账号昵称 *
              </label>
              <input
                id="soc-nick"
                required
                value={form.nickname}
                onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                className={INPUT_CLASS}
                placeholder="例如：品牌官号 / 个人笔记"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-handle">
                账号 ID / @Handle
              </label>
              <input
                id="soc-handle"
                value={form.handle}
                onChange={(e) => setForm({ ...form, handle: e.target.value })}
                className={INPUT_CLASS}
                placeholder="小红书号 / 抖音号 / @handle"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-role">
                账号角色
              </label>
              <AppSelect
                id="soc-role"
                ariaLabel="账号角色"
                size="md"
                fullWidth
                value={form.role}
                onChange={(v) => setForm({ ...form, role: v as SocialAccountRole })}
                options={(Object.keys(SOCIAL_ROLE_META) as SocialAccountRole[]).map((r) => ({
                  value: r,
                  label: SOCIAL_ROLE_META[r].label,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-status">
                运营状态
              </label>
              <AppSelect
                id="soc-status"
                ariaLabel="账号状态"
                size="md"
                fullWidth
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v as SocialAccountStatus })}
                options={(Object.keys(SOCIAL_STATUS_META) as SocialAccountStatus[]).map((s) => ({
                  value: s,
                  label: SOCIAL_STATUS_META[s].label,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-login-app">
                登录端（防串号）
              </label>
              <AppSelect
                id="soc-login-app"
                ariaLabel="登录环境"
                size="md"
                fullWidth
                value={form.loginApp}
                onChange={(v) => setForm({ ...form, loginApp: v as SocialLoginApp })}
                options={(Object.keys(SOCIAL_LOGIN_APP_META) as SocialLoginApp[]).map((app) => ({
                  value: app,
                  label: SOCIAL_LOGIN_APP_META[app].label,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-profile">
                Profile / 手机设备
              </label>
              <input
                id="soc-profile"
                value={form.loginProfile}
                onChange={(e) => setForm({ ...form, loginProfile: e.target.value })}
                className={INPUT_CLASS}
                placeholder={
                  form.loginApp === 'chrome'
                    ? '如：Default / Profile 1'
                    : form.loginApp === 'mobile'
                      ? '如：iPhone 15 副机'
                      : '空间名或设备备注'
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <div className="flex items-center justify-between">
                <label className={LABEL_CLASS} htmlFor="soc-phone">
                  绑定手机（建议脱敏）
                </label>
                {form.bindPhone && /^(\+?86[-\s]?)?1\d{10}$/.test(form.bindPhone.trim()) && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, bindPhone: maskPhoneIfPlain(form.bindPhone) })}
                    className="mb-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    一键脱敏
                  </button>
                )}
              </div>
              <input
                id="soc-phone"
                value={form.bindPhone}
                onChange={(e) => setForm({ ...form, bindPhone: e.target.value })}
                className={INPUT_CLASS}
                placeholder="138****5678"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-email">
                绑定邮箱
              </label>
              <input
                id="soc-email"
                value={form.bindEmail}
                onChange={(e) => setForm({ ...form, bindEmail: e.target.value })}
                className={INPUT_CLASS}
                placeholder="name@example.com"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-holder">
                实名主体 / 归属人
              </label>
              <input
                id="soc-holder"
                value={form.realNameHolder}
                onChange={(e) => setForm({ ...form, realNameHolder: e.target.value })}
                className={INPUT_CLASS}
                placeholder="个人 / 公司营业执照"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-studio">
                创作后台 URL
              </label>
              <input
                id="soc-studio"
                type="url"
                value={form.studioUrl}
                onChange={(e) => setForm({ ...form, studioUrl: e.target.value })}
                className={INPUT_CLASS}
                placeholder="https://creator..."
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-url">
                公开主页 URL
              </label>
              <input
                id="soc-url"
                type="url"
                value={form.profileUrl}
                onChange={(e) => setForm({ ...form, profileUrl: e.target.value })}
                className={INPUT_CLASS}
                placeholder="https://..."
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-followers">
                当前粉丝数
              </label>
              <input
                id="soc-followers"
                type="number"
                min={0}
                value={followersDraft}
                onChange={(e) => setFollowersDraft(e.target.value)}
                className={INPUT_CLASS}
                placeholder="如：1250"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-cadence">
                更新周期（天，0 不提醒）
              </label>
              <input
                id="soc-cadence"
                type="number"
                min={0}
                value={form.cadenceDays}
                onChange={(e) => setForm({ ...form, cadenceDays: Math.max(0, Number(e.target.value) || 0) })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-posted">
                最近发文日
              </label>
              <input
                id="soc-posted"
                type="date"
                value={form.lastPostedAt}
                onChange={(e) => setForm({ ...form, lastPostedAt: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-vault">
                密码库位置
              </label>
              <AppSelect
                id="soc-vault"
                ariaLabel="密码管理工具"
                size="md"
                fullWidth
                value={form.vaultApp}
                onChange={(v) => setForm({ ...form, vaultApp: v as VaultApp })}
                options={[
                  { value: 'passwords', label: 'Apple 密码' },
                  { value: 'keychain', label: '钥匙串访问' },
                  { value: '1password', label: '1Password' },
                  { value: 'bitwarden', label: 'Bitwarden' },
                  { value: 'other', label: '其他' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-tags">
                标签（逗号分隔）
              </label>
              <input
                id="soc-tags"
                value={tagsDraft}
                onChange={(e) => setTagsDraft(e.target.value)}
                className={INPUT_CLASS}
                placeholder="如：蓝V, 已实名, 商业化"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="soc-vhint">
                密码库检索词
              </label>
              <input
                id="soc-vhint"
                value={form.vaultHint}
                onChange={(e) => setForm({ ...form, vaultHint: e.target.value })}
                className={INPUT_CLASS}
                placeholder="在 Apple 密码中搜索的关键词"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="soc-note">
              非敏感运营备注（人设定位、限流原因、交接提示等）
            </label>
            <textarea
              id="soc-note"
              rows={2}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <AppCheckbox
              checked={form.pinned}
              onChange={(checked) => setForm({ ...form, pinned: checked })}
              label="置顶该核心大号"
            />
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>
                取消
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? '保存中...' : '保存社媒账号'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Batch Paste Import Modal */}
      <Modal
        open={importOpen}
        title="批量粘贴导入社媒账号（支持 Excel / 飞书表格 / CSV）"
        onClose={() => setImportOpen(false)}
        widthClass="max-w-3xl"
      >
        <div className="space-y-3.5">
          <div className="flex items-start gap-2 rounded-lg bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--success)] mt-0.5" />
            <div>
              直接从 Excel、飞书表格或 Numbers 复制整块区域粘贴到下方，系统自动识别中文表头（如
              <code className="mx-1">平台、项目、昵称、账号ID、状态、登录环境、绑定手机、粉丝数、备注</code>
              ），自动脱敏 11 位手机号，并强制拦截明文密码与密钥。
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              粘贴表格文本（Tab 或逗号分隔）
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void copyText(IMPORT_TEMPLATE.split('\n')[0], '标准表头')}
              >
                <Copy className="h-3.5 w-3.5" />
                复制标准表头
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setImportText(IMPORT_TEMPLATE)}
              >
                填入示例数据
              </Button>
            </div>
          </div>

          <textarea
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="平台&#9;项目&#9;昵称&#9;账号ID&#9;登录环境&#9;绑定手机&#9;粉丝数&#9;备注"
            className={`${INPUT_CLASS} font-mono text-xs`}
          />

          {parsedImport.rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Badge tone="success">有效可导入 {parsedImport.validCount} 条</Badge>
                  {parsedImport.duplicateCount > 0 && (
                    <Badge tone="warning">重复 {parsedImport.duplicateCount} 条</Badge>
                  )}
                  {parsedImport.errorCount > 0 && (
                    <Badge tone="danger">拦截/错误 {parsedImport.errorCount} 条</Badge>
                  )}
                </div>
                <AppCheckbox
                  checked={skipDuplicates}
                  onChange={setSkipDuplicates}
                  label="自动跳过重复账号"
                />
              </div>

              <div className="max-h-52 overflow-auto rounded-lg border border-[var(--border-default)]">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-1.5">#</th>
                      <th className="px-2.5 py-1.5">平台</th>
                      <th className="px-2.5 py-1.5">项目</th>
                      <th className="px-2.5 py-1.5">昵称 / ID</th>
                      <th className="px-2.5 py-1.5">登录环境</th>
                      <th className="px-2.5 py-1.5">校验状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {parsedImport.rows.map((r) => (
                      <tr key={r.rowIndex}>
                        <td className="px-2.5 py-1.5 tabular-nums text-[var(--text-muted)]">
                          {r.rowIndex}
                        </td>
                        <td className="px-2.5 py-1.5 font-medium">{r.draft.platformLabel}</td>
                        <td className="px-2.5 py-1.5">{r.draft.project}</td>
                        <td className="px-2.5 py-1.5">
                          {r.draft.nickname}
                          {r.draft.handle ? ` (${r.draft.handle})` : ''}
                        </td>
                        <td className="px-2.5 py-1.5 text-[var(--text-muted)]">
                          {formatLoginEnvText(r.draft)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {r.error ? (
                            <span className="text-[var(--danger)]">{r.error}</span>
                          ) : r.duplicateOf ? (
                            <span className="text-amber-600 dark:text-amber-300">{r.duplicateOf}</span>
                          ) : (
                            <span className="text-[var(--success)]">校验通过</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={importing || parsedImport.validCount === 0}
              onClick={() => void handleConfirmImport()}
            >
              {importing
                ? '导入中...'
                : `确认导入 ${parsedImport.validCount} 条账号`}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Project / Brand Manager Modal */}
      <Modal
        open={projectManagerOpen}
        onClose={() => setProjectManagerOpen(false)}
        title="管理项目 / 品牌"
        widthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              value={newProjectDraft}
              onChange={(e) => setNewProjectDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddProjectName();
                }
              }}
              className={INPUT_CLASS}
              placeholder="输入新项目或品牌名称..."
            />
            <Button
              variant="primary"
              size="md"
              disabled={!newProjectDraft.trim() || projectBusy}
              onClick={() => void handleAddProjectName()}
            >
              <Plus className="h-3.5 w-3.5" />
              添加
            </Button>
          </div>

          {editableProjects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-default)] py-6 text-center text-xs text-[var(--text-muted)]">
              暂无预设项目，可在上方输入添加。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] max-h-[300px] overflow-y-auto">
              {editableProjects.map((name) => {
                const isEditing = editingProjectName === name;
                const usedCount = accounts.filter((a) => a.project.trim() === name).length;
                return (
                  <div
                    key={name}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--bg-surface)]"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          value={renameProjectDraft}
                          onChange={(e) => setRenameProjectDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleConfirmRenameProject(name);
                            } else if (e.key === 'Escape') {
                              setEditingProjectName(null);
                            }
                          }}
                          className={INPUT_CLASS}
                          autoFocus
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={projectBusy || !renameProjectDraft.trim()}
                          onClick={() => void handleConfirmRenameProject(name)}
                        >
                          保存
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingProjectName(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <span className="truncate font-medium text-[var(--text-primary)]">{name}</span>
                          {usedCount > 0 && (
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {usedCount} 个账号
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            ariaLabel={`重命名 ${name}`}
                            onClick={() => {
                              setEditingProjectName(name);
                              setRenameProjectDraft(name);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            ariaLabel={`删除 ${name}`}
                            disabled={projectBusy}
                            onClick={() => void handleDeleteProjectName(name)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)]">
            <Button
              variant="ghost"
              size="sm"
              disabled={projectBusy}
              onClick={async () => {
                if (!onUpdateProjects) return;
                setProjectBusy(true);
                try {
                  await onUpdateProjects(DEFAULT_SOCIAL_PROJECTS);
                  onNotify('已恢复默认项目分类');
                } finally {
                  setProjectBusy(false);
                }
              }}
            >
              恢复默认
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setProjectManagerOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>

      {/* Encrypted Social Credential Vault Modals */}
      <SocialVaultUnlockModal
        open={vaultUnlockOpen}
        mode={vaultUnlockMode}
        vaultStatus={vaultStatus}
        pendingAccountLabel={
          pendingVaultAccount
            ? `${pendingVaultAccount.platformLabel} · ${pendingVaultAccount.nickname}`
            : undefined
        }
        onClose={() => {
          setVaultUnlockOpen(false);
          setPendingVaultAccount(null);
        }}
        onSuccess={(nextStatus) => {
          setVaultStatus(nextStatus);
          setVaultUnlockOpen(false);
          if (pendingVaultAccount && nextStatus.unlocked) {
            const target = pendingVaultAccount;
            setPendingVaultAccount(null);
            setActiveVaultAccount(target);
          } else {
            setPendingVaultAccount(null);
          }
        }}
        onNotify={onNotify}
      />

      <SocialVaultSecretModal
        open={activeVaultAccount !== null}
        account={activeVaultAccount}
        onClose={() => setActiveVaultAccount(null)}
        onVaultLocked={() => {
          const target = activeVaultAccount;
          setActiveVaultAccount(null);
          void refreshVaultStatus();
          onNotify('加密保险箱已自动锁定，请重新输入主密码解锁');
          if (target) {
            openVaultUnlockModal('unlock', target);
          }
        }}
        onSavedIdsChanged={(savedAccountIds) => {
          if (savedAccountIds) {
            setVaultStatus((prev) => (prev ? { ...prev, savedAccountIds } : prev));
          }
          void refreshVaultStatus();
        }}
        onNotify={onNotify}
      />
    </div>
  );
}
