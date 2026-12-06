import { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  CheckSquare,
  Copy,
  ExternalLink,
  Film,
  Heart,
  History,
  Loader2,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plus,
  QrCode,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DouyinQrBeginResult,
  TaskPriority,
  VideoFavoriteItem,
  VideoFavoritesSnapshot,
} from '../../shared/types';
import { AiOrganizeModal } from '../components/AiOrganizeModal';
import { api } from '../lib/api';
import {
  AppAlert,
  AppFilterPills,
  AppSearchField,
  AppSelect,
  AppSwitch,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';

const INSTALL_CMD =
  'tmp_dir="$(mktemp -d)" && curl --fail --location --proto \'=https\' --proto-redir \'=https\' \'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh\' --output "$tmp_dir/install.sh" && sh "$tmp_dir/install.sh" && rm -rf "$tmp_dir"';

function formatCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}w`;
  return String(n);
}

function formatExpiryTime(iso: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function VideoFavoritesModule({
  snapshot,
  loading,
  onRefresh,
  onUpdateCategories,
  onOpenUrl,
  onAddTask,
  onSaveMemory,
  onOpenAiSettings,
  onNotify,
}: {
  snapshot: VideoFavoritesSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onUpdateCategories: (categories: string[]) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onAddTask: (payload: { title: string; priority: TaskPriority; notes: string }) => Promise<void>;
  onSaveMemory: (payload: { title: string; content: string }) => Promise<void>;
  onOpenAiSettings: () => void;
  onNotify: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Sync state & polling
  const [pollingSync, setPollingSync] = useState(false);
  const [aiOrganizeOpen, setAiOrganizeOpen] = useState(false);

  // QR Login Modal
  const [qrOpen, setQrOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrCompleting, setQrCompleting] = useState(false);
  const [qrData, setQrData] = useState<DouyinQrBeginResult | null>(null);
  const [qrError, setQrError] = useState('');

  // Edit Item Modal
  const [editingItem, setEditingItem] = useState<VideoFavoriteItem | null>(null);
  const [editCategory, setEditCategory] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Category Manager Modal
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const items = snapshot?.items ?? [];
  const categories = snapshot?.categories ?? [];
  const auth = snapshot?.auth;
  const sync = snapshot?.sync;
  const isSyncRunning = Boolean(sync?.running) || pollingSync;

  // Poll sync status while running
  useEffect(() => {
    if (!sync?.running && !pollingSync) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.getVideoFavoritesSyncStatus();
        if (!res.sync.running) {
          setPollingSync(false);
          await onRefresh();
          if (res.sync.lastError) {
            onNotify(res.sync.lastError);
          } else {
            onNotify(
              `抖音收藏同步完成：新增 ${res.sync.addedCount} 条，更新 ${res.sync.updatedCount} 条`
            );
          }
        } else {
          await onRefresh();
        }
      } catch {
        setPollingSync(false);
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [sync?.running, pollingSync, onRefresh, onNotify]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let unclassified = 0;
    for (const item of items) {
      const c = item.category?.trim();
      if (!c) {
        unclassified += 1;
      } else {
        counts.set(c, (counts.get(c) || 0) + 1);
      }
    }
    return { counts, unclassified };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (onlyPinned && !item.pinned) return false;
      if (selectedCategory === '__unclassified__') {
        if (item.category?.trim()) return false;
      } else if (selectedCategory !== 'all') {
        if (item.category !== selectedCategory) return false;
      }
      if (!q) return true;
      const hay = [
        item.title,
        item.desc,
        item.authorName,
        item.note,
        item.category,
        ...item.tags,
        ...item.hashtags,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, search, onlyPinned, selectedCategory]);

  async function handleOpenQrLogin() {
    setQrOpen(true);
    setQrLoading(true);
    setQrError('');
    try {
      const res = await api.beginDouyinQrLogin();
      setQrData(res);
      if (res.status === 'success') {
        await onRefresh();
        onNotify('抖音登录态有效，可直接同步收藏');
        setQrOpen(false);
      }
    } catch (err) {
      setQrError(err instanceof Error ? err.message : '获取二维码失败');
    } finally {
      setQrLoading(false);
    }
  }

  async function handleConfirmQrLogin() {
    setQrCompleting(true);
    setQrError('');
    try {
      const res = await api.completeDouyinQrLogin();
      if (res.status === 'success') {
        await onRefresh();
        onNotify('抖音授权登录成功');
        setQrOpen(false);
      } else {
        setQrError(res.message || '手机端尚未确认授权');
      }
    } catch (err) {
      setQrError(err instanceof Error ? err.message : '验证授权失败');
    } finally {
      setQrCompleting(false);
    }
  }

  async function handleStartSync(mode: 'latest' | 'backfill') {
    if (isSyncRunning) return;
    if (auth && (!auth.installed || !auth.loggedIn)) {
      if (!auth.installed) {
        onNotify('请先安装抖音官方 CLI 后再同步');
      } else {
        void handleOpenQrLogin();
      }
      return;
    }
    try {
      setPollingSync(true);
      await api.startDouyinFavoritesSync({
        mode,
        maxPages: mode === 'backfill' ? 5 : 3,
      });
      await onRefresh();
    } catch (err) {
      setPollingSync(false);
      onNotify(err instanceof Error ? err.message : '启动同步失败');
    }
  }

  async function handleCancelSync() {
    try {
      await api.cancelDouyinFavoritesSync();
      onNotify('正在停止同步，已完成页已保存');
    } catch {
      // ignore
    }
  }

  async function handleTogglePin(item: VideoFavoriteItem) {
    try {
      await api.updateVideoFavorite(item.id, { pinned: !item.pinned });
      await onRefresh();
      onNotify(!item.pinned ? '已置顶该视频' : '已取消置顶');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '操作失败');
    }
  }

  function openEditModal(item: VideoFavoriteItem) {
    setEditingItem(item);
    setEditCategory(item.category || '');
    setEditTagsText(item.tags.join(', '));
    setEditNote(item.note || '');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem || savingEdit) return;
    setSavingEdit(true);
    try {
      const nextTags = editTagsText
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await api.updateVideoFavorite(editingItem.id, {
        category: editCategory.trim(),
        tags: nextTags,
        note: editNote,
      });
      await onRefresh();
      setEditingItem(null);
      onNotify('已保存笔记与分类');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteItem(item: VideoFavoriteItem) {
    if (!window.confirm(`确定从本地列表移除「${item.title}」吗？（不会取消你抖音 App 里的收藏）`)) {
      return;
    }
    try {
      await api.deleteVideoFavorite(item.id);
      await onRefresh();
      onNotify('已从本地收藏管理列表移除');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function handleAddCategory() {
    const clean = newCategoryName.trim();
    if (!clean) return;
    if (categories.includes(clean)) {
      onNotify('该分类已存在');
      return;
    }
    await onUpdateCategories([...categories, clean]);
    setNewCategoryName('');
    onNotify(`已添加分类「${clean}」`);
  }

  async function handleDeleteCategory(cat: string) {
    const next = categories.filter((c) => c !== cat);
    if (next.length === 0) {
      onNotify('至少保留一个分类');
      return;
    }
    await onUpdateCategories(next);
    if (selectedCategory === cat) setSelectedCategory('all');
    onNotify(`已删除分类「${cat}」`);
  }

  const filterPills = [
    { id: 'all', label: `全部 ${items.length}` },
    ...categories.map((c) => ({
      id: c,
      label: `${c} ${categoryCounts.counts.get(c) || 0}`,
    })),
    { id: '__unclassified__', label: `待分类 ${categoryCounts.unclassified}` },
  ];

  return (
    <div className="space-y-4">
      <SectionHeader
        title="视频收藏"
        description="通过抖音官方 CLI 安全同步与整理个人收藏，串行限速拉取，不触发风控。"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {items.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAiOrganizeOpen(true)}
                disabled={isSyncRunning}
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                AI 智能分类
              </Button>
            )}
            {isSyncRunning ? (
              <Button variant="danger" size="sm" onClick={() => void handleCancelSync()}>
                <Square className="h-3.5 w-3.5" />
                停止同步 ({sync?.currentPage || 0}/{sync?.maxPages || 0})
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleStartSync('backfill')}
                  disabled={Boolean(auth?.installed && !auth.loggedIn && items.length === 0)}
                >
                  <History className="h-3.5 w-3.5" />
                  {items.length === 0 ? '首次拉取 5 页' : '继续拉取更早收藏'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleStartSync('latest')}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  同步最新
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* CLI & Auth Status Strip */}
      {auth && !auth.installed ? (
        <AppAlert
          status="warning"
          title="尚未检测到本机 douyin-open-cli"
          description={
            <div className="mt-1 space-y-2">
              <p className="text-xs text-[var(--text-secondary)]">
                视频收藏依赖抖音官方命令行工具（纯只读接口、不碰 Cookie）。请在终端执行下方官方命令安装后点击「重新检测」：
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px]">
                  {INSTALL_CMD}
                </code>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    await navigator.clipboard.writeText(INSTALL_CMD);
                    onNotify('已复制官方安装命令');
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制
                </Button>
                <Button size="sm" variant="primary" onClick={() => void onRefresh()}>
                  重新检测
                </Button>
              </div>
            </div>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={auth?.loggedIn ? 'success' : 'warning'}>
              {auth?.loggedIn ? '抖音已授权' : '未扫码登录'}
            </Badge>
            {auth?.version && (
              <span className="text-[11px] text-[var(--text-muted)]">
                douyin-open-cli v{auth.version}
              </span>
            )}
            {auth?.loggedIn && auth.expiresAt && (
              <span className="text-[11px] text-[var(--text-muted)]">
                授权有效至 {formatExpiryTime(auth.expiresAt)}
              </span>
            )}
            {sync?.lastSyncedAt && (
              <span className="text-[11px] text-[var(--text-muted)]">
                · 上次同步 {new Date(sync.lastSyncedAt).toLocaleString('zh-CN')}
                {sync.hasMoreHistory ? ' · 仍有更早历史可拉取' : ' · 已同步全部历史'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isSyncRunning && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--accent)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在安全串行拉取第 {sync?.currentPage || 1}/{sync?.maxPages || 1} 页 · 新增{' '}
                {sync?.addedCount || 0} 条
              </span>
            )}
            <Button size="sm" variant="secondary" onClick={() => void handleOpenQrLogin()}>
              <QrCode className="h-3.5 w-3.5" />
              {auth?.loggedIn ? '重新扫码' : '抖音扫码授权'}
            </Button>
          </div>
        </div>
      )}

      {sync?.lastError && !isSyncRunning && (
        <AppAlert status="danger" title="上次同步提示" description={sync.lastError} />
      )}

      {/* Search & Category Filter */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-[240px] flex-1 max-w-md">
            <AppSearchField
              value={search}
              onChange={setSearch}
              placeholder="搜索视频标题、作者、话题标签或个人笔记..."
              ariaLabel="搜索收藏视频"
              fullWidth
            />
          </div>
          <div className="flex items-center gap-3">
            <AppSwitch
              checked={onlyPinned}
              onChange={setOnlyPinned}
              label="仅看置顶"
              size="sm"
            />
            <Button variant="secondary" size="sm" onClick={() => setCatManagerOpen(true)}>
              <Pencil className="h-3.5 w-3.5" />
              管理分类
            </Button>
          </div>
        </div>

        <AppFilterPills
          value={selectedCategory}
          onChange={setSelectedCategory}
          items={filterPills}
          ariaLabel="视频收藏分类"
        />
      </div>

      {/* Content Grid */}
      {loading && !snapshot ? (
        <div className="py-12 text-center text-xs text-[var(--text-muted)]">
          正在加载本地视频收藏库...
        </div>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={<Film className="h-8 w-8 text-[var(--text-muted)]" />}
          title={items.length === 0 ? '尚未同步抖音收藏' : '没有匹配的收藏视频'}
          description={
            items.length === 0
              ? '点击右上角「同步最新」或「首次拉取 5 页」，会按每秒级串行节奏安全写入本地知识库（后续支持跨页断点续传）。'
              : '换个关键词或切换分类筛选试试。'
          }
          action={
            items.length === 0 && auth?.installed ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  void (auth.loggedIn ? handleStartSync('latest') : handleOpenQrLogin())
                }
              >
                {auth.loggedIn ? '立即同步收藏' : '抖音扫码授权'}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredItems.map((item) => {
            const expanded = Boolean(expandedIds[item.id]);
            const displayTags = Array.from(new Set([...item.tags, ...item.hashtags])).slice(0, 6);
            return (
              <Card key={item.id} className="p-4 space-y-2.5">
                {/* Top row: author + date + category + pin */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="truncate font-medium text-[var(--text-secondary)]">
                      @{item.authorName}
                    </span>
                    {item.publishedAt && <span>· {item.publishedAt}</span>}
                    {item.category ? (
                      <Badge tone="accent">{item.category}</Badge>
                    ) : (
                      <Badge tone="neutral">待分类</Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(item)}
                      title={item.pinned ? '取消置顶' : '置顶'}
                      className={`rounded-lg p-1 transition-colors cursor-pointer ${
                        item.pinned
                          ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {item.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteItem(item)}
                      title="从本地移除"
                      className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Title & Desc */}
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  {item.desc && item.desc !== item.title && (
                    <p
                      className={`text-xs leading-relaxed text-[var(--text-secondary)] ${
                        expanded ? '' : 'line-clamp-2'
                      }`}
                    >
                      {item.desc}
                    </p>
                  )}
                  {item.desc && item.desc.length > 90 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {expanded ? '收起文案' : '展开全部文案'}
                    </button>
                  )}
                </div>

                {/* Tags */}
                {displayTags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {displayTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* User Note */}
                {item.note && (
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">笔记：</span>
                    {item.note}
                  </div>
                )}

                {/* Footer: Stats + Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)]/70 pt-2">
                  <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3 w-3" />
                      {formatCount(item.stats.digg)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="h-3 w-3" />
                      {formatCount(item.stats.comment)}
                    </span>
                    <span>收藏 {formatCount(item.stats.collect)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onOpenUrl(item.shareUrl)}
                    >
                      <ExternalLink className="h-3 w-3" />
                      原视频
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openEditModal(item)}>
                      <Pencil className="h-3 w-3" />
                      笔记/分类
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void onAddTask({
                          title: `整理视频：${item.title.slice(0, 32)}`,
                          priority: 'p2',
                          notes: `作者：@${item.authorName}\n链接：${item.shareUrl}\n摘要：${item.desc.slice(0, 200)}`,
                        })
                      }
                    >
                      <CheckSquare className="h-3 w-3" />
                      转任务
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void onSaveMemory({
                          title: `抖音收藏：${item.title.slice(0, 28)}`,
                          content: `- 作者：@${item.authorName}（${item.publishedAt || '未知日期'}）\n- 链接：${item.shareUrl}\n- 内容：${item.desc}\n${item.note ? `- 个人笔记：${item.note}\n` : ''}`,
                        })
                      }
                    >
                      <BookMarked className="h-3 w-3" />
                      存记忆
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* QR Login Modal */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title="抖音扫码授权（官方 CLI）"
        widthClass="max-w-md"
      >
        <div className="space-y-4 text-center">
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            请使用手机抖音「扫一扫」扫描下方二维码确认授权，仅用于读取你自己的收藏列表。
          </p>
          {qrLoading ? (
            <div className="flex flex-col items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
              正在生成授权二维码...
            </div>
          ) : qrData?.qrDataUrl ? (
            <div className="flex flex-col items-center gap-2">
              <img
                src={qrData.qrDataUrl}
                alt="抖音登录二维码"
                className="h-48 w-48 rounded-xl border border-[var(--border-default)] bg-white p-2"
              />
              {qrData.expiresAt && (
                <div className="text-[11px] text-[var(--text-muted)]">
                  有效期至 {formatExpiryTime(qrData.expiresAt)}
                </div>
              )}
            </div>
          ) : null}
          {qrError && (
            <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {qrError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setQrOpen(false)}>
              取消
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleOpenQrLogin()}
              disabled={qrLoading || qrCompleting}
            >
              刷新二维码
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleConfirmQrLogin()}
              disabled={qrLoading || qrCompleting || !qrData?.qrDataUrl}
            >
              {qrCompleting ? '正在校验...' : '我已扫码确认'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Note & Category Modal */}
      <Modal
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title="编辑视频笔记与分类"
        widthClass="max-w-lg"
      >
        {editingItem && (
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3">
            <div className="text-xs font-medium text-[var(--text-primary)] line-clamp-2">
              {editingItem.title}
            </div>
            <div>
              <label className={LABEL_CLASS}>所属分类</label>
              <AppSelect
                value={editCategory}
                onChange={setEditCategory}
                options={[
                  { value: '', label: '待分类' },
                  ...categories.map((c) => ({ value: c, label: c })),
                ]}
                fullWidth
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>自定义标签（逗号分隔）</label>
              <input
                type="text"
                value={editTagsText}
                onChange={(e) => setEditTagsText(e.target.value)}
                placeholder="例如：Prompt, 开源项目, 待实操"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>个人笔记 / 摘录要点</label>
              <textarea
                rows={4}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="记录核心方法、工具地址或后续待办想法..."
                className={`${INPUT_CLASS} resize-y`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setEditingItem(null)}>
                取消
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingEdit}>
                {savingEdit ? '保存中...' : '保存'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Category Manager Modal */}
      <Modal
        open={catManagerOpen}
        onClose={() => setCatManagerOpen(false)}
        title="管理视频收藏分类"
        widthClass="max-w-md"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddCategory();
                }
              }}
              placeholder="输入新分类名称..."
              className={`${INPUT_CLASS} flex-1`}
            />
            <Button variant="primary" size="sm" onClick={() => void handleAddCategory()}>
              <Plus className="h-3.5 w-3.5" />
              添加
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <span
                key={cat}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs"
              >
                <span>{cat}</span>
                <button
                  type="button"
                  onClick={() => void handleDeleteCategory(cat)}
                  aria-label={`删除 ${cat}`}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex justify-end pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCatManagerOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>

      {/* AI Organize Modal */}
      <AiOrganizeModal
        open={aiOrganizeOpen}
        domain="video_favorites"
        categories={categories}
        onClose={() => setAiOrganizeOpen(false)}
        onApplied={async (count) => {
          await onRefresh();
          onNotify(`已完成 ${count} 条收藏视频的 AI 分类与打标`);
        }}
        onOpenAiSettings={() => {
          setAiOrganizeOpen(false);
          onOpenAiSettings();
        }}
      />
    </div>
  );
}
