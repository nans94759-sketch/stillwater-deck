import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  cleanOcrMarkdown,
  extractHighSignalOcrImages,
} from '../server/expertOcr';
import {
  ExpertRagEngine,
  NullEmbeddingProvider,
  buildSafeFtsMatchQuery,
  buildSmartExpertRetrievalQuery,
  chunkMarkdownStructured,
  extractQueryTokensForFts,
  l2Normalize,
  type EmbeddingProvider,
} from '../server/expertRag';
import { detectSuspectedSecret } from '../shared/secretGuard';
import { isStaticAssetRequestPath } from '../shared/staticAssetGuard';
import { isChunkLoadError, shouldAutoReloadForChunkError } from '../src/lib/lazyWithRetry';
import { MarkdownView } from '../src/components/MarkdownView';
import { classifyLocalProcess } from '../shared/localServiceSafety';
import {
  computeClothingAdvice,
  computePlanPercent,
  computeProjectPercent,
  getVisibleSelectableTasks,
  hasValidWeatherData,
  pruneSelectedSet,
} from '../src/lib/format';
import {
  ALL_NAV_FOLDER_IDS,
  DEFAULT_EXPANDED_NAV_FOLDERS,
  NAV_SECTIONS,
  NAV_TREE,
  aggregateFolderBadge,
  ensureFolderExpandedForModule,
  findNavFolder,
  findParentFolderId,
  isFolderActive,
  listAllNavModuleIds,
  normalizeExpandedFolders,
  toggleNavFolder,
} from '../src/lib/navigation';
import {
  mergeClarityDailyArchive,
  mergeVercelHourlyArchive,
  normalizeCheckPaths,
  normalizeWebsiteUrl,
  parseBingStatsResponse,
  parseClarityExportResponse,
  parseEnvFile,
  parseGscAnalyticsResponse,
  parseVercelFirewallJson,
  resolveGscPropertyUrl,
} from '../server/websites';
import {
  cleanConversationTitle,
  inferAiProjectCategory,
  isScratchOrGenericPath,
  normalizeProjectPath,
  parseTaskChecklist,
} from '../server/aiProjects';
import {
  compactConversationHistory,
  estimateDeepSeekCostRmb,
  formatHistoryForDeepSeekJson,
  parseDeepSeekJsonOutput,
  sanitizeForLlm,
  streamDeepSeekMultiTurn,
} from '../server/aiClient';
import { parseDailyMarkdownFallback } from '../server/dailyDigest';
import { classifyApiVaultItem } from '../server/apiVault';
import {
  mapNmcWeatherToWmoCode,
  mapWwoToWmoCode,
  mergeAndDedupeCities,
  parseNmcPayload,
  parseWttr12hTime,
  parseWttrPayload,
} from '../server/weather';
import { searchLocalWeatherCities } from '../server/weatherCities';
import {
  computeFollowerDelta,
  computePostingHealth,
  maskPhoneIfPlain,
  parseBatchSocialText,
} from '../shared/socialCatalog';
import {
  isReadonlyProtectedRepoPath,
  isValidGithubLogin,
  parseGitConfigGetAllLines,
  parseGithubRemoteUrl,
  resolveCredentialHelperMode,
} from '../server/githubAccounts';
import { parseMarkdownMeta, sanitizeMemorySlug } from '../server/personalMemory';
import {
  ARTICLE_FULL_CONTEXT_MAX_CHARS,
  buildArticleQaContext,
  convertFxTwitterPayloadToMarkdown,
  createExpertAgenticToolset,
  normalizeAiHighlightCandidates,
  normalizeAiSummaryResult,
  normalizeExpertContentKind,
  parseExpertMentions,
  retrieveExpertPassages,
  sanitizeAvatarFilename,
  splitMarkdownIntoChunks,
  stripMarkdownToPlainText,
} from '../server/experts';
import { findQuoteMatchSpan, normalizeHighlightColor } from '../shared/annotations';
import {
  extractCandidateKeysFromText,
  makeDeterministicKeyId,
  maskApiKey,
} from '../server/relayDiscovery';
import {
  parseByyModelsResponse,
  parseJuhaozhenCapabilities,
  parseNewApiPricingResponse,
  parseNewApiStatusResponse,
  parseNewApiUsageLogs,
  parseOpenRouterModelsResponse,
  parseStarLinkPublicChannels,
  parseSub2ApiPublicPricing,
  parseSub2ApiUsageResponse,
  parseZhiheModelPricing,
  parseZhiheModelPricingList,
  parseZhiheUsageResponse,
} from '../server/relayMonitor';
import {
  buildRelayModelCatalog,
  computePriceForGroup,
  extractGroupChips,
  formatTokenUnitPrice,
  inferModelTagsAndEndpoints,
  inferModelVendor,
  recomputeCrossRelayCheapest,
  repriceCatalogItemForGroup,
  resolveModelIdentity,
} from '../shared/relayModelCatalog';
import { inferBookmarkCategory, invalidateSystemScanCache, scanSkills } from '../server/system';
import {
  buildEffectiveRetrievalQuery,
  detectNaturalScopeHints,
  extractQueryTerms,
  scoreCorpusCandidates,
} from '../server/aiAssistant';
import {
  buildExternalAiOpenApiSpec,
  deepRedactForExternalAi,
  sanitizeScopes,
} from '../server/externalAi';
import { handleMcpRequest } from '../server/mcp';
import {
  applyTelemetryEvents,
  buildUsageStatsReport,
  type TelemetryStoreData,
} from '../server/telemetry';
import {
  createDefaultOverviewLayout,
  moveOverviewWidgetByStep,
  normalizeOverviewLayout,
  reorderOverviewWidgets,
} from '../shared/overviewLayout';
import type { PlanItem, ProjectProgress, TaskItem } from '../shared/types';

describe('secretGuard', () => {
  it('blocks API keys, GitHub tokens, JWTs, and plaintext passwords', () => {
    expect(detectSuspectedSecret(['sk-1234567890abcdef123456'])).toBeTruthy();
    expect(detectSuspectedSecret(['ghp_1234567890abcdefghijkl'])).toBeTruthy();
    expect(detectSuspectedSecret(['password: MyRealPassword123'])).toBeTruthy();
    expect(detectSuspectedSecret(['密码：abc123456'])).toBeTruthy();
  });

  it('allows normal non-secret account metadata', () => {
    expect(
      detectSuspectedSecret([
        'GitHub',
        'user@example.com',
        'Apple 密码搜索：GitHub',
        '代码托管主账号，凭证存于系统密码库',
      ])
    ).toBeNull();
  });
});

describe('progress calculations', () => {
  it('computes project progress automatically from milestones', () => {
    const proj: ProjectProgress = {
      id: 'p1',
      name: 'Demo',
      category: 'Test',
      status: 'on_track',
      progressMode: 'auto',
      manualProgress: 10,
      targetDate: '',
      summary: '',
      workspacePath: '',
      milestones: [
        { id: '1', title: 'A', done: true, dueDate: '' },
        { id: '2', title: 'B', done: true, dueDate: '' },
        { id: '3', title: 'C', done: false, dueDate: '' },
      ],
      updates: [],
      updatedAt: '',
    };
    expect(computeProjectPercent(proj)).toBe(67);
  });

  it('combines milestones and linked tasks when computing project progress', () => {
    const proj: ProjectProgress = {
      id: 'p1',
      name: 'Linked Demo',
      category: 'Test',
      status: 'on_track',
      progressMode: 'auto',
      manualProgress: 0,
      targetDate: '',
      summary: '',
      workspacePath: '',
      milestones: [
        { id: '1', title: 'M1', done: true, dueDate: '' },
        { id: '2', title: 'M2', done: false, dueDate: '' },
      ],
      updates: [],
      updatedAt: '',
    };
    const linkedTasks: TaskItem[] = [
      {
        id: 't1',
        title: 'Task 1',
        status: 'done',
        priority: 'p0',
        dueDate: '',
        completedAt: '',
        tag: '内容',
        projectId: 'p1',
        notes: '',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 't2',
        title: 'Task 2',
        status: 'in_progress',
        priority: 'p1',
        dueDate: '',
        completedAt: '',
        tag: '内容',
        projectId: 'p1',
        notes: '',
        createdAt: '',
        updatedAt: '',
      },
    ];
    // 2 done (1 milestone + 1 task) out of 4 total = 50%
    expect(computeProjectPercent(proj, linkedTasks)).toBe(50);
  });

  it('computes plan progress as average of key results', () => {
    const plan: PlanItem = {
      id: 'pl1',
      title: 'Weekly',
      horizon: 'weekly',
      periodLabel: 'W1',
      status: 'active',
      focusArea: 'Dev',
      keyResults: [
        { id: '1', title: 'KR1', progress: 100, target: '' },
        { id: '2', title: 'KR2', progress: 50, target: '' },
      ],
      notes: '',
      updatedAt: '',
    };
    expect(computePlanPercent(plan)).toBe(75);
  });
});

describe('localServiceSafety', () => {
  const ctx = {
    selfUid: 501,
    selfProtectedPids: new Set([43180, 43100]),
    selfProjectRoot: '/Users/demo/个人总控面板',
  };

  it('strictly protects root, macOS core, Stillwater Deck itself, IDE, desktop apps, and VPN/proxies', () => {
    const protectedCases = [
      { pid: 1, ppid: 0, uid: 0, comm: '/sbin/launchd', command: '/sbin/launchd', cwd: '/', memoryMb: 20, cpuPercent: 0, ports: [] },
      { pid: 659, ppid: 1, uid: 501, comm: '/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter', command: '/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter', cwd: '/', memoryMb: 40, cpuPercent: 0, ports: [{ port: 5000, host: '*', scope: 'public' as const }] },
      { pid: 43180, ppid: 43100, uid: 501, comm: 'node', command: 'node dist-server/server/index.js', cwd: '/Users/demo/个人总控面板', memoryMb: 60, cpuPercent: 0, ports: [{ port: 4318, host: '127.0.0.1', scope: 'local' as const }] },
      { pid: 84767, ppid: 1, uid: 501, comm: 'xray', command: '/Users/demo/bin/xray run -c config.json', cwd: '/Users/demo', memoryMb: 35, cpuPercent: 1, ports: [{ port: 10808, host: '127.0.0.1', scope: 'local' as const }] },
      { pid: 72113, ppid: 72102, uid: 501, comm: 'language_server', command: '/Applications/Antigravity.app/Contents/Resources/language_server', cwd: '/Users/demo', memoryMb: 320, cpuPercent: 2, ports: [{ port: 65524, host: '127.0.0.1', scope: 'local' as const }] },
      { pid: 72693, ppid: 72652, uid: 501, comm: '/Applications/企业微信.app/Contents/Resources/WeDrive/bin/node', command: '/Applications/企业微信.app/Contents/Resources/WeDrive/bin/node main.js', cwd: '/', memoryMb: 90, cpuPercent: 0, ports: [{ port: 9882, host: '127.0.0.1', scope: 'local' as const }] },
    ];

    for (const proc of protectedCases) {
      expect(classifyLocalProcess(proc, ctx).safety).toBe('protected');
    }
  });

  it('classifies MCP servers, Ollama engine, and local DBs as caution', () => {
    const excalidrawMcp = classifyLocalProcess(
      {
        pid: 72193,
        ppid: 72135,
        uid: 501,
        comm: '/usr/local/bin/node',
        command: '/usr/local/bin/node /Users/demo/.gemini/antigravity/scratch/mcp_excalidraw/dist/server.js',
        cwd: '/Users/demo',
        memoryMb: 40,
        cpuPercent: 0,
        ports: [{ port: 3000, host: '127.0.0.1', scope: 'local' }],
      },
      ctx
    );
    expect(excalidrawMcp.safety).toBe('caution');
    expect(excalidrawMcp.category).toBe('mcp_agent');
    expect(excalidrawMcp.projectName).toBe('mcp_excalidraw');

    const ollamaEngine = classifyLocalProcess(
      {
        pid: 73666,
        ppid: 73661,
        uid: 501,
        comm: 'ollama',
        command: '/usr/local/bin/ollama serve',
        cwd: '/Users/demo',
        memoryMb: 1800,
        cpuPercent: 4,
        ports: [{ port: 11434, host: '127.0.0.1', scope: 'local' }],
      },
      ctx
    );
    expect(ollamaEngine.safety).toBe('caution');
    expect(ollamaEngine.category).toBe('local_ai_db');
  });

  it('classifies project dev servers as safe_dev with accurate project name and framework', () => {
    const pyHttp = classifyLocalProcess(
      {
        pid: 72533,
        ppid: 72113,
        uid: 501,
        comm: 'python3',
        command: 'python3 -m http.server 8830 --bind 127.0.0.1 --directory sample_research/site',
        cwd: '/Users/demo/sample-research-workspace',
        memoryMb: 18,
        cpuPercent: 0,
        ports: [{ port: 8830, host: '127.0.0.1', scope: 'local' }],
      },
      ctx
    );
    expect(pyHttp.safety).toBe('safe_dev');
    expect(pyHttp.framework).toBe('Python HTTP');
    expect(pyHttp.projectName).toBe('sample_research');

    const viteDev = classifyLocalProcess(
      {
        pid: 88210,
        ppid: 88200,
        uid: 501,
        comm: 'node',
        command: 'node /Users/demo/demo-webapp/node_modules/.bin/vite --port 5173',
        cwd: '/Users/demo/demo-webapp',
        memoryMb: 210,
        cpuPercent: 1.5,
        ports: [{ port: 5173, host: '127.0.0.1', scope: 'local' }],
      },
      ctx
    );
    expect(viteDev.safety).toBe('safe_dev');
    expect(viteDev.framework).toBe('Vite');
    expect(viteDev.projectName).toBe('demo-webapp');
  });
});

describe('websites monitoring parsers', () => {
  it('normalizes valid http/https URLs and rejects invalid protocols', () => {
    expect(normalizeWebsiteUrl('https://example.com/ja?ref=1')).toBe(
      'https://example.com'
    );
    expect(() => normalizeWebsiteUrl('javascript:alert(1)')).toThrow();
    expect(normalizeCheckPaths(['/', 'ja', '/ja', '  ', '/robots.txt'])).toEqual([
      '/',
      '/ja',
      '/robots.txt',
    ]);
  });

  it('parses local .env files safely without quotes', () => {
    const parsed = parseEnvFile(
      '# comment\nCLARITY_API_TOKEN="demo-token-123"\nBING_WEBMASTER_API_KEY=\'bing-key\'\nEMPTY=\n'
    );
    expect(parsed.CLARITY_API_TOKEN).toBe('demo-token-123');
    expect(parsed.BING_WEBMASTER_API_KEY).toBe('bing-key');
    expect(parsed.EMPTY).toBe('');
  });

  it('parses vercel firewall overview JSON into hourly series and rule summaries', () => {
    const parsed = parseVercelFirewallJson({
      active: {
        firewallEnabled: true,
        rules: [
          {
            id: 'rule_rate_limit_ai_chat_api_9YACqv',
            name: 'Rate limit AI chat API',
            active: true,
          },
        ],
      },
      attackMode: { enabled: false },
      stats: { allow: 269, deny: 17, attacksMitigated: 0 },
      series: [
        {
          action: 'allow',
          timeseries: [
            { timestamp: '2026-11-22T02:00:00.000Z', value: 34 },
            { timestamp: '2026-11-22T03:00:00.000Z', value: 4 },
          ],
        },
        {
          action: 'deny',
          timeseries: [
            { timestamp: '2026-11-22T02:00:00.000Z', value: 1 },
            { timestamp: '2026-11-22T03:00:00.000Z', value: 0 },
          ],
        },
      ],
      topRules: [{ id: 'sys_dos_mitigation', name: 'DDoS Mitigation', total: 17 }],
    });

    expect(parsed.available).toBe(true);
    expect(parsed.allowTotal).toBe(269);
    expect(parsed.denyTotal).toBe(17);
    expect(parsed.activeRules).toHaveLength(1);
    expect(parsed.hourlySeries).toEqual([
      { timestamp: '2026-11-22T02:00:00.000Z', allow: 34, deny: 1 },
      { timestamp: '2026-11-22T03:00:00.000Z', allow: 4, deny: 0 },
    ]);
  });

  it('parses Microsoft Clarity export response blocks into summary metrics', () => {
    const summary = parseClarityExportResponse(
      [
        {
          metricName: 'Traffic',
          information: [
            {
              totalSessionCount: '10',
              distinctUserCount: '7',
              pagesPerSessionPercentage: 1.5,
              Country: 'United States',
              Device: 'PC',
            },
            {
              totalSessionCount: '5',
              distinctUserCount: '4',
              pagesPerSessionPercentage: 2.0,
              Country: 'Thailand',
              Device: 'Mobile',
            },
          ],
        },
        {
          metricName: 'DeadClickCount',
          information: [
            { sessionsCount: '6', sessionsWithMetricPercentage: 33.33, subTotal: '4' },
            { sessionsCount: '1', sessionsWithMetricPercentage: 0, subTotal: '0' },
          ],
        },
        {
          metricName: 'RageClickCount',
          information: [{ sessionsCount: '7', sessionsWithMetricPercentage: 0, subTotal: '0' }],
        },
        {
          metricName: 'QuickbackClick',
          information: [{ sessionsCount: '7', sessionsWithMetricPercentage: 14.29, subTotal: '1' }],
        },
      ],
      3
    );

    expect(summary.totalSessions).toBe(15);
    expect(summary.distinctUsers).toBe(11);
    expect(summary.deadClickSessions).toBe(2);
    expect(summary.rageClickSessions).toBe(0);
    expect(summary.quickbackSessions).toBe(1);
    expect(summary.topCountries[0]).toEqual({ name: 'United States', sessions: 10 });
    expect(summary.topDevices[0]).toEqual({ name: 'PC', sessions: 10 });
  });

  it('parses Bing Webmaster stats responses and Microsoft JSON dates', () => {
    const summary = parseBingStatsResponse({
      siteUrl: 'https://example.com/',
      trafficRaw: {
        d: [
          { Date: '/Date(1763510400000-0800)/', Clicks: 5, Impressions: 120 },
          { Date: '/Date(1763596800000-0800)/', Clicks: 9, Impressions: 210 },
        ],
      },
      queryRaw: {
        d: [
          { Query: 'sample travel guide', Clicks: 4, Impressions: 80, AvgImpressionPosition: 6.2 },
          { Query: 'sample travel guide', Clicks: 3, Impressions: 40, AvgImpressionPosition: 5.0 },
          { Query: 'sample rail pass', Clicks: 2, Impressions: 90, AvgImpressionPosition: 9.5 },
        ],
      },
      crawlRaw: {
        d: [
          { Date: '/Date(1763510400000-0800)/', InIndex: 42, CrawlErrors: 1 },
          { Date: '/Date(1763596800000-0800)/', InIndex: 58, CrawlErrors: 0 },
        ],
      },
    });

    expect(summary.totalClicks).toBe(14);
    expect(summary.totalImpressions).toBe(330);
    expect(summary.indexedPages).toBe(58);
    expect(summary.crawlErrors).toBe(0);
    expect(summary.topQueries[0]).toEqual({
      query: 'sample travel guide',
      clicks: 7,
      impressions: 120,
      avgPosition: 5.8,
    });
  });

  it('resolves GSC domain property URL and parses Search Analytics responses', () => {
    expect(
      resolveGscPropertyUrl({
        url: 'https://example.com',
        gscUrl:
          'https://search.google.com/search-console?resource_id=sc-domain%3Aexample.com',
      })
    ).toBe('sc-domain:example.com');

    const gsc = parseGscAnalyticsResponse({
      siteUrl: 'sc-domain:example.com',
      numOfDays: 28,
      totalsRaw: {
        rows: [{ clicks: 45, impressions: 1200, ctr: 0.0375, position: 11.42 }],
      },
      queriesRaw: {
        rows: [
          { keys: ['ai travel planner'], clicks: 18, impressions: 320, ctr: 0.05625, position: 4.3 },
        ],
      },
      pagesRaw: {
        rows: [{ keys: ['https://example.com/'], clicks: 25, impressions: 600 }],
      },
    });

    expect(gsc.totalClicks).toBe(45);
    expect(gsc.totalImpressions).toBe(1200);
    expect(gsc.avgCtrPct).toBe(3.8);
    expect(gsc.avgPosition).toBe(11.4);
    expect(gsc.topQueries[0].query).toBe('ai travel planner');
    expect(gsc.topPages[0].page).toBe('https://example.com/');
  });

  it('merges Vercel hourly archive and Clarity daily ledger without duplicates', () => {
    const mergedVercel = mergeVercelHourlyArchive(
      [
        { timestamp: '2026-11-30T01:00:00.000Z', allow: 10, deny: 1 },
        { timestamp: '2026-11-30T02:00:00.000Z', allow: 20, deny: 0 },
      ],
      [
        { timestamp: '2026-11-30T02:00:00.000Z', allow: 25, deny: 2 },
        { timestamp: '2026-12-01T02:00:00.000Z', allow: 40, deny: 3 },
      ]
    );
    expect(mergedVercel.archivedHourly).toHaveLength(3);
    expect(mergedVercel.archivedTotals.allow).toBe(75);
    expect(mergedVercel.archivedTotals.deny).toBe(6);
    expect(mergedVercel.archivedTotals.daysRecorded).toBe(2);

    const day1 = mergeClarityDailyArchive(
      [],
      {
        fetchedAt: '2026-11-30T10:00:00.000Z',
        numOfDays: 1,
        totalSessions: 4,
        distinctUsers: 3,
        pagesPerSession: 2.0,
        deadClickSessions: 1,
        rageClickSessions: 0,
        quickbackSessions: 0,
        topCountries: [],
        topDevices: [],
      },
      '2026-11-30'
    );
    const day2 = mergeClarityDailyArchive(
      day1,
      {
        fetchedAt: '2026-12-01T10:00:00.000Z',
        numOfDays: 1,
        totalSessions: 6,
        distinctUsers: 5,
        pagesPerSession: 1.5,
        deadClickSessions: 0,
        rageClickSessions: 0,
        quickbackSessions: 0,
        topCountries: [],
        topDevices: [],
      },
      '2026-12-01'
    );
    expect(day2).toHaveLength(2);
    expect(day2.reduce((acc, r) => acc + r.totalSessions, 0)).toBe(10);

    // Non-1-day Clarity windows should not pollute the daily archive
    const unchanged = mergeClarityDailyArchive(
      day2,
      {
        fetchedAt: '2026-12-01T11:00:00.000Z',
        numOfDays: 3,
        totalSessions: 99,
        distinctUsers: 50,
        pagesPerSession: 1.2,
        deadClickSessions: 0,
        rageClickSessions: 0,
        quickbackSessions: 0,
        topCountries: [],
        topDevices: [],
      },
      '2026-12-01'
    );
    expect(unchanged).toHaveLength(2);
    expect(unchanged[1].totalSessions).toBe(6);
  });

  it('parses GSC daily date series and Bing all-time totals', () => {
    const gsc = parseGscAnalyticsResponse({
      siteUrl: 'https://example.com/',
      numOfDays: 480,
      totalsRaw: { rows: [{ clicks: 12, impressions: 450, ctr: 0.0267, position: 9.2 }] },
      queriesRaw: { rows: [] },
      pagesRaw: { rows: [] },
      datesRaw: {
        rows: [
          { keys: ['2026-11-29'], clicks: 1, impressions: 20, ctr: 0.05, position: 8.1 },
          { keys: ['2026-11-28'], clicks: 0, impressions: 15, ctr: 0, position: 10.4 },
        ],
      },
    });
    expect(gsc.dailySeries).toHaveLength(2);
    expect(gsc.dailySeries?.[0].date).toBe('2026-11-28');
    expect(gsc.dailySeries?.[1].clicks).toBe(1);

    const bingDays = Array.from({ length: 35 }, (_, i) => ({
      Date: `/Date(${Date.UTC(2026, 9, 1 + i)})/`,
      Clicks: 1,
      Impressions: 10,
    }));
    const bing = parseBingStatsResponse({
      siteUrl: 'https://example.com/',
      trafficRaw: { d: bingDays },
      queryRaw: { d: [] },
      crawlRaw: { d: [] },
    });
    expect(bing.dailySeries).toHaveLength(35);
    expect(bing.totalClicks).toBe(28);
    expect(bing.allTimeClicks).toBe(35);
    expect(bing.allTimeImpressions).toBe(350);
  });
});

describe('aiProjects radar helpers', () => {
  it('normalizes file:// URI paths with percent-encoded Chinese segments', () => {
    expect(
      normalizeProjectPath('file:///Users/demo/%E4%B8%AA%E4%BA%BA%E6%80%BB%E6%8E%A7%E9%9D%A2%E6%9D%BF/')
    ).toBe('/Users/demo/个人总控面板');
    expect(normalizeProjectPath('/Users/demo/project///')).toBe('/Users/demo/project');
  });

  it('cleans noisy system prefixes from conversation titles', () => {
    expect(cleanConversationTitle('# Files mentioned by the user\n  修复登录页面样式  ')).toBe(
      '修复登录页面样式'
    );
    expect(cleanConversationTitle('<environment_context>foo</environment_context> 止水台优化')).toBe(
      '止水台优化'
    );
  });

  it('parses markdown checklist completion counts accurately', () => {
    const md = `
# Tasks
- [x] Build backend
- [X] Build frontend
- [ ] Write docs
- [/] Verify E2E
`;
    expect(parseTaskChecklist(md)).toEqual({ done: 2, total: 4 });
    expect(parseTaskChecklist('No checklist items here')).toEqual({ done: 0, total: 0 });
  });

  it('classifies hyphen-dated Codex scratch chats, AG playground dirs, and New project folders as scratch', () => {
    expect(isScratchOrGenericPath('/Users/demo/Documents/Codex/2026-04-23-new-chat')).toBe(true);
    expect(isScratchOrGenericPath('/Users/demo/Documents/Codex/2026-04-23-new-chat-2')).toBe(true);
    expect(isScratchOrGenericPath('/Users/demo/Documents/antigravity/magical-carson')).toBe(true);
    expect(isScratchOrGenericPath('/Users/demo/Documents/antigravity/radiant-oppenheimer/出题工作台')).toBe(false);
    expect(isScratchOrGenericPath('/Users/demo/Documents/New project')).toBe(true);
    expect(isScratchOrGenericPath('/Users/demo/Documents/New project 2')).toBe(true);
    expect(isScratchOrGenericPath('/Users/demo/Desktop/SampleInteractiveCourse')).toBe(false);
    expect(isScratchOrGenericPath('/Users/demo/个人总控面板')).toBe(false);
  });

  it('infers universal domain categories cleanly for projects', () => {
    expect(
      inferAiProjectCategory(
        'command-deck',
        '/Users/demo/workspace/command-deck',
        'AI agent 工作台与自动化'
      )
    ).toBe('AI 与自动化');
    expect(
      inferAiProjectCategory(
        'knowledge-atlas',
        '/Users/demo/workspace/knowledge-atlas',
        'markdown docs & notes'
      )
    ).toBe('内容与文档');
    expect(
      inferAiProjectCategory(
        'desktop-client',
        '/Users/demo/workspace/desktop-client',
        'react frontend and tauri server app'
      )
    ).toBe('工程开发');
    expect(
      inferAiProjectCategory(
        'eval-benchmark',
        '/Users/demo/workspace/eval-benchmark',
        '实验与调研报告'
      )
    ).toBe('调研与实验');
    expect(
      inferAiProjectCategory('misc-folder', '/Users/demo/Desktop/misc-folder', '')
    ).toBe('综合工作区');
  });
});

describe('DeepSeek AI client & daily digest helpers', () => {
  it('redacts sensitive credentials before sending context to external LLMs', () => {
    const raw = [
      '正常项目说明：HSK 3.0 备考项目进展顺利',
      'key=sk-1234567890abcdef1234567890',
      'token: ghp_abcdefghijklmnopqrstuvwxyz123456',
      '密码：MySecretPass999',
      'jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
    ].join('\n');
    const safe = sanitizeForLlm(raw);
    expect(safe).toContain('HSK 3.0 备考项目进展顺利');
    expect(safe).not.toContain('sk-1234567890abcdef1234567890');
    expect(safe).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz123456');
    expect(safe).not.toContain('MySecretPass999');
    expect(safe).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
  });

  it('parses both raw JSON and fenced JSON outputs and estimates DeepSeek costs', () => {
    expect(parseDeepSeekJsonOutput<{ ok: boolean }>('{"ok":true}')).toEqual({ ok: true });
    expect(
      parseDeepSeekJsonOutput<{ headline: string }>('思考完毕：\n```json\n{"headline":"测试"}\n```')
    ).toEqual({ headline: '测试' });
    expect(estimateDeepSeekCostRmb('deepseek-chat', 2000, 500)).toBeCloseTo(0.0055, 4);
    expect(estimateDeepSeekCostRmb('deepseek-reasoner', 2000, 500)).toBeCloseTo(0.016, 4);
  });

  it('parses daily digest markdown fallback into sections and action items', () => {
    const md = `# 🌅 参谋晨报 | AI Agent
**参谋定位**：资深产品参谋

## 1. AI 前沿：新模型发布
内容详情 [链接](https://example.com)

## 🎯 当下值得跟进的参谋行动点（Actionable Follow-ups）
1. **【安全止血 · 今日必做】排查密钥隔离**：
   - 检查所有测试环境密钥权限。
2. **【工程减法】精简自动化工具**：
   - 合并冗余脚本。
`;
    const parsed = parseDailyMarkdownFallback('2026-11-23-晨报.md', '/tmp/2026-11-23-晨报.md', md);
    expect(parsed.date).toBe('2026-11-23');
    expect(parsed.title).toContain('参谋晨报');
    expect(parsed.sections).toHaveLength(1);
    expect(parsed.actionItems).toHaveLength(2);
    expect(parsed.actionItems[0].tag).toBe('安全止血 · 今日必做');
    expect(parsed.actionItems[0].title).toBe('排查密钥隔离');
  });

  it('computes practical clothing and outing advice from weather and AQI signals', () => {
    const advice = computeClothingAdvice({
      city: { id: 'hz', name: '杭州', region: '浙江', latitude: 30.27, longitude: 120.15, timezone: 'Asia/Shanghai' },
      current: {
        temperature: 16.5,
        apparentTemperature: 15.6,
        humidity: 60,
        windSpeed: 5,
        weatherCode: 3,
        isDay: true,
        precipitation: 0,
      },
      airQuality: { usAqi: 135, pm25: 45.9, pm10: 49.1, uvIndex: 1 },
      hourly: [{ time: '2026-11-23T15:00', temperature: 16, weatherCode: 3, precipitationProbability: 65 }],
      daily: [{ date: '2026-11-23', weatherCode: 51, tempMax: 17, tempMin: 8, precipitationProbabilityMax: 78, sunrise: '', sunset: '' }],
      fetchedAt: '',
      fromCache: false,
    });
    expect(advice.level).toBe('偏凉微寒');
    expect(advice.tips.some((t) => t.label.includes('昼夜温差'))).toBe(true);
    expect(advice.tips.some((t) => t.label.includes('降水概率'))).toBe(true);
    expect(advice.tips.some((t) => t.label.includes('口罩'))).toBe(true);
  });

  it('classifies local API vault folders by owner, category, badges, and safe docs only', () => {
    const personalCloud = classifyApiVaultItem('京东云（自己）', [
      'codex_huizhilu.pem',
      '服务器连接说明.md',
    ]);
    expect(personalCloud.owner).toBe('personal');
    expect(personalCloud.category).toBe('云主机与存储');
    expect(personalCloud.credentialBadges).toContain('PEM 私钥');
    expect(personalCloud.credentialBadges).toContain('含文档');
    expect(personalCloud.docFileName).toBe('服务器连接说明.md');

    const companyVoice = classifyApiVaultItem('有道智云（公司）', [
      'API_KEY.txt',
      '接口文档.pdf',
    ]);
    expect(companyVoice.owner).toBe('company');
    expect(companyVoice.category).toBe('生图与音视频');
    expect(companyVoice.credentialBadges).toContain('密钥文件');
    expect(companyVoice.docFileName).toBe('接口文档.pdf');

    const webMonitor = classifyApiVaultItem('网站监控接口（Clarity_Bing_GSC）', [
      '.env',
      'gsc-service-account.json',
      'README.md',
    ]);
    expect(webMonitor.owner).toBe('personal');
    expect(webMonitor.category).toBe('代码与监控');
    expect(webMonitor.credentialBadges).toContain('.env 凭证');
    expect(webMonitor.credentialBadges).toContain('JSON 凭证');
    expect(webMonitor.docFileName).toBe('README.md');

    const secretOnly = classifyApiVaultItem('github 个人 恢复码', [
      'github-recovery-codes.txt',
    ]);
    expect(secretOnly.owner).toBe('personal');
    expect(secretOnly.category).toBe('代码与监控');
    expect(secretOnly.credentialBadges).toContain('恢复码');
    expect(secretOnly.docFileName).toBeUndefined();
  });

  it('parses wttr.in fallback payloads cleanly and keeps cached data visible on error', () => {
    expect(mapWwoToWmoCode(113)).toBe(0);
    expect(mapWwoToWmoCode(176)).toBe(51);
    expect(parseWttr12hTime('2026-11-23', '06:31 AM')).toBe('2026-11-23T06:31');
    expect(parseWttr12hTime('2026-11-23', '05:00 PM')).toBe('2026-11-23T17:00');

    const parsed = parseWttrPayload(
      {
        id: 'hangzhou',
        name: '杭州',
        region: '中国 · 浙江省',
        latitude: 30.2741,
        longitude: 120.1551,
        timezone: 'Asia/Shanghai',
      },
      {
        current_condition: [
          {
            temp_C: '15',
            FeelsLikeC: '14',
            humidity: '68',
            windspeedKmph: '5',
            precipMM: '0.1',
            weatherCode: '176',
          },
        ],
        weather: [
          {
            date: '2026-11-23',
            maxtempC: '16',
            mintempC: '11',
            astronomy: [{ sunrise: '06:31 AM', sunset: '05:00 PM' }],
            hourly: [
              { time: '1200', tempC: '15', weatherCode: '176', chanceofrain: '65' },
              { time: '1500', tempC: '14', weatherCode: '122', chanceofrain: '40' },
            ],
          },
        ],
      },
      { usAqi: 138, pm25: 47.1, pm10: 49.8 }
    );

    expect(parsed.current.temperature).toBe(15);
    expect(parsed.current.weatherCode).toBe(51);
    expect(parsed.airQuality?.usAqi).toBe(138);
    expect(parsed.daily[0].sunrise).toBe('2026-11-23T06:31');
    expect(hasValidWeatherData(parsed)).toBe(true);
    expect(hasValidWeatherData({ ...parsed, fromCache: true, error: '已回退缓存' })).toBe(true);
    expect(
      hasValidWeatherData({
        ...parsed,
        current: { ...parsed.current, weatherCode: -1 },
        hourly: [],
        daily: [],
      })
    ).toBe(false);

    expect(mapNmcWeatherToWmoCode('晴')).toBe(0);
    expect(mapNmcWeatherToWmoCode('多云')).toBe(2);
    expect(mapNmcWeatherToWmoCode('小雨')).toBe(61);
    const nmcParsed = parseNmcPayload(
      {
        id: 'hangzhou',
        name: '杭州',
        region: '中国 · 浙江省',
        latitude: 30.2741,
        longitude: 120.1551,
        timezone: 'Asia/Shanghai',
      },
      {
        data: {
          real: {
            publish_time: '2026-12-03 15:00',
            weather: { temperature: 20.1, feelst: 20.6, humidity: 72, rain: 0, info: '-' },
            wind: { speed: 2.5 },
            sunriseSunset: { sunrise: '2026-12-03 06:39', sunset: '2026-12-03 16:58' },
          },
          air: { forecasttime: '2026-12-03 14:00', aqi: 66, text: '良' },
          predict: {
            detail: [
              {
                date: '2026-12-03',
                precipitation: 0,
                day: { weather: { info: '多云', temperature: '21' } },
                night: { weather: { info: '多云', temperature: '14' } },
              },
              {
                date: '2026-12-04',
                precipitation: 0.4,
                day: { weather: { info: '多云', temperature: '23' } },
                night: { weather: { info: '小雨', temperature: '15' } },
              },
            ],
          },
        },
      }
    );
    expect(nmcParsed.current.temperature).toBe(20.1);
    expect(nmcParsed.current.windSpeed).toBe(9);
    expect(nmcParsed.current.weatherCode).toBe(2);
    expect(nmcParsed.airQuality?.usAqi).toBe(66);
    expect(nmcParsed.hourly).toHaveLength(12);
    expect(nmcParsed.daily).toHaveLength(2);
    expect(nmcParsed.daily[0].sunrise).toBe('2026-12-03T06:39');
    expect(nmcParsed.error).toBeUndefined();
  });
});

describe('social media matrix catalog helpers', () => {
  it('computes posting health accurately across ok, due_soon, overdue, and inactive states', () => {
    expect(
      computePostingHealth(
        { status: 'active', cadenceDays: 7, lastPostedAt: '2026-11-22' },
        '2026-11-23'
      ).state
    ).toBe('ok');

    expect(
      computePostingHealth(
        { status: 'active', cadenceDays: 7, lastPostedAt: '2026-11-17' },
        '2026-11-23'
      ).state
    ).toBe('due_soon');

    const overdue = computePostingHealth(
      { status: 'active', cadenceDays: 3, lastPostedAt: '2026-11-15' },
      '2026-11-23'
    );
    expect(overdue.state).toBe('overdue');
    expect(overdue.daysSincePost).toBe(8);

    expect(
      computePostingHealth(
        { status: 'paused', cadenceDays: 3, lastPostedAt: '2026-10-01' },
        '2026-11-23'
      ).state
    ).toBe('inactive');
  });

  it('computes follower deltas and masks plaintext 11-digit phone numbers', () => {
    expect(
      computeFollowerDelta([
        { date: '2026-11-10', count: 1200 },
        { date: '2026-11-23', count: 1380 },
      ])
    ).toBe(180);
    expect(computeFollowerDelta([{ date: '2026-11-23', count: 500 }])).toBeNull();
    expect(maskPhoneIfPlain('13812345678')).toBe('138****5678');
    expect(maskPhoneIfPlain('+86-13987654321')).toBe('+86-139****4321');
    expect(maskPhoneIfPlain('138****5678')).toBe('138****5678');
  });

  it('parses pasted TSV/CSV social accounts, detects duplicates, and blocks secrets', () => {
    const pasted = [
      '平台\t项目\t昵称\t账号ID\t状态\t登录环境\t绑定手机\t粉丝数\t备注',
      '小红书\t示例项目\t示例官号\t@demo_brand\t正常运营\tChrome Profile 1\t13812345678\t2.4w\t主号',
      '小红书\t示例项目\t重复测试号\t@demo_brand\t养号期\tEgo Lite\t\t300\t重复ID',
      'YouTube\tDemoApp\t测试泄露\t@leak\t正常运营\tChrome\t\t100\tpassword: MyRealPassword123',
    ].join('\n');

    const res = parseBatchSocialText(pasted);
    expect(res.validCount).toBe(1);
    expect(res.duplicateCount).toBe(1);
    expect(res.errorCount).toBe(1);

    const valid = res.rows[0].draft;
    expect(valid.platform).toBe('xiaohongshu');
    expect(valid.bindPhone).toBe('138****5678');
    expect(valid.loginApp).toBe('chrome');
    expect(valid.loginProfile).toBe('Profile 1');
    expect(valid.followers).toBe(24000);
    expect(res.rows[1].duplicateOf).toBeTruthy();
    expect(res.rows[2].error).toContain('安全拦截');
  });
});

describe('githubAccounts helpers', () => {
  it('parses HTTPS, SSH, and credential-embedded GitHub remote URLs without leaking credentials', () => {
    expect(parseGithubRemoteUrl('https://github.com/acme-org/demo-service.git')).toEqual({
      owner: 'acme-org',
      repo: 'demo-service',
      fullName: 'acme-org/demo-service',
      hasEmbeddedCredential: false,
    });

    expect(parseGithubRemoteUrl('git@github.com:alice/notes-repo.git')).toEqual({
      owner: 'alice',
      repo: 'notes-repo',
      fullName: 'alice/notes-repo',
      hasEmbeddedCredential: false,
    });

    expect(
      parseGithubRemoteUrl('https://demo-user:demo-placeholder@github.com/alice/notes-repo.git')
    ).toEqual({
      owner: 'alice',
      repo: 'notes-repo',
      fullName: 'alice/notes-repo',
      hasEmbeddedCredential: true,
    });

    expect(parseGithubRemoteUrl('ssh://git@ssh.github.com:443/bob/open-project.git')).toEqual({
      owner: 'bob',
      repo: 'open-project',
      fullName: 'bob/open-project',
      hasEmbeddedCredential: false,
    });

    expect(parseGithubRemoteUrl('git@codeup.aliyun.com:org/repo.git')).toBeNull();
  });

  it('resolves git credential helper precedence including empty reset lines', () => {
    expect(parseGitConfigGetAllLines('')).toEqual([]);
    expect(parseGitConfigGetAllLines('osxkeychain\n')).toEqual(['osxkeychain']);
    expect(
      parseGitConfigGetAllLines('\n!/opt/homebrew/bin/gh auth git-credential\n')
    ).toEqual(['', '!/opt/homebrew/bin/gh auth git-credential']);

    expect(
      resolveCredentialHelperMode(
        parseGitConfigGetAllLines('osxkeychain\n'),
        parseGitConfigGetAllLines('\n!/opt/homebrew/bin/gh auth git-credential\n')
      )
    ).toEqual({
      mode: 'gh',
      effectiveHelpers: ['!/opt/homebrew/bin/gh auth git-credential'],
    });

    expect(resolveCredentialHelperMode(['osxkeychain'], [])).toEqual({
      mode: 'osxkeychain',
      effectiveHelpers: ['osxkeychain'],
    });

    expect(resolveCredentialHelperMode(['osxkeychain'], [''])).toEqual({
      mode: 'other',
      effectiveHelpers: [],
    });
  });

  it('validates GitHub logins and guards configurable readonly repositories', () => {
    expect(isValidGithubLogin('demo-org')).toBe(true);
    expect(isValidGithubLogin('alice-dev')).toBe(true);
    expect(isValidGithubLogin('-bad')).toBe(false);
    expect(isValidGithubLogin('bad/login')).toBe(false);

    const protectedDirs = [
      '/Users/demo/workspace/client-ios',
      '/Users/demo/workspace/client-android',
    ];
    expect(
      isReadonlyProtectedRepoPath('/Users/demo/workspace/client-ios', protectedDirs)
    ).toBe(true);
    expect(
      isReadonlyProtectedRepoPath('/Users/demo/workspace/client-android/app', protectedDirs)
    ).toBe(true);
    expect(
      isReadonlyProtectedRepoPath('/Users/demo/workspace/main-app', protectedDirs)
    ).toBe(false);
  });
});

describe('M1 personal memory, M2 relay monitor, and M3 global assistant helpers', () => {
  it('parses markdown frontmatter and blocks unsafe path traversal slugs', () => {
    const md = `---
title: 关于我
category: 个人档案
tags: [独立开发, 产品, AI]
---

# 忽略的副标题
常驻杭州，专注 AI 与汉语教学产品。`;
    const meta = parseMarkdownMeta(md, 'fallback.md', '默认');
    expect(meta.title).toBe('关于我');
    expect(meta.category).toBe('个人档案');
    expect(meta.tags).toEqual(['独立开发', '产品', 'AI']);
    expect(meta.preview).toContain('常驻杭州');

    expect(sanitizeMemorySlug('2026复盘.md')).toBe('2026复盘');
    expect(() => sanitizeMemorySlug('../etc/passwd')).toThrow();
  });

  it('masks API keys, extracts multiple unique keys per provider, and generates deterministic key IDs', () => {
    expect(maskApiKey('sk-1234567890abcdef9988')).toBe('sk-****9988');
    expect(maskApiKey('')).toBe('未配置');

    const extracted = extractCandidateKeysFromText(
      'key1 = sk-aaaaaaaaaaaaaaaaaaaa1111\nkey2 = sk-bbbbbbbbbbbbbbbbbbbb2222\ndup = sk-aaaaaaaaaaaaaaaaaaaa1111\nfake = sk-your-api-key-here123456',
      'zhihe',
      'api.lk888.ai'
    );
    expect(extracted).toEqual(['sk-aaaaaaaaaaaaaaaaaaaa1111', 'sk-bbbbbbbbbbbbbbbbbbbb2222']);
    expect(makeDeterministicKeyId('sk-aaaaaaaaaaaaaaaaaaaa1111')).toBe(
      makeDeterministicKeyId('sk-aaaaaaaaaaaaaaaaaaaa1111')
    );
    expect(makeDeterministicKeyId('sk-aaaaaaaaaaaaaaaaaaaa1111')).not.toBe(
      makeDeterministicKeyId('sk-bbbbbbbbbbbbbbbbbbbb2222')
    );

    const newApiPrices = parseNewApiPricingResponse(
      {
        group_ratio: { default: 1 },
        data: [
          { model_name: 'gpt-4o', quota_type: 0, model_ratio: 1.25, completion_ratio: 4 },
          { model_name: 'gpt-image-2.5', quota_type: 1, model_price: 0.01 },
        ],
      },
      'relay-demo',
      'Demo Relay',
      2.0 // ¥2 = $1 special recharge rate
    );
    expect(newApiPrices).toHaveLength(2);
    // ratio 1.25 * $2/1M = $2.5/1M -> * ¥2 = ¥5/1M input, *4 = ¥20/1M output
    expect(newApiPrices[0].inputRmbPerM).toBe(5);
    expect(newApiPrices[0].outputRmbPerM).toBe(20);
    // per call $0.01 * ¥2 = ¥0.02
    expect(newApiPrices[1].perCallRmb).toBe(0.02);

    const orParsed = parseOpenRouterModelsResponse(
      {
        data: [
          { id: 'deepseek/deepseek-chat', pricing: { prompt: '0.0000003', completion: '0.0000009' } },
        ],
      },
      'relay-or',
      'OpenRouter',
      7.25
    );
    expect(orParsed.models).toEqual(['deepseek/deepseek-chat']);
    expect(orParsed.prices[0].inputRmbPerM).toBeCloseTo(2.175, 2);

    const logs = parseNewApiUsageLogs(
      {
        data: [
          {
            created_at: 1795400000,
            model_name: 'gpt-5.6-sol',
            quota: 250000, // $0.5 -> ¥1.0 at rate=2
            prompt_tokens: 1000,
            completion_tokens: 500,
          },
        ],
      },
      2.0
    );
    expect(logs?.totalRequests).toBe(1);
    expect(logs?.totalCostRmb).toBe(1);
    expect(logs?.byModel[0].modelId).toBe('gpt-5.6-sol');
  });

  it('resolves NewAPI non-default enable_groups, status rate, StarLink public channels, and Zhihe pricing/usage', () => {
    // 1. NewAPI /api/status heuristic (including chenlinbc price=10 + usd_exchange_rate=1)
    expect(parseNewApiStatusResponse({ data: { price: 0.8, usd_exchange_rate: 7.3, docs_link: 'https://apifox.com/demo' } }))
      .toEqual({ detectedRate: 0.8, docsLink: 'https://apifox.com/demo', systemName: undefined });
    expect(parseNewApiStatusResponse({ data: { price: 10, usd_exchange_rate: 1, docs_link: 'https://docs.newapi.pro' } }))
      .toEqual({ detectedRate: 1, docsLink: 'https://docs.newapi.pro', systemName: undefined });

    // 2. NewAPI enable_groups group_ratio selection (e.g. ZIKL without default group)
    const ziklPrices = parseNewApiPricingResponse(
      {
        group_ratio: { 'claude-krio': 0.42, '福利分组1k图': 0.008, 'im2.5-1、2、4k': 0.17 },
        data: [
          { model_name: 'claude-fable-5', quota_type: 0, model_ratio: 5, completion_ratio: 5, enable_groups: ['claude-krio'] },
          { model_name: 'gpt-image-2.5-sunburst', quota_type: 1, model_price: 1, enable_groups: ['im2.5-1、2、4k', '福利分组1k图'] },
        ],
      },
      'relay-zikl',
      'ZIKL',
      7.3
    );
    expect(ziklPrices).toHaveLength(2);
    // 5 * $2 * 0.42 = $4.2/1M -> * 7.3 = ¥30.66
    expect(ziklPrices[0].rawInputPrice).toBeCloseTo(4.2, 2);
    expect(ziklPrices[0].inputRmbPerM).toBeCloseTo(30.66, 2);
    expect(ziklPrices[0].groupName).toContain('claude-krio');
    // lowest group 0.008 -> $0.008 * 7.3 = ¥0.0584
    expect(ziklPrices[1].perCallRmb).toBeCloseTo(0.0584, 4);
    expect(ziklPrices[1].groupName).toContain('福利分组1k图');

    // 3. StarLink public channels
    const sl = parseStarLinkPublicChannels(
      {
        data: [
          {
            platforms: [
              {
                platform: 'openai',
                groups: [
                  { name: 'GPT低价分组', rate_multiplier: 0.15 },
                  { name: 'GPT稳定分组', rate_multiplier: 0.35 },
                ],
                supported_models: [
                  {
                    name: 'gpt-5.6-sol',
                    pricing: { billing_mode: 'token', input_price: 0.000005, output_price: 0.00003 },
                  },
                ],
              },
              {
                platform: 'openai',
                groups: [{ name: 'image普通生图', rate_multiplier: 1 }],
                supported_models: [
                  {
                    name: 'gpt-image-2',
                    pricing: { billing_mode: 'per_request', per_request_price: 0.1 },
                  },
                ],
              },
            ],
          },
        ],
      },
      'relay-starlink',
      'Starlink',
      7.25
    );
    expect(sl.models).toEqual(['gpt-5.6-sol', 'gpt-image-2']);
    const solPrice = sl.prices.find((p) => p.modelId === 'gpt-5.6-sol')!;
    // $5/1M * 0.15 = $0.75/1M -> * 7.25 = ¥5.4375
    expect(solPrice.rawInputPrice).toBeCloseTo(0.75, 2);
    expect(solPrice.inputRmbPerM).toBeCloseTo(5.4375, 4);
    const imgPrice = sl.prices.find((p) => p.modelId === 'gpt-image-2')!;
    expect(imgPrice.pricingType).toBe('per_call');
    expect(imgPrice.perCallRmb).toBeCloseTo(0.725, 3);

    // 4. Zhihe pricing & usage
    const zhiheCall = parseZhiheModelPricing(
      {
        channel_groups: [
          { group_name: 'XT-25vip', is_active: true, excluded_for_this_key: false, billing_method: '按次', base_price: 0.0226, min_price: 0.0226, current_time_discount: 1 },
        ],
      },
      'tt-image-2.5',
      'relay-zhihe',
      '智核'
    );
    expect(zhiheCall?.pricingType).toBe('per_call');
    expect(zhiheCall?.perCallRmb).toBeCloseTo(0.0226, 4);

    const zhiheUsage = parseZhiheUsageResponse({
      by_model: [{ model: 'tt-image-2.6-guan', count: 26, cost: 3.8567 }],
      grand_total: { count: 26, cost: 3.8567 },
    });
    expect(zhiheUsage?.totalRequests).toBe(26);
    expect(zhiheUsage?.totalCostRmb).toBeCloseTo(3.8567, 4);

    // 5. BYY MiniMax H3 (multi-resolution) & Juhaozhen H3 (fast/high/ultra) & AIHUB/Zhihe per-second resolution parsers
    const byy = parseByyModelsResponse(
      {
        data: [
          {
            id: 'h3-video',
            pricing: {
              minimumCredits: 6,
              perSecond: [
                { resolution: '480p', credits: 1.6 },
                { resolution: '768p', credits: 3.5 },
                { resolution: '1080p', credits: 8.5 },
              ],
              perOutput: [],
            },
          },
          {
            id: 'img-2',
            pricing: { perSecond: [], perOutput: [{ quality: 'standard', credits: 4 }] },
          },
        ],
      },
      'relay-byy',
      'BYY'
    );
    expect(byy.models).toEqual(['h3-video', 'img-2']);
    expect(byy.prices).toHaveLength(4);
    expect(byy.prices.find((p) => p.variant === '480p')?.perCallRmb).toBeCloseTo(0.08, 4);
    expect(byy.prices.find((p) => p.variant === '768p')?.perCallRmb).toBeCloseTo(0.175, 4);
    expect(byy.prices.find((p) => p.variant === '1080p')?.perCallRmb).toBeCloseTo(0.425, 4);
    expect(byy.prices.find((p) => p.modelId === 'img-2')?.perCallRmb).toBeCloseTo(0.04, 4);

    const jhz = parseJuhaozhenCapabilities(
      {
        pricing: {
          cnyPerCredit: 0.02,
          activeRates: { '576P': 1.5, '768P': 2.5 },
          timeSlot: { name: '夜间' },
          qualityMultipliers: { fast: 0.4, high: 1, ultra: 2 },
          promotion: {
            enabled: true,
            name: '全模型免费',
            discountRate: 0.01,
            startsAt: '2026-11-16T16:00:00.000Z',
            endsAt: '2026-11-30T15:59:59.000Z',
          },
        },
      },
      'relay-jhz',
      '聚好帧 H3',
      Date.parse('2026-11-24T00:00:00.000Z')
    );
    expect(jhz.promoLabel).toBe('全模型免费(0.1折)');
    expect(jhz.prices).toHaveLength(6);
    const fast576 = jhz.prices.find((p) => p.modelId === 'minimax-h3-576p-fast')!;
    const ultra768 = jhz.prices.find((p) => p.modelId === 'minimax-h3-768p-ultra')!;
    // 1.5 * 0.4 * 0.01 * 0.02 * 5s = ¥0.0006; 2.5 * 2 * 0.01 * 0.02 * 5s = ¥0.005
    expect(fast576.perCallRmb).toBeCloseTo(0.0006, 4);
    expect(ultra768.perCallRmb).toBeCloseTo(0.005, 4);

    // NewAPI per-second multi-resolution description (AIHUB CC minimax-h3)
    const aihubH3 = parseNewApiPricingResponse(
      {
        data: [
          {
            model_name: 'minimax-h3',
            quota_type: 1,
            model_price: 0.19,
            enable_groups: ['default'],
            description: '支持 768P（¥0.19/秒）与 2K（¥0.25/秒）多清晰度按秒计费',
          },
        ],
        group_ratio: { default: 1 },
      },
      'relay-aihub',
      'AIHUB CC',
      1
    );
    expect(aihubH3).toHaveLength(2);
    expect(aihubH3[0]).toMatchObject({ variant: '768P', perSecondRmb: 0.19, perCallRmb: 0.95, priceUnit: '5秒' });
    expect(aihubH3[1]).toMatchObject({ variant: '2K', perSecondRmb: 0.25, perCallRmb: 1.25, priceUnit: '5秒' });

    // Zhihe per-second multi-resolution pricing
    const zhiheH3 = parseZhiheModelPricingList(
      {
        channel_groups: [
          {
            group_name: 'MC-H3特价',
            is_active: true,
            excluded_for_this_key: false,
            billing_method: '按秒',
            base_price: 0.1172,
            min_price: 0.1172,
            option_prices: [
              { param_name: 'resolution', option_value: '768P', final_price: 0.1172 },
              { param_name: 'resolution', option_value: '1080P', final_price: 0.2198 },
              { param_name: 'resolution', option_value: '2K', final_price: 0.2344 },
            ],
          },
        ],
      },
      'minimax-h3',
      'relay-zhihe',
      '智核'
    );
    expect(zhiheH3).toHaveLength(3);
    expect(zhiheH3[0]).toMatchObject({ variant: '768P', perSecondRmb: 0.1172, perCallRmb: 0.586, priceUnit: '5秒' });
    expect(zhiheH3[1]).toMatchObject({ variant: '1080P', perSecondRmb: 0.2198, perCallRmb: 1.099, priceUnit: '5秒' });

    // 6. Bookmark auto-category fallback for generic folders
    expect(
      inferBookmarkCategory('BYY minimax h3 视频创作', 'https://byy.jj.link/', '学术·求职·影音', '影视动漫与阅读')
    ).toEqual({ topCategory: 'AI 音视频与生图', subCategory: 'AI 视频生成与剪辑' });
    expect(
      inferBookmarkCategory('heartbeat - product & brand Design', 'https://heartbeat.ua/', '学术·求职·影音', '影视动漫与阅读')
    ).toEqual({ topCategory: '设计与前端动效', subCategory: 'UI 灵感与案例库' });
  });

  it('extracts bilingual query terms and ranks relevant Stillwater corpus candidates', () => {
    const terms = extractQueryTerms('对比一下我中转站里 deepseek 和 claude 的价格');
    expect(terms).toContain('deepseek');
    expect(terms).toContain('claude');
    expect(terms).toContain('价格');

    const ranked = scoreCorpusCandidates(
      '哪个中转站跑 deepseek 最便宜',
      [
        { module: 'weather', moduleLabel: '天气', title: '杭州阴天', text: '今天15度有小雨' },
        {
          module: 'api_relays',
          moduleLabel: '中转站监控',
          title: 'DeepSeek 官方',
          text: 'deepseek-chat 入¥2/出¥3 每1M，余额¥50',
        },
        {
          module: 'tasks',
          moduleLabel: '任务',
          title: 'YCT课程修改',
          text: '修改少儿中文互动题型',
        },
      ],
      2
    );
    expect(ranked[0].module).toBe('api_relays');
    expect(ranked[0].title).toBe('DeepSeek 官方');
  });

  it('strictly scopes task batch selection to visible tasks across board/table views, collapses, and filters', () => {
    const mkTask = (id: string, status: TaskItem['status'], priority: TaskItem['priority']): TaskItem => ({
      id,
      title: id,
      status,
      priority,
      dueDate: '',
      completedAt: '',
      tag: '内容',
      projectId: '',
      notes: '',
      createdAt: '2026-11-24T00:00:00Z',
      updatedAt: '2026-11-24T00:00:00Z',
    });
    const all = [
      mkTask('t-todo', 'todo', 'p0'),
      mkTask('t-prog', 'in_progress', 'p1'),
      mkTask('t-done', 'done', 'p2'),
      mkTask('t-back-p0', 'backlog', 'p0'),
      mkTask('t-back-p1', 'backlog', 'p1'),
    ];
    const noneCollapsed = { p0: false, p1: false, p2: false, p3: false };

    // 1. Board view with collapsed backlog excludes backlog tasks
    const boardCollapsed = getVisibleSelectableTasks({
      filtered: all,
      view: 'board',
      statusFilter: 'all',
      showBacklogBody: false,
      collapsed: noneCollapsed,
    });
    expect(boardCollapsed.map((t) => t.id)).toEqual(['t-todo', 't-prog', 't-done']);

    // 2. Board view with expanded backlog includes backlog tasks
    const boardExpanded = getVisibleSelectableTasks({
      filtered: all,
      view: 'board',
      statusFilter: 'all',
      showBacklogBody: true,
      collapsed: noneCollapsed,
    });
    expect(boardExpanded.map((t) => t.id)).toEqual(['t-todo', 't-prog', 't-done', 't-back-p0', 't-back-p1']);

    // 3. Table view under 'all' status excludes hidden backlog AND collapsed priority quadrants
    const tableVisible = getVisibleSelectableTasks({
      filtered: all,
      view: 'table',
      statusFilter: 'all',
      showBacklogBody: true,
      collapsed: { p0: false, p1: true, p2: false, p3: false },
    });
    expect(tableVisible.map((t) => t.id)).toEqual(['t-todo', 't-done']);

    // 4. Table view under 'backlog' status includes only uncollapsed backlog tasks
    const tableBacklog = getVisibleSelectableTasks({
      filtered: all.filter((t) => t.status === 'backlog'),
      view: 'table',
      statusFilter: 'backlog',
      showBacklogBody: true,
      collapsed: { p0: false, p1: true, p2: false, p3: false },
    });
    expect(tableBacklog.map((t) => t.id)).toEqual(['t-back-p0']);

    // 5. Pruning permanently drops hidden IDs so switching filters/expanding back never resurrects ghost checkmarks
    const selected = new Set(['t-todo', 't-back-p0', 't-prog']);
    const pruned = pruneSelectedSet(selected, new Set(tableVisible.map((t) => t.id)));
    expect(Array.from(pruned)).toEqual(['t-todo']);
    // No-op pruning returns the same Set reference to avoid unnecessary React re-renders
    expect(pruneSelectedSet(pruned, new Set(tableVisible.map((t) => t.id)))).toBe(pruned);
  });

  it('redacts secrets recursively, validates scopes, and enforces read-only MCP scope isolation', async () => {
    const redacted = deepRedactForExternalAi({
      title: 'Key sk-1234567890abcdef123456 and nap_abcdef1234567890 and sc_live_abcdef1234567890',
      nested: {
        header: 'Authorization: Bearer sw_ro_0123456789abcdef0123456789abcdef',
        apiKey: 'should-be-stripped',
        accessToken: 'should-be-stripped',
        safe: 'hello stillwater',
      },
    });
    expect(redacted.title).not.toContain('sk-1234567890');
    expect(redacted.title).not.toContain('nap_abcdef');
    expect(redacted.title).not.toContain('sc_live_abcdef');
    expect(redacted.nested.header).not.toContain('sw_ro_012345');
    expect('apiKey' in redacted.nested).toBe(false);
    expect('accessToken' in redacted.nested).toBe(false);
    expect(redacted.nested.safe).toBe('hello stillwater');

    expect(sanitizeScopes(['tasks_projects', 'invalid_scope', 'tasks_projects', 'relays'])).toEqual([
      'tasks_projects',
      'relays',
    ]);

    const spec = buildExternalAiOpenApiSpec(4318);
    expect(spec.openapi).toBe('3.1.0');
    for (const methods of Object.values(spec.paths)) {
      expect(Object.keys(methods)).toEqual(['get']);
    }

    // MCP initialize & tools/list scoped to tasks_projects only
    const initRes = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    expect((initRes?.result as { serverInfo?: { name?: string } })?.serverInfo?.name).toBe(
      'stillwater-deck'
    );

    const listRes = await handleMcpRequest(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      'tasks_projects'
    );
    const toolNames = ((listRes?.result as { tools?: Array<{ name: string }> })?.tools ?? []).map(
      (t) => t.name
    );
    expect(toolNames).toContain('stillwater_overview');
    expect(toolNames).toContain('stillwater_list_tasks');
    expect(toolNames).not.toContain('stillwater_get_relays');
    expect(toolNames).not.toContain('stillwater_list_social');

    // Calling a tool outside granted scope returns explicit SCOPE_FORBIDDEN error
    const denied = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'stillwater_get_relays', arguments: {} },
      },
      'tasks_projects'
    );
    const deniedRes = denied?.result as { isError?: boolean; content?: Array<{ text: string }> };
    expect(deniedRes?.isError).toBe(true);
    expect(deniedRes?.content?.[0]?.text).toContain('SCOPE_FORBIDDEN');
  });

  it('caches repeated system scans in memory and respects cache invalidation', async () => {
    invalidateSystemScanCache('skills');
    const first = await scanSkills({});
    const second = await scanSkills({});
    // Cached hit returns exact same array reference without rescanning disk
    expect(second).toBe(first);
    invalidateSystemScanCache('skills');
    const third = await scanSkills({});
    expect(third).not.toBe(first);
    expect(third.length).toBe(first.length);
  });

  it('aggregates local telemetry views, clamps durations, ranks top actions, and respects pause', () => {
    const store: TelemetryStoreData = {
      version: 1,
      enabled: true,
      firstRecordedAt: null,
      lastRecordedAt: null,
      days: {},
      recentEvents: [],
    };
    const now = new Date('2026-11-25T12:00:00+08:00');
    const accepted = applyTelemetryEvents(
      store,
      [
        { type: 'module_view', moduleId: 'tasks', ts: '2026-11-25T10:00:00+08:00' },
        { type: 'module_view', moduleId: 'tasks', ts: '2026-11-25T11:00:00+08:00' },
        { type: 'module_view', moduleId: 'ai_projects', ts: '2026-11-25T11:10:00+08:00' },
        // Single foreground duration slice should be clamped to 30m max (1_800_000 ms)
        { type: 'module_duration', moduleId: 'tasks', durationMs: 5 * 60 * 60 * 1000, ts: '2026-11-25T11:30:00+08:00' },
        { type: 'feature_action', actionId: 'open_command_palette', label: '全局搜索 (⌘K)', moduleId: 'tasks', ts: '2026-11-25T11:35:00+08:00' },
        { type: 'feature_action', actionId: 'open_command_palette', label: '全局搜索 (⌘K)', moduleId: 'tasks', ts: '2026-11-25T11:36:00+08:00' },
        // Old event outside 7d window
        { type: 'module_view', moduleId: 'weather', ts: '2026-10-01T09:00:00+08:00' },
      ],
      now
    );
    expect(accepted).toBe(7);

    // Paused telemetry ignores incoming events
    store.enabled = false;
    expect(applyTelemetryEvents(store, [{ type: 'module_view', moduleId: 'overview' }], now)).toBe(0);
    store.enabled = true;

    const report7d = buildUsageStatsReport(store, '7d', now);
    expect(report7d.totals.views).toBe(3);
    expect(report7d.totals.actions).toBe(2);
    expect(report7d.totals.durationMs).toBe(30 * 60 * 1000);
    expect(report7d.modules[0].moduleId).toBe('tasks');
    expect(report7d.modules[0].views).toBe(2);
    expect(report7d.topActions[0].actionId).toBe('open_command_palette');
    expect(report7d.topActions[0].count).toBe(2);
    expect(report7d.unusedModuleIds).toContain('weather');

    const reportAll = buildUsageStatsReport(store, 'all', now);
    expect(reportAll.totals.views).toBe(4);
    expect(reportAll.unusedModuleIds).not.toContain('weather');
  });

  it('normalizes, reorders, and steps editable overview board widgets safely', () => {
    const def = createDefaultOverviewLayout();
    expect(def.widgets[0].id).toBe('ai_brief');
    expect(def.widgets.find((w) => w.id === 'custom_note')?.visible).toBe(false);

    // Partial saved layout keeps user order & auto-appends missing widgets
    const normalized = normalizeOverviewLayout({
      widgets: [
        { id: 'recent_tasks', visible: true, span: 'full', customTitle: '今日必办' },
        { id: 'ai_brief', visible: false, span: 'half' },
      ],
      customNoteContent: '聚焦高优事项',
    });
    expect(normalized.widgets[0]).toEqual({
      id: 'recent_tasks',
      visible: true,
      span: 'full',
      customTitle: '今日必办',
    });
    expect(normalized.widgets[1].visible).toBe(false);
    expect(normalized.widgets.length).toBe(def.widgets.length);
    expect(normalized.customNoteContent).toBe('聚焦高优事项');

    const reordered = reorderOverviewWidgets(normalized.widgets, 'bookmarks', 'recent_tasks');
    expect(reordered[0].id).toBe('bookmarks');

    // Step move skips hidden items when onlyAmongVisible=true
    const stepped = moveOverviewWidgetByStep(normalized.widgets, 'recent_tasks', 1, true);
    expect(stepped[0].id).not.toBe('recent_tasks');
  });

  it('structures hierarchical sidebar navigation with unique modules, parent lookup, badge aggregation, and expand state', () => {
    const allIds = listAllNavModuleIds();
    // Covers all 25 active modules with zero duplicates (including video_favorites, accounting, mcp_hub, and weekly_summary)
    expect(allIds.length).toBe(25);
    expect(new Set(allIds).size).toBe(25);
    expect(allIds).toContain('accounting');
    expect(allIds).toContain('mcp_hub');
    expect(allIds).toContain('video_favorites');
    expect(findParentFolderId('video_favorites')).toBe('knowledge_notes');
    expect(findParentFolderId('mcp_hub')).toBe('tools_assets');
    expect(findParentFolderId('accounting')).toBeNull();
    expect(NAV_TREE.filter((n) => n.kind === 'folder').length).toBe(ALL_NAV_FOLDER_IDS.length);

    // Top-level Social Operations section hosts social_accounts; Account Hub holds the remaining 3
    expect(NAV_SECTIONS).toContain('社媒运营');
    expect(findParentFolderId('social_accounts')).toBeNull();
    const accountFolder = findNavFolder('account_hub');
    expect(accountFolder?.children.map((c) => c.id)).toEqual([
      'accounts',
      'api_relays',
      'github',
    ]);
    expect(findParentFolderId('api_relays')).toBe('account_hub');
    expect(findParentFolderId('servers')).toBe('ops_monitor');
    expect(findParentFolderId('bookmarks')).toBe('tools_assets');
    expect(findParentFolderId('tasks')).toBe('work_projects');
    expect(findParentFolderId('daily_digest')).toBe('knowledge_notes');
    expect(findParentFolderId('weekly_summary')).toBe('knowledge_notes');
    expect(findParentFolderId('experts')).toBe('knowledge_notes');
    expect(findParentFolderId('overview')).toBeNull();
    expect(findParentFolderId('weather')).toBeNull();

    // Folder active & badge aggregation ignore null children gracefully
    expect(accountFolder && isFolderActive(accountFolder, 'api_relays')).toBe(true);
    expect(accountFolder && isFolderActive(accountFolder, 'servers')).toBe(false);
    expect(
      accountFolder &&
        aggregateFolderBadge(accountFolder, (id) =>
          id === 'accounts' ? 32 : id === 'api_relays' ? 21 : id === 'github' ? null : 0
        )
    ).toBe(53);
    expect(accountFolder && aggregateFolderBadge(accountFolder, () => null)).toBeNull();

    // Expand/collapse helpers & sanitization
    expect(normalizeExpandedFolders('invalid')).toEqual(DEFAULT_EXPANDED_NAV_FOLDERS);
    expect(normalizeExpandedFolders(['ops_monitor', 'bogus', 'ops_monitor'])).toEqual([
      'ops_monitor',
    ]);
    expect(toggleNavFolder(['account_hub'], 'account_hub')).toEqual([]);
    expect(toggleNavFolder([], 'ops_monitor')).toEqual(['ops_monitor']);
    expect(ensureFolderExpandedForModule([], 'websites')).toEqual(['ops_monitor']);
    expect(ensureFolderExpandedForModule(['ops_monitor'], 'servers')).toEqual(['ops_monitor']);
    expect(ensureFolderExpandedForModule([], 'overview')).toEqual([]);
  });

  it('wraps multi-turn assistant history as valid JSON and preserves follow-up scope + topic', () => {
    const formatted = formatHistoryForDeepSeekJson([
      { role: 'user', content: '我想买海外社媒账号' },
      { role: 'assistant', content: '1. 先明确用途\n2. 优先自建' },
    ]);
    expect(formatted[0]).toEqual({ role: 'user', content: '我想买海外社媒账号' });
    expect(JSON.parse(formatted[1].content)).toEqual({
      reply: '1. 先明确用途\n2. 优先自建',
    });

    expect(detectNaturalScopeHints('你从网址导航里面帮我找')).toEqual(['bookmarks']);
    expect(detectNaturalScopeHints('去备忘录和日报里翻一下')).toEqual(['memos', 'daily_digest']);
    expect(detectNaturalScopeHints('电脑上的指纹浏览器软件')).toEqual(['assets_skills']);
    expect(detectNaturalScopeHints('我安装了哪些 MCP 服务')).toEqual(['assets_skills']);
    expect(detectNaturalScopeHints('怎么把这套方法应用到我的项目里')).toEqual([]);

    const softwareRanked = scoreCorpusCandidates(
      '电脑上的指纹浏览器软件',
      [
        {
          module: 'software',
          moduleLabel: '软件管理',
          title: '比特浏览器',
          text: '分类:浏览器 描述:多账号环境隔离的防关联指纹浏览器 路径:/Applications/比特浏览器.app',
          boost: 1,
        },
        {
          module: 'software',
          moduleLabel: '软件管理',
          title: 'Google Chrome',
          text: '分类:浏览器 描述:主力 Chromium 浏览器 路径:/Applications/Google Chrome.app',
          boost: 1,
        },
        {
          module: 'software',
          moduleLabel: '软件管理',
          title: 'Notion',
          text: '分类:效率办公 描述:笔记协作工具 路径:/Applications/Notion.app',
          boost: 1,
        },
      ],
      3
    );
    expect(softwareRanked[0]?.title).toBe('比特浏览器');

    const eff = buildEffectiveRetrievalQuery('你从网址导航里面帮我找', [
      { role: 'user', content: '我想买海外社媒账号' },
      { role: 'assistant', content: '优先自建...' },
    ]);
    expect(eff).toContain('网址导航');
    expect(eff).toContain('海外社媒账号');
  });

  it('converts fxtwitter X Article Draft.js blocks into verbatim Markdown cleanly', () => {
    const res = convertFxTwitterPayloadToMarkdown({
      tweet: {
        created_at: 'Tue Nov 03 04:18:31 +0000 2026',
        author: { name: 'Kyle_13', screen_name: 'kylewmi' },
        article: {
          title: '测试方法论',
          media_entities: [
            { media_id: 'm1', media_info: { original_img_url: 'https://pbs.twimg.com/media/demo.jpg' } },
          ],
          content: {
            blocks: [
              { type: 'header-one', text: '第一章' },
              {
                type: 'unstyled',
                text: '参考原文链接这里',
                entityRanges: [{ offset: 2, length: 4, key: 0 }],
              },
              { type: 'unordered-list-item', text: '要点 A', inlineStyleRanges: [{ offset: 0, length: 4, style: 'Bold' }] },
              { type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 1 }] },
              { type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 2 }] },
            ],
            entityMap: [
              { key: '0', value: { type: 'LINK', data: { url: 'https://x.com/poteto/status/1' } } },
              { key: '1', value: { type: 'MARKDOWN', data: { markdown: '```\nprompt demo\n```' } } },
              { key: '2', value: { type: 'MEDIA', data: { mediaItems: [{ mediaId: 'm1' }] } } },
            ],
          },
        },
      },
    });
    expect(res.title).toBe('测试方法论');
    expect(res.sourceAuthor).toBe('Kyle_13 @kylewmi');
    expect(res.publishedAt).toBe('2026-11-03');
    expect(res.content).toContain('# 第一章');
    expect(res.content).toContain('参考[原文链接](https://x.com/poteto/status/1)这里');
    expect(res.content).toContain('- **要点 A**');
    expect(res.content).toContain('```\nprompt demo\n```');
    expect(res.content).toContain('![配图](https://pbs.twimg.com/media/demo.jpg)');

    expect(normalizeExpertContentKind('knowledge')).toBe('knowledge');
    expect(normalizeExpertContentKind('prompt')).toBe('prompt');
    expect(normalizeExpertContentKind('unknown')).toBe('article');
    expect(sanitizeAvatarFilename('poteto.jpg')).toBe('poteto.jpg');
    expect(sanitizeAvatarFilename('../secret.png')).toBeNull();
    expect(sanitizeAvatarFilename('bad.svg')).toBeNull();

    expect(normalizeHighlightColor('green')).toBe('green');
    expect(normalizeHighlightColor('invalid')).toBe('yellow');
    const sample = '第一步：先只用一个 Bot。第二步：信任阶梯。最后还是先只用一个 Bot 更稳。';
    const second = findQuoteMatchSpan(sample, '先只用一个 Bot', '最后还是', '更稳');
    expect(second).not.toBeNull();
    expect(sample.slice(second!.start, second!.end)).toBe('先只用一个 Bot');
    expect(second!.start).toBeGreaterThan(20);
  });

  it('normalizes AI reading highlight candidates and summary drafts cleanly without auto-saving', () => {
    const md = [
      '![封面](http://127.0.0.1:4318/img.webp)',
      '## 尽可能保持代码库干净',
      '土豆姐认为，**把一个低信任度的Agent环境改造成高信任度环境**，首先要直接禁掉99%的代码注释。',
      '其次，每一次Agent犯错，都要尽可能把教训变成自动检查，而不是只往[AGENTS.md](https://example.com)加文字规则。',
    ].join('\n\n');

    const plain = stripMarkdownToPlainText(md);
    expect(plain).not.toContain('http://127.0.0.1:4318/img.webp');
    expect(plain).toContain('把一个低信任度的Agent环境改造成高信任度环境');
    expect(plain).toContain('AGENTS.md');

    const existing = [
      {
        id: 'ann-1',
        quote: '直接禁掉99%的代码注释',
        note: '已有批注',
        color: 'yellow' as const,
        createdAt: '2026-11-26T00:00:00Z',
        updatedAt: '2026-11-26T00:00:00Z',
      },
    ];

    const cands = normalizeAiHighlightCandidates(
      [
        {
          quote: '直接禁掉99%的代码注释',
          note: '防止AI用注释找借口',
          color: 'green',
        },
        {
          quote: '每一次Agent犯错，都要尽可能把教训变成自动检查',
          note: '用确定性Lint替代Prompt',
          color: 'invalid-color',
        },
        {
          quote: '直接禁掉99%的代码注释',
          note: '重复项应去重',
          color: 'yellow',
        },
        {
          quote: '一句原文里完全不存在的编造句子',
          note: '未匹配应标记 matchedInSource=false',
          color: 'pink',
        },
      ],
      plain,
      existing
    );

    expect(cands).toHaveLength(3);
    expect(cands[0].matchedInSource).toBe(true);
    expect(cands[0].alreadyAnnotated).toBe(true);
    expect(cands[0].color).toBe('green');
    expect(cands[0].contextPrefix).toBeTruthy();

    expect(cands[1].matchedInSource).toBe(true);
    expect(cands[1].alreadyAnnotated).toBe(false);
    expect(cands[1].color).toBe('yellow');

    expect(cands[2].matchedInSource).toBe(false);
    expect(cands[2].color).toBe('pink');

    const summary = normalizeAiSummaryResult({
      oneLiner: '  用确定性工程约束替代自然语言规则，把AI产出变成高质量代码。  ',
      keyPoints: ['- 要点一', '2. 要点二', '要点一'],
      actionItems: ['• 给项目补齐自定义Lint规则', ''],
    });
    expect(summary.oneLiner).toBe('用确定性工程约束替代自然语言规则，把AI产出变成高质量代码。');
    expect(summary.keyPoints).toEqual(['要点一', '要点二']);
    expect(summary.actionItems).toEqual(['给项目补齐自定义Lint规则']);
  });

  it('parses @expert and @专家团 mentions and performs balanced paragraph-level RAG', () => {
    const experts = [
      {
        id: 'exp-poteto',
        name: '土豆姐',
        handle: '@poteto',
        domain: 'AI Agent',
        bio: 'Grok Bot 工程师',
        tags: ['Grok Bot'],
        pinned: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'exp-dankoe',
        name: 'Dan Koe',
        handle: '@thedankoe',
        domain: '一人公司',
        bio: '一人公司创业者',
        tags: ['一人公司'],
        pinned: false,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const panel = parseExpertMentions('@专家团 怎么兼顾工程质量与一人公司杠杆？', experts);
    expect(panel.mode).toBe('all_experts');
    expect(panel.expertIds).toEqual(['exp-poteto', 'exp-dankoe']);
    expect(panel.cleanedQuery).toBe('怎么兼顾工程质量与一人公司杠杆？');

    const single = parseExpertMentions('@Dan Koe 深度专注怎么练？', experts);
    expect(single.mode).toBe('specific');
    expect(single.expertIds).toEqual(['exp-dankoe']);
    expect(single.cleanedQuery).toBe('深度专注怎么练？');

    const byHandle = parseExpertMentions('请问 @poteto 为什么禁用 useEffect？', experts);
    expect(byHandle.mode).toBe('specific');
    expect(byHandle.expertIds).toEqual(['exp-poteto']);

    const both = parseExpertMentions('@土豆姐 @Dan Koe AI时代如何做个人产品？', experts);
    expect(both.mode).toBe('specific');
    expect(both.expertIds).toHaveLength(2);

    const chunks = splitMarkdownIntoChunks(
      '## 第一章\n\n禁用 useEffect 并用 Lint 规则约束 Agent。\n\n## 第二章\n\n每天 4 小时深度工作建立数字杠杆。',
      60
    );
    expect(chunks.length).toBeGreaterThanOrEqual(2);

    const rag = retrieveExpertPassages({
      query: '如何用 AI 兼顾工程质量与一人公司数字杠杆',
      perExpertBalance: true,
      maxPassages: 4,
      docs: [
        {
          article: {
            id: 'a1',
            expertId: 'exp-poteto',
            kind: 'article',
            title: 'All Code Is Slop',
            sourceUrl: '',
            tags: ['工程质量'],
            pinned: false,
            charCount: 100,
            preview: '',
            filePath: '',
            createdAt: '',
            updatedAt: '',
          },
          expertName: '土豆姐',
          content: '## 信任倒金字塔\n\n用确定性架构约束和 Lint 保证 AI 工程质量，把 70% token 花在验证上。',
          summaryNote: '',
          annotationSnippets: [],
        },
        {
          article: {
            id: 'a2',
            expertId: 'exp-dankoe',
            kind: 'article',
            title: '一人公司数字杠杆',
            sourceUrl: '',
            tags: ['一人公司', '数字杠杆'],
            pinned: false,
            charCount: 100,
            preview: '',
            filePath: '',
            createdAt: '',
            updatedAt: '',
          },
          expertName: 'Dan Koe',
          content: '## 数字杠杆\n\n一人公司通过写作、代码和媒体建立无限数字杠杆，把 AI 变成执行放大器。',
          summaryNote: '',
          annotationSnippets: [],
        },
      ],
    });
    const expSet = new Set(rag.passages.map((p) => p.expertId));
    expect(expSet.has('exp-poteto')).toBe(true);
    expect(expSet.has('exp-dankoe')).toBe(true);
    expect(rag.citations.length).toBe(2);
  });

  it('chunks markdown with hierarchical section paths, sliding overlap, and Small-to-Big parent context', () => {
    const longMd = [
      '# 工程方法论',
      '## 验证闭环',
      '### 核心原则',
      '第一段重点阐述 AI 编程时代必须建立确定性 Lint 规则与自动化测试闭环，避免依赖人工肉眼审查代码。'.repeat(6),
      '第二段进一步说明应当把 70% 的 token 预算投入到编译检查、类型校验、端到端测试和自动化回归验证上。'.repeat(6),
      '第三段总结：没有自动化验证闭环的代理团队只会高速生产 Slop 垃圾代码。'.repeat(4),
    ].join('\n\n');

    const chunks = chunkMarkdownStructured(longMd, {
      targetChars: 240,
      overlapChars: 60,
      maxParentChars: 760,
    });
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks[0].sectionPath).toBe('工程方法论 > 验证闭环 > 核心原则');
    expect(chunks[1].sectionPath).toBe('工程方法论 > 验证闭环 > 核心原则');
    // Second chunk carries tail overlap from first chunk
    const firstTail = chunks[0].text.slice(-28);
    expect(chunks[1].text.includes(firstTail)).toBe(true);
    // Parent window expands beyond the individual chunk
    expect(chunks[1].parentText.length).toBeGreaterThan(chunks[1].text.length);
  });

  it('supports SQLite incremental SHA-256 sync, personal-note-only fast update, bilingual FTS5 2-char hits, and safe query escaping', async () => {
    let embedCallCount = 0;
    const mockEmbedder: EmbeddingProvider = {
      kind: 'ollama',
      modelName: 'mock-bge',
      async isAvailable() {
        return true;
      },
      async embedBatch(texts: string[]) {
        embedCallCount += 1;
        return texts.map((t) => {
          const lower = t.toLowerCase();
          const v = new Float32Array(8);
          v[0] = /slop|劣质|垃圾代码|lint|验证/.test(lower) ? 1 : 0.05;
          v[1] = /杠杆|一人公司|写作|数字/.test(lower) ? 1 : 0.05;
          v[2] = /熵增|心理熵|专注/.test(lower) ? 1 : 0.05;
          v[3] = 0.1;
          return l2Normalize(v);
        });
      },
    };

    const engine = new ExpertRagEngine({ dbPath: ':memory:', embeddingProvider: mockEmbedder });
    try {
      const art = {
        id: 'art-test-1',
        expertId: 'exp-poteto',
        kind: 'article' as const,
        title: 'All Code Is Slop (Except Mine)',
        sourceUrl: '',
        tags: ['AI Agent', '工程质量'],
        pinned: true,
        charCount: 300,
        preview: '',
        filePath: '',
        createdAt: '',
        updatedAt: '',
      };

      const r1 = await engine.indexArticle({
        article: art,
        expertName: '土豆姐',
        content: '## 验证闭环\n\n使用 Lint 规则和 Dune 沙盒确保 Agent 提交的 PR 可验证。',
        annotations: { articleId: art.id, summaryNote: '', items: [], updatedAt: '' },
      });
      expect(r1.action).toBe('reindexed');
      const callsAfterFirst = embedCallCount;

      // Unchanged -> skipped with 0 embedding calls
      const r2 = await engine.indexArticle({
        article: art,
        expertName: '土豆姐',
        content: '## 验证闭环\n\n使用 Lint 规则和 Dune 沙盒确保 Agent 提交的 PR 可验证。',
        annotations: { articleId: art.id, summaryNote: '', items: [], updatedAt: '' },
      });
      expect(r2.action).toBe('skipped');
      expect(embedCallCount).toBe(callsAfterFirst);

      // Personal annotations changed only -> notes_updated without re-chunking body
      const r3 = await engine.indexArticle({
        article: art,
        expertName: '土豆姐',
        content: '## 验证闭环\n\n使用 Lint 规则和 Dune 沙盒确保 Agent 提交的 PR 可验证。',
        annotations: {
          articleId: art.id,
          summaryNote: '我的核心感悟：必须用确定性测试拦住低质量代码。',
          items: [
            {
              id: 'ann-1',
              quote: '确保 Agent 提交的 PR 可验证',
              note: '落地到 HSK 项目里先补单测',
              color: 'yellow',
              createdAt: '',
              updatedAt: '',
            },
          ],
          updatedAt: '',
        },
      });
      expect(r3.action).toBe('notes_updated');

      // Cross-lingual / synonym query hits via Hybrid RRF (vector + FTS5)
      const hybridRes = await engine.search({
        query: '如何防止 AI 写出大量劣质垃圾代码？',
        targetExpertIds: ['exp-poteto'],
      });
      expect(hybridRes.meta.mode).toBe('hybrid');
      expect(hybridRes.passages.length).toBeGreaterThan(0);
      expect(hybridRes.citations[0].articleId).toBe('art-test-1');

      // FTS5 special operator characters never crash
      const safeQ = buildSafeFtsMatchQuery('"写作" -NEAR OR (专注:*)');
      expect(safeQ).not.toContain('NEAR');
      const specialRes = await engine.search({
        query: '"验证" -NEAR OR (Lint:*)',
        targetExpertIds: ['exp-poteto'],
      });
      expect(specialRes.passages.length).toBeGreaterThan(0);

      // Graceful fallback to FTS5 when embedding provider goes offline
      engine.setEmbeddingProvider(new NullEmbeddingProvider());
      const ftsRes = await engine.search({
        query: '沙盒',
        targetExpertIds: ['exp-poteto'],
      });
      expect(ftsRes.meta.mode).toBe('fts5_only');
      expect(ftsRes.meta.ftsHits).toBeGreaterThan(0);
      expect(ftsRes.citations[0].articleId).toBe('art-test-1');

      // Multi-turn coreference anchor keeps prior topic and boosts cited articles
      const anchored = buildSmartExpertRetrievalQuery('那第二步怎么落地？', [
        { role: 'user', content: '土豆姐如何用 Lint 和沙盒建验证闭环？' },
        {
          role: 'assistant',
          content: '核心分两步...',
          citations: [
            {
              articleId: 'art-test-1',
              expertId: 'exp-poteto',
              expertName: '土豆姐',
              title: 'All Code Is Slop (Except Mine)',
              snippet: '...',
            },
          ],
        },
      ]);
      expect(anchored.query).toContain('验证闭环');
      expect(anchored.boostArticleIds).toEqual(['art-test-1']);

      // Deletion cleans index cleanly
      engine.removeArticle(art.id);
      const st = await engine.getStatus();
      expect(st.indexedDocs).toBe(0);
      expect(st.totalChunks).toBe(0);
    } finally {
      engine.close();
    }
  });

  it('handles 1,000-doc synthetic hybrid RAG benchmark with P95 latency under 50ms', async () => {
    const DIMS = 64;
    const hashVec = (text: string): Float32Array => {
      const v = new Float32Array(DIMS);
      for (let i = 0; i < text.length - 1; i += 1) {
        const h = (text.charCodeAt(i) * 31 + text.charCodeAt(i + 1)) % DIMS;
        v[h] += 1;
      }
      return l2Normalize(v);
    };
    const fastProvider: EmbeddingProvider = {
      kind: 'ollama',
      modelName: 'bench-64d',
      async isAvailable() {
        return true;
      },
      async embedBatch(texts: string[]) {
        return texts.map(hashVec);
      },
    };

    const engine = new ExpertRagEngine({ dbPath: ':memory:', embeddingProvider: fastProvider });
    try {
      const topics = [
        { kw: '一人公司与数字杠杆写作系统', exp: 'exp-dankoe', name: 'Dan Koe' },
        { kw: '深度专注与心理熵增控制', exp: 'exp-dankoe', name: 'Dan Koe' },
        { kw: 'AI编程验证闭环与架构约束', exp: 'exp-poteto', name: '土豆姐' },
        { kw: '多智能体协同与沙盒测试', exp: 'exp-poteto', name: '土豆姐' },
      ];

      for (let i = 0; i < 1000; i += 1) {
        const t = topics[i % topics.length];
        const specialTag = i === 777 ? '量子熵增独门心法' : `专题编号${i}`;
        const body = `## 第 ${i} 节 ${t.kw}\n\n${t.kw} 的核心原则是建立可复利系统（${specialTag}）。每天坚持高质量输入与输出，构建长期护城河。`.repeat(
          3
        );
        await engine.indexArticle({
          article: {
            id: `bench-${i}`,
            expertId: t.exp,
            kind: 'article',
            title: `${t.kw} #${i}`,
            sourceUrl: '',
            tags: [specialTag],
            pinned: i === 777,
            charCount: body.length,
            preview: '',
            filePath: '',
            createdAt: '',
            updatedAt: '',
          },
          expertName: t.name,
          content: body,
        });
      }

      const status = await engine.getStatus(1000);
      expect(status.indexedDocs).toBe(1000);
      expect(status.totalChunks).toBeGreaterThanOrEqual(1000);
      expect(status.embeddedChunks).toBe(status.totalChunks);

      // Warm up vector cache once
      const needle = await engine.search({ query: '量子熵增独门心法', maxPassages: 6 });
      expect(needle.meta.mode).toBe('hybrid');
      expect(needle.citations[0].articleId).toBe('bench-777');

      // Measure 20 hybrid queries (including roundtable balance)
      const latencies: number[] = [];
      const queries = [
        '量子熵增独门心法',
        '一人公司数字杠杆怎么搭建',
        'AI编程验证闭环与多智能体',
        '深度专注如何对抗心理熵增',
        '架构约束与沙盒测试原则',
      ];
      for (let q = 0; q < 20; q += 1) {
        const res = await engine.search({
          query: queries[q % queries.length],
          perExpertBalance: q % 2 === 0,
          maxPassages: 8,
        });
        expect(res.passages.length).toBeGreaterThan(0);
        latencies.push(res.meta.latencyMs);
      }
      latencies.sort((a, b) => a - b);
      const p95 = latencies[Math.floor(latencies.length * 0.95) - 1] ?? latencies[latencies.length - 1];
      expect(p95).toBeLessThan(50);
    } finally {
      engine.close();
    }
  }, 30_000);

  it('passes offline golden recall evaluation on the local real experts corpus without paid APIs', async () => {
    const indexPath = path.resolve(process.cwd(), 'data', 'experts', 'index.json');
    let rawIndex: string;
    try {
      rawIndex = await fs.readFile(indexPath, 'utf-8');
    } catch {
      return; // Skip gracefully in clean CI environments without local corpus
    }

    const parsed = JSON.parse(rawIndex) as {
      experts: Array<{ id: string; name: string }>;
      articles: Array<{
        id: string;
        expertId: string;
        kind: 'article' | 'knowledge' | 'prompt';
        title: string;
        sourceUrl: string;
        tags: string[];
        pinned: boolean;
        charCount: number;
        preview: string;
        filePath: string;
        createdAt: string;
        updatedAt: string;
      }>;
    };
    if (parsed.articles.length < 10) return;

    const engine = new ExpertRagEngine({
      dbPath: ':memory:',
      embeddingProvider: new NullEmbeddingProvider(),
    });
    try {
      const expNameById = new Map(parsed.experts.map((e) => [e.id, e.name]));
      for (const art of parsed.articles) {
        const expName = expNameById.get(art.expertId);
        if (!expName) continue;
        const content = await fs.readFile(art.filePath, 'utf-8').catch(() => '');
        await engine.indexArticle(
          { article: art, expertName: expName, content },
          { withEmbeddings: false }
        );
      }

      const goldenCases: Array<{ query: string; expectAnyTitleMatch: RegExp }> = [
        { query: 'All Code Is Slop 验证闭环', expectAnyTitleMatch: /All Code Is Slop|Grok/i },
        { query: 'Grok Bot 月提交 3000 PR 怎么做到', expectAnyTitleMatch: /Grok|3000|土豆姐/i },
        { query: '一人公司商业模式怎么设计', expectAnyTitleMatch: /一人公司|One-Person|思维|财富|赚钱/i },
        { query: 'NPC 之路如何避免平庸', expectAnyTitleMatch: /NPC|平庸|人生/i },
        { query: '心理熵增 专注 能量管理', expectAnyTitleMatch: /熵|专注|心智|人生|大脑/i },
        { query: '用思维创造百万财富 知识变现', expectAnyTitleMatch: /百万财富|知识变现|思维|写作/i },
        { query: '365天彻底改写人生 致富', expectAnyTitleMatch: /365天|改写人生|致富/i },
        { query: '心智美学 丰盈的头脑', expectAnyTitleMatch: /心智美学|头脑|心智/i },
        { query: '每天4小时深度工作 专注力', expectAnyTitleMatch: /4小时|专注|工作|习惯|生活/i },
        { query: '写作 数字杠杆 个人品牌', expectAnyTitleMatch: /写作|杠杆|品牌|内容/i },
        { query: 'AI 入门全指南 效能翻10倍', expectAnyTitleMatch: /AI|效能|技能|指南/i },
        { query: '多巴胺 戒断 重置大脑', expectAnyTitleMatch: /多巴胺|大脑|重置|专注|习惯/i },
        { query: '博学者 跨学科 通才', expectAnyTitleMatch: /博学|通才|思维|创造|技能/i },
        { query: '产品化自己 数字产品 变现', expectAnyTitleMatch: /产品|变现|一人公司|赚钱|财富/i },
        { query: '个人简介 Dan Koe 渠道', expectAnyTitleMatch: /个人简介|Dan Koe/i },
      ];

      let hits = 0;
      const latencies: number[] = [];
      for (const tc of goldenCases) {
        const res = await engine.search({ query: tc.query, maxPassages: 8 });
        latencies.push(res.meta.latencyMs);
        const top5Titles = res.citations.slice(0, 5).map((c) => c.title);
        if (top5Titles.some((title) => tc.expectAnyTitleMatch.test(title))) {
          hits += 1;
        }
      }

      const recallAt5 = hits / goldenCases.length;
      latencies.sort((a, b) => a - b);
      const p95 = latencies[Math.floor(latencies.length * 0.95) - 1] ?? latencies[latencies.length - 1];
      expect(recallAt5).toBeGreaterThanOrEqual(0.85);
      expect(p95).toBeLessThan(35);
    } finally {
      engine.close();
    }
  }, 30_000);

  it('never enters an infinite loop in MarkdownView on partial streaming prefixes including bare # headings and tags', () => {
    const trickySamples = [
      '#',
      '##',
      '### ',
      '##### 五级标题',
      '#一人公司 #数字杠杆',
      '正文第一行\n#',
      '正文第一行\n## 还没打完',
      '```ts\nconst x = 1',
      '> 未闭合引用',
      '- ',
      '1. ',
      '**未闭合加粗',
      '[未闭合链接](https://example.com',
    ];
    for (const sample of trickySamples) {
      expect(() => MarkdownView({ content: sample })).not.toThrow();
    }

    // Simulate token-by-token streaming of a real structured Markdown reply (including GFM table)
    const streamedReply =
      '# 不想打一辈子工\n\n**结论先行**：自由是设计出来的。\n\n| 维度 | 买号 | 自建 |\n| :--- | :---: | ---: |\n| **身份沉淀** | 无 | 与 `Dan Koe` 一致 |\n| 账号风险 | 找回风险 | 资产归你 |\n\n---\n\n## 一、结构\n\n1. **步骤一**\n2. #标签不卡死\n\n> 引用\n\n```md\ncode\n```';
    const t0 = performance.now();
    let finalTree: unknown = null;
    for (let k = 1; k <= streamedReply.length; k += 1) {
      finalTree = MarkdownView({ content: streamedReply.slice(0, k) });
    }
    expect(performance.now() - t0).toBeLessThan(250);
    // Verify GFM table element was actually rendered in the React element tree
    const serialized = JSON.stringify(finalTree);
    expect(serialized).toContain('"type":"table"');
    expect(serialized).toContain('"type":"thead"');
    expect(serialized).toContain('"type":"tbody"');
    expect(serialized).toContain('身份沉淀');
    expect(serialized).toContain('资产归你');

    // Verify bold/italic syntax (including inner spaces like ** 加粗 **) converts cleanly with zero raw ** left
    const formatted = JSON.stringify(
      MarkdownView({ content: '**一句话概括**\n\n这里是 ** 带空格加粗 ** 与 ***重点斜体*** 示例。' })
    );
    expect(formatted).toContain('"type":"strong"');
    expect(formatted).not.toContain('**');
  });

  it('builds adaptive full-article and long-article single-doc RAG contexts with optional related articles', async () => {
    const engine = new ExpertRagEngine({
      dbPath: ':memory:',
      embeddingProvider: new NullEmbeddingProvider(),
    });
    try {
      const expert = {
        id: 'exp-dan',
        name: 'Dan Koe',
        domain: '一人公司',
        bio: '',
        tags: ['一人公司'],
        pinned: false,
        createdAt: '',
        updatedAt: '',
      };
      const shortBody = '## 策略性压力\n\n通过先预售再开发产品，给自己制造无法逃避的截止日期。';
      const longBody = Array.from({ length: 45 }, (_, idx) => {
        const extra = idx === 28 ? '核心独门法则：策略性压力与预售截止日期验证市场需求。' : '';
        return `## 第 ${idx + 1} 章 深度系统构建\n\n${extra}${'每天坚持三小时深度专注与高质量长文输出，打造数字杠杆。'.repeat(12)}`;
      }).join('\n\n');
      expect(longBody.length).toBeGreaterThan(ARTICLE_FULL_CONTEXT_MAX_CHARS);

      const otherBody = '## 写作杠杆补充\n\n写作是零边际成本的分发渠道，先预售再迭代产品。';

      const shortArt = {
        id: 'art-short',
        expertId: 'exp-dan',
        kind: 'article' as const,
        title: '短文：策略性压力',
        sourceUrl: '',
        tags: ['效率'],
        pinned: false,
        charCount: shortBody.length,
        preview: '',
        filePath: '',
        createdAt: '',
        updatedAt: '',
        content: shortBody,
      };
      const longArt = {
        id: 'art-long',
        expertId: 'exp-dan',
        kind: 'article' as const,
        title: '超长文：深度系统全书',
        sourceUrl: '',
        tags: ['系统'],
        pinned: false,
        charCount: longBody.length,
        preview: '',
        filePath: '',
        createdAt: '',
        updatedAt: '',
        content: longBody,
      };
      const otherArt = {
        id: 'art-other',
        expertId: 'exp-dan',
        kind: 'article' as const,
        title: '延伸文：写作杠杆',
        sourceUrl: '',
        tags: ['写作'],
        pinned: false,
        charCount: otherBody.length,
        preview: '',
        filePath: '',
        createdAt: '',
        updatedAt: '',
        content: otherBody,
      };

      for (const a of [shortArt, longArt, otherArt]) {
        await engine.indexArticle(
          { article: a, expertName: expert.name, content: a.content },
          { withEmbeddings: false }
        );
      }

      // 1. Short article -> full_article mode without related articles
      const ctxShort = await buildArticleQaContext({
        article: shortArt,
        expert,
        annotations: {
          articleId: shortArt.id,
          summaryNote: '这篇讲预售很实用',
          items: [
            {
              id: 'ann-1',
              quote: '先预售再开发产品',
              note: '先画着陆页验证',
              color: 'yellow',
              createdAt: '',
              updatedAt: '',
            },
          ],
          updatedAt: '',
        },
        query: '策略性压力怎么用？',
        includeRelatedArticles: false,
        ragEngine: engine,
      });
      expect(ctxShort.contextMode).toBe('full_article');
      expect(ctxShort.articleContext).toContain('先预售再开发产品');
      expect(ctxShort.personalNotesContext).toContain('先画着陆页验证');
      expect(ctxShort.relatedCitations).toHaveLength(0);

      // 2. Long article -> article_rag mode (strictly scoped to art-long, >2 chunks allowed) + related articles excluding art-long
      const ctxLong = await buildArticleQaContext({
        article: longArt,
        expert,
        annotations: { articleId: longArt.id, summaryNote: '', items: [], updatedAt: '' },
        query: '策略性压力与预售截止日期',
        includeRelatedArticles: true,
        ragEngine: engine,
      });
      expect(ctxLong.contextMode).toBe('article_rag');
      expect(ctxLong.articleContext).toContain('核心独门法则：策略性压力与预售截止日期');
      expect(ctxLong.relatedCitations.length).toBeGreaterThan(0);
      expect(ctxLong.relatedCitations.every((c) => c.articleId !== longArt.id)).toBe(true);
    } finally {
      engine.close();
    }
  });

  it('guards missing static assets from SPA fallback and throttles chunk auto-reload safely', () => {
    expect(isStaticAssetRequestPath('/assets/WeatherModule-OLDHASH.js')).toBe(true);
    expect(isStaticAssetRequestPath('/assets/index-abc.css?v=1')).toBe(true);
    expect(isStaticAssetRequestPath('/favicon.ico')).toBe(true);
    expect(isStaticAssetRequestPath('/')).toBe(false);
    expect(isStaticAssetRequestPath('/experts')).toBe(false);
    expect(isStaticAssetRequestPath('/api/health')).toBe(false);

    expect(
      isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1:4318/assets/WeatherModule-old.js'))
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Expected a JavaScript-or-Wasm module script'))).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);

    expect(shouldAutoReloadForChunkError(null, 50_000)).toBe(true);
    expect(shouldAutoReloadForChunkError(45_000, 50_000, 10_000)).toBe(false);
    expect(shouldAutoReloadForChunkError(39_999, 50_000, 10_000)).toBe(true);
  });

  it('supports RAG v2 word-level Chinese tokenization, URL & OCR preservation, clean multi-turn anchoring, dynamic quotas, meta dampening, and vector MMR dedup', async () => {
    // 1. Intl.Segmenter word-level tokenization keeps core verbs intact without cross-word junk slices
    const toks = extractQueryTokensForFts('土豆姐的文章里有没有一个bot，是帮助用户设置其他bot的？', {
      excludeTerms: ['土豆姐'],
    });
    expect(toks).toContain('bot');
    expect(toks).toContain('设置');
    expect(toks).toContain('帮助');
    expect(toks).not.toContain('土豆');
    expect(toks).not.toContain('豆姐的');
    expect(toks).not.toContain('章里有');

    // 2. Chunking preserves Markdown URLs, injects OCR text, falls back to anchor for un-OCR'd image sections, and merges tiny intro fragments
    const md = [
      '# 第五章 · 设计好 Bot',
      '先看设计规矩。',
      '## 5.1 好 Bot 的四条规矩',
      '![配图](https://example.com/rules.jpg)',
      '## 5.2 安装与修改',
      '安装 Dr Eggbot：[市场页](https://x.ai/bot/marketplace/bots/dr-eggbot-v2) · [直接导入](https://x.ai/bot/import-123)。',
      '## 6.2 她的真实团队',
      '![配图](https://example.com/team.jpg)',
    ].join('\n\n');

    const highSignalImgs = extractHighSignalOcrImages(md);
    expect(highSignalImgs).toEqual(['https://example.com/rules.jpg', 'https://example.com/team.jpg']);

    const cleanedHtmlTable = cleanOcrMarkdown(
      '<div><table><tr><th>Bot名</th><th>职责</th></tr><tr><td>Daifuku</td><td>幕僚长</td></tr></table><img src="crop.png"/></div>'
    );
    expect(cleanedHtmlTable).toContain('| Bot名 | 职责 |');
    expect(cleanedHtmlTable).toContain('| Daifuku | 幕僚长 |');
    expect(cleanedHtmlTable).not.toContain('<table');

    const chunks = chunkMarkdownStructured(md, {
      imageOcrMap: { 'https://example.com/team.jpg': cleanedHtmlTable },
    });
    const allText = chunks.map((c) => c.text).join('\n');
    expect(allText).toContain('https://x.ai/bot/marketplace/bots/dr-eggbot-v2');
    expect(allText).toContain('https://x.ai/bot/import-123');
    expect(allText).toContain('【配图文字】');
    expect(allText).toContain('Daifuku');
    expect(allText).toContain('本节「5.1 好 Bot 的四条规矩」为配图展示内容');

    // 3. Multi-turn query never concatenates citation titles and drops boost on retry/correction
    const retryQuery = buildSmartExpertRetrievalQuery('你再找找？他的bot团队有哪些成员？', [
      { role: 'user', content: '土豆姐用其中一个bot管其他所有bot，那个bot我去哪里复制？' },
      {
        role: 'assistant',
        content: '没找到...',
        citations: [
          {
            articleId: 'art-wrong',
            expertId: 'exp-1',
            expertName: '土豆姐',
            title: '全网疯传！Grok一姐教你如何月提交3000个PR',
            snippet: '...',
          },
        ],
      },
    ]);
    expect(retryQuery.query).not.toContain('3000个PR');
    expect(retryQuery.query.startsWith('你再找找')).toBe(true);
    expect(retryQuery.boostArticleIds).toEqual([]);

    // 4. Dynamic maxPerArticle (>2 chunks for small-doc expert), meta-section dampening, and vector MMR near-duplicate suppression
    const simProvider: EmbeddingProvider = {
      kind: 'ollama',
      modelName: 'mock-v2',
      async isAvailable() {
        return true;
      },
      async embedBatch(texts: string[]) {
        return texts.map((t) => {
          const v = new Float32Array(8);
          if (/eggbot|设计师|修改|设置其他/.test(t.toLowerCase())) {
            v[0] = 0.98;
            v[1] = 0.12;
          } else if (/幕僚长|团队成员|daifuku|知识库管理员/.test(t.toLowerCase())) {
            v[0] = 0.72;
            v[2] = 0.65;
          } else if (/写在最后|出处/.test(t.toLowerCase())) {
            v[0] = 0.55;
            v[3] = 0.6;
          } else if (/利基|细分赛道|成长经历/.test(t.toLowerCase())) {
            v[4] = 0.99;
            v[5] = 0.05;
          } else {
            v[6] = 0.9;
          }
          return l2Normalize(v);
        });
      },
    };

    const engine = new ExpertRagEngine({ dbPath: ':memory:', embeddingProvider: simProvider });
    try {
      const megaContent = [
        '# 第一章 · 导读\n\n土豆姐的团队自动化思路总览，介绍基础背景与概念框架。'.repeat(2),
        '# 第五章 · 设计好 Bot\n\n她团队里所有 bot 都是由 bot 设计师 Dr Eggbot 造出来的，可以翻看并修改现有所有 bot，安装链接见市场页。'.repeat(2),
        '# 第六章 · 组一支 Bot 团队\n\n核心成员包括幕僚长 Steve、食物命名 bot Daifuku、以及负责整理文档的知识库管理员 bot。'.repeat(2),
        '# 第七章 · 团队成员分工细则\n\n团队成员各有独立记忆与工具权限，幕僚长负责把任务路由给工程 bot 与知识库管理员。'.repeat(2),
        '# 写在最后\n\n这篇文章整理自土豆姐的公开分享，包含完整出处列表与推荐阅读。',
      ].join('\n\n');

      await engine.indexArticle({
        article: {
          id: 'art-mega',
          expertId: 'exp-small',
          kind: 'article',
          title: 'Grok Bot 全量方法论',
          sourceUrl: '',
          tags: ['Grok Bot'],
          pinned: true,
          charCount: megaContent.length,
          preview: '',
          filePath: '',
          createdAt: '',
          updatedAt: '',
        },
        expertName: '土豆姐',
        content: megaContent,
      });

      await engine.indexArticle({
        article: {
          id: 'art-unrelated',
          expertId: 'exp-small',
          kind: 'article',
          title: '无关文章',
          sourceUrl: '',
          tags: [],
          pinned: false,
          charCount: 100,
          preview: '',
          filePath: '',
          createdAt: '',
          updatedAt: '',
        },
        expertName: '土豆姐',
        content: '## 烹饪指南\n\n今天讲红烧肉与炖汤的火候控制方法。',
      });

      // Small-doc expert (2 docs): can retrieve > 2 chunks from art-mega, ranks Dr Eggbot above "写在最后"
      const resSmall = await engine.search({
        query: '有没有帮助用户设置其他bot的bot？团队成员有哪些？',
        targetExpertIds: ['exp-small'],
        maxPassages: 6,
      });
      const megaPassages = resSmall.passages.filter((p) => p.articleId === 'art-mega');
      expect(megaPassages.length).toBeGreaterThanOrEqual(3);
      expect(resSmall.passages.some((p) => p.text.includes('Dr Eggbot'))).toBe(true);
      expect(resSmall.passages[0].heading).not.toContain('写在最后');

      // Vector MMR near-duplicate suppression across two duplicate translated editions
      const dupTextA = '## 细分赛道\n\n你不需要找利基市场，因为你独特的成长经历本身就是最赚钱的细分赛道。';
      const dupTextB = '## 细分赛道\n\n你不需要找利基市场，因为你独特的成长经历本身就是最赚钱的细分赛道。';
      for (const [id, title, body] of [
        ['art-dup-1', '译文版A', dupTextA],
        ['art-dup-2', '译文版B', dupTextB],
      ]) {
        await engine.indexArticle({
          article: {
            id,
            expertId: 'exp-dup',
            kind: 'article',
            title,
            sourceUrl: '',
            tags: ['利基'],
            pinned: false,
            charCount: body.length,
            preview: '',
            filePath: '',
            createdAt: '',
            updatedAt: '',
          },
          expertName: 'Dan Koe',
          content: body,
        });
      }
      const resDup = await engine.search({
        query: '为什么不需要找利基市场？',
        targetExpertIds: ['exp-dup'],
        maxPassages: 4,
      });
      expect(resDup.passages).toHaveLength(1);
    } finally {
      engine.close();
    }
  });

  it('compacts conversation history by dropping aborted stubs, folding older turns, and enforcing char budget', () => {
    const longOldReply = [
      '结论先行：先建立确定性检查闭环，再扩展多智能体规模。',
      '### 一、信任倒金字塔',
      '详细正文展开内容。'.repeat(60),
      '### 二、落地清单',
      '具体步骤展开。'.repeat(60),
    ].join('\n\n');

    const res = compactConversationHistory(
      [
        { role: 'user', content: '土豆姐用其中一个bo t' },
        { role: 'assistant', content: '#\n\n> *[已手动停止生成]*' },
        { role: 'user', content: '第1轮：信任倒金字塔的核心逻辑是什么？' },
        { role: 'assistant', content: longOldReply },
        { role: 'user', content: '第2轮：最近一轮追问具体怎么做？' },
        { role: 'assistant', content: '最近一轮完整保留的回答内容。' },
        { role: 'user', content: '第3轮：当前最新一轮问句' },
        { role: 'assistant', content: '最新一轮完整回答。' },
      ],
      { maxTurns: 6, recentFullTurns: 2, maxTotalChars: 2400 }
    );

    expect(res.droppedAbortedCount).toBe(1);
    expect(res.compacted).toBe(true);
    expect(res.messages).toHaveLength(6);
    expect(res.messages[0].content).toContain('第1轮');
    expect(res.messages[1].content).toContain('[早期回复摘要]');
    expect(res.messages[1].content).toContain('信任倒金字塔');
    expect(res.messages[1].content.length).toBeLessThanOrEqual(260);
    expect(res.messages[5].content).toBe('最新一轮完整回答。');

    // Cache-hit pricing discount works accurately
    const fullCost = estimateDeepSeekCostRmb('deepseek-chat', 1_000_000, 0, 0);
    const cachedCost = estimateDeepSeekCostRmb('deepseek-chat', 1_000_000, 0, 900_000);
    expect(fullCost).toBe(2);
    expect(cachedCost).toBeCloseTo(0.38, 2);
  });

  it('builds deterministic TOC knowledge maps and executes strictly-scoped read-only Agentic RAG tools', async () => {
    const engine = new ExpertRagEngine({
      dbPath: ':memory:',
      embeddingProvider: new NullEmbeddingProvider(),
    });
    try {
      const potetoBody = [
        '# 第五章 · 怎么设计一个好 Bot',
        '她团队里所有的 bot 都是用 Dr Eggbot 造出来的。',
        '## 5.4 想改什么，直接说',
        '安装 Dr Eggbot：[市场页](https://x.ai/bot/marketplace/bots/dr-eggbot-v2)。',
        '# 第六章 · 组一支 Bot 团队',
        '## 6.2 她的真实团队',
        '![配图](https://example.com/team.jpg)',
      ].join('\n\n');

      await engine.indexArticle(
        {
          article: {
            id: 'art-poteto',
            expertId: 'exp-poteto',
            kind: 'article',
            title: '土豆姐最全 Grok Bot 方法论',
            sourceUrl: '',
            tags: ['Grok Bot', 'AI Agent'],
            pinned: true,
            charCount: potetoBody.length,
            preview: '',
            filePath: '',
            createdAt: '',
            updatedAt: '',
          },
          expertName: '土豆姐',
          content: potetoBody,
          imageOcrMap: {
            'https://example.com/team.jpg': '| Bot | 干什么 |\n| Crumb | 清理电脑硬盘空间 |',
          },
        },
        { withEmbeddings: false }
      );

      await engine.indexArticle(
        {
          article: {
            id: 'art-other-exp',
            expertId: 'exp-other',
            kind: 'article',
            title: '其他专家保密文章',
            sourceUrl: '',
            tags: ['私密'],
            pinned: false,
            charCount: 40,
            preview: '',
            filePath: '',
            createdAt: '',
            updatedAt: '',
          },
          expertName: '其他专家',
          content: '## 机密章节\n\n这里不应该被 exp-poteto 的工具读到。',
        },
        { withEmbeddings: false }
      );

      // 1. Deterministic TOC map (identical across calls for KV Prefix Cache)
      const toc1 = engine.buildKnowledgeMap({ expertIds: ['exp-poteto'] });
      const toc2 = engine.buildKnowledgeMap({ expertIds: ['exp-poteto'] });
      expect(toc1).toBe(toc2);
      expect(toc1).toContain('[art-poteto]');
      expect(toc1).toContain('6.2 她的真实团队');
      expect(toc1).not.toContain('art-other-exp');

      // 2. Agentic toolset: read_article_section retrieves OCR table & blocks unauthorized cross-expert reads
      const steps: Array<{ id: string; status: string }> = [];
      const toolset = createExpertAgenticToolset({
        allowedExpertIds: ['exp-poteto'],
        initialChunkIds: ['art-poteto#0'],
        ragEngine: engine,
        onToolStep: (s) => steps.push({ id: s.id, status: s.status }),
      });

      const secOut = await toolset.executeTool({
        id: 'tc-1',
        name: 'read_article_section',
        argumentsJson: JSON.stringify({ articleId: 'art-poteto', sectionKeyword: '真实团队' }),
      });
      expect(secOut).toContain('Crumb');
      expect(secOut).toContain('清理电脑硬盘空间');

      const blockedOut = await toolset.executeTool({
        id: 'tc-2',
        name: 'read_article_section',
        argumentsJson: JSON.stringify({ articleId: 'art-other-exp', sectionKeyword: '机密' }),
      });
      expect(blockedOut).toContain('不在当前咨询专家的允许访问范围内');

      const listOut = await toolset.executeTool({
        id: 'tc-3',
        name: 'list_expert_articles',
        argumentsJson: JSON.stringify({ keyword: 'Grok' }),
      });
      expect(listOut).toContain('[art-poteto]');
      expect(listOut).not.toContain('art-other-exp');

      // Secondary search deduplicates initialChunkIds
      const searchOut = await toolset.executeTool({
        id: 'tc-4',
        name: 'search_expert_kb',
        argumentsJson: JSON.stringify({ query: 'Crumb 硬盘' }),
      });
      expect(searchOut).toBeTruthy();
      expect(toolset.getSteps()).toHaveLength(4);
      expect(steps.some((s) => s.status === 'running')).toBe(true);
      expect(steps.some((s) => s.status === 'done')).toBe(true);
    } finally {
      engine.close();
    }
  });

  it('streams multi-round DeepSeek tool_calls with fragmented JSON arguments, usage accumulation, and HTTP 400 fallback', async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = 'sk-mock-test-key-0000000000000000';

    const makeSseResponse = (chunks: string[]) =>
      new Response(
        new ReadableStream({
          start(controller) {
            const enc = new TextEncoder();
            for (const c of chunks) controller.enqueue(enc.encode(c));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      );

    let callIdx = 0;
    const capturedPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      capturedPayloads.push(body);
      callIdx += 1;

      if (callIdx === 1) {
        // Round 0: fragmented tool_call arguments across two SSE chunks
        return makeSseResponse([
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  reasoning_content: '先查一下章节',
                  tool_calls: [
                    { index: 0, id: 'call_abc', type: 'function', function: { name: 'read_article_section', arguments: '{"articleId":"art-1",' } },
                  ],
                },
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, function: { arguments: '"sectionKeyword":"真实团队"}' } },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 1000, completion_tokens: 40, total_tokens: 1040, prompt_cache_hit_tokens: 500 },
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }

      // Round 1: final streamed content after receiving tool result
      return makeSseResponse([
        `data: ${JSON.stringify({
          choices: [{ delta: { content: '找到了：' } }],
        })}\n\n`,
        `data: ${JSON.stringify({
          choices: [{ delta: { content: 'Crumb 负责清理硬盘。' } }],
          usage: { prompt_tokens: 1200, completion_tokens: 30, total_tokens: 1230, prompt_cache_hit_tokens: 1000 },
        })}\n\n`,
        'data: [DONE]\n\n',
      ]);
    });

    vi.stubGlobal('fetch', fetchMock);
    try {
      const executedCalls: Array<{ name: string; argumentsJson: string }> = [];
      let streamedText = '';
      const res = await streamDeepSeekMultiTurn({
        systemPrompt: '系统提示',
        history: [],
        userPrompt: 'Crumb 是干什么的？',
        model: 'deepseek-reasoner',
        tools: [
          {
            type: 'function',
            function: {
              name: 'read_article_section',
              description: '读取章节',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
        maxToolRounds: 2,
        onToolCall: async (tc) => {
          executedCalls.push({ name: tc.name, argumentsJson: tc.argumentsJson });
          return 'Crumb 负责清理电脑硬盘空间';
        },
        onContentDelta: (d) => {
          streamedText += d;
        },
      });

      expect(executedCalls).toHaveLength(1);
      expect(executedCalls[0].name).toBe('read_article_section');
      expect(JSON.parse(executedCalls[0].argumentsJson)).toEqual({
        articleId: 'art-1',
        sectionKeyword: '真实团队',
      });
      expect(streamedText).toBe('找到了：Crumb 负责清理硬盘。');
      expect(res.toolRoundsUsed).toBe(1);
      expect(res.usage.totalTokens).toBe(2270);
      // Verify deepseek-reasoner preserved reasoning_content on assistant tool_call message
      const round2Msgs = capturedPayloads[1].messages as Array<Record<string, unknown>>;
      const assistantToolTurn = round2Msgs.find((m) => m.role === 'assistant');
      expect(assistantToolTurn?.reasoning_content).toBe('先查一下章节');

      // Test HTTP 400 tool-unsupported fallback
      callIdx = 0;
      const fallbackMock = vi.fn(async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return new Response(
            JSON.stringify({ error: { message: 'This model does not support tools parameter' } }),
            { status: 400 }
          );
        }
        return makeSseResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: '已降级直答' } }] })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      });
      vi.stubGlobal('fetch', fallbackMock);
      const fbRes = await streamDeepSeekMultiTurn({
        systemPrompt: '系统提示',
        history: [],
        userPrompt: '测试降级',
        tools: [
          {
            type: 'function',
            function: { name: 'search_expert_kb', description: '检索', parameters: { type: 'object' } },
          },
        ],
        onToolCall: async () => '',
      });
      expect(fbRes.content).toBe('已降级直答');
      expect(fallbackMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = prevKey;
    }
  });
});

describe('Relay Model Plaza catalog & enriched NewAPI metadata', () => {
  it('extracts description, tags, endpoints, vendor, and multi-groups from NewAPI /api/pricing', () => {
    const parsed = parseNewApiPricingResponse(
      {
        group_ratio: { default: 1, image: 1, 'claude-kiro': 0.1, 'claude-max': 1.1 },
        data: [
          {
            model_name: 'gpt-image-2',
            quota_type: 1,
            model_price: 0.04,
            enable_groups: ['image'],
            description: 'GPT Image 2，新一代 OpenAI 文生图模型。',
            tags: '图像,文生图',
            supported_endpoint_types: ['image-generation'],
            owner_by: 'OpenAI',
          },
          {
            model_name: 'claude-sonnet-4-5',
            quota_type: 0,
            model_ratio: 1.5,
            completion_ratio: 5,
            enable_groups: ['claude-max', 'claude-kiro'],
          },
        ],
      },
      'relay-dragon',
      'DragonAPI',
      7.25
    );

    expect(parsed).toHaveLength(2);
    const img = parsed[0];
    expect(img.description).toContain('新一代 OpenAI 文生图模型');
    expect(img.tags).toEqual(['图像', '文生图']);
    expect(img.endpoints).toEqual(['image-generation']);
    expect(img.vendor).toBe('OpenAI');
    expect(img.groups).toEqual([{ name: 'image', ratio: 1 }]);
    expect(img.perCallRmb).toBeCloseTo(0.29, 3);

    const claude = parsed[1];
    expect(claude.groups).toEqual([
      { name: 'claude-kiro', ratio: 0.1 },
      { name: 'claude-max', ratio: 1.1 },
    ]);
    expect(claude.groupName).toBe('claude-kiro (0.1x)');
  });

  it('infers vendors, tags, endpoints, group chips, and /1M vs /1K formatting accurately', () => {
    expect(inferModelVendor('gpt-image-2-4k')).toBe('OpenAI');
    expect(inferModelVendor('anthropic/claude-opus-4-6')).toBe('Anthropic');
    expect(inferModelVendor('gemini-3.1-flash-image-preview')).toBe('Google');
    expect(inferModelVendor('minimax-h3-768p')).toBe('MiniMax');
    expect(inferModelVendor('deepseek-reasoner')).toBe('DeepSeek');
    expect(inferModelVendor('qwen3-max')).toBe('阿里巴巴');

    const imgMeta = inferModelTagsAndEndpoints('gpt-image-2', { pricingType: 'per_call' });
    expect(imgMeta.tags).toContain('图像');
    expect(imgMeta.endpoints).toContain('images/generations');

    const vidMeta = inferModelTagsAndEndpoints('minimax-h3', { pricingType: 'per_call', perSecondRmb: 0.035 });
    expect(vidMeta.tags).toContain('视频');
    expect(vidMeta.endpoints).toContain('videos');

    expect(extractGroupChips('福利gemini (0.06x)')).toEqual([{ name: '福利gemini', ratio: 0.06 }]);
    expect(formatTokenUnitPrice(1.752, '1m', 'CNY')).toBe('¥1.752');
    expect(formatTokenUnitPrice(1.752, '1k', 'CNY')).toBe('¥0.00175');
    expect(formatTokenUnitPrice(15, '1k', 'USD')).toBe('$0.015');
  });

  it('builds cross-station catalog preserving unpriced models and marking cross-relay cheapest', () => {
    const mkProvider = (
      id: string,
      name: string,
      models: string[],
      modelPrices: Array<Record<string, unknown>>
    ) =>
      ({
        config: {
          id,
          name,
          protocol: 'newapi',
          baseUrl: `https://${id}.example.com`,
          consoleUrl: `https://${id}.example.com`,
          source: 'manual',
          sourceDetail: 'test',
          keyConfigured: true,
          keyFingerprint: 'sk-***1234',
          hasAccessToken: false,
          rmbPerUsdQuota: 7.25,
          lowBalanceThresholdRmb: 10,
          note: '',
          enabled: true,
        },
        snapshot: {
          providerId: id,
          checkedAt: '2026-12-01T00:00:00Z',
          reachable: true,
          latencyMs: 120,
          capabilities: { balance: 'live', models: 'live', pricing: 'live', usage: 'unsupported' },
          balanceRmb: 25,
          usedRmb: 5,
          totalRmb: 30,
          rawBalanceDisplay: '¥25.00',
          modelCount: models.length,
          models,
          modelPrices,
        },
      }) as unknown as Parameters<typeof buildRelayModelCatalog>[0][number];

    const { items, peersByModelId } = buildRelayModelCatalog([
      mkProvider('s1', '站点A', ['gpt-image-2', 'agnes-2.5-pro'], [
        {
          modelId: 'gpt-image-2',
          providerId: 's1',
          providerName: '站点A',
          pricingType: 'per_call',
          perCallRmb: 0.29,
          rawCurrency: 'USD',
          rawPerCallPrice: 0.04,
          source: 'live',
        },
      ]),
      mkProvider('s2', '站点B', ['gpt-image-2'], [
        {
          modelId: 'gpt-image-2',
          providerId: 's2',
          providerName: '站点B',
          pricingType: 'per_call',
          perCallRmb: 0.18,
          rawCurrency: 'USD',
          rawPerCallPrice: 0.025,
          source: 'live',
        },
      ]),
    ]);

    expect(items).toHaveLength(3);
    const cheap = items.find((i) => i.providerId === 's2' && i.modelId === 'gpt-image-2');
    const exp = items.find((i) => i.providerId === 's1' && i.modelId === 'gpt-image-2');
    const unpriced = items.find((i) => i.modelId === 'agnes-2.5-pro');

    expect(cheap?.isCheapestAcrossRelays).toBe(true);
    expect(cheap?.peerRelayCount).toBe(2);
    expect(exp?.isCheapestAcrossRelays).toBe(false);
    expect(unpriced?.hasPrice).toBe(false);
    expect(unpriced?.vendor).toBe('Agnes AI');
    expect(peersByModelId.get('gpt-image-2')?.[0].providerId).toBe('s2');
  });

  it('resolves obfuscated relay aliases to real models, categorizes vendors/tags, and compares aliased peers across relays', () => {
    // OpenAI obfuscations (智核 tt-* & BYY img-2*)
    expect(resolveModelIdentity('tt-image-2.6-guan')).toMatchObject({
      vendor: 'OpenAI',
      canonicalModelId: 'gpt-image-2.6',
      isAliased: true,
    });
    expect(resolveModelIdentity('tt-4o')).toMatchObject({
      vendor: 'OpenAI',
      canonicalModelId: 'gpt-4o',
      isAliased: true,
    });
    expect(resolveModelIdentity('tt-6-astra')).toMatchObject({
      vendor: 'OpenAI',
      canonicalModelId: 'gpt-6-astra',
      isAliased: true,
    });
    expect(resolveModelIdentity('img-2')).toMatchObject({
      vendor: 'OpenAI',
      canonicalModelId: 'gpt-image-2',
      isAliased: true,
    });
    expect(resolveModelIdentity('img-2-5f')).toMatchObject({
      vendor: 'OpenAI',
      canonicalModelId: 'gpt-image-2.5-flare',
      isAliased: true,
    });
    expect(resolveModelIdentity('img-2-5s')).toMatchObject({
      vendor: 'OpenAI',
      canonicalModelId: 'gpt-image-2.5-sunburst',
      isAliased: true,
    });

    // Anthropic, Google, xAI, Tencent, MiniMax, Kling, Midjourney, Meta, Vidu, PixVerse
    expect(resolveModelIdentity('fb-5-2')).toMatchObject({
      vendor: 'Anthropic',
      canonicalModelId: 'claude-fable-5.2',
      isAliased: true,
    });
    expect(resolveModelIdentity('hk-4.5')).toMatchObject({
      vendor: 'Anthropic',
      canonicalModelId: 'claude-haiku-4.5',
      isAliased: true,
    });
    expect(resolveModelIdentity('op-5-5')).toMatchObject({
      vendor: 'Anthropic',
      canonicalModelId: 'claude-opus-5.5',
      isAliased: true,
    });
    expect(resolveModelIdentity('gk-4-20')).toMatchObject({
      vendor: 'xAI',
      canonicalModelId: 'grok-4.20',
      isAliased: true,
    });
    expect(resolveModelIdentity('gk-image-2.0')).toMatchObject({
      vendor: 'xAI',
      canonicalModelId: 'grok-imagine-image-2.0',
      isAliased: true,
    });
    expect(resolveModelIdentity('vo3.1')).toMatchObject({
      vendor: 'Google',
      canonicalModelId: 'veo-3.1',
      isAliased: true,
    });
    expect(resolveModelIdentity('[P]gemini-4-argon')).toMatchObject({
      vendor: 'Google',
      canonicalModelId: 'gemini-4-argon',
      isAliased: true,
    });
    expect(resolveModelIdentity('omni-1.1')).toMatchObject({
      vendor: 'Google',
      canonicalModelId: 'gemini-omni-1.1-flash',
      isAliased: true,
    });
    expect(resolveModelIdentity('omni-moderation-latest')).toMatchObject({
      vendor: 'OpenAI',
      isAliased: false,
    });
    expect(resolveModelIdentity('hy4-flash')).toMatchObject({
      vendor: '腾讯',
      canonicalModelId: 'tencent/hy4-flash',
      isAliased: true,
    });
    expect(resolveModelIdentity('tencent/hy4-flash')).toMatchObject({
      vendor: '腾讯',
      canonicalModelId: 'tencent/hy4-flash',
      isAliased: false,
    });
    expect(resolveModelIdentity('kwvideo-v2-quannengcankao')).toMatchObject({
      vendor: '可灵 / 快手',
      canonicalModelId: 'kling-video-v2',
      isAliased: true,
    });
    expect(resolveModelIdentity('mj_imagine')).toMatchObject({
      vendor: 'Midjourney',
      canonicalModelId: 'midjourney-imagine',
      isAliased: true,
    });
    expect(resolveModelIdentity('music-2.5+')).toMatchObject({
      vendor: 'MiniMax',
      canonicalModelId: 'minimax-music-2.5+',
      isAliased: true,
    });
    expect(resolveModelIdentity('muse-video')).toMatchObject({
      vendor: 'Meta',
      isAliased: false,
    });
    expect(resolveModelIdentity('viduq3')).toMatchObject({ vendor: 'Vidu / 生数' });
    expect(resolveModelIdentity('pixverse-v6-shouweizhen')).toMatchObject({ vendor: 'PixVerse' });
    expect(resolveModelIdentity('z-image-turbo')).toMatchObject({ vendor: '阿里巴巴' });
    expect(resolveModelIdentity('dr-search-api', undefined, 'https://api.stepfun.com')).toMatchObject({
      vendor: '阶跃星辰',
    });

    // Capability tags inferred from canonical real model
    expect(inferModelTagsAndEndpoints('img-2-5f', { pricingType: 'per_call' }, 'gpt-image-2.5-flare').tags).toContain('图像');
    expect(inferModelTagsAndEndpoints('vo3.1', { pricingType: 'per_call' }, 'veo-3.1').tags).toContain('视频');
    expect(inferModelTagsAndEndpoints('gk-video-3.5', { pricingType: 'per_call' }, 'grok-imagine-video-3.5').tags).toContain('视频');

    // Cross-relay comparison groups aliased img-2-5f with official gpt-image-2.5-flare
    const mkRelay = (id: string, name: string, modelId: string, perCallRmb: number) =>
      ({
        config: {
          id,
          name,
          protocol: 'newapi',
          baseUrl: `https://${id}.example.com`,
          consoleUrl: `https://${id}.example.com`,
          source: 'manual',
          sourceDetail: 'test',
          keyConfigured: true,
          keyFingerprint: 'sk-***0000',
          hasAccessToken: false,
          rmbPerUsdQuota: 7.25,
          lowBalanceThresholdRmb: 10,
          note: '',
          enabled: true,
        },
        snapshot: {
          providerId: id,
          checkedAt: '2026-12-01T00:00:00Z',
          reachable: true,
          latencyMs: 90,
          capabilities: { balance: 'live', models: 'live', pricing: 'live', usage: 'unsupported' },
          balanceRmb: 10,
          usedRmb: 1,
          totalRmb: 11,
          rawBalanceDisplay: '¥10.00',
          modelCount: 1,
          models: [modelId],
          modelPrices: [
            {
              modelId,
              providerId: id,
              providerName: name,
              pricingType: 'per_call',
              perCallRmb,
              source: 'live',
            },
          ],
        },
      }) as unknown as Parameters<typeof buildRelayModelCatalog>[0][number];

    const { items, peersByModelId } = buildRelayModelCatalog([
      mkRelay('byy', 'BYY', 'img-2-5f', 0.15),
      mkRelay('star', 'StarLink', 'gpt-image-2.5-flare', 0.29),
    ]);
    const byyItem = items.find((i) => i.providerId === 'byy')!;
    const starItem = items.find((i) => i.providerId === 'star')!;
    expect(byyItem.canonicalModelId).toBe('gpt-image-2.5-flare');
    expect(byyItem.isAliased).toBe(true);
    expect(starItem.isAliased).toBe(false);
    expect(byyItem.peerRelayCount).toBe(2);
    expect(byyItem.isCheapestAcrossRelays).toBe(true);
    expect(starItem.isCheapestAcrossRelays).toBe(false);
    expect(peersByModelId.get('gpt-image-2.5-flare')?.map((p) => p.modelId)).toEqual([
      'img-2-5f',
      'gpt-image-2.5-flare',
    ]);
  });

  it('parses NewAPI group_model_ratio + usable_group and reprices multi-group models accurately when switching groups', () => {
    const dragonPricingRaw = {
      group_ratio: {
        'claude-kiro': 0.1,
        'claude-max': 1.1,
        'claude-max企业': 1.6,
        gemini: 0.35,
      },
      group_model_ratio: {
        gemini: {
          'gemini-4-carbon': 0.45,
        },
      },
      usable_group: {
        'claude-kiro': 'Claude 低价档',
        'claude-max企业': '0 注入 Claude 号池',
        gemini: 'Gemini 对话模型',
      },
      data: [
        {
          model_name: 'claude-opus-4-6',
          quota_type: 0,
          model_ratio: 2.5,
          completion_ratio: 5,
          enable_groups: ['claude-kiro', 'claude-max', 'claude-max企业'],
        },
        {
          model_name: 'gemini-4-carbon',
          quota_type: 0,
          model_ratio: 2,
          completion_ratio: 5,
          enable_groups: ['gemini'],
        },
      ],
    };

    const parsed = parseNewApiPricingResponse(dragonPricingRaw, 'dragon', 'DragonAPI', 1);
    const opus = parsed.find((p) => p.modelId === 'claude-opus-4-6')!;
    const carbon = parsed.find((p) => p.modelId === 'gemini-4-carbon')!;

    // Default picks cheapest non-default group (claude-kiro 0.1x)
    expect(opus.appliedGroupRatio).toBe(0.1);
    expect(opus.inputRmbPerM).toBe(0.5); // 2.5 * 2 * 0.1 * 1
    expect(opus.outputRmbPerM).toBe(2.5);
    expect(opus.groups).toHaveLength(3);
    expect(opus.groups?.[2]).toMatchObject({
      name: 'claude-max企业',
      ratio: 1.6,
      description: '0 注入 Claude 号池',
    });

    // group_model_ratio overrides gemini 0.35x -> 0.45x for gemini-4-carbon
    expect(carbon.appliedGroupRatio).toBe(0.45);
    expect(carbon.inputRmbPerM).toBe(1.8); // 2 * 2 * 0.45 * 1
    expect(carbon.outputRmbPerM).toBe(9);

    // Repricing opus to claude-max企业 (1.6x) scales 16x accurately
    const enterprisePrice = computePriceForGroup(opus, opus.groups![2]);
    expect(enterprisePrice.inputRmbPerM).toBe(8); // 0.5 * 16
    expect(enterprisePrice.outputRmbPerM).toBe(40); // 2.5 * 16
    expect(enterprisePrice.appliedGroupRatio).toBe(1.6);

    // Full catalog repricing & cross-relay cheapest flip
    const { items } = buildRelayModelCatalog([
      {
        config: {
          id: 'dragon',
          name: 'DragonAPI',
          protocol: 'newapi',
          baseUrl: 'https://newapi.dragon3api.com',
          consoleUrl: 'https://newapi.dragon3api.com',
          source: 'manual',
          sourceDetail: 'test',
          keyConfigured: true,
          keyFingerprint: 'sk-***1111',
          hasAccessToken: false,
          rmbPerUsdQuota: 1,
          lowBalanceThresholdRmb: 10,
          note: '',
          enabled: true,
        },
        snapshot: {
          providerId: 'dragon',
          checkedAt: '2026-12-01T00:00:00Z',
          reachable: true,
          latencyMs: 100,
          capabilities: { balance: 'live', models: 'live', pricing: 'live', usage: 'live' },
          balanceRmb: 4.03,
          usedRmb: 35.94,
          totalRmb: 39.97,
          rawBalanceDisplay: '$4.03 (≈¥4.03)',
          modelCount: 2,
          models: ['claude-opus-4-6', 'gemini-4-carbon'],
          modelPrices: parsed,
        },
      },
      {
        config: {
          id: 'other',
          name: 'OtherRelay',
          protocol: 'newapi',
          baseUrl: 'https://other.example.com',
          consoleUrl: 'https://other.example.com',
          source: 'manual',
          sourceDetail: 'test',
          keyConfigured: true,
          keyFingerprint: 'sk-***2222',
          hasAccessToken: false,
          rmbPerUsdQuota: 1,
          lowBalanceThresholdRmb: 10,
          note: '',
          enabled: true,
        },
        snapshot: {
          providerId: 'other',
          checkedAt: '2026-12-01T00:00:00Z',
          reachable: true,
          latencyMs: 100,
          capabilities: { balance: 'live', models: 'live', pricing: 'live', usage: 'live' },
          balanceRmb: 10,
          usedRmb: 0,
          totalRmb: 10,
          rawBalanceDisplay: '$10',
          modelCount: 1,
          models: ['claude-opus-4-6'],
          modelPrices: [
            {
              modelId: 'claude-opus-4-6',
              providerId: 'other',
              providerName: 'OtherRelay',
              pricingType: 'token',
              inputRmbPerM: 3,
              outputRmbPerM: 15,
              rawCurrency: 'USD',
              rawInputPrice: 3,
              rawOutputPrice: 15,
              appliedGroupRatio: 0.6,
              groupName: 'claude-max企业 (0.6x)',
              groups: [{ name: 'claude-max企业', ratio: 0.6 }],
              source: 'live',
            },
          ],
        },
      },
    ]);

    // Default: DragonAPI (0.1x -> ¥0.5/¥2.5) beats OtherRelay (¥3/¥15)
    expect(items.find((i) => i.providerId === 'dragon' && i.modelId === 'claude-opus-4-6')?.hasMultiGroupPricing).toBe(true);
    expect(items.find((i) => i.providerId === 'dragon' && i.modelId === 'claude-opus-4-6')?.groupRatioRange).toEqual([0.1, 1.6]);
    expect(items.find((i) => i.providerId === 'dragon' && i.modelId === 'claude-opus-4-6')?.isCheapestAcrossRelays).toBe(true);

    // Switch to claude-max企业: DragonAPI becomes ¥8/¥40, so OtherRelay (¥3/¥15) becomes cheapest!
    const repriced = recomputeCrossRelayCheapest(
      items
        .filter((i) => i.groups.some((g) => g.name === 'claude-max企业'))
        .map((i) => repriceCatalogItemForGroup(i, 'claude-max企业'))
    );
    const dragonEnt = repriced.find((i) => i.providerId === 'dragon')!;
    const otherEnt = repriced.find((i) => i.providerId === 'other')!;
    expect(dragonEnt.price.inputRmbPerM).toBe(8);
    expect(dragonEnt.isCheapestAcrossRelays).toBe(false);
    expect(otherEnt.isCheapestAcrossRelays).toBe(true);
  });

  it('parses Sub2API (Vibe-Subs) /v1/usage balance+stats and multi-group public-pricing + marketplace-catalog', () => {
    const usage = parseSub2ApiUsageResponse(
      {
        isValid: true,
        mode: 'quota_limited',
        remaining: 3.33079,
        unit: 'USD',
        quota: { limit: 10, remaining: 3.33079, used: 6.66921, unit: 'USD' },
        daily_usage: [
          {
            date: '2026-12-01',
            requests: 15,
            input_tokens: 3961,
            output_tokens: 14505,
            total_tokens: 861325,
            actual_cost: 1.8911,
          },
        ],
        model_stats: [
          {
            model: 'claude-opus-5',
            requests: 15,
            total_tokens: 861325,
            actual_cost: 1.8911,
          },
        ],
        usage: {
          total: {
            requests: 111,
            total_tokens: 6966506,
            actual_cost: 6.66921,
          },
        },
      },
      1 // 1 CNY = 1 USD
    );

    expect(usage?.balanceRmb).toBe(3.33);
    expect(usage?.usedRmb).toBe(6.67);
    expect(usage?.totalRmb).toBe(10);
    expect(usage?.rawBalanceDisplay).toBe('$3.33 / $10');
    expect(usage?.usageSummary?.totalRequests).toBe(111);
    expect(usage?.usageSummary?.byDay[0].date).toBe('2026-12-01');
    expect(usage?.usageSummary?.byModel[0].modelId).toBe('claude-opus-5');

    const pricing = parseSub2ApiPublicPricing(
      {
        code: 0,
        data: [
          {
            name: 'Claude Max微注入',
            platforms: [
              {
                platform: 'anthropic',
                groups: [
                  {
                    name: 'Claude Max微注入',
                    rate_multiplier: 1.3,
                    supported_models: ['claude-opus-5-5'],
                  },
                ],
              },
            ],
          },
          {
            name: 'Claude max 0注入',
            platforms: [
              {
                platform: 'anthropic',
                groups: [
                  {
                    name: 'Claude max 0注入',
                    rate_multiplier: 2.3,
                    supported_models: ['claude-opus-5-5'],
                  },
                ],
              },
            ],
          },
          {
            name: 'ChatGPT image2 生图',
            platforms: [
              {
                platform: 'openai',
                groups: [
                  {
                    name: 'ChatGPT image2 生图',
                    rate_multiplier: 1,
                    allow_image_generation: true,
                    image_rate_independent: true,
                    image_price_1k: 0.08,
                    image_price_2k: 0.1,
                    image_price_4k: 0.12,
                    supported_models: ['gpt-image-2'],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        data: [
          {
            model_name: 'claude-opus-5-5',
            quota_type: 0,
            model_ratio: 2,
            completion_ratio: 5,
            model_price: 0,
          },
        ],
      },
      'relay-vibe-subsapi-net',
      'Vibe-Subs 中转站',
      1
    );

    expect(pricing.models).toEqual(['claude-opus-5-5', 'gpt-image-2']);
    expect(pricing.groupRatios['Claude Max微注入']).toBe(1.3);
    expect(pricing.groupRatios['Claude max 0注入']).toBe(2.3);

    const opus = pricing.prices.find((p) => p.modelId === 'claude-opus-5-5')!;
    // model_ratio=2 -> $4/M * 1.3x = ¥5.2/M input, *5 = ¥26/M output
    expect(opus.inputRmbPerM).toBe(5.2);
    expect(opus.outputRmbPerM).toBe(26);
    expect(opus.appliedGroupRatio).toBe(1.3);
    expect(opus.groups).toHaveLength(2);
    expect(opus.groups?.find((g) => g.name === 'Claude max 0注入')?.inputRmbPerM).toBe(9.2);

    const imgVariants = pricing.prices.filter((p) => p.modelId === 'gpt-image-2');
    expect(imgVariants.map((v) => `${v.variant}:${v.perCallRmb}`)).toEqual([
      '1K:0.08',
      '2K:0.1',
      '4K:0.12',
    ]);
  });

  it('reconciles multi-source accounting statements with cross-channel dedup, refund netting, and transfer isolation', async () => {
    const { buildAccountingSnapshot, reconcileTransactions } = await import(
      '../server/accounting.js'
    );

    const sampleTxs = [
      // 1. Alipay expense paid via ABC 5678 (should stay expense)
      {
        id: 'tx-alipay-1',
        source: 'alipay' as const,
        accountLabel: '支付宝',
        occurredAt: '2026-11-20 12:10:00',
        date: '2026-11-20',
        month: '2026-11',
        rawDirection: 'out' as const,
        amount: 35.5,
        counterparty: '淘宝闪购',
        item: '午饭外卖订单',
        paymentMethod: '农业银行储蓄卡(5678)',
        rawCategory: '餐饮美食',
        rawStatus: '交易成功',
        externalId: 'ap-1',
        role: 'expense' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b1',
      },
      // 2. ABC bank mirror of tx-alipay-1 (MUST be marked duplicate_channel!)
      {
        id: 'tx-abc-1',
        source: 'abc' as const,
        accountLabel: '农行储蓄卡(5678)',
        occurredAt: '2026-11-20 12:10:02',
        date: '2026-11-20',
        month: '2026-11',
        rawDirection: 'out' as const,
        amount: 35.5,
        balanceAfter: 1000,
        counterparty: '拉扎斯网络科技',
        item: '支付宝-消费',
        paymentMethod: '农行储蓄卡(5678)',
        rawCategory: '支付宝',
        rawStatus: '交易成功',
        externalId: 'abc-1',
        role: 'expense' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b2',
      },
      // 3. WeChat e-bike charging + partial refund (MUST net, not inflate income)
      {
        id: 'tx-wechat-charge',
        source: 'wechat' as const,
        accountLabel: '微信支付',
        occurredAt: '2026-11-21 09:00:00',
        date: '2026-11-21',
        month: '2026-11',
        rawDirection: 'out' as const,
        amount: 5,
        counterparty: '杭州万桩',
        item: '充电预付款',
        paymentMethod: '零钱',
        rawCategory: '商户消费',
        rawStatus: '已退款(¥2.00)',
        externalId: 'wc-1',
        role: 'expense' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b3',
      },
      {
        id: 'tx-wechat-refund',
        source: 'wechat' as const,
        accountLabel: '微信支付',
        occurredAt: '2026-11-21 10:00:00',
        date: '2026-11-21',
        month: '2026-11',
        rawDirection: 'in' as const,
        amount: 2,
        counterparty: '杭州万桩',
        item: '充电退款',
        paymentMethod: '零钱',
        rawCategory: '杭州万桩-退款',
        rawStatus: '已退款¥2.00',
        externalId: 'wc-2',
        role: 'income' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b3',
      },
      // 4. CMB salary (income) + credit card repayment (transfer) + Alipay Xiaohebao withdrawal (transfer)
      {
        id: 'tx-cmb-salary',
        source: 'cmb' as const,
        accountLabel: '招行储蓄卡(1234)',
        occurredAt: '2026-11-10 00:00:00',
        date: '2026-11-10',
        month: '2026-11',
        rawDirection: 'in' as const,
        amount: 8000,
        balanceAfter: 9000,
        counterparty: '星辰科技有限公司',
        item: '代发工资',
        paymentMethod: '招行储蓄卡(1234)',
        rawCategory: '代发工资',
        rawStatus: '交易成功',
        externalId: 'cmb-1',
        role: 'income' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b4',
      },
      {
        id: 'tx-cmb-cc',
        source: 'cmb' as const,
        accountLabel: '招行储蓄卡(1234)',
        occurredAt: '2026-11-15 00:00:00',
        date: '2026-11-15',
        month: '2026-11',
        rawDirection: 'out' as const,
        amount: 3000,
        balanceAfter: 6000,
        counterparty: '还款',
        item: '信用卡还款',
        paymentMethod: '招行储蓄卡(1234)',
        rawCategory: '信用卡还款',
        rawStatus: '交易成功',
        externalId: 'cmb-2',
        role: 'expense' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b4',
      },
      {
        id: 'tx-alipay-xiaohebao',
        source: 'alipay' as const,
        accountLabel: '支付宝',
        occurredAt: '2026-11-16 08:00:00',
        date: '2026-11-16',
        month: '2026-11',
        rawDirection: 'in' as const,
        amount: 4000,
        counterparty: '支付宝小荷包(房租)',
        item: '支付宝小荷包-转出到余额',
        paymentMethod: '余额',
        rawCategory: '转账红包',
        rawStatus: '交易成功',
        externalId: 'ap-2',
        role: 'income' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b1',
      },
      // 5. AI subscription detection
      {
        id: 'tx-alipay-ai',
        source: 'alipay' as const,
        accountLabel: '支付宝',
        occurredAt: '2026-11-22 14:00:00',
        date: '2026-11-22',
        month: '2026-11',
        rawDirection: 'out' as const,
        amount: 100,
        counterparty: 'MiyaIP',
        item: '余额充值 · API 代理',
        paymentMethod: '招商银行信用卡(8373)',
        rawCategory: '其他',
        rawStatus: '交易成功',
        externalId: 'ap-3',
        role: 'expense' as const,
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b1',
      },
    ];

    const reconciled = reconcileTransactions(sampleTxs);
    const byId = new Map(reconciled.map((t) => [t.id, t]));

    expect(byId.get('tx-alipay-1')?.role).toBe('expense');
    expect(byId.get('tx-abc-1')?.role).toBe('duplicate_channel');
    expect(byId.get('tx-abc-1')?.linkedTxId).toBe('tx-alipay-1');
    expect(byId.get('tx-wechat-refund')?.role).toBe('refund');
    expect(byId.get('tx-cmb-salary')?.role).toBe('income');
    expect(byId.get('tx-cmb-salary')?.category).toBe('工资薪酬');
    expect(byId.get('tx-cmb-cc')?.role).toBe('transfer');
    expect(byId.get('tx-alipay-xiaohebao')?.role).toBe('transfer');
    expect(byId.get('tx-alipay-ai')?.category).toBe('AI与软件订阅');

    const snap = buildAccountingSnapshot({
      version: 1,
      updatedAt: '2026-12-03T00:00:00.000Z',
      monthlyBudget: 8000,
      batches: [],
      transactions: reconciled,
    });
    // Gross expense = 35.5 + 5 + 100 = 140.5; refund = 2 -> netExpense = 138.5
    expect(snap.summary.grossExpense).toBe(140.5);
    expect(snap.summary.refundOffset).toBe(2);
    expect(snap.summary.netExpense).toBe(138.5);
    expect(snap.summary.totalIncome).toBe(8000);
    expect(snap.summary.duplicateCount).toBe(1);
    expect(snap.summary.transferCount).toBe(2);
  });

  it('computes installment amortization, local diagnostics alerts, and anonymized AI prompts without calling external APIs', async () => {
    const {
      buildAccountingAiPrompt,
      buildAccountingSnapshot,
      computeNextInstallmentBreakdown,
      parseAccountingAiAdviceJson,
      reconcileTransactions,
    } = await import('../server/accounting');

    // 1. Amortization math check for 12-period equal-installment loan (e招贷 3.41%)
    const nextP2 = computeNextInstallmentBreakdown({
      id: 'liab-loan-1',
      name: 'e招贷',
      institution: '招商银行',
      accountTail: '1623',
      kind: 'installment_loan',
      principal: 50000,
      remainingPrincipal: 45897.97,
      aprPct: 3.41,
      totalPeriods: 12,
      paidPeriods: 1,
      monthlyPayment: 4243.93,
      totalInterest: 927.16,
      remainingInterest: 785.26,
      status: 'active',
      updatedAt: '2026-12-03T00:00:00.000Z',
    });
    expect(nextP2.nextPeriod).toBe(2);
    expect(nextP2.periodInterest).toBeCloseTo(130.43, 1);
    expect(nextP2.periodPrincipal).toBeCloseTo(4113.5, 1);
    expect(nextP2.newRemainingPrincipal).toBeCloseTo(41784.47, 1);
    expect(nextP2.willBePaidOff).toBe(false);

    // 2. Local diagnostics detects negative net cash + loan-to-fund leverage + MannerCoffee -> 餐饮美食
    const txs = reconcileTransactions([
      {
        id: 'tx-fund-1',
        source: 'abc',
        accountLabel: '农行储蓄卡(5678)',
        occurredAt: '2026-11-15 10:00:00',
        date: '2026-11-15',
        month: '2026-11',
        rawDirection: 'out',
        amount: 5000,
        balanceAfter: 25000,
        counterparty: '蚂蚁（杭州）基金销售有限公司',
        item: '支付宝-理财-蚂蚁（杭州）基金销售有限公司',
        paymentMethod: '农行储蓄卡(5678)',
        rawCategory: '支付宝',
        rawStatus: '交易成功',
        externalId: 'f1',
        role: 'transfer',
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b-abc',
      },
      {
        id: 'tx-coffee-1',
        source: 'wechat',
        accountLabel: '微信支付',
        occurredAt: '2026-11-16 09:00:00',
        date: '2026-11-16',
        month: '2026-11',
        rawDirection: 'out',
        amount: 20,
        counterparty: 'MannerCoffee',
        item: '冰美式',
        paymentMethod: '零钱',
        rawCategory: '商户消费',
        rawStatus: '支付成功',
        externalId: 'c1',
        role: 'expense',
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b-wx',
      },
      {
        id: 'tx-personal-1',
        source: 'wechat',
        accountLabel: '微信支付',
        occurredAt: '2026-11-17 12:00:00',
        date: '2026-11-17',
        month: '2026-11',
        rawDirection: 'out',
        amount: 1200,
        counterparty: '测试亲友姓名',
        item: '微信转账',
        paymentMethod: '零钱',
        rawCategory: '转账',
        rawStatus: '已收钱',
        externalId: 'p1',
        role: 'expense',
        roleReason: '',
        category: '',
        note: '',
        batchId: 'b-wx',
      },
    ]);
    expect(txs.find((t) => t.id === 'tx-coffee-1')?.category).toBe('餐饮美食');

    const snap = buildAccountingSnapshot({
      version: 1,
      updatedAt: '2026-12-03T00:00:00.000Z',
      monthlyBudget: 8000,
      batches: [
        {
          id: 'b-abc',
          source: 'abc',
          accountLabel: '农行储蓄卡(1234)',
          fileName: 'abc.pdf',
          importedAt: '2026-12-03T00:00:00.000Z',
          dateStart: '2026-11-01',
          dateEnd: '2026-12-01',
          rawCount: 1,
          addedCount: 1,
          skippedCount: 0,
          latestBalance: 25000,
          balanceChecked: true,
        },
      ],
      transactions: txs,
      liabilities: [
        {
          id: 'liab-loan-1',
          name: 'e招贷',
          institution: '招商银行',
          kind: 'installment_loan',
          principal: 50000,
          remainingPrincipal: 45897.97,
          aprPct: 3.41,
          totalPeriods: 12,
          paidPeriods: 1,
          monthlyPayment: 4243.93,
          remainingInterest: 785.26,
          startDate: '2026-11-13',
          status: 'active',
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
      ],
    });

    expect(snap.diagnostics.assetsVsLiabilities.netCashPosition).toBeCloseTo(-20897.97, 2);
    expect(snap.diagnostics.alerts.some((a) => a.id === 'net-cash-negative')).toBe(true);
    expect(snap.diagnostics.alerts.some((a) => a.id === 'loan-to-fund-leverage')).toBe(true);

    // 3. AI Prompt excludes personal transfer names & redacts PII; JSON parser normalizes safely
    const prevOwners = process.env.STILLWATER_OWNER_NAMES;
    process.env.STILLWATER_OWNER_NAMES = '张示例';
    try {
      const { userPrompt } = buildAccountingAiPrompt(snap, {
        scopeMonth: 'all',
        focusPrompt: '张示例的 13800138000 评估是否提前还款',
      });
      expect(userPrompt).not.toContain('张示例');
      expect(userPrompt).not.toContain('13800138000');
      expect(userPrompt).not.toContain('测试亲友姓名');
    } finally {
      if (prevOwners === undefined) delete process.env.STILLWATER_OWNER_NAMES;
      else process.env.STILLWATER_OWNER_NAMES = prevOwners;
    }

    const report = parseAccountingAiAdviceJson(
      {
        score: 52,
        summary: '净现金为负，需控制消费与借贷投资仓位。',
        sections: [
          {
            title: '负债与流动性',
            severity: 'critical',
            findings: ['剩余本金 ¥45,897.97'],
            actions: ['保留 3 个月应急金'],
          },
        ],
        quickWins: [{ title: '削减高频外卖', estimatedMonthlySave: 600, how: '设定每周上限' }],
        budgetRecommendation: { suggestedMonthlyBudget: 6000, rationale: '匹配当前月供压力' },
      },
      { scopeMonth: 'all', model: 'deepseek-chat' }
    );
    expect(report.score).toBe(52);
    expect(report.sections).toHaveLength(1);
    expect(report.quickWins[0].estimatedMonthlySave).toBe(600);
    expect(report.budgetRecommendation.suggestedMonthlyBudget).toBe(6000);
  });

  it('classifies third-party ABC 转存 rent as income, computes net financial worth with floating assets, and blocks contract PDF traversal', async () => {
    const {
      buildAccountingSnapshot,
      reconcileTransactions,
      resolveContractPdfPath,
    } = await import('../server/accounting');

    const prevOwners = process.env.STILLWATER_OWNER_NAMES;
    const prevRent = process.env.STILLWATER_EXTRA_RENT_KEYWORDS;
    process.env.STILLWATER_OWNER_NAMES = '张示例';
    process.env.STILLWATER_EXTRA_RENT_KEYWORDS = '王租客';

    let txs: ReturnType<typeof reconcileTransactions>;
    try {
      txs = reconcileTransactions([
        {
          id: 'tx-abc-rent',
          source: 'abc',
          accountLabel: '农行储蓄卡(5678)',
          occurredAt: '2026-09-18 10:47:12',
          date: '2026-09-18',
          month: '2026-09',
          rawDirection: 'in',
          amount: 3700,
          balanceAfter: 10000,
          counterparty: '王租客',
          item: '转存',
          paymentMethod: '农行储蓄卡(5678)',
          rawCategory: '转存',
          rawStatus: '交易成功',
          externalId: 'r1',
          role: 'income',
          roleReason: '',
          category: '',
          note: '',
          batchId: 'b-abc',
        },
        {
          id: 'tx-abc-self',
          source: 'abc',
          accountLabel: '农行储蓄卡(5678)',
          occurredAt: '2026-09-19 10:00:00',
          date: '2026-09-19',
          month: '2026-09',
          rawDirection: 'in',
          amount: 1000,
          balanceAfter: 11000,
          counterparty: '张示例',
          item: '转存',
          paymentMethod: '农行储蓄卡(5678)',
          rawCategory: '转存',
          rawStatus: '交易成功',
          externalId: 's1',
          role: 'income',
          roleReason: '',
          category: '',
          note: '',
          batchId: 'b-abc',
        },
      ]);
    } finally {
      if (prevOwners === undefined) delete process.env.STILLWATER_OWNER_NAMES;
      else process.env.STILLWATER_OWNER_NAMES = prevOwners;
      if (prevRent === undefined) delete process.env.STILLWATER_EXTRA_RENT_KEYWORDS;
      else process.env.STILLWATER_EXTRA_RENT_KEYWORDS = prevRent;
    }

    expect(txs.find((t) => t.id === 'tx-abc-rent')?.role).toBe('income');
    expect(txs.find((t) => t.id === 'tx-abc-rent')?.category).toBe('房租收入');
    expect(txs.find((t) => t.id === 'tx-abc-self')?.role).toBe('transfer');

    const snap = buildAccountingSnapshot({
      version: 1,
      updatedAt: '2026-12-03T00:00:00.000Z',
      monthlyBudget: 8000,
      batches: [
        {
          id: 'b-abc',
          source: 'abc',
          accountLabel: '农行储蓄卡(5678)',
          fileName: 'abc.pdf',
          importedAt: '2026-12-03T00:00:00.000Z',
          dateStart: '2026-09-01',
          dateEnd: '2026-12-01',
          rawCount: 2,
          addedCount: 2,
          skippedCount: 0,
          latestBalance: 28733.99,
          balanceChecked: true,
        },
      ],
      transactions: txs,
      assets: [
        {
          id: 'asset-fund',
          name: '基金组合',
          platform: '蚂蚁财富',
          kind: 'fund',
          balance: 57582.34,
          ytdProfit: -8180.09,
          riskLevel: 'high',
          updatedAt: '2026-12-03T00:00:00.000Z',
          history: [{ date: '2026-12-03', balance: 57582.34, ytdProfit: -8180.09 }],
        },
      ],
      liabilities: [
        {
          id: 'liab-loan',
          name: 'e招贷',
          institution: '招商银行',
          kind: 'installment_loan',
          principal: 50000,
          remainingPrincipal: 50908.39,
          status: 'active',
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
      ],
    });

    // 28733.99 + 57582.34 - 50908.39 = 35407.94
    expect(snap.diagnostics.assetsVsLiabilities.totalFinancialAssets).toBeCloseTo(86316.33, 2);
    expect(snap.diagnostics.assetsVsLiabilities.netFinancialWorth).toBeCloseTo(35407.94, 2);
    expect(resolveContractPdfPath('../accounting.json')).toBeNull();
    expect(resolveContractPdfPath('../../etc/passwd')).toBeNull();

    // Medium-granularity AI assistant candidates (month + keyword aggregation, PII-free)
    const { buildAccountingAssistantCandidates } = await import('../server/accounting');
    const built = buildAccountingAssistantCandidates(snap, '9月房租收了多少钱？');
    expect(built.executiveSummary).toContain('净金融资产 ¥35407.94');
    expect(built.candidates.some((c) => c.title.includes('月度账单 2026-09'))).toBe(true);
    const agg = built.candidates.find((c) => c.moduleLabel === '个人记账·明细聚合');
    expect(agg).toBeTruthy();
    expect(agg?.text).toContain('收入1笔合计¥3700');
  });
});

describe('Global & Nationwide Weather City Catalog', () => {
  it('resolves previously missing/misranked Chinese cities accurately as top result', () => {
    const cases: Array<[string, string, string]> = [
      ['厦门', '厦门', '福建省'],
      ['温州', '温州', '浙江省'],
      ['长沙', '长沙', '湖南省'],
      ['佛山', '佛山', '广东省'],
      ['景德镇', '景德镇', '江西省'],
      ['黄山', '黄山', '安徽省'],
      ['张家界', '张家界', '湖南省'],
      ['大理', '大理', '云南省'],
      ['绵阳', '绵阳', '四川省'],
      ['曲阜', '曲阜', '山东省'],
      ['义乌', '义乌', '浙江省'],
      ['拉萨', '拉萨', '西藏'],
      ['乌鲁木齐', '乌鲁木齐', '新疆'],
      ['哈尔滨', '哈尔滨', '黑龙江'],
      ['三亚', '三亚', '海南省'],
      ['台北', '台北', '台湾'],
      ['香港', '香港', '香港'],
    ];
    for (const [query, expectedName, expectedRegionPart] of cases) {
      const results = searchLocalWeatherCities(query);
      expect(results.length, `query=${query}`).toBeGreaterThan(0);
      expect(results[0].name, `query=${query}`).toBe(expectedName);
      expect(results[0].region, `query=${query}`).toContain(expectedRegionPart);
    }
  });

  it('supports province search, overseas Chinese/English queries, and canonical default IDs', () => {
    const zhejiang = searchLocalWeatherCities('浙江', 12);
    expect(zhejiang.length).toBeGreaterThanOrEqual(6);
    expect(zhejiang.some((c) => c.name === '杭州')).toBe(true);
    expect(zhejiang.some((c) => c.name === '温州')).toBe(true);

    const intlCases: Array<[string, string]> = [
      ['东京', '东京'],
      ['伦敦', '伦敦'],
      ['纽约', '纽约'],
      ['首尔', '首尔'],
      ['胡志明', '胡志明市'],
      ['Tokyo', '东京'],
      ['London', '伦敦'],
      ['New York', '纽约'],
      ['San Francisco', '旧金山'],
      ['Singapore', '新加坡'],
    ];
    for (const [query, expectedName] of intlCases) {
      const results = searchLocalWeatherCities(query);
      expect(results.length, `query=${query}`).toBeGreaterThan(0);
      expect(results[0].name, `query=${query}`).toBe(expectedName);
    }

    const canonical: Array<[string, string]> = [
      ['北京', 'beijing'],
      ['上海', 'shanghai'],
      ['广州', 'guangzhou'],
      ['深圳', 'shenzhen'],
      ['杭州', 'hangzhou'],
      ['成都', 'chengdu'],
    ];
    for (const [q, id] of canonical) {
      expect(searchLocalWeatherCities(q)[0]?.id).toBe(id);
    }
  });

  it('deduplicates identical cities across local catalog and Open-Meteo geocoding', () => {
    const local = searchLocalWeatherCities('厦门');
    const remoteDup = [
      {
        id: 'city-1790645',
        name: '厦门市',
        region: '中国 · 福建省',
        latitude: 24.48,
        longitude: 118.09,
        timezone: 'Asia/Shanghai',
      },
      {
        id: 'city-999999',
        name: '同安',
        region: '中国 · 福建省',
        latitude: 24.73,
        longitude: 118.15,
        timezone: 'Asia/Shanghai',
      },
    ];
    const merged = mergeAndDedupeCities(local, remoteDup, 12);
    expect(merged.filter((c) => c.name.startsWith('厦门')).length).toBe(1);
    expect(merged.some((c) => c.id === 'city-999999')).toBe(true);
  });
});
