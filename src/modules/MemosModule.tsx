import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  CheckSquare,
  Copy,
  Hash,
  Pencil,
  Pin,
  PinOff,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { MemoColor, MemoItem } from '../../shared/types';
import { MarkdownView } from '../components/MarkdownView';
import {
  AppCheckbox,
  AppFilterPills,
  AppSearchField,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';

const QUICK_TAGS = ['灵感', '待办', '临时', '资料', '工作', '复盘'];

const COLOR_OPTIONS: Array<{
  id: MemoColor;
  label: string;
  dotClass: string;
  cardClass: string;
}> = [
  {
    id: 'default',
    label: '默认白',
    dotClass: 'bg-slate-300 dark:bg-slate-600',
    cardClass: '',
  },
  {
    id: 'amber',
    label: '暖黄',
    dotClass: 'bg-amber-400',
    cardClass:
      'bg-amber-50/75 dark:bg-amber-500/10 border-amber-200/90 dark:border-amber-500/25',
  },
  {
    id: 'sky',
    label: '天蓝',
    dotClass: 'bg-sky-400',
    cardClass: 'bg-sky-50/75 dark:bg-sky-500/10 border-sky-200/90 dark:border-sky-500/25',
  },
  {
    id: 'emerald',
    label: '青绿',
    dotClass: 'bg-emerald-400',
    cardClass:
      'bg-emerald-50/75 dark:bg-emerald-500/10 border-emerald-200/90 dark:border-emerald-500/25',
  },
  {
    id: 'rose',
    label: '柔粉',
    dotClass: 'bg-rose-400',
    cardClass: 'bg-rose-50/75 dark:bg-rose-500/10 border-rose-200/90 dark:border-rose-500/25',
  },
  {
    id: 'violet',
    label: '淡紫',
    dotClass: 'bg-violet-400',
    cardClass:
      'bg-violet-50/75 dark:bg-violet-500/10 border-violet-200/90 dark:border-violet-500/25',
  },
];

const COLOR_MAP = new Map(COLOR_OPTIONS.map((c) => [c.id, c]));

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，\s#]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8)
    )
  );
}

function formatMemoTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
}

export function MemosModule({
  memos,
  onCreate,
  onUpdate,
  onDelete,
  onConvertToTask,
}: {
  memos: MemoItem[];
  onCreate: (item: Omit<MemoItem, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<MemoItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onConvertToTask: (memo: MemoItem) => Promise<void>;
}) {
  // Quick capture bar state
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [colorDraft, setColorDraft] = useState<MemoColor>('default');
  const [pinnedDraft, setPinnedDraft] = useState(false);
  const [creating, setCreating] = useState(false);

  // Filter & view state
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('all'); // 'all' | '__pinned__' | tag
  const [showArchived, setShowArchived] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Edit modal state
  const [editing, setEditing] = useState<MemoItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editColor, setEditColor] = useState<MemoColor>('default');
  const [editPinned, setEditPinned] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const activeMemos = useMemo(() => memos.filter((m) => !m.archived), [memos]);
  const archivedCount = memos.length - activeMemos.length;
  const scopedMemos = showArchived ? memos.filter((m) => m.archived) : activeMemos;

  const pinnedCount = useMemo(
    () => scopedMemos.filter((m) => m.pinned).length,
    [scopedMemos]
  );

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of scopedMemos) {
      for (const t of m.tags) {
        map.set(t, (map.get(t) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [scopedMemos]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedMemos
      .filter((m) => {
        if (tagFilter === '__pinned__' && !m.pinned) return false;
        if (tagFilter !== 'all' && tagFilter !== '__pinned__' && !m.tags.includes(tagFilter)) {
          return false;
        }
        if (!q) return true;
        return (
          m.title.toLowerCase().includes(q) ||
          m.content.toLowerCase().includes(q) ||
          m.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });
  }, [scopedMemos, query, tagFilter]);

  async function handleQuickCreate() {
    const title = titleDraft.trim();
    const content = contentDraft.trim();
    if (!title && !content) return;
    setCreating(true);
    try {
      await onCreate({
        title,
        content: content || title,
        tags: parseTagsInput(tagsDraft),
        color: colorDraft,
        pinned: pinnedDraft,
        archived: false,
      });
      setTitleDraft('');
      setContentDraft('');
      setTagsDraft('');
      setColorDraft('default');
      setPinnedDraft(false);
    } finally {
      setCreating(false);
    }
  }

  function appendQuickTag(tag: string, target: 'create' | 'edit') {
    const current = parseTagsInput(target === 'create' ? tagsDraft : editTags);
    const next = current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag];
    const joined = next.join(', ');
    if (target === 'create') setTagsDraft(joined);
    else setEditTags(joined);
  }

  function openEditModal(memo: MemoItem) {
    setEditing(memo);
    setEditTitle(memo.title);
    setEditContent(memo.content);
    setEditTags(memo.tags.join(', '));
    setEditColor(memo.color || 'default');
    setEditPinned(memo.pinned);
  }

  async function handleSaveEdit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!editing) return;
    const title = editTitle.trim();
    const content = editContent.trim();
    if (!title && !content) return;
    setSavingEdit(true);
    try {
      await onUpdate(editing.id, {
        title,
        content: content || title,
        tags: parseTagsInput(editTags),
        color: editColor,
        pinned: editPinned,
      });
      setEditing(null);
    } finally {
      setSavingEdit(false);
    }
  }

  function handleCopy(memo: MemoItem) {
    const text = memo.title ? `${memo.title}\n\n${memo.content}` : memo.content;
    void navigator.clipboard.writeText(text);
    setCopiedId(memo.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === memo.id ? null : prev)), 1500);
  }

  function handleDeleteMemo(memo: MemoItem) {
    const label = memo.title || memo.content.slice(0, 24);
    if (!window.confirm(`确认删除备忘「${label}」？`)) return;
    void onDelete(memo.id);
  }

  const draftTags = parseTagsInput(tagsDraft);

  return (
    <div className="space-y-4">
      <SectionHeader
        title="随手备忘录"
        description="随时记录临时想法、片段、链接与会议要点；支持 #标签分类、置顶、归档、一键复制与一键转入任务看板。"
        action={
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="tabular-nums">共 {activeMemos.length} 条活跃备忘</span>
            {archivedCount > 0 && (
              <Button
                variant={showArchived ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => {
                  setShowArchived((v) => !v);
                  setTagFilter('all');
                }}
              >
                <Archive className="h-3.5 w-3.5" />
                {showArchived ? '返回活跃备忘' : `已归档 (${archivedCount})`}
              </Button>
            )}
          </div>
        }
      />

      {/* Quick Capture Card */}
      {!showArchived && (
        <Card
          className={`p-4 space-y-2.5 transition-colors ${
            COLOR_MAP.get(colorDraft)?.cardClass || ''
          }`}
        >
          <div className="flex items-center gap-2">
            <StickyNote className="h-4 w-4 text-amber-500 shrink-0" />
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="标题（选填，不填则直接记录正文）"
              className="w-full bg-transparent text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>

          <textarea
            rows={3}
            value={contentDraft}
            onChange={(e) => setContentDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleQuickCreate();
              }
            }}
            placeholder="随时记下灵感、备忘、链接、命令片段或待办想法...（⌘ + Enter 立即保存）"
            className="w-full resize-y rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/80 px-3 py-2 text-xs leading-5 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-border)]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/80 px-2 py-1">
                <Hash className="h-3 w-3 text-[var(--text-muted)]" />
                <input
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  placeholder="标签（逗号分隔）"
                  className="w-28 sm:w-36 bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {QUICK_TAGS.map((tag) => {
                  const active = draftTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => appendQuickTag(tag, 'create')}
                      className={`rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1" role="radiogroup" aria-label="选择便签底色">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColorDraft(c.id)}
                    title={c.label}
                    aria-label={c.label}
                    className={`h-4 w-4 rounded-full ${c.dotClass} transition-transform cursor-pointer ${
                      colorDraft === c.id
                        ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)] scale-110'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => setPinnedDraft((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs cursor-pointer transition-colors ${
                  pinnedDraft
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="保存时置顶"
              >
                <Pin className="h-3 w-3" />
                置顶
              </button>

              <Button
                variant="primary"
                size="sm"
                disabled={creating || (!titleDraft.trim() && !contentDraft.trim())}
                onClick={() => void handleQuickCreate()}
              >
                <Plus className="h-3.5 w-3.5" />
                {creating ? '保存中...' : '存为备忘'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Search + Tag Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <AppSearchField
          ariaLabel="搜索备忘标题、内容或标签"
          value={query}
          onChange={setQuery}
          placeholder="搜索标题、内容或 #标签..."
          className="flex-1 min-w-[200px] max-w-xs"
        />

        <AppFilterPills
          ariaLabel="按置顶或标签筛选备忘"
          value={tagFilter}
          onChange={(v) => setTagFilter(v !== 'all' && v === tagFilter ? 'all' : v)}
          items={[
            {
              id: 'all',
              label: showArchived ? '全部已归档' : '全部',
              count: scopedMemos.length,
            },
            ...(pinnedCount > 0
              ? [
                  {
                    id: '__pinned__',
                    label: (
                      <span className="inline-flex items-center gap-1">
                        <Pin className="h-3 w-3" />
                        已置顶
                      </span>
                    ),
                    count: pinnedCount,
                  },
                ]
              : []),
            ...tagCounts.map(([tag, count]) => ({
              id: tag,
              label: `#${tag}`,
              count,
            })),
          ]}
        />
      </div>

      {/* Memos Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<StickyNote className="h-5 w-5" />}
          title={
            showArchived
              ? '暂无已归档备忘'
              : memos.length === 0
                ? '还没有随手备忘'
                : '当前筛选下没有匹配的备忘'
          }
          description={
            showArchived
              ? '归档后的旧备忘会收纳在这里，不打扰日常记录。'
              : '直接在上方输入框敲下想法，按 ⌘ + Enter 就能立刻存下来。'
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((memo) => {
            const colorStyle = COLOR_MAP.get(memo.color || 'default')?.cardClass || '';
            const copied = copiedId === memo.id;

            return (
              <Card
                key={memo.id}
                className={`group flex flex-col justify-between gap-3 p-4 transition-all hover:border-[var(--border-strong)] ${colorStyle} ${
                  memo.pinned ? 'ring-1 ring-[var(--accent-border)]' : ''
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openEditModal(memo)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') openEditModal(memo);
                  }}
                  className="space-y-2 text-left cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {memo.title ? (
                        <h3 className="text-sm font-semibold text-[var(--text-primary)] break-words">
                          {memo.title}
                        </h3>
                      ) : null}
                    </div>
                    {memo.pinned && (
                      <Badge tone="accent">
                        <Pin className="h-2.5 w-2.5" />
                        置顶
                      </Badge>
                    )}
                  </div>

                  <div className="max-h-56 overflow-hidden text-xs leading-5 text-[var(--text-secondary)] break-words [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-1 [&_h1]:mt-1 [&_h2]:mt-1.5 [&_h3]:mt-1">
                    <MarkdownView content={memo.content} proseSize="sm" />
                  </div>

                  {memo.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {memo.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-[var(--bg-surface)]/80 border border-[var(--border-default)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Footer bar */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]/70">
                  <span
                    className="text-[11px] tabular-nums text-[var(--text-muted)]"
                    title={`创建于 ${memo.createdAt.slice(0, 16).replace('T', ' ')}`}
                  >
                    {formatMemoTime(memo.updatedAt)}
                  </span>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => void onUpdate(memo.id, { pinned: !memo.pinned })}
                      title={memo.pinned ? '取消置顶' : '置顶备忘'}
                      className={`rounded p-1 hover:bg-[var(--bg-subtle)] cursor-pointer ${
                        memo.pinned ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {memo.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(memo)}
                      title="复制全文"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onConvertToTask(memo)}
                      title="一键转入任务看板"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(memo)}
                      title="编辑备忘"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onUpdate(memo.id, { archived: !memo.archived })}
                      title={memo.archived ? '还原到活跃列表' : '归档收纳'}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {memo.archived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMemo(memo)}
                      title="删除备忘"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Focused Edit Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="编辑备忘"
        widthClass="max-w-xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="memo-edit-title">
              标题（选填）
            </label>
            <input
              id="memo-edit-title"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className={INPUT_CLASS}
              placeholder="留空则直接展示正文"
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="memo-edit-content">
              备忘内容（⌘ + Enter 保存）
            </label>
            <textarea
              id="memo-edit-content"
              rows={8}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveEdit();
                }
              }}
              className={`${INPUT_CLASS} leading-5`}
            />
          </div>

          <div className="space-y-1.5">
            <label className={LABEL_CLASS} htmlFor="memo-edit-tags">
              标签（逗号或空格分隔）
            </label>
            <input
              id="memo-edit-tags"
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
              className={INPUT_CLASS}
              placeholder="灵感, 资料, 待办"
            />
            <div className="flex flex-wrap gap-1 pt-0.5">
              {QUICK_TAGS.map((tag) => {
                const active = parseTagsInput(editTags).includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => appendQuickTag(tag, 'edit')}
                    className={`rounded px-1.5 py-0.5 text-[11px] cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-muted)]">底色：</span>
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setEditColor(c.id)}
                  title={c.label}
                  className={`h-4 w-4 rounded-full ${c.dotClass} cursor-pointer ${
                    editColor === c.id
                      ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)] scale-110'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            <AppCheckbox
              checked={editPinned}
              onChange={setEditPinned}
              label="置顶该备忘"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingEdit}>
              {savingEdit ? '保存中...' : '保存修改'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
