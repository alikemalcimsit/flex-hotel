import { z } from './locale.js';
import { PERMISSIONS, PERMISSION_VALUES } from './permissions.js';

/**
 * Süreli destek erişimi (modül 71, 2. parça): FlexAI ekibi otelin paneline ancak otelin yöneticisi onaylarsa, 2 saatliğine ve
 * yalnız bakmak için girer.
 *
 * Bu dosya tarayıcıda da çalışır: otel ekranı, platform ekranı ve sunucu aynı durumu ve aynı izin listesini kullanır.
 */

/** Onaydan sonra erişimin süresi (saat). */
export const SUPPORT_ACCESS_HOURS = 2;
/** Cevaplanmayan istek bu kadar saat sonra düşer. */
export const SUPPORT_REQUEST_TTL_HOURS = 24;
export const SUPPORT_REASON_MIN_LENGTH = 10;
export const SUPPORT_REASON_MAX_LENGTH = 500;

/** Veritabanındaki durum. Süre dolması ayrıca yazılmaz: `supportAccessState` bitiş anından okur. */
export const SUPPORT_ACCESS_STATUSES = Object.freeze(['REQUESTED', 'APPROVED', 'DENIED', 'CANCELLED', 'ENDED']);

/** Ekranda gösterilen durum. */
export const SUPPORT_ACCESS_STATES = Object.freeze(['PENDING', 'ACTIVE', 'DENIED', 'CANCELLED', 'ENDED', 'EXPIRED', 'TIMED_OUT']);

/**
 * @param {{ status: string, requestExpiresAt: Date | string, expiresAt: Date | string | null }} access
 * @param {Date} [now]
 * @returns {'PENDING' | 'ACTIVE' | 'DENIED' | 'CANCELLED' | 'ENDED' | 'EXPIRED' | 'TIMED_OUT'}
 */
export function supportAccessState({ status, requestExpiresAt, expiresAt }, now = new Date()) {
  if (status === 'REQUESTED') return new Date(requestExpiresAt).getTime() > now.getTime() ? 'PENDING' : 'TIMED_OUT';
  if (status === 'APPROVED') return expiresAt && new Date(expiresAt).getTime() > now.getTime() ? 'ACTIVE' : 'EXPIRED';
  return /** @type {'DENIED' | 'CANCELLED' | 'ENDED'} */ (status);
}

/**
 * Desteğe hiç açılmayan alanlar: maaş ve özlük, sağlık, polise bildirilen kimlik bilgisi, zincirin öteki otelleri (onay tek otel
 * içindir) ve eski / yeni değerleri düz gösteren denetim kaydı.
 */
export const SUPPORT_HIDDEN_PERMISSIONS = Object.freeze([
  PERMISSIONS.PAYROLL_VIEW,
  PERMISSIONS.EMPLOYEES_VIEW,
  PERMISSIONS.HR_VIEW,
  PERMISSIONS.CLINIC_VIEW,
  PERMISSIONS.KBS_VIEW,
  PERMISSIONS.CHAIN_VIEW,
  PERMISSIONS.AUDIT_VIEW,
  PERMISSIONS.PRIVACY_VIEW,
]);

/** Yalnız okuma açtığı halde adı `.view` ile bitmeyen izinler. */
const SUPPORT_EXTRA_PERMISSIONS = Object.freeze([PERMISSIONS.POS_REPORT]);

/**
 * Destek oturumunun izinleri: görüntüleme izinleri eksi gizli alanlar. Asıl kapı izin listesi değil yöntemdir — destek oturumu
 * okuma dışında hiçbir istek atamaz (`modules/security/support-gate.js`); bu liste ekranda düzenleme düğmelerini de gizler.
 */
export const SUPPORT_PERMISSIONS = Object.freeze([
  ...PERMISSION_VALUES.filter((permission) => permission.endsWith('.view') && !SUPPORT_HIDDEN_PERMISSIONS.includes(permission)),
  ...SUPPORT_EXTRA_PERMISSIONS,
]);

/* ─────────────── Şemalar ─────────────── */

export const supportAccessRequestSchema = z.object({
  reason: z
    .string({ error: 'Sebebi yazın' })
    .trim()
    .min(SUPPORT_REASON_MIN_LENGTH, `Sebep en az ${SUPPORT_REASON_MIN_LENGTH} karakter olmalı; otel bunu okuyup karar verecek`)
    .max(SUPPORT_REASON_MAX_LENGTH, `Sebep en fazla ${SUPPORT_REASON_MAX_LENGTH} karakter olabilir`),
});

export const supportAccessParamSchema = z.object({ accessId: z.string({ error: 'Geçersiz erişim' }).uuid({ message: 'Geçersiz erişim' }) });

const cursorQuery = (fallback) => ({
  cursor: z.string().max(300, 'Geçersiz sayfa imleci').optional(),
  limit: z.coerce.number({ error: 'Kayıt sayısı sayı olmalı' }).int('Kayıt sayısı tam sayı olmalı').min(1).max(100).default(fallback),
});

export const supportAccessListQuerySchema = z.object(cursorQuery(10));
export const supportAccessLogQuerySchema = z.object(cursorQuery(50));
