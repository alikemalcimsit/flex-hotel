import { MARKET_SEGMENT_LABELS, RESERVATION_ALERT_STAGE_LABELS, VIP_LEVEL_LABELS, defaultMarketSegment } from '@hotelos/hotel-contracts';
import { tNow } from '../i18n/translate.js';

/**
 * Rezervasyon kartının bilgi alanları (paket A): form değeri ↔ istek gövdesi, etiketler. Saf; kancaları yok.
 * Kurallar sunucuda (`reservations/profile.js`) ve sözleşmede (`stay-profile.js`).
 */

/** @param {number | null | undefined} level */
export const vipLabel = (level) => (level ? tNow(`stay.vip.${level}`, VIP_LEVEL_LABELS[level] ?? `VIP ${level}`) : '');
/** @param {string | null | undefined} segment */
export const segmentLabel = (segment) => (segment ? tNow(`stay.segment.${segment}`, MARKET_SEGMENT_LABELS[segment] ?? segment) : '');
/** @param {string} stage */
export const alertStageLabel = (stage) => tNow(`stay.alertStage.${stage}`, RESERVATION_ALERT_STAGE_LABELS[stage] ?? stage);

/** Formun boş hâli. `marketSegment: ''` → sistem kaynaktan çıkarır. */
export const EMPTY_STAY_PROFILE = Object.freeze({
  marketSegment: '',
  vipLevel: '',
  plannedPayment: '',
  voucherNo: '',
  agencyReservationNo: '',
  expectedArrivalTime: '',
  expectedDepartureTime: '',
});

const FIELDS = Object.freeze(Object.keys(EMPTY_STAY_PROFILE));
/** Acente yokken anlamı olmayan alanlar. */
const AGENCY_FIELDS = new Set(['voucherNo', 'agencyReservationNo']);

/** Kayıtlı rezervasyon → form. @param {Record<string, any>} reservation */
export const toStayProfileForm = (reservation) => Object.fromEntries(FIELDS.map((field) => [field, reservation[field] === null || reservation[field] === undefined ? '' : String(reservation[field])]));

/** @param {string} value */
const orNull = (value) => (String(value ?? '').trim() === '' ? null : String(value).trim());

/**
 * Yeni rezervasyonun kart alanları. Pazar bölümü seçilmediyse gönderilmez (sistem çıkarır); acente yoksa voucher ve
 * acente numarası gönderilmez.
 * @param {typeof EMPTY_STAY_PROFILE} form @param {{ hasAgency: boolean }} context
 */
export function newStayProfileBody(form, { hasAgency }) {
  const body = {};
  for (const field of FIELDS) {
    if (field === 'marketSegment' && !form.marketSegment) continue;
    if (AGENCY_FIELDS.has(field) && !hasAgency) continue;
    body[field] = orNull(form[field]);
  }
  if (!hasAgency && body.plannedPayment === 'AGENCY') body.plannedPayment = null;
  return body;
}

/**
 * Düzenlemede yalnız değişen alanlar. Acente kaldırıldıysa ona bağlı alanları sunucu temizler, gönderilmez.
 * @param {typeof EMPTY_STAY_PROFILE} form @param {typeof EMPTY_STAY_PROFILE} saved @param {{ hasAgency: boolean }} context
 */
export function stayProfileChanges(form, saved, { hasAgency }) {
  const body = {};
  for (const field of FIELDS) {
    if (form[field] === saved[field]) continue;
    if (!hasAgency && (AGENCY_FIELDS.has(field) || (field === 'plannedPayment' && form[field] === 'AGENCY'))) continue;
    body[field] = orNull(form[field]);
  }
  return body;
}

/**
 * Pazar bölümü seçilmediyse sistemin yazacağı bölüm ("Kendiliğinden: Walk-in").
 * @param {{ source: string, hasAgency: boolean, isGroup: boolean, isFree?: boolean }} stay
 */
export const automaticSegment = (stay) => defaultMarketSegment(stay);

/**
 * Satırda gösterilecek işaret var mı?
 * @param {{ standing?: { vipLevel: number | null, isProblem: boolean, isLoyal: boolean } | null }} row
 */
export const hasStanding = (row) => Boolean(row?.standing && (row.standing.vipLevel || row.standing.isProblem || row.standing.isLoyal));
