import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveProjectRoot } from './store.js';
import { expandHomePath } from './system.js';
import type {
  WebsiteBingSummary,
  WebsiteClarityDailyRecord,
  WebsiteClaritySummary,
  WebsiteClarityWindowData,
  WebsiteConfig,
  WebsiteGscSummary,
  WebsiteGscWindowData,
  WebsiteIntegrationsStatus,
  WebsitePathProbe,
  WebsiteSearchDailyPoint,
  WebsiteSnapshot,
  WebsiteSslInfo,
  WebsiteVercelFirewallData,
  WebsiteVercelHourlyPoint,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const CACHE_PATH = path.join(DATA_DIR, 'websites-cache.json');
const ENV_LOCAL_PATH = path.join(PROJECT_ROOT, '.env.local');
const CLARITY_DAILY_LIMIT = 10;

interface WebsitesDiskCache {
  snapshots: Record<string, WebsiteSnapshot>;
  clarityQuota: {
    date: string;
    used: number;
  };
}

let cacheWriteQueue: Promise<void> = Promise.resolve();

function todayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function readDiskCache(): Promise<WebsitesDiskCache> {
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<WebsitesDiskCache>;
    const today = todayDateKey();
    const quota =
      parsed.clarityQuota && parsed.clarityQuota.date === today
        ? { date: today, used: Number(parsed.clarityQuota.used) || 0 }
        : { date: today, used: 0 };
    return {
      snapshots: parsed.snapshots && typeof parsed.snapshots === 'object' ? parsed.snapshots : {},
      clarityQuota: quota,
    };
  } catch {
    return {
      snapshots: {},
      clarityQuota: { date: todayDateKey(), used: 0 },
    };
  }
}

async function mutateDiskCache<T>(
  updater: (cache: WebsitesDiskCache) => T | Promise<T>
): Promise<T> {
  let result!: T;
  cacheWriteQueue = cacheWriteQueue.then(async () => {
    const cache = await readDiskCache();
    result = await updater(cache);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(cache, null, 2), 'utf-8');
    await fs.rename(tmp, CACHE_PATH);
  });
  await cacheWriteQueue;
  return result;
}

export function parseEnvFile(content: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) map[key] = val;
  }
  return map;
}

async function readLocalEnv(): Promise<Record<string, string>> {
  try {
    const raw = await fs.readFile(ENV_LOCAL_PATH, 'utf-8');
    return parseEnvFile(raw);
  } catch {
    return {};
  }
}

async function getSecretEnv(key: string): Promise<string> {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess) return fromProcess;
  const localEnv = await readLocalEnv();
  return localEnv[key]?.trim() || '';
}

export async function getIntegrationsStatus(): Promise<WebsiteIntegrationsStatus> {
  const [cache, clarityToken, bingKey, gscPath] = await Promise.all([
    readDiskCache(),
    getSecretEnv('CLARITY_API_TOKEN'),
    getSecretEnv('BING_WEBMASTER_API_KEY'),
    getSecretEnv('GSC_CREDENTIALS_PATH'),
  ]);
  return {
    clarityConfigured: Boolean(clarityToken),
    clarityDailyUsed: cache.clarityQuota.used,
    clarityDailyLimit: CLARITY_DAILY_LIMIT,
    clarityQuotaDate: cache.clarityQuota.date,
    bingConfigured: Boolean(bingKey),
    gscConfigured: Boolean(gscPath),
    envFilePath: ENV_LOCAL_PATH,
  };
}

export async function getCachedWebsiteSnapshots(): Promise<{
  snapshots: Record<string, WebsiteSnapshot>;
  integrations: WebsiteIntegrationsStatus;
}> {
  const [cache, integrations] = await Promise.all([
    readDiskCache(),
    getIntegrationsStatus(),
  ]);
  return {
    snapshots: cache.snapshots,
    integrations,
  };
}

export function normalizeWebsiteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('网站地址必须以 http:// 或 https:// 开头');
  }
  return parsed.origin;
}

export function normalizeCheckPaths(paths: string[] | undefined): string[] {
  if (!Array.isArray(paths) || paths.length === 0) return ['/'];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of paths) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    const normalized = raw.startsWith('/') ? raw : `/${raw}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      cleaned.push(normalized);
    }
  }
  return cleaned.length > 0 ? cleaned.slice(0, 16) : ['/'];
}

async function probeSinglePath(baseUrl: string, pathSegment: string): Promise<WebsitePathProbe> {
  const fullUrl = new URL(pathSegment, baseUrl).toString();
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(fullUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'StillwaterDeckMonitor/1.0 (local-health-check)',
        Accept: 'text/html,application/xml,text/plain,*/*;q=0.8',
      },
    });
    const latencyMs = Date.now() - started;
    const cacheStatus =
      res.headers.get('x-vercel-cache') ||
      res.headers.get('cf-cache-status') ||
      res.headers.get('x-cache') ||
      undefined;
    // Drain body cleanly to release socket
    await res.body?.cancel().catch(() => undefined);
    return {
      path: pathSegment,
      url: fullUrl,
      ok: res.status >= 200 && res.status < 400,
      status: res.status,
      latencyMs,
      cacheStatus: cacheStatus || undefined,
    };
  } catch (err) {
    return {
      path: pathSegment,
      url: fullUrl,
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : '请求超时或网络不可达',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeSslCertificate(baseUrl: string): Promise<WebsiteSslInfo> {
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== 'https:') {
    return { valid: false, error: '非 HTTPS 站点' };
  }
  const host = parsed.hostname;
  const port = Number(parsed.port) || 443;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (info: WebsiteSslInfo) => {
      if (settled) return;
      settled = true;
      resolve(info);
    };

    const socket = tls.connect(
      {
        host,
        port,
        servername: host,
        rejectUnauthorized: false,
        timeout: 6000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (!cert || !cert.valid_to) {
            socket.end();
            finish({ valid: false, error: '未获取到 SSL 证书信息' });
            return;
          }
          const validToDate = new Date(cert.valid_to);
          const daysRemaining = Math.floor(
            (validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
          );
          const issuerObj = cert.issuer as Record<string, string> | undefined;
          const issuer = issuerObj?.O || issuerObj?.CN || '';
          socket.end();
          finish({
            valid: socket.authorized && daysRemaining > 0,
            validTo: validToDate.toISOString(),
            daysRemaining,
            issuer,
          });
        } catch (err) {
          socket.end();
          finish({
            valid: false,
            error: err instanceof Error ? err.message : '证书解析失败',
          });
        }
      }
    );

    socket.setTimeout(6000, () => {
      socket.destroy();
      finish({ valid: false, error: 'SSL 握手超时' });
    });

    socket.on('error', (err) => {
      finish({ valid: false, error: err.message });
    });
  });
}

function resolveVercelBinary(): string {
  const candidates = [
    path.join(os.homedir(), '.npm-global', 'bin', 'vercel'),
    '/opt/homebrew/bin/vercel',
    '/usr/local/bin/vercel',
    'vercel',
  ];
  for (const bin of candidates) {
    if (bin === 'vercel') return bin;
    if (fsSync.existsSync(bin)) return bin;
  }
  return 'vercel';
}

export function parseVercelFirewallJson(raw: unknown): WebsiteVercelFirewallData {
  const fetchedAt = new Date().toISOString();
  if (!raw || typeof raw !== 'object') {
    return {
      available: false,
      fetchedAt,
      allowTotal: 0,
      denyTotal: 0,
      attacksMitigated: 0,
      activeRules: [],
      topRules: [],
      hourlySeries: [],
      error: 'Vercel CLI 返回内容格式异常',
    };
  }

  const data = raw as {
    active?: {
      firewallEnabled?: boolean;
      rules?: Array<{
        id?: string;
        name?: string;
        active?: boolean;
        description?: string;
      }>;
    };
    attackMode?: { enabled?: boolean };
    period?: { start?: string; end?: string };
    stats?: { allow?: number; deny?: number; attacksMitigated?: number };
    series?: Array<{
      action?: string;
      timeseries?: Array<{ timestamp?: string; value?: number }>;
    }>;
    topRules?: Array<{ id?: string; name?: string; total?: number }>;
  };

  const allowMap = new Map<string, number>();
  const denyMap = new Map<string, number>();
  const timestamps: string[] = [];
  const seenTs = new Set<string>();

  for (const s of data.series ?? []) {
    const action = (s.action || '').toLowerCase();
    for (const pt of s.timeseries ?? []) {
      const ts = pt.timestamp || '';
      if (!ts) continue;
      if (!seenTs.has(ts)) {
        seenTs.add(ts);
        timestamps.push(ts);
      }
      if (action === 'allow') allowMap.set(ts, Number(pt.value) || 0);
      if (action === 'deny') denyMap.set(ts, Number(pt.value) || 0);
    }
  }

  timestamps.sort();

  const hourlySeries = timestamps.map((timestamp) => ({
    timestamp,
    allow: allowMap.get(timestamp) ?? 0,
    deny: denyMap.get(timestamp) ?? 0,
  }));

  const activeRules = (data.active?.rules ?? []).map((r) => ({
    id: r.id || '',
    name: r.name || r.id || '未命名规则',
    active: Boolean(r.active),
    description: r.description,
  }));

  const topRules = (data.topRules ?? []).map((r) => ({
    id: r.id || '',
    name: r.name || r.id || '未知规则',
    total: Number(r.total) || 0,
  }));

  return {
    available: true,
    fetchedAt,
    firewallEnabled: Boolean(data.active?.firewallEnabled),
    attackMode: Boolean(data.attackMode?.enabled),
    periodStart: data.period?.start,
    periodEnd: data.period?.end,
    allowTotal: Number(data.stats?.allow) || 0,
    denyTotal: Number(data.stats?.deny) || 0,
    attacksMitigated: Number(data.stats?.attacksMitigated) || 0,
    activeRules,
    topRules,
    hourlySeries,
  };
}

async function probeVercelFirewall(vercelCwd?: string): Promise<WebsiteVercelFirewallData | undefined> {
  const trimmedCwd = vercelCwd?.trim();
  if (!trimmedCwd) return undefined;

  const resolvedCwd = expandHomePath(trimmedCwd);
  if (!fsSync.existsSync(resolvedCwd)) {
    return {
      available: false,
      fetchedAt: new Date().toISOString(),
      allowTotal: 0,
      denyTotal: 0,
      attacksMitigated: 0,
      activeRules: [],
      topRules: [],
      hourlySeries: [],
      error: `未找到 Vercel 本地项目目录：${resolvedCwd}`,
    };
  }

  const vercelBin = resolveVercelBinary();
  try {
    const { stdout } = await execFileAsync(
      vercelBin,
      ['firewall', 'overview', '--json', '--cwd', resolvedCwd],
      {
        timeout: 15000,
        maxBuffer: 1024 * 1024 * 2,
        env: {
          ...process.env,
          PATH: `${path.join(os.homedir(), '.npm-global', 'bin')}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}`,
        },
      }
    );
    const jsonStart = stdout.indexOf('{');
    if (jsonStart < 0) {
      throw new Error('Vercel CLI 未输出 JSON 内容');
    }
    const parsed = JSON.parse(stdout.slice(jsonStart)) as unknown;
    return parseVercelFirewallJson(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Vercel CLI 调用失败';
    return {
      available: false,
      fetchedAt: new Date().toISOString(),
      allowTotal: 0,
      denyTotal: 0,
      attacksMitigated: 0,
      activeRules: [],
      topRules: [],
      hourlySeries: [],
      error: message.slice(0, 240),
    };
  }
}

function localDateKeyFromIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function mergeVercelHourlyArchive(
  prevArchive: WebsiteVercelHourlyPoint[] | undefined,
  incoming: WebsiteVercelHourlyPoint[]
): {
  archivedHourly: WebsiteVercelHourlyPoint[];
  archivedTotals: NonNullable<WebsiteVercelFirewallData['archivedTotals']>;
} {
  const byTs = new Map<string, WebsiteVercelHourlyPoint>();
  for (const pt of prevArchive ?? []) {
    if (pt.timestamp) byTs.set(pt.timestamp, pt);
  }
  for (const pt of incoming) {
    if (pt.timestamp) byTs.set(pt.timestamp, pt);
  }
  const sorted = Array.from(byTs.values())
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .slice(-2160); // Keep up to 90 days of hourly records

  const daySet = new Set<string>();
  let allow = 0;
  let deny = 0;
  for (const pt of sorted) {
    allow += pt.allow;
    deny += pt.deny;
    daySet.add(localDateKeyFromIso(pt.timestamp));
  }

  return {
    archivedHourly: sorted,
    archivedTotals: {
      allow,
      deny,
      hoursRecorded: sorted.length,
      daysRecorded: daySet.size,
      since: sorted[0] ? localDateKeyFromIso(sorted[0].timestamp) : undefined,
    },
  };
}

export function mergeClarityDailyArchive(
  prevArchive: WebsiteClarityDailyRecord[] | undefined,
  summary: WebsiteClarityWindowData,
  dateKey = todayDateKey()
): WebsiteClarityDailyRecord[] {
  const byDate = new Map<string, WebsiteClarityDailyRecord>();
  for (const rec of prevArchive ?? []) {
    if (rec.date) byDate.set(rec.date, rec);
  }
  if (summary.numOfDays === 1) {
    byDate.set(dateKey, {
      date: dateKey,
      fetchedAt: summary.fetchedAt,
      totalSessions: summary.totalSessions,
      distinctUsers: summary.distinctUsers,
      pagesPerSession: summary.pagesPerSession,
      deadClickSessions: summary.deadClickSessions,
      rageClickSessions: summary.rageClickSessions,
      quickbackSessions: summary.quickbackSessions,
    });
  }
  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-365);
}

export async function probeWebsite(site: WebsiteConfig): Promise<WebsiteSnapshot> {
  const baseUrl = normalizeWebsiteUrl(site.url);
  const checkPaths = normalizeCheckPaths(site.checkPaths);

  const [paths, ssl, vercelRaw, existingCache] = await Promise.all([
    Promise.all(checkPaths.map((p) => probeSinglePath(baseUrl, p))),
    probeSslCertificate(baseUrl),
    probeVercelFirewall(site.vercelCwd),
    readDiskCache(),
  ]);

  const healthyPaths = paths.filter((p) => p.ok).length;
  const okLatencies = paths.filter((p) => p.ok).map((p) => p.latencyMs);
  const avgLatencyMs =
    okLatencies.length > 0
      ? Math.round(okLatencies.reduce((acc, v) => acc + v, 0) / okLatencies.length)
      : 0;

  const existingSnapshot = existingCache.snapshots[site.id];
  const prevVercelArchive =
    existingSnapshot?.vercel?.archivedHourly ?? existingSnapshot?.vercel?.hourlySeries;

  let vercel = vercelRaw;
  if (vercel && vercel.available) {
    const merged = mergeVercelHourlyArchive(prevVercelArchive, vercel.hourlySeries);
    vercel = {
      ...vercel,
      archivedHourly: merged.archivedHourly,
      archivedTotals: merged.archivedTotals,
    };
  } else if (vercel && prevVercelArchive && prevVercelArchive.length > 0) {
    const merged = mergeVercelHourlyArchive(prevVercelArchive, []);
    vercel = {
      ...vercel,
      archivedHourly: merged.archivedHourly,
      archivedTotals: merged.archivedTotals,
    };
  }

  const snapshot: WebsiteSnapshot = {
    siteId: site.id,
    checkedAt: new Date().toISOString(),
    online: healthyPaths > 0 && (paths[0]?.ok ?? false),
    avgLatencyMs,
    healthyPaths,
    totalPaths: paths.length,
    ssl,
    paths,
    vercel,
    clarity: existingSnapshot?.clarity,
    bing: existingSnapshot?.bing,
    gsc: existingSnapshot?.gsc,
  };

  await mutateDiskCache((cache) => {
    cache.snapshots[site.id] = snapshot;
  });

  return snapshot;
}

export async function probeAllWebsites(
  sites: WebsiteConfig[]
): Promise<Record<string, WebsiteSnapshot>> {
  const entries = await Promise.all(
    sites.map(async (site) => [site.id, await probeWebsite(site)] as const)
  );
  return Object.fromEntries(entries);
}

interface ClarityMetricBlock {
  metricName?: string;
  information?: Array<Record<string, unknown>>;
}

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function extractFrictionSessions(row: Record<string, unknown>): number {
  if (row.sessionsWithMetricPercentage !== undefined) {
    const base = toNum(row.sessionsCount);
    const pct = toNum(row.sessionsWithMetricPercentage);
    if (base <= 0 || pct <= 0) return 0;
    return Math.max(1, Math.round((base * pct) / 100));
  }
  return toNum(row.subTotal);
}

export function parseClarityExportResponse(
  raw: unknown,
  numOfDays: number
): WebsiteClaritySummary {
  const fetchedAt = new Date().toISOString();
  const blocks: ClarityMetricBlock[] = Array.isArray(raw) ? (raw as ClarityMetricBlock[]) : [];

  let totalSessions = 0;
  let distinctUsers = 0;
  let weightedPages = 0;
  let scrollDepthWeighted = 0;
  let scrollDepthSessions = 0;
  let deadClickSessions = 0;
  let rageClickSessions = 0;
  let quickbackSessions = 0;

  const countryMap = new Map<string, number>();
  const deviceMap = new Map<string, number>();

  for (const block of blocks) {
    const name = (block.metricName || '').toLowerCase();
    const rows = Array.isArray(block.information) ? block.information : [];

    if (name === 'traffic') {
      for (const row of rows) {
        const sessions = toNum(row.totalSessionCount ?? row.sessionsCount);
        const users = toNum(row.distinctUserCount);
        const pages = toNum(row.pagesPerSessionPercentage ?? row.pagesPerSession);
        totalSessions += sessions;
        distinctUsers += users;
        weightedPages += pages * sessions;

        const country = typeof row.Country === 'string' ? row.Country.trim() : '';
        if (country) {
          countryMap.set(country, (countryMap.get(country) ?? 0) + sessions);
        }
        const device = typeof row.Device === 'string' ? row.Device.trim() : '';
        if (device) {
          deviceMap.set(device, (deviceMap.get(device) ?? 0) + sessions);
        }
      }
    } else if (name === 'deadclickcount') {
      for (const row of rows) {
        deadClickSessions += extractFrictionSessions(row);
      }
    } else if (name === 'rageclickcount') {
      for (const row of rows) {
        rageClickSessions += extractFrictionSessions(row);
      }
    } else if (name === 'quickbackclick') {
      for (const row of rows) {
        quickbackSessions += extractFrictionSessions(row);
      }
    } else if (name === 'scrolldepth') {
      for (const row of rows) {
        const depth = toNum(row.averageScrollDepth);
        const sessions = toNum(row.sessionsCount) || 1;
        if (depth > 0) {
          scrollDepthWeighted += depth * sessions;
          scrollDepthSessions += sessions;
        }
      }
    }
  }

  const topCountries = Array.from(countryMap.entries())
    .map(([name, sessions]) => ({ name, sessions }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 6);

  const topDevices = Array.from(deviceMap.entries())
    .map(([name, sessions]) => ({ name, sessions }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 4);

  return {
    fetchedAt,
    numOfDays,
    totalSessions,
    distinctUsers,
    pagesPerSession:
      totalSessions > 0 ? Math.round((weightedPages / totalSessions) * 100) / 100 : 0,
    scrollDepthPct:
      scrollDepthSessions > 0
        ? Math.round((scrollDepthWeighted / scrollDepthSessions) * 10) / 10
        : undefined,
    deadClickSessions,
    rageClickSessions,
    quickbackSessions,
    topCountries,
    topDevices,
  };
}

export async function syncWebsiteClarity(
  site: WebsiteConfig,
  numOfDays = 3
): Promise<{
  snapshot: WebsiteSnapshot;
  integrations: WebsiteIntegrationsStatus;
}> {
  const token = await getSecretEnv('CLARITY_API_TOKEN');
  if (!token) {
    throw new Error(
      `未配置 CLARITY_API_TOKEN。请在本机 ${ENV_LOCAL_PATH} 中添加 CLARITY_API_TOKEN=<你的免费导出 Token> 后再点同步。`
    );
  }

  const cache = await readDiskCache();
  if (cache.clarityQuota.used >= CLARITY_DAILY_LIMIT) {
    throw new Error(
      `今日 Microsoft Clarity 免费 API 额度已达上限（${cache.clarityQuota.used}/${CLARITY_DAILY_LIMIT}），为防止超额已拦截。请明天再同步或直接点击 Clarity 后台链接查看。`
    );
  }

  const clampedDays = Math.max(1, Math.min(3, Math.round(numOfDays)));
  const url = `https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=${clampedDays}&dimension1=Country&dimension2=Device`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let rawJson: unknown;
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Clarity API 返回 HTTP ${res.status}${errText ? `：${errText.slice(0, 140)}` : ''}`);
    }
    rawJson = await res.json();
  } finally {
    clearTimeout(timer);
  }

  const summary = parseClarityExportResponse(rawJson, clampedDays);
  const windowKey = String(clampedDays) as '1' | '2' | '3';

  const snapshot = await mutateDiskCache((draft) => {
    draft.clarityQuota.used += 1;
    const prev = draft.snapshots[site.id];
    const prevClarity = prev?.clarity;
    const prevByWindow: Partial<Record<'1' | '2' | '3', WebsiteClarityWindowData>> = {
      ...(prevClarity?.byWindow ?? {}),
    };
    if (prevClarity && !prevClarity.byWindow) {
      const legacyKey = String(
        Math.max(1, Math.min(3, Math.round(prevClarity.numOfDays || 3)))
      ) as '1' | '2' | '3';
      const { byWindow: _bw, dailyArchive: _da, ...legacyWindow } = prevClarity;
      prevByWindow[legacyKey] = legacyWindow;
    }
    const { byWindow: _nbw, dailyArchive: _nda, ...freshWindow } = summary;
    prevByWindow[windowKey] = freshWindow;

    const dailyArchive = mergeClarityDailyArchive(prevClarity?.dailyArchive, freshWindow);
    const mergedClarity: WebsiteClaritySummary = {
      ...freshWindow,
      byWindow: prevByWindow,
      dailyArchive,
    };

    const next: WebsiteSnapshot = prev
      ? { ...prev, clarity: mergedClarity }
      : {
          siteId: site.id,
          checkedAt: new Date().toISOString(),
          online: true,
          avgLatencyMs: 0,
          healthyPaths: 0,
          totalPaths: site.checkPaths.length,
          paths: [],
          clarity: mergedClarity,
        };
    draft.snapshots[site.id] = next;
    return next;
  });

  const integrations = await getIntegrationsStatus();
  return { snapshot, integrations };
}

function parseMsJsonDate(raw: unknown): number {
  if (typeof raw !== 'string') return 0;
  const match = raw.match(/\/Date\((-?\d+)/);
  if (match) return Number(match[1]) || 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function unwrapBingArray(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) return raw as Array<Record<string, unknown>>;
  if (raw && typeof raw === 'object' && Array.isArray((raw as { d?: unknown }).d)) {
    return (raw as { d: Array<Record<string, unknown>> }).d;
  }
  return [];
}

export function parseBingStatsResponse(input: {
  siteUrl: string;
  trafficRaw: unknown;
  queryRaw: unknown;
  crawlRaw: unknown;
}): WebsiteBingSummary {
  const fetchedAt = new Date().toISOString();
  const trafficRows = unwrapBingArray(input.trafficRaw)
    .map((r) => ({
      ts: parseMsJsonDate(r.Date),
      clicks: toNum(r.Clicks),
      impressions: toNum(r.Impressions),
    }))
    .filter((r) => r.ts > 0)
    .sort((a, b) => a.ts - b.ts);

  const dailySeries: WebsiteSearchDailyPoint[] = trafficRows.map((r) => ({
    date: localDateKeyFromIso(new Date(r.ts).toISOString()),
    clicks: r.clicks,
    impressions: r.impressions,
  }));

  const allTimeClicks = trafficRows.reduce((acc, r) => acc + r.clicks, 0);
  const allTimeImpressions = trafficRows.reduce((acc, r) => acc + r.impressions, 0);

  // Use up to latest 28 daily entries for concise recent window
  const recentTraffic = trafficRows.slice(-28);
  let totalClicks = recentTraffic.reduce((acc, r) => acc + r.clicks, 0);
  let totalImpressions = recentTraffic.reduce((acc, r) => acc + r.impressions, 0);

  const queryRows = unwrapBingArray(input.queryRaw);
  const queryAgg = new Map<
    string,
    { clicks: number; impressions: number; posWeighted: number; posWeight: number }
  >();
  for (const r of queryRows) {
    const q = typeof r.Query === 'string' ? r.Query.trim() : '';
    if (!q) continue;
    const clicks = toNum(r.Clicks);
    const impressions = toNum(r.Impressions);
    const pos = toNum(r.AvgImpressionPosition ?? r.AvgClickPosition);
    const weight = impressions > 0 ? impressions : Math.max(1, clicks);
    const prev = queryAgg.get(q) ?? { clicks: 0, impressions: 0, posWeighted: 0, posWeight: 0 };
    prev.clicks += clicks;
    prev.impressions += impressions;
    if (pos > 0) {
      prev.posWeighted += pos * weight;
      prev.posWeight += weight;
    }
    queryAgg.set(q, prev);
  }

  const topQueries = Array.from(queryAgg.entries())
    .map(([query, v]) => ({
      query,
      clicks: v.clicks,
      impressions: v.impressions,
      avgPosition:
        v.posWeight > 0 ? Math.round((v.posWeighted / v.posWeight) * 10) / 10 : undefined,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, 8);

  if (totalClicks === 0 && totalImpressions === 0 && topQueries.length > 0) {
    totalClicks = Array.from(queryAgg.values()).reduce((acc, v) => acc + v.clicks, 0);
    totalImpressions = Array.from(queryAgg.values()).reduce((acc, v) => acc + v.impressions, 0);
  }

  const crawlRows = unwrapBingArray(input.crawlRaw)
    .map((r) => ({
      ts: parseMsJsonDate(r.Date),
      inIndex: r.InIndex !== undefined ? toNum(r.InIndex) : undefined,
      crawlErrors: r.CrawlErrors !== undefined ? toNum(r.CrawlErrors) : undefined,
    }))
    .sort((a, b) => a.ts - b.ts);

  const latestCrawl = crawlRows[crawlRows.length - 1];

  return {
    fetchedAt,
    siteUrl: input.siteUrl,
    totalClicks,
    totalImpressions,
    allTimeClicks: allTimeClicks || totalClicks,
    allTimeImpressions: allTimeImpressions || totalImpressions,
    indexedPages: latestCrawl?.inIndex,
    crawlErrors: latestCrawl?.crawlErrors,
    topQueries,
    dailySeries,
  };
}

async function fetchBingEndpoint(endpoint: string, apiKey: string, siteUrl?: string): Promise<unknown> {
  const params = new URLSearchParams({ apikey: apiKey });
  if (siteUrl) params.set('siteUrl', siteUrl);
  const url = `https://ssl.bing.com/webmaster/api.svc/json/${endpoint}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Bing ${endpoint} 返回 HTTP ${res.status}${text ? `：${text.slice(0, 140)}` : ''}`);
    }
    return text ? JSON.parse(text) : {};
  } finally {
    clearTimeout(timer);
  }
}

export async function syncWebsiteBing(site: WebsiteConfig): Promise<{
  snapshot: WebsiteSnapshot;
  integrations: WebsiteIntegrationsStatus;
}> {
  const apiKey = await getSecretEnv('BING_WEBMASTER_API_KEY');
  if (!apiKey) {
    throw new Error(
      `未配置 BING_WEBMASTER_API_KEY。请在本机 ${ENV_LOCAL_PATH} 中添加 BING_WEBMASTER_API_KEY=<你的免费 API Key> 后再点同步。`
    );
  }

  const normalizedOrigin = normalizeWebsiteUrl(site.url);
  const targetHost = new URL(normalizedOrigin).hostname.replace(/^www\./, '').toLowerCase();
  let resolvedSiteUrl = `${normalizedOrigin}/`;

  // Discover exact verified siteUrl registered in Bing Webmaster
  try {
    const sitesRaw = await fetchBingEndpoint('GetUserSites', apiKey);
    const sitesList = unwrapBingArray(sitesRaw);
    for (const row of sitesList) {
      const candidate = typeof row.Url === 'string' ? row.Url.trim() : '';
      if (!candidate) continue;
      try {
        const candHost = new URL(candidate).hostname.replace(/^www\./, '').toLowerCase();
        if (candHost === targetHost) {
          resolvedSiteUrl = candidate;
          break;
        }
      } catch {
        // ignore invalid url
      }
    }
  } catch {
    // Fallback to normalizedOrigin/
  }

  const [trafficRes, queryRes, crawlRes] = await Promise.allSettled([
    fetchBingEndpoint('GetRankAndTrafficStats', apiKey, resolvedSiteUrl),
    fetchBingEndpoint('GetQueryStats', apiKey, resolvedSiteUrl),
    fetchBingEndpoint('GetCrawlStats', apiKey, resolvedSiteUrl),
  ]);

  if (
    trafficRes.status === 'rejected' &&
    queryRes.status === 'rejected' &&
    crawlRes.status === 'rejected'
  ) {
    const reason =
      trafficRes.reason instanceof Error
        ? trafficRes.reason.message
        : 'Bing Webmaster API 调用失败';
    throw new Error(reason);
  }

  const summary = parseBingStatsResponse({
    siteUrl: resolvedSiteUrl,
    trafficRaw: trafficRes.status === 'fulfilled' ? trafficRes.value : [],
    queryRaw: queryRes.status === 'fulfilled' ? queryRes.value : [],
    crawlRaw: crawlRes.status === 'fulfilled' ? crawlRes.value : [],
  });

  const snapshot = await mutateDiskCache((draft) => {
    const prev = draft.snapshots[site.id];
    const next: WebsiteSnapshot = prev
      ? { ...prev, bing: summary }
      : {
          siteId: site.id,
          checkedAt: new Date().toISOString(),
          online: true,
          avgLatencyMs: 0,
          healthyPaths: 0,
          totalPaths: site.checkPaths.length,
          paths: [],
          bing: summary,
        };
    draft.snapshots[site.id] = next;
    return next;
  });

  const integrations = await getIntegrationsStatus();
  return { snapshot, integrations };
}

export function resolveGscPropertyUrl(site: Pick<WebsiteConfig, 'url' | 'gscUrl'>): string {
  if (site.gscUrl) {
    try {
      const parsed = new URL(site.gscUrl);
      const resourceId = parsed.searchParams.get('resource_id')?.trim();
      if (resourceId) return resourceId;
    } catch {
      // fall through
    }
  }
  const normalized = normalizeWebsiteUrl(site.url);
  return `${normalized}/`;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(credentialsPath: string): Promise<string> {
  const expandedRaw = expandHomePath(credentialsPath);
  const expanded = path.isAbsolute(expandedRaw)
    ? expandedRaw
    : path.resolve(PROJECT_ROOT, expandedRaw);
  if (!fsSync.existsSync(expanded)) {
    throw new Error(`未找到 GSC 凭证文件：${expanded}`);
  }
  const rawText = await fs.readFile(expanded, 'utf-8');
  const creds = JSON.parse(rawText) as {
    type?: string;
    client_email?: string;
    private_key?: string;
    token_uri?: string;
    client_id?: string;
    client_secret?: string;
    refresh_token?: string;
  };

  const tokenUri = creds.token_uri || 'https://oauth2.googleapis.com/token';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    if (creds.client_email && creds.private_key) {
      const nowSec = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: creds.client_email,
          scope: 'https://www.googleapis.com/auth/webmasters.readonly',
          aud: tokenUri,
          iat: nowSec,
          exp: nowSec + 3600,
        })
      );
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(creds.private_key));
      const assertion = `${signingInput}.${signature}`;

      const body = new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      });

      const res = await fetch(tokenUri, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        error_description?: string;
        error?: string;
      };
      if (!res.ok || !data.access_token) {
        throw new Error(
          `Google Service Account 鉴权失败：${data.error_description || data.error || `HTTP ${res.status}`}`
        );
      }
      return data.access_token;
    }

    if (creds.client_id && creds.client_secret && creds.refresh_token) {
      const body = new URLSearchParams({
        client_id: creds.client_id,
        client_secret: creds.client_secret,
        refresh_token: creds.refresh_token,
        grant_type: 'refresh_token',
      });
      const res = await fetch(tokenUri, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        error_description?: string;
        error?: string;
      };
      if (!res.ok || !data.access_token) {
        throw new Error(
          `Google OAuth 刷新失败：${data.error_description || data.error || `HTTP ${res.status}`}`
        );
      }
      return data.access_token;
    }

    throw new Error('GSC 凭证 JSON 格式不支持（需要 Service Account 或 OAuth refresh_token JSON）');
  } finally {
    clearTimeout(timer);
  }
}

interface GscApiRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

export function parseGscAnalyticsResponse(input: {
  siteUrl: string;
  numOfDays: number;
  totalsRaw: unknown;
  queriesRaw: unknown;
  pagesRaw: unknown;
  datesRaw?: unknown;
}): WebsiteGscSummary {
  const fetchedAt = new Date().toISOString();
  const extractRows = (raw: unknown): GscApiRow[] => {
    if (raw && typeof raw === 'object' && Array.isArray((raw as { rows?: unknown }).rows)) {
      return (raw as { rows: GscApiRow[] }).rows;
    }
    return [];
  };

  const totalRow = extractRows(input.totalsRaw)[0];
  const queryRows = extractRows(input.queriesRaw);
  const pageRows = extractRows(input.pagesRaw);
  const dateRows = extractRows(input.datesRaw);

  const topQueries = queryRows
    .map((r) => ({
      query: r.keys?.[0] || '',
      clicks: Math.round(toNum(r.clicks)),
      impressions: Math.round(toNum(r.impressions)),
      ctrPct: Math.round(toNum(r.ctr) * 1000) / 10,
      position: Math.round(toNum(r.position) * 10) / 10,
    }))
    .filter((r) => Boolean(r.query))
    .slice(0, 8);

  const topPages = pageRows
    .map((r) => ({
      page: r.keys?.[0] || '',
      clicks: Math.round(toNum(r.clicks)),
      impressions: Math.round(toNum(r.impressions)),
    }))
    .filter((r) => Boolean(r.page))
    .slice(0, 8);

  const dailySeries: WebsiteSearchDailyPoint[] = dateRows
    .map((r) => ({
      date: r.keys?.[0] || '',
      clicks: Math.round(toNum(r.clicks)),
      impressions: Math.round(toNum(r.impressions)),
      ctrPct: Math.round(toNum(r.ctr) * 1000) / 10,
      position: Math.round(toNum(r.position) * 10) / 10,
    }))
    .filter((r) => Boolean(r.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const totalClicks = totalRow
    ? Math.round(toNum(totalRow.clicks))
    : topQueries.reduce((acc, r) => acc + r.clicks, 0);
  const totalImpressions = totalRow
    ? Math.round(toNum(totalRow.impressions))
    : topQueries.reduce((acc, r) => acc + r.impressions, 0);
  const avgCtrPct = totalRow
    ? Math.round(toNum(totalRow.ctr) * 1000) / 10
    : totalImpressions > 0
      ? Math.round((totalClicks / totalImpressions) * 1000) / 10
      : 0;
  const avgPosition = totalRow
    ? Math.round(toNum(totalRow.position) * 10) / 10
    : topQueries.length > 0
      ? Math.round(
          (topQueries.reduce((acc, r) => acc + r.position, 0) / topQueries.length) * 10
        ) / 10
      : 0;

  return {
    fetchedAt,
    siteUrl: input.siteUrl,
    numOfDays: input.numOfDays,
    totalClicks,
    totalImpressions,
    avgCtrPct,
    avgPosition,
    topQueries,
    topPages,
    dailySeries,
  };
}

function formatGscDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function queryGscApi(
  accessToken: string,
  siteUrl: string,
  body: Record<string, unknown>
): Promise<unknown> {
  const endpoint = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
    siteUrl
  )}/searchAnalytics/query`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 180);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // keep raw snippet
      }
      throw new Error(`Google Search Console API 返回 HTTP ${res.status}：${detail}`);
    }
    return text ? JSON.parse(text) : {};
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSingleGscWindow(
  accessToken: string,
  gscSiteUrl: string,
  numOfDays: number
): Promise<WebsiteGscWindowData> {
  const endDateObj = new Date();
  const startDateObj = new Date(endDateObj.getTime() - numOfDays * 86400_000);
  const startDate = formatGscDate(startDateObj);
  const endDate = formatGscDate(endDateObj);

  const [totalsRaw, queriesRaw, pagesRaw, datesRaw] = await Promise.all([
    queryGscApi(accessToken, gscSiteUrl, { startDate, endDate }),
    queryGscApi(accessToken, gscSiteUrl, {
      startDate,
      endDate,
      dimensions: ['query'],
      rowLimit: 8,
    }),
    queryGscApi(accessToken, gscSiteUrl, {
      startDate,
      endDate,
      dimensions: ['page'],
      rowLimit: 8,
    }),
    queryGscApi(accessToken, gscSiteUrl, {
      startDate,
      endDate,
      dimensions: ['date'],
      rowLimit: 500,
    }),
  ]);

  const parsed = parseGscAnalyticsResponse({
    siteUrl: gscSiteUrl,
    numOfDays,
    totalsRaw,
    queriesRaw,
    pagesRaw,
    datesRaw,
  });
  const { byWindow: _bw, ...windowData } = parsed;
  return windowData;
}

export async function syncWebsiteGsc(
  site: WebsiteConfig,
  numOfDays = 28
): Promise<{
  snapshot: WebsiteSnapshot;
  integrations: WebsiteIntegrationsStatus;
}> {
  const credPath = await getSecretEnv('GSC_CREDENTIALS_PATH');
  if (!credPath) {
    throw new Error(
      `未配置 GSC_CREDENTIALS_PATH。请在 Google Cloud 创建只读 Service Account JSON 并授权到 Search Console，然后在 ${ENV_LOCAL_PATH} 中添加 GSC_CREDENTIALS_PATH=<本地 JSON 路径>。`
    );
  }

  const clampedDays = Math.max(1, Math.min(480, Math.round(numOfDays)));
  const gscSiteUrl = resolveGscPropertyUrl(site);
  const accessToken = await getGoogleAccessToken(credPath);

  // GSC API is free with generous quota — fetch all 4 standard windows in parallel once so switching tabs is always instant
  const standardWindows = [7, 28, 90, 480] as const;
  const results = await Promise.all(
    standardWindows.map(async (days) => [String(days), await fetchSingleGscWindow(accessToken, gscSiteUrl, days)] as const)
  );
  const byWindow = Object.fromEntries(results) as Record<'7' | '28' | '90' | '480', WebsiteGscWindowData>;

  const activeKey = (
    clampedDays <= 7 ? '7' : clampedDays <= 28 ? '28' : clampedDays <= 90 ? '90' : '480'
  ) as '7' | '28' | '90' | '480';
  const primaryWindow = byWindow[activeKey];

  const mergedGsc: WebsiteGscSummary = {
    ...primaryWindow,
    byWindow,
  };

  const snapshot = await mutateDiskCache((draft) => {
    const prev = draft.snapshots[site.id];
    const next: WebsiteSnapshot = prev
      ? { ...prev, gsc: mergedGsc }
      : {
          siteId: site.id,
          checkedAt: new Date().toISOString(),
          online: true,
          avgLatencyMs: 0,
          healthyPaths: 0,
          totalPaths: site.checkPaths.length,
          paths: [],
          gsc: mergedGsc,
        };
    draft.snapshots[site.id] = next;
    return next;
  });

  const integrations = await getIntegrationsStatus();
  return { snapshot, integrations };
}

export async function removeWebsiteSnapshot(siteId: string): Promise<void> {
  await mutateDiskCache((cache) => {
    delete cache.snapshots[siteId];
  });
}
