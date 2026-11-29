import { DORM_DEFAULT_SETTINGS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { assertVertical, isoOfDate } from '../../lib/vertical.js';

/**
 * Öğrenci yurdunun (modül 65) ortak parçaları: tür denetimi, ayar, olay. Genel yardımcılar (otelin günü, gün ve para
 * metni, imleç) dikey paketlerin ortak `lib/vertical.js`'inden.
 *
 * Not: `prisma` silinmiş kayıtları yalnız ÜST DÜZEY sorguda süzer; `include` / ilişki süzgecinde silinmişler görünür.
 * Yatak (`Room`) ve yurt odası (`DormRoom`) ilişkilerinde `deletedAt: null` elle yazılır.
 */

export { prisma };
export {
  businessToday,
  calendarToday,
  dayDate,
  decodeKeyCursor,
  encodeKeyCursor,
  fullName,
  isoOfDate,
  money,
} from '../../lib/vertical.js';

/** Zamanlanmış işlerin aktörü (denetim kaydında görünür). */
export const DORM_SYSTEM_ACTOR = 'system:dormitory';

/**
 * Tesis yurt değilse 409 `NOT_DORMITORY`.
 * @param {string} hotelId
 */
export function assertDormitory(hotelId) {
  return assertVertical(hotelId, 'DORMITORY', 'NOT_DORMITORY');
}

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
