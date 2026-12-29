import { z } from './locale.js';
import { EMAIL_PATTERN, expectedUpdatedAt } from './fields.js';
import { ROLES } from './permissions.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordField } from './users.js';

/**
 * Giriş güvenliği sözleşmeleri (modül 71, 1. parça): iki adımlı doğrulama, açık oturumlar, hesap kilidi, hassas işlemde
 * yeniden doğrulama ve otelin güvenlik kuralı.
 *
 * Bu dosya tarayıcıda da çalışır: ekran, sunucuyla aynı kuralı (kurulum süresi, kod biçimi, kilit süresi) kullanır.
 */

/* ─────────────── İki adımlı doğrulama ─────────────── */

/** Doğrulama uygulamasının kod uzunluğu (RFC 6238; Google / Microsoft Authenticator varsayılanı). */
export const TWO_FACTOR_CODE_LENGTH = 6;
/** Tek seferde üretilen yedek kod sayısı. */
export const RECOVERY_CODE_COUNT = 10;
/** Yedek kod: karışan karakterler (0/O, 1/I/L, U/V) yok; 10 karakter, okunsun diye ortadan ayrılır. */
export const RECOVERY_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTWXYZ';
export const RECOVERY_CODE_LENGTH = 10;
/** Bu sayının altına düşünce ekran "yenisini üretin" der. */
export const RECOVERY_CODE_LOW = 3;

/** İkinci adımın varsayılan olarak zorunlu olduğu roller. Otel sahibi rolü modül 75 ile gelince eklenir. */
export const DEFAULT_TWO_FACTOR_ROLES = Object.freeze(['ADMIN', 'MANAGER', 'ACCOUNTING']);
/** Zorunluluk başladığında kişiye tanınan kurulum süresi (gün). */
export const DEFAULT_TWO_FACTOR_GRACE_DAYS = 14;
export const MAX_TWO_FACTOR_GRACE_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;
const TOTP_PATTERN = new RegExp(`^\\d{${TWO_FACTOR_CODE_LENGTH}}$`);

/**
 * Yazılan kodu yalınlaştırır: "123 456", "abcde-fghjk" gibi yazımlar kabul edilir.
 * @param {unknown} value
 * @returns {{ kind: 'totp' | 'recovery', code: string } | null} biçim tanınmıyorsa null
 */
export function parseSecondFactor(value) {
  const compact = String(value ?? '').replace(/[\s-]+/g, '').toUpperCase();
  if (TOTP_PATTERN.test(compact)) return { kind: 'totp', code: compact };
  if (compact.length === RECOVERY_CODE_LENGTH && [...compact].every((char) => RECOVERY_CODE_ALPHABET.includes(char))) {
    return { kind: 'recovery', code: compact };
  }
  return null;
}

/** Yedek kodun ekrandaki yazımı: `ABCDE-FGHJK`. @param {string} code */
export function formatRecoveryCode(code) {
  const middle = Math.ceil(code.length / 2);
  return `${code.slice(0, middle)}-${code.slice(middle)}`;
}

/**
 * Kişinin ikinci adım durumu. Zorunlu rolde kurulum süresi bitince panel yalnız kurulum ekranını açar (`setupRequired`);
 * kişi kapıda kalmaz, kurulumu bitirince devam eder.
 *
 * @param {{ enabled: boolean, required: boolean, graceUntil: Date | string | null }} state
 * @param {Date} [now]
 */
export function twoFactorState({ enabled, required, graceUntil }, now = new Date()) {
  const until = graceUntil ? new Date(graceUntil) : null;
  const pending = required && !enabled;
  return {
    enabled,
    required,
    graceUntil: pending && until ? until.toISOString() : null,
    setupRequired: Boolean(pending && until && until.getTime() <= now.getTime()),
  };
}

/** Kurulum süresinden kalan gün (son gün 1; bitmişse 0). @param {string | Date} graceUntil @param {Date} [now] */
export function graceDaysLeft(graceUntil, now = new Date()) {
  return Math.max(0, Math.ceil((new Date(graceUntil).getTime() - now.getTime()) / DAY_MS));
}

/* ─────────────── Hesap kilidi ─────────────── */

/** Bu kadar art arda hatadan sonra hesap bekler; her yeni hatada bekleme ikiye katlanır. */
export const LOGIN_LOCK_AFTER_FAILURES = 5;
export const LOGIN_LOCK_MAX_MINUTES = 30;
/** Bu süre boyunca hata olmazsa sayaç sıfırdan başlar. */
export const LOGIN_FAILURE_WINDOW_HOURS = 24;

/** @param {number} failures art arda hata @returns {number} bekleme (dakika) */
export function loginLockMinutes(failures) {
  if (failures < LOGIN_LOCK_AFTER_FAILURES) return 0;
  return Math.min(LOGIN_LOCK_MAX_MINUTES, 2 ** (failures - LOGIN_LOCK_AFTER_FAILURES));
}

/* ─────────────── Şifremi unuttum ─────────────── */

/** E-postadaki şifre yenileme bağlantısının ömrü (dakika). */
export const PASSWORD_RESET_TTL_MINUTES = 30;
/** Bir hesaba saatte en fazla bu kadar bağlantı gider: başkası kişinin posta kutusunu dolduramasın. */
export const PASSWORD_RESET_MAX_PER_HOUR = 3;

/* ─────────────── Hassas işlem ─────────────── */

/** Şifre doğrulandıktan sonra hassas işlemlerin tekrar sormadığı süre (dakika). Giriş de doğrulama sayılır. */
export const REAUTH_WINDOW_MINUTES = 10;

/* ─────────────── Oturumlar ─────────────── */

export const SESSION_REVOKE_REASONS = Object.freeze([
  'LOGOUT', 'USER', 'ADMIN', 'PASSWORD_CHANGED', 'DEACTIVATED', 'TWO_FACTOR_RESET', 'TOKEN_REUSE',
]);

/** Oturum listesinin üst sınırı (kişi başına). */
export const SESSION_LIST_LIMIT = 50;

/* ─────────────── Şemalar ─────────────── */

/** Mevcut şifre: biçim kuralı uygulanmaz (eski kayıtlar daha kısa olabilir), yalnız boş olamaz. */
const currentPassword = z
  .string({ error: 'Şifrenizi yazın' })
  .min(1, 'Şifrenizi yazın')
  .max(MAX_PASSWORD_LENGTH, `Şifre en fazla ${MAX_PASSWORD_LENGTH} karakter`);

const secondFactorCode = z
  .string({ error: 'Kodu yazın' })
  .trim()
  .min(1, 'Kodu yazın')
  .max(40, 'Kod geçersiz')
  .refine((value) => parseSecondFactor(value) !== null, { message: 'Kod 6 haneli olmalı (ya da 10 karakterlik yedek kod)' });

/** Uygulamanın ürettiği 6 hane; yedek kod kabul edilmez (kurulum onayı). */
const authenticatorCode = z
  .string({ error: 'Kodu yazın' })
  .trim()
  .refine((value) => parseSecondFactor(value)?.kind === 'totp', { message: 'Uygulamadaki 6 haneli kodu yazın' });

const uuid = (message) => z.string({ error: message }).uuid({ message });

/** Girişin ikinci adımı. */
export const twoFactorLoginSchema = z.object({
  challengeToken: z.string({ error: 'Giriş oturumu zorunlu' }).min(1, 'Giriş oturumu zorunlu').max(2000, 'Giriş oturumu geçersiz'),
  code: secondFactorCode,
});

export const reauthenticateSchema = z.object({ password: currentPassword });

export const changePasswordSchema = z
  .object({ currentPassword, newPassword: passwordField })
  .superRefine((value, ctx) => {
    if (value.currentPassword === value.newPassword) {
      ctx.addIssue({ code: 'custom', path: ['newPassword'], message: 'Yeni şifre eskisiyle aynı olamaz' });
    }
  });

/** Bağlantıdaki belirteç; biçimi bozuksa "geçersiz bağlantı" yanıtını sunucu verir. */
const resetToken = z.string({ error: 'Bağlantı eksik' }).min(1, 'Bağlantı eksik').max(200, 'Bağlantı geçersiz');

export const passwordResetRequestSchema = z.object({
  email: z
    .string({ error: 'E-posta zorunlu' })
    .trim()
    .toLowerCase()
    .min(1, 'E-posta zorunlu')
    .max(200, 'E-posta en fazla 200 karakter')
    .refine((value) => EMAIL_PATTERN.test(value), { message: 'Geçerli bir e-posta girin' }),
});

export const passwordResetCheckSchema = z.object({ token: resetToken });

export const passwordResetCompleteSchema = z.object({ token: resetToken, password: passwordField });

export const twoFactorConfirmSchema = z.object({ code: authenticatorCode });

export const loginSessionParamSchema = z.object({ sessionId: uuid('Geçersiz oturum') });
export const userSessionParamSchema = z.object({ id: uuid('Geçersiz kullanıcı'), sessionId: uuid('Geçersiz oturum') });

/** En uzun asgari şifre kuralı: daha fazlası kişiyi şifreyi kâğıda yazmaya iter. */
export const MAX_MIN_PASSWORD_LENGTH = 32;

/** Otelin güvenlik kuralı. `expectedUpdatedAt`: hiç kaydedilmemişse null. */
export const securityPolicySchema = z.object({
  twoFactorRoles: z
    .array(z.enum(ROLES, { error: 'Geçersiz rol' }), { error: 'Roller zorunlu' })
    .max(ROLES.length, 'Rol tekrar ediyor')
    .transform((roles) => ROLES.filter((role) => roles.includes(role))),
  twoFactorGraceDays: z.coerce
    .number({ error: 'Süre sayı olmalı' })
    .int('Süre tam gün olmalı')
    .min(0, `Süre 0 ile ${MAX_TWO_FACTOR_GRACE_DAYS} gün arasında olmalı`)
    .max(MAX_TWO_FACTOR_GRACE_DAYS, `Süre 0 ile ${MAX_TWO_FACTOR_GRACE_DAYS} gün arasında olmalı`),
  minPasswordLength: z.coerce
    .number({ error: 'Uzunluk sayı olmalı' })
    .int('Uzunluk tam sayı olmalı')
    .min(MIN_PASSWORD_LENGTH, `En az ${MIN_PASSWORD_LENGTH} olmalı`)
    .max(MAX_MIN_PASSWORD_LENGTH, `En fazla ${MAX_MIN_PASSWORD_LENGTH} olabilir`),
  /** Toplu kişisel veri dosyasını indirmek için ikinci bir yetkilinin onayı. */
  exportApproval: z.boolean({ error: 'Dosya onayı seçimi zorunlu' }),
  expectedUpdatedAt: expectedUpdatedAt.nullable(),
});
