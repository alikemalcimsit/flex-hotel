import { createHash } from 'node:crypto';

/**
 * Platform hesabının kimlik damgası (modül 71). Token'larda taşınır: şifre ya da iki adımlı giriş kurulumu değişince eski
 * token'ların hepsi düşer — platform oturumu da, onunla otele açılmış destek oturumu da.
 */

/** Şifrenin parmak izi. @param {{ passwordHash: string }} user */
export const platformFingerprint = (user) => createHash('sha256').update(user.passwordHash).digest('hex').slice(0, 16);

/** İkinci adımın kurulum anı; sıfırlanınca 0. @param {{ enabledAt: Date | null } | null} twoFactor */
export const factorStamp = (twoFactor) => twoFactor?.enabledAt?.getTime() ?? 0;

/** İkisi birlikte. @param {{ passwordHash: string, twoFactor: { enabledAt: Date | null } | null }} user */
export const credentialStamp = (user) => `${platformFingerprint(user)}:${factorStamp(user.twoFactor)}`;
