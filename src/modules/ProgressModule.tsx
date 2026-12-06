import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Circle,
  FolderOpen,
  Pencil,
  Plus,
  Send,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { MilestoneItem, ProjectProgress, ProjectStatus, TaskItem } from '../../shared/types';
import {
  AppSelect,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  ProgressBar,
  SectionHeader,
} from '../components/ui';
import { computeProjectPercent } from '../lib/format';
import { TASK_PRIORITY_META } from '../lib/taskMeta';
import { PathPickerInput } from '../components/PathPickerInput';

const STATUS_META: Record<ProjectStatus, { label: string; tone: 'success' | 'warning' | 'neutral' | 'accent' }> = {
  on_track: { label: '正常推进', tone: 'accent' },
  at_risk: { label: '存在风险', tone: 'warning' },
  paused: { label: '已暂停', tone: 'neutral' },
  completed: { label: '已完成', tone: 'success' },
};

const DEFAULT_PROJECT_CATEGORIES = [
  '个人项目',
  '产品研发',
  '商业运营',
  '学习与研究',
  '知识库',
  '工具与自动化',
];

const EMPTY_PROJECT: Omit<ProjectProgress, 'id' | 'updatedAt'> = {
  name: '',
  category: '个人项目',
  status: 'on_track',
  progressMode: 'auto',
  manualProgress: 0,
  targetDate: '',
  summary: '',
  workspacePath: '',
  milestones: [{ id: 'ms-new-1', title: '', done: false, dueDate: '' }],
  updates: [],
};

export function ProgressModule({
  projects,
  tasks,
  savedCategories,
  onUpdateCategories,
  onCreate,
  onUpdate,
  onDelete,
  onToggleTask,
  onQuickCreateTask,
  onOpenTasks,
  onOpenPath,
}: {
  projects: ProjectProgress[];
  tasks: TaskItem[];
  savedCategories?: string[];
  onUpdateCategories: (next: string[]) => Promise<void>;
  onCreate: (item: Omit<ProjectProgress, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<ProjectProgress>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onToggleTask: (task: TaskItem) => Promise<void>;
  onQuickCreateTask: (projectId: string, title: string) => Promise<void>;
  onOpenTasks: () => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectProgress | null>(null);
  const [form, setForm] = useState(EMPTY_PROJECT);
  const [logDrafts, setLogDrafts] = useState<Record<string, string>>({});
  const [taskDrafts, setTaskDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const projectCategories = useMemo(() => {
    if (savedCategories) return savedCategories;
    const set = new Set<string>(DEFAULT_PROJECT_CATEGORIES);
    for (const p of projects) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set);
  }, [savedCategories, projects]);

  async function removeCategoryTag(cat: string) {
    const next = projectCategories.filter((c) => c !== cat);
    await onUpdateCategories(next);
    if (form.category.trim() === cat) {
      setForm((prev) => ({ ...prev, category: next[0] || '' }));
    }
  }

  async function addCategoryTag(raw: string) {
    const clean = raw.trim();
    if (!clean) return;
    setForm((prev) => ({ ...prev, category: clean }));
    if (!projectCategories.includes(clean)) {
      await onUpdateCategories([...projectCategories, clean]);
    }
  }

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_PROJECT,
      milestones: [{ id: `ms-${Date.now()}`, title: '', done: false, dueDate: '' }],
    });
    setModalOpen(true);
  }

  function openEdit(proj: ProjectProgress) {
    setEditing(proj);
    setForm({
      name: proj.name,
      category: proj.category,
      status: proj.status,
      progressMode: proj.progressMode,
      manualProgress: proj.manualProgress,
      targetDate: proj.targetDate,
      summary: proj.summary,
      workspacePath: proj.workspacePath,
      milestones: proj.milestones.map((m) => ({ ...m })),
      updates: proj.updates.map((u) => ({ ...u })),
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const cleanCat = form.category.trim();
      if (cleanCat && !projectCategories.includes(cleanCat)) {
        await onUpdateCategories([...projectCategories, cleanCat]);
      }
      const payload = {
        ...form,
        category: cleanCat || '未分类',
        milestones: form.milestones.filter((m) => m.title.trim()),
      };
      if (editing) {
        await onUpdate(editing.id, payload);
      } else {
        await onCreate(payload);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  function toggleMilestone(proj: ProjectProgress, msId: string) {
    const next: MilestoneItem[] = proj.milestones.map((m) =>
      m.id === msId ? { ...m, done: !m.done } : m
    );
    void onUpdate(proj.id, { milestones: next });
  }

  async function addProgressLog(proj: ProjectProgress) {
    const text = (logDrafts[proj.id] || '').trim();
    if (!text) return;
    const entry = {
      id: `log-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      text,
    };
    await onUpdate(proj.id, { updates: [entry, ...proj.updates] });
    setLogDrafts((prev) => ({ ...prev, [proj.id]: '' }));
  }

  async function addLinkedTask(projId: string) {
    const title = (taskDrafts[projId] || '').trim();
    if (!title) return;
    await onQuickCreateTask(projId, title);
    setTaskDrafts((prev) => ({ ...prev, [projId]: '' }));
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="项目进度"
        description="按里程碑与任务看板关联任务自动汇总完成度；勾选任意任务即可实时推动项目进度条。"
        action={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新建项目
          </Button>
        }
      />

      {projects.length === 0 ? (
        <EmptyState
          icon={<TrendingUp className="h-5 w-5" />}
          title="尚未添加项目"
          description="把正在推进的产品、学习或研发项目加入这里，并关联任务看板里的待办。"
          action={
            <Button variant="primary" onClick={openCreate}>
              新建项目
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {projects.map((proj) => {
            const linkedTasks = tasks
              .filter((t) => t.projectId === proj.id)
              .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));
            const doneTasksCount = linkedTasks.filter((t) => t.status === 'done').length;
            const doneMsCount = proj.milestones.filter((m) => m.done).length;
            const pct = computeProjectPercent(proj, linkedTasks);
            return (
              <Card key={proj.id} className="p-5 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={STATUS_META[proj.status].tone}>
                        {STATUS_META[proj.status].label}
                      </Badge>
                      <Badge tone="neutral">{proj.category}</Badge>
                      {proj.targetDate && (
                        <span className="text-xs tabular-nums text-[var(--text-muted)]">
                          目标日 {proj.targetDate}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                      {proj.name}
                    </h2>
                    {proj.summary && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">{proj.summary}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {proj.workspacePath && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpenPath(proj.workspacePath, false)}
                        title={`打开目录：${proj.workspacePath}`}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        目录
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => openEdit(proj)} ariaLabel="编辑项目">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void onDelete(proj.id)} ariaLabel="删除项目">
                      <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--text-muted)]">
                      {proj.progressMode === 'auto'
                        ? `自动汇总（里程碑 ${doneMsCount}/${proj.milestones.length} · 关联任务 ${doneTasksCount}/${linkedTasks.length}）`
                        : '手动维护进度'}
                    </span>
                    <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {pct}%
                    </span>
                  </div>
                  <ProgressBar
                    value={pct}
                    tone={proj.status === 'at_risk' ? 'warning' : pct === 100 ? 'success' : 'accent'}
                    heightClass="h-2"
                  />
                </div>

                {/* Linked Tasks from Combo Board */}
                <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                      <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        关联任务 ({doneTasksCount}/{linkedTasks.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenTasks}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      去任务看板 →
                    </button>
                  </div>

                  {linkedTasks.length > 0 ? (
                    <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                      {linkedTasks.map((task) => {
                        const isDone = task.status === 'done';
                        const pMeta = TASK_PRIORITY_META[task.priority];
                        return (
                          <li key={task.id} className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => void onToggleTask(task)}
                              aria-label={`切换任务状态：${task.title}`}
                              className="shrink-0 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                            >
                              {isDone ? (
                                <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                              ) : (
                                <Circle className="h-4 w-4" />
                              )}
                            </button>
                            <span
                              className={`min-w-0 flex-1 truncate ${
                                isDone ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {task.title}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${pMeta.pillClass}`}
                            >
                              {pMeta.shortLabel}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      暂无关联任务，可在下方快速新建，或在「任务看板」编辑任务时选择所属项目。
                    </p>
                  )}

                  <div className="flex gap-2 pt-0.5">
                    <input
                      value={taskDrafts[proj.id] || ''}
                      onChange={(e) => setTaskDrafts((prev) => ({ ...prev, [proj.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void addLinkedTask(proj.id);
                        }
                      }}
                      placeholder="为该项目添加一条任务（同步到任务看板）..."
                      className={INPUT_CLASS}
                    />
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => void addLinkedTask(proj.id)}
                      disabled={!(taskDrafts[proj.id] || '').trim()}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Milestones */}
                <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">
                    里程碑 ({doneMsCount}/{proj.milestones.length})
                  </div>
                  {proj.milestones.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">未设置里程碑</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {proj.milestones.map((ms) => (
                        <li key={ms.id} className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => toggleMilestone(proj, ms.id)}
                            className="text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            {ms.done ? (
                              <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>
                          <span
                            className={`flex-1 ${
                              ms.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {ms.title}
                          </span>
                          {ms.dueDate && (
                            <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                              {ms.dueDate}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Progress Logs */}
                <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">进展记录</div>
                  <div className="flex gap-2">
                    <input
                      value={logDrafts[proj.id] || ''}
                      onChange={(e) => setLogDrafts((prev) => ({ ...prev, [proj.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void addProgressLog(proj);
                        }
                      }}
                      placeholder="记录一条今天的推进或阻塞..."
                      className={INPUT_CLASS}
                    />
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => void addProgressLog(proj)}
                      disabled={!(logDrafts[proj.id] || '').trim()}
                    >
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {proj.updates.length > 0 && (
                    <ul className="space-y-1.5 max-h-28 overflow-y-auto pt-1">
                      {proj.updates.map((u) => (
                        <li key={u.id} className="flex gap-2 text-xs text-[var(--text-secondary)]">
                          <span className="shrink-0 tabular-nums text-[var(--text-muted)]">{u.date}</span>
                          <span>{u.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? '编辑项目进度' : '新建追踪项目'} onClose={() => setModalOpen(false)} widthClass="max-w-xl">
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="proj-name">项目名称 *</label>
            <input
              id="proj-name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={INPUT_CLASS}
              placeholder="例如：个人网站改版 / 移动端 MVP"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className={LABEL_CLASS} htmlFor="proj-cat">分类标签</label>
              <span className="text-[11px] text-[var(--text-muted)]">点标签选中 · 点 × 删除</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {projectCategories.map((cat) => {
                const selected = form.category.trim() === cat;
                return (
                  <span
                    key={cat}
                    className={`inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1.5 py-0.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, category: cat })}
                      className="cursor-pointer"
                    >
                      {cat}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeCategoryTag(cat);
                      }}
                      title={`删除标签「${cat}」`}
                      aria-label={`删除标签 ${cat}`}
                      className={`rounded-full p-0.5 transition-colors cursor-pointer ${
                        selected
                          ? 'text-white/80 hover:bg-white/20 hover:text-white'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)]'
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                id="proj-cat"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={INPUT_CLASS}
                placeholder="输入新分类名称..."
              />
              <Button
                variant="secondary"
                size="md"
                onClick={() => void addCategoryTag(form.category)}
                disabled={!form.category.trim() || projectCategories.includes(form.category.trim())}
                title="把当前输入保存为常用分类标签"
              >
                <Plus className="h-3.5 w-3.5" />
                存为标签
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="proj-status">状态</label>
              <AppSelect
                id="proj-status"
                ariaLabel="项目状态"
                size="md"
                fullWidth
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v as ProjectStatus })}
                options={[
                  { value: 'on_track', label: '正常推进' },
                  { value: 'at_risk', label: '存在风险' },
                  { value: 'paused', label: '已暂停' },
                  { value: 'completed', label: '已完成' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="proj-mode">进度模式</label>
              <AppSelect
                id="proj-mode"
                ariaLabel="进度模式"
                size="md"
                fullWidth
                value={form.progressMode}
                onChange={(v) => setForm({ ...form, progressMode: v as 'auto' | 'manual' })}
                options={[
                  { value: 'auto', label: '按里程碑与关联任务自动计算' },
                  { value: 'manual', label: '手动设定百分比' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="proj-target">目标完成日</label>
              <input
                id="proj-target"
                type="date"
                value={form.targetDate}
                onChange={(e) => setForm({ ...form, targetDate: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {form.progressMode === 'manual' && (
            <div>
              <label className={LABEL_CLASS} htmlFor="proj-manual">
                手动进度：{form.manualProgress}%
              </label>
              <input
                id="proj-manual"
                type="range"
                min={0}
                max={100}
                value={form.manualProgress}
                onChange={(e) => setForm({ ...form, manualProgress: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>
          )}

          <div>
            <label className={LABEL_CLASS} htmlFor="proj-summary">项目简介</label>
            <input
              id="proj-summary"
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="proj-path">关联本地工作区路径（可选）</label>
            <PathPickerInput
              id="proj-path"
              mode="folder"
              title="选择关联的本地项目目录"
              value={form.workspacePath}
              onChange={(val) => setForm({ ...form, workspacePath: val })}
              placeholder="/Users/.../项目目录"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={LABEL_CLASS}>里程碑列表</span>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    milestones: [
                      ...form.milestones,
                      { id: `ms-${Date.now()}`, title: '', done: false, dueDate: '' },
                    ],
                  })
                }
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                + 添加里程碑
              </button>
            </div>
            {form.milestones.map((ms, idx) => (
              <div key={ms.id} className="flex items-center gap-2">
                <input
                  value={ms.title}
                  onChange={(e) => {
                    const next = [...form.milestones];
                    next[idx] = { ...ms, title: e.target.value };
                    setForm({ ...form, milestones: next });
                  }}
                  className={INPUT_CLASS}
                  placeholder={`里程碑 ${idx + 1}`}
                />
                <input
                  type="date"
                  value={ms.dueDate}
                  onChange={(e) => {
                    const next = [...form.milestones];
                    next[idx] = { ...ms, dueDate: e.target.value };
                    setForm({ ...form, milestones: next });
                  }}
                  className={`${INPUT_CLASS} max-w-[140px]`}
                />
                <button
                  type="button"
                  aria-label="移除里程碑"
                  onClick={() =>
                    setForm({
                      ...form,
                      milestones: form.milestones.filter((m) => m.id !== ms.id),
                    })
                  }
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>取消</Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '保存中...' : '保存项目'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
