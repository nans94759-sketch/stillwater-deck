import { useEffect, useMemo, useState } from 'react';
import {
  FileCode2,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { ScannedSkill, SkillMeta, SkillSource } from '../../shared/types';
import { AiOrganizeModal } from '../components/AiOrganizeModal';
import { MarkdownView } from '../components/MarkdownView';
import { api } from '../lib/api';
import { formatShortDate } from '../lib/format';
import {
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

const DEFAULT_SKILL_CATEGORIES = [
  'AI 与 Agent',
  '开发与工程',
  '前端与设计',
  '内容与创作',
  '效率与办公',
  '运维与部署',
  '其他',
];

const SOURCE_LABEL: Record<string, string> = {
  gemini: 'Gemini / Antigravity',
  claude: 'Claude Code',
  codex: 'Codex',
  agents: 'Agents 通用',
  openclaw: 'OpenClaw (小龙虾)',
  workbuddy: 'WorkBuddy',
  trae: 'Trae',
  cursor: 'Cursor',
};

function getSkillSourceLabel(source: string): string {
  return SOURCE_LABEL[source] || source;
}

export function SkillsModule({
  skills,
  savedCategories,
  onUpdateCategories,
  initialSelectedSkillId,
  onClearInitialSelected,
  onUpdateMeta,
  onOpenPath,
  onRefresh,
  onOpenAiSettings,
  onNotify,
}: {
  skills: ScannedSkill[];
  savedCategories?: string[];
  onUpdateCategories?: (next: string[]) => Promise<void>;
  initialSelectedSkillId: string | null;
  onClearInitialSelected: () => void;
  onUpdateMeta: (skillId: string, patch: Partial<SkillMeta>) => Promise<void>;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onRefresh: () => Promise<void>;
  onOpenAiSettings?: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [showRawSkillDoc, setShowRawSkillDoc] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<'all' | SkillSource>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [newCatDraft, setNewCatDraft] = useState('');
  const [editingCat, setEditingCat] = useState<string | null>(null);
  const [renameCatDraft, setRenameCatDraft] = useState('');
  const [catBusy, setCatBusy] = useState(false);

  const [selected, setSelected] = useState<ScannedSkill | null>(null);
  const [markdown, setMarkdown] = useState('');
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState('');
  const [summaryDraft, setSummaryDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  useEffect(() => {
    if (initialSelectedSkillId) {
      const found = skills.find((s) => s.id === initialSelectedSkillId);
      if (found) {
        void openSkillDetail(found);
      }
      onClearInitialSelected();
    }
  }, [initialSelectedSkillId, skills, onClearInitialSelected]);

  const { countsBySource, availableSources } = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of skills) {
      map[s.source] = (map[s.source] || 0) + 1;
    }
    const order = ['gemini', 'claude', 'codex', 'agents', 'openclaw', 'workbuddy', 'trae', 'cursor'];
    const keys = Object.keys(map).sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
    return { countsBySource: map, availableSources: keys };
  }, [skills]);

  const editableCategories = useMemo(
    () => (savedCategories !== undefined ? savedCategories : DEFAULT_SKILL_CATEGORIES),
    [savedCategories]
  );

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of skills) {
      const cat = s.meta.category?.trim();
      if (cat) map[cat] = (map[cat] || 0) + 1;
    }
    return map;
  }, [skills]);

  const visibleCategories = useMemo(() => {
    const set = new Set<string>(editableCategories);
    for (const k of Object.keys(categoryCounts)) set.add(k);
    return Array.from(set);
  }, [editableCategories, categoryCounts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((s) => {
      if (starredOnly && !s.meta.starred) return false;
      if (sourceFilter !== 'all' && s.source !== sourceFilter) return false;
      if (categoryFilter === '__uncategorized__' && s.meta.category?.trim()) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== '__uncategorized__' &&
        s.meta.category?.trim() !== categoryFilter
      ) {
        return false;
      }
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.slug.toLowerCase().includes(q) &&
        !s.description.toLowerCase().includes(q) &&
        !(s.meta.summary || '').toLowerCase().includes(q) &&
        !(s.meta.category || '').toLowerCase().includes(q) &&
        !s.meta.tags.some((t) => t.toLowerCase().includes(q)) &&
        !s.meta.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [skills, starredOnly, sourceFilter, categoryFilter, query]);

  async function openSkillDetail(skill: ScannedSkill) {
    setSelected(skill);
    setCategoryDraft(skill.meta.category || '');
    setSummaryDraft(skill.meta.summary || '');
    setTagsDraft(skill.meta.tags.join(', '));
    setNoteDraft(skill.meta.note);
    setLoadingDoc(true);
    setMarkdown('');
    try {
      const res = await api.readSkillContent(skill.id);
      setMarkdown(res.content);
    } catch {
      setMarkdown('无法读取 SKILL.md 文件内容');
    } finally {
      setLoadingDoc(false);
    }
  }

  async function handleSaveMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingMeta(true);
    try {
      const tags = tagsDraft
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean);
      await onUpdateMeta(selected.id, {
        tags,
        note: noteDraft.trim(),
        category: categoryDraft.trim() || undefined,
        summary: summaryDraft.trim() || undefined,
      });
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              meta: {
                ...prev.meta,
                tags,
                note: noteDraft.trim(),
                category: categoryDraft.trim() || undefined,
                summary: summaryDraft.trim() || undefined,
              },
            }
          : null
      );
    } finally {
      setSavingMeta(false);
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

  return (
    <div className="space-y-4">
      <SectionHeader
        title="本地技能中心 (AI Skills)"
        description={`自动扫描 ~/.gemini/config/skills、~/.claude/skills、~/.codex/skills 与 ~/.agents/skills，共纳管 ${skills.length} 个技能。`}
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

      <div className="flex flex-wrap items-center gap-2.5">
        <AppSearchField
          ariaLabel="搜索本地技能名、描述、标签或笔记"
          value={query}
          onChange={setQuery}
          placeholder="搜索技能名、描述、自定义标签或笔记..."
          className="w-full sm:w-auto sm:min-w-[260px] sm:max-w-sm"
        />
        <div className="inline-flex items-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 shadow-2xs">
          <AppSwitch
            checked={starredOnly}
            onChange={setStarredOnly}
            label={
              <span className="inline-flex items-center gap-1 text-xs font-medium">
                <Star className={`h-3.5 w-3.5 shrink-0 ${starredOnly ? 'fill-amber-400 text-amber-500' : 'text-[var(--text-muted)]'}`} />
                仅看星标 ({skills.filter((s) => s.meta.starred).length})
              </span>
            }
          />
        </div>
      </div>

      <AppFilterPills
        ariaLabel="按来源目录筛选技能"
        value={sourceFilter}
        onChange={(v) => setSourceFilter(v as 'all' | SkillSource)}
        items={[
          { id: 'all', label: '全部来源', count: skills.length },
          ...availableSources.map((src) => ({
            id: src,
            label: getSkillSourceLabel(src),
            count: countsBySource[src] || 0,
          })),
        ]}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <AppFilterPills
          ariaLabel="按功能分类筛选技能"
          value={categoryFilter}
          onChange={setCategoryFilter}
          items={[
            { id: 'all', label: '全部分类', count: skills.length },
            ...visibleCategories.map((cat) => ({
              id: cat,
              label: cat,
              count: categoryCounts[cat] || 0,
            })),
            {
              id: '__uncategorized__',
              label: '待分类',
              count: skills.filter((s) => !s.meta.category?.trim()).length,
            },
          ]}
        />
        {onUpdateCategories && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingCat(null);
              setNewCatDraft('');
              setCatManagerOpen(true);
            }}
          >
            <Pencil className="h-3 w-3" />
            管理分类
          </Button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title="没有匹配的本地技能"
          description="尝试更换关键词或切换技能来源目录。"
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((skill) => (
            <Card key={skill.id} className="p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">{skill.source}</Badge>
                      {skill.meta.category && <Badge tone="accent">{skill.meta.category}</Badge>}
                      <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                        {formatShortDate(skill.modifiedAt)}
                      </span>
                    </div>
                    <h3 className="mt-1.5 truncate text-sm font-semibold text-[var(--text-primary)]">
                      {skill.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={skill.meta.starred ? '取消星标' : '加星标'}
                    onClick={() => void onUpdateMeta(skill.id, { starred: !skill.meta.starred })}
                    className="p-1 text-[var(--text-muted)] hover:text-amber-500 cursor-pointer"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        skill.meta.starred ? 'fill-amber-400 text-amber-500' : ''
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-[var(--text-secondary)] line-clamp-3 leading-5">
                  {skill.meta.summary || skill.description}
                </p>

                {skill.meta.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {skill.meta.tags.map((tag) => (
                      <Badge key={tag} tone="accent">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}

                {skill.meta.note && (
                  <p className="rounded bg-[var(--bg-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                    备注：{skill.meta.note}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                <Button variant="secondary" size="sm" onClick={() => void openSkillDetail(skill)}>
                  <FileCode2 className="h-3.5 w-3.5" />
                  查看 SKILL.md
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onOpenPath(skill.dirPath, false)}>
                  <FolderOpen className="h-3.5 w-3.5" />
                  打开目录
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Slide-over Skill Inspector */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`技能详情：${selected.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className="flex h-full w-full max-w-2xl flex-col border-l border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone="accent">{getSkillSourceLabel(selected.source)}</Badge>
                  <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
                    {selected.name}
                  </h2>
                </div>
                <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {selected.skillFilePath}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenPath(selected.dirPath, false)}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  访达打开
                </Button>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="关闭技能详情"
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <form
                onSubmit={handleSaveMeta}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 space-y-3"
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">分类、中文速览与个人标签</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS} htmlFor="sk-cat">功能分类</label>
                    <AppSelect
                      id="sk-cat"
                      ariaLabel="功能分类"
                      size="md"
                      fullWidth
                      value={categoryDraft || '__none__'}
                      onChange={(v) => setCategoryDraft(v === '__none__' ? '' : v)}
                      options={[
                        { value: '__none__', label: '待分类' },
                        ...visibleCategories.map((c) => ({ value: c, label: c })),
                      ]}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor="sk-summary">中文速览</label>
                    <input
                      id="sk-summary"
                      value={summaryDraft}
                      onChange={(e) => setSummaryDraft(e.target.value)}
                      className={INPUT_CLASS}
                      placeholder="一句话说明核心用途"
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor="sk-tags">标签（逗号分隔）</label>
                    <input
                      id="sk-tags"
                      value={tagsDraft}
                      onChange={(e) => setTagsDraft(e.target.value)}
                      className={INPUT_CLASS}
                      placeholder="例如：前端, 语音, 高频"
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor="sk-note">个人使用心得</label>
                    <input
                      id="sk-note"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      className={INPUT_CLASS}
                      placeholder="记录触发方式或注意事项"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="sm" disabled={savingMeta}>
                    {savingMeta ? '保存中...' : '保存标注'}
                  </Button>
                </div>
              </form>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    SKILL.md 说明文档
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRawSkillDoc((v) => !v)}
                    className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    {showRawSkillDoc ? '切换渲染视图' : '查看原始源码'}
                  </button>
                </div>
                {loadingDoc ? (
                  <div className="py-8 text-center text-xs text-[var(--text-muted)]">正在加载文档...</div>
                ) : showRawSkillDoc ? (
                  <pre className="whitespace-pre-wrap break-words rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-6 text-[var(--text-primary)]">
                    {markdown}
                  </pre>
                ) : (
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 text-xs leading-6">
                    <MarkdownView
                      content={markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')}
                      proseSize="sm"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={catManagerOpen}
        onClose={() => setCatManagerOpen(false)}
        title="管理技能功能分类"
        widthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              value={newCatDraft}
              onChange={(e) => setNewCatDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newCatDraft.trim() && onUpdateCategories) {
                  e.preventDefault();
                  const clean = newCatDraft.trim();
                  setCatBusy(true);
                  void onUpdateCategories(Array.from(new Set([...editableCategories, clean])))
                    .then(() => setNewCatDraft(''))
                    .finally(() => setCatBusy(false));
                }
              }}
              className={INPUT_CLASS}
              placeholder="输入新分类名称..."
            />
            <Button
              variant="primary"
              disabled={!newCatDraft.trim() || catBusy || !onUpdateCategories}
              onClick={() => {
                if (!onUpdateCategories || !newCatDraft.trim()) return;
                const clean = newCatDraft.trim();
                setCatBusy(true);
                void onUpdateCategories(Array.from(new Set([...editableCategories, clean])))
                  .then(() => setNewCatDraft(''))
                  .finally(() => setCatBusy(false));
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              添加
            </Button>
          </div>
          <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] max-h-[280px] overflow-y-auto">
            {editableCategories.map((cat) => (
              <div key={cat} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                {editingCat === cat ? (
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      value={renameCatDraft}
                      onChange={(e) => setRenameCatDraft(e.target.value)}
                      className={INPUT_CLASS}
                      autoFocus
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={catBusy || !renameCatDraft.trim()}
                      onClick={() => {
                        if (!onUpdateCategories || !renameCatDraft.trim()) return;
                        const clean = renameCatDraft.trim();
                        setCatBusy(true);
                        void onUpdateCategories(
                          Array.from(new Set(editableCategories.map((c) => (c === cat ? clean : c))))
                        )
                          .then(() => setEditingCat(null))
                          .finally(() => setCatBusy(false));
                      }}
                    >
                      保存
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setEditingCat(null)}>
                      取消
                    </Button>
                  </div>
                ) : (
                  <>
                    <span className="font-medium text-[var(--text-primary)]">{cat}</span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        ariaLabel={`重命名 ${cat}`}
                        onClick={() => {
                          setEditingCat(cat);
                          setRenameCatDraft(cat);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        ariaLabel={`删除 ${cat}`}
                        disabled={catBusy || !onUpdateCategories}
                        onClick={() => {
                          if (!onUpdateCategories) return;
                          setCatBusy(true);
                          void onUpdateCategories(editableCategories.filter((c) => c !== cat))
                            .then(() => {
                              if (categoryFilter === cat) setCategoryFilter('all');
                            })
                            .finally(() => setCatBusy(false));
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)]">
            <Button
              variant="ghost"
              size="sm"
              disabled={catBusy || !onUpdateCategories}
              onClick={() => {
                if (!onUpdateCategories) return;
                setCatBusy(true);
                void onUpdateCategories(DEFAULT_SKILL_CATEGORIES).finally(() => setCatBusy(false));
              }}
            >
              恢复默认
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setCatManagerOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      </Modal>

      <AiOrganizeModal
        open={organizeOpen}
        domain="skills"
        categories={visibleCategories}
        onClose={() => setOrganizeOpen(false)}
        onOpenAiSettings={() => {
          setOrganizeOpen(false);
          onOpenAiSettings?.();
        }}
        onApplied={async (count) => {
          await onRefresh();
          onNotify?.(`已完成 Skills 智能分类与速览更新（${count} 项）`);
        }}
      />
    </div>
  );
}
