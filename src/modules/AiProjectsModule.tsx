import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  FolderKanban,
  FolderOpen,
  GitBranch,
  Layers,
  LayoutGrid,
  LayoutList,
  Lightbulb,
  ListChecks,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Radar,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AgentSourceColor,
  AiDiscoveredProject,
  AiIntegrationStatus,
  AiProjectDomainCategory,
  AiProjectSourceSummary,
  AiProjectStage,
  AiProjectSuggestion,
  AiProjectSummary,
  AiProjectsSnapshot,
  AiSourceTool,
  DeepSeekModelId,
  ProjectProgress,
  TaskPriority,
} from '../../shared/types';
import { AiOrganizeModal } from '../components/AiOrganizeModal';
import {
  AppCheckbox,
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppTabs,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  Modal,
  ProgressBar,
  SectionHeader,
} from '../components/ui';

type SortOption = 'recent' | 'conversations' | 'summarized' | 'tracked' | 'name';
type DensityMode = 'compact' | 'card';

const DEFAULT_AI_PROJECT_CATEGORIES: AiProjectDomainCategory[] = [
  'AI 与自动化',
  '工程开发',
  '内容与文档',
  '调研与实验',
  '综合工作区',
];

const DEFAULT_CATEGORY_STYLE = {
  short: '综合',
  dotClass: 'bg-slate-400',
  badgeClass:
    'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]',
};

const CATEGORY_META: Record<
  string,
  { short: string; dotClass: string; badgeClass: string }
> = {
  'AI 效率与个人中枢': {
    short: 'AI 中枢',
    dotClass: 'bg-indigo-500',
    badgeClass:
      'bg-indigo-500/10 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300 border border-indigo-500/20',
  },
  '音视频与视觉创作': {
    short: '音视频视觉',
    dotClass: 'bg-violet-500',
    badgeClass:
      'bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300 border border-violet-500/20',
  },
  '社媒增长与创业培训': {
    short: '社媒增长',
    dotClass: 'bg-amber-500',
    badgeClass:
      'bg-amber-500/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300 border border-amber-500/20',
  },
  '其它与实验探索': {
    short: '其它实验',
    dotClass: 'bg-slate-400',
    badgeClass:
      'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]',
  },
  '工程开发': {
    short: '工程开发',
    dotClass: 'bg-sky-500',
    badgeClass:
      'bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300 border border-sky-500/20',
  },
  'AI 与自动化': {
    short: 'AI 自动化',
    dotClass: 'bg-indigo-500',
    badgeClass:
      'bg-indigo-500/10 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300 border border-indigo-500/20',
  },
  '内容与文档': {
    short: '内容文档',
    dotClass: 'bg-violet-500',
    badgeClass:
      'bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300 border border-violet-500/20',
  },
  '调研与实验': {
    short: '调研实验',
    dotClass: 'bg-amber-500',
    badgeClass:
      'bg-amber-500/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300 border border-amber-500/20',
  },
  '综合工作区': {
    short: '综合工作区',
    dotClass: 'bg-slate-400',
    badgeClass:
      'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]',
  },
};

function getCategoryMeta(cat: string): { short: string; dotClass: string; badgeClass: string } {
  return (
    CATEGORY_META[cat] ?? {
      ...DEFAULT_CATEGORY_STYLE,
      short: cat.slice(0, 8),
    }
  );
}

function inferClientFallbackCategory(proj: AiDiscoveredProject): AiProjectDomainCategory {
  if (proj.category && proj.category.trim()) {
    return proj.category;
  }
  const parts = proj.path.split('/').filter(Boolean);
  const parent = parts.length >= 2 ? parts[parts.length - 2] : '';
  const nameAndBase = `${proj.name} ${parent}`.toLowerCase();
  const fullText = `${proj.name} ${proj.path} ${proj.latestSummary || ''}`.toLowerCase();

  if (
    /ai|agent|skill|mcp|codex|claude|antigravity|llm|gpt|deepseek|ollama|automation|工作流|自动化/i.test(
      nameAndBase
    )
  ) {
    return 'AI 与自动化';
  }
  if (
    /doc|docs|wiki|blog|note|notes|content|media|video|design|figma|文档|笔记|知识库|内容|设计|视频|音频/i.test(
      nameAndBase
    )
  ) {
    return '内容与文档';
  }
  if (/research|experiment|demo|sandbox|test|bench|eval|playground|实验|调研|原型|脚本/i.test(fullText)) {
    return '调研与实验';
  }
  if (
    /app|web|server|client|api|sdk|cli|desktop|tauri|react|next|vite|node|python|rust|go|swift|android|ios|工程|前端|后端/i.test(
      nameAndBase
    )
  ) {
    return '工程开发';
  }
  return '综合工作区';
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return '未知时间';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function formatScanTime(iso?: string): string {
  if (!iso) return '尚未扫描';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${h}:${min}`;
}

function compactHomePath(fullPath: string): string {
  return fullPath.replace(/^\/Users\/[^/]+/, '~');
}

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

const SOURCE_COLOR_PILL: Record<AgentSourceColor, string> = {
  indigo:
    'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300 border border-indigo-500/20',
  emerald:
    'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300 border border-emerald-500/20',
  amber:
    'bg-amber-500/12 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300 border border-amber-500/20',
  sky:
    'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300 border border-sky-500/20',
  rose:
    'bg-rose-500/12 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300 border border-rose-500/20',
  violet:
    'bg-violet-500/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300 border border-violet-500/20',
  slate:
    'bg-slate-500/12 text-slate-700 dark:bg-slate-400/15 dark:text-slate-300 border border-slate-500/20',
};

const SOURCE_META: Record<
  string,
  { label: string; short: string; pillClass: string }
> = {
  antigravity: {
    label: 'Antigravity',
    short: 'AG',
    pillClass: SOURCE_COLOR_PILL.indigo,
  },
  codex: {
    label: 'Codex',
    short: 'Codex',
    pillClass: SOURCE_COLOR_PILL.emerald,
  },
  claude: {
    label: 'Claude Code',
    short: 'Claude',
    pillClass: SOURCE_COLOR_PILL.amber,
  },
  cursor: {
    label: 'Cursor',
    short: 'Cursor',
    pillClass: SOURCE_COLOR_PILL.sky,
  },
  workbuddy: {
    label: 'WorkBuddy',
    short: 'WorkBuddy',
    pillClass: SOURCE_COLOR_PILL.violet,
  },
  openclaw: {
    label: 'OpenClaw',
    short: 'OpenClaw',
    pillClass: SOURCE_COLOR_PILL.rose,
  },
};

function getSourceMeta(
  sourceId: string,
  sources?: AiProjectSourceSummary[]
): { label: string; short: string; pillClass: string } {
  const fromSnap = sources?.find((s) => s.id === sourceId);
  if (fromSnap) {
    return {
      label: fromSnap.label,
      short: SOURCE_META[sourceId]?.short || fromSnap.label.slice(0, 10),
      pillClass: SOURCE_COLOR_PILL[fromSnap.color] ?? SOURCE_COLOR_PILL.slate,
    };
  }
  return (
    SOURCE_META[sourceId] ?? {
      label: sourceId,
      short: sourceId.slice(0, 10),
      pillClass: SOURCE_COLOR_PILL.slate,
    }
  );
}

const STAGE_TONE: Record<AiProjectStage, 'success' | 'accent' | 'neutral'> = {
  active: 'success',
  recent: 'accent',
  dormant: 'neutral',
};

export function AiProjectsModule({
  snapshot,
  loading,
  trackedProjects,
  pinnedPaths,
  hiddenPaths,
  savedCategories,
  categoryOverrides,
  onUpdateCategories,
  summaries,
  aiStatus,
  onTogglePin,
  onToggleHide,
  onChangeCategory,
  onSummarizeProject,
  onAddSuggestionToTask,
  onRefresh,
  onAdoptProject,
  onOpenPath,
  onOpenProgressModule,
  onOpenSettings,
  onOpenAiSettings,
  onApplyOrganize,
}: {
  snapshot: AiProjectsSnapshot | null;
  loading: boolean;
  trackedProjects: ProjectProgress[];
  pinnedPaths: string[];
  hiddenPaths: string[];
  savedCategories?: string[];
  categoryOverrides: Record<string, AiProjectDomainCategory>;
  onUpdateCategories?: (next: string[]) => Promise<void>;
  summaries: Record<string, AiProjectSummary>;
  aiStatus: AiIntegrationStatus | null;
  onTogglePin: (projectPath: string, projectName: string) => Promise<void>;
  onToggleHide: (projectPath: string, projectName: string) => Promise<void>;
  onChangeCategory: (
    projectPath: string,
    projectName: string,
    category: AiProjectDomainCategory
  ) => Promise<void>;
  onSummarizeProject: (projectPath: string, model: DeepSeekModelId) => Promise<void>;
  onAddSuggestionToTask: (payload: {
    title: string;
    notes: string;
    priority: TaskPriority;
    projectId: string;
  }) => Promise<void>;
  onRefresh: () => Promise<void>;
  onAdoptProject: (project: AiDiscoveredProject) => Promise<void>;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onOpenProgressModule: () => void;
  onOpenSettings?: () => void;
  onOpenAiSettings?: () => void;
  onApplyOrganize?: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | 'pinned' | AiProjectStage>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | AiSourceTool>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AiProjectDomainCategory>('all');
  const [sortBy, setSortBy] = useState<SortOption>('recent');
  const [density, setDensity] = useState<DensityMode>('compact');
  const [groupByCategory, setGroupByCategory] = useState(true);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [deepOnly, setDeepOnly] = useState(false);
  const [hideMissingDisk, setHideMissingDisk] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [showScratch, setShowScratch] = useState(false);
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [expandedConvIds, setExpandedConvIds] = useState<Record<string, boolean>>({});
  const [adoptingId, setAdoptingId] = useState<string | null>(null);
  const [aiModel, setAiModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [summarizingPath, setSummarizingPath] = useState<string | null>(null);
  const [collapsedSummaryPaths, setCollapsedSummaryPaths] = useState<Record<string, boolean>>({});
  const [addedSuggestions, setAddedSuggestions] = useState<Record<string, boolean>>({});
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [editingCategoryName, setEditingCategoryName] = useState<string | null>(null);
  const [renameCategoryDraft, setRenameCategoryDraft] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [organizeOpen, setOrganizeOpen] = useState(false);

  const trackedByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of trackedProjects) {
      const normalized = (p.workspacePath || '').trim().replace(/\/+$/, '');
      if (normalized) map.set(normalized, p.id);
    }
    return map;
  }, [trackedProjects]);

  const pinnedSet = useMemo(
    () => new Set(pinnedPaths.map((p) => p.trim().replace(/\/+$/, ''))),
    [pinnedPaths]
  );

  const hiddenSet = useMemo(
    () => new Set(hiddenPaths.map((p) => p.trim().replace(/\/+$/, ''))),
    [hiddenPaths]
  );

  const trackedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const p of trackedProjects) {
      const normalized = (p.workspacePath || '').trim().replace(/\/+$/, '');
      if (normalized) set.add(normalized);
    }
    return set;
  }, [trackedProjects]);

  const allProjects = snapshot?.projects ?? [];

  const resolvedCategoryMap = useMemo(() => {
    const map = new Map<string, AiProjectDomainCategory>();
    for (const p of allProjects) {
      const normalized = p.path.replace(/\/+$/, '');
      const override = categoryOverrides[normalized] || categoryOverrides[p.path];
      map.set(p.id, override || inferClientFallbackCategory(p));
    }
    return map;
  }, [allProjects, categoryOverrides]);

  const scratchCount = useMemo(
    () => allProjects.filter((p) => p.isScratch).length,
    [allProjects]
  );
  const pinnedCount = useMemo(
    () => allProjects.filter((p) => pinnedSet.has(p.path.replace(/\/+$/, ''))).length,
    [allProjects, pinnedSet]
  );
  const hiddenCount = useMemo(
    () => allProjects.filter((p) => hiddenSet.has(p.path.replace(/\/+$/, ''))).length,
    [allProjects, hiddenSet]
  );
  const missingDiskCount = useMemo(
    () => allProjects.filter((p) => !p.isScratch && !p.existsOnDisk).length,
    [allProjects]
  );

  // Base filtered list (everything EXCEPT categoryFilter, so category pill counts stay accurate)
  const baseFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allProjects.filter((p) => {
      const normalized = p.path.replace(/\/+$/, '');
      const isPinned = pinnedSet.has(normalized);
      const isHidden = hiddenSet.has(normalized);
      if (!showHidden && isHidden) return false;
      if (!showScratch && p.isScratch && !isPinned) return false;
      if (deepOnly && p.totalConversations < 3 && !isPinned) return false;
      if (hideMissingDisk && !p.existsOnDisk && !isPinned) return false;
      if (stageFilter === 'pinned' && !isPinned) return false;
      if (stageFilter !== 'all' && stageFilter !== 'pinned' && p.stage !== stageFilter) return false;
      if (sourceFilter !== 'all' && (p.countsBySource[sourceFilter] ?? 0) === 0) return false;
      if (!q) return true;
      const cat = resolvedCategoryMap.get(p.id) || '其它与实验探索';
      return (
        p.name.toLowerCase().includes(q) ||
        p.path.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        p.latestSummary.toLowerCase().includes(q) ||
        (p.git?.lastCommitSubject || '').toLowerCase().includes(q) ||
        p.recentConversations.some((c) => c.title.toLowerCase().includes(q))
      );
    });
  }, [
    allProjects,
    query,
    stageFilter,
    sourceFilter,
    showScratch,
    showHidden,
    deepOnly,
    hideMissingDisk,
    pinnedSet,
    hiddenSet,
    resolvedCategoryMap,
  ]);

  const editableCategories = useMemo(
    () => (savedCategories !== undefined ? savedCategories : DEFAULT_AI_PROJECT_CATEGORIES),
    [savedCategories]
  );

  const visibleCategories = useMemo(() => {
    const present = new Set<string>();
    for (const p of allProjects) {
      const cat = resolvedCategoryMap.get(p.id);
      if (cat) present.add(cat);
    }
    const ordered: string[] = [];
    for (const c of editableCategories) {
      if (c.trim() && !ordered.includes(c.trim())) ordered.push(c.trim());
    }
    for (const c of present) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered.length > 0 ? ordered : editableCategories;
  }, [allProjects, resolvedCategoryMap, editableCategories]);

  async function handleAddCategoryName() {
    const clean = newCategoryDraft.trim();
    if (!clean || !onUpdateCategories) return;
    setCategoryBusy(true);
    try {
      if (!editableCategories.includes(clean)) {
        await onUpdateCategories([...editableCategories, clean]);
      }
      setNewCategoryDraft('');
    } finally {
      setCategoryBusy(false);
    }
  }

  async function handleConfirmRenameCategory(oldName: string) {
    const clean = renameCategoryDraft.trim();
    if (!clean || clean === oldName || !onUpdateCategories) {
      setEditingCategoryName(null);
      return;
    }
    setCategoryBusy(true);
    try {
      const next = editableCategories.includes(oldName)
        ? editableCategories.map((c) => (c === oldName ? clean : c))
        : [...editableCategories, clean];
      await onUpdateCategories(Array.from(new Set(next)));
      for (const p of allProjects) {
        if (resolvedCategoryMap.get(p.id) === oldName) {
          await onChangeCategory(p.path, p.name, clean);
        }
      }
      if (categoryFilter === oldName) setCategoryFilter(clean);
      setEditingCategoryName(null);
    } finally {
      setCategoryBusy(false);
    }
  }

  async function handleDeleteCategoryName(name: string) {
    if (!onUpdateCategories) return;
    setCategoryBusy(true);
    try {
      const next = editableCategories.filter((c) => c !== name);
      await onUpdateCategories(next);
      if (categoryFilter === name) setCategoryFilter('all');
    } finally {
      setCategoryBusy(false);
    }
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of visibleCategories) counts[c] = 0;
    for (const p of baseFiltered) {
      const cat = resolvedCategoryMap.get(p.id) || visibleCategories[visibleCategories.length - 1] || '其它与实验探索';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [baseFiltered, resolvedCategoryMap, visibleCategories]);

  const filtered = useMemo(() => {
    const list =
      categoryFilter === 'all'
        ? baseFiltered
        : baseFiltered.filter((p) => resolvedCategoryMap.get(p.id) === categoryFilter);

    return [...list].sort((a, b) => {
      const aNorm = a.path.replace(/\/+$/, '');
      const bNorm = b.path.replace(/\/+$/, '');
      const aPin = pinnedSet.has(aNorm) ? 1 : 0;
      const bPin = pinnedSet.has(bNorm) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;

      if (sortBy === 'conversations') {
        if (b.totalConversations !== a.totalConversations) {
          return b.totalConversations - a.totalConversations;
        }
        return parseIsoMs(b.lastActiveAt) - parseIsoMs(a.lastActiveAt);
      }

      if (sortBy === 'summarized') {
        const aSum = summaries[a.path] || summaries[aNorm] ? 1 : 0;
        const bSum = summaries[b.path] || summaries[bNorm] ? 1 : 0;
        if (aSum !== bSum) return bSum - aSum;
        return parseIsoMs(b.lastActiveAt) - parseIsoMs(a.lastActiveAt);
      }

      if (sortBy === 'tracked') {
        const aTracked = trackedPaths.has(aNorm) ? 1 : 0;
        const bTracked = trackedPaths.has(bNorm) ? 1 : 0;
        if (aTracked !== bTracked) return bTracked - aTracked;
        return parseIsoMs(b.lastActiveAt) - parseIsoMs(a.lastActiveAt);
      }

      if (sortBy === 'name') {
        return a.name.localeCompare(b.name, 'zh-Hans-CN');
      }

      // default: recent
      const diff = parseIsoMs(b.lastActiveAt) - parseIsoMs(a.lastActiveAt);
      if (diff !== 0) return diff;
      return b.totalConversations - a.totalConversations;
    });
  }, [baseFiltered, categoryFilter, resolvedCategoryMap, pinnedSet, sortBy, summaries, trackedPaths]);

  const groupedSections = useMemo(() => {
    if (!groupByCategory || categoryFilter !== 'all') return null;

    const pinnedItems: AiDiscoveredProject[] = [];
    const buckets = new Map<AiProjectDomainCategory, AiDiscoveredProject[]>();
    for (const cat of visibleCategories) buckets.set(cat, []);

    for (const p of filtered) {
      const norm = p.path.replace(/\/+$/, '');
      if (pinnedSet.has(norm)) {
        pinnedItems.push(p);
      } else {
        const cat = resolvedCategoryMap.get(p.id) || visibleCategories[visibleCategories.length - 1] || '其它与实验探索';
        if (!buckets.has(cat)) buckets.set(cat, []);
        buckets.get(cat)!.push(p);
      }
    }

    const sections: Array<{
      key: string;
      title: string;
      dotClass: string;
      items: AiDiscoveredProject[];
      activeCount: number;
    }> = [];

    if (pinnedItems.length > 0) {
      sections.push({
        key: '__pinned__',
        title: '已置顶项目',
        dotClass: 'bg-[var(--accent)]',
        items: pinnedItems,
        activeCount: pinnedItems.filter((p) => p.stage === 'active').length,
      });
    }

    for (const cat of buckets.keys()) {
      const items = buckets.get(cat) ?? [];
      if (items.length === 0) continue;
      sections.push({
        key: cat,
        title: cat,
        dotClass: getCategoryMeta(cat).dotClass,
        items,
        activeCount: items.filter((p) => p.stage === 'active').length,
      });
    }
    return sections;
  }, [groupByCategory, categoryFilter, filtered, pinnedSet, resolvedCategoryMap, visibleCategories]);

  const activeSources = useMemo(() => {
    if (snapshot?.sources && snapshot.sources.length > 0) {
      return snapshot.sources.filter((s) => s.count > 0 || s.available);
    }
    const keys = new Set<string>(['antigravity', 'codex', 'claude']);
    for (const p of allProjects) {
      for (const [k, v] of Object.entries(p.countsBySource || {})) {
        if (v > 0) keys.add(k);
      }
    }
    return Array.from(keys).map((id) => ({
      id,
      label: getSourceMeta(id).label,
      color: 'slate' as AgentSourceColor,
      available: Boolean(snapshot?.sourcesAvailable?.[id]),
      count:
        id === 'antigravity'
          ? snapshot?.totals.antigravityConversations ?? 0
          : id === 'codex'
            ? snapshot?.totals.codexThreads ?? 0
            : id === 'claude'
              ? snapshot?.totals.claudeSessions ?? 0
              : 0,
    }));
  }, [snapshot, allProjects]);

  const totalConversations =
    snapshot?.totals.totalConversations ??
    (snapshot?.totals.antigravityConversations ?? 0) +
      (snapshot?.totals.codexThreads ?? 0) +
      (snapshot?.totals.claudeSessions ?? 0);

  async function handleAdopt(proj: AiDiscoveredProject) {
    setAdoptingId(proj.id);
    try {
      const resolvedCat = resolvedCategoryMap.get(proj.id) || proj.category;
      await onAdoptProject({ ...proj, category: resolvedCat });
    } finally {
      setAdoptingId(null);
    }
  }

  async function handleSummarize(proj: AiDiscoveredProject) {
    if (summarizingPath) return;
    setSummarizingPath(proj.path);
    try {
      await onSummarizeProject(proj.path, aiModel);
      setCollapsedSummaryPaths((prev) => ({ ...prev, [proj.path]: false }));
      setExpandedRowIds((prev) => ({ ...prev, [proj.id]: true }));
    } finally {
      setSummarizingPath(null);
    }
  }

  async function handleSuggestionTask(proj: AiDiscoveredProject, suggestion: AiProjectSuggestion) {
    const key = `${proj.path}::${suggestion.title}`;
    const normalized = proj.path.replace(/\/+$/, '');
    await onAddSuggestionToTask({
      title: suggestion.title,
      notes: `来自 AI 项目雷达「${proj.name}」建议：${suggestion.detail}`,
      priority: suggestion.priority,
      projectId: trackedByPath.get(normalized) || '',
    });
    setAddedSuggestions((prev) => ({ ...prev, [key]: true }));
  }

  function renderProjectDetailsBody(proj: AiDiscoveredProject) {
    const normalizedPath = proj.path.replace(/\/+$/, '');
    const isConvExpanded = Boolean(expandedConvIds[proj.id]);
    const visibleConvs = isConvExpanded
      ? proj.recentConversations
      : proj.recentConversations.slice(0, 3);
    const aiSummary = summaries[proj.path] || summaries[normalizedPath];
    const summaryCollapsed = Boolean(collapsedSummaryPaths[proj.path]);

    return (
      <div className="space-y-3">
        {/* Source Pills + Latest Summary */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {Object.entries(proj.countsBySource)
            .filter(([, count]) => count > 0)
            .map(([tool, count]) => {
              const meta = getSourceMeta(tool, snapshot?.sources);
              return (
                <span
                  key={tool}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums ${meta.pillClass}`}
                >
                  {meta.label} {count}
                </span>
              );
            })}
          {proj.latestSummary && (
            <span className="text-xs text-[var(--text-secondary)] truncate max-w-full">
              近期焦点：{proj.latestSummary}
            </span>
          )}
        </div>

        {/* AI Project Advisor Summary Panel */}
        {aiSummary && (
          <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)]/30 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setCollapsedSummaryPaths((prev) => ({
                    ...prev,
                    [proj.path]: !summaryCollapsed,
                  }))
                }
                className="inline-flex items-center gap-1.5 text-left text-xs font-semibold text-[var(--accent)] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>AI 参谋总结 · {aiSummary.headline}</span>
                {summaryCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
              <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                {aiSummary.model} · {aiSummary.usage.totalTokens} tokens（≈¥
                {aiSummary.usage.estimatedCostRmb.toFixed(4)}）·{' '}
                {formatRelativeTime(aiSummary.generatedAt)}
              </span>
            </div>

            {!summaryCollapsed && (
              <div className="space-y-2.5 pt-1">
                {aiSummary.currentStatus && (
                  <p className="text-xs leading-5 text-[var(--text-primary)]">
                    {aiSummary.currentStatus}
                  </p>
                )}

                {aiSummary.recentWork.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      最近做了什么
                    </div>
                    <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                      {aiSummary.recentWork.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-[var(--accent)]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiSummary.risks.length > 0 && (
                  <div className="rounded-md border border-amber-500/25 bg-amber-500/8 px-2.5 py-2 space-y-1">
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3" />
                      需留意卡点 / 风险
                    </div>
                    <ul className="space-y-0.5 text-xs text-amber-900/85 dark:text-amber-200/90">
                      {aiSummary.risks.map((r, idx) => (
                        <li key={idx}>• {r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiSummary.suggestions.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                      <Lightbulb className="h-3 w-3 text-amber-500" />
                      下一步建议（可一键转任务）
                    </div>
                    <div className="space-y-1.5">
                      {aiSummary.suggestions.map((sug, idx) => {
                        const sugKey = `${proj.path}::${sug.title}`;
                        const added = Boolean(addedSuggestions[sugKey]);
                        return (
                          <div
                            key={idx}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-[var(--text-primary)]">
                                {sug.title}
                              </div>
                              {sug.detail && (
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {sug.detail}
                                </div>
                              )}
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={added}
                              onClick={() => void handleSuggestionTask(proj, sug)}
                            >
                              <Plus className="h-3 w-3" />
                              {added ? '已转入任务' : '转入任务'}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Progress Evidence Row: Checklist + Git */}
        {(proj.checklist || proj.git) && (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {proj.checklist && (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                    <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" />
                    任务清单进度（{proj.checklist.sourceFile}）
                  </span>
                  <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                    {proj.checklist.done}/{proj.checklist.total} ({proj.checklist.percent}%)
                  </span>
                </div>
                <ProgressBar
                  value={proj.checklist.percent}
                  tone={proj.checklist.percent === 100 ? 'success' : 'accent'}
                />
              </div>
            )}

            {proj.git && (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60 px-3 py-2.5 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                    <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span className="font-mono">{proj.git.branch}</span>
                    {proj.git.lastCommitHash && (
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        #{proj.git.lastCommitHash}
                      </span>
                    )}
                  </span>
                  <Badge tone={proj.git.dirtyCount > 0 ? 'warning' : 'success'}>
                    {proj.git.dirtyCount > 0
                      ? `${proj.git.dirtyCount} 个未提交改动`
                      : '工作区干净'}
                  </Badge>
                </div>
                {proj.git.lastCommitSubject && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="truncate" title={proj.git.lastCommitSubject}>
                      最近提交：{proj.git.lastCommitSubject}
                    </span>
                    {proj.git.lastCommitDate && (
                      <span className="shrink-0 tabular-nums">
                        {formatRelativeTime(proj.git.lastCommitDate)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Recent Conversations Trail */}
        {proj.recentConversations.length > 0 && (
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/40 divide-y divide-[var(--border-default)]">
            {visibleConvs.map((conv) => (
              <div
                key={`${conv.source}-${conv.id}`}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${getSourceMeta(conv.source, snapshot?.sources).pillClass}`}
                  >
                    {getSourceMeta(conv.source, snapshot?.sources).short}
                  </span>
                  <span className="truncate text-[var(--text-primary)]" title={conv.title}>
                    {conv.title}
                  </span>
                  {conv.hasPlan && (
                    <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                      方案
                    </span>
                  )}
                  {conv.hasWalkthrough && (
                    <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                      总结
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {typeof conv.stepCount === 'number' && conv.stepCount > 0 && (
                    <span className="hidden sm:inline">{conv.stepCount} 步</span>
                  )}
                  <span>{formatRelativeTime(conv.updatedAt)}</span>
                </div>
              </div>
            ))}

            {proj.recentConversations.length > 3 && (
              <button
                type="button"
                onClick={() =>
                  setExpandedConvIds((prev) => ({ ...prev, [proj.id]: !prev[proj.id] }))
                }
                className="flex w-full items-center justify-center gap-1 py-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {isConvExpanded ? (
                  <>
                    收起对话轨迹
                    <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    展开全部近期对话（共 {proj.recentConversations.length} 条）
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderProjectCard(proj: AiDiscoveredProject) {
    const normalizedPath = proj.path.replace(/\/+$/, '');
    const isPinned = pinnedSet.has(normalizedPath);
    const isHidden = hiddenSet.has(normalizedPath);
    const isTracked = trackedPaths.has(normalizedPath);
    const aiSummary = summaries[proj.path] || summaries[normalizedPath];
    const isSummarizing = summarizingPath === proj.path;
    const category = resolvedCategoryMap.get(proj.id) || '其它与实验探索';

    return (
      <Card
        key={proj.id}
        className={`p-4 space-y-3 ${
          isPinned ? 'border-[var(--accent-border)] ring-1 ring-[var(--accent-soft)]' : ''
        } ${isHidden ? 'opacity-70' : ''}`}
      >
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {isPinned && (
                <Badge tone="accent">
                  <Pin className="h-3 w-3" />
                  置顶
                </Badge>
              )}
              <h2 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] break-words">
                {proj.name}
              </h2>
              <Badge tone={STAGE_TONE[proj.stage]}>{proj.stageLabel}</Badge>
              <AppSelect
                ariaLabel={`修改「${proj.name}」的业务分类`}
                size="xs"
                stopPropagation
                value={category}
                onChange={(v) =>
                  void onChangeCategory(proj.path, proj.name, v as AiProjectDomainCategory)
                }
                triggerClassName={`min-h-6 rounded-md border-0 px-2 py-0.5 text-[11px] font-medium ${getCategoryMeta(category).badgeClass}`}
                options={visibleCategories.map((c) => ({ value: c, label: c }))}
              />
              {proj.isScratch && <Badge tone="warning">零散/临时</Badge>}
              {isHidden && <Badge tone="neutral">已隐藏</Badge>}
              {!proj.existsOnDisk && <Badge tone="neutral">目录已不在本机</Badge>}
              {proj.artifacts.plans > 0 && (
                <Badge tone="neutral">
                  <Sparkles className="h-3 w-3" />
                  方案 {proj.artifacts.plans}
                </Badge>
              )}
              {proj.artifacts.walkthroughs > 0 && (
                <Badge tone="neutral">
                  <FileCheck2 className="h-3 w-3" />
                  交付总结 {proj.artifacts.walkthroughs}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
              <span
                className="font-mono text-[11px] text-[var(--text-secondary)] truncate max-w-full"
                title={proj.path}
              >
                {compactHomePath(proj.path)}
              </span>
              <span>· 最近推进：{formatRelativeTime(proj.lastActiveAt)}</span>
              <span className="tabular-nums">· 共 {proj.totalConversations} 次对话</span>
            </div>
          </div>

          {/* Action Cluster */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleSummarize(proj)}
              disabled={Boolean(summarizingPath) || !aiStatus?.deepseekConfigured}
              title={
                aiStatus?.deepseekConfigured
                  ? `调用 ${aiModel} 结合三端对话、产物与 Git 记录总结最近进展并给建议`
                  : '请先在 .env.local 配置 DEEPSEEK_API_KEY'
              }
            >
              <Sparkles className={`h-3.5 w-3.5 ${isSummarizing ? 'animate-spin' : ''}`} />
              {isSummarizing ? '总结中...' : aiSummary ? '重新总结' : 'AI 总结'}
            </Button>
            <Button
              variant={isPinned ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => void onTogglePin(proj.path, proj.name)}
              title={isPinned ? '取消置顶该项目' : '置顶该项目到列表最前'}
            >
              {isPinned ? (
                <>
                  <PinOff className="h-3.5 w-3.5 text-[var(--accent)]" />
                  取消置顶
                </>
              ) : (
                <>
                  <Pin className="h-3.5 w-3.5" />
                  置顶
                </>
              )}
            </Button>
            {proj.existsOnDisk && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenPath(proj.path, false)}
                title="在访达中打开项目目录"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                目录
              </Button>
            )}
            {isTracked ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenProgressModule}
                title="该项目已在「项目进度」中持续追踪，点击跳转"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
                已纳入进度
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleAdopt(proj)}
                disabled={adoptingId === proj.id}
                title="一键导入到「项目进度」进行里程碑与任务追踪"
              >
                <Plus className="h-3.5 w-3.5" />
                {adoptingId === proj.id ? '导入中...' : '纳入项目进度'}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void onToggleHide(proj.path, proj.name)}
              title={isHidden ? '恢复显示该项目' : '隐藏该项目（不再默认出现在列表）'}
            >
              {isHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>

        {renderProjectDetailsBody(proj)}
      </Card>
    );
  }

  function renderCompactList(items: AiDiscoveredProject[]) {
    return (
      <Card className="overflow-hidden divide-y divide-[var(--border-default)]">
        {items.map((proj) => {
          const normalizedPath = proj.path.replace(/\/+$/, '');
          const isPinned = pinnedSet.has(normalizedPath);
          const isHidden = hiddenSet.has(normalizedPath);
          const isTracked = trackedPaths.has(normalizedPath);
          const aiSummary = summaries[proj.path] || summaries[normalizedPath];
          const isSummarizing = summarizingPath === proj.path;
          const isRowExpanded = Boolean(expandedRowIds[proj.id]);
          const category = resolvedCategoryMap.get(proj.id) || '其它与实验探索';

          return (
            <div
              key={proj.id}
              className={`${isPinned ? 'bg-[var(--accent-soft)]/15' : ''} ${
                isHidden ? 'opacity-70' : ''
              }`}
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() =>
                  setExpandedRowIds((prev) => ({ ...prev, [proj.id]: !prev[proj.id] }))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setExpandedRowIds((prev) => ({ ...prev, [proj.id]: !prev[proj.id] }));
                  }
                }}
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-2.5 hover:bg-[var(--bg-subtle)]/60 transition-colors cursor-pointer"
              >
                <span className="text-[var(--text-muted)] shrink-0">
                  {isRowExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </span>

                {/* Main title + badges */}
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {isPinned && (
                    <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" aria-label="已置顶" />
                  )}
                  <span className="font-medium text-sm text-[var(--text-primary)] truncate">
                    {proj.name}
                  </span>
                  <Badge tone={STAGE_TONE[proj.stage]}>{proj.stageLabel}</Badge>
                  {aiSummary && (
                    <span
                      className="hidden sm:inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] shrink-0"
                      title={`AI 总结：${aiSummary.headline}`}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      已总结
                    </span>
                  )}
                  {isTracked && (
                    <span className="hidden sm:inline-flex items-center gap-0.5 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      已纳入
                    </span>
                  )}
                  {!proj.existsOnDisk && (
                    <span className="hidden md:inline rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] shrink-0">
                      已删
                    </span>
                  )}
                  {proj.isScratch && (
                    <span className="hidden md:inline rounded bg-amber-500/12 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300 shrink-0">
                      零散
                    </span>
                  )}
                  {isHidden && (
                    <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] shrink-0">
                      已隐藏
                    </span>
                  )}
                </div>

                {/* Source counts */}
                <div className="hidden lg:flex items-center gap-1 shrink-0">
                  {Object.entries(proj.countsBySource)
                    .filter(([, count]) => count > 0)
                    .map(([tool, count]) => {
                      const meta = getSourceMeta(tool, snapshot?.sources);
                      return (
                        <span
                          key={tool}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${meta.pillClass}`}
                        >
                          {meta.short} {count}
                        </span>
                      );
                    })}
                </div>

                {/* Stats: conversations + last active */}
                <div className="flex items-center gap-2.5 text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                  <span className="w-12 text-right">{proj.totalConversations} 次</span>
                  <span className="w-16 text-right">{formatRelativeTime(proj.lastActiveAt)}</span>
                </div>

                {/* Quick inline controls (stop propagation) */}
                <div
                  className="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <AppSelect
                    ariaLabel={`修改「${proj.name}」的业务分类`}
                    size="xs"
                    stopPropagation
                    value={category}
                    onChange={(v) =>
                      void onChangeCategory(proj.path, proj.name, v as AiProjectDomainCategory)
                    }
                    className="hidden md:inline-flex"
                    triggerClassName={`min-h-5 rounded border-0 px-1.5 py-0.5 text-[10px] font-medium ${getCategoryMeta(category).badgeClass}`}
                    options={visibleCategories.map((c) => ({
                      value: c,
                      label: getCategoryMeta(c).short,
                    }))}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSummarize(proj)}
                    disabled={Boolean(summarizingPath) || !aiStatus?.deepseekConfigured}
                    title={
                      aiStatus?.deepseekConfigured
                        ? aiSummary
                          ? `重新生成 AI 总结 (${aiModel})`
                          : `生成 AI 总结 (${aiModel})`
                        : '请先配置 DEEPSEEK_API_KEY'
                    }
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:opacity-40 cursor-pointer"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${isSummarizing ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onTogglePin(proj.path, proj.name)}
                    title={isPinned ? '取消置顶' : '置顶该项目'}
                    className={`rounded p-1 hover:bg-[var(--bg-subtle)] cursor-pointer ${
                      isPinned ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                  </button>
                  {proj.existsOnDisk && (
                    <button
                      type="button"
                      onClick={() => onOpenPath(proj.path, false)}
                      title="在访达中打开目录"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onToggleHide(proj.path, proj.name)}
                    title={isHidden ? '恢复显示该项目' : '隐藏该项目'}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {isHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {/* Expanded detail drawer inside compact row */}
              {isRowExpanded && (
                <div className="border-t border-[var(--border-default)] bg-[var(--bg-canvas)]/50 px-4 py-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className="font-mono text-[11px] text-[var(--text-secondary)] break-all"
                        title={proj.path}
                      >
                        {compactHomePath(proj.path)}
                      </span>
                      <AppSelect
                        ariaLabel={`选择「${proj.name}」的分类`}
                        size="xs"
                        stopPropagation
                        value={category}
                        onChange={(v) =>
                          void onChangeCategory(proj.path, proj.name, v as AiProjectDomainCategory)
                        }
                        className="md:hidden"
                        triggerClassName={`min-h-6 rounded border-0 px-2 py-0.5 text-[11px] font-medium ${getCategoryMeta(category).badgeClass}`}
                        options={visibleCategories.map((c) => ({ value: c, label: c }))}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleSummarize(proj)}
                        disabled={Boolean(summarizingPath) || !aiStatus?.deepseekConfigured}
                      >
                        <Sparkles className={`h-3.5 w-3.5 ${isSummarizing ? 'animate-spin' : ''}`} />
                        {isSummarizing ? '总结中...' : aiSummary ? '重新总结' : 'AI 总结'}
                      </Button>
                      {isTracked ? (
                        <Button variant="secondary" size="sm" onClick={onOpenProgressModule}>
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
                          查看项目进度
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleAdopt(proj)}
                          disabled={adoptingId === proj.id}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {adoptingId === proj.id ? '导入中...' : '纳入项目进度'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {renderProjectDetailsBody(proj)}
                </div>
              )}
            </div>
          );
        })}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="AI 项目雷达"
        description="扫描本机 AI 工具的历史对话，自动归纳项目与推进状态。"
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setOrganizeOpen(true)}>
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              AI 智能归类
            </Button>
            {onOpenSettings && (
              <Button variant="secondary" onClick={onOpenSettings}>
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                来源设置
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => void onRefresh()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              {loading ? '扫描中...' : '扫描对话'}
            </Button>
          </div>
        }
      />

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">识别项目数</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {snapshot ? snapshot.totals.projects : '--'}
            </span>
            {snapshot && (
              <span className="text-xs text-[var(--text-muted)] truncate">
                当前显示 {filtered.length}
                {scratchCount > 0 ? ` · 零散 ${scratchCount}` : ''}
              </span>
            )}
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">本周活跃</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-[var(--success)]">
              {snapshot ? snapshot.totals.activeProjects : '--'}
            </span>
            <span className="text-xs text-[var(--text-muted)]">近 7 天有推进</span>
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">近月推进 / 搁置</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {snapshot
                ? `${snapshot.totals.recentProjects} / ${snapshot.totals.dormantProjects}`
                : '--'}
            </span>
            <span className="text-xs text-[var(--text-muted)]">30 天内 / 更早</span>
          </div>
        </Card>

        <Card className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">多端对话样本</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {snapshot ? totalConversations : '--'}
            </span>
            {snapshot && (
              <span className="truncate text-[11px] tabular-nums text-[var(--text-muted)]">
                {activeSources
                  .filter((s) => s.count > 0)
                  .slice(0, 4)
                  .map((s) => `${getSourceMeta(s.id, snapshot.sources).short} ${s.count}`)
                  .join(' · ') || '暂无启用来源'}
              </span>
            )}
          </div>
        </Card>
      </div>

      {/* Search + Sort + View Mode + Category & Triage Bar */}
      <Card className="p-3.5 space-y-3">
        {/* Row 1: Search + Sort + Density + Grouping + Model/Scan Status */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AppSearchField
            ariaLabel="搜索 AI 项目"
            value={query}
            onChange={setQuery}
            placeholder="搜索项目名、分类、路径、对话或 Git..."
            className="flex-1 min-w-[200px] max-w-sm"
            fullWidth
          />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
            {/* Sort Select */}
            <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-primary)]">
              <ArrowUpDown className="h-3 w-3 text-[var(--text-muted)]" />
              <AppSelect
                ariaLabel="项目排序方式"
                size="xs"
                value={sortBy}
                onChange={(v) => setSortBy(v as SortOption)}
                triggerClassName="min-h-6 border-0 bg-transparent px-1 py-0 text-xs"
                options={[
                  { value: 'recent', label: '排序：最近活跃' },
                  { value: 'conversations', label: '排序：对话最多' },
                  { value: 'summarized', label: '排序：已 AI 总结优先' },
                  { value: 'tracked', label: '排序：已纳入进度优先' },
                  { value: 'name', label: '排序：名称 A–Z' },
                ]}
              />
            </label>

            {/* Group by category toggle */}
            {categoryFilter === 'all' && (
              <button
                type="button"
                onClick={() => setGroupByCategory((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  groupByCategory
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
                title="切换按 5 大业务分类折叠分组 / 平铺列表"
              >
                <FolderKanban className="h-3 w-3" />
                {groupByCategory ? '按分类分组' : '平铺列表'}
              </button>
            )}

            {/* Compact vs Card toggle */}
            <AppTabs
              ariaLabel="列表密度切换"
              value={density}
              onChange={(v) => setDensity(v as DensityMode)}
              items={[
                {
                  id: 'compact',
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <LayoutList className="h-3 w-3" />
                      精简
                    </span>
                  ),
                },
                {
                  id: 'card',
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <LayoutGrid className="h-3 w-3" />
                      卡片
                    </span>
                  ),
                },
              ]}
            />

            <AppSelect
              ariaLabel="选择 AI 总结模型"
              size="xs"
              value={aiModel}
              onChange={(v) => setAiModel(v as DeepSeekModelId)}
              className="min-w-[178px]"
              options={[
                { value: 'deepseek-chat', label: 'AI：DeepSeek Chat' },
                { value: 'deepseek-reasoner', label: 'AI：DeepSeek Reasoner' },
              ]}
            />

            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {formatScanTime(snapshot?.scannedAt)}
            </span>
          </div>
        </div>

        {/* Row 2: Domain Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--border-default)]">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            全部分类
            <span className="tabular-nums opacity-75">{baseFiltered.length}</span>
          </button>
          {visibleCategories.map((cat) => {
            const count = categoryCounts[cat] || 0;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(active ? 'all' : cat)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                } ${count === 0 && !active ? 'opacity-50' : ''}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${getCategoryMeta(cat).dotClass}`} />
                {cat}
                <span className="tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
          {onUpdateCategories && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditingCategoryName(null);
                setNewCategoryDraft('');
                setCategoryManagerOpen(true);
              }}
            >
              <Pencil className="h-3 w-3" />
              管理分类
            </Button>
          )}
        </div>

        {/* Row 3: Stage + Source + Noise Triage */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
          <div className="flex flex-wrap items-center gap-2">
            <AppFilterPills
              ariaLabel="按活跃阶段筛选"
              value={stageFilter}
              onChange={(v) => setStageFilter(v as 'all' | 'pinned' | AiProjectStage)}
              items={[
                { id: 'all', label: '全部阶段' },
                ...(pinnedCount > 0 ? [{ id: 'pinned', label: `已置顶 (${pinnedCount})` }] : []),
                { id: 'active', label: '本周活跃' },
                { id: 'recent', label: '近月推进' },
                { id: 'dormant', label: '阶段搁置' },
              ]}
            />

            <span className="mx-0.5 h-3.5 w-px bg-separator" />

            <AppFilterPills
              ariaLabel="按 AI 工具筛选"
              value={sourceFilter}
              onChange={(v) => setSourceFilter(v as 'all' | AiSourceTool)}
              items={[
                { id: 'all', label: '全部工具' },
                ...activeSources.map((s) => ({
                  id: s.id,
                  label: getSourceMeta(s.id, snapshot?.sources).short,
                })),
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            <AppCheckbox
              checked={deepOnly}
              onChange={setDeepOnly}
              label="仅看深度 (≥3对话)"
            />
            {missingDiskCount > 0 && (
              <AppCheckbox
                checked={hideMissingDisk}
                onChange={setHideMissingDisk}
                label={`隐藏已删目录 (${missingDiskCount})`}
              />
            )}
            {scratchCount > 0 && (
              <AppCheckbox
                checked={showScratch}
                onChange={setShowScratch}
                label={`临时/零散 (${scratchCount})`}
              />
            )}
            {hiddenCount > 0 && (
              <AppCheckbox
                checked={showHidden}
                onChange={setShowHidden}
                label={`已隐藏 (${hiddenCount})`}
              />
            )}
          </div>
        </div>
      </Card>

      {/* Main Content */}
      {!snapshot ? (
        <EmptyState
          icon={<Radar className="h-5 w-5" />}
          title="尚未扫描本地对话"
          description="点击「扫描对话」汇总本机 AI 工具中的项目与会话记录。"
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" onClick={() => void onRefresh()} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                {loading ? '扫描中...' : '扫描对话'}
              </Button>
              {onOpenSettings && (
                <Button variant="secondary" onClick={onOpenSettings}>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  来源设置
                </Button>
              )}
            </div>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title="当前筛选条件下没有匹配的项目"
          description="试试清空搜索词，或取消「仅看深度」/ 切换回「全部分类」「全部阶段」。"
        />
      ) : groupedSections ? (
        <div className="space-y-4">
          {groupedSections.map((section) => {
            const isCollapsed = Boolean(collapsedCategories[section.key]);
            return (
              <div key={section.key} className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedCategories((prev) => ({
                      ...prev,
                      [section.key]: !prev[section.key],
                    }))
                  }
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                    )}
                    <span className={`h-2 w-2 rounded-full ${section.dotClass}`} />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {section.title}
                    </span>
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
                      {section.items.length}
                    </span>
                    {section.activeCount > 0 && (
                      <span className="text-[11px] text-[var(--success)] tabular-nums">
                        · {section.activeCount} 个本周活跃
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isCollapsed ? '点击展开' : '收起'}
                  </span>
                </button>

                {!isCollapsed &&
                  (density === 'compact' ? (
                    renderCompactList(section.items)
                  ) : (
                    <div className="space-y-3">{section.items.map(renderProjectCard)}</div>
                  ))}
              </div>
            );
          })}
        </div>
      ) : density === 'compact' ? (
        renderCompactList(filtered)
      ) : (
        <div className="space-y-3">{filtered.map(renderProjectCard)}</div>
      )}

      <Modal
        open={categoryManagerOpen}
        onClose={() => setCategoryManagerOpen(false)}
        title="管理项目分类"
        widthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              value={newCategoryDraft}
              onChange={(e) => setNewCategoryDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddCategoryName();
                }
              }}
              className={INPUT_CLASS}
              placeholder="输入新分类名称..."
            />
            <Button
              variant="primary"
              size="md"
              disabled={!newCategoryDraft.trim() || categoryBusy}
              onClick={() => void handleAddCategoryName()}
            >
              <Plus className="h-3.5 w-3.5" />
              添加
            </Button>
          </div>

          {editableCategories.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-default)] py-6 text-center text-xs text-[var(--text-muted)]">
              暂无预设分类，可在上方输入添加。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] max-h-[300px] overflow-y-auto">
              {editableCategories.map((cat) => {
                const isEditing = editingCategoryName === cat;
                const count = categoryCounts[cat] || 0;
                return (
                  <div
                    key={cat}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--bg-surface)]"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          value={renameCategoryDraft}
                          onChange={(e) => setRenameCategoryDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleConfirmRenameCategory(cat);
                            } else if (e.key === 'Escape') {
                              setEditingCategoryName(null);
                            }
                          }}
                          className={INPUT_CLASS}
                          autoFocus
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={categoryBusy || !renameCategoryDraft.trim()}
                          onClick={() => void handleConfirmRenameCategory(cat)}
                        >
                          保存
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingCategoryName(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${getCategoryMeta(cat).dotClass}`} />
                          <span className="truncate font-medium text-[var(--text-primary)]">{cat}</span>
                          {count > 0 && (
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {count} 个项目
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            ariaLabel={`重命名 ${cat}`}
                            onClick={() => {
                              setEditingCategoryName(cat);
                              setRenameCategoryDraft(cat);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            ariaLabel={`删除 ${cat}`}
                            disabled={categoryBusy}
                            onClick={() => void handleDeleteCategoryName(cat)}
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
              disabled={categoryBusy}
              onClick={async () => {
                if (!onUpdateCategories) return;
                setCategoryBusy(true);
                try {
                  await onUpdateCategories(DEFAULT_AI_PROJECT_CATEGORIES);
                } finally {
                  setCategoryBusy(false);
                }
              }}
            >
              恢复默认
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setCategoryManagerOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>

      <AiOrganizeModal
        open={organizeOpen}
        domain="ai_projects"
        categories={visibleCategories}
        onClose={() => setOrganizeOpen(false)}
        onOpenAiSettings={() => {
          setOrganizeOpen(false);
          onOpenAiSettings?.();
        }}
        onApplied={async () => {
          await onApplyOrganize?.();
        }}
      />
    </div>
  );
}
