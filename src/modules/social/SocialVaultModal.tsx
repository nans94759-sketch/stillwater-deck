import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  SocialAccount,
  SocialVaultSecret,
  SocialVaultStatus,
  SocialVaultTotpCode,
} from '../../../shared/types';
import { parseDelimitedCredentialLine } from '../../../shared/socialVaultParser';
import { api } from '../../lib/api';
import { AppSelect, Badge, Button, INPUT_CLASS, LABEL_CLASS, Modal } from '../../components/ui';

export type VaultUnlockModalMode = 'init' | 'unlock' | 'change';

type SensitiveFieldKey =
  | 'password'
  | 'totpSecret'
  | 'recoveryPhone'
  | 'backupCodes'
  | 'extraSecretNote';

interface SecretFormState {
  loginId: string;
  password: string;
  totpSecret: string;
  recoveryEmail: string;
  recoveryPhone: string;
  backupCodes: string;
  extraSecretNote: string;
}

const EMPTY_FORM: SecretFormState = {
  loginId: '',
  password: '',
  totpSecret: '',
  recoveryEmail: '',
  recoveryPhone: '',
  backupCodes: '',
  extraSecretNote: '',
};

const TTL_OPTIONS = [
  { value: 5, label: '5 分钟' },
  { value: 10, label: '10 分钟（推荐）' },
  { value: 30, label: '30 分钟' },
] as const;

const AUTO_REMASK_MS = 30_000;

function formatTotpDisplay(code: string): string {
  if (code.length === 6) {
    return `${code.slice(0, 3)} ${code.slice(3)}`;
  }
  return code;
}

function secretToForm(secret: SocialVaultSecret | null): SecretFormState {
  if (!secret) return { ...EMPTY_FORM };
  return {
    loginId: secret.loginId,
    password: secret.password,
    totpSecret: secret.totpSecret,
    recoveryEmail: secret.recoveryEmail,
    recoveryPhone: secret.recoveryPhone,
    backupCodes: secret.backupCodes,
    extraSecretNote: secret.extraSecretNote,
  };
}

function isVaultLockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : '';
  return msg.includes('已锁定') || msg.includes('自动锁定') || msg.includes('尚未初始化');
}

export function SocialVaultUnlockModal({
  open,
  mode,
  vaultStatus,
  pendingAccountLabel,
  onClose,
  onSuccess,
  onNotify,
}: {
  open: boolean;
  mode: VaultUnlockModalMode;
  vaultStatus: SocialVaultStatus | null;
  pendingAccountLabel?: string;
  onClose: () => void;
  onSuccess: (status: SocialVaultStatus) => void;
  onNotify: (msg: string) => void;
}) {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [currentPassphrase, setCurrentPassphrase] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState<number>(10);
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lockoutSec, setLockoutSec] = useState(0);

  const resetFields = useCallback(() => {
    setPassphrase('');
    setConfirmPassphrase('');
    setCurrentPassphrase('');
    setShowPass(false);
    setError('');
    setSubmitting(false);
  }, []);

  useEffect(() => {
    if (!open) {
      resetFields();
      return;
    }
    setError('');
    setShowPass(false);
  }, [open, mode, resetFields]);

  useEffect(() => {
    if (!open || !vaultStatus?.lockedUntil) {
      setLockoutSec(0);
      return;
    }
    const targetMs = Date.parse(vaultStatus.lockedUntil);
    if (!Number.isFinite(targetMs)) {
      setLockoutSec(0);
      return;
    }
    const tick = () => {
      const remain = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      setLockoutSec(remain);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [open, vaultStatus?.lockedUntil]);

  function handleClose() {
    resetFields();
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (mode === 'init') {
      if (passphrase.length < 6) {
        setError('主密码长度至少需要 6 个字符');
        return;
      }
      if (passphrase !== confirmPassphrase) {
        setError('两次输入的主密码不一致');
        return;
      }
    } else if (mode === 'unlock') {
      if (passphrase.length < 6) {
        setError('请输入至少 6 位主密码');
        return;
      }
    } else if (mode === 'change') {
      if (currentPassphrase.length < 6) {
        setError('请输入当前主密码');
        return;
      }
      if (passphrase.length < 6) {
        setError('新主密码长度至少需要 6 个字符');
        return;
      }
      if (passphrase !== confirmPassphrase) {
        setError('两次输入的新主密码不一致');
        return;
      }
      if (passphrase === currentPassphrase) {
        setError('新主密码不能与当前主密码相同');
        return;
      }
    }

    setSubmitting(true);
    try {
      let nextStatus: SocialVaultStatus;
      if (mode === 'init') {
        nextStatus = await api.initSocialVault({ passphrase, ttlMinutes });
        onNotify('加密凭证保险箱已启用并解锁');
      } else if (mode === 'unlock') {
        nextStatus = await api.unlockSocialVault({ passphrase, ttlMinutes });
        onNotify('加密凭证保险箱已解锁');
      } else {
        nextStatus = await api.changeSocialVaultPassphrase({
          currentPassphrase,
          newPassphrase: passphrase,
        });
        onNotify('保险箱主密码已更新并重新加密');
      }
      resetFields();
      onSuccess(nextStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setSubmitting(false);
    }
  }

  const modalTitle =
    mode === 'init'
      ? '首次设置加密保险箱主密码'
      : mode === 'change'
        ? '修改保险箱主密码'
        : '解锁加密凭证保险箱';

  return (
    <Modal open={open} title={modalTitle} onClose={handleClose} widthClass="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === 'init' && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">本地强加密（不可逆找回）</div>
              <p>
                所有社媒密码与 2FA 密钥将使用 <code>scrypt + AES-256-GCM</code> 独立加密存于{' '}
                <code>data/social-vault.enc.json</code>（<code>0600</code>），主密码永不落盘。
                <strong>一旦忘记主密码，已加密凭证无法恢复，请务必妥善备份。</strong>
              </p>
            </div>
          </div>
        )}

        {mode === 'unlock' && pendingAccountLabel && (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)]/35 px-3 py-2 text-xs text-[var(--accent)]">
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span>解锁后将立即打开「{pendingAccountLabel}」的加密凭证</span>
          </div>
        )}

        {mode === 'change' && (
          <div className="flex items-start gap-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--success)] mt-0.5" />
            <span>修改主密码会使用全新随机盐值与 IV 重新加密整个本地保险箱文件。</span>
          </div>
        )}

        {lockoutSec > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-[var(--danger)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>连续输错次数过多，已触发防爆破保护，请 {lockoutSec} 秒后再试。</span>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        {mode === 'change' && (
          <div>
            <label className={LABEL_CLASS} htmlFor="vault-current-pass">
              当前主密码 *
            </label>
            <input
              id="vault-current-pass"
              type={showPass ? 'text' : 'password'}
              required
              autoComplete="current-password"
              spellCheck={false}
              value={currentPassphrase}
              onChange={(e) => setCurrentPassphrase(e.target.value)}
              className={INPUT_CLASS}
              placeholder="输入当前使用的主密码"
            />
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label className={LABEL_CLASS} htmlFor="vault-pass">
              {mode === 'change' ? '新主密码（至少 6 位）*' : '主密码（至少 6 位）*'}
            </label>
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="mb-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showPass ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {showPass ? '隐藏' : '显示'}
            </button>
          </div>
          <input
            id="vault-pass"
            type={showPass ? 'text' : 'password'}
            required
            autoFocus
            autoComplete={mode === 'unlock' ? 'current-password' : 'new-password'}
            spellCheck={false}
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className={INPUT_CLASS}
            placeholder={
              mode === 'unlock'
                ? '输入保险箱主密码解锁'
                : '建议 10 位以上混合字符，仅本机使用'
            }
          />
        </div>

        {(mode === 'init' || mode === 'change') && (
          <div>
            <label className={LABEL_CLASS} htmlFor="vault-confirm-pass">
              {mode === 'change' ? '确认新主密码 *' : '确认主密码 *'}
            </label>
            <input
              id="vault-confirm-pass"
              type={showPass ? 'text' : 'password'}
              required
              autoComplete="new-password"
              spellCheck={false}
              value={confirmPassphrase}
              onChange={(e) => setConfirmPassphrase(e.target.value)}
              className={INPUT_CLASS}
              placeholder="再次输入以确认"
            />
          </div>
        )}

        {(mode === 'init' || mode === 'unlock') && (
          <div>
            <label className={LABEL_CLASS} htmlFor="vault-ttl">
              内存自动锁定时间
            </label>
            <AppSelect
              id="vault-ttl"
              ariaLabel="自动锁定超时"
              size="md"
              fullWidth
              value={String(ttlMinutes)}
              onChange={(v) => setTtlMinutes(Number(v))}
              options={TTL_OPTIONS.map((opt) => ({
                value: String(opt.value),
                label: opt.label,
              }))}
            />
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              超时无访问将自动清零服务端内存密钥并锁定保险箱。
            </p>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            取消
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={submitting || lockoutSec > 0}
          >
            {mode === 'init' ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : mode === 'change' ? (
              <KeyRound className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            {submitting
              ? '加密处理中...'
              : mode === 'init'
                ? '启用加密保险箱'
                : mode === 'change'
                  ? '确认修改主密码'
                  : '解锁保险箱'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function SocialVaultSecretModal({
  open,
  account,
  onClose,
  onVaultLocked,
  onSavedIdsChanged,
  onNotify,
}: {
  open: boolean;
  account: SocialAccount | null;
  onClose: () => void;
  onVaultLocked: () => void;
  onSavedIdsChanged: (savedAccountIds?: string[]) => void;
  onNotify: (msg: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [secret, setSecret] = useState<SocialVaultSecret | null>(null);
  const [totp, setTotp] = useState<SocialVaultTotpCode | null>(null);
  const [totpRemaining, setTotpRemaining] = useState(0);
  const [editMode, setEditMode] = useState(false);

  const [form, setForm] = useState<SecretFormState>({ ...EMPTY_FORM });
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [showEditTotp, setShowEditTotp] = useState(false);
  const [showEditPhone, setShowEditPhone] = useState(false);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState('');

  const [revealedFields, setRevealedFields] = useState<Record<SensitiveFieldKey, boolean>>({
    password: false,
    totpSecret: false,
    recoveryPhone: false,
    backupCodes: false,
    extraSecretNote: false,
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const revealTimersRef = useRef<Map<SensitiveFieldKey, number>>(new Map());
  const copiedTimerRef = useRef<number | null>(null);

  const clearAllRevealTimers = useCallback(() => {
    for (const timer of revealTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    revealTimersRef.current.clear();
    setRevealedFields({
      password: false,
      totpSecret: false,
      recoveryPhone: false,
      backupCodes: false,
      extraSecretNote: false,
    });
  }, []);

  const wipeLocalState = useCallback(() => {
    clearAllRevealTimers();
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    setSecret(null);
    setTotp(null);
    setTotpRemaining(0);
    setForm({ ...EMPTY_FORM });
    setEditMode(false);
    setShowEditPassword(false);
    setShowEditTotp(false);
    setShowEditPhone(false);
    setPasteOpen(false);
    setPasteText('');
    setPasteFeedback('');
    setError('');
    setCopiedKey(null);
  }, [clearAllRevealTimers]);

  const fetchSecret = useCallback(
    async (accountId: string, silent = false) => {
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const res = await api.getSocialVaultSecret(accountId);
        setSecret(res.secret);
        setTotp(res.totp);
        setTotpRemaining(res.totp?.remainingSec ?? 0);
        if (!silent) {
          setForm(secretToForm(res.secret));
          setEditMode(res.secret === null);
          setPasteOpen(res.secret === null);
          clearAllRevealTimers();
        }
      } catch (err) {
        if (isVaultLockedError(err)) {
          wipeLocalState();
          onVaultLocked();
          return;
        }
        setError(err instanceof Error ? err.message : '读取加密凭证失败');
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [clearAllRevealTimers, onVaultLocked, wipeLocalState]
  );

  useEffect(() => {
    if (!open || !account) {
      wipeLocalState();
      return;
    }
    void fetchSecret(account.id, false);
    return () => {
      clearAllRevealTimers();
    };
  }, [open, account, fetchSecret, wipeLocalState, clearAllRevealTimers]);

  // Live 1-second countdown + automatic rollover fetch for RFC 6238 TOTP
  useEffect(() => {
    if (!open || !account || editMode || !totp) return;

    const timer = window.setInterval(() => {
      setTotpRemaining((prev) => {
        if (prev <= 1) {
          void fetchSecret(account.id, true);
          return totp.periodSec;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [open, account, editMode, totp, fetchSecret]);

  function handleClose() {
    wipeLocalState();
    onClose();
  }

  function toggleReveal(field: SensitiveFieldKey) {
    const existingTimer = revealTimersRef.current.get(field);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      revealTimersRef.current.delete(field);
    }

    setRevealedFields((prev) => {
      const nextVisible = !prev[field];
      if (nextVisible) {
        const timer = window.setTimeout(() => {
          revealTimersRef.current.delete(field);
          setRevealedFields((curr) => ({ ...curr, [field]: false }));
        }, AUTO_REMASK_MS);
        revealTimersRef.current.set(field, timer);
      }
      return { ...prev, [field]: nextVisible };
    });
  }

  async function copySecretValue(key: string, value: string, label: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
      }, 1800);
      onNotify(`已复制${label}`);
    } catch {
      onNotify('复制失败，请检查剪贴板权限');
    }
  }

  function handleSmartParse() {
    const parsed = parseDelimitedCredentialLine(pasteText);
    const recognizedLabels: string[] = [];
    if (parsed.loginId) recognizedLabels.push('登录账号');
    if (parsed.password) recognizedLabels.push('密码');
    if (parsed.recoveryEmail) recognizedLabels.push('恢复邮箱');
    if (parsed.recoveryPhone) recognizedLabels.push('恢复手机');
    if (parsed.totpSecret) recognizedLabels.push('2FA 密钥');
    if (parsed.backupCodes) recognizedLabels.push('备用码');
    if (parsed.extraSecretNote) recognizedLabels.push('备注');

    if (recognizedLabels.length === 0) {
      setPasteFeedback('未识别到可解析字段，请确认格式为 account----password----email----2FA 或 键: 值');
      return;
    }

    setForm((prev) => ({
      ...prev,
      loginId: parsed.loginId ?? prev.loginId,
      password: parsed.password ?? prev.password,
      recoveryEmail: parsed.recoveryEmail ?? prev.recoveryEmail,
      recoveryPhone: parsed.recoveryPhone ?? prev.recoveryPhone,
      totpSecret: parsed.totpSecret ?? prev.totpSecret,
      backupCodes: parsed.backupCodes ?? prev.backupCodes,
      extraSecretNote: parsed.extraSecretNote
        ? prev.extraSecretNote
          ? `${prev.extraSecretNote}\n${parsed.extraSecretNote}`
          : parsed.extraSecretNote
        : prev.extraSecretNote,
    }));

    setPasteText('');
    setPasteFeedback(`已识别并填入 ${recognizedLabels.length} 个字段：${recognizedLabels.join('、')}`);
    onNotify(`已智能识别 ${recognizedLabels.length} 个凭证字段`);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!account) return;
    setError('');

    const hasAnyValue = Object.values(form).some((v) => v.trim().length > 0);
    if (!hasAnyValue) {
      setError('请至少填写一项敏感凭证信息后再保存');
      return;
    }

    setSaving(true);
    try {
      const res = await api.putSocialVaultSecret(account.id, form);
      setSecret(res.secret);
      setTotp(res.totp);
      setTotpRemaining(res.totp?.remainingSec ?? 0);
      setForm(secretToForm(res.secret));
      setEditMode(false);
      setPasteText('');
      setPasteFeedback('');
      clearAllRevealTimers();
      onSavedIdsChanged();
      onNotify(`已加密保存「${account.nickname}」的账号凭证`);
    } catch (err) {
      if (isVaultLockedError(err)) {
        wipeLocalState();
        onVaultLocked();
        return;
      }
      setError(err instanceof Error ? err.message : '保存加密凭证失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!account) return;
    if (
      !window.confirm(
        `确定从加密保险箱中永久删除「${account.platformLabel} · ${account.nickname}」的登录凭证与 2FA 密钥吗？此操作不可撤销。`
      )
    ) {
      return;
    }

    setDeleting(true);
    setError('');
    try {
      const res = await api.deleteSocialVaultSecret(account.id);
      onSavedIdsChanged(res.savedAccountIds);
      onNotify(`已删除「${account.nickname}」的加密凭证`);
      handleClose();
    } catch (err) {
      if (isVaultLockedError(err)) {
        wipeLocalState();
        onVaultLocked();
        return;
      }
      setError(err instanceof Error ? err.message : '删除凭证失败');
    } finally {
      setDeleting(false);
    }
  }

  if (!account) return null;

  const modalTitle = `加密凭证 · ${account.platformLabel} · ${account.nickname}`;

  const allSensitiveRows: Array<{
    key: SensitiveFieldKey;
    label: string;
    value: string;
    multiline?: boolean;
  }> = secret
    ? [
        { key: 'password', label: '登录密码', value: secret.password },
        { key: 'totpSecret', label: '2FA TOTP 密钥', value: secret.totpSecret },
        { key: 'recoveryPhone', label: '完整绑定 / 恢复手机', value: secret.recoveryPhone },
        { key: 'backupCodes', label: '备用恢复码', value: secret.backupCodes, multiline: true },
        {
          key: 'extraSecretNote',
          label: '其他敏感备注',
          value: secret.extraSecretNote,
          multiline: true,
        },
      ]
    : [];
  const sensitiveRows = allSensitiveRows.filter((row) => row.value.length > 0);

  const totpPercent = totp ? Math.max(0, Math.min(100, (totpRemaining / totp.periodSec) * 100)) : 0;
  const totpUrgent = totpRemaining <= 5;

  return (
    <Modal open={open} title={modalTitle} onClose={handleClose} widthClass="max-w-xl">
      <div className="space-y-4">
        {/* Account Context Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)]/70 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
            <Badge tone="accent">{account.project}</Badge>
            {account.handle && <span className="font-mono text-[var(--text-muted)]">{account.handle}</span>}
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            AES-256-GCM 本地加密
          </span>
        </div>

        {error && (
          <div className="rounded-md border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            正在解密读取凭证...
          </div>
        ) : !editMode && secret ? (
          /* ---------------- SAFE VIEW MODE ---------------- */
          <div className="space-y-3.5">
            {/* Live 2FA TOTP Card */}
            {totp && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                    <KeyRound className="h-3.5 w-3.5" />
                    2FA 动态验证码（RFC 6238）
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        totpUrgent
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {totpRemaining}s 后刷新
                    </span>
                    <button
                      type="button"
                      onClick={() => void fetchSecret(account.id, true)}
                      title="立即刷新验证码"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="font-mono text-2xl font-bold tracking-[0.18em] tabular-nums text-[var(--text-primary)] select-all">
                    {formatTotpDisplay(totp.code)}
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void copySecretValue('totp', totp.code, ' 2FA 验证码')}
                  >
                    {copiedKey === 'totp' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === 'totp' ? '已复制' : '复制验证码'}
                  </Button>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      totpUrgent ? 'bg-rose-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${totpPercent}%` }}
                  />
                </div>
              </div>
            )}

            {secret.totpSecret && !totp && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>已保存 2FA 字段，但不是标准 Base32 密钥格式，暂无法自动生成 6 位动态码。</span>
              </div>
            )}

            {/* Identity fields (loginId & recoveryEmail) */}
            {(secret.loginId || secret.recoveryEmail) && (
              <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/60">
                {secret.loginId && (
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[11px] text-[var(--text-muted)]">登录账号 / Login ID</div>
                      <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)] break-all">
                        {secret.loginId}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void copySecretValue('loginId', secret.loginId, '登录账号')}
                    >
                      {copiedKey === 'loginId' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      复制
                    </Button>
                  </div>
                )}

                {secret.recoveryEmail && (
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[11px] text-[var(--text-muted)]">辅助 / 恢复邮箱</div>
                      <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)] break-all">
                        {secret.recoveryEmail}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void copySecretValue('recoveryEmail', secret.recoveryEmail, '恢复邮箱')
                      }
                    >
                      {copiedKey === 'recoveryEmail' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      复制
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Masked Sensitive Fields */}
            {sensitiveRows.length > 0 && (
              <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {sensitiveRows.map((row) => {
                  const revealed = revealedFields[row.key];
                  return (
                    <div key={row.key} className="flex items-start justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-[var(--text-muted)]">{row.label}</span>
                          {revealed && (
                            <span className="rounded bg-amber-500/12 px-1.5 py-0.2 text-[10px] text-amber-700 dark:text-amber-300">
                              30s 后自动隐藏
                            </span>
                          )}
                        </div>
                        {revealed ? (
                          row.multiline ? (
                            <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-xs text-[var(--text-primary)]">
                              {row.value}
                            </pre>
                          ) : (
                            <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)] break-all">
                              {row.value}
                            </div>
                          )
                        ) : (
                          <div
                            className="mt-0.5 font-mono text-sm tracking-widest text-[var(--text-muted)] select-none"
                            aria-label={`${row.label}已隐藏`}
                          >
                            ••••••••
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleReveal(row.key)}
                          ariaLabel={revealed ? `隐藏${row.label}` : `显示${row.label}`}
                          title={revealed ? '隐藏' : '明文显示（30 秒后自动隐藏）'}
                        >
                          {revealed ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void copySecretValue(row.key, row.value, row.label)}
                        >
                          {copiedKey === row.key ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedKey === row.key ? '已复制' : '复制'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
              <div className="text-[11px] text-[var(--text-muted)]">
                {secret.updatedAt
                  ? `更新于 ${new Date(secret.updatedAt).toLocaleString('zh-CN', { hour12: false })}`
                  : ''}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void handleDelete()}
                  disabled={deleting}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleting ? '删除中...' : '删除凭证'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    clearAllRevealTimers();
                    setShowEditPassword(false);
                    setShowEditTotp(false);
                    setShowEditPhone(false);
                    setForm(secretToForm(secret));
                    setEditMode(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  编辑凭证
                </Button>
                <Button variant="primary" size="sm" onClick={handleClose}>
                  完成
                </Button>
              </div>
            </div>
          </div>
        ) : (
          /* ---------------- EDIT MODE ---------------- */
          <form onSubmit={handleSave} className="space-y-3.5">
            {/* Collapsible Smart Paste Box */}
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 overflow-hidden">
              <button
                type="button"
                onClick={() => setPasteOpen((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  一键识别 <code>----</code> 格式粘贴
                </span>
                {pasteOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                )}
              </button>

              {pasteOpen && (
                <div className="border-t border-[var(--border-default)] p-3 space-y-2 bg-[var(--bg-surface)]">
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    支持 <code>账号----密码----邮箱----2FA密钥----地区</code> 或多行{' '}
                    <code>账号: / 密码: / 邮箱: / 2FA:</code>，解析仅在本地内存完成，不会记录日志。
                  </p>
                  <textarea
                    rows={2}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="例：alice_us----P@ssw0rd!----alice@mail.com----JBSWY3DPEHPK3PXP----US"
                    className={`${INPUT_CLASS} font-mono text-xs`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {pasteFeedback}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!pasteText.trim()}
                      onClick={handleSmartParse}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      识别并填入下方字段
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS} htmlFor="vault-login-id">
                  登录账号 / Login ID
                </label>
                <input
                  id="vault-login-id"
                  value={form.loginId}
                  onChange={(e) => setForm({ ...form, loginId: e.target.value })}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                  placeholder="登录用户名 / 邮箱 / 手机号"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className={LABEL_CLASS} htmlFor="vault-password">
                    登录密码
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    className="mb-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showEditPassword ? (
                      <EyeOff className="h-3 w-3" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    {showEditPassword ? '隐藏' : '显示'}
                  </button>
                </div>
                <input
                  id="vault-password"
                  type={showEditPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  autoComplete="new-password"
                  spellCheck={false}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                  placeholder="将被 AES-256-GCM 加密存储"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className={LABEL_CLASS} htmlFor="vault-totp-secret">
                  2FA TOTP 密钥（Base32，保存后自动生成 6 位动态码）
                </label>
                <button
                  type="button"
                  onClick={() => setShowEditTotp((v) => !v)}
                  className="mb-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showEditTotp ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  {showEditTotp ? '隐藏' : '显示'}
                </button>
              </div>
              <input
                id="vault-totp-secret"
                type={showEditTotp ? 'text' : 'password'}
                value={form.totpSecret}
                onChange={(e) => setForm({ ...form, totpSecret: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                className={`${INPUT_CLASS} font-mono text-xs`}
                placeholder="例如：JBSWY3DPEHPK3PXP（可含空格）"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS} htmlFor="vault-recovery-email">
                  辅助 / 恢复邮箱
                </label>
                <input
                  id="vault-recovery-email"
                  value={form.recoveryEmail}
                  onChange={(e) => setForm({ ...form, recoveryEmail: e.target.value })}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                  placeholder="recovery@example.com"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className={LABEL_CLASS} htmlFor="vault-recovery-phone">
                    完整绑定 / 恢复手机号
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowEditPhone((v) => !v)}
                    className="mb-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showEditPhone ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    {showEditPhone ? '隐藏' : '显示'}
                  </button>
                </div>
                <input
                  id="vault-recovery-phone"
                  type={showEditPhone ? 'text' : 'password'}
                  value={form.recoveryPhone}
                  onChange={(e) => setForm({ ...form, recoveryPhone: e.target.value })}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${INPUT_CLASS} font-mono text-xs`}
                  placeholder="+86 13800138000 / +1 ..."
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS} htmlFor="vault-backup-codes">
                备用恢复码（每行一个或逗号分隔）
              </label>
              <textarea
                id="vault-backup-codes"
                rows={2}
                value={form.backupCodes}
                onChange={(e) => setForm({ ...form, backupCodes: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                className={`${INPUT_CLASS} font-mono text-xs`}
                placeholder="平台生成的一次性恢复码"
              />
            </div>

            <div>
              <label className={LABEL_CLASS} htmlFor="vault-extra-note">
                其他敏感备注（如邮箱密码、安全问题、地区/代理节点）
              </label>
              <textarea
                id="vault-extra-note"
                rows={2}
                value={form.extraSecretNote}
                onChange={(e) => setForm({ ...form, extraSecretNote: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                className={`${INPUT_CLASS} text-xs`}
                placeholder="仅存在本地加密保险箱内，不写入 store.json"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
              <div>
                {secret && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void handleDelete()}
                    disabled={saving || deleting}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deleting ? '删除中...' : '删除凭证'}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={saving}
                  onClick={() => {
                    if (secret) {
                      setForm(secretToForm(secret));
                      setEditMode(false);
                      setError('');
                    } else {
                      handleClose();
                    }
                  }}
                >
                  取消
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={saving}>
                  <Lock className="h-3.5 w-3.5" />
                  {saving ? '加密保存中...' : '加密保存凭证'}
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
