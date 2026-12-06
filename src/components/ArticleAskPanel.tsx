import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  Highlighter,
  Layers,
  Lightbulb,
  Loader2,
  Quote,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  DeepSeekModelId,
  ExpertAgenticStep,
  ExpertArticleChatContextMode,
  ExpertArticleChatSession,
  ExpertArticleDetail,
  ExpertChatCitation,
  ExpertProfile,
  ExpertRetrievalMeta,
} from '../../shared/types';
import { api } from '../lib/api';
import { AgenticStepsTrace, upsertAgenticStep } from './AgenticStepsTrace';
import { MarkdownView } from './MarkdownView';
import { AppCheckbox, AppSelect, Button } from './ui';

export interface ArticleAskQuoteDraft {
  quote: string;
  contextPrefix?: string;
  contextSuffix?: string;
}

const STARTER_QUESTIONS = [
  '用 3 点拆解这篇文章最核心的底层逻辑是什么？',
  '这篇文章里最值得立刻执行的 3 个实操步骤是什么？',
  '这篇文章有哪些隐藏前提、盲区或反方视角？',
  '结合我的划词批注与心得，帮我提炼成可复用的思维模型',
];

function ContextModeBadge({
  mode,
  meta,
  includeRelated,
}: {
  mode?: ExpertArticleChatContextMode;
  meta?: ExpertRetrievalMeta;
  includeRelated?: boolean;
}) {
  if (!mode) return null;
  const isFull = mode === 'full_article';
  const stepCount = meta?.agenticSteps?.length ?? 0;
  const label = isFull
    ? includeRelated
      ? `全文精读 + 关联延伸${meta ? ` · ${meta.latencyMs}ms` : ''}`
      : '全文精读'
    : `单篇${meta?.mode === 'hybrid' ? '混合' : 'FTS5'}检索${meta ? ` · ${meta.latencyMs}ms` : ''}${stepCount > 0 ? ` · +${stepCount} 补搜` : ''}`;

  return (
    <span
      title={
        isFull
          ? '已送入当前文章完整原文与你的阅读批注'
          : `超长文单篇检索 · 命中 ${meta?.selectedPassages ?? 0} 段${meta?.embeddingModel ? ` (${meta.embeddingModel})` : ''}`
      }
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] tabular-nums ${
        isFull
          ? 'border-sky-300/60 bg-sky-50/70 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300'
          : 'border-emerald-300/60 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
      }`}
    >
      <Zap className="h-2.5 w-2.5" />
      {label}
    </span>
  );
}

function ArticleReasoningBlock({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const [open, setOpen] = useState(streaming);
  useEffect(() => {
    if (streaming) setOpen(true);
  }, [streaming]);
  if (!text.trim()) return null;
  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Brain className="h-3 w-3 text-[var(--accent)]" />
        <span>{streaming ? '正在深度推理...' : '查看深度思考过程'}</span>
        <span className="ml-auto text-[10px] text-[var(--text-muted)] tabular-nums">
          {text.length} 字
        </span>
      </button>
      {open && (
        <div className="border-t border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text-muted)] max-h-44 overflow-y-auto [&_p]:my-1 [&_ul]:my-1">
          <MarkdownView content={text} proseSize="sm" />
        </div>
      )}
    </div>
  );
}

interface ArticleStreamingDraft {
  userContent: string;
  quotedText?: string;
  content: string;
  reasoning: string;
  contextMode?: ExpertArticleChatContextMode;
  includeRelatedArticles: boolean;
  citations: ExpertChatCitation[];
  retrievalMeta?: ExpertRetrievalMeta;
  toolSteps: ExpertAgenticStep[];
  model: DeepSeekModelId;
}

export function ArticleAskPanel({
  expert,
  article,
  pendingQuote,
  focusTrigger,
  onClearPendingQuote,
  onOpenArticle,
  onSaveAsAnnotation,
  onSaveAsKnowledge,
  onNotify,
}: {
  expert: ExpertProfile;
  article: ExpertArticleDetail;
  pendingQuote: ArticleAskQuoteDraft | null;
  focusTrigger: number;
  onClearPendingQuote: () => void;
  onOpenArticle: (articleId: string) => void;
  onSaveAsAnnotation: (payload: {
    quote?: string;
    contextPrefix?: string;
    contextSuffix?: string;
    note: string;
  }) => Promise<void>;
  onSaveAsKnowledge: (quote: string, note: string) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [session, setSession] = useState<ExpertArticleChatSession>({
    articleId: article.id,
    expertId: expert.id,
    messages: [],
    updatedAt: '',
  });
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [model, setModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [includeRelated, setIncludeRelated] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState<ArticleStreamingDraft | null>(null);
  const [error, setError] = useState('');
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stickToBottomRef = useRef(true);

  const isLongArticle = useMemo(() => article.content.length > 14_000, [article.content.length]);

  function handleMessagesScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setDraft(null);
    setError('');
    setInput('');
    let cancelled = false;
    setLoadingHistory(true);
    api
      .getArticleChat(article.id)
      .then((res) => {
        if (cancelled) return;
        setSession(res.session);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载本篇问答记录失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [article.id]);

  useEffect(() => {
    if (focusTrigger > 0) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [focusTrigger, pendingQuote?.quote]);

  useEffect(() => {
    if (scrollRef.current && stickToBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [session.messages.length, sending, draft?.content.length, draft?.reasoning.length]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function handleStop() {
    abortRef.current?.abort();
    abortRef.current = null;
  }

  async function handleSend(customPrompt?: string) {
    const text = (customPrompt ?? input).trim();
    if (!text || sending) return;
    const activeQuote = pendingQuote;
    const quotedText = activeQuote?.quote?.trim() || undefined;

    setError('');
    setSending(true);
    stickToBottomRef.current = true;
    if (!customPrompt) setInput('');
    if (activeQuote) onClearPendingQuote();

    setDraft({
      userContent: text,
      quotedText,
      content: '',
      reasoning: '',
      includeRelatedArticles: includeRelated,
      citations: [],
      toolSteps: [],
      model,
    });

    const controller = new AbortController();
    abortRef.current = controller;
    let receivedDone = false;
    let streamError = '';

    try {
      await api.streamChatWithArticle(
        article.id,
        {
          message: text,
          quotedText,
          includeRelatedArticles: includeRelated,
          model,
        },
        {
          onMeta: (meta) => {
            setDraft((prev) =>
              prev
                ? {
                    ...prev,
                    contextMode: meta.contextMode,
                    includeRelatedArticles: meta.includeRelatedArticles,
                    citations: meta.citations,
                    retrievalMeta: meta.retrievalMeta,
                    model: meta.model,
                  }
                : prev
            );
          },
          onToolStep: (step) => {
            setDraft((prev) =>
              prev ? { ...prev, toolSteps: upsertAgenticStep(prev.toolSteps, step) } : prev
            );
          },
          onReasoningDelta: (delta) => {
            setDraft((prev) => (prev ? { ...prev, reasoning: prev.reasoning + delta } : prev));
          },
          onContentDelta: (delta) => {
            setDraft((prev) => (prev ? { ...prev, content: prev.content + delta } : prev));
          },
          onDone: (done) => {
            receivedDone = true;
            setSession(done.session);
          },
          onError: (msg) => {
            streamError = msg;
          },
        },
        controller.signal
      );

      if (streamError) {
        throw new Error(streamError);
      }
      if (!receivedDone) {
        const latest = await api.getArticleChat(article.id).catch(() => null);
        if (latest) setSession(latest.session);
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        const latest = await api.getArticleChat(article.id).catch(() => null);
        if (latest) setSession(latest.session);
      } else {
        setError(err instanceof Error ? err.message : '提问失败');
        if (!customPrompt) setInput(text);
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      setDraft(null);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }

  async function handleClear() {
    if (session.messages.length === 0 || sending) return;
    try {
      const res = await api.clearArticleChat(article.id);
      setSession(res.session);
      setError('');
      onNotify('已清空本篇文章的问答记录');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '清空失败');
    }
  }

  async function handleSaveMessageToAnnotation(msgId: string, content: string, quotedText?: string) {
    if (savingMsgId) return;
    setSavingMsgId(msgId);
    try {
      await onSaveAsAnnotation({
        quote: quotedText || '',
        note: content.slice(0, 3800),
      });
    } finally {
      setSavingMsgId(null);
    }
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Compact Header Bar */}
      <div className="px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
            伴读本篇
          </span>
          <span className="rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[9px] text-[var(--text-muted)] shrink-0">
            {isLongArticle ? '超长文单篇 RAG' : '全文精读'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <AppSelect
            ariaLabel="选择模型"
            size="xs"
            value={model}
            onChange={(v) => setModel(v as DeepSeekModelId)}
            className="w-[96px]"
            triggerClassName="min-h-6 px-2 py-0.5 text-[10px]"
            options={[
              { value: 'deepseek-chat', label: 'chat', description: '日常伴读' },
              { value: 'deepseek-reasoner', label: 'reasoner', description: '深度推理' },
            ]}
          />
          <button
            type="button"
            disabled={session.messages.length === 0 || sending}
            onClick={() => void handleClear()}
            title="清空本篇对话"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)] cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div
        ref={scrollRef}
        onScroll={handleMessagesScroll}
        className="flex-1 overflow-y-auto p-3 space-y-3"
      >
        {loadingHistory ? (
          <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            载入本篇对话...
          </div>
        ) : session.messages.length === 0 && !draft ? (
          <div className="space-y-3 py-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3 space-y-1">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                围绕《{article.title.slice(0, 26)}{article.title.length > 26 ? '…' : ''}》提问
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {isLongArticle
                  ? `本文共 ${article.charCount.toLocaleString()} 字，提问时自动走单篇混合 RAG 精准定位相关段落；也可以在左侧划选任意文字点「问 AI」。`
                  : `本文共 ${article.charCount.toLocaleString()} 字，直接以全文精读模式结合你的划词批注作答；也可以在左侧划选任意文字点「问 AI」。`}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-medium text-[var(--text-muted)] px-0.5">
                快捷追问：
              </div>
              {STARTER_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(q)}
                  className="block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 text-left text-[11px] leading-4 text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {session.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[92%] space-y-1">
                    {msg.quotedText && (
                      <div className="rounded-lg border-l-2 border-amber-400 bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[10px] italic text-[var(--text-secondary)] line-clamp-3">
                        “{msg.quotedText}”
                      </div>
                    )}
                    <div className="rounded-2xl rounded-tr-sm bg-[var(--accent)] px-3 py-2 text-xs leading-5 text-white whitespace-pre-wrap">
                      {msg.content}
                    </div>
                  </div>
                ) : (
                  <div className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/80 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <ContextModeBadge
                        mode={msg.contextMode}
                        meta={msg.retrievalMeta}
                        includeRelated={msg.includeRelatedArticles}
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={savingMsgId === msg.id}
                          onClick={() =>
                            void handleSaveMessageToAnnotation(msg.id, msg.content, msg.quotedText)
                          }
                          title={
                            msg.quotedText
                              ? '作为该句原文的划词批注保存'
                              : '保存为本篇文章的一条笔记批注'
                          }
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-amber-600 cursor-pointer disabled:opacity-50"
                        >
                          <Highlighter className="h-2.5 w-2.5" />
                          存为批注
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveAsKnowledge(msg.quotedText || '', msg.content)
                          }
                          title="沉淀为当前专家的知识点卡片"
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                        >
                          <Lightbulb className="h-2.5 w-2.5" />
                          转知识点
                        </button>
                      </div>
                    </div>

                    {msg.retrievalMeta?.agenticSteps && msg.retrievalMeta.agenticSteps.length > 0 && (
                      <AgenticStepsTrace steps={msg.retrievalMeta.agenticSteps} />
                    )}

                    {msg.reasoning && <ArticleReasoningBlock text={msg.reasoning} />}

                    <div className="text-xs leading-relaxed">
                      <MarkdownView content={msg.content} />
                    </div>

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                        <span className="text-[10px] text-[var(--text-muted)]">关联延伸：</span>
                        {msg.citations.map((c) => (
                          <button
                            key={c.articleId}
                            type="button"
                            onClick={() => onOpenArticle(c.articleId)}
                            title={`跳转到《${c.title}》阅读`}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <BookOpen className="h-2.5 w-2.5 shrink-0" />
                            <span className="max-w-[150px] truncate">{c.title}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.usage && (
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                        <span>{msg.model}</span>
                        <span>
                          {msg.usage.totalTokens} tokens · ≈ ¥
                          {msg.usage.estimatedCostRmb.toFixed(4)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {/* Live Streaming Turn */}
            {draft && (
              <>
                <div className="flex flex-col gap-1 items-end">
                  {draft.quotedText && (
                    <div className="max-w-[92%] rounded-lg border-l-2 border-amber-400 bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[10px] italic text-[var(--text-secondary)] line-clamp-3">
                      “{draft.quotedText}”
                    </div>
                  )}
                  <div className="max-w-[92%] rounded-2xl rounded-tr-sm bg-[var(--accent)] px-3 py-2 text-xs leading-5 text-white whitespace-pre-wrap">
                    {draft.userContent}
                  </div>
                </div>

                <div className="w-full rounded-xl border border-[var(--accent-border)] bg-[var(--bg-canvas)]/90 p-3 space-y-2.5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    {draft.contextMode ? (
                      <ContextModeBadge
                        mode={draft.contextMode}
                        meta={draft.retrievalMeta}
                        includeRelated={draft.includeRelatedArticles}
                      />
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                        <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
                        准备上下文...
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-[10px] text-[var(--accent)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      生成中
                    </span>
                  </div>

                  {draft.toolSteps.length > 0 && (
                    <AgenticStepsTrace steps={draft.toolSteps} streaming />
                  )}

                  {draft.reasoning && <ArticleReasoningBlock text={draft.reasoning} streaming />}

                  {draft.content ? (
                    <div className="text-xs leading-relaxed">
                      <MarkdownView content={draft.content} />
                    </div>
                  ) : (
                    !draft.reasoning && (
                      <div className="text-[11px] text-[var(--text-muted)] animate-pulse">
                        正在精读本篇并组织回答...
                      </div>
                    )
                  )}

                  {draft.citations.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                      <span className="text-[10px] text-[var(--text-muted)]">关联延伸：</span>
                      {draft.citations.map((c) => (
                        <button
                          key={c.articleId}
                          type="button"
                          onClick={() => onOpenArticle(c.articleId)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                        >
                          <BookOpen className="h-2.5 w-2.5 shrink-0" />
                          <span className="max-w-[150px] truncate">{c.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {error && (
          <div className="rounded-lg border border-rose-300/60 bg-rose-50/70 dark:bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Composer Footer */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2">
        {/* Highlighted Quote Attachment */}
        {pendingQuote && (
          <div className="rounded-lg border border-amber-300/60 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10 px-2.5 py-1.5 flex items-start gap-1.5">
            <Quote className="h-3 w-3 shrink-0 text-amber-500 mt-0.5" />
            <div className="min-w-0 flex-1 text-[10px] leading-4 text-[var(--text-secondary)] line-clamp-2">
              {pendingQuote.quote}
            </div>
            <button
              type="button"
              onClick={onClearPendingQuote}
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="取消引用该片段"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Scope Toggle: Focus on current article vs include expert's other articles */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <AppCheckbox
            checked={includeRelated}
            onChange={setIncludeRelated}
            label={
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                <Layers className="h-3 w-3 text-[var(--text-muted)]" />
                同时关联「{expert.name}」其他文章延伸对照
              </span>
            }
          />
        </div>

        <div className="flex items-end gap-1.5">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              pendingQuote
                ? '针对上方选中的原文片段提问...（Enter 发送）'
                : '针对这篇文章提问...（Enter 发送 / Shift+Enter 换行）'
            }
            className="flex-1 resize-none rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {sending ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleStop}
              className="h-8 px-2.5 border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300"
              title="停止生成"
            >
              <Square className="h-3 w-3 fill-current" />
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              disabled={!input.trim()}
              onClick={() => void handleSend()}
              className="h-8 px-2.5"
            >
              <Send className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <div className="flex items-center justify-between text-[9px] text-[var(--text-muted)] px-0.5">
          <span>每篇文章独立保存对话 · 发往 DeepSeek 前脱敏</span>
          <span className="inline-flex items-center gap-0.5">
            <CornerDownLeft className="h-2.5 w-2.5" /> Enter
          </span>
        </div>
      </div>
    </div>
  );
}
