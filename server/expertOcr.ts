import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveProjectRoot } from './store.js';

const execFileAsync = promisify(execFile);

const OCR_VENV_PYTHON = path.join(
  os.homedir(),
  '.local',
  'share',
  'ocr-tools',
  'paddleocr-ppstructure',
  '.venv',
  'bin',
  'python'
);

export interface OcrCacheEntry {
  url: string;
  text: string;
  chars: number;
  status: 'ok' | 'empty' | 'error';
  ocrAt: string;
  error?: string;
}

export type OcrCacheMap = Record<string, OcrCacheEntry>;

const EXPERTS_DIR = path.join(resolveProjectRoot(), 'data', 'experts');
const OCR_CACHE_PATH = path.join(EXPERTS_DIR, 'ocr-cache.json');
const OCR_IMAGES_DIR = path.join(EXPERTS_DIR, 'ocr-images');
const PUBLIC_DIR = path.join(resolveProjectRoot(), 'public');

export function hashOcrUrl(url: string): string {
  return crypto.createHash('sha256').update(url.trim()).digest('hex');
}

export function isLocalPaddleOcrAvailable(): boolean {
  try {
    return fsSync.existsSync(OCR_VENV_PYTHON);
  } catch {
    return false;
  }
}

/**
 * Extracts high-signal image URLs from an article's Markdown for offline OCR:
 * - Priority 1: All images inside image-only sections (prose < 40 chars)
 * - Priority 2: Non-slide infographic images in short-prose sections (prose < 280 chars)
 * Video transcript slides (`Slide N · MM:SS`) are skipped because full verbatim transcripts already exist.
 */
export function extractHighSignalOcrImages(markdown: string): string[] {
  if (!markdown) return [];
  const parts = markdown.replace(/\r/g, '').split(/^(#{1,4}\s+.+)$/m);
  const urls = new Set<string>();
  let heading = '';

  for (const part of parts) {
    if (/^#{1,4}\s+/.test(part)) {
      heading = part.trim();
      continue;
    }
    if (/Slide\s+\d+\s*[·•]/i.test(heading)) continue;

    const imgs = [...part.matchAll(/^!\[[^\]]*\]\(([^)\s]+)\)$/gm)].map((m) => m[1].trim());
    if (imgs.length === 0) continue;

    const prose = part
      .split('\n')
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length > 0 &&
          !/^!\[[^\]]*\]\([^)]+\)$/.test(l) &&
          !/^▶\s*跳转/.test(l) &&
          !/^(-{3,}|\*{3,}|_{3,})$/.test(l) &&
          !/^\(此页为上一页/.test(l) &&
          !/^Slide\s+\d+/i.test(l)
      )
      .join(' ');

    if (prose.length < 280) {
      for (const u of imgs) {
        if (u) urls.add(u);
      }
    }
  }

  return Array.from(urls);
}

/**
 * Cleans PaddleOCR PP-StructureV3 Markdown output:
 * - Drops PaddleOCR internal crop image tags
 * - Converts HTML <table> blocks into readable Markdown/pipe-delimited rows
 * - Strips residual HTML tags and normalizes whitespace
 */
export function cleanOcrMarkdown(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/\r/g, '');

  // Strip PaddleOCR extracted sub-image references
  text = text.replace(/<img\b[^>]*>/gi, '');
  text = text.replace(/!\[[^\]]*\]\([^)]+\)/g, '');

  // Convert HTML tables to clean pipe-separated lines
  text = text.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, inner: string) => {
    const rows: string[] = [];
    const trMatches = inner.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    for (const tr of trMatches) {
      const cells = [...tr.matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)].map((cm) =>
        cm[1]
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/gi, ' ')
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/\s+/g, ' ')
          .trim()
      );
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length > 0) {
        rows.push(`| ${cells.join(' | ')} |`);
      }
    }
    return rows.length > 0 ? `\n${rows.join('\n')}\n` : '\n';
  });

  // Convert line breaks and strip remaining HTML wrappers
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');

  const lines = text
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  return lines.join('\n').trim();
}

export async function readOcrCache(cachePath = OCR_CACHE_PATH): Promise<OcrCacheMap> {
  try {
    const raw = await fs.readFile(cachePath, 'utf-8');
    const parsed = JSON.parse(raw) as OcrCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeOcrCache(cache: OcrCacheMap, cachePath = OCR_CACHE_PATH): Promise<void> {
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  const tmp = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(cache, null, 2), 'utf-8');
  await fs.rename(tmp, cachePath);
}

/**
 * Resolves an image URL (local Stillwater static asset or remote HTTPS image) to a readable local file path.
 */
async function resolveImageToLocalFile(url: string): Promise<string | null> {
  const trimmed = url.trim();
  if (!trimmed) return null;

  // 1. Local Stillwater Deck static assets (e.g. http://127.0.0.1:4318/expert-slides/...)
  const localSlideMatch = trimmed.match(/^(?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)?(\/expert-slides\/.+)$/i);
  if (localSlideMatch) {
    const rel = decodeURIComponent(localSlideMatch[1]).replace(/^\/+/, '');
    const candidate = path.resolve(PUBLIC_DIR, rel);
    if (candidate.startsWith(PUBLIC_DIR) && fsSync.existsSync(candidate)) {
      return candidate;
    }
    return null;
  }

  // 2. Absolute local path
  if (path.isAbsolute(trimmed) && fsSync.existsSync(trimmed)) {
    return trimmed;
  }

  // 3. Remote HTTP(S) image -> cache locally once under data/experts/ocr-images/
  if (/^https?:\/\//i.test(trimmed)) {
    await fs.mkdir(OCR_IMAGES_DIR, { recursive: true });
    const hash = hashOcrUrl(trimmed);
    const urlPath = new URL(trimmed).pathname;
    const rawExt = path.extname(urlPath).toLowerCase();
    const ext = ['.png', '.jpg', '.jpeg', '.webp', '.bmp'].includes(rawExt) ? rawExt : '.jpg';
    const localPath = path.join(OCR_IMAGES_DIR, `${hash}${ext}`);

    if (fsSync.existsSync(localPath)) {
      const st = await fs.stat(localPath).catch(() => null);
      if (st && st.size > 128) return localPath;
    }

    try {
      const res = await fetch(trimmed, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) StillwaterDeck-LocalOCR/1.0',
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength >= 128) {
          await fs.writeFile(localPath, buf);
          return localPath;
        }
      }
    } catch {
      // Fall through to curl (which honors macOS / env proxy settings cleanly)
    }

    // Fallback to curl (direct/env proxy, then common local proxy ports if needed)
    const curlAttempts: string[][] = [
      ['-fsSL', '--max-time', '20', '-o', localPath, trimmed],
      ['-fsSL', '--max-time', '20', '-x', 'http://127.0.0.1:10808', '-o', localPath, trimmed],
      ['-fsSL', '--max-time', '20', '-x', 'http://127.0.0.1:7890', '-o', localPath, trimmed],
    ];
    for (const args of curlAttempts) {
      try {
        await execFileAsync('curl', args, { timeout: 24_000 });
        const st = await fs.stat(localPath).catch(() => null);
        if (st && st.size >= 128) return localPath;
      } catch {
        // Try next candidate
      }
    }
    return null;
  }

  return null;
}

const BATCH_OCR_PYTHON_SCRIPT = `
import json, sys
from pathlib import Path
from paddleocr import PPStructureV3

items = json.loads(sys.stdin.read())
pipeline = PPStructureV3(
    use_chart_recognition=False,
    use_formula_recognition=False,
    use_table_recognition=True,
    use_doc_orientation_classify=True,
    use_doc_unwarping=False,
    use_textline_orientation=True,
    use_seal_recognition=False,
    format_block_content=True,
)
out = {}
try:
    for item in items:
        key = item["key"]
        fp = item["path"]
        try:
            pages = []
            for res in pipeline.predict_iter(fp):
                md = getattr(res, "markdown", None)
                if isinstance(md, dict) and md.get("markdown_texts"):
                    pages.append(str(md["markdown_texts"]))
            out[key] = {"status": "ok", "raw": "\\n\\n".join(pages)}
        except Exception as exc:
            out[key] = {"status": "error", "error": str(exc)}
finally:
    pipeline.close()

print("__OCR_JSON_START__")
print(json.dumps(out, ensure_ascii=False))
print("__OCR_JSON_END__")
`;

function parseBatchStdout(
  stdout: string
): Record<string, { status: 'ok' | 'error'; raw?: string; error?: string }> {
  const start = stdout.indexOf('__OCR_JSON_START__');
  const end = stdout.indexOf('__OCR_JSON_END__');
  if (start === -1 || end === -1 || end <= start) return {};
  const payload = stdout.slice(start + '__OCR_JSON_START__'.length, end).trim();
  try {
    return JSON.parse(payload) as Record<
      string,
      { status: 'ok' | 'error'; raw?: string; error?: string }
    >;
  } catch {
    return {};
  }
}

async function runBatchPaddleOcrWithManifest(
  items: Array<{ key: string; path: string }>
): Promise<Record<string, { status: 'ok' | 'error'; raw?: string; error?: string }>> {
  if (items.length === 0 || !isLocalPaddleOcrAvailable()) return {};
  const tmpFile = path.join(os.tmpdir(), `stillwater-ocr-${process.pid}-${Date.now()}.json`);
  const script = BATCH_OCR_PYTHON_SCRIPT.replace(
    'items = json.loads(sys.stdin.read())',
    `items = json.loads(Path(${JSON.stringify(tmpFile)}).read_text(encoding="utf-8"))`
  );
  await fs.writeFile(tmpFile, JSON.stringify(items), 'utf-8');
  try {
    const { stdout } = await execFileAsync(OCR_VENV_PYTHON, ['-c', script], {
      maxBuffer: 32 * 1024 * 1024,
      timeout: Math.max(120_000, items.length * 30_000),
      env: {
        ...process.env,
        PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK: 'True',
      },
    });
    return parseBatchStdout(stdout);
  } finally {
    await fs.unlink(tmpFile).catch(() => undefined);
  }
}

let ocrWriteQueue: Promise<void> = Promise.resolve();

/**
 * Ensures all high-signal images in the provided markdown documents have cached local OCR text.
 * - Uses persistent disk cache (`data/experts/ocr-cache.json`) so each image is OCR'd at most once.
 * - Runs all uncached images in a single batched PaddleOCR PP-StructureV3 process (100% free & offline).
 * - Returns a URL -> cleaned OCR text map for injection into `chunkMarkdownStructured`.
 */
export async function ensureOcrForMarkdowns(
  markdowns: string[],
  options?: {
    cachePath?: string;
    skipCompute?: boolean;
    onProgress?: (msg: string) => void;
  }
): Promise<Record<string, string>> {
  const cachePath = options?.cachePath ?? OCR_CACHE_PATH;
  const allUrls = new Set<string>();
  for (const md of markdowns) {
    for (const u of extractHighSignalOcrImages(md)) {
      allUrls.add(u);
    }
  }
  if (allUrls.size === 0) return {};

  const urlList = Array.from(allUrls);
  let cache = await readOcrCache(cachePath);

  if (!options?.skipCompute && isLocalPaddleOcrAvailable()) {
    const missingUrls = urlList.filter((u) => {
      const entry = cache[hashOcrUrl(u)];
      return !entry || entry.status === 'error';
    });

    if (missingUrls.length > 0) {
      options?.onProgress?.(`正在使用本机 PaddleOCR 解析 ${missingUrls.length} 张文章配图...`);
      const resolvedItems: Array<{ key: string; url: string; path: string }> = [];
      const failedDownloads: string[] = [];

      for (const u of missingUrls) {
        const localPath = await resolveImageToLocalFile(u);
        if (localPath) {
          resolvedItems.push({ key: hashOcrUrl(u), url: u, path: localPath });
        } else {
          failedDownloads.push(u);
        }
      }

      // Process in chunks of 16 to keep memory bounded and persist incrementally
      const batchSize = 16;
      for (let i = 0; i < resolvedItems.length; i += batchSize) {
        const batch = resolvedItems.slice(i, i + batchSize);
        options?.onProgress?.(
          `本机 OCR 识图进度 ${Math.min(i + batch.length, resolvedItems.length)}/${resolvedItems.length}...`
        );
        const rawResults = await runBatchPaddleOcrWithManifest(
          batch.map((b) => ({ key: b.key, path: b.path }))
        ).catch(() => ({} as Record<string, { status: 'ok' | 'error'; raw?: string; error?: string }>));

        const now = new Date().toISOString();
        await (ocrWriteQueue = ocrWriteQueue.then(async () => {
          const latest = await readOcrCache(cachePath);
          for (const b of batch) {
            const res = rawResults[b.key];
            if (res && res.status === 'ok') {
              const cleaned = cleanOcrMarkdown(res.raw || '');
              latest[b.key] = {
                url: b.url,
                text: cleaned,
                chars: cleaned.length,
                status: cleaned.length >= 6 ? 'ok' : 'empty',
                ocrAt: now,
              };
            } else {
              latest[b.key] = {
                url: b.url,
                text: '',
                chars: 0,
                status: 'error',
                ocrAt: now,
                error: res?.error || 'OCR 执行失败',
              };
            }
          }
          for (const u of failedDownloads) {
            const k = hashOcrUrl(u);
            if (!latest[k]) {
              latest[k] = {
                url: u,
                text: '',
                chars: 0,
                status: 'error',
                ocrAt: now,
                error: '图片下载或定位失败',
              };
            }
          }
          await writeOcrCache(latest, cachePath);
          cache = latest;
        }));
      }
    }
  }

  const out: Record<string, string> = {};
  for (const u of urlList) {
    const entry = cache[hashOcrUrl(u)];
    if (entry && entry.status === 'ok' && entry.text.trim().length >= 6) {
      out[u] = entry.text.trim();
    }
  }
  return out;
}
