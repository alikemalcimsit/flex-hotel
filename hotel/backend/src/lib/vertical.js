import { calendarDateInTimeZone, toIsoDay } from '@hotelos/core';
import { HOTEL_VERTICAL_LABELS } from '@hotelos/hotel-contracts';
import { getHotelSettings } from '../modules/settings/service.js';
import { getBusinessDate } from './business-date.js';
import { ConflictError, ValidationError } from './errors.js';

/**
 * Dikey paketlerin (yurt — modül 65, marina — modül 67, …) ortak yardımcıları: tür denetimi, otelin günü, gün ve para
 * metni, metin anahtarlı imleç.
 */

/**
 * Tesis bu türde değilse 409. Otel kaydı ayar önbelleğinden okunur (ayar kaydedilince tazelenir).
 * @param {string} hotelId @param {string} vertical @param {string} code hata kodu (ör. `NOT_DORMITORY`)
 */
export async function assertVertical(hotelId, vertical, code) {
  const hotel = await getHotelSettings(hotelId);
  if (hotel.vertical !== vertical) {
    throw new ConflictError(`Bu tesis ${(HOTEL_VERTICAL_LABELS[vertical] ?? vertical).toLocaleLowerCase('tr')} olarak tanımlı değil (Ayarlar → Otel bilgileri → Tesis türü).`, code);
  }
  return hotel;
}

/**
 * Otelin takvim günü (saat diliminde): vadeler, sayaç ve uyarılar takvimle işler, gün kapanışını beklemez.
 * @param {{ timezone: string }} hotel @param {Date} [now]
 */
export function calendarToday(hotel, now = new Date()) {
  return toIsoDay(calendarDateInTimeZone(hotel.timezone, now));
}

/** Otelin iş günü (gün kapanışına göre): rezervasyonun giriş günü bundan önce olamaz (çekirdeğin kuralı). */
export async function businessToday(hotelId) {
  return toIsoDay(await getBusinessDate(hotelId));
}

/** "YYYY-AA-GG" → `@db.Date` alanına yazılacak an. */
export const dayDate = (isoDay) => new Date(`${isoDay}T00:00:00.000Z`);

/** "YYYY-AA-GG" + n gün. */
export function addIsoDays(isoDay, days) {
  const date = dayDate(isoDay);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Konaklaması [from, to) gecelerinden biriyle çakışan rezervasyon süzgeci. Rezervasyonun giriş / çıkışı SAATLİDİR
 * (gün + otelin giriş / çıkış saati): gün sınırı gün başlarıyla kurulur, yoksa `to` günü giren ya da `from` günü çıkan
 * (art arda) konaklama yanlışlıkla çakışır.
 * @param {string} from ilk gece @param {string} to çıkış günü
 */
export function overlapsDays(from, to) {
  return { checkIn: { lt: dayDate(to) }, checkOut: { gte: dayDate(addIsoDays(from, 1)) } };
}

/**
 * O günün gecesini kapsayan rezervasyon süzgeci (giriş günü ≤ gün < çıkış günü).
 * @param {string} day
 */
export function coversDay(day) {
  return overlapsDays(day, addIsoDays(day, 1));
}
/** `@db.Date` alanı → "YYYY-AA-GG". */
export const isoOfDate = (date) => date.toISOString().slice(0, 10);
/** Prisma Decimal → "1234.50" (boşsa `null`). */
export const money = (value) => (value === null || value === undefined ? null : value.toFixed(2));
/** Kişinin adı (misafir kartından). */
export const fullName = (guest) => `${guest.firstName} ${guest.lastName}`.trim();

/**
 * Metin anahtarına göre sıralı listelerin imleci (`anahtar|id`): anahtar tekil değil, id eşitliği bozar.
 * @param {string} key @param {string} id
 */
export function encodeKeyCursor(key, id) {
  return Buffer.from(JSON.stringify([key, id])).toString('base64url');
}

/**
 * @param {string | undefined} cursor
 * @returns {{ key: string, id: string } | null}
 */
export function decodeKeyCursor(cursor) {
  if (!cursor) return null;
  try {
    const [key, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof key !== 'string' || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('bozuk');
    return { key, id };
  } catch {
    throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  }
}
