export type ModuleId =
  | 'overview'
  | 'tasks'
  | 'plans'
  | 'progress'
  | 'ai_projects'
  | 'daily_digest'
  | 'weekly_summary'
  | 'memos'
  | 'video_favorites'
  | 'personal_memory'
  | 'experts'
  | 'workflows'
  | 'bookmarks'
  | 'servers'
  | 'local_services'
  | 'websites'
  | 'github'
  | 'software'
  | 'files'
  | 'skills'
  | 'mcp_hub'
  | 'accounts'
  | 'api_relays'
  | 'social_accounts'
  | 'accounting'
  | 'weather';

export interface AppMeta {
  pinned: boolean;
  category: string;
  note: string;
  lastLaunchedAt?: string;
}

export interface ScannedApp {
  id: string;
  name: string;
  path: string;
  source: '/Applications' | '~/Applications' | '/System/Applications';
  iconUrl?: string;
  description?: string;
  modifiedAt: string;
  meta: AppMeta;
}

export interface PinnedPath {
  id: string;
  name: string;
  path: string;
  kind: 'folder' | 'file';
  category: string;
  note: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
  extension: string;
}

export interface DirectoryListing {
  currentPath: string;
  parentPath: string | null;
  exists: boolean;
  entries: FileEntry[];
}

export type SkillSource =
  | 'gemini'
  | 'claude'
  | 'codex'
  | 'agents'
  | 'openclaw'
  | 'workbuddy'
  | 'trae'
  | 'cursor'
  | (string & {});

export interface CustomSkillDirConfig {
  id: string;
  label: string;
  dir: string;
  enabled: boolean;
}

export interface CustomMcpClientConfig {
  id: string;
  label: string;
  configPath: string;
  format: 'json' | 'toml';
  enabled: boolean;
}

export type AgentAdapterDriver =
  | 'antigravity_sqlite'
  | 'codex_sqlite'
  | 'claude_projects_jsonl'
  | 'cursor_transcripts_jsonl'
  | 'generic_jsonl_dir'
  | 'generic_markdown_dir';

export type AgentSourceColor =
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'sky'
  | 'rose'
  | 'violet'
  | 'slate';

export interface AgentSourceConfig {
  id: string;
  label: string;
  color: AgentSourceColor;
  driver: AgentAdapterDriver;
  rootPath: string;
  enabled: boolean;
  builtIn?: boolean;
  skillsPath?: string;
  mcpConfigPath?: string;
}

export interface AgentSourceProbeResult {
  ok: boolean;
  exists: boolean;
  count: number;
  samples: Array<{
    title: string;
    projectPath: string;
    updatedAt: string;
  }>;
  error?: string;
}

export type AiProviderPresetId =
  | 'deepseek'
  | 'openai'
  | 'openrouter'
  | 'siliconflow'
  | 'volcengine'
  | 'dashscope'
  | 'ollama'
  | 'custom';

export interface AiProviderPresetMeta {
  id: AiProviderPresetId;
  label: string;
  baseUrl: string;
  chatModel: string;
  reasoningModel: string;
  requiresApiKey: boolean;
  hint: string;
}

export interface AiProviderPublicConfig {
  preset: AiProviderPresetId;
  label: string;
  baseUrl: string;
  chatModel: string;
  reasoningModel: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  source: 'ui_config' | 'env_local' | 'none';
  requiresApiKey: boolean;
}

export interface AiProviderSavePayload {
  preset: AiProviderPresetId;
  label?: string;
  baseUrl: string;
  chatModel: string;
  reasoningModel: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface AiProviderTestResult {
  ok: boolean;
  message: string;
  latencyMs?: number;
  modelCount?: number;
  sampleModels?: string[];
}

export interface BrowserBookmarkSourceInfo {
  id: string;
  label: string;
  path: string;
  exists: boolean;
}

export interface DailyDigestFeedItem {
  id: string;
  name: string;
  type: 'rss' | 'webpage';
  url: string;
  category: string;
  enabled: boolean;
}

export interface DailyDigestFeedTestResult {
  ok: boolean;
  title?: string;
  count: number;
  samples: Array<{ title: string; url: string; publishedAt?: string }>;
  error?: string;
}

export interface DailyDigestConfig {
  mode: 'builtin' | 'external_dir' | 'hybrid';
  externalDir: string;
  outputDir?: string;
  generatorEngine: 'llm_api' | 'local_cli_agent';
  cliAgentPreset: 'claude' | 'codex' | 'openclaw' | 'custom';
  cliAgentCommand: string;
  feeds: DailyDigestFeedItem[];
  includeWorkspaceContext: boolean;
  topicsPrompt: string;
  schedule: {
    enabled: boolean;
    hour: number;
    minute: number;
    timezone: string;
  };
  lastGeneratedAt?: string;
  lastAttemptedDate?: string;
  lastError?: string;
}

export interface LocalCliAgentInfo {
  id: 'claude' | 'codex' | 'openclaw';
  label: string;
  command: string;
  installed: boolean;
  resolvedPath?: string;
}

export interface WorkspaceDiagnosticsResponse {
  isStandalone: boolean;
  dataRoot: string;
  envLocalPath: string;
  browserSources: BrowserBookmarkSourceInfo[];
  skillDirs: Array<{ id: string; label: string; dir: string; exists: boolean; builtIn?: boolean }>;
  agentSources: Array<AgentSourceConfig & { detected: boolean }>;
  localCliAgents: LocalCliAgentInfo[];
  aiProvider: AiProviderPublicConfig;
  dailyDigestConfig: DailyDigestConfig;
}

export interface SkillMeta {
  starred: boolean;
  tags: string[];
  note: string;
  category?: string;
  summary?: string;
}

export interface ScannedSkill {
  id: string;
  slug: string;
  name: string;
  description: string;
  source: SkillSource;
  dirPath: string;
  skillFilePath: string;
  modifiedAt: string;
  meta: SkillMeta;
}

export type AccountStatus = 'active' | 'expiring' | 'free' | 'paused';
export type VaultApp = 'passwords' | 'keychain' | '1password' | 'bitwarden' | 'other';

export interface AccountRecord {
  id: string;
  platform: string;
  category: string;
  identifier: string;
  loginUrl: string;
  vaultApp: VaultApp;
  vaultHint: string;
  status: AccountStatus;
  renewalDate: string;
  costNote: string;
  note: string;
  updatedAt: string;
}

export type SocialRegion = 'cn' | 'global';
export type SocialAccountRole = 'main' | 'matrix' | 'seed' | 'backup';
export type SocialAccountStatus = 'active' | 'warming' | 'paused' | 'restricted' | 'banned';
export type SocialLoginApp =
  | 'default'
  | 'chrome'
  | 'egolite'
  | 'safari'
  | 'mobile'
  | 'fingerprint'
  | 'other';

export interface FollowerSnapshot {
  date: string;
  count: number;
}

export interface SocialAccount {
  id: string;
  platform: string;
  platformLabel: string;
  region: SocialRegion;
  project: string;
  role: SocialAccountRole;
  nickname: string;
  handle: string;
  profileUrl: string;
  studioUrl: string;
  status: SocialAccountStatus;
  loginApp: SocialLoginApp;
  loginProfile: string;
  bindPhone: string;
  bindEmail: string;
  realNameHolder: string;
  vaultApp: VaultApp;
  vaultHint: string;
  cadenceDays: number;
  lastPostedAt: string;
  followers: number | null;
  followerHistory: FollowerSnapshot[];
  tags: string[];
  note: string;
  pinned: boolean;
  updatedAt: string;
}

export type SocialContentStatus = 'idea' | 'drafting' | 'ready' | 'published' | 'archived';
export type SocialContentFormat = 'image_text' | 'short_video' | 'long_article' | 'live' | 'thread';
export type SocialContentPillar = 'ai_build' | 'edu_vertical' | 'personal_review' | 'offer_promo' | 'other';

export interface SocialScheduleMetrics {
  views: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  leads: number | null;
}

export interface SocialScheduleItem {
  id: string;
  title: string;
  project: string;
  platform: string;
  platformLabel: string;
  accountId: string;
  status: SocialContentStatus;
  format: SocialContentFormat;
  pillar: SocialContentPillar;
  scheduledDate: string;
  scheduledTime: string;
  publishedAt: string;
  hook: string;
  notes: string;
  postUrl: string;
  metrics: SocialScheduleMetrics;
  updatedAt: string;
}

export type SocialPlanHorizon = 'weekly' | 'monthly' | 'sprint' | 'quarterly';
export type SocialPlanStatus = 'active' | 'completed' | 'paused';

export interface SocialPlanKeyResult {
  id: string;
  title: string;
  current: number;
  target: number;
  unit: string;
}

export interface SocialPlan {
  id: string;
  title: string;
  project: string;
  horizon: SocialPlanHorizon;
  status: SocialPlanStatus;
  periodLabel: string;
  startDate: string;
  endDate: string;
  targetCadencePerWeek: number;
  keyResults: SocialPlanKeyResult[];
  notes: string;
  updatedAt: string;
}

export interface SocialOpsSnapshot {
  version: number;
  plans: SocialPlan[];
  schedule: SocialScheduleItem[];
  updatedAt: string;
}

export interface SocialVaultSecret {
  loginId: string;
  password: string;
  totpSecret: string;
  recoveryEmail: string;
  recoveryPhone: string;
  backupCodes: string;
  extraSecretNote: string;
  updatedAt: string;
}

export interface SocialVaultStatus {
  initialized: boolean;
  unlocked: boolean;
  expiresAt: string | null;
  lockedUntil: string | null;
  failedAttempts: number;
  savedAccountIds: string[];
  updatedAt: string;
}

export interface SocialVaultTotpCode {
  code: string;
  remainingSec: number;
  periodSec: number;
}

export interface SocialVaultSecretResponse {
  accountId: string;
  secret: SocialVaultSecret | null;
  totp: SocialVaultTotpCode | null;
}

export type WorkflowKind = 'methodology' | 'workflow';

export interface ChecklistStep {
  id: string;
  text: string;
  detail?: string;
  done: boolean;
}

export interface MethodWorkflowItem {
  id: string;
  kind: WorkflowKind;
  title: string;
  category: string;
  summary: string;
  triggerContext: string;
  entryUrl?: string;
  template?: string;
  steps: ChecklistStep[];
  relatedSkills: string[];
  notes: string;
  favorite: boolean;
  updatedAt: string;
}

export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'p0' | 'p1' | 'p2' | 'p3';

export interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  completedAt?: string;
  tag: string;
  projectId: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type PlanHorizon = 'daily' | 'weekly' | 'monthly' | 'quarterly';
export type PlanStatus = 'planned' | 'active' | 'completed' | 'paused';

export interface KeyResult {
  id: string;
  title: string;
  progress: number;
  target: string;
}

export interface PlanItem {
  id: string;
  title: string;
  horizon: PlanHorizon;
  periodLabel: string;
  status: PlanStatus;
  focusArea: string;
  keyResults: KeyResult[];
  notes: string;
  updatedAt: string;
}

export type ProjectStatus = 'on_track' | 'at_risk' | 'paused' | 'completed';

export interface MilestoneItem {
  id: string;
  title: string;
  done: boolean;
  dueDate: string;
}

export interface ProgressLogEntry {
  id: string;
  date: string;
  text: string;
}

export interface ProjectProgress {
  id: string;
  name: string;
  category: string;
  status: ProjectStatus;
  progressMode: 'auto' | 'manual';
  manualProgress: number;
  targetDate: string;
  summary: string;
  workspacePath: string;
  milestones: MilestoneItem[];
  updates: ProgressLogEntry[];
  updatedAt: string;
}

export interface WeatherCity {
  id: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface WeatherCurrent {
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  weatherCode: number;
  isDay: boolean;
  precipitation: number;
}

export interface WeatherHourlyPoint {
  time: string;
  temperature: number;
  weatherCode: number;
  precipitationProbability: number;
}

export interface WeatherDailyPoint {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitationProbabilityMax: number;
  sunrise: string;
  sunset: string;
}

export interface WeatherAirQuality {
  usAqi: number;
  europeanAqi?: number;
  pm25?: number;
  pm10?: number;
  co?: number;
  no2?: number;
  so2?: number;
  o3?: number;
  uvIndex?: number;
  measuredAt?: string;
}

export interface WeatherPayload {
  city: WeatherCity;
  current: WeatherCurrent;
  airQuality?: WeatherAirQuality;
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  fetchedAt: string;
  fromCache: boolean;
  error?: string;
}

export type OverviewWidgetId =
  | 'ai_brief'
  | 'servers'
  | 'local_services'
  | 'github'
  | 'bookmarks'
  | 'pinned_apps'
  | 'pinned_files'
  | 'recent_tasks'
  | 'active_projects'
  | 'custom_note';

export interface OverviewWidgetLayoutItem {
  id: OverviewWidgetId;
  visible: boolean;
  span: 'full' | 'half';
  customTitle?: string;
}

export interface OverviewLayoutConfig {
  widgets: OverviewWidgetLayoutItem[];
  customNoteTitle?: string;
  customNoteContent?: string;
}

export interface LocalScanPermissions {
  apps: boolean;
  bookmarks: boolean;
  skills: boolean;
  mcp: boolean;
  aiProjects: boolean;
  github: boolean;
  relays: boolean;
  apiVault: boolean;
}

export const DEFAULT_SCAN_PERMISSIONS: LocalScanPermissions = {
  apps: false,
  bookmarks: false,
  skills: false,
  mcp: false,
  aiProjects: false,
  github: false,
  relays: false,
  apiVault: false,
};

export const ALL_ENABLED_SCAN_PERMISSIONS: LocalScanPermissions = {
  apps: true,
  bookmarks: true,
  skills: true,
  mcp: true,
  aiProjects: true,
  github: true,
  relays: true,
  apiVault: true,
};

export interface ScanPermissionDescriptor {
  key: keyof LocalScanPermissions;
  label: string;
  description: string;
  privacyTag: '低敏感' | '含本地账号/配置';
  recommended: boolean;
}

export const SCAN_PERMISSION_DESCRIPTORS: ScanPermissionDescriptor[] = [
  {
    key: 'apps',
    label: '本机已装软件',
    description: '只读扫描 /Applications 与 ~/Applications 应用列表及图标',
    privacyTag: '低敏感',
    recommended: true,
  },
  {
    key: 'bookmarks',
    label: '浏览器书签导航',
    description: '只读读取 Chrome / Arc / Edge / Brave / Ego 等本地书签索引',
    privacyTag: '低敏感',
    recommended: true,
  },
  {
    key: 'skills',
    label: '本地 AI Skills',
    description: '只读扫描 ~/.claude/skills、~/.codex/skills、~/.gemini/config/skills 等目录',
    privacyTag: '低敏感',
    recommended: true,
  },
  {
    key: 'mcp',
    label: '本地 MCP 服务配置',
    description: '只读扫描已安装的 AI 客户端 MCP 服务列表与启停状态',
    privacyTag: '含本地账号/配置',
    recommended: false,
  },
  {
    key: 'aiProjects',
    label: 'AI 项目与会话雷达',
    description: '只读汇总本地 AI 编程助手的历史会话与工作区路径',
    privacyTag: '含本地账号/配置',
    recommended: false,
  },
  {
    key: 'github',
    label: 'GitHub CLI 账号与仓库',
    description: '调用本机 gh 命令读取已登录账号及本地关联 Git 仓库',
    privacyTag: '含本地账号/配置',
    recommended: false,
  },
  {
    key: 'relays',
    label: 'API 中转站自动发现',
    description: '从本地 Skills 与书签中识别中转站地址并仅在本地保存指纹',
    privacyTag: '含本地账号/配置',
    recommended: false,
  },
  {
    key: 'apiVault',
    label: '本地接口凭证目录',
    description: '仅建立指定目录下说明文档与凭证文件的本地文件名索引',
    privacyTag: '含本地账号/配置',
    recommended: false,
  },
];

export function resolveScanPermissions(
  settings?: Partial<DashboardSettings> | null
): LocalScanPermissions {
  const perms = settings?.scanPermissions;
  if (!perms) {
    // New installs initialize `scanPermissions` explicitly to all false;
    // only if a caller constructs a synthetic partial settings object without `scanPermissions`,
    // keep default-deny for safety.
    return { ...DEFAULT_SCAN_PERMISSIONS };
  }
  return {
    apps: Boolean(perms.apps),
    bookmarks: Boolean(perms.bookmarks),
    skills: Boolean(perms.skills),
    mcp: Boolean(perms.mcp),
    aiProjects: Boolean(perms.aiProjects),
    github: Boolean(perms.github),
    relays: Boolean(perms.relays),
    apiVault: Boolean(perms.apiVault),
  };
}

export interface DashboardSettings {
  theme: 'light' | 'dark';
  deckName: string;
  deckSubtitle: string;
  motto: string;
  defaultFileRoot: string;
  activeCityId: string;
  savedCities: WeatherCity[];
  projectCategories?: string[];
  taskTypes?: string[];
  pinnedAiProjectPaths?: string[];
  hiddenAiProjectPaths?: string[];
  aiProjectCategoryOverrides?: Record<string, AiProjectDomainCategory>;
  socialProjects?: string[];
  personalMemoryMounts?: PersonalMemoryMount[];
  pinnedMemoryIds?: string[];
  hiddenModules?: ModuleId[];
  bookmarkSourcePath?: string;
  customSkillDirs?: CustomSkillDirConfig[];
  agentSources?: AgentSourceConfig[];
  customMcpClients?: CustomMcpClientConfig[];
  apiVaultDir?: string;
  weeklyReportsDir?: string;
  aiProjectCategories?: string[];
  skillCategories?: string[];
  mcpCategories?: string[];
  appCategories?: string[];
  videoFavoriteCategories?: string[];
  onboardingDismissed?: boolean;
  onboardingCompleted?: boolean;
  scanPermissions?: LocalScanPermissions;
  macTitlebarStyle?: 'overlay' | 'classic';
  overviewLayout?: OverviewLayoutConfig;
}

export interface BookmarkMeta {
  pinned: boolean;
  note: string;
  customName?: string;
  customSummary?: string;
  customTopCategory?: string;
  customSubCategory?: string;
}

export interface CustomBookmark {
  id: string;
  name: string;
  url: string;
  topCategory: string;
  subCategory: string;
  note: string;
  createdAt: string;
}

export interface ScannedBookmark {
  id: string;
  name: string;
  summary: string;
  url: string;
  domain: string;
  scheme: 'http' | 'https' | 'file';
  topCategory: string;
  subCategory: string;
  source: 'egolite' | 'custom';
  meta: BookmarkMeta;
}

export interface ServerServiceTag {
  id: string;
  name: string;
  port?: number;
  url?: string;
  path?: string;
  description: string;
}

export interface ServerConfig {
  id: string;
  name: string;
  provider: string;
  region: string;
  host: string;
  port: number;
  user: string;
  identityFile: string;
  consoleUrl: string;
  specs: string;
  expiryDate: string;
  note: string;
  services?: ServerServiceTag[];
}

export interface ServerPortInfo {
  port: number;
  process: string;
  scope: 'public' | 'local';
}

export interface ServerProcessInfo {
  pid: string;
  command: string;
  cpu: number;
  mem: number;
}

export interface ServerContainerInfo {
  name: string;
  status: string;
  healthy: boolean;
}

export interface ServerMetrics {
  serverId: string;
  online: boolean;
  latencyMs: number;
  checkedAt: string;
  hostname: string;
  os: string;
  kernel: string;
  uptimeSeconds: number;
  cpuCores: number;
  cpuPercent: number;
  loadAvg: [string, string, string];
  memTotalMb: number;
  memUsedMb: number;
  memAvailableMb: number;
  memPercent: number;
  diskTotalGb: number;
  diskUsedGb: number;
  diskAvailableGb: number;
  diskPercent: number;
  ports: ServerPortInfo[];
  topProcesses: ServerProcessInfo[];
  containers: ServerContainerInfo[];
  error?: string;
}

export interface WebsiteConfig {
  id: string;
  name: string;
  url: string;
  provider: string;
  vercelCwd?: string;
  checkPaths: string[];
  clarityProjectId?: string;
  clarityUrl?: string;
  gscUrl?: string;
  bingUrl?: string;
  vercelUrl?: string;
  note: string;
}

export interface WebsitePathProbe {
  path: string;
  url: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  cacheStatus?: string;
  error?: string;
}

export interface WebsiteSslInfo {
  valid: boolean;
  validTo?: string;
  daysRemaining?: number;
  issuer?: string;
  error?: string;
}

export interface WebsiteVercelHourlyPoint {
  timestamp: string;
  allow: number;
  deny: number;
}

export interface WebsiteVercelFirewallData {
  available: boolean;
  fetchedAt: string;
  firewallEnabled?: boolean;
  attackMode?: boolean;
  periodStart?: string;
  periodEnd?: string;
  allowTotal: number;
  denyTotal: number;
  attacksMitigated: number;
  activeRules: Array<{
    id: string;
    name: string;
    active: boolean;
    description?: string;
  }>;
  topRules: Array<{
    id: string;
    name: string;
    total: number;
  }>;
  hourlySeries: WebsiteVercelHourlyPoint[];
  archivedHourly?: WebsiteVercelHourlyPoint[];
  archivedTotals?: {
    allow: number;
    deny: number;
    hoursRecorded: number;
    daysRecorded: number;
    since?: string;
  };
  error?: string;
}

export interface WebsiteClarityWindowData {
  fetchedAt: string;
  numOfDays: number;
  totalSessions: number;
  distinctUsers: number;
  pagesPerSession: number;
  scrollDepthPct?: number;
  deadClickSessions: number;
  rageClickSessions: number;
  quickbackSessions: number;
  topCountries: Array<{ name: string; sessions: number }>;
  topDevices: Array<{ name: string; sessions: number }>;
  error?: string;
}

export interface WebsiteClarityDailyRecord {
  date: string;
  fetchedAt: string;
  totalSessions: number;
  distinctUsers: number;
  pagesPerSession: number;
  deadClickSessions: number;
  rageClickSessions: number;
  quickbackSessions: number;
}

export interface WebsiteClaritySummary extends WebsiteClarityWindowData {
  byWindow?: Partial<Record<'1' | '2' | '3', WebsiteClarityWindowData>>;
  dailyArchive?: WebsiteClarityDailyRecord[];
}

export interface WebsiteSearchDailyPoint {
  date: string;
  clicks: number;
  impressions: number;
  ctrPct?: number;
  position?: number;
}

export interface WebsiteBingSummary {
  fetchedAt: string;
  siteUrl: string;
  totalClicks: number;
  totalImpressions: number;
  allTimeClicks?: number;
  allTimeImpressions?: number;
  indexedPages?: number;
  crawlErrors?: number;
  topQueries: Array<{ query: string; clicks: number; impressions: number; avgPosition?: number }>;
  dailySeries?: WebsiteSearchDailyPoint[];
  error?: string;
}

export interface WebsiteGscWindowData {
  fetchedAt: string;
  siteUrl: string;
  numOfDays: number;
  totalClicks: number;
  totalImpressions: number;
  avgCtrPct: number;
  avgPosition: number;
  topQueries: Array<{ query: string; clicks: number; impressions: number; ctrPct: number; position: number }>;
  topPages: Array<{ page: string; clicks: number; impressions: number }>;
  dailySeries?: WebsiteSearchDailyPoint[];
  error?: string;
}

export interface WebsiteGscSummary extends WebsiteGscWindowData {
  byWindow?: Partial<Record<'7' | '28' | '90' | '480', WebsiteGscWindowData>>;
}

export interface WebsiteSnapshot {
  siteId: string;
  checkedAt: string;
  online: boolean;
  avgLatencyMs: number;
  healthyPaths: number;
  totalPaths: number;
  ssl?: WebsiteSslInfo;
  paths: WebsitePathProbe[];
  vercel?: WebsiteVercelFirewallData;
  clarity?: WebsiteClaritySummary;
  bing?: WebsiteBingSummary;
  gsc?: WebsiteGscSummary;
}

export interface WebsiteIntegrationsStatus {
  clarityConfigured: boolean;
  clarityDailyUsed: number;
  clarityDailyLimit: number;
  clarityQuotaDate: string;
  bingConfigured: boolean;
  gscConfigured: boolean;
  envFilePath: string;
}

export type MemoColor = 'default' | 'amber' | 'sky' | 'emerald' | 'rose' | 'violet';

export interface MemoItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  color: MemoColor;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoreData {
  version: number;
  settings: DashboardSettings;
  appMeta: Record<string, AppMeta>;
  pinnedPaths: PinnedPath[];
  skillMeta: Record<string, SkillMeta>;
  mcpMeta?: Record<string, McpServerMeta>;
  bookmarkMeta: Record<string, BookmarkMeta>;
  customBookmarks: CustomBookmark[];
  servers: ServerConfig[];
  websites: WebsiteConfig[];
  accounts: AccountRecord[];
  socialAccounts: SocialAccount[];
  githubAccountMeta: Record<string, GithubAccountMeta>;
  workflows: MethodWorkflowItem[];
  memos: MemoItem[];
  tasks: TaskItem[];
  plans: PlanItem[];
  projects: ProjectProgress[];
}

export type LocalServiceSafety = 'safe_dev' | 'caution' | 'protected';

export type LocalServiceCategory =
  | 'dev_server'
  | 'mcp_agent'
  | 'local_ai_db'
  | 'heavy_script'
  | 'system_app';

export interface LocalServicePort {
  port: number;
  host: string;
  scope: 'local' | 'public';
}

export interface LocalServiceItem {
  pid: number;
  ppid: number;
  uid: number;
  name: string;
  framework: string;
  projectName: string;
  cwd: string;
  command: string;
  ports: LocalServicePort[];
  memoryMb: number;
  cpuPercent: number;
  elapsed: string;
  safety: LocalServiceSafety;
  safetyReason: string;
  category: LocalServiceCategory;
  previewUrl?: string;
}

export interface LocalDockerContainer {
  id: string;
  name: string;
  image: string;
  status: string;
  ports: string;
}

export interface LocalHostSummary {
  cpuCores: number;
  loadAvg: [string, string, string];
  memTotalGb: number;
  memUsedGb: number;
  memPercent: number;
  devServiceCount: number;
  devMemoryMb: number;
  cautionCount: number;
  cautionMemoryMb: number;
  protectedCount: number;
  dockerAvailable: boolean;
  dockerRunningCount: number;
  checkedAt: string;
}

export interface LocalServicesSnapshot {
  host: LocalHostSummary;
  services: LocalServiceItem[];
  dockerContainers: LocalDockerContainer[];
}

export interface StopLocalServiceTarget {
  pid: number;
  expectedCommand: string;
  force?: boolean;
}

export interface StopLocalServiceResult {
  pid: number;
  ok: boolean;
  stillAlive?: boolean;
  freedMemoryMb?: number;
  stoppedPids?: number[];
  signal?: 'SIGTERM' | 'SIGKILL';
  message: string;
}

export type AiSourceTool =
  | 'antigravity'
  | 'codex'
  | 'claude'
  | 'cursor'
  | 'workbuddy'
  | 'openclaw'
  | (string & {});
export type AiProjectStage = 'active' | 'recent' | 'dormant';

export type AiProjectDomainCategory = string;

export interface AiProjectConversation {
  id: string;
  source: AiSourceTool;
  title: string;
  preview: string;
  updatedAt: string;
  stepCount?: number;
  hasPlan?: boolean;
  hasWalkthrough?: boolean;
}

export interface AiProjectGitInfo {
  branch: string;
  lastCommitHash: string;
  lastCommitDate: string;
  lastCommitSubject: string;
  dirtyCount: number;
}

export interface AiProjectChecklistProgress {
  done: number;
  total: number;
  percent: number;
  sourceFile: string;
}

export interface AiDiscoveredProject {
  id: string;
  name: string;
  path: string;
  category?: AiProjectDomainCategory;
  existsOnDisk: boolean;
  isScratch: boolean;
  stage: AiProjectStage;
  stageLabel: string;
  lastActiveAt: string;
  totalConversations: number;
  countsBySource: Record<AiSourceTool, number>;
  latestSummary: string;
  recentConversations: AiProjectConversation[];
  artifacts: {
    plans: number;
    walkthroughs: number;
    latestWalkthroughTitle?: string;
  };
  checklist?: AiProjectChecklistProgress;
  git?: AiProjectGitInfo;
}

export interface AiProjectSourceSummary {
  id: string;
  label: string;
  color: AgentSourceColor;
  available: boolean;
  count: number;
  driver?: AgentAdapterDriver;
  rootPath?: string;
}

export interface AiProjectsSnapshot {
  scannedAt: string;
  disabledByPermission?: boolean;
  totals: {
    projects: number;
    activeProjects: number;
    recentProjects: number;
    dormantProjects: number;
    antigravityConversations: number;
    codexThreads: number;
    claudeSessions: number;
    totalConversations?: number;
    bySource?: Record<string, number>;
  };
  sourcesAvailable: Record<string, boolean>;
  sources?: AiProjectSourceSummary[];
  projects: AiDiscoveredProject[];
}

export interface VaultCapabilities {
  passwordsApp: boolean;
  keychainAccess: boolean;
  onePassword: boolean;
  bitwarden: boolean;
}

export type ApiVaultOwner = 'personal' | 'company' | 'shared';

export type ApiVaultCategory =
  | 'AI 大模型'
  | '生图与音视频'
  | '云主机与存储'
  | '代码与监控';

export interface ApiVaultItem {
  id: string;
  name: string;
  path: string;
  kind: 'dir' | 'file';
  owner: ApiVaultOwner;
  category: ApiVaultCategory;
  fileCount: number;
  files: string[];
  credentialBadges: string[];
  docFilePath?: string;
  updatedAt: string;
}

export interface ApiVaultSnapshot {
  rootPath: string;
  sourceFound: boolean;
  disabledByPermission?: boolean;
  scannedAt: string;
  totalItems: number;
  items: ApiVaultItem[];
}

export type DeepSeekModelId = 'deepseek-chat' | 'deepseek-reasoner';

export interface AiTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostRmb: number;
}

export interface AiIntegrationStatus {
  deepseekConfigured: boolean;
  defaultModel: DeepSeekModelId;
  providerLabel?: string;
  baseUrl?: string;
  chatModel?: string;
  reasoningModel?: string;
  source?: 'ui_config' | 'env_local' | 'none';
  usageDate: string;
  callsToday: number;
  tokensToday: number;
  estimatedCostTodayRmb: number;
}

export interface AiProjectSuggestion {
  title: string;
  detail: string;
  priority: TaskPriority;
}

export interface AiProjectSummary {
  projectPath: string;
  projectName: string;
  generatedAt: string;
  model: DeepSeekModelId;
  headline: string;
  recentWork: string[];
  currentStatus: string;
  risks: string[];
  suggestions: AiProjectSuggestion[];
  usage: AiTokenUsage;
}

export interface DailyDigestActionItem {
  tag: string;
  title: string;
  detail: string;
}

export interface DailyDigestSection {
  title: string;
  category: string;
  categoryName: string;
  rawMd: string;
  linksCount: number;
}

export interface DailyDigestIssueSummary {
  id: string;
  date: string;
  weekday: string;
  filename: string;
  filePath: string;
  title: string;
  positioning?: string;
  actionCount: number;
  sectionCount: number;
  charCount: number;
  preview: string;
  actionPreview: string[];
}

export interface DailyDigestAiBrief {
  issueId: string;
  generatedAt: string;
  model: DeepSeekModelId;
  headline: string;
  keySignals: string[];
  relevanceToMyWork: string[];
  recommendedActions: AiProjectSuggestion[];
  usage: AiTokenUsage;
}

export interface DailyDigestIssueDetail extends DailyDigestIssueSummary {
  goal?: string;
  sections: DailyDigestSection[];
  actionItems: DailyDigestActionItem[];
  rawMarkdown: string;
  aiBrief?: DailyDigestAiBrief;
}

export interface DailyDigestSnapshot {
  sourceDir: string;
  sourceFound: boolean;
  mode?: DailyDigestConfig['mode'];
  builtinDir?: string;
  externalDir?: string;
  scannedAt: string;
  totalIssues: number;
  latestDate: string;
  issues: DailyDigestIssueSummary[];
  config?: DailyDigestConfig;
  localCliAgents?: LocalCliAgentInfo[];
}

// ---------------- Weekly Work Summary ----------------
export type WeeklySummaryMissedPolicy = 'banner_only';

export interface WeeklySummaryScheduleConfig {
  enabled: boolean;
  dayOfWeek: number;
  hour: number;
  minute: number;
  timezone: string;
  model: DeepSeekModelId;
  lookbackDays: number;
  missedWindowPolicy: WeeklySummaryMissedPolicy;
}

export type WeeklySummaryTriggerSource = 'scheduled' | 'manual';

export type WeeklySummaryRunPhase =
  | 'scanning'
  | 'generating'
  | 'saving'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface WeeklySummaryRunRecord {
  id: string;
  slotKey: string;
  targetDate: string;
  trigger: WeeklySummaryTriggerSource;
  model: DeepSeekModelId;
  phase: WeeklySummaryRunPhase;
  startedAt: string;
  finishedAt?: string;
  streamedChars?: number;
  reportPath?: string;
  stats?: {
    activeConvs: number;
    mainConvs: number;
    userInputs: number;
    artifacts: number;
    scratchFiles: number;
  };
  usage?: AiTokenUsage;
  error?: string;
}

export interface WeeklySummaryMissedSlot {
  slotKey: string;
  scheduledAt: string;
  label: string;
}

export interface WeeklySummaryActionItem {
  priority: TaskPriority;
  area: string;
  title: string;
  detail: string;
}

export interface WeeklySummarySection {
  title: string;
  shortTitle: string;
  rawMd: string;
}

export interface WeeklySummaryIssueSummary {
  id: string;
  date: string;
  weekday: string;
  filename: string;
  filePath: string;
  title: string;
  sectionCount: number;
  actionCount: number;
  charCount: number;
  preview: string;
  updatedAt: string;
  generatedByStillwater?: boolean;
  model?: DeepSeekModelId;
  trigger?: WeeklySummaryTriggerSource;
  usage?: AiTokenUsage;
}

export interface WeeklySummaryIssueDetail extends WeeklySummaryIssueSummary {
  sections: WeeklySummarySection[];
  actionItems: WeeklySummaryActionItem[];
  rawMarkdown: string;
}

export interface WeeklySummarySnapshot {
  sourceDir: string;
  sourceFound: boolean;
  scannedAt: string;
  totalReports: number;
  latestDate: string;
  reports: WeeklySummaryIssueSummary[];
  schedule: WeeklySummaryScheduleConfig;
  nextRunAt: string | null;
  missedSlot: WeeklySummaryMissedSlot | null;
  activeRun: WeeklySummaryRunRecord | null;
  recentRuns: WeeklySummaryRunRecord[];
}

export interface DailyExecutiveBrief {
  date: string;
  generatedAt: string;
  model: DeepSeekModelId;
  headline: string;
  topFocus: Array<{
    title: string;
    reason: string;
    priority: TaskPriority;
    source: string;
  }>;
  digestHighlights: string[];
  watchouts: string[];
  usage: AiTokenUsage;
}

export type GithubAccountSource = 'gh' | 'osxkeychain';

export interface GithubAccountMeta {
  label?: string;
  gitName?: string;
  gitEmail?: string;
  note?: string;
}

export interface GithubRepoLocalMatch {
  path: string;
  folderName: string;
  branch: string;
  dirtyCount: number;
  lastCommitAt?: string;
  lastCommitSubject?: string;
  localGitUserName?: string;
  localGitUserEmail?: string;
  hasEmbeddedCredential?: boolean;
  readonlyProtected?: boolean;
}

export interface GithubRepoPermissions {
  admin: boolean;
  maintain: boolean;
  push: boolean;
  triage: boolean;
  pull: boolean;
}

export interface GithubRepoItem {
  id: number;
  accountLogin: string;
  ownerLogin: string;
  name: string;
  fullName: string;
  description: string;
  htmlUrl: string;
  cloneUrl: string;
  private: boolean;
  archived: boolean;
  fork: boolean;
  defaultBranch: string;
  language: string;
  stargazersCount: number;
  forksCount: number;
  openIssuesCount: number;
  sizeKb: number;
  pushedAt: string;
  updatedAt: string;
  relation: 'owner' | 'collaborator' | 'org';
  permissions: GithubRepoPermissions;
  localMatches: GithubRepoLocalMatch[];
}

export interface GithubAccountSummary {
  login: string;
  id: number | null;
  name: string;
  email: string;
  avatarUrl: string;
  htmlUrl: string;
  sources: GithubAccountSource[];
  ghActive: boolean;
  gitEffective: boolean;
  authState: 'ok' | 'error';
  authError?: string;
  scopes: string[];
  gitProtocol: string;
  repoCount: number;
  privateRepoCount: number;
  publicRepoCount: number;
  ownedRepoCount: number;
  collaboratorRepoCount: number;
  localClonedCount: number;
  recentActive7dCount: number;
  totalStars: number;
  meta: GithubAccountMeta;
}

export interface UnlinkedLocalGithubRepo {
  ownerLogin: string;
  repoName: string;
  fullName: string;
  localPath: string;
  folderName: string;
  branch: string;
  dirtyCount: number;
  lastCommitAt?: string;
  hasEmbeddedCredential?: boolean;
  readonlyProtected?: boolean;
}

export interface GithubGlobalGitStatus {
  ghInstalled: boolean;
  ghVersion: string;
  ghActiveLogin: string | null;
  gitEffectiveLogin: string | null;
  credentialHelperMode: 'gh' | 'osxkeychain' | 'other';
  credentialHelpers: string[];
  gitUserName: string;
  gitUserEmail: string;
  hasIdentityWarning: boolean;
  warningMessage?: string;
}

export interface GithubAccountsSnapshot {
  checkedAt: string;
  fromCache: boolean;
  disabledByPermission?: boolean;
  workspaceRoot: string;
  gitStatus: GithubGlobalGitStatus;
  accounts: GithubAccountSummary[];
  repos: GithubRepoItem[];
  unlinkedLocalRepos: UnlinkedLocalGithubRepo[];
}

// ---------------- M1: Personal Info & Memory ----------------
export type PersonalMemorySource = 'vault' | 'ai_tool' | 'mounted';

export interface PersonalMemoryMount {
  id: string;
  label: string;
  path: string;
}

export interface PersonalMemoryDocSummary {
  id: string;
  slug: string;
  title: string;
  category: string;
  source: PersonalMemorySource;
  sourceLabel: string;
  path: string;
  editable: boolean;
  pinnedForAi: boolean;
  tags: string[];
  preview: string;
  charCount: number;
  updatedAt: string;
}

export interface PersonalMemoryDocDetail extends PersonalMemoryDocSummary {
  content: string;
}

export interface PersonalMemorySnapshot {
  vaultDir: string;
  scannedAt: string;
  mounts: PersonalMemoryMount[];
  totals: {
    all: number;
    vault: number;
    aiTool: number;
    mounted: number;
    pinnedForAi: number;
  };
  docs: PersonalMemoryDocSummary[];
}

// ---------------- M2: API Relay & Model Price Monitor ----------------
export type RelayProtocol =
  | 'deepseek'
  | 'openrouter'
  | 'zhihe'
  | 'starlink'
  | 'sub2api'
  | 'byy'
  | 'juhaozhen'
  | 'newapi'
  | 'elevenlabs'
  | 'generic_openai';

export type RelayCapabilityStatus =
  | 'live'
  | 'needs_access_token'
  | 'manual'
  | 'unsupported';

export type RelayPricingType = 'token' | 'per_call';

export interface RelayModelGroupPrice {
  name: string;
  ratio?: number;
  description?: string;
  inputRmbPerM?: number;
  outputRmbPerM?: number;
  perCallRmb?: number;
  rawInputPrice?: number;
  rawOutputPrice?: number;
  rawPerCallPrice?: number;
}

export interface RelayModelPrice {
  modelId: string;
  variant?: string;
  providerId: string;
  providerName: string;
  pricingType: RelayPricingType;
  inputRmbPerM?: number;
  outputRmbPerM?: number;
  perCallRmb?: number;
  perSecondRmb?: number;
  priceUnit?: string;
  rawCurrency?: 'USD' | 'CNY' | 'QUOTA';
  rawInputPrice?: number;
  rawOutputPrice?: number;
  rawPerCallPrice?: number;
  source: 'live' | 'official_table' | 'manual';
  groupName?: string;
  /** 当前这条报价折算时实际乘过的分组倍率（用于前端切换分组时精准按比例重算） */
  appliedGroupRatio?: number;
  groups?: RelayModelGroupPrice[];
  description?: string;
  vendor?: string;
  tags?: string[];
  endpoints?: string[];
}

export interface RelayUsageDay {
  date: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  costRmb: number;
}

export interface RelayUsageByModel {
  modelId: string;
  requests: number;
  tokens: number;
  costRmb: number;
}

export interface RelayKeySummary {
  id: string;
  label: string;
  source: 'discovered' | 'manual';
  fingerprint: string;
  isPrimary: boolean;
}

export interface RelayKeyProbeSnapshot {
  keyId: string;
  label: string;
  fingerprint: string;
  isPrimary: boolean;
  reachable: boolean;
  balanceRmb?: number | null;
  usedRmb?: number | null;
  rawBalanceDisplay?: string;
  rawUsedDisplay?: string;
  usageRequests?: number | null;
  error?: string;
}

export interface RelayProviderConfig {
  id: string;
  name: string;
  protocol: RelayProtocol;
  baseUrl: string;
  consoleUrl: string;
  docsUrl?: string;
  balanceGuide?: string;
  source: 'discovered_skill' | 'discovered_vault' | 'discovered_env' | 'discovered_bookmark' | 'manual';
  sourceDetail: string;
  keyConfigured: boolean;
  keyFingerprint: string;
  keys?: RelayKeySummary[];
  hasAccessToken: boolean;
  userId?: string;
  rmbPerUsdQuota: number;
  lowBalanceThresholdRmb: number;
  manualModels?: Array<{
    modelId: string;
    pricingType: RelayPricingType;
    inputRmbPerM?: number;
    outputRmbPerM?: number;
    perCallRmb?: number;
  }>;
  note: string;
  enabled: boolean;
}

export interface RelayProviderProbeSnapshot {
  providerId: string;
  checkedAt: string;
  reachable: boolean;
  latencyMs: number;
  capabilities: {
    balance: RelayCapabilityStatus;
    models: RelayCapabilityStatus;
    pricing: RelayCapabilityStatus;
    usage: RelayCapabilityStatus;
  };
  balanceRmb: number | null;
  usedRmb: number | null;
  totalRmb: number | null;
  rawBalanceDisplay: string;
  rawUsedDisplay?: string;
  detectedDocsUrl?: string;
  detectedRateRmbPerUsd?: number;
  modelCount: number;
  models: string[];
  modelPrices: RelayModelPrice[];
  groupRatios?: Record<string, number>;
  keySnapshots?: RelayKeyProbeSnapshot[];
  usageSummary?: {
    periodLabel: string;
    totalRequests: number;
    totalTokens: number;
    totalCostRmb: number;
    byDay: RelayUsageDay[];
    byModel: RelayUsageByModel[];
  };
  error?: string;
}

export interface RelayProviderWithSnapshot {
  config: RelayProviderConfig;
  snapshot: RelayProviderProbeSnapshot | null;
}

export interface RelayMonitorPayload {
  discoveredAt: string;
  disabledByPermission?: boolean;
  providers: RelayProviderWithSnapshot[];
  totals: {
    providerCount: number;
    probedCount: number;
    healthyCount: number;
    lowBalanceCount: number;
    totalBalanceRmb: number;
    uniqueModelCount: number;
  };
}

// ---------------- M3: Global AI Assistant ----------------
export type AiAssistantScope =
  | 'bookmarks'
  | 'personal_memory'
  | 'experts'
  | 'memos'
  | 'tasks_projects'
  | 'ai_projects'
  | 'daily_digest'
  | 'relays'
  | 'social_accounts'
  | 'assets_skills'
  | 'accounting'
  | 'ops_weather';

export interface AiAssistantCitation {
  module: ModuleId;
  moduleLabel: string;
  title: string;
  snippet?: string;
  expertId?: string;
  articleId?: string;
}

export interface AiAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  createdAt: string;
  model?: DeepSeekModelId;
  mentionedExperts?: Array<{
    id: string;
    name: string;
    isAll?: boolean;
  }>;
  citations?: AiAssistantCitation[];
  retrievalMeta?: ExpertRetrievalMeta;
  suggestedTasks?: Array<{
    title: string;
    priority: TaskPriority;
    detail: string;
  }>;
  suggestedMemory?: {
    title: string;
    content: string;
  };
  proposedActions?: AiAssistantProposedAction[];
  usage?: AiTokenUsage;
}

export interface AiAssistantProposedAction {
  id: string;
  kind: 'create_task' | 'create_memo' | 'create_bookmark' | 'create_memory';
  label: string;
  payload: Record<string, unknown>;
}

export interface AiAssistantSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AiAssistantMessage[];
}

// ---------------- External AI Read-Only Gateway & MCP ----------------
export type ExternalAiScope =
  | 'personal_memory'
  | 'tasks_projects'
  | 'daily_digest'
  | 'ai_projects'
  | 'relays'
  | 'bookmarks'
  | 'skills_assets'
  | 'social_accounts'
  | 'write_organize';

export interface ExternalAiScopeMeta {
  id: ExternalAiScope;
  label: string;
  description: string;
}

export interface ExternalAiTokenSummary {
  id: string;
  name: string;
  prefix: string;
  scopes: ExternalAiScope[];
  enabled: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  callCount: number;
}

export interface ExternalAiConfigResponse {
  httpEnabled: boolean;
  mcpAllowedScopes: ExternalAiScope[];
  availableScopes: ExternalAiScopeMeta[];
  tokens: ExternalAiTokenSummary[];
  httpBaseUrl: string;
  openApiUrl: string;
  mcpScriptPath: string;
  mcpConfigSnippet: string;
}

export interface ExternalAiCreatedTokenResponse {
  token: ExternalAiTokenSummary;
  plaintextToken: string;
}

// ---------------- Local Usage Telemetry ----------------
export type UsageEventType = 'module_view' | 'module_duration' | 'feature_action';

export interface UsageEventInput {
  type: UsageEventType;
  moduleId?: ModuleId | string;
  actionId?: string;
  label?: string;
  durationMs?: number;
  ts?: string;
}

export interface UsageEventRecord {
  type: UsageEventType;
  moduleId?: string;
  actionId?: string;
  label?: string;
  durationMs?: number;
  ts: string;
}

export type UsageStatsRange = 'today' | '7d' | '30d' | 'all';

export interface UsageModuleStat {
  moduleId: string;
  label: string;
  views: number;
  durationMs: number;
  actions: number;
  sharePct: number;
  lastUsedAt: string | null;
}

export interface UsageActionStat {
  actionId: string;
  label: string;
  moduleId?: string;
  count: number;
  lastUsedAt: string | null;
}

export interface UsageDailyPoint {
  date: string; // YYYY-MM-DD (local)
  views: number;
  actions: number;
  durationMs: number;
}

export interface UsageStatsReport {
  enabled: boolean;
  range: UsageStatsRange;
  storagePath: string;
  firstRecordedAt: string | null;
  lastRecordedAt: string | null;
  totals: {
    views: number;
    actions: number;
    durationMs: number;
    activeDays: number;
    usedModuleCount: number;
  };
  modules: UsageModuleStat[];
  unusedModuleIds: string[];
  topActions: UsageActionStat[];
  dailyTrend: UsageDailyPoint[];
  recentEvents: UsageEventRecord[];
}

// ---------------- Experts Knowledge Base (专家智库) ----------------
export type ExpertContentKind = 'article' | 'knowledge' | 'prompt';
export type ExpertHighlightColor = 'yellow' | 'green' | 'blue' | 'pink';

export interface ExpertAnnotationItem {
  id: string;
  quote: string;
  contextPrefix?: string;
  contextSuffix?: string;
  note: string;
  color: ExpertHighlightColor;
  createdAt: string;
  updatedAt: string;
}

export interface ExpertArticleAnnotations {
  articleId: string;
  summaryNote: string;
  items: ExpertAnnotationItem[];
  updatedAt: string;
}

export interface ExpertAiHighlightCandidate {
  tempId: string;
  quote: string;
  contextPrefix?: string;
  contextSuffix?: string;
  note: string;
  color: ExpertHighlightColor;
  matchedInSource: boolean;
  alreadyAnnotated: boolean;
}

export interface ExpertAiHighlightsResponse {
  articleId: string;
  model: DeepSeekModelId;
  usage: AiTokenUsage;
  candidates: ExpertAiHighlightCandidate[];
  truncated: boolean;
}

export interface ExpertAiSummaryResult {
  oneLiner: string;
  keyPoints: string[];
  actionItems: string[];
}

export interface ExpertAiSummaryResponse {
  articleId: string;
  model: DeepSeekModelId;
  usage: AiTokenUsage;
  summary: ExpertAiSummaryResult;
  truncated: boolean;
}

export type ExpertRagMode = 'hybrid' | 'fts5_only';

export interface ExpertAgenticStep {
  id: string;
  tool: 'search_expert_kb' | 'read_article_section' | 'list_expert_articles';
  label: string;
  detail?: string;
  status: 'running' | 'done';
  latencyMs?: number;
  addedPassages?: number;
}

export interface ExpertRetrievalMeta {
  mode: ExpertRagMode;
  latencyMs: number;
  scannedDocs: number;
  candidateChunks: number;
  selectedPassages: number;
  ftsHits: number;
  vectorHits: number;
  embeddingModel?: string;
  agenticSteps?: ExpertAgenticStep[];
  historyCompacted?: boolean;
}

export interface ExpertRagIndexStatus {
  mode: ExpertRagMode;
  embeddingProvider: 'ollama' | 'openai_compatible' | 'none';
  embeddingModel: string;
  embeddingAvailable: boolean;
  totalDocs: number;
  indexedDocs: number;
  totalChunks: number;
  embeddedChunks: number;
  indexing: boolean;
  progressPct: number;
  progressMessage: string;
  dbSizeBytes: number;
  lastSyncedAt: string | null;
  lastError?: string;
}

export interface ExpertChatCitation {
  articleId: string;
  expertId: string;
  expertName: string;
  title: string;
  snippet: string;
  sectionPath?: string;
}

export interface ExpertChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  createdAt: string;
  model?: DeepSeekModelId;
  citations?: ExpertChatCitation[];
  retrievalMeta?: ExpertRetrievalMeta;
  usage?: AiTokenUsage;
}

export interface ExpertChatSession {
  expertId: string;
  messages: ExpertChatMessage[];
  updatedAt: string;
}

export type ExpertArticleChatContextMode = 'full_article' | 'article_rag';

export interface ExpertArticleChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  quotedText?: string;
  createdAt: string;
  model?: DeepSeekModelId;
  contextMode?: ExpertArticleChatContextMode;
  includeRelatedArticles?: boolean;
  citations?: ExpertChatCitation[];
  retrievalMeta?: ExpertRetrievalMeta;
  usage?: AiTokenUsage;
}

export interface ExpertArticleChatSession {
  articleId: string;
  expertId: string;
  messages: ExpertArticleChatMessage[];
  updatedAt: string;
}

export interface ExpertProfile {
  id: string;
  name: string;
  handle?: string;
  avatarUrl?: string;
  domain: string;
  bio: string;
  tags: string[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExpertArticleMeta {
  id: string;
  expertId: string;
  kind: ExpertContentKind;
  title: string;
  sourceUrl: string;
  sourceAuthor?: string;
  publishedAt?: string;
  tags: string[];
  pinned: boolean;
  charCount: number;
  annotationCount?: number;
  preview: string;
  filePath: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExpertArticleDetail extends ExpertArticleMeta {
  content: string;
}

export interface ExpertsSnapshot {
  expertsDir: string;
  experts: ExpertProfile[];
  articles: ExpertArticleMeta[];
  totals: {
    experts: number;
    articles: number;
  };
}

// ============================================================================
// Personal Accounting / Multi-Source Finance Ledger (个人记账)
// ============================================================================

export type AccountingSource = 'alipay' | 'wechat' | 'cmb' | 'abc' | 'manual';

export type AccountingRole =
  | 'expense'
  | 'income'
  | 'refund'
  | 'transfer'
  | 'duplicate_channel'
  | 'ignored';

export interface AccountingImportBatch {
  id: string;
  source: AccountingSource;
  accountLabel: string;
  fileName: string;
  importedAt: string;
  dateStart: string;
  dateEnd: string;
  rawCount: number;
  addedCount: number;
  skippedCount: number;
  latestBalance?: number | null;
  balanceChecked?: boolean;
}

export interface AccountingTransactionOverride {
  role?: AccountingRole;
  category?: string;
  note?: string;
  counterparty?: string;
  item?: string;
}

export type AccountingLiabilityKind =
  | 'installment_loan'
  | 'credit_card'
  | 'credit_line'
  | 'other';

export interface AccountingLiability {
  id: string;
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
  status: 'active' | 'paid_off';
  note?: string;
  updatedAt: string;
}

export type AccountingAssetKind =
  | 'fund'
  | 'cash_wealth'
  | 'stock'
  | 'deposit'
  | 'other';

export interface AccountingAssetValuationPoint {
  date: string;
  balance: number;
  ytdProfit?: number;
}

export interface AccountingAsset {
  id: string;
  name: string;
  platform: string;
  kind: AccountingAssetKind;
  balance: number;
  ytdProfit?: number;
  ytdReturnPct?: number;
  dailyChange?: number;
  riskLevel?: 'low' | 'medium' | 'high';
  note?: string;
  updatedAt: string;
  history: AccountingAssetValuationPoint[];
}

export interface AccountingContractInstallment {
  period: number;
  dueDate: string;
  coverageStart: string;
  coverageEnd: string;
  grossRent: number;
  freeRentDeduction: number;
  netAmount: number;
  status: 'received' | 'upcoming' | 'overdue';
  receivedDate?: string;
  linkedTxId?: string;
}

export interface AccountingIncomeContract {
  id: string;
  title: string;
  contractNo?: string;
  counterparty: string;
  propertyLabel: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  paymentCycle: string;
  freeRentMonths: number;
  totalContractAmount: number;
  receivedAmount: number;
  remainingAmount: number;
  avgMonthlyNet: number;
  receivingAccount?: string;
  annualCostNote?: string;
  pdfFileName?: string;
  status: 'active' | 'ended';
  schedule: AccountingContractInstallment[];
  note?: string;
  updatedAt: string;
}

export interface AccountingDiagnosticAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info' | 'positive';
  title: string;
  detail: string;
  metric?: string;
  actionHint?: string;
}

export interface AccountingRecurringDrain {
  merchant: string;
  category: string;
  months: number;
  count: number;
  totalAmount: number;
  monthlyAvg: number;
}

export interface AccountingLocalDiagnostics {
  healthScore: number;
  healthLabel: '稳健' | '留意' | '承压';
  assetsVsLiabilities: {
    savingsBalance: number;
    investmentAssetsTotal: number;
    investmentYtdProfit: number;
    totalFinancialAssets: number;
    totalLiabilities: number;
    loanPrincipalRemaining: number;
    creditCardUnbilled: number;
    netCashPosition: number;
    netFinancialWorth: number;
    annualLoanInterestRemaining: number;
    monthlyDebtService: number;
    fundNetInflowRecent: number;
    fundNetInflowTotal: number;
    monthlyBaseSalaryAvg: number;
    monthlyContractIncomeAvg: number;
    monthlySteadyInflow: number;
    contractRemainingTotal: number;
    nextContractPayout?: {
      title: string;
      dueDate: string;
      amount: number;
      daysUntil: number;
    };
  };
  baselineMetrics: {
    regularMonthlyExpense: number;
    bigTicketTotal: number;
    bigTicketCount: number;
    recent3mAvgExpense: number;
    prior3mAvgExpense: number;
    spendingTrendPct: number | null;
    fixedMonthlyCommitments: number;
    salaryCoverageRatio: number | null;
  };
  alerts: AccountingDiagnosticAlert[];
  recurringDrains: AccountingRecurringDrain[];
}

export interface AccountingAiAdviceSection {
  title: string;
  severity: 'critical' | 'warning' | 'info' | 'positive';
  findings: string[];
  actions: string[];
}

export interface AccountingAiQuickWin {
  title: string;
  estimatedMonthlySave: number;
  how: string;
}

export interface AccountingAiAdviceReport {
  id: string;
  createdAt: string;
  scopeMonth: string; // 'all' | 'YYYY-MM'
  focusPrompt?: string;
  model: DeepSeekModelId;
  score: number;
  summary: string;
  sections: AccountingAiAdviceSection[];
  quickWins: AccountingAiQuickWin[];
  budgetRecommendation: {
    suggestedMonthlyBudget: number;
    rationale: string;
  };
  usage?: AiTokenUsage;
}

export interface AccountingTransaction {
  id: string;
  source: AccountingSource;
  accountLabel: string;
  occurredAt: string;
  date: string;
  month: string;
  rawDirection: 'out' | 'in' | 'neutral';
  amount: number;
  balanceAfter?: number | null;
  counterparty: string;
  item: string;
  paymentMethod: string;
  rawCategory: string;
  rawStatus: string;
  externalId: string;
  merchantOrderId?: string;
  role: AccountingRole;
  roleReason: string;
  linkedTxId?: string;
  category: string;
  note: string;
  batchId: string;
  manualOverride?: AccountingTransactionOverride;
}

export interface AccountingStoreData {
  version: 1;
  updatedAt: string;
  monthlyBudget: number;
  batches: AccountingImportBatch[];
  transactions: AccountingTransaction[];
  assets?: AccountingAsset[];
  incomeContracts?: AccountingIncomeContract[];
  liabilities?: AccountingLiability[];
  aiAdviceHistory?: AccountingAiAdviceReport[];
}

export interface AccountingMonthlyPoint {
  month: string;
  grossExpense: number;
  refundOffset: number;
  netExpense: number;
  income: number;
  netCashflow: number;
  txCount: number;
}

export interface AccountingCategoryStat {
  category: string;
  amount: number;
  count: number;
  share: number;
}

export interface AccountingSourceStat {
  source: AccountingSource;
  label: string;
  rawCount: number;
  netExpense: number;
  income: number;
  refundOffset: number;
  transferCount: number;
  duplicateCount: number;
  latestBalance?: number | null;
  dateStart?: string;
  dateEnd?: string;
}

export interface AccountingMerchantStat {
  merchant: string;
  amount: number;
  count: number;
  category: string;
  sources: AccountingSource[];
}

export interface AccountingSnapshot {
  updatedAt: string;
  monthlyBudget: number;
  dateRange: {
    start: string;
    end: string;
  };
  summary: {
    totalRows: number;
    grossExpense: number;
    refundOffset: number;
    netExpense: number;
    totalIncome: number;
    netCashflow: number;
    savingsRate: number;
    avgMonthlyExpense: number;
    expenseCount: number;
    incomeCount: number;
    refundCount: number;
    transferCount: number;
    transferAmount: number;
    duplicateCount: number;
    duplicateAmount: number;
    ignoredCount: number;
  };
  bankBalances: Array<{
    source: AccountingSource;
    accountLabel: string;
    balance: number;
    asOfDate: string;
    balanceChecked: boolean;
  }>;
  monthlySeries: AccountingMonthlyPoint[];
  expenseCategories: AccountingCategoryStat[];
  incomeCategories: AccountingCategoryStat[];
  sourceStats: AccountingSourceStat[];
  topMerchants: AccountingMerchantStat[];
  batches: AccountingImportBatch[];
  transactions: AccountingTransaction[];
  assets: AccountingAsset[];
  incomeContracts: AccountingIncomeContract[];
  liabilities: AccountingLiability[];
  diagnostics: AccountingLocalDiagnostics;
  aiAdviceHistory: AccountingAiAdviceReport[];
}

// ============================================================
// MCP Hub — Cross-Client MCP Server Manager
// ============================================================

export type McpClientId =
  | 'antigravity'
  | 'codex'
  | 'cursor'
  | 'claude_desktop'
  | 'claude_code'
  | 'gemini'
  | 'workbuddy'
  | (string & {});

export type McpTransport = 'stdio' | 'http' | 'sse';

export type McpCategory =
  | 'UI 与设计'
  | '浏览器与桌面自动化'
  | '检索与研究'
  | '开发与调试'
  | '本地与效率'
  | '其他'
  | (string & {});

export type SystemPickPathMode = 'folder' | 'file';

export interface SystemPickPathResult {
  cancelled: boolean;
  path: string | null;
}

export type AiOrganizeDomain =
  | 'bookmarks'
  | 'apps'
  | 'skills'
  | 'mcp'
  | 'ai_projects'
  | 'video_favorites';
export type AiOrganizeScope = 'unclassified' | 'all';

export interface AiOrganizeEstimate {
  domain: AiOrganizeDomain;
  scope: AiOrganizeScope;
  totalCount: number;
  candidateCount: number;
  batchCount: number;
  estimatedInputTokens: number;
  providerConfigured: boolean;
  providerLabel: string;
  modelLabel: string;
  isLocalFree: boolean;
  categories: string[];
}

export interface AiOrganizeProposalItem {
  id: string;
  label: string;
  subtitle?: string;
  currentCategory?: string;
  nextCategory?: string;
  currentSubCategory?: string;
  nextSubCategory?: string;
  nextTags?: string[];
  currentSummary?: string;
  nextSummary?: string;
}

export interface AiOrganizePreviewResult {
  domain: AiOrganizeDomain;
  proposals: AiOrganizeProposalItem[];
  processedCount: number;
  usage: AiTokenUsage;
}

export interface DiscoveredSshHost {
  name: string;
  host: string;
  user: string;
  port: number;
  keyPath: string;
}

export interface DiscoveredNoteVault {
  id: string;
  label: string;
  path: string;
  source: 'obsidian' | 'folder';
}

export interface DiscoveredDownloadBill {
  name: string;
  path: string;
  size: number;
  modifiedAt: string;
  hint: string;
}

export interface BillOcrParseResult {
  lines: string[];
  rawText: string;
  direction: 'out' | 'in';
  amount: number | null;
  date: string;
  source: AccountingSource;
  paymentMethod: string;
  counterparty: string;
  item: string;
  category: string;
}

export interface DiscoverEnvironmentResult {
  agentSources: Array<AgentSourceConfig & { detected: boolean }>;
  skillDirsFound: number;
  mcpClientsFound: number;
  browserSourcesFound: number;
  addedAgentCount: number;
}

export interface McpServerMeta {
  starred: boolean;
  category?: McpCategory;
  tags: string[];
  note: string;
}

export interface McpMaskedKv {
  key: string;
  masked: string;
  isSecret: boolean;
}

export interface McpClientInstance {
  clientId: McpClientId;
  clientLabel: string;
  installed: boolean;
  enabled: boolean;
  transport: McpTransport;
  command?: string;
  argsPreview: string[];
  url?: string;
  cwd?: string;
  timeoutSec?: number;
  env: McpMaskedKv[];
  headers: McpMaskedKv[];
  hasSecrets: boolean;
  storageSource: 'live' | 'stash' | 'native_disabled';
}

export interface McpAggregatedServer {
  name: string;
  category: McpCategory;
  transport: McpTransport;
  primaryClientId: McpClientId;
  commandPreview: string;
  argsPreview: string[];
  urlPreview?: string;
  envKeys: McpMaskedKv[];
  headerKeys: McpMaskedKv[];
  hasSecrets: boolean;
  enabledClients: McpClientId[];
  disabledClients: McpClientId[];
  installedClients: McpClientId[];
  instances: Record<McpClientId, McpClientInstance | null>;
  meta: McpServerMeta;
}

export interface McpClientSummary {
  id: McpClientId;
  label: string;
  configPath: string;
  format: 'json' | 'toml';
  exists: boolean;
  enabledCount: number;
  disabledCount: number;
  totalCount: number;
  parseError?: string;
}

export interface McpTemplateItem {
  id: string;
  name: string;
  title: string;
  category: McpCategory;
  description: string;
  pricingNote: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  requiredEnv?: Array<{ key: string; label: string; placeholder: string; optional?: boolean }>;
  recommendedClients: McpClientId[];
  docUrl?: string;
}

export interface McpHubSnapshot {
  scannedAt: string;
  disabledByPermission?: boolean;
  clients: McpClientSummary[];
  servers: McpAggregatedServer[];
  templates: McpTemplateItem[];
  backupDir: string;
  totals: {
    uniqueServers: number;
    enabledInstances: number;
    disabledInstances: number;
    detectedClients: number;
  };
}

export interface McpServerWriteSpec {
  name: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  timeoutSec?: number;
}

// ---------------- Video Favorites (Douyin Official CLI) ----------------

export type VideoFavoritePlatform = 'douyin';

export interface VideoFavoriteStats {
  digg: number;
  comment: number;
  collect: number;
  share: number;
}

export interface VideoFavoriteItem {
  id: string;
  platform: VideoFavoritePlatform;
  itemId: string;
  title: string;
  desc: string;
  authorName: string;
  authorId: string;
  shareUrl: string;
  coverUrl: string;
  publishedAt: string;
  collectedOrderTs: number;
  stats: VideoFavoriteStats;
  hashtags: string[];
  category: string;
  tags: string[];
  note: string;
  pinned: boolean;
  syncedAt: string;
}

export interface DouyinCliAuthStatus {
  installed: boolean;
  cliPath: string | null;
  version: string | null;
  loggedIn: boolean;
  expiresAt: string | null;
  statusReason: string;
}

export interface DouyinQrBeginResult {
  status: 'pending' | 'success';
  qrDataUrl: string | null;
  expiresAt: string | null;
  retryAfterSeconds: number;
  authStatus?: DouyinCliAuthStatus;
}

export interface VideoFavoritesSyncState {
  running: boolean;
  mode: 'latest' | 'backfill' | null;
  currentPage: number;
  maxPages: number;
  addedCount: number;
  updatedCount: number;
  filteredCount: number;
  hasMoreHistory: boolean;
  oldestCursor: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface VideoFavoritesSnapshot {
  items: VideoFavoriteItem[];
  categories: string[];
  auth: DouyinCliAuthStatus;
  sync: VideoFavoritesSyncState;
}

