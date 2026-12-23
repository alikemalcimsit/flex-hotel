import { createHash } from 'node:crypto';
import { LOGIN_FAILURE_WINDOW_HOURS, LOGIN_LOCK_AFTER_FAILURES, LOGIN_LOCK_MAX_MINUTES } from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../db.js';
import { AppError } from './errors.js';
import { sqlTimestamp } from './sql-time.js';

/**
 * Hesap başına deneme sayacı ve artan bekleme (modül 71).
 *
 * Deneme, şifre karşılaştırılmadan ÖNCE sayılır ve eşik aşılınca kilit o anda yazılır: aynı anda gönderilen yüz istek de
 * tek tek sayılır, eşikten sonra yalnız biri denenir. Doğru şifre sayacı siler.
 *
 * Giriş sayacının anahtarı e-postanın özetidir; kayıtlı olmayan e-posta da aynı şekilde kilitlenir (yanıt, hesabın var
 * olup olmadığını söylemez). IP başına sınır ayrıca uçtadır: biri tek hesabı, öteki tek adresi yavaşlatır.
 */

/** 2^n taşmasın diye üs sınırı (tavan zaten çok daha önce tutar). */
const MAX_EXPONENT = 10;
const SECOND_MS = 1000;

/** @param {string} email */
export const loginThrottleKey = (email) => `login:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;
/** Oturum içindeki şifre sorusu (hassas işlem, şifre değiştirme). @param {string} userId */
export const passwordThrottleKey = (userId) => `password:${userId}`;
/** İkinci adım kodu. @param {string} userId */
export const codeThrottleKey = (userId) => `code:${userId}`;

export class LoginLockedError extends AppError {
  /** @param {number} retryAfterSeconds */
  constructor(retryAfterSeconds) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    super(`Çok fazla hatalı deneme yapıldı. ${minutes} dakika sonra tekrar deneyin.`, { statusCode: 429, code: 'LOGIN_LOCKED', details: { retryAfterSeconds } });
  }
}

/**
 * Denemeyi sayar. Hesap bekliyorsa `LoginLockedError` fırlatır (deneme hiç yapılmaz, bekleme uzamaz).
 *
 * @param {string} key
 * @param {Date} [now]
 * @returns {Promise<{ failures: number, lockedUntil: Date | null }>} bu deneme de hatalıysa geçerli olacak durum
 */
export async function beginAttempt(key, now = new Date()) {
  const at = sqlTimestamp(now);
  const windowStart = sqlTimestamp(new Date(now.getTime() - LOGIN_FAILURE_WINDOW_HOURS * 3600 * SECOND_MS));
  const rows = await prismaUnfiltered.$queryRaw`
    INSERT INTO "LoginThrottle" AS t ("key", "failures", "lockedUntil", "lastFailureAt")
    VALUES (${key}, 1, NULL, ${at})
    ON CONFLICT ("key") DO UPDATE SET
      "failures" = CASE WHEN t."lastFailureAt" < ${windowStart} THEN 1 ELSE t."failures" + 1 END,
      "lockedUntil" = CASE
        WHEN t."lastFailureAt" >= ${windowStart} AND t."failures" + 1 >= ${LOGIN_LOCK_AFTER_FAILURES}::int
        THEN ${at} + make_interval(mins => LEAST(${LOGIN_LOCK_MAX_MINUTES}::int,
               power(2, LEAST(t."failures" + 1 - ${LOGIN_LOCK_AFTER_FAILURES}::int, ${MAX_EXPONENT}::int))::int))
        ELSE NULL END,
      "lastFailureAt" = ${at}
    WHERE t."lockedUntil" IS NULL OR t."lockedUntil" <= ${at}
    RETURNING "failures", "lockedUntil"`;
  if (rows.length > 0) return { failures: rows[0].failures, lockedUntil: rows[0].lockedUntil };

  const current = await prismaUnfiltered.loginThrottle.findUnique({ where: { key }, select: { lockedUntil: true } });
  // Kilit bu iki sorgu arasında kalktıysa (doğru giriş) en kısa bekleme söylenir.
  const waitMs = Math.max(SECOND_MS, (current?.lockedUntil?.getTime() ?? now.getTime()) - now.getTime());
  throw new LoginLockedError(Math.ceil(waitMs / SECOND_MS));
}

/** Doğru giriş ya da yöneticinin kilidi açması. @param {string[]} keys @returns {Promise<number>} silinen sayaç */
export async function clearAttempts(...keys) {
  const { count } = await prismaUnfiltered.loginThrottle.deleteMany({ where: { key: { in: keys } } });
  return count;
}

/** Bu hatayla kilitlendiyse kilit hatası, değilse null. @param {{ lockedUntil: Date | null }} attempt @param {Date} [now] */
export function lockErrorOf(attempt, now = new Date()) {
  if (!attempt.lockedUntil) return null;
  return new LoginLockedError(Math.ceil((attempt.lockedUntil.getTime() - now.getTime()) / SECOND_MS));
}
