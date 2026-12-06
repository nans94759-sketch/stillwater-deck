import { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Minus, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import type {
  SocialPlan,
  SocialPlanHorizon,
  SocialPlanKeyResult,
  SocialPlanStatus,
} from '../../../shared/types';
import {
  SOCIAL_PLAN_HORIZON_META,
  SOCIAL_PLAN_STATUS_META,
  checkSocialOpsSecrets,
  computeSocialPlanProgress,
  getTodayIsoLocal,
} from '../../../shared/socialOps';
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
} from '../../components/ui';

export interface SocialPlansTabProps {
  plans: SocialPlan[];
  projectOptions: string[];
  onOpenCreate: () => void;
  onOpenEdit: (plan: SocialPlan) => void;
  onAdjustKr: (plan: SocialPlan, krId: string, delta: number) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function SocialPlansTab({
  plans,
  projectOptions,
  onOpenCreate,
  onOpenEdit,
  onAdjustKr,
  onDelete,
}: SocialPlansTabProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | SocialPlanStatus>('all');
  const [projectFilter, setProjectFilter] = useState('全部');
  const [busyKrKey, setBusyKrKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return plans.filter((plan) => {
      if (statusFilter !== 'all' && plan.status !== statusFilter) return false;
      if (projectFilter !== '全部' && plan.project !== projectFilter) return false;
      return true;
    });
  }, [plans, statusFilter, projectFilter]);

  async function handleStep(plan: SocialPlan, krId: string, delta: number) {
    const key = `${plan.id}:${krId}`;
    if (busyKrKey) return;
    setBusyKrKey(key);
    try {
      await onAdjustKr(plan, krId, delta);
    } finally {
      setBusyKrKey(null);
    }
  }

  function handleDeleteConfirm(plan: SocialPlan) {
    if (!window.confirm(`确认删除计划「${plan.title}」？`)) return;
    void onDelete(plan.id);
  }

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5">
            {(
              [
                ['all', '全部'],
                ['active', '进行中'],
                ['completed', '已完成'],
                ['paused', '已暂停'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === val
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {['全部', ...projectOptions].map((proj) => (
              <button
                key={proj}
                type="button"
                onClick={() => setProjectFilter(proj)}
                className={`rounded-md px-2 py-1 text-xs transition-colors cursor-pointer ${
                  projectFilter === proj
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium border border-[var(--accent-border)]'
                    : 'bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
                }`}
              >
                {proj}
              </button>
            ))}
          </div>
        </div>

        <Button size="sm" variant="primary" onClick={onOpenCreate}>
          <Plus className="h-3.5 w-3.5" />
          新建阶段计划
        </Button>
      </Card>

      {/* Plans Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Target className="h-5 w-5" />}
          title="暂无匹配的社媒运营计划"
          description="为你的主力项目拆解周计划、月目标或 30 天增长冲刺，随时步进追踪关键结果（KR）。"
          action={
            <Button variant="primary" onClick={onOpenCreate}>
              <Plus className="h-4 w-4" />
              创建第一个计划
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((plan) => {
            const pct = computeSocialPlanProgress(plan);
            const horizonMeta = SOCIAL_PLAN_HORIZON_META[plan.horizon];
            const statusMeta = SOCIAL_PLAN_STATUS_META[plan.status];
            return (
              <Card key={plan.id} className="p-4 flex flex-col gap-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="accent">{horizonMeta.label}</Badge>
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                      <Badge tone="neutral">{plan.project}</Badge>
                      {plan.periodLabel && (
                        <span className="text-xs text-[var(--text-muted)]">
                          {plan.periodLabel}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {plan.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums text-[var(--text-muted)]">
                      {(plan.startDate || plan.endDate) && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarRange className="h-3 w-3" />
                          {plan.startDate || '未定'} ~ {plan.endDate || '未定'}
                        </span>
                      )}
                      {plan.targetCadencePerWeek > 0 && (
                        <span>每周目标 {plan.targetCadencePerWeek} 篇</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onOpenEdit(plan)}
                      title="编辑计划"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeleteConfirm(plan)}
                      title="删除计划"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>

                {/* Overall progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-muted)]">总体达成率</span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {pct}%
                    </span>
                  </div>
                  <ProgressBar
                    value={pct}
                    tone={pct >= 100 || plan.status === 'completed' ? 'success' : 'accent'}
                    heightClass="h-2"
                  />
                </div>

                {/* Key Results list with -1 / +1 steppers */}
                {plan.keyResults.length > 0 && (
                  <div className="space-y-2.5 pt-1 border-t border-[var(--border-default)]">
                    {plan.keyResults.map((kr) => {
                      const krPct =
                        kr.target <= 0
                          ? 0
                          : Math.min(100, Math.max(0, Math.round((kr.current / kr.target) * 100)));
                      const busy = busyKrKey === `${plan.id}:${kr.id}`;
                      return (
                        <div key={kr.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="min-w-0 truncate text-[var(--text-primary)]">
                              {kr.title}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                                {kr.current} / {kr.target}
                                {kr.unit}
                              </span>
                              <button
                                type="button"
                                disabled={busy || kr.current <= 0}
                                onClick={() => void handleStep(plan, kr.id, -1)}
                                className="flex h-5 w-5 items-center justify-center rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                                aria-label="减少 1"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleStep(plan, kr.id, 1)}
                                className="flex h-5 w-5 items-center justify-center rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] disabled:opacity-40 cursor-pointer"
                                aria-label="增加 1"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                          <ProgressBar
                            value={krPct}
                            tone={krPct >= 100 ? 'success' : 'accent'}
                            heightClass="h-1"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {plan.notes && (
                  <p className="rounded-md bg-[var(--bg-canvas)]/70 px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {plan.notes}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface SocialPlanModalProps {
  open: boolean;
  editing: SocialPlan | null;
  projectOptions: string[];
  onClose: () => void;
  onSave: (
    payload: Omit<SocialPlan, 'id' | 'updatedAt'>,
    editingId: string | null
  ) => Promise<void>;
}

interface KrDraftRow {
  id: string;
  title: string;
  current: string;
  target: string;
  unit: string;
}

function makeKrDraft(kr?: SocialPlanKeyResult): KrDraftRow {
  return {
    id: kr?.id || `kr-${Math.random().toString(36).slice(2, 8)}`,
    title: kr?.title ?? '',
    current: kr !== undefined ? String(kr.current) : '0',
    target: kr !== undefined ? String(kr.target) : '10',
    unit: kr?.unit ?? '篇',
  };
}

export function SocialPlanModal({
  open,
  editing,
  projectOptions,
  onClose,
  onSave,
}: SocialPlanModalProps) {
  const [title, setTitle] = useState('');
  const [project, setProject] = useState(projectOptions[0] || '个人IP');
  const [horizon, setHorizon] = useState<SocialPlanHorizon>('monthly');
  const [status, setStatus] = useState<SocialPlanStatus>('active');
  const [periodLabel, setPeriodLabel] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [targetCadencePerWeek, setTargetCadencePerWeek] = useState('3');
  const [krRows, setKrRows] = useState<KrDraftRow[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setProject(editing.project);
      setHorizon(editing.horizon);
      setStatus(editing.status);
      setPeriodLabel(editing.periodLabel);
      setStartDate(editing.startDate);
      setEndDate(editing.endDate);
      setTargetCadencePerWeek(String(editing.targetCadencePerWeek));
      setKrRows(
        editing.keyResults.length > 0
          ? editing.keyResults.map((kr) => makeKrDraft(kr))
          : [makeKrDraft()]
      );
      setNotes(editing.notes);
    } else {
      const today = getTodayIsoLocal();
      setTitle('');
      setProject(projectOptions[0] || '个人IP');
      setHorizon('monthly');
      setStatus('active');
      setPeriodLabel(today.slice(0, 7));
      setStartDate(today);
      setEndDate('');
      setTargetCadencePerWeek('3');
      setKrRows([makeKrDraft()]);
      setNotes('');
    }
    setError('');
  }, [open, editing, projectOptions]);

  function updateKr(idx: number, patch: Partial<KrDraftRow>) {
    setKrRows((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function removeKr(idx: number) {
    setKrRows((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('请填写计划标题');
      return;
    }

    const keyResults: SocialPlanKeyResult[] = krRows
      .filter((r) => r.title.trim())
      .map((r) => ({
        id: r.id,
        title: r.title.trim(),
        current: Math.max(0, Number(r.current) || 0),
        target: Math.max(0, Number(r.target) || 1),
        unit: r.unit.trim(),
      }));

    const suspected = checkSocialOpsSecrets([
      title,
      project,
      periodLabel,
      notes,
      ...keyResults.flatMap((kr) => [kr.title, kr.unit]),
    ]);
    if (suspected) {
      setError(`安全拦截：检测到疑似敏感凭证（${suspected}），请勿录入密钥或密码。`);
      return;
    }

    const payload: Omit<SocialPlan, 'id' | 'updatedAt'> = {
      title: title.trim(),
      project: project.trim() || '个人IP',
      horizon,
      status,
      periodLabel: periodLabel.trim(),
      startDate,
      endDate,
      targetCadencePerWeek: Math.max(0, Math.round(Number(targetCadencePerWeek) || 0)),
      keyResults,
      notes: notes.trim(),
    };

    setSaving(true);
    try {
      await onSave(payload, editing?.id ?? null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存计划失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? '编辑社媒运营计划' : '新建社媒运营计划'}
      widthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <div className="rounded-md border border-rose-500/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        <div>
          <label className={LABEL_CLASS}>计划标题 *</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：小红书 30 天冷启动增长计划"
            className={INPUT_CLASS}
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={LABEL_CLASS}>归属项目</label>
            <input
              list="social-plan-projects-list"
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className={INPUT_CLASS}
            />
            <datalist id="social-plan-projects-list">
              {projectOptions.map((proj) => (
                <option key={proj} value={proj} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={LABEL_CLASS}>计划周期</label>
            <AppSelect
              ariaLabel="计划周期"
              size="md"
              fullWidth
              value={horizon}
              onChange={(v) => setHorizon(v as SocialPlanHorizon)}
              options={(Object.keys(SOCIAL_PLAN_HORIZON_META) as SocialPlanHorizon[]).map((h) => ({
                value: h,
                label: SOCIAL_PLAN_HORIZON_META[h].label,
              }))}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>状态</label>
            <AppSelect
              ariaLabel="计划状态"
              size="md"
              fullWidth
              value={status}
              onChange={(v) => setStatus(v as SocialPlanStatus)}
              options={(Object.keys(SOCIAL_PLAN_STATUS_META) as SocialPlanStatus[]).map((s) => ({
                value: s,
                label: SOCIAL_PLAN_STATUS_META[s].label,
              }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className={LABEL_CLASS}>周期标签</label>
            <input
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              placeholder="如 2026-12 / W49"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>开始日期</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>结束日期</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>每周目标篇数</label>
            <input
              type="number"
              min={0}
              value={targetCadencePerWeek}
              onChange={(e) => setTargetCadencePerWeek(e.target.value)}
              className={`${INPUT_CLASS} tabular-nums`}
            />
          </div>
        </div>

        {/* Dynamic Key Results Editor */}
        <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/55 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              关键结果（Key Results）
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setKrRows((prev) => [...prev, makeKrDraft()])}
            >
              <Plus className="h-3 w-3" />
              添加 KR
            </Button>
          </div>

          <div className="space-y-2">
            {krRows.map((row, idx) => (
              <div
                key={row.id}
                className="grid grid-cols-12 items-center gap-1.5"
              >
                <input
                  value={row.title}
                  onChange={(e) => updateKr(idx, { title: e.target.value })}
                  placeholder="指标描述，如 发布高质量图文"
                  className={`${INPUT_CLASS} col-span-5 py-1 text-xs`}
                />
                <input
                  type="number"
                  min={0}
                  value={row.current}
                  onChange={(e) => updateKr(idx, { current: e.target.value })}
                  placeholder="当前"
                  className={`${INPUT_CLASS} col-span-2 py-1 text-xs tabular-nums`}
                  aria-label="当前数值"
                />
                <input
                  type="number"
                  min={1}
                  value={row.target}
                  onChange={(e) => updateKr(idx, { target: e.target.value })}
                  placeholder="目标"
                  className={`${INPUT_CLASS} col-span-2 py-1 text-xs tabular-nums`}
                  aria-label="目标数值"
                />
                <input
                  value={row.unit}
                  onChange={(e) => updateKr(idx, { unit: e.target.value })}
                  placeholder="单位"
                  className={`${INPUT_CLASS} col-span-2 py-1 text-xs`}
                  aria-label="单位"
                />
                <button
                  type="button"
                  onClick={() => removeKr(idx)}
                  className="col-span-1 flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                  aria-label="删除 KR"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS}>策略与复盘备注</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="选题策略、分发节奏、阶段复盘重点..."
            className={INPUT_CLASS}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            {saving ? '保存中...' : editing ? '保存计划' : '创建计划'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
