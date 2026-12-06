import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Brain,
  Edit3,
  FolderOpen,
  FolderPlus,
  Pin,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DiscoveredNoteVault,
  PersonalMemoryDocDetail,
  PersonalMemoryMount,
  PersonalMemorySnapshot,
  PersonalMemorySource,
} from '../../shared/types';
import { detectSuspectedSecret } from '../../shared/secretGuard';
import { api } from '../lib/api';
import { formatShortDate } from '../lib/format';
import { MarkdownView } from '../components/MarkdownView';
import { PathPickerInput } from '../components/PathPickerInput';
import {
  AppFilterPills,
  AppSearchField,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  SectionHeader,
} from '../components/ui';

const SOURCE_META: Record<
  PersonalMemorySource,
  { label: string; tone: 'accent' | 'neutral' | 'success' }
> = {
  vault: { label: '止水台记忆库', tone: 'accent' },
  ai_tool: { label: 'AI 工具记忆', tone: 'success' },
  mounted: { label: '外部挂载', tone: 'neutral' },
};

function shortenHome(p: string): string {
  return p.replace(/^\/Users\/[^/]+/, '~');
}

export function PersonalMemoryModule({
  snapshot,
  loading,
  onRefresh,
  onTogglePinForAi,
  onUpdateMounts,
  onOpenPath,
  onNotify,
}: {
  snapshot: PersonalMemorySnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onTogglePinForAi: (docId: string, currentlyPinned: boolean, title: string) => Promise<void>;
  onUpdateMounts: (mounts: PersonalMemoryMount[]) => Promise<void>;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const [sourceFilter, setSourceFilter] = useState<'all' | PersonalMemorySource>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PersonalMemoryDocDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Edit mode for vault docs
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // New doc modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('个人记忆');
  const [newTags, setNewTags] = useState('');
  const [newContent, setNewContent] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // Mount external folder/md modal
  const [mountOpen, setMountOpen] = useState(false);
  const [mountLabel, setMountLabel] = useState('');
  const [mountPath, setMountPath] = useState('');
  const [discoveredVaults, setDiscoveredVaults] = useState<DiscoveredNoteVault[]>([]);

  useEffect(() => {
    if (!mountOpen) return;
    let cancelled = false;
    void api
      .discoverNoteVaults()
      .then((res) => {
        if (!cancelled) setDiscoveredVaults(res.vaults);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mountOpen]);

  const docs = snapshot?.docs ?? [];

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      if (sourceFilter !== 'all' && d.source !== sourceFilter) return false;
      if (q) {
        const hay = [d.title, d.category, d.sourceLabel, d.preview, ...d.tags].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, sourceFilter, query]);

  // Auto-select first doc
  useEffect(() => {
    if (filteredDocs.length === 0) {
      setSelectedId(null);
      setDetail(null);
      return;
    }
    if (!selectedId || !filteredDocs.some((d) => d.id === selectedId)) {
      setSelectedId(filteredDocs[0].id);
    }
  }, [filteredDocs, selectedId]);

  // Load selected doc detail
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    setLoadingDetail(true);
    setDetailError('');
    setIsEditing(false);
    setEditError('');
    api
      .getPersonalMemoryDoc(selectedId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res);
          setEditDraft(res.content);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDetail(null);
          setDetailError(
            err instanceof Error ? err.message : '文档读取失败（本地服务可能刚重启，请点击重试）'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, snapshot?.scannedAt, reloadNonce]);

  async function handleSaveEdit() {
    if (!detail || !detail.editable) return;
    setEditError('');
    const suspected = detectSuspectedSecret([editDraft]);
    if (suspected) {
      setEditError(`安全拦截：检测到疑似敏感凭证（${suspected}），请移除后再保存。`);
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await api.updatePersonalMemoryDoc(detail.slug, editDraft);
      setDetail(updated);
      setIsEditing(false);
      await onRefresh();
      onNotify(`已保存「${updated.title}」`);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleCreateDoc(e: React.FormEvent) {
    e.preventDefault();
    setCreateError('');
    if (!newTitle.trim()) return;
    const tags = newTags
      .split(/[,，、]/)
      .map((t) => t.trim())
      .filter(Boolean);
    const suspected = detectSuspectedSecret([newTitle, newContent, ...tags]);
    if (suspected) {
      setCreateError(`安全拦截：检测到疑似敏感凭证（${suspected}），请移除后再创建。`);
      return;
    }
    setCreating(true);
    try {
      const created = await api.createPersonalMemoryDoc({
        title: newTitle.trim(),
        category: newCategory.trim() || '个人记忆',
        tags,
        content: newContent,
      });
      setCreateOpen(false);
      setNewTitle('');
      setNewTags('');
      setNewContent('');
      await onRefresh();
      setSelectedId(created.id);
      onNotify(`已新建个人记忆「${created.title}」`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '新建失败');
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteDoc(doc: PersonalMemoryDocDetail) {
    if (!doc.editable) return;
    try {
      await api.deletePersonalMemoryDoc(doc.slug);
      setSelectedId(null);
      setDetail(null);
      await onRefresh();
      onNotify(`已删除「${doc.title}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function handleAddMount(e: React.FormEvent) {
    e.preventDefault();
    if (!mountPath.trim()) return;
    const current = snapshot?.mounts ?? [];
    const next: PersonalMemoryMount[] = [
      ...current,
      {
        id: `mnt-${Date.now()}`,
        label: mountLabel.trim() || mountPath.trim().split('/').filter(Boolean).pop() || '外部记忆',
        path: mountPath.trim(),
      },
    ];
    await onUpdateMounts(next);
    setMountLabel('');
    setMountPath('');
    onNotify('已挂载外部个人目录/MD');
  }

  async function handleRemoveMount(id: string) {
    const next = (snapshot?.mounts ?? []).filter((m) => m.id !== id);
    await onUpdateMounts(next);
    onNotify('已移除外部挂载');
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="个人信息与记忆"
        description="统一管理关于你的个人档案 MD、长期原则记忆与本机 AI 工具记忆；标记为「AI 核心背景」的文档将自动赋能全局 AI 助手。"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setMountOpen(true)}>
              <FolderPlus className="h-3.5 w-3.5" />
              挂载外部目录 ({snapshot?.mounts.length ?? 0})
            </Button>
            <Button variant="secondary" onClick={() => void onRefresh()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              新建记忆 MD
            </Button>
          </div>
        }
      />

      {/* Top Info Strip */}
      <Card className="p-3.5 bg-[var(--bg-subtle)]/70 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <span>
            已聚合 <strong className="text-[var(--text-primary)]">{snapshot?.totals.all ?? 0}</strong> 篇文档
            （内置记忆库 {snapshot?.totals.vault ?? 0} · AI 工具记忆 {snapshot?.totals.aiTool ?? 0} · 外部挂载{' '}
            {snapshot?.totals.mounted ?? 0}），其中{' '}
            <strong className="text-[var(--accent)]">{snapshot?.totals.pinnedForAi ?? 0}</strong> 篇已设为「AI 核心背景」。
          </span>
        </div>
        {snapshot?.vaultDir && (
          <button
            type="button"
            onClick={() => onOpenPath(snapshot.vaultDir, false)}
            className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            打开记忆库目录
          </button>
        )}
      </Card>

      {/* Split-pane Reader / Editor */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Navigation Rail */}
        <Card className="lg:col-span-4 p-3 space-y-3 flex flex-col max-h-[72vh]">
          <AppSearchField
            ariaLabel="搜索记忆标题、标签或摘要"
            value={query}
            onChange={setQuery}
            placeholder="搜索标题、标签或摘要..."
            className="w-full"
          />

          <AppFilterPills
            ariaLabel="按来源筛选记忆文档"
            value={sourceFilter}
            onChange={(v) => setSourceFilter(v as typeof sourceFilter)}
            items={[
              { id: 'all', label: '全部', count: snapshot?.totals.all ?? 0 },
              { id: 'vault', label: '我的档案', count: snapshot?.totals.vault ?? 0 },
              { id: 'ai_tool', label: 'AI 记忆', count: snapshot?.totals.aiTool ?? 0 },
              { id: 'mounted', label: '挂载', count: snapshot?.totals.mounted ?? 0 },
            ]}
          />

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
            {filteredDocs.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                暂无匹配的记忆文档
              </div>
            ) : (
              filteredDocs.map((doc) => {
                const active = doc.id === selectedId;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      if (doc.id === selectedId && !detail) {
                        setReloadNonce((n) => n + 1);
                      } else {
                        setSelectedId(doc.id);
                      }
                    }}
                    className={`w-full rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/35'
                        : 'border-transparent hover:bg-[var(--bg-subtle)]/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)] line-clamp-1">
                        {doc.title}
                      </span>
                      {doc.pinnedForAi && (
                        <span
                          title="已设为全局 AI 助手核心背景"
                          className="shrink-0 inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]"
                        >
                          <Brain className="h-2.5 w-2.5" />
                          AI背景
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                      <Badge tone={SOURCE_META[doc.source].tone}>{doc.sourceLabel}</Badge>
                      <span>·</span>
                      <span className="tabular-nums">{formatShortDate(doc.updatedAt)}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)] line-clamp-2">
                      {doc.preview}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Right Reader / Editor Pane */}
        <Card className="lg:col-span-8 p-5 flex flex-col min-h-[520px] max-h-[72vh]">
          {!detail ? (
            <EmptyState
              icon={<BookOpen className="h-5 w-5" />}
              title={
                loadingDetail
                  ? '正在加载文档...'
                  : detailError
                    ? '记忆文档加载失败'
                    : '选择左侧一篇记忆文档'
              }
              description={
                detailError ||
                '内置记忆库支持直接在右侧阅读与编辑；AI 工具记忆与外部目录文档以只读模式安全展示。'
              }
              action={
                detailError && selectedId ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setReloadNonce((n) => n + 1)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    重新加载
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-default)] pb-3.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      {detail.title}
                    </h2>
                    <Badge tone={SOURCE_META[detail.source].tone}>{detail.sourceLabel}</Badge>
                    <Badge tone="neutral">{detail.category}</Badge>
                    {!detail.editable && <Badge tone="neutral">只读</Badge>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-muted)]">
                    <span className="font-mono truncate max-w-md">{shortenHome(detail.path)}</span>
                    <span>·</span>
                    <span className="tabular-nums">{detail.charCount} 字</span>
                    <span>·</span>
                    <span className="tabular-nums">更新于 {formatShortDate(detail.updatedAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button
                    variant={detail.pinnedForAi ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() =>
                      void onTogglePinForAi(detail.id, detail.pinnedForAi, detail.title)
                    }
                  >
                    <Pin className="h-3.5 w-3.5" />
                    {detail.pinnedForAi ? '已作 AI 背景' : '设为 AI 背景'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenPath(detail.path, true)}
                    title="在访达中定位"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </Button>
                  {detail.editable && !isEditing && (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditDraft(detail.content);
                          setEditError('');
                          setIsEditing(true);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        编辑
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDeleteDoc(detail)}
                        ariaLabel="删除文档"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                      </Button>
                    </>
                  )}
                  {isEditing && (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setIsEditing(false)}
                      >
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit()}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingEdit ? '保存中...' : '保存'}
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {editError && (
                <div className="mt-3 rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                  {editError}
                </div>
              )}

              <div className="mt-4 flex-1 overflow-y-auto pr-1">
                {isEditing ? (
                  <textarea
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    className="h-full min-h-[380px] w-full resize-none rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 font-mono text-xs leading-6 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                ) : (
                  <MarkdownView
                    content={detail.content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')}
                  />
                )}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Create New Vault Doc Modal */}
      <Modal
        open={createOpen}
        title="新建个人记忆 Markdown"
        onClose={() => setCreateOpen(false)}
        widthClass="max-w-xl"
      >
        <form onSubmit={handleCreateDoc} className="space-y-3.5">
          {createError && (
            <div className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="mem-title">
                文档标题 / 文件名 *
              </label>
              <input
                id="mem-title"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className={INPUT_CLASS}
                placeholder="如：我的写作风格 / 2026Q4复盘"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="mem-cat">
                分类
              </label>
              <input
                id="mem-cat"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className={INPUT_CLASS}
                placeholder="个人档案 / 原则偏好 / 复盘记忆"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="mem-tags">
              标签（逗号分隔）
            </label>
            <input
              id="mem-tags"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              className={INPUT_CLASS}
              placeholder="如：复盘, 偏好, 产品思考"
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="mem-content">
              Markdown 内容
            </label>
            <textarea
              id="mem-content"
              rows={8}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="# 标题&#10;&#10;记录关于你的背景、原则、偏好或长期记忆..."
              className={`${INPUT_CLASS} font-mono text-xs`}
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--success)]" />
              已开启敏感密钥自动拦截
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button type="submit" variant="primary" disabled={creating}>
                {creating ? '创建中...' : '创建文档'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Mount External Directory / MD Modal */}
      <Modal
        open={mountOpen}
        title="挂载外部个人目录或 Markdown 文件（只读）"
        onClose={() => setMountOpen(false)}
        widthClass="max-w-xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            可挂载你本机的 Obsidian 笔记库、个人资料目录或任意单篇 <code>.md</code> 文件；止水台仅做只读索引与阅读，绝不修改外部源文件。
          </p>

          {(snapshot?.mounts ?? []).length > 0 && (
            <div className="space-y-2">
              <div className={LABEL_CLASS}>已挂载目录 / 文件</div>
              {(snapshot?.mounts ?? []).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">{m.label}</div>
                    <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {shortenHome(m.path)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveMount(m.id)}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    aria-label="移除挂载"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddMount} className="space-y-3 border-t border-[var(--border-default)] pt-3">
            {discoveredVaults.length > 0 && (
              <div className="space-y-1.5">
                <div className={LABEL_CLASS}>自动发现的本机笔记库（点击快速填入）</div>
                <div className="flex flex-wrap gap-1.5">
                  {discoveredVaults.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setMountLabel(v.label.replace(/^Obsidian:\s*/, ''));
                        setMountPath(v.path);
                      }}
                      className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer transition-colors"
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label className={LABEL_CLASS} htmlFor="mnt-label">
                显示名称
              </label>
              <input
                id="mnt-label"
                value={mountLabel}
                onChange={(e) => setMountLabel(e.target.value)}
                className={INPUT_CLASS}
                placeholder="如：我的 Obsidian 笔记 / 个人资料"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="mnt-path">
                本地路径（支持 ~ 开头）*
              </label>
              <PathPickerInput
                id="mnt-path"
                required
                mode="folder"
                title="选择要挂载的笔记或资料目录"
                value={mountPath}
                onChange={setMountPath}
                placeholder="~/Documents/Notes 或点击右侧选择目录"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setMountOpen(false)}>
                关闭
              </Button>
              <Button type="submit" variant="primary">
                添加挂载
              </Button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
