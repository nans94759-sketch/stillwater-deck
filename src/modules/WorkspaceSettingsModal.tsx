import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  FolderOpen,
  Globe,
  KeyRound,
  LayoutGrid,
  Newspaper,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ALL_ENABLED_SCAN_PERMISSIONS,
  DEFAULT_SCAN_PERMISSIONS,
  SCAN_PERMISSION_DESCRIPTORS,
  resolveScanPermissions,
  type AgentAdapterDriver,
  type AgentSourceConfig,
  type AgentSourceProbeResult,
  type AiProviderPresetId,
  type AiProviderTestResult,
  type CustomMcpClientConfig,
  type CustomSkillDirConfig,
  type DailyDigestConfig,
  type DailyDigestFeedItem,
  type DailyDigestFeedTestResult,
  type DashboardSettings,
  type LocalScanPermissions,
  type ModuleId,
  type WorkspaceDiagnosticsResponse,
} from '../../shared/types';
import { api } from '../lib/api';
import { PathPickerInput } from '../components/PathPickerInput';
import { NAV_TREE } from '../lib/navigation';
import {
  AppAlert,
  AppSelect,
  AppSwitch,
  AppTabs,
  Badge,
  Button,
  Card,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  notifyToast,
} from '../components/ui';

export type SettingsTabId = 'privacy' | 'ai' | 'agents' | 'digest' | 'paths' | 'ui';

const AI_PRESET_OPTIONS: Array<{
  value: AiProviderPresetId;
  label: string;
  baseUrl: string;
  chatModel: string;
  reasoningModel: string;
  requiresKey: boolean;
}> = [
  {
    value: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    chatModel: 'deepseek-chat',
    reasoningModel: 'deepseek-reasoner',
    requiresKey: true,
  },
  {
    value: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    chatModel: 'gpt-4o-mini',
    reasoningModel: 'o3-mini',
    requiresKey: true,
  },
  {
    value: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    chatModel: 'deepseek/deepseek-chat-v3-0324',
    reasoningModel: 'deepseek/deepseek-r1',
    requiresKey: true,
  },
  {
    value: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    chatModel: 'deepseek-ai/DeepSeek-V3',
    reasoningModel: 'deepseek-ai/DeepSeek-R1',
    requiresKey: true,
  },
  {
    value: 'volcengine',
    label: '火山方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    chatModel: 'deepseek-v3-250324',
    reasoningModel: 'deepseek-r1-250120',
    requiresKey: true,
  },
  {
    value: 'dashscope',
    label: '阿里云百炼',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    chatModel: 'qwen-plus',
    reasoningModel: 'qwq-plus',
    requiresKey: true,
  },
  {
    value: 'ollama',
    label: 'Ollama（本地模型）',
    baseUrl: 'http://127.0.0.1:11434/v1',
    chatModel: 'qwen2.5:7b',
    reasoningModel: 'deepseek-r1:7b',
    requiresKey: false,
  },
  {
    value: 'custom',
    label: '自定义 OpenAI 兼容接口',
    baseUrl: '',
    chatModel: 'gpt-4o-mini',
    reasoningModel: 'gpt-4o',
    requiresKey: true,
  },
];

const AGENT_DRIVER_OPTIONS: Array<{ value: AgentAdapterDriver; label: string }> = [
  { value: 'antigravity_sqlite', label: 'Antigravity SQLite' },
  { value: 'codex_sqlite', label: 'Codex SQLite' },
  { value: 'claude_projects_jsonl', label: 'Claude Code / WorkBuddy JSONL' },
  { value: 'cursor_transcripts_jsonl', label: 'Cursor Transcripts JSONL' },
  { value: 'generic_jsonl_dir', label: '通用 JSONL 目录（OpenClaw 等）' },
  { value: 'generic_markdown_dir', label: '通用 Markdown 目录' },
];

export function WorkspaceSettingsModal({
  open,
  initialTab = 'ai',
  settings,
  onClose,
  onUpdateSettings,
  onRefreshAfterChange,
  onReopenOnboarding,
}: {
  open: boolean;
  initialTab?: SettingsTabId;
  settings: DashboardSettings;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<DashboardSettings>) => Promise<DashboardSettings>;
  onRefreshAfterChange: (
    scope: 'ai' | 'agents' | 'digest' | 'bookmarks' | 'skills' | 'mcp' | 'permissions' | 'all'
  ) => Promise<void>;
  onReopenOnboarding?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [diagError, setDiagError] = useState('');
  const [diag, setDiag] = useState<WorkspaceDiagnosticsResponse | null>(null);
  const wasOpenRef = useRef(false);

  // Tab 1: AI Provider
  const [aiPreset, setAiPreset] = useState<AiProviderPresetId>('deepseek');
  const [aiLabel, setAiLabel] = useState('DeepSeek');
  const [aiBaseUrl, setAiBaseUrl] = useState('https://api.deepseek.com');
  const [aiChatModel, setAiChatModel] = useState('deepseek-chat');
  const [aiReasoningModel, setAiReasoningModel] = useState('deepseek-reasoner');
  const [aiKeyDraft, setAiKeyDraft] = useState('');
  const [clearAiKey, setClearAiKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<AiProviderTestResult | null>(null);
  const [savingAi, setSavingAi] = useState(false);

  // Tab 2: Agent Sources
  const [agentSourcesDraft, setAgentSourcesDraft] = useState<
    Array<AgentSourceConfig & { detected?: boolean }>
  >([]);
  const [probeResults, setProbeResults] = useState<Record<string, AgentSourceProbeResult>>({});
  const [probingId, setProbingId] = useState<string | null>(null);
  const [newAgentLabel, setNewAgentLabel] = useState('');
  const [newAgentDriver, setNewAgentDriver] = useState<AgentAdapterDriver>('generic_jsonl_dir');
  const [newAgentPath, setNewAgentPath] = useState('');
  const [savingAgents, setSavingAgents] = useState(false);

  // Tab 3: Daily Digest Config
  const [digestDraft, setDigestDraft] = useState<DailyDigestConfig | null>(null);
  const [feedTests, setFeedTests] = useState<Record<string, DailyDigestFeedTestResult>>({});
  const [testingFeedId, setTestingFeedId] = useState<string | null>(null);
  const [newFeedName, setNewFeedName] = useState('');
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [newFeedType, setNewFeedType] = useState<'rss' | 'webpage'>('rss');
  const newFeedCat = '自定义';
  const [savingDigest, setSavingDigest] = useState(false);
  const [discoveringEnv, setDiscoveringEnv] = useState(false);

  // Tab 4: Browsers, Skills, MCP & Directories
  const [bookmarkSourceDraft, setBookmarkSourceDraft] = useState('');
  const [customSkillDirsDraft, setCustomSkillDirsDraft] = useState<CustomSkillDirConfig[]>([]);
  const [newSkillLabel, setNewSkillLabel] = useState('');
  const [newSkillDir, setNewSkillDir] = useState('');
  const [customMcpDraft, setCustomMcpDraft] = useState<CustomMcpClientConfig[]>([]);
  const [newMcpLabel, setNewMcpLabel] = useState('');
  const [newMcpPath, setNewMcpPath] = useState('');
  const [newMcpFormat, setNewMcpFormat] = useState<'json' | 'toml'>('json');
  const [apiVaultDirDraft, setApiVaultDirDraft] = useState('');
  const [weeklyReportsDirDraft, setWeeklyReportsDirDraft] = useState('');
  const [defaultFileRootDraft, setDefaultFileRootDraft] = useState('');
  const [savingPaths, setSavingPaths] = useState(false);

  // Tab 0: Privacy & Local Scan Permissions
  const [permsDraft, setPermsDraft] = useState<LocalScanPermissions>(() =>
    resolveScanPermissions(settings)
  );
  const [savingPerms, setSavingPerms] = useState(false);

  // Tab 5: UI & Modules
  const [deckNameDraft, setDeckNameDraft] = useState('');
  const [deckSubDraft, setDeckSubDraft] = useState('');
  const [mottoDraft, setMottoDraft] = useState('');
  const [themeDraft, setThemeDraft] = useState<'light' | 'dark'>('light');
  const [titlebarDraft, setTitlebarDraft] = useState<'overlay' | 'classic'>('overlay');
  const [hiddenModulesDraft, setHiddenModulesDraft] = useState<ModuleId[]>([]);
  const [savingUi, setSavingUi] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    setLoadingDiag(true);
    setDiagError('');
    try {
      const res = await api.getWorkspaceDiagnostics();
      setDiag(res);
      setAiPreset(res.aiProvider.preset);
      setAiLabel(res.aiProvider.label);
      setAiBaseUrl(res.aiProvider.baseUrl);
      setAiChatModel(res.aiProvider.chatModel);
      setAiReasoningModel(res.aiProvider.reasoningModel);
      setAgentSourcesDraft(res.agentSources);
      setDigestDraft(res.dailyDigestConfig);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载配置失败';
      setDiagError(msg);
      notifyToast(msg, 'danger');
    } finally {
      setLoadingDiag(false);
    }
  }, []);

  // Only reset active tab & reload diagnostics when transitioning open: false -> true
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;

    setActiveTab(initialTab);
    setAiTestResult(null);
    setAiKeyDraft('');
    setClearAiKey(false);
    setPermsDraft(resolveScanPermissions(settings));

    setBookmarkSourceDraft(settings.bookmarkSourcePath || '');
    setCustomSkillDirsDraft(settings.customSkillDirs ? [...settings.customSkillDirs] : []);
    setCustomMcpDraft(settings.customMcpClients ? [...settings.customMcpClients] : []);
    setApiVaultDirDraft(settings.apiVaultDir || '');
    setWeeklyReportsDirDraft(settings.weeklyReportsDir || '');
    setDefaultFileRootDraft(settings.defaultFileRoot || '');
    setDeckNameDraft(settings.deckName || '止水台');
    setDeckSubDraft(settings.deckSubtitle || 'Stillwater Deck');
    setMottoDraft(settings.motto || '人莫鉴于流水，而鉴于止水');
    setThemeDraft(settings.theme);
    setTitlebarDraft(settings.macTitlebarStyle || 'overlay');
    setHiddenModulesDraft(settings.hiddenModules ? [...settings.hiddenModules] : []);

    void loadDiagnostics();
  }, [open, initialTab, settings, loadDiagnostics]);

  const allToggleableModules = useMemo(() => {
    const items: Array<{ id: ModuleId; label: string; section: string }> = [];
    for (const node of NAV_TREE) {
      if (node.kind === 'leaf') {
        items.push({ id: node.id, label: node.label, section: node.section });
      } else {
        for (const child of node.children) {
          items.push({ id: child.id, label: `${node.label} / ${child.label}`, section: node.section });
        }
      }
    }
    return items;
  }, []);

  function handleSelectAiPreset(presetId: AiProviderPresetId) {
    setAiPreset(presetId);
    const meta = AI_PRESET_OPTIONS.find((p) => p.value === presetId);
    if (meta) {
      setAiLabel(meta.label);
      if (meta.baseUrl) setAiBaseUrl(meta.baseUrl);
      setAiChatModel(meta.chatModel);
      setAiReasoningModel(meta.reasoningModel);
    }
    setAiTestResult(null);
  }

  async function handleTestAiConnection() {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await api.testAiProvider({
        preset: aiPreset,
        baseUrl: aiBaseUrl.trim(),
        chatModel: aiChatModel.trim(),
        reasoningModel: aiReasoningModel.trim(),
        ...(aiKeyDraft.trim() ? { apiKey: aiKeyDraft.trim() } : {}),
        clearApiKey: clearAiKey,
      });
      setAiTestResult(res);
    } catch (err) {
      setAiTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '连接失败',
      });
    } finally {
      setTestingAi(false);
    }
  }

  async function handleSaveAi() {
    setSavingAi(true);
    try {
      const saved = await api.saveAiProvider({
        preset: aiPreset,
        label: aiLabel.trim(),
        baseUrl: aiBaseUrl.trim(),
        chatModel: aiChatModel.trim(),
        reasoningModel: aiReasoningModel.trim(),
        ...(aiKeyDraft.trim() ? { apiKey: aiKeyDraft.trim() } : {}),
        clearApiKey: clearAiKey,
      });
      setDiag((prev) => (prev ? { ...prev, aiProvider: saved } : prev));
      setAiKeyDraft('');
      setClearAiKey(false);
      await onRefreshAfterChange('ai');
      notifyToast('AI 接口已保存', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setSavingAi(false);
    }
  }

  async function handleProbeAgent(source: AgentSourceConfig) {
    setProbingId(source.id);
    try {
      const res = await api.probeAgentSource(source);
      setProbeResults((prev) => ({ ...prev, [source.id]: res }));
    } catch (err) {
      setProbeResults((prev) => ({
        ...prev,
        [source.id]: {
          ok: false,
          exists: false,
          count: 0,
          samples: [],
          error: err instanceof Error ? err.message : '读取失败',
        },
      }));
    } finally {
      setProbingId(null);
    }
  }

  function handleAddCustomAgent() {
    const label = newAgentLabel.trim();
    const rootPath = newAgentPath.trim();
    if (!label || !rootPath) {
      notifyToast('请填写名称和对话目录路径', 'warning');
      return;
    }
    const id = `custom-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || Date.now()}`;
    setAgentSourcesDraft((prev) => [
      ...prev,
      {
        id: prev.some((x) => x.id === id) ? `${id}-${Date.now().toString().slice(-4)}` : id,
        label,
        color: 'slate',
        driver: newAgentDriver,
        rootPath,
        enabled: true,
        builtIn: false,
      },
    ]);
    setNewAgentLabel('');
    setNewAgentPath('');
  }

  async function handleSaveAgents() {
    setSavingAgents(true);
    try {
      await onUpdateSettings({
        agentSources: agentSourcesDraft.map(({ detected: _omit, ...rest }) => rest),
      });
      await onRefreshAfterChange('agents');
      notifyToast('Agent 来源已更新', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setSavingAgents(false);
    }
  }

  async function handleTestFeed(feed: DailyDigestFeedItem) {
    setTestingFeedId(feed.id);
    try {
      const res = await api.testDailyDigestFeed(feed.url, feed.type);
      setFeedTests((prev) => ({ ...prev, [feed.id]: res }));
    } catch (err) {
      setFeedTests((prev) => ({
        ...prev,
        [feed.id]: {
          ok: false,
          count: 0,
          samples: [],
          error: err instanceof Error ? err.message : '测试失败',
        },
      }));
    } finally {
      setTestingFeedId(null);
    }
  }

  function handleAddFeed() {
    if (!digestDraft) return;
    const name = newFeedName.trim();
    const url = newFeedUrl.trim();
    if (!url) {
      notifyToast('请填写订阅源 URL', 'warning');
      return;
    }
    setDigestDraft({
      ...digestDraft,
      feeds: [
        ...digestDraft.feeds,
        {
          id: `feed-${Date.now().toString(36)}`,
          name: name || url,
          url,
          type: newFeedType,
          category: newFeedCat,
          enabled: true,
        },
      ],
    });
    setNewFeedName('');
    setNewFeedUrl('');
  }

  async function handleSaveDigestConfig() {
    if (!digestDraft) return;
    setSavingDigest(true);
    try {
      const res = await api.saveDailyDigestConfig(digestDraft);
      setDigestDraft(res.config);
      await onRefreshAfterChange('digest');
      notifyToast('日报配置已保存', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setSavingDigest(false);
    }
  }

  async function handleSavePaths() {
    setSavingPaths(true);
    try {
      await onUpdateSettings({
        bookmarkSourcePath: bookmarkSourceDraft.trim(),
        customSkillDirs: customSkillDirsDraft,
        customMcpClients: customMcpDraft,
        apiVaultDir: apiVaultDirDraft.trim(),
        weeklyReportsDir: weeklyReportsDirDraft.trim(),
        defaultFileRoot: defaultFileRootDraft.trim() || settings.defaultFileRoot,
      });
      await onRefreshAfterChange('all');
      notifyToast('目录配置已保存', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setSavingPaths(false);
    }
  }

  async function handleSavePermissions() {
    setSavingPerms(true);
    try {
      await onUpdateSettings({ scanPermissions: permsDraft, onboardingCompleted: true });
      await onRefreshAfterChange('permissions');
      notifyToast('本地扫描授权已更新', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setSavingPerms(false);
    }
  }

  async function handleSaveUi() {
    setSavingUi(true);
    try {
      await onUpdateSettings({
        deckName: deckNameDraft.trim() || '止水台',
        deckSubtitle: deckSubDraft.trim(),
        motto: mottoDraft.trim(),
        theme: themeDraft,
        macTitlebarStyle: titlebarDraft,
        hiddenModules: hiddenModulesDraft.filter((m) => m !== 'overview'),
      });
      notifyToast('外观设置已保存', 'success');
    } catch (err) {
      notifyToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setSavingUi(false);
    }
  }

  const aiReady = Boolean(diag?.aiProvider.hasApiKey || diag?.aiProvider.requiresApiKey === false);

  return (
    <Modal
      open={open}
      title="工作台设置"
      onClose={onClose}
      widthClass="max-w-4xl"
      dialogClassName="h-[min(680px,84vh)]"
      bodyClassName="flex-1 min-h-0 flex flex-col overflow-hidden p-0 text-foreground"
    >
      {/* Pinned Top Tabs Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-5 sm:px-6 pt-3.5 pb-3 border-b border-separator">
        <AppTabs
          ariaLabel="设置分类"
          value={activeTab}
          onChange={(v) => setActiveTab(v as SettingsTabId)}
          items={[
            {
              id: 'privacy',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  隐私与授权
                </span>
              ),
            },
            {
              id: 'ai',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" />
                  AI 模型
                </span>
              ),
            },
            {
              id: 'agents',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5" />
                  Agent 来源
                </span>
              ),
            },
            {
              id: 'digest',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Newspaper className="h-3.5 w-3.5" />
                  每日日报
                </span>
              ),
            },
            {
              id: 'paths',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <FolderOpen className="h-3.5 w-3.5" />
                  浏览器与目录
                </span>
              ),
            },
            {
              id: 'ui',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <LayoutGrid className="h-3.5 w-3.5" />
                  外观与模块
                </span>
              ),
            },
          ]}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={discoveringEnv}
          onClick={async () => {
            setDiscoveringEnv(true);
            try {
              const res = await api.discoverEnvironment();
              setAgentSourcesDraft(res.agentSources);
              await loadDiagnostics();
              await onRefreshAfterChange('all');
              notifyToast(
                `扫描完成：发现 ${res.agentSources.filter((a) => a.detected).length} 个 Agent、${res.skillDirsFound} 个 Skills 目录、${res.mcpClientsFound} 个 MCP 客户端、${res.browserSourcesFound} 个浏览器书签`,
                'success'
              );
            } catch (err) {
              notifyToast(err instanceof Error ? err.message : '扫描本机环境失败', 'danger');
            } finally {
              setDiscoveringEnv(false);
            }
          }}
        >
          <Sparkles className={`h-3.5 w-3.5 ${discoveringEnv ? 'animate-spin' : ''}`} />
          {discoveringEnv ? '扫描中...' : '一键扫描本机环境'}
        </Button>
      </div>

      {/* Scrollable Middle Body (constant fixed height across tabs) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4">
        {diagError && !diag && (
          <AppAlert
            status="danger"
            title="加载配置失败"
            description={diagError}
            action={
              <Button variant="secondary" size="sm" onClick={() => void loadDiagnostics()}>
                <RefreshCw className="h-3.5 w-3.5" />
                重试
              </Button>
            }
          />
        )}

        {/* TAB 0: Privacy & Scan Permissions */}
        {activeTab === 'privacy' && (
          <div className="space-y-4">
            <AppAlert
              status="accent"
              title="按需授权本机扫描（所有数据仅存本地）"
              description="止水台默认不静默读取本机目录。关闭某项后，对应模块不会读取或扫描本机数据（手动录入的数据仍保留）。"
              action={
                onReopenOnboarding ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onReopenOnboarding();
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    打开首次引导
                  </Button>
                ) : undefined
              }
            />

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPermsDraft({ ...ALL_ENABLED_SCAN_PERMISSIONS })}
              >
                全部开启
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPermsDraft({ ...DEFAULT_SCAN_PERMISSIONS })}
              >
                全部关闭
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {SCAN_PERMISSION_DESCRIPTORS.map((item) => {
                const checked = permsDraft[item.key];
                return (
                  <div
                    key={item.key}
                    onClick={() =>
                      setPermsDraft((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                    }
                    className={`rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer select-none flex items-start justify-between gap-3 ${
                      checked
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/30'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-foreground">
                          {item.label}
                        </span>
                        <Badge tone={item.privacyTag === '低敏感' ? 'success' : 'warning'}>
                          {item.privacyTag}
                        </Badge>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted">{item.description}</p>
                    </div>
                    <div className="shrink-0 pt-0.5" onClick={(e) => e.stopPropagation()}>
                      <AppSwitch
                        checked={checked}
                        onChange={(val) =>
                          setPermsDraft((prev) => ({ ...prev, [item.key]: val }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 1: AI Provider */}
        {activeTab === 'ai' && (
          <div className="space-y-4">
            <AppAlert
              status={aiReady ? 'success' : 'warning'}
              title={aiReady ? `已连接：${diag?.aiProvider.label}` : '尚未配置 AI 接口'}
              description={
                diag?.aiProvider.hasApiKey
                  ? `密钥已保存（${diag.aiProvider.maskedApiKey}），配置后可使用 AI 参谋、日报与周报功能。`
                  : '支持 OpenAI 兼容接口或本地 Ollama，配置后可使用 AI 参谋、日报与周报功能。'
              }
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label className={LABEL_CLASS}>模型服务预设</label>
                <AppSelect
                  ariaLabel="模型服务预设"
                  size="md"
                  fullWidth
                  value={aiPreset}
                  onChange={(v) => handleSelectAiPreset(v as AiProviderPresetId)}
                  options={AI_PRESET_OPTIONS.map((p) => ({ value: p.value, label: p.label }))}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className={LABEL_CLASS}>API Base URL</label>
                <input
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder="https://api.deepseek.com"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>主力模型 ID</label>
                <input
                  value={aiChatModel}
                  onChange={(e) => setAiChatModel(e.target.value)}
                  placeholder="deepseek-chat"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>推理模型 ID</label>
                <input
                  value={aiReasoningModel}
                  onChange={(e) => setAiReasoningModel(e.target.value)}
                  placeholder="deepseek-reasoner"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className={LABEL_CLASS}>API Key</label>
                  {diag?.aiProvider.hasApiKey && (
                    <AppSwitch
                      checked={clearAiKey}
                      onChange={setClearAiKey}
                      label="清空已有密钥"
                    />
                  )}
                </div>
                <input
                  type="password"
                  value={aiKeyDraft}
                  onChange={(e) => setAiKeyDraft(e.target.value)}
                  disabled={clearAiKey}
                  placeholder={
                    diag?.aiProvider.hasApiKey
                      ? `已保存（${diag.aiProvider.maskedApiKey}），留空则保持不变`
                      : aiPreset === 'ollama'
                        ? '本地 Ollama 可留空'
                        : '输入 API Key（sk-...）'
                  }
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {aiTestResult && (
              <AppAlert
                status={aiTestResult.ok ? 'success' : 'danger'}
                title={aiTestResult.message}
                description={
                  aiTestResult.sampleModels && aiTestResult.sampleModels.length > 0
                    ? `可用模型：${aiTestResult.sampleModels.join(', ')}`
                    : undefined
                }
              />
            )}
          </div>
        )}

        {/* TAB 2: Agents */}
        {activeTab === 'agents' && (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              管理本机 AI 工具与对话目录，可添加自定义目录并测试读取。
            </p>

            {loadingDiag && agentSourcesDraft.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                正在读取本机 Agent 目录...
              </div>
            ) : (
              <div className="space-y-2.5">
                {agentSourcesDraft.map((src, idx) => {
                  const probe = probeResults[src.id];
                  const isProbing = probingId === src.id;
                  return (
                    <Card key={src.id} className="p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AppSwitch
                            checked={src.enabled}
                            onChange={(checked) =>
                              setAgentSourcesDraft((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, enabled: checked } : item))
                              )
                            }
                          />
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {src.label}
                          </span>
                          <Badge tone={src.detected ? 'success' : 'neutral'}>
                            {src.detected ? '已检测到' : '未检测到'}
                          </Badge>
                          {!src.builtIn && <Badge tone="accent">自定义</Badge>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleProbeAgent(src)}
                            disabled={isProbing || !src.rootPath.trim()}
                          >
                            <RefreshCw className={`h-3 w-3 ${isProbing ? 'animate-spin' : ''}`} />
                            测试读取
                          </Button>
                          {!src.builtIn && (
                            <Button
                              variant="ghost"
                              size="sm"
                              ariaLabel={`移除 ${src.label}`}
                              onClick={() =>
                                setAgentSourcesDraft((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-5">
                          <AppSelect
                            ariaLabel={`${src.label} 格式`}
                            size="sm"
                            fullWidth
                            value={src.driver}
                            onChange={(v) =>
                              setAgentSourcesDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, driver: v as AgentAdapterDriver } : item
                                )
                              )
                            }
                            options={AGENT_DRIVER_OPTIONS}
                          />
                        </div>
                        <div className="sm:col-span-7">
                          <PathPickerInput
                            mode="folder"
                            title={`选择 ${src.label} 对话目录`}
                            value={src.rootPath}
                            onChange={(val) =>
                              setAgentSourcesDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, rootPath: val } : item
                                )
                              )
                            }
                            placeholder="输入对话路径（支持 ~）"
                          />
                        </div>
                      </div>

                      {probe && (
                        <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-default)] px-2.5 py-2 text-[11px] space-y-1">
                          <div className={probe.exists ? 'text-[var(--success)] font-medium' : 'text-[var(--warning)]'}>
                            {probe.exists
                              ? `共读取到 ${probe.count} 条会话`
                              : probe.error || '目录不存在'}
                          </div>
                          {probe.samples.slice(0, 3).map((s, sIdx) => (
                            <div key={sIdx} className="truncate text-[var(--text-muted)]">
                              · {s.title} ({s.projectPath})
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  );
                })}

                <Card className="p-3 bg-[var(--bg-canvas)]/50 space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    添加自定义来源
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      value={newAgentLabel}
                      onChange={(e) => setNewAgentLabel(e.target.value)}
                      placeholder="名称（如 Trae / Cherry Studio）"
                      className={`${INPUT_CLASS} sm:col-span-3`}
                    />
                    <div className="sm:col-span-4">
                      <AppSelect
                        ariaLabel="数据格式"
                        size="md"
                        fullWidth
                        value={newAgentDriver}
                        onChange={(v) => setNewAgentDriver(v as AgentAdapterDriver)}
                        options={AGENT_DRIVER_OPTIONS}
                      />
                    </div>
                    <PathPickerInput
                      mode="folder"
                      title="选择自定义 Agent 对话目录"
                      value={newAgentPath}
                      onChange={setNewAgentPath}
                      placeholder="对话目录路径（如 ~/.myagent/sessions）"
                      className="sm:col-span-5"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button variant="secondary" size="sm" onClick={handleAddCustomAgent}>
                      <Plus className="h-3.5 w-3.5" />
                      添加
                    </Button>
                  </div>
                </Card>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Daily Digest */}
        {activeTab === 'digest' && (
          !digestDraft ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 text-xs text-[var(--text-muted)]">
              <span>{loadingDiag ? '正在加载每日日报配置...' : diagError || '未能获取每日日报配置'}</span>
              {!loadingDiag && (
                <Button variant="secondary" size="sm" onClick={() => void loadDiagnostics()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  重新加载
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className={LABEL_CLASS}>生成模式</label>
                  <AppSelect
                    ariaLabel="生成模式"
                    size="md"
                    fullWidth
                    value={digestDraft.mode}
                    onChange={(v) =>
                      setDigestDraft({ ...digestDraft, mode: v as DailyDigestConfig['mode'] })
                    }
                    options={[
                      { value: 'builtin', label: '内置生成（推荐）' },
                      { value: 'hybrid', label: '混合模式（内置 + 外部目录）' },
                      { value: 'external_dir', label: '仅读取外部目录' },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={LABEL_CLASS}>生成引擎</label>
                  <AppSelect
                    ariaLabel="生成引擎"
                    size="md"
                    fullWidth
                    value={digestDraft.generatorEngine}
                    onChange={(v) =>
                      setDigestDraft({
                        ...digestDraft,
                        generatorEngine: v as DailyDigestConfig['generatorEngine'],
                      })
                    }
                    options={[
                      { value: 'llm_api', label: 'AI 模型 API' },
                      { value: 'local_cli_agent', label: '本机 Agent CLI（claude / codex / openclaw）' },
                    ]}
                  />
                </div>
              </div>

              {digestDraft.generatorEngine === 'local_cli_agent' && (
                <Card className="p-3 space-y-2.5 bg-[var(--bg-canvas)]/50">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium">本机可用 CLI：</span>
                    {(diag?.localCliAgents ?? []).map((cli) => (
                      <Badge key={cli.id} tone={cli.installed ? 'success' : 'neutral'}>
                        {cli.label}: {cli.installed ? '可用' : '未安装'}
                      </Badge>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <AppSelect
                      ariaLabel="选择本机 Agent"
                      size="md"
                      fullWidth
                      value={digestDraft.cliAgentPreset}
                      onChange={(v) =>
                        setDigestDraft({
                          ...digestDraft,
                          cliAgentPreset: v as DailyDigestConfig['cliAgentPreset'],
                        })
                      }
                      options={[
                        { value: 'claude', label: 'Claude Code (claude -p)' },
                        { value: 'codex', label: 'Codex CLI (codex exec)' },
                        { value: 'openclaw', label: 'OpenClaw CLI (openclaw agent)' },
                        { value: 'custom', label: '自定义命令' },
                      ]}
                    />
                    {digestDraft.cliAgentPreset === 'custom' && (
                      <input
                        value={digestDraft.cliAgentCommand}
                        onChange={(e) =>
                          setDigestDraft({ ...digestDraft, cliAgentCommand: e.target.value })
                        }
                        placeholder="如 my-agent run {prompt}"
                        className={INPUT_CLASS}
                      />
                    )}
                  </div>
                </Card>
              )}

              {digestDraft.mode !== 'builtin' && (
                <div className="space-y-1.5">
                  <label className={LABEL_CLASS}>外部日报目录</label>
                  <PathPickerInput
                    mode="folder"
                    title="选择外部每日日报目录"
                    value={digestDraft.externalDir}
                    onChange={(val) => setDigestDraft({ ...digestDraft, externalDir: val })}
                    placeholder="~/Documents/daily-digest"
                  />
                </div>
              )}

              <div className="space-y-2">
                <label className={LABEL_CLASS}>订阅源</label>
                <div className="space-y-2">
                  {digestDraft.feeds.map((feed, idx) => {
                    const testRes = feedTests[feed.id];
                    const isTesting = testingFeedId === feed.id;
                    return (
                      <Card key={feed.id} className="p-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <AppSwitch
                              checked={feed.enabled}
                              onChange={(checked) =>
                                setDigestDraft({
                                  ...digestDraft,
                                  feeds: digestDraft.feeds.map((f, i) =>
                                    i === idx ? { ...f, enabled: checked } : f
                                  ),
                                })
                              }
                            />
                            <Badge tone="neutral">{feed.type.toUpperCase()}</Badge>
                            <span className="truncate text-xs font-medium">{feed.name}</span>
                            <span className="truncate text-[11px] font-mono text-[var(--text-muted)]">
                              {feed.url}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleTestFeed(feed)}
                              disabled={isTesting}
                            >
                              <Play className="h-3 w-3" />
                              {isTesting ? '测试中...' : '测试'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              ariaLabel={`删除 ${feed.name}`}
                              onClick={() =>
                                setDigestDraft({
                                  ...digestDraft,
                                  feeds: digestDraft.feeds.filter((_, i) => i !== idx),
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                            </Button>
                          </div>
                        </div>
                        {testRes && (
                          <div className="text-[11px] pl-10">
                            {testRes.ok ? (
                              <span className="text-[var(--success)]">
                                抓取成功（{testRes.count} 条）：{testRes.samples[0]?.title}
                              </span>
                            ) : (
                              <span className="text-[var(--danger)]">
                                抓取失败：{testRes.error}
                              </span>
                            )}
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 pt-1">
                  <input
                    value={newFeedName}
                    onChange={(e) => setNewFeedName(e.target.value)}
                    placeholder="订阅源名称"
                    className={`${INPUT_CLASS} sm:col-span-3`}
                  />
                  <div className="sm:col-span-2">
                    <AppSelect
                      ariaLabel="类型"
                      size="md"
                      fullWidth
                      value={newFeedType}
                      onChange={(v) => setNewFeedType(v as 'rss' | 'webpage')}
                      options={[
                        { value: 'rss', label: 'RSS / Atom' },
                        { value: 'webpage', label: '网页' },
                      ]}
                    />
                  </div>
                  <input
                    value={newFeedUrl}
                    onChange={(e) => setNewFeedUrl(e.target.value)}
                    placeholder="https://example.com/feed.xml"
                    className={`${INPUT_CLASS} sm:col-span-5`}
                  />
                  <Button variant="secondary" className="sm:col-span-2" onClick={handleAddFeed}>
                    <Plus className="h-3.5 w-3.5" />
                    添加
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>关注主题与风格</label>
                <textarea
                  rows={2}
                  value={digestDraft.topicsPrompt}
                  onChange={(e) => setDigestDraft({ ...digestDraft, topicsPrompt: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] p-3">
                <AppSwitch
                  checked={digestDraft.includeWorkspaceContext}
                  onChange={(checked) =>
                    setDigestDraft({ ...digestDraft, includeWorkspaceContext: checked })
                  }
                  label="结合近 24 小时待办与 AI 会话"
                />
                <div className="flex items-center gap-2">
                  <AppSwitch
                    checked={digestDraft.schedule.enabled}
                    onChange={(checked) =>
                      setDigestDraft({
                        ...digestDraft,
                        schedule: { ...digestDraft.schedule, enabled: checked },
                      })
                    }
                    label="每日定时生成"
                  />
                  {digestDraft.schedule.enabled && (
                    <div className="flex items-center gap-1 text-xs">
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={digestDraft.schedule.hour}
                        onChange={(e) =>
                          setDigestDraft({
                            ...digestDraft,
                            schedule: { ...digestDraft.schedule, hour: Number(e.target.value) || 0 },
                          })
                        }
                        className={`${INPUT_CLASS} w-14 text-center`}
                      />
                      <span>:</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        value={digestDraft.schedule.minute}
                        onChange={(e) =>
                          setDigestDraft({
                            ...digestDraft,
                            schedule: {
                              ...digestDraft.schedule,
                              minute: Number(e.target.value) || 0,
                            },
                          })
                        }
                        className={`${INPUT_CLASS} w-14 text-center`}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        )}

        {/* TAB 4: Browsers, Skills, MCP & Directories */}
        {activeTab === 'paths' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className={LABEL_CLASS}>浏览器书签</label>
                {bookmarkSourceDraft && (
                  <button
                    type="button"
                    onClick={() => setBookmarkSourceDraft('')}
                    className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    恢复自动检测
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(diag?.browserSources ?? []).map((b) => {
                  const selected = bookmarkSourceDraft === b.path;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBookmarkSourceDraft(b.path)}
                      className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                          : 'border-[var(--border-default)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
                          {b.label}
                        </span>
                        <Badge tone={b.exists ? 'success' : 'neutral'}>
                          {b.exists ? '可用' : '未找到'}
                        </Badge>
                      </div>
                      <div className="mt-1 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                        {b.path}
                      </div>
                    </button>
                  );
                })}
              </div>
              <PathPickerInput
                mode="file"
                title="选择浏览器 Bookmarks 文件"
                value={bookmarkSourceDraft}
                onChange={setBookmarkSourceDraft}
                placeholder="留空自动选择可用浏览器，或选择 Bookmarks 文件"
              />
            </div>

            <div className="space-y-2">
              <label className={LABEL_CLASS}>Skills 目录</label>
              <div className="flex flex-wrap gap-1.5">
                {(diag?.skillDirs ?? [])
                  .filter((d) => d.builtIn !== false)
                  .map((d) => (
                    <Badge key={d.id} tone={d.exists ? 'success' : 'neutral'}>
                      {d.label}: {d.exists ? '可用' : '无'}
                    </Badge>
                  ))}
              </div>
              {customSkillDirsDraft.map((item, idx) => (
                <div key={item.id} className="flex items-center gap-2 text-xs">
                  <Badge tone="accent">{item.label}</Badge>
                  <span className="flex-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {item.dir}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    ariaLabel="移除 Skill 目录"
                    onClick={() =>
                      setCustomSkillDirsDraft((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                  </Button>
                </div>
              ))}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  value={newSkillLabel}
                  onChange={(e) => setNewSkillLabel(e.target.value)}
                  placeholder="来源名称"
                  className={`${INPUT_CLASS} sm:col-span-3`}
                />
                <PathPickerInput
                  mode="folder"
                  title="选择 Skills 目录"
                  value={newSkillDir}
                  onChange={setNewSkillDir}
                  placeholder="目录路径（如 ~/workspace/skills）"
                  className="sm:col-span-7"
                />
                <Button
                  variant="secondary"
                  className="sm:col-span-2"
                  onClick={() => {
                    if (!newSkillDir.trim()) return;
                    setCustomSkillDirsDraft((prev) => [
                      ...prev,
                      {
                        id: `skill-${Date.now().toString(36)}`,
                        label: newSkillLabel.trim() || '自定义 Skills',
                        dir: newSkillDir.trim(),
                        enabled: true,
                      },
                    ]);
                    setNewSkillLabel('');
                    setNewSkillDir('');
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <label className={LABEL_CLASS}>自定义 MCP 客户端</label>
              {customMcpDraft.map((item, idx) => (
                <div key={item.id} className="flex items-center gap-2 text-xs">
                  <Badge tone="accent">{item.label}</Badge>
                  <Badge tone="neutral">{item.format.toUpperCase()}</Badge>
                  <span className="flex-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {item.configPath}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    ariaLabel="移除 MCP 客户端"
                    onClick={() => setCustomMcpDraft((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                  </Button>
                </div>
              ))}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  value={newMcpLabel}
                  onChange={(e) => setNewMcpLabel(e.target.value)}
                  placeholder="客户端名称"
                  className={`${INPUT_CLASS} sm:col-span-3`}
                />
                <div className="sm:col-span-2">
                  <AppSelect
                    ariaLabel="配置格式"
                    size="md"
                    fullWidth
                    value={newMcpFormat}
                    onChange={(v) => setNewMcpFormat(v as 'json' | 'toml')}
                    options={[
                      { value: 'json', label: 'JSON' },
                      { value: 'toml', label: 'TOML' },
                    ]}
                  />
                </div>
                <PathPickerInput
                  mode="file"
                  title="选择 MCP 客户端配置文件"
                  extensions={['json', 'toml']}
                  value={newMcpPath}
                  onChange={setNewMcpPath}
                  placeholder="配置文件路径（如 ~/.myagent/mcp.json）"
                  className="sm:col-span-5"
                />
                <Button
                  variant="secondary"
                  className="sm:col-span-2"
                  onClick={() => {
                    if (!newMcpPath.trim()) return;
                    const label = newMcpLabel.trim() || '自定义 MCP';
                    setCustomMcpDraft((prev) => [
                      ...prev,
                      {
                        id: `mcp-${Date.now().toString(36)}`,
                        label,
                        configPath: newMcpPath.trim(),
                        format: newMcpFormat,
                        enabled: true,
                      },
                    ]);
                    setNewMcpLabel('');
                    setNewMcpPath('');
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className={LABEL_CLASS}>文件默认目录</label>
                <PathPickerInput
                  mode="folder"
                  title="选择文件工作区默认根目录"
                  value={defaultFileRootDraft}
                  onChange={setDefaultFileRootDraft}
                  placeholder="~"
                />
              </div>
              <div className="space-y-1">
                <label className={LABEL_CLASS}>周报目录</label>
                <PathPickerInput
                  mode="folder"
                  title="选择每周总结存储目录"
                  value={weeklyReportsDirDraft}
                  onChange={setWeeklyReportsDirDraft}
                  placeholder="默认 data/weekly-reports"
                />
              </div>
              <div className="space-y-1">
                <label className={LABEL_CLASS}>凭证库目录</label>
                <PathPickerInput
                  mode="folder"
                  title="选择本地接口凭证库目录"
                  value={apiVaultDirDraft}
                  onChange={setApiVaultDirDraft}
                  placeholder="默认 data/api-vault"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: Appearance & Sidebar Modules */}
        {activeTab === 'ui' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className={LABEL_CLASS}>工作台名称</label>
                <input
                  value={deckNameDraft}
                  onChange={(e) => setDeckNameDraft(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label className={LABEL_CLASS}>副标题</label>
                <input
                  value={deckSubDraft}
                  onChange={(e) => setDeckSubDraft(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className={LABEL_CLASS}>座右铭</label>
                <input
                  value={mottoDraft}
                  onChange={(e) => setMottoDraft(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label className={LABEL_CLASS}>界面主题</label>
                <AppSelect
                  ariaLabel="界面主题"
                  size="md"
                  fullWidth
                  value={themeDraft}
                  onChange={(v) => setThemeDraft(v as 'light' | 'dark')}
                  options={[
                    { value: 'light', label: '浅色主题' },
                    { value: 'dark', label: '深色主题' },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <label className={LABEL_CLASS}>窗口标题栏样式（重启生效）</label>
                <AppSelect
                  ariaLabel="窗口标题栏样式"
                  size="md"
                  fullWidth
                  value={titlebarDraft}
                  onChange={(v) => setTitlebarDraft(v as 'overlay' | 'classic')}
                  options={[
                    { value: 'overlay', label: '沉浸融合（推荐）' },
                    { value: 'classic', label: '传统标题栏' },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className={LABEL_CLASS}>侧边栏模块</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                {allToggleableModules.map((mod) => {
                  const locked = mod.id === 'overview';
                  const visible = locked || !hiddenModulesDraft.includes(mod.id);
                  return (
                    <div
                      key={mod.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate">{mod.label}</span>
                      <AppSwitch
                        checked={visible}
                        disabled={locked}
                        onChange={(checked) => {
                          if (locked) return;
                          setHiddenModulesDraft((prev) =>
                            checked ? prev.filter((id) => id !== mod.id) : [...prev, mod.id]
                          );
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {diag && (
              <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-default)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
                数据目录：<span className="font-mono">{diag.dataRoot}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pinned Bottom Action Footer */}
      <div className="shrink-0 px-5 sm:px-6 py-3 border-t border-separator bg-overlay flex items-center justify-between gap-2">
        {activeTab === 'privacy' ? (
          <>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              已授权 {Object.values(permsDraft).filter(Boolean).length} /{' '}
              {SCAN_PERMISSION_DESCRIPTORS.length} 项本地能力
            </span>
            <Button
              variant="primary"
              onClick={() => void handleSavePermissions()}
              disabled={savingPerms}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingPerms ? '保存中...' : '保存并应用授权'}
            </Button>
          </>
        ) : activeTab === 'ai' ? (
          <>
            <Button
              variant="secondary"
              onClick={() => void handleTestAiConnection()}
              disabled={testingAi || !aiBaseUrl.trim()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testingAi ? 'animate-spin' : ''}`} />
              {testingAi ? '测试中...' : '测试连接'}
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSaveAi()}
              disabled={savingAi || !aiBaseUrl.trim()}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingAi ? '保存中...' : '保存'}
            </Button>
          </>
        ) : activeTab === 'agents' ? (
          <>
            <span className="text-xs text-[var(--text-muted)]">
              已启用 {agentSourcesDraft.filter((s) => s.enabled).length} 个来源
            </span>
            <Button variant="primary" onClick={() => void handleSaveAgents()} disabled={savingAgents}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingAgents ? '保存中...' : '保存并扫描'}
            </Button>
          </>
        ) : activeTab === 'digest' ? (
          <>
            <span className="text-xs text-[var(--text-muted)]">
              {digestDraft ? `已启用 ${digestDraft.feeds.filter((f) => f.enabled).length} 个订阅源` : ''}
            </span>
            <Button
              variant="primary"
              onClick={() => void handleSaveDigestConfig()}
              disabled={savingDigest || !digestDraft}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingDigest ? '保存中...' : '保存'}
            </Button>
          </>
        ) : activeTab === 'paths' ? (
          <>
            <span className="text-xs text-[var(--text-muted)]">修改后自动刷新对应列表</span>
            <Button variant="primary" onClick={() => void handleSavePaths()} disabled={savingPaths}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingPaths ? '保存中...' : '保存'}
            </Button>
          </>
        ) : (
          <>
            <span className="text-xs text-[var(--text-muted)]">标题栏样式将在重启桌面端后生效</span>
            <Button variant="primary" onClick={() => void handleSaveUi()} disabled={savingUi}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingUi ? '保存中...' : '保存'}
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
