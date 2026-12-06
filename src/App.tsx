import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronsDownUp,
  ChevronsUpDown,
  GitBranch,
  Menu,
  Moon,
  Pencil,
  Plug,
  Search,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  resolveScanPermissions,
  type AccountRecord,
  type AccountingSnapshot,
  type AiAssistantProposedAction,
  type AiDiscoveredProject,
  type AiIntegrationStatus,
  type AiProjectSummary,
  type AiProjectsSnapshot,
  type ApiVaultSnapshot,
  type AppMeta,
  type BookmarkMeta,
  type CustomBookmark,
  type DailyDigestSnapshot,
  type DailyExecutiveBrief,
  type ExpertsSnapshot,
  type GithubAccountMeta,
  type GithubAccountsSnapshot,
  type LocalServicesSnapshot,
  type McpHubSnapshot,
  type MemoItem,
  type MethodWorkflowItem,
  type ModuleId,
  type PersonalMemorySnapshot,
  type PinnedPath,
  type ProjectProgress,
  type RelayMonitorPayload,
  type ScannedApp,
  type ScannedBookmark,
  type ScannedSkill,
  type ServerConfig,
  type ServerMetrics,
  type SkillMeta,
  type SocialLoginApp,
  type SocialOpsSnapshot,
  type StoreData,
  type TaskItem,
  type TaskPriority,
  type VaultApp,
  type VaultCapabilities,
  type VideoFavoritesSnapshot,
  type WeatherCity,
  type WeatherPayload,
  type WebsiteConfig,
  type WebsiteIntegrationsStatus,
  type WebsiteSnapshot,
  type WeeklySummarySnapshot,
} from '../shared/types';
import { api } from './lib/api';
import { hasValidWeatherData } from './lib/format';
import {
  ALL_NAV_FOLDER_IDS,
  DEFAULT_EXPANDED_NAV_FOLDERS,
  NAV_EXPANDED_STORAGE_KEY,
  NAV_SECTIONS,
  NAV_TREE,
  aggregateFolderBadge,
  ensureFolderExpandedForModule,
  isFolderActive,
  normalizeExpandedFolders,
  toggleNavFolder,
  type NavFolderId,
} from './lib/navigation';
import {
  flushTelemetryQueue,
  trackFeatureAction,
  trackModuleDuration,
  trackModuleView,
} from './lib/telemetry';
import { Button as HeroButton, Chip as HeroChip, Disclosure as HeroDisclosure } from '@heroui/react';
import {
  AppAlert,
  AppDrawer,
  AppKbd,
  AppPopover,
  AppScrollShadow,
  AppSeparator,
  AppToastProvider,
  Badge,
  Button,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  Tip,
  notifyToast,
} from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { TopBarClock } from './components/TopBarClock';
import { WeatherIcon } from './components/WeatherIcon';
import { OverviewModule } from './modules/OverviewModule';
import {
  consumePendingModuleAfterReload,
  lazyWithRetry,
  setCurrentTargetModule,
} from './lib/lazyWithRetry';

const CommandPalette = lazyWithRetry(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const AiAssistantDrawer = lazyWithRetry(() =>
  import('./components/AiAssistantDrawer').then((m) => ({ default: m.AiAssistantDrawer }))
);
const ExternalAiAccessModal = lazyWithRetry(() =>
  import('./components/ExternalAiAccessModal').then((m) => ({ default: m.ExternalAiAccessModal }))
);
const UsageStatsModal = lazyWithRetry(() =>
  import('./components/UsageStatsModal').then((m) => ({ default: m.UsageStatsModal }))
);
const WorkspaceSettingsModal = lazyWithRetry(() =>
  import('./modules/WorkspaceSettingsModal').then((m) => ({
    default: m.WorkspaceSettingsModal,
  }))
);
const FirstRunOnboardingModal = lazyWithRetry(() =>
  import('./components/FirstRunOnboardingModal').then((m) => ({
    default: m.FirstRunOnboardingModal,
  }))
);
type SettingsTabId = import('./modules/WorkspaceSettingsModal').SettingsTabId;
const TasksModule = lazyWithRetry(() =>
  import('./modules/TasksModule').then((m) => ({ default: m.TasksModule }))
);
const ProgressModule = lazyWithRetry(() =>
  import('./modules/ProgressModule').then((m) => ({ default: m.ProgressModule }))
);
const AiProjectsModule = lazyWithRetry(() =>
  import('./modules/AiProjectsModule').then((m) => ({ default: m.AiProjectsModule }))
);
const DailyDigestModule = lazyWithRetry(() =>
  import('./modules/DailyDigestModule').then((m) => ({ default: m.DailyDigestModule }))
);
const WeeklySummaryModule = lazyWithRetry(() =>
  import('./modules/WeeklySummaryModule').then((m) => ({ default: m.WeeklySummaryModule }))
);
const MemosModule = lazyWithRetry(() =>
  import('./modules/MemosModule').then((m) => ({ default: m.MemosModule }))
);
const VideoFavoritesModule = lazyWithRetry(() =>
  import('./modules/VideoFavoritesModule').then((m) => ({ default: m.VideoFavoritesModule }))
);
const PersonalMemoryModule = lazyWithRetry(() =>
  import('./modules/PersonalMemoryModule').then((m) => ({ default: m.PersonalMemoryModule }))
);
const ExpertsModule = lazyWithRetry(() =>
  import('./modules/ExpertsModule').then((m) => ({ default: m.ExpertsModule }))
);
const WorkflowsModule = lazyWithRetry(() =>
  import('./modules/WorkflowsModule').then((m) => ({ default: m.WorkflowsModule }))
);
const BookmarksModule = lazyWithRetry(() =>
  import('./modules/BookmarksModule').then((m) => ({ default: m.BookmarksModule }))
);
const ServersModule = lazyWithRetry(() =>
  import('./modules/ServersModule').then((m) => ({ default: m.ServersModule }))
);
const LocalServicesModule = lazyWithRetry(() =>
  import('./modules/LocalServicesModule').then((m) => ({ default: m.LocalServicesModule }))
);
const WebsitesModule = lazyWithRetry(() =>
  import('./modules/WebsitesModule').then((m) => ({ default: m.WebsitesModule }))
);
const GithubModule = lazyWithRetry(() =>
  import('./modules/GithubModule').then((m) => ({ default: m.GithubModule }))
);
const SoftwareModule = lazyWithRetry(() =>
  import('./modules/SoftwareModule').then((m) => ({ default: m.SoftwareModule }))
);
const FilesModule = lazyWithRetry(() =>
  import('./modules/FilesModule').then((m) => ({ default: m.FilesModule }))
);
const SkillsModule = lazyWithRetry(() =>
  import('./modules/SkillsModule').then((m) => ({ default: m.SkillsModule }))
);
const McpHubModule = lazyWithRetry(() =>
  import('./modules/McpHubModule').then((m) => ({ default: m.McpHubModule }))
);
const AccountsModule = lazyWithRetry(() =>
  import('./modules/AccountsModule').then((m) => ({ default: m.AccountsModule }))
);
const RelayMonitorModule = lazyWithRetry(() =>
  import('./modules/RelayMonitorModule').then((m) => ({ default: m.RelayMonitorModule }))
);
const SocialHubModule = lazyWithRetry(() =>
  import('./modules/SocialHubModule').then((m) => ({ default: m.SocialHubModule }))
);
const AccountingModule = lazyWithRetry(() =>
  import('./modules/AccountingModule').then((m) => ({ default: m.AccountingModule }))
);
const WeatherModule = lazyWithRetry(() =>
  import('./modules/WeatherModule').then((m) => ({ default: m.WeatherModule }))
);

const ARTISTIC_NAME_PRESETS = [
  { name: '司南 · 澄宇', subtitle: 'Sinan Deck', desc: '司南定方向，澄宇观全局，清朗克制' },
  { name: '见微阁', subtitle: 'Jianwei Atelier', desc: '呼应老子「天下大事，必作于细」' },
  { name: '经纬台', subtitle: 'Meridian Deck', desc: '经纬织就软件、技能、任务与时间' },
  { name: '素履中枢', subtitle: 'Sulu Studio', desc: '素履以往，静水流深的东方极简器物感' },
  { name: '星图工坊', subtitle: 'Astrolabe Deck', desc: '以星盘统筹技能、计划与人生航线' },
  { name: '止水台', subtitle: 'Stillwater Deck', desc: '喧嚣之外的一方静谧个人中枢' },
];

function loadInitialExpandedNavFolders(): NavFolderId[] {
  try {
    const raw = window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY);
    if (!raw) return [...DEFAULT_EXPANDED_NAV_FOLDERS];
    return normalizeExpandedFolders(JSON.parse(raw));
  } catch {
    return [...DEFAULT_EXPANDED_NAV_FOLDERS];
  }
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>(
    () => consumePendingModuleAfterReload() ?? 'overview'
  );
  setCurrentTargetModule(activeModule);
  const [expandedNavFolders, setExpandedNavFolders] = useState<NavFolderId[]>(
    loadInitialExpandedNavFolders
  );
  const [store, setStore] = useState<StoreData | null>(null);
  const [apps, setApps] = useState<ScannedApp[]>([]);
  const [skills, setSkills] = useState<ScannedSkill[]>([]);
  const [skillCount, setSkillCount] = useState(0);
  const [starredSkillCount, setStarredSkillCount] = useState(0);
  const [bookmarks, setBookmarks] = useState<ScannedBookmark[]>([]);
  const [bookmarksSourceFound, setBookmarksSourceFound] = useState(false);
  const [bookmarksSourceLabel, setBookmarksSourceLabel] = useState('');
  const [initialBookmarkCategory, setInitialBookmarkCategory] = useState<string | null>(null);
  const [serverMetrics, setServerMetrics] = useState<Record<string, ServerMetrics>>({});
  const [loadingServers, setLoadingServers] = useState(false);
  const [localServices, setLocalServices] = useState<LocalServicesSnapshot | null>(null);
  const [loadingLocalServices, setLoadingLocalServices] = useState(false);
  const [githubAccounts, setGithubAccounts] = useState<GithubAccountsSnapshot | null>(null);
  const [loadingGithubAccounts, setLoadingGithubAccounts] = useState(false);
  const [switchingGithubLogin, setSwitchingGithubLogin] = useState<string | null>(null);
  const [aiProjects, setAiProjects] = useState<AiProjectsSnapshot | null>(null);
  const [loadingAiProjects, setLoadingAiProjects] = useState(false);
  const [aiProjectSummaries, setAiProjectSummaries] = useState<Record<string, AiProjectSummary>>({});
  const [aiStatus, setAiStatus] = useState<AiIntegrationStatus | null>(null);
  const [dailyDigest, setDailyDigest] = useState<DailyDigestSnapshot | null>(null);
  const [loadingDailyDigest, setLoadingDailyDigest] = useState(false);
  const [generatingDigest, setGeneratingDigest] = useState(false);
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummarySnapshot | null>(null);
  const [loadingWeeklySummary, setLoadingWeeklySummary] = useState(false);
  const [apiVault, setApiVault] = useState<ApiVaultSnapshot | null>(null);
  const [mcpHub, setMcpHub] = useState<McpHubSnapshot | null>(null);
  const [loadingMcpHub, setLoadingMcpHub] = useState(false);
  const [loadingApiVault, setLoadingApiVault] = useState(false);
  const [personalMemory, setPersonalMemory] = useState<PersonalMemorySnapshot | null>(null);
  const [loadingPersonalMemory, setLoadingPersonalMemory] = useState(false);
  const [videoFavorites, setVideoFavorites] = useState<VideoFavoritesSnapshot | null>(null);
  const [loadingVideoFavorites, setLoadingVideoFavorites] = useState(false);
  const [expertsSnapshot, setExpertsSnapshot] = useState<ExpertsSnapshot | null>(null);
  const [loadingExperts, setLoadingExperts] = useState(false);
  const [expertJumpTarget, setExpertJumpTarget] = useState<{
    expertId?: string;
    articleId?: string;
  } | null>(null);
  const [relayMonitor, setRelayMonitor] = useState<RelayMonitorPayload | null>(null);
  const [loadingRelays, setLoadingRelays] = useState(false);
  const [probingRelayId, setProbingRelayId] = useState<string | null>(null);
  const [accountingSnapshot, setAccountingSnapshot] = useState<AccountingSnapshot | null>(null);
  const [loadingAccounting, setLoadingAccounting] = useState(false);
  const [socialOps, setSocialOps] = useState<SocialOpsSnapshot | null>(null);
  const [loadingSocialOps, setLoadingSocialOps] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMounted, setAssistantMounted] = useState(false);
  const [externalAiOpen, setExternalAiOpen] = useState(false);
  const [usageStatsOpen, setUsageStatsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('ai');
  const [reopenOnboarding, setReopenOnboarding] = useState(false);
  const [editionBadge, setEditionBadge] = useState<string>(() => {
    return (
      (window as unknown as { __STILLWATER_DESKTOP__?: { editionBadge?: string } })
        .__STILLWATER_DESKTOP__?.editionBadge || ''
    );
  });
  const isMacOverlay =
    Boolean(
      (window as unknown as { __STILLWATER_DESKTOP__?: { overlayTitlebar?: boolean } })
        .__STILLWATER_DESKTOP__?.overlayTitlebar
    ) || document.documentElement.dataset.desktopOverlay === 'true';
  const loadedDomainsRef = useRef<Set<string>>(new Set());
  const telemetryActiveModRef = useRef<ModuleId | null>(null);
  const telemetryVisibleStartRef = useRef<number | null>(null);
  const [executiveBrief, setExecutiveBrief] = useState<DailyExecutiveBrief | null>(null);
  const [websiteSnapshots, setWebsiteSnapshots] = useState<Record<string, WebsiteSnapshot>>({});
  const [websiteIntegrations, setWebsiteIntegrations] =
    useState<WebsiteIntegrationsStatus | null>(null);
  const [probingWebsites, setProbingWebsites] = useState(false);
  const [vaultCapabilities, setVaultCapabilities] = useState<VaultCapabilities>({
    passwordsApp: true,
    keychainAccess: true,
    onePassword: false,
    bitwarden: false,
  });
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null);
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [brandNameDraft, setBrandNameDraft] = useState('');
  const [brandSubDraft, setBrandSubDraft] = useState('');
  const [brandMottoDraft, setBrandMottoDraft] = useState('');

  const notify = useCallback((message: string) => {
    notifyToast(message);
  }, []);

  useEffect(() => {
    setExpandedNavFolders((prev) => ensureFolderExpandedForModule(prev, activeModule));
  }, [activeModule]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NAV_EXPANDED_STORAGE_KEY, JSON.stringify(expandedNavFolders));
    } catch {
      // ignore storage errors
    }
  }, [expandedNavFolders]);

  // Local usage telemetry: track module views & foreground-only active duration
  const storeReady = Boolean(store);
  useEffect(() => {
    if (!storeReady) return;
    const now = Date.now();
    const prevMod = telemetryActiveModRef.current;
    if (prevMod && prevMod !== activeModule && telemetryVisibleStartRef.current !== null) {
      trackModuleDuration(prevMod, now - telemetryVisibleStartRef.current);
    }
    telemetryActiveModRef.current = activeModule;
    telemetryVisibleStartRef.current =
      document.visibilityState === 'visible' ? now : null;
    trackModuleView(activeModule);
  }, [storeReady, activeModule]);

  useEffect(() => {
    const flushActiveDuration = (preferBeacon: boolean) => {
      const mod = telemetryActiveModRef.current;
      const start = telemetryVisibleStartRef.current;
      if (mod && start !== null) {
        trackModuleDuration(mod, Date.now() - start);
        telemetryVisibleStartRef.current = null;
      }
      flushTelemetryQueue(preferBeacon);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushActiveDuration(true);
      } else if (telemetryActiveModRef.current) {
        telemetryVisibleStartRef.current = Date.now();
      }
    };

    const onPageHide = () => {
      flushActiveDuration(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  useEffect(() => {
    if (assistantOpen) setAssistantMounted(true);
  }, [assistantOpen]);

  // Global Cmd+K (search) & Cmd+J (AI assistant) shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => {
          if (!open) trackFeatureAction('open_command_palette', '全局搜索 (⌘K)', telemetryActiveModRef.current ?? undefined);
          return !open;
        });
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAssistantOpen((open) => {
          if (!open) trackFeatureAction('open_ai_assistant', 'AI 参谋 (⌘J)', telemetryActiveModRef.current ?? undefined);
          return !open;
        });
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsInitialTab('ai');
        setSettingsOpen((open) => !open);
      }
    };
    const onOpenSettingsEvent = () => {
      setSettingsInitialTab('ai');
      setSettingsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('stillwater:open-settings', onOpenSettingsEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('stillwater:open-settings', onOpenSettingsEvent);
    };
  }, []);

  // Theme & document title sync (also aligns HeroUI v3 data-theme attribute)
  useEffect(() => {
    const isDark = store?.settings.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  }, [store?.settings.theme]);

  useEffect(() => {
    if (store?.settings.deckName) {
      const base = store.settings.deckSubtitle
        ? `${store.settings.deckName} · ${store.settings.deckSubtitle}`
        : store.settings.deckName;
      document.title = editionBadge ? `${base}（${editionBadge}）` : base;
    }
  }, [store?.settings.deckName, store?.settings.deckSubtitle, editionBadge]);

  const refreshAllServers = useCallback(async (force = false) => {
    setLoadingServers(true);
    try {
      const res = await api.getServersMetrics(force);
      setServerMetrics(res.metrics);
    } catch {
      // silent fallback
    } finally {
      setLoadingServers(false);
    }
  }, []);

  const refreshLocalServices = useCallback(async (force = false) => {
    setLoadingLocalServices(true);
    try {
      const res = await api.getLocalServices(force);
      setLocalServices(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingLocalServices(false);
    }
  }, []);

  const refreshGithubAccounts = useCallback(async (force = false) => {
    setLoadingGithubAccounts(true);
    try {
      const res = await api.getGithubAccounts(force);
      setGithubAccounts(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingGithubAccounts(false);
    }
  }, []);

  const handleSwitchGithubAccount = useCallback(
    async (
      login: string,
      options?: { syncGitIdentity?: boolean; gitName?: string; gitEmail?: string }
    ) => {
      setSwitchingGithubLogin(login);
      try {
        const res = await api.switchGithubAccount({
          login,
          syncGitIdentity: options?.syncGitIdentity,
          gitName: options?.gitName,
          gitEmail: options?.gitEmail,
        });
        trackFeatureAction('github_switch', '切换 GitHub 账号', 'github');
        setGithubAccounts(res.snapshot);
        const extras: string[] = [];
        if (res.importedFromKeychain) extras.push('已从 macOS 钥匙串纳管至 gh');
        if (res.syncedGitIdentity) extras.push('已同步 git 提交身份');
        notify(
          `已切换全局 GitHub 账号为 @${login}${extras.length ? `（${extras.join('，')}）` : ''}`
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : '切换 GitHub 账号失败');
      } finally {
        setSwitchingGithubLogin(null);
      }
    },
    [notify]
  );

  const refreshAiProjects = useCallback(async (force = false) => {
    setLoadingAiProjects(true);
    try {
      const res = await api.getAiProjects(force);
      setAiProjects(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingAiProjects(false);
    }
  }, []);

  const refreshDailyDigest = useCallback(async () => {
    setLoadingDailyDigest(true);
    try {
      const res = await api.getDailyDigest();
      setDailyDigest(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingDailyDigest(false);
    }
  }, []);

  const refreshWeeklySummary = useCallback(async () => {
    setLoadingWeeklySummary(true);
    try {
      const res = await api.getWeeklySummary();
      setWeeklySummary(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingWeeklySummary(false);
    }
  }, []);

  const refreshApiVault = useCallback(async () => {
    setLoadingApiVault(true);
    try {
      const res = await api.scanApiVault();
      setApiVault(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingApiVault(false);
    }
  }, []);

  const refreshPersonalMemory = useCallback(async () => {
    setLoadingPersonalMemory(true);
    try {
      const res = await api.getPersonalMemory();
      setPersonalMemory(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingPersonalMemory(false);
    }
  }, []);

  const refreshVideoFavorites = useCallback(async () => {
    setLoadingVideoFavorites(true);
    try {
      const res = await api.getVideoFavorites();
      setVideoFavorites(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingVideoFavorites(false);
    }
  }, []);

  const refreshExperts = useCallback(async () => {
    setLoadingExperts(true);
    try {
      const res = await api.getExperts();
      setExpertsSnapshot(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingExperts(false);
    }
  }, []);

  const refreshRelays = useCallback(async () => {
    setLoadingRelays(true);
    try {
      const res = await api.getRelays();
      setRelayMonitor(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingRelays(false);
    }
  }, []);

  const refreshAccounting = useCallback(async () => {
    setLoadingAccounting(true);
    try {
      const res = await api.getAccounting();
      setAccountingSnapshot(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingAccounting(false);
    }
  }, []);

  const refreshSocialOps = useCallback(async () => {
    setLoadingSocialOps(true);
    try {
      const res = await api.getSocialOps();
      setSocialOps(res);
    } catch {
      // silent fallback
    } finally {
      setLoadingSocialOps(false);
    }
  }, []);

  const refreshSkills = useCallback(async (force = false) => {
    try {
      const res = await api.scanSkills(force);
      setSkills(res.skills);
      setSkillCount(res.skills.length);
      setStarredSkillCount(res.skills.filter((s) => s.meta.starred).length);
    } catch {
      // silent fallback
    }
  }, []);

  const refreshMcpHub = useCallback(async () => {
    setLoadingMcpHub(true);
    try {
      const data = await api.getMcpHub();
      setMcpHub(data);
    } catch {
      // silent fallback
    } finally {
      setLoadingMcpHub(false);
    }
  }, []);

  const refreshWebsiteSnapshots = useCallback(async () => {
    try {
      const res = await api.getWebsiteSnapshots();
      setWebsiteSnapshots(res.snapshots);
      setWebsiteIntegrations(res.integrations);
    } catch {
      // silent fallback
    }
  }, []);

  // Initial lightweight load: only homepage essentials (no eager SSH / lsof / 390KB skills / 398KB relays)
  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    loadedDomainsRef.current.clear();
    try {
      const data = await api.bootstrap();
      setStore(data.store);
      setApps(data.apps);
      if (data.skills.length > 0) {
        setSkills(data.skills);
        loadedDomainsRef.current.add('skills');
      }
      setSkillCount(data.skillCount ?? data.skills.length);
      setStarredSkillCount(
        data.starredSkillCount ?? data.skills.filter((s) => s.meta.starred).length
      );
      setBookmarks(data.bookmarks ?? []);
      setBookmarksSourceFound(Boolean(data.bookmarksSourceFound));
      setBookmarksSourceLabel(data.bookmarksSourceLabel ?? '');
      setVaultCapabilities(data.vaultCapabilities);
      if (data.editionBadge) {
        setEditionBadge(data.editionBadge);
      }
      api
        .getWeather(data.store.settings.activeCityId)
        .then(setWeather)
        .catch(() => undefined);
      const perms = resolveScanPermissions(data.store.settings);
      if (perms.github) {
        void refreshGithubAccounts(false);
      } else {
        setGithubAccounts(null);
      }
      if (!perms.skills) setSkills([]);
      if (!perms.aiProjects) setAiProjects(null);
      if (!perms.mcp) setMcpHub(null);
      if (!perms.apiVault) setApiVault(null);
      if (!perms.relays) setRelayMonitor(null);
      void refreshDailyDigest();
      void refreshWeeklySummary();
      api
        .getExecutiveBrief()
        .then((res) => {
          setExecutiveBrief(res.brief);
          setAiStatus(res.status);
        })
        .catch(() => undefined);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '无法连接本地面板服务');
    } finally {
      setLoading(false);
    }
  }, [refreshGithubAccounts, refreshDailyDigest, refreshWeeklySummary]);

  // Poll weekly summary only while a background generation job is running
  const weeklyRunActive = Boolean(
    weeklySummary?.activeRun &&
      (weeklySummary.activeRun.phase === 'scanning' ||
        weeklySummary.activeRun.phase === 'generating' ||
        weeklySummary.activeRun.phase === 'saving')
  );
  useEffect(() => {
    if (!weeklyRunActive) return;
    const timer = window.setInterval(() => {
      api
        .getWeeklySummary()
        .then((next) => {
          setWeeklySummary(next);
          if (!next.activeRun) {
            const latestRun = next.recentRuns[0];
            if (latestRun?.phase === 'completed') {
              notify(`本周总结已生成：${latestRun.targetDate}`);
              api
                .getExecutiveBrief()
                .then((res) => setAiStatus(res.status))
                .catch(() => undefined);
            } else if (latestRun?.phase === 'failed') {
              notify(`周报生成失败：${latestRun.error || '请检查日志'}`);
            } else if (latestRun?.phase === 'cancelled') {
              notify('已中止周报生成');
            }
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [weeklyRunActive, notify]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // On-demand lazy data loading when entering heavy modules or opening Cmd+K global search
  useEffect(() => {
    if (!store) return;
    const loaded = loadedDomainsRef.current;

    const ensure = (key: string, loader: () => void) => {
      if (loaded.has(key)) return;
      loaded.add(key);
      loader();
    };

    if (activeModule === 'skills' || paletteOpen) {
      ensure('skills', () => void refreshSkills(false));
    }
    if (activeModule === 'mcp_hub' || paletteOpen) {
      ensure('mcp_hub', () => void refreshMcpHub());
    }
    if (
      activeModule === 'accounts' ||
      activeModule === 'api_relays' ||
      activeModule === 'github' ||
      paletteOpen
    ) {
      ensure('relays', () => void refreshRelays());
      ensure('api_vault', () => void refreshApiVault());
    }
    if (activeModule === 'social_accounts' || activeModule === 'overview') {
      ensure('social_ops', () => void refreshSocialOps());
    }
    if (activeModule === 'ai_projects' || paletteOpen) {
      ensure('ai_projects', () => {
        void refreshAiProjects(false);
        api
          .getAiProjectSummaries()
          .then((res) => {
            setAiProjectSummaries(res.summaries);
            setAiStatus(res.status);
          })
          .catch(() => undefined);
      });
    }
    if (activeModule === 'personal_memory' || paletteOpen) {
      ensure('personal_memory', () => void refreshPersonalMemory());
    }
    if (activeModule === 'video_favorites' || paletteOpen) {
      ensure('video_favorites', () => void refreshVideoFavorites());
    }
    if (activeModule === 'experts' || paletteOpen || assistantOpen) {
      ensure('experts', () => void refreshExperts());
    }
    if (activeModule === 'servers' && store.servers.length > 0) {
      ensure('servers', () => void refreshAllServers(false));
    }
    if (activeModule === 'local_services') {
      ensure('local_services', () => void refreshLocalServices(false));
    }
    if (activeModule === 'websites') {
      ensure('websites', () => void refreshWebsiteSnapshots());
    }
    if (activeModule === 'accounting') {
      ensure('accounting', () => void refreshAccounting());
    }
  }, [
    store,
    activeModule,
    paletteOpen,
    assistantOpen,
    refreshSkills,
    refreshRelays,
    refreshApiVault,
    refreshAiProjects,
    refreshPersonalMemory,
    refreshVideoFavorites,
    refreshExperts,
    refreshAllServers,
    refreshLocalServices,
    refreshWebsiteSnapshots,
    refreshAccounting,
    refreshSocialOps,
  ]);

  // System actions
  const handleLaunchApp = useCallback(
    async (app: ScannedApp) => {
      try {
        await api.launchApp(app.path);
        trackFeatureAction('launch_app', '启动本机软件', 'software');
        notify(`已启动 ${app.name}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : '启动软件失败');
      }
    },
    [notify]
  );

  const handleOpenPath = useCallback(
    async (targetPath: string, reveal = false) => {
      try {
        await api.openPath(targetPath, reveal);
        trackFeatureAction('open_path', '访达打开目录/文件', telemetryActiveModRef.current ?? 'files');
        notify(reveal ? '已在访达中定位' : '已打开目标路径');
      } catch (err) {
        notify(err instanceof Error ? err.message : '打开路径失败');
      }
    },
    [notify]
  );

  const handleOpenUrl = useCallback(
    async (
      url: string,
      options?: { browserApp?: SocialLoginApp; browserProfile?: string }
    ) => {
      try {
        const res = await api.openUrl(url, options);
        trackFeatureAction('open_url', '打开外部链接 / 导航', telemetryActiveModRef.current ?? 'bookmarks');
        notify(`已在 ${res.launchedWith || '浏览器'} 中打开链接`);
      } catch (err) {
        notify(err instanceof Error ? err.message : '打开链接失败');
      }
    },
    [notify]
  );

  const handleOpenVault = useCallback(
    async (vault: VaultApp) => {
      try {
        await api.openVault(vault);
        trackFeatureAction('open_vault', '唤起密码管理器', 'accounts');
        notify('已唤起系统密码管理器');
      } catch (err) {
        notify(err instanceof Error ? err.message : '唤起密码管理器失败');
      }
    },
    [notify]
  );

  const toggleTheme = async () => {
    if (!store) return;
    const next = store.settings.theme === 'dark' ? 'light' : 'dark';
    const settings = await api.updateSettings({ theme: next });
    trackFeatureAction('toggle_theme', '切换深浅主题', telemetryActiveModRef.current ?? undefined);
    setStore({ ...store, settings });
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
        正在初始化本地总控面板并扫描本机软件与技能...
      </div>
    );
  }

  if (loadError || !store) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] p-6 text-center">
        <p className="text-sm font-medium text-[var(--danger)]">{loadError || '加载失败'}</p>
        <button
          type="button"
          onClick={() => void loadBootstrap()}
          className="rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white cursor-pointer"
        >
          重试连接
        </button>
      </div>
    );
  }

  const badgeCount = (id: ModuleId): number | null => {
    switch (id) {
      case 'tasks':
        return store.tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress').length;
      case 'progress':
        return store.projects.length;
      case 'ai_projects':
        return aiProjects?.totals.projects ?? null;
      case 'daily_digest':
        return dailyDigest?.totalIssues ?? null;
      case 'weekly_summary':
        return weeklySummary?.totalReports ?? null;
      case 'memos':
        return (store.memos ?? []).filter((m) => !m.archived).length;
      case 'video_favorites':
        return videoFavorites ? videoFavorites.items.length : null;
      case 'personal_memory':
        return personalMemory?.totals.all ?? null;
      case 'experts':
        return expertsSnapshot?.totals.articles ?? null;
      case 'workflows':
        return store.workflows.length;
      case 'bookmarks':
        return bookmarks.length;
      case 'servers':
        return store.servers.length;
      case 'local_services':
        return localServices?.host.devServiceCount ?? null;
      case 'websites':
        return store.websites.length;
      case 'github':
        return githubAccounts ? githubAccounts.accounts.length : null;
      case 'software':
        return apps.length;
      case 'files':
        return store.pinnedPaths.length;
      case 'skills':
        return skills.length > 0 ? skills.length : skillCount;
      case 'mcp_hub':
        return mcpHub ? mcpHub.totals.uniqueServers : null;
      case 'accounts':
        return apiVault
          ? store.accounts.length + apiVault.totalItems
          : store.accounts.length > 0
            ? store.accounts.length
            : null;
      case 'api_relays':
        return relayMonitor?.totals.providerCount ?? null;
      case 'social_accounts': {
        if (socialOps) {
          const pendingCount = socialOps.schedule.filter(
            (s) => s.status === 'idea' || s.status === 'drafting' || s.status === 'ready'
          ).length;
          if (pendingCount > 0) return pendingCount;
        }
        return store.socialAccounts.length;
      }
      case 'accounting':
        return accountingSnapshot ? accountingSnapshot.summary.totalRows : null;
      default:
        return null;
    }
  };

  const renderSidebarContent = () => {
    const anyFolderExpanded = expandedNavFolders.length > 0;
    const hiddenSet = new Set<ModuleId>(
      (store.settings.hiddenModules ?? []).filter((m) => m !== 'overview')
    );
    return (
      <div className="flex h-full flex-col">
        {isMacOverlay && (
          <div data-tauri-drag-region className="hidden lg:block h-9 shrink-0 select-none" />
        )}
        <div
          className={`flex h-14 shrink-0 items-center justify-between gap-2 px-3.5 ${
            isMacOverlay
              ? 'border-b border-[var(--border-default)] lg:border-b-0'
              : 'border-b border-[var(--border-default)]'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setBrandNameDraft(store.settings.deckName || '个人总控台');
              setBrandSubDraft(store.settings.deckSubtitle || 'Stillwater Deck');
              setBrandMottoDraft(
                store.settings.motto || '天下难事，必作于易；天下大事，必作于细。—— 老子'
              );
              setBrandModalOpen(true);
            }}
            title="点击定制工作台名称与座右铭"
            className="group flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
          >
            <BrandLogo size={28} className="shadow-xs transition-transform group-hover:scale-[1.03]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 leading-tight">
                <span className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                  {store.settings.deckName || '止水台'}
                </span>
                {editionBadge && (
                  <span className="shrink-0 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--accent)]">
                    {editionBadge}
                  </span>
                )}
                <span className="truncate text-[9.5px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  {store.settings.deckSubtitle || 'Stillwater Deck'}
                </span>
                <Pencil className="h-2.5 w-2.5 shrink-0 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="mt-0.5 truncate text-[10.5px] leading-tight text-[var(--text-muted)]">
                {store.settings.motto || '人莫鉴于流水，而鉴于止水'}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="关闭侧边栏"
            className="lg:hidden p-1 text-[var(--text-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <AppScrollShadow className="flex-1 overflow-y-auto px-2.5 py-3">
          <nav className="space-y-4" aria-label="主导航">
          {NAV_SECTIONS.map((section, sectionIdx) => {
            const visibleNodes = NAV_TREE.filter((node) => {
              if (node.section !== section) return false;
              if (node.kind === 'leaf') return !hiddenSet.has(node.id);
              return node.children.some((c) => !hiddenSet.has(c.id));
            });
            if (visibleNodes.length === 0) return null;
            return (
            <div key={section} className="space-y-1">
              <div className="flex items-center justify-between px-2.5 pb-0.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
                  {section}
                </span>
                {sectionIdx === 0 && (
                  <Tip content={anyFolderExpanded ? '全部收起二级菜单' : '全部展开二级菜单'}>
                    <HeroButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onPress={() =>
                        setExpandedNavFolders(anyFolderExpanded ? [] : [...ALL_NAV_FOLDER_IDS])
                      }
                      className="h-6 md:h-6 min-w-0 gap-1 rounded-full px-2 text-[10.5px] font-medium text-muted [&_svg]:mx-0 [&_svg]:my-0"
                    >
                      {anyFolderExpanded ? (
                        <>
                          <ChevronsDownUp className="h-3 w-3" />
                          <span>收起</span>
                        </>
                      ) : (
                        <>
                          <ChevronsUpDown className="h-3 w-3" />
                          <span>展开</span>
                        </>
                      )}
                    </HeroButton>
                  </Tip>
                )}
              </div>

              {visibleNodes.map((node) => {
                const Icon = node.icon;

                if (node.kind === 'leaf') {
                  const active = activeModule === node.id;
                  const count = badgeCount(node.id);
                  return (
                    <HeroButton
                      key={node.id}
                      type="button"
                      variant={active ? 'secondary' : 'ghost'}
                      fullWidth
                      onPress={() => {
                        setActiveModule(node.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`h-9 md:h-9 justify-between rounded-xl px-2.5 text-[13px] font-medium [&_svg]:mx-0 [&_svg]:my-0 ${
                        active ? 'bg-accent-soft text-accent' : 'text-foreground/80'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{node.label}</span>
                      </span>
                      {count !== null && (
                        <HeroChip
                          size="sm"
                          variant="soft"
                          color={active ? 'accent' : 'default'}
                          className="h-5 rounded-full px-1.5 text-[10.5px] tabular-nums"
                        >
                          {count}
                        </HeroChip>
                      )}
                    </HeroButton>
                  );
                }

                const visibleChildren = node.children.filter((c) => !hiddenSet.has(c.id));
                const expanded = expandedNavFolders.includes(node.id);
                const hasActive = isFolderActive(node, activeModule);
                const folderTotal = aggregateFolderBadge(node, badgeCount);

                return (
                  <HeroDisclosure
                    key={node.id}
                    isExpanded={expanded}
                    onExpandedChange={() =>
                      setExpandedNavFolders((prev) => toggleNavFolder(prev, node.id))
                    }
                    className="w-full"
                  >
                    <HeroDisclosure.Heading className="m-0">
                      <HeroDisclosure.Trigger
                        className={`flex h-9 w-full items-center justify-between rounded-xl px-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                          !expanded && hasActive
                            ? 'bg-accent-soft text-accent'
                            : hasActive
                              ? 'text-foreground hover:bg-default/60'
                              : 'text-foreground/80 hover:bg-default/60 hover:text-foreground'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${hasActive ? 'text-accent' : ''}`}
                          />
                          <span className="truncate">{node.label}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {!expanded && folderTotal !== null && (
                            <HeroChip
                              size="sm"
                              variant="soft"
                              color={hasActive ? 'accent' : 'default'}
                              className="h-5 rounded-full px-1.5 text-[10.5px] tabular-nums"
                            >
                              {folderTotal}
                            </HeroChip>
                          )}
                          <HeroDisclosure.Indicator
                            className={`h-3.5 w-3.5 shrink-0 ${
                              hasActive ? 'text-accent' : 'text-muted'
                            }`}
                          />
                        </span>
                      </HeroDisclosure.Trigger>
                    </HeroDisclosure.Heading>

                    <HeroDisclosure.Content>
                      <HeroDisclosure.Body className="ml-3 mt-1 space-y-0.5 border-l border-separator py-0.5 pl-1.5">
                        {visibleChildren.map((child) => {
                          const ChildIcon = child.icon;
                          const childActive = activeModule === child.id;
                          const childCount = badgeCount(child.id);
                          return (
                            <HeroButton
                              key={child.id}
                              type="button"
                              variant={childActive ? 'secondary' : 'ghost'}
                              fullWidth
                              onPress={() => {
                                setActiveModule(child.id);
                                setMobileMenuOpen(false);
                              }}
                              className={`h-8 md:h-8 justify-between rounded-xl px-2 text-[12.5px] font-medium [&_svg]:mx-0 [&_svg]:my-0 ${
                                childActive
                                  ? 'bg-accent-soft text-accent'
                                  : 'text-foreground/75'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <ChildIcon className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{child.label}</span>
                              </span>
                              {childCount !== null && (
                                <HeroChip
                                  size="sm"
                                  variant="soft"
                                  color={childActive ? 'accent' : 'default'}
                                  className="h-4.5 rounded-full px-1.5 text-[10px] tabular-nums"
                                >
                                  {childCount}
                                </HeroChip>
                              )}
                            </HeroButton>
                          );
                        })}
                      </HeroDisclosure.Body>
                    </HeroDisclosure.Content>
                  </HeroDisclosure>
                );
              })}
            </div>
            );
          })}
          </nav>
        </AppScrollShadow>

        <div className="p-2.5 space-y-1.5">
          <AppSeparator />
          <Tip content="配置 AI 接口、Agent 来源、每日日报引擎与目录路径 (⌘,)" placement="top">
            <HeroButton
              type="button"
              variant="tertiary"
              fullWidth
              onPress={() => {
                setSettingsInitialTab('ai');
                setSettingsOpen(true);
                setMobileMenuOpen(false);
              }}
              className="h-9 md:h-9 justify-between rounded-xl px-3 text-xs font-medium [&_svg]:mx-0 [&_svg]:my-0"
            >
              <span className="inline-flex items-center gap-2">
                <Settings className="h-3.5 w-3.5 text-accent" />
                工作台设置
              </span>
              <AppKbd shortcut="command" keyChar="," />
            </HeroButton>
          </Tip>
          <Tip content="查看本机埋点记录与高频功能排行" placement="top">
            <HeroButton
              type="button"
              variant="ghost"
              fullWidth
              onPress={() => {
                setUsageStatsOpen(true);
                setMobileMenuOpen(false);
              }}
              className="h-8 md:h-8 justify-between rounded-xl px-3 text-xs font-medium [&_svg]:mx-0 [&_svg]:my-0"
            >
              <span className="inline-flex items-center gap-2">
                <BarChart3 className="h-3.5 w-3.5 text-accent" />
                使用统计
              </span>
              <HeroChip size="sm" variant="soft" className="h-4.5 rounded-full px-1.5 text-[10px]">
                本地埋点
              </HeroChip>
            </HeroButton>
          </Tip>
          <div className="px-1 text-[11px] text-muted">
            数据仅保存在本机 <code className="text-[10px]">data/store.json</code>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full overflow-x-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[244px] shrink-0 border-r border-[var(--border-default)] bg-[var(--bg-surface)] lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      <AppDrawer.Backdrop
        isOpen={mobileMenuOpen}
        onOpenChange={(isOpen) => {
          if (!isOpen) setMobileMenuOpen(false);
        }}
        isDismissable
        variant="blur"
        className="lg:hidden"
      >
        <AppDrawer.Content placement="left">
          <AppDrawer.Dialog
            aria-label="导航菜单"
            className="h-full w-[264px] max-w-[82vw] rounded-r-3xl bg-overlay p-0 shadow-overlay overflow-hidden"
          >
            {renderSidebarContent()}
          </AppDrawer.Dialog>
        </AppDrawer.Content>
      </AppDrawer.Backdrop>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Header */}
        <header
          data-tauri-drag-region={isMacOverlay ? '' : undefined}
          className={`flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-surface)] ${
            isMacOverlay ? 'pl-20 pr-3 sm:pr-4 lg:px-6' : 'px-3 sm:px-4 lg:px-6'
          }`}
        >
          <div
            data-tauri-drag-region={isMacOverlay ? '' : undefined}
            className="flex items-center gap-2 min-w-0 flex-1"
          >
            <HeroButton
              type="button"
              variant="ghost"
              isIconOnly
              onPress={() => setMobileMenuOpen(true)}
              aria-label="打开导航菜单"
              className="lg:hidden h-8 w-8 md:h-8 shrink-0 [&_svg]:mx-0 [&_svg]:my-0"
            >
              <Menu className="h-4.5 w-4.5" />
            </HeroButton>

            <button
              type="button"
              onClick={() => {
                trackFeatureAction('open_command_palette', '全局搜索 (⌘K)', telemetryActiveModRef.current ?? undefined);
                setPaletteOpen(true);
              }}
              className="flex h-8.5 items-center gap-2 rounded-full border border-border/75 bg-field px-3.5 text-xs text-muted shadow-field hover:bg-field-hover hover:text-foreground transition-colors cursor-pointer min-w-0 flex-1 max-w-72"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate flex-1 text-left">搜索软件、文件、Skills、任务...</span>
              <AppKbd shortcut="command" keyChar="K" className="hidden sm:inline-flex shrink-0" />
            </button>

            <Tip content="唤起止水台全局 AI 助手（⌘J）">
              <HeroButton
                type="button"
                variant="secondary"
                size="sm"
                onPress={() => {
                  trackFeatureAction('open_ai_assistant', 'AI 参谋 (⌘J)', telemetryActiveModRef.current ?? undefined);
                  setAssistantOpen(true);
                }}
                className="h-8.5 md:h-8.5 shrink-0 gap-1.5 px-3 text-xs [&_svg]:mx-0 [&_svg]:my-0"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">AI 参谋</span>
                <AppKbd shortcut="command" keyChar="J" className="hidden md:inline-flex" />
              </HeroButton>
            </Tip>

            <Tip content="配置外部 AI 只读接入（MCP Server 与本机只读 HTTP API）">
              <HeroButton
                type="button"
                variant="tertiary"
                size="sm"
                onPress={() => {
                  trackFeatureAction('open_external_ai', '外部 AI 接入', telemetryActiveModRef.current ?? undefined);
                  setExternalAiOpen(true);
                }}
                className="h-8.5 md:h-8.5 shrink-0 gap-1.5 px-3 text-xs [&_svg]:mx-0 [&_svg]:my-0"
              >
                <Plug className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">AI 接入</span>
              </HeroButton>
            </Tip>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {resolveScanPermissions(store.settings).github &&
              githubAccounts?.gitStatus.gitEffectiveLogin && (
              <AppPopover>
                <HeroButton
                  type="button"
                  variant="tertiary"
                  size="sm"
                  className="hidden sm:inline-flex h-8.5 md:h-8.5 items-center gap-1.5 whitespace-nowrap px-3 text-xs [&_svg]:mx-0 [&_svg]:my-0"
                >
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      githubAccounts.gitStatus.hasIdentityWarning
                        ? 'bg-warning'
                        : 'bg-success'
                    }`}
                  />
                  <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted" />
                  <span className="max-w-[130px] truncate font-medium">
                    @{githubAccounts.gitStatus.gitEffectiveLogin}
                  </span>
                </HeroButton>
                <AppPopover.Content placement="bottom end" className="w-72 rounded-2xl p-0">
                  <AppPopover.Arrow />
                  <AppPopover.Dialog className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <AppPopover.Heading className="text-sm font-semibold text-foreground truncate">
                          @{githubAccounts.gitStatus.gitEffectiveLogin}
                        </AppPopover.Heading>
                        <p className="text-[11px] text-muted mt-0.5">
                          当前全局生效 GitHub 身份
                        </p>
                      </div>
                      <Badge tone={githubAccounts.gitStatus.hasIdentityWarning ? 'warning' : 'success'}>
                        {githubAccounts.gitStatus.hasIdentityWarning ? '待统一' : '已对齐'}
                      </Badge>
                    </div>
                    {githubAccounts.gitStatus.hasIdentityWarning && (
                      <p className="text-xs leading-relaxed text-warning-soft-foreground rounded-xl bg-warning-soft px-3 py-2">
                        {githubAccounts.gitStatus.warningMessage || '检测到 git 与 gh 凭证不一致，建议核对。'}
                      </p>
                    )}
                    <AppSeparator />
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>已接入 {githubAccounts.accounts.length} 个账号</span>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setActiveModule('github')}
                      >
                        账号与仓库 →
                      </Button>
                    </div>
                  </AppPopover.Dialog>
                </AppPopover.Content>
              </AppPopover>
            )}
            {weather && hasValidWeatherData(weather) && (
              <AppPopover>
                <HeroButton
                  type="button"
                  variant="tertiary"
                  size="sm"
                  className="inline-flex h-8.5 md:h-8.5 items-center gap-1.5 whitespace-nowrap px-3 text-xs [&_svg]:mx-0 [&_svg]:my-0"
                >
                  <WeatherIcon code={weather.current.weatherCode} className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden min-[440px]:inline">{weather.city.name}</span>
                  <span className="font-semibold tabular-nums">
                    {weather.current.temperature}°
                  </span>
                </HeroButton>
                <AppPopover.Content placement="bottom end" className="w-72 rounded-2xl p-0">
                  <AppPopover.Arrow />
                  <AppPopover.Dialog className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <AppPopover.Heading className="text-sm font-semibold text-foreground">
                          {weather.city.name} · 实时天气
                        </AppPopover.Heading>
                        <p className="text-[11px] text-muted mt-0.5">
                          体感 {weather.current.apparentTemperature}°C · 湿度 {weather.current.humidity}% · 风速 {weather.current.windSpeed} km/h
                        </p>
                      </div>
                      <span className="text-2xl font-bold tabular-nums text-foreground">
                        {weather.current.temperature}°
                      </span>
                    </div>
                    {weather.airQuality && (
                      <div className="flex items-center justify-between rounded-xl bg-surface-secondary px-3 py-2 text-xs">
                        <span className="text-muted">空气质量 (US AQI)</span>
                        <Badge
                          tone={
                            weather.airQuality.usAqi <= 50
                              ? 'success'
                              : weather.airQuality.usAqi <= 100
                                ? 'accent'
                                : 'warning'
                          }
                        >
                          AQI {weather.airQuality.usAqi}
                        </Badge>
                      </div>
                    )}
                    <AppSeparator />
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>
                        {weather.daily[0]
                          ? `今日 ${weather.daily[0].tempMin}° ~ ${weather.daily[0].tempMax}°`
                          : '实时实况'}
                      </span>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setActiveModule('weather')}
                      >
                        7 日预报 →
                      </Button>
                    </div>
                  </AppPopover.Dialog>
                </AppPopover.Content>
              </AppPopover>
            )}
            <TopBarClock />
            <Tip content={store.settings.theme === 'dark' ? '切换浅色模式' : '切换深色模式'}>
              <HeroButton
                type="button"
                variant="tertiary"
                isIconOnly
                onPress={() => void toggleTheme()}
                aria-label="切换浅色或深色主题"
                className="h-8.5 w-8.5 md:h-8.5 md:w-8.5 min-w-0 shrink-0 [&_svg]:mx-0 [&_svg]:my-0"
              >
                {store.settings.theme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </HeroButton>
            </Tip>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-5 lg:px-7 lg:py-6">
          <div className="mx-auto max-w-7xl space-y-4">
            {weeklySummary?.missedSlot && activeModule !== 'weekly_summary' && !weeklySummary.activeRun && (
              <AppAlert
                status="warning"
                title={`本周总结待补生成（原定 ${weeklySummary.missedSlot.label}）`}
                description="错过定时窗口时止水台不会静默扣费，可点击前往「每周总结」手动补生成。"
                action={
                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setActiveModule('weekly_summary')}
                    >
                      前往补生成
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void api
                          .dismissWeeklySummaryMissed(weeklySummary.missedSlot?.slotKey)
                          .then(setWeeklySummary)
                      }
                    >
                      本周忽略
                    </Button>
                  </div>
                }
              />
            )}
            <ErrorBoundary scope="module" resetKey={activeModule}>
            <Suspense
              fallback={
                <div className="flex min-h-[240px] items-center justify-center text-xs text-[var(--text-muted)]">
                  正在按需加载模块...
                </div>
              }
            >
            {activeModule === 'overview' && (
              <OverviewModule
                deckName={store.settings.deckName || '个人总控台'}
                deckSubtitle={store.settings.deckSubtitle || 'Stillwater Deck'}
                motto={store.settings.motto || '天下难事，必作于易；天下大事，必作于细。—— 老子'}
                overviewLayout={store.settings.overviewLayout}
                onUpdateOverviewLayout={async (overviewLayout) => {
                  const settings = await api.updateSettings({ overviewLayout });
                  trackFeatureAction('overview_layout_edit', '自定义总览看板布局', 'overview');
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                apps={apps}
                skills={skills}
                skillCount={skillCount}
                starredSkillCount={starredSkillCount}
                bookmarks={bookmarks}
                servers={store.servers}
                serverMetrics={serverMetrics}
                localServices={localServices}
                githubAccounts={githubAccounts}
                switchingGithubLogin={switchingGithubLogin}
                onSwitchGithubAccount={(login) => handleSwitchGithubAccount(login)}
                pinnedPaths={store.pinnedPaths}
                tasks={store.tasks}
                projects={store.projects}
                socialAccounts={store.socialAccounts}
                weather={weather}
                dailyDigest={dailyDigest}
                weeklySummary={weeklySummary}
                executiveBrief={executiveBrief}
                aiStatus={aiStatus}
                onGenerateExecutiveBrief={async (model) => {
                  try {
                    const res = await api.generateExecutiveBrief(model);
                    setExecutiveBrief(res.brief);
                    setAiStatus(res.status);
                    notify(`已生成今日 AI 参谋简报（${res.brief.usage.totalTokens} tokens）`);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '生成今日参谋简报失败');
                  }
                }}
                onNavigate={setActiveModule}
                onNavigateBookmarkCategory={(cat) => {
                  setInitialBookmarkCategory(cat);
                  setActiveModule('bookmarks');
                }}
                onLaunchApp={(app) => void handleLaunchApp(app)}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onToggleTask={async (task) => {
                  const next = task.status === 'done' ? 'todo' : 'done';
                  const updated = await api.updateTask(task.id, { status: next });
                  setStore((prev) =>
                    prev
                      ? { ...prev, tasks: prev.tasks.map((t) => (t.id === updated.id ? updated : t)) }
                      : prev
                  );
                }}
                onQuickAddTask={async (title) => {
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority: 'p0',
                    dueDate: '',
                    completedAt: '',
                    tag: '内容',
                    projectId: '',
                    notes: '',
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify('已添加新任务');
                }}
                onboardingDismissed={Boolean(store.settings.onboardingDismissed)}
                onboardingCompleted={store.settings.onboardingCompleted}
                scanPermissions={resolveScanPermissions(store.settings)}
                onOpenSettings={(tab) => {
                  setSettingsInitialTab(tab || 'ai');
                  setSettingsOpen(true);
                }}
                onDismissOnboarding={async () => {
                  const settings = await api.updateSettings({ onboardingDismissed: true });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
              />
            )}

            {activeModule === 'tasks' && (
              <TasksModule
                tasks={store.tasks}
                projects={store.projects}
                motto={store.settings.motto || '天下难事，必作于易；天下大事，必作于细。—— 老子'}
                savedTaskTypes={store.settings.taskTypes}
                onUpdateTaskTypes={async (taskTypes) => {
                  const settings = await api.updateSettings({ taskTypes });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                onUpdateMotto={async (nextMotto) => {
                  const settings = await api.updateSettings({ motto: nextMotto });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  notify('已更新箴言');
                }}
                onCreate={async (item: Omit<TaskItem, 'id' | 'createdAt' | 'updatedAt'>) => {
                  const created = await api.createTask(item);
                  trackFeatureAction('task_create', '新建任务', 'tasks');
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify('已创建任务');
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateTask(id, patch);
                  trackFeatureAction('task_update', '更新任务状态/内容', 'tasks');
                  setStore((prev) =>
                    prev
                      ? { ...prev, tasks: prev.tasks.map((t) => (t.id === id ? updated : t)) }
                      : prev
                  );
                }}
                onDelete={async (id) => {
                  await api.deleteTask(id);
                  trackFeatureAction('task_delete', '删除任务', 'tasks');
                  setStore((prev) =>
                    prev ? { ...prev, tasks: prev.tasks.filter((t) => t.id !== id) } : prev
                  );
                  notify('已删除任务');
                }}
                onBatchUpdate={async (ids, patch) => {
                  try {
                    const res = await api.batchTasks({ ids, action: 'update', patch });
                    trackFeatureAction('task_batch_update', '批量操作任务', 'tasks');
                    setStore((prev) => (prev ? { ...prev, tasks: res.tasks } : prev));
                    notify(
                      res.affected > 0
                        ? `已批量更新 ${res.affected} 条任务，勾选已自动清空`
                        : '所选任务已是目标状态，未发生变化'
                    );
                  } catch (err) {
                    notify(err instanceof Error ? `批量更新失败：${err.message}` : '批量更新失败');
                    throw err;
                  }
                }}
                onBatchDelete={async (ids) => {
                  try {
                    const res = await api.batchTasks({ ids, action: 'delete' });
                    setStore((prev) => (prev ? { ...prev, tasks: res.tasks } : prev));
                    notify(`已批量删除 ${res.affected} 条任务`);
                  } catch (err) {
                    notify(err instanceof Error ? `批量删除失败：${err.message}` : '批量删除失败');
                    throw err;
                  }
                }}
              />
            )}

            {activeModule === 'progress' && (
              <ProgressModule
                projects={store.projects}
                tasks={store.tasks}
                savedCategories={store.settings.projectCategories}
                onUpdateCategories={async (projectCategories) => {
                  const settings = await api.updateSettings({ projectCategories });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                onCreate={async (item: Omit<ProjectProgress, 'id' | 'updatedAt'>) => {
                  const created = await api.createProject(item);
                  setStore((prev) =>
                    prev ? { ...prev, projects: [created, ...prev.projects] } : prev
                  );
                  notify('已新建项目');
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateProject(id, patch);
                  setStore((prev) =>
                    prev
                      ? { ...prev, projects: prev.projects.map((p) => (p.id === id ? updated : p)) }
                      : prev
                  );
                }}
                onDelete={async (id) => {
                  await api.deleteProject(id);
                  setStore((prev) =>
                    prev ? { ...prev, projects: prev.projects.filter((p) => p.id !== id) } : prev
                  );
                  notify('已删除项目');
                }}
                onToggleTask={async (task) => {
                  const next = task.status === 'done' ? 'todo' : 'done';
                  const updated = await api.updateTask(task.id, { status: next });
                  setStore((prev) =>
                    prev
                      ? { ...prev, tasks: prev.tasks.map((t) => (t.id === updated.id ? updated : t)) }
                      : prev
                  );
                }}
                onQuickCreateTask={async (projectId, title) => {
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority: 'p0',
                    dueDate: '',
                    completedAt: '',
                    tag: '内容',
                    projectId,
                    notes: '',
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify('已添加关联任务并同步到任务看板');
                }}
                onOpenTasks={() => setActiveModule('tasks')}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
              />
            )}

            {activeModule === 'ai_projects' && (
              <AiProjectsModule
                snapshot={aiProjects}
                loading={loadingAiProjects}
                trackedProjects={store.projects}
                pinnedPaths={store.settings.pinnedAiProjectPaths ?? []}
                hiddenPaths={store.settings.hiddenAiProjectPaths ?? []}
                savedCategories={store.settings.aiProjectCategories}
                categoryOverrides={store.settings.aiProjectCategoryOverrides ?? {}}
                onUpdateCategories={async (aiProjectCategories) => {
                  const settings = await api.updateSettings({ aiProjectCategories });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                summaries={aiProjectSummaries}
                aiStatus={aiStatus}
                onTogglePin={async (projectPath, projectName) => {
                  const normalized = projectPath.trim().replace(/\/+$/, '');
                  const current = store.settings.pinnedAiProjectPaths ?? [];
                  const isPinned = current.includes(normalized);
                  const next = isPinned
                    ? current.filter((p) => p !== normalized)
                    : [normalized, ...current];
                  const settings = await api.updateSettings({ pinnedAiProjectPaths: next });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  notify(isPinned ? `已取消置顶「${projectName}」` : `已置顶「${projectName}」`);
                }}
                onToggleHide={async (projectPath, projectName) => {
                  const normalized = projectPath.trim().replace(/\/+$/, '');
                  const current = store.settings.hiddenAiProjectPaths ?? [];
                  const isHidden = current.includes(normalized);
                  const next = isHidden
                    ? current.filter((p) => p !== normalized)
                    : [normalized, ...current];
                  const settings = await api.updateSettings({ hiddenAiProjectPaths: next });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  notify(isHidden ? `已恢复显示「${projectName}」` : `已隐藏「${projectName}」`);
                }}
                onChangeCategory={async (projectPath, projectName, category) => {
                  const normalized = projectPath.trim().replace(/\/+$/, '');
                  const current = store.settings.aiProjectCategoryOverrides ?? {};
                  const next = { ...current, [normalized]: category };
                  const settings = await api.updateSettings({ aiProjectCategoryOverrides: next });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  notify(`已将「${projectName}」归类到「${category}」`);
                }}
                onSummarizeProject={async (projectPath, model) => {
                  try {
                    const res = await api.summarizeAiProject(projectPath, model);
                    setAiProjectSummaries((prev) => ({
                      ...prev,
                      [res.summary.projectPath]: res.summary,
                    }));
                    setAiStatus(res.status);
                    notify(
                      `已生成「${res.summary.projectName}」AI 总结（${res.summary.usage.totalTokens} tokens）`
                    );
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'AI 项目总结失败');
                  }
                }}
                onAddSuggestionToTask={async ({ title, notes, priority, projectId }) => {
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority,
                    dueDate: '',
                    completedAt: '',
                    tag: '技术',
                    projectId,
                    notes,
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify(`已将建议「${title}」转入任务看板`);
                }}
                onRefresh={async () => {
                  trackFeatureAction('ai_projects_scan', '扫描本地 AI Agent 项目', 'ai_projects');
                  await refreshAiProjects(true);
                  notify('已完成本地 AI Agent 项目扫描');
                }}
                onAdoptProject={async (proj: AiDiscoveredProject) => {
                  const today = new Date().toISOString().slice(0, 10);
                  const breakdown = Object.entries(proj.countsBySource)
                    .filter(([, count]) => count > 0)
                    .map(([src, count]) => `${src} ${count}`)
                    .join(' · ');
                  const created = await api.createProject({
                    name: proj.name,
                    category: proj.category || 'AI 项目',
                    status: proj.stage === 'dormant' ? 'paused' : 'on_track',
                    progressMode: 'auto',
                    manualProgress: proj.checklist?.percent ?? 0,
                    targetDate: '',
                    workspacePath: proj.path,
                    summary: proj.latestSummary || `AI 协作共 ${proj.totalConversations} 次对话`,
                    milestones: [],
                    updates: [
                      {
                        id: `log-${Date.now()}`,
                        date: today,
                        text: `由 AI 项目雷达导入（${breakdown || `${proj.totalConversations} 次对话`}${proj.git ? ` · 分支 ${proj.git.branch}` : ''}）`,
                      },
                    ],
                  });
                  setStore((prev) =>
                    prev ? { ...prev, projects: [created, ...prev.projects] } : prev
                  );
                  notify(`已将「${proj.name}」纳入项目进度`);
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onOpenProgressModule={() => setActiveModule('progress')}
                onOpenSettings={() => {
                  setSettingsInitialTab('agents');
                  setSettingsOpen(true);
                }}
                onOpenAiSettings={() => {
                  setSettingsInitialTab('ai');
                  setSettingsOpen(true);
                }}
                onApplyOrganize={async () => {
                  const [freshStore] = await Promise.all([api.bootstrap(), refreshAiProjects(true)]);
                  setStore(freshStore.store);
                  notify('已完成 AI 项目智能归类');
                }}
              />
            )}

            {activeModule === 'daily_digest' && (
              <DailyDigestModule
                snapshot={dailyDigest}
                loadingList={loadingDailyDigest}
                generatingDigest={generatingDigest}
                aiStatus={aiStatus}
                onRefreshList={async () => {
                  await refreshDailyDigest();
                  notify('已刷新每日日报目录');
                }}
                onGenerateToday={async () => {
                  if (generatingDigest) return;
                  setGeneratingDigest(true);
                  try {
                    const res = await api.generateDailyDigest();
                    setDailyDigest(res.snapshot);
                    notify(
                      `已生成今日晨报 ${res.result.date}（成功抓取 ${res.result.feedStats.succeeded}/${res.result.feedStats.total} 源）`
                    );
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '生成今日日报失败');
                  } finally {
                    setGeneratingDigest(false);
                  }
                }}
                onOpenSettings={() => {
                  setSettingsInitialTab('digest');
                  setSettingsOpen(true);
                }}
                onGenerateAiBrief={async (issueId, model) => {
                  try {
                    const res = await api.generateDailyDigestAiBrief(issueId, model);
                    setAiStatus(res.status);
                    notify(`已生成 ${issueId} AI 30 秒速读（${res.brief.usage.totalTokens} tokens）`);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '生成日报 AI 速读失败');
                  }
                }}
                onAddActionToTask={async ({ title, notes, priority, tag }) => {
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority,
                    dueDate: '',
                    completedAt: '',
                    tag,
                    projectId: '',
                    notes,
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify(`已将行动点「${title}」加入任务看板`);
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
              />
            )}

            {activeModule === 'weekly_summary' && (
              <WeeklySummaryModule
                snapshot={weeklySummary}
                loadingList={loadingWeeklySummary}
                aiStatus={aiStatus}
                onRefreshList={async () => {
                  await refreshWeeklySummary();
                  notify('已刷新每周总结目录');
                }}
                onUpdateSchedule={async (patch) => {
                  try {
                    const updated = await api.updateWeeklySummarySchedule(patch);
                    setWeeklySummary(updated);
                    notify('已保存每周总结定时配置');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '保存定时配置失败');
                  }
                }}
                onDismissMissed={async (slotKey) => {
                  const updated = await api.dismissWeeklySummaryMissed(slotKey);
                  setWeeklySummary(updated);
                  notify('已忽略本周漏跑提醒');
                }}
                onGenerate={async (opts) => {
                  try {
                    const res = await api.generateWeeklySummary(opts);
                    setWeeklySummary(res.snapshot);
                    notify('已启动每周总结生成任务');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '启动周报生成失败');
                  }
                }}
                onCancelGenerate={async () => {
                  const res = await api.cancelWeeklySummary();
                  setWeeklySummary(res.snapshot);
                  notify('已请求中止周报生成');
                }}
                onAddActionToTask={async ({ title, notes, priority, tag }) => {
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority,
                    dueDate: '',
                    completedAt: '',
                    tag,
                    projectId: '',
                    notes,
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify(`已将行动项「${title}」加入任务看板`);
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
              />
            )}

            {activeModule === 'memos' && (
              <MemosModule
                memos={store.memos ?? []}
                onCreate={async (item: Omit<MemoItem, 'id' | 'createdAt' | 'updatedAt'>) => {
                  const created = await api.createMemo(item);
                  trackFeatureAction('memo_create', '记录随手备忘', 'memos');
                  setStore((prev) =>
                    prev ? { ...prev, memos: [created, ...(prev.memos ?? [])] } : prev
                  );
                  notify('已保存备忘');
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateMemo(id, patch);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          memos: (prev.memos ?? []).map((m) => (m.id === id ? updated : m)),
                        }
                      : prev
                  );
                }}
                onDelete={async (id) => {
                  await api.deleteMemo(id);
                  setStore((prev) =>
                    prev
                      ? { ...prev, memos: (prev.memos ?? []).filter((m) => m.id !== id) }
                      : prev
                  );
                  notify('已删除备忘');
                }}
                onConvertToTask={async (memo) => {
                  const title = (memo.title || memo.content.split('\n')[0] || '备忘转任务')
                    .trim()
                    .slice(0, 80);
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority: 'p1',
                    dueDate: '',
                    completedAt: '',
                    tag: memo.tags[0] || '个人',
                    projectId: '',
                    notes: memo.content,
                  });
                  trackFeatureAction('memo_to_task', '备忘转入任务看板', 'memos');
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify(`已将「${title}」转入任务看板`);
                }}
              />
            )}

            {activeModule === 'video_favorites' && (
              <VideoFavoritesModule
                snapshot={videoFavorites}
                loading={loadingVideoFavorites}
                onRefresh={refreshVideoFavorites}
                onUpdateCategories={async (videoFavoriteCategories) => {
                  const settings = await api.updateSettings({ videoFavoriteCategories });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  await refreshVideoFavorites();
                }}
                onOpenUrl={(url) => void api.openUrl(url)}
                onAddTask={async ({ title, priority, notes }) => {
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority,
                    dueDate: '',
                    completedAt: '',
                    tag: '视频灵感',
                    projectId: '',
                    notes,
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify(`已将「${title}」转入任务看板`);
                }}
                onSaveMemory={async ({ title, content }) => {
                  await api.createPersonalMemoryDoc({ title, category: '视频收藏笔记', content });
                  await refreshPersonalMemory();
                  notify(`已沉淀个人记忆「${title}」`);
                }}
                onOpenAiSettings={() => {
                  setSettingsInitialTab('ai');
                  setSettingsOpen(true);
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'experts' && (
              <ExpertsModule
                snapshot={expertsSnapshot}
                loading={loadingExperts}
                jumpTarget={expertJumpTarget}
                onConsumeJumpTarget={() => setExpertJumpTarget(null)}
                onAiStatusChange={setAiStatus}
                onRefresh={async () => {
                  await refreshExperts();
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onNotify={notify}
              />
            )}

            {activeModule === 'workflows' && (
              <WorkflowsModule
                workflows={store.workflows}
                onNotify={notify}
                onCreate={async (item: Omit<MethodWorkflowItem, 'id' | 'updatedAt'>) => {
                  const created = await api.createWorkflow(item);
                  setStore((prev) =>
                    prev ? { ...prev, workflows: [created, ...prev.workflows] } : prev
                  );
                  notify('已保存新条目');
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateWorkflow(id, patch);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          workflows: prev.workflows.map((w) => (w.id === id ? updated : w)),
                        }
                      : prev
                  );
                }}
                onDelete={async (id) => {
                  await api.deleteWorkflow(id);
                  setStore((prev) =>
                    prev ? { ...prev, workflows: prev.workflows.filter((w) => w.id !== id) } : prev
                  );
                  notify('已删除条目');
                }}
              />
            )}

            {activeModule === 'bookmarks' && (
              <BookmarksModule
                bookmarks={bookmarks}
                sourceFound={bookmarksSourceFound}
                sourceLabel={bookmarksSourceLabel}
                initialCategory={initialBookmarkCategory}
                onClearInitialCategory={() => setInitialBookmarkCategory(null)}
                onUpdateMeta={async (bookmarkId, patch: Partial<BookmarkMeta>) => {
                  await api.updateBookmarkMeta({ bookmarkId, ...patch });
                  const refreshed = await api.scanBookmarks();
                  setBookmarks(refreshed.bookmarks);
                  if (refreshed.sourceLabel !== undefined) {
                    setBookmarksSourceLabel(refreshed.sourceLabel);
                  }
                  if (typeof patch.pinned === 'boolean') {
                    notify(patch.pinned ? '已加入常用置顶' : '已取消置顶');
                  } else {
                    notify('已更新网站名称与说明');
                  }
                }}
                onAddCustom={async (item: Omit<CustomBookmark, 'id' | 'createdAt'>) => {
                  await api.addCustomBookmark(item);
                  const res = await api.scanBookmarks();
                  setBookmarks(res.bookmarks);
                  setBookmarksSourceFound(res.sourceFound);
                  if (res.sourceLabel !== undefined) setBookmarksSourceLabel(res.sourceLabel);
                  notify(`已添加网站：${item.name}`);
                }}
                onDeleteCustom={async (id) => {
                  await api.deleteCustomBookmark(id);
                  setBookmarks((prev) => prev.filter((b) => b.id !== id));
                  notify('已删除自定义网站');
                }}
                onRenameCategory={async (payload) => {
                  const res = await api.renameBookmarkCategory(payload);
                  setBookmarks(res.bookmarks);
                  setBookmarksSourceFound(res.sourceFound);
                  notify(
                    payload.level === 'top'
                      ? `已将一级分类「${payload.oldTop}」更新为「${payload.newTop}」（影响 ${res.updatedCount} 个网站）`
                      : `已更新分组为「${payload.newTop} / ${payload.newSub}」（影响 ${res.updatedCount} 个网站）`
                  );
                }}
                onRefresh={async () => {
                  const res = await api.scanBookmarks(true);
                  setBookmarks(res.bookmarks);
                  setBookmarksSourceFound(res.sourceFound);
                  if (res.sourceLabel !== undefined) setBookmarksSourceLabel(res.sourceLabel);
                  notify(`已同步${res.sourceLabel || '浏览器书签'}，共 ${res.bookmarks.length} 个网址`);
                }}
                onOpenSettings={() => {
                  setSettingsInitialTab('paths');
                  setSettingsOpen(true);
                }}
                onOpenAiSettings={() => {
                  setSettingsInitialTab('ai');
                  setSettingsOpen(true);
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onNotify={notify}
              />
            )}

            {activeModule === 'servers' && (
              <ServersModule
                servers={store.servers}
                metrics={serverMetrics}
                loadingAll={loadingServers}
                onRefreshAll={async (force = true) => {
                  await refreshAllServers(force);
                  if (force) notify('已完成全部云主机巡检');
                }}
                onRefreshOne={async (id) => {
                  const m = await api.getSingleServerMetrics(id, true);
                  setServerMetrics((prev) => ({ ...prev, [id]: m }));
                  notify(m.online ? `已刷新 ${m.hostname}` : '主机连接失败');
                }}
                onOpenTerminal={async (srv) => {
                  try {
                    await api.openServerTerminal(srv.id);
                    notify(`已在终端打开 SSH：${srv.name}`);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '打开 SSH 终端失败');
                  }
                }}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onCreate={async (item: Omit<ServerConfig, 'id'>) => {
                  const created = await api.createServer(item);
                  setStore((prev) =>
                    prev ? { ...prev, servers: [...prev.servers, created] } : prev
                  );
                  notify(`已接入主机：${created.name}`);
                  const m = await api.getSingleServerMetrics(created.id, true);
                  setServerMetrics((prev) => ({ ...prev, [created.id]: m }));
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateServer(id, patch);
                  setStore((prev) =>
                    prev
                      ? { ...prev, servers: prev.servers.map((s) => (s.id === id ? updated : s)) }
                      : prev
                  );
                  notify('已更新主机配置');
                }}
                onDelete={async (id) => {
                  await api.deleteServer(id);
                  setStore((prev) =>
                    prev ? { ...prev, servers: prev.servers.filter((s) => s.id !== id) } : prev
                  );
                  notify('已移除主机');
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'local_services' && (
              <LocalServicesModule
                snapshot={localServices}
                loading={loadingLocalServices}
                onRefresh={async () => {
                  await refreshLocalServices(true);
                  notify('已完成本机服务与端口扫描');
                }}
                onStopTargets={async (targets) => {
                  try {
                    const res = await api.stopLocalServices(targets);
                    const okList = res.results.filter((r) => r.ok);
                    const totalFreed = okList.reduce((sum, r) => sum + (r.freedMemoryMb ?? 0), 0);
                    if (okList.length > 0 && okList.length === res.results.length) {
                      notify(
                        `已停止 ${okList.length} 个服务${totalFreed > 0 ? `（预计释放 ${totalFreed} MB）` : ''}`
                      );
                    } else if (res.results.length === 1) {
                      notify(res.results[0].message);
                    } else {
                      notify(`已停止 ${okList.length}/${res.results.length} 个服务`);
                    }
                    await refreshLocalServices(true);
                    return res.results;
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : '停止服务失败';
                    notify(msg);
                    return targets.map((t) => ({ pid: t.pid, ok: false, message: msg }));
                  }
                }}
                onStopDocker={async (container) => {
                  try {
                    const res = await api.stopLocalDockerContainer(container.id);
                    notify(res.message);
                    await refreshLocalServices(true);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '停止 Docker 容器失败');
                  }
                }}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
              />
            )}

            {activeModule === 'websites' && (
              <WebsitesModule
                websites={store.websites}
                snapshots={websiteSnapshots}
                integrations={websiteIntegrations}
                probingAll={probingWebsites}
                onProbeAll={async () => {
                  setProbingWebsites(true);
                  try {
                    const res = await api.probeAllWebsites();
                    setWebsiteSnapshots(res.snapshots);
                    setWebsiteIntegrations(res.integrations);
                    notify(`已完成全部 ${store.websites.length} 个站点巡检`);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '巡检失败');
                  } finally {
                    setProbingWebsites(false);
                  }
                }}
                onProbeOne={async (id) => {
                  try {
                    const snap = await api.probeWebsite(id);
                    setWebsiteSnapshots((prev) => ({ ...prev, [id]: snap }));
                    notify(
                      snap.online
                        ? `巡检完成：${snap.healthyPaths}/${snap.totalPaths} 页面正常（均耗 ${snap.avgLatencyMs}ms）`
                        : '站点巡检发现异常页面'
                    );
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '巡检失败');
                  }
                }}
                onSyncClarity={async (id, numOfDays = 3) => {
                  try {
                    const res = await api.syncWebsiteClarity(id, numOfDays);
                    setWebsiteSnapshots((prev) => ({ ...prev, [id]: res.snapshot }));
                    setWebsiteIntegrations(res.integrations);
                    notify(
                      `已同步 Clarity 近 ${numOfDays} 天数据（今日 ${res.integrations.clarityDailyUsed}/${res.integrations.clarityDailyLimit}）`
                    );
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '同步 Clarity 失败');
                  }
                }}
                onSyncBing={async (id) => {
                  try {
                    const res = await api.syncWebsiteBing(id);
                    setWebsiteSnapshots((prev) => ({ ...prev, [id]: res.snapshot }));
                    setWebsiteIntegrations(res.integrations);
                    notify('已同步 Bing 站长平台数据');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '同步 Bing 失败');
                  }
                }}
                onSyncGsc={async (id, numOfDays = 28) => {
                  try {
                    const res = await api.syncWebsiteGsc(id, numOfDays);
                    setWebsiteSnapshots((prev) => ({ ...prev, [id]: res.snapshot }));
                    setWebsiteIntegrations(res.integrations);
                    notify('已同步 Google Search Console 全 4 档数据（7天 / 28天 / 90天 / 全部累计）');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '同步 GSC 失败');
                  }
                }}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onCreate={async (item: Omit<WebsiteConfig, 'id'>) => {
                  const created = await api.createWebsite(item);
                  setStore((prev) =>
                    prev ? { ...prev, websites: [...prev.websites, created] } : prev
                  );
                  notify(`已添加监控网站：${created.name}`);
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateWebsite(id, patch);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          websites: prev.websites.map((w) => (w.id === id ? updated : w)),
                        }
                      : prev
                  );
                  notify('已更新网站配置');
                }}
                onDelete={async (id) => {
                  await api.deleteWebsite(id);
                  setStore((prev) =>
                    prev
                      ? { ...prev, websites: prev.websites.filter((w) => w.id !== id) }
                      : prev
                  );
                  setWebsiteSnapshots((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  });
                  notify('已移除监控网站');
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'github' && (
              <GithubModule
                snapshot={githubAccounts}
                loading={loadingGithubAccounts}
                switchingLogin={switchingGithubLogin}
                onRefresh={async () => {
                  await refreshGithubAccounts(true);
                  notify('已完成 GitHub 多账号与仓库状态同步');
                }}
                onSwitchAccount={(login, opts) => handleSwitchGithubAccount(login, opts)}
                onOpenLoginTerminal={async () => {
                  try {
                    await api.openGithubLoginTerminal();
                    notify('已在终端启动 gh auth login，完成浏览器授权后请点「刷新监控」');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '启动终端登录失败');
                  }
                }}
                onLoginWithToken={async (payload) => {
                  const res = await api.loginGithubWithToken(payload);
                  setGithubAccounts(res.snapshot);
                  notify(`已接入 GitHub 账号 @${res.login}（凭据已写入系统钥匙串）`);
                }}
                onUpdateAccountMeta={async (login: string, meta: GithubAccountMeta) => {
                  const res = await api.updateGithubAccountMeta(login, meta);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          githubAccountMeta: {
                            ...prev.githubAccountMeta,
                            [login.toLowerCase()]: res.meta,
                          },
                        }
                      : prev
                  );
                  await refreshGithubAccounts(false);
                  notify(`已保存 @${login} 的身份与备注配置`);
                }}
                onLogoutAccount={async (login: string) => {
                  try {
                    const res = await api.logoutGithubAccount(login);
                    setGithubAccounts(res.snapshot);
                    notify(`已将 @${login} 从 gh CLI 退出登录`);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '退出账号失败');
                  }
                }}
                onApplyLocalRepoIdentity={async (repoPath, gitName, gitEmail) => {
                  try {
                    const res = await api.applyLocalRepoGitIdentity({
                      repoPath,
                      gitName,
                      gitEmail,
                    });
                    setGithubAccounts(res.snapshot);
                    notify(`已为本仓库写入局部提交身份：${res.updated.gitName || res.updated.gitEmail}`);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '写入仓库身份失败');
                  }
                }}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onNotify={notify}
              />
            )}

            {activeModule === 'software' && (
              <SoftwareModule
                apps={apps}
                onLaunch={(app) => void handleLaunchApp(app)}
                onReveal={(appPath) => void handleOpenPath(appPath, true)}
                onUpdateMeta={async (appPath, patch: Partial<AppMeta>) => {
                  const res = await api.updateAppMeta({ appPath, ...patch });
                  setApps((prev) =>
                    prev
                      .map((a) => (a.path === appPath ? { ...a, meta: res.meta } : a))
                      .sort((a, b) => {
                        if (a.meta.pinned !== b.meta.pinned) return a.meta.pinned ? -1 : 1;
                        return a.name.localeCompare(b.name, 'zh-CN');
                      })
                  );
                }}
                onRefresh={async () => {
                  const res = await api.scanApps(true);
                  setApps(res.apps);
                  notify(`已刷新，共发现 ${res.apps.length} 款软件`);
                }}
                onOpenAiSettings={() => {
                  setSettingsInitialTab('ai');
                  setSettingsOpen(true);
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'files' && (
              <FilesModule
                defaultRoot={store.settings.defaultFileRoot}
                pinnedPaths={store.pinnedPaths}
                onAddPin={async (item: Omit<PinnedPath, 'id'>) => {
                  const created = await api.addPinnedPath(item);
                  setStore((prev) =>
                    prev ? { ...prev, pinnedPaths: [created, ...prev.pinnedPaths] } : prev
                  );
                  notify(`已置顶：${created.name}`);
                }}
                onDeletePin={async (id) => {
                  await api.deletePinnedPath(id);
                  setStore((prev) =>
                    prev
                      ? { ...prev, pinnedPaths: prev.pinnedPaths.filter((p) => p.id !== id) }
                      : prev
                  );
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onNotify={notify}
              />
            )}

            {activeModule === 'skills' && (
              <SkillsModule
                skills={skills}
                savedCategories={store.settings.skillCategories}
                onUpdateCategories={async (skillCategories) => {
                  const settings = await api.updateSettings({ skillCategories });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                initialSelectedSkillId={selectedSkillId}
                onClearInitialSelected={() => setSelectedSkillId(null)}
                onUpdateMeta={async (skillId, patch: Partial<SkillMeta>) => {
                  const res = await api.updateSkillMeta({ skillId, ...patch });
                  setSkills((prev) =>
                    prev
                      .map((s) => (s.id === skillId ? { ...s, meta: res.meta } : s))
                      .sort((a, b) => {
                        if (a.meta.starred !== b.meta.starred) return a.meta.starred ? -1 : 1;
                        return a.name.localeCompare(b.name, 'zh-CN');
                      })
                  );
                  notify('已保存技能标注');
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onRefresh={async () => {
                  const res = await api.scanSkills(true);
                  setSkills(res.skills);
                  setSkillCount(res.skills.length);
                  setStarredSkillCount(res.skills.filter((s) => s.meta.starred).length);
                  notify(`已刷新，共识别 ${res.skills.length} 个本地技能`);
                }}
                onOpenAiSettings={() => {
                  setSettingsInitialTab('ai');
                  setSettingsOpen(true);
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'mcp_hub' && (
              <McpHubModule
                snapshot={mcpHub}
                loading={loadingMcpHub}
                savedCategories={store.settings.mcpCategories}
                onUpdateCategories={async (mcpCategories) => {
                  const settings = await api.updateSettings({ mcpCategories });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                onSnapshotChange={setMcpHub}
                onRefresh={async () => {
                  await refreshMcpHub();
                  notify('已重新扫描 6 个客户端的 MCP 配置');
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onOpenAiSettings={() => {
                  setSettingsInitialTab('ai');
                  setSettingsOpen(true);
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'accounts' && (
              <AccountsModule
                accounts={store.accounts}
                apiVault={apiVault}
                loadingApiVault={loadingApiVault}
                vaultCapabilities={vaultCapabilities}
                onRefreshApiVault={async () => {
                  await refreshApiVault();
                  notify('已刷新本地接口凭证目录');
                }}
                onCreate={async (item: Omit<AccountRecord, 'id' | 'updatedAt'>) => {
                  const created = await api.createAccount(item);
                  setStore((prev) =>
                    prev ? { ...prev, accounts: [created, ...prev.accounts] } : prev
                  );
                  notify('已新增账号台账');
                }}
                onUpdate={async (id, patch) => {
                  const updated = await api.updateAccount(id, patch);
                  setStore((prev) =>
                    prev
                      ? { ...prev, accounts: prev.accounts.map((a) => (a.id === id ? updated : a)) }
                      : prev
                  );
                  notify('已更新账号台账');
                }}
                onDelete={async (id) => {
                  await api.deleteAccount(id);
                  setStore((prev) =>
                    prev ? { ...prev, accounts: prev.accounts.filter((a) => a.id !== id) } : prev
                  );
                  notify('已删除账号台账');
                }}
                onOpenVault={(v) => void handleOpenVault(v)}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onOpenMcpHub={() => setActiveModule('mcp_hub')}
                onNotify={notify}
              />
            )}

            {activeModule === 'social_accounts' && (
              <SocialHubModule
                socialOps={socialOps}
                loadingOps={loadingSocialOps}
                accounts={store.socialAccounts}
                savedProjects={store.settings.socialProjects}
                onUpdateProjects={async (socialProjects) => {
                  const settings = await api.updateSettings({ socialProjects });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                }}
                onCreatePlan={async (item) => {
                  const created = await api.createSocialPlan(item);
                  trackFeatureAction('social_plan_create', '新建社媒计划', 'social_accounts');
                  setSocialOps((prev) => ({
                    version: prev?.version ?? 1,
                    plans: [created, ...(prev?.plans ?? [])],
                    schedule: prev?.schedule ?? [],
                    updatedAt: created.updatedAt,
                  }));
                  notify(`已创建社媒计划「${created.title}」`);
                }}
                onUpdatePlan={async (id, patch) => {
                  const updated = await api.updateSocialPlan(id, patch);
                  setSocialOps((prev) =>
                    prev
                      ? {
                          ...prev,
                          plans: prev.plans.map((p) => (p.id === id ? updated : p)),
                          updatedAt: updated.updatedAt,
                        }
                      : prev
                  );
                }}
                onDeletePlan={async (id) => {
                  await api.deleteSocialPlan(id);
                  setSocialOps((prev) =>
                    prev
                      ? { ...prev, plans: prev.plans.filter((p) => p.id !== id) }
                      : prev
                  );
                  notify('已删除社媒计划');
                }}
                onCreateSchedule={async (item) => {
                  const created = await api.createSocialScheduleItem(item);
                  trackFeatureAction('social_schedule_create', '新建内容排期', 'social_accounts');
                  setSocialOps((prev) => ({
                    version: prev?.version ?? 1,
                    plans: prev?.plans ?? [],
                    schedule: [created, ...(prev?.schedule ?? [])],
                    updatedAt: created.updatedAt,
                  }));
                  notify(`已新增内容排期「${created.title}」`);
                }}
                onUpdateSchedule={async (id, patch) => {
                  const res = await api.updateSocialScheduleItem(id, patch);
                  setSocialOps((prev) =>
                    prev
                      ? {
                          ...prev,
                          schedule: prev.schedule.map((s) => (s.id === id ? res.item : s)),
                          updatedAt: res.item.updatedAt,
                        }
                      : prev
                  );
                  if (res.syncedAccount) {
                    const synced = res.syncedAccount;
                    setStore((prev) =>
                      prev
                        ? {
                            ...prev,
                            socialAccounts: prev.socialAccounts.map((a) =>
                              a.id === synced.id ? synced : a
                            ),
                          }
                        : prev
                    );
                    notify(`已发布并同步打卡账号「${synced.nickname}」`);
                  } else if (patch.status) {
                    notify(`已更新排期「${res.item.title}」`);
                  }
                }}
                onDeleteSchedule={async (id) => {
                  await api.deleteSocialScheduleItem(id);
                  setSocialOps((prev) =>
                    prev
                      ? { ...prev, schedule: prev.schedule.filter((s) => s.id !== id) }
                      : prev
                  );
                  notify('已删除内容排期');
                }}
                onCreateAccount={async (item) => {
                  const created = await api.createSocialAccount(item);
                  setStore((prev) =>
                    prev
                      ? { ...prev, socialAccounts: [created, ...prev.socialAccounts] }
                      : prev
                  );
                  notify(`已新增社媒账号「${created.nickname}」`);
                }}
                onUpdateAccount={async (id, patch) => {
                  const updated = await api.updateSocialAccount(id, patch);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          socialAccounts: prev.socialAccounts.map((a) =>
                            a.id === id ? updated : a
                          ),
                        }
                      : prev
                  );
                  notify('已更新社媒账号');
                }}
                onCheckinAccount={async (id, payload) => {
                  const updated = await api.checkinSocialAccount(id, payload);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          socialAccounts: prev.socialAccounts.map((a) =>
                            a.id === id ? updated : a
                          ),
                        }
                      : prev
                  );
                  notify(`已打卡「${updated.nickname}」今日已发`);
                }}
                onDeleteAccount={async (id) => {
                  await api.deleteSocialAccount(id);
                  setStore((prev) =>
                    prev
                      ? {
                          ...prev,
                          socialAccounts: prev.socialAccounts.filter((a) => a.id !== id),
                        }
                      : prev
                  );
                  notify('已删除社媒账号');
                }}
                onBatchUpdateAccounts={async (ids, patch) => {
                  const res = await api.batchSocialAccounts({ ids, action: 'update', patch });
                  setStore((prev) =>
                    prev ? { ...prev, socialAccounts: res.socialAccounts } : prev
                  );
                  notify(`已批量更新 ${res.affected} 个社媒账号`);
                }}
                onBatchDeleteAccounts={async (ids) => {
                  const res = await api.batchSocialAccounts({ ids, action: 'delete' });
                  setStore((prev) =>
                    prev ? { ...prev, socialAccounts: res.socialAccounts } : prev
                  );
                  notify(`已批量删除 ${res.affected} 个社媒账号`);
                }}
                onImportAccounts={async (items, skipDuplicates) => {
                  const res = await api.importSocialAccounts({ items, skipDuplicates });
                  setStore((prev) =>
                    prev ? { ...prev, socialAccounts: res.socialAccounts } : prev
                  );
                  return { createdCount: res.created.length, skipped: res.skipped };
                }}
                onOpenVault={(v) => void handleOpenVault(v)}
                onOpenUrl={(u, opts) => void handleOpenUrl(u, opts)}
                onNotify={notify}
              />
            )}

            {activeModule === 'weather' && (
              <WeatherModule
                weather={weather}
                savedCities={store.settings.savedCities}
                activeCityId={store.settings.activeCityId}
                onSelectCity={async (cityId) => {
                  const settings = await api.updateSettings({ activeCityId: cityId });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  const nextWeather = await api.getWeather(cityId);
                  setWeather(nextWeather);
                }}
                onAddCity={async (city: WeatherCity) => {
                  const existing = store.settings.savedCities.find(
                    (c) =>
                      c.id === city.id ||
                      (c.name.trim() === city.name.trim() &&
                        Math.abs(c.latitude - city.latitude) < 0.25 &&
                        Math.abs(c.longitude - city.longitude) < 0.25)
                  );
                  const targetCityId = existing ? existing.id : city.id;
                  const nextCities = existing
                    ? store.settings.savedCities
                    : [...store.settings.savedCities, city];
                  const settings = await api.updateSettings({
                    savedCities: nextCities,
                    activeCityId: targetCityId,
                  });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  const nextWeather = await api.getWeather(targetCityId, true);
                  setWeather(nextWeather);
                  notify(
                    existing
                      ? `已切换至已关注城市 ${existing.name}`
                      : `已添加并切换至 ${city.name}`
                  );
                }}
                onRemoveCity={async (cityId) => {
                  const nextCities = store.settings.savedCities.filter((c) => c.id !== cityId);
                  if (nextCities.length === 0) return;
                  const nextActive =
                    store.settings.activeCityId === cityId
                      ? nextCities[0].id
                      : store.settings.activeCityId;
                  const settings = await api.updateSettings({
                    savedCities: nextCities,
                    activeCityId: nextActive,
                  });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  if (store.settings.activeCityId === cityId) {
                    const nextWeather = await api.getWeather(nextActive);
                    setWeather(nextWeather);
                  }
                }}
                onRefresh={async () => {
                  const nextWeather = await api.getWeather(store.settings.activeCityId, true);
                  setWeather(nextWeather);
                  notify('天气数据已更新');
                }}
                onNotify={notify}
              />
            )}

            {activeModule === 'personal_memory' && (
              <PersonalMemoryModule
                snapshot={personalMemory}
                loading={loadingPersonalMemory}
                onRefresh={async () => {
                  await refreshPersonalMemory();
                  notify('已刷新个人信息与记忆库');
                }}
                onTogglePinForAi={async (docId, currentlyPinned, title) => {
                  const basePinned =
                    store.settings.pinnedMemoryIds ??
                    (personalMemory?.docs.filter((d) => d.pinnedForAi).map((d) => d.id) ?? []);
                  const next = currentlyPinned
                    ? basePinned.filter((id) => id !== docId)
                    : Array.from(new Set([...basePinned, docId]));
                  const settings = await api.updateSettings({ pinnedMemoryIds: next });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  await refreshPersonalMemory();
                  notify(
                    currentlyPinned
                      ? `已将「${title}」移出 AI 核心背景`
                      : `已将「${title}」设为 AI 核心背景`
                  );
                }}
                onUpdateMounts={async (mounts) => {
                  const settings = await api.updateSettings({ personalMemoryMounts: mounts });
                  setStore((prev) => (prev ? { ...prev, settings } : prev));
                  await refreshPersonalMemory();
                }}
                onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
                onNotify={notify}
              />
            )}

            {activeModule === 'accounting' && (
              <AccountingModule
                snapshot={accountingSnapshot}
                loading={loadingAccounting}
                onRefresh={refreshAccounting}
                onImportStatement={async (payload) => {
                  const res = await api.importAccountingStatement(payload);
                  setAccountingSnapshot(res.snapshot);
                  const totalAdded = res.batches.reduce((s, b) => s + b.addedCount, 0);
                  const totalSkipped = res.batches.reduce((s, b) => s + b.skippedCount, 0);
                  notify(`账单导入成功：新增 ${totalAdded} 笔（跳过已存在 ${totalSkipped} 笔）`);
                }}
                onAddManual={async (payload) => {
                  const res = await api.createManualTransaction(payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(`已记录一笔${payload.role === 'income' ? '收入' : payload.role === 'transfer' ? '内部互转' : '支出'} ¥${payload.amount.toFixed(2)}`);
                }}
                onUpdateTransaction={async (id, patch) => {
                  const res = await api.updateAccountingTransaction(id, patch);
                  setAccountingSnapshot(res.snapshot);
                  notify('已更新流水分类/状态');
                }}
                onDeleteTransaction={async (id) => {
                  const res = await api.deleteAccountingTransaction(id);
                  setAccountingSnapshot(res.snapshot);
                  notify('已删除该笔记录');
                }}
                onUpdateBudget={async (budget) => {
                  const res = await api.updateAccountingBudget(budget);
                  setAccountingSnapshot(res.snapshot);
                  notify(`月度消费预算已更新为 ¥${res.monthlyBudget.toLocaleString()}`);
                }}
                onUpsertAsset={async (payload) => {
                  const res = await api.upsertAccountingAsset(payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(`已保存理财账户「${res.asset.name}」`);
                }}
                onQuickUpdateAssetValue={async (id, payload) => {
                  const res = await api.quickUpdateAccountingAssetValue(id, payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(`已更新「${res.asset.name}」最新市值 ¥${res.asset.balance.toLocaleString()}`);
                }}
                onDeleteAsset={async (id) => {
                  const res = await api.deleteAccountingAsset(id);
                  setAccountingSnapshot(res.snapshot);
                  notify('已删除该理财账户');
                }}
                onMarkContractReceived={async (contractId, period, payload) => {
                  const res = await api.markAccountingContractReceived(contractId, period, payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(`已将「${res.contract.title}」第 ${period} 期标记为已到账`);
                }}
                onUpsertLiability={async (payload) => {
                  const res = await api.upsertAccountingLiability(payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(`已保存负债账户「${res.liability.name}」`);
                }}
                onRecordLiabilityPayment={async (id, payload) => {
                  const res = await api.recordAccountingLiabilityPayment(id, payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(
                    res.interestTx
                      ? `已记录「${res.liability.name}」本期还款，并自动记入利息支出 ¥${res.interestTx.amount.toFixed(2)}`
                      : `已更新「${res.liability.name}」还款进度`
                  );
                }}
                onDeleteLiability={async (id) => {
                  const res = await api.deleteAccountingLiability(id);
                  setAccountingSnapshot(res.snapshot);
                  notify('已删除该负债账户');
                }}
                onGenerateAiAdvice={async (payload) => {
                  const res = await api.generateAccountingAiAdvice(payload);
                  setAccountingSnapshot(res.snapshot);
                  notify(
                    `AI 财务诊断已生成（评分 ${res.report.score}/100${
                      res.report.usage ? ` · 约 ¥${res.report.usage.estimatedCostRmb.toFixed(4)}` : ''
                    }）`
                  );
                  return res.report;
                }}
                onDeleteAiAdvice={async (id) => {
                  const res = await api.deleteAccountingAiAdvice(id);
                  setAccountingSnapshot(res.snapshot);
                  notify('已删除该 AI 诊断报告');
                }}
              />
            )}

            {activeModule === 'api_relays' && (
              <RelayMonitorModule
                payload={relayMonitor}
                loading={loadingRelays}
                probingId={probingRelayId}
                onDiscover={async () => {
                  setLoadingRelays(true);
                  try {
                    const res = await api.discoverRelays();
                    setRelayMonitor(res);
                    notify(`已扫描并发现 ${res.totals.providerCount} 个中转站 / API`);
                  } finally {
                    setLoadingRelays(false);
                  }
                }}
                onProbeAll={async () => {
                  setProbingRelayId('__all__');
                  try {
                    const res = await api.probeAllRelays();
                    setRelayMonitor(res);
                    notify(
                      `已完成全部免费只读探测：${res.totals.healthyCount}/${res.totals.providerCount} 个连通，去重模型 ${res.totals.uniqueModelCount} 个`
                    );
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '批量探测失败');
                  } finally {
                    setProbingRelayId(null);
                  }
                }}
                onProbeOne={async (id) => {
                  setProbingRelayId(id);
                  try {
                    const res = await api.probeRelay(id);
                    setRelayMonitor(res);
                    notify('单站只读探测已完成');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : '单站探测失败');
                  } finally {
                    setProbingRelayId(null);
                  }
                }}
                onCreateProvider={async (input) => {
                  const res = await api.createRelay(input);
                  setRelayMonitor(res);
                  notify(`已添加中转站「${input.name}」`);
                }}
                onUpdateProvider={async (id, patch) => {
                  const res = await api.updateRelay(id, patch);
                  setRelayMonitor(res);
                  notify('已保存中转站配置');
                }}
                onDeleteProvider={async (id) => {
                  const res = await api.deleteRelay(id);
                  setRelayMonitor(res);
                  notify('已移除/隐藏该中转站');
                }}
                onAddKey={async (providerId, input) => {
                  const res = await api.addRelayKey(providerId, input);
                  setRelayMonitor(res);
                  notify('已添加新 API Key 至本机隔离文件');
                }}
                onSetPrimaryKey={async (providerId, keyId) => {
                  const res = await api.setPrimaryRelayKey(providerId, keyId);
                  setRelayMonitor(res);
                  notify('已切换站点主 Key（可点「立即探测」刷新明细）');
                }}
                onDeleteKey={async (providerId, keyId) => {
                  const res = await api.deleteRelayKey(providerId, keyId);
                  setRelayMonitor(res);
                  notify('已移除该 API Key');
                }}
                onOpenUrl={(u) => void handleOpenUrl(u)}
                onNotify={notify}
              />
            )}
            </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>

      {/* Global Command Palette (lazy chunk loaded on first Cmd+K) */}
      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            onNavigate={setActiveModule}
            onLaunchApp={(app) => void handleLaunchApp(app)}
            onOpenPath={(p, rev) => void handleOpenPath(p, rev)}
            onOpenUrl={(u, opts) => void handleOpenUrl(u, opts)}
            onOpenSkill={(skill) => {
              setSelectedSkillId(skill.id);
              setActiveModule('skills');
            }}
            apps={apps}
            skills={skills}
            bookmarks={bookmarks}
            servers={store.servers}
            localServices={localServices}
            githubAccounts={githubAccounts}
            aiProjects={aiProjects}
            dailyDigest={dailyDigest}
            weeklySummary={weeklySummary}
            personalMemory={personalMemory}
            relayMonitor={relayMonitor}
            pinnedPaths={store.pinnedPaths}
            tasks={store.tasks}
            workflows={store.workflows}
            accounts={store.accounts}
            socialAccounts={store.socialAccounts}
            apiVault={apiVault}
            projects={store.projects}
          />
        </Suspense>
      )}

      {/* Global AI Assistant Drawer (Cmd+J, lazy chunk loaded on first open) */}
      {assistantMounted && (
        <Suspense fallback={null}>
          <AiAssistantDrawer
            open={assistantOpen}
            activeModule={activeModule}
            aiStatus={aiStatus}
            experts={expertsSnapshot?.experts ?? []}
            onClose={() => setAssistantOpen(false)}
            onNavigate={setActiveModule}
            onOpenExpertArticle={(expertId, articleId) => {
              setExpertJumpTarget({ expertId, articleId });
              setActiveModule('experts');
              void refreshExperts();
            }}
            onStatusChange={setAiStatus}
            onAddTask={async ({ title, priority, notes }) => {
              const created = await api.createTask({
                title,
                status: 'todo',
                priority,
                dueDate: '',
                completedAt: '',
                tag: '产品、功能',
                projectId: '',
                notes,
              });
              setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
              notify(`已将建议「${title}」转入任务看板`);
            }}
            onSaveMemory={async ({ title, content }) => {
              try {
                await api.createPersonalMemoryDoc({ title, category: 'AI 沉淀记忆', content });
                await refreshPersonalMemory();
                notify(`已沉淀个人记忆「${title}」`);
              } catch (err) {
                notify(err instanceof Error ? err.message : '保存记忆失败');
              }
            }}
            onExecuteAction={async (action: AiAssistantProposedAction) => {
              const p = action.payload || {};
              try {
                if (action.kind === 'create_task') {
                  const title = String(p.title || action.label || '未命名任务').trim();
                  const prioRaw = String(p.priority || 'p1').toLowerCase();
                  const validPrio: TaskPriority =
                    prioRaw === 'p0' ||
                    prioRaw === 'p1' ||
                    prioRaw === 'p2' ||
                    prioRaw === 'p3'
                      ? prioRaw
                      : 'p1';
                  const created = await api.createTask({
                    title,
                    status: 'todo',
                    priority: validPrio,
                    dueDate: '',
                    completedAt: '',
                    tag: String(p.tag || '产品、功能'),
                    projectId: '',
                    notes: String(p.notes || p.detail || ''),
                  });
                  setStore((prev) => (prev ? { ...prev, tasks: [created, ...prev.tasks] } : prev));
                  notify(`已写入任务「${title}」`);
                } else if (action.kind === 'create_memo') {
                  const title = String(p.title || action.label || '随手备忘').trim();
                  const content = String(p.content || '');
                  const tags = Array.isArray(p.tags)
                    ? p.tags.map((t) => String(t).trim()).filter(Boolean)
                    : ['AI参谋'];
                  const created = await api.createMemo({
                    title,
                    content,
                    tags,
                    color: 'default',
                    pinned: false,
                    archived: false,
                  });
                  setStore((prev) =>
                    prev ? { ...prev, memos: [created, ...(prev.memos ?? [])] } : prev,
                  );
                  notify(`已写入备忘「${title}」`);
                } else if (action.kind === 'create_bookmark') {
                  const name = String(p.name || p.title || action.label || '常用网站').trim();
                  const url = String(p.url || '').trim();
                  if (!/^https?:\/\//i.test(url)) {
                    throw new Error('网址必须以 http:// 或 https:// 开头');
                  }
                  await api.addCustomBookmark({
                    name,
                    url,
                    topCategory: String(p.topCategory || 'AI 与工具'),
                    subCategory: String(p.subCategory || 'AI 推荐'),
                    note: String(p.note || ''),
                  });
                  const res = await api.scanBookmarks();
                  setBookmarks(res.bookmarks);
                  setBookmarksSourceFound(res.sourceFound);
                  if (res.sourceLabel !== undefined) setBookmarksSourceLabel(res.sourceLabel);
                  notify(`已收藏网址「${name}」`);
                } else if (action.kind === 'create_memory') {
                  const title = String(p.title || action.label || '个人记忆').trim();
                  const content = String(p.content || '');
                  const category = String(p.category || 'AI 沉淀记忆');
                  await api.createPersonalMemoryDoc({ title, category, content });
                  await refreshPersonalMemory();
                  notify(`已沉淀个人记忆「${title}」`);
                }
              } catch (err) {
                notify(err instanceof Error ? `写入失败：${err.message}` : '写入失败');
                throw err;
              }
            }}
            onNotify={notify}
          />
        </Suspense>
      )}

      {/* External AI Read-Only Gateway & MCP Access Modal (lazy chunk loaded on open) */}
      {externalAiOpen && (
        <Suspense fallback={null}>
          <ExternalAiAccessModal
            open={externalAiOpen}
            onClose={() => setExternalAiOpen(false)}
            onNotify={notify}
            onOpenUrl={(url) => void api.openUrl(url)}
          />
        </Suspense>
      )}

      {/* Local Usage Telemetry & Analytics Modal (lazy chunk loaded on open) */}
      {usageStatsOpen && (
        <Suspense fallback={null}>
          <UsageStatsModal
            open={usageStatsOpen}
            onClose={() => setUsageStatsOpen(false)}
            onNavigateModule={(mod) => setActiveModule(mod)}
            onNotify={notify}
          />
        </Suspense>
      )}

      {/* First-Run Privacy Authorization Onboarding Modal */}
      {(store.settings.onboardingCompleted === false || reopenOnboarding) && (
        <Suspense fallback={null}>
          <FirstRunOnboardingModal
            open
            settings={store.settings}
            isReopen={reopenOnboarding}
            onClose={() => setReopenOnboarding(false)}
            onConfirm={async ({ scanPermissions, activeCityId, savedCities, onboardingCompleted }) => {
              await api.updateSettings({
                scanPermissions,
                activeCityId,
                savedCities,
                onboardingCompleted,
              });
              setReopenOnboarding(false);
              loadedDomainsRef.current.clear();
              await loadBootstrap();
              const count = Object.values(scanPermissions).filter(Boolean).length;
              notify(
                count > 0
                  ? `初始化完成：已开启 ${count} 项本机能力`
                  : '已保持纯净空白模式，可随时在「工作台设置 → 隐私与授权」开启'
              );
            }}
          />
        </Suspense>
      )}

      {/* Workspace Portable Settings Modal (lazy chunk loaded on open) */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <WorkspaceSettingsModal
            open={settingsOpen}
            initialTab={settingsInitialTab}
            settings={store.settings}
            onClose={() => setSettingsOpen(false)}
            onReopenOnboarding={() => setReopenOnboarding(true)}
            onUpdateSettings={async (patch) => {
              const updated = await api.updateSettings(patch);
              setStore((prev) => (prev ? { ...prev, settings: updated } : prev));
              return updated;
            }}
            onRefreshAfterChange={async (scope) => {
              if (scope === 'permissions') {
                loadedDomainsRef.current.clear();
                await loadBootstrap();
                return;
              }
              if (scope === 'ai' || scope === 'all') {
                api
                  .getAiStatus()
                  .then(setAiStatus)
                  .catch(() => undefined);
              }
              if (scope === 'agents' || scope === 'all') {
                void refreshAiProjects(true);
              }
              if (scope === 'digest' || scope === 'all') {
                void refreshDailyDigest();
              }
              if (scope === 'bookmarks' || scope === 'all') {
                api
                  .scanBookmarks(true)
                  .then((res) => {
                    setBookmarks(res.bookmarks);
                    setBookmarksSourceFound(res.sourceFound);
                    if (res.sourceLabel !== undefined) setBookmarksSourceLabel(res.sourceLabel);
                  })
                  .catch(() => undefined);
              }
              if (scope === 'skills' || scope === 'all') {
                void refreshSkills(true);
              }
              if (scope === 'mcp' || scope === 'all') {
                void refreshMcpHub();
              }
              if (scope === 'all') {
                void refreshApiVault();
                void refreshWeeklySummary();
              }
            }}
          />
        </Suspense>
      )}

      {/* Brand Customization Modal */}
      <Modal
        open={brandModalOpen}
        title="定制工作台名称与箴言"
        onClose={() => setBrandModalOpen(false)}
        widthClass="max-w-xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const settings = await api.updateSettings({
              deckName: brandNameDraft.trim() || '个人总控台',
              deckSubtitle: brandSubDraft.trim(),
              motto: brandMottoDraft.trim(),
            });
            setStore((prev) => (prev ? { ...prev, settings } : prev));
            setBrandModalOpen(false);
            notify(`已更新工作台名称为「${settings.deckName}」`);
          }}
          className="space-y-4"
        >
          <div>
            <div className={LABEL_CLASS}>一键套用灵感方案</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ARTISTIC_NAME_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    setBrandNameDraft(preset.name);
                    setBrandSubDraft(preset.subtitle);
                  }}
                  className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                    brandNameDraft === preset.name
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    {preset.name}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">{preset.subtitle}</div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{preset.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="brand-name">
                中文主标题
              </label>
              <input
                id="brand-name"
                value={brandNameDraft}
                onChange={(e) => setBrandNameDraft(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="brand-sub">
                英文副标
              </label>
              <input
                id="brand-sub"
                value={brandSubDraft}
                onChange={(e) => setBrandSubDraft(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="brand-motto">
              个人箴言 / 座右铭
            </label>
            <input
              id="brand-motto"
              value={brandMottoDraft}
              onChange={(e) => setBrandMottoDraft(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setBrandModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary">
              保存应用
            </Button>
          </div>
        </form>
      </Modal>

      {/* HeroUI v3 Toast Queue */}
      <AppToastProvider />
    </div>
  );
}
