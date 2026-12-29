import { mobileAlertPath, quietHoursRelease } from '@hotelos/hotel-contracts';

/**
 * Anlık bildirimin kuralları (modül 73) — saf fonksiyonlar, veritabanı yok.
 */

const MINUTE_MS = 60_000;

/** Telefon kapalıysa bildirim servisi bu kadar bekletir; uyarı bundan eskiyse hiç gönderilmez (zilde zaten duruyor). */
export const PUSH_TTL_MS = 4 * 60 * MINUTE_MS;

/** Başarısız denemeden sonraki beklemeler; hepsi biterse gönderilemedi sayılır. */
const RETRY_DELAYS_MS = Object.freeze([0.5 * MINUTE_MS, 2 * MINUTE_MS, 10 * MINUTE_MS]);

/**
 * Kişinin tercihine göre bu uyarı telefonuna gider mi?
 *
 * @param {{ kind: string, severity: string, userId: string | null }} alert `userId` doluysa uyarı doğrudan bu kişiye
 * @param {{ mutedKinds: string[], level: string, quietFrom: string | null, quietTo: string | null, urgentInQuiet: boolean }} preferences
 * @param {{ now: Date, timeZone: string }} context
 */
export function shouldPush(alert, preferences, { now, timeZone }) {
  if (preferences.mutedKinds.includes(alert.kind)) return false;
  const isUrgent = alert.severity === 'CRITICAL';
  if (preferences.level === 'URGENT' && !isUrgent) return false;
  if (preferences.level === 'IMPORTANT' && alert.severity === 'INFO' && !alert.userId) return false;
  if (isUrgent && preferences.urgentInQuiet) return true;
  return quietHoursRelease(now, timeZone, { start: preferences.quietFrom, end: preferences.quietTo }) === null;
}

/**
 * Telefona giden içerik. Ayrıntı gizliyse metin hiç gönderilmez: uygulama yalnız uyarının türünü yazar.
 *
 * @param {{ id: string, hotelId: string, kind: string, severity: string, title: string, body: string | null }} alert
 * @param {{ hideDetails: boolean, locale: string, hotelName: string | null }} viewer `hotelName`: birden çok otelde çalışana hangi otel
 */
export function pushPayload(alert, { hideDetails, locale, hotelName }) {
  return {
    title: hideDetails ? null : alert.title,
    body: hideDetails ? null : alert.body,
    kind: alert.kind,
    hotelName,
    locale,
    urgent: alert.severity === 'CRITICAL',
    // Aynı uyarı yeniden gelince yığılmaz, eskisinin yerine geçer.
    tag: alert.id,
    url: mobileAlertPath(alert.hotelId, alert.id),
  };
}

/** Google, kapatılıp yeniden açılan bildirimin yeni adresine birkaç saniye "yok" diyebiliyor: bu kadar kez üst üste derse inanılır. */
export const MISSING_ATTEMPTS = 3;

/** Cihazın kaydı silinmeli mi? @param {string} outcome @param {number} attempts bu gönderimin kaçıncı denemesi */
export const isDeviceGone = (outcome, attempts) => outcome === 'GONE' || (outcome === 'MISSING' && attempts >= MISSING_ATTEMPTS);

/**
 * Başarısız denemeden sonra yeniden denenecek an; hak bittiyse ya da uyarı eskidiyse `null`.
 * @param {{ attempts: number, occurredAt: Date, now: Date, retryAfterMs?: number | null }} input
 */
export function nextPushAttempt({ attempts, occurredAt, now, retryAfterMs = null }) {
  const delay = RETRY_DELAYS_MS[attempts - 1];
  if (delay === undefined) return null;
  const at = new Date(now.getTime() + Math.max(delay, retryAfterMs ?? 0));
  return at.getTime() - occurredAt.getTime() > PUSH_TTL_MS ? null : at;
}
