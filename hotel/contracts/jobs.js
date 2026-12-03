import { z } from 'zod';
import { paginationQuerySchema } from './fields.js';

/**
 * Uzun iş çerçevesi (modül 69, ortak altyapı): 5 sn'den uzun süren işler (göç aktarımı, demo kurulumu, toplu üretimler)
 * istek içinde değil, arka planda **turlar** hâlinde yürür. Her tur bir parti işler ve imleci kaydeder; süreç çökerse iş
 * kaldığı yerden devam eder. Bu dosya tarayıcıda da çalışır (ilerleme çubuğu).
 */

export const JOB_STATUSES = Object.freeze(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED']);
export const JOB_OPEN_STATUSES = Object.freeze(['QUEUED', 'RUNNING']);
export const JOB_STATUS_LABELS = Object.freeze({
  QUEUED: 'Sırada',
  RUNNING: 'Çalışıyor',
  SUCCEEDED: 'Bitti',
  FAILED: 'Başarısız',
  CANCELLED: 'İptal edildi',
});

/** Bir turun süre bütçesi: dolunca iş sıraya geri bırakılır (başka işler de pay alsın). */
export const JOB_TURN_BUDGET_MS = 20_000;
/** Üstlenilen işin kirası: süreç bu süre içinde haber vermezse iş başka sürece geçer. */
export const JOB_LEASE_MS = 60_000;
/** Geçici hatada en çok deneme (her deneme kaldığı imleçten devam eder). */
export const JOB_MAX_ATTEMPTS = 5;
/** Geçici hatadan sonraki bekleme (deneme sırasına göre); son değer sonrakiler için de geçerli. */
export const JOB_RETRY_DELAYS_MS = Object.freeze([5_000, 30_000, 120_000, 600_000]);
/** İlerleme haberi en sık bu aralıkla (canlı kanal boğulmasın). */
export const JOB_PROGRESS_SIGNAL_MS = 2_000;
export const MAX_JOB_ERROR_LENGTH = 500;

/** @param {string} status */
export const isJobOpen = (status) => JOB_OPEN_STATUSES.includes(status);

/**
 * Geçici hatadan sonraki deneme zamanı; hak bittiyse null.
 * @param {number} attempts bu denemeyle birlikte yapılan deneme sayısı (1'den başlar)
 * @param {Date} now
 * @param {number} [maxAttempts]
 */
export function jobRetryAt(attempts, now, maxAttempts = JOB_MAX_ATTEMPTS) {
  if (attempts >= maxAttempts) return null;
  const delay = JOB_RETRY_DELAYS_MS[Math.min(attempts, JOB_RETRY_DELAYS_MS.length) - 1];
  return new Date(now.getTime() + delay);
}

/**
 * İlerleme yüzdesi (0–100); toplam bilinmiyorsa null (belirsiz çubuk).
 * @param {{ done?: number, total?: number | null } | null | undefined} progress
 * @param {string} status
 */
export function jobPercent(progress, status) {
  if (status === 'SUCCEEDED') return 100;
  const total = Number(progress?.total);
  if (!Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.floor((Number(progress?.done ?? 0) / total) * 100)));
}

export const jobParamSchema = z.object({ jobId: z.string().uuid('Geçersiz iş') });

export const jobListQuerySchema = paginationQuerySchema.extend({
  kind: z.string().trim().max(60).optional(),
  status: z.enum(JOB_STATUSES).optional(),
  /** "Açık" = sırada ya da çalışıyor. */
  open: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
});
