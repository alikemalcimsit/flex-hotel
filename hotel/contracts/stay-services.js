import { TAX_APPLIES_TO_LABELS } from './constants.js';
import { expectedUpdatedAt, isoDayField } from './fields.js';
import {
  FOLIO_DESCRIPTION_MAX,
  FOLIO_DESCRIPTION_MIN,
  FOLIO_MANUAL_CHARGE_TYPES,
  FOLIO_MAX_QUANTITY,
  FOLIO_REASON_MAX,
  FOLIO_REASON_MIN,
  folioAmountField,
} from './folios.js';
import { z } from './locale.js';

/**
 * Konaklamaya planlı hizmet ve harcamaya kapatma (paket B, otelci geri bildirimi).
 *
 * **Planlı hizmet:** "7 gece kalıyor, salı, perşembe ve cumartesi çocuk bakımı alacak." Rezervasyona
 * bir kez yazılır; günü gelince gece çalışması (çıkış gününde çıkış) folyoya kendiliğinden işler.
 * Aynı gün iki kez işlenmez; misafir hizmeti o gün almadıysa kalem folyoda iptal edilir.
 *
 * **Harcamaya kapatma:** hesabını kapatan ya da fazla harcayan misafirin odasına restoran, oda servisi
 * ve spa yeni harcama yazamaz. Zaten tüketilmiş olan (minibar, çamaşır, telefon) yine yazılır ama
 * resepsiyon uyarılır; resepsiyon folyoya elle her zaman yazabilir.
 */

/** ISO hafta günü: 1 pazartesi … 7 pazar. */
export const STAY_SERVICE_WEEKDAYS = Object.freeze([1, 2, 3, 4, 5, 6, 7]);

export const STAY_SERVICE_WEEKDAY_SHORT = Object.freeze({ 1: 'Pzt', 2: 'Sal', 3: 'Çar', 4: 'Per', 5: 'Cum', 6: 'Cmt', 7: 'Paz' });

/** Bir konaklamada en fazla planlı hizmet. */
export const MAX_STAY_SERVICES = 20;

/** Elle işlenebilen harcama türleri; oda ücreti geceden gelir. */
export const STAY_SERVICE_TYPES = FOLIO_MANUAL_CHARGE_TYPES;

const uuid = (message) => z.string().uuid({ message });

const serviceShape = {
  type: z.enum(STAY_SERVICE_TYPES, { error: 'Hizmetin türünü seçin' }),
  description: z
    .string({ error: 'Hizmetin adı zorunlu' })
    .trim()
    .min(FOLIO_DESCRIPTION_MIN, `Ad en az ${FOLIO_DESCRIPTION_MIN} karakter olmalı`)
    .max(FOLIO_DESCRIPTION_MAX, `Ad en fazla ${FOLIO_DESCRIPTION_MAX} karakter olabilir`),
  amount: folioAmountField,
  quantity: z.coerce
    .number({ error: 'Adet sayı olmalı' })
    .int('Adet tam sayı olmalı')
    .min(1, 'Adet en az 1 olmalı')
    .max(FOLIO_MAX_QUANTITY, `Adet en fazla ${FOLIO_MAX_QUANTITY} olabilir`)
    .default(1),
  /** Boşsa her gün. */
  weekdays: z
    .array(z.number({ error: 'Geçersiz gün' }).int().min(1, 'Geçersiz gün').max(7, 'Geçersiz gün'))
    .max(7)
    .transform((days) => [...new Set(days)].sort((a, b) => a - b))
    .default([]),
  fromDate: isoDayField,
  toDate: isoDayField,
};

const refineDates = (value, ctx) => {
  if (value.toDate < value.fromDate) ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'Bitiş günü başlangıçtan önce olamaz' });
};

export const createStayServiceSchema = z.object({ requestId: uuid('Geçersiz istek'), ...serviceShape }).superRefine(refineDates);
export const updateStayServiceSchema = z.object({ ...serviceShape, expectedUpdatedAt }).superRefine(refineDates);

export const stayServiceParamSchema = z.object({ reservationId: uuid('Geçersiz konaklama'), serviceId: uuid('Geçersiz hizmet') });

/** Harcamaya kapat / aç. Kapatırken sebep yazılır: garson sorduğunda resepsiyon ne diyeceğini bilsin. */
export const chargeBlockSchema = z
  .object({
    blocked: z.boolean({ error: 'Kapat ya da aç' }),
    reason: z.string().trim().max(FOLIO_REASON_MAX, `Sebep en fazla ${FOLIO_REASON_MAX} karakter olabilir`).nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.blocked && (value.reason ?? '').length < FOLIO_REASON_MIN) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Sebebi yazın' });
    }
  });

/* ─────────────── Kurallar (ekran ve sunucu aynı cevabı versin) ─────────────── */

/** @param {string} day "YYYY-MM-DD" → 1 pazartesi … 7 pazar */
export const isoWeekday = (day) => new Date(`${day}T00:00:00.000Z`).getUTCDay() || 7;

const DAY_MS = 86_400_000;

/**
 * Hizmetin düştüğü günler: kendi aralığı ile konaklamanın kesişiminde (çıkış günü dahil), seçilen
 * hafta günleri. `through` verilirse yalnız o güne kadar (dahil).
 *
 * @param {{ weekdays: readonly number[], fromDate: string, toDate: string }} service
 * @param {{ checkIn: string, checkOut: string, through?: string | null }} stay
 * @returns {string[]}
 */
export function stayServiceDates(service, { checkIn, checkOut, through = null }) {
  const from = service.fromDate > checkIn ? service.fromDate : checkIn;
  const ends = [service.toDate, checkOut, ...(through ? [through] : [])];
  const to = ends.reduce((least, day) => (day < least ? day : least));
  const days = [];
  for (let at = Date.parse(`${from}T00:00:00.000Z`); at <= Date.parse(`${to}T00:00:00.000Z`); at += DAY_MS) {
    const day = new Date(at).toISOString().slice(0, 10);
    if (service.weekdays.length === 0 || service.weekdays.includes(isoWeekday(day))) days.push(day);
  }
  return days;
}

/**
 * Hizmet hiçbir güne düşmüyorsa sebebi (yanlış gün seçimi sessizce kaybolmasın).
 * @param {{ weekdays: readonly number[], fromDate: string, toDate: string }} service
 * @param {{ checkIn: string, checkOut: string }} stay
 */
export function stayServiceError(service, stay) {
  if (service.fromDate < stay.checkIn || service.toDate > stay.checkOut) return 'Hizmetin günleri konaklamanın dışında';
  if (stayServiceDates(service, stay).length === 0) return 'Seçilen günlerden hiçbiri konaklamaya düşmüyor';
  return null;
}

/** Kaynak → "restoran", "spa": harcamaya kapalı odaya yazan yerin adı. */
export const chargeBlockedMessage = (room, reason) => `Oda ${room} harcamaya kapalı: ${reason}. Ödemeyi nakit ya da kartla alın veya resepsiyona sorun.`;

/** @param {string} type */
export const stayServiceTypeLabel = (type) => TAX_APPLIES_TO_LABELS[type] ?? type;
