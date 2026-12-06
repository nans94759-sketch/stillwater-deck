import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isStandaloneDesktopMode, resolveProjectRoot } from './store.js';
import { runSimpleLlmMarkdown, sanitizeForLlm } from './aiClient.js';
import { expandUserPath, scanAllAgentSources } from './agentAdapters.js';
import type {
  AgentSourceConfig,
  AiTokenUsage,
  DailyDigestConfig,
  DailyDigestFeedItem,
  DailyDigestFeedTestResult,
  LocalCliAgentInfo,
  TaskItem,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

const DATA_DIR = path.join(resolveProjectRoot(), 'data');
export const DAILY_DIGEST_CONFIG_PATH = path.join(DATA_DIR, 'daily-digest-config.json');
export const DEFAULT_GENERATED_DIGEST_DIR = path.join(DATA_DIR, 'daily-digest');

export interface ParsedFeedArticle {
  title: string;
  link: string;
  pubDate: string;
  summary: string;
}

export function getDefaultDailyDigestFeeds(): DailyDigestFeedItem[] {
  return [
    {
      id: 'hn-frontpage',
      name: 'Hacker News 热门技术',
      url: 'https://hnrss.org/frontpage',
      type: 'rss',
      category: '技术前沿',
      enabled: true,
    },
    {
      id: 'openai-news',
      name: 'OpenAI News',
      url: 'https://openai.com/news/rss.xml',
      type: 'rss',
      category: 'AI 动态',
      enabled: true,
    },
    {
      id: 'github-engineering',
      name: 'GitHub Engineering Blog',
      url: 'https://github.blog/engineering/feed/',
      type: 'rss',
      category: '工程实践',
      enabled: true,
    },
    {
      id: 'ruanyifeng-weekly',
      name: '阮一峰的网络日志',
      url: 'https://www.ruanyifeng.com/blog/atom.xml',
      type: 'rss',
      category: '中文精选',
      enabled: true,
    },
  ];
}

export function getDefaultDailyDigestConfig(): DailyDigestConfig {
  const standalone = isStandaloneDesktopMode();
  return {
    mode: standalone ? 'builtin' : 'hybrid',
    externalDir: standalone
      ? ''
      : path.join(os.homedir(), '.gemini', 'antigravity', 'scratch', 'daily-digest'),
    outputDir: DEFAULT_GENERATED_DIGEST_DIR,
    generatorEngine: 'llm_api',
    cliAgentPreset: 'claude',
    cliAgentCommand: '',
    feeds: getDefaultDailyDigestFeeds(),
    includeWorkspaceContext: true,
    topicsPrompt:
      '你是用户的私人技术与行业晨报主编。严格基于今日抓取的真实资讯条目与用户近 24 小时工作区脉络，输出客观、高信噪比、可执行的每日晨报。',
    schedule: {
      enabled: false,
      hour: 8,
      minute: 30,
      timezone: 'Asia/Shanghai',
    },
  };
}

function normalizeDigestConfig(raw?: Partial<DailyDigestConfig> | null): DailyDigestConfig {
  const def = getDefaultDailyDigestConfig();
  if (!raw || typeof raw !== 'object') return def;

  const mode =
    raw.mode === 'builtin' || raw.mode === 'external_dir' || raw.mode === 'hybrid'
      ? raw.mode
      : def.mode;
  const generatorEngine =
    raw.generatorEngine === 'llm_api' || raw.generatorEngine === 'local_cli_agent'
      ? raw.generatorEngine
      : def.generatorEngine;
  const cliAgentPreset =
    raw.cliAgentPreset === 'claude' ||
    raw.cliAgentPreset === 'codex' ||
    raw.cliAgentPreset === 'openclaw' ||
    raw.cliAgentPreset === 'custom'
      ? raw.cliAgentPreset
      : def.cliAgentPreset;

  const rawSched = raw.schedule;
  const hour = Number(rawSched?.hour);
  const minute = Number(rawSched?.minute);
  const tz =
    typeof rawSched?.timezone === 'string' && rawSched.timezone.trim()
      ? rawSched.timezone.trim()
      : def.schedule.timezone;

  const feeds: DailyDigestFeedItem[] = Array.isArray(raw.feeds)
    ? raw.feeds
        .map((f, idx): DailyDigestFeedItem | null => {
          if (!f || typeof f !== 'object') return null;
          const url = String(f.url || '').trim();
          const name = String(f.name || '').trim();
          if (!url && !name) return null;
          return {
            id: String(f.id || `feed-${idx + 1}`).trim() || `feed-${idx + 1}`,
            name: name || url,
            url,
            type: f.type === 'webpage' ? 'webpage' : 'rss',
            category: String(f.category || '订阅源').trim() || '订阅源',
            enabled: f.enabled !== false,
          };
        })
        .filter((x): x is DailyDigestFeedItem => x !== null)
    : def.feeds;

  return {
    mode,
    externalDir: typeof raw.externalDir === 'string' ? raw.externalDir.trim() : def.externalDir,
    outputDir:
      typeof raw.outputDir === 'string' && raw.outputDir.trim()
        ? raw.outputDir.trim()
        : def.outputDir,
    generatorEngine,
    cliAgentPreset,
    cliAgentCommand:
      typeof raw.cliAgentCommand === 'string' ? raw.cliAgentCommand.trim() : '',
    feeds,
    includeWorkspaceContext:
      typeof raw.includeWorkspaceContext === 'boolean'
        ? raw.includeWorkspaceContext
        : def.includeWorkspaceContext,
    topicsPrompt:
      typeof raw.topicsPrompt === 'string' && raw.topicsPrompt.trim()
        ? raw.topicsPrompt.trim()
        : def.topicsPrompt,
    schedule: {
      enabled: typeof rawSched?.enabled === 'boolean' ? rawSched.enabled : false,
      hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : def.schedule.hour,
      minute: Number.isInteger(minute) && minute >= 0 && minute <= 59 ? minute : def.schedule.minute,
      timezone: tz,
    },
    lastGeneratedAt: typeof raw.lastGeneratedAt === 'string' ? raw.lastGeneratedAt : undefined,
    lastAttemptedDate:
      typeof raw.lastAttemptedDate === 'string' ? raw.lastAttemptedDate : undefined,
    lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
  };
}

export async function readDailyDigestConfig(
  configPath = DAILY_DIGEST_CONFIG_PATH
): Promise<DailyDigestConfig> {
  try {
    const raw = await fs.readFile(configPath, 'utf-8');
    return normalizeDigestConfig(JSON.parse(raw) as Partial<DailyDigestConfig>);
  } catch {
    return getDefaultDailyDigestConfig();
  }
}

export async function saveDailyDigestConfig(
  patch: Partial<DailyDigestConfig>,
  configPath = DAILY_DIGEST_CONFIG_PATH
): Promise<DailyDigestConfig> {
  const current = await readDailyDigestConfig(configPath);
  const next = normalizeDigestConfig({
    ...current,
    ...patch,
    schedule: patch.schedule ? { ...current.schedule, ...patch.schedule } : current.schedule,
  });
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  const tmp = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf-8');
  await fs.rename(tmp, configPath);
  return next;
}

// ---------------- SSRF Protection ----------------

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;

  // Handle IPv4-mapped IPv6 like ::ffff:127.0.0.1
  const v4MappedMatch = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4MappedMatch) {
    return isPrivateOrReservedIp(v4MappedMatch[1]);
  }

  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function assertSafePublicHttpUrl(
  rawUrl: string,
  lookupFn: (hostname: string) => Promise<Array<{ address: string }>> = (h) =>
    dns.lookup(h, { all: true })
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('无效的订阅源 URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`出于安全策略，仅支持 HTTP/HTTPS 协议（拒绝 ${parsed.protocol}）`);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`安全拦截：禁止访问本地或内网域名 (${hostname})`);
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`安全拦截：禁止访问私网/回环 IP (${hostname})`);
    }
    return parsed;
  }

  const addrs = await lookupFn(hostname).catch(() => []);
  if (addrs.length === 0) {
    throw new Error(`无法解析域名：${hostname}`);
  }
  for (const item of addrs) {
    if (isPrivateOrReservedIp(item.address)) {
      throw new Error(`安全拦截：域名 ${hostname} 解析到受保护内网地址 (${item.address})`);
    }
  }
  return parsed;
}

// ---------------- Feed / HTML Parsers ----------------

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripHtmlTags(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagContent(block: string, tags: string[]): string {
  for (const tag of tags) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = block.match(re);
    if (m?.[1]) return stripHtmlTags(m[1]);
  }
  return '';
}

function extractAtomLink(block: string): string {
  const alt = block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*>/i);
  if (alt?.[1]) return decodeXmlEntities(alt[1].trim());
  const href = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (href?.[1]) return decodeXmlEntities(href[1].trim());
  return extractTagContent(block, ['link', 'guid', 'id']);
}

export function parseFeedOrHtmlItems(
  rawBody: string,
  sourceType: 'rss' | 'webpage',
  fallbackUrl: string
): ParsedFeedArticle[] {
  const body = (rawBody || '').trim();
  if (!body) return [];

  const isXmlFeed =
    sourceType === 'rss' ||
    /<rss\b|<feed\b|<rdf:RDF\b/i.test(body.slice(0, 1200));

  if (isXmlFeed) {
    const itemMatches = body.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];
    const articles: ParsedFeedArticle[] = [];
    for (const block of itemMatches.slice(0, 18)) {
      const title = extractTagContent(block, ['title']);
      const link = extractAtomLink(block) || fallbackUrl;
      const pubDate = extractTagContent(block, [
        'pubDate',
        'published',
        'updated',
        'dc:date',
      ]);
      const summary = extractTagContent(block, [
        'description',
        'summary',
        'content:encoded',
        'content',
      ]).slice(0, 320);
      if (title || summary) {
        articles.push({
          title: title || summary.slice(0, 60),
          link,
          pubDate,
          summary,
        });
      }
    }
    if (articles.length > 0) return articles;
  }

  // Fallback webpage HTML extraction
  const pageTitle = extractTagContent(body, ['title', 'h1']) || fallbackUrl;
  const metaDescMatch =
    body.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i) ||
    body.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i);
  const metaDesc = metaDescMatch?.[1] ? stripHtmlTags(metaDescMatch[1]) : '';
  const bodyText = stripHtmlTags(body).slice(0, 600);

  return [
    {
      title: pageTitle,
      link: fallbackUrl,
      pubDate: '',
      summary: metaDesc || bodyText,
    },
  ];
}

export async function fetchFeedArticles(
  feed: Pick<DailyDigestFeedItem, 'url' | 'type'>,
  options?: {
    timeoutMs?: number;
    lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
    fetchImpl?: typeof fetch;
  }
): Promise<ParsedFeedArticle[]> {
  const doFetch = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 12_000);
  try {
    let currentUrl = (await assertSafePublicHttpUrl(feed.url, options?.lookupFn)).toString();
    let res: Response | null = null;
    for (let hop = 0; hop <= 4; hop++) {
      res = await doFetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'StillwaterDeck/1.0 (+https://github.com)',
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/html, */*',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`HTTP ${res.status} 重定向缺少 Location`);
        }
        if (hop === 4) {
          throw new Error('订阅源重定向次数过多（超过 4 次）');
        }
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafePublicHttpUrl(resolved, options?.lookupFn)).toString();
        continue;
      }
      break;
    }

    if (!res || !res.ok) {
      throw new Error(`HTTP ${res?.status ?? 'unknown'}`);
    }
    const text = await res.text();
    return parseFeedOrHtmlItems(text, feed.type, currentUrl);
  } finally {
    clearTimeout(timer);
  }
}

export async function testDigestFeed(
  url: string,
  type: 'rss' | 'webpage' = 'rss',
  options?: {
    lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
    fetchImpl?: typeof fetch;
  }
): Promise<DailyDigestFeedTestResult> {
  try {
    const articles = await fetchFeedArticles({ url, type }, options);
    return {
      ok: articles.length > 0,
      count: articles.length,
      samples: articles.slice(0, 4).map((a) => ({
        title: a.title,
        url: a.link,
        publishedAt: a.pubDate || undefined,
      })),
      ...(articles.length === 0 ? { error: '未解析到有效新闻/文章条目，请检查链接或切换解析模式' } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      samples: [],
      error: err instanceof Error ? err.message : '抓取失败',
    };
  }
}

// ---------------- Local CLI Agent Detection & Runner ----------------

const EXTRA_BIN_DIRS = [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
  path.join(os.homedir(), '.local', 'bin'),
  path.join(os.homedir(), '.npm-global', 'bin'),
];

export function resolveBinaryOnPath(binName: string): string | null {
  if (!binName || /[;&|`$<>\\]/.test(binName)) return null;
  if (path.isAbsolute(binName)) {
    return fsSync.existsSync(binName) ? binName : null;
  }
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const candidates = [...new Set([...pathDirs, ...EXTRA_BIN_DIRS])];
  for (const dir of candidates) {
    const full = path.join(dir, binName);
    try {
      fsSync.accessSync(full, fsSync.constants.X_OK);
      return full;
    } catch {
      // continue
    }
  }
  return null;
}

export function detectLocalCliAgents(): LocalCliAgentInfo[] {
  const defs: Array<{ id: LocalCliAgentInfo['id']; label: string; bin: string; cmdLabel: string }> = [
    { id: 'claude', label: 'Claude Code', bin: 'claude', cmdLabel: 'claude -p' },
    { id: 'codex', label: 'Codex CLI', bin: 'codex', cmdLabel: 'codex exec' },
    { id: 'openclaw', label: 'OpenClaw CLI', bin: 'openclaw', cmdLabel: 'openclaw agent' },
  ];
  return defs.map((d) => {
    const found = resolveBinaryOnPath(d.bin);
    return {
      id: d.id,
      label: d.label,
      command: d.cmdLabel,
      installed: Boolean(found),
      ...(found ? { resolvedPath: found } : {}),
    };
  });
}

async function runLocalCliAgentMarkdown(
  commandKind: DailyDigestConfig['cliAgentPreset'],
  customCmd: string | undefined,
  prompt: string
): Promise<string> {
  if (commandKind === 'custom') {
    const tokens = (customCmd || '').trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      throw new Error('选择自定义本地 Agent 时请填写可执行命令');
    }
    const [binRaw, ...rest] = tokens;
    if (/[;&|`$<>]/.test(binRaw) || rest.some((t) => /[;&|`$<>]/.test(t))) {
      throw new Error('自定义命令包含不允许的 Shell 特殊字符');
    }
    const resolvedBin = resolveBinaryOnPath(binRaw);
    if (!resolvedBin) {
      throw new Error(`未找到可执行命令：${binRaw}`);
    }
    let hasPlaceholder = false;
    const args = rest.map((arg) => {
      if (arg.includes('{prompt}')) {
        hasPlaceholder = true;
        return arg.replace('{prompt}', prompt);
      }
      return arg;
    });
    if (!hasPlaceholder) args.push(prompt);

    const { stdout } = await execFileAsync(resolvedBin, args, {
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout.trim();
  }

  const binMap: Record<'claude' | 'codex' | 'openclaw', { bin: string; args: string[] }> = {
    claude: { bin: 'claude', args: ['-p', prompt] },
    codex: { bin: 'codex', args: ['exec', prompt] },
    openclaw: { bin: 'openclaw', args: ['agent', '--message', prompt] },
  };
  const spec = binMap[commandKind];
  const resolved = resolveBinaryOnPath(spec.bin);
  if (!resolved) {
    throw new Error(`本机未检测到 ${spec.bin} CLI，请先安装或在设置中切换为「大模型 API 直连」`);
  }
  const { stdout } = await execFileAsync(resolved, spec.args, {
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trim();
}

// ---------------- Digest Generation ----------------

function getTodayDateString(timeZone = 'Asia/Shanghai', now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export async function generateDailyDigestIssue(options?: {
  targetDate?: string;
  configPath?: string;
  tasks?: TaskItem[];
  agentSources?: AgentSourceConfig[];
  lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>;
  fetchImpl?: typeof fetch;
}): Promise<{
  date: string;
  filePath: string;
  engine: DailyDigestConfig['generatorEngine'];
  feedStats: { total: number; succeeded: number; articles: number };
  usage?: AiTokenUsage;
}> {
  const config = await readDailyDigestConfig(options?.configPath);
  if (config.mode === 'external_dir') {
    throw new Error('当前日报模式为「仅挂载外部目录」，请在设置中切换为「内置生成」或「混合模式」后再执行生成');
  }

  const targetDate = options?.targetDate || getTodayDateString(config.schedule.timezone);
  const enabledFeeds = config.feeds.filter((f) => f.enabled && f.url.trim());

  const feedResults = await Promise.all(
    enabledFeeds.map(async (feed) => {
      try {
        const items = await fetchFeedArticles(feed, {
          lookupFn: options?.lookupFn,
          fetchImpl: options?.fetchImpl,
        });
        return { feed, items, error: null as string | null };
      } catch (err) {
        return {
          feed,
          items: [] as ParsedFeedArticle[],
          error: err instanceof Error ? err.message : '抓取失败',
        };
      }
    })
  );

  const succeededFeeds = feedResults.filter((r) => r.items.length > 0).length;
  const totalArticles = feedResults.reduce((acc, r) => acc + r.items.length, 0);

  // Gather 24h workspace context if enabled
  let workspaceContextMd = '';
  if (config.includeWorkspaceContext) {
    const cutoffMs = Date.now() - 24 * 3600 * 1000;
    const openTasks = (options?.tasks || [])
      .filter((t) => t.status === 'in_progress' || t.status === 'todo')
      .slice(0, 10);
    const agentScan = await scanAllAgentSources(options?.agentSources).catch(() => ({
      entries: [],
      sourcesAvailable: {},
      sources: [],
    }));
    const recentConvs = agentScan.entries
      .filter((e) => e.updatedAtMs >= cutoffMs)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, 12);

    const ctxLines: string[] = [];
    if (openTasks.length > 0) {
      ctxLines.push('### 进行中与待办任务');
      for (const t of openTasks) {
        ctxLines.push(`- [${t.priority}/${t.status}] ${t.title}`);
      }
    }
    if (recentConvs.length > 0) {
      ctxLines.push('### 过去 24 小时 AI Agent 协作轨迹');
      for (const c of recentConvs) {
        ctxLines.push(`- [${c.sourceLabel || c.source}] ${path.basename(c.projectPath)}: ${c.title.slice(0, 120)}`);
      }
    }
    workspaceContextMd = ctxLines.join('\n');
  }

  if (totalArticles === 0 && !workspaceContextMd.trim()) {
    throw new Error('未能从订阅源抓取到新条目，且过去 24 小时工作区无活跃上下文。请先检查网络或添加可用订阅源。');
  }

  const evidenceLines: string[] = [
    `# 晨报素材包（${targetDate}）`,
    `订阅源成功：${succeededFeeds}/${enabledFeeds.length}，共提取 ${totalArticles} 条一手条目。`,
    '',
  ];
  for (const r of feedResults) {
    if (r.items.length === 0) continue;
    evidenceLines.push(`## 来源：${r.feed.name} [${r.feed.category}]`);
    for (const item of r.items.slice(0, 10)) {
      evidenceLines.push(
        `- **${item.title}**${item.pubDate ? ` (${item.pubDate})` : ''}\n  链接：${item.link}${item.summary ? `\n  摘要：${item.summary}` : ''}`
      );
    }
    evidenceLines.push('');
  }
  if (workspaceContextMd) {
    evidenceLines.push('## 用户个人工作区上下文');
    evidenceLines.push(workspaceContextMd);
  }

  const sanitized = sanitizeForLlm(evidenceLines.join('\n')).slice(0, 28_000);
  const systemPrompt = `${config.topicsPrompt}

【严格输出格式规范】
请直接输出合法 Markdown 文档（禁止外层 \`\`\`markdown 包裹），必须包含以下结构以便工作台解析：
# ${targetDate} · 止水台每日晨报
**参谋定位**：用一句话说明本期重点领域与选材视角
**核心目标**：用一句话概括今天最核心的信息主线与工作关联

## 🔍 今日核心信号与资讯解读
按主题分小点梳理今天最重要的 4-8 条信号（必须保留原文来源标题或链接，绝不编造输入中没有的数据）。

## 🧠 与当前工作的关联启发
结合用户的待办/近期开发轨迹（如有），指出哪些趋势或工具可直接用于当前工作。

## 📌 今日建议行动点（Actionable Follow-ups）
严格按以下格式输出 2-4 条可执行动作：
1. **【标签】行动标题**：具体怎么落地（不超过 50 字）
2. **【标签】行动标题**：具体怎么落地`;

  const userPrompt = `请根据以下真实素材生成 ${targetDate} 的每日晨报：\n\n${sanitized}`;

  let markdown = '';
  let usage: AiTokenUsage | undefined;

  if (config.generatorEngine === 'local_cli_agent') {
    markdown = await runLocalCliAgentMarkdown(
      config.cliAgentPreset,
      config.cliAgentCommand,
      `${systemPrompt}\n\n---\n\n${userPrompt}`
    );
  } else {
    const res = await runSimpleLlmMarkdown({
      systemPrompt,
      userPrompt,
      maxTokens: 2800,
      temperature: 0.3,
    });
    markdown = res.content;
    usage = res.usage;
  }

  const cleaned = markdown
    .replace(/^```(?:markdown|md)?\s*\n/i, '')
    .replace(/\n```\s*$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('生成引擎返回晨报内容为空');
  }

  const outDir = expandUserPath(config.outputDir || DEFAULT_GENERATED_DIGEST_DIR);
  await fs.mkdir(outDir, { recursive: true });
  const filePath = path.join(outDir, `${targetDate}-daily-digest.md`);
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${cleaned}\n`, 'utf-8');
  await fs.rename(tmp, filePath);

  await saveDailyDigestConfig(
    {
      lastGeneratedAt: new Date().toISOString(),
      lastAttemptedDate: targetDate,
      lastError: '',
    },
    options?.configPath
  );

  return {
    date: targetDate,
    filePath,
    engine: config.generatorEngine,
    feedStats: {
      total: enabledFeeds.length,
      succeeded: succeededFeeds,
      articles: totalArticles,
    },
    usage,
  };
}

// ---------------- Opt-in Daily Digest Scheduler (Off by default) ----------------

let digestTimer: NodeJS.Timeout | null = null;
let digestTickRunning = false;

export async function tickDailyDigestScheduler(
  loadContext?: () => Promise<{ tasks?: TaskItem[]; agentSources?: AgentSourceConfig[] }>
): Promise<boolean> {
  if (digestTickRunning) return false;
  digestTickRunning = true;
  try {
    const config = await readDailyDigestConfig();
    if (!config.schedule.enabled || config.mode === 'external_dir') return false;

    const tz = config.schedule.timezone || 'Asia/Shanghai';
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const today = `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

    if (config.lastAttemptedDate === today) return false;
    if (hour * 60 + minute < config.schedule.hour * 60 + config.schedule.minute) return false;

    await saveDailyDigestConfig({ lastAttemptedDate: today });
    const ctx: { tasks?: TaskItem[]; agentSources?: AgentSourceConfig[] } = loadContext
      ? await loadContext().catch(() => ({}))
      : {};
    await generateDailyDigestIssue({
      targetDate: today,
      tasks: ctx.tasks,
      agentSources: ctx.agentSources,
    });
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '定时晨报生成失败';
    await saveDailyDigestConfig({ lastError: msg }).catch(() => undefined);
    return false;
  } finally {
    digestTickRunning = false;
  }
}

export function startDailyDigestScheduler(
  loadContext?: () => Promise<{ tasks?: TaskItem[]; agentSources?: AgentSourceConfig[] }>
): void {
  if (digestTimer) return;
  digestTimer = setInterval(() => {
    void tickDailyDigestScheduler(loadContext).catch(() => undefined);
  }, 60_000);
  if (typeof digestTimer.unref === 'function') {
    digestTimer.unref();
  }
}

export function stopDailyDigestScheduler(): void {
  if (digestTimer) {
    clearInterval(digestTimer);
    digestTimer = null;
  }
}
