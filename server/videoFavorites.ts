import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  DouyinCliAuthStatus,
  DouyinQrBeginResult,
  VideoFavoriteItem,
  VideoFavoritesSnapshot,
  VideoFavoritesSyncState,
} from '../shared/types.js';
import { detectSuspectedSecret } from '../shared/secretGuard.js';
import { readStore, resolveProjectRoot } from './store.js';

const execFileAsync = promisify(execFile);

export const DEFAULT_VIDEO_FAVORITE_CATEGORIES = [
  'AI 与工具',
  '开发与技术',
  '设计与产品',
  '商业与出海',
  '职场与成长',
  '生活与消费',
  '其他',
];

interface PersistedVideoFavoritesFile {
  items: VideoFavoriteItem[];
  douyinSync: {
    hasMoreHistory: boolean;
    oldestCursor: string | null;
    lastSyncedAt: string | null;
    lastFilteredCount: number;
  };
}

function getStoragePath(): string {
  return path.join(resolveProjectRoot(), 'data', 'video-favorites.json');
}

function createEmptyFileState(): PersistedVideoFavoritesFile {
  return {
    items: [],
    douyinSync: {
      hasMoreHistory: true,
      oldestCursor: null,
      lastSyncedAt: null,
      lastFilteredCount: 0,
    },
  };
}

let writeQueue: Promise<void> = Promise.resolve();

export async function readVideoFavoritesFile(): Promise<PersistedVideoFavoritesFile> {
  const filePath = getStoragePath();
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedVideoFavoritesFile>;
    return {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      douyinSync: {
        hasMoreHistory:
          typeof parsed.douyinSync?.hasMoreHistory === 'boolean'
            ? parsed.douyinSync.hasMoreHistory
            : true,
        oldestCursor:
          typeof parsed.douyinSync?.oldestCursor === 'string' && parsed.douyinSync.oldestCursor
            ? parsed.douyinSync.oldestCursor
            : null,
        lastSyncedAt:
          typeof parsed.douyinSync?.lastSyncedAt === 'string'
            ? parsed.douyinSync.lastSyncedAt
            : null,
        lastFilteredCount:
          typeof parsed.douyinSync?.lastFilteredCount === 'number'
            ? parsed.douyinSync.lastFilteredCount
            : 0,
      },
    };
  } catch {
    return createEmptyFileState();
  }
}

export async function mutateVideoFavoritesFile<T>(
  mutator: (state: PersistedVideoFavoritesFile) => T | Promise<T>
): Promise<T> {
  let result!: T;
  const task = writeQueue.then(async () => {
    const filePath = getStoragePath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const current = await readVideoFavoritesFile();
    result = await mutator(current);
    const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmpPath, JSON.stringify(current, null, 2), 'utf8');
    await fs.rename(tmpPath, filePath);
  });
  writeQueue = task.catch(() => undefined);
  await task;
  return result;
}

/**
 * Quote unquoted >= 16 digit JSON integers so 64-bit Douyin IDs / microsecond
 * cursors do not lose precision in JavaScript's IEEE-754 numbers.
 */
export function quoteUnsafeJsonInts(raw: string): string {
  let out = '';
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const ch = raw[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (raw[j] === '\\') {
          j += 2;
          continue;
        }
        if (raw[j] === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      out += raw.slice(i, j);
      i = j;
      continue;
    }

    if (
      (ch === '-' || (ch >= '0' && ch <= '9')) &&
      (i === 0 || !/[A-Za-z0-9_.eE+-]/.test(raw[i - 1]))
    ) {
      let j = ch === '-' ? i + 1 : i;
      const digitStart = j;
      while (j < n && raw[j] >= '0' && raw[j] <= '9') {
        j += 1;
      }
      const digitCount = j - digitStart;
      const nextCh = j < n ? raw[j] : '';
      const isPureInt = nextCh !== '.' && nextCh !== 'e' && nextCh !== 'E';
      if (digitCount >= 16 && isPureInt) {
        out += `"${raw.slice(i, j)}"`;
        i = j;
        continue;
      }
      out += raw.slice(i, j);
      i = j;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function parseSafeJsonObject(stdout: string): Record<string, unknown> {
  const lines = stdout.split('\n').map((l) => l.trim()).filter(Boolean);
  // Look from the end first because `auth login --begin` prints ASCII QR before JSON
  for (let idx = lines.length - 1; idx >= 0; idx -= 1) {
    const line = lines[idx];
    if (line.startsWith('{') && line.endsWith('}')) {
      return JSON.parse(quoteUnsafeJsonInts(line)) as Record<string, unknown>;
    }
  }
  const firstBrace = stdout.indexOf('{');
  const lastBrace = stdout.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(quoteUnsafeJsonInts(stdout.slice(firstBrace, lastBrace + 1))) as Record<
      string,
      unknown
    >;
  }
  throw new Error('未能解析 douyin-open-cli 返回的 JSON 结果');
}

function extractHashtags(text: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  const re = /#([^\s#@\n\r.,!?;:()\[\]{}"'<>]{1,28})/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const tag = match[1].trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= 8) break;
  }
  return tags;
}

function deriveShortTitle(itemTitle: string, caption: string, desc: string, authorName: string): string {
  const candidate = (itemTitle || caption || desc || '').replace(/\s+/g, ' ').trim();
  if (!candidate) {
    return authorName ? `${authorName} 的收藏作品` : '未命名收藏视频';
  }
  // Strip trailing hashtags if the body before tags is descriptive enough
  const withoutTags = candidate.replace(/(?:\s*#[^\s#]+)+$/g, '').trim();
  const base = withoutTags.length >= 6 ? withoutTags : candidate;
  return base.length > 72 ? `${base.slice(0, 72)}...` : base;
}

function formatUnixSecDate(sec: unknown): string {
  const num = Number(sec);
  if (!Number.isFinite(num) || num <= 0) return '';
  try {
    return new Date(num * 1000).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export interface ParsedDouyinFavoritesPage {
  ok: boolean;
  items: VideoFavoriteItem[];
  cursor: string | null;
  hasMore: boolean;
  filteredCount: number;
  errorCode?: string;
  errorMessage?: string;
}

export function parseDouyinFavoritesResponse(
  rawStdout: string,
  syncedAt = new Date().toISOString()
): ParsedDouyinFavoritesPage {
  const root = parseSafeJsonObject(rawStdout);
  if (!root.ok) {
    const errObj = (root.error ?? {}) as Record<string, unknown>;
    return {
      ok: false,
      items: [],
      cursor: null,
      hasMore: false,
      filteredCount: 0,
      errorCode: String(errObj.code || ''),
      errorMessage: String(errObj.message || '调用抖音接口失败'),
    };
  }

  const envelope = (root.data ?? {}) as Record<string, unknown>;
  const errNo = Number(envelope.err_no ?? 0);
  if (errNo !== 0) {
    return {
      ok: false,
      items: [],
      cursor: null,
      hasMore: false,
      filteredCount: 0,
      errorCode: `ERR_${errNo}`,
      errorMessage: String(envelope.err_msg || `接口错误 (${errNo})`),
    };
  }

  const payload = (envelope.data ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(payload.Items) ? payload.Items : [];
  const filteredReason = (payload.FilterReason ?? {}) as Record<string, unknown>;
  const filteredCount = Object.keys(filteredReason).length;
  const cursorRaw = payload.Cursor;
  const cursor =
    cursorRaw !== undefined && cursorRaw !== null && String(cursorRaw).trim() !== '' && String(cursorRaw) !== '0'
      ? String(cursorRaw)
      : null;
  const hasMore = Boolean(payload.HasMore);

  const items: VideoFavoriteItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const itemInfo = (rec.ItemInfo ?? {}) as Record<string, unknown>;
    const base = (itemInfo.BaseInfo ?? {}) as Record<string, unknown>;
    const share = (itemInfo.ShareInfo ?? {}) as Record<string, unknown>;
    const video = (itemInfo.VideoInfo ?? {}) as Record<string, unknown>;
    const cover = (video.Cover ?? {}) as Record<string, unknown>;
    const stats = (itemInfo.StatisticsInfo ?? {}) as Record<string, unknown>;
    const relatedUsers = (rec.RelatedUserInfo ?? {}) as Record<string, unknown>;

    const itemId = String(base.Id ?? '').trim();
    if (!itemId) continue;

    let authorName = '';
    let authorId = '';
    for (const userWrap of Object.values(relatedUsers)) {
      const uBase = ((userWrap as Record<string, unknown>)?.BaseInfo ?? {}) as Record<string, unknown>;
      if (typeof uBase.Nickname === 'string' && uBase.Nickname.trim()) {
        authorName = uBase.Nickname.trim();
        authorId = String(uBase.UniqueId || uBase.ShortId || uBase.OpenId || '').trim();
        break;
      }
    }

    const desc = String(base.Desc || base.Caption || '').trim();
    const caption = String(base.Caption || '').trim();
    const itemTitle = String(base.ItemTitle || '').trim();
    const urlList = Array.isArray(cover.UrlList) ? cover.UrlList : [];
    const coverUrl = typeof urlList[0] === 'string' ? urlList[0] : '';

    items.push({
      id: `dy:${itemId}`,
      platform: 'douyin',
      itemId,
      title: deriveShortTitle(itemTitle, caption, desc, authorName),
      desc: desc || caption || itemTitle,
      authorName: authorName || '未知作者',
      authorId,
      shareUrl:
        typeof share.Url === 'string' && share.Url.trim()
          ? share.Url.trim()
          : `https://www.douyin.com/video/${itemId}`,
      coverUrl,
      publishedAt: formatUnixSecDate(base.CreateTime),
      collectedOrderTs: Number(base.CreateTime) || 0,
      stats: {
        digg: Number(stats.DiggCountI64 ?? 0) || 0,
        comment: Number(stats.CommentCountI64 ?? 0) || 0,
        collect: Number(stats.CollectCount ?? 0) || 0,
        share: Number(stats.ShareCountI64 ?? 0) || 0,
      },
      hashtags: extractHashtags(`${itemTitle}\n${caption}\n${desc}`),
      category: '',
      tags: [],
      note: '',
      pinned: false,
      syncedAt,
    });
  }

  return {
    ok: true,
    items,
    cursor,
    hasMore,
    filteredCount,
  };
}

export function mergeFavoriteItems(
  existing: VideoFavoriteItem[],
  incoming: VideoFavoriteItem[]
): {
  merged: VideoFavoriteItem[];
  addedCount: number;
  updatedCount: number;
} {
  const byId = new Map<string, VideoFavoriteItem>();
  for (const item of existing) {
    byId.set(item.id, item);
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const next of incoming) {
    const prev = byId.get(next.id);
    if (!prev) {
      byId.set(next.id, next);
      addedCount += 1;
    } else {
      byId.set(next.id, {
        ...next,
        // Always preserve user's local curation fields
        category: prev.category,
        tags: prev.tags,
        note: prev.note,
        pinned: prev.pinned,
      });
      updatedCount += 1;
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (b.collectedOrderTs !== a.collectedOrderTs) return b.collectedOrderTs - a.collectedOrderTs;
    return b.syncedAt.localeCompare(a.syncedAt);
  });

  return { merged, addedCount, updatedCount };
}

export function resolveDouyinCliPath(): string | null {
  const candidates = [
    process.env.DOUYIN_OPEN_CLI_BIN?.trim() || '',
    path.join(os.homedir(), '.local', 'bin', 'douyin-open-cli'),
    '/opt/homebrew/bin/douyin-open-cli',
    '/usr/local/bin/douyin-open-cli',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fsSync.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function execDouyinCli(
  cliPath: string,
  args: string[],
  timeoutMs = 20_000
): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync(cliPath, args, {
    timeout: timeoutMs,
    maxBuffer: 12 * 1024 * 1024,
    env: {
      ...process.env,
      METRICS_LOG_LEVEL: 'none',
    },
  });
  return {
    stdout: String(res.stdout ?? ''),
    stderr: String(res.stderr ?? ''),
  };
}

export async function getDouyinCliAuthStatus(): Promise<DouyinCliAuthStatus> {
  const cliPath = resolveDouyinCliPath();
  if (!cliPath) {
    return {
      installed: false,
      cliPath: null,
      version: null,
      loggedIn: false,
      expiresAt: null,
      statusReason: 'not_installed',
    };
  }

  let version: string | null = null;
  try {
    const vRes = await execDouyinCli(cliPath, ['--version'], 6_000);
    const m = vRes.stdout.match(/(\d+\.\d+\.\d+)/);
    version = m ? m[1] : vRes.stdout.trim() || null;
  } catch {
    version = null;
  }

  try {
    const statusRes = await execDouyinCli(cliPath, ['auth', 'status'], 10_000);
    const parsed = parseSafeJsonObject(statusRes.stdout);
    const data = (parsed.data ?? {}) as Record<string, unknown>;
    return {
      installed: true,
      cliPath,
      version,
      loggedIn: Boolean(data.logged_in),
      expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null,
      statusReason: String(data.reauthorization_reason || data.credential_status || 'unknown'),
    };
  } catch (err) {
    return {
      installed: true,
      cliPath,
      version,
      loggedIn: false,
      expiresAt: null,
      statusReason: err instanceof Error ? err.message : 'status_check_failed',
    };
  }
}

export async function beginDouyinQrLogin(): Promise<DouyinQrBeginResult> {
  const cliPath = resolveDouyinCliPath();
  if (!cliPath) {
    throw new Error('未检测到本机 douyin-open-cli，请先安装官方命令行工具。');
  }
  const res = await execDouyinCli(cliPath, ['auth', 'login', '--begin'], 20_000);
  const parsed = parseSafeJsonObject(res.stdout);
  if (!parsed.ok) {
    const errObj = (parsed.error ?? {}) as Record<string, unknown>;
    throw new Error(String(errObj.message || '获取抖音登录二维码失败'));
  }
  const data = (parsed.data ?? {}) as Record<string, unknown>;
  const status = data.status === 'success' ? 'success' : 'pending';
  let qrDataUrl: string | null = null;
  const qrImagePath = typeof data.qr_image_path === 'string' ? data.qr_image_path : '';
  if (status === 'pending' && qrImagePath) {
    const imgBuf = await fs.readFile(qrImagePath);
    qrDataUrl = `data:image/png;base64,${imgBuf.toString('base64')}`;
  }

  return {
    status,
    qrDataUrl,
    expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null,
    retryAfterSeconds: Number(data.retry_after_seconds ?? 1) || 1,
    authStatus: status === 'success' ? await getDouyinCliAuthStatus() : undefined,
  };
}

export async function completeDouyinQrLogin(): Promise<{
  status: 'success' | 'pending';
  message: string;
  auth: DouyinCliAuthStatus;
}> {
  const cliPath = resolveDouyinCliPath();
  if (!cliPath) {
    throw new Error('未检测到本机 douyin-open-cli。');
  }
  const res = await execDouyinCli(cliPath, ['auth', 'login', '--complete'], 20_000);
  const parsed = parseSafeJsonObject(res.stdout);
  if (!parsed.ok) {
    const errObj = (parsed.error ?? {}) as Record<string, unknown>;
    throw new Error(String(errObj.message || '登录确认失败，请重新扫码'));
  }
  const data = (parsed.data ?? {}) as Record<string, unknown>;
  const loggedIn = Boolean(data.logged_in) || data.status === 'success';
  const auth = await getDouyinCliAuthStatus();
  return {
    status: loggedIn ? 'success' : 'pending',
    message: loggedIn ? '抖音授权登录成功' : '手机端尚未确认，请点击确认授权后重试',
    auth,
  };
}

// Runtime in-process sync controller (serial rate-limited loop)
let runtimeSync: {
  running: boolean;
  mode: 'latest' | 'backfill' | null;
  currentPage: number;
  maxPages: number;
  addedCount: number;
  updatedCount: number;
  filteredCount: number;
  lastError: string | null;
  cancelRequested: boolean;
} = {
  running: false,
  mode: null,
  currentPage: 0,
  maxPages: 0,
  addedCount: 0,
  updatedCount: 0,
  filteredCount: 0,
  lastError: null,
  cancelRequested: false,
};

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getVideoFavoritesSyncStatus(): Promise<{
  sync: VideoFavoritesSyncState;
  totalCount: number;
}> {
  const fileState = await readVideoFavoritesFile();
  return {
    totalCount: fileState.items.length,
    sync: {
      running: runtimeSync.running,
      mode: runtimeSync.mode,
      currentPage: runtimeSync.currentPage,
      maxPages: runtimeSync.maxPages,
      addedCount: runtimeSync.addedCount,
      updatedCount: runtimeSync.updatedCount,
      filteredCount: runtimeSync.running
        ? runtimeSync.filteredCount
        : fileState.douyinSync.lastFilteredCount,
      hasMoreHistory: fileState.douyinSync.hasMoreHistory,
      oldestCursor: fileState.douyinSync.oldestCursor,
      lastSyncedAt: fileState.douyinSync.lastSyncedAt,
      lastError: runtimeSync.lastError,
    },
  };
}

export async function getVideoFavoritesSnapshot(): Promise<VideoFavoritesSnapshot> {
  const [fileState, store, auth] = await Promise.all([
    readVideoFavoritesFile(),
    readStore(),
    getDouyinCliAuthStatus(),
  ]);
  const categories =
    Array.isArray(store.settings.videoFavoriteCategories) &&
    store.settings.videoFavoriteCategories.length > 0
      ? store.settings.videoFavoriteCategories
      : DEFAULT_VIDEO_FAVORITE_CATEGORIES;

  return {
    items: fileState.items,
    categories,
    auth,
    sync: {
      running: runtimeSync.running,
      mode: runtimeSync.mode,
      currentPage: runtimeSync.currentPage,
      maxPages: runtimeSync.maxPages,
      addedCount: runtimeSync.addedCount,
      updatedCount: runtimeSync.updatedCount,
      filteredCount: runtimeSync.running
        ? runtimeSync.filteredCount
        : fileState.douyinSync.lastFilteredCount,
      hasMoreHistory: fileState.douyinSync.hasMoreHistory,
      oldestCursor: fileState.douyinSync.oldestCursor,
      lastSyncedAt: fileState.douyinSync.lastSyncedAt,
      lastError: runtimeSync.lastError,
    },
  };
}

export function cancelDouyinFavoritesSync(): { ok: boolean } {
  if (runtimeSync.running) {
    runtimeSync.cancelRequested = true;
  }
  return { ok: true };
}

export async function startDouyinFavoritesSync(options?: {
  mode?: 'latest' | 'backfill';
  maxPages?: number;
}): Promise<VideoFavoritesSyncState> {
  if (runtimeSync.running) {
    throw new Error('当前已有同步任务正在运行，请等待完成或先点击停止。');
  }

  const cliPath = resolveDouyinCliPath();
  if (!cliPath) {
    throw new Error('未检测到本机 douyin-open-cli，请先安装官方命令行工具。');
  }

  const mode = options?.mode === 'backfill' ? 'backfill' : 'latest';
  const defaultPages = mode === 'backfill' ? 5 : 3;
  const maxPages = Math.max(1, Math.min(10, Math.round(options?.maxPages ?? defaultPages)));

  const initialFile = await readVideoFavoritesFile();
  const startCursor = mode === 'backfill' ? initialFile.douyinSync.oldestCursor : null;

  runtimeSync = {
    running: true,
    mode,
    currentPage: 0,
    maxPages,
    addedCount: 0,
    updatedCount: 0,
    filteredCount: 0,
    lastError: null,
    cancelRequested: false,
  };

  // Run serial rate-limited loop in background without blocking HTTP response
  void (async () => {
    let cursor = startCursor;
    try {
      for (let page = 1; page <= maxPages; page += 1) {
        if (runtimeSync.cancelRequested) break;
        if (page > 1) {
          // Strict serial pacing (1.5s interval between pages)
          await sleepMs(1500);
          if (runtimeSync.cancelRequested) break;
        }

        runtimeSync.currentPage = page;
        const args = ['user', 'favorites', '--count', '30'];
        if (cursor) {
          args.push('--max-time', cursor);
        }

        const execRes = await execDouyinCli(cliPath, args, 25_000);
        const parsed = parseDouyinFavoritesResponse(execRes.stdout);
        if (!parsed.ok) {
          if (parsed.errorCode === 'AUTH_REQUIRED') {
            throw new Error('抖音登录已过期，请点击「抖音扫码授权」重新登录后继续。');
          }
          throw new Error(parsed.errorMessage || '同步抖音收藏失败');
        }

        let pageAdded = 0;
        await mutateVideoFavoritesFile((fileState) => {
          const { merged, addedCount, updatedCount } = mergeFavoriteItems(
            fileState.items,
            parsed.items
          );
          fileState.items = merged;
          pageAdded = addedCount;
          runtimeSync.addedCount += addedCount;
          runtimeSync.updatedCount += updatedCount;
          runtimeSync.filteredCount += parsed.filteredCount;

          fileState.douyinSync.lastSyncedAt = new Date().toISOString();
          fileState.douyinSync.lastFilteredCount = runtimeSync.filteredCount;
          if (mode === 'backfill' || !fileState.douyinSync.oldestCursor) {
            fileState.douyinSync.hasMoreHistory = parsed.hasMore;
            if (parsed.cursor) {
              fileState.douyinSync.oldestCursor = parsed.cursor;
            }
          }
        });

        cursor = parsed.cursor;
        if (!parsed.hasMore || !cursor) {
          break;
        }
        // In incremental "latest" mode, stop once a full page hits only known items
        if (mode === 'latest' && pageAdded === 0) {
          break;
        }
      }
    } catch (err) {
      runtimeSync.lastError = err instanceof Error ? err.message : '同步抖音收藏失败';
    } finally {
      runtimeSync.running = false;
      runtimeSync.cancelRequested = false;
    }
  })();

  const status = await getVideoFavoritesSyncStatus();
  return status.sync;
}

export async function updateVideoFavoriteItem(
  id: string,
  patch: Partial<Pick<VideoFavoriteItem, 'category' | 'tags' | 'note' | 'pinned'>>
): Promise<VideoFavoriteItem> {
  const suspected = detectSuspectedSecret([
    patch.category,
    patch.note,
    ...(Array.isArray(patch.tags) ? patch.tags : []),
  ]);
  if (suspected) {
    throw new Error(`安全拦截：检测到疑似敏感凭证（${suspected}），已拒绝保存。`);
  }

  return mutateVideoFavoritesFile((fileState) => {
    const idx = fileState.items.findIndex((item) => item.id === id);
    if (idx < 0) {
      throw new Error('未找到该收藏视频记录');
    }
    const prev = fileState.items[idx];
    const nextTags =
      patch.tags !== undefined
        ? Array.from(new Set(patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, 8)))
        : prev.tags;
    const updated: VideoFavoriteItem = {
      ...prev,
      ...(patch.category !== undefined ? { category: patch.category.trim() } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
      ...(patch.pinned !== undefined ? { pinned: Boolean(patch.pinned) } : {}),
      tags: nextTags,
    };
    fileState.items[idx] = updated;
    return updated;
  });
}

export async function deleteVideoFavoriteItem(id: string): Promise<{ ok: boolean }> {
  return mutateVideoFavoritesFile((fileState) => {
    const before = fileState.items.length;
    fileState.items = fileState.items.filter((item) => item.id !== id);
    if (fileState.items.length === before) {
      throw new Error('未找到该收藏视频记录');
    }
    return { ok: true };
  });
}
