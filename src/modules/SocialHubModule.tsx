import { useMemo, useState } from 'react';
import {
  Activity,
  CalendarDays,
  Plus,
  Target,
  Users,
} from 'lucide-react';
import type {
  SocialAccount,
  SocialContentStatus,
  SocialLoginApp,
  SocialOpsSnapshot,
  SocialPlan,
  SocialScheduleItem,
  VaultApp,
} from '../../shared/types';
import {
  DEFAULT_SOCIAL_PROJECTS,
  type SocialAccountDraft,
} from '../../shared/socialCatalog';
import { SOCIAL_CONTENT_NEXT_STATUS } from '../../shared/socialOps';
import { AppTabs, Button, SectionHeader } from '../components/ui';
import { SocialAccountsModule } from './SocialAccountsModule';
import { SocialPlansTab, SocialPlanModal } from './social/SocialPlansTab';
import { SocialProgressTab, type SocialHubTabId } from './social/SocialProgressTab';
import { SocialScheduleModal } from './social/SocialScheduleModal';
import { SocialScheduleTab } from './social/SocialScheduleTab';

export interface SocialHubModuleProps {
  socialOps: SocialOpsSnapshot | null;
  loadingOps?: boolean;
  accounts: SocialAccount[];
  savedProjects?: string[];
  onUpdateProjects: (next: string[]) => Promise<void>;
  onCreatePlan: (item: Omit<SocialPlan, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdatePlan: (id: string, patch: Partial<SocialPlan>) => Promise<void>;
  onDeletePlan: (id: string) => Promise<void>;
  onCreateSchedule: (item: Omit<SocialScheduleItem, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdateSchedule: (
    id: string,
    patch: Partial<SocialScheduleItem> & { syncAccountCheckin?: boolean }
  ) => Promise<void>;
  onDeleteSchedule: (id: string) => Promise<void>;
  onCreateAccount: (item: SocialAccountDraft) => Promise<void>;
  onUpdateAccount: (id: string, patch: Partial<SocialAccount>) => Promise<void>;
  onCheckinAccount: (
    id: string,
    payload?: { postedAt?: string; followers?: number | null }
  ) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onBatchUpdateAccounts: (
    ids: string[],
    patch: Partial<
      Pick<
        SocialAccount,
        'project' | 'status' | 'role' | 'loginApp' | 'loginProfile' | 'cadenceDays' | 'pinned'
      >
    >
  ) => Promise<void>;
  onBatchDeleteAccounts: (ids: string[]) => Promise<void>;
  onImportAccounts: (
    items: SocialAccountDraft[],
    skipDuplicates: boolean
  ) => Promise<{ createdCount: number; skipped: number }>;
  onOpenVault: (vault: VaultApp) => void;
  onOpenUrl: (
    url: string,
    options?: { browserApp?: SocialLoginApp; browserProfile?: string }
  ) => void;
  onNotify: (msg: string) => void;
}

export function SocialHubModule({
  socialOps,
  loadingOps = false,
  accounts,
  savedProjects,
  onUpdateProjects,
  onCreatePlan,
  onUpdatePlan,
  onDeletePlan,
  onCreateSchedule,
  onUpdateSchedule,
  onDeleteSchedule,
  onCreateAccount,
  onUpdateAccount,
  onCheckinAccount,
  onDeleteAccount,
  onBatchUpdateAccounts,
  onBatchDeleteAccounts,
  onImportAccounts,
  onOpenVault,
  onOpenUrl,
  onNotify,
}: SocialHubModuleProps) {
  const [activeTab, setActiveTab] = useState<SocialHubTabId>('progress');

  // Lifted Schedule Modal state
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<SocialScheduleItem | null>(null);
  const [schedulePrefillDate, setSchedulePrefillDate] = useState<string | undefined>(undefined);
  const [schedulePrefillStatus, setSchedulePrefillStatus] = useState<
    SocialContentStatus | undefined
  >(undefined);

  // Lifted Plan Modal state
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SocialPlan | null>(null);

  const plans = socialOps?.plans ?? [];
  const schedule = socialOps?.schedule ?? [];

  const pendingScheduleCount = useMemo(
    () =>
      schedule.filter(
        (s) => s.status === 'idea' || s.status === 'drafting' || s.status === 'ready'
      ).length,
    [schedule]
  );

  const activePlansCount = useMemo(
    () => plans.filter((p) => p.status === 'active').length,
    [plans]
  );

  const editableProjects = useMemo(
    () => (savedProjects !== undefined ? savedProjects : DEFAULT_SOCIAL_PROJECTS),
    [savedProjects]
  );

  const projectOptions = useMemo(() => {
    const set = new Set<string>(editableProjects);
    for (const acc of accounts) {
      if (acc.project.trim()) set.add(acc.project.trim());
    }
    for (const plan of plans) {
      if (plan.project.trim()) set.add(plan.project.trim());
    }
    for (const item of schedule) {
      if (item.project.trim()) set.add(item.project.trim());
    }
    return Array.from(set);
  }, [accounts, plans, schedule, editableProjects]);

  async function handleRenameProject(oldName: string, rawNewName: string) {
    const newName = rawNewName.trim();
    if (!newName || newName === oldName) return;
    const base = editableProjects.includes(oldName)
      ? editableProjects.map((p) => (p === oldName ? newName : p))
      : [...editableProjects, newName];
    await onUpdateProjects(Array.from(new Set(base)));

    const matchingAccountIds = accounts
      .filter((acc) => acc.project.trim() === oldName)
      .map((acc) => acc.id);
    if (matchingAccountIds.length > 0) {
      await onBatchUpdateAccounts(matchingAccountIds, { project: newName });
    }
    for (const plan of plans) {
      if (plan.project.trim() === oldName) {
        await onUpdatePlan(plan.id, { project: newName });
      }
    }
    for (const item of schedule) {
      if (item.project.trim() === oldName) {
        await onUpdateSchedule(item.id, { project: newName });
      }
    }
  }

  function openCreateSchedule(prefill?: { date?: string; status?: SocialContentStatus }) {
    setEditingSchedule(null);
    setSchedulePrefillDate(prefill?.date);
    setSchedulePrefillStatus(prefill?.status);
    setScheduleModalOpen(true);
  }

  function openEditSchedule(item: SocialScheduleItem) {
    setEditingSchedule(item);
    setSchedulePrefillDate(undefined);
    setSchedulePrefillStatus(undefined);
    setScheduleModalOpen(true);
  }

  function openCreatePlan() {
    setEditingPlan(null);
    setPlanModalOpen(true);
  }

  function openEditPlan(plan: SocialPlan) {
    setEditingPlan(plan);
    setPlanModalOpen(true);
  }

  async function handleAdvanceScheduleStatus(item: SocialScheduleItem) {
    const nextStatus = SOCIAL_CONTENT_NEXT_STATUS[item.status];
    if (!nextStatus) return;
    await onUpdateSchedule(item.id, {
      status: nextStatus,
      syncAccountCheckin: nextStatus === 'published',
    });
  }

  async function handleAdjustPlanKr(plan: SocialPlan, krId: string, delta: number) {
    const nextKeyResults = plan.keyResults.map((kr) =>
      kr.id === krId ? { ...kr, current: Math.max(0, kr.current + delta) } : kr
    );
    await onUpdatePlan(plan.id, { keyResults: nextKeyResults });
  }

  const tabs: Array<{
    id: SocialHubTabId;
    label: string;
    icon: typeof Activity;
    count: number | null;
  }> = [
    { id: 'progress', label: '进度监控', icon: Activity, count: null },
    {
      id: 'schedule',
      label: '排期与日程',
      icon: CalendarDays,
      count: pendingScheduleCount > 0 ? pendingScheduleCount : null,
    },
    {
      id: 'plans',
      label: '计划与目标',
      icon: Target,
      count: activePlansCount > 0 ? activePlansCount : null,
    },
    {
      id: 'accounts',
      label: '账号矩阵',
      icon: Users,
      count: accounts.length > 0 ? accounts.length : null,
    },
  ];

  return (
    <div className="space-y-4">
      <SectionHeader
        title="社媒运营中枢"
        description="统筹社媒账号资产、阶段增长计划、内容排期日程与发布进度监控"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => openCreateSchedule()}>
              <Plus className="h-3.5 w-3.5" />
              新建排期
            </Button>
            <Button variant="secondary" onClick={openCreatePlan}>
              <Plus className="h-3.5 w-3.5" />
              新建计划
            </Button>
            <Button
              variant={activeTab === 'accounts' ? 'ghost' : 'secondary'}
              onClick={() => setActiveTab(activeTab === 'accounts' ? 'progress' : 'accounts')}
            >
              <Users className="h-3.5 w-3.5" />
              {activeTab === 'accounts' ? '返回进度监控' : '切换账号矩阵'}
            </Button>
          </div>
        }
      />

      {/* 4-Tab Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <AppTabs
          ariaLabel="社媒运营模块切换"
          value={activeTab}
          onChange={(v) => setActiveTab(v as SocialHubTabId)}
          items={tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return {
              id: tab.id,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </span>
              ),
              badge:
                tab.count !== null ? (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                      active
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : undefined,
            };
          })}
        />
        {loadingOps && (
          <span className="ml-auto px-2 text-[11px] text-[var(--text-muted)]">同步中...</span>
        )}
      </div>

      {/* Tab Content */}
      {activeTab === 'progress' && (
        <SocialProgressTab
          accounts={accounts}
          plans={plans}
          schedule={schedule}
          onSwitchTab={setActiveTab}
          onCreateSchedule={(date) => openCreateSchedule({ date })}
          onEditSchedule={openEditSchedule}
          onAdvanceScheduleStatus={handleAdvanceScheduleStatus}
          onCreatePlan={openCreatePlan}
          onEditPlan={openEditPlan}
          onIncrementPlanKr={handleAdjustPlanKr}
          onCheckinAccount={(id) => onCheckinAccount(id)}
        />
      )}

      {activeTab === 'schedule' && (
        <SocialScheduleTab
          schedule={schedule}
          accounts={accounts}
          projectOptions={projectOptions}
          onOpenCreate={openCreateSchedule}
          onOpenEdit={openEditSchedule}
          onAdvanceStatus={handleAdvanceScheduleStatus}
          onDelete={onDeleteSchedule}
          onOpenUrl={(url) => onOpenUrl(url)}
        />
      )}

      {activeTab === 'plans' && (
        <SocialPlansTab
          plans={plans}
          projectOptions={projectOptions}
          onOpenCreate={openCreatePlan}
          onOpenEdit={openEditPlan}
          onAdjustKr={handleAdjustPlanKr}
          onDelete={onDeletePlan}
        />
      )}

      {activeTab === 'accounts' && (
        <SocialAccountsModule
          embedded
          accounts={accounts}
          savedProjects={savedProjects}
          onUpdateProjects={onUpdateProjects}
          onRenameProject={handleRenameProject}
          onCreate={onCreateAccount}
          onUpdate={onUpdateAccount}
          onCheckin={onCheckinAccount}
          onDelete={onDeleteAccount}
          onBatchUpdate={onBatchUpdateAccounts}
          onBatchDelete={onBatchDeleteAccounts}
          onImport={onImportAccounts}
          onOpenVault={onOpenVault}
          onOpenUrl={onOpenUrl}
          onNotify={onNotify}
        />
      )}

      {/* Lifted Modals */}
      <SocialScheduleModal
        open={scheduleModalOpen}
        editing={editingSchedule}
        prefillDate={schedulePrefillDate}
        prefillStatus={schedulePrefillStatus}
        accounts={accounts}
        projectOptions={projectOptions}
        onClose={() => setScheduleModalOpen(false)}
        onSave={async (payload, options) => {
          if (options.editingId) {
            await onUpdateSchedule(options.editingId, {
              ...payload,
              syncAccountCheckin: options.syncAccountCheckin,
            });
          } else {
            await onCreateSchedule(payload);
          }
        }}
      />

      <SocialPlanModal
        open={planModalOpen}
        editing={editingPlan}
        projectOptions={projectOptions}
        onClose={() => setPlanModalOpen(false)}
        onSave={async (payload, editingId) => {
          if (editingId) {
            await onUpdatePlan(editingId, payload);
          } else {
            await onCreatePlan(payload);
          }
        }}
      />
    </div>
  );
}
