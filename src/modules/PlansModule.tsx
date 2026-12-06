import { useMemo, useState } from 'react';
import { Pencil, Plus, Target, Trash2, X } from 'lucide-react';
import type { KeyResult, PlanHorizon, PlanItem, PlanStatus } from '../../shared/types';
import {
  AppFilterPills,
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
import { computePlanPercent } from '../lib/format';

const HORIZON_LABEL: Record<PlanHorizon, string> = {
  daily: '日计划',
  weekly: '周计划',
  monthly: '月度目标',
  quarterly: '季度 OKR',
};

const STATUS_META: Record<PlanStatus, { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' }> = {
  planned: { label: '规划中', tone: 'neutral' },
  active: { label: '进行中', tone: 'accent' },
  completed: { label: '已完成', tone: 'success' },
  paused: { label: '已暂停', tone: 'warning' },
};

const EMPTY_PLAN: Omit<PlanItem, 'id' | 'updatedAt'> = {
  title: '',
  horizon: 'weekly',
  periodLabel: '本周计划',
  status: 'active',
  focusArea: '个人系统',
  keyResults: [{ id: 'kr-new-1', title: '', progress: 0, target: '100%' }],
  notes: '',
};

export function PlansModule({
  plans,
  onCreate,
  onUpdate,
  onDelete,
}: {
  plans: PlanItem[];
  onCreate: (item: Omit<PlanItem, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, patch: Partial<PlanItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [horizonFilter, setHorizonFilter] = useState<'all' | PlanHorizon>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PlanItem | null>(null);
  const [form, setForm] = useState(EMPTY_PLAN);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    if (horizonFilter === 'all') return plans;
    return plans.filter((p) => p.horizon === horizonFilter);
  }, [plans, horizonFilter]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_PLAN,
      keyResults: [{ id: `kr-${Date.now()}`, title: '', progress: 0, target: '100%' }],
    });
    setModalOpen(true);
  }

  function openEdit(plan: PlanItem) {
    setEditing(plan);
    setForm({
      title: plan.title,
      horizon: plan.horizon,
      periodLabel: plan.periodLabel,
      status: plan.status,
      focusArea: plan.focusArea,
      keyResults: plan.keyResults.map((kr) => ({ ...kr })),
      notes: plan.notes,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const payload = {
        ...form,
        keyResults: form.keyResults.filter((kr) => kr.title.trim()),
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

  function updateKrProgress(plan: PlanItem, krId: string, nextVal: number) {
    const nextKrs: KeyResult[] = plan.keyResults.map((kr) =>
      kr.id === krId ? { ...kr, progress: nextVal } : kr
    );
    void onUpdate(plan.id, { keyResults: nextKrs });
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="计划蓝图"
        description="按日、周、月、季度分层规划阶段目标与关键结果（KR），直接拖动滑块更新达成度。"
        action={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新建计划
          </Button>
        }
      />

      <AppFilterPills
        ariaLabel="按时间周期筛选计划"
        value={horizonFilter}
        onChange={(v) => setHorizonFilter(v as 'all' | PlanHorizon)}
        items={(['all', 'daily', 'weekly', 'monthly', 'quarterly'] as const).map((h) => ({
          id: h,
          label: h === 'all' ? '全部周期' : HORIZON_LABEL[h],
          count: h === 'all' ? plans.length : undefined,
        }))}
      />

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Target className="h-5 w-5" />}
          title="当前周期暂无计划"
          description="为本周、本月或本季度建立清晰的关键结果，避免陷入琐碎事务。"
          action={
            <Button variant="primary" onClick={openCreate}>
              新建计划
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((plan) => {
            const totalPct = computePlanPercent(plan);
            return (
              <Card key={plan.id} className="p-5 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="accent">{HORIZON_LABEL[plan.horizon]}</Badge>
                      <Badge tone="neutral">{plan.periodLabel}</Badge>
                      <Badge tone={STATUS_META[plan.status].tone}>{STATUS_META[plan.status].label}</Badge>
                    </div>
                    <h2 className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                      {plan.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">聚焦领域：{plan.focusArea}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(plan)} ariaLabel="编辑计划">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void onDelete(plan.id)} ariaLabel="删除计划">
                      <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-muted)]">综合完成度</span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {totalPct}%
                    </span>
                  </div>
                  <ProgressBar value={totalPct} tone={totalPct === 100 ? 'success' : 'accent'} heightClass="h-2" />
                </div>

                {plan.keyResults.length > 0 && (
                  <div className="space-y-3 border-t border-[var(--border-default)] pt-3">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">关键结果 (Key Results)</div>
                    {plan.keyResults.map((kr) => (
                      <div key={kr.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--text-primary)]">{kr.title}</span>
                          <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                            {kr.progress}% {kr.target ? `· 目标 ${kr.target}` : ''}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          aria-label={`调整 ${kr.title} 进度`}
                          value={kr.progress}
                          onChange={(e) => updateKrProgress(plan, kr.id, Number(e.target.value))}
                          className="w-full accent-[var(--accent)] cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {plan.notes && (
                  <p className="rounded-md bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                    {plan.notes}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? '编辑计划' : '新建阶段计划'} onClose={() => setModalOpen(false)} widthClass="max-w-xl">
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="plan-title">目标标题 *</label>
            <input
              id="plan-title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className={INPUT_CLASS}
              placeholder="例如：Q4 完成个人知识系统与核心工具矩阵整合"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="plan-horizon">时间维度</label>
              <AppSelect
                id="plan-horizon"
                ariaLabel="时间维度"
                size="md"
                fullWidth
                value={form.horizon}
                onChange={(v) => setForm({ ...form, horizon: v as PlanHorizon })}
                options={[
                  { value: 'daily', label: '日计划' },
                  { value: 'weekly', label: '周计划' },
                  { value: 'monthly', label: '月度目标' },
                  { value: 'quarterly', label: '季度 OKR' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="plan-period">周期标签</label>
              <input
                id="plan-period"
                value={form.periodLabel}
                onChange={(e) => setForm({ ...form, periodLabel: e.target.value })}
                className={INPUT_CLASS}
                placeholder="如：2026 W47 / 11月"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="plan-status">状态</label>
              <AppSelect
                id="plan-status"
                ariaLabel="计划状态"
                size="md"
                fullWidth
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v as PlanStatus })}
                options={[
                  { value: 'planned', label: '规划中' },
                  { value: 'active', label: '进行中' },
                  { value: 'completed', label: '已完成' },
                  { value: 'paused', label: '已暂停' },
                ]}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="plan-focus">聚焦领域</label>
            <input
              id="plan-focus"
              value={form.focusArea}
              onChange={(e) => setForm({ ...form, focusArea: e.target.value })}
              className={INPUT_CLASS}
              placeholder="例如：产品研发、知识沉淀、健康习惯"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={LABEL_CLASS}>关键结果 (KR)</span>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    keyResults: [
                      ...form.keyResults,
                      { id: `kr-${Date.now()}`, title: '', progress: 0, target: '100%' },
                    ],
                  })
                }
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                + 添加 KR
              </button>
            </div>
            {form.keyResults.map((kr, idx) => (
              <div key={kr.id} className="flex items-center gap-2">
                <input
                  value={kr.title}
                  onChange={(e) => {
                    const next = [...form.keyResults];
                    next[idx] = { ...kr, title: e.target.value };
                    setForm({ ...form, keyResults: next });
                  }}
                  className={INPUT_CLASS}
                  placeholder={`KR ${idx + 1} 描述`}
                />
                <input
                  value={kr.target}
                  onChange={(e) => {
                    const next = [...form.keyResults];
                    next[idx] = { ...kr, target: e.target.value };
                    setForm({ ...form, keyResults: next });
                  }}
                  className={`${INPUT_CLASS} max-w-[110px]`}
                  placeholder="量化指标"
                />
                <button
                  type="button"
                  aria-label="移除 KR"
                  onClick={() =>
                    setForm({
                      ...form,
                      keyResults: form.keyResults.filter((x) => x.id !== kr.id),
                    })
                  }
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="plan-notes">复盘与备注</label>
            <textarea
              id="plan-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>取消</Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '保存中...' : '保存计划'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
