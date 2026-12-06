import express from 'express';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  getStoreFilePath,
  isStandaloneDesktopMode,
  mutateStore,
  readStore,
  resolveProjectRoot,
} from './store.js';
import {
  detectBrowserBookmarkSources,
  detectDefaultSkillDirs,
  detectVaultCapabilities,
  getAppIconPngPath,
  invalidateSystemScanCache,
  launchMacApp,
  listDirectory,
  openExternalUrl,
  openLocalPath,
  openVaultApp,
  parseNetscapeBookmarksHtml,
  pickLocalPath,
  readSkillMarkdown,
  scanApps,
  scanEgoLiteBookmarks,
  scanSkills,
} from './system.js';
import { getWeatherForCity, searchWeatherCities } from './weather.js';
import {
  addManualTransaction,
  deleteAccountingAiAdvice,
  deleteAccountingAsset,
  deleteAccountingLiability,
  deleteAccountingTransaction,
  deleteIncomeContract,
  discoverDownloadBills,
  generateAccountingAiAdvice,
  getAccountingSnapshot,
  importStatementFromLocalPath,
  importUploadedStatementBase64,
  markContractInstallmentReceived,
  ocrReceiptImageBase64,
  quickUpdateAssetValue,
  recordLiabilityPayment,
  resolveContractPdfPath,
  updateAccountingBudget,
  updateTransactionOverride,
  upsertAccountingAsset,
  upsertAccountingLiability,
  upsertIncomeContract,
} from './accounting.js';
import { discoverSshHosts, openSshTerminal, probeAllServers, probeServer } from './servers.js';
import {
  scanLocalServices,
  stopLocalDockerContainer,
  stopLocalServices,
} from './localServices.js';
import {
  getCachedAiProjects,
  getCachedProjectSummaries,
  scanAiProjects,
  summarizeAiProject,
} from './aiProjects.js';
import {
  applyOrganizeProposals,
  estimateOrganizeJob,
  previewOrganizeJob,
} from './aiOrganize.js';
import {
  getAiIntegrationStatus,
  getAiProviderPublicConfig,
  normalizeDeepSeekModel,
  saveAiProviderConfig,
  testAiProviderConnection,
} from './aiClient.js';
import {
  detectInstalledAgentSources,
  mergeConfiguredAgentSources,
  probeAgentSource,
  sanitizeAgentSourceConfig,
} from './agentAdapters.js';
import {
  detectLocalCliAgents,
  generateDailyDigestIssue,
  readDailyDigestConfig,
  saveDailyDigestConfig,
  startDailyDigestScheduler,
  testDigestFeed,
} from './digestSources.js';
import { scanApiVault } from './apiVault.js';
import {
  deleteMcpServerFromClients,
  scanMcpHub,
  syncMcpServerAcrossClients,
  toggleMcpServerOnClient,
  upsertMcpServerToClients,
} from './mcpHub.js';
import {
  applyLocalRepoGitIdentity,
  getGithubAccountsSnapshot,
  invalidateGithubAccountsCache,
  isReadonlyProtectedRepoPath,
  isValidGithubLogin,
  loginGithubWithToken,
  logoutGithubAccount,
  openGithubLoginTerminal,
  switchGithubAccount,
} from './githubAccounts.js';
import {
  generateDailyDigestAiBrief,
  generateExecutiveBrief,
  getCachedExecutiveBrief,
  getDailyDigestDetail,
  scanDailyDigests,
} from './dailyDigest.js';
import {
  cancelWeeklySummaryJob,
  dismissWeeklySummaryMissed,
  getWeeklySummaryDetail,
  getWeeklySummarySnapshot,
  startWeeklySummaryJob,
  startWeeklySummaryScheduler,
  updateWeeklySummarySchedule,
} from './weeklySummary.js';
import {
  getCachedWebsiteSnapshots,
  normalizeCheckPaths,
  normalizeWebsiteUrl,
  probeAllWebsites,
  probeWebsite,
  removeWebsiteSnapshot,
  syncWebsiteBing,
  syncWebsiteClarity,
  syncWebsiteGsc,
} from './websites.js';
import { detectSuspectedSecret } from '../shared/secretGuard.js';
import {
  beginDouyinQrLogin,
  cancelDouyinFavoritesSync,
  completeDouyinQrLogin,
  deleteVideoFavoriteItem,
  getVideoFavoritesSnapshot,
  getVideoFavoritesSyncStatus,
  startDouyinFavoritesSync,
  updateVideoFavoriteItem,
} from './videoFavorites.js';
import { isStaticAssetRequestPath } from '../shared/staticAssetGuard.js';
import { normalizeOverviewLayout } from '../shared/overviewLayout.js';
import { findPlatformPreset } from '../shared/socialCatalog.js';
import {
  createVaultMemoryDoc,
  deleteVaultMemoryDoc,
  discoverLocalNoteVaults,
  readPersonalMemoryDetail,
  scanPersonalMemories,
  updateVaultMemoryDoc,
} from './personalMemory.js';
import {
  addArticleAnnotation,
  addArticleAnnotationsBatch,
  chatWithExpert,
  clearArticleChatSession,
  clearExpertChatSession,
  createExpert,
  createExpertArticle,
  deleteArticleAnnotation,
  deleteExpert,
  deleteExpertArticle,
  fetchXArticleViaFxTwitter,
  fetchXAvatarAndCache,
  generateArticleAiHighlights,
  generateArticleAiSummary,
  getArticleAnnotations,
  getArticleChatSession,
  getExpertArticleDetail,
  getExpertChatSession,
  getExpertRagStatus,
  getExpertsSnapshot,
  resolveExpertAvatarPath,
  saveArticleSummaryNote,
  saveExpertAvatarFromDataUrl,
  scheduleBackgroundRagWarmup,
  streamChatWithArticle,
  streamChatWithExpert,
  triggerExpertRagSync,
  updateArticleAnnotation,
  updateExpert,
  updateExpertArticle,
} from './experts.js';
import {
  addRelayKey,
  createManualRelayProvider,
  deleteOrHideRelayProvider,
  removeRelayKey,
  setPrimaryRelayKey,
  updateRelayProvider,
} from './relayDiscovery.js';
import { getRelayMonitorState, probeAllRelays, probeRelayById } from './relayMonitor.js';
import {
  deleteAssistantSession,
  listAssistantSessions,
  runGlobalAssistantChat,
  streamGlobalAssistantChat,
} from './aiAssistant.js';
import {
  getTelemetryReport,
  recordTelemetryEvents,
  resetTelemetryStore,
  setTelemetryEnabled,
} from './telemetry.js';
import {
  SocialOpsValidationError,
  createSocialPlan,
  createSocialScheduleItem,
  deleteSocialPlan,
  deleteSocialScheduleItem,
  readSocialOps,
  updateSocialPlan,
  updateSocialScheduleItem,
} from './socialOps.js';
import {
  SocialVaultError,
  changeSocialVaultPassphrase,
  deleteSocialVaultSecret,
  getSocialVaultSecret,
  getSocialVaultStatus,
  initSocialVault,
  lockSocialVault,
  putSocialVaultSecret,
  unlockSocialVault,
} from './socialVault.js';
import { getTodayIsoLocal } from '../shared/socialOps.js';
import {
  ExternalAiAccessError,
  authenticateExternalAiBearer,
  buildExternalAiOpenApiSpec,
  createExternalAiToken,
  deleteExternalAiToken,
  getExternalAiConfigForUi,
  getMcpInstallSpec,
  readStillwaterAiProjects,
  readStillwaterBookmarks,
  readStillwaterDigestDoc,
  readStillwaterDigestsList,
  readStillwaterMemoriesList,
  readStillwaterMemoryDoc,
  readStillwaterOverview,
  readStillwaterProjects,
  readStillwaterRelays,
  readStillwaterSkillsAndOps,
  readStillwaterSocial,
  readStillwaterTasks,
  sanitizeScopes,
  searchStillwaterReadOnly,
  updateExternalAiConfig,
  updateExternalAiToken,
} from './externalAi.js';
import type {
  AccountRecord,
  AgentSourceConfig,
  AiAssistantScope,
  AiProviderSavePayload,
  CustomBookmark,
  CustomMcpClientConfig,
  CustomSkillDirConfig,
  ExternalAiScope,
  FollowerSnapshot,
  LocalScanPermissions,
  MemoColor,
  MemoItem,
  MethodWorkflowItem,
  ModuleId,
  OverviewLayoutConfig,
  PersonalMemoryMount,
  PinnedPath,
  PlanItem,
  ProjectProgress,
  RelayProtocol,
  RelayProviderConfig,
  ServerConfig,
  SocialAccount,
  SocialLoginApp,
  SocialPlan,
  SocialScheduleItem,
  SocialVaultSecret,
  StopLocalServiceTarget,
  TaskItem,
  VaultApp,
  WeatherCity,
  WebsiteConfig,
  WorkspaceDiagnosticsResponse,
} from '../shared/types.js';
import { resolveScanPermissions } from '../shared/types.js';

const DIST_DIR = process.env.STILLWATER_DIST_DIR?.trim()
  ? path.resolve(process.env.STILLWATER_DIST_DIR.trim())
  : path.join(resolveProjectRoot(), 'dist');

const PORT = Number(process.env.PORT || 4318);
const HOST = '127.0.0.1';

const app = express();
app.use(express.json({ limit: '5mb' }));

// Guard against DNS rebinding / non-local origins
app.use('/api', (req, res, next) => {
  const host = req.headers.host || '';
  if (!/^((127\.0\.0\.1|localhost)(:\d+)?)$/.test(host)) {
    res.status(403).json({ error: '仅允许本机回环地址访问' });
    return;
  }
  next();
});

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    storePath: getStoreFilePath(),
    timestamp: new Date().toISOString(),
  });
});

// Bootstrap entire state (slim by default: omits 390KB full skills array unless ?includeSkills=1)
app.get('/api/bootstrap', async (req, res, next) => {
  try {
    const includeSkills = req.query.includeSkills === '1';
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    const [apps, skills, vaultCapabilities, bookmarkScan] = await Promise.all([
      perms.apps ? scanApps(store.appMeta) : Promise.resolve([]),
      perms.skills
        ? scanSkills(store.skillMeta, false, store.settings.customSkillDirs)
        : Promise.resolve([]),
      detectVaultCapabilities(),
      scanEgoLiteBookmarks(
        store.bookmarkMeta,
        store.customBookmarks,
        false,
        store.settings.bookmarkSourcePath,
        { skipBrowserScan: !perms.bookmarks }
      ),
    ]);
    res.json({
      store,
      apps,
      skills: includeSkills ? skills : [],
      skillCount: skills.length,
      starredSkillCount: skills.filter((s) => s.meta.starred).length,
      bookmarks: bookmarkScan.bookmarks,
      bookmarksSourceFound: bookmarkScan.sourceFound,
      bookmarksSourceLabel: bookmarkScan.sourceLabel,
      bookmarksSourcePath: bookmarkScan.sourcePath,
      vaultCapabilities,
      editionBadge: process.env.STILLWATER_EDITION === 'local' ? '本地版' : '',
    });
  } catch (err) {
    next(err);
  }
});

// Settings
app.patch('/api/settings', async (req, res, next) => {
  try {
    const patch = req.body as Partial<{
      theme: 'light' | 'dark';
      deckName: string;
      deckSubtitle: string;
      motto: string;
      defaultFileRoot: string;
      activeCityId: string;
      savedCities: WeatherCity[];
      projectCategories: string[];
      taskTypes: string[];
      pinnedAiProjectPaths: string[];
      hiddenAiProjectPaths: string[];
      aiProjectCategoryOverrides: Record<string, string>;
      socialProjects: string[];
      personalMemoryMounts: PersonalMemoryMount[];
      pinnedMemoryIds: string[];
      hiddenModules: ModuleId[];
      bookmarkSourcePath: string;
      customSkillDirs: CustomSkillDirConfig[];
      agentSources: AgentSourceConfig[];
      customMcpClients: CustomMcpClientConfig[];
      apiVaultDir: string;
      weeklyReportsDir: string;
      aiProjectCategories: string[];
      skillCategories: string[];
      mcpCategories: string[];
      appCategories: string[];
      videoFavoriteCategories: string[];
      onboardingDismissed: boolean;
      onboardingCompleted: boolean;
      scanPermissions: Partial<LocalScanPermissions>;
      macTitlebarStyle: 'overlay' | 'classic';
      overviewLayout: OverviewLayoutConfig;
    }>;
    const updated = await mutateStore((store) => {
      if (patch.theme === 'light' || patch.theme === 'dark') {
        store.settings.theme = patch.theme;
      }
      if (typeof patch.deckName === 'string' && patch.deckName.trim()) {
        store.settings.deckName = patch.deckName.trim();
      }
      if (typeof patch.deckSubtitle === 'string') {
        store.settings.deckSubtitle = patch.deckSubtitle.trim();
      }
      if (typeof patch.motto === 'string') {
        store.settings.motto = patch.motto.trim();
      }
      if (typeof patch.defaultFileRoot === 'string' && patch.defaultFileRoot.trim()) {
        store.settings.defaultFileRoot = patch.defaultFileRoot.trim();
      }
      if (typeof patch.activeCityId === 'string' && patch.activeCityId.trim()) {
        store.settings.activeCityId = patch.activeCityId.trim();
      }
      if (Array.isArray(patch.savedCities) && patch.savedCities.length > 0) {
        store.settings.savedCities = patch.savedCities;
      }
      if (Array.isArray(patch.projectCategories)) {
        store.settings.projectCategories = Array.from(
          new Set(patch.projectCategories.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.taskTypes)) {
        store.settings.taskTypes = Array.from(
          new Set(patch.taskTypes.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.pinnedAiProjectPaths)) {
        store.settings.pinnedAiProjectPaths = Array.from(
          new Set(
            patch.pinnedAiProjectPaths
              .map((s) => String(s).trim().replace(/\/+$/, ''))
              .filter(Boolean)
          )
        );
      }
      if (Array.isArray(patch.hiddenAiProjectPaths)) {
        store.settings.hiddenAiProjectPaths = Array.from(
          new Set(
            patch.hiddenAiProjectPaths
              .map((s) => String(s).trim().replace(/\/+$/, ''))
              .filter(Boolean)
          )
        );
      }
      if (patch.aiProjectCategoryOverrides && typeof patch.aiProjectCategoryOverrides === 'object') {
        const cleanOverrides: Record<string, string> = {};
        for (const [k, v] of Object.entries(patch.aiProjectCategoryOverrides)) {
          const nk = String(k).trim().replace(/\/+$/, '');
          const nv = String(v).trim();
          if (nk && nv) cleanOverrides[nk] = nv;
        }
        store.settings.aiProjectCategoryOverrides = cleanOverrides as typeof store.settings.aiProjectCategoryOverrides;
      }
      if (Array.isArray(patch.socialProjects)) {
        store.settings.socialProjects = Array.from(
          new Set(patch.socialProjects.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.personalMemoryMounts)) {
        store.settings.personalMemoryMounts = patch.personalMemoryMounts
          .filter((m) => m && typeof m.path === 'string' && m.path.trim())
          .map((m) => ({
            id: String(m.id || newId('mnt')),
            label: String(m.label || '').trim() || path.basename(m.path.trim()),
            path: m.path.trim(),
          }));
      }
      if (Array.isArray(patch.pinnedMemoryIds)) {
        store.settings.pinnedMemoryIds = Array.from(
          new Set(patch.pinnedMemoryIds.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.hiddenModules)) {
        store.settings.hiddenModules = Array.from(
          new Set(
            patch.hiddenModules
              .map((m) => String(m).trim() as ModuleId)
              .filter((m) => Boolean(m) && m !== 'overview')
          )
        );
      }
      if (typeof patch.bookmarkSourcePath === 'string') {
        store.settings.bookmarkSourcePath = patch.bookmarkSourcePath.trim();
      }
      if (Array.isArray(patch.customSkillDirs)) {
        store.settings.customSkillDirs = patch.customSkillDirs
          .filter((d) => d && typeof d.dir === 'string' && d.dir.trim())
          .map((d, idx) => ({
            id: String(d.id || `custom-skill-${idx + 1}`).trim(),
            label: String(d.label || '').trim() || path.basename(d.dir.trim()),
            dir: d.dir.trim(),
            enabled: d.enabled !== false,
          }));
      }
      if (Array.isArray(patch.agentSources)) {
        const cleaned = patch.agentSources
          .map((s) => sanitizeAgentSourceConfig(s))
          .filter((s): s is AgentSourceConfig => s !== null);
        store.settings.agentSources = mergeConfiguredAgentSources(cleaned);
      }
      if (Array.isArray(patch.customMcpClients)) {
        store.settings.customMcpClients = patch.customMcpClients
          .filter((c) => c && typeof c.configPath === 'string' && c.configPath.trim())
          .map((c, idx) => ({
            id: String(c.id || `custom-mcp-${idx + 1}`).trim(),
            label: String(c.label || '').trim() || `自定义 MCP ${idx + 1}`,
            configPath: c.configPath.trim(),
            format: c.format === 'toml' ? 'toml' : 'json',
            enabled: c.enabled !== false,
          }));
      }
      if (typeof patch.apiVaultDir === 'string') {
        store.settings.apiVaultDir = patch.apiVaultDir.trim();
      }
      if (typeof patch.weeklyReportsDir === 'string') {
        store.settings.weeklyReportsDir = patch.weeklyReportsDir.trim();
      }
      if (Array.isArray(patch.aiProjectCategories)) {
        store.settings.aiProjectCategories = Array.from(
          new Set(patch.aiProjectCategories.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.skillCategories)) {
        store.settings.skillCategories = Array.from(
          new Set(patch.skillCategories.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.mcpCategories)) {
        store.settings.mcpCategories = Array.from(
          new Set(patch.mcpCategories.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.appCategories)) {
        store.settings.appCategories = Array.from(
          new Set(patch.appCategories.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (Array.isArray(patch.videoFavoriteCategories)) {
        store.settings.videoFavoriteCategories = Array.from(
          new Set(patch.videoFavoriteCategories.map((s) => String(s).trim()).filter(Boolean))
        );
      }
      if (typeof patch.onboardingDismissed === 'boolean') {
        store.settings.onboardingDismissed = patch.onboardingDismissed;
      }
      if (typeof patch.onboardingCompleted === 'boolean') {
        store.settings.onboardingCompleted = patch.onboardingCompleted;
      }
      if (patch.scanPermissions && typeof patch.scanPermissions === 'object') {
        const cur = resolveScanPermissions(store.settings);
        store.settings.scanPermissions = {
          apps:
            typeof patch.scanPermissions.apps === 'boolean'
              ? patch.scanPermissions.apps
              : cur.apps,
          bookmarks:
            typeof patch.scanPermissions.bookmarks === 'boolean'
              ? patch.scanPermissions.bookmarks
              : cur.bookmarks,
          skills:
            typeof patch.scanPermissions.skills === 'boolean'
              ? patch.scanPermissions.skills
              : cur.skills,
          mcp:
            typeof patch.scanPermissions.mcp === 'boolean'
              ? patch.scanPermissions.mcp
              : cur.mcp,
          aiProjects:
            typeof patch.scanPermissions.aiProjects === 'boolean'
              ? patch.scanPermissions.aiProjects
              : cur.aiProjects,
          github:
            typeof patch.scanPermissions.github === 'boolean'
              ? patch.scanPermissions.github
              : cur.github,
          relays:
            typeof patch.scanPermissions.relays === 'boolean'
              ? patch.scanPermissions.relays
              : cur.relays,
          apiVault:
            typeof patch.scanPermissions.apiVault === 'boolean'
              ? patch.scanPermissions.apiVault
              : cur.apiVault,
        };
      }
      if (patch.macTitlebarStyle === 'overlay' || patch.macTitlebarStyle === 'classic') {
        store.settings.macTitlebarStyle = patch.macTitlebarStyle;
      }
      if (patch.overviewLayout && typeof patch.overviewLayout === 'object') {
        store.settings.overviewLayout = normalizeOverviewLayout(patch.overviewLayout);
      }
      return store.settings;
    });
    if (patch.scanPermissions !== undefined) {
      invalidateSystemScanCache();
    }
    if (patch.customSkillDirs !== undefined) {
      invalidateSystemScanCache('skills');
    }
    if (patch.bookmarkSourcePath !== undefined) {
      invalidateSystemScanCache('bookmarks');
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Workspace Diagnostics & Portable Configuration
app.get('/api/settings/workspace-diagnostics', async (_req, res, next) => {
  try {
    const store = await readStore();
    const [aiProvider, dailyDigestConfig] = await Promise.all([
      getAiProviderPublicConfig(),
      readDailyDigestConfig(),
    ]);
    const detectedDefaults = detectDefaultSkillDirs();
    const customSkillDirs = (store.settings.customSkillDirs ?? []).map((d) => ({
      id: d.id,
      label: d.label,
      dir: d.dir,
      exists: d.enabled !== false,
      builtIn: false,
    }));
    const agentDetections = detectInstalledAgentSources(store.settings.agentSources);
    const payload: WorkspaceDiagnosticsResponse = {
      isStandalone: isStandaloneDesktopMode(),
      dataRoot: resolveProjectRoot(),
      envLocalPath: path.join(resolveProjectRoot(), '.env.local'),
      browserSources: detectBrowserBookmarkSources(),
      skillDirs: [...detectedDefaults, ...customSkillDirs],
      agentSources: agentDetections.map((d) => ({
        ...d.source,
        detected: d.installedOnDisk,
      })),
      localCliAgents: detectLocalCliAgents(),
      aiProvider,
      dailyDigestConfig,
    };
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.post('/api/settings/discover-environment', async (_req, res, next) => {
  try {
    const store = await readStore();
    const agentDetections = detectInstalledAgentSources(store.settings.agentSources);
    const skillDirs = detectDefaultSkillDirs();
    const browserSources = detectBrowserBookmarkSources();
    const mcpSnap = await scanMcpHub({
      customClients: store.settings.customMcpClients,
      mcpMeta: store.mcpMeta,
    });

    let addedAgentCount = 0;
    const mergedAgents = agentDetections.map((d) => {
      if (d.installedOnDisk && !d.source.enabled) {
        addedAgentCount += 1;
        return { ...d.source, enabled: true };
      }
      return d.source;
    });

    if (addedAgentCount > 0) {
      await mutateStore((draft) => {
        draft.settings.agentSources = mergeConfiguredAgentSources(mergedAgents);
      });
    }

    res.json({
      agentSources: agentDetections.map((d) => ({
        ...d.source,
        enabled: d.installedOnDisk ? true : d.source.enabled,
        detected: d.installedOnDisk,
      })),
      skillDirsFound: skillDirs.filter((d) => d.exists).length,
      mcpClientsFound: mcpSnap.clients.filter((c) => c.exists).length,
      browserSourcesFound: browserSources.filter((b) => b.exists).length,
      addedAgentCount,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/settings/ai-provider', async (_req, res, next) => {
  try {
    const config = await getAiProviderPublicConfig();
    res.json(config);
  } catch (err) {
    next(err);
  }
});

app.put('/api/settings/ai-provider', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as AiProviderSavePayload;
    const saved = await saveAiProviderConfig(body);
    res.json(saved);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/settings/ai-provider/test', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<AiProviderSavePayload>;
    const result = await testAiProviderConnection(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/settings/agent-sources/probe', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<AgentSourceConfig>;
    if (!body.rootPath?.trim()) {
      res.status(400).json({ error: '请填写待探测的对话路径 rootPath' });
      return;
    }
    const result = await probeAgentSource({
      id: body.id || 'custom-probe',
      label: body.label || '自定义 Agent',
      driver: body.driver || 'generic_jsonl_dir',
      rootPath: body.rootPath.trim(),
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Native macOS Finder path picker
app.post('/api/system/pick-path', async (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      mode?: 'folder' | 'file';
      title?: string;
      defaultPath?: string;
      extensions?: string[];
    };
    const result = await pickLocalPath({
      mode: body.mode === 'file' ? 'file' : 'folder',
      title: typeof body.title === 'string' ? body.title : undefined,
      defaultPath: typeof body.defaultPath === 'string' ? body.defaultPath : undefined,
      extensions: Array.isArray(body.extensions)
        ? body.extensions.map((e) => String(e))
        : undefined,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});
app.get('/api/system/bookmarks', async (req, res, next) => {
  try {
    const force = req.query.refresh === '1';
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    const result = await scanEgoLiteBookmarks(
      store.bookmarkMeta,
      store.customBookmarks,
      force,
      store.settings.bookmarkSourcePath,
      { skipBrowserScan: !perms.bookmarks }
    );
    res.json({
      ...result,
      ...(!perms.bookmarks ? { disabledByPermission: true } : {}),
    });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/system/bookmarks/meta', async (req, res, next) => {
  try {
    const {
      bookmarkId,
      pinned,
      note,
      customName,
      customSummary,
      customTopCategory,
      customSubCategory,
    } = req.body as {
      bookmarkId?: string;
      pinned?: boolean;
      note?: string;
      customName?: string;
      customSummary?: string;
      customTopCategory?: string;
      customSubCategory?: string;
    };
    if (!bookmarkId) {
      res.status(400).json({ error: '缺少 bookmarkId' });
      return;
    }
    const meta = await mutateStore((store) => {
      const prev = store.bookmarkMeta[bookmarkId] ?? { pinned: false, note: '' };
      store.bookmarkMeta[bookmarkId] = {
        ...prev,
        ...(typeof pinned === 'boolean' ? { pinned } : {}),
        ...(typeof note === 'string' ? { note } : {}),
        ...(typeof customName === 'string' ? { customName } : {}),
        ...(typeof customSummary === 'string' ? { customSummary } : {}),
        ...(typeof customTopCategory === 'string' ? { customTopCategory } : {}),
        ...(typeof customSubCategory === 'string' ? { customSubCategory } : {}),
      };
      return store.bookmarkMeta[bookmarkId];
    });
    invalidateSystemScanCache('bookmarks');
    res.json({ bookmarkId, meta });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bookmarks', async (req, res, next) => {
  try {
    const body = req.body as Partial<CustomBookmark>;
    if (!body.name?.trim() || !body.url?.trim()) {
      res.status(400).json({ error: '网站名称和网址不能为空' });
      return;
    }
    let normalizedUrl = body.url.trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }
    try {
      const parsed = new URL(normalizedUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        res.status(400).json({ error: '仅支持 http 或 https 网址' });
        return;
      }
    } catch {
      res.status(400).json({ error: '网址格式无效' });
      return;
    }

    const item: CustomBookmark = {
      id: newId('bm'),
      name: body.name.trim(),
      url: normalizedUrl,
      topCategory: body.topCategory?.trim() || '自定义收藏',
      subCategory: body.subCategory?.trim() || '常用站点',
      note: body.note?.trim() || '',
      createdAt: new Date().toISOString(),
    };
    await mutateStore((store) => {
      store.customBookmarks.unshift(item);
      store.bookmarkMeta[item.id] = { pinned: true, note: item.note };
    });
    invalidateSystemScanCache('bookmarks');
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/bookmarks/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.customBookmarks = store.customBookmarks.filter((b) => b.id !== req.params.id);
      delete store.bookmarkMeta[req.params.id];
    });
    invalidateSystemScanCache('bookmarks');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bookmarks/categories/rename', async (req, res, next) => {
  try {
    const body = req.body as {
      level?: 'top' | 'sub';
      oldTop?: string;
      oldSub?: string;
      newTop?: string;
      newSub?: string;
    };
    const level = body.level === 'sub' ? 'sub' : 'top';
    const oldTop = (body.oldTop || '').trim();
    const oldSub = (body.oldSub || '').trim();
    const newTop = (body.newTop || '').trim();
    const newSub = (body.newSub || '').trim();

    if (!oldTop || !newTop) {
      res.status(400).json({ error: '一级分类名称不能为空' });
      return;
    }
    if (level === 'sub' && (!oldSub || !newSub)) {
      res.status(400).json({ error: '二级分组名称不能为空' });
      return;
    }

    const currentStore = await readStore();
    const perms = resolveScanPermissions(currentStore.settings);
    const scanned = await scanEgoLiteBookmarks(
      currentStore.bookmarkMeta,
      currentStore.customBookmarks,
      false,
      currentStore.settings.bookmarkSourcePath,
      { skipBrowserScan: !perms.bookmarks }
    );
    const matched = scanned.bookmarks.filter((b) =>
      level === 'top'
        ? b.topCategory === oldTop
        : b.topCategory === oldTop && b.subCategory === oldSub
    );

    if (matched.length === 0) {
      res.json({ updatedCount: 0, bookmarks: scanned.bookmarks, sourceFound: scanned.sourceFound });
      return;
    }

    const matchedIds = new Set(matched.map((b) => b.id));
    await mutateStore((store) => {
      for (const b of matched) {
        const prev = store.bookmarkMeta[b.id] ?? { pinned: false, note: '' };
        store.bookmarkMeta[b.id] = {
          ...prev,
          customTopCategory: newTop,
          ...(level === 'sub' ? { customSubCategory: newSub } : {}),
        };
      }
      for (const cb of store.customBookmarks) {
        if (!matchedIds.has(cb.id)) continue;
        cb.topCategory = newTop;
        if (level === 'sub') {
          cb.subCategory = newSub;
        }
      }
    });

    invalidateSystemScanCache('bookmarks');
    const updatedStore = await readStore();
    const updatedPerms = resolveScanPermissions(updatedStore.settings);
    const refreshed = await scanEgoLiteBookmarks(
      updatedStore.bookmarkMeta,
      updatedStore.customBookmarks,
      true,
      updatedStore.settings.bookmarkSourcePath,
      { skipBrowserScan: !updatedPerms.bookmarks }
    );
    res.json({
      updatedCount: matched.length,
      bookmarks: refreshed.bookmarks,
      sourceFound: refreshed.sourceFound,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bookmarks/import-html', express.json({ limit: '10mb' }), async (req, res, next) => {
  try {
    const html = typeof req.body?.html === 'string' ? req.body.html : '';
    if (!html.trim()) {
      res.status(400).json({ error: '缺少 HTML 书签内容' });
      return;
    }
    const parsed = parseNetscapeBookmarksHtml(html);
    let importedCount = 0;
    await mutateStore((store) => {
      const existingUrls = new Set(store.customBookmarks.map((b) => b.url));
      const now = new Date().toISOString();
      for (const item of parsed) {
        if (existingUrls.has(item.url)) continue;
        existingUrls.add(item.url);
        store.customBookmarks.push({
          id: newId('bm'),
          name: item.name,
          url: item.url,
          topCategory: item.topCategory,
          subCategory: item.subCategory,
          note: '',
          createdAt: now,
        });
        importedCount += 1;
      }
    });
    invalidateSystemScanCache('bookmarks');
    res.json({
      importedCount,
      skippedCount: Math.max(0, parsed.length - importedCount),
      totalParsed: parsed.length,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------- AI Project Radar (Antigravity + Codex + Claude) ----------------
app.get('/api/ai/status', async (_req, res, next) => {
  try {
    const status = await getAiIntegrationStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

app.get('/api/ai-projects', async (req, res, next) => {
  try {
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    if (!perms.aiProjects) {
      res.json({
        scannedAt: new Date().toISOString(),
        disabledByPermission: true,
        totals: {
          projects: 0,
          activeProjects: 0,
          recentProjects: 0,
          dormantProjects: 0,
          antigravityConversations: 0,
          codexThreads: 0,
          claudeSessions: 0,
          totalConversations: 0,
        },
        sourcesAvailable: {},
        sources: [],
        projects: [],
      });
      return;
    }
    const force = req.query.refresh === '1';
    if (!force) {
      const cached = await getCachedAiProjects();
      if (cached) {
        res.json(cached);
        return;
      }
    }
    const snapshot = await scanAiProjects({
      agentSources: store.settings.agentSources,
      customCategories: store.settings.aiProjectCategories,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.get('/api/ai-projects/summaries', async (_req, res, next) => {
  try {
    const [summaries, status] = await Promise.all([
      getCachedProjectSummaries(),
      getAiIntegrationStatus(),
    ]);
    res.json({ summaries, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai-projects/summarize', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { projectPath?: string; model?: string };
    if (!body.projectPath?.trim()) {
      res.status(400).json({ error: '缺少项目路径 projectPath' });
      return;
    }
    const model = normalizeDeepSeekModel(body.model);
    const store = await readStore();
    const summary = await summarizeAiProject(body.projectPath, model, {
      agentSources: store.settings.agentSources,
      customCategories: store.settings.aiProjectCategories,
    });
    const status = await getAiIntegrationStatus();
    res.json({ summary, status });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Unified AI Smart Organize Engine (Estimate -> Preview -> Apply)
app.post('/api/ai/organize/estimate', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      domain?: import('../shared/types.js').AiOrganizeDomain;
      scope?: import('../shared/types.js').AiOrganizeScope;
      categories?: string[];
    };
    const domain = body.domain;
    if (!domain || !['bookmarks', 'apps', 'skills', 'mcp', 'ai_projects'].includes(domain)) {
      res.status(400).json({ error: '无效的整理域 domain' });
      return;
    }
    const scope = body.scope === 'all' ? 'all' : 'unclassified';
    const result = await estimateOrganizeJob(domain, scope, body.categories);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/organize/preview', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      domain?: import('../shared/types.js').AiOrganizeDomain;
      scope?: import('../shared/types.js').AiOrganizeScope;
      categories?: string[];
    };
    const domain = body.domain;
    if (!domain || !['bookmarks', 'apps', 'skills', 'mcp', 'ai_projects'].includes(domain)) {
      res.status(400).json({ error: '无效的整理域 domain' });
      return;
    }
    const scope = body.scope === 'all' ? 'all' : 'unclassified';
    const result = await previewOrganizeJob(domain, scope, body.categories);
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/ai/organize/apply', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      domain?: import('../shared/types.js').AiOrganizeDomain;
      proposals?: import('../shared/types.js').AiOrganizeProposalItem[];
    };
    const domain = body.domain;
    if (!domain || !['bookmarks', 'apps', 'skills', 'mcp', 'ai_projects'].includes(domain)) {
      res.status(400).json({ error: '无效的整理域 domain' });
      return;
    }
    const result = await applyOrganizeProposals(domain, body.proposals ?? []);
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// ---------------- Daily Digest (Standalone + External Directory) ----------------
app.get('/api/daily-digest/config', async (_req, res, next) => {
  try {
    const config = await readDailyDigestConfig();
    res.json({ config, localCliAgents: detectLocalCliAgents() });
  } catch (err) {
    next(err);
  }
});

app.put('/api/daily-digest/config', async (req, res, next) => {
  try {
    const patch = (req.body ?? {}) as Partial<import('../shared/types.js').DailyDigestConfig>;
    const config = await saveDailyDigestConfig(patch);
    res.json({ config, localCliAgents: detectLocalCliAgents() });
  } catch (err) {
    next(err);
  }
});

app.post('/api/daily-digest/test-feed', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { url?: string; type?: 'rss' | 'webpage' };
    if (!body.url?.trim()) {
      res.status(400).json({ error: '请填写订阅源 URL' });
      return;
    }
    const result = await testDigestFeed(body.url.trim(), body.type === 'webpage' ? 'webpage' : 'rss');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/daily-digest/generate', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { targetDate?: string };
    const store = await readStore();
    const result = await generateDailyDigestIssue({
      targetDate:
        typeof body.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate)
          ? body.targetDate
          : undefined,
      tasks: store.tasks,
      agentSources: store.settings.agentSources,
    });
    const snapshot = await scanDailyDigests();
    res.json({ result, snapshot });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.get('/api/daily-digest', async (_req, res, next) => {
  try {
    const snapshot = await scanDailyDigests();
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.get('/api/daily-digest/:id', async (req, res, next) => {
  try {
    const detail = await getDailyDigestDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: '未找到对应日期的日报' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

app.post('/api/daily-digest/:id/ai-brief', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { model?: string };
    const model = normalizeDeepSeekModel(body.model);
    const [store, aiSnap] = await Promise.all([readStore(), getCachedAiProjects()]);
    const activeProjects = [
      ...store.projects.map((p) => p.name),
      ...(aiSnap?.projects ?? [])
        .filter((p) => !p.isScratch && p.stage === 'active')
        .slice(0, 8)
        .map((p) => p.name),
    ];
    const openTasks = store.tasks
      .filter((t) => t.status === 'in_progress' || t.status === 'todo')
      .slice(0, 12)
      .map((t) => `[${t.priority}] ${t.title}`);

    const brief = await generateDailyDigestAiBrief({
      issueId: req.params.id,
      activeProjects: Array.from(new Set(activeProjects)),
      openTasks,
      model,
    });
    const status = await getAiIntegrationStatus();
    res.json({ brief, status });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// ---------------- Weekly Work Summary ----------------
app.get('/api/weekly-summary', async (_req, res, next) => {
  try {
    const store = await readStore();
    const snapshot = await getWeeklySummarySnapshot({
      reportsDir: store.settings.weeklyReportsDir,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.get('/api/weekly-summary/:id', async (req, res, next) => {
  try {
    const store = await readStore();
    const detail = await getWeeklySummaryDetail(req.params.id, {
      reportsDir: store.settings.weeklyReportsDir,
    });
    if (!detail) {
      res.status(404).json({ error: '未找到对应日期的周报' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

app.put('/api/weekly-summary/schedule', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        res.status(400).json({ error: 'enabled 必须为布尔值' });
        return;
      }
      patch.enabled = body.enabled;
    }
    if (body.dayOfWeek !== undefined) {
      const d = Number(body.dayOfWeek);
      if (!Number.isInteger(d) || d < 0 || d > 6) {
        res.status(400).json({ error: 'dayOfWeek 必须为 0～6 的整数' });
        return;
      }
      patch.dayOfWeek = d;
    }
    if (body.hour !== undefined) {
      const h = Number(body.hour);
      if (!Number.isInteger(h) || h < 0 || h > 23) {
        res.status(400).json({ error: 'hour 必须为 0～23 的整数' });
        return;
      }
      patch.hour = h;
    }
    if (body.minute !== undefined) {
      const m = Number(body.minute);
      if (!Number.isInteger(m) || m < 0 || m > 59) {
        res.status(400).json({ error: 'minute 必须为 0～59 的整数' });
        return;
      }
      patch.minute = m;
    }
    if (body.lookbackDays !== undefined) {
      const lb = Number(body.lookbackDays);
      if (!Number.isInteger(lb) || lb < 1 || lb > 30) {
        res.status(400).json({ error: 'lookbackDays 必须为 1～30 的整数' });
        return;
      }
      patch.lookbackDays = lb;
    }
    if (body.model !== undefined) {
      patch.model = normalizeDeepSeekModel(String(body.model));
    }
    const store = await readStore();
    const snapshot = await updateWeeklySummarySchedule(patch, {
      reportsDir: store.settings.weeklyReportsDir,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/weekly-summary/dismiss-missed', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { slotKey?: string };
    const store = await readStore();
    const snapshot = await dismissWeeklySummaryMissed({
      slotKey: typeof body.slotKey === 'string' ? body.slotKey : undefined,
      reportsDir: store.settings.weeklyReportsDir,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/weekly-summary/generate', async (req, res, next) => {
  try {
    const aiStatus = await getAiIntegrationStatus();
    if (!aiStatus.deepseekConfigured) {
      res.status(400).json({
        error: '未配置 AI 接口凭证，请先在「工作台设置 (⌘,) -> AI 模型与接口」完成配置',
      });
      return;
    }
    const store = await readStore();
    const curSnap = await getWeeklySummarySnapshot({
      reportsDir: store.settings.weeklyReportsDir,
    });
    if (curSnap.activeRun) {
      res.status(409).json({ error: '已有周报生成任务正在运行', snapshot: curSnap });
      return;
    }
    const body = (req.body ?? {}) as { model?: string; targetDate?: string; slotKey?: string };
    const dig = await scanDailyDigests().catch(() => null);
    const run = startWeeklySummaryJob({
      trigger: 'manual',
      model: body.model ? normalizeDeepSeekModel(body.model) : curSnap.schedule.model,
      targetDate: typeof body.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate)
        ? body.targetDate
        : undefined,
      slotKey: typeof body.slotKey === 'string' ? body.slotKey : undefined,
      reportsDir: store.settings.weeklyReportsDir,
      agentSources: store.settings.agentSources,
      activeTasks: store.tasks.filter((t) => t.status === 'in_progress' || t.status === 'todo'),
      projects: store.projects,
      recentDigests: dig?.issues ?? [],
    });
    const snapshot = await getWeeklySummarySnapshot({
      reportsDir: store.settings.weeklyReportsDir,
    });
    res.status(202).json({ started: true, run, snapshot });
  } catch (err) {
    if (err instanceof Error && err.message.includes('正在运行')) {
      res.status(409).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/weekly-summary/cancel', async (_req, res, next) => {
  try {
    const cancelled = cancelWeeklySummaryJob();
    const store = await readStore();
    const snapshot = await getWeeklySummarySnapshot({
      reportsDir: store.settings.weeklyReportsDir,
    });
    res.json({ ok: cancelled, snapshot });
  } catch (err) {
    next(err);
  }
});

// ---------------- Overview Daily AI Executive Brief ----------------
app.get('/api/ai/daily-brief', async (_req, res, next) => {
  try {
    const [brief, status] = await Promise.all([
      getCachedExecutiveBrief(),
      getAiIntegrationStatus(),
    ]);
    res.json({ brief, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/daily-brief', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { model?: string };
    const model = normalizeDeepSeekModel(body.model);
    const [store, aiSnap, digestSnap, webCache] = await Promise.all([
      readStore(),
      getCachedAiProjects(),
      scanDailyDigests(),
      getCachedWebsiteSnapshots(),
    ]);
    const brief = await generateExecutiveBrief({
      tasks: store.tasks,
      projects: store.projects,
      aiProjects: aiSnap?.projects ?? [],
      latestDigest: digestSnap.issues[0] ?? null,
      websiteSnapshots: webCache.snapshots,
      model,
    });
    const status = await getAiIntegrationStatus();
    res.json({ brief, status });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// ---------------- Local Dev Services (Safe Process Monitor) ----------------
app.get('/api/local-services', async (req, res, next) => {
  try {
    const force = req.query.refresh === '1';
    const snapshot = await scanLocalServices(force);
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/local-services/stop', async (req, res, next) => {
  try {
    const body = req.body as {
      pid?: number;
      expectedCommand?: string;
      force?: boolean;
      targets?: StopLocalServiceTarget[];
    };
    const targets: StopLocalServiceTarget[] = Array.isArray(body.targets)
      ? body.targets
      : typeof body.pid === 'number'
        ? [{ pid: body.pid, expectedCommand: body.expectedCommand || '', force: Boolean(body.force) }]
        : [];

    if (targets.length === 0) {
      res.status(400).json({ error: '请提供要停止的进程 PID' });
      return;
    }

    const { statusCode, results } = await stopLocalServices(targets);
    if (statusCode >= 400 && results.length === 1) {
      res.status(statusCode).json({ error: results[0].message, results });
      return;
    }
    res.status(statusCode).json({ results });
  } catch (err) {
    next(err);
  }
});

app.post('/api/local-services/docker/stop', async (req, res, next) => {
  try {
    const { containerId } = req.body as { containerId?: string };
    if (!containerId?.trim()) {
      res.status(400).json({ error: '缺少 containerId' });
      return;
    }
    const result = await stopLocalDockerContainer(containerId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ---------------- Servers (Cloud Host Monitoring) ----------------
app.get('/api/servers/discover-ssh', async (_req, res, next) => {
  try {
    const hosts = await discoverSshHosts();
    res.json({ hosts });
  } catch (err) {
    next(err);
  }
});

app.get('/api/servers/metrics', async (req, res, next) => {
  try {
    const store = await readStore();
    const force = req.query.refresh === '1';
    const metrics = await probeAllServers(store.servers, force);
    res.json({ metrics });
  } catch (err) {
    next(err);
  }
});

app.get('/api/servers/:id/metrics', async (req, res, next) => {
  try {
    const store = await readStore();
    const server = store.servers.find((s) => s.id === req.params.id);
    if (!server) {
      res.status(404).json({ error: '服务器不存在' });
      return;
    }
    const force = req.query.refresh === '1';
    const metrics = await probeServer(server, force);
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

app.post('/api/servers/:id/terminal', async (req, res, next) => {
  try {
    const store = await readStore();
    const server = store.servers.find((s) => s.id === req.params.id);
    if (!server) {
      res.status(404).json({ error: '服务器不存在' });
      return;
    }
    await openSshTerminal(server);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/servers', async (req, res, next) => {
  try {
    const body = req.body as Partial<ServerConfig>;
    if (!body.name?.trim() || !body.host?.trim()) {
      res.status(400).json({ error: '服务器名称和主机 IP 不能为空' });
      return;
    }
    const suspected = detectSuspectedSecret([body.name, body.host, body.identityFile, body.note]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似明文凭证（${suspected}）。此处仅填写本机私钥文件路径（如 ~/.ssh/xxx.pem），请勿粘贴私钥正文或密码。`,
      });
      return;
    }
    const item: ServerConfig = {
      id: newId('srv'),
      name: body.name.trim(),
      provider: body.provider?.trim() || '云服务器',
      region: body.region?.trim() || '',
      host: body.host.trim(),
      port: Number(body.port) || 22,
      user: body.user?.trim() || 'root',
      identityFile: body.identityFile?.trim() || '',
      consoleUrl: body.consoleUrl?.trim() || '',
      specs: body.specs?.trim() || '',
      expiryDate: body.expiryDate?.trim() || '',
      note: body.note?.trim() || '',
      services: Array.isArray(body.services) ? body.services : [],
    };
    await mutateStore((store) => {
      store.servers.push(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/servers/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<ServerConfig>;
    const suspected = detectSuspectedSecret([body.name, body.host, body.identityFile, body.note]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似明文凭证（${suspected}）。仅允许填写本机私钥路径。`,
      });
      return;
    }
    const updated = await mutateStore((store) => {
      const idx = store.servers.findIndex((s) => s.id === req.params.id);
      if (idx === -1) return null;
      store.servers[idx] = {
        ...store.servers[idx],
        ...body,
        id: store.servers[idx].id,
        port: body.port !== undefined ? Number(body.port) || 22 : store.servers[idx].port,
      };
      return store.servers[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '服务器不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/servers/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.servers = store.servers.filter((s) => s.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Websites (On-Demand Site & Traffic Monitoring) ----------------
app.get('/api/websites/snapshots', async (_req, res, next) => {
  try {
    const data = await getCachedWebsiteSnapshots();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post('/api/websites/probe-all', async (_req, res, next) => {
  try {
    const store = await readStore();
    const snapshots = await probeAllWebsites(store.websites);
    const cached = await getCachedWebsiteSnapshots();
    res.json({ snapshots, integrations: cached.integrations });
  } catch (err) {
    next(err);
  }
});

app.post('/api/websites/:id/probe', async (req, res, next) => {
  try {
    const store = await readStore();
    const site = store.websites.find((w) => w.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: '网站配置不存在' });
      return;
    }
    const snapshot = await probeWebsite(site);
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/websites/:id/sync-clarity', async (req, res, next) => {
  try {
    const store = await readStore();
    const site = store.websites.find((w) => w.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: '网站配置不存在' });
      return;
    }
    const body = (req.body ?? {}) as { numOfDays?: number };
    const numOfDays = Number(body.numOfDays) || 3;
    const result = await syncWebsiteClarity(site, numOfDays);
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/websites/:id/sync-bing', async (req, res, next) => {
  try {
    const store = await readStore();
    const site = store.websites.find((w) => w.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: '网站配置不存在' });
      return;
    }
    const result = await syncWebsiteBing(site);
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/websites/:id/sync-gsc', async (req, res, next) => {
  try {
    const store = await readStore();
    const site = store.websites.find((w) => w.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: '网站配置不存在' });
      return;
    }
    const body = (req.body ?? {}) as { numOfDays?: number };
    const numOfDays = Number(body.numOfDays) || 28;
    const result = await syncWebsiteGsc(site, numOfDays);
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/websites', async (req, res, next) => {
  try {
    const body = req.body as Partial<WebsiteConfig>;
    if (!body.name?.trim() || !body.url?.trim()) {
      res.status(400).json({ error: '网站名称和网址不能为空' });
      return;
    }
    const suspected = detectSuspectedSecret([
      body.name,
      body.url,
      body.vercelCwd,
      body.clarityProjectId,
      body.clarityUrl,
      body.gscUrl,
      body.bingUrl,
      body.vercelUrl,
      body.note,
    ]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似明文凭证（${suspected}）。API Token 请写入本机 .env.local，切勿粘贴到网站配置里。`,
      });
      return;
    }
    let normalizedUrl: string;
    try {
      normalizedUrl = normalizeWebsiteUrl(body.url);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '网站地址格式无效' });
      return;
    }
    const item: WebsiteConfig = {
      id: newId('site'),
      name: body.name.trim(),
      url: normalizedUrl,
      provider: body.provider?.trim() || 'Vercel',
      vercelCwd: body.vercelCwd?.trim() || '',
      checkPaths: normalizeCheckPaths(body.checkPaths),
      clarityProjectId: body.clarityProjectId?.trim() || '',
      clarityUrl: body.clarityUrl?.trim() || '',
      gscUrl: body.gscUrl?.trim() || '',
      bingUrl: body.bingUrl?.trim() || '',
      vercelUrl: body.vercelUrl?.trim() || '',
      note: body.note?.trim() || '',
    };
    await mutateStore((store) => {
      store.websites.push(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/websites/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<WebsiteConfig>;
    const suspected = detectSuspectedSecret([
      body.name,
      body.url,
      body.vercelCwd,
      body.clarityProjectId,
      body.clarityUrl,
      body.gscUrl,
      body.bingUrl,
      body.vercelUrl,
      body.note,
    ]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似明文凭证（${suspected}）。API Token 请写入本机 .env.local。`,
      });
      return;
    }
    let normalizedUrl: string | undefined;
    if (body.url !== undefined) {
      try {
        normalizedUrl = normalizeWebsiteUrl(body.url);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : '网站地址格式无效' });
        return;
      }
    }
    const updated = await mutateStore((store) => {
      const idx = store.websites.findIndex((w) => w.id === req.params.id);
      if (idx === -1) return null;
      store.websites[idx] = {
        ...store.websites[idx],
        ...body,
        id: store.websites[idx].id,
        url: normalizedUrl ?? store.websites[idx].url,
        checkPaths:
          body.checkPaths !== undefined
            ? normalizeCheckPaths(body.checkPaths)
            : store.websites[idx].checkPaths,
      };
      return store.websites[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '网站配置不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/websites/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.websites = store.websites.filter((w) => w.id !== req.params.id);
    });
    await removeWebsiteSnapshot(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Software ----------------
app.get('/api/system/apps', async (req, res, next) => {
  try {
    const force = req.query.refresh === '1';
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    if (!perms.apps) {
      res.json({ apps: [], disabledByPermission: true });
      return;
    }
    const apps = await scanApps(store.appMeta, force);
    res.json({ apps });
  } catch (err) {
    next(err);
  }
});

app.get('/api/system/apps/icon', async (req, res, next) => {
  try {
    const appPath = typeof req.query.path === 'string' ? req.query.path : '';
    const iconFile = await getAppIconPngPath(appPath);
    if (!iconFile) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(iconFile);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/system/apps/meta', async (req, res, next) => {
  try {
    const { appPath, pinned, category, note } = req.body as {
      appPath?: string;
      pinned?: boolean;
      category?: string;
      note?: string;
    };
    if (!appPath) {
      res.status(400).json({ error: '缺少 appPath' });
      return;
    }
    const meta = await mutateStore((store) => {
      const prev = store.appMeta[appPath] ?? { pinned: false, category: '常用软件', note: '' };
      store.appMeta[appPath] = {
        ...prev,
        ...(typeof pinned === 'boolean' ? { pinned } : {}),
        ...(typeof category === 'string' ? { category } : {}),
        ...(typeof note === 'string' ? { note } : {}),
      };
      return store.appMeta[appPath];
    });
    invalidateSystemScanCache('apps');
    res.json({ appPath, meta });
  } catch (err) {
    next(err);
  }
});

app.post('/api/system/apps/launch', async (req, res, next) => {
  try {
    const { appPath } = req.body as { appPath?: string };
    if (!appPath) {
      res.status(400).json({ error: '缺少 appPath' });
      return;
    }
    await launchMacApp(appPath);
    const now = new Date().toISOString();
    await mutateStore((store) => {
      const prev = store.appMeta[appPath] ?? { pinned: false, category: '常用软件', note: '' };
      store.appMeta[appPath] = { ...prev, lastLaunchedAt: now };
    });
    res.json({ ok: true, launchedAt: now });
  } catch (err) {
    next(err);
  }
});

// ---------------- Files ----------------
app.get('/api/system/files', async (req, res, next) => {
  try {
    const store = await readStore();
    const rawPath = typeof req.query.path === 'string' ? req.query.path : store.settings.defaultFileRoot;
    const listing = await listDirectory(rawPath);
    res.json(listing);
  } catch (err) {
    next(err);
  }
});

app.post('/api/system/open-path', async (req, res, next) => {
  try {
    const { targetPath, reveal } = req.body as { targetPath?: string; reveal?: boolean };
    if (!targetPath) {
      res.status(400).json({ error: '缺少 targetPath' });
      return;
    }
    await openLocalPath(targetPath, Boolean(reveal));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/system/open-url', async (req, res, next) => {
  try {
    const { url, browserApp, browserProfile } = req.body as {
      url?: string;
      browserApp?: SocialLoginApp;
      browserProfile?: string;
    };
    if (!url) {
      res.status(400).json({ error: '缺少 url' });
      return;
    }
    const result = await openExternalUrl(url, { browserApp, browserProfile });
    res.json({ ok: true, launchedWith: result.launchedWith });
  } catch (err) {
    next(err);
  }
});

app.post('/api/pinned-paths', async (req, res, next) => {
  try {
    const body = req.body as Partial<PinnedPath>;
    if (!body.name?.trim() || !body.path?.trim()) {
      res.status(400).json({ error: '名称和路径不能为空' });
      return;
    }
    const item: PinnedPath = {
      id: newId('pin'),
      name: body.name.trim(),
      path: body.path.trim(),
      kind: body.kind === 'file' ? 'file' : 'folder',
      category: body.category?.trim() || '常用目录',
      note: body.note?.trim() || '',
    };
    await mutateStore((store) => {
      store.pinnedPaths.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/pinned-paths/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.pinnedPaths = store.pinnedPaths.filter((p) => p.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Skills ----------------
app.get('/api/system/skills', async (req, res, next) => {
  try {
    const force = req.query.refresh === '1';
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    if (!perms.skills) {
      res.json({ skills: [], disabledByPermission: true });
      return;
    }
    const skills = await scanSkills(store.skillMeta, force, store.settings.customSkillDirs);
    res.json({ skills });
  } catch (err) {
    next(err);
  }
});

app.get('/api/system/skills/content', async (req, res, next) => {
  try {
    const id = typeof req.query.id === 'string' ? req.query.id : '';
    const store = await readStore();
    const detail = await readSkillMarkdown(id, store.settings.customSkillDirs);
    if (!detail) {
      res.status(404).json({ error: '未找到对应的 SKILL.md 文件' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/system/skills/meta', async (req, res, next) => {
  try {
    const { skillId, starred, tags, note, category, summary } = req.body as {
      skillId?: string;
      starred?: boolean;
      tags?: string[];
      note?: string;
      category?: string;
      summary?: string;
    };
    if (!skillId) {
      res.status(400).json({ error: '缺少 skillId' });
      return;
    }
    const meta = await mutateStore((store) => {
      const prev = store.skillMeta[skillId] ?? { starred: false, tags: [], note: '' };
      store.skillMeta[skillId] = {
        ...prev,
        ...(typeof starred === 'boolean' ? { starred } : {}),
        ...(Array.isArray(tags) ? { tags: tags.map((t) => String(t).trim()).filter(Boolean) } : {}),
        ...(typeof note === 'string' ? { note } : {}),
        ...(typeof category === 'string' ? { category: category.trim() || undefined } : {}),
        ...(typeof summary === 'string' ? { summary: summary.trim() || undefined } : {}),
      };
      return store.skillMeta[skillId];
    });
    invalidateSystemScanCache('skills');
    res.json({ skillId, meta });
  } catch (err) {
    next(err);
  }
});

// ---------------- Vault & Accounts ----------------
app.post('/api/system/open-vault', async (req, res, next) => {
  try {
    const { vault } = req.body as { vault?: VaultApp };
    await openVaultApp(vault || 'passwords');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/system/api-vault', async (_req, res, next) => {
  try {
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    if (!perms.apiVault) {
      res.json({
        rootPath: '',
        sourceFound: false,
        disabledByPermission: true,
        scannedAt: new Date().toISOString(),
        totalItems: 0,
        items: [],
      });
      return;
    }
    const snapshot = await scanApiVault(store.settings.apiVaultDir);
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

// ---------------- MCP Hub (Cross-Client MCP Manager) ----------------
app.get('/api/mcp-hub', async (_req, res, next) => {
  try {
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    if (!perms.mcp) {
      res.json({
        scannedAt: new Date().toISOString(),
        disabledByPermission: true,
        clients: [],
        servers: [],
        templates: [],
        backupDir: '',
        totals: {
          uniqueServers: 0,
          enabledInstances: 0,
          disabledInstances: 0,
          detectedClients: 0,
        },
      });
      return;
    }
    const snapshot = await scanMcpHub({
      mcpMeta: store.mcpMeta,
      customClients: store.settings.customMcpClients,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/mcp-hub/toggle', async (req, res, next) => {
  try {
    const { clientId, name, enabled } = req.body as {
      clientId?: import('../shared/types.js').McpClientId;
      name?: string;
      enabled?: boolean;
    };
    if (!clientId || !name || typeof enabled !== 'boolean') {
      res.status(400).json({ error: '缺少 clientId、name 或 enabled 参数' });
      return;
    }
    const curStore = await readStore();
    const result = await toggleMcpServerOnClient(clientId, name, enabled, {
      customClients: curStore.settings.customMcpClients,
    });
    const store = await readStore();
    const snapshot = await scanMcpHub({
      mcpMeta: store.mcpMeta,
      customClients: store.settings.customMcpClients,
    });
    res.json({ result, snapshot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '启停失败' });
  }
});

app.post('/api/mcp-hub/upsert', async (req, res, next) => {
  try {
    const { spec, clientIds, preserveExistingSecrets, category, note } = req.body as {
      spec?: import('../shared/types.js').McpServerWriteSpec;
      clientIds?: import('../shared/types.js').McpClientId[];
      preserveExistingSecrets?: boolean;
      category?: import('../shared/types.js').McpCategory;
      note?: string;
    };
    if (!spec || !Array.isArray(clientIds) || clientIds.length === 0) {
      res.status(400).json({ error: '请提供有效的 MCP 配置与至少一个目标客户端' });
      return;
    }
    const curStore = await readStore();
    const result = await upsertMcpServerToClients(spec, clientIds, {
      preserveExistingSecrets: Boolean(preserveExistingSecrets),
      customClients: curStore.settings.customMcpClients,
    });
    if (category || typeof note === 'string') {
      await mutateStore((store) => {
        if (!store.mcpMeta) store.mcpMeta = {};
        const prev = store.mcpMeta[result.name] ?? { starred: false, tags: [], note: '' };
        store.mcpMeta[result.name] = {
          ...prev,
          ...(category ? { category } : {}),
          ...(typeof note === 'string' && note.trim() ? { note: note.trim() } : {}),
        };
      });
    }
    const store = await readStore();
    const snapshot = await scanMcpHub({
      mcpMeta: store.mcpMeta,
      customClients: store.settings.customMcpClients,
    });
    res.json({ result, snapshot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '写入配置失败' });
  }
});

app.post('/api/mcp-hub/sync', async (req, res, next) => {
  try {
    const { name, sourceClientId, targetClientIds } = req.body as {
      name?: string;
      sourceClientId?: import('../shared/types.js').McpClientId;
      targetClientIds?: import('../shared/types.js').McpClientId[];
    };
    if (!name || !sourceClientId || !Array.isArray(targetClientIds) || targetClientIds.length === 0) {
      res.status(400).json({ error: '请提供服务名、来源客户端和至少一个目标客户端' });
      return;
    }
    const curStore = await readStore();
    const result = await syncMcpServerAcrossClients(name, sourceClientId, targetClientIds, {
      customClients: curStore.settings.customMcpClients,
    });
    const store = await readStore();
    const snapshot = await scanMcpHub({
      mcpMeta: store.mcpMeta,
      customClients: store.settings.customMcpClients,
    });
    res.json({ result, snapshot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '跨端同步失败' });
  }
});

app.post('/api/mcp-hub/delete', async (req, res, next) => {
  try {
    const { name, clientIds } = req.body as {
      name?: string;
      clientIds?: import('../shared/types.js').McpClientId[];
    };
    if (!name || !Array.isArray(clientIds) || clientIds.length === 0) {
      res.status(400).json({ error: '请提供服务名和至少一个要移除的客户端' });
      return;
    }
    const curStore = await readStore();
    const result = await deleteMcpServerFromClients(name, clientIds, {
      customClients: curStore.settings.customMcpClients,
    });
    const store = await readStore();
    const snapshot = await scanMcpHub({
      mcpMeta: store.mcpMeta,
      customClients: store.settings.customMcpClients,
    });
    res.json({ result, snapshot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '删除失败' });
  }
});

app.patch('/api/mcp-hub/meta', async (req, res, next) => {
  try {
    const { name, starred, category, tags, note } = req.body as {
      name?: string;
      starred?: boolean;
      category?: import('../shared/types.js').McpCategory;
      tags?: string[];
      note?: string;
    };
    if (!name?.trim()) {
      res.status(400).json({ error: '缺少 MCP 服务名称' });
      return;
    }
    const suspected = detectSuspectedSecret([note, ...(Array.isArray(tags) ? tags : [])]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：备注/标签中检测到疑似敏感凭证（${suspected}），请勿将密钥写入备注。`,
      });
      return;
    }
    const trimmed = name.trim();
    const meta = await mutateStore((store) => {
      if (!store.mcpMeta) store.mcpMeta = {};
      const prev = store.mcpMeta[trimmed] ?? { starred: false, tags: [], note: '' };
      store.mcpMeta[trimmed] = {
        ...prev,
        ...(typeof starred === 'boolean' ? { starred } : {}),
        ...(category !== undefined ? { category } : {}),
        ...(Array.isArray(tags) ? { tags: tags.map((t) => String(t).trim()).filter(Boolean) } : {}),
        ...(typeof note === 'string' ? { note } : {}),
      };
      return store.mcpMeta[trimmed];
    });
    const store = await readStore();
    const snapshot = await scanMcpHub({
      mcpMeta: store.mcpMeta,
      customClients: store.settings.customMcpClients,
    });
    res.json({ name: trimmed, meta, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounts', async (req, res, next) => {
  try {
    const body = req.body as Partial<AccountRecord>;
    if (!body.platform?.trim()) {
      res.status(400).json({ error: '平台名称不能为空' });
      return;
    }
    const suspected = detectSuspectedSecret([
      body.platform,
      body.identifier,
      body.vaultHint,
      body.note,
      body.costNote,
    ]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似敏感凭证（${suspected}）。账号台账仅保存非敏感索引，请将密码/密钥保存至 Apple 密码或钥匙串。`,
      });
      return;
    }

    const item: AccountRecord = {
      id: newId('acc'),
      platform: body.platform.trim(),
      category: body.category?.trim() || '常用服务',
      identifier: body.identifier?.trim() || '',
      loginUrl: body.loginUrl?.trim() || '',
      vaultApp: body.vaultApp || 'passwords',
      vaultHint: body.vaultHint?.trim() || '',
      status: body.status || 'active',
      renewalDate: body.renewalDate?.trim() || '',
      costNote: body.costNote?.trim() || '',
      note: body.note?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    await mutateStore((store) => {
      store.accounts.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/accounts/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<AccountRecord>;
    const suspected = detectSuspectedSecret([
      body.platform,
      body.identifier,
      body.vaultHint,
      body.note,
      body.costNote,
    ]);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似敏感凭证（${suspected}）。请勿在台账中录入明文密码或密钥。`,
      });
      return;
    }
    const updated = await mutateStore((store) => {
      const idx = store.accounts.findIndex((a) => a.id === req.params.id);
      if (idx === -1) return null;
      store.accounts[idx] = {
        ...store.accounts[idx],
        ...body,
        id: store.accounts[idx].id,
        updatedAt: new Date().toISOString(),
      };
      return store.accounts[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '账号台账条目不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/accounts/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.accounts = store.accounts.filter((a) => a.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Social Media Accounts Matrix ----------------
function checkSocialAccountSecrets(body: Partial<SocialAccount>): string | null {
  return detectSuspectedSecret([
    body.platformLabel,
    body.project,
    body.nickname,
    body.handle,
    body.loginProfile,
    body.bindPhone,
    body.bindEmail,
    body.realNameHolder,
    body.vaultHint,
    body.note,
    ...(Array.isArray(body.tags) ? body.tags : []),
  ]);
}

function updateFollowerHistory(
  prev: FollowerSnapshot[] | undefined,
  nextCount: number | null | undefined
): FollowerSnapshot[] {
  const list = Array.isArray(prev) ? [...prev] : [];
  if (nextCount === null || nextCount === undefined || !Number.isFinite(nextCount) || nextCount < 0) {
    return list.slice(-12);
  }
  const rounded = Math.round(nextCount);
  const today = new Date().toISOString().slice(0, 10);
  const existingIdx = list.findIndex((item) => item.date === today);
  if (existingIdx >= 0) {
    list[existingIdx] = { date: today, count: rounded };
  } else {
    list.push({ date: today, count: rounded });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
}

function normalizeSocialAccountInput(body: Partial<SocialAccount>): SocialAccount {
  const rawPlatform = (body.platform || body.platformLabel || '').trim();
  const preset = findPlatformPreset(rawPlatform);
  const platform = preset ? preset.id : rawPlatform.toLowerCase().replace(/\s+/g, '_') || 'other';
  const platformLabel = body.platformLabel?.trim() || preset?.label || rawPlatform || '其他平台';
  const followers =
    typeof body.followers === 'number' && Number.isFinite(body.followers) && body.followers >= 0
      ? Math.round(body.followers)
      : null;
  const cadenceDays =
    typeof body.cadenceDays === 'number' && Number.isFinite(body.cadenceDays) && body.cadenceDays >= 0
      ? Math.round(body.cadenceDays)
      : 7;

  return {
    id: newId('soc'),
    platform,
    platformLabel,
    region: body.region === 'global' || body.region === 'cn' ? body.region : preset?.region ?? 'cn',
    project: body.project?.trim() || '未分组',
    role: body.role || 'matrix',
    nickname: body.nickname?.trim() || '',
    handle: body.handle?.trim() || '',
    profileUrl: body.profileUrl?.trim() || '',
    studioUrl: body.studioUrl?.trim() || preset?.defaultStudioUrl || '',
    status: body.status || 'active',
    loginApp: body.loginApp || 'default',
    loginProfile: body.loginProfile?.trim() || '',
    bindPhone: body.bindPhone?.trim() || '',
    bindEmail: body.bindEmail?.trim() || '',
    realNameHolder: body.realNameHolder?.trim() || '',
    vaultApp: body.vaultApp || 'passwords',
    vaultHint: body.vaultHint?.trim() || '',
    cadenceDays,
    lastPostedAt: body.lastPostedAt?.trim() || '',
    followers,
    followerHistory: updateFollowerHistory(body.followerHistory, followers),
    tags: Array.isArray(body.tags)
      ? Array.from(new Set(body.tags.map((t) => String(t).trim()).filter(Boolean)))
      : [],
    note: body.note?.trim() || '',
    pinned: Boolean(body.pinned),
    updatedAt: new Date().toISOString(),
  };
}

app.post('/api/social-accounts', async (req, res, next) => {
  try {
    const body = req.body as Partial<SocialAccount>;
    if (!body.nickname?.trim() || !(body.platform?.trim() || body.platformLabel?.trim())) {
      res.status(400).json({ error: '平台与账号昵称不能为空' });
      return;
    }
    const suspected = checkSocialAccountSecrets(body);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似敏感凭证（${suspected}）。社媒矩阵仅保存非敏感运营索引，密码/Cookie 请存于系统密码库。`,
      });
      return;
    }
    const item = normalizeSocialAccountInput(body);
    await mutateStore((store) => {
      store.socialAccounts.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/social-accounts/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<SocialAccount>;
    const suspected = checkSocialAccountSecrets(body);
    if (suspected) {
      res.status(400).json({
        error: `安全拦截：检测到疑似敏感凭证（${suspected}）。请勿在社媒矩阵中录入明文密码或密钥。`,
      });
      return;
    }
    const updated = await mutateStore((store) => {
      const idx = store.socialAccounts.findIndex((a) => a.id === req.params.id);
      if (idx === -1) return null;
      const prev = store.socialAccounts[idx];
      const nextFollowers =
        body.followers === undefined
          ? prev.followers
          : body.followers === null
            ? null
            : Number.isFinite(body.followers) && body.followers >= 0
              ? Math.round(body.followers)
              : prev.followers;
      const nextHistory =
        body.followers !== undefined && nextFollowers !== prev.followers
          ? updateFollowerHistory(prev.followerHistory, nextFollowers)
          : prev.followerHistory;

      store.socialAccounts[idx] = {
        ...prev,
        ...body,
        id: prev.id,
        followers: nextFollowers,
        followerHistory: nextHistory,
        tags:
          body.tags !== undefined
            ? Array.from(new Set(body.tags.map((t) => String(t).trim()).filter(Boolean)))
            : prev.tags,
        updatedAt: new Date().toISOString(),
      };
      return store.socialAccounts[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '社媒账号不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.post('/api/social-accounts/:id/checkin', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { postedAt?: string; followers?: number | null };
    const postedAt =
      body.postedAt && /^\d{4}-\d{2}-\d{2}$/.test(body.postedAt.trim())
        ? body.postedAt.trim()
        : new Date().toISOString().slice(0, 10);

    const updated = await mutateStore((store) => {
      const idx = store.socialAccounts.findIndex((a) => a.id === req.params.id);
      if (idx === -1) return null;
      const prev = store.socialAccounts[idx];
      const nextFollowers =
        typeof body.followers === 'number' && Number.isFinite(body.followers) && body.followers >= 0
          ? Math.round(body.followers)
          : prev.followers;
      store.socialAccounts[idx] = {
        ...prev,
        lastPostedAt: postedAt,
        followers: nextFollowers,
        followerHistory:
          typeof body.followers === 'number' && nextFollowers !== prev.followers
            ? updateFollowerHistory(prev.followerHistory, nextFollowers)
            : prev.followerHistory,
        updatedAt: new Date().toISOString(),
      };
      return store.socialAccounts[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '社媒账号不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/social-accounts/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.socialAccounts = store.socialAccounts.filter((a) => a.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/social-accounts/batch', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      ids?: string[];
      action?: 'update' | 'delete';
      patch?: Partial<
        Pick<
          SocialAccount,
          'project' | 'status' | 'role' | 'loginApp' | 'loginProfile' | 'cadenceDays' | 'pinned'
        >
      >;
    };
    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      res.status(400).json({ error: '请先选择至少一个社媒账号' });
      return;
    }
    if (body.action === 'update' && body.patch) {
      const suspected = checkSocialAccountSecrets(body.patch);
      if (suspected) {
        res.status(400).json({ error: `安全拦截：检测到疑似敏感凭证（${suspected}）` });
        return;
      }
    }

    const idSet = new Set(ids);
    const result = await mutateStore((store) => {
      let affected = 0;
      if (body.action === 'delete') {
        const before = store.socialAccounts.length;
        store.socialAccounts = store.socialAccounts.filter((a) => !idSet.has(a.id));
        affected = before - store.socialAccounts.length;
      } else if (body.action === 'update' && body.patch) {
        const now = new Date().toISOString();
        store.socialAccounts = store.socialAccounts.map((acc) => {
          if (!idSet.has(acc.id)) return acc;
          affected += 1;
          return {
            ...acc,
            ...(body.patch?.project !== undefined ? { project: body.patch.project.trim() || '未分组' } : {}),
            ...(body.patch?.status !== undefined ? { status: body.patch.status } : {}),
            ...(body.patch?.role !== undefined ? { role: body.patch.role } : {}),
            ...(body.patch?.loginApp !== undefined ? { loginApp: body.patch.loginApp } : {}),
            ...(body.patch?.loginProfile !== undefined ? { loginProfile: body.patch.loginProfile.trim() } : {}),
            ...(typeof body.patch?.cadenceDays === 'number' && body.patch.cadenceDays >= 0
              ? { cadenceDays: Math.round(body.patch.cadenceDays) }
              : {}),
            ...(typeof body.patch?.pinned === 'boolean' ? { pinned: body.patch.pinned } : {}),
            updatedAt: now,
          };
        });
      }
      return { socialAccounts: store.socialAccounts, affected };
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/social-accounts/import', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      items?: Array<Partial<SocialAccount>>;
      skipDuplicates?: boolean;
    };
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      res.status(400).json({ error: '导入列表为空' });
      return;
    }

    for (let i = 0; i < items.length; i += 1) {
      const suspected = checkSocialAccountSecrets(items[i]);
      if (suspected) {
        res.status(400).json({
          error: `安全拦截：第 ${i + 1} 条数据包含疑似敏感凭证（${suspected}），已中止导入。`,
        });
        return;
      }
    }

    const skipDuplicates = body.skipDuplicates !== false;
    const result = await mutateStore((store) => {
      const existingKeys = new Set<string>();
      for (const acc of store.socialAccounts) {
        if (acc.handle.trim()) {
          existingKeys.add(`${acc.platform.toLowerCase()}::handle::${acc.handle.trim().toLowerCase()}`);
        }
        if (acc.nickname.trim()) {
          existingKeys.add(`${acc.platform.toLowerCase()}::nick::${acc.nickname.trim().toLowerCase()}`);
        }
      }

      const created: SocialAccount[] = [];
      let skipped = 0;
      for (const raw of items) {
        if (!raw.nickname?.trim() || !(raw.platform?.trim() || raw.platformLabel?.trim())) {
          skipped += 1;
          continue;
        }
        const normalized = normalizeSocialAccountInput(raw);
        const hKey = normalized.handle
          ? `${normalized.platform.toLowerCase()}::handle::${normalized.handle.toLowerCase()}`
          : '';
        const nKey = `${normalized.platform.toLowerCase()}::nick::${normalized.nickname.toLowerCase()}`;
        if (skipDuplicates && ((hKey && existingKeys.has(hKey)) || existingKeys.has(nKey))) {
          skipped += 1;
          continue;
        }
        if (hKey) existingKeys.add(hKey);
        existingKeys.add(nKey);
        created.push(normalized);
      }

      if (created.length > 0) {
        store.socialAccounts = [...created, ...store.socialAccounts];
      }
      return { created, skipped, socialAccounts: store.socialAccounts };
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// ---------------- Social Operations Hub (Plans & Editorial Schedule) ----------------
app.get('/api/social-ops', async (_req, res, next) => {
  try {
    const snapshot = await readSocialOps();
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/social-ops/plans', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<SocialPlan>;
    const created = await createSocialPlan(body);
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof SocialOpsValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/social-ops/plans/:id', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<SocialPlan>;
    const updated = await updateSocialPlan(req.params.id, body);
    if (!updated) {
      res.status(404).json({ error: '社媒计划不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    if (err instanceof SocialOpsValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.delete('/api/social-ops/plans/:id', async (req, res, next) => {
  try {
    const removed = await deleteSocialPlan(req.params.id);
    if (!removed) {
      res.status(404).json({ error: '社媒计划不存在' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/social-ops/schedule', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<SocialScheduleItem>;
    const created = await createSocialScheduleItem(body);
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof SocialOpsValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/social-ops/schedule/:id', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<SocialScheduleItem> & {
      syncAccountCheckin?: boolean;
    };
    const updated = await updateSocialScheduleItem(req.params.id, body);
    if (!updated) {
      res.status(404).json({ error: '排期条目不存在' });
      return;
    }

    let syncedAccount: SocialAccount | null = null;
    if (
      body.status === 'published' &&
      body.syncAccountCheckin !== false &&
      updated.accountId
    ) {
      const syncDate = updated.publishedAt || getTodayIsoLocal();
      syncedAccount = await mutateStore((store) => {
        const idx = store.socialAccounts.findIndex((a) => a.id === updated.accountId);
        if (idx === -1) return null;
        const prev = store.socialAccounts[idx];
        const nextLastPostedAt =
          !prev.lastPostedAt || syncDate >= prev.lastPostedAt ? syncDate : prev.lastPostedAt;
        store.socialAccounts[idx] = {
          ...prev,
          lastPostedAt: nextLastPostedAt,
          updatedAt: new Date().toISOString(),
        };
        return store.socialAccounts[idx];
      });
    }

    res.json({ item: updated, syncedAccount });
  } catch (err) {
    if (err instanceof SocialOpsValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.delete('/api/social-ops/schedule/:id', async (req, res, next) => {
  try {
    const removed = await deleteSocialScheduleItem(req.params.id);
    if (!removed) {
      res.status(404).json({ error: '排期条目不存在' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Social Credential Vault (Encrypted Local-Only) ----------------
app.use('/api/social-vault', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

function handleSocialVaultError(
  err: unknown,
  res: express.Response,
  next: express.NextFunction
): void {
  if (err instanceof SocialVaultError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  next(err);
}

app.get('/api/social-vault/status', async (_req, res, next) => {
  try {
    const status = await getSocialVaultStatus();
    res.json(status);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.post('/api/social-vault/init', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { passphrase?: string; ttlMinutes?: number };
    const status = await initSocialVault(body.passphrase ?? '', body.ttlMinutes);
    res.status(201).json(status);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.post('/api/social-vault/unlock', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { passphrase?: string; ttlMinutes?: number };
    const status = await unlockSocialVault(body.passphrase ?? '', body.ttlMinutes);
    res.json(status);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.post('/api/social-vault/lock', async (_req, res, next) => {
  try {
    const status = await lockSocialVault();
    res.json(status);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.post('/api/social-vault/change-passphrase', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      currentPassphrase?: string;
      newPassphrase?: string;
    };
    const status = await changeSocialVaultPassphrase(
      body.currentPassphrase ?? '',
      body.newPassphrase ?? ''
    );
    res.json(status);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.get('/api/social-vault/secrets/:accountId', async (req, res, next) => {
  try {
    const data = await getSocialVaultSecret(req.params.accountId);
    res.json(data);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.put('/api/social-vault/secrets/:accountId', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<SocialVaultSecret>;
    const data = await putSocialVaultSecret(req.params.accountId, body);
    res.json(data);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

app.delete('/api/social-vault/secrets/:accountId', async (req, res, next) => {
  try {
    const result = await deleteSocialVaultSecret(req.params.accountId);
    res.json(result);
  } catch (err) {
    handleSocialVaultError(err, res, next);
  }
});

// ---------------- Methodologies & Workflows ----------------
app.post('/api/workflows', async (req, res, next) => {
  try {
    const body = req.body as Partial<MethodWorkflowItem>;
    if (!body.title?.trim()) {
      res.status(400).json({ error: '标题不能为空' });
      return;
    }
    const item: MethodWorkflowItem = {
      id: newId('wf'),
      kind: body.kind === 'methodology' ? 'methodology' : 'workflow',
      title: body.title.trim(),
      category: body.category?.trim() || '个人系统',
      summary: body.summary?.trim() || '',
      triggerContext: body.triggerContext?.trim() || '',
      entryUrl: body.entryUrl?.trim() || undefined,
      template: body.template?.trim() || undefined,
      steps: Array.isArray(body.steps) ? body.steps : [],
      relatedSkills: Array.isArray(body.relatedSkills) ? body.relatedSkills : [],
      notes: body.notes?.trim() || '',
      favorite: Boolean(body.favorite),
      updatedAt: new Date().toISOString(),
    };
    await mutateStore((store) => {
      store.workflows.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/workflows/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<MethodWorkflowItem>;
    const updated = await mutateStore((store) => {
      const idx = store.workflows.findIndex((w) => w.id === req.params.id);
      if (idx === -1) return null;
      store.workflows[idx] = {
        ...store.workflows[idx],
        ...body,
        id: store.workflows[idx].id,
        updatedAt: new Date().toISOString(),
      };
      return store.workflows[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '条目不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/workflows/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.workflows = store.workflows.filter((w) => w.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Memos (Quick Notes) ----------------
const VALID_MEMO_COLORS = new Set<MemoColor>([
  'default',
  'amber',
  'sky',
  'emerald',
  'rose',
  'violet',
]);

function normalizeMemoTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((t) => String(t).replace(/^#+/, '').trim().slice(0, 24))
        .filter(Boolean)
    )
  ).slice(0, 12);
}

app.post('/api/memos', async (req, res, next) => {
  try {
    const body = req.body as Partial<MemoItem>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, 20000) : '';
    if (!title && !content) {
      res.status(400).json({ error: '备忘内容不能为空' });
      return;
    }
    const now = new Date().toISOString();
    const item: MemoItem = {
      id: newId('memo'),
      title,
      content: content || title,
      tags: normalizeMemoTags(body.tags),
      color: body.color && VALID_MEMO_COLORS.has(body.color) ? body.color : 'default',
      pinned: Boolean(body.pinned),
      archived: Boolean(body.archived),
      createdAt: now,
      updatedAt: now,
    };
    await mutateStore((store) => {
      store.memos = [item, ...(store.memos ?? [])];
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/memos/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<MemoItem>;
    const updated = await mutateStore((store) => {
      const list = store.memos ?? [];
      const idx = list.findIndex((m) => m.id === req.params.id);
      if (idx === -1) return null;
      const prev = list[idx];
      const nextItem: MemoItem = {
        ...prev,
        title: typeof body.title === 'string' ? body.title.trim().slice(0, 120) : prev.title,
        content:
          typeof body.content === 'string' ? body.content.trim().slice(0, 20000) : prev.content,
        tags: body.tags !== undefined ? normalizeMemoTags(body.tags) : prev.tags,
        color: body.color && VALID_MEMO_COLORS.has(body.color) ? body.color : prev.color,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : prev.pinned,
        archived: typeof body.archived === 'boolean' ? body.archived : prev.archived,
        updatedAt: new Date().toISOString(),
      };
      list[idx] = nextItem;
      store.memos = list;
      return nextItem;
    });
    if (!updated) {
      res.status(404).json({ error: '备忘条目不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/memos/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.memos = (store.memos ?? []).filter((m) => m.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Tasks ----------------
const VALID_TASK_STATUSES = new Set<TaskItem['status']>(['todo', 'in_progress', 'done', 'backlog']);
const VALID_TASK_PRIORITIES = new Set<TaskItem['priority']>(['p0', 'p1', 'p2', 'p3']);

function formatLocalYmd(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

app.post('/api/tasks', async (req, res, next) => {
  try {
    const body = req.body as Partial<TaskItem>;
    if (!body.title?.trim()) {
      res.status(400).json({ error: '任务标题不能为空' });
      return;
    }
    const now = new Date().toISOString();
    const today = formatLocalYmd();
    const status = body.status && VALID_TASK_STATUSES.has(body.status) ? body.status : 'todo';
    const item: TaskItem = {
      id: newId('task'),
      title: body.title.trim(),
      status,
      priority: body.priority && VALID_TASK_PRIORITIES.has(body.priority) ? body.priority : 'p1',
      dueDate: body.dueDate?.trim() || '',
      completedAt:
        typeof body.completedAt === 'string'
          ? body.completedAt.trim()
          : status === 'done'
            ? today
            : '',
      tag: body.tag?.trim() || '内容',
      projectId: body.projectId?.trim() || '',
      notes: body.notes?.trim() || '',
      createdAt: now,
      updatedAt: now,
    };
    await mutateStore((store) => {
      store.tasks.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/tasks/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<TaskItem>;
    const updated = await mutateStore((store) => {
      const idx = store.tasks.findIndex((t) => t.id === req.params.id);
      if (idx === -1) return null;
      const prev = store.tasks[idx];
      const nextStatus =
        body.status && VALID_TASK_STATUSES.has(body.status) ? body.status : prev.status;
      let nextCompletedAt =
        typeof body.completedAt === 'string' ? body.completedAt : prev.completedAt ?? '';
      if (body.completedAt === undefined && body.status && nextStatus !== prev.status) {
        nextCompletedAt = nextStatus === 'done' ? formatLocalYmd() : '';
      }
      store.tasks[idx] = {
        ...prev,
        ...body,
        status: nextStatus,
        priority:
          body.priority && VALID_TASK_PRIORITIES.has(body.priority) ? body.priority : prev.priority,
        id: prev.id,
        completedAt: nextCompletedAt,
        updatedAt: new Date().toISOString(),
      };
      return store.tasks[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/tasks/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.tasks = store.tasks.filter((t) => t.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/tasks/batch', async (req, res, next) => {
  try {
    const body = req.body as {
      ids?: string[];
      action?: 'update' | 'delete';
      patch?: Partial<Pick<TaskItem, 'status' | 'priority' | 'tag' | 'projectId' | 'dueDate'>>;
    };
    const ids = Array.isArray(body.ids)
      ? Array.from(new Set(body.ids.map((x) => String(x || '').trim()).filter(Boolean)))
      : [];
    if (ids.length === 0) {
      res.status(400).json({ error: '请先选择至少一条任务' });
      return;
    }
    const idSet = new Set(ids);

    if (body.action === 'delete') {
      const result = await mutateStore((store) => {
        const before = store.tasks.length;
        store.tasks = store.tasks.filter((t) => !idSet.has(t.id));
        return { tasks: store.tasks, affected: before - store.tasks.length };
      });
      res.json(result);
      return;
    }

    if (body.action === 'update') {
      const patch = body.patch ?? {};
      if (patch.status !== undefined && !VALID_TASK_STATUSES.has(patch.status)) {
        res.status(400).json({ error: '无效的任务状态' });
        return;
      }
      if (patch.priority !== undefined && !VALID_TASK_PRIORITIES.has(patch.priority)) {
        res.status(400).json({ error: '无效的优先级' });
        return;
      }
      const now = new Date().toISOString();
      const today = formatLocalYmd();
      const result = await mutateStore((store) => {
        let affected = 0;
        store.tasks = store.tasks.map((prev) => {
          if (!idSet.has(prev.id)) return prev;
          const nextStatus = patch.status ?? prev.status;
          const nextPriority = patch.priority ?? prev.priority;
          const nextTag = patch.tag !== undefined ? patch.tag.trim() || prev.tag : prev.tag;
          const nextProjectId =
            patch.projectId !== undefined ? patch.projectId.trim() : prev.projectId;
          const nextDueDate = patch.dueDate !== undefined ? patch.dueDate.trim() : prev.dueDate;
          let nextCompletedAt = prev.completedAt ?? '';
          if (patch.status && patch.status !== prev.status) {
            nextCompletedAt = nextStatus === 'done' ? today : '';
          }
          const changed =
            nextStatus !== prev.status ||
            nextPriority !== prev.priority ||
            nextTag !== prev.tag ||
            nextProjectId !== prev.projectId ||
            nextDueDate !== prev.dueDate ||
            nextCompletedAt !== (prev.completedAt ?? '');
          if (!changed) return prev;
          affected += 1;
          return {
            ...prev,
            status: nextStatus,
            priority: nextPriority,
            tag: nextTag,
            projectId: nextProjectId,
            dueDate: nextDueDate,
            completedAt: nextCompletedAt,
            updatedAt: now,
          };
        });
        return { tasks: store.tasks, affected };
      });
      res.json(result);
      return;
    }

    res.status(400).json({ error: '无效的批量操作类型' });
  } catch (err) {
    next(err);
  }
});

// ---------------- Plans ----------------
app.post('/api/plans', async (req, res, next) => {
  try {
    const body = req.body as Partial<PlanItem>;
    if (!body.title?.trim()) {
      res.status(400).json({ error: '计划标题不能为空' });
      return;
    }
    const item: PlanItem = {
      id: newId('plan'),
      title: body.title.trim(),
      horizon: body.horizon || 'weekly',
      periodLabel: body.periodLabel?.trim() || '本周',
      status: body.status || 'active',
      focusArea: body.focusArea?.trim() || '核心推进',
      keyResults: Array.isArray(body.keyResults) ? body.keyResults : [],
      notes: body.notes?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    await mutateStore((store) => {
      store.plans.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/plans/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<PlanItem>;
    const updated = await mutateStore((store) => {
      const idx = store.plans.findIndex((p) => p.id === req.params.id);
      if (idx === -1) return null;
      store.plans[idx] = {
        ...store.plans[idx],
        ...body,
        id: store.plans[idx].id,
        updatedAt: new Date().toISOString(),
      };
      return store.plans[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '计划不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/plans/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.plans = store.plans.filter((p) => p.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Projects / Progress ----------------
app.post('/api/projects', async (req, res, next) => {
  try {
    const body = req.body as Partial<ProjectProgress>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: '项目名称不能为空' });
      return;
    }
    const item: ProjectProgress = {
      id: newId('proj'),
      name: body.name.trim(),
      category: body.category?.trim() || '个人项目',
      status: body.status || 'on_track',
      progressMode: body.progressMode === 'manual' ? 'manual' : 'auto',
      manualProgress: Number(body.manualProgress ?? 0),
      targetDate: body.targetDate?.trim() || '',
      summary: body.summary?.trim() || '',
      workspacePath: body.workspacePath?.trim() || '',
      milestones: Array.isArray(body.milestones) ? body.milestones : [],
      updates: Array.isArray(body.updates) ? body.updates : [],
      updatedAt: new Date().toISOString(),
    };
    await mutateStore((store) => {
      store.projects.unshift(item);
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/projects/:id', async (req, res, next) => {
  try {
    const body = req.body as Partial<ProjectProgress>;
    const updated = await mutateStore((store) => {
      const idx = store.projects.findIndex((p) => p.id === req.params.id);
      if (idx === -1) return null;
      store.projects[idx] = {
        ...store.projects[idx],
        ...body,
        id: store.projects[idx].id,
        updatedAt: new Date().toISOString(),
      };
      return store.projects[idx];
    });
    if (!updated) {
      res.status(404).json({ error: '项目不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/projects/:id', async (req, res, next) => {
  try {
    await mutateStore((store) => {
      store.projects = store.projects.filter((p) => p.id !== req.params.id);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- GitHub Multi-Account Switcher & Repo Monitor ----------------
app.get('/api/github/accounts', async (req, res, next) => {
  try {
    const store = await readStore();
    const perms = resolveScanPermissions(store.settings);
    if (!perms.github) {
      res.json({
        checkedAt: new Date().toISOString(),
        fromCache: false,
        disabledByPermission: true,
        workspaceRoot: store.settings.defaultFileRoot,
        gitStatus: {
          ghInstalled: false,
          ghVersion: '',
          ghActiveLogin: null,
          gitEffectiveLogin: null,
          credentialHelperMode: 'other',
          credentialHelpers: [],
          gitUserName: '',
          gitUserEmail: '',
          hasIdentityWarning: false,
        },
        accounts: [],
        repos: [],
        unlinkedLocalRepos: [],
      });
      return;
    }
    const force = req.query.refresh === '1';
    const snapshot = await getGithubAccountsSnapshot(store.githubAccountMeta, {
      refresh: force,
      workspaceRoot: store.settings.defaultFileRoot,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post('/api/github/switch', async (req, res, next) => {
  try {
    const { login, syncGitIdentity, gitName, gitEmail } = req.body as {
      login?: string;
      syncGitIdentity?: boolean;
      gitName?: string;
      gitEmail?: string;
    };
    if (!login?.trim()) {
      res.status(400).json({ error: '缺少目标 GitHub 账号 login' });
      return;
    }
    const suspect = detectSuspectedSecret([login, gitName, gitEmail]);
    if (suspect) {
      res.status(400).json({ error: `检测到疑似敏感密钥（${suspect}），已拦截` });
      return;
    }
    const store = await readStore();
    const result = await switchGithubAccount(login.trim(), store.githubAccountMeta, {
      syncGitIdentity,
      gitName,
      gitEmail,
      workspaceRoot: store.settings.defaultFileRoot,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/github/login-terminal', async (_req, res, next) => {
  try {
    await openGithubLoginTerminal();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/github/login-token', async (req, res, next) => {
  try {
    const { token, label, gitName, gitEmail, note } = req.body as {
      token?: string;
      label?: string;
      gitName?: string;
      gitEmail?: string;
      note?: string;
    };
    if (!token?.trim()) {
      res.status(400).json({ error: '请输入 GitHub Personal Access Token' });
      return;
    }
    const suspectMeta = detectSuspectedSecret([label, gitName, gitEmail, note]);
    if (suspectMeta) {
      res.status(400).json({ error: `备注或 Git 身份字段检测到疑似密钥（${suspectMeta}），已拦截` });
      return;
    }
    const loggedIn = await loginGithubWithToken(token);
    const key = loggedIn.login.toLowerCase();
    const hasMeta = Boolean(label?.trim() || gitName?.trim() || gitEmail?.trim() || note?.trim());
    if (hasMeta) {
      await mutateStore((store) => {
        const prev = store.githubAccountMeta[key] ?? {};
        store.githubAccountMeta[key] = {
          ...prev,
          ...(label?.trim() ? { label: label.trim() } : {}),
          ...(gitName?.trim() ? { gitName: gitName.trim() } : {}),
          ...(gitEmail?.trim() ? { gitEmail: gitEmail.trim() } : {}),
          ...(note?.trim() ? { note: note.trim() } : {}),
        };
      });
    }
    const store = await readStore();
    const snapshot = await getGithubAccountsSnapshot(store.githubAccountMeta, {
      refresh: true,
      workspaceRoot: store.settings.defaultFileRoot,
    });
    res.json({ ok: true, login: loggedIn.login, snapshot });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/github/accounts/:login/meta', async (req, res, next) => {
  try {
    const login = (req.params.login || '').trim();
    if (!isValidGithubLogin(login)) {
      res.status(400).json({ error: '无效的 GitHub 用户名' });
      return;
    }
    const { label, gitName, gitEmail, note } = req.body as {
      label?: string;
      gitName?: string;
      gitEmail?: string;
      note?: string;
    };
    const suspect = detectSuspectedSecret([label, gitName, gitEmail, note]);
    if (suspect) {
      res.status(400).json({ error: `检测到疑似敏感密钥（${suspect}），请勿在此填写密码或 Token` });
      return;
    }
    const key = login.toLowerCase();
    const meta = await mutateStore((store) => {
      const prev = store.githubAccountMeta[key] ?? {};
      store.githubAccountMeta[key] = {
        ...prev,
        ...(typeof label === 'string' ? { label: label.trim() } : {}),
        ...(typeof gitName === 'string' ? { gitName: gitName.trim() } : {}),
        ...(typeof gitEmail === 'string' ? { gitEmail: gitEmail.trim() } : {}),
        ...(typeof note === 'string' ? { note: note.trim() } : {}),
      };
      return store.githubAccountMeta[key];
    });
    invalidateGithubAccountsCache();
    res.json({ login, meta });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/github/accounts/:login', async (req, res, next) => {
  try {
    const login = (req.params.login || '').trim();
    if (!isValidGithubLogin(login)) {
      res.status(400).json({ error: '无效的 GitHub 用户名' });
      return;
    }
    await logoutGithubAccount(login);
    const store = await readStore();
    const snapshot = await getGithubAccountsSnapshot(store.githubAccountMeta, {
      refresh: true,
      workspaceRoot: store.settings.defaultFileRoot,
    });
    res.json({ ok: true, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/github/local-repo-identity', async (req, res, next) => {
  try {
    const { repoPath, gitName, gitEmail } = req.body as {
      repoPath?: string;
      gitName?: string;
      gitEmail?: string;
    };
    if (!repoPath?.trim()) {
      res.status(400).json({ error: '缺少本地仓库路径' });
      return;
    }
    if (isReadonlyProtectedRepoPath(repoPath.trim())) {
      res.status(403).json({ error: '该仓库处于只读保护名单内，禁止修改任何配置或源码' });
      return;
    }
    const suspect = detectSuspectedSecret([gitName, gitEmail]);
    if (suspect) {
      res.status(400).json({ error: `检测到疑似敏感密钥（${suspect}），已拦截` });
      return;
    }
    const updated = await applyLocalRepoGitIdentity(
      repoPath.trim(),
      gitName?.trim() || '',
      gitEmail?.trim() || ''
    );
    const store = await readStore();
    const snapshot = await getGithubAccountsSnapshot(store.githubAccountMeta, {
      refresh: true,
      workspaceRoot: store.settings.defaultFileRoot,
    });
    res.json({ ok: true, updated, snapshot });
  } catch (err) {
    next(err);
  }
});

// ---------------- M1: Personal Info & Memory ----------------
app.get('/api/personal-memory/discover-vaults', async (_req, res, next) => {
  try {
    const vaults = await discoverLocalNoteVaults();
    res.json({ vaults });
  } catch (err) {
    next(err);
  }
});

app.get('/api/personal-memory', async (_req, res, next) => {
  try {
    const store = await readStore();
    const snapshot = await scanPersonalMemories(store.settings);
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.get('/api/personal-memory/doc', async (req, res, next) => {
  try {
    const id = typeof req.query.id === 'string' ? req.query.id : '';
    if (!id) {
      res.status(400).json({ error: '缺少文档 id' });
      return;
    }
    const store = await readStore();
    const detail = await readPersonalMemoryDetail(id, store.settings);
    if (!detail) {
      res.status(404).json({ error: '未找到对应的记忆文档' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

app.post('/api/personal-memory/docs', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      title?: string;
      category?: string;
      tags?: string[];
      content?: string;
    };
    if (!body.title?.trim()) {
      res.status(400).json({ error: '文档标题不能为空' });
      return;
    }
    const created = await createVaultMemoryDoc({
      title: body.title,
      category: body.category,
      tags: body.tags,
      content: body.content ?? '',
    });
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/personal-memory/docs/:slug', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { content?: string };
    if (typeof body.content !== 'string') {
      res.status(400).json({ error: '缺少 Markdown 内容' });
      return;
    }
    const updated = await updateVaultMemoryDoc(req.params.slug, body.content);
    res.json(updated);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.delete('/api/personal-memory/docs/:slug', async (req, res, next) => {
  try {
    await deleteVaultMemoryDoc(req.params.slug);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// ---------------- Experts Knowledge Base (专家智库) ----------------
app.get('/api/experts', async (_req, res, next) => {
  try {
    const snapshot = await getExpertsSnapshot();
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.get('/api/experts/avatars/:filename', (req, res) => {
  const filePath = resolveExpertAvatarPath(req.params.filename);
  if (!filePath) {
    res.status(400).json({ error: '无效的头像文件名' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: '头像不存在' });
    }
  });
});

app.post('/api/experts/avatar-upload', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { dataUrl?: unknown; prefix?: unknown };
    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
    const prefix = typeof body.prefix === 'string' ? body.prefix : 'expert';
    const avatarUrl = await saveExpertAvatarFromDataUrl(dataUrl, prefix);
    res.status(201).json({ avatarUrl });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/experts/fetch-x-avatar', async (req, res, next) => {
  try {
    const handle =
      typeof (req.body as { handle?: unknown })?.handle === 'string'
        ? (req.body as { handle: string }).handle
        : '';
    const result = await fetchXAvatarAndCache(handle);
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/experts', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Parameters<typeof createExpert>[0];
    const created = await createExpert(body);
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/experts/:id', async (req, res, next) => {
  try {
    const updated = await updateExpert(req.params.id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: '专家不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/experts/:id', async (req, res, next) => {
  try {
    const result = await deleteExpert(req.params.id);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.get('/api/experts/articles/:id', async (req, res, next) => {
  try {
    const detail = await getExpertArticleDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: '未找到对应的专家文章' });
      return;
    }
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/articles', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Parameters<typeof createExpertArticle>[0];
    const created = await createExpertArticle(body);
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/experts/articles/:id', async (req, res, next) => {
  try {
    const updated = await updateExpertArticle(req.params.id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: '文章不存在' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/experts/articles/:id', async (req, res, next) => {
  try {
    await deleteExpertArticle(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/experts/articles/:id/annotations', async (req, res, next) => {
  try {
    const data = await getArticleAnnotations(req.params.id);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/articles/:id/annotations', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Parameters<typeof addArticleAnnotation>[1];
    const data = await addArticleAnnotation(req.params.id, body);
    res.status(201).json(data);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/experts/articles/:id/annotations/:annId', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Parameters<typeof updateArticleAnnotation>[2];
    const data = await updateArticleAnnotation(req.params.id, req.params.annId, body);
    res.json(data);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.delete('/api/experts/articles/:id/annotations/:annId', async (req, res, next) => {
  try {
    const data = await deleteArticleAnnotation(req.params.id, req.params.annId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/articles/:id/annotations/batch', async (req, res, next) => {
  try {
    const items = Array.isArray((req.body as { items?: unknown })?.items)
      ? ((req.body as { items: Parameters<typeof addArticleAnnotationsBatch>[1] }).items)
      : [];
    const data = await addArticleAnnotationsBatch(req.params.id, items);
    res.status(201).json(data);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/experts/articles/:id/ai-highlights', async (req, res, next) => {
  try {
    const model =
      (req.body as { model?: unknown })?.model === 'deepseek-reasoner'
        ? 'deepseek-reasoner'
        : 'deepseek-chat';
    const result = await generateArticleAiHighlights(req.params.id, { model });
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/experts/articles/:id/ai-summary', async (req, res, next) => {
  try {
    const model =
      (req.body as { model?: unknown })?.model === 'deepseek-reasoner'
        ? 'deepseek-reasoner'
        : 'deepseek-chat';
    const result = await generateArticleAiSummary(req.params.id, { model });
    res.json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/experts/articles/:id/summary-note', async (req, res, next) => {
  try {
    const summaryNote =
      typeof (req.body as { summaryNote?: unknown })?.summaryNote === 'string'
        ? (req.body as { summaryNote: string }).summaryNote
        : '';
    const data = await saveArticleSummaryNote(req.params.id, summaryNote);
    res.json(data);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.get('/api/experts/articles/:id/chat', async (req, res, next) => {
  try {
    const [session, status] = await Promise.all([
      getArticleChatSession(req.params.id),
      getAiIntegrationStatus(),
    ]);
    res.json({ session, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/articles/:id/chat/stream', async (req, res) => {
  const body = (req.body ?? {}) as {
    message?: string;
    quotedText?: string;
    includeRelatedArticles?: boolean;
    model?: string;
  };
  if (!body.message?.trim()) {
    res.status(400).json({ error: '请输入针对这篇文章的提问内容' });
    return;
  }

  const send = initSseResponse(res);
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const result = await streamChatWithArticle({
      articleId: req.params.id,
      message: body.message,
      quotedText: typeof body.quotedText === 'string' ? body.quotedText : undefined,
      includeRelatedArticles: Boolean(body.includeRelatedArticles),
      model: normalizeDeepSeekModel(body.model),
      signal: abortController.signal,
      onMeta: (meta) => send('meta', meta),
      onToolStep: (step) => send('tool', step),
      onReasoningDelta: (delta) => send('reasoning', { delta }),
      onContentDelta: (delta) => send('delta', { delta }),
    });
    const status = await getAiIntegrationStatus();
    send('done', { ...result, status });
  } catch (err) {
    send('error', {
      error: err instanceof Error ? err.message : '单篇流式问答出错，请重试',
    });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

app.delete('/api/experts/articles/:id/chat', async (req, res, next) => {
  try {
    const session = await clearArticleChatSession(req.params.id);
    res.json({ session });
  } catch (err) {
    next(err);
  }
});

function initSseResponse(res: express.Response): (event: string, data: unknown) => void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  return (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

app.get('/api/experts/rag/status', async (_req, res, next) => {
  try {
    const status = await getExpertRagStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/rag/rebuild', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { force?: boolean; withEmbeddings?: boolean; wait?: boolean };
    const status = await triggerExpertRagSync({
      force: Boolean(body.force),
      withEmbeddings: body.withEmbeddings !== false,
      background: !body.wait,
    });
    res.json(status);
  } catch (err) {
    next(err);
  }
});

app.get('/api/experts/:id/chat', async (req, res, next) => {
  try {
    const [session, status] = await Promise.all([
      getExpertChatSession(req.params.id),
      getAiIntegrationStatus(),
    ]);
    res.json({ session, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/:id/chat', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { message?: string; model?: string };
    if (!body.message?.trim()) {
      res.status(400).json({ error: '请输入提问内容' });
      return;
    }
    const result = await chatWithExpert({
      expertId: req.params.id,
      message: body.message,
      model: normalizeDeepSeekModel(body.model),
    });
    const status = await getAiIntegrationStatus();
    res.json({ ...result, status });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/experts/:id/chat/stream', async (req, res) => {
  const body = (req.body ?? {}) as { message?: string; model?: string };
  if (!body.message?.trim()) {
    res.status(400).json({ error: '请输入提问内容' });
    return;
  }

  const send = initSseResponse(res);
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const result = await streamChatWithExpert({
      expertId: req.params.id,
      message: body.message,
      model: normalizeDeepSeekModel(body.model),
      signal: abortController.signal,
      onMeta: (meta) => send('meta', meta),
      onToolStep: (step) => send('tool', step),
      onReasoningDelta: (delta) => send('reasoning', { delta }),
      onContentDelta: (delta) => send('delta', { delta }),
    });
    const status = await getAiIntegrationStatus();
    send('done', { ...result, status });
  } catch (err) {
    send('error', {
      error: err instanceof Error ? err.message : '流式问答出错，请重试',
    });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

app.delete('/api/experts/:id/chat', async (req, res, next) => {
  try {
    const session = await clearExpertChatSession(req.params.id);
    res.json({ session });
  } catch (err) {
    next(err);
  }
});

app.post('/api/experts/fetch-x', async (req, res, next) => {
  try {
    const url = typeof (req.body as { url?: unknown })?.url === 'string'
      ? (req.body as { url: string }).url
      : '';
    const parsed = await fetchXArticleViaFxTwitter(url);
    res.json(parsed);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// ---------------- M2: API Relay & Model Price Monitor ----------------
function relayDiscoveryOptsFromStore(store: { settings: Parameters<typeof resolveScanPermissions>[0] }) {
  const perms = resolveScanPermissions(store.settings);
  return {
    allowAutoDiscovery: perms.relays,
    allowBookmarkDiscovery: perms.relays && perms.bookmarks,
    allowApiVaultDiscovery: perms.relays && perms.apiVault,
  };
}

app.get('/api/relays', async (_req, res, next) => {
  try {
    const store = await readStore();
    const payload = await getRelayMonitorState(relayDiscoveryOptsFromStore(store));
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.post('/api/relays/discover', async (_req, res, next) => {
  try {
    const store = await readStore();
    const payload = await getRelayMonitorState(relayDiscoveryOptsFromStore(store));
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.post('/api/relays/probe-all', async (_req, res, next) => {
  try {
    const store = await readStore();
    const payload = await probeAllRelays(relayDiscoveryOptsFromStore(store));
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.post('/api/relays/:id/probe', async (req, res, next) => {
  try {
    const store = await readStore();
    const payload = await probeRelayById(req.params.id, relayDiscoveryOptsFromStore(store));
    res.json(payload);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/relays', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      name?: string;
      protocol?: RelayProtocol;
      baseUrl?: string;
      consoleUrl?: string;
      rmbPerUsdQuota?: number;
      lowBalanceThresholdRmb?: number;
      note?: string;
      apiKey?: string;
      accessToken?: string;
      userId?: string;
      manualModels?: RelayProviderConfig['manualModels'];
    };
    if (!body.name?.trim() || !body.baseUrl?.trim()) {
      res.status(400).json({ error: '站点名称和 API Base URL 不能为空' });
      return;
    }
    await createManualRelayProvider({
      name: body.name,
      protocol: body.protocol || 'newapi',
      baseUrl: body.baseUrl,
      consoleUrl: body.consoleUrl,
      rmbPerUsdQuota: body.rmbPerUsdQuota,
      lowBalanceThresholdRmb: body.lowBalanceThresholdRmb,
      note: body.note,
      apiKey: body.apiKey,
      accessToken: body.accessToken,
      userId: body.userId,
      manualModels: body.manualModels,
    });
    const payload = await getRelayMonitorState();
    res.status(201).json(payload);
  } catch (err) {
    next(err);
  }
});

app.put('/api/relays/:id', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Partial<RelayProviderConfig> & {
      apiKey?: string;
      accessToken?: string;
      clearAccessToken?: boolean;
    };
    await updateRelayProvider(req.params.id, body);
    const payload = await getRelayMonitorState();
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/relays/:id', async (req, res, next) => {
  try {
    await deleteOrHideRelayProvider(req.params.id);
    const payload = await getRelayMonitorState();
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.post('/api/relays/:id/keys', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { label?: string; apiKey?: string; makePrimary?: boolean };
    if (!body.apiKey?.trim()) {
      res.status(400).json({ error: 'API Key 不能为空' });
      return;
    }
    await addRelayKey(req.params.id, {
      label: body.label || '',
      apiKey: body.apiKey,
      makePrimary: Boolean(body.makePrimary),
    });
    const payload = await getRelayMonitorState();
    res.status(201).json(payload);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.put('/api/relays/:id/keys/:keyId/primary', async (req, res, next) => {
  try {
    await setPrimaryRelayKey(req.params.id, req.params.keyId);
    const payload = await getRelayMonitorState();
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/relays/:id/keys/:keyId', async (req, res, next) => {
  try {
    await removeRelayKey(req.params.id, req.params.keyId);
    const payload = await getRelayMonitorState();
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// ---------------- M3: Global AI Assistant ----------------
app.get('/api/ai-assistant/sessions', async (_req, res, next) => {
  try {
    const [sessions, status] = await Promise.all([
      listAssistantSessions(),
      getAiIntegrationStatus(),
    ]);
    res.json({ sessions, status });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai-assistant/chat', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      sessionId?: string;
      message?: string;
      scopes?: AiAssistantScope[];
      activeModule?: ModuleId;
      model?: string;
    };
    if (!body.message?.trim()) {
      res.status(400).json({ error: '请输入提问内容' });
      return;
    }
    const result = await runGlobalAssistantChat({
      sessionId: body.sessionId,
      message: body.message,
      scopes: Array.isArray(body.scopes) ? body.scopes : undefined,
      activeModule: body.activeModule,
      model: normalizeDeepSeekModel(body.model),
    });
    const status = await getAiIntegrationStatus();
    res.json({ ...result, status });
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post('/api/ai-assistant/chat/stream', async (req, res) => {
  const body = (req.body ?? {}) as {
    sessionId?: string;
    message?: string;
    scopes?: AiAssistantScope[];
    activeModule?: ModuleId;
    model?: string;
  };
  if (!body.message?.trim()) {
    res.status(400).json({ error: '请输入提问内容' });
    return;
  }

  const send = initSseResponse(res);
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const result = await streamGlobalAssistantChat({
      sessionId: body.sessionId,
      message: body.message,
      scopes: Array.isArray(body.scopes) ? body.scopes : undefined,
      activeModule: body.activeModule,
      model: normalizeDeepSeekModel(body.model),
      signal: abortController.signal,
      onMeta: (meta) => send('meta', meta),
      onToolStep: (step) => send('tool', step),
      onReasoningDelta: (delta) => send('reasoning', { delta }),
      onContentDelta: (delta) => send('delta', { delta }),
    });
    const status = await getAiIntegrationStatus();
    send('done', { ...result, status });
  } catch (err) {
    send('error', {
      error: err instanceof Error ? err.message : '流式参谋问答出错，请重试',
    });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

app.delete('/api/ai-assistant/sessions/:id', async (req, res, next) => {
  try {
    await deleteAssistantSession(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- External AI Access Management (Local UI Only) ----------------
app.get('/api/external-ai/config', async (_req, res, next) => {
  try {
    res.json(await getExternalAiConfigForUi(PORT));
  } catch (err) {
    next(err);
  }
});

app.put('/api/external-ai/config', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      httpEnabled?: boolean;
      mcpAllowedScopes?: ExternalAiScope[];
    };
    res.json(await updateExternalAiConfig(body));
  } catch (err) {
    next(err);
  }
});

app.post('/api/external-ai/install-mcp', async (req, res, next) => {
  try {
    const clientIds = Array.isArray(req.body?.clientIds)
      ? req.body.clientIds.map((c: unknown) => String(c).trim()).filter(Boolean)
      : [];
    if (clientIds.length === 0) {
      res.status(400).json({ error: '请至少选择一个目标 AI 客户端' });
      return;
    }
    const spec = getMcpInstallSpec();
    const store = await readStore();
    const result = await upsertMcpServerToClients(
      {
        name: 'stillwater-deck',
        transport: 'stdio',
        command: spec.command,
        args: spec.args,
        ...(spec.env ? { env: spec.env } : {}),
      },
      clientIds as import('../shared/types.js').McpClientId[],
      {
        customClients: store.settings.customMcpClients,
      }
    );
    const writtenSet = new Set<string>(result.writtenClients);
    const failedClients = (clientIds as import('../shared/types.js').McpClientId[])
      .filter((id) => !writtenSet.has(id))
      .map((id) => ({ id, error: '未能写入该客户端配置文件' }));
    res.json({
      writtenClients: result.writtenClients,
      failedClients,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/external-ai/tokens', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { name?: string; scopes?: ExternalAiScope[] };
    const created = await createExternalAiToken({
      name: body.name || '',
      scopes: Array.isArray(body.scopes) ? body.scopes : [],
    });
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof ExternalAiAccessError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  }
});

app.put('/api/external-ai/tokens/:id', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      name?: string;
      scopes?: ExternalAiScope[];
      enabled?: boolean;
    };
    const updated = await updateExternalAiToken(req.params.id, body);
    res.json(updated);
  } catch (err) {
    if (err instanceof ExternalAiAccessError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  }
});

app.delete('/api/external-ai/tokens/:id', async (req, res, next) => {
  try {
    await deleteExternalAiToken(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- External AI Read-Only HTTP Gateway (/api/v1/ai/*) ----------------
const externalAiRouter = express.Router();

// Hard structural read-only guard: reject any mutating HTTP method
externalAiRouter.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.status(405).json({ error: '止水台外部 AI 接口严格只读，仅允许 GET 请求', readOnly: true });
    return;
  }
  next();
});

// Public OpenAPI schema on loopback (zero user data)
externalAiRouter.get('/openapi.json', (_req, res) => {
  res.json(buildExternalAiOpenApiSpec(PORT));
});

// Authenticated read-only helper
async function withExternalAiAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
  handler: (auth: {
    token: { id: string; name: string; prefix: string; scopes: ExternalAiScope[] };
    allowedScopes: Set<ExternalAiScope>;
  }) => Promise<unknown>
) {
  try {
    const auth = await authenticateExternalAiBearer(req.headers.authorization);
    const data = await handler(auth);
    res.json(data);
  } catch (err) {
    if (err instanceof ExternalAiAccessError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        ...(err.requiredScope ? { requiredScope: err.requiredScope } : {}),
      });
      return;
    }
    next(err);
  }
}

externalAiRouter.get('/me', (req, res, next) => {
  void withExternalAiAuth(req, res, next, async ({ token }) => ({
    readOnly: true,
    tokenName: token.name,
    tokenPrefix: token.prefix,
    grantedScopes: token.scopes,
    openApiUrl: `http://127.0.0.1:${PORT}/api/v1/ai/openapi.json`,
  }));
});

externalAiRouter.get('/overview', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterOverview(allowedScopes)
  );
});

externalAiRouter.get('/search', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const scopesRaw =
      typeof req.query.scopes === 'string' && req.query.scopes.trim()
        ? sanitizeScopes(req.query.scopes.split(',').map((s) => s.trim()))
        : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
    return searchStillwaterReadOnly(allowedScopes, { query: q, scopes: scopesRaw, limit });
  });
});

externalAiRouter.get('/tasks', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterTasks(allowedScopes, {
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
      tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    })
  );
});

externalAiRouter.get('/projects', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterProjects(allowedScopes, {
      includePlans: req.query.includePlans !== '0',
      includeWorkflows: req.query.includeWorkflows !== '0',
    })
  );
});

externalAiRouter.get('/memories', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterMemoriesList(allowedScopes, {
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
    })
  );
});

externalAiRouter.get('/memories/:idOrSlug', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterMemoryDoc(allowedScopes, req.params.idOrSlug)
  );
});

externalAiRouter.get('/digests', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterDigestsList(allowedScopes, {
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    })
  );
});

externalAiRouter.get('/digests/:idOrDate', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterDigestDoc(allowedScopes, req.params.idOrDate)
  );
});

externalAiRouter.get('/relays', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterRelays(allowedScopes, {
      modelQuery: typeof req.query.model === 'string' ? req.query.model : undefined,
      pricingType: typeof req.query.pricingType === 'string' ? req.query.pricingType : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    })
  );
});

externalAiRouter.get('/ai-projects', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterAiProjects(allowedScopes, {
      stage: typeof req.query.stage === 'string' ? req.query.stage : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    })
  );
});

externalAiRouter.get('/bookmarks', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterBookmarks(allowedScopes, {
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    })
  );
});

externalAiRouter.get('/skills-ops', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterSkillsAndOps(allowedScopes, {
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
    })
  );
});

externalAiRouter.get('/social', (req, res, next) => {
  void withExternalAiAuth(req, res, next, ({ allowedScopes }) =>
    readStillwaterSocial(allowedScopes, {
      project: typeof req.query.project === 'string' ? req.query.project : undefined,
      platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    })
  );
});

app.use('/api/v1/ai', externalAiRouter);

// ---------------- Local Usage Telemetry ----------------
app.post('/api/telemetry/events', async (req, res, next) => {
  try {
    let payload: unknown = req.body;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = {};
      }
    }
    const events =
      payload && typeof payload === 'object' && Array.isArray((payload as { events?: unknown }).events)
        ? (payload as { events: Parameters<typeof recordTelemetryEvents>[0] }).events
        : [];
    const result = await recordTelemetryEvents(events);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/telemetry/stats', async (req, res, next) => {
  try {
    const rawRange = typeof req.query.range === 'string' ? req.query.range : '7d';
    const range =
      rawRange === 'today' || rawRange === '7d' || rawRange === '30d' || rawRange === 'all'
        ? rawRange
        : '7d';
    const report = await getTelemetryReport(range);
    res.json(report);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/telemetry/config', async (req, res, next) => {
  try {
    const enabled = Boolean((req.body as { enabled?: unknown })?.enabled);
    const result = await setTelemetryEnabled(enabled);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/telemetry/reset', async (_req, res, next) => {
  try {
    await resetTelemetryStore();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------- Personal Accounting (个人记账) ----------------
app.get('/api/accounting', async (_req, res, next) => {
  try {
    const snapshot = await getAccountingSnapshot();
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/accounting/import',
  express.json({ limit: '20mb' }),
  async (req, res, next) => {
    try {
      const body = req.body as {
        fileName?: string;
        contentBase64?: string;
        source?: string;
        password?: string;
      };
      if (!body.fileName?.trim() || !body.contentBase64?.trim()) {
        res.status(400).json({ error: '请先选择要导入的账单文件' });
        return;
      }
      const result = await importUploadedStatementBase64({
        fileName: body.fileName.trim(),
        contentBase64: body.contentBase64,
        source: body.source || 'auto',
        password: body.password || '',
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/accounting/discover-downloads', async (_req, res, next) => {
  try {
    const files = await discoverDownloadBills();
    res.json({ files });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounting/import-local-file', async (req, res, next) => {
  try {
    const filePath = typeof req.body?.filePath === 'string' ? req.body.filePath : '';
    if (!filePath.trim()) {
      res.status(400).json({ error: '缺少账单文件路径' });
      return;
    }
    const result = await importStatementFromLocalPath(filePath);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

app.post(
  '/api/accounting/ocr-receipt',
  express.json({ limit: '15mb' }),
  async (req, res, next) => {
    try {
      const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : undefined;
      if (!imageBase64.trim()) {
        res.status(400).json({ error: '请上传或粘贴消费截图' });
        return;
      }
      const result = await ocrReceiptImageBase64({ imageBase64, fileName });
      res.json(result);
    } catch (err) {
      if (err instanceof Error) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  }
);

app.post('/api/accounting/transactions', async (req, res, next) => {
  try {
    const body = req.body as {
      date?: string;
      time?: string;
      role?: 'expense' | 'income' | 'transfer';
      amount?: number;
      category?: string;
      counterparty?: string;
      item?: string;
      paymentMethod?: string;
      note?: string;
    };
    const transaction = await addManualTransaction({
      date: body.date || new Date().toISOString().slice(0, 10),
      time: body.time,
      role: body.role || 'expense',
      amount: Number(body.amount || 0),
      category: body.category || '其他支出',
      counterparty: body.counterparty || '手动记录',
      item: body.item,
      paymentMethod: body.paymentMethod,
      note: body.note,
    });
    const snapshot = await getAccountingSnapshot();
    res.status(201).json({ transaction, snapshot });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/accounting/transactions/:id', async (req, res, next) => {
  try {
    const body = req.body as {
      role?: 'expense' | 'income' | 'refund' | 'transfer' | 'duplicate_channel' | 'ignored';
      category?: string;
      note?: string;
    };
    const transaction = await updateTransactionOverride(req.params.id, body);
    if (!transaction) {
      res.status(404).json({ error: '未找到该笔流水记录' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ transaction, snapshot });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/accounting/transactions/:id', async (req, res, next) => {
  try {
    const ok = await deleteAccountingTransaction(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '未找到该笔流水记录' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ ok: true, snapshot });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/accounting/budget', async (req, res, next) => {
  try {
    const body = req.body as { monthlyBudget?: number };
    const monthlyBudget = await updateAccountingBudget(Number(body.monthlyBudget ?? 0));
    const snapshot = await getAccountingSnapshot();
    res.json({ monthlyBudget, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounting/liabilities', async (req, res, next) => {
  try {
    const body = req.body as {
      id?: string;
      name?: string;
      institution?: string;
      accountTail?: string;
      kind?: 'installment_loan' | 'credit_card' | 'credit_line' | 'other';
      principal?: number;
      remainingPrincipal?: number;
      creditLimit?: number;
      aprPct?: number;
      totalPeriods?: number;
      paidPeriods?: number;
      monthlyPayment?: number;
      totalInterest?: number;
      remainingInterest?: number;
      statementDay?: number;
      dueDay?: number;
      startDate?: string;
      nextDueDate?: string;
      status?: 'active' | 'paid_off';
      note?: string;
    };
    if (!body.name?.trim() || !body.institution?.trim()) {
      res.status(400).json({ error: '请填写负债名称和所属机构' });
      return;
    }
    const liability = await upsertAccountingLiability({
      id: body.id,
      name: body.name,
      institution: body.institution,
      accountTail: body.accountTail,
      kind: body.kind || 'installment_loan',
      principal: Number(body.principal ?? body.remainingPrincipal ?? 0),
      remainingPrincipal: Number(body.remainingPrincipal ?? body.principal ?? 0),
      creditLimit: body.creditLimit != null ? Number(body.creditLimit) : undefined,
      aprPct: body.aprPct != null ? Number(body.aprPct) : undefined,
      totalPeriods: body.totalPeriods != null ? Number(body.totalPeriods) : undefined,
      paidPeriods: body.paidPeriods != null ? Number(body.paidPeriods) : undefined,
      monthlyPayment: body.monthlyPayment != null ? Number(body.monthlyPayment) : undefined,
      totalInterest: body.totalInterest != null ? Number(body.totalInterest) : undefined,
      remainingInterest: body.remainingInterest != null ? Number(body.remainingInterest) : undefined,
      statementDay: body.statementDay != null ? Number(body.statementDay) : undefined,
      dueDay: body.dueDay != null ? Number(body.dueDay) : undefined,
      startDate: body.startDate,
      nextDueDate: body.nextDueDate,
      status: body.status,
      note: body.note,
    });
    const snapshot = await getAccountingSnapshot();
    res.status(201).json({ liability, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounting/liabilities/:id/pay', async (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      paidDate?: string;
      recordInterestExpense?: boolean;
    };
    const result = await recordLiabilityPayment(req.params.id, body);
    const snapshot = await getAccountingSnapshot();
    res.json({ ...result, snapshot });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/accounting/liabilities/:id', async (req, res, next) => {
  try {
    const ok = await deleteAccountingLiability(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '未找到该负债账户' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ ok: true, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounting/ai-advice', async (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      scopeMonth?: string;
      focusPrompt?: string;
      model?: 'deepseek-chat' | 'deepseek-reasoner';
    };
    const result = await generateAccountingAiAdvice({
      scopeMonth: body.scopeMonth,
      focusPrompt: body.focusPrompt,
      model: body.model,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/accounting/ai-advice/:id', async (req, res, next) => {
  try {
    const ok = await deleteAccountingAiAdvice(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '未找到该诊断报告' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ ok: true, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounting/assets', async (req, res, next) => {
  try {
    const body = req.body as {
      id?: string;
      name?: string;
      platform?: string;
      kind?: 'fund' | 'cash_wealth' | 'stock' | 'deposit' | 'other';
      balance?: number;
      ytdProfit?: number;
      ytdReturnPct?: number;
      dailyChange?: number;
      riskLevel?: 'low' | 'medium' | 'high';
      note?: string;
      asOfDate?: string;
    };
    if (!body.name?.trim() || !body.platform?.trim()) {
      res.status(400).json({ error: '请填写资产名称和所属平台' });
      return;
    }
    const asset = await upsertAccountingAsset({
      id: body.id,
      name: body.name,
      platform: body.platform,
      kind: body.kind || 'fund',
      balance: Number(body.balance ?? 0),
      ytdProfit: body.ytdProfit != null ? Number(body.ytdProfit) : undefined,
      ytdReturnPct: body.ytdReturnPct != null ? Number(body.ytdReturnPct) : undefined,
      dailyChange: body.dailyChange != null ? Number(body.dailyChange) : undefined,
      riskLevel: body.riskLevel,
      note: body.note,
      asOfDate: body.asOfDate,
    });
    const snapshot = await getAccountingSnapshot();
    res.status(201).json({ asset, snapshot });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/accounting/assets/:id/value', async (req, res, next) => {
  try {
    const body = req.body as {
      balance?: number;
      ytdProfit?: number;
      ytdReturnPct?: number;
      dailyChange?: number;
      asOfDate?: string;
    };
    const asset = await quickUpdateAssetValue(req.params.id, {
      balance: Number(body.balance ?? 0),
      ytdProfit: body.ytdProfit != null ? Number(body.ytdProfit) : undefined,
      ytdReturnPct: body.ytdReturnPct != null ? Number(body.ytdReturnPct) : undefined,
      dailyChange: body.dailyChange != null ? Number(body.dailyChange) : undefined,
      asOfDate: body.asOfDate,
    });
    if (!asset) {
      res.status(404).json({ error: '未找到该理财资产账户' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ asset, snapshot });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/accounting/assets/:id', async (req, res, next) => {
  try {
    const ok = await deleteAccountingAsset(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '未找到该理财资产账户' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ ok: true, snapshot });
  } catch (err) {
    next(err);
  }
});

app.get('/api/accounting/contracts/pdf/:fileName', (req, res) => {
  const pdfPath = resolveContractPdfPath(req.params.fileName);
  if (!pdfPath) {
    res.status(404).json({ error: '未找到对应的合同 PDF 文件' });
    return;
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline');
  res.sendFile(pdfPath);
});

app.post('/api/accounting/contracts', async (req, res, next) => {
  try {
    const body = req.body as Parameters<typeof upsertIncomeContract>[0];
    if (!body?.title?.trim() || !body?.counterparty?.trim()) {
      res.status(400).json({ error: '请填写合同名称和签约方' });
      return;
    }
    const contract = await upsertIncomeContract(body);
    const snapshot = await getAccountingSnapshot();
    res.status(201).json({ contract, snapshot });
  } catch (err) {
    next(err);
  }
});

app.post('/api/accounting/contracts/:id/receive/:period', async (req, res, next) => {
  try {
    const period = Number(req.params.period);
    if (!Number.isFinite(period) || period <= 0) {
      res.status(400).json({ error: '无效的收款期次' });
      return;
    }
    const body = (req.body || {}) as { receivedDate?: string; recordIncomeTx?: boolean };
    const result = await markContractInstallmentReceived(req.params.id, period, body);
    const snapshot = await getAccountingSnapshot();
    res.json({ ...result, snapshot });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/accounting/contracts/:id', async (req, res, next) => {
  try {
    const ok = await deleteIncomeContract(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '未找到该收入合同' });
      return;
    }
    const snapshot = await getAccountingSnapshot();
    res.json({ ok: true, snapshot });
  } catch (err) {
    next(err);
  }
});

// ---------------- Weather ----------------
app.get('/api/weather', async (req, res, next) => {
  try {
    const store = await readStore();
    const cityId = typeof req.query.cityId === 'string' ? req.query.cityId : store.settings.activeCityId;
    const force = req.query.refresh === '1';
    const city =
      store.settings.savedCities.find((c) => c.id === cityId) ?? store.settings.savedCities[0];
    const payload = await getWeatherForCity(city, force);
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

app.get('/api/weather/search', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const results = await searchWeatherCities(q);
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

// Video Favorites (Douyin Official CLI)
app.get('/api/video-favorites', async (_req, res, next) => {
  try {
    const snapshot = await getVideoFavoritesSnapshot();
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

app.get('/api/video-favorites/sync-status', async (_req, res, next) => {
  try {
    const status = await getVideoFavoritesSyncStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

app.post('/api/video-favorites/douyin/auth/begin', async (_req, res, next) => {
  try {
    const result = await beginDouyinQrLogin();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/video-favorites/douyin/auth/complete', async (_req, res, next) => {
  try {
    const result = await completeDouyinQrLogin();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/video-favorites/douyin/sync', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { mode?: 'latest' | 'backfill'; maxPages?: number };
    const sync = await startDouyinFavoritesSync({
      mode: body.mode === 'backfill' ? 'backfill' : 'latest',
      maxPages: typeof body.maxPages === 'number' ? body.maxPages : undefined,
    });
    res.json({ sync });
  } catch (err) {
    next(err);
  }
});

app.post('/api/video-favorites/douyin/sync/cancel', (_req, res) => {
  res.json(cancelDouyinFavoritesSync());
});

app.patch('/api/video-favorites/:id', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      category?: string;
      tags?: string[];
      note?: string;
      pinned?: boolean;
    };
    const item = await updateVideoFavoriteItem(req.params.id, {
      category: body.category,
      tags: body.tags,
      note: body.note,
      pinned: body.pinned,
    });
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/video-favorites/:id', async (req, res, next) => {
  try {
    const out = await deleteVideoFavoriteItem(req.params.id);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

// Serve static build in production or standalone desktop mode
if (process.env['NODE_ENV'] === 'production' || Boolean(process.env['STILLWATER_DIST_DIR'])) {
  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), {
      immutable: true,
      maxAge: '7d',
    })
  );
  app.use('/assets', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).type('text/plain').send('Asset not found');
  });
  if (process.env.STILLWATER_EDITION === 'local' || !process.env['STILLWATER_DIST_DIR']) {
    const localExpertSlidesDir = path.join(resolveProjectRoot(), 'public', 'expert-slides');
    if (fsSync.existsSync(localExpertSlidesDir)) {
      app.use('/expert-slides', express.static(localExpertSlidesDir));
    }
  }
  app.use(
    express.static(DIST_DIR, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );
  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'API 接口不存在' });
      return;
    }
    if (isStaticAssetRequestPath(req.path)) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).type('text/plain').send('Asset not found');
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : '服务器内部错误';
  res.status(500).json({ error: message });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`[Command Deck API] Listening on http://${HOST}:${PORT}`);
  scheduleBackgroundRagWarmup();
  startWeeklySummaryScheduler(async () => {
    const [store, dig] = await Promise.all([readStore(), scanDailyDigests().catch(() => null)]);
    return {
      activeTasks: store.tasks.filter((t) => t.status === 'in_progress' || t.status === 'todo'),
      projects: store.projects,
      recentDigests: dig?.issues ?? [],
      reportsDir: store.settings.weeklyReportsDir,
      agentSources: store.settings.agentSources,
    };
  });
  startDailyDigestScheduler(async () => {
    const store = await readStore();
    return {
      tasks: store.tasks,
      agentSources: store.settings.agentSources,
    };
  });
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
