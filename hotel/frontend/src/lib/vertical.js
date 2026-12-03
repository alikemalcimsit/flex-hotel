import { getIntlLocale } from '../i18n/current.js';

/**
 * Dikey paketlerin (yurt — modül 65, marina — modül 67) ön yüz ortak yardımcıları: gün ve saat metni, istek kimliği.
 */

/** "2026-11-27" → "27 Kas 2026" (gün, saat dilimsiz). */
export const formatDay = (isoDay) => (isoDay ? new Intl.DateTimeFormat(getIntlLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${isoDay}T00:00:00Z`)) : '—');

/** Otelin saat diliminde tarih + saat. @param {string | null} iso @param {string} [timeZone] */
export function formatStamp(iso, timeZone) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(getIntlLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
}

/** Otelin saat diliminde yalnız saat. */
export function formatClock(iso, timeZone) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(getIntlLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone }).format(new Date(iso));
}

/** Yeni istek kimliği (UUID v4, form açılışında; çift gönderim ikinci kayıt açmasın). */
export function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
