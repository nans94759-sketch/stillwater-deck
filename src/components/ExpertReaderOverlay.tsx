import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Edit3,
  ExternalLink,
  FolderOpen,
  Highlighter,
  Lightbulb,
  List,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  NotebookPen,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiTokenUsage,
  DeepSeekModelId,
  ExpertAiHighlightCandidate,
  ExpertAnnotationItem,
  ExpertArticleAnnotations,
  ExpertArticleDetail,
  ExpertArticleMeta,
  ExpertContentKind,
  ExpertHighlightColor,
  ExpertProfile,
} from '../../shared/types';
import { findQuoteMatchSpan } from '../../shared/annotations';
import { api } from '../lib/api';
import { ArticleAskPanel, type ArticleAskQuoteDraft } from './ArticleAskPanel';
import { InlineMarkdown, MarkdownView } from './MarkdownView';
import { AppSelect, AppTabs, Badge, Button, EmptyState, INPUT_CLASS } from './ui';

const COLOR_STYLES: Record<
  ExpertHighlightColor,
  {
    label: string;
    dot: string;
    mark: string;
    border: string;
    softBg: string;
  }
> = {
  yellow: {
    label: '重点',
    dot: 'bg-amber-400',
    mark: 'bg-amber-200/75 dark:bg-amber-400/30 border-b-2 border-amber-400/90 text-inherit rounded-[2px] px-[1px] cursor-pointer',
    border: 'border-l-amber-400',
    softBg: 'bg-amber-50/70 dark:bg-amber-500/10',
  },
  green: {
    label: '实操',
    dot: 'bg-emerald-400',
    mark: 'bg-emerald-200/75 dark:bg-emerald-400/30 border-b-2 border-emerald-400/90 text-inherit rounded-[2px] px-[1px] cursor-pointer',
    border: 'border-l-emerald-400',
    softBg: 'bg-emerald-50/70 dark:bg-emerald-500/10',
  },
  blue: {
    label: '思考',
    dot: 'bg-sky-400',
    mark: 'bg-sky-200/75 dark:bg-sky-400/30 border-b-2 border-sky-400/90 text-inherit rounded-[2px] px-[1px] cursor-pointer',
    border: 'border-l-sky-400',
    softBg: 'bg-sky-50/70 dark:bg-sky-500/10',
  },
  pink: {
    label: '疑问',
    dot: 'bg-rose-400',
    mark: 'bg-rose-200/75 dark:bg-rose-400/30 border-b-2 border-rose-400/90 text-inherit rounded-[2px] px-[1px] cursor-pointer',
    border: 'border-l-rose-400',
    softBg: 'bg-rose-50/70 dark:bg-rose-500/10',
  },
};

const ALL_COLORS: ExpertHighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

function extractTocHeadings(markdown: string): Array<{ id: string; level: number; text: string }> {
  const lines = markdown.replace(/\r/g, '').split('\n');
  const toc: Array<{ id: string; level: number; text: string }> = [];
  let inCode = false;
  let headingIdx = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (m) {
      const level = m[1].length;
      const text = m[2].replace(/\*\*/g, '').trim();
      const id = `md-h-${headingIdx++}`;
      if (level <= 2) {
        toc.push({ id, level, text });
      }
    }
  }
  return toc;
}

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\s#]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

function unwrapMarks(root: HTMLElement) {
  const marks = root.querySelectorAll('mark[data-annotation-id]');
  if (marks.length === 0) return;
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
  });
  root.normalize();
}

function applyHighlightsToDom(
  root: HTMLElement,
  items: ExpertAnnotationItem[],
  activeId: string | null,
  previewCandidate?: {
    id: string;
    quote: string;
    contextPrefix?: string;
    contextSuffix?: string;
  } | null
) {
  unwrapMarks(root);
  const quotedItems = items.filter((it) => it.quote.trim().length > 0);
  const hasPreview = Boolean(previewCandidate && previewCandidate.quote.trim().length > 0);
  if (quotedItems.length === 0 && !hasPreview) return;

  // Build flat text index across text nodes inside prose
  const collectNodes = () => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list: Array<{ node: Text; start: number; end: number }> = [];
    let offset = 0;
    let cur = walker.nextNode();
    while (cur) {
      const txt = cur as Text;
      const val = txt.nodeValue || '';
      if (val.length > 0) {
        list.push({ node: txt, start: offset, end: offset + val.length });
        offset += val.length;
      }
      cur = walker.nextNode();
    }
    return { list, fullText: list.map((x) => x.node.nodeValue || '').join('') };
  };

  const wrapSpan = (
    quote: string,
    contextPrefix: string | undefined,
    contextSuffix: string | undefined,
    markId: string,
    cls: string,
    title?: string
  ) => {
    const { list, fullText } = collectNodes();
    const span = findQuoteMatchSpan(fullText, quote, contextPrefix, contextSuffix);
    if (!span) return;

    const slices: Array<{ node: Text; localStart: number; localEnd: number }> = [];
    for (const entry of list) {
      if (entry.end <= span.start) continue;
      if (entry.start >= span.end) break;
      if (entry.node.parentElement?.closest('mark[data-annotation-id]')) continue;
      slices.push({
        node: entry.node,
        localStart: Math.max(0, span.start - entry.start),
        localEnd: Math.min(entry.node.length, span.end - entry.start),
      });
    }

    for (let i = slices.length - 1; i >= 0; i -= 1) {
      const s = slices[i];
      if (s.localEnd <= s.localStart) continue;
      try {
        const range = document.createRange();
        range.setStart(s.node, s.localStart);
        range.setEnd(s.node, s.localEnd);
        const mark = document.createElement('mark');
        mark.setAttribute('data-annotation-id', markId);
        mark.className = cls;
        if (title) {
          mark.title = title;
        }
        range.surroundContents(mark);
      } catch {
        // Ignore edge-case boundary errors cleanly
      }
    }
  };

  // Apply oldest -> newest so newer annotations stay clearly visible if overlapping
  const ordered = [...quotedItems].reverse();
  for (const ann of ordered) {
    const isActive = ann.id === activeId;
    const cls = `${COLOR_STYLES[ann.color].mark}${
      isActive ? ' ring-2 ring-[var(--accent)] ring-offset-1' : ''
    }`;
    wrapSpan(
      ann.quote,
      ann.contextPrefix,
      ann.contextSuffix,
      ann.id,
      cls,
      ann.note ? `批注：${ann.note}` : undefined
    );
  }

  // Temporary dashed preview mark for an unconfirmed AI highlight candidate
  if (previewCandidate && previewCandidate.quote.trim().length > 0) {
    wrapSpan(
      previewCandidate.quote,
      previewCandidate.contextPrefix,
      previewCandidate.contextSuffix,
      `ai-preview-${previewCandidate.id}`,
      'bg-[var(--accent-soft)] border-b-2 border-dashed border-[var(--accent)] text-inherit rounded-[2px] px-[1px] ring-2 ring-[var(--accent)]/40',
      'AI 划重点预览（尚未保存）'
    );
  }
}

interface AiHighlightDraftItem extends ExpertAiHighlightCandidate {
  selected: boolean;
}

interface AiHighlightReviewState {
  model: DeepSeekModelId;
  usage: AiTokenUsage;
  truncated: boolean;
  items: AiHighlightDraftItem[];
}

interface AiSummaryReviewState {
  model: DeepSeekModelId;
  usage: AiTokenUsage;
  truncated: boolean;
  includeOneLiner: boolean;
  oneLiner: string;
  keyPoints: Array<{ id: string; text: string; selected: boolean }>;
  actionItems: Array<{ id: string; text: string; selected: boolean }>;
}

function buildSummaryMarkdownFromReview(review: AiSummaryReviewState): string {
  const parts: string[] = [];
  if (review.includeOneLiner && review.oneLiner.trim()) {
    parts.push(`### 一句话概括\n${review.oneLiner.trim()}`);
  }
  const chosenPoints = review.keyPoints.filter((p) => p.selected && p.text.trim());
  if (chosenPoints.length > 0) {
    parts.push(
      `### 核心要点\n${chosenPoints.map((p, idx) => `${idx + 1}. ${p.text.trim()}`).join('\n')}`
    );
  }
  const chosenActions = review.actionItems.filter((a) => a.selected && a.text.trim());
  if (chosenActions.length > 0) {
    parts.push(
      `### 落地启发\n${chosenActions.map((a) => `- ${a.text.trim()}`).join('\n')}`
    );
  }
  return parts.join('\n\n').trim();
}

interface SelectionDraft {
  quote: string;
  contextPrefix: string;
  contextSuffix: string;
  x: number;
  y: number;
}

export function ExpertReaderOverlay({
  expert,
  articleId,
  articleList,
  onSelectArticleId,
  onClose,
  onOpenPath,
  onRefreshSnapshot,
  onNotify,
}: {
  expert: ExpertProfile;
  articleId: string;
  articleList: ExpertArticleMeta[];
  onSelectArticleId: (id: string) => void;
  onClose: () => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onRefreshSnapshot: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<ExpertArticleDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [detailError, setDetailError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Annotations & reflection state
  const [annotations, setAnnotations] = useState<ExpertArticleAnnotations>({
    articleId,
    summaryNote: '',
    items: [],
    updatedAt: '',
  });
  const [summaryDraft, setSummaryDraft] = useState('');
  const [editingSummary, setEditingSummary] = useState(false);
  const [summarySavedState, setSummarySavedState] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Panels & display preferences
  const [showToc, setShowToc] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );
  const [showNotesPanel, setShowNotesPanel] = useState(true);
  const [notesTab, setNotesTab] = useState<'highlights' | 'summary' | 'ask'>('highlights');
  const [askPendingQuote, setAskPendingQuote] = useState<ArticleAskQuoteDraft | null>(null);
  const [askFocusTrigger, setAskFocusTrigger] = useState(0);
  const [colorFilter, setColorFilter] = useState<'all' | ExpertHighlightColor>('all');
  const [proseSize, setProseSize] = useState<'sm' | 'md' | 'lg'>('md');

  // Floating selection toolbar + right-panel general note composer (auto-saved)
  const [selectionPopup, setSelectionPopup] = useState<SelectionDraft | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerColor, setComposerColor] = useState<ExpertHighlightColor>('blue');
  const [composerNote, setComposerNote] = useState('');
  const [composerSaveState, setComposerSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const composerSavedIdRef = useRef<string | null>(null);
  const composerInFlightRef = useRef<Promise<void> | null>(null);

  // Active highlight & editing an existing annotation (auto-saved)
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [editingAnnNote, setEditingAnnNote] = useState('');
  const [editingAnnColor, setEditingAnnColor] = useState<ExpertHighlightColor>('yellow');
  const [editingAnnSaveState, setEditingAnnSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Inline original article edit mode
  const [isEditingOriginal, setIsEditingOriginal] = useState(false);
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editKindDraft, setEditKindDraft] = useState<ExpertContentKind>('article');
  const [editTagsDraft, setEditTagsDraft] = useState('');
  const [editContentDraft, setEditContentDraft] = useState('');
  const [savingOriginal, setSavingOriginal] = useState(false);
  const [copiedFull, setCopiedFull] = useState(false);

  // Human-in-the-loop AI Assist states (never auto-saved until user confirms)
  const [aiHighlightsLoading, setAiHighlightsLoading] = useState(false);
  const [aiHighlightsError, setAiHighlightsError] = useState('');
  const [aiHighlightReview, setAiHighlightReview] = useState<AiHighlightReviewState | null>(null);
  const [savingAiHighlights, setSavingAiHighlights] = useState(false);
  const [previewCandidateId, setPreviewCandidateId] = useState<string | null>(null);

  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryError, setAiSummaryError] = useState('');
  const [aiSummaryReview, setAiSummaryReview] = useState<AiSummaryReviewState | null>(null);
  const [savingAiSummary, setSavingAiSummary] = useState(false);

  const proseContainerRef = useRef<HTMLDivElement | null>(null);
  const centerScrollRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editAnnTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Latest-state ref for flush-on-close / pagehide keepalive
  const latestDraftsRef = useRef({
    articleId,
    summaryDraft,
    savedSummary: annotations.summaryNote,
    editingAnnId,
    editingAnnNote,
    editingAnnColor,
    composerOpen,
    composerNote,
    composerColor,
    items: annotations.items,
  });
  latestDraftsRef.current = {
    articleId,
    summaryDraft,
    savedSummary: annotations.summaryNote,
    editingAnnId,
    editingAnnNote,
    editingAnnColor,
    composerOpen,
    composerNote,
    composerColor,
    items: annotations.items,
  };

  async function persistComposerDraft(noteText: string, color: ExpertHighlightColor): Promise<void> {
    const trimmed = noteText.trim();
    if (!trimmed) return;
    if (composerInFlightRef.current) {
      await composerInFlightRef.current;
    }
    const targetArticleId = latestDraftsRef.current.articleId;
    const job = (async () => {
      setComposerSaveState('saving');
      try {
        let updated: ExpertArticleAnnotations;
        if (!composerSavedIdRef.current) {
          updated = await api.createArticleAnnotation(targetArticleId, {
            quote: '',
            note: trimmed,
            color,
          });
          composerSavedIdRef.current = updated.items[0]?.id ?? null;
          setActiveAnnotationId(composerSavedIdRef.current);
        } else {
          updated = await api.updateArticleAnnotation(
            targetArticleId,
            composerSavedIdRef.current,
            { note: trimmed, color }
          );
        }
        setAnnotations(updated);
        setComposerSaveState('saved');
        void onRefreshSnapshot();
      } catch {
        setComposerSaveState('idle');
      }
    })();
    composerInFlightRef.current = job;
    try {
      await job;
    } finally {
      if (composerInFlightRef.current === job) {
        composerInFlightRef.current = null;
      }
    }
  }

  async function persistEditingAnnotation(
    annId: string,
    noteText: string,
    color: ExpertHighlightColor
  ): Promise<void> {
    const curItem = latestDraftsRef.current.items.find((x) => x.id === annId);
    if (!curItem) return;
    if (curItem.note === noteText.trim() && curItem.color === color) return;
    setEditingAnnSaveState('saving');
    try {
      const updated = await api.updateArticleAnnotation(latestDraftsRef.current.articleId, annId, {
        note: noteText,
        color,
      });
      setAnnotations(updated);
      setEditingAnnSaveState('saved');
    } catch {
      setEditingAnnSaveState('idle');
    }
  }

  async function flushAllPendingDrafts(): Promise<void> {
    const cur = latestDraftsRef.current;
    const tasks: Promise<void>[] = [];
    if (cur.summaryDraft !== cur.savedSummary) {
      tasks.push(
        api
          .saveArticleSummaryNote(cur.articleId, cur.summaryDraft)
          .then((updated) => {
            setAnnotations(updated);
            setSummarySavedState('saved');
            void onRefreshSnapshot();
          })
          .catch(() => undefined)
      );
    }
    if (cur.editingAnnId) {
      tasks.push(persistEditingAnnotation(cur.editingAnnId, cur.editingAnnNote, cur.editingAnnColor));
    }
    if (cur.composerOpen && cur.composerNote.trim()) {
      tasks.push(persistComposerDraft(cur.composerNote, cur.composerColor));
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  async function handleSafeClose() {
    await flushAllPendingDrafts();
    onClose();
  }

  async function handleSafeSelectArticle(nextId: string) {
    if (nextId === articleId) return;
    await flushAllPendingDrafts();
    onSelectArticleId(nextId);
  }

  // 800ms debounced auto-save for whole-article summary note
  useEffect(() => {
    if (summaryDraft === annotations.summaryNote) return;
    const timer = window.setTimeout(() => {
      void handleSaveSummaryNote(true);
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaryDraft, annotations.summaryNote, articleId]);

  // 800ms debounced auto-save for inline editing annotation card
  useEffect(() => {
    if (!editingAnnId) return;
    const cur = annotations.items.find((x) => x.id === editingAnnId);
    if (!cur) return;
    if (cur.note === editingAnnNote.trim() && cur.color === editingAnnColor) return;
    setEditingAnnSaveState('idle');
    const timer = window.setTimeout(() => {
      void persistEditingAnnotation(editingAnnId, editingAnnNote, editingAnnColor);
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingAnnId, editingAnnNote, editingAnnColor, annotations.items]);

  // 800ms debounced auto-save for general note composer
  useEffect(() => {
    if (!composerOpen || !composerNote.trim()) return;
    const savedId = composerSavedIdRef.current;
    if (savedId) {
      const existing = annotations.items.find((x) => x.id === savedId);
      if (existing && existing.note === composerNote.trim() && existing.color === composerColor) {
        return;
      }
    }
    setComposerSaveState('idle');
    const timer = window.setTimeout(() => {
      void persistComposerDraft(composerNote, composerColor);
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composerOpen, composerNote, composerColor, annotations.items]);

  // Flush dirty drafts via keepalive fetch if browser tab closes abruptly
  useEffect(() => {
    const flushOnUnload = () => {
      const cur = latestDraftsRef.current;
      if (cur.summaryDraft !== cur.savedSummary) {
        void fetch(`/api/experts/articles/${encodeURIComponent(cur.articleId)}/summary-note`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ summaryNote: cur.summaryDraft }),
          keepalive: true,
        });
      }
      if (cur.editingAnnId) {
        const item = cur.items.find((x) => x.id === cur.editingAnnId);
        if (item && (item.note !== cur.editingAnnNote.trim() || item.color !== cur.editingAnnColor)) {
          void fetch(
            `/api/experts/articles/${encodeURIComponent(cur.articleId)}/annotations/${encodeURIComponent(cur.editingAnnId)}`,
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ note: cur.editingAnnNote, color: cur.editingAnnColor }),
              keepalive: true,
            }
          );
        }
      }
      if (cur.composerOpen && cur.composerNote.trim()) {
        const savedId = composerSavedIdRef.current;
        if (savedId) {
          void fetch(
            `/api/experts/articles/${encodeURIComponent(cur.articleId)}/annotations/${encodeURIComponent(savedId)}`,
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ note: cur.composerNote.trim(), color: cur.composerColor }),
              keepalive: true,
            }
          );
        } else {
          void fetch(`/api/experts/articles/${encodeURIComponent(cur.articleId)}/annotations`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ quote: '', note: cur.composerNote.trim(), color: cur.composerColor }),
            keepalive: true,
          });
        }
      }
    };
    window.addEventListener('pagehide', flushOnUnload);
    return () => window.removeEventListener('pagehide', flushOnUnload);
  }, []);

  // Lock background scroll & Escape key close
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (selectionPopup) setSelectionPopup(null);
        return;
      }
      if (selectionPopup) {
        setSelectionPopup(null);
      } else if (!isEditingOriginal) {
        void handleSafeClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditingOriginal, selectionPopup]);

  // Load article detail + annotations whenever articleId changes
  useEffect(() => {
    let cancelled = false;
    setLoadingDetail(true);
    setDetailError('');
    setIsEditingOriginal(false);
    setSelectionPopup(null);
    setAskPendingQuote(null);
    setComposerOpen(false);
    composerSavedIdRef.current = null;
    setComposerSaveState('idle');
    setActiveAnnotationId(null);
    setEditingAnnId(null);
    setEditingAnnSaveState('idle');
    setAiHighlightsLoading(false);
    setAiHighlightsError('');
    setAiHighlightReview(null);
    setSavingAiHighlights(false);
    setPreviewCandidateId(null);
    setAiSummaryLoading(false);
    setAiSummaryError('');
    setAiSummaryReview(null);
    setSavingAiSummary(false);

    Promise.all([api.getExpertArticle(articleId), api.getArticleAnnotations(articleId)])
      .then(([art, ann]) => {
        if (cancelled) return;
        setDetail(art);
        setEditTitleDraft(art.title);
        setEditKindDraft(art.kind || 'article');
        setEditTagsDraft(art.tags.join(', '));
        setEditContentDraft(art.content);
        setAnnotations(ann);
        setSummaryDraft(ann.summaryNote);
        setEditingSummary(!ann.summaryNote.trim());
        setSummarySavedState('idle');
        if (centerScrollRef.current) {
          centerScrollRef.current.scrollTop = 0;
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setDetail(null);
        setDetailError(err instanceof Error ? err.message : '加载正文失败');
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [articleId, reloadNonce]);

  const toc = useMemo(
    () => (detail?.content ? extractTocHeadings(detail.content) : []),
    [detail?.content]
  );

  const activePreviewCandidate = useMemo(() => {
    if (!previewCandidateId || !aiHighlightReview) return null;
    const found = aiHighlightReview.items.find((x) => x.tempId === previewCandidateId);
    if (!found) return null;
    return {
      id: found.tempId,
      quote: found.quote,
      contextPrefix: found.contextPrefix,
      contextSuffix: found.contextSuffix,
    };
  }, [previewCandidateId, aiHighlightReview]);

  // Apply DOM highlights cleanly after render; cleanup unwraps before React reconciles!
  useLayoutEffect(() => {
    const el = proseContainerRef.current;
    if (!el || isEditingOriginal || !detail) return;
    applyHighlightsToDom(el, annotations.items, activeAnnotationId, activePreviewCandidate);
    return () => {
      unwrapMarks(el);
    };
  }, [
    detail,
    annotations.items,
    activeAnnotationId,
    activePreviewCandidate,
    isEditingOriginal,
    proseSize,
  ]);

  // Focus composer or inline annotation editor textarea when opened
  useEffect(() => {
    if (composerOpen) {
      setTimeout(() => composerTextareaRef.current?.focus(), 30);
    }
  }, [composerOpen]);

  useEffect(() => {
    if (editingAnnId) {
      setTimeout(() => editAnnTextareaRef.current?.focus(), 40);
    }
  }, [editingAnnId]);

  const currentIdx = articleList.findIndex((x) => x.id === articleId);
  const prevArticle = currentIdx > 0 ? articleList[currentIdx - 1] : null;
  const nextArticle =
    currentIdx >= 0 && currentIdx < articleList.length - 1 ? articleList[currentIdx + 1] : null;

  const filteredAnnotations = useMemo(() => {
    if (colorFilter === 'all') return annotations.items;
    return annotations.items.filter((x) => x.color === colorFilter);
  }, [annotations.items, colorFilter]);

  function handleProseMouseUp() {
    if (isEditingOriginal) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionPopup(null);
      return;
    }
    const container = proseContainerRef.current;
    if (!container) return;
    const range = sel.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      setSelectionPopup(null);
      return;
    }
    const quote = sel.toString().replace(/\s+/g, ' ').trim();
    if (quote.length < 2) {
      setSelectionPopup(null);
      return;
    }

    // Grab surrounding text context for reliable disambiguation
    let contextPrefix = '';
    let contextSuffix = '';
    try {
      const preRange = document.createRange();
      preRange.selectNodeContents(container);
      preRange.setEnd(range.startContainer, range.startOffset);
      contextPrefix = preRange.toString().slice(-40);

      const postRange = document.createRange();
      postRange.selectNodeContents(container);
      postRange.setStart(range.endContainer, range.endOffset);
      contextSuffix = postRange.toString().slice(0, 40);
    } catch {
      // Optional context
    }

    const rect = range.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 180, Math.max(180, rect.left + rect.width / 2));
    const y = Math.max(68, rect.top - 10);
    setSelectionPopup({ quote, contextPrefix, contextSuffix, x, y });
  }

  function handleProseClick(e: React.MouseEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement | null;
    const mark = target?.closest('mark[data-annotation-id]') as HTMLElement | null;
    if (!mark) return;
    const annId = mark.getAttribute('data-annotation-id');
    if (!annId) return;
    setActiveAnnotationId(annId);
    setShowNotesPanel(true);
    setNotesTab('highlights');
    setTimeout(() => {
      const card = document.getElementById(`ann-card-${annId}`);
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  }

  async function handleInstantHighlight(color: ExpertHighlightColor) {
    if (!selectionPopup) return;
    try {
      const updated = await api.createArticleAnnotation(articleId, {
        quote: selectionPopup.quote,
        contextPrefix: selectionPopup.contextPrefix,
        contextSuffix: selectionPopup.contextSuffix,
        note: '',
        color,
      });
      setAnnotations(updated);
      setSelectionPopup(null);
      window.getSelection()?.removeAllRanges();
      setActiveAnnotationId(updated.items[0]?.id ?? null);
      void onRefreshSnapshot();
      onNotify(`已用「${COLOR_STYLES[color].label}」划线高亮`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '划线失败');
    }
  }

  async function openAnnotationComposerFromSelection() {
    if (!selectionPopup) return;
    const draft = selectionPopup;
    setSelectionPopup(null);
    window.getSelection()?.removeAllRanges();
    setShowNotesPanel(true);
    setNotesTab('highlights');
    setColorFilter('all');
    try {
      // Immediately persist the highlight so it marks the text right away & auto-saves all typing!
      const updated = await api.createArticleAnnotation(articleId, {
        quote: draft.quote,
        contextPrefix: draft.contextPrefix,
        contextSuffix: draft.contextSuffix,
        note: '',
        color: 'yellow',
      });
      setAnnotations(updated);
      const createdId = updated.items[0]?.id ?? null;
      setActiveAnnotationId(createdId);
      setEditingAnnId(createdId);
      setEditingAnnNote('');
      setEditingAnnColor('yellow');
      setEditingAnnSaveState('saved');
      void onRefreshSnapshot();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '创建划词批注失败');
    }
  }

  function openArticleAskPanel(quoteDraft?: ArticleAskQuoteDraft) {
    setShowNotesPanel(true);
    setNotesTab('ask');
    if (quoteDraft?.quote?.trim()) {
      setAskPendingQuote(quoteDraft);
    }
    setSelectionPopup(null);
    window.getSelection()?.removeAllRanges();
    setAskFocusTrigger((n) => n + 1);
  }

  async function handleSaveAskReplyAsAnnotation(payload: {
    quote?: string;
    contextPrefix?: string;
    contextSuffix?: string;
    note: string;
  }) {
    try {
      const updated = await api.createArticleAnnotation(articleId, {
        quote: payload.quote || '',
        contextPrefix: payload.contextPrefix,
        contextSuffix: payload.contextSuffix,
        note: payload.note,
        color: payload.quote ? 'blue' : 'yellow',
      });
      setAnnotations(updated);
      setActiveAnnotationId(updated.items[0]?.id ?? null);
      void onRefreshSnapshot();
      onNotify(payload.quote ? '已将 AI 解答保存为该段原文的划词批注' : '已将 AI 解答保存为本篇批注笔记');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存批注失败');
    }
  }

  function openGeneralNoteComposer() {
    composerSavedIdRef.current = null;
    setComposerColor('blue');
    setComposerNote('');
    setComposerSaveState('idle');
    setComposerOpen(true);
    setShowNotesPanel(true);
    setNotesTab('highlights');
  }

  async function handleFinishComposer() {
    if (composerNote.trim()) {
      await persistComposerDraft(composerNote, composerColor);
    }
    setComposerOpen(false);
    composerSavedIdRef.current = null;
    setComposerNote('');
    setComposerSaveState('idle');
  }

  async function handleDiscardComposer() {
    const savedId = composerSavedIdRef.current;
    setComposerOpen(false);
    composerSavedIdRef.current = null;
    setComposerNote('');
    setComposerSaveState('idle');
    if (savedId) {
      await handleDeleteAnnotation(savedId);
    }
  }

  async function handleFinishEditAnnotation(annId: string) {
    await persistEditingAnnotation(annId, editingAnnNote, editingAnnColor);
    setEditingAnnId(null);
    setEditingAnnSaveState('idle');
  }

  async function handleDeleteAnnotation(annId: string) {
    try {
      const updated = await api.deleteArticleAnnotation(articleId, annId);
      setAnnotations(updated);
      if (activeAnnotationId === annId) setActiveAnnotationId(null);
      void onRefreshSnapshot();
      onNotify('已删除批注');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除批注失败');
    }
  }

  function locateAnnotationInText(annId: string) {
    setActiveAnnotationId(annId);
    const el = proseContainerRef.current?.querySelector(
      `mark[data-annotation-id="${annId}"]`
    ) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      onNotify('该条批注未绑定原文位置（或原文已被编辑修改）');
    }
  }

  async function convertToKnowledgeCard(quote: string, note: string) {
    if (!detail) return;
    const titleSeed = (note.split('\n')[0] || quote.split(/[。！？\n]/)[0] || detail.title)
      .trim()
      .slice(0, 48);
    const mdParts: string[] = [];
    if (quote.trim()) {
      mdParts.push(`> ${quote.trim()}`);
    }
    if (note.trim()) {
      mdParts.push(`**我的理解：**\n\n${note.trim()}`);
    }
    mdParts.push(`---\n摘自：《${detail.title}》`);
    try {
      await api.createExpertArticle({
        expertId: expert.id,
        kind: 'knowledge',
        title: titleSeed || `摘录：${detail.title.slice(0, 28)}`,
        content: mdParts.join('\n\n'),
        sourceUrl: detail.sourceUrl,
        sourceAuthor: detail.sourceAuthor,
        tags: detail.tags.slice(0, 4),
      });
      setSelectionPopup(null);
      window.getSelection()?.removeAllRanges();
      await onRefreshSnapshot();
      onNotify(`已沉淀为「${expert.name}」的知识点卡片`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '转存知识点失败');
    }
  }

  async function handleSaveSummaryNote(silent = false) {
    if (summaryDraft === annotations.summaryNote) return;
    setSummarySavedState('saving');
    try {
      const updated = await api.saveArticleSummaryNote(articleId, summaryDraft);
      setAnnotations(updated);
      setSummarySavedState('saved');
      void onRefreshSnapshot();
      if (!silent) onNotify('阅读心得已保存');
    } catch (err) {
      setSummarySavedState('idle');
      if (!silent) onNotify(err instanceof Error ? err.message : '保存心得失败');
    }
  }

  async function handleExportAnnotationsMarkdown() {
    if (!detail) return;
    const lines: string[] = [`# 《${detail.title}》阅读批注`, `> 专家：${expert.name}`, ''];
    if (summaryDraft.trim()) {
      lines.push('## 我的阅读心得', '', summaryDraft.trim(), '');
    }
    if (annotations.items.length > 0) {
      lines.push('## 划词与批注', '');
      for (const it of annotations.items) {
        lines.push(`### [${COLOR_STYLES[it.color].label}]`);
        if (it.quote) lines.push(`> ${it.quote}`, '');
        if (it.note) lines.push(it.note, '');
      }
    }
    await navigator.clipboard.writeText(lines.join('\n'));
    onNotify('已复制整篇阅读批注 Markdown');
  }

  async function handleSaveOriginalEdit() {
    if (!detail) return;
    setSavingOriginal(true);
    try {
      const updated = await api.updateExpertArticle(detail.id, {
        title: editTitleDraft.trim() || detail.title,
        kind: editKindDraft,
        tags: parseTags(editTagsDraft),
        content: editContentDraft,
      });
      setDetail(updated);
      setIsEditingOriginal(false);
      await onRefreshSnapshot();
      onNotify(`已保存《${updated.title}》`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingOriginal(false);
    }
  }

  async function handleTogglePin() {
    if (!detail) return;
    const updated = await api.updateExpertArticle(detail.id, { pinned: !detail.pinned });
    setDetail(updated);
    await onRefreshSnapshot();
    onNotify(updated.pinned ? '已置顶' : '已取消置顶');
  }

  async function handleCopyOriginal() {
    if (!detail) return;
    await navigator.clipboard.writeText(detail.content);
    setCopiedFull(true);
    setTimeout(() => setCopiedFull(false), 1800);
    onNotify('已复制原文 Markdown');
  }

  function jumpToHeading(id: string) {
    const el = proseContainerRef.current?.querySelector(`#${id}`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function handleRunAiHighlights() {
    if (!detail || aiHighlightsLoading) return;
    setShowNotesPanel(true);
    setNotesTab('highlights');
    setAiHighlightsLoading(true);
    setAiHighlightsError('');
    setPreviewCandidateId(null);
    const reqArticleId = articleId;
    try {
      const res = await api.generateArticleAiHighlights(reqArticleId);
      if (latestDraftsRef.current.articleId !== reqArticleId) return;
      setAiHighlightReview({
        model: res.model,
        usage: res.usage,
        truncated: res.truncated,
        items: res.candidates.map((c) => ({
          ...c,
          selected: !c.alreadyAnnotated,
        })),
      });
      onNotify(`AI 已提炼 ${res.candidates.length} 条重点候选，请勾选确认后保存`);
    } catch (err) {
      if (latestDraftsRef.current.articleId !== reqArticleId) return;
      const msg = err instanceof Error ? err.message : 'AI 划重点失败';
      setAiHighlightsError(msg);
      onNotify(msg);
    } finally {
      if (latestDraftsRef.current.articleId === reqArticleId) {
        setAiHighlightsLoading(false);
      }
    }
  }

  function handlePreviewAiCandidate(cand: AiHighlightDraftItem) {
    setPreviewCandidateId(cand.tempId);
    setTimeout(() => {
      const el = proseContainerRef.current?.querySelector(
        `mark[data-annotation-id="ai-preview-${cand.tempId}"]`
      ) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        onNotify('该候选原文未在当前段落精确匹配（保存后仍会作为划词笔记保留）');
      }
    }, 30);
  }

  async function handleConfirmSaveAiHighlights() {
    if (!aiHighlightReview || savingAiHighlights) return;
    const chosen = aiHighlightReview.items.filter((x) => x.selected);
    if (chosen.length === 0) {
      onNotify('请至少勾选一条重点后再保存');
      return;
    }
    setSavingAiHighlights(true);
    try {
      const updated = await api.createArticleAnnotationsBatch(
        articleId,
        chosen.map((c) => ({
          quote: c.quote,
          contextPrefix: c.contextPrefix,
          contextSuffix: c.contextSuffix,
          note: c.note,
          color: c.color,
        }))
      );
      setAnnotations(updated);
      setAiHighlightReview(null);
      setPreviewCandidateId(null);
      setColorFilter('all');
      setActiveAnnotationId(updated.items[0]?.id ?? null);
      void onRefreshSnapshot();
      onNotify(`已确认保存 ${chosen.length} 条 AI 划重点`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存所选重点失败');
    } finally {
      setSavingAiHighlights(false);
    }
  }

  async function handleRunAiSummary() {
    if (!detail || aiSummaryLoading) return;
    setShowNotesPanel(true);
    setNotesTab('summary');
    setAiSummaryLoading(true);
    setAiSummaryError('');
    const reqArticleId = articleId;
    try {
      const res = await api.generateArticleAiSummary(reqArticleId);
      if (latestDraftsRef.current.articleId !== reqArticleId) return;
      setAiSummaryReview({
        model: res.model,
        usage: res.usage,
        truncated: res.truncated,
        includeOneLiner: Boolean(res.summary.oneLiner),
        oneLiner: res.summary.oneLiner,
        keyPoints: res.summary.keyPoints.map((text, idx) => ({
          id: `kp-${idx}`,
          text,
          selected: true,
        })),
        actionItems: res.summary.actionItems.map((text, idx) => ({
          id: `act-${idx}`,
          text,
          selected: true,
        })),
      });
      onNotify('AI 概括已生成，请勾选需要保留的内容后确认保存');
    } catch (err) {
      if (latestDraftsRef.current.articleId !== reqArticleId) return;
      const msg = err instanceof Error ? err.message : 'AI 概括失败';
      setAiSummaryError(msg);
      onNotify(msg);
    } finally {
      if (latestDraftsRef.current.articleId === reqArticleId) {
        setAiSummaryLoading(false);
      }
    }
  }

  async function handleConfirmSaveAiSummary(mode: 'replace' | 'append') {
    if (!aiSummaryReview || savingAiSummary) return;
    const assembled = buildSummaryMarkdownFromReview(aiSummaryReview);
    if (!assembled) {
      onNotify('请至少勾选一项概括内容后再保存');
      return;
    }
    const existingTrimmed = summaryDraft.trim();
    const nextSummary =
      mode === 'append' && existingTrimmed
        ? `${existingTrimmed}\n\n---\n\n${assembled}`
        : assembled;

    setSavingAiSummary(true);
    setSummarySavedState('saving');
    try {
      const updated = await api.saveArticleSummaryNote(articleId, nextSummary);
      setAnnotations(updated);
      setSummaryDraft(updated.summaryNote);
      setEditingSummary(false);
      setSummarySavedState('saved');
      setAiSummaryReview(null);
      void onRefreshSnapshot();
      onNotify(mode === 'append' && existingTrimmed ? '已追加并保存到阅读心得' : '已确认保存到阅读心得');
    } catch (err) {
      setSummarySavedState('idle');
      onNotify(err instanceof Error ? err.message : '保存概括失败');
    } finally {
      setSavingAiSummary(false);
    }
  }

  const selectedAiHighlightCount = aiHighlightReview
    ? aiHighlightReview.items.filter((x) => x.selected).length
    : 0;
  const selectedAiSummaryCount = aiSummaryReview
    ? (aiSummaryReview.includeOneLiner && aiSummaryReview.oneLiner.trim() ? 1 : 0) +
      aiSummaryReview.keyPoints.filter((x) => x.selected).length +
      aiSummaryReview.actionItems.filter((x) => x.selected).length
    : 0;
  const totalAiSummaryCount = aiSummaryReview
    ? (aiSummaryReview.oneLiner.trim() ? 1 : 0) +
      aiSummaryReview.keyPoints.length +
      aiSummaryReview.actionItems.length
    : 0;

  const totalAnnotationBadge = annotations.items.length + (summaryDraft.trim() ? 1 : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      role="dialog"
      aria-modal="true"
      aria-label="沉浸全文阅读与批注"
    >
      {/* Top Immersive Reader Bar */}
      <header className="h-14 shrink-0 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3 sm:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <Button variant="secondary" size="sm" onClick={() => void handleSafeClose()}>
            <ArrowLeft className="h-3.5 w-3.5" />
            返回列表
          </Button>

          <div className="hidden sm:flex items-center gap-2 shrink-0 border-l border-[var(--border-subtle)] pl-2.5">
            {expert.avatarUrl ? (
              <img
                src={expert.avatarUrl}
                alt={expert.name}
                className="h-7 w-7 rounded-lg object-cover border border-[var(--border-default)]"
              />
            ) : (
              <span className="h-7 w-7 rounded-lg bg-[var(--accent)] text-white text-xs font-bold flex items-center justify-center">
                {expert.name.slice(0, 1)}
              </span>
            )}
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {expert.name}
            </span>
          </div>

          <div className="min-w-0 flex-1 border-l border-[var(--border-subtle)] pl-2.5">
            <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {detail?.title || '加载中...'}
            </div>
            {detail && (
              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                <span className="tabular-nums">{detail.charCount.toLocaleString()} 字</span>
                {detail.publishedAt && <span className="tabular-nums">· {detail.publishedAt}</span>}
                {detail.sourceUrl && (
                  <a
                    href={detail.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[var(--accent)] hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    原文
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Toolbar Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {articleList.length > 1 && currentIdx >= 0 && (
            <div className="hidden md:flex items-center gap-0.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-1 py-0.5 text-[11px] text-[var(--text-muted)]">
              <button
                type="button"
                disabled={!prevArticle}
                onClick={() => prevArticle && void handleSafeSelectArticle(prevArticle.id)}
                className="rounded p-1 hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                title="上一篇"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 tabular-nums">
                {currentIdx + 1}/{articleList.length}
              </span>
              <button
                type="button"
                disabled={!nextArticle}
                onClick={() => nextArticle && void handleSafeSelectArticle(nextArticle.id)}
                className="rounded p-1 hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                title="下一篇"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Font size switcher */}
          <div className="hidden sm:flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
            {(
              [
                { id: 'sm', label: '小' },
                { id: 'md', label: '中' },
                { id: 'lg', label: '大' },
              ] as const
            ).map((sz) => (
              <button
                key={sz.id}
                type="button"
                onClick={() => setProseSize(sz.id)}
                className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                  proseSize === sz.id
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title={`字号：${sz.label}`}
              >
                {sz.label}
              </button>
            ))}
          </div>

          {toc.length > 1 && !isEditingOriginal && (
            <Button
              variant={showToc ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setShowToc((v) => !v)}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">目录 ({toc.length})</span>
            </Button>
          )}

          <Button
            variant={showNotesPanel ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setShowNotesPanel((v) => !v)}
          >
            <NotebookPen className="h-3.5 w-3.5" />
            <span>批注</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                showNotesPanel
                  ? 'bg-white/20 text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
              }`}
            >
              {totalAnnotationBadge}
            </span>
          </Button>

          {detail && !isEditingOriginal && (
            <>
              <Button variant="ghost" size="sm" onClick={() => void handleCopyOriginal()} title="复制原文">
                {copiedFull ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleTogglePin()}
                title={detail.pinned ? '取消置顶' : '置顶'}
              >
                {detail.pinned ? (
                  <PinOff className="h-3.5 w-3.5 text-[var(--accent)]" />
                ) : (
                  <Pin className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenPath(detail.filePath, true)}
                title="定位本地 Markdown 文件"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsEditingOriginal(true)}
                title="编辑原文"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}

          {isEditingOriginal && (
            <>
              <Button
                variant="primary"
                size="sm"
                disabled={savingOriginal}
                onClick={() => void handleSaveOriginalEdit()}
              >
                <Save className="h-3.5 w-3.5" />
                {savingOriginal ? '保存中...' : '保存原文'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsEditingOriginal(false);
                  if (detail) {
                    setEditTitleDraft(detail.title);
                    setEditKindDraft(detail.kind || 'article');
                    setEditTagsDraft(detail.tags.join(', '));
                    setEditContentDraft(detail.content);
                  }
                }}
              >
                <X className="h-3.5 w-3.5" />
                取消
              </Button>
            </>
          )}
        </div>
      </header>

      {/* Main 3-Pane Full-Height Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT PANE: Collapsible Chapter TOC */}
        {showToc && toc.length > 1 && !isEditingOriginal && (
          <aside className="w-60 xl:w-64 shrink-0 border-r border-[var(--border-default)] bg-[var(--bg-surface)]/75 flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                章节目录 ({toc.length})
              </span>
              <button
                type="button"
                onClick={() => setShowToc(false)}
                className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {toc.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => jumpToHeading(h.id)}
                  className={`w-full truncate rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer ${
                    h.level === 1
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'pl-4 text-[var(--text-secondary)]'
                  }`}
                  title={h.text}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          </aside>
        )}

        {/* CENTER PANE: Wide Editorial Reading Canvas */}
        <main
          ref={centerScrollRef}
          onScroll={() => selectionPopup && setSelectionPopup(null)}
          className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-10 lg:px-14 py-7"
        >
          {!detail ? (
            <div className="max-w-2xl mx-auto mt-16">
              <EmptyState
                icon={<BookOpen className="h-5 w-5" />}
                title={loadingDetail ? '正在加载正文...' : detailError ? '正文加载失败' : '暂无内容'}
                description={detailError || '保留原版排版、代码块与高清配图。'}
                action={
                  detailError ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setReloadNonce((n) => n + 1)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      重新加载
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : isEditingOriginal ? (
            <div className="max-w-4xl mx-auto space-y-3">
              <input
                value={editTitleDraft}
                onChange={(e) => setEditTitleDraft(e.target.value)}
                className={`${INPUT_CLASS} text-base font-semibold`}
                placeholder="标题"
              />
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  ariaLabel="内容类型"
                  size="sm"
                  value={editKindDraft}
                  onChange={(v) => setEditKindDraft(v as ExpertContentKind)}
                  className="w-36"
                  options={[
                    { value: 'article', label: '深度文章' },
                    { value: 'knowledge', label: '知识点' },
                    { value: 'prompt', label: '提示词与金句' },
                  ]}
                />
                <input
                  value={editTagsDraft}
                  onChange={(e) => setEditTagsDraft(e.target.value)}
                  placeholder="标签（逗号分隔）"
                  className={`${INPUT_CLASS} flex-1 min-w-[200px] py-1.5 text-xs`}
                />
              </div>
              <textarea
                value={editContentDraft}
                onChange={(e) => setEditContentDraft(e.target.value)}
                className="min-h-[72vh] w-full resize-y rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 font-mono text-xs leading-6 text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
              />
            </div>
          ) : (
            <article className="mx-auto max-w-[820px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 sm:px-10 py-8 shadow-xs">
              {/* Article Title Banner */}
              <div className="pb-5 mb-6 border-b border-[var(--border-subtle)] space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">{expert.name}</Badge>
                  {detail.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)] leading-snug">
                  {detail.title}
                </h1>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {detail.sourceAuthor && <span>整理/发布：{detail.sourceAuthor}</span>}
                    {detail.publishedAt && <span className="tabular-nums">{detail.publishedAt}</span>}
                    <span className="tabular-nums">{detail.charCount.toLocaleString()} 字</span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)]/60 px-2.5 py-0.5 text-[11px] text-[var(--accent)]">
                    <Highlighter className="h-3 w-3" />
                    选中任意文字即可划线高亮与写批注
                  </span>
                </div>
              </div>

              {/* Interactive Annotatable Prose */}
              <div
                ref={proseContainerRef}
                onMouseUp={handleProseMouseUp}
                onClick={handleProseClick}
                className="select-text pb-12"
              >
                <MarkdownView content={detail.content} proseSize={proseSize} />
              </div>
            </article>
          )}
        </main>

        {/* RIGHT PANE: Annotations, Reflections & Article AI Q&A Studio */}
        {showNotesPanel && (
          <aside
            className={`${
              notesTab === 'ask' ? 'w-[360px] xl:w-[440px]' : 'w-[340px] xl:w-[390px]'
            } shrink-0 border-l border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col overflow-hidden transition-[width] duration-150`}
          >
            {/* Sub-tabs inside Notes Studio */}
            <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between gap-1.5">
                <AppTabs
                  ariaLabel="切换阅读器侧栏面板"
                  value={notesTab}
                  onChange={(v) => {
                    if (v === 'ask') {
                      openArticleAskPanel();
                    } else {
                      setNotesTab(v as 'highlights' | 'summary' | 'ask');
                    }
                  }}
                  items={[
                    {
                      id: 'highlights',
                      label: (
                        <span className="inline-flex items-center gap-1">
                          <Highlighter className="h-3 w-3 text-amber-500 shrink-0" />
                          批注 ({annotations.items.length})
                        </span>
                      ),
                    },
                    {
                      id: 'summary',
                      label: (
                        <span className="inline-flex items-center gap-1">
                          <NotebookPen className="h-3 w-3 text-[var(--accent)] shrink-0" />
                          心得
                          {summaryDraft.trim() && (
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          )}
                        </span>
                      ),
                    },
                    {
                      id: 'ask',
                      label: (
                        <span className="inline-flex items-center gap-1">
                          <MessageSquareText className="h-3 w-3 text-[var(--accent)] shrink-0" />
                          AI 问答
                        </span>
                      ),
                    },
                  ]}
                />

                <button
                  type="button"
                  onClick={() => void handleExportAnnotationsMarkdown()}
                  className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  title="复制整篇批注与心得 Markdown"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* AI Reading Assist Bar (Human-in-the-loop) */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={!detail || aiHighlightsLoading}
                  onClick={() => void handleRunAiHighlights()}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    aiHighlightReview
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]'
                  }`}
                  title="AI 提炼原文重点与批注，供你勾选确认后再保存"
                >
                  {aiHighlightsLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
                  ) : (
                    <Sparkles className="h-3 w-3 text-amber-500 shrink-0" />
                  )}
                  <span className="truncate">{aiHighlightsLoading ? '提炼中...' : 'AI 划重点'}</span>
                  {aiHighlightReview && !aiHighlightsLoading && (
                    <span className="rounded-full bg-[var(--accent)] px-1 py-0.5 text-[9px] leading-none text-white tabular-nums">
                      {selectedAiHighlightCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={!detail || aiSummaryLoading}
                  onClick={() => void handleRunAiSummary()}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    aiSummaryReview
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]'
                  }`}
                  title="AI 概括全文核心要点与启发，供你勾选确认后再保存"
                >
                  {aiSummaryLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
                  ) : (
                    <Wand2 className="h-3 w-3 text-[var(--accent)] shrink-0" />
                  )}
                  <span className="truncate">{aiSummaryLoading ? '概括中...' : 'AI 概括'}</span>
                  {aiSummaryReview && !aiSummaryLoading && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!detail}
                  onClick={() => openArticleAskPanel()}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    notesTab === 'ask'
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]'
                  }`}
                  title="针对当前文章沉浸式提问（支持划词追问与关联延伸）"
                >
                  <MessageSquareText className="h-3 w-3 text-[var(--accent)] shrink-0" />
                  <span className="truncate">问这篇</span>
                </button>
              </div>

              {notesTab === 'highlights' && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 flex-nowrap overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setColorFilter('all')}
                      className={`whitespace-nowrap shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        colorFilter === 'all'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      全部
                    </button>
                    {ALL_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColorFilter(c)}
                        className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] cursor-pointer ${
                          colorFilter === c
                            ? 'bg-[var(--bg-subtle)] ring-1 ring-[var(--border-default)] text-[var(--text-primary)] font-medium'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                        }`}
                        title={`筛选：${COLOR_STYLES[c].label}`}
                      >
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${COLOR_STYLES[c].dot}`} />
                        <span>{COLOR_STYLES[c].label}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={openGeneralNoteComposer}
                    className="whitespace-nowrap inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]/80 cursor-pointer shrink-0"
                  >
                    <Plus className="h-3 w-3" />
                    记笔记
                  </button>
                </div>
              )}
            </div>

            {/* Right Panel Body */}
            {notesTab === 'ask' ? (
              detail ? (
                <ArticleAskPanel
                  expert={expert}
                  article={detail}
                  pendingQuote={askPendingQuote}
                  focusTrigger={askFocusTrigger}
                  onClearPendingQuote={() => setAskPendingQuote(null)}
                  onOpenArticle={(nextId) => void handleSafeSelectArticle(nextId)}
                  onSaveAsAnnotation={handleSaveAskReplyAsAnnotation}
                  onSaveAsKnowledge={convertToKnowledgeCard}
                  onNotify={onNotify}
                />
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)]">
                  正文加载完成后即可针对本篇提问
                </div>
              )
            ) : notesTab === 'summary' ? (
              <div className="flex-1 flex flex-col p-3.5 gap-2.5 min-h-0 overflow-y-auto">
                {/* AI Summary Error Banner */}
                {aiSummaryError && (
                  <div className="rounded-xl border border-rose-300/60 bg-rose-50/70 dark:bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300 flex items-start justify-between gap-2">
                    <span>{aiSummaryError}</span>
                    <button
                      type="button"
                      onClick={() => setAiSummaryError('')}
                      className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* AI Summary Human-in-the-loop Review Card */}
                {aiSummaryReview && (
                  <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--bg-canvas)] p-3 space-y-2.5 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Wand2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          AI 概括草稿
                        </span>
                        <span className="rounded bg-amber-100 dark:bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0">
                          待确认 · 未保存
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAiSummaryReview(null)}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        title="放弃本次 AI 概括"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
                      <span className="tabular-nums">
                        已选 {selectedAiSummaryCount}/{totalAiSummaryCount} 项 · {aiSummaryReview.usage.totalTokens} tok
                        {aiSummaryReview.truncated ? ' · 长文已截取' : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const selectAll = selectedAiSummaryCount < totalAiSummaryCount;
                            setAiSummaryReview((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    includeOneLiner: selectAll && Boolean(prev.oneLiner.trim()),
                                    keyPoints: prev.keyPoints.map((p) => ({ ...p, selected: selectAll })),
                                    actionItems: prev.actionItems.map((a) => ({ ...a, selected: selectAll })),
                                  }
                                : null
                            );
                          }}
                          className="text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {selectedAiSummaryCount < totalAiSummaryCount ? '全选' : '全不选'}
                        </button>
                        <button
                          type="button"
                          disabled={aiSummaryLoading}
                          onClick={() => void handleRunAiSummary()}
                          className="hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          重新生成
                        </button>
                      </div>
                    </div>

                    {/* One-liner selectable & editable */}
                    {aiSummaryReview.oneLiner && (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 space-y-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setAiSummaryReview((prev) =>
                              prev ? { ...prev, includeOneLiner: !prev.includeOneLiner } : null
                            )
                          }
                          className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
                        >
                          {aiSummaryReview.includeOneLiner ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                          )}
                          <span>一句话概括</span>
                        </button>
                        <textarea
                          rows={2}
                          value={aiSummaryReview.oneLiner}
                          onChange={(e) =>
                            setAiSummaryReview((prev) =>
                              prev ? { ...prev, oneLiner: e.target.value } : null
                            )
                          }
                          className="w-full resize-none rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs leading-5 text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                        />
                      </div>
                    )}

                    {/* Key Points selectable list */}
                    {aiSummaryReview.keyPoints.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          核心要点（点击勾选要保留的条目）
                        </div>
                        <div className="space-y-1">
                          {aiSummaryReview.keyPoints.map((kp) => (
                            <button
                              key={kp.id}
                              type="button"
                              onClick={() =>
                                setAiSummaryReview((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        keyPoints: prev.keyPoints.map((x) =>
                                          x.id === kp.id ? { ...x, selected: !x.selected } : x
                                        ),
                                      }
                                    : null
                                )
                              }
                              className={`w-full text-left flex items-start gap-2 rounded-lg border px-2 py-1.5 text-xs leading-5 transition-colors cursor-pointer ${
                                kp.selected
                                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35 text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-70'
                              }`}
                            >
                              {kp.selected ? (
                                <CheckSquare className="h-3.5 w-3.5 mt-0.5 text-[var(--accent)] shrink-0" />
                              ) : (
                                <Square className="h-3.5 w-3.5 mt-0.5 text-[var(--text-muted)] shrink-0" />
                              )}
                              <span className="flex-1 break-words">
                                <InlineMarkdown text={kp.text} />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Action Items selectable list */}
                    {aiSummaryReview.actionItems.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          落地启发（点击勾选要保留的条目）
                        </div>
                        <div className="space-y-1">
                          {aiSummaryReview.actionItems.map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() =>
                                setAiSummaryReview((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        actionItems: prev.actionItems.map((x) =>
                                          x.id === act.id ? { ...x, selected: !x.selected } : x
                                        ),
                                      }
                                    : null
                                )
                              }
                              className={`w-full text-left flex items-start gap-2 rounded-lg border px-2 py-1.5 text-xs leading-5 transition-colors cursor-pointer ${
                                act.selected
                                  ? 'border-emerald-300/70 dark:border-emerald-500/40 bg-emerald-50/60 dark:bg-emerald-500/10 text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-70'
                              }`}
                            >
                              {act.selected ? (
                                <CheckSquare className="h-3.5 w-3.5 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <Square className="h-3.5 w-3.5 mt-0.5 text-[var(--text-muted)] shrink-0" />
                              )}
                              <span className="flex-1 break-words">
                                <InlineMarkdown text={act.text} />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Human Confirmation Buttons */}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1.5 border-t border-[var(--border-subtle)]">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={savingAiSummary}
                        onClick={() => setAiSummaryReview(null)}
                      >
                        放弃
                      </Button>
                      {summaryDraft.trim() ? (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={savingAiSummary || selectedAiSummaryCount === 0}
                            onClick={() => void handleConfirmSaveAiSummary('replace')}
                          >
                            覆盖保存
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={savingAiSummary || selectedAiSummaryCount === 0}
                            onClick={() => void handleConfirmSaveAiSummary('append')}
                          >
                            <Check className="h-3.5 w-3.5" />
                            {savingAiSummary ? '保存中...' : '追加并保存'}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={savingAiSummary || selectedAiSummaryCount === 0}
                          onClick={() => void handleConfirmSaveAiSummary('replace')}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {savingAiSummary ? '保存中...' : '确认保存到心得'}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>{editingSummary ? '编辑阅读心得（支持 Markdown）' : '阅读心得（双击或点编辑可修改）'}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums">
                      {summarySavedState === 'saving'
                        ? '保存中...'
                        : summarySavedState === 'saved'
                          ? '已保存 ✓'
                          : summaryDraft !== annotations.summaryNote
                            ? '未保存'
                            : '已持久保存'}
                    </span>
                    {summaryDraft.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          if (editingSummary) {
                            void handleSaveSummaryNote(true);
                            setEditingSummary(false);
                          } else {
                            setEditingSummary(true);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        {editingSummary ? (
                          <>
                            <Check className="h-3 w-3" />
                            完成预览
                          </>
                        ) : (
                          <>
                            <Edit3 className="h-3 w-3" />
                            编辑
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {editingSummary || !summaryDraft.trim() ? (
                  <>
                    <textarea
                      value={summaryDraft}
                      onChange={(e) => {
                        setSummaryDraft(e.target.value);
                        setSummarySavedState('idle');
                      }}
                      onBlur={() => void handleSaveSummaryNote(true)}
                      placeholder={'例如：\n1. 这篇文章最击中我的核心观点是什么？\n2. 怎么用到我现在正在做的项目里？\n3. 还有哪些地方我存疑、需要实测验证？'}
                      className="flex-1 min-h-[220px] w-full resize-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs leading-6 text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {summaryDraft.length} 字 · 输入自动保存
                      </span>
                      <div className="flex items-center gap-1.5">
                        {summaryDraft.trim() && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              void handleSaveSummaryNote(true);
                              setEditingSummary(false);
                            }}
                          >
                            <Check className="h-3.5 w-3.5" />
                            完成预览
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={summaryDraft === annotations.summaryNote}
                          onClick={() => void handleSaveSummaryNote(false)}
                        >
                          <Save className="h-3.5 w-3.5" />
                          立即保存
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div
                    onDoubleClick={() => setEditingSummary(true)}
                    title="双击切换编辑模式"
                    className="flex-1 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/75 p-3.5 text-xs leading-relaxed [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3:first-child]:mt-0 [&_p]:my-1.5 [&_ul]:my-1.5 cursor-text"
                  >
                    <MarkdownView content={summaryDraft} proseSize="sm" />
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {/* AI Highlights Error Banner */}
                {aiHighlightsError && (
                  <div className="rounded-xl border border-rose-300/60 bg-rose-50/70 dark:bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300 flex items-start justify-between gap-2">
                    <span>{aiHighlightsError}</span>
                    <button
                      type="button"
                      onClick={() => setAiHighlightsError('')}
                      className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* AI Highlights Human-in-the-loop Review Card */}
                {aiHighlightReview && (
                  <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--bg-canvas)] p-3 space-y-2.5 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          AI 划重点候选
                        </span>
                        <span className="rounded bg-amber-100 dark:bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0">
                          待确认 · 未保存
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAiHighlightReview(null);
                          setPreviewCandidateId(null);
                        }}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        title="放弃本次 AI 划重点"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
                      <span className="tabular-nums">
                        已选 {selectedAiHighlightCount}/{aiHighlightReview.items.length} 条 ·{' '}
                        {aiHighlightReview.usage.totalTokens} tok
                        {aiHighlightReview.truncated ? ' · 长文已截取' : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const selectAll = selectedAiHighlightCount < aiHighlightReview.items.length;
                            setAiHighlightReview((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: prev.items.map((x) => ({ ...x, selected: selectAll })),
                                  }
                                : null
                            );
                          }}
                          className="text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {selectedAiHighlightCount < aiHighlightReview.items.length ? '全选' : '全不选'}
                        </button>
                        <button
                          type="button"
                          disabled={aiHighlightsLoading}
                          onClick={() => void handleRunAiHighlights()}
                          className="hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          重新生成
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {aiHighlightReview.items.map((cand) => {
                        const st = COLOR_STYLES[cand.color];
                        const isPreviewing = previewCandidateId === cand.tempId;
                        return (
                          <div
                            key={cand.tempId}
                            className={`rounded-lg border border-l-4 ${st.border} p-2.5 space-y-1.5 transition-all ${
                              cand.selected
                                ? isPreviewing
                                  ? 'border-[var(--accent-border)] bg-[var(--bg-surface)] shadow-xs'
                                  : 'border-[var(--border-default)] bg-[var(--bg-surface)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 opacity-65'
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setAiHighlightReview((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          items: prev.items.map((x) =>
                                            x.tempId === cand.tempId
                                              ? { ...x, selected: !x.selected }
                                              : x
                                          ),
                                        }
                                      : null
                                  )
                                }
                                className="mt-0.5 shrink-0 cursor-pointer"
                                title={cand.selected ? '取消勾选' : '勾选保存'}
                              >
                                {cand.selected ? (
                                  <CheckSquare className="h-4 w-4 text-[var(--accent)]" />
                                ) : (
                                  <Square className="h-4 w-4 text-[var(--text-muted)]" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePreviewAiCandidate(cand)}
                                className={`flex-1 text-left rounded px-2 py-1 text-xs leading-5 text-[var(--text-secondary)] ${st.softBg} hover:opacity-90 cursor-pointer`}
                                title="点击在左侧正文预览定位该句"
                              >
                                “{cand.quote}”
                              </button>
                            </div>

                            {/* Editable note before saving */}
                            <textarea
                              rows={2}
                              value={cand.note}
                              onChange={(e) =>
                                setAiHighlightReview((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((x) =>
                                          x.tempId === cand.tempId ? { ...x, note: e.target.value } : x
                                        ),
                                      }
                                    : null
                                )
                              }
                              placeholder="可微调或清空 AI 批注..."
                              className="w-full resize-none rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] leading-4 text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                            />

                            <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                              <div className="flex items-center gap-1.5">
                                {ALL_COLORS.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() =>
                                      setAiHighlightReview((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              items: prev.items.map((x) =>
                                                x.tempId === cand.tempId ? { ...x, color: c } : x
                                              ),
                                            }
                                          : null
                                      )
                                    }
                                    className={`h-3.5 w-3.5 rounded-full ${COLOR_STYLES[c].dot} cursor-pointer ${
                                      cand.color === c
                                        ? 'ring-2 ring-offset-1 ring-[var(--text-primary)]'
                                        : 'opacity-50 hover:opacity-100'
                                    }`}
                                    title={COLOR_STYLES[c].label}
                                  />
                                ))}
                                <span className="ml-0.5">{st.label}</span>
                                {cand.alreadyAnnotated && (
                                  <span className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                                    已划线
                                  </span>
                                )}
                                {!cand.matchedInSource && (
                                  <span className="rounded bg-amber-100 dark:bg-amber-500/20 px-1 py-0.5 text-[9px] text-amber-700 dark:text-amber-300">
                                    非精确原句
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handlePreviewAiCandidate(cand)}
                                  className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title="在左侧正文中预览位置"
                                >
                                  <Crosshair className="h-3 w-3" />
                                  预览
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (previewCandidateId === cand.tempId) setPreviewCandidateId(null);
                                    setAiHighlightReview((prev) => {
                                      if (!prev) return null;
                                      const nextItems = prev.items.filter(
                                        (x) => x.tempId !== cand.tempId
                                      );
                                      return nextItems.length > 0 ? { ...prev, items: nextItems } : null;
                                    });
                                  }}
                                  className="rounded p-0.5 hover:bg-[var(--bg-subtle)] text-[var(--danger)] cursor-pointer"
                                  title="移除此候选"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-[var(--border-subtle)]">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={savingAiHighlights}
                        onClick={() => {
                          setAiHighlightReview(null);
                          setPreviewCandidateId(null);
                        }}
                      >
                        放弃全部
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={savingAiHighlights || selectedAiHighlightCount === 0}
                        onClick={() => void handleConfirmSaveAiHighlights()}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {savingAiHighlights
                          ? '保存中...'
                          : `确认保存所选 (${selectedAiHighlightCount})`}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Inline New General Note Composer (Auto-saved) */}
                {composerOpen && (
                  <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--bg-canvas)] p-3 space-y-2.5 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--accent)]">
                          新增阅读笔记
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {composerSaveState === 'saving'
                            ? '自动保存中...'
                            : composerSaveState === 'saved'
                              ? '已自动保存 ✓'
                              : '输入即自动保存'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {ALL_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setComposerColor(c)}
                            className={`h-4 w-4 rounded-full ${COLOR_STYLES[c].dot} cursor-pointer ${
                              composerColor === c
                                ? 'ring-2 ring-offset-1 ring-[var(--text-primary)]'
                                : 'opacity-65 hover:opacity-100'
                            }`}
                            title={COLOR_STYLES[c].label}
                          />
                        ))}
                      </div>
                    </div>

                    <textarea
                      ref={composerTextareaRef}
                      rows={4}
                      value={composerNote}
                      onChange={(e) => setComposerNote(e.target.value)}
                      onBlur={() => {
                        if (composerNote.trim()) {
                          void persistComposerDraft(composerNote, composerColor);
                        }
                      }}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          void handleFinishComposer();
                        }
                      }}
                      placeholder="写下你的理解、联想、质疑或待落地想法...（输入即自动保存，⌘+Enter 完成）"
                      className={`${INPUT_CLASS} text-xs leading-5`}
                    />

                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDiscardComposer()}
                      >
                        {composerSavedIdRef.current ? '丢弃' : '取消'}
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleFinishComposer()}
                      >
                        <Check className="h-3.5 w-3.5" />
                        完成
                      </Button>
                    </div>
                  </div>
                )}

                {/* Saved Annotations List */}
                {filteredAnnotations.length === 0 && !composerOpen && !aiHighlightReview ? (
                  <div className="py-10 px-3 text-center space-y-2.5">
                    <div className="mx-auto h-10 w-10 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)]">
                      <Highlighter className="h-4 w-4" />
                    </div>
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      {annotations.items.length === 0
                        ? '还没有划词批注'
                        : '当前颜色筛选下暂无批注'}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] leading-5">
                      直接用鼠标在左侧文章中拖选任意句子，即可弹出划线高亮与批注工具条；也可以点击上方「+ 记笔记」随时记录思考。
                    </p>
                  </div>
                ) : (
                  filteredAnnotations.map((ann) => {
                    const st = COLOR_STYLES[ann.color];
                    const isActive = ann.id === activeAnnotationId;
                    const isEditing = ann.id === editingAnnId;
                    return (
                      <div
                        key={ann.id}
                        id={`ann-card-${ann.id}`}
                        className={`rounded-xl border border-l-4 ${st.border} p-3 space-y-2 transition-colors ${
                          isActive
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/30 shadow-xs'
                            : 'border-[var(--border-default)] bg-[var(--bg-canvas)]/60'
                        }`}
                      >
                        {ann.quote && (
                          <button
                            type="button"
                            onClick={() => locateAnnotationInText(ann.id)}
                            className={`w-full text-left rounded-md px-2 py-1.5 text-xs text-[var(--text-secondary)] leading-5 ${st.softBg} hover:opacity-90 cursor-pointer`}
                            title="点击定位到原文高亮位置"
                          >
                            “{ann.quote}”
                          </button>
                        )}

                        {isEditing ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                {ALL_COLORS.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => setEditingAnnColor(c)}
                                    className={`h-4 w-4 rounded-full ${COLOR_STYLES[c].dot} cursor-pointer ${
                                      editingAnnColor === c
                                        ? 'ring-2 ring-offset-1 ring-[var(--text-primary)]'
                                        : 'opacity-60 hover:opacity-100'
                                    }`}
                                    title={COLOR_STYLES[c].label}
                                  />
                                ))}
                              </div>
                              <span className="text-[10px] text-[var(--text-muted)]">
                                {editingAnnSaveState === 'saving'
                                  ? '自动保存中...'
                                  : editingAnnSaveState === 'saved'
                                    ? '已自动保存 ✓'
                                    : '输入自动保存'}
                              </span>
                            </div>
                            <textarea
                              ref={editAnnTextareaRef}
                              rows={3}
                              value={editingAnnNote}
                              onChange={(e) => setEditingAnnNote(e.target.value)}
                              onBlur={() =>
                                void persistEditingAnnotation(
                                  ann.id,
                                  editingAnnNote,
                                  editingAnnColor
                                )
                              }
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleFinishEditAnnotation(ann.id);
                                }
                              }}
                              className={`${INPUT_CLASS} text-xs leading-5`}
                              placeholder="写下你的批注理解...（输入自动保存，⌘+Enter 完成）"
                            />
                            <div className="flex justify-end gap-1.5">
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => void handleFinishEditAnnotation(ann.id)}
                              >
                                <Check className="h-3.5 w-3.5" />
                                完成
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {ann.note ? (
                              <div className="text-xs text-[var(--text-primary)] leading-relaxed break-words [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-1 [&_h1]:mt-1 [&_h2]:mt-2 [&_h3]:mt-1.5">
                                <MarkdownView content={ann.note} proseSize="sm" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAnnId(ann.id);
                                  setEditingAnnNote(ann.note);
                                  setEditingAnnColor(ann.color);
                                }}
                                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                              >
                                + 补充你的理解批注...
                              </button>
                            )}

                            <div className="flex items-center justify-between gap-1 pt-1 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                              <span className="inline-flex items-center gap-1">
                                <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                                {st.label}
                              </span>
                              <div className="flex items-center gap-0.5">
                                {ann.quote && (
                                  <button
                                    type="button"
                                    onClick={() => locateAnnotationInText(ann.id)}
                                    className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-0.5"
                                    title="定位到原文"
                                  >
                                    <Crosshair className="h-3 w-3" />
                                    定位
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void convertToKnowledgeCard(ann.quote, ann.note)}
                                  className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer inline-flex items-center gap-0.5"
                                  title="一键沉淀为当前专家的知识点卡片"
                                >
                                  <Lightbulb className="h-3 w-3" />
                                  转知识点
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAnnId(ann.id);
                                    setEditingAnnNote(ann.note);
                                    setEditingAnnColor(ann.color);
                                  }}
                                  className="rounded p-1 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title="编辑批注"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteAnnotation(ann.id)}
                                  className="rounded p-1 hover:bg-[var(--bg-subtle)] text-[var(--danger)] cursor-pointer"
                                  title="删除批注"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Floating Selection Highlighter & Annotation Popover */}
      {selectionPopup && (
        <div
          style={{
            left: `${selectionPopup.x}px`,
            top: `${selectionPopup.y}px`,
            transform: 'translate(-50%, -100%)',
          }}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-[60] flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/95 px-2.5 py-1.5 text-white shadow-xl backdrop-blur"
        >
          <div className="flex items-center gap-1.5 pr-1.5 border-r border-slate-700">
            {ALL_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => void handleInstantHighlight(c)}
                className={`h-4 w-4 rounded-full ${COLOR_STYLES[c].dot} hover:scale-110 transition-transform cursor-pointer`}
                title={`高亮：${COLOR_STYLES[c].label}`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              openArticleAskPanel({
                quote: selectionPopup.quote,
                contextPrefix: selectionPopup.contextPrefix,
                contextSuffix: selectionPopup.contextSuffix,
              })
            }
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-white/15 cursor-pointer"
            title="携带选中片段向 AI 追问"
          >
            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            问 AI
          </button>

          <button
            type="button"
            onClick={openAnnotationComposerFromSelection}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-white/15 cursor-pointer"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-amber-300" />
            写批注
          </button>

          <button
            type="button"
            onClick={() => void convertToKnowledgeCard(selectionPopup.quote, '')}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-white/15 cursor-pointer"
          >
            <Lightbulb className="h-3.5 w-3.5 text-emerald-300" />
            转知识点
          </button>

          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(selectionPopup.quote);
              setSelectionPopup(null);
              onNotify('已复制选中片段');
            }}
            className="rounded-md p-1 hover:bg-white/15 cursor-pointer"
            title="复制选中文字"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
