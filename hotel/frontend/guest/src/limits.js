/**
 * Misafir uygulamasının sınırları. Sözleşmeyle (`@hotelos/hotel-contracts`, `guest-portal.js`) aynıdır; misafir
 * paketine zod ve bütün şemalar inmesin diye burada tekrar edilir — `src/lib/guestLimits.test.js` ikisini karşılaştırır.
 */
export const PHOTO_MAX_EDGE = 1600;
export const PHOTO_MAX_BYTES = 1_500_000;
export const THUMB_MAX_EDGE = 320;
export const THUMB_MAX_BYTES = 60_000;
/** Pasaport fotoğrafının küçültme sınırları (`preparePhoto`). */
export const PHOTO_LIMITS = Object.freeze({ maxEdge: PHOTO_MAX_EDGE, maxBytes: PHOTO_MAX_BYTES, thumbEdge: THUMB_MAX_EDGE, thumbBytes: THUMB_MAX_BYTES });
export const MAX_PHOTOS_PER_PERSON = 2;
export const PHOTO_ID_TYPE = 'PASSPORT';
export const SIGNATURE_MAX_BYTES = 200_000;
export const PORTAL_LANGUAGES = Object.freeze(['tr', 'en', 'de', 'ru']);
export const PAYMENT_PREFERENCES = Object.freeze(['CARD_AT_DESK', 'CASH_AT_DESK', 'PREPAID', 'COMPANY']);
export const REQUEST_CATEGORIES = Object.freeze(['HOUSEKEEPING', 'AMENITY', 'MAINTENANCE', 'ROOM_SERVICE', 'WAKE_UP', 'TRANSPORT', 'INFORMATION', 'COMPLAINT', 'OTHER']);
/** Kişisel veri başvurusu (KVKK, 71): türler ve açıklamanın en uzun hâli. */
export const PRIVACY_REQUEST_KINDS = Object.freeze(['ACCESS', 'ERASE', 'CORRECT', 'OBJECT']);
export const PRIVACY_MESSAGE_MAX = 2000;
export const ID_TYPES = Object.freeze(['NATIONAL_ID', 'PASSPORT', 'OTHER']);
/** Online paket sipariş (42'nin public sayfası): bir siparişte en fazla kalem, bir kalemde en fazla adet. */
export const MAX_ONLINE_ORDER_LINES = 30;
export const MAX_ONLINE_LINE_QUANTITY = 99;
/** Oda servisi (41): bir siparişte en fazla kalem, aynı anda en fazla açık sipariş. */
export const MAX_ORDER_LINES = 15;
export const MAX_ACTIVE_ORDERS = 3;
/** Anket (55): açık uçlu cevabın en uzun hâli. */
export const SURVEY_TEXT_MAX = 2000;
/** Spa (57): grup dersine tek kayıtta en fazla kişi; randevu notunun en uzun hâli. */
export const SPA_MAX_ENROLL_GUESTS = 6;
export const SPA_NOTE_MAX = 500;

/**
 * Belge numarası kuralı (sözleşmedeki `identityNumberError` ile aynı): Türk vatandaşının kimlik kartında TC kimlik
 * numarası (sağlamalı), diğerlerinde 5–20 harf / rakam.
 * @param {{ idType: string, idNumber: string, nationality: string }} identity
 * @returns {null | 'TCKN' | 'FORMAT'}
 */
export function idNumberProblem({ idType, idNumber, nationality }) {
  const number = String(idNumber ?? '').toLocaleUpperCase('tr').replace(/İ/g, 'I').replace(/[\s-]/g, '');
  if (idType === 'NATIONAL_ID' && nationality === 'TR') return isValidTckn(number) ? null : 'TCKN';
  return /^[A-Z0-9]{5,20}$/.test(number) ? null : 'FORMAT';
}

/** @param {string} value */
export function isValidTckn(value) {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const digits = [...value].map(Number);
  const odd = digits[0] + digits[2] + digits[4] + digits[6] + digits[8];
  const even = digits[1] + digits[3] + digits[5] + digits[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = digits.slice(0, 10).reduce((sum, digit) => sum + digit, 0) % 10;
  return digits[9] === tenth && digits[10] === eleventh;
}
