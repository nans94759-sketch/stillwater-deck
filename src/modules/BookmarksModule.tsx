import { useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Compass,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  ListTree,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BookmarkMeta, CustomBookmark, ScannedBookmark } from '../../shared/types';
import { api } from '../lib/api';
import { AiOrganizeModal } from '../components/AiOrganizeModal';
import {
  AppFilterPills,
  AppSearchField,
  AppSelect,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';

const MONOGRAM_PALETTES = [
  'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
  'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300',
  'bg-slate-200/80 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
];

function getDomainPalette(domain: string): string {
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = (hash * 31 + domain.charCodeAt(i)) | 0;
  }
  return MONOGRAM_PALETTES[Math.abs(hash) % MONOGRAM_PALETTES.length];
}

function getMonogramChar(item: ScannedBookmark): string {
  const cleaned = item.name.replace(/^[\s【\[「(《·•-]+/, '');
  if (cleaned) return cleaned[0].toUpperCase();
  return (item.domain[0] || 'W').toUpperCase();
}

function makeSectionKey(topCategory: string, subCategory: string): string {
  return `${topCategory}|||${subCategory}`;
}

interface CategoryTreeNode {
  name: string;
  count: number;
  subs: Array<{ name: string; count: number }>;
}

const NEW_CATEGORY_SENTINEL = '__create_new__';

function CategorySelectorPair({
  categoryTree,
  topValue,
  subValue,
  onChangeTop,
  onChangeSub,
  idPrefix,
}: {
  categoryTree: CategoryTreeNode[];
  topValue: string;
  subValue: string;
  onChangeTop: (val: string) => void;
  onChangeSub: (val: string) => void;
  idPrefix: string;
}) {
  const existingTopNames = useMemo(() => new Set(categoryTree.map((c) => c.name)), [categoryTree]);
  const [customTopMode, setCustomTopMode] = useState(
    () => categoryTree.length === 0 || (Boolean(topValue) && !existingTopNames.has(topValue))
  );

  const matchedTop = useMemo(
    () => categoryTree.find((c) => c.name === topValue),
    [categoryTree, topValue]
  );
  const subOptions = matchedTop?.subs ?? [];
  const existingSubNames = useMemo(() => new Set(subOptions.map((s) => s.name)), [subOptions]);
  const [customSubMode, setCustomSubMode] = useState(
    () => subOptions.length === 0 || (Boolean(subValue) && !existingSubNames.has(subValue))
  );

  const isTopCustom = customTopMode || (topValue !== '' && !existingTopNames.has(topValue));
  const isSubCustom =
    customSubMode || subOptions.length === 0 || (subValue !== '' && !existingSubNames.has(subValue));

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label className={LABEL_CLASS} htmlFor={`${idPrefix}-top-select`}>
          一级分类
        </label>
        <AppSelect
          id={`${idPrefix}-top-select`}
          ariaLabel="一级分类"
          size="md"
          fullWidth
          value={isTopCustom ? NEW_CATEGORY_SENTINEL : topValue}
          onChange={(v) => {
            if (v === NEW_CATEGORY_SENTINEL) {
              setCustomTopMode(true);
              if (existingTopNames.has(topValue)) onChangeTop('');
              setCustomSubMode(true);
            } else {
              setCustomTopMode(false);
              onChangeTop(v);
              const nextSubs = categoryTree.find((c) => c.name === v)?.subs ?? [];
              if (nextSubs.length > 0 && !nextSubs.some((s) => s.name === subValue)) {
                setCustomSubMode(false);
                onChangeSub(nextSubs[0].name);
              }
            }
          }}
          options={[
            ...categoryTree.map((c) => ({ value: c.name, label: `${c.name} (${c.count})` })),
            { value: NEW_CATEGORY_SENTINEL, label: '＋ 新建一级分类...' },
          ]}
        />
        {isTopCustom && (
          <input
            id={`${idPrefix}-top-custom`}
            required
            value={topValue}
            onChange={(e) => onChangeTop(e.target.value)}
            placeholder="输入新的一级分类名称"
            className={INPUT_CLASS}
          />
        )}
      </div>

      <div className="space-y-1.5">
        <label className={LABEL_CLASS} htmlFor={`${idPrefix}-sub-select`}>
          二级分组
        </label>
        {subOptions.length > 0 && (
          <AppSelect
            id={`${idPrefix}-sub-select`}
            ariaLabel="二级分组"
            size="md"
            fullWidth
            value={isSubCustom ? NEW_CATEGORY_SENTINEL : subValue}
            onChange={(v) => {
              if (v === NEW_CATEGORY_SENTINEL) {
                setCustomSubMode(true);
                if (existingSubNames.has(subValue)) onChangeSub('');
              } else {
                setCustomSubMode(false);
                onChangeSub(v);
              }
            }}
            options={[
              ...subOptions.map((s) => ({ value: s.name, label: `${s.name} (${s.count})` })),
              { value: NEW_CATEGORY_SENTINEL, label: '＋ 新建二级分组...' },
            ]}
          />
        )}
        {isSubCustom && (
          <input
            id={`${idPrefix}-sub-custom`}
            required
            value={subValue}
            onChange={(e) => onChangeSub(e.target.value)}
            placeholder="输入新的二级分组名称（如：学习文档）"
            className={INPUT_CLASS}
          />
        )}
      </div>
    </div>
  );
}

function SiteCard({
  item,
  onTogglePin,
  onEditSite,
  onDeleteCustom,
  onOpenFileUrl,
  onCopyUrl,
}: {
  item: ScannedBookmark;
  onTogglePin: (item: ScannedBookmark) => void;
  onEditSite: (item: ScannedBookmark) => void;
  onDeleteCustom: (id: string) => void;
  onOpenFileUrl: (url: string) => void;
  onCopyUrl: (url: string) => void;
}) {
  const palette = getDomainPalette(item.domain);
  const monogram = getMonogramChar(item);

  const headerAndBody = (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${palette}`}
          aria-hidden="true"
        >
          {monogram}
        </div>
        <div className="truncate text-[13px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
          {item.name}
        </div>
      </div>
      <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2 min-h-[2.25rem]">
        {item.summary}
      </p>
    </div>
  );

  return (
    <div className="group flex flex-col justify-between gap-2 rounded-[9px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-canvas)]">
      {item.scheme === 'file' ? (
        <button
          type="button"
          onClick={() => onOpenFileUrl(item.url)}
          title={item.url}
          className="block w-full text-left cursor-pointer"
        >
          {headerAndBody}
        </button>
      ) : (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          title={`${item.name} — ${item.summary}\n${item.url}`}
          className="block w-full text-left no-underline"
        >
          {headerAndBody}
        </a>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-default)]/70 pt-1.5">
        <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
          {item.domain}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onTogglePin(item)}
            title={item.meta.pinned ? '取消常用置顶' : '加入常用置顶'}
            aria-label={item.meta.pinned ? '取消常用置顶' : '加入常用置顶'}
            className={`rounded p-1 cursor-pointer transition-opacity ${
              item.meta.pinned
                ? 'text-amber-500 opacity-100'
                : 'text-[var(--text-muted)] opacity-65 sm:opacity-0 sm:group-hover:opacity-100 hover:text-amber-500'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${item.meta.pinned ? 'fill-amber-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onCopyUrl(item.url)}
            title="复制网址"
            aria-label="复制网址"
            className="rounded p-1 text-[var(--text-muted)] opacity-65 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onEditSite(item)}
            title="重命名 / 修改说明与分类"
            aria-label="重命名或修改说明"
            className="rounded p-1 text-[var(--text-muted)] opacity-65 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          {item.source === 'custom' && (
            <button
              type="button"
              onClick={() => onDeleteCustom(item.id)}
              title="删除自定义网址"
              aria-label="删除自定义网址"
              className="rounded p-1 text-[var(--text-muted)] opacity-65 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[var(--danger)] cursor-pointer transition-opacity"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function BookmarksModule({
  bookmarks,
  sourceFound,
  sourceLabel,
  initialCategory,
  onClearInitialCategory,
  onUpdateMeta,
  onAddCustom,
  onDeleteCustom,
  onRenameCategory,
  onRefresh,
  onOpenSettings,
  onOpenAiSettings,
  onOpenPath,
  onNotify,
}: {
  bookmarks: ScannedBookmark[];
  sourceFound: boolean;
  sourceLabel?: string;
  initialCategory: string | null;
  onClearInitialCategory: () => void;
  onUpdateMeta: (bookmarkId: string, patch: Partial<BookmarkMeta>) => Promise<void>;
  onAddCustom: (item: Omit<CustomBookmark, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteCustom: (id: string) => Promise<void>;
  onRenameCategory: (payload: {
    level: 'top' | 'sub';
    oldTop: string;
    oldSub?: string;
    newTop: string;
    newSub?: string;
  }) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenSettings?: () => void;
  onOpenAiSettings?: () => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeTop, setActiveTop] = useState<string>(initialCategory || '全部');
  const [activeSub, setActiveSub] = useState<string>('全部');
  const [refreshing, setRefreshing] = useState(false);

  // Section collapse state (key -> true means collapsed)
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false);

  // Left outline rail tree expansion & mobile drawer
  const [expandedRailTops, setExpandedRailTops] = useState<Record<string, boolean>>({});
  const [mobileOutlineOpen, setMobileOutlineOpen] = useState(false);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);

  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const topAnchorRef = useRef<HTMLDivElement | null>(null);

  // Sync external category jump from Overview
  if (initialCategory && activeTop !== initialCategory) {
    setActiveTop(initialCategory);
    setActiveSub('全部');
    setExpandedRailTops((prev) => ({ ...prev, [initialCategory]: true }));
    onClearInitialCategory();
  }

  // Add custom site modal
  const [addOpen, setAddOpen] = useState(false);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [htmlImportOpen, setHtmlImportOpen] = useState(false);
  const [importingHtml, setImportingHtml] = useState(false);
  const [dragOverHtml, setDragOverHtml] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    url: '',
    topCategory: '自定义收藏',
    subCategory: '常用站点',
    note: '',
  });
  const [savingAdd, setSavingAdd] = useState(false);

  // Edit site modal (rename / summary / category)
  const [editingSite, setEditingSite] = useState<ScannedBookmark | null>(null);
  const [editNameDraft, setEditNameDraft] = useState('');
  const [editSummaryDraft, setEditSummaryDraft] = useState('');
  const [editTopDraft, setEditTopDraft] = useState('');
  const [editSubDraft, setEditSubDraft] = useState('');

  // Edit category modal (rename / merge / move subcategory)
  const [editingCategory, setEditingCategory] = useState<{
    level: 'top' | 'sub';
    oldTop: string;
    oldSub?: string;
    count: number;
  } | null>(null);
  const [catNewTop, setCatNewTop] = useState('');
  const [catNewSub, setCatNewSub] = useState('');
  const [catCustomTop, setCatCustomTop] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);

  function openEditCategory(
    level: 'top' | 'sub',
    oldTop: string,
    count: number,
    oldSub?: string
  ) {
    setEditingCategory({ level, oldTop, oldSub, count });
    setCatNewTop(oldTop);
    setCatNewSub(oldSub || '');
    setCatCustomTop(false);
  }

  function openEditSite(b: ScannedBookmark) {
    setEditingSite(b);
    setEditNameDraft(b.name);
    setEditSummaryDraft(b.summary);
    setEditTopDraft(b.topCategory);
    setEditSubDraft(b.subCategory);
  }

  // Full 2-level category tree for the left jump rail
  const categoryTree = useMemo(() => {
    const map = new Map<
      string,
      { name: string; count: number; subs: Map<string, number> }
    >();
    for (const b of bookmarks) {
      let node = map.get(b.topCategory);
      if (!node) {
        node = { name: b.topCategory, count: 0, subs: new Map() };
        map.set(b.topCategory, node);
      }
      node.count += 1;
      node.subs.set(b.subCategory, (node.subs.get(b.subCategory) || 0) + 1);
    }
    return Array.from(map.values()).map((n) => ({
      name: n.name,
      count: n.count,
      subs: Array.from(n.subs.entries()).map(([subName, subCount]) => ({
        name: subName,
        count: subCount,
      })),
    }));
  }, [bookmarks]);

  const pinnedBookmarks = useMemo(
    () => bookmarks.filter((b) => b.meta.pinned),
    [bookmarks]
  );

  const subCategories = useMemo(() => {
    if (activeTop === '全部' || activeTop === '__pinned__') return [];
    const found = categoryTree.find((c) => c.name === activeTop);
    return found ? found.subs : [];
  }, [categoryTree, activeTop]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookmarks.filter((b) => {
      if (activeTop === '__pinned__' && !b.meta.pinned) return false;
      if (activeTop !== '全部' && activeTop !== '__pinned__' && b.topCategory !== activeTop) {
        return false;
      }
      if (activeSub !== '全部' && b.subCategory !== activeSub) return false;
      if (
        q &&
        !b.name.toLowerCase().includes(q) &&
        !b.summary.toLowerCase().includes(q) &&
        !b.domain.toLowerCase().includes(q) &&
        !b.url.toLowerCase().includes(q) &&
        !b.topCategory.toLowerCase().includes(q) &&
        !b.subCategory.toLowerCase().includes(q) &&
        !b.meta.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [bookmarks, activeTop, activeSub, query]);

  const groupedSections = useMemo(() => {
    const map = new Map<
      string,
      { key: string; topCategory: string; subCategory: string; items: ScannedBookmark[] }
    >();
    for (const item of filtered) {
      const key = makeSectionKey(item.topCategory, item.subCategory);
      const existing = map.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(key, {
          key,
          topCategory: item.topCategory,
          subCategory: item.subCategory,
          items: [item],
        });
      }
    }
    return Array.from(map.values());
  }, [filtered]);

  const isSearching = query.trim().length > 0;

  const allVisibleCollapsed = useMemo(() => {
    if (groupedSections.length === 0) return false;
    return groupedSections.every((sec) => Boolean(collapsedSections[sec.key]));
  }, [groupedSections, collapsedSections]);

  function toggleAllVisibleSections() {
    const shouldCollapse = !allVisibleCollapsed;
    setCollapsedSections((prev) => {
      const next = { ...prev };
      for (const sec of groupedSections) {
        next[sec.key] = shouldCollapse;
      }
      return next;
    });
  }

  function toggleSection(key: string) {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function jumpToSection(topCategory: string, subCategory?: string) {
    setMobileOutlineOpen(false);
    setQuery('');

    if (subCategory) {
      const key = makeSectionKey(topCategory, subCategory);
      // Ensure section is visible & expanded
      if (activeTop !== '全部' && activeTop !== topCategory) {
        setActiveTop(topCategory);
      }
      setActiveSub('全部');
      setCollapsedSections((prev) => ({ ...prev, [key]: false }));
      setHighlightedKey(key);
      setTimeout(() => {
        const el = sectionRefs.current[key];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
      setTimeout(() => setHighlightedKey((cur) => (cur === key ? null : cur)), 1600);
    } else {
      setActiveTop(topCategory);
      setActiveSub('全部');
      setExpandedRailTops((prev) => ({ ...prev, [topCategory]: true }));
      setTimeout(() => {
        topAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCopyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      onNotify('已复制网址到剪贴板');
    } catch {
      onNotify('复制失败');
    }
  }

  function handleOpenFileUrl(url: string) {
    try {
      const localPath = decodeURIComponent(new URL(url).pathname);
      onOpenPath(localPath, false);
    } catch {
      onNotify('无法解析本地文件路径');
    }
  }

  async function handleSaveCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!addForm.name.trim() || !addForm.url.trim()) return;
    setSavingAdd(true);
    try {
      await onAddCustom(addForm);
      setAddForm({
        name: '',
        url: '',
        topCategory: activeTop !== '全部' && activeTop !== '__pinned__' ? activeTop : '自定义收藏',
        subCategory: '常用站点',
        note: '',
      });
      setAddOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '添加失败');
    } finally {
      setSavingAdd(false);
    }
  }

  const renderOutlineNav = () => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between px-2.5 pb-2 border-b border-[var(--border-default)]">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          分类快速跳转
        </span>
        <button
          type="button"
          onClick={() => topAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          title="回到顶部"
          className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowUp className="h-3 w-3" />
          顶部
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 pr-0.5 space-y-1">
        <button
          type="button"
          onClick={() => {
            setActiveTop('全部');
            setActiveSub('全部');
            setMobileOutlineOpen(false);
            topAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
            activeTop === '全部'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span className="truncate">全部站点</span>
          <span className="tabular-nums text-[11px] opacity-75">{bookmarks.length}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTop('__pinned__');
            setActiveSub('全部');
            setMobileOutlineOpen(false);
          }}
          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
            activeTop === '__pinned__'
              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            <Star className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            常用置顶
          </span>
          <span className="tabular-nums text-[11px] opacity-75">{pinnedBookmarks.length}</span>
        </button>

        <div className="my-1.5 border-t border-[var(--border-default)]" />

        {categoryTree.map((cat) => {
          const isTopActive = activeTop === cat.name;
          const isExpanded = expandedRailTops[cat.name] ?? isTopActive;

          return (
            <div key={cat.name} className="space-y-0.5">
              <div className="group/cat flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label={isExpanded ? `收起 ${cat.name} 子分类` : `展开 ${cat.name} 子分类`}
                  onClick={() =>
                    setExpandedRailTops((prev) => ({ ...prev, [cat.name]: !isExpanded }))
                  }
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSection(cat.name)}
                  className={`flex flex-1 min-w-0 items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs font-medium cursor-pointer transition-colors ${
                    isTopActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <span className="truncate">{cat.name}</span>
                  <span className="ml-1 shrink-0 tabular-nums text-[11px] text-[var(--text-muted)]">
                    {cat.count}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openEditCategory('top', cat.name, cat.count);
                  }}
                  title={`编辑/重命名分类「${cat.name}」`}
                  aria-label={`编辑分类 ${cat.name}`}
                  className="rounded p-1 text-[var(--text-muted)] opacity-0 group-hover/cat:opacity-100 focus:opacity-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer shrink-0 transition-opacity"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>

              {isExpanded && (
                <div className="ml-4 border-l border-[var(--border-default)] pl-2 space-y-0.5">
                  {cat.subs.map((sub) => {
                    const secKey = makeSectionKey(cat.name, sub.name);
                    const isSubCollapsed = Boolean(collapsedSections[secKey]);
                    return (
                      <div key={sub.name} className="group/sub flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => jumpToSection(cat.name, sub.name)}
                          className={`flex flex-1 min-w-0 items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                            highlightedKey === secKey
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className={`truncate ${isSubCollapsed ? 'opacity-65' : ''}`}>
                            {sub.name}
                          </span>
                          <span className="ml-1 shrink-0 tabular-nums text-[10px] text-[var(--text-muted)]">
                            {sub.count}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditCategory('sub', cat.name, sub.count, sub.name);
                          }}
                          title={`重命名或移动分组「${sub.name}」`}
                          aria-label={`编辑分组 ${sub.name}`}
                          className="rounded p-1 text-[var(--text-muted)] opacity-0 group-hover/sub:opacity-100 focus:opacity-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer shrink-0 transition-opacity"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div ref={topAnchorRef} className="space-y-4">
      <SectionHeader
        title="网址导航"
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              {sourceFound
                ? `已同步「${sourceLabel || '浏览器书签'}」，共 ${bookmarks.length} 个站点。`
                : '未检测到浏览器书签，可在设置中切换或添加自定义网址。'}
            </span>
            {sourceLabel && <Badge tone="neutral">{sourceLabel}</Badge>}
          </span>
        }
        action={
          <>
            {onOpenSettings && (
              <Button variant="ghost" onClick={onOpenSettings}>
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                切换书签源
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={toggleAllVisibleSections}
              disabled={groupedSections.length === 0 || isSearching}
              title={allVisibleCollapsed ? '展开当前全部网站分组' : '收起当前全部网站分组'}
            >
              {allVisibleCollapsed ? (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" />
                  全部展开
                </>
              ) : (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" />
                  全部收起
                </>
              )}
            </Button>
            <Button variant="secondary" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
              同步{sourceLabel ? ` ${sourceLabel}` : '书签'}
            </Button>
            <Button variant="secondary" onClick={() => setHtmlImportOpen(true)}>
              <Upload className="h-3.5 w-3.5 shrink-0" />
              导入 HTML
            </Button>
            <Button variant="secondary" onClick={() => setOrganizeOpen(true)}>
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              AI 智能分类
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const defaultTop =
                  activeTop !== '全部' && activeTop !== '__pinned__'
                    ? activeTop
                    : categoryTree[0]?.name || '自定义收藏';
                const matchedNode = categoryTree.find((c) => c.name === defaultTop);
                const defaultSub =
                  activeSub !== '全部'
                    ? activeSub
                    : matchedNode?.subs[0]?.name || '常用站点';
                setAddForm({
                  name: '',
                  url: '',
                  topCategory: defaultTop,
                  subCategory: defaultSub,
                  note: '',
                });
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4 shrink-0" />
              添加网站
            </Button>
          </>
        }
      />

      {/* Two-Column Portal Layout: Sticky Left Jump Rail + Main Directory */}
      <div className="flex items-start gap-4">
        {/* Sticky Left Navigation Rail (md and up) */}
        <aside className="hidden md:flex md:flex-col w-[216px] shrink-0 sticky top-0 max-h-[calc(100vh-96px)] overflow-hidden rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5">
          {renderOutlineNav()}
        </aside>

        {/* Main Right Area */}
        <div className="min-w-0 flex-1 space-y-4">
          {/* Search & Compact Controls */}
          <Card className="p-3 sm:p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setMobileOutlineOpen(true)}
                className="md:hidden"
              >
                <ListTree className="h-3.5 w-3.5 shrink-0" />
                分类目录
              </Button>
              <AppSearchField
                ariaLabel="搜索网址导航站名、用途或域名"
                value={query}
                onChange={setQuery}
                placeholder="搜站名、用途（如：去水印、字源、3D、中转）、域名或分类..."
                className="flex-1 min-w-[180px]"
              />
            </div>

            {/* Mobile/Compact Top Category Pills (always accessible on narrow panes) */}
            <div className="md:hidden">
              <AppFilterPills
                ariaLabel="按网址分类筛选"
                value={activeTop}
                onChange={(v) => {
                  setActiveTop(v);
                  setActiveSub('全部');
                }}
                items={[
                  { id: '全部', label: '全部', count: bookmarks.length },
                  {
                    id: '__pinned__',
                    label: (
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3 w-3 shrink-0" />
                        置顶
                      </span>
                    ),
                    count: pinnedBookmarks.length,
                  },
                  ...categoryTree.map((cat) => ({
                    id: cat.name,
                    label: cat.name,
                    count: cat.count,
                  })),
                ]}
              />
            </div>

            {/* Sub-category filter bar when a top category is active */}
            {subCategories.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-[var(--text-muted)] mr-0.5">子分类：</span>
                <button
                  type="button"
                  onClick={() => setActiveSub('全部')}
                  className={`whitespace-nowrap shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                    activeSub === '全部'
                      ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  全部
                </button>
                {subCategories.map((sub) => (
                  <button
                    key={sub.name}
                    type="button"
                    onClick={() => setActiveSub(sub.name)}
                    className={`whitespace-nowrap shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                      activeSub === sub.name
                        ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {sub.name} ({sub.count})
                  </button>
                ))}
              </div>
            )}
          </Card>

          {/* Pinned Quick Access Showcase (collapsible) */}
          {activeTop === '全部' && !isSearching && pinnedBookmarks.length > 0 && (
            <section className="space-y-2.5">
              <button
                type="button"
                onClick={() => setPinnedCollapsed((v) => !v)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-left hover:bg-[var(--bg-subtle)]/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  {pinnedCollapsed ? (
                    <ChevronRight className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                  )}
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500 shrink-0" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">常用置顶直达</h2>
                  <Badge tone="warning">{pinnedBookmarks.length}</Badge>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {pinnedCollapsed ? '点击展开' : '收起'}
                </span>
              </button>

              {!pinnedCollapsed && (
                <div className="grid grid-cols-1 gap-2.5 min-[520px]:grid-cols-2 xl:grid-cols-3">
                  {pinnedBookmarks.map((item) => (
                    <SiteCard
                      key={`pin-${item.id}`}
                      item={item}
                      onTogglePin={(b) => void onUpdateMeta(b.id, { pinned: !b.meta.pinned })}
                      onEditSite={openEditSite}
                      onDeleteCustom={(id) => void onDeleteCustom(id)}
                      onOpenFileUrl={handleOpenFileUrl}
                      onCopyUrl={(u) => void handleCopyUrl(u)}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Grouped Collapsible Website Sections */}
          {groupedSections.length === 0 ? (
            <EmptyState
              icon={<Compass className="h-5 w-5" />}
              title={activeTop === '__pinned__' ? '还没有置顶常用网站' : '没有匹配的网站书签'}
              description={
                activeTop === '__pinned__'
                  ? '在任意网站卡片右下角点击星标，即可固定到「常用置顶」与首页快捷区。'
                  : '尝试更换关键词，或点击右上角手动添加一个新网站。'
              }
            />
          ) : (
            <div className="space-y-3.5">
              {groupedSections.map((sec) => {
                const isCollapsed = !isSearching && Boolean(collapsedSections[sec.key]);
                const isHighlighted = highlightedKey === sec.key;

                return (
                  <section
                    key={sec.key}
                    ref={(el) => {
                      sectionRefs.current[sec.key] = el;
                    }}
                    className={`scroll-mt-4 space-y-2.5 rounded-[10px] transition-shadow ${
                      isHighlighted ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]' : ''
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2 rounded-[9px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 hover:bg-[var(--bg-subtle)]/70 transition-colors">
                      <button
                        type="button"
                        onClick={() => toggleSection(sec.key)}
                        aria-expanded={!isCollapsed}
                        className="flex flex-1 min-w-0 items-center gap-2 text-left cursor-pointer"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                        )}
                        <FolderOpen className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                        <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {sec.subCategory === sec.topCategory
                            ? sec.topCategory
                            : `${sec.topCategory} / ${sec.subCategory}`}
                        </h2>
                        <Badge tone="neutral">{sec.items.length}</Badge>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            openEditCategory('sub', sec.topCategory, sec.items.length, sec.subCategory)
                          }
                          title="重命名或移动此分组"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--accent)] cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          编辑分类
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSection(sec.key)}
                          className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {isCollapsed ? '展开' : '收起'}
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="grid grid-cols-1 gap-2.5 min-[520px]:grid-cols-2 xl:grid-cols-3">
                        {sec.items.map((item) => (
                          <SiteCard
                            key={item.id}
                            item={item}
                            onTogglePin={(b) => void onUpdateMeta(b.id, { pinned: !b.meta.pinned })}
                            onEditSite={openEditSite}
                            onDeleteCustom={(id) => void onDeleteCustom(id)}
                            onOpenFileUrl={handleOpenFileUrl}
                            onCopyUrl={(u) => void handleCopyUrl(u)}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Mobile / Narrow-Pane Left Outline Drawer */}
      {mobileOutlineOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/45 md:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOutlineOpen(false);
          }}
        >
          <div className="flex h-full w-[272px] max-w-[85vw] flex-col bg-[var(--bg-surface)] p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-[var(--text-primary)]">网址分类导航</span>
              <button
                type="button"
                onClick={() => setMobileOutlineOpen(false)}
                aria-label="关闭分类导航"
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{renderOutlineNav()}</div>
          </div>
        </div>
      )}

      {/* Add Custom Website Modal */}
      <Modal open={addOpen} title="添加网站到导航" onClose={() => setAddOpen(false)}>
        <form onSubmit={handleSaveCustom} className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="bm-name">
              网站名称 *
            </label>
            <input
              id="bm-name"
              required
              value={addForm.name}
              onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
              className={INPUT_CLASS}
              placeholder="例如：飞书工作台 / GitHub"
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="bm-url">
              网站地址 (URL) *
            </label>
            <input
              id="bm-url"
              required
              value={addForm.url}
              onChange={(e) => setAddForm({ ...addForm, url: e.target.value })}
              className={INPUT_CLASS}
              placeholder="https://..."
            />
          </div>
          <CategorySelectorPair
            key={addOpen ? 'add-open' : 'add-closed'}
            categoryTree={categoryTree}
            topValue={addForm.topCategory}
            subValue={addForm.subCategory}
            onChangeTop={(val) => setAddForm((prev) => ({ ...prev, topCategory: val }))}
            onChangeSub={(val) => setAddForm((prev) => ({ ...prev, subCategory: val }))}
            idPrefix="bm-add"
          />
          <div>
            <label className={LABEL_CLASS} htmlFor="bm-note">
              一句话说明（干啥的）
            </label>
            <input
              id="bm-note"
              value={addForm.note}
              onChange={(e) => setAddForm({ ...addForm, note: e.target.value })}
              className={INPUT_CLASS}
              placeholder="用途或常用入口说明"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingAdd}>
              <Globe className="h-3.5 w-3.5 shrink-0" />
              {savingAdd ? '保存中...' : '添加到导航'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Site Metadata Modal */}
      <Modal
        open={Boolean(editingSite)}
        title={`编辑站点 · ${editingSite?.name ?? ''}`}
        onClose={() => setEditingSite(null)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingSite) return;
            await onUpdateMeta(editingSite.id, {
              customName: editNameDraft.trim(),
              customSummary: editSummaryDraft.trim(),
              customTopCategory: editTopDraft.trim(),
              customSubCategory: editSubDraft.trim(),
            });
            setEditingSite(null);
          }}
          className="space-y-3.5"
        >
          {editingSite && (
            <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-muted)]">
              <span className="truncate font-mono">{editingSite.url}</span>
              {editingSite.scheme !== 'file' && (
                <a
                  href={editingSite.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 shrink-0 text-[var(--accent)] hover:underline"
                >
                  访问
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
          <div>
            <label className={LABEL_CLASS} htmlFor="bm-edit-name">
              网站名称
            </label>
            <input
              id="bm-edit-name"
              required
              value={editNameDraft}
              onChange={(e) => setEditNameDraft(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="bm-edit-summary">
              一句话说明（干啥的）
            </label>
            <input
              id="bm-edit-summary"
              value={editSummaryDraft}
              onChange={(e) => setEditSummaryDraft(e.target.value)}
              className={INPUT_CLASS}
              placeholder="简短说明用途，方便一眼识别与 ⌘K 检索"
            />
          </div>
          <CategorySelectorPair
            key={editingSite?.id || 'edit-none'}
            categoryTree={categoryTree}
            topValue={editTopDraft}
            subValue={editSubDraft}
            onChangeTop={setEditTopDraft}
            onChangeSub={setEditSubDraft}
            idPrefix="bm-edit"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditingSite(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary">
              保存修改
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit / Rename / Merge Category Modal */}
      <Modal
        open={Boolean(editingCategory)}
        title={
          editingCategory?.level === 'top'
            ? `编辑一级分类 · ${editingCategory.oldTop}`
            : `编辑二级分组 · ${editingCategory?.oldSub ?? ''}`
        }
        onClose={() => setEditingCategory(null)}
      >
        {editingCategory && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const nextTop = catNewTop.trim();
              const nextSub = catNewSub.trim();
              if (!nextTop) return;
              if (editingCategory.level === 'sub' && !nextSub) return;
              setSavingCategory(true);
              try {
                await onRenameCategory({
                  level: editingCategory.level,
                  oldTop: editingCategory.oldTop,
                  oldSub: editingCategory.oldSub,
                  newTop: nextTop,
                  newSub: editingCategory.level === 'sub' ? nextSub : undefined,
                });
                if (activeTop === editingCategory.oldTop && editingCategory.level === 'top') {
                  setActiveTop(nextTop);
                } else if (
                  editingCategory.level === 'sub' &&
                  activeTop === editingCategory.oldTop &&
                  activeSub === editingCategory.oldSub
                ) {
                  setActiveTop(nextTop);
                  setActiveSub(nextSub);
                }
                setEditingCategory(null);
              } catch (err) {
                onNotify(err instanceof Error ? err.message : '分类更新失败');
              } finally {
                setSavingCategory(false);
              }
            }}
            className="space-y-3.5"
          >
            <div className="rounded-lg bg-[var(--bg-subtle)]/75 px-3 py-2 text-xs text-[var(--text-secondary)]">
              此操作将同步更新该分类下的 <strong className="text-[var(--text-primary)]">{editingCategory.count}</strong>{' '}
              个网站（修改永久保存，重新同步 Ego Lite 也不会覆盖；改为已有分类名即可合并）。
            </div>

            {editingCategory.level === 'top' ? (
              <div>
                <label className={LABEL_CLASS} htmlFor="cat-rename-top">
                  新的一级分类名称 *
                </label>
                <input
                  id="cat-rename-top"
                  required
                  value={catNewTop}
                  onChange={(e) => setCatNewTop(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="输入新名称（填已有大类名可合并）"
                />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className={LABEL_CLASS} htmlFor="cat-move-top">
                    所属一级分类（可跨大类移动）
                  </label>
                  <AppSelect
                    id="cat-move-top"
                    ariaLabel="目标一级分类"
                    size="md"
                    fullWidth
                    value={catCustomTop ? NEW_CATEGORY_SENTINEL : catNewTop}
                    onChange={(v) => {
                      if (v === NEW_CATEGORY_SENTINEL) {
                        setCatCustomTop(true);
                        setCatNewTop('');
                      } else {
                        setCatCustomTop(false);
                        setCatNewTop(v);
                      }
                    }}
                    options={[
                      ...categoryTree.map((c) => ({ value: c.name, label: `${c.name} (${c.count})` })),
                      { value: NEW_CATEGORY_SENTINEL, label: '＋ 新建一级分类...' },
                    ]}
                  />
                  {catCustomTop && (
                    <input
                      required
                      value={catNewTop}
                      onChange={(e) => setCatNewTop(e.target.value)}
                      className={INPUT_CLASS}
                      placeholder="输入新的一级分类名称"
                    />
                  )}
                </div>

                <div>
                  <label className={LABEL_CLASS} htmlFor="cat-rename-sub">
                    二级分组名称 *
                  </label>
                  <input
                    id="cat-rename-sub"
                    required
                    value={catNewSub}
                    onChange={(e) => setCatNewSub(e.target.value)}
                    className={INPUT_CLASS}
                    placeholder="输入新分组名（填同大类下已有分组名可合并）"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditingCategory(null)}>
                取消
              </Button>
              <Button type="submit" variant="primary" disabled={savingCategory}>
                {savingCategory ? '保存中...' : '保存分类修改'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Netscape Bookmarks HTML Importer */}
      <Modal
        open={htmlImportOpen}
        onClose={() => setHtmlImportOpen(false)}
        title="导入浏览器书签 HTML"
        widthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            支持从 Safari / Chrome / Edge / Firefox 导出的 <code className="font-mono">bookmarks.html</code> 文件，自动保留文件夹层级并去重导入。
          </p>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverHtml(true);
            }}
            onDragLeave={() => setDragOverHtml(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverHtml(false);
              const file = e.dataTransfer.files?.[0];
              if (!file) return;
              setImportingHtml(true);
              void file
                .text()
                .then((html) => api.importBookmarksHtml(html))
                .then(async (res) => {
                  await onRefresh();
                  setHtmlImportOpen(false);
                  onNotify(`成功导入 ${res.importedCount} 条书签（跳过重复 ${res.skippedCount} 条）`);
                })
                .catch((err) => onNotify(err instanceof Error ? err.message : 'HTML 导入失败'))
                .finally(() => setImportingHtml(false));
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center text-xs transition-colors cursor-pointer ${
              dragOverHtml
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]/40 text-[var(--accent)]'
                : 'border-[var(--border-default)] hover:border-[var(--accent-border)] text-[var(--text-muted)]'
            }`}
          >
            <Upload className="h-5 w-5" />
            <span className="font-medium text-[var(--text-primary)]">
              {importingHtml ? '正在解析并导入书签...' : '点击选择或拖入 bookmarks.html 文件'}
            </span>
            <input
              type="file"
              accept=".html,.htm"
              className="hidden"
              disabled={importingHtml}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setImportingHtml(true);
                void file
                  .text()
                  .then((html) => api.importBookmarksHtml(html))
                  .then(async (res) => {
                    await onRefresh();
                    setHtmlImportOpen(false);
                    onNotify(`成功导入 ${res.importedCount} 条书签（跳过重复 ${res.skippedCount} 条）`);
                  })
                  .catch((err) => onNotify(err instanceof Error ? err.message : 'HTML 导入失败'))
                  .finally(() => setImportingHtml(false));
              }}
            />
          </label>
        </div>
      </Modal>

      <AiOrganizeModal
        open={organizeOpen}
        domain="bookmarks"
        onClose={() => setOrganizeOpen(false)}
        onOpenAiSettings={() => {
          setOrganizeOpen(false);
          onOpenAiSettings?.();
        }}
        onApplied={async (count) => {
          await onRefresh();
          onNotify(`已完成网址智能整理，更新 ${count} 个站点`);
        }}
      />
    </div>
  );
}
