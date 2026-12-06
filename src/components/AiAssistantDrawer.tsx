import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  BookMarked,
  BookmarkPlus,
  Brain,
  Check,
  CheckSquare,
  CornerDownLeft,
  FileText,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import type {
  AiAssistantCitation,
  AiAssistantProposedAction,
  AiAssistantScope,
  AiAssistantSession,
  AiIntegrationStatus,
  DeepSeekModelId,
  ExpertAgenticStep,
  ExpertProfile,
  ExpertRetrievalMeta,
  ModuleId,
  TaskPriority,
} from '../../shared/types';
import { api } from '../lib/api';
import { AgenticStepsTrace, upsertAgenticStep } from './AgenticStepsTrace';
import { MarkdownView } from './MarkdownView';
import { AppDisclosure, AppDrawer, AppKbd, AppSelect, Button } from './ui';

const SCOPE_OPTIONS: Array<{ id: AiAssistantScope; label: string }> = [
  { id: 'bookmarks', label: '网址导航' },
  { id: 'personal_memory', label: '个人记忆' },
  { id: 'experts', label: '专家智库' },
  { id: 'memos', label: '随手备忘' },
  { id: 'tasks_projects', label: '任务与项目' },
  { id: 'ai_projects', label: 'AI 雷达' },
  { id: 'daily_digest', label: '每日日报' },
  { id: 'relays', label: '中转站比价' },
  { id: 'social_accounts', label: '社媒矩阵' },
  { id: 'assets_skills', label: '软件/Skills/账号' },
  { id: 'accounting', label: '个人记账' },
  { id: 'ops_weather', label: '运维/天气' },
];

const ALL_SCOPE_IDS: AiAssistantScope[] = SCOPE_OPTIONS.map((s) => s.id);
const SCOPE_LABEL_MAP = new Map(SCOPE_OPTIONS.map((s) => [s.id, s.label]));

const STARTER_PROMPTS = [
  '@专家团 结合我的项目和个人目标，怎么兼顾 AI 工程质量与一人公司杠杆？',
  '对比一下我所有中转站的余额和常用模型价格，推荐性价比最高的通道',
  '结合我的个人原则、待办任务和最新日报，今天最应该优先推进哪 3 件事？',
  '盘点一下我目前的本地 Skills 和接口目录，有哪些可以复用的能力？',
];

interface MentionOption {
  id: string;
  label: string;
  insertText: string;
  subtitle: string;
  avatarUrl?: string;
  isAll?: boolean;
}

interface AssistantStreamingDraft {
  userContent: string;
  content: string;
  reasoning: string;
  mentionedExperts?: Array<{ id: string; name: string; isAll?: boolean }>;
  citations: AiAssistantCitation[];
  retrievalMeta?: ExpertRetrievalMeta;
  toolSteps: ExpertAgenticStep[];
  model: DeepSeekModelId;
}

function DrawerReasoningBlock({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const [open, setOpen] = useState(streaming);
  useEffect(() => {
    if (streaming) setOpen(true);
  }, [streaming]);
  if (!text.trim()) return null;
  return (
    <AppDisclosure
      isExpanded={open}
      onExpandedChange={setOpen}
      leading={<Brain className="h-3.5 w-3.5 shrink-0 text-accent" />}
      title={streaming ? '正在深度推理...' : '查看深度思考过程'}
      trailing={
        <span className="text-[10px] text-muted tabular-nums">{text.length} 字</span>
      }
      className="rounded-xl bg-surface-secondary/70 shadow-none"
    >
      <div className="text-[11px] leading-relaxed text-muted max-h-48 overflow-y-auto [&_p]:my-1 [&_ul]:my-1">
        <MarkdownView content={text} proseSize="sm" />
      </div>
    </AppDisclosure>
  );
}

export function AiAssistantDrawer({
  open,
  activeModule,
  aiStatus,
  experts = [],
  onClose,
  onNavigate,
  onOpenExpertArticle,
  onStatusChange,
  onAddTask,
  onSaveMemory,
  onExecuteAction,
  onNotify,
}: {
  open: boolean;
  activeModule: ModuleId;
  aiStatus: AiIntegrationStatus | null;
  experts?: ExpertProfile[];
  onClose: () => void;
  onNavigate: (module: ModuleId) => void;
  onOpenExpertArticle?: (expertId?: string, articleId?: string) => void;
  onStatusChange: (status: AiIntegrationStatus) => void;
  onAddTask: (payload: { title: string; priority: TaskPriority; notes: string }) => Promise<void>;
  onSaveMemory: (payload: { title: string; content: string }) => Promise<void>;
  onExecuteAction?: (action: AiAssistantProposedAction) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [sessions, setSessions] = useState<AiAssistantSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [scopes, setScopes] = useState<AiAssistantScope[]>(SCOPE_OPTIONS.map((s) => s.id));
  const [model, setModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState<AssistantStreamingDraft | null>(null);
  const [error, setError] = useState('');
  const [mentionRange, setMentionRange] = useState<{ start: number; end: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [executedActionIds, setExecutedActionIds] = useState<Record<string, boolean>>({});
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stickToBottomRef = useRef(true);

  function handleMessagesScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  const mentionOptions = useMemo<MentionOption[]>(() => {
    if (experts.length === 0) return [];
    const list: MentionOption[] = [
      {
        id: '__all_experts__',
        label: '专家团',
        insertText: '@专家团 ',
        subtitle: `联合全部 ${experts.length} 位专家圆桌会诊`,
        isAll: true,
      },
      ...experts.map((e) => ({
        id: e.id,
        label: e.name,
        insertText: `@${e.name} `,
        subtitle: [e.handle, e.domain].filter(Boolean).join(' · '),
        avatarUrl: e.avatarUrl,
      })),
    ];
    if (!mentionRange || !mentionRange.query.trim()) return list;
    const q = mentionRange.query.trim().toLowerCase();
    return list.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.subtitle.toLowerCase().includes(q) ||
        (opt.isAll && ('专家团'.includes(q) || 'all'.includes(q)))
    );
  }, [experts, mentionRange]);

  useEffect(() => {
    if (!open) return;
    api
      .getAssistantSessions()
      .then((res) => {
        setSessions(res.sessions);
        onStatusChange(res.status);
        if (!activeSessionId && res.sessions.length > 0) {
          setActiveSessionId(res.sessions[0].id);
        }
      })
      .catch(() => undefined);
    setTimeout(() => inputRef.current?.focus(), 60);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  useEffect(() => {
    if (scrollRef.current && stickToBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeSession?.messages.length, sending, draft?.content.length, draft?.reasoning.length]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const isAllScopes = scopes.length === ALL_SCOPE_IDS.length;

  function toggleScope(id: AiAssistantScope) {
    setScopes((prev) => {
      // From "all modules" mode, clicking any single pill focuses ONLY on that module in 1 click!
      if (prev.length === ALL_SCOPE_IDS.length) {
        return [id];
      }
      if (prev.includes(id)) {
        const next = prev.filter((x) => x !== id);
        return next.length === 0 ? ALL_SCOPE_IDS : next;
      }
      const next = [...prev, id];
      return next.length === ALL_SCOPE_IDS.length ? ALL_SCOPE_IDS : next;
    });
  }

  function detectMentionAtCursor(val: string, cursorPos: number) {
    if (experts.length === 0) {
      setMentionRange(null);
      return;
    }
    const before = val.slice(0, cursorPos);
    const m = before.match(/(?:^|\s)(@[^\s@]{0,24})$/);
    if (m) {
      const token = m[1];
      const start = cursorPos - token.length;
      setMentionRange({ start, end: cursorPos, query: token.slice(1) });
      setMentionIndex(0);
    } else {
      setMentionRange(null);
    }
  }

  function applyMentionOption(opt: MentionOption) {
    const el = inputRef.current;
    if (mentionRange) {
      const next =
        input.slice(0, mentionRange.start) + opt.insertText + input.slice(mentionRange.end);
      setInput(next);
      setMentionRange(null);
      const nextCaret = mentionRange.start + opt.insertText.length;
      setTimeout(() => {
        el?.focus();
        el?.setSelectionRange(nextCaret, nextCaret);
      }, 20);
    } else {
      // Quick-bar click: prepend if not already mentioned
      const trimmedOpt = opt.insertText.trim();
      const next = input.includes(trimmedOpt)
        ? input
        : input.trim()
          ? `${opt.insertText}${input}`
          : opt.insertText;
      setInput(next);
      setTimeout(() => el?.focus(), 20);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    abortRef.current = null;
  }

  async function handleSend(customPrompt?: string) {
    const text = (customPrompt ?? input).trim();
    if (!text || sending) return;
    setError('');
    setMentionRange(null);
    setSending(true);
    stickToBottomRef.current = true;
    if (!customPrompt) setInput('');

    setDraft({
      userContent: text,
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
      await api.streamChatWithAssistant(
        {
          sessionId: activeSessionId ?? undefined,
          message: text,
          scopes,
          activeModule,
          model,
        },
        {
          onMeta: (meta) => {
            setDraft((prev) =>
              prev
                ? {
                    ...prev,
                    mentionedExperts: meta.mentionedExperts,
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
            setSessions((prev) => [
              done.session,
              ...prev.filter((s) => s.id !== done.session.id),
            ]);
            setActiveSessionId(done.session.id);
            onStatusChange(done.status);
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
        const res = await api.getAssistantSessions().catch(() => null);
        if (res) {
          setSessions(res.sessions);
          onStatusChange(res.status);
        }
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        const res = await api.getAssistantSessions().catch(() => null);
        if (res) {
          setSessions(res.sessions);
          if (res.sessions[0] && !activeSessionId) {
            setActiveSessionId(res.sessions[0].id);
          }
          onStatusChange(res.status);
        }
      } else {
        setError(err instanceof Error ? err.message : '发送失败');
        if (!customPrompt) setInput(text);
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      setDraft(null);
    }
  }

  async function handleDeleteSession(id: string) {
    await api.deleteAssistantSession(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeSessionId === id) {
        setActiveSessionId(next[0]?.id ?? null);
      }
      return next;
    });
    onNotify('已删除对话记录');
  }

  return (
    <AppDrawer.Backdrop
      isOpen={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      isDismissable
      variant="blur"
    >
      <AppDrawer.Content placement="right">
        <AppDrawer.Dialog
          aria-label="止水台全局 AI 助手"
          className="flex h-full w-full max-w-[560px] flex-col rounded-l-3xl border-l border-border/60 bg-overlay p-0 shadow-overlay overflow-hidden"
        >
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-2 border-b border-separator px-5 py-3.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-foreground">止水台 AI 参谋</h2>
                  <AppKbd shortcut="command" keyChar="J" />
                </div>
                <div className="text-[11px] text-muted tabular-nums">
                  {aiStatus?.deepseekConfigured
                    ? `今日 DeepSeek：${aiStatus.callsToday} 次 · ¥${aiStatus.estimatedCostTodayRmb.toFixed(4)}`
                    : '未检测到 DEEPSEEK_API_KEY'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <AppSelect
                ariaLabel="选择模型"
                size="xs"
                value={model}
                onChange={(v) => setModel(v as DeepSeekModelId)}
                className="w-[148px]"
                options={[
                  { value: 'deepseek-chat', label: 'deepseek-chat', description: '响应快、成本低' },
                  { value: 'deepseek-reasoner', label: 'deepseek-reasoner', description: '深度推理思考' },
                ]}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setActiveSessionId(null);
                  setError('');
                }}
                title="新建对话"
                className="px-2"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </Button>
              <AppDrawer.CloseTrigger
                aria-label="关闭 AI 助手"
                className="static top-auto right-auto shrink-0"
              />
            </div>
          </div>

        {/* Session & Scope Strip */}
        <div className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-4 py-2.5 space-y-2">
          {sessions.length > 0 && (
            <div className="flex items-center gap-2">
              <AppSelect
                ariaLabel="切换历史会话"
                size="xs"
                value={activeSessionId ?? '__new__'}
                onChange={(v) => setActiveSessionId(v === '__new__' ? null : v)}
                className="min-w-0 flex-1"
                triggerClassName="w-full bg-[var(--bg-surface)] text-xs"
                options={[
                  { value: '__new__', label: '+ 开启新对话...' },
                  ...sessions.map((s) => ({
                    value: s.id,
                    label: `${s.title}（${s.messages.length / 2} 轮）`,
                  })),
                ]}
              />
              {activeSession && (
                <button
                  type="button"
                  onClick={() => void handleDeleteSession(activeSession.id)}
                  title="删除当前会话"
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-[var(--text-muted)] mr-0.5">检索版块：</span>
            <button
              type="button"
              onClick={() => setScopes(ALL_SCOPE_IDS)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                isAllScopes
                  ? 'bg-[var(--accent)] text-white'
                  : 'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
              title="搜索止水台全部版块"
            >
              全部
            </button>
            {SCOPE_OPTIONS.map((opt) => {
              const checked = !isAllScopes && scopes.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleScope(opt.id)}
                  title={
                    isAllScopes
                      ? `点击仅在「${opt.label}」中查找`
                      : checked
                        ? `取消勾选「${opt.label}」`
                        : `追加勾选「${opt.label}」`
                  }
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent-border)]'
                      : 'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Messages Viewport */}
        <div
          ref={scrollRef}
          onScroll={handleMessagesScroll}
          className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
        >
          {(!activeSession || activeSession.messages.length === 0) && !draft ? (
            <div className="space-y-4 py-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  问我关于止水台里的任何事
                </div>
                <p className="text-xs leading-5 text-[var(--text-secondary)]">
                  我会按需检索你的专家智库（SQLite 混合 RAG）、个人记忆、任务看板、项目雷达、每日日报、中转站余额与比价、社媒矩阵及本地 Skills，实时流式作答且自动脱敏。
                </p>
              </div>
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">试试直接问：</div>
                {STARTER_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleSend(q)}
                    className="block w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-left text-xs text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {(activeSession?.messages ?? []).map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--accent)] px-3.5 py-2.5 text-xs leading-5 text-white whitespace-pre-wrap">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3.5 space-y-3">
                      {((msg.mentionedExperts && msg.mentionedExperts.length > 0) ||
                        msg.retrievalMeta) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {msg.mentionedExperts && msg.mentionedExperts.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                              <Users className="h-3 w-3" />
                              {msg.mentionedExperts.some((e) => e.isAll)
                                ? '专家团圆桌会诊'
                                : `咨询专家：${msg.mentionedExperts.map((e) => e.name).join(' · ')}`}
                            </span>
                          )}
                          {msg.retrievalMeta && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                              <Zap className="h-2.5 w-2.5" />
                              {msg.retrievalMeta.mode === 'hybrid' ? '混合检索' : 'FTS5'} ·{' '}
                              {msg.retrievalMeta.latencyMs}ms
                              {msg.retrievalMeta.agenticSteps && msg.retrievalMeta.agenticSteps.length > 0
                                ? ` · +${msg.retrievalMeta.agenticSteps.length} 补搜`
                                : ''}
                            </span>
                          )}
                        </div>
                      )}
                      {msg.retrievalMeta?.agenticSteps && msg.retrievalMeta.agenticSteps.length > 0 && (
                        <AgenticStepsTrace steps={msg.retrievalMeta.agenticSteps} />
                      )}
                      {msg.reasoning && <DrawerReasoningBlock text={msg.reasoning} />}
                      <div className="text-xs leading-relaxed">
                        <MarkdownView content={msg.content} />
                      </div>

                      {/* Clickable Citations */}
                      {msg.citations && msg.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-default)]/70 pt-2">
                          <span className="text-[10px] text-[var(--text-muted)]">参考来源：</span>
                          {msg.citations.map((c, idx) => (
                            <button
                              key={`${c.module}-${c.articleId || idx}`}
                              type="button"
                              onClick={() => {
                                if (c.module === 'experts' && onOpenExpertArticle) {
                                  onOpenExpertArticle(c.expertId, c.articleId);
                                } else {
                                  onNavigate(c.module);
                                }
                                onClose();
                              }}
                              title={
                                c.articleId
                                  ? `打开「${c.moduleLabel}」中的《${c.title}》`
                                  : `跳转到「${c.moduleLabel}」`
                              }
                              className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                            >
                              <span className="font-medium">{c.moduleLabel}</span>
                              <span className="max-w-[130px] truncate opacity-80">· {c.title}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Actionable Suggestions & Confirmed Write Actions */}
                      {((msg.proposedActions && msg.proposedActions.length > 0) ||
                        (msg.suggestedTasks && msg.suggestedTasks.length > 0) ||
                        msg.suggestedMemory) && (
                        <div className="space-y-2 border-t border-[var(--border-default)]/70 pt-2">
                          {msg.proposedActions && msg.proposedActions.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-medium text-[var(--text-muted)]">
                                建议写入工作台（需点击确认）：
                              </div>
                              <div className="flex flex-col gap-1.5">
                                {msg.proposedActions.map((act) => {
                                  const actionKey = `${msg.id}:${act.id}`;
                                  const done = Boolean(executedActionIds[actionKey]);
                                  const busy = executingActionId === actionKey;
                                  const kindMeta: Record<
                                    AiAssistantProposedAction['kind'],
                                    { tag: string; Icon: typeof CheckSquare }
                                  > = {
                                    create_task: { tag: '新建任务', Icon: CheckSquare },
                                    create_memo: { tag: '新建备忘', Icon: FileText },
                                    create_bookmark: { tag: '收藏网址', Icon: BookmarkPlus },
                                    create_memory: { tag: '沉淀记忆', Icon: BookMarked },
                                  };
                                  const { tag, Icon } = kindMeta[act.kind] || {
                                    tag: '写入工作台',
                                    Icon: CheckSquare,
                                  };
                                  return (
                                    <div
                                      key={act.id}
                                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5"
                                    >
                                      <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                                        <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                                        <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                                          {tag}
                                        </span>
                                        <span className="truncate font-medium text-[var(--text-primary)]">
                                          {act.label}
                                        </span>
                                      </div>
                                      <Button
                                        size="sm"
                                        variant={done ? 'secondary' : 'primary'}
                                        disabled={done || busy}
                                        onClick={async () => {
                                          if (!onExecuteAction || done || busy) return;
                                          setExecutingActionId(actionKey);
                                          try {
                                            await onExecuteAction(act);
                                            setExecutedActionIds((prev) => ({
                                              ...prev,
                                              [actionKey]: true,
                                            }));
                                          } finally {
                                            setExecutingActionId(null);
                                          }
                                        }}
                                      >
                                        {done ? (
                                          <>
                                            <Check className="h-3 w-3 text-emerald-600" />
                                            已写入
                                          </>
                                        ) : busy ? (
                                          '写入中...'
                                        ) : (
                                          '确认写入'
                                        )}
                                      </Button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {((msg.suggestedTasks && msg.suggestedTasks.length > 0) ||
                            msg.suggestedMemory) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {msg.suggestedTasks?.map((t, idx) => (
                                <Button
                                  key={idx}
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    void onAddTask({
                                      title: t.title,
                                      priority: t.priority,
                                      notes: t.detail,
                                    })
                                  }
                                >
                                  <CheckSquare className="h-3 w-3 text-[var(--accent)]" />
                                  转任务：{t.title.slice(0, 14)}
                                </Button>
                              ))}
                              {msg.suggestedMemory && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    void onSaveMemory({
                                      title: msg.suggestedMemory!.title,
                                      content: msg.suggestedMemory!.content,
                                    })
                                  }
                                >
                                  <BookMarked className="h-3 w-3 text-emerald-600" />
                                  存为记忆：{msg.suggestedMemory.title.slice(0, 14)}
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Usage Footer */}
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
                  <div className="flex flex-col gap-2 items-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--accent)] px-3.5 py-2.5 text-xs leading-5 text-white whitespace-pre-wrap">
                      {draft.userContent}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 items-start">
                    <div className="w-full rounded-xl border border-[var(--accent-border)] bg-[var(--bg-canvas)]/85 p-3.5 space-y-3 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {draft.mentionedExperts && draft.mentionedExperts.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                              <Users className="h-3 w-3" />
                              {draft.mentionedExperts.some((e) => e.isAll)
                                ? '专家团圆桌会诊'
                                : `咨询专家：${draft.mentionedExperts.map((e) => e.name).join(' · ')}`}
                            </span>
                          )}
                          {draft.retrievalMeta && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/60 bg-emerald-50/70 px-2 py-0.5 text-[10px] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 tabular-nums">
                              <Zap className="h-2.5 w-2.5" />
                              {draft.retrievalMeta.mode === 'hybrid' ? '混合检索' : 'FTS5'} ·{' '}
                              {draft.retrievalMeta.latencyMs}ms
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

                      {draft.reasoning && <DrawerReasoningBlock text={draft.reasoning} streaming />}

                      {draft.content ? (
                        <div className="text-xs leading-relaxed">
                          <MarkdownView content={draft.content} />
                        </div>
                      ) : (
                        !draft.reasoning && (
                          <div className="text-xs text-[var(--text-muted)] animate-pulse">
                            正在本地检索止水台上下文并连接 DeepSeek...
                          </div>
                        )
                      )}

                      {draft.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-default)]/70 pt-2">
                          <span className="text-[10px] text-[var(--text-muted)]">已命中来源：</span>
                          {draft.citations.map((c, idx) => (
                            <button
                              key={`${c.module}-${c.articleId || idx}`}
                              type="button"
                              onClick={() => {
                                if (c.module === 'experts' && onOpenExpertArticle) {
                                  onOpenExpertArticle(c.expertId, c.articleId);
                                } else {
                                  onNavigate(c.module);
                                }
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                            >
                              <span className="font-medium">{c.moduleLabel}</span>
                              <span className="max-w-[130px] truncate opacity-80">· {c.title}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {error && (
            <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {error}
            </div>
          )}
        </div>

        {/* Input Composer */}
        <div className="relative border-t border-[var(--border-default)] bg-[var(--bg-surface)] p-3 space-y-2">
          {/* Live @ Expert Mention Autocomplete Popover */}
          {mentionRange && mentionOptions.length > 0 && (
            <div className="absolute bottom-full left-3 right-3 mb-1.5 max-h-56 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1.5 shadow-xl z-20">
              <div className="px-2 py-1 text-[10px] font-medium text-[var(--text-muted)]">
                选择要 @ 咨询的专家（↑↓ 选择，Enter 插入）
              </div>
              {mentionOptions.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyMentionOption(opt);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                    idx === mentionIndex
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  {opt.isAll ? (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-white">
                      <Users className="h-3.5 w-3.5" />
                    </span>
                  ) : opt.avatarUrl ? (
                    <img
                      src={opt.avatarUrl}
                      alt={opt.label}
                      className="h-6 w-6 shrink-0 rounded-md object-cover border border-[var(--border-default)]"
                    />
                  ) : (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)] text-[11px] font-bold">
                      {opt.label.slice(0, 1)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold">@{opt.label}</div>
                    <div className="truncate text-[10px] text-[var(--text-muted)]">
                      {opt.subtitle}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Quick @ Expert Shortcut Strip */}
          {experts.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-muted)] shrink-0 mr-0.5">
                <AtSign className="h-3 w-3" />
                呼叫：
              </span>
              <button
                type="button"
                onClick={() =>
                  applyMentionOption({
                    id: '__all_experts__',
                    label: '专家团',
                    insertText: '@专家团 ',
                    subtitle: '',
                    isAll: true,
                  })
                }
                className="whitespace-nowrap shrink-0 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)]/60 px-2 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                @专家团
              </button>
              {experts.map((exp) => (
                <button
                  key={exp.id}
                  type="button"
                  onClick={() =>
                    applyMentionOption({
                      id: exp.id,
                      label: exp.name,
                      insertText: `@${exp.name} `,
                      subtitle: exp.domain,
                      avatarUrl: exp.avatarUrl,
                    })
                  }
                  className="whitespace-nowrap shrink-0 inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer"
                >
                  @{exp.name}
                </button>
              ))}
            </div>
          )}

          {!isAllScopes && (
            <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--accent-soft)]/50 px-2.5 py-1 text-[11px] text-[var(--accent)]">
              <span className="truncate">
                限定检索：{scopes.map((id) => SCOPE_LABEL_MAP.get(id) || id).join(' + ')}
              </span>
              <button
                type="button"
                onClick={() => setScopes(ALL_SCOPE_IDS)}
                className="shrink-0 underline hover:opacity-80 cursor-pointer"
              >
                切回全部
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                detectMentionAtCursor(e.target.value, e.target.selectionStart ?? e.target.value.length);
              }}
              onClick={(e) => {
                const el = e.currentTarget;
                detectMentionAtCursor(el.value, el.selectionStart ?? el.value.length);
              }}
              onKeyDown={(e) => {
                if (mentionRange && mentionOptions.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setMentionIndex((i) => (i + 1) % mentionOptions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length);
                    return;
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    applyMentionOption(mentionOptions[mentionIndex] ?? mentionOptions[0]);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setMentionRange(null);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="输入问题，输入 @ 可呼叫专家团或指定专家（Enter 发送 / Shift+Enter 换行）..."
              className="flex-1 resize-none rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            {sending ? (
              <Button
                variant="secondary"
                onClick={handleStop}
                className="h-9 px-3 border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300"
                title="停止生成并中断上游请求"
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
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted">
            <span>已自动开启密钥脱敏保护，绝不发送任何明文 API Key</span>
            <span className="inline-flex items-center gap-0.5">
              <CornerDownLeft className="h-2.5 w-2.5" /> Enter 发送
            </span>
          </div>
        </div>
        </AppDrawer.Dialog>
      </AppDrawer.Content>
    </AppDrawer.Backdrop>
  );
}
