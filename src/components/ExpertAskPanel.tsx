import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AiIntegrationStatus,
  DeepSeekModelId,
  ExpertAgenticStep,
  ExpertChatCitation,
  ExpertChatSession,
  ExpertProfile,
  ExpertRetrievalMeta,
} from '../../shared/types';
import { api } from '../lib/api';
import { AgenticStepsTrace, upsertAgenticStep } from './AgenticStepsTrace';
import { MarkdownView } from './MarkdownView';
import { AppSelect, Button, Card } from './ui';

function buildStarterQuestions(expert: ExpertProfile): string[] {
  const tags = expert.tags.slice(0, 3);
  const name = expert.name;
  const domain = expert.domain || '核心领域';
  const list: string[] = [];

  if (tags.length >= 2) {
    list.push(`结合你收录的文章，系统拆解一下「${tags[0]}」和「${tags[1]}」最核心的方法论是什么？`);
  } else {
    list.push(`结合你收录的所有文章，你在「${domain}」领域最核心的底层原则是什么？`);
  }

  if (tags[2]) {
    list.push(`如果我想从零开始实践「${tags[2]}」，第一步最容易踩什么坑？应该按什么顺序推进？`);
  } else {
    list.push(`作为普通开发者或创作者，把你的方法论落地到日常工作，最值得立刻执行的前 3 个动作是什么？`);
  }

  list.push(`针对「${name}」知识库里的观点，帮我挑出 3 条最反直觉、最值得写进个人原则的洞察`);
  return list;
}

function RetrievalBadge({ meta }: { meta?: ExpertRetrievalMeta }) {
  if (!meta) return null;
  const isHybrid = meta.mode === 'hybrid';
  const stepCount = meta.agenticSteps?.length ?? 0;
  return (
    <span
      title={`检索耗时 ${meta.latencyMs}ms · 扫描 ${meta.scannedDocs} 篇 · 词法命中 ${meta.ftsHits} · 向量命中 ${meta.vectorHits}${meta.embeddingModel ? ` (${meta.embeddingModel})` : ''}${stepCount > 0 ? ` · 自主补搜 ${stepCount} 次` : ''}`}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] tabular-nums ${
        isHybrid
          ? 'border-emerald-300/60 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
      }`}
    >
      <Zap className="h-2.5 w-2.5" />
      {isHybrid ? '混合检索' : 'FTS5 检索'} · {meta.latencyMs}ms · {meta.selectedPassages} 段
      {stepCount > 0 ? ` · +${stepCount} 补搜` : ''}
    </span>
  );
}

function ReasoningBlock({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const [open, setOpen] = useState(streaming);
  useEffect(() => {
    if (streaming) setOpen(true);
  }, [streaming]);
  if (!text.trim()) return null;
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Brain className="h-3 w-3 text-[var(--accent)]" />
        <span>{streaming ? '正在深度推理...' : '查看深度思考过程'}</span>
        <span className="ml-auto text-[10px] text-[var(--text-muted)] tabular-nums">
          {text.length} 字
        </span>
      </button>
      {open && (
        <div className="border-t border-[var(--border-subtle)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-muted)] max-h-56 overflow-y-auto [&_p]:my-1 [&_ul]:my-1">
          <MarkdownView content={text} proseSize="sm" />
        </div>
      )}
    </div>
  );
}

interface StreamingDraft {
  content: string;
  reasoning: string;
  citations: ExpertChatCitation[];
  retrievalMeta?: ExpertRetrievalMeta;
  toolSteps: ExpertAgenticStep[];
  model: DeepSeekModelId;
}

export function ExpertAskPanel({
  expert,
  articleCount,
  onOpenArticle,
  onSaveAsKnowledge,
  onStatusChange,
  onNotify,
}: {
  expert: ExpertProfile;
  articleCount: number;
  onOpenArticle: (articleId: string) => void;
  onSaveAsKnowledge: (title: string, content: string) => Promise<void>;
  onStatusChange?: (status: AiIntegrationStatus) => void;
  onNotify: (msg: string) => void;
}) {
  const [session, setSession] = useState<ExpertChatSession>({
    expertId: expert.id,
    messages: [],
    updatedAt: '',
  });
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [model, setModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState<StreamingDraft | null>(null);
  const [error, setError] = useState('');
  const [aiConfigured, setAiConfigured] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stickToBottomRef = useRef(true);

  function handleMessagesScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  const starterQuestions = useMemo(() => buildStarterQuestions(expert), [expert]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setDraft(null);
    let cancelled = false;
    setLoadingHistory(true);
    setError('');
    setInput('');
    api
      .getExpertChat(expert.id)
      .then((res) => {
        if (cancelled) return;
        setSession(res.session);
        setAiConfigured(res.status.deepseekConfigured);
        onStatusChange?.(res.status);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载专家对话记录失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [expert.id]);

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
    setError('');
    setSending(true);
    stickToBottomRef.current = true;
    if (!customPrompt) setInput('');

    const optimisticUser = {
      id: `tmp-${Date.now()}`,
      role: 'user' as const,
      content: text,
      createdAt: new Date().toISOString(),
    };
    setSession((prev) => ({
      ...prev,
      messages: [...prev.messages, optimisticUser],
    }));
    setDraft({
      content: '',
      reasoning: '',
      citations: [],
      toolSteps: [],
      model,
    });

    const controller = new AbortController();
    abortRef.current = controller;
    let receivedDone = false;
    let streamError = '';

    try {
      await api.streamChatWithExpert(
        expert.id,
        { message: text, model },
        {
          onMeta: (meta) => {
            setDraft((prev) => ({
              content: prev?.content ?? '',
              reasoning: prev?.reasoning ?? '',
              citations: meta.citations,
              retrievalMeta: meta.retrievalMeta,
              toolSteps: prev?.toolSteps ?? [],
              model: meta.model,
            }));
          },
          onToolStep: (step) => {
            setDraft((prev) =>
              prev ? { ...prev, toolSteps: upsertAgenticStep(prev.toolSteps, step) } : prev
            );
          },
          onReasoningDelta: (delta) => {
            setDraft((prev) =>
              prev ? { ...prev, reasoning: prev.reasoning + delta } : prev
            );
          },
          onContentDelta: (delta) => {
            setDraft((prev) =>
              prev ? { ...prev, content: prev.content + delta } : prev
            );
          },
          onDone: (done) => {
            receivedDone = true;
            setSession(done.session);
            setAiConfigured(done.status.deepseekConfigured);
            onStatusChange?.(done.status);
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
        // Refresh persisted session in case server saved partial before closing
        const latest = await api.getExpertChat(expert.id).catch(() => null);
        if (latest) {
          setSession(latest.session);
          onStatusChange?.(latest.status);
        }
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        // Fetch session in case server saved partial output
        const latest = await api.getExpertChat(expert.id).catch(() => null);
        if (latest) {
          setSession(latest.session);
          onStatusChange?.(latest.status);
        }
      } else {
        setSession((prev) => ({
          ...prev,
          messages: prev.messages.filter((m) => m.id !== optimisticUser.id),
        }));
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
    if (session.messages.length === 0) return;
    try {
      const res = await api.clearExpertChat(expert.id);
      setSession(res.session);
      setError('');
      onNotify(`已清空与「${expert.name}」的对话记录`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '清空对话失败');
    }
  }

  return (
    <Card className="overflow-hidden flex flex-col h-[640px] max-h-[76vh]">
      {/* Digital Brain Top Status Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              aiConfigured ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
            }`}
          />
          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
            {expert.name} 数字大脑在线
          </span>
          <span className="hidden sm:inline rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">
            SQLite 混合 RAG · {articleCount} 篇 · 流式输出
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <AppSelect
            ariaLabel="选择模型"
            size="xs"
            value={model}
            onChange={(v) => setModel(v as DeepSeekModelId)}
            className="w-[146px]"
            options={[
              { value: 'deepseek-chat', label: 'deepseek-chat', description: '响应快、成本低' },
              { value: 'deepseek-reasoner', label: 'deepseek-reasoner', description: '深度推理思考' },
            ]}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={session.messages.length === 0 || sending}
            onClick={() => void handleClear()}
            title="清空与该专家的对话"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline text-[11px]">清空对话</span>
          </Button>
        </div>
      </div>

      {/* Messages Viewport */}
      <div
        ref={scrollRef}
        onScroll={handleMessagesScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4"
      >
        {loadingHistory ? (
          <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在载入「{expert.name}」的对话记录...
          </div>
        ) : session.messages.length === 0 && !draft ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-5 py-4">
            <div className="space-y-2">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-[var(--text-primary)] tracking-tight">
                探索 {expert.name} 的数字大脑
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                基于 SQLite FTS5 BM25 + 本地语义向量混合检索本机 {articleCount} 篇原文与你的划词批注，首帧直出引用出处并实时流式作答。
              </p>
            </div>

            <div className="w-full space-y-2 text-left">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">试试这样问：</div>
              {starterQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending || articleCount === 0}
                  onClick={() => void handleSend(q)}
                  className="block w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-left text-xs leading-5 text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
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
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--accent)] px-3.5 py-2.5 text-xs leading-5 text-white whitespace-pre-wrap">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/75 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {expert.avatarUrl ? (
                          <img
                            src={expert.avatarUrl}
                            alt={expert.name}
                            className="h-5 w-5 rounded-md object-cover border border-[var(--border-default)]"
                          />
                        ) : (
                          <span className="h-5 w-5 rounded-md bg-[var(--accent)] text-white text-[10px] font-bold flex items-center justify-center">
                            {expert.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                          {expert.name}
                        </span>
                        <RetrievalBadge meta={msg.retrievalMeta} />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const firstLine = msg.content
                            .replace(/^#+\s*/gm, '')
                            .split('\n')
                            .find((l) => l.trim())
                            ?.slice(0, 42);
                          void onSaveAsKnowledge(
                            firstLine || `向 ${expert.name} 提问沉淀`,
                            msg.content
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                        title="把这条回答保存为该专家的知识点卡片"
                      >
                        <Lightbulb className="h-3 w-3" />
                        存为知识点
                      </button>
                    </div>

                    {msg.retrievalMeta?.agenticSteps && msg.retrievalMeta.agenticSteps.length > 0 && (
                      <AgenticStepsTrace steps={msg.retrievalMeta.agenticSteps} />
                    )}

                    {msg.reasoning && <ReasoningBlock text={msg.reasoning} />}

                    <div className="text-xs leading-relaxed">
                      <MarkdownView content={msg.content} />
                    </div>

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                        <span className="text-[10px] text-[var(--text-muted)]">引用原文：</span>
                        {msg.citations.map((c) => (
                          <button
                            key={c.articleId}
                            type="button"
                            onClick={() => onOpenArticle(c.articleId)}
                            title={
                              c.sectionPath
                                ? `打开《${c.title}》（${c.sectionPath}）`
                                : `打开《${c.title}》全文阅读`
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <BookOpen className="h-2.5 w-2.5 shrink-0" />
                            <span className="max-w-[180px] truncate">{c.title}</span>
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

            {/* Live Streaming Assistant Bubble */}
            {draft && (
              <div className="flex flex-col gap-1.5 items-start">
                <div className="w-full rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-canvas)]/85 p-4 space-y-3 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {expert.avatarUrl ? (
                        <img
                          src={expert.avatarUrl}
                          alt={expert.name}
                          className="h-5 w-5 rounded-md object-cover border border-[var(--border-default)]"
                        />
                      ) : (
                        <span className="h-5 w-5 rounded-md bg-[var(--accent)] text-white text-[10px] font-bold flex items-center justify-center">
                          {expert.name.slice(0, 1)}
                        </span>
                      )}
                      <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                        {expert.name}
                      </span>
                      {draft.retrievalMeta ? (
                        <RetrievalBadge meta={draft.retrievalMeta} />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                          <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
                          正在检索本地索引...
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10px] text-[var(--accent)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      生成中
                    </span>
                  </div>

                  {draft.toolSteps.length > 0 && (
                    <AgenticStepsTrace steps={draft.toolSteps} streaming />
                  )}

                  {draft.reasoning && <ReasoningBlock text={draft.reasoning} streaming />}

                  {draft.content ? (
                    <div className="text-xs leading-relaxed">
                      <MarkdownView content={draft.content} />
                    </div>
                  ) : (
                    !draft.reasoning && (
                      <div className="text-xs text-[var(--text-muted)] animate-pulse">
                        已定位相关片段，正在组织回答...
                      </div>
                    )
                  )}

                  {draft.citations.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                      <span className="text-[10px] text-[var(--text-muted)]">已命中原文：</span>
                      {draft.citations.map((c) => (
                        <button
                          key={c.articleId}
                          type="button"
                          onClick={() => onOpenArticle(c.articleId)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                        >
                          <BookOpen className="h-2.5 w-2.5 shrink-0" />
                          <span className="max-w-[180px] truncate">{c.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {error && (
          <div className="rounded-lg border border-rose-300/60 bg-rose-50/70 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Input Composer */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        <div className="flex items-end gap-2">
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
            placeholder={`向 ${expert.name} 提问...（Enter 发送 / Shift+Enter 换行）`}
            className="flex-1 resize-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {sending ? (
            <Button
              variant="secondary"
              onClick={handleStop}
              className="h-9 px-3 border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300"
              title="立即停止生成并中断上游请求"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span className="text-xs">停止</span>
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!input.trim()}
              onClick={() => void handleSend()}
              className="h-9 px-3.5"
            >
              <Send className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
          <span>SQLite 混合检索在本机完成，发往 DeepSeek 前自动脱敏</span>
          <span className="inline-flex items-center gap-0.5">
            <CornerDownLeft className="h-2.5 w-2.5" /> Enter 发送
          </span>
        </div>
      </div>
    </Card>
  );
}
