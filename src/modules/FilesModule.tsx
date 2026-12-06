import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  BookmarkPlus,
  Copy,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DirectoryListing, PinnedPath } from '../../shared/types';
import { api } from '../lib/api';
import { PathPickerInput } from '../components/PathPickerInput';
import { formatBytes, formatShortDate } from '../lib/format';
import {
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

export function FilesModule({
  defaultRoot,
  pinnedPaths,
  onAddPin,
  onDeletePin,
  onOpenPath,
  onNotify,
}: {
  defaultRoot: string;
  pinnedPaths: PinnedPath[];
  onAddPin: (item: Omit<PinnedPath, 'id'>) => Promise<void>;
  onDeletePin: (id: string) => Promise<void>;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const [currentPath, setCurrentPath] = useState(defaultRoot);
  const [pathInput, setPathInput] = useState(defaultRoot);
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [pinForm, setPinForm] = useState<Omit<PinnedPath, 'id'>>({
    name: '',
    path: '',
    kind: 'folder',
    category: '常用目录',
    note: '',
  });

  async function loadDir(target: string) {
    setLoading(true);
    try {
      const data = await api.listDirectory(target);
      setListing(data);
      setCurrentPath(data.currentPath);
      setPathInput(data.currentPath);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '读取目录失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDir(defaultRoot);
  }, [defaultRoot]);

  const filteredEntries = useMemo(() => {
    if (!listing) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return listing.entries;
    return listing.entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [listing, filter]);

  async function copyPath(p: string) {
    try {
      await navigator.clipboard.writeText(p);
      onNotify(`已复制路径：${p}`);
    } catch {
      onNotify('复制失败，请手动复制');
    }
  }

  function openAddModal(prefillPath = '', prefillName = '', kind: 'folder' | 'file' = 'folder') {
    setPinForm({
      name: prefillName,
      path: prefillPath,
      kind,
      category: '常用目录',
      note: '',
    });
    setModalOpen(true);
  }

  async function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    if (!pinForm.name.trim() || !pinForm.path.trim()) return;
    await onAddPin(pinForm);
    setModalOpen(false);
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="文件与工作区"
        description="左侧固定高频工作目录，右侧直接浏览本机文件系统；支持一键打开、访达定位与路径复制（只读安全浏览）。"
        action={
          <Button variant="primary" onClick={() => openAddModal(currentPath, currentPath.split('/').pop() || '当前目录', 'folder')}>
            <Plus className="h-4 w-4" />
            添加常用路径
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Pinned Shortcuts */}
        <Card className="p-4 lg:col-span-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              置顶目录与文件 ({pinnedPaths.length})
            </h2>
          </div>

          {pinnedPaths.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">暂无收藏路径</p>
          ) : (
            <ul className="space-y-2">
              {pinnedPaths.map((pin) => (
                <li
                  key={pin.id}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (pin.kind === 'folder') {
                          void loadDir(pin.path);
                        } else {
                          onOpenPath(pin.path, false);
                        }
                      }}
                      className="min-w-0 text-left flex-1 cursor-pointer group"
                    >
                      <div className="flex items-center gap-1.5">
                        {pin.kind === 'folder' ? (
                          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        )}
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                          {pin.name}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                        {pin.path}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label="取消收藏"
                      onClick={() => void onDeletePin(pin.id)}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <Badge tone="neutral">{pin.category}</Badge>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => onOpenPath(pin.path, false)}
                        className="text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        打开
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPath(pin.path, true)}
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        访达
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Live Directory Explorer */}
        <Card className="p-4 lg:col-span-8 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadDir(pathInput);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <Button
              variant="secondary"
              size="sm"
              disabled={!listing?.parentPath}
              onClick={() => listing?.parentPath && void loadDir(listing.parentPath)}
              title="返回上一级目录"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              上级
            </Button>
            <input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              aria-label="当前路径"
              className={`${INPUT_CLASS} flex-1 min-w-0 sm:min-w-[200px] font-mono text-xs`}
            />
            <Button type="submit" variant="secondary" size="sm">
              跳转
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void loadDir(currentPath)}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onOpenPath(currentPath, false)}>
              <FolderOpen className="h-3.5 w-3.5" />
              访达打开
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <AppSearchField
              ariaLabel="在当前目录内快速过滤文件名"
              value={filter}
              onChange={setFilter}
              placeholder="在当前目录内快速过滤文件名..."
              className="w-full max-w-xs"
            />
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                共 {filteredEntries.length} 项
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  openAddModal(
                    currentPath,
                    currentPath.split('/').filter(Boolean).pop() || '目录',
                    'folder'
                  )
                }
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                置顶当前目录
              </Button>
            </div>
          </div>

          {!listing?.exists ? (
            <EmptyState
              icon={<Folder className="h-5 w-5" />}
              title="目录不存在或无权限访问"
              description={`路径：${currentPath}`}
            />
          ) : filteredEntries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              目录为空或没有匹配项
            </div>
          ) : (
            <div className="max-h-[58vh] overflow-y-auto rounded-lg border border-[var(--border-default)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-subtle)] text-[var(--text-muted)] border-b border-[var(--border-default)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">名称</th>
                    <th className="hidden sm:table-cell px-3 py-2 font-medium w-24">大小</th>
                    <th className="hidden md:table-cell px-3 py-2 font-medium w-28">修改日期</th>
                    <th className="px-3 py-2 font-medium w-28 sm:w-36 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {filteredEntries.map((entry) => (
                    <tr key={entry.path} className="hover:bg-[var(--bg-subtle)]/60">
                      <td className="px-3 py-2 max-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.isDirectory) {
                              void loadDir(entry.path);
                            } else {
                              onOpenPath(entry.path, false);
                            }
                          }}
                          className="flex w-full items-center gap-2 text-left text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                        >
                          {entry.isDirectory ? (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          )}
                          <span className="truncate font-medium">{entry.name}</span>
                        </button>
                      </td>
                      <td className="hidden sm:table-cell px-3 py-2 tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                        {entry.isDirectory ? '文件夹' : formatBytes(entry.size)}
                      </td>
                      <td className="hidden md:table-cell px-3 py-2 tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                        {formatShortDate(entry.modifiedAt)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenPath(entry.path, false)}
                            title="直接打开"
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPath(entry.path, true)}
                            title="在访达中定位"
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyPath(entry.path)}
                            title="复制绝对路径"
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openAddModal(
                                entry.path,
                                entry.name,
                                entry.isDirectory ? 'folder' : 'file'
                              )
                            }
                            title="加入置顶收藏"
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Modal open={modalOpen} title="添加置顶目录或文件" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSavePin} className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="pin-name">显示名称 *</label>
            <input
              id="pin-name"
              required
              value={pinForm.name}
              onChange={(e) => setPinForm({ ...pinForm, name: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="pin-path">本机路径 *</label>
            <PathPickerInput
              id="pin-path"
              required
              mode={pinForm.kind}
              title={pinForm.kind === 'file' ? '选择要置顶的文件' : '选择要置顶的文件夹'}
              value={pinForm.path}
              onChange={(val) => setPinForm({ ...pinForm, path: val })}
              placeholder="/Users/... 或 ~/Documents"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="pin-kind">类型</label>
              <AppSelect
                id="pin-kind"
                ariaLabel="路径类型"
                size="md"
                fullWidth
                value={pinForm.kind}
                onChange={(v) => setPinForm({ ...pinForm, kind: v as 'folder' | 'file' })}
                options={[
                  { value: 'folder', label: '文件夹' },
                  { value: 'file', label: '单个文件' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="pin-cat">分组</label>
              <input
                id="pin-cat"
                value={pinForm.category}
                onChange={(e) => setPinForm({ ...pinForm, category: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="pin-note">备注</label>
            <input
              id="pin-note"
              value={pinForm.note}
              onChange={(e) => setPinForm({ ...pinForm, note: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>取消</Button>
            <Button type="submit" variant="primary">保存收藏</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
