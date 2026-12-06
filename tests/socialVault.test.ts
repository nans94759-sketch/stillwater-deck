import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  SocialVaultError,
  createSocialVault,
  generateTotpCode,
} from '../server/socialVault';
import { parseDelimitedCredentialLine } from '../shared/socialVaultParser';

async function expectVaultError(
  promise: Promise<unknown>,
  expectedStatus: number
): Promise<SocialVaultError> {
  try {
    await promise;
    throw new Error(`Expected SocialVaultError(${expectedStatus}), but promise resolved`);
  } catch (err) {
    expect(err).toBeInstanceOf(SocialVaultError);
    const vaultErr = err as SocialVaultError;
    expect(vaultErr.statusCode).toBe(expectedStatus);
    return vaultErr;
  }
}

describe('generateTotpCode (RFC 6238 SHA-1)', () => {
  // RFC 6238 Appendix B test seed: ASCII "12345678901234567890" -> Base32
  const RFC_SECRET_B32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  it('matches official RFC 6238 SHA-1 test vectors (6-digit truncation)', () => {
    expect(generateTotpCode(RFC_SECRET_B32, 59_000)).toEqual({
      code: '287082',
      remainingSec: 1,
      periodSec: 30,
    });
    expect(generateTotpCode(RFC_SECRET_B32, 1_111_111_109_000)).toEqual({
      code: '081804',
      remainingSec: 1,
      periodSec: 30,
    });
    expect(generateTotpCode(RFC_SECRET_B32, 1_234_567_890_000)).toEqual({
      code: '005924',
      remainingSec: 30,
      periodSec: 30,
    });
    expect(generateTotpCode(RFC_SECRET_B32, 2_000_000_000_000)).toEqual({
      code: '279037',
      remainingSec: 10,
      periodSec: 30,
    });
  });

  it('rolls over cleanly on 30-second boundaries and tolerates formatting', () => {
    const beforeBoundary = generateTotpCode('JBSWY3DPEHPK3PXP', 29_999);
    const atBoundary = generateTotpCode('JBSWY3DPEHPK3PXP', 30_000);
    expect(beforeBoundary).not.toBeNull();
    expect(atBoundary).not.toBeNull();
    expect(beforeBoundary?.code).toMatch(/^\d{6}$/);
    expect(atBoundary?.code).toMatch(/^\d{6}$/);
    expect(beforeBoundary?.remainingSec).toBe(1);
    expect(atBoundary?.remainingSec).toBe(30);
    expect(beforeBoundary?.code).not.toBe(atBoundary?.code);

    const formatted = generateTotpCode('jbsw-y3dp ehpk 3pxp====', 30_000);
    expect(formatted).toEqual(atBoundary);
  });

  it('returns null for empty or invalid Base32 inputs', () => {
    expect(generateTotpCode('')).toBeNull();
    expect(generateTotpCode('   ')).toBeNull();
    expect(generateTotpCode('INVALID0189SECRET')).toBeNull();
    expect(generateTotpCode('not@base32!')).toBeNull();
    expect(generateTotpCode('JBSWY3DPEHPK3PXP', -1000)).toBeNull();
  });
});

describe('parseDelimitedCredentialLine', () => {
  it('parses standard 5-part ---- delimited line with email, Base32 TOTP, and country code', () => {
    const parsed = parseDelimitedCredentialLine(
      'user----pass----a@b.com----JBSWY3DPEHPK3PXP----US'
    );
    expect(parsed).toEqual({
      loginId: 'user',
      password: 'pass',
      recoveryEmail: 'a@b.com',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      extraSecretNote: '地区: US',
    });
  });

  it('handles 2/3/4-part delimited variants and phone detection', () => {
    expect(parseDelimitedCredentialLine('alice----MyPass#1')).toEqual({
      loginId: 'alice',
      password: 'MyPass#1',
    });

    expect(parseDelimitedCredentialLine('bob----Secr3t!----JBSWY3DPEHPK3PXP')).toEqual({
      loginId: 'bob',
      password: 'Secr3t!',
      totpSecret: 'JBSWY3DPEHPK3PXP',
    });

    expect(
      parseDelimitedCredentialLine('carol----Pass99----carol@mail.com----+1 415-555-0199----SG')
    ).toEqual({
      loginId: 'carol',
      password: 'Pass99',
      recoveryEmail: 'carol@mail.com',
      recoveryPhone: '+1 415-555-0199',
      extraSecretNote: '地区: SG',
    });
  });

  it('parses Chinese and English key-value lines and otpauth URIs', () => {
    const parsed = parseDelimitedCredentialLine(
      [
        '账号: wanli_global',
        '密码: VeryStrong!Pass2026',
        '邮箱: ops@wanli.example',
        '手机: +86 13800138000',
        '2FA: otpauth://totp/X:wanli?secret=JBSWY3DPEHPK3PXP&issuer=X',
        '备用码: 1122-3344, 5566-7788',
        '地区: JP',
      ].join('\n')
    );

    expect(parsed).toEqual({
      loginId: 'wanli_global',
      password: 'VeryStrong!Pass2026',
      recoveryEmail: 'ops@wanli.example',
      recoveryPhone: '+86 13800138000',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      backupCodes: '1122-3344, 5566-7788',
      extraSecretNote: '地区: JP',
    });

    expect(parseDelimitedCredentialLine('   ')).toEqual({});
  });
});

describe('createSocialVault encrypted local storage & hardening', () => {
  it('encrypts secrets at rest (mode 0600, zero plaintext), supports CRUD + TOTP, locking, and reload', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-social-vault-'));
    const vaultFile = path.join(tmpDir, 'social-vault.enc.json');

    try {
      const vault = createSocialVault(vaultFile);

      // Uninitialized checks
      const initialStatus = await vault.getStatus();
      expect(initialStatus).toEqual({
        initialized: false,
        unlocked: false,
        expiresAt: null,
        lockedUntil: null,
        failedAttempts: 0,
        savedAccountIds: [],
        updatedAt: '',
      });
      await expectVaultError(vault.unlock('master-pass-123'), 400);
      await expectVaultError(vault.getSecret('acc-1'), 403);
      await expectVaultError(vault.putSecret('acc-1', { password: 'abc' }), 403);

      // Weak passphrase rejected
      await expectVaultError(vault.init('12345'), 400);
      await expectVaultError(vault.init('      '), 400);

      // Initialize vault
      const afterInit = await vault.init('MasterVaultPass#2026', 10);
      expect(afterInit.initialized).toBe(true);
      expect(afterInit.unlocked).toBe(true);
      expect(afterInit.expiresAt).toBeTruthy();
      expect(afterInit.savedAccountIds).toEqual([]);

      // Re-init blocked with 409
      await expectVaultError(vault.init('AnotherMasterPass#2026'), 409);

      // File mode strictly 0600
      const stat = await fs.stat(vaultFile);
      expect(stat.mode & 0o777).toBe(0o600);

      // Save sensitive credentials
      const sensitivePassword = 'UltraSecretPassword!987654';
      const sensitiveTotp = 'JBSWY3DPEHPK3PXP';
      const sensitivePhone = '+8613912345678';
      const sensitiveBackup = 'BACKUP-CODE-ALPHA-9999';
      const sensitiveNote = 'MailPwd=TopSecretMailKey';

      const putRes = await vault.putSecret('soc-xhs-1', {
        loginId: 'wanli_official_login',
        password: sensitivePassword,
        totpSecret: sensitiveTotp,
        recoveryEmail: 'sec@wanli.test',
        recoveryPhone: sensitivePhone,
        backupCodes: sensitiveBackup,
        extraSecretNote: sensitiveNote,
      });

      expect(putRes.accountId).toBe('soc-xhs-1');
      expect(putRes.secret?.password).toBe(sensitivePassword);
      expect(putRes.totp?.code).toMatch(/^\d{6}$/);
      expect(putRes.totp?.periodSec).toBe(30);

      // Assert ZERO plaintext secrets exist on disk in encrypted envelope
      const rawDisk = await fs.readFile(vaultFile, 'utf-8');
      expect(rawDisk).not.toContain(sensitivePassword);
      expect(rawDisk).not.toContain(sensitiveTotp);
      expect(rawDisk).not.toContain(sensitivePhone);
      expect(rawDisk).not.toContain(sensitiveBackup);
      expect(rawDisk).not.toContain(sensitiveNote);
      expect(rawDisk).not.toContain('wanli_official_login');
      expect(rawDisk).not.toContain('MasterVaultPass#2026');

      const envelope1 = JSON.parse(rawDisk) as {
        version: number;
        kdf: string;
        cipher: string;
        iv: string;
        entryIds: string[];
      };
      expect(envelope1.version).toBe(1);
      expect(envelope1.kdf).toBe('scrypt');
      expect(envelope1.cipher).toBe('aes-256-gcm');
      expect(envelope1.entryIds).toEqual(['soc-xhs-1']);

      // Fresh IV generated on every write
      await vault.putSecret('soc-xhs-1', { extraSecretNote: 'UpdatedSecretNote' });
      const envelope2 = JSON.parse(await fs.readFile(vaultFile, 'utf-8')) as { iv: string };
      expect(envelope2.iv).not.toBe(envelope1.iv);

      // Read back round-trip
      const fetched = await vault.getSecret('soc-xhs-1');
      expect(fetched.secret?.password).toBe(sensitivePassword);
      expect(fetched.secret?.extraSecretNote).toBe('UpdatedSecretNote');
      expect(fetched.totp?.code).toMatch(/^\d{6}$/);

      // Lock blocks all secret access with 403
      const lockedStatus = await vault.lock();
      expect(lockedStatus.unlocked).toBe(false);
      expect(lockedStatus.expiresAt).toBeNull();
      expect(lockedStatus.savedAccountIds).toEqual(['soc-xhs-1']);

      await expectVaultError(vault.getSecret('soc-xhs-1'), 403);
      await expectVaultError(vault.putSecret('soc-xhs-1', { password: 'new' }), 403);
      await expectVaultError(vault.deleteSecret('soc-xhs-1'), 403);

      // Fresh instance reloads from disk and unlocks with master passphrase
      const reloadedVault = createSocialVault(vaultFile);
      await reloadedVault.unlock('MasterVaultPass#2026', 15);
      const reloadedSecret = await reloadedVault.getSecret('soc-xhs-1');
      expect(reloadedSecret.secret?.password).toBe(sensitivePassword);
      expect(reloadedSecret.secret?.totpSecret).toBe(sensitiveTotp);

      // Delete secret
      const delRes = await reloadedVault.deleteSecret('soc-xhs-1');
      expect(delRes).toEqual({ ok: true, savedAccountIds: [] });
      const afterDel = await reloadedVault.getSecret('soc-xhs-1');
      expect(afterDel).toEqual({ accountId: 'soc-xhs-1', secret: null, totp: null });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces brute-force lockout after 5 wrong passphrases and supports passphrase rotation', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-social-vault-auth-'));
    const vaultFile = path.join(tmpDir, 'social-vault.enc.json');

    try {
      const vault = createSocialVault(vaultFile);
      await vault.init('OldMasterPass!111', 10);
      await vault.putSecret('acc-x', {
        loginId: 'x_creator',
        password: 'XAccountPassword#42',
        totpSecret: 'JBSWY3DPEHPK3PXP',
      });

      // Change passphrase
      const rotated = await vault.changePassphrase('OldMasterPass!111', 'NewMasterPass!222');
      expect(rotated.unlocked).toBe(true);
      expect(rotated.savedAccountIds).toEqual(['acc-x']);

      // Lock and confirm old passphrase fails 401 while new passphrase unlocks with data intact
      await vault.lock();
      await expectVaultError(vault.unlock('OldMasterPass!111'), 401);

      const unlocked = await vault.unlock('NewMasterPass!222');
      expect(unlocked.unlocked).toBe(true);
      expect(unlocked.failedAttempts).toBe(0);

      const secret = await vault.getSecret('acc-x');
      expect(secret.secret?.password).toBe('XAccountPassword#42');
      expect(secret.totp?.code).toMatch(/^\d{6}$/);

      // Lock and trigger brute-force lockout with 5 consecutive wrong attempts
      await vault.lock();
      for (let i = 1; i <= 4; i += 1) {
        await expectVaultError(vault.unlock(`WrongPassAttempt${i}`), 401);
      }
      // 5th consecutive wrong attempt triggers 429 lockout
      const lockoutErr = await expectVaultError(vault.unlock('WrongPassAttempt5'), 429);
      expect(lockoutErr.message).toContain('连续输错主密码次数过多');

      // Even the correct passphrase is rejected with 429 during lockout
      await expectVaultError(vault.unlock('NewMasterPass!222'), 429);

      const statusDuringLockout = await vault.getStatus();
      expect(statusDuringLockout.unlocked).toBe(false);
      expect(statusDuringLockout.failedAttempts).toBe(5);
      expect(statusDuringLockout.lockedUntil).toBeTruthy();

      // Tampering check on a fresh vault instance: flipping ciphertext rejects decryption
      const rawJson = JSON.parse(await fs.readFile(vaultFile, 'utf-8')) as {
        ciphertext: string;
        [k: string]: unknown;
      };
      const ctBuf = Buffer.from(rawJson.ciphertext, 'base64');
      ctBuf[0] ^= 0xff;
      rawJson.ciphertext = ctBuf.toString('base64');
      await fs.writeFile(vaultFile, JSON.stringify(rawJson), { mode: 0o600 });

      const freshTampered = createSocialVault(vaultFile);
      await expectVaultError(freshTampered.unlock('NewMasterPass!222'), 401);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
