import { z } from './locale.js';
import { utcToZonedWallTime } from './zoned-time.js';

/**
 * Güvenlik olayları (modül 71, 2. parça): giriş, iki adımlı giriş, yetki değişikliği, dosya indirme ve destek erişimi tek
 * akışta. Kaynak olay günlüğüdür (`security.*`); ayrı bir kopya tutulmaz.
 */

/** Ekrandaki süzgeç → olay adları. Yeni bir `security.*` olayı burada bir gruba girmek zorunda (test denetler). */
export const SECURITY_EVENT_GROUPS = Object.freeze({
  LOGIN: Object.freeze(['security.login.succeeded', 'security.login.failed', 'security.session.revoked', 'security.password.reset']),
  TWO_FACTOR: Object.freeze(['security.two_factor.changed', 'security.policy.updated']),
  PERMISSION: Object.freeze(['security.permission.changed']),
  DATA: Object.freeze(['security.data.exported', 'security.data.bulk_read']),
  SUPPORT: Object.freeze(['security.access.requested', 'security.access.granted', 'security.access.closed']),
});

export const SECURITY_EVENT_GROUP_KEYS = Object.freeze(Object.keys(SECURITY_EVENT_GROUPS));
export const SECURITY_EVENT_NAMES = Object.freeze(Object.values(SECURITY_EVENT_GROUPS).flat());

/** Yetki değişikliği türleri (`security.permission.changed`). */
export const PERMISSION_CHANGES = Object.freeze([
  'USER_CREATED', 'ROLE_CHANGED', 'DEACTIVATED', 'ACTIVATED', 'MATRIX_CHANGED',
  'HOTEL_ACCESS_GRANTED', 'HOTEL_ACCESS_CHANGED', 'HOTEL_ACCESS_REMOVED', 'API_KEY_CREATED', 'API_KEY_REVOKED',
]);

/** Toplu veri taşıyan dosyalar (`security.data.exported`). */
export const EXPORT_KINDS = Object.freeze(['PAYROLL', 'EMPLOYEE_DOCUMENT', 'ACCOUNTING', 'LEDGER_BOOKS', 'AGENCY_BONUS', 'COUPONS']);

/* ─────────────── Şüpheli hareket eşikleri ─────────────── */

/** Mesai dışı: otelin saatiyle bu saatler arası. */
export const OFF_HOURS = Object.freeze({ start: 22, end: 7 });
/** Bu süre içinde açılan farklı misafir kartı sayılır. */
export const BULK_READ_WINDOW_MINUTES = 60;
export const BULK_READ_GUESTS = 2000;
export const BULK_READ_GUESTS_OFF_HOURS = 500;
/** Kısa sürede bu kadar farklı hesapta hatalı giriş: biri hesapları tek tek deniyor demektir. */
export const LOGIN_SPRAY_ACCOUNTS = 5;
export const LOGIN_SPRAY_WINDOW_MINUTES = 10;

/** @param {Date} at @param {string} timeZone otelin saat dilimi */
export function isOffHours(at, timeZone) {
  const hour = Number(utcToZonedWallTime(at, timeZone).slice(11, 13));
  return hour >= OFF_HOURS.start || hour < OFF_HOURS.end;
}

export const securityEventsQuerySchema = z.object({
  group: z.enum(/** @type {[string, ...string[]]} */ ([...SECURITY_EVENT_GROUP_KEYS]), { error: 'Geçersiz tür' }).optional(),
  cursor: z.string().max(300, 'Geçersiz sayfa imleci').optional(),
  limit: z.coerce.number({ error: 'Kayıt sayısı sayı olmalı' }).int('Kayıt sayısı tam sayı olmalı').min(1).max(100).default(30),
});
