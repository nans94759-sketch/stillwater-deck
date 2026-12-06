import { useMemo, useState } from 'react';
import {
  AppWindow,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  FolderSearch,
  Globe,
  MessageSquare,
  Monitor,
  Palette,
  Pencil,
  Pin,
  PinOff,
  PlayCircle,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import type { AppMeta, ScannedApp } from '../../shared/types';
import { AiOrganizeModal } from '../components/AiOrganizeModal';
import { AppIcon } from '../components/AppIcon';
import {
  AppFilterPills,
  AppSearchField,
  Button,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';

const CATEGORY_ORDER = [
  'AI 工具',
  '开发工具',
  '浏览器',
  '效率办公',
  '设计与创意',
  '沟通协作',
  '影音娱乐',
  '实用工具',
  '系统内置',
];

function CategoryIcon({ category, active = false }: { category: string; active?: boolean }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  const color = (tone: string) => (active ? `${cls} text-white` : `${cls} ${tone}`);
  switch (category) {
    case 'AI 工具':
      return <Sparkles className={color('text-violet-500')} />;
    case '开发工具':
      return <Terminal className={color('text-blue-500')} />;
    case '浏览器':
      return <Globe className={color('text-sky-500')} />;
    case '效率办公':
      return <Briefcase className={color('text-emerald-500')} />;
    case '设计与创意':
      return <Palette className={color('text-pink-500')} />;
    case '沟通协作':
      return <MessageSquare className={color('text-teal-500')} />;
    case '影音娱乐':
      return <PlayCircle className={color('text-amber-500')} />;
    case '实用工具':
      return <Wrench className={color('text-slate-500')} />;
    case '系统内置':
      return <Monitor className={color('text-[var(--text-muted)]')} />;
    default:
      return <AppWindow className={color('text-[var(--text-muted)]')} />;
  }
}

export function SoftwareModule({
  apps,
  onLaunch,
  onReveal,
  onUpdateMeta,
  onRefresh,
  onOpenAiSettings,
  onNotify,
}: {
  apps: ScannedApp[];
  onLaunch: (app: ScannedApp) => void;
  onReveal: (appPath: string) => void;
  onUpdateMeta: (appPath: string, patch: Partial<AppMeta>) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenAiSettings?: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('全部');
  const [refreshing, setRefreshing] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
    系统内置: true,
  });
  const [editing, setEditing] = useState<ScannedApp | null>(null);
  const [catDraft, setCatDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinQuery, setPinQuery] = useState('');
  const [pinCat, setPinCat] = useState('全部');
  const [togglingPath, setTogglingPath] = useState<string | null>(null);
  const [organizeOpen, setOrganizeOpen] = useState(false);

  const categoryStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of apps) {
      counts.set(app.meta.category, (counts.get(app.meta.category) ?? 0) + 1);
    }
    const ordered = [
      ...CATEGORY_ORDER.filter((c) => counts.has(c)),
      ...Array.from(counts.keys())
        .filter((c) => !CATEGORY_ORDER.includes(c))
        .sort((a, b) => a.localeCompare(b, 'zh-CN')),
    ];
    return ordered.map((name) => ({ name, count: counts.get(name) ?? 0 }));
  }, [apps]);

  const pinnedApps = useMemo(() => apps.filter((a) => a.meta.pinned), [apps]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((a) => {
      if (activeCategory !== '全部' && a.meta.category !== activeCategory) return false;
      if (
        q &&
        !a.name.toLowerCase().includes(q) &&
        !a.meta.category.toLowerCase().includes(q) &&
        !a.meta.note.toLowerCase().includes(q) &&
        !(a.description || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [apps, activeCategory, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, ScannedApp[]>();
    for (const app of filtered) {
      const list = map.get(app.meta.category) ?? [];
      list.push(app);
      map.set(app.meta.category, list);
    }
    const orderedKeys = [
      ...CATEGORY_ORDER.filter((c) => map.has(c)),
      ...Array.from(map.keys())
        .filter((c) => !CATEGORY_ORDER.includes(c))
        .sort((a, b) => a.localeCompare(b, 'zh-CN')),
    ];
    return orderedKeys.map((name) => ({
      name,
      items: map.get(name) ?? [],
    }));
  }, [filtered]);

  const showPinnedDock = activeCategory === '全部' && !query.trim();
  const isSearching = Boolean(query.trim());

  const pinPickerApps = useMemo(() => {
    const q = pinQuery.trim().toLowerCase();
    return apps
      .filter((a) => {
        if (pinCat !== '全部' && a.meta.category !== pinCat) return false;
        if (
          q &&
          !a.name.toLowerCase().includes(q) &&
          !a.meta.category.toLowerCase().includes(q) &&
          !a.meta.note.toLowerCase().includes(q) &&
          !(a.description || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.meta.pinned !== b.meta.pinned) return a.meta.pinned ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
  }, [apps, pinCat, pinQuery]);

  async function togglePinApp(app: ScannedApp) {
    setTogglingPath(app.path);
    try {
      await onUpdateMeta(app.path, { pinned: !app.meta.pinned });
    } finally {
      setTogglingPath(null);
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

  function toggleGroup(name: string) {
    setCollapsed((prev) => ({ ...prev, [name]: !prev[name] }));
  }

  function openEdit(app: ScannedApp) {
    setEditing(app);
    setCatDraft(app.meta.category);
    setNoteDraft(app.meta.note);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    await onUpdateMeta(editing.path, {
      category: catDraft.trim() || '实用工具',
      note: noteDraft.trim(),
    });
    setEditing(null);
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="软件管理"
        description={`共识别 ${apps.length} 款本机应用 · 点击图标直接启动`}
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setOrganizeOpen(true)}>
              <Sparkles className="h-3.5 w-3.5" />
              AI 智能分类
            </Button>
            <Button variant="secondary" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              重新扫描
            </Button>
          </div>
        }
      />

      {/* Search + Category Pills */}
      <div className="space-y-2.5">
        <AppSearchField
          ariaLabel="搜索软件名称、分类或备注"
          value={query}
          onChange={setQuery}
          placeholder="搜索软件名称、分类或备注..."
          className="w-full sm:max-w-xs"
        />

        <AppFilterPills
          ariaLabel="按软件分类筛选"
          value={activeCategory}
          onChange={setActiveCategory}
          items={[
            { id: '全部', label: '全部', count: apps.length },
            ...categoryStats.map((cat) => ({
              id: cat.name,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <CategoryIcon category={cat.name} active={activeCategory === cat.name} />
                  <span>{cat.name}</span>
                </span>
              ),
              count: cat.count,
            })),
          ]}
        />
      </div>

      {/* Pinned Quick-Launch Dock */}
      {showPinnedDock && (
        <section className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)]/45 p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
              <Pin className="h-3.5 w-3.5" />
              <span>置顶常用</span>
              <span className="tabular-nums opacity-75">({pinnedApps.length})</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                同步显示在总览首页
              </span>
              <button
                type="button"
                onClick={() => {
                  setPinQuery('');
                  setPinCat('全部');
                  setPinModalOpen(true);
                }}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--accent-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white cursor-pointer"
              >
                <SlidersHorizontal className="h-3 w-3" />
                编辑置顶
              </button>
            </div>
          </div>
          {pinnedApps.length === 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--accent-border)] bg-[var(--bg-surface)]/70 px-3 py-2.5 text-xs text-[var(--text-muted)]">
              <span>暂未置顶任何软件，点击右侧挑选常用应用固定在此。</span>
              <button
                type="button"
                onClick={() => setPinModalOpen(true)}
                className="shrink-0 font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                选择软件
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {pinnedApps.map((app) => (
                <div
                  key={`pinned-${app.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onLaunch(app)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onLaunch(app);
                    }
                  }}
                  title={
                    app.meta.note || app.description
                      ? `${app.name} · ${app.meta.note || app.description}`
                      : `启动 ${app.name}`
                  }
                  className="group relative flex items-center gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 pr-7 text-left transition-all hover:border-[var(--accent-border)] hover:shadow-sm active:scale-[0.99] cursor-pointer"
                >
                  <AppIcon app={app} size="md" className="transition-transform group-hover:scale-105" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {app.name}
                    </div>
                    <div className="truncate text-[10px] text-[var(--text-muted)]">
                      {app.meta.note || app.description || app.meta.category}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void togglePinApp(app);
                    }}
                    title="移出置顶"
                    aria-label={`将 ${app.name} 移出置顶`}
                    className="absolute right-1.5 top-1.5 rounded p-0.5 text-[var(--text-muted)] opacity-55 transition-all hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Categorized App Grid */}
      {grouped.length === 0 ? (
        <EmptyState
          icon={<AppWindow className="h-5 w-5" />}
          title="没有匹配的软件"
          description="尝试清空搜索词或切换其他分类。"
        />
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => {
            const isCollapsed =
              !isSearching && activeCategory === '全部' && Boolean(collapsed[group.name]);
            return (
              <section key={group.name} className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.name)}
                  className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-left transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <CategoryIcon category={group.name} />
                    <h2 className="text-xs font-semibold tracking-wide text-[var(--text-primary)]">
                      {group.name}
                    </h2>
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                      {group.items.length}
                    </span>
                  </div>
                  <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    {isCollapsed ? (
                      <>
                        <span>展开</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {group.items.map((app) => (
                      <div
                        key={app.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onLaunch(app)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onLaunch(app);
                          }
                        }}
                        title={
                          app.meta.note || app.description
                            ? `${app.name} — ${app.meta.note || app.description}`
                            : `点击启动 ${app.name}`
                        }
                        className="group relative flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 transition-all hover:border-[var(--accent-border)] hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)] active:scale-[0.99] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent-border)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <AppIcon
                            app={app}
                            size="lg"
                            className="transition-transform duration-150 group-hover:scale-105"
                          />

                          <div
                            className="flex items-center gap-0.5 opacity-55 transition-opacity group-hover:opacity-100"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => void onUpdateMeta(app.path, { pinned: !app.meta.pinned })}
                              title={app.meta.pinned ? '取消置顶' : '置顶'}
                              aria-label={app.meta.pinned ? '取消置顶' : '置顶'}
                              className={`rounded-md p-1 transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer ${
                                app.meta.pinned
                                  ? 'text-[var(--accent)] opacity-100'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {app.meta.pinned ? (
                                <PinOff className="h-3.5 w-3.5" />
                              ) : (
                                <Pin className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onReveal(app.path)}
                              title="在访达中定位"
                              aria-label="在访达中定位"
                              className="rounded-md p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <FolderSearch className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(app)}
                              title="编辑分类与备注"
                              aria-label="编辑分类与备注"
                              className="rounded-md p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-2.5 min-w-0">
                          <div className="truncate text-[13px] font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                            {app.name}
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] leading-[1.45] text-[var(--text-muted)]">
                            {app.meta.note || app.description || '点击启动'}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        title={`编辑软件 · ${editing?.name ?? ''}`}
        onClose={() => setEditing(null)}
      >
        <form onSubmit={saveEdit} className="space-y-3.5">
          {editing && (
            <div className="flex items-center gap-3 rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
              <AppIcon app={editing} size="md" />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {editing.name}
                </div>
                <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {editing.path}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className={LABEL_CLASS} htmlFor="app-cat">
              所属分类
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {CATEGORY_ORDER.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCatDraft(preset)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    catDraft === preset
                      ? 'bg-[var(--accent)] text-white'
                      : 'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              id="app-cat"
              value={catDraft}
              onChange={(e) => setCatDraft(e.target.value)}
              className={INPUT_CLASS}
              placeholder="可点上方快捷选择，或输入自定义分类..."
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="app-note">
              简短备注（可选）
            </label>
            <textarea
              id="app-note"
              rows={2}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              className={INPUT_CLASS}
              placeholder={editing?.description ? `留空则显示默认说明：${editing.description}` : '输入自定义一句话说明...'}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary">
              保存
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={pinModalOpen}
        title={`编辑置顶常用软件 (${pinnedApps.length})`}
        onClose={() => setPinModalOpen(false)}
        widthClass="max-w-2xl"
      >
        <div className="space-y-3.5">
          {/* Currently Pinned Chips */}
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>当前已置顶（点击 × 移除，实时保存）</span>
              <span className="tabular-nums">{pinnedApps.length} 款</span>
            </div>
            {pinnedApps.length === 0 ? (
              <p className="py-1 text-xs text-[var(--text-muted)]">暂无置顶软件，在下方勾选即可添加。</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {pinnedApps.map((app) => (
                  <span
                    key={`chip-${app.id}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--bg-surface)] py-0.5 pl-1.5 pr-2 text-xs font-medium text-[var(--text-primary)]"
                  >
                    <AppIcon app={app} size="sm" className="!h-4 !w-4" />
                    <span className="max-w-[140px] truncate">{app.name}</span>
                    <button
                      type="button"
                      disabled={togglingPath === app.path}
                      onClick={() => void togglePinApp(app)}
                      aria-label={`移除置顶 ${app.name}`}
                      className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Search & Category Filter */}
          <div className="space-y-2">
            <AppSearchField
              ariaLabel="搜索要置顶或取消置顶的软件"
              value={pinQuery}
              onChange={setPinQuery}
              placeholder="搜索要置顶或取消置顶的软件..."
              className="w-full"
            />

            <AppFilterPills
              ariaLabel="按置顶分类筛选软件"
              value={pinCat}
              onChange={setPinCat}
              items={['全部', ...categoryStats.map((c) => c.name)].map((catName) => ({
                id: catName,
                label: catName,
              }))}
            />
          </div>

          {/* Selectable App Grid */}
          <div className="grid max-h-[340px] grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
            {pinPickerApps.map((app) => {
              const pinned = app.meta.pinned;
              const busy = togglingPath === app.path;
              return (
                <button
                  key={`pick-${app.id}`}
                  type="button"
                  disabled={busy}
                  onClick={() => void togglePinApp(app)}
                  className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer ${
                    pinned
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/70'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                  } ${busy ? 'opacity-60' : ''}`}
                >
                  <AppIcon app={app} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {app.name}
                    </div>
                    <div className="truncate text-[10px] text-[var(--text-muted)]">
                      {app.meta.note || app.description || app.meta.category}
                    </div>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      pinned
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-transparent'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                  </span>
                </button>
              );
            })}
            {pinPickerApps.length === 0 && (
              <div className="col-span-full py-8 text-center text-xs text-[var(--text-muted)]">
                没有匹配的软件
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-2.5">
            <span className="text-[11px] text-[var(--text-muted)]">
              勾选即保存，并同步更新总览首页「置顶软件一键启动」
            </span>
            <Button variant="primary" size="sm" onClick={() => setPinModalOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>

      <AiOrganizeModal
        open={organizeOpen}
        domain="apps"
        onClose={() => setOrganizeOpen(false)}
        onOpenAiSettings={() => {
          setOrganizeOpen(false);
          onOpenAiSettings?.();
        }}
        onApplied={async (count) => {
          await onRefresh();
          onNotify?.(`已智能更新 ${count} 款软件分类与说明`);
        }}
      />
    </div>
  );
}
