import { MARINA_DEFAULT_SETTINGS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { assertVertical, coversDay, isoOfDate } from '../../lib/vertical.js';
import { postSpecs } from '../folios/posting.js';
import { getActiveTaxes } from '../settings/service.js';

/**
 * Marinanın (modül 67) ortak parçaları: tür denetimi, ayar, olay, sözleşmenin folyosuna kalem yazma.
 *
 * Not: `prisma` silinmiş kayıtları yalnız ÜST DÜZEY sorguda süzer; ilişki süzgecinde (`include`, `some`, `none`)
 * silinmiş bağlama yeri / oda / tekne elle dışarıda bırakılır.
 */

export { prisma };
export {
  addIsoDays,
  businessToday,
  calendarToday,
  coversDay,
  dayDate,
  decodeKeyCursor,
  encodeKeyCursor,
  fullName,
  isoOfDate,
  money,
  overlapsDays,
} from '../../lib/vertical.js';

/** Zamanlanmış işlerin aktörü. */
export const MARINA_SYSTEM_ACTOR = 'system:marina';

/** Bağlama yerinde "süren ya da gelecek" sayılan rezervasyon durumları. */
export const LIVE_STATUSES = Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

/**
 * Tesis marina değilse 409 `NOT_MARINA`.
 * @param {string} hotelId
 */
export function assertMarina(hotelId) {
  return assertVertical(hotelId, 'MARINA', 'NOT_MARINA');
}

/**
 * Ayar (satır yoksa varsayılan).
 * @param {any} client @param {string} hotelId
 */
export async function loadMarinaSettings(client, hotelId) {
  const row = await client.marinaSettings.findFirst({ where: { hotelId } });
  if (!row) return { ...MARINA_DEFAULT_SETTINGS, lastAlertDay: null, updatedAt: null, updatedBy: null };
  return {
    electricityPrice: row.electricityPrice.toFixed(4),
    waterPrice: row.waterPrice.toFixed(4),
    lengthRounding: row.lengthRounding,
    expiryAlertDays: row.expiryAlertDays,
    lastAlertDay: row.lastAlertDay ? isoOfDate(row.lastAlertDay) : null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

/**
 * Marina ekranlarını tazeleyen olay (`marina.changed` kanalı).
 * @param {Function} stage @param {string} hotelId @param {string} area @param {string | null} [entityId]
 */
export function stageMarinaChange(stage, hotelId, area, entityId = null) {
  return stage('marina.changed', { hotelId, area, entityId });
}

/** Ölçü (Decimal) → "12.40". */
export const meters = (value) => (value === null || value === undefined ? null : value.toFixed(2));

/**
 * Sözleşmenin (rezervasyonun) folyosuna marina kalemi yazar (sayaç, kara hizmeti) — çağıranın transaction'ında.
 * Çekirdeğin kuralı: rezervasyon kilitlenir, kalem yönlendirmeye göre açık folyoya, açık folyo yoksa yenisine. Ayrılmış
 * teknenin yalnız açık folyosu varsa yazılır (kapalı folyoya yeni folyo açılmaz); iptal edilmiş sözleşmeye yazılmaz.
 *
 * @param {any} tx @param {Function} stage @param {string} hotelId
 * @param {{ reservationId: string, description: string, amount: string, serviceDate: string, sourceKey: string }} charge
 * @returns {Promise<string>} folyo kaleminin kimliği
 */
export async function postMarinaCharge(tx, stage, hotelId, { reservationId, description, amount, serviceDate, sourceKey }) {
  await lockReservations(tx, hotelId, [reservationId]);
  const stay = await tx.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, guestId: true, currency: true, status: true } });
  if (!stay || ['CANCELLED', 'NO_SHOW'].includes(stay.status)) throw new ConflictError('Sözleşme iptal edilmiş; kalem yazılamaz', 'CONTRACT_CANCELLED');
  if (stay.status === 'CHECKED_OUT' && (await tx.folio.count({ where: { hotelId, reservationId, status: 'OPEN' } })) === 0) {
    throw new ConflictError('Tekne ayrıldı ve folyosu kapalı; folyoyu yeniden açıp kalemi elle işleyin.', 'FOLIO_CLOSED');
  }
  const taxes = await getActiveTaxes(hotelId);
  const { items } = await postSpecs(tx, stage, {
    hotelId,
    specs: [{ reservationId, type: 'OTHER', taxCategory: 'OTHER', description: description.slice(0, 200), amount, quantity: 1, serviceDate, source: 'MARINA', sourceKey }],
    stays: new Map([[stay.id, { id: stay.id, guestId: stay.guestId, currency: stay.currency }]]),
    taxes,
  });
  if (!items[0]) throw new ConflictError('Bu işlem için kalem zaten yazılmış', 'ALREADY_POSTED');
  return items[0].id;
}

/**
 * Bağlama yerinde bağlı (`CHECKED_IN`) teknenin sözleşmesi: sayaç tüketimi yerdeki tekneye yazılır. Gelmemiş
 * sözleşmeye yazılmaz (tekne yokken tüketilen onun değildir).
 * @param {any} client @param {string} hotelId @param {string} berthId
 */
export async function berthedContract(client, hotelId, berthId) {
  return client.reservation.findFirst({
    where: { hotelId, roomId: berthId, status: 'CHECKED_IN', marinaContract: { isNot: null } },
    select: { id: true, status: true, marinaContract: { select: { id: true, boatId: true, boat: { select: { name: true } } } } },
    orderBy: [{ checkIn: 'asc' }],
  });
}

/**
 * Teknenin o gün geçerli sözleşmesi (kara hizmeti onun folyosuna yazılır): önce bağlı, yoksa o günün gecesini kapsayan
 * gelmemiş sözleşme.
 * @param {any} client @param {string} hotelId @param {string} boatId @param {string} day
 */
export async function liveContractOfBoat(client, hotelId, boatId, day) {
  const rows = await client.marinaContract.findMany({
    where: {
      hotelId,
      boatId,
      reservation: { deletedAt: null, OR: [{ status: 'CHECKED_IN' }, { status: { in: ['PENDING', 'CONFIRMED'] }, ...coversDay(day) }] },
    },
    select: { id: true, reservationId: true, billedLength: true, reservation: { select: { status: true, room: { select: { number: true } } } } },
    orderBy: [{ createdAt: 'desc' }],
    take: 3,
  });
  return rows.find((row) => row.reservation.status === 'CHECKED_IN') ?? rows[0] ?? null;
}
