import { z } from './locale.js';
import { MAX_PASSWORD_LENGTH } from './users.js';

/**
 * Yüz / parmak iziyle giriş ve uygulama kilidi (modül 73, 2. parça).
 *
 * Yüz ve parmak izi cihazdan çıkmaz: cihaz bir anahtar çifti üretir (WebAuthn), sunucuda yalnız açık anahtar durur; her girişte
 * sunucunun tek kullanımlık sorusunu imzalar. Cihaz sahibini doğrulamadan imzalamaz, bu yüzden tek başına iki adım sayılır.
 */

/** Bir hesaba bağlanabilen cihaz sayısı. */
export const PASSKEY_LIMIT = 20;
/** Sunucunun sorusu bu kadar dakika geçerli, bir kez kullanılır. */
export const PASSKEY_CHALLENGE_TTL_MINUTES = 5;

/** Uygulama arka planda bu kadar dakika kalınca kilitlenir. */
export const APP_LOCK_MINUTES = Object.freeze([1, 5, 15, 60]);
export const DEFAULT_APP_LOCK_MINUTES = 5;

/** Tarayıcıdan gelen ikili alan (base64url). @param {number} max karakter */
const binary = (max) =>
  z
    .string({ error: 'Cihazın cevabı eksik' })
    .min(1, 'Cihazın cevabı eksik')
    .max(max, 'Cihazın cevabı geçersiz')
    .regex(/^[A-Za-z0-9_-]+$/, 'Cihazın cevabı geçersiz');

const challengeToken = z.string({ error: 'Doğrulama süresi doldu, yeniden deneyin' }).min(1, 'Doğrulama süresi doldu, yeniden deneyin').max(2000, 'Doğrulama geçersiz');
const refreshToken = z.string({ error: 'Oturum bilgisi zorunlu' }).min(1, 'Oturum bilgisi zorunlu').max(500, 'Oturum bilgisi geçersiz');

/** Kilit süresi; `null`: kilit kapalı. */
const lockMinutes = z
  .union([z.literal(APP_LOCK_MINUTES[0]), z.literal(APP_LOCK_MINUTES[1]), z.literal(APP_LOCK_MINUTES[2]), z.literal(APP_LOCK_MINUTES[3])], { error: 'Listedeki sürelerden birini seçin' })
  .nullable();

/** Kimlik en çok 1023 bayttır (WebAuthn). */
const credentialId = binary(1400);

/** Yeni cihazın anahtarı. */
export const passkeyRegisterSchema = z.object({
  challengeToken,
  credential: z.object({ id: credentialId, clientDataJSON: binary(4000), authenticatorData: binary(8000), publicKey: binary(2000) }),
  lockMinutes: lockMinutes.default(null),
});

/** Cihazın imzası: giriş, kilidi açma, hassas işlem. */
const assertion = {
  challengeToken,
  credential: z.object({ id: credentialId, clientDataJSON: binary(4000), authenticatorData: binary(4000), signature: binary(2000) }),
};

export const passkeyLoginSchema = z.object({ ...assertion, lockMinutes: lockMinutes.default(null) });

/** Oturum içinde: şifre yerine imza. `lockMinutes` verilirse bu cihazın kilidi de yazılır. */
export const passkeyReauthSchema = z.object({ ...assertion, lockMinutes: lockMinutes.optional() });

/** Kilitli oturumu açar: imzayla ya da şifreyle. */
export const unlockSchema = z.union(
  [
    z.object({ refreshToken, ...assertion }),
    z.object({ refreshToken, password: z.string({ error: 'Şifrenizi yazın' }).min(1, 'Şifrenizi yazın').max(MAX_PASSWORD_LENGTH, 'Şifre çok uzun') }),
  ],
  { error: 'Şifrenizi yazın' },
);

export const appLockSchema = z.object({ minutes: lockMinutes });
export const passkeyParamSchema = z.object({ passkeyId: z.string({ error: 'Geçersiz cihaz' }).uuid({ message: 'Geçersiz cihaz' }) });
