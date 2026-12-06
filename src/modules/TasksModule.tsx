import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Kanban,
  Pencil,
  Plus,
  Quote,
  RotateCcw,
  Square,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import type { ProjectProgress, TaskItem, TaskPriority, TaskStatus } from '../../shared/types';
import {
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppTabs,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';
import { getVisibleSelectableTasks, pruneSelectedSet } from '../lib/format';
import {
  ALL_TASK_STATUS_ORDER,
  DEFAULT_TASK_TYPES,
  TASK_PRIORITY_META,
  TASK_PRIORITY_ORDER,
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
  getTaskTypePillClass,
} from '../lib/taskMeta';

const EMPTY_FORM: Omit<TaskItem, 'id' | 'createdAt' | 'updatedAt'> = {
  title: '',
  status: 'todo',
  priority: 'p0',
  dueDate: '',
  completedAt: '',
  tag: '内容',
  projectId: '',
  notes: '',
};

export function TasksModule({
  tasks,
  projects,
  motto,
  savedTaskTypes,
  onUpdateTaskTypes,
  onUpdateMotto,
  onCreate,
  onUpdate,
  onDelete,
  onBatchUpdate,
  onBatchDelete,
}: {
  tasks: TaskItem[];
  projects: ProjectProgress[];
  motto: string;
  savedTaskTypes?: string[];
  onUpdateTaskTypes: (next: string[]) => Promise<void>;
  onUpdateMotto: (nextMotto: string) => Promise<void>;
  onCreate: (item: Omit<TaskItem, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<TaskItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onBatchUpdate: (
    ids: string[],
    patch: Partial<Pick<TaskItem, 'status' | 'priority' | 'tag' | 'projectId' | 'dueDate'>>
  ) => Promise<void>;
  onBatchDelete: (ids: string[]) => Promise<void>;
}) {
  const [view, setView] = useState<'board' | 'table'>('board');
  const [typeFilter, setTypeFilter] = useState<string>('全部');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [backlogExpanded, setBacklogExpanded] = useState(false);

  // Batch operation state
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchBusy, setBatchBusy] = useState(false);

  const projectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);

  // Collapsible quadrant groups in table view
  const [collapsed, setCollapsed] = useState<Record<TaskPriority, boolean>>({
    p0: false,
    p1: false,
    p2: false,
    p3: false,
  });

  // Inline quick add states
  const [quickBoardStatus, setQuickBoardStatus] = useState<TaskStatus | null>(null);
  const [quickBoardTitle, setQuickBoardTitle] = useState('');
  const [quickGroupPriority, setQuickGroupPriority] = useState<TaskPriority | null>(null);
  const [quickGroupTitle, setQuickGroupTitle] = useState('');

  // Drag & drop state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);

  // Inline motto editing
  const [editingMotto, setEditingMotto] = useState(false);
  const [mottoDraft, setMottoDraft] = useState(motto);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Task type manager modal state
  const [typeManagerOpen, setTypeManagerOpen] = useState(false);
  const [newTypeDraft, setNewTypeDraft] = useState('');
  const [editingTypeName, setEditingTypeName] = useState<string | null>(null);
  const [renameTypeDraft, setRenameTypeDraft] = useState('');
  const [typeBusy, setTypeBusy] = useState(false);

  const editableTaskTypes = useMemo(() => {
    if (savedTaskTypes) return savedTaskTypes;
    const set = new Set<string>(DEFAULT_TASK_TYPES);
    for (const t of tasks) {
      if (t.tag?.trim()) set.add(t.tag.trim());
    }
    return Array.from(set);
  }, [savedTaskTypes, tasks]);

  const taskTypes = useMemo(() => ['全部', ...editableTaskTypes], [editableTaskTypes]);

  async function removeTaskTypeTag(tp: string) {
    const next = editableTaskTypes.filter((x) => x !== tp);
    await onUpdateTaskTypes(next);
    if (typeFilter === tp) setTypeFilter('全部');
    if (form.tag.trim() === tp) {
      setForm((prev) => ({ ...prev, tag: next[0] || '' }));
    }
  }

  async function handleAddTypeInManager() {
    const clean = newTypeDraft.trim();
    if (!clean) return;
    setTypeBusy(true);
    try {
      if (!editableTaskTypes.includes(clean)) {
        await onUpdateTaskTypes([...editableTaskTypes, clean]);
      }
      setNewTypeDraft('');
    } finally {
      setTypeBusy(false);
    }
  }

  async function handleConfirmRenameType(oldName: string) {
    const clean = renameTypeDraft.trim();
    if (!clean || clean === oldName) {
      setEditingTypeName(null);
      return;
    }
    setTypeBusy(true);
    try {
      const next = editableTaskTypes.map((x) => (x === oldName ? clean : x));
      await onUpdateTaskTypes(Array.from(new Set(next)));
      const matchingIds = tasks.filter((t) => t.tag.trim() === oldName).map((t) => t.id);
      if (matchingIds.length > 0) {
        await onBatchUpdate(matchingIds, { tag: clean });
      }
      if (typeFilter === oldName) setTypeFilter(clean);
      setEditingTypeName(null);
    } finally {
      setTypeBusy(false);
    }
  }

  async function addTaskTypeTag(raw: string) {
    const clean = raw.trim();
    if (!clean) return;
    setForm((prev) => ({ ...prev, tag: clean }));
    if (!editableTaskTypes.includes(clean)) {
      await onUpdateTaskTypes([...editableTaskTypes, clean]);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (typeFilter !== '全部' && t.tag !== typeFilter) return false;
      if (projectFilter === '__none__' && t.projectId) return false;
      if (projectFilter !== 'all' && projectFilter !== '__none__' && t.projectId !== projectFilter) {
        return false;
      }
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.tag.toLowerCase().includes(q) &&
        !t.notes.toLowerCase().includes(q) &&
        !(projectNameMap.get(t.projectId) || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, statusFilter, typeFilter, projectFilter, query, projectNameMap]);

  function openCreate(defaults?: Partial<typeof EMPTY_FORM>) {
    setEditing(null);
    setForm({ ...EMPTY_FORM, ...defaults });
    setModalOpen(true);
  }

  function openEdit(task: TaskItem) {
    setEditing(task);
    setForm({
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      completedAt: task.completedAt || '',
      tag: task.tag,
      projectId: task.projectId,
      notes: task.notes,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const cleanTag = form.tag.trim();
      if (cleanTag && !editableTaskTypes.includes(cleanTag)) {
        await onUpdateTaskTypes([...editableTaskTypes, cleanTag]);
      }
      if (editing) {
        await onUpdate(editing.id, { ...form, tag: cleanTag || '内容' });
      } else {
        await onCreate({ ...form, tag: cleanTag || '内容' });
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function submitQuickBoard(status: TaskStatus) {
    const title = quickBoardTitle.trim();
    if (!title) {
      setQuickBoardStatus(null);
      return;
    }
    await onCreate({
      ...EMPTY_FORM,
      title,
      status,
      priority: 'p0',
      tag: typeFilter === '全部' ? '内容' : typeFilter,
    });
    setQuickBoardTitle('');
    setQuickBoardStatus(null);
  }

  async function submitQuickGroup(priority: TaskPriority) {
    const title = quickGroupTitle.trim();
    if (!title) {
      setQuickGroupPriority(null);
      return;
    }
    await onCreate({
      ...EMPTY_FORM,
      title,
      status: 'todo',
      priority,
      tag: typeFilter === '全部' ? '内容' : typeFilter,
    });
    setQuickGroupTitle('');
    setQuickGroupPriority(null);
  }

  async function handleDropOnColumn(targetStatus: TaskStatus) {
    setDragOverStatus(null);
    if (!draggingId) return;
    const task = tasks.find((t) => t.id === draggingId);
    setDraggingId(null);
    if (!task || task.status === targetStatus) return;
    await onUpdate(task.id, { status: targetStatus });
  }

  // Batch helpers — only currently visible tasks in active view/filter/expanded groups can be acted on
  const showBacklogBody =
    backlogExpanded ||
    statusFilter === 'backlog' ||
    quickBoardStatus === 'backlog' ||
    (query.trim().length > 0 && filtered.some((t) => t.status === 'backlog'));

  const selectableTasks = useMemo(
    () =>
      getVisibleSelectableTasks({
        filtered,
        view,
        statusFilter,
        showBacklogBody,
        collapsed,
      }),
    [filtered, view, statusFilter, showBacklogBody, collapsed]
  );

  const selectableTaskIdSet = useMemo(
    () => new Set(selectableTasks.map((t) => t.id)),
    [selectableTasks]
  );

  // Strict invariant: whenever filter/view/collapse hides a previously selected task,
  // permanently prune it from selectedIds so switching back never resurrects ghost selections.
  useEffect(() => {
    setSelectedIds((prev) => pruneSelectedSet(prev, selectableTaskIdSet));
  }, [selectableTaskIdSet]);

  const activeSelectedIds = useMemo(
    () => Array.from(selectedIds).filter((id) => selectableTaskIdSet.has(id)),
    [selectedIds, selectableTaskIdSet]
  );

  function toggleSelectTask(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectGroup(ids: string[]) {
    if (ids.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allChecked = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allChecked) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function exitBatchMode() {
    setBatchMode(false);
    setSelectedIds(new Set());
  }

  async function applyBatchPatch(
    patch: Partial<Pick<TaskItem, 'status' | 'priority' | 'tag' | 'projectId' | 'dueDate'>>
  ) {
    if (activeSelectedIds.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      await onBatchUpdate(activeSelectedIds, patch);
      setSelectedIds(new Set());
    } catch {
      // Error toast is already displayed by parent; keep selection so user can retry.
    } finally {
      setBatchBusy(false);
    }
  }

  async function applyBatchDelete() {
    if (activeSelectedIds.length === 0 || batchBusy) return;
    if (!window.confirm(`确定永久删除已选的 ${activeSelectedIds.length} 条任务吗？此操作不可撤销。`)) {
      return;
    }
    setBatchBusy(true);
    try {
      await onBatchDelete(activeSelectedIds);
      setSelectedIds(new Set());
    } catch {
      // Error toast is already displayed by parent; keep selection so user can retry.
    } finally {
      setBatchBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="任务看板"
        description="支持拖拽流转的三列任务看板与四象限分组列表；暂时搁置或等待安排的任务可一键收纳至下方「待排期」区，不打扰近期推进。"
        action={
          <>
            <AppTabs
              ariaLabel="切换任务视图"
              value={view}
              onChange={(v) => setView(v as 'board' | 'table')}
              items={[
                {
                  id: 'board',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Kanban className="h-3.5 w-3.5 shrink-0" />
                      任务看板
                    </span>
                  ),
                },
                {
                  id: 'table',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Table2 className="h-3.5 w-3.5 shrink-0" />
                      任务列表
                    </span>
                  ),
                },
              ]}
            />
            <Button
              variant={batchMode ? 'primary' : 'secondary'}
              onClick={() => {
                if (batchMode) {
                  exitBatchMode();
                } else {
                  setDraggingId(null);
                  setDragOverStatus(null);
                  setBatchMode(true);
                }
              }}
            >
              <CheckSquare className="h-3.5 w-3.5 shrink-0" />
              {batchMode ? `退出批量 (${activeSelectedIds.length})` : '批量操作'}
            </Button>
            <Button variant="primary" onClick={() => openCreate()}>
              <Plus className="h-4 w-4 shrink-0" />
              新建任务
            </Button>
          </>
        }
      />

      {/* Epigraph / Motto Quote Callout */}
      <div className="flex items-center justify-between gap-3 rounded-lg border-l-2 border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5">
        {editingMotto ? (
          <form
            className="flex flex-1 items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await onUpdateMotto(mottoDraft);
              setEditingMotto(false);
            }}
          >
            <input
              autoFocus
              value={mottoDraft}
              onChange={(e) => setMottoDraft(e.target.value)}
              className={INPUT_CLASS}
              placeholder="写一句提醒自己的箴言..."
            />
            <Button type="submit" variant="primary" size="sm">
              保存
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setMottoDraft(motto);
                setEditingMotto(false);
              }}
            >
              取消
            </Button>
          </form>
        ) : (
          <>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Quote className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>{motto || '天下难事，必作于易；天下大事，必作于细。—— 老子'}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setMottoDraft(motto);
                setEditingMotto(true);
              }}
              className="shrink-0 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              编辑箴言
            </button>
          </>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <AppSearchField
          ariaLabel="筛选任务"
          value={query}
          onChange={setQuery}
          placeholder="筛选任务名、任务类型或备注..."
          className="w-full sm:w-auto sm:min-w-[210px] sm:max-w-xs"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <AppFilterPills
            ariaLabel="按任务类型筛选"
            value={typeFilter}
            onChange={setTypeFilter}
            items={taskTypes.map((tp) => ({ id: tp, label: tp }))}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingTypeName(null);
              setNewTypeDraft('');
              setTypeManagerOpen(true);
            }}
          >
            <Pencil className="h-3 w-3" />
            管理分类
          </Button>
        </div>
        <AppSelect
          ariaLabel="按状态筛选"
          size="sm"
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as 'all' | TaskStatus)}
          className="shrink-0 min-w-[132px]"
          triggerClassName="bg-[var(--bg-surface)]"
          options={[
            { value: 'all', label: `全部状态 (${tasks.length})` },
            ...ALL_TASK_STATUS_ORDER.map((st) => ({
              value: st,
              label: `${TASK_STATUS_META[st].label} (${tasks.filter((t) => t.status === st).length})`,
            })),
          ]}
        />
        {projects.length > 0 && (
          <AppSelect
            ariaLabel="按项目筛选"
            size="sm"
            value={projectFilter}
            onChange={setProjectFilter}
            className="shrink-0 min-w-[136px] max-w-[190px]"
            triggerClassName="bg-[var(--bg-surface)]"
            options={[
              { value: 'all', label: '全部项目' },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
              { value: '__none__', label: '未关联项目' },
            ]}
          />
        )}
      </div>

      {/* Batch Operations Action Bar */}
      {batchMode && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-[var(--accent-border)] bg-[var(--bg-surface)]/95 px-3.5 py-2.5 shadow-sm backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)] tabular-nums">
              <CheckSquare className="h-4 w-4" />
              已选 {activeSelectedIds.length} 条
            </span>
            <button
              type="button"
              onClick={() => toggleSelectGroup(selectableTasks.map((t) => t.id))}
              className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {selectableTasks.length > 0 && selectableTasks.every((t) => selectedIds.has(t.id))
                ? '取消全选'
                : `全选当前可见 (${selectableTasks.length})`}
            </button>
            {activeSelectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                清空
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              ariaLabel="批量修改状态"
              placeholder="批量改状态..."
              size="sm"
              value=""
              disabled={activeSelectedIds.length === 0 || batchBusy}
              onChange={(v) => {
                if (v) void applyBatchPatch({ status: v as TaskStatus });
              }}
              className="min-w-[126px]"
              options={ALL_TASK_STATUS_ORDER.map((st) => ({
                value: st,
                label: `设为「${TASK_STATUS_META[st].label}」`,
              }))}
            />

            <AppSelect
              ariaLabel="批量修改优先级"
              placeholder="批量改优先级..."
              size="sm"
              value=""
              disabled={activeSelectedIds.length === 0 || batchBusy}
              onChange={(v) => {
                if (v) void applyBatchPatch({ priority: v as TaskPriority });
              }}
              className="min-w-[132px]"
              options={TASK_PRIORITY_ORDER.map((p) => ({
                value: p,
                label: TASK_PRIORITY_META[p].label,
              }))}
            />

            <AppSelect
              ariaLabel="批量修改任务类型"
              placeholder="批量改类型..."
              size="sm"
              value=""
              disabled={activeSelectedIds.length === 0 || batchBusy}
              onChange={(v) => {
                if (v) void applyBatchPatch({ tag: v });
              }}
              className="min-w-[126px]"
              options={editableTaskTypes.map((tp) => ({
                value: tp,
                label: `设为「${tp}」`,
              }))}
            />

            {projects.length > 0 && (
              <AppSelect
                ariaLabel="批量关联项目"
                placeholder="批量关联项目..."
                size="sm"
                value=""
                disabled={activeSelectedIds.length === 0 || batchBusy}
                onChange={(v) => {
                  if (v === '__clear__') {
                    void applyBatchPatch({ projectId: '' });
                  } else if (v) {
                    void applyBatchPatch({ projectId: v });
                  }
                }}
                className="min-w-[136px] max-w-[180px]"
                options={[
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                  { value: '__clear__', label: '取消关联项目' },
                ]}
              />
            )}

            <Button
              variant="secondary"
              size="sm"
              disabled={activeSelectedIds.length === 0 || batchBusy}
              onClick={() => void applyBatchPatch({ status: 'backlog' })}
              title="将已选任务一键收纳至待排期"
            >
              <Archive className="h-3.5 w-3.5" />
              收纳
            </Button>

            <Button
              variant="danger"
              size="sm"
              disabled={activeSelectedIds.length === 0 || batchBusy}
              onClick={() => void applyBatchDelete()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
            </Button>
          </div>
        </div>
      )}

      {/* VIEW 1: 3-Column Active Kanban Board + Collapsible Backlog / Parking Tray */}
      {view === 'board' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {TASK_STATUS_ORDER.map((colStatus) => {
            const meta = TASK_STATUS_META[colStatus];
            const colItems = filtered.filter((t) => t.status === colStatus);
            const isOver = dragOverStatus === colStatus;

            return (
              <div
                key={colStatus}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStatus !== colStatus) setDragOverStatus(colStatus);
                }}
                onDragLeave={() => {
                  if (dragOverStatus === colStatus) setDragOverStatus(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleDropOnColumn(colStatus);
                }}
                className={`flex flex-col rounded-[10px] border p-3 transition-colors xl:min-h-[340px] ${
                  meta.columnBgClass
                } ${
                  isOver
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                    : meta.columnBorderClass
                }`}
              >
                {/* Column Header */}
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.pillClass}`}
                    >
                      {meta.label}
                    </span>
                    <span className="tabular-nums text-xs font-medium text-[var(--text-muted)]">
                      {colItems.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {batchMode && colItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleSelectGroup(colItems.map((t) => t.id))}
                        className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        {colItems.every((t) => selectedIds.has(t.id)) ? '取消本列' : '全选本列'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBoardStatus(colStatus);
                        setQuickBoardTitle('');
                      }}
                      aria-label={`在${meta.label}列新建任务`}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Cards */}
                <div className="flex-1 space-y-2.5">
                  {colItems.map((task) => {
                    const pMeta = TASK_PRIORITY_META[task.priority];
                    const isSelected = batchMode && selectedIds.has(task.id);
                    return (
                      <div
                        key={task.id}
                        draggable={!batchMode}
                        onDragStart={() => !batchMode && setDraggingId(task.id)}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverStatus(null);
                        }}
                        onClick={() => {
                          if (batchMode) toggleSelectTask(task.id);
                        }}
                        className={`group rounded-[8px] border bg-[var(--bg-surface)] p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all ${
                          batchMode ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                        } ${
                          isSelected
                            ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/25'
                            : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
                        } ${draggingId === task.id ? 'opacity-50' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            {batchMode && (
                              <span className="mt-0.5 shrink-0 text-[var(--accent)]">
                                {isSelected ? (
                                  <CheckSquare className="h-4 w-4" />
                                ) : (
                                  <Square className="h-4 w-4 text-[var(--text-muted)]" />
                                )}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                if (batchMode) {
                                  e.stopPropagation();
                                  toggleSelectTask(task.id);
                                } else {
                                  openEdit(task);
                                }
                              }}
                              className="text-left text-[13px] font-medium leading-5 text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer flex-1"
                            >
                              {task.title}
                            </button>
                          </div>
                          {!batchMode && (
                            <div className="flex items-center gap-0.5 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                              {task.status !== 'done' && (
                                <button
                                  type="button"
                                  onClick={() => void onUpdate(task.id, { status: 'backlog' })}
                                  title="收纳到待排期（搁置 / 等待后续安排）"
                                  aria-label="收纳到待排期"
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <Archive className="h-3 w-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(task)}
                                aria-label="编辑任务"
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <GripVertical className="hidden sm:block h-3.5 w-3.5 text-[var(--text-muted)]" />
                            </div>
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              if (batchMode) return;
                              e.stopPropagation();
                              const next: TaskStatus =
                                task.status === 'todo'
                                  ? 'in_progress'
                                  : task.status === 'in_progress'
                                    ? 'done'
                                    : 'todo';
                              void onUpdate(task.id, { status: next });
                            }}
                            title={batchMode ? undefined : '点击快速流转状态：未开始 → 进行中 → 完成'}
                            className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium cursor-pointer hover:opacity-85 ${meta.pillClass}`}
                          >
                            {meta.label}
                          </button>
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${getTaskTypePillClass(
                              task.tag
                            )}`}
                          >
                            {task.tag}
                          </span>
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${pMeta.pillClass}`}
                          >
                            {pMeta.shortLabel}
                          </span>
                          {task.projectId && projectNameMap.get(task.projectId) && (
                            <span className="inline-flex max-w-[140px] items-center truncate rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                              {projectNameMap.get(task.projectId)}
                            </span>
                          )}
                        </div>

                        {(task.dueDate || task.completedAt) && (
                          <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-[var(--text-muted)]">
                            {task.dueDate && <span>预计 {task.dueDate}</span>}
                            {task.completedAt && <span>完成 {task.completedAt}</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Quick Add Card Input */}
                  {quickBoardStatus === colStatus ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitQuickBoard(colStatus);
                      }}
                      className="rounded-[8px] border border-[var(--accent-border)] bg-[var(--bg-surface)] p-2.5 space-y-2"
                    >
                      <input
                        autoFocus
                        value={quickBoardTitle}
                        onChange={(e) => setQuickBoardTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setQuickBoardStatus(null);
                        }}
                        placeholder="输入任务名，回车立即创建..."
                        className={INPUT_CLASS}
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setQuickBoardStatus(null)}>
                          取消
                        </Button>
                        <Button type="submit" variant="primary" size="sm">
                          添加
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBoardStatus(colStatus);
                        setQuickBoardTitle('');
                      }}
                      className="flex w-full items-center justify-center gap-1 rounded-[8px] py-2 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-surface)]/80 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加任务
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          </div>

          {/* Dedicated Collapsible Backlog / Shelved Parking Tray */}
          {(() => {
            const backlogItems = filtered.filter((t) => t.status === 'backlog');
            const isOverBacklog = dragOverStatus === 'backlog';
            const showBody = showBacklogBody;
            return (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStatus !== 'backlog') setDragOverStatus('backlog');
                }}
                onDragLeave={() => {
                  if (dragOverStatus === 'backlog') setDragOverStatus(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleDropOnColumn('backlog');
                }}
                className={`rounded-[12px] border p-3.5 transition-all ${TASK_STATUS_META.backlog.columnBgClass} ${
                  isOverBacklog
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                    : TASK_STATUS_META.backlog.columnBorderClass
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setBacklogExpanded((v) => !v)}
                    className="flex items-center gap-2 text-left cursor-pointer"
                  >
                    {showBody ? (
                      <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                    )}
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${TASK_STATUS_META.backlog.pillClass}`}
                    >
                      <Archive className="h-3 w-3" />
                      待排期 / 收纳箱
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                      {backlogItems.length}
                    </span>
                    <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                      暂时搁置或等待后续安排的任务可拖入此处，不与近期任务混在一起
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    {batchMode && backlogItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allChecked = backlogItems.every((t) => selectedIds.has(t.id));
                          if (!allChecked) setBacklogExpanded(true);
                          toggleSelectGroup(backlogItems.map((t) => t.id));
                        }}
                        className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                      >
                        {backlogItems.every((t) => selectedIds.has(t.id)) ? '取消本区' : '全选待排期'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setBacklogExpanded(true);
                        setQuickBoardStatus('backlog');
                        setQuickBoardTitle('');
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      收纳任务
                    </button>
                  </div>
                </div>

                {showBody && (
                  <div className="mt-3 space-y-2.5">
                    {quickBoardStatus === 'backlog' && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submitQuickBoard('backlog');
                        }}
                        className="rounded-[8px] border border-[var(--accent-border)] bg-[var(--bg-surface)] p-2.5 space-y-2"
                      >
                        <input
                          autoFocus
                          value={quickBoardTitle}
                          onChange={(e) => setQuickBoardTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setQuickBoardStatus(null);
                          }}
                          placeholder="输入待排期 / 暂时搁置的任务名，回车收纳..."
                          className={INPUT_CLASS}
                        />
                        <div className="flex justify-end gap-1.5">
                          <Button variant="ghost" size="sm" onClick={() => setQuickBoardStatus(null)}>
                            取消
                          </Button>
                          <Button type="submit" variant="primary" size="sm">
                            收纳
                          </Button>
                        </div>
                      </form>
                    )}

                    {backlogItems.length === 0 ? (
                      <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/50 px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                        收纳箱为空 — 把上方任意卡片拖到这里，或点卡片右上角收纳图标即可暂时搁置。
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                        {backlogItems.map((task) => {
                          const pMeta = TASK_PRIORITY_META[task.priority];
                          const isSelected = batchMode && selectedIds.has(task.id);
                          return (
                            <div
                              key={task.id}
                              draggable={!batchMode}
                              onDragStart={() => !batchMode && setDraggingId(task.id)}
                              onDragEnd={() => {
                                setDraggingId(null);
                                setDragOverStatus(null);
                              }}
                              onClick={() => {
                                if (batchMode) toggleSelectTask(task.id);
                              }}
                              className={`group rounded-[8px] border bg-[var(--bg-surface)]/90 p-3 transition-all ${
                                batchMode ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                              } ${
                                isSelected
                                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/25'
                                  : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
                              } ${draggingId === task.id ? 'opacity-50' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0 flex-1">
                                  {batchMode && (
                                    <span className="mt-0.5 shrink-0 text-[var(--accent)]">
                                      {isSelected ? (
                                        <CheckSquare className="h-4 w-4" />
                                      ) : (
                                        <Square className="h-4 w-4 text-[var(--text-muted)]" />
                                      )}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      if (batchMode) {
                                        e.stopPropagation();
                                        toggleSelectTask(task.id);
                                      } else {
                                        openEdit(task);
                                      }
                                    }}
                                    className="flex-1 text-left text-[13px] font-medium leading-5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    {task.title}
                                  </button>
                                </div>
                                {!batchMode && (
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => void onUpdate(task.id, { status: 'todo' })}
                                      title="移回「未开始」进入近期排期"
                                      aria-label="移回未开始"
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      排期
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openEdit(task)}
                                      aria-label="编辑任务"
                                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                  </div>
                                )}
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${TASK_STATUS_META.backlog.pillClass}`}
                                >
                                  待排期
                                </span>
                                <span
                                  className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${getTaskTypePillClass(
                                    task.tag
                                  )}`}
                                >
                                  {task.tag}
                                </span>
                                <span
                                  className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${pMeta.pillClass}`}
                                >
                                  {pMeta.shortLabel}
                                </span>
                                {task.projectId && projectNameMap.get(task.projectId) && (
                                  <span className="inline-flex max-w-[140px] items-center truncate rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                                    {projectNameMap.get(task.projectId)}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : /* VIEW 2: Eisenhower Quadrant Grouped Table */ (
        <div className="space-y-4">
          {filtered.length === 0 && query.trim() ? (
            <EmptyState
              icon={<Table2 className="h-5 w-5" />}
              title="没有匹配的任务记录"
              description="尝试清空搜索词或筛选条件。"
            />
          ) : (
            TASK_PRIORITY_ORDER.map((quadrant) => {
              const pMeta = TASK_PRIORITY_META[quadrant];
              const groupTasks = filtered.filter(
                (t) =>
                  t.priority === quadrant &&
                  (statusFilter === 'backlog' ? t.status === 'backlog' : t.status !== 'backlog')
              );
              const isCollapsed = collapsed[quadrant];

              return (
                <Card key={quadrant} className="overflow-hidden">
                  {/* Group Header */}
                  <div className="flex w-full items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-4 py-2.5 hover:bg-[var(--bg-subtle)]">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsed((prev) => ({ ...prev, [quadrant]: !prev[quadrant] }))
                      }
                      className="flex flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                      )}
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${pMeta.groupPillClass}`}
                      >
                        {pMeta.label}
                      </span>
                      <span className="text-xs tabular-nums text-[var(--text-muted)]">
                        {groupTasks.length} 条记录
                      </span>
                    </button>
                    {batchMode && groupTasks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allChecked = groupTasks.every((t) => selectedIds.has(t.id));
                          if (!allChecked && isCollapsed) {
                            setCollapsed((prev) => ({ ...prev, [quadrant]: false }));
                          }
                          toggleSelectGroup(groupTasks.map((t) => t.id));
                        }}
                        className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        {groupTasks.every((t) => selectedIds.has(t.id)) ? '取消本组' : '全选本组'}
                      </button>
                    )}
                  </div>

                  {!isCollapsed && (
                    <>
                      {/* Narrow/Mobile Stacked Card List (zero horizontal scroll) */}
                      <div className="divide-y divide-[var(--border-default)] md:hidden">
                        {groupTasks.map((task, idx) => {
                          const isSelected = batchMode && selectedIds.has(task.id);
                          return (
                          <div
                            key={task.id}
                            onClick={() => {
                              if (batchMode) toggleSelectTask(task.id);
                            }}
                            className={`p-3 space-y-2.5 ${batchMode ? 'cursor-pointer' : ''} ${
                              isSelected ? 'bg-[var(--accent-soft)]/25' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                {batchMode && (
                                  <span className="mt-0.5 shrink-0 text-[var(--accent)]">
                                    {isSelected ? (
                                      <CheckSquare className="h-4 w-4" />
                                    ) : (
                                      <Square className="h-4 w-4 text-[var(--text-muted)]" />
                                    )}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    if (batchMode) {
                                      e.stopPropagation();
                                      toggleSelectTask(task.id);
                                    } else {
                                      openEdit(task);
                                    }
                                  }}
                                  className={`text-left text-[13px] font-medium leading-5 hover:text-[var(--accent)] cursor-pointer flex-1 ${
                                    task.status === 'done'
                                      ? 'line-through text-[var(--text-muted)]'
                                      : 'text-[var(--text-primary)]'
                                  }`}
                                >
                                  <span className="mr-1.5 text-xs tabular-nums text-[var(--text-muted)]">
                                    {idx + 1}.
                                  </span>
                                  {task.title}
                                </button>
                              </div>
                              <div
                                className="flex items-center gap-0.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => openEdit(task)}
                                  aria-label="编辑详情"
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onDelete(task.id)}
                                  aria-label="删除任务"
                                  className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <AppSelect
                                ariaLabel={`修改 ${task.title} 状态`}
                                size="xs"
                                stopPropagation
                                value={task.status}
                                onChange={(v) => void onUpdate(task.id, { status: v as TaskStatus })}
                                triggerClassName={`min-h-6 rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium ${TASK_STATUS_META[task.status].pillClass}`}
                                options={ALL_TASK_STATUS_ORDER.map((st) => ({
                                  value: st,
                                  label: TASK_STATUS_META[st].label,
                                }))}
                              />
                              <AppSelect
                                ariaLabel={`修改 ${task.title} 优先级`}
                                size="xs"
                                stopPropagation
                                value={task.priority}
                                onChange={(v) => void onUpdate(task.id, { priority: v as TaskPriority })}
                                triggerClassName={`min-h-6 rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium ${TASK_PRIORITY_META[task.priority].pillClass}`}
                                options={TASK_PRIORITY_ORDER.map((p) => ({
                                  value: p,
                                  label: TASK_PRIORITY_META[p].label,
                                }))}
                              />
                              <span
                                className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getTaskTypePillClass(
                                  task.tag
                                )}`}
                              >
                                {task.tag}
                              </span>
                              {task.projectId && projectNameMap.get(task.projectId) && (
                                <span className="inline-flex max-w-[140px] items-center truncate rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                                  {projectNameMap.get(task.projectId)}
                                </span>
                              )}
                            </div>

                            {(task.dueDate || task.completedAt) && (
                              <div className="flex flex-wrap gap-3 text-[11px] tabular-nums text-[var(--text-muted)]">
                                {task.dueDate && <span>预计：{task.dueDate}</span>}
                                {task.completedAt && <span>实际完成：{task.completedAt}</span>}
                              </div>
                            )}
                          </div>
                          );
                        })}

                        <div className="px-3 py-2">
                          {quickGroupPriority === quadrant ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void submitQuickGroup(quadrant);
                              }}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <input
                                autoFocus
                                value={quickGroupTitle}
                                onChange={(e) => setQuickGroupTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setQuickGroupPriority(null);
                                }}
                                placeholder={`新建「${pMeta.label}」任务...`}
                                className={`${INPUT_CLASS} flex-1 min-w-[160px]`}
                              />
                              <Button type="submit" variant="primary" size="sm">
                                添加
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setQuickGroupPriority(null)}
                              >
                                取消
                              </Button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setQuickGroupPriority(quadrant);
                                setQuickGroupTitle('');
                              }}
                              className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              新建「{pMeta.label}」任务
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Desktop Multi-Column Grouped Table */}
                      <div className="hidden md:block overflow-x-auto">
                      <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[var(--border-default)] bg-[var(--bg-canvas)]/60 text-[var(--text-muted)]">
                            <th className="w-10 px-3 py-2 font-medium text-center">
                              {batchMode ? (
                                <button
                                  type="button"
                                  onClick={() => toggleSelectGroup(groupTasks.map((t) => t.id))}
                                  aria-label="全选本组"
                                  className="inline-flex items-center justify-center text-[var(--accent)] cursor-pointer"
                                >
                                  {groupTasks.length > 0 &&
                                  groupTasks.every((t) => selectedIds.has(t.id)) ? (
                                    <CheckSquare className="h-4 w-4" />
                                  ) : (
                                    <Square className="h-4 w-4 text-[var(--text-muted)]" />
                                  )}
                                </button>
                              ) : (
                                '#'
                              )}
                            </th>
                            <th className="px-3 py-2 font-medium">任务名</th>
                            <th className="w-36 px-3 py-2 font-medium">优先级</th>
                            <th className="w-28 px-3 py-2 font-medium">状态</th>
                            <th className="w-32 px-3 py-2 font-medium">任务类型</th>
                            <th className="w-36 px-3 py-2 font-medium">预计完成时间</th>
                            <th className="w-36 px-3 py-2 font-medium">实际完成时间</th>
                            <th className="w-20 px-3 py-2 font-medium text-right">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]">
                          {groupTasks.map((task, idx) => {
                            const isSelected = batchMode && selectedIds.has(task.id);
                            return (
                            <tr
                              key={task.id}
                              onClick={() => {
                                if (batchMode) toggleSelectTask(task.id);
                              }}
                              className={`group transition-colors ${
                                batchMode ? 'cursor-pointer' : ''
                              } ${
                                isSelected
                                  ? 'bg-[var(--accent-soft)]/30'
                                  : 'hover:bg-[var(--bg-subtle)]/45'
                              }`}
                            >
                              <td className="px-3 py-2 text-center tabular-nums text-[var(--text-muted)]">
                                {batchMode ? (
                                  <span className="inline-flex items-center justify-center text-[var(--accent)]">
                                    {isSelected ? (
                                      <CheckSquare className="h-4 w-4" />
                                    ) : (
                                      <Square className="h-4 w-4 text-[var(--text-muted)]" />
                                    )}
                                  </span>
                                ) : (
                                  idx + 1
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      if (batchMode) {
                                        e.stopPropagation();
                                        toggleSelectTask(task.id);
                                      } else {
                                        openEdit(task);
                                      }
                                    }}
                                    className={`text-left text-[13px] font-medium hover:text-[var(--accent)] cursor-pointer ${
                                      task.status === 'done'
                                        ? 'line-through text-[var(--text-muted)]'
                                        : 'text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {task.title}
                                  </button>
                                  {task.projectId && projectNameMap.get(task.projectId) && (
                                    <span className="inline-flex max-w-[140px] items-center truncate rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                                      {projectNameMap.get(task.projectId)}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                <AppSelect
                                  ariaLabel={`修改 ${task.title} 优先级`}
                                  size="xs"
                                  stopPropagation
                                  value={task.priority}
                                  onChange={(v) =>
                                    void onUpdate(task.id, {
                                      priority: v as TaskPriority,
                                    })
                                  }
                                  triggerClassName={`min-h-6 rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium ${TASK_PRIORITY_META[task.priority].pillClass}`}
                                  options={TASK_PRIORITY_ORDER.map((p) => ({
                                    value: p,
                                    label: TASK_PRIORITY_META[p].label,
                                  }))}
                                />
                              </td>
                              <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                <AppSelect
                                  ariaLabel={`修改 ${task.title} 状态`}
                                  size="xs"
                                  stopPropagation
                                  value={task.status}
                                  onChange={(v) =>
                                    void onUpdate(task.id, {
                                      status: v as TaskStatus,
                                    })
                                  }
                                  triggerClassName={`min-h-6 rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium ${TASK_STATUS_META[task.status].pillClass}`}
                                  options={ALL_TASK_STATUS_ORDER.map((st) => ({
                                    value: st,
                                    label: TASK_STATUS_META[st].label,
                                  }))}
                                />
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getTaskTypePillClass(
                                    task.tag
                                  )}`}
                                >
                                  {task.tag}
                                </span>
                              </td>
                              <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="date"
                                  aria-label={`预计完成时间 ${task.title}`}
                                  value={task.dueDate}
                                  onChange={(e) =>
                                    void onUpdate(task.id, { dueDate: e.target.value })
                                  }
                                  className="rounded border border-transparent bg-transparent px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-secondary)] hover:border-[var(--border-default)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none"
                                />
                              </td>
                              <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="date"
                                  aria-label={`实际完成时间 ${task.title}`}
                                  value={task.completedAt || ''}
                                  onChange={(e) =>
                                    void onUpdate(task.id, { completedAt: e.target.value })
                                  }
                                  className="rounded border border-transparent bg-transparent px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-secondary)] hover:border-[var(--border-default)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none"
                                />
                              </td>
                              <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => openEdit(task)}
                                    aria-label="编辑详情"
                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void onDelete(task.id)}
                                    aria-label="删除任务"
                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                            );
                          })}

                          {/* Inline Quick Add Row */}
                          <tr>
                            <td colSpan={8} className="px-3 py-1.5">
                              {quickGroupPriority === quadrant ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void submitQuickGroup(quadrant);
                                  }}
                                  className="flex items-center gap-2"
                                >
                                  <input
                                    autoFocus
                                    value={quickGroupTitle}
                                    onChange={(e) => setQuickGroupTitle(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Escape') setQuickGroupPriority(null);
                                    }}
                                    placeholder={`在「${pMeta.label}」下新建任务，回车保存...`}
                                    className={`${INPUT_CLASS} max-w-md`}
                                  />
                                  <Button type="submit" variant="primary" size="sm">
                                    添加
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setQuickGroupPriority(null)}
                                  >
                                    取消
                                  </Button>
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickGroupPriority(quadrant);
                                    setQuickGroupTitle('');
                                  }}
                                  className="flex items-center gap-1.5 px-1 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  新建「{pMeta.label}」任务
                                </button>
                              )}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    </>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? '编辑任务详情' : '新建任务'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="task-title">
              任务名 *
            </label>
            <input
              id="task-title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className={INPUT_CLASS}
              placeholder="例如：3-6级课程大纲、出题、审核"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="task-priority">
                优先级（四象限）
              </label>
              <AppSelect
                id="task-priority"
                ariaLabel="任务优先级"
                size="md"
                fullWidth
                value={form.priority}
                onChange={(v) => setForm({ ...form, priority: v as TaskPriority })}
                options={TASK_PRIORITY_ORDER.map((p) => ({
                  value: p,
                  label: TASK_PRIORITY_META[p].label,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="task-status">
                状态
              </label>
              <AppSelect
                id="task-status"
                ariaLabel="任务状态"
                size="md"
                fullWidth
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v as TaskStatus })}
                options={ALL_TASK_STATUS_ORDER.map((st) => ({
                  value: st,
                  label: TASK_STATUS_META[st].label,
                }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className={LABEL_CLASS} htmlFor="task-tag">
                任务类型
              </label>
              <span className="text-[11px] text-[var(--text-muted)]">点标签选中 · 点 × 删除</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {editableTaskTypes.map((tp) => {
                const selected = form.tag.trim() === tp;
                return (
                  <span
                    key={tp}
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full pl-2.5 pr-1.5 py-0.5 text-xs font-medium transition-all ${getTaskTypePillClass(
                      tp
                    )} ${
                      selected
                        ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, tag: tp })}
                      className="cursor-pointer"
                    >
                      {tp}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeTaskTypeTag(tp);
                      }}
                      title={`删除类型标签「${tp}」`}
                      aria-label={`删除类型标签 ${tp}`}
                      className="rounded-full p-0.5 opacity-65 transition-opacity hover:bg-black/10 hover:opacity-100 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                id="task-tag"
                value={form.tag}
                onChange={(e) => setForm({ ...form, tag: e.target.value })}
                className={INPUT_CLASS}
                placeholder="输入新类型名称..."
              />
              <Button
                variant="secondary"
                size="md"
                onClick={() => void addTaskTypeTag(form.tag)}
                disabled={!form.tag.trim() || editableTaskTypes.includes(form.tag.trim())}
                title="把当前输入保存为常用类型标签"
              >
                <Plus className="h-3.5 w-3.5" />
                存为标签
              </Button>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="task-proj">
              关联项目
            </label>
            <AppSelect
              id="task-proj"
              ariaLabel="关联项目"
              size="md"
              fullWidth
              value={form.projectId}
              onChange={(v) => setForm({ ...form, projectId: v })}
              options={[
                { value: '', label: '不关联特定项目' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="task-due">
                预计完成时间
              </label>
              <input
                id="task-due"
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="task-completed">
                实际完成时间
              </label>
              <input
                id="task-completed"
                type="date"
                value={form.completedAt || ''}
                onChange={(e) => setForm({ ...form, completedAt: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="task-notes">
              补充说明
            </label>
            <textarea
              id="task-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={INPUT_CLASS}
              placeholder="记录验收标准、关联飞书文档或推进备注..."
            />
          </div>

          <div className="flex justify-between gap-2 pt-2">
            {editing ? (
              <Button
                variant="danger"
                onClick={async () => {
                  await onDelete(editing.id);
                  setModalOpen(false);
                }}
              >
                删除任务
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>
                取消
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? '保存中...' : '保存'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Task Type Manager Modal */}
      <Modal
        open={typeManagerOpen}
        onClose={() => setTypeManagerOpen(false)}
        title="管理任务分类"
        widthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              value={newTypeDraft}
              onChange={(e) => setNewTypeDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddTypeInManager();
                }
              }}
              className={INPUT_CLASS}
              placeholder="输入新任务分类名称..."
            />
            <Button
              variant="primary"
              size="md"
              disabled={!newTypeDraft.trim() || typeBusy}
              onClick={() => void handleAddTypeInManager()}
            >
              <Plus className="h-3.5 w-3.5" />
              添加
            </Button>
          </div>

          {editableTaskTypes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-default)] py-6 text-center text-xs text-[var(--text-muted)]">
              暂无预设分类，可在上方输入添加。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] max-h-[300px] overflow-y-auto">
              {editableTaskTypes.map((tp) => {
                const isEditing = editingTypeName === tp;
                const usedCount = tasks.filter((t) => t.tag.trim() === tp).length;
                return (
                  <div
                    key={tp}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--bg-surface)]"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          value={renameTypeDraft}
                          onChange={(e) => setRenameTypeDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleConfirmRenameType(tp);
                            } else if (e.key === 'Escape') {
                              setEditingTypeName(null);
                            }
                          }}
                          className={INPUT_CLASS}
                          autoFocus
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={typeBusy || !renameTypeDraft.trim()}
                          onClick={() => void handleConfirmRenameType(tp)}
                        >
                          保存
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingTypeName(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <span className="truncate font-medium text-[var(--text-primary)]">{tp}</span>
                          {usedCount > 0 && (
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {usedCount} 条任务
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            ariaLabel={`重命名 ${tp}`}
                            onClick={() => {
                              setEditingTypeName(tp);
                              setRenameTypeDraft(tp);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            ariaLabel={`删除 ${tp}`}
                            disabled={typeBusy}
                            onClick={() => void removeTaskTypeTag(tp)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)]">
            <Button
              variant="ghost"
              size="sm"
              disabled={typeBusy}
              onClick={async () => {
                setTypeBusy(true);
                try {
                  await onUpdateTaskTypes(DEFAULT_TASK_TYPES);
                } finally {
                  setTypeBusy(false);
                }
              }}
            >
              恢复默认
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setTypeManagerOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
