import type { SocialVaultSecret } from './types.js';

const COUNTRY_CODES = new Set(['US', 'UK', 'JP', 'VN', 'HK', 'SG']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BASE32_TOTP_REGEX = /^[A-Z2-7]{16,32}$/i;
const COMPACT_BASE32_TOTP_REGEX = /^[A-Z2-7]{16,64}=*$/i;
const PHONE_REGEX = /^\+?\d[\d\s\-()]{6,18}\d$/;

function extractOtpAuthSecret(raw: string): string | null {
  if (!raw.toLowerCase().startsWith('otpauth://')) return null;
  try {
    const url = new URL(raw);
    const secret = url.searchParams.get('secret')?.trim();
    if (!secret) return null;
    const compact = secret.replace(/[\s-]+/g, '').toUpperCase().replace(/=+$/, '');
    return /^[A-Z2-7]{16,64}$/.test(compact) ? compact : null;
  } catch {
    return null;
  }
}

function detectTotpSecret(token: string): string | null {
  const fromUri = extractOtpAuthSecret(token);
  if (fromUri) return fromUri;

  const trimmed = token.trim();
  if (BASE32_TOTP_REGEX.test(trimmed) && /[A-Z]/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  const compact = trimmed.replace(/[\s-]+/g, '');
  if (
    compact.length >= 16 &&
    compact.length <= 64 &&
    COMPACT_BASE32_TOTP_REGEX.test(compact) &&
    /[A-Z]/i.test(compact)
  ) {
    return compact.replace(/=+$/, '').toUpperCase();
  }

  return null;
}

function isEmailToken(token: string): boolean {
  return token.includes('@') && EMAIL_REGEX.test(token.trim());
}

function isPhoneToken(token: string): boolean {
  const trimmed = token.trim();
  if (!PHONE_REGEX.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 16;
}

function appendExtra(notes: string[], value: string): void {
  const trimmed = value.trim();
  if (!trimmed) return;
  if (!notes.includes(trimmed)) {
    notes.push(trimmed);
  }
}

function assignKeyValue(
  rawKey: string,
  rawValue: string,
  result: Partial<SocialVaultSecret>,
  extraNotes: string[]
): boolean {
  const key = rawKey
    .trim()
    .toLowerCase()
    .replace(/[\s_\-()（）[\]【】]/g, '');
  const value = rawValue.trim();
  if (!key || !value) return false;

  if (
    [
      '账号',
      '用户名',
      '登录账号',
      '登录名',
      '用户',
      'account',
      'username',
      'user',
      'login',
      'loginid',
      'id',
      'handle',
    ].includes(key)
  ) {
    if (!result.loginId) result.loginId = value;
    return true;
  }

  if (['密码', '登录密码', 'pass', 'password', 'pwd', 'passwd'].includes(key)) {
    if (!result.password) result.password = value;
    return true;
  }

  if (
    [
      '2fa',
      'totp',
      'otp',
      'fa',
      'totpsecret',
      '2fa密钥',
      '2fa秘钥',
      '验证密钥',
      '验证秘钥',
      '谷歌验证',
      '验证器',
      '二步验证',
      '两步验证',
      '双重验证',
      'authenticator',
      'secret',
      '密钥',
      '秘钥',
    ].includes(key)
  ) {
    const parsedTotp = detectTotpSecret(value);
    if (!result.totpSecret) result.totpSecret = parsedTotp ?? value;
    return true;
  }

  if (
    [
      '邮箱',
      '辅助邮箱',
      '绑定邮箱',
      '恢复邮箱',
      '安全邮箱',
      'email',
      'mail',
      'recoveryemail',
    ].includes(key)
  ) {
    if (!result.recoveryEmail) result.recoveryEmail = value;
    return true;
  }

  if (
    [
      '手机',
      '手机号',
      '电话',
      '绑定手机',
      '辅助手机',
      '恢复手机',
      'phone',
      'tel',
      'mobile',
      'recoveryphone',
    ].includes(key)
  ) {
    if (!result.recoveryPhone) result.recoveryPhone = value;
    return true;
  }

  if (
    [
      '备用码',
      '恢复码',
      '备份码',
      '安全码',
      'backup',
      'backupcodes',
      'recoverycodes',
      'codes',
    ].includes(key)
  ) {
    result.backupCodes = result.backupCodes ? `${result.backupCodes}\n${value}` : value;
    return true;
  }

  if (
    [
      '备注',
      '说明',
      '地区',
      '国家',
      '密保',
      '安全问题',
      '邮箱密码',
      'note',
      'notes',
      'region',
      'country',
      'extra',
      'extrasecretnote',
    ].includes(key)
  ) {
    const normalizedUpper = value.toUpperCase();
    if (['地区', '国家', 'region', 'country'].includes(key) && COUNTRY_CODES.has(normalizedUpper)) {
      appendExtra(extraNotes, `地区: ${normalizedUpper}`);
    } else if (key === '邮箱密码') {
      appendExtra(extraNotes, `邮箱密码: ${value}`);
    } else {
      appendExtra(extraNotes, value);
    }
    return true;
  }

  return false;
}

function parseDelimitedLine(
  line: string,
  result: Partial<SocialVaultSecret>,
  extraNotes: string[]
): void {
  const parts = line
    .split('----')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length < 2) return;

  if (!result.loginId) result.loginId = parts[0];
  if (!result.password) result.password = parts[1];

  for (let i = 2; i < parts.length; i += 1) {
    const part = parts[i];
    const upper = part.toUpperCase();

    if (COUNTRY_CODES.has(upper)) {
      appendExtra(extraNotes, `地区: ${upper}`);
      continue;
    }

    if (isEmailToken(part)) {
      if (!result.recoveryEmail) {
        result.recoveryEmail = part;
      } else {
        appendExtra(extraNotes, part);
      }
      continue;
    }

    const totp = detectTotpSecret(part);
    if (totp) {
      if (!result.totpSecret) {
        result.totpSecret = totp;
      } else {
        appendExtra(extraNotes, part);
      }
      continue;
    }

    if (isPhoneToken(part)) {
      if (!result.recoveryPhone) {
        result.recoveryPhone = part;
      } else {
        appendExtra(extraNotes, part);
      }
      continue;
    }

    appendExtra(extraNotes, part);
  }
}

/**
 * Pure parser for common social credential formats:
 * - `----` delimited lines: `username----password----email----BASE32TOTP----US`
 * - Key-value lines: `账号: ...`, `密码: ...`, `邮箱: ...`, `2FA: ...`
 * Never logs or persists input.
 */
export function parseDelimitedCredentialLine(raw: string): Partial<SocialVaultSecret> {
  if (typeof raw !== 'string') return {};
  const trimmed = raw.trim();
  if (!trimmed) return {};

  const result: Partial<SocialVaultSecret> = {};
  const extraNotes: string[] = [];

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    if (line.includes('----')) {
      parseDelimitedLine(line, result, extraNotes);
      continue;
    }

    const kvMatch = line.match(/^([^:：=]{1,24})\s*[:：=]\s*(.+)$/);
    if (kvMatch && assignKeyValue(kvMatch[1], kvMatch[2], result, extraNotes)) {
      continue;
    }

    const otpUriSecret = extractOtpAuthSecret(line);
    if (otpUriSecret && !result.totpSecret) {
      result.totpSecret = otpUriSecret;
      continue;
    }

    const standaloneTotp = detectTotpSecret(line);
    if (standaloneTotp && !result.totpSecret) {
      result.totpSecret = standaloneTotp;
      continue;
    }

    if (isEmailToken(line) && !result.recoveryEmail) {
      result.recoveryEmail = line;
      continue;
    }

    if (isPhoneToken(line) && !result.recoveryPhone) {
      result.recoveryPhone = line;
      continue;
    }

    if (COUNTRY_CODES.has(line.toUpperCase())) {
      appendExtra(extraNotes, `地区: ${line.toUpperCase()}`);
    }
  }

  if (extraNotes.length > 0) {
    result.extraSecretNote = extraNotes.join(' | ');
  }

  return result;
}
