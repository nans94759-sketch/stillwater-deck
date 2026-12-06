import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AiTokenUsage,
  DeepSeekModelId,
  ExpertAgenticStep,
  ExpertAiHighlightCandidate,
  ExpertAiHighlightsResponse,
  ExpertAiSummaryResponse,
  ExpertAiSummaryResult,
  ExpertAnnotationItem,
  ExpertArticleAnnotations,
  ExpertArticleChatContextMode,
  ExpertArticleChatMessage,
  ExpertArticleChatSession,
  ExpertArticleDetail,
  ExpertArticleMeta,
  ExpertChatCitation,
  ExpertChatMessage,
  ExpertChatSession,
  ExpertContentKind,
  ExpertHighlightColor,
  ExpertProfile,
  ExpertRagIndexStatus,
  ExpertRetrievalMeta,
  ExpertsSnapshot,
} from '../shared/types.js';
import { findQuoteMatchSpan, normalizeHighlightColor } from '../shared/annotations.js';
import {
  callDeepSeekJson,
  callDeepSeekMultiTurnJson,
  normalizeDeepSeekModel,
  sanitizeForLlm,
  streamDeepSeekMultiTurn,
  type DeepSeekToolDefinition,
} from './aiClient.js';
import { ensureOcrForMarkdowns } from './expertOcr.js';
import {
  buildSmartExpertRetrievalQuery,
  expertRagEngine,
} from './expertRag.js';
import { resolveProjectRoot } from './store.js';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = resolveProjectRoot();
const EXPERTS_DIR = path.join(PROJECT_ROOT, 'data', 'experts');
const ARTICLES_DIR = path.join(EXPERTS_DIR, 'articles');
const AVATARS_DIR = path.join(EXPERTS_DIR, 'avatars');
const ANNOTATIONS_DIR = path.join(EXPERTS_DIR, 'annotations');
const CHATS_DIR = path.join(EXPERTS_DIR, 'chats');
const ARTICLE_CHATS_DIR = path.join(EXPERTS_DIR, 'article-chats');
const INDEX_PATH = path.join(EXPERTS_DIR, 'index.json');

const AVATAR_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|gif)$/i;
const MAX_AVATAR_BYTES = 3 * 1024 * 1024;

export function normalizeExpertContentKind(raw: unknown): ExpertContentKind {
  if (raw === 'knowledge' || raw === 'prompt' || raw === 'article') {
    return raw;
  }
  return 'article';
}

export function sanitizeAvatarFilename(raw: string): string | null {
  const base = path.basename(raw.trim());
  if (!base || base !== raw.trim()) return null;
  if (!AVATAR_FILENAME_RE.test(base)) return null;
  return base;
}

export function resolveExpertAvatarPath(filename: string): string | null {
  const safe = sanitizeAvatarFilename(filename);
  if (!safe) return null;
  return path.join(AVATARS_DIR, safe);
}

interface ExpertsIndexDisk {
  version: 1;
  experts: ExpertProfile[];
  articles: ExpertArticleMeta[];
}

let writeQueue: Promise<void> = Promise.resolve();

async function ensureDirs(): Promise<void> {
  await fs.mkdir(ARTICLES_DIR, { recursive: true });
  await fs.mkdir(AVATARS_DIR, { recursive: true });
  await fs.mkdir(ANNOTATIONS_DIR, { recursive: true });
  await fs.mkdir(CHATS_DIR, { recursive: true });
  await fs.mkdir(ARTICLE_CHATS_DIR, { recursive: true });
}

async function readIndex(): Promise<ExpertsIndexDisk> {
  try {
    const raw = await fs.readFile(INDEX_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ExpertsIndexDisk>;
    const articles = Array.isArray(parsed.articles)
      ? parsed.articles.map((a) => ({
          ...a,
          kind: normalizeExpertContentKind((a as { kind?: unknown }).kind),
        }))
      : [];
    return {
      version: 1,
      experts: Array.isArray(parsed.experts) ? parsed.experts : [],
      articles,
    };
  } catch {
    return { version: 1, experts: [], articles: [] };
  }
}

async function writeIndexAtomic(data: ExpertsIndexDisk): Promise<void> {
  await ensureDirs();
  const tmp = `${INDEX_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, INDEX_PATH);
}

async function mutateIndex<T>(updater: (idx: ExpertsIndexDisk) => T | Promise<T>): Promise<T> {
  let result!: T;
  writeQueue = writeQueue.then(async () => {
    const idx = await readIndex();
    result = await updater(idx);
    await writeIndexAtomic(idx);
  });
  await writeQueue;
  return result;
}

function makePreview(markdown: string): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_>`#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.slice(0, 180);
}

function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((t) => String(t).replace(/^#+/, '').trim().slice(0, 24))
        .filter(Boolean)
    )
  ).slice(0, 10);
}

export async function getExpertsSnapshot(): Promise<ExpertsSnapshot> {
  const idx = await readIndex();
  const experts = [...idx.experts].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
  const sortedRaw = [...idx.articles].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
  const articles = await Promise.all(
    sortedRaw.map(async (art) => {
      const ann = await getArticleAnnotations(art.id);
      const count = ann.items.length + (ann.summaryNote.trim() ? 1 : 0);
      return count > 0 ? { ...art, annotationCount: count } : { ...art, annotationCount: 0 };
    })
  );
  return {
    expertsDir: EXPERTS_DIR,
    experts,
    articles,
    totals: {
      experts: experts.length,
      articles: articles.length,
    },
  };
}

export async function createExpert(input: {
  name: string;
  handle?: string;
  avatarUrl?: string;
  domain?: string;
  bio?: string;
  tags?: string[];
  pinned?: boolean;
}): Promise<ExpertProfile> {
  const name = input.name.trim();
  if (!name) throw new Error('专家名称不能为空');
  const now = new Date().toISOString();
  const profile: ExpertProfile = {
    id: `exp-${crypto.randomBytes(4).toString('hex')}`,
    name: name.slice(0, 60),
    handle: (input.handle || '').trim().slice(0, 60) || undefined,
    avatarUrl: (input.avatarUrl || '').trim().slice(0, 500) || undefined,
    domain: (input.domain || 'AI 与效能').trim().slice(0, 60),
    bio: (input.bio || '').trim().slice(0, 500),
    tags: cleanTags(input.tags),
    pinned: Boolean(input.pinned),
    createdAt: now,
    updatedAt: now,
  };
  await mutateIndex((idx) => {
    idx.experts.unshift(profile);
  });
  return profile;
}

export async function updateExpert(
  id: string,
  patch: Partial<Omit<ExpertProfile, 'id' | 'createdAt'>>
): Promise<ExpertProfile | null> {
  return mutateIndex((idx) => {
    const pos = idx.experts.findIndex((e) => e.id === id);
    if (pos === -1) return null;
    const prev = idx.experts[pos];
    const next: ExpertProfile = {
      ...prev,
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 60) : prev.name,
      handle:
        typeof patch.handle === 'string'
          ? patch.handle.trim().slice(0, 60) || undefined
          : prev.handle,
      avatarUrl:
        typeof patch.avatarUrl === 'string'
          ? patch.avatarUrl.trim().slice(0, 500) || undefined
          : prev.avatarUrl,
      domain:
        typeof patch.domain === 'string' ? patch.domain.trim().slice(0, 60) : prev.domain,
      bio: typeof patch.bio === 'string' ? patch.bio.trim().slice(0, 500) : prev.bio,
      tags: patch.tags !== undefined ? cleanTags(patch.tags) : prev.tags,
      pinned: typeof patch.pinned === 'boolean' ? patch.pinned : prev.pinned,
      updatedAt: new Date().toISOString(),
    };
    idx.experts[pos] = next;
    return next;
  });
}

export async function deleteExpert(id: string): Promise<{ deletedArticles: number }> {
  const removedFiles: string[] = [];
  const removedIds: string[] = [];
  const count = await mutateIndex((idx) => {
    idx.experts = idx.experts.filter((e) => e.id !== id);
    const keep: ExpertArticleMeta[] = [];
    for (const a of idx.articles) {
      if (a.expertId === id) {
        removedFiles.push(a.filePath);
        removedIds.push(a.id);
      } else {
        keep.push(a);
      }
    }
    const deleted = idx.articles.length - keep.length;
    idx.articles = keep;
    return deleted;
  });

  for (const fp of removedFiles) {
    await fs.unlink(fp).catch(() => undefined);
  }
  for (const aid of removedIds) {
    const annPath = resolveAnnotationPath(aid);
    if (annPath) await fs.unlink(annPath).catch(() => undefined);
    const artChatPath = resolveArticleChatPath(aid);
    if (artChatPath) await fs.unlink(artChatPath).catch(() => undefined);
  }
  const chatPath = resolveExpertChatPath(id);
  if (chatPath) await fs.unlink(chatPath).catch(() => undefined);
  try {
    expertRagEngine.removeExpert(id);
  } catch {
    // non-fatal
  }
  return { deletedArticles: count };
}

export async function createExpertArticle(input: {
  expertId: string;
  kind?: ExpertContentKind;
  title: string;
  content: string;
  sourceUrl?: string;
  sourceAuthor?: string;
  publishedAt?: string;
  tags?: string[];
  pinned?: boolean;
}): Promise<ExpertArticleDetail> {
  const title = input.title.trim();
  const content = input.content.replace(/\r\n/g, '\n');
  if (!title) throw new Error('标题不能为空');
  if (!content.trim()) throw new Error('正文内容不能为空');

  await ensureDirs();
  const kind = normalizeExpertContentKind(input.kind);
  const id = `art-${crypto.randomBytes(4).toString('hex')}`;
  const filePath = path.join(ARTICLES_DIR, `${id}.md`);
  const now = new Date().toISOString();

  await fs.writeFile(filePath, content, 'utf-8');

  const meta: ExpertArticleMeta = {
    id,
    expertId: input.expertId,
    kind,
    title: title.slice(0, 160),
    sourceUrl: (input.sourceUrl || '').trim(),
    sourceAuthor: (input.sourceAuthor || '').trim() || undefined,
    publishedAt: (input.publishedAt || '').trim() || undefined,
    tags: cleanTags(input.tags),
    pinned: Boolean(input.pinned),
    charCount: content.length,
    preview: makePreview(content),
    filePath,
    createdAt: now,
    updatedAt: now,
  };

  await mutateIndex((idx) => {
    if (!idx.experts.some((e) => e.id === input.expertId)) {
      throw new Error('目标专家不存在');
    }
    idx.articles.unshift(meta);
    const exp = idx.experts.find((e) => e.id === input.expertId);
    if (exp) exp.updatedAt = now;
  });

  scheduleSingleArticleRagSync(id);
  return { ...meta, content };
}

export async function getExpertArticleDetail(id: string): Promise<ExpertArticleDetail | null> {
  const idx = await readIndex();
  const meta = idx.articles.find((a) => a.id === id);
  if (!meta) return null;
  try {
    const content = await fs.readFile(meta.filePath, 'utf-8');
    return { ...meta, content };
  } catch {
    return { ...meta, content: '' };
  }
}

export async function updateExpertArticle(
  id: string,
  patch: Partial<{
    expertId: string;
    kind: ExpertContentKind;
    title: string;
    content: string;
    sourceUrl: string;
    sourceAuthor: string;
    publishedAt: string;
    tags: string[];
    pinned: boolean;
  }>
): Promise<ExpertArticleDetail | null> {
  let contentOut = '';
  const updated = await mutateIndex(async (idx) => {
    const pos = idx.articles.findIndex((a) => a.id === id);
    if (pos === -1) return null;
    const prev = idx.articles[pos];
    if (typeof patch.content === 'string') {
      contentOut = patch.content.replace(/\r\n/g, '\n');
      await ensureDirs();
      await fs.writeFile(prev.filePath, contentOut, 'utf-8');
    } else {
      contentOut = await fs.readFile(prev.filePath, 'utf-8').catch(() => '');
    }

    const next: ExpertArticleMeta = {
      ...prev,
      expertId:
        typeof patch.expertId === 'string' && idx.experts.some((e) => e.id === patch.expertId)
          ? patch.expertId
          : prev.expertId,
      kind: patch.kind !== undefined ? normalizeExpertContentKind(patch.kind) : prev.kind,
      title:
        typeof patch.title === 'string' && patch.title.trim()
          ? patch.title.trim().slice(0, 160)
          : prev.title,
      sourceUrl: typeof patch.sourceUrl === 'string' ? patch.sourceUrl.trim() : prev.sourceUrl,
      sourceAuthor:
        typeof patch.sourceAuthor === 'string'
          ? patch.sourceAuthor.trim() || undefined
          : prev.sourceAuthor,
      publishedAt:
        typeof patch.publishedAt === 'string'
          ? patch.publishedAt.trim() || undefined
          : prev.publishedAt,
      tags: patch.tags !== undefined ? cleanTags(patch.tags) : prev.tags,
      pinned: typeof patch.pinned === 'boolean' ? patch.pinned : prev.pinned,
      charCount: contentOut.length,
      preview: makePreview(contentOut),
      updatedAt: new Date().toISOString(),
    };
    idx.articles[pos] = next;
    return next;
  });

  if (!updated) return null;
  scheduleSingleArticleRagSync(id);
  return { ...updated, content: contentOut };
}

export async function deleteExpertArticle(id: string): Promise<boolean> {
  let removedPath: string | null = null;
  const found = await mutateIndex((idx) => {
    const target = idx.articles.find((a) => a.id === id);
    if (!target) return false;
    removedPath = target.filePath;
    idx.articles = idx.articles.filter((a) => a.id !== id);
    return true;
  });
  if (removedPath) {
    await fs.unlink(removedPath).catch(() => undefined);
  }
  const annPath = resolveAnnotationPath(id);
  if (annPath) {
    await fs.unlink(annPath).catch(() => undefined);
  }
  const artChatPath = resolveArticleChatPath(id);
  if (artChatPath) {
    await fs.unlink(artChatPath).catch(() => undefined);
  }
  if (found) {
    try {
      expertRagEngine.removeArticle(id);
    } catch {
      // non-fatal
    }
  }
  return found;
}

// ---------------- Article Highlights & Annotations (批注与笔记) ----------------
const SAFE_ARTICLE_ID_RE = /^[a-zA-Z0-9_-]{3,40}$/;

function resolveAnnotationPath(articleId: string): string | null {
  const clean = articleId.trim();
  if (!SAFE_ARTICLE_ID_RE.test(clean)) return null;
  return path.join(ANNOTATIONS_DIR, `${clean}.json`);
}

let annotationWriteQueue: Promise<void> = Promise.resolve();

export async function getArticleAnnotations(articleId: string): Promise<ExpertArticleAnnotations> {
  const fp = resolveAnnotationPath(articleId);
  const empty: ExpertArticleAnnotations = {
    articleId,
    summaryNote: '',
    items: [],
    updatedAt: '',
  };
  if (!fp) return empty;
  try {
    const raw = await fs.readFile(fp, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ExpertArticleAnnotations>;
    return {
      articleId,
      summaryNote: typeof parsed.summaryNote === 'string' ? parsed.summaryNote : '',
      items: Array.isArray(parsed.items)
        ? parsed.items.map((it) => ({
            ...it,
            color: normalizeHighlightColor(it.color),
          }))
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return empty;
  }
}

async function mutateArticleAnnotations(
  articleId: string,
  updater: (data: ExpertArticleAnnotations) => void
): Promise<ExpertArticleAnnotations> {
  const fp = resolveAnnotationPath(articleId);
  if (!fp) throw new Error('无效的文章 ID');
  let next!: ExpertArticleAnnotations;
  annotationWriteQueue = annotationWriteQueue.then(async () => {
    await ensureDirs();
    const cur = await getArticleAnnotations(articleId);
    updater(cur);
    cur.updatedAt = new Date().toISOString();
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(cur, null, 2), 'utf-8');
    await fs.rename(tmp, fp);
    next = cur;
  });
  await annotationWriteQueue;
  scheduleSingleArticleRagSync(articleId);
  return next;
}

export async function addArticleAnnotation(
  articleId: string,
  input: {
    quote?: string;
    contextPrefix?: string;
    contextSuffix?: string;
    note?: string;
    color?: ExpertHighlightColor;
  }
): Promise<ExpertArticleAnnotations> {
  const quote = (input.quote || '').trim().slice(0, 1200);
  const note = (input.note || '').trim().slice(0, 4000);
  if (!quote && !note) {
    throw new Error('划词摘录与批注内容不能同时为空');
  }
  const now = new Date().toISOString();
  const item: ExpertAnnotationItem = {
    id: `ann-${crypto.randomBytes(4).toString('hex')}`,
    quote,
    contextPrefix: (input.contextPrefix || '').slice(-48) || undefined,
    contextSuffix: (input.contextSuffix || '').slice(0, 48) || undefined,
    note,
    color: normalizeHighlightColor(input.color),
    createdAt: now,
    updatedAt: now,
  };
  return mutateArticleAnnotations(articleId, (cur) => {
    cur.items.unshift(item);
  });
}

export async function updateArticleAnnotation(
  articleId: string,
  annotationId: string,
  patch: { note?: string; color?: ExpertHighlightColor }
): Promise<ExpertArticleAnnotations> {
  return mutateArticleAnnotations(articleId, (cur) => {
    const pos = cur.items.findIndex((x) => x.id === annotationId);
    if (pos === -1) throw new Error('未找到对应的批注');
    const prev = cur.items[pos];
    cur.items[pos] = {
      ...prev,
      note: typeof patch.note === 'string' ? patch.note.trim().slice(0, 4000) : prev.note,
      color: patch.color !== undefined ? normalizeHighlightColor(patch.color) : prev.color,
      updatedAt: new Date().toISOString(),
    };
  });
}

export async function deleteArticleAnnotation(
  articleId: string,
  annotationId: string
): Promise<ExpertArticleAnnotations> {
  return mutateArticleAnnotations(articleId, (cur) => {
    cur.items = cur.items.filter((x) => x.id !== annotationId);
  });
}

export async function saveArticleSummaryNote(
  articleId: string,
  summaryNote: string
): Promise<ExpertArticleAnnotations> {
  return mutateArticleAnnotations(articleId, (cur) => {
    cur.summaryNote = summaryNote.replace(/\r\n/g, '\n').slice(0, 30000);
  });
}

export async function addArticleAnnotationsBatch(
  articleId: string,
  inputs: Array<{
    quote?: string;
    contextPrefix?: string;
    contextSuffix?: string;
    note?: string;
    color?: ExpertHighlightColor;
  }>
): Promise<ExpertArticleAnnotations> {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error('请至少选择一条批注后再保存');
  }
  const now = new Date().toISOString();
  const created: ExpertAnnotationItem[] = [];
  for (const raw of inputs.slice(0, 30)) {
    const quote = (raw.quote || '').trim().slice(0, 1200);
    const note = (raw.note || '').trim().slice(0, 4000);
    if (!quote && !note) continue;
    created.push({
      id: `ann-${crypto.randomBytes(4).toString('hex')}`,
      quote,
      contextPrefix: (raw.contextPrefix || '').slice(-48) || undefined,
      contextSuffix: (raw.contextSuffix || '').slice(0, 48) || undefined,
      note,
      color: normalizeHighlightColor(raw.color),
      createdAt: now,
      updatedAt: now,
    });
  }
  if (created.length === 0) {
    throw new Error('选中的条目均为空，无法保存');
  }
  return mutateArticleAnnotations(articleId, (cur) => {
    // Keep the chosen order at the top of the annotation list
    cur.items.unshift(...created);
  });
}

// ---------------- AI Reading Assist (Human-in-the-loop Highlights & Summary) ----------------
const MAX_AI_ARTICLE_CHARS = 24_000;

/**
 * Strips Markdown formatting into clean rendered prose text so LLM quotes
 * align accurately with DOM text rendered by MarkdownView.
 */
export function stripMarkdownToPlainText(markdown: string): string {
  const lines = (markdown || '').replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let inCode = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(rawLine);
      continue;
    }
    if (!trimmed) {
      out.push('');
      continue;
    }
    // Skip standalone images & horizontal rules
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) continue;
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) continue;

    let clean = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^([-*]|\d+\.)\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .trim();

    if (clean) out.push(clean);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function truncateArticleForAi(plainText: string): { text: string; truncated: boolean } {
  if (plainText.length <= MAX_AI_ARTICLE_CHARS) {
    return { text: plainText, truncated: false };
  }
  const headLen = Math.floor(MAX_AI_ARTICLE_CHARS * 0.72);
  const tailLen = MAX_AI_ARTICLE_CHARS - headLen - 60;
  const head = plainText.slice(0, headLen);
  const tail = plainText.slice(-tailLen);
  return {
    text: `${head}\n\n[... 中间部分内容因篇幅过长已略去 ...]\n\n${tail}`,
    truncated: true,
  };
}

export function normalizeAiHighlightCandidates(
  rawItems: unknown,
  plainText: string,
  existingItems: ExpertAnnotationItem[] = []
): ExpertAiHighlightCandidate[] {
  if (!Array.isArray(rawItems)) return [];
  const seenQuotes = new Set<string>();
  const existingNormQuotes = existingItems
    .map((x) => x.quote.replace(/\s+/g, ' ').trim())
    .filter((q) => q.length >= 4);

  const out: ExpertAiHighlightCandidate[] = [];
  for (let i = 0; i < rawItems.length && out.length < 10; i += 1) {
    const raw = rawItems[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') continue;
    const rawQuote = typeof raw.quote === 'string' ? raw.quote.replace(/\s+/g, ' ').trim() : '';
    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 800) : '';
    if (!rawQuote || rawQuote.length < 4) continue;

    const quote = rawQuote.slice(0, 600);
    const dedupKey = quote.toLowerCase();
    if (seenQuotes.has(dedupKey)) continue;
    seenQuotes.add(dedupKey);

    const span = findQuoteMatchSpan(plainText, quote);
    let contextPrefix: string | undefined;
    let contextSuffix: string | undefined;
    let matchedQuote = quote;
    if (span) {
      matchedQuote = plainText.slice(span.start, span.end).replace(/\s+/g, ' ').trim() || quote;
      const pre = plainText.slice(Math.max(0, span.start - 40), span.start).replace(/\s+/g, ' ').trim();
      const suf = plainText.slice(span.end, Math.min(plainText.length, span.end + 40)).replace(/\s+/g, ' ').trim();
      if (pre) contextPrefix = pre.slice(-40);
      if (suf) contextSuffix = suf.slice(0, 40);
    }

    const normMatched = matchedQuote.replace(/\s+/g, ' ').trim();
    const alreadyAnnotated = existingNormQuotes.some(
      (eq) => eq === normMatched || eq.includes(normMatched) || normMatched.includes(eq)
    );

    out.push({
      tempId: `ai-hl-${i + 1}-${crypto.randomBytes(2).toString('hex')}`,
      quote: matchedQuote,
      contextPrefix,
      contextSuffix,
      note,
      color: normalizeHighlightColor(raw.color),
      matchedInSource: Boolean(span),
      alreadyAnnotated,
    });
  }
  return out;
}

export function normalizeAiSummaryResult(raw: unknown): ExpertAiSummaryResult {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const oneLiner = typeof obj.oneLiner === 'string' ? obj.oneLiner.trim().slice(0, 400) : '';
  const cleanList = (val: unknown, max: number): string[] => {
    if (!Array.isArray(val)) return [];
    const seen = new Set<string>();
    const res: string[] = [];
    for (const item of val) {
      const s = typeof item === 'string' ? item.replace(/^[-•*\d.\s]+/, '').trim() : '';
      if (!s || seen.has(s)) continue;
      seen.add(s);
      res.push(s.slice(0, 400));
      if (res.length >= max) break;
    }
    return res;
  };
  return {
    oneLiner,
    keyPoints: cleanList(obj.keyPoints, 8),
    actionItems: cleanList(obj.actionItems, 6),
  };
}

export async function generateArticleAiHighlights(
  articleId: string,
  options?: { model?: DeepSeekModelId }
): Promise<ExpertAiHighlightsResponse> {
  const [detail, existing] = await Promise.all([
    getExpertArticleDetail(articleId),
    getArticleAnnotations(articleId),
  ]);
  if (!detail) {
    throw new Error('未找到对应的专家文章');
  }
  const plainText = stripMarkdownToPlainText(detail.content);
  if (plainText.length < 20) {
    throw new Error('文章正文过短，无法提炼重点');
  }

  const { text: excerpt, truncated } = truncateArticleForAi(plainText);
  const systemPrompt = [
    '你是一位资深精读教练。请从用户提供的专家文章中提炼 5～8 处最值得划线的关键原句，并附简短中文批注。',
    '严格要求：',
    '1. quote 字段必须是文章正文中【逐字连续出现】的原句片段（12～140 字），严禁改写、翻译、合并跨段内容或加省略号，以便系统在原文中精确高亮定位。',
    '2. color 必须从以下四个枚举值中按语义选择：',
    '   - "yellow"：核心观点 / 关键结论（重点）',
    '   - "green"：具体做法 / 工具 / 可落地方法（实操）',
    '   - "blue"：底层心智模型 / 反直觉洞察（思考）',
    '   - "pink"：边界条件 / 局限 / 值得验证的争议点（疑问）',
    '3. note 字段用中文写 1～2 句精炼批注（说明为什么重要或如何迁移复用，不超过 90 字）。如果原文是英文，note 请用中文解读。',
    '4. 必须严格输出合法 JSON 对象，格式为：',
    '{"highlights":[{"quote":"原文逐字片段","note":"中文精炼批注","color":"yellow"}]}',
  ].join('\n');

  const userPrompt = [
    `文章标题：${detail.title}`,
    detail.sourceAuthor ? `作者/来源：${detail.sourceAuthor}` : '',
    '',
    '文章正文：',
    excerpt,
  ]
    .filter(Boolean)
    .join('\n');

  const { data, usage, model } = await callDeepSeekJson<{ highlights?: unknown[] }>({
    systemPrompt,
    userPrompt,
    model: options?.model,
    maxTokens: 2000,
    temperature: 0.2,
  });

  const candidates = normalizeAiHighlightCandidates(data.highlights, plainText, existing.items);
  if (candidates.length === 0) {
    throw new Error('AI 未能提取出有效的划重点候选，请重试');
  }

  return {
    articleId,
    model,
    usage,
    candidates,
    truncated,
  };
}

export async function generateArticleAiSummary(
  articleId: string,
  options?: { model?: DeepSeekModelId }
): Promise<ExpertAiSummaryResponse> {
  const detail = await getExpertArticleDetail(articleId);
  if (!detail) {
    throw new Error('未找到对应的专家文章');
  }
  const plainText = stripMarkdownToPlainText(detail.content);
  if (plainText.length < 20) {
    throw new Error('文章正文过短，无法生成概括');
  }

  const { text: excerpt, truncated } = truncateArticleForAi(plainText);
  const systemPrompt = [
    '你是一位资深知识管理与技术阅读助手。请用清晰、克制、信息密度高的中文对文章进行结构化概括，供读者勾选确认后沉淀到「阅读心得」。',
    '要求：',
    '1. oneLiner：1～2 句话讲清整篇文章的核心论点与价值（不要套话）。',
    '2. keyPoints：4～6 条文章核心要点，每条 1～2 句，优先保留关键数据、具体机制和反常识结论。',
    '3. actionItems：2～4 条可直接迁移到个人工作流或项目的落地启发/行动建议。',
    '4. 无论原文是中文还是英文，均使用简体中文输出（专业术语可保留英文原词）。',
    '5. 必须严格输出合法 JSON 对象，格式为：',
    '{"oneLiner":"...","keyPoints":["..."],"actionItems":["..."]}',
  ].join('\n');

  const userPrompt = [
    `文章标题：${detail.title}`,
    detail.sourceAuthor ? `作者/来源：${detail.sourceAuthor}` : '',
    '',
    '文章正文：',
    excerpt,
  ]
    .filter(Boolean)
    .join('\n');

  const { data, usage, model } = await callDeepSeekJson<Record<string, unknown>>({
    systemPrompt,
    userPrompt,
    model: options?.model,
    maxTokens: 1800,
    temperature: 0.25,
  });

  const summary = normalizeAiSummaryResult(data);
  if (!summary.oneLiner && summary.keyPoints.length === 0 && summary.actionItems.length === 0) {
    throw new Error('AI 未能生成有效的文章概括，请重试');
  }

  return {
    articleId,
    model,
    usage,
    summary,
    truncated,
  };
}

// ---------------- Expert Digital Brain RAG & Per-Expert Q&A ----------------
const EXPERT_STOP_WORDS = new Set([
  '的', '了', '吗', '呢', '吧', '啊', '和', '与', '在', '是', '有', '我', '你', '他', '她', '帮', '请', '一下', '什么', '怎么', '哪些', '如何', '可以', '这个', '那个', '请问', '关于', '说说', '讲讲', '怎么看', '怎么说', '如何看待', '专家', '专家团',
  'the', 'and', 'for', 'with', 'how', 'what', 'which', 'are', 'is', 'my', 'me', 'you', 'about',
]);

function extractExpertQueryTerms(query: string): string[] {
  const lower = query.toLowerCase();
  const terms = new Set<string>();

  const enMatches = lower.match(/[a-z0-9][a-z0-9._-]{1,}/g) ?? [];
  for (const t of enMatches) {
    if (!EXPERT_STOP_WORDS.has(t)) terms.add(t);
  }

  const zhRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of zhRuns) {
    if (run.length <= 6 && !EXPERT_STOP_WORDS.has(run)) terms.add(run);
    for (let i = 0; i < run.length - 1; i += 1) {
      const bg = run.slice(i, i + 2);
      if (!EXPERT_STOP_WORDS.has(bg)) terms.add(bg);
    }
  }
  return Array.from(terms).slice(0, 36);
}

export interface ExpertMentionParseResult {
  mode: 'none' | 'all_experts' | 'specific';
  expertIds: string[];
  labels: Array<{ id: string; name: string; isAll?: boolean }>;
  cleanedQuery: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses @专家团 / @全部专家 / @<专家名> / @<handle> mentions in a user query.
 */
export function parseExpertMentions(
  message: string,
  experts: ExpertProfile[]
): ExpertMentionParseResult {
  const raw = message.trim();
  if (!raw || !raw.includes('@')) {
    return { mode: 'none', expertIds: [], labels: [], cleanedQuery: raw };
  }

  let cleaned = raw;
  const allRe = /@(?:专家团|全部专家|所有专家|专家智库)(?=\s|$|[，。！？,.:：；;])/gi;
  const matchedAll = allRe.test(raw);
  if (matchedAll) {
    cleaned = cleaned.replace(allRe, ' ');
    return {
      mode: 'all_experts',
      expertIds: experts.map((e) => e.id),
      labels: [{ id: '__all_experts__', name: '专家团', isAll: true }],
      cleanedQuery: cleaned.replace(/\s+/g, ' ').trim() || raw,
    };
  }

  // Sort longer names first so "@Dan Koe" matches before a shorter prefix
  const sortedExperts = [...experts].sort((a, b) => b.name.length - a.name.length);
  const matchedIds = new Set<string>();
  const labels: Array<{ id: string; name: string }> = [];

  for (const exp of sortedExperts) {
    const aliases: string[] = [];
    if (exp.name.trim()) aliases.push(exp.name.trim());
    const compactName = exp.name.replace(/\s+/g, '');
    if (compactName && compactName !== exp.name.trim()) aliases.push(compactName);
    const bareHandle = (exp.handle || '').replace(/^@+/, '').trim();
    if (bareHandle) aliases.push(bareHandle);

    let hit = false;
    for (const alias of aliases) {
      const re = new RegExp(`@${escapeRegExp(alias)}(?=[\\s，。！？,.:：；;？!]|$)`, 'gi');
      if (re.test(cleaned)) {
        cleaned = cleaned.replace(re, ' ');
        hit = true;
      }
    }
    if (hit && !matchedIds.has(exp.id)) {
      matchedIds.add(exp.id);
      labels.push({ id: exp.id, name: exp.name });
    }
  }

  if (matchedIds.size === 0) {
    return { mode: 'none', expertIds: [], labels: [], cleanedQuery: raw };
  }

  return {
    mode: 'specific',
    expertIds: Array.from(matchedIds),
    labels,
    cleanedQuery: cleaned.replace(/\s+/g, ' ').trim() || raw,
  };
}

export function splitMarkdownIntoChunks(
  markdown: string,
  targetChars = 560
): Array<{ heading: string; text: string }> {
  const lines = (markdown || '').replace(/\r/g, '').split('\n');
  const chunks: Array<{ heading: string; text: string }> = [];
  let currentHeading = '';
  let buf: string[] = [];
  let bufLen = 0;

  const flush = () => {
    const text = buf.join('\n').trim();
    if (text.length >= 8) {
      chunks.push({ heading: currentHeading, text: text.slice(0, targetChars + 260) });
    }
    buf = [];
    bufLen = 0;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) continue;
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) continue;
    if (/^原文链接[:：]\s*https?:\/\//.test(trimmed)) continue;

    const hMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      if (bufLen >= 8) flush();
      currentHeading = hMatch[1].replace(/\*\*/g, '').trim();
      continue;
    }

    const clean = trimmed
      .replace(/^>\s?/, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    if (!clean) continue;

    if (bufLen > 0 && bufLen + clean.length > targetChars) {
      flush();
    }
    buf.push(clean);
    bufLen += clean.length + 1;
  }
  flush();
  return chunks;
}

export interface ExpertCorpusDoc {
  article: ExpertArticleMeta;
  expertName: string;
  content: string;
  summaryNote: string;
  annotationSnippets: string[];
}

export interface RetrievedExpertPassage {
  expertId: string;
  expertName: string;
  articleId: string;
  title: string;
  heading: string;
  text: string;
  score: number;
  isPersonalNote?: boolean;
}

/**
 * Two-stage local RAG over expert articles + user annotations:
 * 1) Document coarse ranking (balanced across experts when multiple experts are queried)
 * 2) Paragraph/chunk fine ranking to pull high-density verbatim passages
 */
export function retrieveExpertPassages(options: {
  query: string;
  docs: ExpertCorpusDoc[];
  perExpertBalance?: boolean;
  maxPassages?: number;
  maxTotalChars?: number;
}): {
  passages: RetrievedExpertPassage[];
  citations: ExpertChatCitation[];
} {
  const maxPassages = options.maxPassages ?? 8;
  const maxTotalChars = options.maxTotalChars ?? 5200;
  const terms = extractExpertQueryTerms(options.query);

  // Stage 1: score each document
  const docScored = options.docs.map((doc) => {
    const titleLow = doc.article.title.toLowerCase();
    const tagsLow = doc.article.tags.join(' ').toLowerCase();
    const contentLow = doc.content.toLowerCase();
    const notesLow = `${doc.summaryNote} ${doc.annotationSnippets.join(' ')}`.toLowerCase();

    let score = doc.article.pinned ? 1.5 : 0;
    if (doc.article.kind === 'knowledge' || doc.article.kind === 'prompt') {
      score += 1.2;
    }
    let matchedDistinct = 0;

    for (const term of terms) {
      const w = term.length >= 3 ? 2 : 1;
      let hit = false;
      if (titleLow.includes(term)) {
        score += 6 * w;
        hit = true;
      }
      if (tagsLow.includes(term)) {
        score += 4 * w;
        hit = true;
      }
      if (notesLow.includes(term)) {
        score += 3.5 * w;
        hit = true;
      }
      if (contentLow.includes(term)) {
        score += 1.5 * w;
        hit = true;
      }
      if (hit) matchedDistinct += 1;
    }
    score += matchedDistinct * 1.8;
    return { doc, score, matchedDistinct };
  });

  docScored.sort((a, b) => b.score - a.score);

  // Pick top candidate docs (balanced per expert if multi-expert roundtable)
  let topDocs: Array<{ doc: ExpertCorpusDoc; score: number }> = [];
  if (options.perExpertBalance) {
    const byExp = new Map<string, Array<{ doc: ExpertCorpusDoc; score: number }>>();
    for (const entry of docScored) {
      const eid = entry.doc.article.expertId;
      const arr = byExp.get(eid) ?? [];
      if (arr.length < 6) {
        arr.push(entry);
        byExp.set(eid, arr);
      }
    }
    const lists = Array.from(byExp.values());
    for (let round = 0; round < 6; round += 1) {
      for (const arr of lists) {
        if (arr[round]) topDocs.push(arr[round]);
      }
    }
    topDocs = topDocs.slice(0, 14);
  } else {
    topDocs = docScored.slice(0, 12);
  }

  // Stage 2: score chunks inside top docs (plus user summaryNote / highlights)
  const chunkCandidates: RetrievedExpertPassage[] = [];
  for (const { doc, score: docScore } of topDocs) {
    const baseBonus = Math.min(8, docScore * 0.12);

    if (doc.summaryNote.trim()) {
      const low = doc.summaryNote.toLowerCase();
      let s = 3 + baseBonus;
      for (const term of terms) {
        if (low.includes(term)) s += term.length >= 3 ? 4 : 2;
      }
      chunkCandidates.push({
        expertId: doc.article.expertId,
        expertName: doc.expertName,
        articleId: doc.article.id,
        title: doc.article.title,
        heading: '用户的阅读心得',
        text: doc.summaryNote.slice(0, 620),
        score: s,
        isPersonalNote: true,
      });
    }

    if (doc.annotationSnippets.length > 0) {
      const joined = doc.annotationSnippets.join('\n');
      const low = joined.toLowerCase();
      let hitCount = 0;
      let s = 2 + baseBonus;
      for (const term of terms) {
        if (low.includes(term)) {
          s += term.length >= 3 ? 3.5 : 1.8;
          hitCount += 1;
        }
      }
      if (hitCount > 0 || terms.length === 0) {
        chunkCandidates.push({
          expertId: doc.article.expertId,
          expertName: doc.expertName,
          articleId: doc.article.id,
          title: doc.article.title,
          heading: '用户的划词批注',
          text: joined.slice(0, 560),
          score: s,
          isPersonalNote: true,
        });
      }
    }

    const chunks = splitMarkdownIntoChunks(doc.content, 560);
    for (let ci = 0; ci < chunks.length; ci += 1) {
      const ch = chunks[ci];
      const textLow = ch.text.toLowerCase();
      const headLow = ch.heading.toLowerCase();
      let s = baseBonus + (ci === 0 ? 0.6 : 0);
      let hits = 0;
      for (const term of terms) {
        const w = term.length >= 3 ? 2 : 1;
        let matched = false;
        if (headLow.includes(term)) {
          s += 4 * w;
          matched = true;
        }
        if (textLow.includes(term)) {
          s += 2.2 * w;
          matched = true;
        }
        if (matched) hits += 1;
      }
      if (hits > 0 || terms.length === 0 || ci === 0) {
        s += hits * 2;
        chunkCandidates.push({
          expertId: doc.article.expertId,
          expertName: doc.expertName,
          articleId: doc.article.id,
          title: doc.article.title,
          heading: ch.heading,
          text: ch.text,
          score: s,
        });
      }
    }
  }

  chunkCandidates.sort((a, b) => b.score - a.score);

  // Select diverse passages (at most 2 passages per article, balanced across experts if requested)
  const selected: RetrievedExpertPassage[] = [];
  const perArticleCount = new Map<string, number>();
  const perExpertCount = new Map<string, number>();
  const expertCountTotal = new Set(options.docs.map((d) => d.article.expertId)).size;
  const maxPerExpert =
    options.perExpertBalance && expertCountTotal > 1
      ? Math.max(2, Math.ceil(maxPassages / expertCountTotal))
      : maxPassages;

  let usedChars = 0;
  for (const cand of chunkCandidates) {
    if (selected.length >= maxPassages) break;
    if ((perArticleCount.get(cand.articleId) || 0) >= 2) continue;
    if ((perExpertCount.get(cand.expertId) || 0) >= maxPerExpert) continue;
    if (usedChars + cand.text.length > maxTotalChars && selected.length >= 2) continue;

    selected.push(cand);
    usedChars += cand.text.length;
    perArticleCount.set(cand.articleId, (perArticleCount.get(cand.articleId) || 0) + 1);
    perExpertCount.set(cand.expertId, (perExpertCount.get(cand.expertId) || 0) + 1);
  }

  // Fallback pass if perExpert cap left room unused
  if (selected.length < maxPassages) {
    for (const cand of chunkCandidates) {
      if (selected.length >= maxPassages) break;
      if (selected.includes(cand)) continue;
      if ((perArticleCount.get(cand.articleId) || 0) >= 2) continue;
      if (usedChars + cand.text.length > maxTotalChars && selected.length >= 2) continue;
      selected.push(cand);
      usedChars += cand.text.length;
      perArticleCount.set(cand.articleId, (perArticleCount.get(cand.articleId) || 0) + 1);
    }
  }

  const citations: ExpertChatCitation[] = [];
  const seenArt = new Set<string>();
  for (const p of selected) {
    if (seenArt.has(p.articleId)) continue;
    seenArt.add(p.articleId);
    citations.push({
      articleId: p.articleId,
      expertId: p.expertId,
      expertName: p.expertName,
      title: p.title,
      snippet: p.text.slice(0, 90),
    });
  }

  return { passages: selected, citations };
}

async function loadExpertCorpusDocs(targetExpertIds?: string[]): Promise<{
  experts: ExpertProfile[];
  docs: ExpertCorpusDoc[];
}> {
  const idx = await readIndex();
  const targetSet =
    targetExpertIds && targetExpertIds.length > 0 ? new Set(targetExpertIds) : null;
  const experts = targetSet
    ? idx.experts.filter((e) => targetSet.has(e.id))
    : idx.experts;
  const expertNameById = new Map(experts.map((e) => [e.id, e.name]));

  const relevantArticles = idx.articles.filter((a) => expertNameById.has(a.expertId));

  const docs = await Promise.all(
    relevantArticles.map(async (article) => {
      const [content, ann] = await Promise.all([
        fs.readFile(article.filePath, 'utf-8').catch(() => ''),
        getArticleAnnotations(article.id),
      ]);
      const annotationSnippets = ann.items
        .slice(0, 12)
        .map((it) => {
          const q = it.quote ? `「${it.quote.slice(0, 120)}」` : '';
          const n = it.note ? `批注：${it.note.slice(0, 160)}` : '';
          return [q, n].filter(Boolean).join(' ');
        })
        .filter(Boolean);
      return {
        article,
        expertName: expertNameById.get(article.expertId) || '专家',
        content,
        summaryNote: ann.summaryNote || '',
        annotationSnippets,
      };
    })
  );

  return { experts, docs };
}

// ---------------- Commercial-Grade SQLite Hybrid RAG Orchestration ----------------
function buildRagCorpusLoader() {
  return async () => {
    const idx = await readIndex();
    const contentCache = new Map<string, string>();
    const readContentCached = async (art: ExpertArticleMeta): Promise<string> => {
      if (contentCache.has(art.id)) return contentCache.get(art.id)!;
      const c = await fs.readFile(art.filePath, 'utf-8').catch(() => '');
      contentCache.set(art.id, c);
      return c;
    };
    return {
      experts: idx.experts,
      articles: idx.articles,
      prepareOcr: async (onProgress: (msg: string) => void) => {
        const allContents = await Promise.all(idx.articles.map((a) => readContentCached(a)));
        return ensureOcrForMarkdowns(allContents, { onProgress });
      },
      readArticle: async (art: ExpertArticleMeta) => {
        const [content, annotations] = await Promise.all([
          readContentCached(art),
          getArticleAnnotations(art.id),
        ]);
        return { content, annotations };
      },
    };
  };
}

export function scheduleSingleArticleRagSync(articleId: string): void {
  expertRagEngine.enqueueSingleTask(async () => {
    const idx = await readIndex();
    const article = idx.articles.find((a) => a.id === articleId);
    if (!article) {
      expertRagEngine.removeArticle(articleId);
      return;
    }
    const expert = idx.experts.find((e) => e.id === article.expertId);
    if (!expert) return;
    const [content, annotations] = await Promise.all([
      fs.readFile(article.filePath, 'utf-8').catch(() => ''),
      getArticleAnnotations(article.id),
    ]);
    const imageOcrMap = await ensureOcrForMarkdowns([content]).catch(() => ({}));
    await expertRagEngine.indexArticle(
      { article, expertName: expert.name, content, annotations, imageOcrMap },
      { withEmbeddings: true }
    );
  });
}

export async function getExpertRagStatus(): Promise<ExpertRagIndexStatus> {
  const idx = await readIndex();
  return expertRagEngine.getStatus(idx.articles.length);
}

export async function triggerExpertRagSync(options?: {
  force?: boolean;
  withEmbeddings?: boolean;
  background?: boolean;
}): Promise<ExpertRagIndexStatus> {
  const promise = expertRagEngine.enqueueFullSync(buildRagCorpusLoader(), {
    force: options?.force,
    withEmbeddings: options?.withEmbeddings !== false,
  });
  if (options?.background) {
    void promise;
    return getExpertRagStatus();
  }
  return promise;
}

let warmupScheduled = false;
export function scheduleBackgroundRagWarmup(): void {
  if (warmupScheduled) return;
  warmupScheduled = true;
  const timer = setTimeout(() => {
    void triggerExpertRagSync({ force: false, withEmbeddings: true, background: true });
  }, 2500);
  timer.unref?.();
}

/**
 * Ensures SQLite FTS5 index is populated before first query if DB is empty (fast FTS5 pass < 1s),
 * then triggers background embedding backfill if Ollama/provider is available.
 */
async function ensureRagIndexReadyForQuery(): Promise<void> {
  const idx = await readIndex();
  if (idx.articles.length === 0) return;
  const st = await expertRagEngine.getStatus(idx.articles.length);
  if (st.indexedDocs === 0 && !st.indexing) {
    await expertRagEngine.enqueueFullSync(buildRagCorpusLoader(), {
      force: false,
      withEmbeddings: false,
    });
    void triggerExpertRagSync({ force: false, withEmbeddings: true, background: true });
  } else if (st.indexedDocs < idx.articles.length && !st.indexing) {
    void triggerExpertRagSync({ force: false, withEmbeddings: true, background: true });
  }
}

/**
 * Shared RAG entry point used by Global AI Assistant (both normal experts scope and @expert mentions)
 * and Per-Expert Digital Brain Q&A. Backed by SQLite FTS5 BM25 + Vector Cosine RRF Hybrid Search.
 */
export async function searchExpertsForGlobalAssistant(options: {
  query: string;
  targetExpertIds?: string[];
  perExpertBalance?: boolean;
  maxPassages?: number;
  maxTotalChars?: number;
  boostArticleIds?: string[];
}): Promise<{
  experts: ExpertProfile[];
  passages: RetrievedExpertPassage[];
  chunkIds: string[];
  citations: ExpertChatCitation[];
  formattedContext: string;
  retrievalMeta: ExpertRetrievalMeta;
}> {
  const idx = await readIndex();
  const targetSet =
    options.targetExpertIds && options.targetExpertIds.length > 0
      ? new Set(options.targetExpertIds)
      : null;
  const experts = targetSet ? idx.experts.filter((e) => targetSet.has(e.id)) : idx.experts;

  if (experts.length === 0 || idx.articles.length === 0) {
    return {
      experts,
      passages: [],
      chunkIds: [],
      citations: [],
      formattedContext: '',
      retrievalMeta: {
        mode: 'fts5_only',
        latencyMs: 0,
        scannedDocs: 0,
        candidateChunks: 0,
        selectedPassages: 0,
        ftsHits: 0,
        vectorHits: 0,
      },
    };
  }

  await ensureRagIndexReadyForQuery();

  const res = await expertRagEngine.search({
    query: options.query,
    targetExpertIds: experts.map((e) => e.id),
    perExpertBalance: options.perExpertBalance ?? experts.length > 1,
    maxPassages: options.maxPassages ?? (experts.length > 1 ? 10 : 8),
    maxTotalChars: options.maxTotalChars ?? 6000,
    boostArticleIds: options.boostArticleIds,
  });

  const passages: RetrievedExpertPassage[] = res.passages.map((p) => ({
    articleId: p.articleId,
    expertId: p.expertId,
    expertName: p.expertName,
    title: p.title,
    heading: p.heading,
    text: p.text,
    score: p.score,
  }));

  const formattedContext = passages
    .map((p, i) => {
      const loc = p.heading ? ` · ${p.heading}` : '';
      return `[片段${i + 1} | 专家:${p.expertName} | 《${p.title}》${loc}]\n${p.text}`;
    })
    .join('\n\n');

  return {
    experts,
    passages,
    chunkIds: res.passages.map((p) => p.chunkId),
    citations: res.citations,
    formattedContext,
    retrievalMeta: res.meta,
  };
}

/**
 * Builds read-only local knowledge-base tools for Agentic RAG (DeepSeek Function Calling).
 * Strictly scoped to allowedExpertIds (and optional lockedArticleId), deduplicating chunks already sent.
 */
export function createExpertAgenticToolset(options: {
  allowedExpertIds: string[];
  lockedArticleId?: string;
  initialChunkIds?: string[];
  initialCitations?: ExpertChatCitation[];
  ragEngine?: typeof expertRagEngine;
  onToolStep?: (step: ExpertAgenticStep) => void;
  onCitationsUpdated?: (citations: ExpertChatCitation[]) => void;
}): {
  tools: DeepSeekToolDefinition[];
  executeTool: (call: { id: string; name: string; argumentsJson: string }) => Promise<string>;
  getSteps: () => ExpertAgenticStep[];
  getCitations: () => ExpertChatCitation[];
  getAddedPassageCount: () => number;
} {
  const engine = options.ragEngine ?? expertRagEngine;
  const seenChunkIds = new Set<string>(options.initialChunkIds || []);
  const citations: ExpertChatCitation[] = [...(options.initialCitations || [])];
  const seenArticleIds = new Set<string>(citations.map((c) => c.articleId));
  const steps: ExpertAgenticStep[] = [];
  let addedPassageCount = 0;

  const mergeCitations = (incoming: ExpertChatCitation[]) => {
    let changed = false;
    for (const c of incoming) {
      if (!c.articleId || seenArticleIds.has(c.articleId)) continue;
      seenArticleIds.add(c.articleId);
      citations.push(c);
      changed = true;
    }
    if (changed) {
      options.onCitationsUpdated?.(citations.slice(0, 8));
    }
  };

  const tools: DeepSeekToolDefinition[] = [
    {
      type: 'function',
      function: {
        name: 'search_expert_kb',
        description:
          '用新的关键词或换一种表述在本机专家知识库中做二次混合检索（自动排除首轮已看过的片段）。仅当首轮证据不足、缺失关键事实或需要两跳追查时调用。',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: '新的中文或英文检索词（精炼具体，不要重复整句废话）',
            },
            articleId: {
              type: 'string',
              description: '可选：限定只在某一篇文章内检索（从目录地图中看到的 articleId）',
            },
          },
          required: ['query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_article_section',
        description:
          '按文章 articleId 和章节关键词直接读取该章节的完整连续原文（含配图 OCR 表格与真实链接）。适合看到目录地图里有相关章节、或首轮片段被截断时使用。',
        parameters: {
          type: 'object',
          properties: {
            articleId: {
              type: 'string',
              description: '目录地图或引用中的文章 ID（如 art-15eefcb0）',
            },
            sectionKeyword: {
              type: 'string',
              description: '章节名或核心关键词（如「第五章」「真实团队」「5.4」「倒金字塔」）',
            },
          },
          required: ['articleId', 'sectionKeyword'],
        },
      },
    },
  ];

  if (!options.lockedArticleId) {
    tools.push({
      type: 'function',
      function: {
        name: 'list_expert_articles',
        description:
          '按主题关键词或标签浏览该专家收录的文章清单（返回 articleId、标题与主要章节名）。适合盘点类问题或海量文章专家定位目标文章时使用。',
        parameters: {
          type: 'object',
          properties: {
            keyword: {
              type: 'string',
              description: '可选：按标题/标签/章节名筛选的关键词',
            },
            tag: {
              type: 'string',
              description: '可选：按标签名筛选',
            },
            limit: {
              type: 'number',
              description: '返回条数上限（1~16，默认 10）',
            },
          },
        },
      },
    });
  }

  const executeTool = async (call: {
    id: string;
    name: string;
    argumentsJson: string;
  }): Promise<string> => {
    let args: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(call.argumentsJson || '{}');
      if (parsed && typeof parsed === 'object') args = parsed as Record<string, unknown>;
    } catch {
      args = {};
    }

    const t0 = performance.now();
    const stepId = call.id || `step-${steps.length + 1}`;

    if (call.name === 'search_expert_kb') {
      const q = String(args.query || '').trim();
      const targetArt = options.lockedArticleId || String(args.articleId || '').trim() || undefined;
      const step: ExpertAgenticStep = {
        id: stepId,
        tool: 'search_expert_kb',
        label: q ? `自主补搜：「${q.slice(0, 26)}${q.length > 26 ? '…' : ''}」` : '自主补搜知识库',
        detail: targetArt ? `限定文章 ${targetArt}` : undefined,
        status: 'running',
      };
      steps.push(step);
      options.onToolStep?.({ ...step });

      if (!q) {
        step.status = 'done';
        step.latencyMs = Math.max(1, Math.round(performance.now() - t0));
        step.addedPassages = 0;
        options.onToolStep?.({ ...step });
        return '缺少有效的 query 检索词。';
      }

      const res = await engine.search({
        query: q,
        targetExpertIds: options.allowedExpertIds,
        targetArticleId: targetArt,
        perExpertBalance: !targetArt && options.allowedExpertIds.length > 1,
        maxPassages: 8,
        maxTotalChars: 4800,
      });

      const fresh = res.passages.filter((p) => !seenChunkIds.has(p.chunkId)).slice(0, 6);
      for (const p of fresh) seenChunkIds.add(p.chunkId);
      addedPassageCount += fresh.length;
      mergeCitations(res.citations);

      step.status = 'done';
      step.latencyMs = Math.max(1, Math.round(performance.now() - t0));
      step.addedPassages = fresh.length;
      options.onToolStep?.({ ...step });

      if (fresh.length === 0) {
        return `针对「${q}」未找到首轮片段之外的新增段落（已覆盖该方向主要内容）。`;
      }
      return fresh
        .map((p, idx) => {
          const loc = p.heading ? ` · ${p.heading}` : '';
          return `[补搜片段${idx + 1} | ${p.articleId} | 《${p.title}》${loc}]\n${p.text}`;
        })
        .join('\n\n');
    }

    if (call.name === 'read_article_section') {
      const artId = options.lockedArticleId || String(args.articleId || '').trim();
      const secKw = String(args.sectionKeyword || '').trim();
      const step: ExpertAgenticStep = {
        id: stepId,
        tool: 'read_article_section',
        label: secKw
          ? `精读章节：「${secKw.slice(0, 24)}${secKw.length > 24 ? '…' : ''}」`
          : `精读文章 ${artId}`,
        detail: artId || undefined,
        status: 'running',
      };
      steps.push(step);
      options.onToolStep?.({ ...step });

      const sec = engine.readArticleSection({
        articleId: artId,
        sectionKeyword: secKw,
        allowedExpertIds: options.allowedExpertIds,
        maxChars: 3400,
      });

      step.status = 'done';
      step.latencyMs = Math.max(1, Math.round(performance.now() - t0));
      if (!sec.found || !sec.text) {
        step.addedPassages = 0;
        options.onToolStep?.({ ...step });
        return sec.error || '未找到对应章节。';
      }

      const newChunkCount = (sec.chunkIds || []).filter((id) => !seenChunkIds.has(id)).length;
      for (const id of sec.chunkIds || []) seenChunkIds.add(id);
      addedPassageCount += Math.max(1, newChunkCount);
      if (sec.citation) mergeCitations([sec.citation]);

      step.label = `精读章节：《${(sec.title || '').slice(0, 16)}》· ${(sec.matchedSection || secKw).slice(0, 20)}`;
      step.addedPassages = sec.chunkIds?.length ?? 1;
      options.onToolStep?.({ ...step });

      return `【章节原文 | ${sec.articleId} | 《${sec.title}》 · ${sec.matchedSection}】\n${sec.text}`;
    }

    if (call.name === 'list_expert_articles') {
      const kw = String(args.keyword || '').trim();
      const tag = String(args.tag || '').trim();
      const limit = Number(args.limit) || 10;
      const step: ExpertAgenticStep = {
        id: stepId,
        tool: 'list_expert_articles',
        label: kw
          ? `检索文章目录：「${kw.slice(0, 20)}」`
          : tag
            ? `按标签查目录：「${tag.slice(0, 18)}」`
            : '浏览专家文章目录',
        status: 'running',
      };
      steps.push(step);
      options.onToolStep?.({ ...step });

      const list = engine.listExpertArticles({
        expertIds: options.allowedExpertIds,
        keyword: kw || undefined,
        tag: tag || undefined,
        limit: Math.max(1, Math.min(16, limit)),
      });

      step.status = 'done';
      step.latencyMs = Math.max(1, Math.round(performance.now() - t0));
      step.addedPassages = list.length;
      options.onToolStep?.({ ...step });

      if (list.length === 0) {
        return `未找到匹配「${kw || tag || '全部'}」的文章。`;
      }
      return list
        .map(
          (item, i) =>
            `${i + 1}. [${item.articleId}] 《${item.title}》（${item.expertName} · ${item.chunkCount}块${
              item.tags.length ? ` · 标签:${item.tags.slice(0, 4).join('/')}` : ''
            }）${item.sampleSections.length ? `\n   主要章节：${item.sampleSections.join(' | ')}` : ''}`
        )
        .join('\n');
    }

    return `未知工具：${call.name}`;
  };

  return {
    tools,
    executeTool,
    getSteps: () => steps.map((s) => ({ ...s })),
    getCitations: () => citations.slice(0, 8),
    getAddedPassageCount: () => addedPassageCount,
  };
}

// Persistent per-expert chat sessions in data/experts/chats/<expertId>.json
const SAFE_EXPERT_ID_RE = /^[a-zA-Z0-9_-]{3,40}$/;

function resolveExpertChatPath(expertId: string): string | null {
  const clean = expertId.trim();
  if (!SAFE_EXPERT_ID_RE.test(clean)) return null;
  return path.join(CHATS_DIR, `${clean}.json`);
}

let expertChatWriteQueue: Promise<void> = Promise.resolve();

export async function getExpertChatSession(expertId: string): Promise<ExpertChatSession> {
  const fp = resolveExpertChatPath(expertId);
  const empty: ExpertChatSession = { expertId, messages: [], updatedAt: '' };
  if (!fp) return empty;
  try {
    const raw = await fs.readFile(fp, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ExpertChatSession>;
    return {
      expertId,
      messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-40) : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return empty;
  }
}

async function writeExpertChatSession(session: ExpertChatSession): Promise<ExpertChatSession> {
  const fp = resolveExpertChatPath(session.expertId);
  if (!fp) throw new Error('无效的专家 ID');
  let saved!: ExpertChatSession;
  expertChatWriteQueue = expertChatWriteQueue.then(async () => {
    await ensureDirs();
    const next: ExpertChatSession = {
      expertId: session.expertId,
      messages: session.messages.slice(-40),
      updatedAt: new Date().toISOString(),
    };
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf-8');
    await fs.rename(tmp, fp);
    saved = next;
  });
  await expertChatWriteQueue;
  return saved;
}

export async function clearExpertChatSession(expertId: string): Promise<ExpertChatSession> {
  return writeExpertChatSession({ expertId, messages: [], updatedAt: '' });
}

export async function chatWithExpert(input: {
  expertId: string;
  message: string;
  model?: DeepSeekModelId;
}): Promise<{
  session: ExpertChatSession;
  assistantMessage: ExpertChatMessage;
}> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new Error('请输入要向专家提问的内容');
  }

  const idx = await readIndex();
  const expert = idx.experts.find((e) => e.id === input.expertId);
  if (!expert) {
    throw new Error('未找到对应的专家');
  }

  const session = await getExpertChatSession(expert.id);
  const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
  const { query: retrievalQuery, boostArticleIds } = buildSmartExpertRetrievalQuery(
    trimmed,
    session.messages
  );

  const { passages, citations, formattedContext, retrievalMeta } =
    await searchExpertsForGlobalAssistant({
      query: retrievalQuery,
      targetExpertIds: [expert.id],
      perExpertBalance: false,
      maxPassages: 10,
      maxTotalChars: 8200,
      boostArticleIds,
    });

  const articleCount = idx.articles.filter((a) => a.expertId === expert.id).length;

  const systemPrompt = `你是止水台「专家智库」中收录的专家「${expert.name}」的数字大脑分身（领域：${expert.domain}；简介：${expert.bio || '无'}；标签：${expert.tags.join('、') || '无'}；本地收录资料：${articleCount} 篇）。

请严格遵守以下回答原则：
1. 以「${expert.name}」的核心方法论、思维模型与清晰克制的口吻作答，优先立足下方从本机知识库检索到的原文片段（含配图文字摘录）与用户的个人批注。
2. 提到具体框架、数据、案例或观点时，用《文章标题》自然标明出处；若检索片段中包含工具/Bot 安装或原文 URL，请直接保留为可点击的 Markdown 链接 [名称](URL)，方便用户直接使用。
3. 若知识库原文未直接涉及该问题，坦诚说明“当前收录的资料中未直接提到这一点”，再结合该专家一贯的方法论做合理推演，绝不编造未出现过的数据或原话。
4. 用结构清晰的简体中文 Markdown 输出（结论先行、分点清晰、可落地）。
5. 必须严格返回合法 JSON 对象：
{
  "reply": "Markdown 格式的完整中文回答"
}`;

  const userPrompt = sanitizeForLlm(
    `【从「${expert.name}」本地知识库检索到的相关原文与批注证据（共 ${passages.length} 段）】
${formattedContext || '（暂未检索到直接匹配的原文片段，请基于专家定位如实说明并给出方法论建议）'}

【用户向 ${expert.name} 的提问】
${trimmed}`
  );

  const model = normalizeDeepSeekModel(input.model);
  const { data, usage } = await callDeepSeekMultiTurnJson<{ reply?: string }>({
    systemPrompt,
    history,
    userPrompt,
    model,
    maxTokens: model === 'deepseek-reasoner' ? 4096 : 2200,
  });

  const now = new Date().toISOString();
  const userMsg: ExpertChatMessage = {
    id: `emsg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'user',
    content: trimmed,
    createdAt: now,
  };
  const assistantMessage: ExpertChatMessage = {
    id: `emsg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'assistant',
    content: (data.reply || '抱歉，未能生成有效回复。').trim(),
    createdAt: new Date().toISOString(),
    model,
    citations: citations.slice(0, 6),
    retrievalMeta,
    usage,
  };

  const savedSession = await writeExpertChatSession({
    expertId: expert.id,
    messages: [...session.messages, userMsg, assistantMessage],
    updatedAt: assistantMessage.createdAt,
  });

  return { session: savedSession, assistantMessage };
}

export async function streamChatWithExpert(input: {
  expertId: string;
  message: string;
  model?: DeepSeekModelId;
  signal?: AbortSignal;
  onMeta?: (payload: {
    citations: ExpertChatCitation[];
    retrievalMeta: ExpertRetrievalMeta;
    model: DeepSeekModelId;
  }) => void;
  onToolStep?: (step: ExpertAgenticStep) => void;
  onReasoningDelta?: (delta: string) => void;
  onContentDelta?: (delta: string) => void;
}): Promise<{
  session: ExpertChatSession;
  assistantMessage: ExpertChatMessage | null;
  aborted: boolean;
}> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new Error('请输入要向专家提问的内容');
  }

  const idx = await readIndex();
  const expert = idx.experts.find((e) => e.id === input.expertId);
  if (!expert) {
    throw new Error('未找到对应的专家');
  }

  const session = await getExpertChatSession(expert.id);
  const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
  const { query: retrievalQuery, boostArticleIds } = buildSmartExpertRetrievalQuery(
    trimmed,
    session.messages
  );

  const { passages, chunkIds, citations, formattedContext, retrievalMeta } =
    await searchExpertsForGlobalAssistant({
      query: retrievalQuery,
      targetExpertIds: [expert.id],
      perExpertBalance: false,
      maxPassages: 10,
      maxTotalChars: 8200,
      boostArticleIds,
    });

  const model = normalizeDeepSeekModel(input.model);
  let liveCitations = citations.slice(0, 8);
  const knowledgeMap = expertRagEngine.buildKnowledgeMap({
    expertIds: [expert.id],
    maxChars: 1400,
  });

  const toolset = createExpertAgenticToolset({
    allowedExpertIds: [expert.id],
    initialChunkIds: chunkIds,
    initialCitations: liveCitations,
    onToolStep: input.onToolStep,
    onCitationsUpdated: (updated) => {
      liveCitations = updated;
      input.onMeta?.({
        citations: liveCitations,
        retrievalMeta: {
          ...retrievalMeta,
          selectedPassages: passages.length + toolset.getAddedPassageCount(),
          agenticSteps: toolset.getSteps(),
        },
        model,
      });
    },
  });

  input.onMeta?.({ citations: liveCitations, retrievalMeta, model });

  const articleCount = idx.articles.filter((a) => a.expertId === expert.id).length;

  // Deterministic System Prompt (stable across turns to maximize DeepSeek KV Prefix Cache hits)
  const systemPrompt = `你是止水台「专家智库」中收录的专家「${expert.name}」的数字大脑分身（领域：${expert.domain}；简介：${expert.bio || '无'}；标签：${expert.tags.join('、') || '无'}；本地收录资料：${articleCount} 篇）。

请严格遵守以下回答原则：
1. 以「${expert.name}」的核心方法论、思维模型与清晰克制的口吻作答，优先立足用户消息中提供的本机知识库检索片段（含配图文字摘录）与用户的个人批注。
2. 提到具体框架、数据、案例或观点时，用《文章标题》自然标明出处；若检索片段中包含工具/Bot 安装或原文 URL，请直接保留为可点击的 Markdown 链接 [名称](URL)，方便用户直接使用。
3. **工具补搜原则**：如果本轮已提供的检索片段足够完整回答用户问题，请**直接作答，不要调用工具**；仅当你发现关键事实缺失、需要两跳追查、或下方「目录地图」中存在明显相关但未出现在首轮片段里的章节时，才调用 \`search_expert_kb\`、\`read_article_section\` 或 \`list_expert_articles\` 精准补查（最多 2 轮）。
4. 若经过检索与补查仍未找到直接证据，坦诚说明“当前收录的资料中未直接提到这一点”，再结合该专家一贯的方法论做合理推演，绝不编造未出现过的数据或原话。
5. 直接用结构清晰的简体中文 Markdown 输出（结论先行、分点清晰、可落地），不要输出 JSON 外壳。${
    knowledgeMap ? `\n\n${knowledgeMap}` : ''
  }`;

  const userPrompt = sanitizeForLlm(
    `【从「${expert.name}」本地知识库首轮检索到的相关原文与批注证据（共 ${passages.length} 段）】
${formattedContext || '（暂未检索到直接匹配的原文片段，若目录地图中有相关章节可调用工具查阅，否则如实说明）'}

【用户向 ${expert.name} 的提问】
${trimmed}`
  );

  const streamRes = await streamDeepSeekMultiTurn({
    systemPrompt,
    history,
    userPrompt,
    model,
    maxTokens: model === 'deepseek-reasoner' ? 4096 : 2400,
    signal: input.signal,
    tools: articleCount > 0 ? toolset.tools : undefined,
    maxToolRounds: 2,
    onToolCall: toolset.executeTool,
    onReasoningDelta: input.onReasoningDelta,
    onContentDelta: input.onContentDelta,
  });

  if (streamRes.aborted && !streamRes.content.trim()) {
    return { session, assistantMessage: null, aborted: true };
  }

  const finalSteps = toolset.getSteps();
  const finalMeta: ExpertRetrievalMeta = {
    ...retrievalMeta,
    selectedPassages: passages.length + toolset.getAddedPassageCount(),
    agenticSteps: finalSteps.length > 0 ? finalSteps : undefined,
    historyCompacted: streamRes.historyCompacted || undefined,
  };
  const finalCitations = toolset.getCitations().slice(0, 8);

  const now = new Date().toISOString();
  const userMsg: ExpertChatMessage = {
    id: `emsg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'user',
    content: trimmed,
    createdAt: now,
  };
  const finalContent = streamRes.aborted
    ? `${streamRes.content.trim()}\n\n> *[已手动停止生成]*`
    : streamRes.content.trim() || '抱歉，未能生成有效回复。';
  const assistantMessage: ExpertChatMessage = {
    id: `emsg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'assistant',
    content: finalContent,
    reasoning: streamRes.reasoning || undefined,
    createdAt: new Date().toISOString(),
    model,
    citations: finalCitations,
    retrievalMeta: finalMeta,
    usage: streamRes.usage as AiTokenUsage,
  };

  const savedSession = await writeExpertChatSession({
    expertId: expert.id,
    messages: [...session.messages, userMsg, assistantMessage],
    updatedAt: assistantMessage.createdAt,
  });

  return { session: savedSession, assistantMessage, aborted: streamRes.aborted };
}

// ---------------- Per-Article Immersive Q&A (单篇文章针对性提问) ----------------
export const ARTICLE_FULL_CONTEXT_MAX_CHARS = 14_000;

function resolveArticleChatPath(articleId: string): string | null {
  const clean = articleId.trim();
  if (!SAFE_ARTICLE_ID_RE.test(clean)) return null;
  return path.join(ARTICLE_CHATS_DIR, `${clean}.json`);
}

let articleChatWriteQueue: Promise<void> = Promise.resolve();

export async function getArticleChatSession(
  articleId: string,
  fallbackExpertId = ''
): Promise<ExpertArticleChatSession> {
  const fp = resolveArticleChatPath(articleId);
  const empty: ExpertArticleChatSession = {
    articleId,
    expertId: fallbackExpertId,
    messages: [],
    updatedAt: '',
  };
  if (!fp) return empty;
  try {
    const raw = await fs.readFile(fp, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ExpertArticleChatSession>;
    return {
      articleId,
      expertId: typeof parsed.expertId === 'string' && parsed.expertId ? parsed.expertId : fallbackExpertId,
      messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-40) : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return empty;
  }
}

async function writeArticleChatSession(
  session: ExpertArticleChatSession
): Promise<ExpertArticleChatSession> {
  const fp = resolveArticleChatPath(session.articleId);
  if (!fp) throw new Error('无效的文章 ID');
  let saved!: ExpertArticleChatSession;
  articleChatWriteQueue = articleChatWriteQueue.then(async () => {
    await ensureDirs();
    const next: ExpertArticleChatSession = {
      articleId: session.articleId,
      expertId: session.expertId,
      messages: session.messages.slice(-40),
      updatedAt: new Date().toISOString(),
    };
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf-8');
    await fs.rename(tmp, fp);
    saved = next;
  });
  await articleChatWriteQueue;
  return saved;
}

export async function clearArticleChatSession(
  articleId: string,
  fallbackExpertId = ''
): Promise<ExpertArticleChatSession> {
  return writeArticleChatSession({
    articleId,
    expertId: fallbackExpertId,
    messages: [],
    updatedAt: '',
  });
}

function formatPersonalNotesForArticleQa(annotations: ExpertArticleAnnotations): string {
  const parts: string[] = [];
  if (annotations.summaryNote?.trim()) {
    parts.push(`【用户的阅读心得】\n${annotations.summaryNote.trim().slice(0, 1800)}`);
  }
  if (annotations.items.length > 0) {
    const lines = annotations.items.slice(0, 16).map((it, idx) => {
      const q = it.quote ? `「${it.quote.slice(0, 140)}」` : '';
      const n = it.note ? `批注：${it.note.slice(0, 220)}` : '';
      return `${idx + 1}. ${[q, n].filter(Boolean).join(' — ')}`;
    });
    parts.push(`【用户的划词与批注（共 ${annotations.items.length} 条）】\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

export async function buildArticleQaContext(options: {
  article: ExpertArticleDetail;
  expert: ExpertProfile;
  annotations: ExpertArticleAnnotations;
  query: string;
  quotedText?: string;
  includeRelatedArticles?: boolean;
  ragEngine?: typeof expertRagEngine;
}): Promise<{
  contextMode: ExpertArticleChatContextMode;
  articleContext: string;
  articleOutline: string;
  personalNotesContext: string;
  relatedContext: string;
  relatedCitations: ExpertChatCitation[];
  initialChunkIds: string[];
  retrievalMeta?: ExpertRetrievalMeta;
}> {
  const engine = options.ragEngine ?? expertRagEngine;
  const cleanContent = (options.article.content || '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const personalNotesContext = formatPersonalNotesForArticleQa(options.annotations);
  const searchQuery = [options.query.trim(), options.quotedText?.trim().slice(0, 200) || '']
    .filter(Boolean)
    .join(' ');

  let contextMode: ExpertArticleChatContextMode = 'full_article';
  let articleContext = '';
  let articleOutline = '';
  let retrievalMeta: ExpertRetrievalMeta | undefined;
  const initialChunkIds: string[] = [];

  if (cleanContent.length <= ARTICLE_FULL_CONTEXT_MAX_CHARS) {
    contextMode = 'full_article';
    articleContext = cleanContent;
  } else {
    contextMode = 'article_rag';
    articleOutline = engine.buildKnowledgeMap({
      targetArticleId: options.article.id,
      maxChars: 1300,
    });
    const ragRes = await engine.search({
      query: searchQuery,
      targetExpertIds: [options.expert.id],
      targetArticleId: options.article.id,
      perExpertBalance: false,
      maxPassages: 10,
      maxTotalChars: 9600,
    });
    retrievalMeta = ragRes.meta;
    for (const p of ragRes.passages) initialChunkIds.push(p.chunkId);

    const lead = cleanContent.slice(0, 1100);
    if (ragRes.passages.length > 0) {
      const passagesText = ragRes.passages
        .map((p, idx) => {
          const loc = p.heading ? ` · ${p.heading}` : '';
          return `[本篇精选片段 ${idx + 1}${loc}]\n${p.text}`;
        })
        .join('\n\n');
      articleContext = `【文章开头导语（前 1,100 字）】\n${lead}\n\n【针对本次提问从本篇 ${cleanContent.length.toLocaleString()} 字原文中检索到的最相关段落】\n${passagesText}`;
    } else {
      // Fallback if article not yet in SQLite
      articleContext = `${cleanContent.slice(0, 10_000)}\n\n...（后文已省略，共 ${cleanContent.length.toLocaleString()} 字）`;
    }
  }

  let relatedContext = '';
  let relatedCitations: ExpertChatCitation[] = [];
  if (options.includeRelatedArticles) {
    const relRes = await engine.search({
      query: searchQuery,
      targetExpertIds: [options.expert.id],
      excludeArticleIds: [options.article.id],
      perExpertBalance: false,
      maxPassages: 3,
      maxTotalChars: 2400,
    });
    if (relRes.passages.length > 0) {
      for (const p of relRes.passages) initialChunkIds.push(p.chunkId);
      relatedContext = relRes.passages
        .map((p, idx) => {
          const loc = p.heading ? ` · ${p.heading}` : '';
          return `[延伸参考 ${idx + 1} | 《${p.title}》${loc}]\n${p.text}`;
        })
        .join('\n\n');
      relatedCitations = relRes.citations.slice(0, 4);
    }
    if (!retrievalMeta) {
      retrievalMeta = relRes.meta;
    }
  }

  return {
    contextMode,
    articleContext,
    articleOutline,
    personalNotesContext,
    relatedContext,
    relatedCitations,
    initialChunkIds,
    retrievalMeta,
  };
}

export async function streamChatWithArticle(input: {
  articleId: string;
  message: string;
  quotedText?: string;
  includeRelatedArticles?: boolean;
  model?: DeepSeekModelId;
  signal?: AbortSignal;
  onMeta?: (payload: {
    contextMode: ExpertArticleChatContextMode;
    includeRelatedArticles: boolean;
    citations: ExpertChatCitation[];
    retrievalMeta?: ExpertRetrievalMeta;
    model: DeepSeekModelId;
  }) => void;
  onToolStep?: (step: ExpertAgenticStep) => void;
  onReasoningDelta?: (delta: string) => void;
  onContentDelta?: (delta: string) => void;
}): Promise<{
  session: ExpertArticleChatSession;
  assistantMessage: ExpertArticleChatMessage | null;
  aborted: boolean;
}> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new Error('请输入针对这篇文章的提问内容');
  }
  const cleanQuote = (input.quotedText || '').trim().slice(0, 1200) || undefined;

  const [idx, article, annotations] = await Promise.all([
    readIndex(),
    getExpertArticleDetail(input.articleId),
    getArticleAnnotations(input.articleId),
  ]);
  if (!article) {
    throw new Error('未找到对应的文章');
  }
  const expert = idx.experts.find((e) => e.id === article.expertId);
  if (!expert) {
    throw new Error('未找到该文章所属的专家');
  }

  const session = await getArticleChatSession(article.id, expert.id);
  const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
  const includeRelated = Boolean(input.includeRelatedArticles);
  const { query: anchoredArticleQuery } = buildSmartExpertRetrievalQuery(trimmed, session.messages);

  // Ensure SQLite index is ready if long article or related articles requested
  if (article.content.length > ARTICLE_FULL_CONTEXT_MAX_CHARS || includeRelated) {
    await ensureRagIndexReadyForQuery();
  }

  const {
    contextMode,
    articleContext,
    articleOutline,
    personalNotesContext,
    relatedContext,
    relatedCitations,
    initialChunkIds,
    retrievalMeta,
  } = await buildArticleQaContext({
    article,
    expert,
    annotations,
    query: anchoredArticleQuery,
    quotedText: cleanQuote,
    includeRelatedArticles: includeRelated,
  });

  const model = normalizeDeepSeekModel(input.model);
  const enableArticleTools = contextMode === 'article_rag';
  let liveCitations = relatedCitations;

  const toolset = enableArticleTools
    ? createExpertAgenticToolset({
        allowedExpertIds: [expert.id],
        lockedArticleId: includeRelated ? undefined : article.id,
        initialChunkIds,
        initialCitations: relatedCitations,
        onToolStep: input.onToolStep,
        onCitationsUpdated: (updated) => {
          liveCitations = includeRelated ? updated : updated.filter((c) => c.articleId !== article.id);
          input.onMeta?.({
            contextMode,
            includeRelatedArticles: includeRelated,
            citations: liveCitations,
            retrievalMeta: retrievalMeta
              ? {
                  ...retrievalMeta,
                  selectedPassages: retrievalMeta.selectedPassages + toolset!.getAddedPassageCount(),
                  agenticSteps: toolset!.getSteps(),
                }
              : undefined,
            model,
          });
        },
      })
    : null;

  input.onMeta?.({
    contextMode,
    includeRelatedArticles: includeRelated,
    citations: liveCitations,
    retrievalMeta,
    model,
  });

  const relatedRule = includeRelated
    ? '3. 用户本次开启了「关联该专家其他文章」：以本篇文章为主轴，适当对照下方提供的该专家其他文章片段做延伸补充，引用其他文章时必须用《文章标题》明确区分。'
    : '3. 严格紧扣当前这一篇文章的内容与脉络作答，不要混入文章未提及的其他资料；如果用户问到了文章未覆盖的细节，先明确指出“本文未直接提及”，再补充你的客观分析。';

  const toolRule = enableArticleTools
    ? '\n4. 本篇为超长文（已提供完整章节目录与首轮精选片段）：若现有片段已足够回答请直接作答；若发现目录中有更关键的未读章节或片段被截断，可调用 `read_article_section` 或 `search_expert_kb` 精准补查（最多 2 轮）。\n5. 若原文片段含工具或原文 URL，请保留为可点击 Markdown 链接 [名称](URL)；直接使用简体中文 Markdown 输出，不要输出 JSON 外壳。'
    : '\n4. 若原文含工具或原文 URL，请保留为可点击 Markdown 链接 [名称](URL)；直接使用简体中文 Markdown 输出，不要输出 JSON 外壳。';

  // For full_article mode: keep entire article in deterministic System Prompt (Prefix Cache hits across every follow-up turn!).
  // For article_rag mode: keep stable metadata + TOC outline in System Prompt, dynamic per-turn passages in User Prompt!
  const systemPrompt =
    contextMode === 'full_article'
      ? `你是止水台「专家智库」的沉浸式伴读 AI，当前正陪用户精读专家「${expert.name}」（${expert.domain}）的文章《${article.title}》（共 ${article.charCount.toLocaleString()} 字）。

请严格遵守以下伴读回答原则：
1. 深度立足下方提供的本篇完整原文与用户的个人批注/阅读心得；如果用户选中了具体引用片段，优先围绕该段原文拆解逻辑、解释概念或给出落地例子。
2. 回答结构清晰、克制务实（结论先行、分点清晰、结合原文原话或小节名），避免空泛套话。
${relatedRule}${toolRule}

【当前精读文章完整原文】
标题：《${article.title}》 (articleId: ${article.id})
作者/专家：${expert.name}${article.sourceAuthor ? `（整理/发布：${article.sourceAuthor}）` : ''}
标签：${article.tags.join('、') || '无'}

${articleContext}${personalNotesContext ? `\n\n${personalNotesContext}` : ''}`
      : `你是止水台「专家智库」的沉浸式伴读 AI，当前正陪用户精读专家「${expert.name}」（${expert.domain}）的超长文章《${article.title}》（articleId: ${article.id}，共 ${article.charCount.toLocaleString()} 字）。

请严格遵守以下伴读回答原则：
1. 深度立足用户消息中提供的本篇检索原文（含配图文字摘录）与用户的个人批注/阅读心得；如果用户选中了具体引用片段，优先围绕该段原文拆解逻辑、解释概念或给出落地例子。
2. 回答结构清晰、克制务实（结论先行、分点清晰、结合原文原话或小节名），避免空泛套话。
${relatedRule}${toolRule}${articleOutline ? `\n\n${articleOutline}` : ''}${
          personalNotesContext ? `\n\n${personalNotesContext}` : ''
        }`;

  const dynamicContextBlock =
    contextMode === 'article_rag'
      ? `${articleContext}${
          relatedContext ? `\n\n【延伸参考：${expert.name} 其他相关文章片段】\n${relatedContext}` : ''
        }\n\n`
      : relatedContext
        ? `【延伸参考：${expert.name} 其他相关文章片段】\n${relatedContext}\n\n`
        : '';

  const userPrompt = sanitizeForLlm(
    `${dynamicContextBlock}${
      cleanQuote
        ? `【我从原文中选中的片段】\n> ${cleanQuote}\n\n【我的问题】\n${trimmed}`
        : `【我的问题】\n${trimmed}`
    }`
  );

  const streamRes = await streamDeepSeekMultiTurn({
    systemPrompt,
    history,
    userPrompt,
    model,
    maxTokens: model === 'deepseek-reasoner' ? 4096 : 2200,
    signal: input.signal,
    tools: toolset?.tools,
    maxToolRounds: 2,
    onToolCall: toolset?.executeTool,
    onReasoningDelta: input.onReasoningDelta,
    onContentDelta: input.onContentDelta,
  });

  if (streamRes.aborted && !streamRes.content.trim()) {
    return { session, assistantMessage: null, aborted: true };
  }

  const finalSteps = toolset?.getSteps() || [];
  const finalMeta: ExpertRetrievalMeta | undefined = retrievalMeta
    ? {
        ...retrievalMeta,
        selectedPassages: retrievalMeta.selectedPassages + (toolset?.getAddedPassageCount() ?? 0),
        agenticSteps: finalSteps.length > 0 ? finalSteps : undefined,
        historyCompacted: streamRes.historyCompacted || undefined,
      }
    : undefined;
  const finalRelatedCitations = toolset
    ? (includeRelated
        ? toolset.getCitations()
        : toolset.getCitations().filter((c) => c.articleId !== article.id)
      ).slice(0, 6)
    : relatedCitations;

  const now = new Date().toISOString();
  const userMsg: ExpertArticleChatMessage = {
    id: `amsg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'user',
    content: trimmed,
    quotedText: cleanQuote,
    createdAt: now,
  };
  const finalContent = streamRes.aborted
    ? `${streamRes.content.trim()}\n\n> *[已手动停止生成]*`
    : streamRes.content.trim() || '抱歉，未能生成有效回复。';
  const assistantMessage: ExpertArticleChatMessage = {
    id: `amsg-${crypto.randomBytes(4).toString('hex')}`,
    role: 'assistant',
    content: finalContent,
    reasoning: streamRes.reasoning || undefined,
    quotedText: cleanQuote,
    createdAt: new Date().toISOString(),
    model,
    contextMode,
    includeRelatedArticles: includeRelated,
    citations: finalRelatedCitations.length > 0 ? finalRelatedCitations : undefined,
    retrievalMeta: finalMeta,
    usage: streamRes.usage as AiTokenUsage,
  };

  const savedSession = await writeArticleChatSession({
    articleId: article.id,
    expertId: expert.id,
    messages: [...session.messages, userMsg, assistantMessage],
    updatedAt: assistantMessage.createdAt,
  });

  return { session: savedSession, assistantMessage, aborted: streamRes.aborted };
}

// ---------------- Free X / Twitter Article Verbatim Importer (via fxtwitter) ----------------
interface DraftBlock {
  type?: string;
  text?: string;
  inlineStyleRanges?: Array<{ offset: number; length: number; style: string }>;
  entityRanges?: Array<{ offset: number; length: number; key: number | string }>;
}

interface FxEntityEntry {
  key: string | number;
  value: {
    type?: string;
    data?: {
      url?: string;
      markdown?: string;
      tweetId?: string;
      mediaItems?: Array<{ mediaId?: string }>;
    };
  };
}

function applyDraftInlineFormatting(
  text: string,
  entityRanges: Array<{ offset: number; length: number; key: number | string }> = [],
  inlineStyleRanges: Array<{ offset: number; length: number; style: string }> = [],
  entityMap: Map<string, FxEntityEntry['value']>
): string {
  if (!text) return '';

  // Apply non-overlapping LINK entity ranges first (sorted right-to-left)
  const linkSpans: Array<{ start: number; end: number; url: string }> = [];
  for (const er of entityRanges) {
    const ent = entityMap.get(String(er.key));
    if (ent?.type === 'LINK' && ent.data?.url && er.length > 0) {
      linkSpans.push({ start: er.offset, end: er.offset + er.length, url: ent.data.url });
    }
  }
  linkSpans.sort((a, b) => b.start - a.start);

  // If no links, apply Bold ranges safely (right-to-left)
  if (linkSpans.length === 0) {
    const boldSpans = inlineStyleRanges
      .filter((r) => r.style === 'Bold' && r.length > 0)
      .sort((a, b) => b.offset - a.offset);
    let out = text;
    let lastStart = Infinity;
    for (const r of boldSpans) {
      const start = r.offset;
      const end = r.offset + r.length;
      if (end > lastStart || end > out.length) continue;
      const seg = out.slice(start, end);
      if (seg.trim()) {
        out = `${out.slice(0, start)}**${seg}**${out.slice(end)}`;
        lastStart = start;
      }
    }
    return out;
  }

  let out = text;
  let lastStart = Infinity;
  for (const sp of linkSpans) {
    if (sp.end > lastStart || sp.end > out.length) continue;
    const label = out.slice(sp.start, sp.end);
    if (label.trim()) {
      out = `${out.slice(0, sp.start)}[${label}](${sp.url})${out.slice(sp.end)}`;
      lastStart = sp.start;
    }
  }
  return out;
}

export function convertFxTwitterPayloadToMarkdown(payload: {
  tweet?: {
    url?: string;
    text?: string;
    created_at?: string;
    author?: { name?: string; screen_name?: string };
    article?: {
      title?: string;
      created_at?: string;
      cover_media?: { media_info?: { original_img_url?: string } };
      media_entities?: Array<{ media_id?: string; media_info?: { original_img_url?: string } }>;
      content?: {
        blocks?: DraftBlock[];
        entityMap?: FxEntityEntry[] | Record<string, FxEntityEntry['value']>;
      };
    };
  };
}): {
  title: string;
  content: string;
  sourceAuthor: string;
  publishedAt: string;
} {
  const tweet = payload.tweet;
  if (!tweet) throw new Error('未获取到有效 X 推文内容');

  const authorName = tweet.author?.name || '';
  const screenName = tweet.author?.screen_name ? `@${tweet.author.screen_name}` : '';
  const sourceAuthor = [authorName, screenName].filter(Boolean).join(' ').trim();
  const rawDate = tweet.article?.created_at || tweet.created_at || '';
  const parsedDate = rawDate && !Number.isNaN(Date.parse(rawDate)) ? new Date(rawDate).toISOString().slice(0, 10) : '';

  const art = tweet.article;
  if (!art || !art.content?.blocks?.length) {
    const text = (tweet.text || '').trim();
    const firstLine = text.split('\n').find((l) => l.trim()) || 'X 推文摘录';
    return {
      title: firstLine.slice(0, 80),
      content: text,
      sourceAuthor,
      publishedAt: parsedDate,
    };
  }

  const entityMap = new Map<string, FxEntityEntry['value']>();
  const rawEntityMap = art.content.entityMap;
  if (Array.isArray(rawEntityMap)) {
    for (const item of rawEntityMap) {
      if (item && item.key !== undefined) entityMap.set(String(item.key), item.value);
    }
  } else if (rawEntityMap && typeof rawEntityMap === 'object') {
    for (const [k, v] of Object.entries(rawEntityMap)) {
      entityMap.set(String(k), v);
    }
  }

  const mediaUrlById = new Map<string, string>();
  for (const me of art.media_entities || []) {
    if (me.media_id && me.media_info?.original_img_url) {
      mediaUrlById.set(String(me.media_id), me.media_info.original_img_url);
    }
  }

  const lines: string[] = [];
  const coverUrl = art.cover_media?.media_info?.original_img_url;
  if (coverUrl) {
    lines.push(`![封面图](${coverUrl})`, '');
  }

  let orderedCounter = 0;
  for (const blk of art.content.blocks) {
    const type = blk.type || 'unstyled';
    if (type !== 'ordered-list-item') {
      orderedCounter = 0;
    }

    if (type === 'atomic') {
      for (const er of blk.entityRanges || []) {
        const ent = entityMap.get(String(er.key));
        if (!ent) continue;
        if (ent.type === 'DIVIDER') {
          lines.push('---', '');
        } else if (ent.type === 'MARKDOWN' && ent.data?.markdown) {
          lines.push(ent.data.markdown.trim(), '');
        } else if (ent.type === 'MEDIA' && Array.isArray(ent.data?.mediaItems)) {
          for (const mi of ent.data.mediaItems) {
            const url = mi.mediaId ? mediaUrlById.get(String(mi.mediaId)) : undefined;
            if (url) lines.push(`![配图](${url})`, '');
          }
        } else if (ent.type === 'TWEET' && ent.data?.tweetId) {
          lines.push(`> 引用原推文：https://x.com/i/status/${ent.data.tweetId}`, '');
        }
      }
      continue;
    }

    const formatted = applyDraftInlineFormatting(
      blk.text || '',
      blk.entityRanges,
      blk.inlineStyleRanges,
      entityMap
    ).trim();

    if (!formatted) continue;

    if (type === 'header-one') {
      lines.push(`# ${formatted}`, '');
    } else if (type === 'header-two') {
      lines.push(`## ${formatted}`, '');
    } else if (type === 'header-three') {
      lines.push(`### ${formatted}`, '');
    } else if (type === 'blockquote') {
      lines.push(`> ${formatted}`, '');
    } else if (type === 'unordered-list-item') {
      lines.push(`- ${formatted}`);
    } else if (type === 'ordered-list-item') {
      orderedCounter += 1;
      lines.push(`${orderedCounter}. ${formatted}`);
    } else {
      lines.push(formatted, '');
    }
  }

  return {
    title: (art.title || 'X 长文').trim(),
    content: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    sourceAuthor,
    publishedAt: parsedDate,
  };
}

export async function saveExpertAvatarFromDataUrl(
  dataUrl: string,
  prefix = 'avatar'
): Promise<string> {
  const m = dataUrl.trim().match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) {
    throw new Error('仅支持 PNG / JPG / WebP / GIF 格式图片');
  }
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length === 0 || buf.length > MAX_AVATAR_BYTES) {
    throw new Error('头像图片需小于 3 MB');
  }
  await ensureDirs();
  const safePrefix =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '')
      .slice(0, 24) || 'avatar';
  const filename = `${safePrefix}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(AVATARS_DIR, filename), buf);
  return `/api/experts/avatars/${filename}`;
}

async function fetchUrlBytesWithProxyFallback(url: string): Promise<Buffer> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'StillwaterDeck/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return Buffer.from(await res.arrayBuffer());
    }
  } catch {
    // fallback to curl with local proxy if available
  }
  const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || 'http://127.0.0.1:10808';
  const { stdout } = await execFileAsync(
    'curl',
    ['-fsSL', '--max-time', '12', '-x', proxy, '-A', 'StillwaterDeck/1.0', url],
    { encoding: 'buffer', maxBuffer: 6 * 1024 * 1024 }
  );
  return stdout;
}

export async function fetchXAvatarAndCache(rawHandle: string): Promise<{
  avatarUrl: string;
  handle: string;
  name?: string;
  bio?: string;
}> {
  const cleaned = rawHandle
    .trim()
    .replace(/^https?:\/\/(?:x|twitter)\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim();
  if (!cleaned || !/^[a-zA-Z0-9_]{1,30}$/.test(cleaned)) {
    throw new Error('请输入有效的 X 账号名（如 @poteto）');
  }

  const metaBuf = await fetchUrlBytesWithProxyFallback(
    `https://api.fxtwitter.com/${encodeURIComponent(cleaned)}`
  );
  const parsed = JSON.parse(metaBuf.toString('utf-8')) as {
    user?: {
      screen_name?: string;
      name?: string;
      description?: string;
      avatar_url?: string;
    };
  };
  const user = parsed.user;
  if (!user?.avatar_url) {
    throw new Error(`未找到 @${cleaned} 的 X 头像`);
  }
  const hdUrl = user.avatar_url.replace(/_normal(\.[a-z]+)$/i, '_400x400$1');
  const imgBuf = await fetchUrlBytesWithProxyFallback(hdUrl);
  if (imgBuf.length === 0 || imgBuf.length > MAX_AVATAR_BYTES) {
    throw new Error('拉取到的头像图片异常');
  }
  const extMatch = hdUrl.match(/\.(jpg|jpeg|png|webp|gif)(?:\?|$)/i);
  const ext = extMatch ? (extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase()) : 'jpg';
  await ensureDirs();
  const filename = `${cleaned.toLowerCase()}.${ext}`;
  await fs.writeFile(path.join(AVATARS_DIR, filename), imgBuf);

  return {
    avatarUrl: `/api/experts/avatars/${filename}?v=${Date.now()}`,
    handle: `@${user.screen_name || cleaned}`,
    name: user.name?.trim() || undefined,
    bio: user.description?.trim() || undefined,
  };
}

export async function fetchXArticleViaFxTwitter(rawUrl: string): Promise<{
  title: string;
  content: string;
  sourceUrl: string;
  sourceAuthor: string;
  publishedAt: string;
}> {
  const m = rawUrl.trim().match(/(?:x\.com|twitter\.com)\/([^/]+)\/status\/(\d+)/i);
  if (!m) {
    throw new Error('请输入有效的 X 帖子链接（格式如 https://x.com/user/status/123456）');
  }
  const user = m[1];
  const statusId = m[2];
  const canonicalUrl = `https://x.com/${user}/status/${statusId}`;
  const rawBuf = await fetchUrlBytesWithProxyFallback(
    `https://api.fxtwitter.com/${encodeURIComponent(user)}/status/${statusId}`
  );
  const json = JSON.parse(rawBuf.toString('utf-8')) as Parameters<
    typeof convertFxTwitterPayloadToMarkdown
  >[0];
  const converted = convertFxTwitterPayloadToMarkdown(json);
  return {
    ...converted,
    sourceUrl: canonicalUrl,
  };
}
