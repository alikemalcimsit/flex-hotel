import { calendarDateInTimeZone, toIsoDay } from '@hotelos/core';
import { DORM_DEFAULT_SETTINGS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { ConflictError, ValidationError } from '../../lib/errors.js';
import { getHotelSettings } from '../settings/service.js';

/**
 * Öğrenci yurdunun (modül 65) ortak parçaları: tür denetimi, otelin bugünü, ayar, imleç, para metni.
 *
 * Not: `prisma` silinmiş kayıtları yalnız ÜST DÜZEY sorguda süzer; `include` / ilişki süzgecinde silinmişler görünür.
 * Yatak (`Room`) ve yurt odası (`DormRoom`) ilişkilerinde `deletedAt: null` elle yazılır.
 */

export { prisma };

/** Zamanlanmış işlerin aktörü (denetim kaydında görünür). */
export const DORM_SYSTEM_ACTOR = 'system:dormitory';

/**
 * Tesis yurt değilse 409. Otel kaydı ayar önbelleğinden okunur (ayar kaydedilince tazelenir).
 * @param {string} hotelId
 */
export async function assertDormitory(hotelId) {
  const hotel = await getHotelSettings(hotelId);
  if (hotel.vertical !== 'DORMITORY') {
    throw new ConflictError('Bu tesis öğrenci yurdu olarak tanımlı değil (Ayarlar → Otel bilgileri → Tesis türü).', 'NOT_DORMITORY');
  }
  return hotel;
}

/**
 * Otelin takvim günü (saat diliminde): taksit vadesi ve yoklama takvimle işler, gün kapanışını beklemez.
 * @param {{ timezone: string }} hotel @param {Date} [now]
 */
export function calendarToday(hotel, now = new Date()) {
  return toIsoDay(calendarDateInTimeZone(hotel.timezone, now));
}

/**
 * Otelin iş günü (gün kapanışına göre): rezervasyonun giriş günü bundan önce olamaz (çekirdeğin kuralı).
 * @param {string} hotelId
 */
export async function businessToday(hotelId) {
  return toIsoDay(await getBusinessDate(hotelId));
}

/** "YYYY-AA-GG" → `@db.Date` alanına yazılacak an. */
export const dayDate = (isoDay) => new Date(`${isoDay}T00:00:00.000Z`);
/** `@db.Date` alanı → "YYYY-AA-GG". */
export const isoOfDate = (date) => date.toISOString().slice(0, 10);
/** Prisma Decimal → "1234.50". */
export const money = (value) => (value === null || value === undefined ? null : value.toFixed(2));

/**
 * Ayar (satır yoksa varsayılan).
 * @param {any} client @param {string} hotelId
 */
export async function loadDormSettings(client, hotelId) {
  const row = await client.dormSettings.findFirst({ where: { hotelId } });
  if (!row) return { ...DORM_DEFAULT_SETTINGS, lastCurfewAt: null, lastOverdueDay: null, updatedAt: null, updatedBy: null };
  return {
    curfewTime: row.curfewTime,
    lateGraceMinutes: row.lateGraceMinutes,
    curfewAlert: row.curfewAlert,
    overdueAlert: row.overdueAlert,
    lastCurfewAt: row.lastCurfewAt,
    lastOverdueDay: row.lastOverdueDay ? isoOfDate(row.lastOverdueDay) : null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

/**
 * Yurt ekranlarını tazeleyen olay (`dormitory.changed` kanalı).
 * @param {Function} stage @param {string} hotelId @param {string} area @param {string | null} [entityId]
 */
export function stageDormChange(stage, hotelId, area, entityId = null) {
  return stage('dormitory.changed', { hotelId, area, entityId });
}

/* ─────────────── Anahtarla sıralı listelerin imleci ─────────────── */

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

/** Kişinin adı (misafir kartından). */
export const fullName = (guest) => `${guest.firstName} ${guest.lastName}`.trim();
