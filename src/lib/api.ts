import type {
  AccountRecord,
  AccountingAiAdviceReport,
  AccountingAsset,
  AccountingAssetKind,
  AccountingImportBatch,
  AccountingIncomeContract,
  AccountingLiability,
  AccountingLiabilityKind,
  AccountingRole,
  AccountingSnapshot,
  AccountingTransaction,
  AgentSourceConfig,
  AgentSourceProbeResult,
  AiAssistantCitation,
  AiAssistantMessage,
  AiAssistantScope,
  AiAssistantSession,
  AiIntegrationStatus,
  AiOrganizeDomain,
  AiOrganizeEstimate,
  AiOrganizePreviewResult,
  AiOrganizeProposalItem,
  AiOrganizeScope,
  AiProjectSummary,
  AiProjectsSnapshot,
  AiProviderPublicConfig,
  AiProviderSavePayload,
  AiProviderTestResult,
  ApiVaultSnapshot,
  AppMeta,
  BillOcrParseResult,
  BookmarkMeta,
  CustomBookmark,
  DailyDigestAiBrief,
  DailyDigestConfig,
  DailyDigestFeedTestResult,
  DailyDigestIssueDetail,
  DailyDigestSnapshot,
  DailyExecutiveBrief,
  DashboardSettings,
  DouyinCliAuthStatus,
  DouyinQrBeginResult,
  DeepSeekModelId,
  DirectoryListing,
  DiscoverEnvironmentResult,
  DiscoveredDownloadBill,
  DiscoveredNoteVault,
  DiscoveredSshHost,
  ExpertAiHighlightsResponse,
  ExpertAiSummaryResponse,
  ExpertAgenticStep,
  ExpertArticleAnnotations,
  ExpertArticleChatContextMode,
  ExpertArticleChatMessage,
  ExpertArticleChatSession,
  ExpertArticleDetail,
  ExpertChatCitation,
  ExpertChatMessage,
  ExpertChatSession,
  ExpertHighlightColor,
  ExpertProfile,
  ExpertRagIndexStatus,
  ExpertRetrievalMeta,
  ExpertsSnapshot,
  ExternalAiConfigResponse,
  ExternalAiCreatedTokenResponse,
  ExternalAiScope,
  ExternalAiTokenSummary,
  GithubAccountMeta,
  GithubAccountsSnapshot,
  LocalCliAgentInfo,
  LocalServicesSnapshot,
  McpCategory,
  McpClientId,
  McpHubSnapshot,
  McpServerMeta,
  McpServerWriteSpec,
  MemoItem,
  MethodWorkflowItem,
  ModuleId,
  PersonalMemoryDocDetail,
  PersonalMemorySnapshot,
  PinnedPath,
  PlanItem,
  ProjectProgress,
  RelayMonitorPayload,
  RelayProtocol,
  RelayProviderConfig,
  ScannedApp,
  ScannedBookmark,
  ScannedSkill,
  ServerConfig,
  ServerMetrics,
  SkillMeta,
  SocialAccount,
  SocialLoginApp,
  SocialOpsSnapshot,
  SocialPlan,
  SocialScheduleItem,
  SocialVaultSecret,
  SocialVaultSecretResponse,
  SocialVaultStatus,
  StopLocalServiceResult,
  StopLocalServiceTarget,
  StoreData,
  SystemPickPathMode,
  SystemPickPathResult,
  TaskItem,
  UsageStatsRange,
  UsageStatsReport,
  VaultApp,
  VaultCapabilities,
  VideoFavoriteItem,
  VideoFavoritesSnapshot,
  VideoFavoritesSyncState,
  WeatherCity,
  WeatherPayload,
  WebsiteConfig,
  WebsiteIntegrationsStatus,
  WebsiteSnapshot,
  WeeklySummaryIssueDetail,
  WeeklySummaryRunRecord,
  WeeklySummaryScheduleConfig,
  WeeklySummarySnapshot,
  WorkspaceDiagnosticsResponse,
} from '../../shared/types';

export interface BootstrapResponse {
  store: StoreData;
  apps: ScannedApp[];
  skills: ScannedSkill[];
  skillCount?: number;
  starredSkillCount?: number;
  bookmarks: ScannedBookmark[];
  bookmarksSourceFound: boolean;
  bookmarksSourceLabel?: string;
  bookmarksSourcePath?: string;
  vaultCapabilities: VaultCapabilities;
  editionBadge?: string;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

async function consumeSseStream(
  url: string,
  body: Record<string, unknown>,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = `请求失败 (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (text) msg = text.slice(0, 180);
    }
    throw new Error(msg);
  }

  if (!res.body) {
    throw new Error('服务端未返回流式响应');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent = 'message';
  let dataLines: string[] = [];

  const flushEvent = () => {
    if (dataLines.length === 0) return;
    const raw = dataLines.join('\n');
    dataLines = [];
    const ev = currentEvent;
    currentEvent = 'message';
    try {
      onEvent(ev, JSON.parse(raw));
    } catch {
      onEvent(ev, raw);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nlIndex = buffer.indexOf('\n');
      while (nlIndex !== -1) {
        const line = buffer.slice(0, nlIndex).replace(/\r$/, '');
        buffer = buffer.slice(nlIndex + 1);
        nlIndex = buffer.indexOf('\n');

        if (line === '') {
          flushEvent();
          continue;
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim() || 'message';
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }
    flushEvent();
  } finally {
    reader.releaseLock();
  }
}

export const api = {
  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),

  updateSettings: (patch: Partial<DashboardSettings>) =>
    request<DashboardSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Bookmarks
  scanBookmarks: (refresh = false) =>
    request<{
      bookmarks: ScannedBookmark[];
      sourcePath: string;
      sourceFound: boolean;
      sourceLabel?: string;
    }>(`/api/system/bookmarks${refresh ? '?refresh=1' : ''}`),
  updateBookmarkMeta: (payload: { bookmarkId: string } & Partial<BookmarkMeta>) =>
    request<{ bookmarkId: string; meta: BookmarkMeta }>('/api/system/bookmarks/meta', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addCustomBookmark: (item: Omit<CustomBookmark, 'id' | 'createdAt'>) =>
    request<CustomBookmark>('/api/bookmarks', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  deleteCustomBookmark: (id: string) =>
    request<{ ok: boolean }>(`/api/bookmarks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  renameBookmarkCategory: (payload: {
    level: 'top' | 'sub';
    oldTop: string;
    oldSub?: string;
    newTop: string;
    newSub?: string;
  }) =>
    request<{ updatedCount: number; bookmarks: ScannedBookmark[]; sourceFound: boolean }>(
      '/api/bookmarks/categories/rename',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // AI Project Radar & DeepSeek AI
  getAiStatus: () => request<AiIntegrationStatus>('/api/ai/status'),
  getAiProjects: (refresh = false) =>
    request<AiProjectsSnapshot>(`/api/ai-projects${refresh ? '?refresh=1' : ''}`),
  getAiProjectSummaries: () =>
    request<{ summaries: Record<string, AiProjectSummary>; status: AiIntegrationStatus }>(
      '/api/ai-projects/summaries'
    ),
  summarizeAiProject: (projectPath: string, model: DeepSeekModelId = 'deepseek-chat') =>
    request<{ summary: AiProjectSummary; status: AiIntegrationStatus }>(
      '/api/ai-projects/summarize',
      {
        method: 'POST',
        body: JSON.stringify({ projectPath, model }),
      }
    ),

  // Workspace Settings & Portable Configuration
  getWorkspaceDiagnostics: () =>
    request<WorkspaceDiagnosticsResponse>('/api/settings/workspace-diagnostics'),
  getAiProvider: () => request<AiProviderPublicConfig>('/api/settings/ai-provider'),
  saveAiProvider: (payload: AiProviderSavePayload) =>
    request<AiProviderPublicConfig>('/api/settings/ai-provider', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testAiProvider: (override?: Partial<AiProviderSavePayload>) =>
    request<AiProviderTestResult>('/api/settings/ai-provider/test', {
      method: 'POST',
      body: JSON.stringify(override ?? {}),
    }),
  probeAgentSource: (payload: Partial<AgentSourceConfig>) =>
    request<AgentSourceProbeResult>('/api/settings/agent-sources/probe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Daily Digest
  getDailyDigest: () => request<DailyDigestSnapshot>('/api/daily-digest'),
  getDailyDigestConfig: () =>
    request<{ config: DailyDigestConfig; localCliAgents: LocalCliAgentInfo[] }>(
      '/api/daily-digest/config'
    ),
  saveDailyDigestConfig: (patch: Partial<DailyDigestConfig>) =>
    request<{ config: DailyDigestConfig; localCliAgents: LocalCliAgentInfo[] }>(
      '/api/daily-digest/config',
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    ),
  testDailyDigestFeed: (url: string, type: 'rss' | 'webpage' = 'rss') =>
    request<DailyDigestFeedTestResult>('/api/daily-digest/test-feed', {
      method: 'POST',
      body: JSON.stringify({ url, type }),
    }),
  generateDailyDigest: (options?: { targetDate?: string }) =>
    request<{
      result: {
        date: string;
        filePath: string;
        engine: 'llm_api' | 'local_cli_agent';
        feedStats: { total: number; succeeded: number; articles: number };
      };
      snapshot: DailyDigestSnapshot;
    }>('/api/daily-digest/generate', {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }),
  getDailyDigestDetail: (id: string) =>
    request<DailyDigestIssueDetail>(`/api/daily-digest/${encodeURIComponent(id)}`),
  generateDailyDigestAiBrief: (id: string, model: DeepSeekModelId = 'deepseek-chat') =>
    request<{ brief: DailyDigestAiBrief; status: AiIntegrationStatus }>(
      `/api/daily-digest/${encodeURIComponent(id)}/ai-brief`,
      {
        method: 'POST',
        body: JSON.stringify({ model }),
      }
    ),

  // Weekly Summary
  getWeeklySummary: () => request<WeeklySummarySnapshot>('/api/weekly-summary'),
  getWeeklySummaryDetail: (id: string) =>
    request<WeeklySummaryIssueDetail>(`/api/weekly-summary/${encodeURIComponent(id)}`),
  updateWeeklySummarySchedule: (patch: Partial<WeeklySummaryScheduleConfig>) =>
    request<WeeklySummarySnapshot>('/api/weekly-summary/schedule', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  dismissWeeklySummaryMissed: (slotKey?: string) =>
    request<WeeklySummarySnapshot>('/api/weekly-summary/dismiss-missed', {
      method: 'POST',
      body: JSON.stringify({ slotKey }),
    }),
  generateWeeklySummary: (options?: {
    model?: DeepSeekModelId;
    slotKey?: string;
    targetDate?: string;
  }) =>
    request<{ started: boolean; run: WeeklySummaryRunRecord; snapshot: WeeklySummarySnapshot }>(
      '/api/weekly-summary/generate',
      {
        method: 'POST',
        body: JSON.stringify(options ?? {}),
      }
    ),
  cancelWeeklySummary: () =>
    request<{ ok: boolean; snapshot: WeeklySummarySnapshot }>('/api/weekly-summary/cancel', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Overview Daily AI Executive Brief
  getExecutiveBrief: () =>
    request<{ brief: DailyExecutiveBrief | null; status: AiIntegrationStatus }>(
      '/api/ai/daily-brief'
    ),
  generateExecutiveBrief: (model: DeepSeekModelId = 'deepseek-chat') =>
    request<{ brief: DailyExecutiveBrief; status: AiIntegrationStatus }>('/api/ai/daily-brief', {
      method: 'POST',
      body: JSON.stringify({ model }),
    }),

  // Local Dev Services
  getLocalServices: (refresh = false) =>
    request<LocalServicesSnapshot>(`/api/local-services${refresh ? '?refresh=1' : ''}`),
  stopLocalServices: (targets: StopLocalServiceTarget[]) =>
    request<{ results: StopLocalServiceResult[] }>('/api/local-services/stop', {
      method: 'POST',
      body: JSON.stringify({ targets }),
    }),
  stopLocalDockerContainer: (containerId: string) =>
    request<{ ok: boolean; message: string }>('/api/local-services/docker/stop', {
      method: 'POST',
      body: JSON.stringify({ containerId }),
    }),

  // Servers
  getServersMetrics: (refresh = false) =>
    request<{ metrics: Record<string, ServerMetrics> }>(
      `/api/servers/metrics${refresh ? '?refresh=1' : ''}`
    ),
  getSingleServerMetrics: (id: string, refresh = true) =>
    request<ServerMetrics>(
      `/api/servers/${encodeURIComponent(id)}/metrics${refresh ? '?refresh=1' : ''}`
    ),
  openServerTerminal: (id: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}/terminal`, {
      method: 'POST',
    }),
  createServer: (item: Omit<ServerConfig, 'id'>) =>
    request<ServerConfig>('/api/servers', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateServer: (id: string, patch: Partial<ServerConfig>) =>
    request<ServerConfig>(`/api/servers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteServer: (id: string) =>
    request<{ ok: boolean }>(`/api/servers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Websites
  getWebsiteSnapshots: () =>
    request<{
      snapshots: Record<string, WebsiteSnapshot>;
      integrations: WebsiteIntegrationsStatus;
    }>('/api/websites/snapshots'),
  probeAllWebsites: () =>
    request<{
      snapshots: Record<string, WebsiteSnapshot>;
      integrations: WebsiteIntegrationsStatus;
    }>('/api/websites/probe-all', { method: 'POST' }),
  probeWebsite: (id: string) =>
    request<WebsiteSnapshot>(`/api/websites/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
    }),
  syncWebsiteClarity: (id: string, numOfDays = 3) =>
    request<{
      snapshot: WebsiteSnapshot;
      integrations: WebsiteIntegrationsStatus;
    }>(`/api/websites/${encodeURIComponent(id)}/sync-clarity`, {
      method: 'POST',
      body: JSON.stringify({ numOfDays }),
    }),
  syncWebsiteBing: (id: string) =>
    request<{
      snapshot: WebsiteSnapshot;
      integrations: WebsiteIntegrationsStatus;
    }>(`/api/websites/${encodeURIComponent(id)}/sync-bing`, {
      method: 'POST',
    }),
  syncWebsiteGsc: (id: string, numOfDays = 28) =>
    request<{
      snapshot: WebsiteSnapshot;
      integrations: WebsiteIntegrationsStatus;
    }>(`/api/websites/${encodeURIComponent(id)}/sync-gsc`, {
      method: 'POST',
      body: JSON.stringify({ numOfDays }),
    }),
  createWebsite: (item: Omit<WebsiteConfig, 'id'>) =>
    request<WebsiteConfig>('/api/websites', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateWebsite: (id: string, patch: Partial<WebsiteConfig>) =>
    request<WebsiteConfig>(`/api/websites/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteWebsite: (id: string) =>
    request<{ ok: boolean }>(`/api/websites/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Apps
  scanApps: (refresh = false) =>
    request<{ apps: ScannedApp[] }>(`/api/system/apps${refresh ? '?refresh=1' : ''}`),
  updateAppMeta: (payload: { appPath: string } & Partial<AppMeta>) =>
    request<{ appPath: string; meta: AppMeta }>('/api/system/apps/meta', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  launchApp: (appPath: string) =>
    request<{ ok: boolean; launchedAt: string }>('/api/system/apps/launch', {
      method: 'POST',
      body: JSON.stringify({ appPath }),
    }),

  // Files
  listDirectory: (targetPath?: string) => {
    const query = targetPath ? `?path=${encodeURIComponent(targetPath)}` : '';
    return request<DirectoryListing>(`/api/system/files${query}`);
  },
  openPath: (targetPath: string, reveal = false) =>
    request<{ ok: boolean }>('/api/system/open-path', {
      method: 'POST',
      body: JSON.stringify({ targetPath, reveal }),
    }),
  openUrl: (
    url: string,
    options?: { browserApp?: SocialLoginApp; browserProfile?: string }
  ) =>
    request<{ ok: boolean; launchedWith?: string }>('/api/system/open-url', {
      method: 'POST',
      body: JSON.stringify({
        url,
        browserApp: options?.browserApp,
        browserProfile: options?.browserProfile,
      }),
    }),
  addPinnedPath: (item: Omit<PinnedPath, 'id'>) =>
    request<PinnedPath>('/api/pinned-paths', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  deletePinnedPath: (id: string) =>
    request<{ ok: boolean }>(`/api/pinned-paths/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Skills
  scanSkills: (refresh = false) =>
    request<{ skills: ScannedSkill[] }>(`/api/system/skills${refresh ? '?refresh=1' : ''}`),
  readSkillContent: (id: string) =>
    request<{ skillId: string; content: string; path: string }>(
      `/api/system/skills/content?id=${encodeURIComponent(id)}`
    ),
  updateSkillMeta: (payload: { skillId: string } & Partial<SkillMeta>) =>
    request<{ skillId: string; meta: SkillMeta }>('/api/system/skills/meta', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Accounts & Vault
  scanApiVault: () => request<ApiVaultSnapshot>('/api/system/api-vault'),
  openVault: (vault: VaultApp) =>
    request<{ ok: boolean }>('/api/system/open-vault', {
      method: 'POST',
      body: JSON.stringify({ vault }),
    }),
  createAccount: (item: Omit<AccountRecord, 'id' | 'updatedAt'>) =>
    request<AccountRecord>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateAccount: (id: string, patch: Partial<AccountRecord>) =>
    request<AccountRecord>(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Social Media Accounts Matrix
  createSocialAccount: (item: Omit<SocialAccount, 'id' | 'updatedAt'>) =>
    request<SocialAccount>('/api/social-accounts', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateSocialAccount: (id: string, patch: Partial<SocialAccount>) =>
    request<SocialAccount>(`/api/social-accounts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  checkinSocialAccount: (
    id: string,
    payload?: { postedAt?: string; followers?: number | null }
  ) =>
    request<SocialAccount>(`/api/social-accounts/${encodeURIComponent(id)}/checkin`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  deleteSocialAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/social-accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  batchSocialAccounts: (payload: {
    ids: string[];
    action: 'update' | 'delete';
    patch?: Partial<
      Pick<
        SocialAccount,
        'project' | 'status' | 'role' | 'loginApp' | 'loginProfile' | 'cadenceDays' | 'pinned'
      >
    >;
  }) =>
    request<{ socialAccounts: SocialAccount[]; affected: number }>('/api/social-accounts/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importSocialAccounts: (payload: {
    items: Array<Omit<SocialAccount, 'id' | 'updatedAt'>>;
    skipDuplicates?: boolean;
  }) =>
    request<{ created: SocialAccount[]; skipped: number; socialAccounts: SocialAccount[] }>(
      '/api/social-accounts/import',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // Social Operations Hub (Plans & Editorial Schedule)
  getSocialOps: () => request<SocialOpsSnapshot>('/api/social-ops'),
  createSocialPlan: (item: Omit<SocialPlan, 'id' | 'updatedAt'>) =>
    request<SocialPlan>('/api/social-ops/plans', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateSocialPlan: (id: string, patch: Partial<SocialPlan>) =>
    request<SocialPlan>(`/api/social-ops/plans/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteSocialPlan: (id: string) =>
    request<{ ok: boolean }>(`/api/social-ops/plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  createSocialScheduleItem: (item: Omit<SocialScheduleItem, 'id' | 'updatedAt'>) =>
    request<SocialScheduleItem>('/api/social-ops/schedule', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateSocialScheduleItem: (
    id: string,
    patch: Partial<SocialScheduleItem> & { syncAccountCheckin?: boolean }
  ) =>
    request<{ item: SocialScheduleItem; syncedAccount: SocialAccount | null }>(
      `/api/social-ops/schedule/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    ),
  deleteSocialScheduleItem: (id: string) =>
    request<{ ok: boolean }>(`/api/social-ops/schedule/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Social Credential Vault (Encrypted Local-Only)
  getSocialVaultStatus: () =>
    request<SocialVaultStatus>('/api/social-vault/status', { cache: 'no-store' }),
  initSocialVault: (payload: { passphrase: string; ttlMinutes?: number }) =>
    request<SocialVaultStatus>('/api/social-vault/init', {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify(payload),
    }),
  unlockSocialVault: (payload: { passphrase: string; ttlMinutes?: number }) =>
    request<SocialVaultStatus>('/api/social-vault/unlock', {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify(payload),
    }),
  lockSocialVault: () =>
    request<SocialVaultStatus>('/api/social-vault/lock', {
      method: 'POST',
      cache: 'no-store',
    }),
  changeSocialVaultPassphrase: (payload: { currentPassphrase: string; newPassphrase: string }) =>
    request<SocialVaultStatus>('/api/social-vault/change-passphrase', {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify(payload),
    }),
  getSocialVaultSecret: (accountId: string) =>
    request<SocialVaultSecretResponse>(
      `/api/social-vault/secrets/${encodeURIComponent(accountId)}`,
      { cache: 'no-store' }
    ),
  putSocialVaultSecret: (accountId: string, payload: Partial<SocialVaultSecret>) =>
    request<SocialVaultSecretResponse>(
      `/api/social-vault/secrets/${encodeURIComponent(accountId)}`,
      {
        method: 'PUT',
        cache: 'no-store',
        body: JSON.stringify(payload),
      }
    ),
  deleteSocialVaultSecret: (accountId: string) =>
    request<{ ok: boolean; savedAccountIds: string[] }>(
      `/api/social-vault/secrets/${encodeURIComponent(accountId)}`,
      {
        method: 'DELETE',
        cache: 'no-store',
      }
    ),

  // Workflows & Methodologies
  createWorkflow: (item: Omit<MethodWorkflowItem, 'id' | 'updatedAt'>) =>
    request<MethodWorkflowItem>('/api/workflows', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateWorkflow: (id: string, patch: Partial<MethodWorkflowItem>) =>
    request<MethodWorkflowItem>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteWorkflow: (id: string) =>
    request<{ ok: boolean }>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Tasks
  createTask: (item: Omit<TaskItem, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<TaskItem>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateTask: (id: string, patch: Partial<TaskItem>) =>
    request<TaskItem>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteTask: (id: string) =>
    request<{ ok: boolean }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  batchTasks: (payload: {
    ids: string[];
    action: 'update' | 'delete';
    patch?: Partial<Pick<TaskItem, 'status' | 'priority' | 'tag' | 'projectId' | 'dueDate'>>;
  }) =>
    request<{ tasks: TaskItem[]; affected: number }>('/api/tasks/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Plans
  createPlan: (item: Omit<PlanItem, 'id' | 'updatedAt'>) =>
    request<PlanItem>('/api/plans', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updatePlan: (id: string, patch: Partial<PlanItem>) =>
    request<PlanItem>(`/api/plans/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deletePlan: (id: string) =>
    request<{ ok: boolean }>(`/api/plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Projects / Progress
  createProject: (item: Omit<ProjectProgress, 'id' | 'updatedAt'>) =>
    request<ProjectProgress>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateProject: (id: string, patch: Partial<ProjectProgress>) =>
    request<ProjectProgress>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // GitHub Multi-Account Switcher & Repo Monitor
  getGithubAccounts: (refresh = false) =>
    request<GithubAccountsSnapshot>(`/api/github/accounts${refresh ? '?refresh=1' : ''}`),
  switchGithubAccount: (payload: {
    login: string;
    syncGitIdentity?: boolean;
    gitName?: string;
    gitEmail?: string;
  }) =>
    request<{
      snapshot: GithubAccountsSnapshot;
      importedFromKeychain: boolean;
      syncedGitIdentity: boolean;
    }>('/api/github/switch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  openGithubLoginTerminal: () =>
    request<{ ok: boolean }>('/api/github/login-terminal', {
      method: 'POST',
    }),
  loginGithubWithToken: (payload: {
    token: string;
    label?: string;
    gitName?: string;
    gitEmail?: string;
    note?: string;
  }) =>
    request<{ ok: boolean; login: string; snapshot: GithubAccountsSnapshot }>(
      '/api/github/login-token',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  updateGithubAccountMeta: (login: string, meta: GithubAccountMeta) =>
    request<{ login: string; meta: GithubAccountMeta }>(
      `/api/github/accounts/${encodeURIComponent(login)}/meta`,
      {
        method: 'PATCH',
        body: JSON.stringify(meta),
      }
    ),
  logoutGithubAccount: (login: string) =>
    request<{ ok: boolean; snapshot: GithubAccountsSnapshot }>(
      `/api/github/accounts/${encodeURIComponent(login)}`,
      {
        method: 'DELETE',
      }
    ),
  applyLocalRepoGitIdentity: (payload: {
    repoPath: string;
    gitName: string;
    gitEmail: string;
  }) =>
    request<{
      ok: boolean;
      updated: { path: string; gitName: string; gitEmail: string };
      snapshot: GithubAccountsSnapshot;
    }>('/api/github/local-repo-identity', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // M1: Personal Info & Memory
  getPersonalMemory: () => request<PersonalMemorySnapshot>('/api/personal-memory'),
  getPersonalMemoryDoc: (id: string) =>
    request<PersonalMemoryDocDetail>(`/api/personal-memory/doc?id=${encodeURIComponent(id)}`),
  createPersonalMemoryDoc: (payload: {
    title: string;
    category?: string;
    tags?: string[];
    content: string;
  }) =>
    request<PersonalMemoryDocDetail>('/api/personal-memory/docs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePersonalMemoryDoc: (slug: string, content: string) =>
    request<PersonalMemoryDocDetail>(`/api/personal-memory/docs/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  deletePersonalMemoryDoc: (slug: string) =>
    request<{ ok: boolean }>(`/api/personal-memory/docs/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    }),

  // M2: API Relay & Model Price Monitor
  getRelays: () => request<RelayMonitorPayload>('/api/relays'),
  discoverRelays: () => request<RelayMonitorPayload>('/api/relays/discover', { method: 'POST' }),
  probeAllRelays: () => request<RelayMonitorPayload>('/api/relays/probe-all', { method: 'POST' }),
  probeRelay: (id: string) =>
    request<RelayMonitorPayload>(`/api/relays/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
    }),
  createRelay: (payload: {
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
  }) =>
    request<RelayMonitorPayload>('/api/relays', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRelay: (
    id: string,
    patch: Partial<RelayProviderConfig> & {
      apiKey?: string;
      accessToken?: string;
      clearAccessToken?: boolean;
    }
  ) =>
    request<RelayMonitorPayload>(`/api/relays/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteRelay: (id: string) =>
    request<RelayMonitorPayload>(`/api/relays/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  addRelayKey: (providerId: string, payload: { label: string; apiKey: string; makePrimary?: boolean }) =>
    request<RelayMonitorPayload>(`/api/relays/${encodeURIComponent(providerId)}/keys`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setPrimaryRelayKey: (providerId: string, keyId: string) =>
    request<RelayMonitorPayload>(
      `/api/relays/${encodeURIComponent(providerId)}/keys/${encodeURIComponent(keyId)}/primary`,
      { method: 'PUT' }
    ),
  deleteRelayKey: (providerId: string, keyId: string) =>
    request<RelayMonitorPayload>(
      `/api/relays/${encodeURIComponent(providerId)}/keys/${encodeURIComponent(keyId)}`,
      { method: 'DELETE' }
    ),

  // M3: Global AI Assistant
  getAssistantSessions: () =>
    request<{ sessions: AiAssistantSession[]; status: AiIntegrationStatus }>(
      '/api/ai-assistant/sessions'
    ),
  chatWithAssistant: (payload: {
    sessionId?: string;
    message: string;
    scopes?: AiAssistantScope[];
    activeModule?: ModuleId;
    model?: DeepSeekModelId;
  }) =>
    request<{
      session: AiAssistantSession;
      assistantMessage: AiAssistantMessage;
      status: AiIntegrationStatus;
    }>('/api/ai-assistant/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  streamChatWithAssistant: (
    payload: {
      sessionId?: string;
      message: string;
      scopes?: AiAssistantScope[];
      activeModule?: ModuleId;
      model?: DeepSeekModelId;
    },
    handlers: {
      onMeta?: (meta: {
        sessionId: string;
        mentionedExperts?: Array<{ id: string; name: string; isAll?: boolean }>;
        citations: AiAssistantCitation[];
        retrievalMeta?: ExpertRetrievalMeta;
        model: DeepSeekModelId;
      }) => void;
      onToolStep?: (step: ExpertAgenticStep) => void;
      onReasoningDelta?: (delta: string) => void;
      onContentDelta?: (delta: string) => void;
      onDone?: (done: {
        session: AiAssistantSession;
        assistantMessage: AiAssistantMessage | null;
        status: AiIntegrationStatus;
        aborted?: boolean;
      }) => void;
      onError?: (message: string) => void;
    },
    signal?: AbortSignal
  ) =>
    consumeSseStream(
      '/api/ai-assistant/chat/stream',
      payload as unknown as Record<string, unknown>,
      (event, data) => {
        if (event === 'meta') handlers.onMeta?.(data as Parameters<NonNullable<typeof handlers.onMeta>>[0]);
        else if (event === 'tool') handlers.onToolStep?.(data as ExpertAgenticStep);
        else if (event === 'reasoning') handlers.onReasoningDelta?.(String((data as { delta?: string })?.delta || ''));
        else if (event === 'delta') handlers.onContentDelta?.(String((data as { delta?: string })?.delta || ''));
        else if (event === 'done') handlers.onDone?.(data as Parameters<NonNullable<typeof handlers.onDone>>[0]);
        else if (event === 'error') handlers.onError?.(String((data as { error?: string })?.error || '生成出错'));
      },
      signal
    ),
  deleteAssistantSession: (id: string) =>
    request<{ ok: boolean }>(`/api/ai-assistant/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // External AI Read-Only Gateway & MCP Access Management
  getExternalAiConfig: () => request<ExternalAiConfigResponse>('/api/external-ai/config'),
  updateExternalAiConfig: (patch: {
    httpEnabled?: boolean;
    mcpAllowedScopes?: ExternalAiScope[];
  }) =>
    request<ExternalAiConfigResponse>('/api/external-ai/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  createExternalAiToken: (payload: { name: string; scopes: ExternalAiScope[] }) =>
    request<ExternalAiCreatedTokenResponse>('/api/external-ai/tokens', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateExternalAiToken: (
    id: string,
    patch: { name?: string; scopes?: ExternalAiScope[]; enabled?: boolean }
  ) =>
    request<ExternalAiTokenSummary>(`/api/external-ai/tokens/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteExternalAiToken: (id: string) =>
    request<{ ok: boolean }>(`/api/external-ai/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Experts Knowledge Base (专家智库)
  getExperts: () => request<ExpertsSnapshot>('/api/experts'),
  createExpert: (payload: {
    name: string;
    handle?: string;
    avatarUrl?: string;
    domain?: string;
    bio?: string;
    tags?: string[];
    pinned?: boolean;
  }) =>
    request<ExpertProfile>('/api/experts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateExpert: (id: string, patch: Partial<ExpertProfile>) =>
    request<ExpertProfile>(`/api/experts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteExpert: (id: string) =>
    request<{ ok: boolean; deletedArticles: number }>(`/api/experts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  uploadExpertAvatar: (dataUrl: string, prefix?: string) =>
    request<{ avatarUrl: string }>('/api/experts/avatar-upload', {
      method: 'POST',
      body: JSON.stringify({ dataUrl, prefix }),
    }),
  fetchExpertXAvatar: (handle: string) =>
    request<{ avatarUrl: string; handle: string; name?: string; bio?: string }>(
      '/api/experts/fetch-x-avatar',
      {
        method: 'POST',
        body: JSON.stringify({ handle }),
      }
    ),
  getExpertArticle: (id: string) =>
    request<ExpertArticleDetail>(`/api/experts/articles/${encodeURIComponent(id)}`),
  createExpertArticle: (payload: {
    expertId: string;
    kind?: 'article' | 'knowledge' | 'prompt';
    title: string;
    content: string;
    sourceUrl?: string;
    sourceAuthor?: string;
    publishedAt?: string;
    tags?: string[];
    pinned?: boolean;
  }) =>
    request<ExpertArticleDetail>('/api/experts/articles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateExpertArticle: (
    id: string,
    patch: Partial<{
      expertId: string;
      kind: 'article' | 'knowledge' | 'prompt';
      title: string;
      content: string;
      sourceUrl: string;
      sourceAuthor: string;
      publishedAt: string;
      tags: string[];
      pinned: boolean;
    }>
  ) =>
    request<ExpertArticleDetail>(`/api/experts/articles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteExpertArticle: (id: string) =>
    request<{ ok: boolean }>(`/api/experts/articles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getArticleAnnotations: (articleId: string) =>
    request<ExpertArticleAnnotations>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/annotations`
    ),
  createArticleAnnotation: (
    articleId: string,
    payload: {
      quote?: string;
      contextPrefix?: string;
      contextSuffix?: string;
      note?: string;
      color?: ExpertHighlightColor;
    }
  ) =>
    request<ExpertArticleAnnotations>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/annotations`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  updateArticleAnnotation: (
    articleId: string,
    annotationId: string,
    patch: { note?: string; color?: ExpertHighlightColor }
  ) =>
    request<ExpertArticleAnnotations>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/annotations/${encodeURIComponent(annotationId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    ),
  deleteArticleAnnotation: (articleId: string, annotationId: string) =>
    request<ExpertArticleAnnotations>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/annotations/${encodeURIComponent(annotationId)}`,
      {
        method: 'DELETE',
      }
    ),
  createArticleAnnotationsBatch: (
    articleId: string,
    items: Array<{
      quote?: string;
      contextPrefix?: string;
      contextSuffix?: string;
      note?: string;
      color?: ExpertHighlightColor;
    }>
  ) =>
    request<ExpertArticleAnnotations>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/annotations/batch`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      }
    ),
  generateArticleAiHighlights: (articleId: string, model?: DeepSeekModelId) =>
    request<ExpertAiHighlightsResponse>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/ai-highlights`,
      {
        method: 'POST',
        body: JSON.stringify(model ? { model } : {}),
      }
    ),
  generateArticleAiSummary: (articleId: string, model?: DeepSeekModelId) =>
    request<ExpertAiSummaryResponse>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/ai-summary`,
      {
        method: 'POST',
        body: JSON.stringify(model ? { model } : {}),
      }
    ),
  saveArticleSummaryNote: (articleId: string, summaryNote: string) =>
    request<ExpertArticleAnnotations>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/summary-note`,
      {
        method: 'PUT',
        body: JSON.stringify({ summaryNote }),
      }
    ),
  getArticleChat: (articleId: string) =>
    request<{ session: ExpertArticleChatSession; status: AiIntegrationStatus }>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/chat`
    ),
  clearArticleChat: (articleId: string) =>
    request<{ session: ExpertArticleChatSession }>(
      `/api/experts/articles/${encodeURIComponent(articleId)}/chat`,
      { method: 'DELETE' }
    ),
  streamChatWithArticle: (
    articleId: string,
    payload: {
      message: string;
      quotedText?: string;
      includeRelatedArticles?: boolean;
      model?: DeepSeekModelId;
    },
    handlers: {
      onMeta?: (meta: {
        contextMode: ExpertArticleChatContextMode;
        includeRelatedArticles: boolean;
        citations: ExpertChatCitation[];
        retrievalMeta?: ExpertRetrievalMeta;
        model: DeepSeekModelId;
      }) => void;
      onToolStep?: (step: ExpertAgenticStep) => void;
      onReasoningDelta?: (delta: string) => void;
      onContentDelta?: (delta: string) => void;
      onDone?: (done: {
        session: ExpertArticleChatSession;
        assistantMessage: ExpertArticleChatMessage | null;
        status: AiIntegrationStatus;
        aborted?: boolean;
      }) => void;
      onError?: (message: string) => void;
    },
    signal?: AbortSignal
  ) =>
    consumeSseStream(
      `/api/experts/articles/${encodeURIComponent(articleId)}/chat/stream`,
      payload as unknown as Record<string, unknown>,
      (event, data) => {
        if (event === 'meta') handlers.onMeta?.(data as Parameters<NonNullable<typeof handlers.onMeta>>[0]);
        else if (event === 'tool') handlers.onToolStep?.(data as ExpertAgenticStep);
        else if (event === 'reasoning') handlers.onReasoningDelta?.(String((data as { delta?: string })?.delta || ''));
        else if (event === 'delta') handlers.onContentDelta?.(String((data as { delta?: string })?.delta || ''));
        else if (event === 'done') handlers.onDone?.(data as Parameters<NonNullable<typeof handlers.onDone>>[0]);
        else if (event === 'error') handlers.onError?.(String((data as { error?: string })?.error || '生成出错'));
      },
      signal
    ),
  getExpertRagStatus: () => request<ExpertRagIndexStatus>('/api/experts/rag/status'),
  rebuildExpertRagIndex: (payload?: { force?: boolean; withEmbeddings?: boolean }) =>
    request<ExpertRagIndexStatus>('/api/experts/rag/rebuild', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  getExpertChat: (expertId: string) =>
    request<{ session: ExpertChatSession; status: AiIntegrationStatus }>(
      `/api/experts/${encodeURIComponent(expertId)}/chat`
    ),
  chatWithExpert: (
    expertId: string,
    payload: { message: string; model?: DeepSeekModelId }
  ) =>
    request<{
      session: ExpertChatSession;
      assistantMessage: ExpertChatMessage;
      status: AiIntegrationStatus;
    }>(`/api/experts/${encodeURIComponent(expertId)}/chat`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  streamChatWithExpert: (
    expertId: string,
    payload: { message: string; model?: DeepSeekModelId },
    handlers: {
      onMeta?: (meta: {
        citations: ExpertChatCitation[];
        retrievalMeta: ExpertRetrievalMeta;
        model: DeepSeekModelId;
      }) => void;
      onToolStep?: (step: ExpertAgenticStep) => void;
      onReasoningDelta?: (delta: string) => void;
      onContentDelta?: (delta: string) => void;
      onDone?: (done: {
        session: ExpertChatSession;
        assistantMessage: ExpertChatMessage | null;
        status: AiIntegrationStatus;
        aborted?: boolean;
      }) => void;
      onError?: (message: string) => void;
    },
    signal?: AbortSignal
  ) =>
    consumeSseStream(
      `/api/experts/${encodeURIComponent(expertId)}/chat/stream`,
      payload as unknown as Record<string, unknown>,
      (event, data) => {
        if (event === 'meta') handlers.onMeta?.(data as Parameters<NonNullable<typeof handlers.onMeta>>[0]);
        else if (event === 'tool') handlers.onToolStep?.(data as ExpertAgenticStep);
        else if (event === 'reasoning') handlers.onReasoningDelta?.(String((data as { delta?: string })?.delta || ''));
        else if (event === 'delta') handlers.onContentDelta?.(String((data as { delta?: string })?.delta || ''));
        else if (event === 'done') handlers.onDone?.(data as Parameters<NonNullable<typeof handlers.onDone>>[0]);
        else if (event === 'error') handlers.onError?.(String((data as { error?: string })?.error || '生成出错'));
      },
      signal
    ),
  clearExpertChat: (expertId: string) =>
    request<{ session: ExpertChatSession }>(
      `/api/experts/${encodeURIComponent(expertId)}/chat`,
      { method: 'DELETE' }
    ),
  fetchXArticle: (url: string) =>
    request<{
      title: string;
      content: string;
      sourceUrl: string;
      sourceAuthor: string;
      publishedAt: string;
    }>('/api/experts/fetch-x', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  // Memos (Quick Notes)
  createMemo: (item: Omit<MemoItem, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<MemoItem>('/api/memos', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateMemo: (id: string, patch: Partial<MemoItem>) =>
    request<MemoItem>(`/api/memos/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteMemo: (id: string) =>
    request<{ ok: boolean }>(`/api/memos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Local Usage Telemetry
  getUsageStats: (range: UsageStatsRange = '7d') =>
    request<UsageStatsReport>(`/api/telemetry/stats?range=${encodeURIComponent(range)}`),
  setUsageTelemetryEnabled: (enabled: boolean) =>
    request<{ enabled: boolean }>('/api/telemetry/config', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  resetUsageTelemetry: () =>
    request<{ ok: boolean }>('/api/telemetry/reset', {
      method: 'DELETE',
    }),

  // Personal Accounting (个人记账)
  getAccounting: () => request<AccountingSnapshot>('/api/accounting'),
  importAccountingStatement: (payload: {
    fileName: string;
    contentBase64: string;
    source?: string;
    password?: string;
  }) =>
    request<{ batches: AccountingImportBatch[]; snapshot: AccountingSnapshot }>(
      '/api/accounting/import',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  createManualTransaction: (payload: {
    date: string;
    time?: string;
    role: 'expense' | 'income' | 'transfer';
    amount: number;
    category: string;
    counterparty: string;
    item?: string;
    paymentMethod?: string;
    note?: string;
  }) =>
    request<{ transaction: AccountingTransaction; snapshot: AccountingSnapshot }>(
      '/api/accounting/transactions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  updateAccountingTransaction: (
    id: string,
    patch: { role?: AccountingRole; category?: string; note?: string }
  ) =>
    request<{ transaction: AccountingTransaction; snapshot: AccountingSnapshot }>(
      `/api/accounting/transactions/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),
  deleteAccountingTransaction: (id: string) =>
    request<{ ok: boolean; snapshot: AccountingSnapshot }>(
      `/api/accounting/transactions/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  updateAccountingBudget: (monthlyBudget: number) =>
    request<{ monthlyBudget: number; snapshot: AccountingSnapshot }>(
      '/api/accounting/budget',
      {
        method: 'PATCH',
        body: JSON.stringify({ monthlyBudget }),
      }
    ),
  upsertAccountingLiability: (payload: {
    id?: string;
    name: string;
    institution: string;
    accountTail?: string;
    kind: AccountingLiabilityKind;
    principal: number;
    remainingPrincipal: number;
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
  }) =>
    request<{ liability: AccountingLiability; snapshot: AccountingSnapshot }>(
      '/api/accounting/liabilities',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  recordAccountingLiabilityPayment: (
    id: string,
    payload?: { paidDate?: string; recordInterestExpense?: boolean }
  ) =>
    request<{
      liability: AccountingLiability;
      interestTx?: AccountingTransaction;
      snapshot: AccountingSnapshot;
    }>(`/api/accounting/liabilities/${encodeURIComponent(id)}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  deleteAccountingLiability: (id: string) =>
    request<{ ok: boolean; snapshot: AccountingSnapshot }>(
      `/api/accounting/liabilities/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  generateAccountingAiAdvice: (payload?: {
    scopeMonth?: string;
    focusPrompt?: string;
    model?: DeepSeekModelId;
  }) =>
    request<{ report: AccountingAiAdviceReport; snapshot: AccountingSnapshot }>(
      '/api/accounting/ai-advice',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    ),
  deleteAccountingAiAdvice: (id: string) =>
    request<{ ok: boolean; snapshot: AccountingSnapshot }>(
      `/api/accounting/ai-advice/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  upsertAccountingAsset: (payload: {
    id?: string;
    name: string;
    platform: string;
    kind: AccountingAssetKind;
    balance: number;
    ytdProfit?: number;
    ytdReturnPct?: number;
    dailyChange?: number;
    riskLevel?: 'low' | 'medium' | 'high';
    note?: string;
    asOfDate?: string;
  }) =>
    request<{ asset: AccountingAsset; snapshot: AccountingSnapshot }>(
      '/api/accounting/assets',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  quickUpdateAccountingAssetValue: (
    id: string,
    payload: {
      balance: number;
      ytdProfit?: number;
      ytdReturnPct?: number;
      dailyChange?: number;
      asOfDate?: string;
    }
  ) =>
    request<{ asset: AccountingAsset; snapshot: AccountingSnapshot }>(
      `/api/accounting/assets/${encodeURIComponent(id)}/value`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
  deleteAccountingAsset: (id: string) =>
    request<{ ok: boolean; snapshot: AccountingSnapshot }>(
      `/api/accounting/assets/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  markAccountingContractReceived: (
    contractId: string,
    period: number,
    payload?: { receivedDate?: string; recordIncomeTx?: boolean }
  ) =>
    request<{
      contract: AccountingIncomeContract;
      incomeTx?: AccountingTransaction;
      snapshot: AccountingSnapshot;
    }>(
      `/api/accounting/contracts/${encodeURIComponent(contractId)}/receive/${period}`,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    ),

  // MCP Hub (Cross-Client MCP Manager)
  getMcpHub: () => request<McpHubSnapshot>('/api/mcp-hub'),
  toggleMcpServer: (payload: { clientId: McpClientId; name: string; enabled: boolean }) =>
    request<{ result: { ok: boolean; backupPath: string | null }; snapshot: McpHubSnapshot }>(
      '/api/mcp-hub/toggle',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  upsertMcpServer: (payload: {
    spec: McpServerWriteSpec;
    clientIds: McpClientId[];
    preserveExistingSecrets?: boolean;
    category?: McpCategory;
    note?: string;
  }) =>
    request<{ result: { ok: boolean; name: string; writtenClients: McpClientId[] }; snapshot: McpHubSnapshot }>(
      '/api/mcp-hub/upsert',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  syncMcpServer: (payload: {
    name: string;
    sourceClientId: McpClientId;
    targetClientIds: McpClientId[];
  }) =>
    request<{ result: { ok: boolean; syncedClients: McpClientId[] }; snapshot: McpHubSnapshot }>(
      '/api/mcp-hub/sync',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteMcpServer: (payload: { name: string; clientIds: McpClientId[] }) =>
    request<{ result: { ok: boolean; removedClients: McpClientId[] }; snapshot: McpHubSnapshot }>(
      '/api/mcp-hub/delete',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  updateMcpMeta: (payload: { name: string } & Partial<McpServerMeta>) =>
    request<{ name: string; meta: McpServerMeta; snapshot: McpHubSnapshot }>('/api/mcp-hub/meta', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  pickLocalPath: (payload: {
    mode: SystemPickPathMode;
    title?: string;
    defaultPath?: string;
    extensions?: string[];
  }) =>
    request<SystemPickPathResult>('/api/system/pick-path', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // AI Smart Organize (Estimate -> Preview -> Apply)
  estimateAiOrganize: (payload: {
    domain: AiOrganizeDomain;
    scope: AiOrganizeScope;
    categories?: string[];
  }) =>
    request<AiOrganizeEstimate>('/api/ai/organize/estimate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  previewAiOrganize: (payload: {
    domain: AiOrganizeDomain;
    scope: AiOrganizeScope;
    categories?: string[];
  }) =>
    request<AiOrganizePreviewResult>('/api/ai/organize/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  applyAiOrganize: (payload: {
    domain: AiOrganizeDomain;
    proposals: AiOrganizeProposalItem[];
  }) =>
    request<{ updatedCount: number }>('/api/ai/organize/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Auto-discovery & Receipt OCR
  discoverSshServers: () => request<{ hosts: DiscoveredSshHost[] }>('/api/servers/discover-ssh'),
  discoverNoteVaults: () =>
    request<{ vaults: DiscoveredNoteVault[] }>('/api/personal-memory/discover-vaults'),
  discoverDownloadBills: () =>
    request<{ files: DiscoveredDownloadBill[] }>('/api/accounting/discover-downloads'),
  ocrAccountingReceipt: (payload: { imageBase64?: string; fileName?: string; filePath?: string }) =>
    request<{ parsed: BillOcrParseResult; lines: string[] }>('/api/accounting/ocr-receipt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importAccountingLocalFile: (filePath: string) =>
    request<{ batches: AccountingImportBatch[]; snapshot: AccountingSnapshot }>(
      '/api/accounting/import-local-file',
      {
        method: 'POST',
        body: JSON.stringify({ filePath }),
      }
    ),
  importBookmarksHtml: (html: string) =>
    request<{ importedCount: number; skippedCount: number; totalParsed: number }>(
      '/api/bookmarks/import-html',
      {
        method: 'POST',
        body: JSON.stringify({ html }),
      }
    ),
  discoverEnvironment: () =>
    request<DiscoverEnvironmentResult>('/api/settings/discover-environment', {
      method: 'POST',
    }),
  installStillwaterMcp: (clientIds: McpClientId[]) =>
    request<{ writtenClients: McpClientId[]; failedClients: Array<{ id: McpClientId; error: string }> }>(
      '/api/external-ai/install-mcp',
      {
        method: 'POST',
        body: JSON.stringify({ clientIds }),
      }
    ),

  // Video Favorites (Douyin Official CLI)
  getVideoFavorites: () => request<VideoFavoritesSnapshot>('/api/video-favorites'),
  getVideoFavoritesSyncStatus: () =>
    request<{ sync: VideoFavoritesSyncState; totalCount: number }>('/api/video-favorites/sync-status'),
  beginDouyinQrLogin: () =>
    request<DouyinQrBeginResult>('/api/video-favorites/douyin/auth/begin', {
      method: 'POST',
    }),
  completeDouyinQrLogin: () =>
    request<{ status: 'success' | 'pending'; message: string; auth: DouyinCliAuthStatus }>(
      '/api/video-favorites/douyin/auth/complete',
      { method: 'POST' }
    ),
  startDouyinFavoritesSync: (payload: { mode: 'latest' | 'backfill'; maxPages?: number }) =>
    request<{ sync: VideoFavoritesSyncState }>('/api/video-favorites/douyin/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelDouyinFavoritesSync: () =>
    request<{ ok: boolean }>('/api/video-favorites/douyin/sync/cancel', {
      method: 'POST',
    }),
  updateVideoFavorite: (
    id: string,
    patch: Partial<Pick<VideoFavoriteItem, 'category' | 'tags' | 'note' | 'pinned'>>
  ) =>
    request<{ item: VideoFavoriteItem }>(`/api/video-favorites/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteVideoFavorite: (id: string) =>
    request<{ ok: boolean }>(`/api/video-favorites/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Weather
  getWeather: (cityId?: string, refresh = false) => {
    const params = new URLSearchParams();
    if (cityId) params.set('cityId', cityId);
    if (refresh) params.set('refresh', '1');
    const qs = params.toString();
    return request<WeatherPayload>(`/api/weather${qs ? `?${qs}` : ''}`);
  },
  searchCities: (q: string) =>
    request<{ results: WeatherCity[] }>(`/api/weather/search?q=${encodeURIComponent(q)}`),
};
