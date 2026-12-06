import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ExpertArticleAnnotations,
  ExpertArticleMeta,
  ExpertChatCitation,
  ExpertProfile,
  ExpertRagIndexStatus,
  ExpertRagMode,
  ExpertRetrievalMeta,
} from '../shared/types.js';
import { resolveProjectRoot } from './store.js';

// ---------------- Bilingual Word-Level Tokenizer (Intl.Segmenter + FTS5 BM25) ----------------
export const RAG_INDEX_SCHEMA_VERSION = 'v2';

const zhWordSegmenter: Intl.Segmenter | null =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

const RAG_STOP_WORDS = new Set([
  '的', '了', '吗', '呢', '吧', '啊', '和', '与', '在', '是', '有', '我', '你', '他', '她', '它',
  '帮', '请', '一下', '什么', '怎么', '哪些', '如何', '可以', '这个', '那个', '请问', '关于',
  '说说', '讲讲', '怎么看', '怎么说', '如何看待', '专家', '专家团', '我们', '你们', '他们',
  '一个', '一些', '以及', '或者', '但是', '如果', '因为', '所以', '进行', '通过', '使用',
  '有没有', '没有', '其他', '其中', '里面', '哪里', '去哪', '再找', '找找', '是不是', '能不能',
  '告诉我', '帮我', '应该', '东西', '那些', '这些', '所有', '全部', '还是', '就是', '其实',
  '真的', '非常', '比较', '一般', '很多', '大家', '为什么', '怎么样', '可以吗', '有哪些',
  'the', 'and', 'for', 'with', 'how', 'what', 'which', 'are', 'is', 'my', 'me', 'you', 'about',
  'from', 'that', 'this', 'have', 'has', 'was', 'were', 'not', 'but', 'can', 'will',
]);

const ZH_SINGLE_BOUNDARY_CHARS = new Set([
  '的', '了', '在', '是', '有', '我', '你', '他', '她', '它', '和', '与', '或', '也', '都', '就',
  '把', '被', '让', '给', '从', '到', '对', '向', '里', '中', '上', '下', '不', '没', '很', '更',
  '最', '再', '又', '还', '只', '吗', '呢', '吧', '啊', '呀', '着', '过', '个', '这', '那', '去',
  '来', '做', '用', '说', '看', '找', '问', '想', '能', '会', '要', '为', '以', '于', '而', '但',
]);

function segmentChineseWordTokens(zhRun: string): string[] {
  const out: string[] = [];
  if (zhWordSegmenter) {
    let oovRun = '';
    const flushOov = () => {
      if (oovRun.length >= 2) {
        if (oovRun.length <= 4) out.push(oovRun);
        for (let i = 0; i < oovRun.length - 1; i += 1) {
          out.push(oovRun.slice(i, i + 2));
        }
      }
      oovRun = '';
    };

    for (const seg of zhWordSegmenter.segment(zhRun)) {
      if (!seg.isWordLike) {
        flushOov();
        continue;
      }
      const w = seg.segment.trim();
      if (w.length === 1) {
        if (ZH_SINGLE_BOUNDARY_CHARS.has(w)) {
          flushOov();
        } else {
          oovRun += w;
        }
        continue;
      }
      flushOov();
      out.push(w);
      // Only split internal 2-grams inside compound words (>= 3 chars), never across word boundaries
      if (w.length >= 3) {
        for (let i = 0; i < w.length - 1; i += 1) {
          out.push(w.slice(i, i + 2));
        }
      }
    }
    flushOov();
    return out;
  }

  // Fallback for environments without Intl.Segmenter
  if (zhRun.length <= 4) out.push(zhRun);
  for (let i = 0; i < zhRun.length - 1; i += 1) {
    out.push(zhRun.slice(i, i + 2));
  }
  return out;
}

/**
 * Produces space-separated bilingual search tokens for SQLite FTS5 unicode61:
 * - English / alphanumeric words (length >= 2) plus hyphen/dot/underscore sub-parts
 * - True Chinese word segmentation via Node built-in Intl.Segmenter('zh-CN') + internal compound 2-grams
 *   (eliminates cross-word junk n-grams while preserving 2-char Chinese precision & compound recall)
 */
export function tokenizeBilingualForFts(text: string): string {
  if (!text) return '';
  const lower = text.toLowerCase();
  const out: string[] = [];

  const enMatches = lower.match(/[a-z0-9][a-z0-9._-]{1,39}/g) ?? [];
  for (const w of enMatches) {
    out.push(w);
    if (w.includes('-') || w.includes('_') || w.includes('.')) {
      for (const part of w.split(/[-_.]+/)) {
        if (part.length >= 2) out.push(part);
      }
    }
  }

  const zhRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of zhRuns) {
    for (const tok of segmentChineseWordTokens(run)) {
      out.push(tok);
    }
  }

  return out.join(' ');
}

export function extractQueryTokensForFts(
  query: string,
  options?: { excludeTerms?: string[] }
): string[] {
  const lower = query.toLowerCase();
  const excludeSet = new Set<string>();
  for (const rawEx of options?.excludeTerms || []) {
    const cleanEx = rawEx.toLowerCase().trim();
    if (!cleanEx) continue;
    excludeSet.add(cleanEx);
    for (const tok of tokenizeBilingualForFts(cleanEx).split(/\s+/)) {
      if (tok.length >= 2) excludeSet.add(tok);
    }
  }

  const seen = new Set<string>();
  const add = (tok: string) => {
    const clean = tok.replace(/[^a-z0-9\u4e00-\u9fff._-]/g, '').trim();
    if (clean.length < 2 || RAG_STOP_WORDS.has(clean) || excludeSet.has(clean)) return;
    seen.add(clean);
  };

  const enMatches = lower.match(/[a-z0-9][a-z0-9._-]{1,39}/g) ?? [];
  for (const w of enMatches) {
    add(w);
    if (w.includes('-') || w.includes('_') || w.includes('.')) {
      for (const p of w.split(/[-_.]+/)) add(p);
    }
  }

  const zhRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of zhRuns) {
    for (const tok of segmentChineseWordTokens(run)) {
      add(tok);
    }
  }

  return Array.from(seen).slice(0, 36);
}

/**
 * Safely quotes tokens for FTS5 MATCH so punctuation/operators never cause SQL syntax errors.
 */
export function buildSafeFtsMatchQuery(
  query: string,
  options?: { excludeTerms?: string[] }
): string {
  const tokens = extractQueryTokensForFts(query, options);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
}

// ---------------- Structured Markdown Chunking + Overlap + Small-to-Big Parent ----------------
export interface StructuredChunk {
  chunkIndex: number;
  sectionPath: string;
  text: string;
  parentText: string;
  isPersonalNote: boolean;
}

function takeTailSentence(text: string, maxChars: number): string {
  if (!text || text.length <= maxChars) return text;
  const tail = text.slice(-maxChars);
  const boundary = tail.search(/[。！？.!?\n]\s*/);
  if (boundary >= 0 && boundary < tail.length - 16) {
    return tail.slice(boundary + 1).trim();
  }
  return tail.trim();
}

function takeHeadSentence(text: string, maxChars: number): string {
  if (!text || text.length <= maxChars) return text;
  const head = text.slice(0, maxChars);
  const lastPunct = Math.max(
    head.lastIndexOf('。'),
    head.lastIndexOf('！'),
    head.lastIndexOf('？'),
    head.lastIndexOf('. '),
    head.lastIndexOf('\n')
  );
  if (lastPunct >= Math.floor(maxChars * 0.45)) {
    return head.slice(0, lastPunct + 1).trim();
  }
  return head.trim();
}

/**
 * Splits a Markdown document into structured chunks with:
 * - Hierarchical heading breadcrumbs (`H1 > H2 > H3`)
 * - Preserved Markdown link URLs (`label (https://...)`) so tool/bot install links remain retrievable
 * - Optional local OCR text injection (`imageOcrMap`) for infographic/image-only sections, with graceful anchor fallback
 * - Tiny fragment merging (`< 95` chars within same top-level chapter) to eliminate short-chunk BM25 bias
 * - Sliding overlap (`overlapChars`, default 80) across consecutive chunks in the same section
 * - Small-to-Big `parentText` (surrounding sibling context capped at `maxParentChars`, default 950)
 */
export function chunkMarkdownStructured(
  markdown: string,
  options?: {
    targetChars?: number;
    overlapChars?: number;
    maxParentChars?: number;
    imageOcrMap?: Record<string, string>;
  }
): StructuredChunk[] {
  const targetChars = options?.targetChars ?? 420;
  const overlapChars = options?.overlapChars ?? 80;
  const maxParentChars = options?.maxParentChars ?? 950;
  const imageOcrMap = options?.imageOcrMap ?? {};

  const lines = (markdown || '').replace(/\r/g, '').split('\n');
  const headingStack: Array<{ level: number; text: string }> = [];
  const rawChunks: Array<{ sectionPath: string; sectionKey: string; text: string; isImageAnchor?: boolean }> = [];

  let buf: string[] = [];
  let bufLen = 0;
  let sectionProseChars = 0;
  let sectionImageCount = 0;
  let sectionOcrInjected = false;

  const currentSectionPath = () => headingStack.map((h) => h.text).join(' > ');

  const flush = (carryOverlap: boolean) => {
    const joined = buf.join('\n').trim();
    const secPath = currentSectionPath();
    if (joined.length >= 8) {
      rawChunks.push({
        sectionPath: secPath,
        sectionKey: secPath,
        text: joined.slice(0, targetChars + 240),
      });
    }
    if (carryOverlap && joined.length > overlapChars + 24 && overlapChars > 0) {
      const ov = takeTailSentence(joined, overlapChars);
      if (ov.length >= 12) {
        buf = [ov];
        bufLen = ov.length;
        return;
      }
    }
    buf = [];
    bufLen = 0;
  };

  const emitImageAnchorIfNeeded = () => {
    if (sectionImageCount > 0 && sectionProseChars < 12 && !sectionOcrInjected) {
      const secPath = currentSectionPath();
      const leafTitle = headingStack.length > 0 ? headingStack[headingStack.length - 1].text : '';
      if (leafTitle && !/^Slide\s+\d+\s*[·•]/i.test(leafTitle)) {
        rawChunks.push({
          sectionPath: secPath,
          sectionKey: secPath,
          text: `本节「${leafTitle}」为配图展示内容（共 ${sectionImageCount} 张图），纯文本检索未展开图中细节，请点击原文查看配图。`,
          isImageAnchor: true,
        });
      }
    }
  };

  const appendTextLine = (line: string) => {
    const pieces: string[] = [];
    if (line.length > targetChars + 140) {
      let rest = line;
      while (rest.length > targetChars) {
        const piece = takeHeadSentence(rest, targetChars);
        if (!piece || piece.length < 20) {
          pieces.push(rest.slice(0, targetChars));
          rest = rest.slice(targetChars).trim();
        } else {
          pieces.push(piece);
          rest = rest.slice(piece.length).trim();
        }
      }
      if (rest) pieces.push(rest);
    } else {
      pieces.push(line);
    }

    for (const piece of pieces) {
      if (bufLen > 0 && bufLen + piece.length > targetChars) {
        flush(true);
      }
      buf.push(piece);
      bufLen += piece.length + 1;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Handle standalone image lines: inject local OCR text if cached, else track for fallback anchor
    const imgMatch = trimmed.match(/^!\[[^\]]*\]\(([^)\s]+)\)$/);
    if (imgMatch) {
      sectionImageCount += 1;
      const imgUrl = imgMatch[1].trim();
      const ocrText = imageOcrMap[imgUrl]?.trim();
      if (ocrText && ocrText.length >= 6) {
        sectionOcrInjected = true;
        const ocrLines = ocrText.split('\n').map((l) => l.trim()).filter(Boolean);
        appendTextLine(`【配图文字】${ocrLines[0]}`);
        for (let k = 1; k < ocrLines.length; k += 1) {
          appendTextLine(ocrLines[k]);
        }
        sectionProseChars += ocrText.length;
      }
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue;
    if (/^原文链接[:：]\s*https?:\/\//.test(trimmed)) continue;
    if (/^▶\s*跳转\s*YouTube\s*视频/i.test(trimmed)) continue;
    if (/^\(此页为上一页幻灯片/.test(trimmed)) continue;

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      if (bufLen >= 8) flush(false);
      emitImageAnchorIfNeeded();
      sectionProseChars = 0;
      sectionImageCount = 0;
      sectionOcrInjected = false;

      const level = hMatch[1].length;
      const title = hMatch[2]
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      if (title) headingStack.push({ level, text: title });
      continue;
    }

    const clean = trimmed
      .replace(/^>\s?/, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => {
        const cleanLabel = label.trim();
        return cleanLabel && !cleanLabel.includes(url) ? `${cleanLabel} (${url})` : url;
      })
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    if (!clean) continue;

    sectionProseChars += clean.length;
    appendTextLine(clean);
  }
  flush(false);
  emitImageAnchorIfNeeded();

  // Merge tiny non-anchor intro/transition fragments (< 95 chars) forward within the same top-level chapter
  const mergedChunks: Array<{ sectionPath: string; sectionKey: string; text: string }> = [];
  for (let i = 0; i < rawChunks.length; i += 1) {
    const cur = rawChunks[i];
    const next = i + 1 < rawChunks.length ? rawChunks[i + 1] : null;
    const curTopChapter = cur.sectionPath.split(' > ')[0] || '';
    const nextTopChapter = next ? next.sectionPath.split(' > ')[0] || '' : '';
    const canMergeForward =
      !cur.isImageAnchor &&
      cur.text.length < 95 &&
      next &&
      !next.isImageAnchor &&
      curTopChapter &&
      curTopChapter === nextTopChapter &&
      cur.text.length + next.text.length + 1 <= targetChars + 220;

    if (canMergeForward && next) {
      next.text = `${cur.text}\n${next.text}`;
      continue;
    }
    mergedChunks.push({
      sectionPath: cur.sectionPath,
      sectionKey: cur.sectionKey,
      text: cur.text,
    });
  }

  if (mergedChunks.length === 0) {
    const fallback = (markdown || '').replace(/\s+/g, ' ').trim().slice(0, targetChars);
    if (fallback.length >= 4) {
      mergedChunks.push({ sectionPath: '', sectionKey: '', text: fallback });
    }
  }

  // Build Small-to-Big parent context (previous tail + current + next head)
  return mergedChunks.map((ch, idx) => {
    const parts: string[] = [];
    const prev = idx > 0 ? mergedChunks[idx - 1] : null;
    const next = idx + 1 < mergedChunks.length ? mergedChunks[idx + 1] : null;

    if (prev && prev.text) {
      // Avoid duplicating overlap text that is already at the start of ch.text
      const prevUnique = prev.text.slice(0, Math.max(0, prev.text.length - overlapChars)).trim();
      if (prevUnique) {
        parts.push(takeTailSentence(prevUnique, 240));
      }
    }
    parts.push(ch.text);
    if (next && next.text) {
      const nextUnique =
        next.sectionKey === ch.sectionKey
          ? next.text.slice(Math.min(overlapChars, Math.floor(next.text.length / 2))).trim()
          : next.text;
      if (nextUnique) {
        parts.push(takeHeadSentence(nextUnique, 240));
      }
    }

    const parentText = parts.filter(Boolean).join('\n').slice(0, maxParentChars);
    return {
      chunkIndex: idx,
      sectionPath: ch.sectionPath,
      text: ch.text,
      parentText,
      isPersonalNote: false,
    };
  });
}

export function buildPersonalNoteChunks(
  annotations: ExpertArticleAnnotations | null | undefined,
  startIndex = 10_000
): StructuredChunk[] {
  if (!annotations) return [];
  const chunks: StructuredChunk[] = [];
  let idx = startIndex;

  const summary = (annotations.summaryNote || '').trim();
  if (summary.length >= 4) {
    const text = `【我的阅读心得】\n${summary.slice(0, 700)}`;
    chunks.push({
      chunkIndex: idx++,
      sectionPath: '个人阅读心得',
      text,
      parentText: `【我的阅读心得】\n${summary.slice(0, 950)}`,
      isPersonalNote: true,
    });
  }

  const snippets = (annotations.items || [])
    .map((it) => {
      const q = it.quote ? `「${it.quote.slice(0, 140)}」` : '';
      const n = it.note ? `批注：${it.note.slice(0, 220)}` : '';
      return [q, n].filter(Boolean).join(' ');
    })
    .filter(Boolean);

  if (snippets.length > 0) {
    let group: string[] = [];
    let len = 0;
    const flushGroup = () => {
      if (group.length === 0) return;
      const body = `【我的划词批注】\n${group.join('\n')}`;
      chunks.push({
        chunkIndex: idx++,
        sectionPath: '个人划词批注',
        text: body.slice(0, 520),
        parentText: body.slice(0, 900),
        isPersonalNote: true,
      });
      group = [];
      len = 0;
    };
    for (const s of snippets.slice(0, 24)) {
      if (len > 0 && len + s.length > 420) flushGroup();
      group.push(s);
      len += s.length + 1;
    }
    flushGroup();
  }

  return chunks;
}

// ---------------- Multi-turn Smart Coreference Anchor (Zero extra paid LLM calls) ----------------
const FOLLOWUP_PRONOUN_RE =
  /^(?:那|这|它|他|她|上面|刚才|刚刚|前面|其中|继续|详细|具体|再|还有|比如|举个例子|怎么落地|怎么用|第二步|第一步|第三步|展开|追问|是一个|是指|就是)|(?:它|这个|那个|刚才说的|上面提到|第一步|第二步|第三步|具体怎么|怎么应用到|this|that|it|they|above)/i;

const RETRY_OR_CORRECTION_RE =
  /(?:再找找|再查查|再搜|不是这个|不是指|我说的是|我问的是|换个|不对|没找到|重找|重新找|不是那个)/i;

export function buildSmartExpertRetrievalQuery(
  currentMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string; citations?: ExpertChatCitation[] }>
): { query: string; boostArticleIds: string[] } {
  const trimmed = currentMessage.trim();
  if (!trimmed || history.length === 0) {
    return { query: trimmed, boostArticleIds: [] };
  }

  const isCorrectionOrRetry = RETRY_OR_CORRECTION_RE.test(trimmed);
  const isShortOrCoref = trimmed.length <= 24 || FOLLOWUP_PRONOUN_RE.test(trimmed) || isCorrectionOrRetry;
  if (!isShortOrCoref) {
    return { query: trimmed, boostArticleIds: [] };
  }

  // Pick the most informative recent user message (skip tiny aborted fragments < 8 chars)
  const prevUsers = [...history]
    .reverse()
    .filter((m) => m.role === 'user' && m.content.trim().length >= 8);
  const lastUser = prevUsers[0];
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');

  // If user explicitly asks to search again or corrects direction, break out of stale citation lock-in
  const boostArticleIds = isCorrectionOrRetry
    ? []
    : (lastAssistant?.citations || [])
        .map((c) => c.articleId)
        .filter(Boolean)
        .slice(0, 2);

  // Never concatenate previous citation titles into query (prevents intro/appendix vector & FTS lock-in).
  // Keep current turn FIRST so token limits never truncate the active question.
  const prevUserPart = lastUser?.content?.trim().slice(0, 80) || '';
  const combined =
    prevUserPart && prevUserPart !== trimmed
      ? `${trimmed} ${prevUserPart}`.slice(0, 260)
      : trimmed;
  return { query: combined, boostArticleIds };
}

// ---------------- Pluggable Embedding Providers ----------------
export interface EmbeddingProvider {
  readonly kind: 'ollama' | 'openai_compatible' | 'none';
  readonly modelName: string;
  isAvailable(forceProbe?: boolean): Promise<boolean>;
  embedBatch(texts: string[]): Promise<Float32Array[]>;
}

export function l2Normalize(raw: number[] | Float32Array): Float32Array {
  const vec = raw instanceof Float32Array ? new Float32Array(raw) : Float32Array.from(raw);
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 1e-12) {
    const inv = 1 / norm;
    for (let i = 0; i < vec.length; i += 1) {
      vec[i] *= inv;
    }
  }
  return vec;
}

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly kind = 'ollama' as const;
  readonly baseUrl: string;
  readonly modelName: string;
  private cachedAvailable: boolean | null = null;
  private lastProbeAt = 0;
  private readonly probeTtlMs = 20_000;

  constructor(options?: { baseUrl?: string; modelName?: string }) {
    this.baseUrl = (options?.baseUrl || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    this.modelName = (options?.modelName || process.env.OLLAMA_EMBEDDING_MODEL || 'bge-m3').trim();
  }

  async isAvailable(forceProbe = false): Promise<boolean> {
    const now = Date.now();
    if (!forceProbe && this.cachedAvailable !== null && now - this.lastProbeAt < this.probeTtlMs) {
      return this.cachedAvailable;
    }
    this.lastProbeAt = now;
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        this.cachedAvailable = false;
        return false;
      }
      const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
      const models = Array.isArray(data.models) ? data.models : [];
      const targetBase = this.modelName.split(':')[0].toLowerCase();
      const found = models.some((m) => {
        const name = (m.name || m.model || '').toLowerCase();
        return name === this.modelName.toLowerCase() || name.split(':')[0] === targetBase;
      });
      this.cachedAvailable = found;
      return found;
    } catch {
      this.cachedAvailable = false;
      return false;
    }
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const results: Float32Array[] = [];
    const batchSize = 16;

    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize).map((t) => t.slice(0, 2400));
      const res = await fetch(`${this.baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.modelName,
          input: slice,
          truncate: true,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        this.cachedAvailable = false;
        throw new Error(`Ollama embed 失败 (HTTP ${res.status}): ${body.slice(0, 140)}`);
      }
      const json = (await res.json()) as { embeddings?: number[][] };
      if (!Array.isArray(json.embeddings) || json.embeddings.length !== slice.length) {
        throw new Error('Ollama embed 返回向量数量不匹配');
      }
      for (const raw of json.embeddings) {
        results.push(l2Normalize(raw));
      }
    }
    return results;
  }
}

export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  readonly kind = 'openai_compatible' as const;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly modelName: string;

  constructor(options: { baseUrl: string; apiKey: string; modelName: string }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.modelName = options.modelName;
  }

  async isAvailable(): Promise<boolean> {
    return Boolean(this.baseUrl && this.apiKey && this.modelName);
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const results: Float32Array[] = [];
    const batchSize = 16;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize).map((t) => t.slice(0, 2400));
      const res = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model: this.modelName, input: slice }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Embedding API HTTP ${res.status}: ${body.slice(0, 140)}`);
      }
      const json = (await res.json()) as { data?: Array<{ index: number; embedding: number[] }> };
      const sorted = (json.data || []).sort((a, b) => a.index - b.index);
      if (sorted.length !== slice.length) {
        throw new Error('Embedding API 返回向量数量不匹配');
      }
      for (const row of sorted) {
        results.push(l2Normalize(row.embedding));
      }
    }
    return results;
  }
}

export class NullEmbeddingProvider implements EmbeddingProvider {
  readonly kind = 'none' as const;
  readonly modelName = '';
  async isAvailable(): Promise<boolean> {
    return false;
  }
  async embedBatch(): Promise<Float32Array[]> {
    return [];
  }
}

// ---------------- Types for Engine Ingest & Search ----------------
export interface RagArticleSource {
  article: ExpertArticleMeta;
  expertName: string;
  content: string;
  annotations?: ExpertArticleAnnotations | null;
  imageOcrMap?: Record<string, string>;
}

export interface RagRetrievedPassage {
  chunkId: string;
  articleId: string;
  expertId: string;
  expertName: string;
  title: string;
  heading: string;
  text: string;
  snippet: string;
  isPersonalNote: boolean;
  score: number;
}

interface ExpertVectorCache {
  model: string;
  dims: number;
  chunkIds: string[];
  /** Flat row-major L2-normalized Float32 matrix of length chunkIds.length * dims */
  matrix: Float32Array;
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function computeAnnotationsHash(annotations?: ExpertArticleAnnotations | null): string {
  if (!annotations) return sha256('');
  const stable = JSON.stringify({
    s: annotations.summaryNote || '',
    i: (annotations.items || []).map((it) => [it.id, it.quote, it.note]),
  });
  return sha256(stable);
}

function bufferFromFloat32(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
}

function float32FromBlob(blob: Uint8Array, dims: number): Float32Array {
  if (blob.byteOffset % 4 === 0 && blob.byteLength === dims * 4) {
    return new Float32Array(blob.buffer, blob.byteOffset, dims);
  }
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer, 0, dims);
}

// ---------------- SQLite Commercial-Grade Hybrid RAG Engine ----------------
export class ExpertRagEngine {
  readonly dbPath: string;
  private db: DatabaseSync | null = null;
  private provider: EmbeddingProvider;
  private vectorCache = new Map<string, ExpertVectorCache>();

  // Runtime sync observability state
  private indexing = false;
  private progressPct = 100;
  private progressMessage = '索引就绪';
  private lastSyncedAt: string | null = null;
  private lastError: string | undefined;
  private totalKnownDocs = 0;
  private syncQueue: Promise<void> = Promise.resolve();

  constructor(options?: { dbPath?: string; embeddingProvider?: EmbeddingProvider }) {
    this.dbPath =
      options?.dbPath ?? path.join(resolveProjectRoot(), 'data', 'experts', 'rag-index.sqlite');
    this.provider = options?.embeddingProvider ?? this.createDefaultProvider();
  }

  private createDefaultProvider(): EmbeddingProvider {
    if (
      process.env.EMBEDDING_BASE_URL &&
      process.env.EMBEDDING_API_KEY &&
      process.env.EMBEDDING_MODEL
    ) {
      return new OpenAICompatibleEmbeddingProvider({
        baseUrl: process.env.EMBEDDING_BASE_URL,
        apiKey: process.env.EMBEDDING_API_KEY,
        modelName: process.env.EMBEDDING_MODEL,
      });
    }
    return new OllamaEmbeddingProvider();
  }

  setEmbeddingProvider(provider: EmbeddingProvider): void {
    this.provider = provider;
    this.vectorCache.clear();
  }

  private ensureDb(): DatabaseSync {
    if (this.db) return this.db;
    if (this.dbPath !== ':memory:') {
      fsSync.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    const db = new DatabaseSync(this.dbPath);
    if (this.dbPath !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL;');
    }
    db.exec(`
      PRAGMA synchronous = NORMAL;
      PRAGMA temp_store = MEMORY;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS indexed_docs (
        article_id TEXT PRIMARY KEY,
        expert_id TEXT NOT NULL,
        expert_name TEXT NOT NULL,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        tags_text TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL,
        ann_hash TEXT NOT NULL,
        chunk_count INTEGER NOT NULL DEFAULT 0,
        embedding_model TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_docs_expert ON indexed_docs(expert_id);

      CREATE TABLE IF NOT EXISTS chunks (
        chunk_id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL,
        expert_id TEXT NOT NULL,
        expert_name TEXT NOT NULL,
        title TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        section_path TEXT NOT NULL,
        text TEXT NOT NULL,
        parent_text TEXT NOT NULL,
        is_personal_note INTEGER NOT NULL DEFAULT 0,
        char_len INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chunks_expert ON chunks(expert_id);
      CREATE INDEX IF NOT EXISTS idx_chunks_article ON chunks(article_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
        chunk_id UNINDEXED,
        expert_id UNINDEXED,
        title_tokens,
        section_tokens,
        body_tokens,
        tokenize='unicode61'
      );

      CREATE TABLE IF NOT EXISTS chunk_embeddings (
        chunk_id TEXT PRIMARY KEY,
        expert_id TEXT NOT NULL,
        model TEXT NOT NULL,
        dims INTEGER NOT NULL,
        vector BLOB NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_emb_expert ON chunk_embeddings(expert_id);
      CREATE INDEX IF NOT EXISTS idx_emb_model ON chunk_embeddings(model);
    `);
    this.db = db;
    return db;
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.vectorCache.clear();
  }

  private invalidateVectorCache(expertId?: string): void {
    if (expertId) {
      this.vectorCache.delete(expertId);
    } else {
      this.vectorCache.clear();
    }
  }

  /**
   * Incrementally indexes a single article.
   * - If contentHash + annHash match and embeddings are up-to-date, skips immediately (0ms).
   * - If only annotations changed, updates only `is_personal_note = 1` chunks without re-embedding article body.
   */
  async indexArticle(
    source: RagArticleSource,
    options?: { withEmbeddings?: boolean; force?: boolean }
  ): Promise<{ action: 'skipped' | 'notes_updated' | 'reindexed' | 'embedded_only'; chunkCount: number }> {
    const db = this.ensureDb();
    const { article, expertName, content, annotations, imageOcrMap } = source;
    const tagsText = (article.tags || []).join(' ');
    const ocrSignature = imageOcrMap
      ? Object.entries(imageOcrMap)
          .filter(([url, txt]) => Boolean(txt) && content.includes(url))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([url, txt]) => `${url}:${txt.length}:${sha256(txt).slice(0, 8)}`)
          .join('|')
      : '';
    const contentHash = sha256(
      `${RAG_INDEX_SCHEMA_VERSION}|${article.expertId}|${expertName}|${article.title}|${article.kind}|${tagsText}|${article.pinned ? 1 : 0}|${ocrSignature}|${content}`
    );
    const annHash = computeAnnotationsHash(annotations);

    const withEmbeddings = options?.withEmbeddings !== false;
    const canEmbed = withEmbeddings ? await this.provider.isAvailable() : false;
    const activeModel = canEmbed ? this.provider.modelName : '';

    const existing = db
      .prepare(
        `SELECT content_hash, ann_hash, chunk_count, embedding_model, expert_id
         FROM indexed_docs WHERE article_id = ?`
      )
      .get(article.id) as
      | {
          content_hash: string;
          ann_hash: string;
          chunk_count: number;
          embedding_model: string;
          expert_id: string;
        }
      | undefined;

    // Case 1: Nothing changed
    if (
      !options?.force &&
      existing &&
      existing.content_hash === contentHash &&
      existing.ann_hash === annHash
    ) {
      if (!canEmbed || existing.embedding_model === activeModel) {
        return { action: 'skipped', chunkCount: existing.chunk_count };
      }
      // Only missing embeddings for current model -> compute embeddings without re-chunking
      await this.backfillEmbeddingsForArticle(article.id, article.expertId, activeModel);
      return { action: 'embedded_only', chunkCount: existing.chunk_count };
    }

    // Case 2: Only personal annotations / summaryNote changed -> preserve body chunks & body embeddings
    if (
      !options?.force &&
      existing &&
      existing.content_hash === contentHash &&
      existing.ann_hash !== annHash
    ) {
      const noteChunks = buildPersonalNoteChunks(annotations);
      let noteVecs: Float32Array[] = [];
      if (canEmbed && noteChunks.length > 0) {
        try {
          noteVecs = await this.provider.embedBatch(
            noteChunks.map((c) => `${article.title}\n${c.sectionPath}\n${c.text}`)
          );
        } catch {
          noteVecs = [];
        }
      }

      db.exec('BEGIN');
      try {
        const oldNoteIds = db
          .prepare('SELECT chunk_id FROM chunks WHERE article_id = ? AND is_personal_note = 1')
          .all(article.id) as Array<{ chunk_id: string }>;
        const delFts = db.prepare('DELETE FROM chunks_fts WHERE chunk_id = ?');
        const delEmb = db.prepare('DELETE FROM chunk_embeddings WHERE chunk_id = ?');
        for (const r of oldNoteIds) {
          delFts.run(r.chunk_id);
          delEmb.run(r.chunk_id);
        }
        db.prepare('DELETE FROM chunks WHERE article_id = ? AND is_personal_note = 1').run(article.id);

        this.insertChunksInTx(db, article, expertName, tagsText, noteChunks, activeModel, noteVecs);

        const countRow = db
          .prepare('SELECT COUNT(*) as cnt FROM chunks WHERE article_id = ?')
          .get(article.id) as { cnt: number };

        db.prepare(
          `UPDATE indexed_docs SET ann_hash = ?, chunk_count = ?, updated_at = ? WHERE article_id = ?`
        ).run(annHash, Number(countRow.cnt) || 0, new Date().toISOString(), article.id);
        db.exec('COMMIT');
        this.invalidateVectorCache(article.expertId);
        return { action: 'notes_updated', chunkCount: Number(countRow.cnt) || 0 };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    // Case 3: Full re-chunk & re-index for this article
    const bodyChunks = chunkMarkdownStructured(content, { imageOcrMap });
    const noteChunks = buildPersonalNoteChunks(annotations);
    const allChunks = [...bodyChunks, ...noteChunks];

    let vectors: Float32Array[] = [];
    if (canEmbed && allChunks.length > 0) {
      try {
        const embedInputs = allChunks.map((c) => {
          const header = c.sectionPath ? `${article.title} | ${c.sectionPath}` : article.title;
          return `${header}\n${c.text}`;
        });
        vectors = await this.provider.embedBatch(embedInputs);
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        vectors = [];
      }
    }

    const appliedModel = vectors.length === allChunks.length && allChunks.length > 0 ? activeModel : '';

    db.exec('BEGIN');
    try {
      this.deleteArticleRowsInTx(db, article.id);
      this.insertChunksInTx(db, article, expertName, tagsText, allChunks, appliedModel, vectors);
      db.prepare(
        `INSERT OR REPLACE INTO indexed_docs (
          article_id, expert_id, expert_name, title, kind, tags_text, pinned,
          content_hash, ann_hash, chunk_count, embedding_model, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        article.id,
        article.expertId,
        expertName,
        article.title,
        article.kind,
        tagsText,
        article.pinned ? 1 : 0,
        contentHash,
        annHash,
        allChunks.length,
        appliedModel,
        new Date().toISOString()
      );
      db.exec('COMMIT');
      if (existing?.expert_id && existing.expert_id !== article.expertId) {
        this.invalidateVectorCache(existing.expert_id);
      }
      this.invalidateVectorCache(article.expertId);
      return { action: 'reindexed', chunkCount: allChunks.length };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  private async backfillEmbeddingsForArticle(
    articleId: string,
    expertId: string,
    activeModel: string
  ): Promise<void> {
    const db = this.ensureDb();
    const rows = db
      .prepare('SELECT chunk_id, title, section_path, text FROM chunks WHERE article_id = ? ORDER BY chunk_index ASC')
      .all(articleId) as Array<{ chunk_id: string; title: string; section_path: string; text: string }>;
    if (rows.length === 0) return;

    const inputs = rows.map((r) => {
      const header = r.section_path ? `${r.title} | ${r.section_path}` : r.title;
      return `${header}\n${r.text}`;
    });
    const vectors = await this.provider.embedBatch(inputs);
    if (vectors.length !== rows.length) return;

    db.exec('BEGIN');
    try {
      const insEmb = db.prepare(
        `INSERT OR REPLACE INTO chunk_embeddings (chunk_id, expert_id, model, dims, vector)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (let i = 0; i < rows.length; i += 1) {
        const vec = vectors[i];
        insEmb.run(rows[i].chunk_id, expertId, activeModel, vec.length, bufferFromFloat32(vec));
      }
      db.prepare('UPDATE indexed_docs SET embedding_model = ?, updated_at = ? WHERE article_id = ?').run(
        activeModel,
        new Date().toISOString(),
        articleId
      );
      db.exec('COMMIT');
      this.invalidateVectorCache(expertId);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  private deleteArticleRowsInTx(db: DatabaseSync, articleId: string): void {
    const existingChunks = db
      .prepare('SELECT chunk_id FROM chunks WHERE article_id = ?')
      .all(articleId) as Array<{ chunk_id: string }>;
    const delFts = db.prepare('DELETE FROM chunks_fts WHERE chunk_id = ?');
    const delEmb = db.prepare('DELETE FROM chunk_embeddings WHERE chunk_id = ?');
    for (const r of existingChunks) {
      delFts.run(r.chunk_id);
      delEmb.run(r.chunk_id);
    }
    db.prepare('DELETE FROM chunks WHERE article_id = ?').run(articleId);
    db.prepare('DELETE FROM indexed_docs WHERE article_id = ?').run(articleId);
  }

  private insertChunksInTx(
    db: DatabaseSync,
    article: ExpertArticleMeta,
    expertName: string,
    tagsText: string,
    chunks: StructuredChunk[],
    embeddingModel: string,
    vectors: Float32Array[]
  ): void {
    const insChunk = db.prepare(
      `INSERT OR REPLACE INTO chunks (
        chunk_id, article_id, expert_id, expert_name, title, chunk_index,
        section_path, text, parent_text, is_personal_note, char_len
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insFts = db.prepare(
      `INSERT INTO chunks_fts (chunk_id, expert_id, title_tokens, section_tokens, body_tokens)
       VALUES (?, ?, ?, ?, ?)`
    );
    const insEmb = db.prepare(
      `INSERT OR REPLACE INTO chunk_embeddings (chunk_id, expert_id, model, dims, vector)
       VALUES (?, ?, ?, ?, ?)`
    );

    // Exclude expertName from chunk-level title_tokens to prevent single-expert queries from inflating short intro/outro chunks
    const titleTokens = tokenizeBilingualForFts(`${article.title} ${tagsText}`);

    for (let i = 0; i < chunks.length; i += 1) {
      const ch = chunks[i];
      const chunkId = `${article.id}#${ch.chunkIndex}`;
      insChunk.run(
        chunkId,
        article.id,
        article.expertId,
        expertName,
        article.title,
        ch.chunkIndex,
        ch.sectionPath,
        ch.text,
        ch.parentText,
        ch.isPersonalNote ? 1 : 0,
        ch.text.length
      );
      insFts.run(
        chunkId,
        article.expertId,
        titleTokens,
        tokenizeBilingualForFts(ch.sectionPath),
        tokenizeBilingualForFts(ch.text)
      );
      if (embeddingModel && vectors[i]) {
        const vec = vectors[i];
        insEmb.run(chunkId, article.expertId, embeddingModel, vec.length, bufferFromFloat32(vec));
      }
    }
  }

  removeArticle(articleId: string): void {
    const db = this.ensureDb();
    const row = db
      .prepare('SELECT expert_id FROM indexed_docs WHERE article_id = ?')
      .get(articleId) as { expert_id: string } | undefined;
    db.exec('BEGIN');
    try {
      this.deleteArticleRowsInTx(db, articleId);
      db.exec('COMMIT');
      if (row?.expert_id) this.invalidateVectorCache(row.expert_id);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  removeExpert(expertId: string): void {
    const db = this.ensureDb();
    db.exec('BEGIN');
    try {
      const rows = db
        .prepare('SELECT chunk_id FROM chunks WHERE expert_id = ?')
        .all(expertId) as Array<{ chunk_id: string }>;
      const delFts = db.prepare('DELETE FROM chunks_fts WHERE chunk_id = ?');
      for (const r of rows) delFts.run(r.chunk_id);
      db.prepare('DELETE FROM chunk_embeddings WHERE expert_id = ?').run(expertId);
      db.prepare('DELETE FROM chunks WHERE expert_id = ?').run(expertId);
      db.prepare('DELETE FROM indexed_docs WHERE expert_id = ?').run(expertId);
      db.exec('COMMIT');
      this.invalidateVectorCache(expertId);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Synchronizes the full corpus against SQLite in a single serialized queue.
   * Prunes deleted articles, skips unchanged articles, and backfills missing embeddings.
   */
  enqueueFullSync(
    loader: () => Promise<{
      experts: ExpertProfile[];
      articles: ExpertArticleMeta[];
      readArticle: (article: ExpertArticleMeta) => Promise<{
        content: string;
        annotations: ExpertArticleAnnotations;
        imageOcrMap?: Record<string, string>;
      }>;
      prepareOcr?: (onProgress: (msg: string) => void) => Promise<Record<string, string>>;
    }>,
    options?: { force?: boolean; withEmbeddings?: boolean }
  ): Promise<ExpertRagIndexStatus> {
    const job = this.syncQueue.then(async () => {
      this.indexing = true;
      this.progressPct = 0;
      this.progressMessage = options?.force ? '正在全量重建索引...' : '正在增量检查知识库变更...';
      this.lastError = undefined;

      try {
        const db = this.ensureDb();
        const { experts, articles, readArticle, prepareOcr } = await loader();
        this.totalKnownDocs = articles.length;
        const expertNameById = new Map(experts.map((e) => [e.id, e.name]));

        // Prune stale docs no longer in index.json
        const activeIds = new Set(articles.map((a) => a.id));
        const storedRows = db
          .prepare('SELECT article_id FROM indexed_docs')
          .all() as Array<{ article_id: string }>;
        for (const row of storedRows) {
          if (!activeIds.has(row.article_id)) {
            this.removeArticle(row.article_id);
          }
        }

        const withEmbeddings = options?.withEmbeddings !== false;
        if (withEmbeddings) {
          await this.provider.isAvailable(true);
        }

        let sharedOcrMap: Record<string, string> | undefined;
        if (prepareOcr) {
          sharedOcrMap = await prepareOcr((msg) => {
            this.progressMessage = msg;
          }).catch(() => undefined);
        }

        const total = articles.length;
        let changedCount = 0;
        for (let i = 0; i < total; i += 1) {
          const art = articles[i];
          const expName = expertNameById.get(art.expertId);
          if (!expName) continue;
          const { content, annotations, imageOcrMap } = await readArticle(art);
          const res = await this.indexArticle(
            {
              article: art,
              expertName: expName,
              content,
              annotations,
              imageOcrMap: imageOcrMap ?? sharedOcrMap,
            },
            { withEmbeddings, force: options?.force }
          );
          if (res.action !== 'skipped') changedCount += 1;

          this.progressPct = total > 0 ? Math.round(((i + 1) / total) * 100) : 100;
          if ((i + 1) % 5 === 0 || i + 1 === total) {
            this.progressMessage = `已处理 ${i + 1}/${total} 篇（更新 ${changedCount} 篇）`;
          }
        }

        this.lastSyncedAt = new Date().toISOString();
        this.progressPct = 100;
        this.progressMessage =
          changedCount > 0 ? `同步完成（更新 ${changedCount} 篇）` : '索引已为最新';
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        this.progressMessage = `索引同步异常：${this.lastError}`;
      } finally {
        this.indexing = false;
      }
    });

    this.syncQueue = job.catch(() => undefined);
    return job.then(() => this.getStatus());
  }

  enqueueSingleTask(task: () => Promise<void>): void {
    this.syncQueue = this.syncQueue
      .then(task)
      .catch((err) => {
        this.lastError = err instanceof Error ? err.message : String(err);
      });
  }

  private getExpertVectorCache(expertId: string, model: string): ExpertVectorCache | null {
    const cached = this.vectorCache.get(expertId);
    if (cached && cached.model === model) return cached;

    const db = this.ensureDb();
    const rows = db
      .prepare('SELECT chunk_id, dims, vector FROM chunk_embeddings WHERE expert_id = ? AND model = ?')
      .all(expertId, model) as Array<{ chunk_id: string; dims: number; vector: Uint8Array }>;

    if (rows.length === 0) {
      return null;
    }

    const dims = Number(rows[0].dims) || 0;
    if (dims <= 0) return null;

    const validRows = rows.filter((r) => Number(r.dims) === dims && r.vector.byteLength === dims * 4);
    if (validRows.length === 0) return null;

    const matrix = new Float32Array(validRows.length * dims);
    const chunkIds: string[] = new Array(validRows.length);
    for (let i = 0; i < validRows.length; i += 1) {
      chunkIds[i] = validRows[i].chunk_id;
      const vec = float32FromBlob(validRows[i].vector, dims);
      matrix.set(vec, i * dims);
    }

    const entry: ExpertVectorCache = { model, dims, chunkIds, matrix };
    this.vectorCache.set(expertId, entry);
    return entry;
  }

  /**
   * Hybrid Search (SQLite FTS5 BM25 + L2-normalized Vector Cosine + RRF Fusion + Small-to-Big Expansion).
   */
  async search(options: {
    query: string;
    targetExpertIds?: string[];
    targetArticleId?: string;
    excludeArticleIds?: string[];
    perExpertBalance?: boolean;
    maxPassages?: number;
    maxTotalChars?: number;
    allowVectorQuery?: boolean;
    boostArticleIds?: string[];
  }): Promise<{
    passages: RagRetrievedPassage[];
    citations: ExpertChatCitation[];
    meta: ExpertRetrievalMeta;
  }> {
    const t0 = performance.now();
    const db = this.ensureDb();
    const maxPassages = options.maxPassages ?? 8;
    const maxTotalChars = options.maxTotalChars ?? 6000;
    const targetArticleId = options.targetArticleId?.trim() || null;
    const excludeSet =
      options.excludeArticleIds && options.excludeArticleIds.length > 0
        ? new Set(options.excludeArticleIds)
        : null;
    const targetIds =
      options.targetExpertIds && options.targetExpertIds.length > 0
        ? Array.from(new Set(options.targetExpertIds))
        : null;

    const isChunkAllowed = (chunkId: string): boolean => {
      const hashIdx = chunkId.indexOf('#');
      const artId = hashIdx >= 0 ? chunkId.slice(0, hashIdx) : chunkId;
      if (targetArticleId && artId !== targetArticleId) return false;
      if (excludeSet && excludeSet.has(artId)) return false;
      return true;
    };

    // Count scoped indexed docs
    let scannedDocs = 0;
    let scopedExpertIds: string[] = [];
    if (targetArticleId) {
      const row = db
        .prepare('SELECT expert_id FROM indexed_docs WHERE article_id = ?')
        .get(targetArticleId) as { expert_id: string } | undefined;
      if (row) {
        scannedDocs = 1;
        scopedExpertIds = [row.expert_id];
      }
    } else if (targetIds) {
      const ph = targetIds.map(() => '?').join(',');
      const row = db
        .prepare(`SELECT COUNT(*) as cnt FROM indexed_docs WHERE expert_id IN (${ph})`)
        .get(...targetIds) as { cnt: number };
      scannedDocs = Math.max(0, (Number(row?.cnt) || 0) - (excludeSet ? excludeSet.size : 0));
      scopedExpertIds = targetIds;
    } else {
      const rows = db
        .prepare('SELECT DISTINCT expert_id FROM indexed_docs')
        .all() as Array<{ expert_id: string }>;
      scopedExpertIds = rows.map((r) => r.expert_id);
      const cntRow = db.prepare('SELECT COUNT(*) as cnt FROM indexed_docs').get() as { cnt: number };
      scannedDocs = Math.max(0, (Number(cntRow?.cnt) || 0) - (excludeSet ? excludeSet.size : 0));
    }

    if (scannedDocs === 0) {
      return {
        passages: [],
        citations: [],
        meta: {
          mode: 'fts5_only',
          latencyMs: Math.round(performance.now() - t0),
          scannedDocs: 0,
          candidateChunks: 0,
          selectedPassages: 0,
          ftsHits: 0,
          vectorHits: 0,
        },
      };
    }

    // 1. Sparse Path: SQLite FTS5 BM25 with adaptive column weights
    const ftsRankByChunk = new Map<string, number>();
    let excludeExpertTerms: string[] | undefined;
    if (scopedExpertIds.length === 1) {
      const expRow = db
        .prepare('SELECT expert_name FROM indexed_docs WHERE expert_id = ? LIMIT 1')
        .get(scopedExpertIds[0]) as { expert_name: string } | undefined;
      if (expRow?.expert_name) {
        excludeExpertTerms = [expRow.expert_name];
      }
    }
    const matchExpr = buildSafeFtsMatchQuery(options.query, { excludeTerms: excludeExpertTerms });
    const [wTitle, wSection, wBody] = targetArticleId
      ? [0.2, 2.4, 1.6]
      : scannedDocs <= 10
        ? [1.0, 2.4, 1.6]
        : [2.0, 2.2, 1.4];

    if (matchExpr) {
      try {
        let ftsRows: Array<{ chunk_id: string; rank: number }>;
        if (targetArticleId) {
          ftsRows = db
            .prepare(
              `SELECT chunk_id, bm25(chunks_fts, 0.0, 0.0, ?, ?, ?) AS rank
               FROM chunks_fts
               WHERE chunks_fts MATCH ? AND chunk_id LIKE ?
               ORDER BY rank ASC
               LIMIT 80`
            )
            .all(wTitle, wSection, wBody, matchExpr, `${targetArticleId}#%`) as Array<{
            chunk_id: string;
            rank: number;
          }>;
        } else if (targetIds) {
          const ph = targetIds.map(() => '?').join(',');
          ftsRows = db
            .prepare(
              `SELECT chunk_id, bm25(chunks_fts, 0.0, 0.0, ?, ?, ?) AS rank
               FROM chunks_fts
               WHERE chunks_fts MATCH ? AND expert_id IN (${ph})
               ORDER BY rank ASC
               LIMIT 100`
            )
            .all(wTitle, wSection, wBody, matchExpr, ...targetIds) as Array<{
            chunk_id: string;
            rank: number;
          }>;
        } else {
          ftsRows = db
            .prepare(
              `SELECT chunk_id, bm25(chunks_fts, 0.0, 0.0, ?, ?, ?) AS rank
               FROM chunks_fts
               WHERE chunks_fts MATCH ?
               ORDER BY rank ASC
               LIMIT 100`
            )
            .all(wTitle, wSection, wBody, matchExpr) as Array<{ chunk_id: string; rank: number }>;
        }
        let rankCounter = 0;
        for (const r of ftsRows) {
          if (!isChunkAllowed(r.chunk_id)) continue;
          rankCounter += 1;
          ftsRankByChunk.set(r.chunk_id, rankCounter);
          if (rankCounter >= 64) break;
        }
      } catch {
        // Guard against unexpected FTS5 edge query errors
      }
    }

    // 2. Dense Path: L2-normalized Float32Array Cosine Scan
    const vecRankByChunk = new Map<string, number>();
    const vecSimByChunk = new Map<string, number>();
    const vecRefByChunk = new Map<string, Float32Array>();
    let topVecSim = 0;
    let floorVecSim = 0;
    let usedVector = false;
    const canTryVector = options.allowVectorQuery !== false && options.query.trim().length > 0;
    if (canTryVector && (await this.provider.isAvailable())) {
      const activeModel = this.provider.modelName;
      const caches: ExpertVectorCache[] = [];
      for (const expId of scopedExpertIds) {
        const c = this.getExpertVectorCache(expId, activeModel);
        if (c) caches.push(c);
      }

      if (caches.length > 0) {
        try {
          const [queryVec] = await this.provider.embedBatch([options.query.trim()]);
          if (queryVec && queryVec.length > 0) {
            const scored: Array<{ chunkId: string; sim: number; vec: Float32Array }> = [];
            for (const cache of caches) {
              if (cache.dims !== queryVec.length) continue;
              const { matrix, dims, chunkIds } = cache;
              const n = chunkIds.length;
              for (let row = 0; row < n; row += 1) {
                const cid = chunkIds[row];
                if (!isChunkAllowed(cid)) continue;
                const base = row * dims;
                let dot = 0;
                for (let d = 0; d < dims; d += 1) {
                  dot += matrix[base + d] * queryVec[d];
                }
                if (dot > 0.18) {
                  scored.push({
                    chunkId: cid,
                    sim: dot,
                    vec: matrix.subarray(base, base + dims),
                  });
                }
              }
            }
            scored.sort((a, b) => b.sim - a.sim);
            if (scored.length > 0) {
              topVecSim = scored[0].sim;
              floorVecSim = scored[Math.min(scored.length - 1, 29)].sim;
            }
            const topVec = scored.slice(0, 64);
            for (let i = 0; i < topVec.length; i += 1) {
              vecRankByChunk.set(topVec[i].chunkId, i + 1);
              vecSimByChunk.set(topVec[i].chunkId, topVec[i].sim);
              vecRefByChunk.set(topVec[i].chunkId, topVec[i].vec);
            }
            usedVector = true;
          }
        } catch {
          // Gracefully fall back to FTS5 only
          usedVector = false;
        }
      }
    }

    // 3. Collect candidate chunk IDs (or fallback to pinned/recent chunks if query had 0 hits)
    const candidateIdSet = new Set<string>([...ftsRankByChunk.keys(), ...vecRankByChunk.keys()]);
    if (candidateIdSet.size === 0) {
      let fallbackRows: Array<{ chunk_id: string }>;
      if (targetArticleId) {
        fallbackRows = db
          .prepare(
            `SELECT chunk_id FROM chunks WHERE article_id = ? ORDER BY chunk_index ASC LIMIT ?`
          )
          .all(targetArticleId, maxPassages) as Array<{ chunk_id: string }>;
      } else if (targetIds) {
        const ph = targetIds.map(() => '?').join(',');
        fallbackRows = db
          .prepare(
            `SELECT c.chunk_id
             FROM chunks c
             JOIN indexed_docs d ON c.article_id = d.article_id
             WHERE c.expert_id IN (${ph}) AND c.chunk_index <= 1
             ORDER BY d.pinned DESC, d.updated_at DESC
             LIMIT ?`
          )
          .all(...targetIds, maxPassages * 3) as Array<{ chunk_id: string }>;
      } else {
        fallbackRows = db
          .prepare(
            `SELECT c.chunk_id
             FROM chunks c
             JOIN indexed_docs d ON c.article_id = d.article_id
             WHERE c.chunk_index <= 1
             ORDER BY d.pinned DESC, d.updated_at DESC
             LIMIT ?`
          )
          .all(maxPassages * 3) as Array<{ chunk_id: string }>;
      }
      for (const r of fallbackRows) {
        if (isChunkAllowed(r.chunk_id)) candidateIdSet.add(r.chunk_id);
      }
    }

    const candidateIds = Array.from(candidateIdSet);
    if (candidateIds.length === 0) {
      return {
        passages: [],
        citations: [],
        meta: {
          mode: usedVector ? 'hybrid' : 'fts5_only',
          latencyMs: Math.round(performance.now() - t0),
          scannedDocs,
          candidateChunks: 0,
          selectedPassages: 0,
          ftsHits: ftsRankByChunk.size,
          vectorHits: vecRankByChunk.size,
          embeddingModel: usedVector ? this.provider.modelName : undefined,
        },
      };
    }

    // Fetch chunk details + doc metadata in one query
    const ph = candidateIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT c.chunk_id, c.article_id, c.expert_id, c.expert_name, c.title,
                c.chunk_index, c.section_path, c.text, c.parent_text, c.is_personal_note,
                d.pinned, d.kind
         FROM chunks c
         JOIN indexed_docs d ON c.article_id = d.article_id
         WHERE c.chunk_id IN (${ph})`
      )
      .all(...candidateIds) as Array<{
      chunk_id: string;
      article_id: string;
      expert_id: string;
      expert_name: string;
      title: string;
      chunk_index: number;
      section_path: string;
      text: string;
      parent_text: string;
      is_personal_note: number;
      pinned: number;
      kind: string;
    }>;

    // 4. Dense-Calibrated RRF Fusion (k = 24) + Meta-Section Dampening + Domain Boosts
    const RRF_K = 24;
    const META_SECTION_RE =
      /^(?:写在最后|后记|结语|免责声明|这篇.*怎么读|目录|关于作者)|(?:^|>\s*)(?:附录|出处|参考资料|参考文献|延伸阅读|术语表)/i;
    const META_INTENT_RE =
      /出处|来源|参考|原帖|访谈|直播|目录|怎么读|先读|推荐阅读|术语表|名词解释/i;
    const queryWantsMeta = META_INTENT_RE.test(options.query);
    const simSpread = Math.max(0.05, topVecSim - floorVecSim);
    const boostSet = new Set(options.boostArticleIds || []);

    const fused = rows.map((r) => {
      const ftsRank = ftsRankByChunk.get(r.chunk_id);
      const vecRank = vecRankByChunk.get(r.chunk_id);
      const vecSim = vecSimByChunk.get(r.chunk_id);

      let score = 0;
      if (ftsRank !== undefined) score += 1.0 / (RRF_K + ftsRank);
      if (vecRank !== undefined) score += 1.25 / (RRF_K + vecRank);
      if (usedVector && vecSim !== undefined && topVecSim > 0.25) {
        const relSim = Math.max(0, Math.min(1, (vecSim - floorVecSim) / simSpread));
        score += 0.032 * relSim;
      }

      if (r.is_personal_note) score += 0.014;
      if (r.pinned && scannedDocs > 5) score += 0.002;
      if (r.kind === 'knowledge' || r.kind === 'prompt') score += 0.002;
      if (boostSet.has(r.article_id) && scannedDocs > 3) score += 0.004;

      // Intent-aware dampening for boilerplate/meta sections and ultra-short fragments
      if (!r.is_personal_note) {
        if (!queryWantsMeta && r.section_path && META_SECTION_RE.test(r.section_path)) {
          score *= 0.52;
        }
        if (r.text.includes('纯文本检索未展开图中细节')) {
          score *= 0.68;
        } else if (r.text.length < 65) {
          score *= 0.72;
        }
      }
      return { row: r, score };
    });
    fused.sort((a, b) => b.score - a.score);

    // 5. Dynamic Diversity Quota + Quality Gate + Vector MMR Near-Duplicate Suppression + Small-to-Big Expansion
    const selectedRaw: typeof fused = [];
    const selectedVecs: Float32Array[] = [];
    const perArticleCount = new Map<string, number>();
    const perArticleChunkIndices = new Map<string, number[]>();
    const perExpertCount = new Map<string, number>();
    const distinctExperts = new Set(scopedExpertIds).size;
    const maxPerExpert =
      options.perExpertBalance && distinctExperts > 1
        ? Math.max(2, Math.ceil(maxPassages / distinctExperts))
        : maxPassages;

    const softMaxPerArticle =
      targetArticleId || scannedDocs <= 2
        ? maxPassages
        : scannedDocs <= 5
          ? Math.max(4, Math.ceil(maxPassages * 0.7))
          : 3;
    const hardMaxPerArticle =
      targetArticleId || scannedDocs <= 5 ? maxPassages : Math.min(maxPassages, 4);
    const topFusedScore = fused[0]?.score ?? 0;

    const isNearDuplicateVec = (chunkId: string): boolean => {
      if (!usedVector || selectedVecs.length === 0) return false;
      const candVec = vecRefByChunk.get(chunkId);
      if (!candVec) return false;
      for (const sv of selectedVecs) {
        if (sv.length !== candVec.length) continue;
        let dot = 0;
        for (let d = 0; d < sv.length; d += 1) {
          dot += sv[d] * candVec[d];
        }
        if (dot > 0.91) return true;
      }
      return false;
    };

    let usedChars = 0;
    const tryAdd = (
      item: (typeof fused)[number],
      enforceExpertCap: boolean,
      articleCap: number
    ) => {
      if (selectedRaw.length >= maxPassages) return false;
      if (selectedRaw.includes(item)) return false;
      // Relative quality floor: once we have >= 3 strong passages, skip weak filler articles
      if (selectedRaw.length >= 3 && topFusedScore > 0 && item.score < topFusedScore * 0.42) {
        return false;
      }
      const artCount = perArticleCount.get(item.row.article_id) || 0;
      if (artCount >= articleCap) return false;
      if (enforceExpertCap && (perExpertCount.get(item.row.expert_id) || 0) >= maxPerExpert) {
        return false;
      }
      // Suppress near-duplicate passages (e.g. duplicate translated editions) via in-memory cosine check
      if (isNearDuplicateVec(item.row.chunk_id)) {
        return false;
      }
      // Avoid selecting immediately adjacent chunk whose parent window already overlaps
      const prevIndices = perArticleChunkIndices.get(item.row.article_id) || [];
      const useCompact = prevIndices.some((idx) => Math.abs(idx - item.row.chunk_index) <= 1);
      const effectiveText = useCompact ? item.row.text : item.row.parent_text || item.row.text;
      if (usedChars + effectiveText.length > maxTotalChars && selectedRaw.length >= 2) {
        return false;
      }

      selectedRaw.push(item);
      const v = vecRefByChunk.get(item.row.chunk_id);
      if (v) selectedVecs.push(v);
      usedChars += effectiveText.length;
      perArticleCount.set(item.row.article_id, artCount + 1);
      perArticleChunkIndices.set(item.row.article_id, [...prevIndices, item.row.chunk_index]);
      perExpertCount.set(item.row.expert_id, (perExpertCount.get(item.row.expert_id) || 0) + 1);
      return true;
    };

    // Pass 1: Diversity-aware selection
    for (const item of fused) {
      if (selectedRaw.length >= maxPassages) break;
      tryAdd(item, true, softMaxPerArticle);
    }
    // Pass 2: Backfill remaining slots with slightly relaxed per-article / per-expert cap
    if (selectedRaw.length < maxPassages) {
      for (const item of fused) {
        if (selectedRaw.length >= maxPassages) break;
        tryAdd(item, false, hardMaxPerArticle);
      }
    }

    // Build expanded passages, compacting duplicate adjacent parent windows
    const seenChunkIdxByArticle = new Map<string, number[]>();
    let passages: RagRetrievedPassage[] = selectedRaw.map(({ row, score }) => {
      const seen = seenChunkIdxByArticle.get(row.article_id) || [];
      const overlapsSibling = seen.some((idx) => Math.abs(idx - row.chunk_index) <= 1);
      seen.push(row.chunk_index);
      seenChunkIdxByArticle.set(row.article_id, seen);
      const expanded = overlapsSibling ? row.text : row.parent_text || row.text;
      return {
        chunkId: row.chunk_id,
        articleId: row.article_id,
        expertId: row.expert_id,
        expertName: row.expert_name,
        title: row.title,
        heading: row.section_path,
        text: expanded,
        snippet: row.text.slice(0, 90),
        isPersonalNote: Boolean(row.is_personal_note),
        score,
      };
    });

    // Citations keep strict relevance order (top-1 first)
    const citations: ExpertChatCitation[] = [];
    const seenArt = new Set<string>();
    for (const p of passages) {
      if (seenArt.has(p.articleId)) continue;
      seenArt.add(p.articleId);
      citations.push({
        articleId: p.articleId,
        expertId: p.expertId,
        expertName: p.expertName,
        title: p.title,
        snippet: p.snippet,
        sectionPath: p.heading || undefined,
      });
    }

    // Anti-Lost-in-the-Middle ordering for LLM prompt context when >= 4 passages:
    // place #1 at start, #2 at end, #3 second, #4 second-to-last, etc.
    if (passages.length >= 4) {
      const left: RagRetrievedPassage[] = [];
      const right: RagRetrievedPassage[] = [];
      passages.forEach((p, idx) => {
        if (idx % 2 === 0) left.push(p);
        else right.unshift(p);
      });
      passages = [...left, ...right];
    }

    const mode: ExpertRagMode = usedVector ? 'hybrid' : 'fts5_only';
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));

    return {
      passages,
      citations,
      meta: {
        mode,
        latencyMs,
        scannedDocs,
        candidateChunks: candidateIds.length,
        selectedPassages: passages.length,
        ftsHits: ftsRankByChunk.size,
        vectorHits: vecRankByChunk.size,
        embeddingModel: usedVector ? this.provider.modelName : undefined,
      },
    };
  }

  /**
   * Builds a deterministic, compact Knowledge Map (TOC) from SQLite for stable System Prompt injection
   * (friendly to DeepSeek automatic KV Prefix Caching across turns).
   * - Single long article: full deduplicated chapter/section outline
   * - Small expert (<= 12 docs): every article ID + title + chapter headings
   * - Large expert (> 12 docs): total count, top tags, featured/pinned articles + hint to use list_expert_articles
   */
  buildKnowledgeMap(options: {
    expertIds?: string[];
    targetArticleId?: string;
    maxChars?: number;
  }): string {
    const db = this.ensureDb();
    const maxChars = options.maxChars ?? 1400;

    if (options.targetArticleId) {
      const rows = db
        .prepare(
          `SELECT section_path FROM chunks
           WHERE article_id = ? AND is_personal_note = 0
           ORDER BY chunk_index ASC`
        )
        .all(options.targetArticleId) as Array<{ section_path: string }>;
      const seen = new Set<string>();
      const headings: string[] = [];
      for (const r of rows) {
        const sp = (r.section_path || '').trim();
        if (!sp) continue;
        // Collapse repetitive video timestamp slide leaves (`> Slide 12 · 2:48`) into their parent chapter
        const parts = sp.split(' > ');
        const leaf = parts[parts.length - 1] || '';
        const normalized =
          parts.length >= 2 && /^Slide\s+\d+\s*[·•]/i.test(leaf)
            ? parts.slice(0, -1).join(' > ')
            : sp;
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        headings.push(normalized);
      }
      if (headings.length === 0) return '';
      const lines = ['【本篇完整章节目录（可用 read_article_section 直接精读任一章节）】'];
      let used = lines[0].length;
      for (const h of headings) {
        const line = `- ${h}`;
        if (used + line.length + 1 > maxChars) {
          lines.push(`...（共 ${headings.length} 个章节，其余可用 read_article_section 按关键词定位）`);
          break;
        }
        lines.push(line);
        used += line.length + 1;
      }
      return lines.join('\n');
    }

    const expIds =
      options.expertIds && options.expertIds.length > 0
        ? Array.from(new Set(options.expertIds)).sort()
        : null;
    const docs = expIds
      ? (db
          .prepare(
            `SELECT article_id, expert_id, expert_name, title, tags_text, pinned, chunk_count
             FROM indexed_docs
             WHERE expert_id IN (${expIds.map(() => '?').join(',')})
             ORDER BY expert_id ASC, pinned DESC, article_id ASC`
          )
          .all(...expIds) as Array<{
          article_id: string;
          expert_id: string;
          expert_name: string;
          title: string;
          tags_text: string;
          pinned: number;
          chunk_count: number;
        }>)
      : (db
          .prepare(
            `SELECT article_id, expert_id, expert_name, title, tags_text, pinned, chunk_count
             FROM indexed_docs
             ORDER BY expert_id ASC, pinned DESC, article_id ASC`
          )
          .all() as Array<{
          article_id: string;
          expert_id: string;
          expert_name: string;
          title: string;
          tags_text: string;
          pinned: number;
          chunk_count: number;
        }>);

    if (docs.length === 0) return '';

    // Small corpus (<= 12 docs): emit complete article + chapter tree
    if (docs.length <= 12) {
      const secStmt = db.prepare(
        `SELECT section_path FROM chunks
         WHERE article_id = ? AND is_personal_note = 0
         ORDER BY chunk_index ASC`
      );
      const lines: string[] = [
        `【知识库完整目录地图（共 ${docs.length} 篇；若需精读某章全文可调用 read_article_section）】`,
      ];
      let used = lines[0].length;
      for (const d of docs) {
        const rawSecs = secStmt.all(d.article_id) as Array<{ section_path: string }>;
        const seenTop = new Set<string>();
        const topChapters: string[] = [];
        const seenFull = new Set<string>();
        const subHeadings: string[] = [];

        for (const s of rawSecs) {
          const sp = (s.section_path || '').trim();
          if (!sp) continue;
          const parts = sp.split(' > ');
          const top = parts[0];
          if (top && !seenTop.has(top)) {
            seenTop.add(top);
            topChapters.push(top);
          }
          const leaf = parts[parts.length - 1] || '';
          if (parts.length >= 2 && !/^Slide\s+\d+\s*[·•]/i.test(leaf) && !seenFull.has(leaf)) {
            seenFull.add(leaf);
            subHeadings.push(leaf);
          }
        }

        // Prefer compact full top-level chapter coverage; if an article has few top headings, include sub-headings
        const chosen =
          topChapters.length >= 4
            ? topChapters.slice(0, 16)
            : Array.from(new Set([...topChapters, ...subHeadings])).slice(0, 12);

        const headerLine = `- [${d.article_id}] 《${d.title}》（${d.chunk_count} 块${d.pinned ? ' · 精选' : ''}）`;
        const secLine = chosen.length > 0 ? `  章节：${chosen.join(' | ')}` : '';
        const block = secLine ? `${headerLine}\n${secLine}` : headerLine;
        if (used + block.length + 1 > maxChars && lines.length > 1) {
          lines.push(headerLine.slice(0, Math.max(40, maxChars - used - 2)));
          break;
        }
        lines.push(block);
        used += block.length + 1;
      }
      return lines.join('\n').slice(0, maxChars);
    }

    // Large corpus (> 12 docs): compact tag distribution + featured articles + tool hint
    const tagCounts = new Map<string, number>();
    for (const d of docs) {
      for (const t of (d.tags_text || '').split(/\s+/).filter(Boolean)) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
    }
    const topTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12)
      .map(([t, c]) => `${t}(${c})`)
      .join('、');

    const lines: string[] = [
      `【知识库概览地图（共收录 ${docs.length} 篇；如需按主题盘点文章清单请调用 list_expert_articles）】`,
    ];
    if (topTags) lines.push(`高频主题标签：${topTags}`);
    const featured = docs.slice(0, 12);
    lines.push('代表/精选篇目：');
    let used = lines.join('\n').length;
    for (const d of featured) {
      const item = `- [${d.article_id}] 《${d.title}》`;
      if (used + item.length + 1 > maxChars) break;
      lines.push(item);
      used += item.length + 1;
    }
    return lines.join('\n').slice(0, maxChars);
  }

  /**
   * Read-only tool helper: fetches a contiguous section of an article directly from indexed chunks
   * (including cached OCR text and preserved Markdown URLs), enforcing allowedExpertIds scope.
   */
  readArticleSection(options: {
    articleId: string;
    sectionKeyword?: string;
    allowedExpertIds?: string[];
    maxChars?: number;
  }): {
    found: boolean;
    error?: string;
    articleId?: string;
    expertId?: string;
    expertName?: string;
    title?: string;
    matchedSection?: string;
    text?: string;
    chunkIds?: string[];
    citation?: ExpertChatCitation;
  } {
    const db = this.ensureDb();
    const articleId = (options.articleId || '').trim();
    const maxChars = options.maxChars ?? 3400;
    if (!articleId) return { found: false, error: '缺少 articleId 参数' };

    const doc = db
      .prepare('SELECT article_id, expert_id, expert_name, title FROM indexed_docs WHERE article_id = ?')
      .get(articleId) as
      | { article_id: string; expert_id: string; expert_name: string; title: string }
      | undefined;

    if (!doc) {
      return { found: false, error: `未在知识库索引中找到文章 ${articleId}` };
    }
    if (
      options.allowedExpertIds &&
      options.allowedExpertIds.length > 0 &&
      !options.allowedExpertIds.includes(doc.expert_id)
    ) {
      return { found: false, error: '该文章不在当前咨询专家的允许访问范围内' };
    }

    const allChunks = db
      .prepare(
        `SELECT chunk_id, chunk_index, section_path, text
         FROM chunks
         WHERE article_id = ? AND is_personal_note = 0
         ORDER BY chunk_index ASC`
      )
      .all(articleId) as Array<{
      chunk_id: string;
      chunk_index: number;
      section_path: string;
      text: string;
    }>;

    if (allChunks.length === 0) {
      return { found: false, error: '该文章暂无可用正文片段' };
    }

    const kw = (options.sectionKeyword || '').trim().toLowerCase();
    let matched: typeof allChunks = [];

    if (!kw || /^(?:开头|开篇|导语|intro|overview|首页)$/.test(kw)) {
      matched = allChunks.slice(0, 5);
    } else {
      // 1. Direct substring match on section_path
      matched = allChunks.filter((c) => c.section_path.toLowerCase().includes(kw));

      // 2. Token-overlap match on section_path (handles partial chapter names like "第五章" or "真实团队")
      if (matched.length === 0) {
        const kwTokens = extractQueryTokensForFts(kw);
        if (kwTokens.length > 0) {
          const scored = allChunks
            .map((c) => {
              const sp = c.section_path.toLowerCase();
              let hits = 0;
              for (const t of kwTokens) {
                if (sp.includes(t)) hits += 1;
              }
              return { c, hits };
            })
            .filter((x) => x.hits > 0);
          if (scored.length > 0) {
            const bestHits = Math.max(...scored.map((x) => x.hits));
            matched = scored.filter((x) => x.hits >= bestHits).map((x) => x.c);
          }
        }
      }

      // 3. Fallback: substring match on chunk body text, plus immediate sibling context
      if (matched.length === 0) {
        const bodyIdx = allChunks.findIndex((c) => c.text.toLowerCase().includes(kw));
        if (bodyIdx >= 0) {
          const start = Math.max(0, bodyIdx - 1);
          const end = Math.min(allChunks.length, bodyIdx + 3);
          matched = allChunks.slice(start, end);
        }
      }
    }

    if (matched.length === 0) {
      const avail = Array.from(new Set(allChunks.map((c) => c.section_path).filter(Boolean))).slice(0, 12);
      return {
        found: false,
        error: `在《${doc.title}》中未匹配到章节「${options.sectionKeyword}」。可用章节参考：${avail.join(' | ')}`,
      };
    }

    // Assemble contiguous text up to maxChars
    const parts: string[] = [];
    const chunkIds: string[] = [];
    let used = 0;
    let lastSec = '';
    for (const c of matched) {
      const secHeader = c.section_path && c.section_path !== lastSec ? `### ${c.section_path}\n` : '';
      const piece = `${secHeader}${c.text}`;
      if (used + piece.length > maxChars && parts.length > 0) break;
      parts.push(piece);
      chunkIds.push(c.chunk_id);
      used += piece.length + 2;
      lastSec = c.section_path;
    }

    const matchedSection = matched[0].section_path || doc.title;
    const text = parts.join('\n\n');
    return {
      found: true,
      articleId: doc.article_id,
      expertId: doc.expert_id,
      expertName: doc.expert_name,
      title: doc.title,
      matchedSection,
      text,
      chunkIds,
      citation: {
        articleId: doc.article_id,
        expertId: doc.expert_id,
        expertName: doc.expert_name,
        title: doc.title,
        snippet: matched[0].text.slice(0, 90),
        sectionPath: matchedSection || undefined,
      },
    };
  }

  /**
   * Read-only tool helper: lists/filters expert articles by keyword or tag along with top section headings.
   */
  listExpertArticles(options: {
    expertIds?: string[];
    keyword?: string;
    tag?: string;
    limit?: number;
  }): Array<{
    articleId: string;
    expertId: string;
    expertName: string;
    title: string;
    tags: string[];
    chunkCount: number;
    sampleSections: string[];
  }> {
    const db = this.ensureDb();
    const limit = Math.max(1, Math.min(20, options.limit ?? 12));
    const expIds =
      options.expertIds && options.expertIds.length > 0
        ? Array.from(new Set(options.expertIds))
        : null;

    const docs = expIds
      ? (db
          .prepare(
            `SELECT article_id, expert_id, expert_name, title, tags_text, pinned, chunk_count
             FROM indexed_docs
             WHERE expert_id IN (${expIds.map(() => '?').join(',')})
             ORDER BY pinned DESC, updated_at DESC, article_id ASC`
          )
          .all(...expIds) as Array<{
          article_id: string;
          expert_id: string;
          expert_name: string;
          title: string;
          tags_text: string;
          pinned: number;
          chunk_count: number;
        }>)
      : (db
          .prepare(
            `SELECT article_id, expert_id, expert_name, title, tags_text, pinned, chunk_count
             FROM indexed_docs
             ORDER BY pinned DESC, updated_at DESC, article_id ASC`
          )
          .all() as Array<{
          article_id: string;
          expert_id: string;
          expert_name: string;
          title: string;
          tags_text: string;
          pinned: number;
          chunk_count: number;
        }>);

    const kw = (options.keyword || '').trim().toLowerCase();
    const tag = (options.tag || '').trim().toLowerCase();
    const kwTokens = kw ? extractQueryTokensForFts(kw) : [];

    const secStmt = db.prepare(
      `SELECT DISTINCT section_path FROM chunks
       WHERE article_id = ? AND is_personal_note = 0 AND section_path != ''
       LIMIT 10`
    );

    const scored: Array<{
      doc: (typeof docs)[number];
      sections: string[];
      score: number;
    }> = [];

    for (const d of docs) {
      const tags = (d.tags_text || '').split(/\s+/).filter(Boolean);
      const tagsLow = d.tags_text.toLowerCase();
      if (tag && !tagsLow.includes(tag)) continue;

      const titleLow = d.title.toLowerCase();
      const secs = (secStmt.all(d.article_id) as Array<{ section_path: string }>).map(
        (r) => r.section_path
      );
      const secsLow = secs.join(' ').toLowerCase();

      if (kw) {
        let s = 0;
        if (titleLow.includes(kw)) s += 8;
        if (tagsLow.includes(kw)) s += 5;
        if (secsLow.includes(kw)) s += 4;
        for (const t of kwTokens) {
          if (titleLow.includes(t)) s += 3;
          if (tagsLow.includes(t)) s += 2;
          if (secsLow.includes(t)) s += 1.5;
        }
        if (s === 0) continue;
        scored.push({ doc: d, sections: secs.slice(0, 6), score: s + (d.pinned ? 1 : 0) });
      } else {
        scored.push({ doc: d, sections: secs.slice(0, 6), score: d.pinned ? 2 : 1 });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ doc, sections }) => ({
      articleId: doc.article_id,
      expertId: doc.expert_id,
      expertName: doc.expert_name,
      title: doc.title,
      tags: (doc.tags_text || '').split(/\s+/).filter(Boolean),
      chunkCount: doc.chunk_count,
      sampleSections: sections,
    }));
  }

  async getStatus(totalDocsOverride?: number): Promise<ExpertRagIndexStatus> {
    const db = this.ensureDb();
    const docCnt = db.prepare('SELECT COUNT(*) as cnt FROM indexed_docs').get() as { cnt: number };
    const chunkCnt = db.prepare('SELECT COUNT(*) as cnt FROM chunks').get() as { cnt: number };
    const embeddingAvailable = await this.provider.isAvailable();
    const activeModel = this.provider.modelName;

    let embeddedChunks = 0;
    if (activeModel) {
      const embCnt = db
        .prepare('SELECT COUNT(*) as cnt FROM chunk_embeddings WHERE model = ?')
        .get(activeModel) as { cnt: number };
      embeddedChunks = Number(embCnt?.cnt) || 0;
    }

    let dbSizeBytes = 0;
    if (this.dbPath !== ':memory:') {
      try {
        const st = await fs.stat(this.dbPath);
        dbSizeBytes = st.size;
      } catch {
        dbSizeBytes = 0;
      }
    }

    const indexedDocs = Number(docCnt?.cnt) || 0;
    const totalChunks = Number(chunkCnt?.cnt) || 0;
    const mode: ExpertRagMode =
      embeddingAvailable && embeddedChunks > 0 ? 'hybrid' : 'fts5_only';

    return {
      mode,
      embeddingProvider: this.provider.kind,
      embeddingModel: activeModel,
      embeddingAvailable,
      totalDocs: totalDocsOverride ?? Math.max(this.totalKnownDocs, indexedDocs),
      indexedDocs,
      totalChunks,
      embeddedChunks,
      indexing: this.indexing,
      progressPct: this.progressPct,
      progressMessage: this.progressMessage,
      dbSizeBytes,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    };
  }
}

// Singleton instance used by the Stillwater Deck backend
export const expertRagEngine = new ExpertRagEngine();
