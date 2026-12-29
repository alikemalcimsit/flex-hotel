import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RECOVERY_CODE_ALPHABET,
  changePasswordSchema,
  formatRecoveryCode,
  graceDaysLeft,
  loginLockMinutes,
  parseSecondFactor,
  passwordResetCompleteSchema,
  passwordResetRequestSchema,
  securityPolicySchema,
  twoFactorConfirmSchema,
  twoFactorState,
} from './security.js';

const NOW = new Date('2026-12-23T12:00:00Z');

describe('ikinci adım kodu', () => {
  it('boşluklu / tireli yazım kabul edilir, küçük harf büyür', () => {
    assert.deepEqual(parseSecondFactor('123 456'), { kind: 'totp', code: '123456' });
    assert.deepEqual(parseSecondFactor('abcde-fghjk'), { kind: 'recovery', code: 'ABCDEFGHJK' });
    assert.deepEqual(parseSecondFactor('23456-789AB'), { kind: 'recovery', code: '23456789AB' });
  });

  it('eksik hane, karışan karakter ve boş değer reddedilir', () => {
    for (const value of ['12345', '1234567', 'ABCDE-FGHJ0', 'ABCDE-FGHJI', '', null, undefined]) assert.equal(parseSecondFactor(value), null, String(value));
  });

  it('yedek kod yazılıp okununca aynı koda döner; alfabede karışan karakter yok', () => {
    const code = RECOVERY_CODE_ALPHABET.slice(0, 10);
    assert.equal(parseSecondFactor(formatRecoveryCode(code))?.code, code);
    for (const char of '01OILUV') assert.ok(!RECOVERY_CODE_ALPHABET.includes(char), char);
  });

  it('kurulum onayı yedek kod kabul etmez', () => {
    assert.equal(twoFactorConfirmSchema.safeParse({ code: 'ABCDE-FGHJK' }).success, false);
    assert.equal(twoFactorConfirmSchema.safeParse({ code: '123 456' }).success, true);
  });
});

describe('kurulum süresi', () => {
  const soon = new Date(NOW.getTime() + 60_000);

  it('süre dolmadan panel açık, dolunca yalnız kurulum', () => {
    assert.equal(twoFactorState({ enabled: false, required: true, graceUntil: soon }, NOW).setupRequired, false);
    assert.equal(twoFactorState({ enabled: false, required: true, graceUntil: NOW }, NOW).setupRequired, true);
  });

  it('kurulu ya da zorunlu olmayan kişi hiçbir zaman kısıtlanmaz', () => {
    const past = new Date(0);
    assert.deepEqual(twoFactorState({ enabled: true, required: true, graceUntil: past }, NOW), { enabled: true, required: true, graceUntil: null, setupRequired: false });
    assert.equal(twoFactorState({ enabled: false, required: false, graceUntil: past }, NOW).setupRequired, false);
  });

  it('kalan gün: son saatlerde 1, bitince 0', () => {
    assert.equal(graceDaysLeft(soon, NOW), 1);
    assert.equal(graceDaysLeft(NOW, NOW), 0);
    assert.equal(graceDaysLeft(new Date(NOW.getTime() + 14 * 86_400_000), NOW), 14);
  });
});

describe('hesap kilidi', () => {
  it('ilk dört hatada bekleme yok; sonra 1, 2, 4… en çok 30 dakika', () => {
    assert.deepEqual([1, 4, 5, 6, 7, 8, 9, 10, 500].map(loginLockMinutes), [0, 0, 1, 2, 4, 8, 16, 30, 30]);
  });
});

describe('şemalar', () => {
  it('yeni şifre eskisiyle aynı olamaz, zayıf olamaz', () => {
    const same = changePasswordSchema.safeParse({ currentPassword: 'Liman-Feneri-42', newPassword: 'Liman-Feneri-42' });
    assert.equal(same.success, false);
    assert.equal(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: '12345678' }).success, false);
    assert.equal(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'Liman-Feneri-42' }).success, true);
  });

  it('şifremi unuttum: e-posta yalınlaşır, geçersiz adres ve zayıf şifre reddedilir', () => {
    assert.equal(passwordResetRequestSchema.parse({ email: ' Elif@Otel.com ' }).email, 'elif@otel.com');
    assert.equal(passwordResetRequestSchema.safeParse({ email: 'elif' }).success, false);
    assert.equal(passwordResetCompleteSchema.safeParse({ token: 'x', password: 'password1' }).success, false);
    assert.equal(passwordResetCompleteSchema.safeParse({ token: '', password: 'Liman-Feneri-42' }).success, false);
  });

  it('kural: roller tekilleşir ve sıralanır; sınır dışı süre ve uzunluk reddedilir', () => {
    const base = { twoFactorRoles: ['MANAGER', 'ADMIN', 'ADMIN'], twoFactorGraceDays: 14, minPasswordLength: 10, exportApproval: true, expectedUpdatedAt: null };
    assert.deepEqual(securityPolicySchema.parse(base).twoFactorRoles, ['ADMIN', 'MANAGER']);
    assert.equal(securityPolicySchema.safeParse({ ...base, twoFactorGraceDays: 61 }).success, false);
    assert.equal(securityPolicySchema.safeParse({ ...base, minPasswordLength: 7 }).success, false);
    assert.equal(securityPolicySchema.safeParse({ ...base, twoFactorRoles: ['OWNER'] }).success, false);
  });
});
