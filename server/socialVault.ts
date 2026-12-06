import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  SocialVaultSecret,
  SocialVaultSecretResponse,
  SocialVaultStatus,
  SocialVaultTotpCode,
} from '../shared/types.js';
import { resolveProjectRoot } from './store.js';

const DEFAULT_SOCIAL_VAULT_PATH = path.join(resolveProjectRoot(), 'data', 'social-vault.enc.json');

const VAULT_VERSION = 1 as const;
const VAULT_KDF = 'scrypt' as const;
const VAULT_CIPHER = 'aes-256-gcm' as const;
const VAULT_AAD = Buffer.from('stillwater-social-vault:v1', 'utf8');

const SCRYPT_KEY_LEN = 32;
const SCRYPT_OPTIONS: crypto.ScryptOptions = { N: 16384, r: 8, p: 1 };
const SALT_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

const MIN_PASSPHRASE_LEN = 6;
const MAX_PASSPHRASE_LEN = 128;
const DEFAULT_TTL_MINUTES = 10;
const MIN_TTL_MINUTES = 1;
const MAX_TTL_MINUTES = 60;

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;
const MAX_SECRET_FIELD_LEN = 4096;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SEC = 30;
const TOTP_DIGITS = 6;

export type SocialVaultErrorStatus = 400 | 401 | 403 | 409 | 429;

export class SocialVaultError extends Error {
  readonly statusCode: SocialVaultErrorStatus;

  constructor(statusCode: SocialVaultErrorStatus, message: string) {
    super(message);
    this.name = 'SocialVaultError';
    this.statusCode = statusCode;
  }
}

interface EncryptedVaultEnvelope {
  version: typeof VAULT_VERSION;
  kdf: typeof VAULT_KDF;
  cipher: typeof VAULT_CIPHER;
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  entryIds: string[];
  updatedAt: string;
}

interface DecryptedVaultPayload {
  entries: Record<string, SocialVaultSecret>;
}

function decodeBase32(raw: string): Buffer | null {
  const cleaned = raw.replace(/[\s-]+/g, '').toUpperCase().replace(/=+$/, '');
  if (!cleaned || !/^[A-Z2-7]+$/.test(cleaned)) {
    return null;
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (bytes.length === 0) return null;
  return Buffer.from(bytes);
}

/**
 * Generates an RFC 6238 6-digit SHA-1 TOTP code for a Base32-encoded secret.
 * Returns null if the secret is empty or not valid RFC 4648 Base32.
 */
export function generateTotpCode(
  rawBase32Secret: string,
  nowMs = Date.now()
): SocialVaultTotpCode | null {
  if (typeof rawBase32Secret !== 'string' || !Number.isFinite(nowMs) || nowMs < 0) {
    return null;
  }

  const keyBuf = decodeBase32(rawBase32Secret);
  if (!keyBuf) {
    return null;
  }

  try {
    const epochSec = Math.floor(nowMs / 1000);
    const counter = BigInt(Math.floor(epochSec / TOTP_PERIOD_SEC));
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(counter, 0);

    const hmac = crypto.createHmac('sha1', keyBuf).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);

    const modulo = 10 ** TOTP_DIGITS;
    const code = String(binary % modulo).padStart(TOTP_DIGITS, '0');
    const remainingSec = TOTP_PERIOD_SEC - (epochSec % TOTP_PERIOD_SEC);

    return {
      code,
      remainingSec,
      periodSec: TOTP_PERIOD_SEC,
    };
  } finally {
    keyBuf.fill(0);
  }
}

function assertValidPassphrase(raw: unknown, label = '主密码'): string {
  if (typeof raw !== 'string' || raw.length < MIN_PASSPHRASE_LEN) {
    throw new SocialVaultError(400, `${label}长度至少需要 ${MIN_PASSPHRASE_LEN} 个字符`);
  }
  if (raw.length > MAX_PASSPHRASE_LEN) {
    throw new SocialVaultError(400, `${label}长度不能超过 ${MAX_PASSPHRASE_LEN} 个字符`);
  }
  if (raw.trim().length === 0) {
    throw new SocialVaultError(400, `${label}不能全为空格`);
  }
  return raw;
}

function normalizeTtlMinutes(raw?: unknown): number {
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_TTL_MINUTES;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return DEFAULT_TTL_MINUTES;
  }
  return Math.min(MAX_TTL_MINUTES, Math.max(MIN_TTL_MINUTES, Math.round(num)));
}

function normalizeAccountId(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new SocialVaultError(400, '账号 ID 无效');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || /[\r\n\0]/.test(trimmed)) {
    throw new SocialVaultError(400, '账号 ID 无效');
  }
  return trimmed;
}

function normalizeSecretField(raw: unknown, fallback: string, stripOuterSpace = true): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string') return '';
  const cleaned = stripOuterSpace ? raw.trim() : raw.replace(/^[\r\n]+|[\r\n]+$/g, '');
  return cleaned.slice(0, MAX_SECRET_FIELD_LEN);
}

function normalizeSecretEntry(
  input: Partial<SocialVaultSecret>,
  existing: SocialVaultSecret | undefined,
  updatedAt: string
): SocialVaultSecret {
  return {
    loginId: normalizeSecretField(input.loginId, existing?.loginId ?? '', true),
    password: normalizeSecretField(input.password, existing?.password ?? '', false),
    totpSecret: normalizeSecretField(input.totpSecret, existing?.totpSecret ?? '', true),
    recoveryEmail: normalizeSecretField(input.recoveryEmail, existing?.recoveryEmail ?? '', true),
    recoveryPhone: normalizeSecretField(input.recoveryPhone, existing?.recoveryPhone ?? '', true),
    backupCodes: normalizeSecretField(input.backupCodes, existing?.backupCodes ?? '', true),
    extraSecretNote: normalizeSecretField(
      input.extraSecretNote,
      existing?.extraSecretNote ?? '',
      true
    ),
    updatedAt,
  };
}

function deriveKey(passphrase: string, saltBuf: Buffer): Buffer {
  return crypto.scryptSync(passphrase, saltBuf, SCRYPT_KEY_LEN, SCRYPT_OPTIONS);
}

function encryptPayload(
  payload: DecryptedVaultPayload,
  key: Buffer,
  saltBuf: Buffer,
  updatedAt: string
): EncryptedVaultEnvelope {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(VAULT_CIPHER, key, iv);
  cipher.setAAD(VAULT_AAD);

  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  try {
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      version: VAULT_VERSION,
      kdf: VAULT_KDF,
      cipher: VAULT_CIPHER,
      salt: saltBuf.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
      entryIds: Object.keys(payload.entries).sort(),
      updatedAt,
    };
  } finally {
    plaintext.fill(0);
  }
}

function isValidEnvelope(value: unknown): value is EncryptedVaultEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<EncryptedVaultEnvelope>;
  return (
    obj.version === VAULT_VERSION &&
    obj.kdf === VAULT_KDF &&
    obj.cipher === VAULT_CIPHER &&
    typeof obj.salt === 'string' &&
    typeof obj.iv === 'string' &&
    typeof obj.authTag === 'string' &&
    typeof obj.ciphertext === 'string' &&
    Array.isArray(obj.entryIds) &&
    typeof obj.updatedAt === 'string'
  );
}

function decryptPayload(envelope: EncryptedVaultEnvelope, key: Buffer): DecryptedVaultPayload {
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error('INVALID_ENVELOPE_PARAMS');
  }

  const decipher = crypto.createDecipheriv(VAULT_CIPHER, key, iv);
  decipher.setAAD(VAULT_AAD);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  try {
    const parsed = JSON.parse(decrypted.toString('utf8')) as Partial<DecryptedVaultPayload>;
    if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object') {
      throw new Error('INVALID_PAYLOAD_SHAPE');
    }
    return { entries: parsed.entries };
  } finally {
    decrypted.fill(0);
  }
}

export interface SocialVaultService {
  readonly filePath: string;
  getStatus: () => Promise<SocialVaultStatus>;
  init: (passphrase: string, ttlMinutes?: number) => Promise<SocialVaultStatus>;
  unlock: (passphrase: string, ttlMinutes?: number) => Promise<SocialVaultStatus>;
  lock: () => Promise<SocialVaultStatus>;
  changePassphrase: (
    currentPassphrase: string,
    newPassphrase: string
  ) => Promise<SocialVaultStatus>;
  getSecret: (accountId: string) => Promise<SocialVaultSecretResponse>;
  putSecret: (
    accountId: string,
    input: Partial<SocialVaultSecret>
  ) => Promise<SocialVaultSecretResponse>;
  deleteSecret: (accountId: string) => Promise<{ ok: boolean; savedAccountIds: string[] }>;
}

export function createSocialVault(filePath = DEFAULT_SOCIAL_VAULT_PATH): SocialVaultService {
  let activeKey: Buffer | null = null;
  let activeTtlMs = DEFAULT_TTL_MINUTES * 60_000;
  let expiresAtMs = 0;
  let autoLockTimer: ReturnType<typeof setTimeout> | null = null;

  let failedAttempts = 0;
  let lockedUntilMs = 0;

  let writeQueue: Promise<void> = Promise.resolve();

  function clearAutoLockTimer(): void {
    if (autoLockTimer !== null) {
      clearTimeout(autoLockTimer);
      autoLockTimer = null;
    }
  }

  function clearActiveKey(): void {
    clearAutoLockTimer();
    if (activeKey) {
      activeKey.fill(0);
      activeKey = null;
    }
    expiresAtMs = 0;
  }

  function armSession(key: Buffer, ttlMs: number): void {
    if (activeKey && activeKey !== key) {
      activeKey.fill(0);
    }
    clearAutoLockTimer();
    activeKey = key;
    activeTtlMs = ttlMs;
    expiresAtMs = Date.now() + ttlMs;
    autoLockTimer = setTimeout(() => {
      clearActiveKey();
    }, ttlMs);
    autoLockTimer.unref?.();
  }

  function refreshSessionTtl(): void {
    if (!activeKey) return;
    armSession(activeKey, activeTtlMs);
  }

  function pruneExpiredState(nowMs = Date.now()): void {
    if (activeKey && nowMs >= expiresAtMs) {
      clearActiveKey();
    }
    if (lockedUntilMs > 0 && nowMs >= lockedUntilMs) {
      lockedUntilMs = 0;
      failedAttempts = 0;
    }
  }

  function assertNotRateLimited(): void {
    const now = Date.now();
    pruneExpiredState(now);
    if (lockedUntilMs > now) {
      const remainingSec = Math.max(1, Math.ceil((lockedUntilMs - now) / 1000));
      throw new SocialVaultError(429, `连续输错主密码次数过多，请 ${remainingSec} 秒后再试`);
    }
  }

  function recordAuthFailure(): never {
    failedAttempts += 1;
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      lockedUntilMs = Date.now() + LOCKOUT_MS;
      const remainingSec = Math.ceil(LOCKOUT_MS / 1000);
      throw new SocialVaultError(429, `连续输错主密码次数过多，请 ${remainingSec} 秒后再试`);
    }
    const left = MAX_FAILED_ATTEMPTS - failedAttempts;
    throw new SocialVaultError(401, `主密码不正确（还可尝试 ${left} 次）`);
  }

  async function readEnvelope(): Promise<EncryptedVaultEnvelope | null> {
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (!isValidEnvelope(parsed)) {
        throw new Error('加密保险箱文件格式损坏，无法解析');
      }
      return parsed;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        return null;
      }
      if (err instanceof SocialVaultError) {
        throw err;
      }
      throw new Error('加密保险箱文件格式损坏或无法读取');
    }
  }

  async function atomicWriteEnvelope(envelope: EncryptedVaultEnvelope): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const suffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
    const tempPath = `${filePath}.${suffix}.tmp`;
    const serialized = JSON.stringify(envelope, null, 2);
    try {
      await fs.writeFile(tempPath, serialized, { encoding: 'utf-8', mode: 0o600 });
      await fs.chmod(tempPath, 0o600);
      await fs.rename(tempPath, filePath);
      await fs.chmod(filePath, 0o600);
    } catch (err) {
      await fs.unlink(tempPath).catch(() => undefined);
      throw err;
    }
  }

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = writeQueue.then(work);
    writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  function buildStatus(envelope: EncryptedVaultEnvelope | null): SocialVaultStatus {
    const now = Date.now();
    pruneExpiredState(now);
    const initialized = envelope !== null;
    const unlocked = initialized && activeKey !== null && now < expiresAtMs;
    return {
      initialized,
      unlocked,
      expiresAt: unlocked ? new Date(expiresAtMs).toISOString() : null,
      lockedUntil: lockedUntilMs > now ? new Date(lockedUntilMs).toISOString() : null,
      failedAttempts,
      savedAccountIds: envelope ? [...envelope.entryIds] : [],
      updatedAt: envelope?.updatedAt ?? '',
    };
  }

  function requireUnlockedKey(): Buffer {
    pruneExpiredState();
    if (!activeKey) {
      throw new SocialVaultError(403, '加密凭证保险箱已锁定，请先输入主密码解锁');
    }
    return activeKey;
  }

  return {
    filePath,

    async getStatus(): Promise<SocialVaultStatus> {
      const envelope = await readEnvelope();
      return buildStatus(envelope);
    },

    async init(passphrase: string, ttlMinutes?: number): Promise<SocialVaultStatus> {
      const validPass = assertValidPassphrase(passphrase, '主密码');
      const ttlMs = normalizeTtlMinutes(ttlMinutes) * 60_000;

      return enqueue(async () => {
        const existing = await readEnvelope();
        if (existing) {
          throw new SocialVaultError(409, '加密凭证保险箱已初始化，请直接输入主密码解锁');
        }

        const saltBuf = crypto.randomBytes(SALT_BYTES);
        const key = deriveKey(validPass, saltBuf);
        const nowIso = new Date().toISOString();
        const envelope = encryptPayload({ entries: {} }, key, saltBuf, nowIso);

        try {
          await atomicWriteEnvelope(envelope);
        } catch (err) {
          key.fill(0);
          throw err;
        }

        failedAttempts = 0;
        lockedUntilMs = 0;
        armSession(key, ttlMs);
        return buildStatus(envelope);
      });
    },

    async unlock(passphrase: string, ttlMinutes?: number): Promise<SocialVaultStatus> {
      assertNotRateLimited();
      const validPass = assertValidPassphrase(passphrase, '主密码');
      const ttlMs = normalizeTtlMinutes(ttlMinutes) * 60_000;

      return enqueue(async () => {
        assertNotRateLimited();
        const envelope = await readEnvelope();
        if (!envelope) {
          throw new SocialVaultError(400, '加密凭证保险箱尚未初始化，请先设置主密码');
        }

        const saltBuf = Buffer.from(envelope.salt, 'base64');
        if (saltBuf.length !== SALT_BYTES) {
          throw new Error('加密保险箱盐值损坏，无法解锁');
        }

        const candidateKey = deriveKey(validPass, saltBuf);
        try {
          decryptPayload(envelope, candidateKey);
        } catch {
          candidateKey.fill(0);
          recordAuthFailure();
        }

        failedAttempts = 0;
        lockedUntilMs = 0;
        armSession(candidateKey, ttlMs);
        return buildStatus(envelope);
      });
    },

    async lock(): Promise<SocialVaultStatus> {
      return enqueue(async () => {
        clearActiveKey();
        const envelope = await readEnvelope();
        return buildStatus(envelope);
      });
    },

    async changePassphrase(
      currentPassphrase: string,
      newPassphrase: string
    ): Promise<SocialVaultStatus> {
      assertNotRateLimited();
      const validCurrent = assertValidPassphrase(currentPassphrase, '当前主密码');
      const validNew = assertValidPassphrase(newPassphrase, '新主密码');

      return enqueue(async () => {
        assertNotRateLimited();
        const envelope = await readEnvelope();
        if (!envelope) {
          throw new SocialVaultError(400, '加密凭证保险箱尚未初始化，请先设置主密码');
        }

        const currentSalt = Buffer.from(envelope.salt, 'base64');
        if (currentSalt.length !== SALT_BYTES) {
          throw new Error('加密保险箱盐值损坏，无法修改主密码');
        }

        const verifyKey = deriveKey(validCurrent, currentSalt);
        let payload: DecryptedVaultPayload;
        try {
          payload = decryptPayload(envelope, verifyKey);
        } catch {
          verifyKey.fill(0);
          recordAuthFailure();
        } finally {
          verifyKey.fill(0);
        }

        const newSalt = crypto.randomBytes(SALT_BYTES);
        const newKey = deriveKey(validNew, newSalt);
        const nowIso = new Date().toISOString();
        const nextEnvelope = encryptPayload(payload, newKey, newSalt, nowIso);

        try {
          await atomicWriteEnvelope(nextEnvelope);
        } catch (err) {
          newKey.fill(0);
          throw err;
        }

        failedAttempts = 0;
        lockedUntilMs = 0;
        armSession(newKey, activeTtlMs);
        return buildStatus(nextEnvelope);
      });
    },

    async getSecret(accountId: string): Promise<SocialVaultSecretResponse> {
      const normalizedId = normalizeAccountId(accountId);

      return enqueue(async () => {
        const key = requireUnlockedKey();
        const envelope = await readEnvelope();
        if (!envelope) {
          clearActiveKey();
          throw new SocialVaultError(403, '加密凭证保险箱尚未初始化');
        }

        let payload: DecryptedVaultPayload;
        try {
          payload = decryptPayload(envelope, key);
        } catch {
          clearActiveKey();
          throw new SocialVaultError(401, '保险箱解密校验失败，已自动锁定，请重新解锁');
        }

        refreshSessionTtl();
        const secret = payload.entries[normalizedId] ?? null;
        const totp = secret?.totpSecret ? generateTotpCode(secret.totpSecret) : null;
        return {
          accountId: normalizedId,
          secret,
          totp,
        };
      });
    },

    async putSecret(
      accountId: string,
      input: Partial<SocialVaultSecret>
    ): Promise<SocialVaultSecretResponse> {
      const normalizedId = normalizeAccountId(accountId);
      if (!input || typeof input !== 'object') {
        throw new SocialVaultError(400, '凭证数据格式无效');
      }

      return enqueue(async () => {
        const key = requireUnlockedKey();
        const envelope = await readEnvelope();
        if (!envelope) {
          clearActiveKey();
          throw new SocialVaultError(403, '加密凭证保险箱尚未初始化');
        }

        const saltBuf = Buffer.from(envelope.salt, 'base64');
        if (saltBuf.length !== SALT_BYTES) {
          clearActiveKey();
          throw new Error('加密保险箱盐值损坏');
        }

        let payload: DecryptedVaultPayload;
        try {
          payload = decryptPayload(envelope, key);
        } catch {
          clearActiveKey();
          throw new SocialVaultError(401, '保险箱解密校验失败，已自动锁定，请重新解锁');
        }

        const nowIso = new Date().toISOString();
        const nextSecret = normalizeSecretEntry(input, payload.entries[normalizedId], nowIso);
        payload.entries[normalizedId] = nextSecret;

        const nextEnvelope = encryptPayload(payload, key, saltBuf, nowIso);
        await atomicWriteEnvelope(nextEnvelope);
        refreshSessionTtl();

        const totp = nextSecret.totpSecret ? generateTotpCode(nextSecret.totpSecret) : null;
        return {
          accountId: normalizedId,
          secret: nextSecret,
          totp,
        };
      });
    },

    async deleteSecret(accountId: string): Promise<{ ok: boolean; savedAccountIds: string[] }> {
      const normalizedId = normalizeAccountId(accountId);

      return enqueue(async () => {
        const key = requireUnlockedKey();
        const envelope = await readEnvelope();
        if (!envelope) {
          clearActiveKey();
          throw new SocialVaultError(403, '加密凭证保险箱尚未初始化');
        }

        const saltBuf = Buffer.from(envelope.salt, 'base64');
        if (saltBuf.length !== SALT_BYTES) {
          clearActiveKey();
          throw new Error('加密保险箱盐值损坏');
        }

        let payload: DecryptedVaultPayload;
        try {
          payload = decryptPayload(envelope, key);
        } catch {
          clearActiveKey();
          throw new SocialVaultError(401, '保险箱解密校验失败，已自动锁定，请重新解锁');
        }

        const existed = Object.prototype.hasOwnProperty.call(payload.entries, normalizedId);
        if (existed) {
          delete payload.entries[normalizedId];
          const nowIso = new Date().toISOString();
          const nextEnvelope = encryptPayload(payload, key, saltBuf, nowIso);
          await atomicWriteEnvelope(nextEnvelope);
          refreshSessionTtl();
          return { ok: true, savedAccountIds: nextEnvelope.entryIds };
        }

        refreshSessionTtl();
        return { ok: false, savedAccountIds: [...envelope.entryIds] };
      });
    },
  };
}

export const socialVault = createSocialVault();

export function getSocialVaultStatus(): Promise<SocialVaultStatus> {
  return socialVault.getStatus();
}

export function initSocialVault(
  passphrase: string,
  ttlMinutes?: number
): Promise<SocialVaultStatus> {
  return socialVault.init(passphrase, ttlMinutes);
}

export function unlockSocialVault(
  passphrase: string,
  ttlMinutes?: number
): Promise<SocialVaultStatus> {
  return socialVault.unlock(passphrase, ttlMinutes);
}

export function lockSocialVault(): Promise<SocialVaultStatus> {
  return socialVault.lock();
}

export function changeSocialVaultPassphrase(
  currentPassphrase: string,
  newPassphrase: string
): Promise<SocialVaultStatus> {
  return socialVault.changePassphrase(currentPassphrase, newPassphrase);
}

export function getSocialVaultSecret(accountId: string): Promise<SocialVaultSecretResponse> {
  return socialVault.getSecret(accountId);
}

export function putSocialVaultSecret(
  accountId: string,
  input: Partial<SocialVaultSecret>
): Promise<SocialVaultSecretResponse> {
  return socialVault.putSecret(accountId, input);
}

export function deleteSocialVaultSecret(
  accountId: string
): Promise<{ ok: boolean; savedAccountIds: string[] }> {
  return socialVault.deleteSecret(accountId);
}
