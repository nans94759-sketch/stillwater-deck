import type { TaskPriority, TaskStatus } from '../../shared/types';

export const TASK_STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'done'];
export const ALL_TASK_STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'done', 'backlog'];
export const TASK_PRIORITY_ORDER: TaskPriority[] = ['p0', 'p1', 'p2', 'p3'];

export const TASK_STATUS_META: Record<
  TaskStatus,
  {
    label: string;
    pillClass: string;
    columnBgClass: string;
    columnBorderClass: string;
  }
> = {
  backlog: {
    label: '待排期',
    pillClass:
      'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    columnBgClass:
      'bg-slate-100/65 dark:bg-slate-900/40',
    columnBorderClass:
      'border-slate-200/90 dark:border-slate-800',
  },
  todo: {
    label: '未开始',
    pillClass:
      'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
    columnBgClass:
      'bg-sky-50/70 dark:bg-sky-950/20',
    columnBorderClass:
      'border-sky-200/70 dark:border-sky-900/50',
  },
  in_progress: {
    label: '进行中',
    pillClass:
      'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    columnBgClass:
      'bg-orange-50/65 dark:bg-orange-950/20',
    columnBorderClass:
      'border-orange-200/70 dark:border-orange-900/50',
  },
  done: {
    label: '完成',
    pillClass:
      'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
    columnBgClass:
      'bg-indigo-50/55 dark:bg-indigo-950/20',
    columnBorderClass:
      'border-indigo-200/70 dark:border-indigo-900/50',
  },
};

export const TASK_PRIORITY_META: Record<
  TaskPriority,
  {
    label: string;
    shortLabel: string;
    pillClass: string;
    groupPillClass: string;
  }
> = {
  p0: {
    label: '重要且紧急',
    shortLabel: '重要且紧急',
    pillClass:
      'bg-amber-100/95 text-amber-900 dark:bg-amber-900/55 dark:text-amber-200',
    groupPillClass:
      'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200',
  },
  p1: {
    label: '重要不紧急',
    shortLabel: '重要不紧急',
    pillClass:
      'bg-emerald-100/90 text-emerald-900 dark:bg-emerald-900/55 dark:text-emerald-200',
    groupPillClass:
      'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200',
  },
  p2: {
    label: '紧急不重要',
    shortLabel: '紧急不重要',
    pillClass:
      'bg-rose-100/90 text-rose-900 dark:bg-rose-900/55 dark:text-rose-200',
    groupPillClass:
      'bg-rose-100 text-rose-900 dark:bg-rose-900/60 dark:text-rose-200',
  },
  p3: {
    label: '不紧急且不重要',
    shortLabel: '不紧急不重要',
    pillClass:
      'bg-purple-100/90 text-purple-900 dark:bg-purple-900/55 dark:text-purple-200',
    groupPillClass:
      'bg-purple-100 text-purple-900 dark:bg-purple-900/60 dark:text-purple-200',
  },
};

export const DEFAULT_TASK_TYPES = ['内容', '商业', '产品、功能', '技术', '个人'];

export function getTaskTypePillClass(tag: string): string {
  const t = tag.trim();
  if (t.includes('内容') || t.includes('课程') || t.includes('教研')) {
    return 'bg-orange-100/80 text-orange-900 dark:bg-orange-950/60 dark:text-orange-200';
  }
  if (t.includes('商业') || t.includes('增长') || t.includes('运营')) {
    return 'bg-blue-100/85 text-blue-900 dark:bg-blue-950/65 dark:text-blue-200';
  }
  if (t.includes('产品') || t.includes('功能') || t.includes('设计')) {
    return 'bg-pink-100/85 text-pink-900 dark:bg-pink-950/60 dark:text-pink-200';
  }
  if (t.includes('技术') || t.includes('开发') || t.includes('AI')) {
    return 'bg-teal-100/85 text-teal-900 dark:bg-teal-950/60 dark:text-teal-200';
  }
  return 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
}
