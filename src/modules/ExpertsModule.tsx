import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Database,
  ExternalLink,
  FileText,
  FolderOpen,
  ImagePlus,
  Layers,
  Lightbulb,
  Link2,
  MessageSquareText,
  NotebookPen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AiIntegrationStatus,
  ExpertArticleMeta,
  ExpertContentKind,
  ExpertProfile,
  ExpertRagIndexStatus,
  ExpertsSnapshot,
} from '../../shared/types';
import { api } from '../lib/api';
import { ExpertAskPanel } from '../components/ExpertAskPanel';
import { ExpertReaderOverlay } from '../components/ExpertReaderOverlay';
import {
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
  SectionHeader,
} from '../components/ui';

type ExpertSubTab = 'article' | 'knowledge' | 'prompt' | 'all' | 'ask';

const KIND_META: Record<
  ExpertContentKind,
  { label: string; shortLabel: string; tone: 'accent' | 'success' | 'warning'; desc: string }
> = {
  article: {
    label: '深度文章',
    shortLabel: '文章',
    tone: 'accent',
    desc: '原封不动保存的长文方法论、访谈实录与教程',
  },
  knowledge: {
    label: '知识点',
    shortLabel: '知识点',
    tone: 'success',
    desc: '提炼后的核心观点、实操原则、避坑要点与高频技巧',
  },
  prompt: {
    label: '提示词与金句',
    shortLabel: '提示词',
    tone: 'warning',
    desc: '可直接复制复用的 Prompt 模板、指令片段或经典金句',
  },
};

const AVATAR_GRADIENTS = [
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-violet-500 to-purple-600',
  'from-rose-500 to-pink-600',
  'from-cyan-500 to-blue-600',
];

function hashGradient(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function ExpertAvatar({
  expert,
  size = 'lg',
  active = false,
}: {
  expert: Pick<ExpertProfile, 'id' | 'name' | 'avatarUrl'>;
  size?: 'md' | 'lg' | 'xl';
  active?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [expert.avatarUrl]);

  const sizeClass =
    size === 'xl'
      ? 'h-[72px] w-[72px] rounded-2xl text-2xl'
      : size === 'lg'
        ? 'h-14 w-14 rounded-2xl text-lg'
        : 'h-11 w-11 rounded-xl text-sm';

  const ringClass = active
    ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)] shadow-md'
    : 'border border-[var(--border-default)] shadow-sm';

  if (expert.avatarUrl && !imgFailed) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-[var(--bg-subtle)] ${sizeClass} ${ringClass}`}
      >
        <img
          src={expert.avatarUrl}
          alt={expert.name}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const monogram = expert.name.trim().slice(0, 2) || '专';
  return (
    <div
      className={`relative shrink-0 flex items-center justify-center font-bold text-white bg-gradient-to-br ${hashGradient(
        expert.id || expert.name
      )} ${sizeClass} ${ringClass}`}
    >
      {monogram}
    </div>
  );
}

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\s#]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

export function ExpertsModule({
  snapshot,
  loading,
  jumpTarget,
  onConsumeJumpTarget,
  onAiStatusChange,
  onRefresh,
  onOpenPath,
  onNotify,
}: {
  snapshot: ExpertsSnapshot | null;
  loading: boolean;
  jumpTarget?: { expertId?: string; articleId?: string } | null;
  onConsumeJumpTarget?: () => void;
  onAiStatusChange?: (status: AiIntegrationStatus) => void;
  onRefresh: () => Promise<void>;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const [expertSearch, setExpertSearch] = useState('');
  const [selectedExpertId, setSelectedExpertId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ExpertSubTab>('article');
  const [contentQuery, setContentQuery] = useState('');

  // Currently opened item in full-screen immersive reader overlay
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Commercial-grade RAG SQLite Index Status
  const [ragStatus, setRagStatus] = useState<ExpertRagIndexStatus | null>(null);
  const [rebuildingRag, setRebuildingRag] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => {
      api
        .getExpertRagStatus()
        .then((st) => {
          if (active) setRagStatus(st);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(() => {
      if (ragStatus?.indexing) load();
    }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [ragStatus?.indexing, snapshot?.totals.articles]);

  async function handleRebuildRag(force = false) {
    if (rebuildingRag) return;
    setRebuildingRag(true);
    try {
      const st = await api.rebuildExpertRagIndex({ force, withEmbeddings: true });
      setRagStatus(st);
      onNotify(force ? '已触发全量重建 RAG 索引' : '已触发增量补建 RAG 索引与向量');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '触发索引同步失败');
    } finally {
      setRebuildingRag(false);
    }
  }

  // Create / Edit Expert Modal
  const [expertModalOpen, setExpertModalOpen] = useState(false);
  const [editingExpert, setEditingExpert] = useState<ExpertProfile | null>(null);
  const [expName, setExpName] = useState('');
  const [expHandle, setExpHandle] = useState('');
  const [expAvatarUrl, setExpAvatarUrl] = useState('');
  const [expDomain, setExpDomain] = useState('');
  const [expBio, setExpBio] = useState('');
  const [expTags, setExpTags] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [fetchingAvatar, setFetchingAvatar] = useState(false);
  const [savingExpert, setSavingExpert] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Create Content Modal (Article / Knowledge / Prompt)
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemExpertId, setItemExpertId] = useState('');
  const [itemKind, setItemKind] = useState<ExpertContentKind>('article');
  const [itemSourceUrl, setItemSourceUrl] = useState('');
  const [itemSourceAuthor, setItemSourceAuthor] = useState('');
  const [itemPublishedAt, setItemPublishedAt] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemTags, setItemTags] = useState('');
  const [itemContent, setItemContent] = useState('');
  const [fetchingX, setFetchingX] = useState(false);
  const [savingItem, setSavingItem] = useState(false);

  const experts = snapshot?.experts ?? [];
  const allItems = snapshot?.articles ?? [];

  const statsByExpert = useMemo(() => {
    const map = new Map<
      string,
      { article: number; knowledge: number; prompt: number; total: number }
    >();
    for (const item of allItems) {
      const cur = map.get(item.expertId) ?? { article: 0, knowledge: 0, prompt: 0, total: 0 };
      const k: ExpertContentKind = item.kind || 'article';
      cur[k] += 1;
      cur.total += 1;
      map.set(item.expertId, cur);
    }
    return map;
  }, [allItems]);

  const filteredExperts = useMemo(() => {
    const q = expertSearch.trim().toLowerCase();
    if (!q) return experts;
    return experts.filter((e) =>
      [e.name, e.handle || '', e.domain, e.bio, ...e.tags].join(' ').toLowerCase().includes(q)
    );
  }, [experts, expertSearch]);

  useEffect(() => {
    if (experts.length === 0) {
      setSelectedExpertId(null);
      return;
    }
    if (!selectedExpertId || !experts.some((e) => e.id === selectedExpertId)) {
      setSelectedExpertId(experts[0].id);
    }
  }, [experts, selectedExpertId]);

  const activeExpert = useMemo(
    () => experts.find((e) => e.id === selectedExpertId) ?? null,
    [experts, selectedExpertId]
  );

  const activeExpertStats = activeExpert
    ? statsByExpert.get(activeExpert.id) ?? { article: 0, knowledge: 0, prompt: 0, total: 0 }
    : { article: 0, knowledge: 0, prompt: 0, total: 0 };

  const activeExpertItems = useMemo(() => {
    if (!activeExpert) return [];
    const q = contentQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (item.expertId !== activeExpert.id) return false;
      const k: ExpertContentKind = item.kind || 'article';
      if (activeTab !== 'all' && k !== activeTab) return false;
      if (!q) return true;
      return [item.title, item.preview, item.sourceAuthor || '', ...item.tags]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [allItems, activeExpert, activeTab, contentQuery]);

  useEffect(() => {
    if (!jumpTarget || experts.length === 0) return;
    if (jumpTarget.expertId && experts.some((e) => e.id === jumpTarget.expertId)) {
      setSelectedExpertId(jumpTarget.expertId);
    }
    if (jumpTarget.articleId && allItems.some((a) => a.id === jumpTarget.articleId)) {
      const targetArt = allItems.find((a) => a.id === jumpTarget.articleId);
      if (targetArt) {
        setSelectedExpertId(targetArt.expertId);
        setActiveTab(targetArt.kind || 'article');
        setContentQuery('');
        setSelectedItemId(targetArt.id);
      }
    }
    onConsumeJumpTarget?.();
  }, [jumpTarget, experts, allItems, onConsumeJumpTarget]);

  useEffect(() => {
    if (selectedItemId && !allItems.some((a) => a.id === selectedItemId)) {
      setSelectedItemId(null);
    }
  }, [allItems, selectedItemId]);

  function selectExpert(expId: string) {
    setSelectedExpertId(expId);
    setContentQuery('');
    setSelectedItemId(null);
    const st = statsByExpert.get(expId);
    if (st) {
      if (st.article > 0) setActiveTab('article');
      else if (st.knowledge > 0) setActiveTab('knowledge');
      else if (st.prompt > 0) setActiveTab('prompt');
      else setActiveTab('article');
    } else {
      setActiveTab('article');
    }
  }

  function switchSubTab(tab: ExpertSubTab) {
    setActiveTab(tab);
    setSelectedItemId(null);
  }

  function openCreateExpert() {
    setEditingExpert(null);
    setExpName('');
    setExpHandle('');
    setExpAvatarUrl('');
    setExpDomain('AI 与智能体');
    setExpBio('');
    setExpTags('');
    setExpertModalOpen(true);
  }

  function openEditExpert(exp: ExpertProfile) {
    setEditingExpert(exp);
    setExpName(exp.name);
    setExpHandle(exp.handle || '');
    setExpAvatarUrl(exp.avatarUrl || '');
    setExpDomain(exp.domain);
    setExpBio(exp.bio);
    setExpTags(exp.tags.join(', '));
    setExpertModalOpen(true);
  }

  async function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      onNotify('头像图片请控制在 3 MB 以内');
      return;
    }
    setUploadingAvatar(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadExpertAvatar(dataUrl, expHandle || expName || 'expert');
      setExpAvatarUrl(res.avatarUrl);
      onNotify('头像上传成功，点击保存生效');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleFetchXAvatar() {
    if (!expHandle.trim() || fetchingAvatar) return;
    setFetchingAvatar(true);
    try {
      const res = await api.fetchExpertXAvatar(expHandle.trim());
      setExpAvatarUrl(res.avatarUrl);
      if (res.handle) setExpHandle(res.handle);
      if (!expBio.trim() && res.bio) setExpBio(res.bio);
      onNotify(`已同步 ${res.handle} 的高清头像到本地`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '拉取 X 头像失败');
    } finally {
      setFetchingAvatar(false);
    }
  }

  async function handleSaveExpert(e: React.FormEvent) {
    e.preventDefault();
    if (!expName.trim()) return;
    setSavingExpert(true);
    try {
      const payload = {
        name: expName.trim(),
        handle: expHandle.trim(),
        avatarUrl: expAvatarUrl.trim(),
        domain: expDomain.trim() || 'AI 与效能',
        bio: expBio.trim(),
        tags: parseTags(expTags),
      };
      if (editingExpert) {
        await api.updateExpert(editingExpert.id, payload);
        onNotify(`已更新专家「${payload.name}」`);
      } else {
        const created = await api.createExpert(payload);
        setSelectedExpertId(created.id);
        setActiveTab('article');
        onNotify(`已添加专家「${created.name}」`);
      }
      setExpertModalOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存专家失败');
    } finally {
      setSavingExpert(false);
    }
  }

  async function handleDeleteExpert(exp: ExpertProfile) {
    const cnt = statsByExpert.get(exp.id)?.total || 0;
    const msg =
      cnt > 0
        ? `确认删除专家「${exp.name}」及其名下 ${cnt} 条内容？此操作不可撤销。`
        : `确认删除专家「${exp.name}」？`;
    if (!window.confirm(msg)) return;
    await api.deleteExpert(exp.id);
    if (selectedExpertId === exp.id) {
      setSelectedExpertId(null);
      setSelectedItemId(null);
    }
    await onRefresh();
    onNotify(`已删除专家「${exp.name}」`);
  }

  function openCreateItem(defaultKind: ExpertContentKind) {
    if (experts.length === 0) {
      onNotify('请先添加一位专家，再收录内容');
      openCreateExpert();
      return;
    }
    setItemExpertId(activeExpert?.id || experts[0].id);
    setItemKind(defaultKind);
    setItemSourceUrl('');
    setItemSourceAuthor('');
    setItemPublishedAt('');
    setItemTitle('');
    setItemTags('');
    setItemContent('');
    setItemModalOpen(true);
  }

  async function handleFetchFromX() {
    if (!itemSourceUrl.trim() || fetchingX) return;
    setFetchingX(true);
    try {
      const res = await api.fetchXArticle(itemSourceUrl.trim());
      setItemSourceUrl(res.sourceUrl);
      setItemTitle(res.title);
      setItemContent(res.content);
      if (res.sourceAuthor) setItemSourceAuthor(res.sourceAuthor);
      if (res.publishedAt) setItemPublishedAt(res.publishedAt);
      onNotify(`已原封不动拉取 X 原文（${res.content.length} 字）`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '拉取 X 原文失败');
    } finally {
      setFetchingX(false);
    }
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    if (!itemExpertId || !itemTitle.trim() || !itemContent.trim()) return;
    setSavingItem(true);
    try {
      const created = await api.createExpertArticle({
        expertId: itemExpertId,
        kind: itemKind,
        title: itemTitle.trim(),
        content: itemContent,
        sourceUrl: itemSourceUrl.trim(),
        sourceAuthor: itemSourceAuthor.trim(),
        publishedAt: itemPublishedAt.trim(),
        tags: parseTags(itemTags),
      });
      setItemModalOpen(false);
      await onRefresh();
      setSelectedExpertId(created.expertId);
      setActiveTab(created.kind);
      setSelectedItemId(created.id);
      onNotify(`已收录${KIND_META[created.kind].shortLabel}《${created.title}》`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '收录失败');
    } finally {
      setSavingItem(false);
    }
  }

  async function handleTogglePinItem(item: ExpertArticleMeta) {
    const updated = await api.updateExpertArticle(item.id, { pinned: !item.pinned });
    await onRefresh();
    onNotify(updated.pinned ? '已置顶' : '已取消置顶');
  }

  async function handleDeleteItem(item: ExpertArticleMeta) {
    if (!window.confirm(`确认删除《${item.title}》？`)) return;
    await api.deleteExpertArticle(item.id);
    if (selectedItemId === item.id) {
      setSelectedItemId(null);
    }
    await onRefresh();
    onNotify(`已删除《${item.title}》`);
  }

  async function handleCopyItem(item: ExpertArticleMeta) {
    try {
      const full = await api.getExpertArticle(item.id);
      await navigator.clipboard.writeText(full.content);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1800);
      onNotify(`已复制《${item.title}》正文`);
    } catch {
      onNotify('复制失败');
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="专家智库"
        description="组建你的专属个人专家团：左侧以专家头像名录归类，右侧按「文章 / 知识点 / 提示词」沉淀每位专家的原版方法论与批注思考。"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={openCreateExpert}>
              <UserPlus className="h-3.5 w-3.5" />
              新增专家
            </Button>
            <Button variant="secondary" onClick={() => void onRefresh()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button variant="primary" onClick={() => openCreateItem('article')}>
              <Plus className="h-4 w-4" />
              收录内容
            </Button>
          </div>
        }
      />

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* LEFT COLUMN: Expert Roster */}
        <Card className="lg:col-span-4 xl:col-span-3 p-3 flex flex-col gap-3 lg:sticky lg:top-4 max-h-[82vh]">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>我的专家团</span>
              <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[var(--text-muted)]">
                {experts.length}
              </span>
            </div>
            <button
              type="button"
              onClick={openCreateExpert}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer transition-colors"
            >
              <Plus className="h-3 w-3" />
              新增
            </button>
          </div>

          <AppSearchField
            ariaLabel="搜索专家名、领域或标签"
            value={expertSearch}
            onChange={setExpertSearch}
            placeholder="搜索专家名、领域或标签..."
            className="w-full"
          />

          <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
            {filteredExperts.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <div className="text-xs text-[var(--text-muted)]">
                  {experts.length === 0 ? '还没有添加专家' : '没有匹配的专家'}
                </div>
                {experts.length === 0 && (
                  <Button variant="secondary" size="sm" onClick={openCreateExpert}>
                    <UserPlus className="h-3.5 w-3.5" />
                    添加第一位专家
                  </Button>
                )}
              </div>
            ) : (
              filteredExperts.map((exp) => {
                const active = exp.id === activeExpert?.id;
                const st = statsByExpert.get(exp.id) ?? {
                  article: 0,
                  knowledge: 0,
                  prompt: 0,
                  total: 0,
                };
                return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => selectExpert(exp.id)}
                    className={`group w-full rounded-xl border p-2.5 text-left transition-all cursor-pointer flex items-center gap-3 ${
                      active
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/45 shadow-sm'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)]/55'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <ExpertAvatar expert={exp} size="lg" active={active} />
                      {active && (
                        <span
                          title="当前咨询中"
                          className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-[var(--bg-surface)] bg-emerald-500"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {exp.name}
                        </span>
                        {exp.pinned && (
                          <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                        )}
                      </div>

                      <div className="truncate text-[11px] font-medium text-[var(--text-secondary)]">
                        {exp.domain}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                        {exp.handle && (
                          <span className="font-mono text-[var(--accent)]/90 truncate max-w-[96px]">
                            {exp.handle}
                          </span>
                        )}
                        <span className="tabular-nums">
                          {st.article} 文章 · {st.knowledge + st.prompt} 知识
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {snapshot?.expertsDir && (
            <div className="border-t border-[var(--border-subtle)] pt-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="tabular-nums">共收录 {allItems.length} 份资料</span>
                <button
                  type="button"
                  onClick={() => onOpenPath(snapshot.expertsDir, false)}
                  className="inline-flex items-center gap-1 hover:text-[var(--accent)] cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  本地目录
                </button>
              </div>

              {ragStatus && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-2.5 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--text-primary)]">
                      <Database className="h-3 w-3 text-[var(--accent)]" />
                      <span>RAG 索引</span>
                      <span
                        className={`rounded px-1 py-0.5 text-[9px] font-medium ${
                          ragStatus.mode === 'hybrid'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {ragStatus.mode === 'hybrid'
                          ? `混合 · ${ragStatus.embeddingModel}`
                          : 'FTS5 BM25'}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={ragStatus.indexing || rebuildingRag}
                      onClick={(e) => void handleRebuildRag(e.shiftKey)}
                      title="点击增量同步/补建向量；按住 Shift 点击全量重建"
                      className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--accent)] cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-2.5 w-2.5 ${
                          ragStatus.indexing || rebuildingRag ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{ragStatus.indexing ? `${ragStatus.progressPct}%` : '同步'}</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      {ragStatus.indexedDocs}/{ragStatus.totalDocs} 篇 · {ragStatus.totalChunks} 块
                      {ragStatus.embeddedChunks > 0 ? ` · ${ragStatus.embeddedChunks} 向量` : ''}
                    </span>
                    {ragStatus.dbSizeBytes > 0 && (
                      <span>{(ragStatus.dbSizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                    )}
                  </div>

                  {ragStatus.indexing && (
                    <div className="space-y-1">
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-300"
                          style={{ width: `${Math.max(4, ragStatus.progressPct)}%` }}
                        />
                      </div>
                      <div className="truncate text-[9px] text-[var(--text-muted)]">
                        {ragStatus.progressMessage}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* RIGHT COLUMN: Active Expert Hub */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-3.5 min-w-0">
          {!activeExpert ? (
            <Card className="p-8">
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="请先选择或添加一位专家"
                description="把行业顶尖专家纳入左侧专家团，在每位专家名下系统沉淀他们的深度文章、核心知识点与提示词模板。"
                action={
                  <Button variant="primary" onClick={openCreateExpert}>
                    <UserPlus className="h-4 w-4" />
                    添加专家
                  </Button>
                }
              />
            </Card>
          ) : (
            <>
              {/* 1. Selected Expert Hero Banner */}
              <Card className="p-4">
                <div className="flex items-start gap-4">
                  <ExpertAvatar expert={activeExpert} size="xl" active />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h2 className="text-lg font-bold text-[var(--text-primary)] tracking-tight">
                          {activeExpert.name}
                        </h2>
                        {activeExpert.handle && (
                          <span className="rounded-md bg-[var(--accent-soft)]/70 px-2 py-0.5 font-mono text-xs text-[var(--accent)]">
                            {activeExpert.handle}
                          </span>
                        )}
                        <Badge tone="neutral">{activeExpert.domain}</Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button
                          variant={activeTab === 'ask' ? 'primary' : 'secondary'}
                          size="sm"
                          onClick={() => switchSubTab('ask')}
                        >
                          <MessageSquareText className="h-3.5 w-3.5" />
                          向 TA 提问
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => openCreateItem('article')}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          收录文章
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openCreateItem('knowledge')}
                        >
                          <Lightbulb className="h-3.5 w-3.5" />
                          记知识点
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditExpert(activeExpert)}
                          title="编辑专家资料与头像"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleDeleteExpert(activeExpert)}
                          title="删除专家"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                        </Button>
                      </div>
                    </div>

                    {activeExpert.bio && (
                      <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
                        {activeExpert.bio}
                      </p>
                    )}

                    {activeExpert.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeExpert.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Sub-Navigation Tabs */}
                <div className="mt-3.5 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <AppTabs
                    ariaLabel="切换专家内容类型"
                    value={activeTab}
                    onChange={(v) => switchSubTab(v as ExpertSubTab)}
                    items={[
                      {
                        id: 'article',
                        label: (
                          <span className="inline-flex items-center gap-1">
                            <BookOpen className="h-3.5 w-3.5" />
                            文章
                          </span>
                        ),
                        badge: (
                          <span className="text-[10px] tabular-nums opacity-75">
                            {activeExpertStats.article}
                          </span>
                        ),
                      },
                      {
                        id: 'knowledge',
                        label: (
                          <span className="inline-flex items-center gap-1">
                            <Lightbulb className="h-3.5 w-3.5" />
                            知识点
                          </span>
                        ),
                        badge: (
                          <span className="text-[10px] tabular-nums opacity-75">
                            {activeExpertStats.knowledge}
                          </span>
                        ),
                      },
                      {
                        id: 'prompt',
                        label: (
                          <span className="inline-flex items-center gap-1">
                            <Sparkles className="h-3.5 w-3.5" />
                            提示词与金句
                          </span>
                        ),
                        badge: (
                          <span className="text-[10px] tabular-nums opacity-75">
                            {activeExpertStats.prompt}
                          </span>
                        ),
                      },
                      {
                        id: 'all',
                        label: (
                          <span className="inline-flex items-center gap-1">
                            <Layers className="h-3.5 w-3.5" />
                            全部
                          </span>
                        ),
                        badge: (
                          <span className="text-[10px] tabular-nums opacity-75">
                            {activeExpertStats.total}
                          </span>
                        ),
                      },
                      {
                        id: 'ask',
                        label: (
                          <span className="inline-flex items-center gap-1">
                            <MessageSquareText className="h-3.5 w-3.5" />
                            向 TA 提问
                          </span>
                        ),
                      },
                    ]}
                  />

                  {activeTab !== 'ask' && (
                    <AppSearchField
                      ariaLabel={`在「${activeExpert.name}」内搜索`}
                      value={contentQuery}
                      onChange={setContentQuery}
                      placeholder={`在「${activeExpert.name}」内搜索...`}
                      className="w-full sm:w-48 xl:w-56"
                    />
                  )}
                </div>
              </Card>

              {/* 3. Content List / Card Grid / Expert Digital Brain Q&A */}
              {activeTab === 'ask' ? (
                <ExpertAskPanel
                  expert={activeExpert}
                  articleCount={activeExpertStats.total}
                  onOpenArticle={(aid) => setSelectedItemId(aid)}
                  onStatusChange={onAiStatusChange}
                  onNotify={onNotify}
                  onSaveAsKnowledge={async (title, content) => {
                    try {
                      await api.createExpertArticle({
                        expertId: activeExpert.id,
                        kind: 'knowledge',
                        title: title.slice(0, 60),
                        content,
                        tags: activeExpert.tags.slice(0, 3),
                      });
                      await onRefresh();
                      onNotify(`已沉淀为「${activeExpert.name}」的知识点卡片`);
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : '保存知识点失败');
                    }
                  }}
                />
              ) : activeExpertItems.length === 0 ? (
                <Card className="p-8">
                  <EmptyState
                    icon={
                      activeTab === 'knowledge' ? (
                        <Lightbulb className="h-5 w-5" />
                      ) : activeTab === 'prompt' ? (
                        <Sparkles className="h-5 w-5" />
                      ) : (
                        <BookOpen className="h-5 w-5" />
                      )
                    }
                    title={
                      contentQuery.trim()
                        ? '没有匹配的内容'
                        : activeTab === 'knowledge'
                          ? `「${activeExpert.name}」下还没有知识点卡片`
                          : activeTab === 'prompt'
                            ? `「${activeExpert.name}」下还没有提示词与金句`
                            : `「${activeExpert.name}」下还没有收录文章`
                    }
                    description={
                      contentQuery.trim()
                        ? '换个关键词试试，或切换到「全部」分类查看。'
                        : activeTab === 'knowledge'
                          ? '把从文章或日常实践中提炼出的单点原则、实战技巧记成知识点卡片；也可以在阅读全文时划词一键转知识点。'
                          : activeTab === 'prompt'
                            ? '把这位专家常用的 Prompt 模板、工作流指令或经典金句存成可一键复制的卡片。'
                            : '支持粘贴 Markdown 或直接输入 X 帖子链接一键原封不动导入长文。'
                    }
                    action={
                      !contentQuery.trim() ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() =>
                            openCreateItem(
                              activeTab === 'knowledge' || activeTab === 'prompt'
                                ? activeTab
                                : 'article'
                            )
                          }
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {activeTab === 'knowledge'
                            ? '新增第一条知识点'
                            : activeTab === 'prompt'
                              ? '新增第一条提示词'
                              : '收录第一篇文章'}
                        </Button>
                      ) : undefined
                    }
                  />
                </Card>
              ) : activeTab === 'article' ? (
                <div className="space-y-2.5">
                  {activeExpertItems.map((item) => {
                    const isCopied = copiedId === item.id;
                    const annCount = item.annotationCount || 0;
                    return (
                      <Card
                        key={item.id}
                        className="p-4 hover:border-[var(--accent-border)] transition-colors"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              {item.pinned && (
                                <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedItemId(item.id)}
                                className="text-left text-[15px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] leading-snug cursor-pointer"
                              >
                                {item.title}
                              </button>
                              {annCount > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 dark:bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                  <NotebookPen className="h-2.5 w-2.5" />
                                  {annCount} 条批注
                                </span>
                              )}
                            </div>

                            <p
                              onClick={() => setSelectedItemId(item.id)}
                              className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 cursor-pointer"
                            >
                              {item.preview}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-[11px] text-[var(--text-muted)]">
                              {item.sourceAuthor && (
                                <span>整理/发布：{item.sourceAuthor}</span>
                              )}
                              {item.publishedAt && (
                                <span className="tabular-nums">{item.publishedAt}</span>
                              )}
                              <span className="tabular-nums">
                                {item.charCount.toLocaleString()} 字
                              </span>
                              {item.sourceUrl && (
                                <a
                                  href={item.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  原文
                                </a>
                              )}
                              {item.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 sm:pt-0.5">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => setSelectedItemId(item.id)}
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              全屏阅读 · 批注
                            </Button>
                            <button
                              type="button"
                              onClick={() => void handleCopyItem(item)}
                              className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                              title={isCopied ? '已复制' : '复制正文'}
                            >
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTogglePinItem(item)}
                              className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                              title={item.pinned ? '取消置顶' : '置顶'}
                            >
                              {item.pinned ? (
                                <PinOff className="h-3.5 w-3.5 text-[var(--accent)]" />
                              ) : (
                                <Pin className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteItem(item)}
                              className="rounded p-1.5 text-[var(--danger)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                              title="删除"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {activeExpertItems.map((item) => {
                    const km = KIND_META[item.kind || 'article'];
                    const isCopied = copiedId === item.id;
                    const annCount = item.annotationCount || 0;
                    return (
                      <Card
                        key={item.id}
                        className="p-4 flex flex-col justify-between gap-3 hover:border-[var(--accent-border)] transition-colors"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedItemId(item.id)}
                              className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] leading-snug cursor-pointer"
                            >
                              {item.title}
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <Badge tone={km.tone}>{km.shortLabel}</Badge>
                              {item.pinned && (
                                <Pin className="h-3 w-3 text-[var(--accent)]" />
                              )}
                            </div>
                          </div>

                          <p
                            onClick={() => setSelectedItemId(item.id)}
                            className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-4 cursor-pointer"
                          >
                            {item.preview}
                          </p>

                          {item.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {item.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-[11px] text-[var(--text-muted)]">
                          <div className="flex items-center gap-2 tabular-nums">
                            <span>
                              {item.charCount.toLocaleString()} 字
                              {item.publishedAt ? ` · ${item.publishedAt}` : ''}
                            </span>
                            {annCount > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-300">
                                <NotebookPen className="h-3 w-3" />
                                {annCount}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyItem(item)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                              title="复制正文"
                            >
                              {isCopied ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {isCopied ? '已复制' : '复制'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedItemId(item.id)}
                              className="inline-flex items-center gap-1 rounded bg-[var(--accent-soft)]/70 px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                            >
                              全屏阅读
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTogglePinItem(item)}
                              className="rounded p-1 hover:bg-[var(--bg-subtle)] cursor-pointer"
                              title={item.pinned ? '取消置顶' : '置顶'}
                            >
                              {item.pinned ? (
                                <PinOff className="h-3 w-3 text-[var(--accent)]" />
                              ) : (
                                <Pin className="h-3 w-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteItem(item)}
                              className="rounded p-1 hover:bg-[var(--bg-subtle)] text-[var(--danger)] cursor-pointer"
                              title="删除"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Full-Viewport Immersive Reader & Annotations Studio */}
      {selectedItemId && activeExpert && (
        <ExpertReaderOverlay
          expert={activeExpert}
          articleId={selectedItemId}
          articleList={activeExpertItems}
          onSelectArticleId={setSelectedItemId}
          onClose={() => setSelectedItemId(null)}
          onOpenPath={onOpenPath}
          onRefreshSnapshot={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* Create / Edit Expert Modal (with Avatar Upload & X Sync) */}
      <Modal
        open={expertModalOpen}
        onClose={() => setExpertModalOpen(false)}
        title={editingExpert ? '编辑专家资料' : '新增专家'}
        widthClass="max-w-lg"
      >
        <form onSubmit={handleSaveExpert} className="space-y-3.5">
          <div className="flex items-center gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3">
            <ExpertAvatar
              expert={{
                id: editingExpert?.id || 'preview',
                name: expName || '专家',
                avatarUrl: expAvatarUrl || undefined,
              }}
              size="xl"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarFileChange}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileInputRef.current?.click()}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {uploadingAvatar ? '上传中...' : '上传本地头像'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={fetchingAvatar || !expHandle.trim()}
                  onClick={() => void handleFetchXAvatar()}
                  title="先填写下方 X 账号（如 @poteto），再一键同步高清头像到本地"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${fetchingAvatar ? 'animate-spin' : ''}`} />
                  {fetchingAvatar ? '同步中...' : '从 X 同步头像'}
                </Button>
              </div>
              <input
                value={expAvatarUrl}
                onChange={(e) => setExpAvatarUrl(e.target.value)}
                placeholder="或直接粘贴头像图片 URL（留空则自动生成首字头像）"
                className={`${INPUT_CLASS} py-1 text-xs`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="exp-name">
                专家名称 *
              </label>
              <input
                id="exp-name"
                required
                value={expName}
                onChange={(e) => setExpName(e.target.value)}
                placeholder="如：Paul Graham / 阮一峰"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="exp-handle">
                社交账号 / 标识（填 X 账号可同步头像）
              </label>
              <input
                id="exp-handle"
                value={expHandle}
                onChange={(e) => setExpHandle(e.target.value)}
                placeholder="如：@poteto"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="exp-domain">
              专注领域 / 角色定位
            </label>
            <input
              id="exp-domain"
              value={expDomain}
              onChange={(e) => setExpDomain(e.target.value)}
              placeholder="如：AI Agent / Grok Bot / 出海增长"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="exp-bio">
              专家简介
            </label>
            <textarea
              id="exp-bio"
              rows={3}
              value={expBio}
              onChange={(e) => setExpBio(e.target.value)}
              placeholder="简述这位专家的核心背景与值得跟踪的原因..."
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="exp-tags">
              标签（逗号分隔）
            </label>
            <input
              id="exp-tags"
              value={expTags}
              onChange={(e) => setExpTags(e.target.value)}
              placeholder="AI Agent, 自动化, 工程实践"
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setExpertModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingExpert}>
              {savingExpert ? '保存中...' : '保存'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Content Modal */}
      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={`收录${KIND_META[itemKind].label}`}
        widthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateItem} className="space-y-3.5">
          <div>
            <span className={LABEL_CLASS}>内容分类</span>
            <div className="grid grid-cols-3 gap-2">
              {(['article', 'knowledge', 'prompt'] as const).map((k) => {
                const active = itemKind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setItemKind(k)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/60 text-[var(--accent)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60'
                    }`}
                  >
                    <div className="text-xs font-semibold">{KIND_META[k].label}</div>
                    <div className="mt-0.5 text-[10px] opacity-75 line-clamp-1">
                      {KIND_META[k].desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="item-expert">
                归属专家 *
              </label>
              <AppSelect
                id="item-expert"
                ariaLabel="归属专家"
                size="md"
                fullWidth
                value={itemExpertId}
                onChange={setItemExpertId}
                options={experts.map((e) => ({
                  value: e.id,
                  label: `${e.name}${e.handle ? ` (${e.handle})` : ''}`,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="item-tags">
                标签（逗号分隔）
              </label>
              <input
                id="item-tags"
                value={itemTags}
                onChange={(e) => setItemTags(e.target.value)}
                placeholder="Grok Bot, 信任阶梯, 实战"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {itemKind === 'article' && (
            <div>
              <label className={LABEL_CLASS} htmlFor="item-url">
                原文链接（支持贴 X/Twitter 链接一键原封不动拉取）
              </label>
              <div className="flex gap-2">
                <input
                  id="item-url"
                  value={itemSourceUrl}
                  onChange={(e) => setItemSourceUrl(e.target.value)}
                  placeholder="https://x.com/xxx/status/..."
                  className={INPUT_CLASS}
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={fetchingX || !itemSourceUrl.trim()}
                  onClick={() => void handleFetchFromX()}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {fetchingX ? '拉取中...' : '拉取 X 原文'}
                </Button>
              </div>
            </div>
          )}

          <div>
            <label className={LABEL_CLASS} htmlFor="item-title">
              {itemKind === 'article'
                ? '文章标题 *'
                : itemKind === 'knowledge'
                  ? '知识点标题 *'
                  : '提示词 / 金句标题 *'}
            </label>
            <input
              id="item-title"
              required
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder={
                itemKind === 'knowledge'
                  ? '如：先只养 1 个 Bot，信任阶梯四步放权法'
                  : itemKind === 'prompt'
                    ? '如：让 Bot 自动闭环交付的检查清单提示词'
                    : '输入文章标题...'
              }
              className={INPUT_CLASS}
            />
          </div>

          {itemKind === 'article' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS} htmlFor="item-author">
                  整理/发布者（选填）
                </label>
                <input
                  id="item-author"
                  value={itemSourceAuthor}
                  onChange={(e) => setItemSourceAuthor(e.target.value)}
                  placeholder="如：Kyle_13 (@kylewmi)"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="item-date">
                  发布日期（选填）
                </label>
                <input
                  id="item-date"
                  value={itemPublishedAt}
                  onChange={(e) => setItemPublishedAt(e.target.value)}
                  placeholder="2026-11-03"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          ) : (
            <div>
              <label className={LABEL_CLASS} htmlFor="item-url-opt">
                出处链接（选填）
              </label>
              <input
                id="item-url-opt"
                value={itemSourceUrl}
                onChange={(e) => setItemSourceUrl(e.target.value)}
                placeholder="可选填推文、视频或原文章链接"
                className={INPUT_CLASS}
              />
            </div>
          )}

          <div>
            <label className={LABEL_CLASS} htmlFor="item-content">
              正文内容（支持 Markdown）*
            </label>
            <textarea
              id="item-content"
              required
              rows={itemKind === 'article' ? 10 : 7}
              value={itemContent}
              onChange={(e) => setItemContent(e.target.value)}
              placeholder={
                itemKind === 'knowledge'
                  ? '写下核心观点、实操步骤或避坑要点...'
                  : itemKind === 'prompt'
                    ? '粘贴可复用的提示词模板或经典原话...'
                    : '粘贴原文 Markdown，或点击上方「拉取 X 原文」自动填充...'
              }
              className={`${INPUT_CLASS} font-mono text-xs leading-5`}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setItemModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingItem}>
              {savingItem ? '保存中...' : '保存收录'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
