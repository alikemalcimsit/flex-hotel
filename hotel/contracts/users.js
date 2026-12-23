import { z } from './locale.js';
import { EMAIL_PATTERN, expectedUpdatedAt } from './fields.js';
import { ROLES } from './permissions.js';

/**
 * Kullanıcı yönetimi sözleşmeleri (modül 2 — RBAC).
 *
 * Sunucu ve kullanıcı formu aynı şemayı kullanır. Parola kuralları tek yerde:
 * en az 8 karakter (kaba kuvvet saldırısına karşı asgari), yeni parola belirleme
 * ve sıfırlama aynı `passwordField`'ı paylaşır.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

/**
 * En çok kullanılan / ilk denenen şifreler (küçük harfe çevrilmiş). Uzunluk kuralını geçseler de saldırganın
 * listesinin başındadırlar: kasa, fatura ve misafir verisine açılan panelde kabul edilmez.
 */
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '12341234', '11223344', '123123123', '147258369', '123qweasd', '1q2w3e4r', '1qaz2wsx',
  'password', 'password1', 'passw0rd', 'qwerty12', 'qwerty123', 'qwertyui', 'qwertyuiop', 'asdfghjk', 'asdf1234', 'abc12345',
  'iloveyou', 'welcome1', 'letmein1', 'superman', 'admin123', 'admin1234', 'administrator', 'sifre123', 'şifre123', 'parola123',
  'otel1234', 'hotel123', 'hotel1234', 'galatasaray', 'fenerbahce', 'fenerbahçe', 'besiktas', 'beşiktaş', 'trabzonspor', 'istanbul',
]);

const SEQUENCES = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl'];

/** Tamamı tek karakterin tekrarı ya da düz / ters ardışık dizi mi (12345678, 87654321, abcdefgh)? @param {string} value */
function isTrivialSequence(value) {
  if (/^(.)\1+$/u.test(value)) return true;
  return SEQUENCES.some((sequence) => sequence.includes(value) || [...sequence].reverse().join('').includes(value));
}

/** Şifrenin zayıflık sebebi; yoksa null. @param {string} password */
export function weakPasswordReason(password) {
  const lower = password.toLocaleLowerCase('tr');
  if (COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(lower.replace(/\d+$/, '')) || COMMON_PASSWORDS.has(password.toLowerCase())) {
    return 'Bu şifre çok bilinen şifrelerden; tahmin edilmesi kolay. Başka bir şifre seçin';
  }
  if (isTrivialSequence(lower)) return 'Şifre tek karakter tekrarı ya da ardışık dizi olamaz (ör. 11111111, 12345678)';
  return null;
}

/** Yeni şifre: uzunluk + çok bilinen / ardışık şifre engeli. Kullanıcı formu, sıfırlama ve zincir kullanıcısı paylaşır. */
export const passwordField = z
  .string({ error: 'Şifre zorunlu' })
  .min(MIN_PASSWORD_LENGTH, `Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı`)
  .max(MAX_PASSWORD_LENGTH, `Şifre en fazla ${MAX_PASSWORD_LENGTH} karakter`)
  .superRefine((value, ctx) => {
    const reason = weakPasswordReason(value);
    if (reason) ctx.addIssue({ code: 'custom', message: reason });
  });

/** Şifre e-postanın kendisi ya da @ öncesi olamaz (ilk denenen tahmin). @param {{ email?: string, password?: string }} value @param {import('zod').RefinementCtx} ctx */
export function refinePasswordNotEmail(value, ctx) {
  if (!value.email || !value.password) return;
  if (passwordMatchesEmail(value.password, value.email)) {
    ctx.addIssue({ code: 'custom', path: ['password'], message: PASSWORD_IS_EMAIL_MESSAGE });
  }
}

export const PASSWORD_IS_EMAIL_MESSAGE = 'Şifre e-posta adresiyle aynı olamaz';

/** Şifre e-postanın kendisi ya da @ öncesi mi (büyük / küçük harf önemsiz). @param {string} password @param {string} email */
export function passwordMatchesEmail(password, email) {
  const typed = password.toLocaleLowerCase('tr');
  const address = email.toLocaleLowerCase('tr');
  return typed === address || typed === address.split('@')[0];
}

const emailField = z
  .string({ error: 'E-posta zorunlu' })
  .trim()
  .toLowerCase()
  .min(1, 'E-posta zorunlu')
  .max(200, 'E-posta en fazla 200 karakter')
  .refine((value) => EMAIL_PATTERN.test(value), { message: 'Geçerli bir e-posta girin' });

const nameField = z
  .string({ error: 'Ad zorunlu' })
  .trim()
  .min(1, 'Ad zorunlu')
  .max(200, 'Ad en fazla 200 karakter');

const roleField = z.enum(ROLES, { error: 'Geçersiz rol' });

/** Yeni kullanıcı: e-posta + ad + rol + parola. */
export const userInputSchema = z.object({
  email: emailField,
  name: nameField,
  role: roleField,
  password: passwordField,
  isActive: z.boolean().optional().default(true),
}).superRefine(refinePasswordNotEmail);

/**
 * Kullanıcı güncelleme: parola burada değişmez (ayrı "şifre sıfırla" ucu var).
 * `expectedUpdatedAt` optimistic lock içindir.
 */
export const updateUserSchema = z.object({
  email: emailField,
  name: nameField,
  role: roleField,
  isActive: z.boolean({ error: 'Aktiflik değeri zorunlu' }),
  expectedUpdatedAt,
});

export const resetPasswordSchema = z.object({
  password: passwordField,
});
