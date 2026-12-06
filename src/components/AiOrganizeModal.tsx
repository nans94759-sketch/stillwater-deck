import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Sparkles, AlertTriangle } from 'lucide-react';
import type {
  AiOrganizeDomain,
  AiOrganizeEstimate,
  AiOrganizePreviewResult,
  AiOrganizeProposalItem,
  AiOrganizeScope,
} from '../../shared/types';
import { api } from '../lib/api';
import { AppCheckbox, Badge, Button, Card, Modal } from './ui';

const DOMAIN_TITLES: Record<AiOrganizeDomain, string> = {
  bookmarks: '网址书签 AI 智能分类',
  apps: '本机软件 AI 智能分类与简介',
  skills: 'Skills 技能 AI 智能分类与打标',
  mcp: 'MCP 服务 AI 智能分类与备注',
  ai_projects: 'AI 项目智能归类',
  video_favorites: '视频收藏 AI 智能分类与打标',
};

export function AiOrganizeModal({
  open,
  domain,
  categories,
  onClose,
  onApplied,
  onOpenAiSettings,
}: {
  open: boolean;
  domain: AiOrganizeDomain;
  categories?: string[];
  onClose: () => void;
  onApplied: (updatedCount: number) => void | Promise<void>;
  onOpenAiSettings?: () => void;
}) {
  const [scope, setScope] = useState<AiOrganizeScope>('unclassified');
  const [step, setStep] = useState<'estimate' | 'running' | 'preview'>('estimate');
  const [estimate, setEstimate] = useState<AiOrganizeEstimate | null>(null);
  const [loadingEstimate, setLoadingEstimate] = useState(false);
  const [preview, setPreview] = useState<AiOrganizePreviewResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep('estimate');
    setPreview(null);
    setError('');
    let cancelled = false;
    setLoadingEstimate(true);
    void api
      .estimateAiOrganize({ domain, scope, categories })
      .then((res) => {
        if (!cancelled) setEstimate(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '预估失败');
      })
      .finally(() => {
        if (!cancelled) setLoadingEstimate(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, domain, scope, categories]);

  const proposals = preview?.proposals ?? [];
  const selectedProposals = useMemo(
    () => proposals.filter((p) => selectedIds.has(p.id)),
    [proposals, selectedIds]
  );

  async function handleStartPreview() {
    setError('');
    setStep('running');
    try {
      const res = await api.previewAiOrganize({ domain, scope, categories });
      setPreview(res);
      setSelectedIds(new Set(res.proposals.map((p) => p.id)));
      setStep('preview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 整理失败');
      setStep('estimate');
    }
  }

  async function handleApply() {
    if (selectedProposals.length === 0) return;
    setApplying(true);
    setError('');
    try {
      const res = await api.applyAiOrganize({
        domain,
        proposals: selectedProposals,
      });
      await onApplied(res.updatedCount);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '写入失败');
    } finally {
      setApplying(false);
    }
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={DOMAIN_TITLES[domain]} widthClass="max-w-2xl">
      <div className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        {step === 'estimate' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setScope('unclassified')}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  scope === 'unclassified'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : 'border-[var(--border-default)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  仅整理未分类 / 缺简介项（推荐）
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  保留已有人工分类与备注，仅补全空缺与未归类条目，更省额度。
                </div>
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  scope === 'all'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : 'border-[var(--border-default)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  全量重新梳理（最多 60 项/次）
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  按当前分类体系统一生成更规范的分类、标签与中文简介。
                </div>
              </button>
            </div>

            {loadingEstimate ? (
              <div className="flex items-center justify-center py-8 text-xs text-[var(--text-muted)] gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在本地统计待整理条目...
              </div>
            ) : (
              estimate && (
                <Card className="p-3.5 space-y-2.5 bg-[var(--bg-canvas)]/50">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">本次调用确认</span>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={estimate.isLocalFree ? 'success' : 'accent'}>
                        {estimate.isLocalFree ? '本机免费模型' : `${estimate.providerLabel} · ${estimate.modelLabel}`}
                      </Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2">
                      <div className="text-[11px] text-[var(--text-muted)]">待处理条目</div>
                      <div className="mt-0.5 text-base font-semibold tabular-nums">
                        {estimate.candidateCount}
                        <span className="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                          / {estimate.totalCount}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2">
                      <div className="text-[11px] text-[var(--text-muted)]">分批请求数</div>
                      <div className="mt-0.5 text-base font-semibold tabular-nums">
                        {estimate.batchCount} 批
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2">
                      <div className="text-[11px] text-[var(--text-muted)]">预估输入 Token</div>
                      <div className="mt-0.5 text-base font-semibold tabular-nums">
                        ~{estimate.estimatedInputTokens}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    目标分类：{estimate.categories.join(' / ')}
                  </div>
                  {!estimate.providerConfigured && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        尚未配置 AI 模型接口（也可连接本机免 Key Ollama）。
                      </span>
                      {onOpenAiSettings && (
                        <Button variant="secondary" size="sm" onClick={onOpenAiSettings}>
                          去配置
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              )
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={onClose}>
                取消
              </Button>
              <Button
                variant="primary"
                disabled={
                  loadingEstimate ||
                  !estimate ||
                  estimate.candidateCount === 0 ||
                  !estimate.providerConfigured
                }
                onClick={() => void handleStartPreview()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {estimate?.candidateCount === 0 ? '暂无需要整理的条目' : '确认生成分类方案'}
              </Button>
            </div>
          </div>
        )}

        {step === 'running' && (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
            <div>正在分批分析条目并生成中文分类与摘要...</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              生成完成后会先展示变更对比供你确认，不会直接覆盖原数据
            </div>
          </div>
        )}

        {step === 'preview' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-[var(--text-secondary)]">
                共分析 <strong className="tabular-nums">{preview?.processedCount ?? 0}</strong> 项，建议更新{' '}
                <strong className="text-[var(--accent)] tabular-nums">{proposals.length}</strong> 项
              </div>
              {proposals.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.size === proposals.length
                          ? new Set()
                          : new Set(proposals.map((p) => p.id))
                      )
                    }
                    className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {selectedIds.size === proposals.length ? '取消全选' : '全选'}
                  </button>
                </div>
              )}
            </div>

            {proposals.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-default)] py-10 text-center text-xs text-[var(--text-muted)]">
                当前条目已分类清晰，无需调整。
              </div>
            ) : (
              <div className="max-h-[340px] overflow-y-auto divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)]">
                {proposals.map((p: AiOrganizeProposalItem) => {
                  const checked = selectedIds.has(p.id);
                  return (
                    <label
                      key={p.id}
                      className="flex items-start gap-2.5 px-3 py-2.5 text-xs hover:bg-[var(--bg-subtle)]/40 cursor-pointer"
                    >
                      <div className="pt-0.5">
                        <AppCheckbox checked={checked} onChange={() => toggleOne(p.id)} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--text-primary)]">{p.label}</span>
                          {p.subtitle && (
                            <span className="text-[11px] text-[var(--text-muted)]">{p.subtitle}</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {p.nextCategory && (
                            <>
                              <span className="text-[var(--text-muted)]">
                                {p.currentCategory || '未分类'}
                              </span>
                              <span>→</span>
                              <Badge tone="accent">
                                {p.nextCategory}
                                {p.nextSubCategory ? ` / ${p.nextSubCategory}` : ''}
                              </Badge>
                            </>
                          )}
                          {(p.nextTags ?? []).map((t) => (
                            <Badge key={t} tone="neutral">
                              #{t}
                            </Badge>
                          ))}
                        </div>
                        {p.nextSummary && (
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {p.nextSummary}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex justify-between gap-2 pt-1">
              <Button variant="ghost" onClick={() => setStep('estimate')}>
                返回重选
              </Button>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={onClose}>
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={applying || selectedProposals.length === 0}
                  onClick={() => void handleApply()}
                >
                  <Check className="h-3.5 w-3.5" />
                  {applying ? '保存中...' : `应用选中 (${selectedProposals.length})`}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
