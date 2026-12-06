import { useEffect, useMemo, useState } from 'react';
import type {
  SocialAccount,
  SocialContentFormat,
  SocialContentPillar,
  SocialContentStatus,
  SocialScheduleItem,
} from '../../../shared/types';
import {
  SOCIAL_PLATFORM_PRESETS,
  findPlatformPreset,
} from '../../../shared/socialCatalog';
import {
  SOCIAL_CONTENT_FORMAT_META,
  SOCIAL_CONTENT_PILLAR_META,
  SOCIAL_CONTENT_STATUS_META,
  SOCIAL_CONTENT_STATUS_ORDER,
  checkSocialOpsSecrets,
  createEmptySocialMetrics,
  getTodayIsoLocal,
} from '../../../shared/socialOps';
import { AppCheckbox, AppSelect, Button, INPUT_CLASS, LABEL_CLASS, Modal } from '../../components/ui';

export interface SocialScheduleModalProps {
  open: boolean;
  editing: SocialScheduleItem | null;
  prefillDate?: string;
  prefillStatus?: SocialContentStatus;
  accounts: SocialAccount[];
  projectOptions: string[];
  onClose: () => void;
  onSave: (
    payload: Omit<SocialScheduleItem, 'id' | 'updatedAt'>,
    options: { editingId: string | null; syncAccountCheckin: boolean }
  ) => Promise<void>;
}

function toMetricInputStr(val: number | null | undefined): string {
  return val === null || val === undefined ? '' : String(val);
}

function parseMetricInputStr(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : null;
}

export function SocialScheduleModal({
  open,
  editing,
  prefillDate,
  prefillStatus,
  accounts,
  projectOptions,
  onClose,
  onSave,
}: SocialScheduleModalProps) {
  const [title, setTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [platform, setPlatform] = useState('xiaohongshu');
  const [platformLabel, setPlatformLabel] = useState('小红书');
  const [accountId, setAccountId] = useState('');
  const [project, setProject] = useState(projectOptions[0] || '个人IP');
  const [format, setFormat] = useState<SocialContentFormat>('image_text');
  const [pillar, setPillar] = useState<SocialContentPillar>('ai_build');
  const [status, setStatus] = useState<SocialContentStatus>('idea');
  const [publishedAt, setPublishedAt] = useState('');
  const [hook, setHook] = useState('');
  const [postUrl, setPostUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [views, setViews] = useState('');
  const [likes, setLikes] = useState('');
  const [comments, setComments] = useState('');
  const [saves, setSaves] = useState('');
  const [leads, setLeads] = useState('');
  const [syncAccountCheckin, setSyncAccountCheckin] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setScheduledDate(editing.scheduledDate);
      setScheduledTime(editing.scheduledTime);
      setPlatform(editing.platform);
      setPlatformLabel(editing.platformLabel);
      setAccountId(editing.accountId);
      setProject(editing.project);
      setFormat(editing.format);
      setPillar(editing.pillar);
      setStatus(editing.status);
      setPublishedAt(editing.publishedAt);
      setHook(editing.hook);
      setPostUrl(editing.postUrl);
      setNotes(editing.notes);
      setViews(toMetricInputStr(editing.metrics.views));
      setLikes(toMetricInputStr(editing.metrics.likes));
      setComments(toMetricInputStr(editing.metrics.comments));
      setSaves(toMetricInputStr(editing.metrics.saves));
      setLeads(toMetricInputStr(editing.metrics.leads));
      setSyncAccountCheckin(true);
    } else {
      const defaultPreset = SOCIAL_PLATFORM_PRESETS[0];
      setTitle('');
      setScheduledDate(prefillDate ?? getTodayIsoLocal());
      setScheduledTime('');
      setPlatform(defaultPreset.id);
      setPlatformLabel(defaultPreset.label);
      setAccountId('');
      setProject(projectOptions[0] || '个人IP');
      setFormat('image_text');
      setPillar('ai_build');
      setStatus(prefillStatus ?? 'idea');
      setPublishedAt('');
      setHook('');
      setPostUrl('');
      setNotes('');
      setViews('');
      setLikes('');
      setComments('');
      setSaves('');
      setLeads('');
      setSyncAccountCheckin(true);
    }
    setError('');
  }, [open, editing, prefillDate, prefillStatus, projectOptions]);

  const sortedAccounts = useMemo(() => {
    return [...accounts].sort((a, b) => {
      const aMatch = a.platform === platform ? 0 : 1;
      const bMatch = b.platform === platform ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.nickname.localeCompare(b.nickname, 'zh-CN');
    });
  }, [accounts, platform]);

  function handlePlatformChange(nextPlatform: string) {
    setPlatform(nextPlatform);
    const preset = findPlatformPreset(nextPlatform);
    if (preset) {
      setPlatformLabel(preset.label);
    }
  }

  function handleAccountChange(nextAccountId: string) {
    setAccountId(nextAccountId);
    const acc = accounts.find((a) => a.id === nextAccountId);
    if (acc) {
      setPlatform(acc.platform);
      setPlatformLabel(acc.platformLabel);
      if (acc.project) setProject(acc.project);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('请填写内容标题');
      return;
    }

    const suspected = checkSocialOpsSecrets([
      title,
      project,
      platformLabel,
      hook,
      notes,
      postUrl,
    ]);
    if (suspected) {
      setError(`安全拦截：检测到疑似敏感凭证（${suspected}），请勿在此处输入密钥或密码。`);
      return;
    }

    const metrics = {
      ...createEmptySocialMetrics(),
      views: parseMetricInputStr(views),
      likes: parseMetricInputStr(likes),
      comments: parseMetricInputStr(comments),
      saves: parseMetricInputStr(saves),
      leads: parseMetricInputStr(leads),
    };

    const payload: Omit<SocialScheduleItem, 'id' | 'updatedAt'> = {
      title: title.trim(),
      project: project.trim() || '个人IP',
      platform,
      platformLabel: platformLabel.trim() || findPlatformPreset(platform)?.label || platform,
      accountId,
      status,
      format,
      pillar,
      scheduledDate,
      scheduledTime,
      publishedAt: status === 'published' ? publishedAt || getTodayIsoLocal() : publishedAt,
      hook: hook.trim(),
      notes: notes.trim(),
      postUrl: postUrl.trim(),
      metrics,
    };

    setSaving(true);
    try {
      await onSave(payload, { editingId: editing?.id ?? null, syncAccountCheckin });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存排期失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? '编辑内容排期' : '新建内容排期'}
      widthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <div className="rounded-md border border-rose-500/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        <div>
          <label className={LABEL_CLASS}>内容标题 *</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：用 Claude + 本地工作台搭建社媒运营系统的 3 个踩坑"
            className={INPUT_CLASS}
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={LABEL_CLASS}>排期日期</label>
            <input
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>排期时间（可选）</label>
            <input
              type="time"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>当前状态</label>
            <AppSelect
              ariaLabel="当前状态"
              size="md"
              fullWidth
              value={status}
              onChange={(v) => setStatus(v as SocialContentStatus)}
              options={SOCIAL_CONTENT_STATUS_ORDER.map((st) => ({
                value: st,
                label: SOCIAL_CONTENT_STATUS_META[st].label,
              }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={LABEL_CLASS}>发布平台</label>
            <AppSelect
              ariaLabel="发布平台"
              size="md"
              fullWidth
              value={platform}
              onChange={handlePlatformChange}
              options={SOCIAL_PLATFORM_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>关联账号（可选）</label>
            <AppSelect
              ariaLabel="关联账号"
              size="md"
              fullWidth
              value={accountId}
              onChange={handleAccountChange}
              options={[
                { value: '', label: '不绑定具体账号' },
                ...sortedAccounts.map((acc) => ({
                  value: acc.id,
                  label: `[${acc.platformLabel}] ${acc.nickname}`,
                })),
              ]}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>归属项目</label>
            <input
              list="social-ops-projects-list"
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className={INPUT_CLASS}
              placeholder="例如：个人IP / 产品官号"
            />
            <datalist id="social-ops-projects-list">
              {projectOptions.map((proj) => (
                <option key={proj} value={proj} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={LABEL_CLASS}>内容形态</label>
            <AppSelect
              ariaLabel="内容形态"
              size="md"
              fullWidth
              value={format}
              onChange={(v) => setFormat(v as SocialContentFormat)}
              options={(Object.keys(SOCIAL_CONTENT_FORMAT_META) as SocialContentFormat[]).map(
                (f) => ({
                  value: f,
                  label: SOCIAL_CONTENT_FORMAT_META[f].label,
                })
              )}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>内容支柱</label>
            <AppSelect
              ariaLabel="内容支柱"
              size="md"
              fullWidth
              value={pillar}
              onChange={(v) => setPillar(v as SocialContentPillar)}
              options={(Object.keys(SOCIAL_CONTENT_PILLAR_META) as SocialContentPillar[]).map(
                (p) => ({
                  value: p,
                  label: SOCIAL_CONTENT_PILLAR_META[p].label,
                })
              )}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>实际发布日期</label>
            <input
              type="date"
              value={publishedAt}
              onChange={(e) => setPublishedAt(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS}>开头钩子 / 核心卖点</label>
          <input
            value={hook}
            onChange={(e) => setHook(e.target.value)}
            placeholder="封面标题、前 3 秒钩子或核心观点..."
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label className={LABEL_CLASS}>已发布链接（可选）</label>
          <input
            type="url"
            value={postUrl}
            onChange={(e) => setPostUrl(e.target.value)}
            placeholder="https://..."
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label className={LABEL_CLASS}>脚本要点 / 复盘备注</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="提纲要点、素材路径或发布后复盘..."
            className={INPUT_CLASS}
          />
        </div>

        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/55 p-3 space-y-2">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            互动数据复盘（可随时回填）
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">浏览/曝光</label>
              <input
                type="number"
                min={0}
                value={views}
                onChange={(e) => setViews(e.target.value)}
                placeholder="0"
                className={`${INPUT_CLASS} py-1 text-xs tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">点赞</label>
              <input
                type="number"
                min={0}
                value={likes}
                onChange={(e) => setLikes(e.target.value)}
                placeholder="0"
                className={`${INPUT_CLASS} py-1 text-xs tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">评论</label>
              <input
                type="number"
                min={0}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="0"
                className={`${INPUT_CLASS} py-1 text-xs tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">收藏</label>
              <input
                type="number"
                min={0}
                value={saves}
                onChange={(e) => setSaves(e.target.value)}
                placeholder="0"
                className={`${INPUT_CLASS} py-1 text-xs tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">线索/咨询</label>
              <input
                type="number"
                min={0}
                value={leads}
                onChange={(e) => setLeads(e.target.value)}
                placeholder="0"
                className={`${INPUT_CLASS} py-1 text-xs tabular-nums`}
              />
            </div>
          </div>
        </div>

        {accountId && (
          <AppCheckbox
            checked={syncAccountCheckin}
            onChange={setSyncAccountCheckin}
            label="发布时同步更新关联账号最近发文日期"
          />
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            {saving ? '保存中...' : editing ? '保存修改' : '创建排期'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
