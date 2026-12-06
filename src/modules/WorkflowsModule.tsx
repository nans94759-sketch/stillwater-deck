import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  ExternalLink,
  FileCode2,
  FileText,
  FolderKanban,
  LayoutGrid,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import type { ChecklistStep, MethodWorkflowItem, WorkflowKind } from '../../shared/types';
import {
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppTabs,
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

const EMPTY_WF: Omit<MethodWorkflowItem, 'id' | 'updatedAt'> = {
  kind: 'workflow',
  title: '',
  category: '职场汇报',
  summary: '',
  triggerContext: '',
  entryUrl: '',
  template: '',
  steps: [{ id: 'step-1', text: '', detail: '', done: false }],
  relatedSkills: [],
  notes: '',
  favorite: false,
};

export function WorkflowsModule({
  workflows,
  onCreate,
  onUpdate,
  onDelete,
  onNotify,
}: {
  workflows: MethodWorkflowItem[];
  onCreate: (item: Omit<MethodWorkflowItem, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<MethodWorkflowItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotify?: (msg: string) => void;
}) {
  const [kindFilter, setKindFilter] = useState<'all' | WorkflowKind>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [groupByCategory, setGroupByCategory] = useState(true);
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MethodWorkflowItem | null>(null);
  const [form, setForm] = useState(EMPTY_WF);
  const [skillsInput, setSkillsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [expandedStepKeys, setExpandedStepKeys] = useState<Record<string, boolean>>({});
  const [expandedTemplates, setExpandedTemplates] = useState<Record<string, boolean>>({});
  const [copiedTplId, setCopiedTplId] = useState<string | null>(null);

  // Dynamic category counts (respecting kindFilter)
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of workflows) {
      if (kindFilter !== 'all' && w.kind !== kindFilter) continue;
      const cat = w.category.trim() || '未分类';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], 'zh-CN');
    });
  }, [workflows, kindFilter]);

  const allCategoryNames = useMemo(() => {
    const set = new Set<string>(['职场汇报', '工程研发', 'AI 协同', '产品研发', '视频制作', '个人复盘']);
    for (const w of workflows) {
      if (w.category.trim()) set.add(w.category.trim());
    }
    return Array.from(set);
  }, [workflows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workflows
      .filter((w) => {
        if (kindFilter !== 'all' && w.kind !== kindFilter) return false;
        const cat = w.category.trim() || '未分类';
        if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
        if (!q) return true;
        return (
          w.title.toLowerCase().includes(q) ||
          cat.toLowerCase().includes(q) ||
          w.summary.toLowerCase().includes(q) ||
          (w.template || '').toLowerCase().includes(q) ||
          w.steps.some(
            (s) =>
              s.text.toLowerCase().includes(q) ||
              (s.detail || '').toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => Number(b.favorite) - Number(a.favorite));
  }, [workflows, kindFilter, categoryFilter, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, MethodWorkflowItem[]>();
    for (const item of filtered) {
      const cat = item.category.trim() || '未分类';
      const arr = map.get(cat) ?? [];
      arr.push(item);
      map.set(cat, arr);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const aFav = a[1].some((x) => x.favorite) ? 1 : 0;
      const bFav = b[1].some((x) => x.favorite) ? 1 : 0;
      if (bFav !== aFav) return bFav - aFav;
      if (b[1].length !== a[1].length) return b[1].length - a[1].length;
      return a[0].localeCompare(b[0], 'zh-CN');
    });
  }, [filtered]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_WF,
      category: categoryFilter !== 'all' ? categoryFilter : '职场汇报',
      steps: [{ id: `step-${Date.now()}`, text: '', detail: '', done: false }],
    });
    setSkillsInput('');
    setModalOpen(true);
  }

  function openEdit(item: MethodWorkflowItem) {
    setEditing(item);
    setForm({
      kind: item.kind,
      title: item.title,
      category: item.category,
      summary: item.summary,
      triggerContext: item.triggerContext,
      entryUrl: item.entryUrl ?? '',
      template: item.template ?? '',
      steps: item.steps.map((s) => ({ ...s, detail: s.detail ?? '' })),
      relatedSkills: [...item.relatedSkills],
      notes: item.notes,
      favorite: item.favorite,
    });
    setSkillsInput(item.relatedSkills.join(', '));
    setModalOpen(true);
  }

  function moveFormStep(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= form.steps.length) return;
    const next = [...form.steps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setForm({ ...form, steps: next });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const cleanedSteps: ChecklistStep[] = form.steps
        .filter((s) => s.text.trim())
        .map((s) => {
          const detail = (s.detail || '').trim();
          return detail
            ? { id: s.id, text: s.text.trim(), detail, done: Boolean(s.done) }
            : { id: s.id, text: s.text.trim(), done: Boolean(s.done) };
        });
      const payload = {
        ...form,
        entryUrl: (form.entryUrl || '').trim() || undefined,
        template: (form.template || '').trim() || undefined,
        steps: cleanedSteps,
        relatedSkills: skillsInput
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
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

  function toggleStep(item: MethodWorkflowItem, stepId: string) {
    const steps: ChecklistStep[] = item.steps.map((s) =>
      s.id === stepId ? { ...s, done: !s.done } : s
    );
    void onUpdate(item.id, { steps });
  }

  function resetSteps(item: MethodWorkflowItem) {
    const steps = item.steps.map((s) => ({ ...s, done: false }));
    void onUpdate(item.id, { steps });
  }

  function toggleStepDetail(wfId: string, stepId: string) {
    const key = `${wfId}::${stepId}`;
    setExpandedStepKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleAllStepDetails(item: MethodWorkflowItem, expand: boolean) {
    setExpandedStepKeys((prev) => {
      const next = { ...prev };
      for (const st of item.steps) {
        if (st.detail?.trim()) {
          next[`${item.id}::${st.id}`] = expand;
        }
      }
      return next;
    });
  }

  async function copyTemplate(item: MethodWorkflowItem) {
    if (!item.template?.trim()) return;
    try {
      await navigator.clipboard.writeText(item.template);
      setCopiedTplId(item.id);
      setTimeout(() => setCopiedTplId((cur) => (cur === item.id ? null : cur)), 1800);
      onNotify?.(`已复制「${item.title}」固定模板`);
    } catch {
      onNotify?.('复制模板失败');
    }
  }

  function renderWorkflowCard(item: MethodWorkflowItem) {
    const doneCount = item.steps.filter((s) => s.done).length;
    const pct = item.steps.length > 0 ? Math.round((doneCount / item.steps.length) * 100) : 0;
    const stepsWithDetail = item.steps.filter((s) => Boolean(s.detail?.trim()));
    const allExpanded =
      stepsWithDetail.length > 0 &&
      stepsWithDetail.every((s) => Boolean(expandedStepKeys[`${item.id}::${s.id}`]));
    const hasTemplate = Boolean(item.template?.trim());
    const tplExpanded = Boolean(expandedTemplates[item.id]);
    const isTplCopied = copiedTplId === item.id;

    return (
      <Card key={item.id} className="p-5 flex flex-col gap-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={item.kind === 'workflow' ? 'accent' : 'success'}>
                {item.kind === 'workflow' ? (
                  <Workflow className="h-3 w-3" />
                ) : (
                  <BookOpen className="h-3 w-3" />
                )}
                {item.kind === 'workflow' ? '工作流 SOP' : '方法论'}
              </Badge>
              <Badge tone="neutral">{item.category}</Badge>
              {item.entryUrl && (
                <a
                  href={item.entryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
                >
                  <ExternalLink className="h-3 w-3" />
                  直达系统
                </a>
              )}
            </div>
            <h2 className="mt-2 text-base font-semibold text-[var(--text-primary)]">
              {item.title}
            </h2>
            {item.summary && (
              <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                {item.summary}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void onUpdate(item.id, { favorite: !item.favorite })}
              ariaLabel="收藏"
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  item.favorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--text-muted)]'
                }`}
              />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => openEdit(item)} ariaLabel="编辑">
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void onDelete(item.id)}
              ariaLabel="删除"
            >
              <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
            </Button>
          </div>
        </div>

        {item.triggerContext && (
          <div className="rounded-md bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">适用场景：</span>
            {item.triggerContext}
          </div>
        )}

        {item.steps.length > 0 && (
          <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                执行步骤 ({doneCount}/{item.steps.length})
              </span>
              <div className="flex items-center gap-2.5">
                {stepsWithDetail.length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleAllStepDetails(item, !allExpanded)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    <FileText className="h-3 w-3" />
                    {allExpanded ? '收起全部说明' : `展开全部说明 (${stepsWithDetail.length})`}
                  </button>
                )}
                {doneCount > 0 && (
                  <button
                    type="button"
                    onClick={() => resetSteps(item)}
                    className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    重置清单
                  </button>
                )}
              </div>
            </div>
            <ProgressBar value={pct} tone={pct === 100 ? 'success' : 'accent'} />
            <ul className="space-y-1.5 pt-1">
              {item.steps.map((step, i) => {
                const hasDetail = Boolean(step.detail?.trim());
                const isDetailOpen = Boolean(expandedStepKeys[`${item.id}::${step.id}`]);

                return (
                  <li key={step.id} className="space-y-1">
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => toggleStep(item, step.id)}
                          className="mt-0.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                          aria-label={`勾选步骤 ${i + 1}`}
                        >
                          {step.done ? (
                            <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </button>
                        {hasDetail ? (
                          <button
                            type="button"
                            onClick={() => toggleStepDetail(item.id, step.id)}
                            className={`text-left leading-5 cursor-pointer hover:text-[var(--accent)] transition-colors ${
                              step.done
                                ? 'line-through text-[var(--text-muted)]'
                                : 'font-medium text-[var(--text-primary)]'
                            }`}
                          >
                            {i + 1}. {step.text}
                          </button>
                        ) : (
                          <span
                            className={`leading-5 ${
                              step.done
                                ? 'line-through text-[var(--text-muted)]'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {i + 1}. {step.text}
                          </span>
                        )}
                      </div>

                      {hasDetail && (
                        <button
                          type="button"
                          onClick={() => toggleStepDetail(item.id, step.id)}
                          className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                          title={isDetailOpen ? '收起详细说明' : '展开查看这一步怎么做'}
                        >
                          <span>{isDetailOpen ? '收起' : '说明'}</span>
                          {isDetailOpen ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>

                    {hasDetail && isDetailOpen && (
                      <div className="ml-6 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)]/75 px-3 py-2 text-[11px] leading-5 text-[var(--text-secondary)] whitespace-pre-line">
                        {step.detail}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Collapsible Reusable Fill-In Template */}
        {hasTemplate && (
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() =>
                  setExpandedTemplates((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
              >
                <FileCode2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>固定填写模板</span>
                {tplExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void copyTemplate(item)}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)]/80 px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                {isTplCopied ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {isTplCopied ? '已复制模板' : '一键复制模板'}
              </button>
            </div>
            {tplExpanded && (
              <pre className="max-h-72 overflow-y-auto border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 font-mono text-[11px] leading-5 text-[var(--text-secondary)] whitespace-pre-wrap break-words">
                {item.template}
              </pre>
            )}
          </div>
        )}

        {item.relatedSkills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-[var(--text-muted)]">关联技能：</span>
            {item.relatedSkills.map((sk) => (
              <code
                key={sk}
                className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
              >
                {sk}
              </code>
            ))}
          </div>
        )}

        {item.notes && (
          <p className="text-xs text-[var(--text-muted)] border-t border-[var(--border-default)] pt-2.5 leading-5 whitespace-pre-line">
            {item.notes}
          </p>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="方法论与工作流"
        description="按业务与个人场景分类沉淀经过实战验证的 SOP、固定填写模板与思维模型；步骤标题简洁清爽，说明与模板按需展开。"
        action={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新建方法论 / SOP
          </Button>
        }
      />

      {/* Row 1: Search + Kind filter + Grouped/Grid toggle */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <AppSearchField
              ariaLabel="搜索方法论与工作流"
              value={query}
              onChange={setQuery}
              placeholder="搜索标题、分类、步骤或固定模板..."
              className="w-full max-w-xs"
            />
            <AppFilterPills
              ariaLabel="按类型筛选工作流"
              value={kindFilter}
              onChange={(v) => {
                setKindFilter(v as typeof kindFilter);
                setCategoryFilter('all');
              }}
              items={[
                { id: 'all', label: '全部', count: workflows.length },
                {
                  id: 'workflow',
                  label: '可执行工作流 SOP',
                  count: workflows.filter((w) => w.kind === 'workflow').length,
                },
                {
                  id: 'methodology',
                  label: '思维方法论',
                  count: workflows.filter((w) => w.kind === 'methodology').length,
                },
              ]}
            />
          </div>

          <AppTabs
            ariaLabel="切换工作流展示方式"
            value={groupByCategory ? 'grouped' : 'flat'}
            onChange={(v) => setGroupByCategory(v === 'grouped')}
            items={[
              {
                id: 'grouped',
                label: (
                  <span className="inline-flex items-center gap-1">
                    <FolderKanban className="h-3.5 w-3.5" />
                    按分类分组
                  </span>
                ),
              },
              {
                id: 'flat',
                label: (
                  <span className="inline-flex items-center gap-1">
                    <LayoutGrid className="h-3.5 w-3.5" />
                    平铺
                  </span>
                ),
              },
            ]}
          />
        </div>

        {/* Row 2: Dynamic Domain Category Filter Strip */}
        {categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-muted)] mr-1">分类：</span>
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              全部分类
            </button>
            {categories.map(([cat, count]) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(active ? 'all' : cat)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" />}
          title="没有匹配的方法论或工作流"
          description="将高频重复动作抽象成 SOP 与固定模板，让每次执行更稳更快。"
          action={
            <Button variant="primary" onClick={openCreate}>
              新建条目
            </Button>
          }
        />
      ) : groupByCategory && categoryFilter === 'all' ? (
        <div className="space-y-6">
          {grouped.map(([cat, items]) => (
            <section key={cat} className="space-y-3">
              <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-1.5">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">{cat}</h3>
                <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                  {items.length}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {items.map((item) => renderWorkflowCard(item))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((item) => renderWorkflowCard(item))}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? '编辑方法论 / 工作流' : '新建方法论 / 工作流'}
        onClose={() => setModalOpen(false)}
        widthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="wf-kind">
                类型
              </label>
              <AppSelect
                id="wf-kind"
                ariaLabel="条目类型"
                size="md"
                fullWidth
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v as WorkflowKind })}
                options={[
                  { value: 'workflow', label: '可执行工作流 SOP' },
                  { value: 'methodology', label: '思维方法论' },
                ]}
              />
            </div>
            <div className="col-span-2 space-y-1.5">
              <label className={LABEL_CLASS} htmlFor="wf-cat">
                分类领域
              </label>
              <input
                id="wf-cat"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={INPUT_CLASS}
                placeholder="如：职场汇报 / AI 协同 / 产品研发 / 视频制作 / 工程研发"
              />
              <div className="flex flex-wrap gap-1">
                {allCategoryNames.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setForm({ ...form, category: cat })}
                    className={`rounded px-1.5 py-0.5 text-[10px] cursor-pointer ${
                      form.category === cat
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="wf-title">
              标题 *
            </label>
            <input
              id="wf-title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="wf-summary">
              核心摘要
            </label>
            <input
              id="wf-summary"
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="wf-trigger">
                触发时机 / 适用场景
              </label>
              <input
                id="wf-trigger"
                value={form.triggerContext}
                onChange={(e) => setForm({ ...form, triggerContext: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="wf-entry-url">
                直达系统链接（选填）
              </label>
              <input
                id="wf-entry-url"
                value={form.entryUrl ?? ''}
                onChange={(e) => setForm({ ...form, entryUrl: e.target.value })}
                className={INPUT_CLASS}
                placeholder="如：https://example.com/..."
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <span className={LABEL_CLASS}>核心步骤 / 检查项</span>
                <p className="text-[11px] text-[var(--text-muted)]">
                  步骤名尽量简短清爽，具体做法、口径要求和避坑细节写在下方的「操作说明」里（默认折叠，按需展开）。
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    steps: [
                      ...form.steps,
                      { id: `step-${Date.now()}`, text: '', detail: '', done: false },
                    ],
                  })
                }
                className="shrink-0 text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                + 添加步骤
              </button>
            </div>

            <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
              {form.steps.map((st, idx) => (
                <div
                  key={st.id}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                      {idx + 1}.
                    </span>
                    <input
                      value={st.text}
                      onChange={(e) => {
                        const next = [...form.steps];
                        next[idx] = { ...st, text: e.target.value };
                        setForm({ ...form, steps: next });
                      }}
                      className={INPUT_CLASS}
                      placeholder={`步骤 ${idx + 1} 标题`}
                    />
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label="上移步骤"
                        disabled={idx === 0}
                        onClick={() => moveFormStep(idx, -1)}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="下移步骤"
                        disabled={idx === form.steps.length - 1}
                        onClick={() => moveFormStep(idx, 1)}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="删除步骤"
                        onClick={() =>
                          setForm({
                            ...form,
                            steps: form.steps.filter((s) => s.id !== st.id),
                          })
                        }
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="pl-7">
                    <textarea
                      rows={2}
                      value={st.detail ?? ''}
                      onChange={(e) => {
                        const next = [...form.steps];
                        next[idx] = { ...st, detail: e.target.value };
                        setForm({ ...form, steps: next });
                      }}
                      className={`${INPUT_CLASS} text-xs leading-5`}
                      placeholder="操作说明（选填）：详细写这一步怎么做、核心标准或避坑点..."
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="wf-template">
              固定填写模板（选填，支持卡片内展开预览与一键复制）
            </label>
            <textarea
              id="wf-template"
              rows={5}
              value={form.template ?? ''}
              onChange={(e) => setForm({ ...form, template: e.target.value })}
              className={`${INPUT_CLASS} font-mono text-xs leading-5`}
              placeholder="粘贴每次需要重复填写的固定表单结构、Markdown 模板或标准话术..."
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="wf-skills">
              关联本地技能名（逗号分隔）
            </label>
            <input
              id="wf-skills"
              value={skillsInput}
              onChange={(e) => setSkillsInput(e.target.value)}
              className={INPUT_CLASS}
              placeholder="例如：de-ai-writing-polish, feishu, ego-browser"
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="wf-notes">
              避坑原则 / 补充笔记
            </label>
            <textarea
              id="wf-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '保存中...' : '保存'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
