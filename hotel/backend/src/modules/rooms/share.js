import { MAX_ROOM_SHARERS, peakParty } from '@hotelos/hotel-contracts';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { SQL_NOW } from '../../lib/sql-time.js';
import { INVENTORY_CONSUMING_STATUSES, STAYED_STATUSES, fitsCapacity } from './rules.js';

/**
 * Oda paylaşımı (107, paket C) — çekirdek: aynı `shareId`'yi taşıyan rezervasyonlar aynı odada kalır.
 *
 * Değişmezler:
 * - Açık (bekleyen, onaylı, içerideki) üyelerin oda tipi ve odası aynıdır; biri taşınırsa hepsi taşınır ya da taşınan
 *   paylaşımdan ayrılır.
 * - Odayı her gece **bir** üye sayar (`ReservationNight.shared = false`); diğerlerinin gecesi tutarıyla gelire girer ama
 *   satılan oda sayısına girmez. Üyelerden biri değişince `syncShareNights` yeniden hesaplar.
 * - Üyelerden birini değiştiren her işlem bütün üyeleri kilitler (`lockWithSharers`): iki üyenin çıkışı aynı anda
 *   işlenirken geceler birbirinin eski hâliyle hesaplanmasın.
 */

export const SHARER_SELECT = Object.freeze({
  id: true,
  shareId: true,
  status: true,
  confirmationCode: true,
  roomTypeId: true,
  roomId: true,
  checkIn: true,
  checkOut: true,
  roomSince: true,
  adults: true,
  children: true,
  guest: { select: { id: true, firstName: true, lastName: true } },
});

/**
 * Rezervasyonların kapladığı oda sayısı: aynı odayı paylaşanlar bir oda sayılır.
 * @param {Array<{ shareId?: string | null }>} rows
 */
export const countRooms = (rows) => rows.filter((row) => !row.shareId).length + new Set(rows.map((row) => row.shareId).filter(Boolean)).size;

/** @param {{ guest: { firstName: string, lastName: string } }} row */
export const sharerName = (row) => `${row.guest.firstName} ${row.guest.lastName}`.trim();

/** Paylaşımdaki bütün rezervasyonlar (kendileri dahil; paylaşım yoksa boş). @param {any} tx @param {string} hotelId @param {string[]} reservationIds @returns {Promise<string[]>} */
async function shareMemberIds(tx, hotelId, reservationIds) {
  const rows = await tx.$queryRaw`
    SELECT m."id" FROM "Reservation" r JOIN "Reservation" m ON m."shareId" = r."shareId" AND m."hotelId" = r."hotelId"
    WHERE r."id" = ANY(${reservationIds}::text[]) AND r."hotelId" = ${hotelId} AND m."deletedAt" IS NULL`;
  return rows.map((row) => row.id);
}

/**
 * Rezervasyonları oda arkadaşlarıyla birlikte kilitler. Kilit beklenirken paylaşıma katılan olduysa o da kilitlenir.
 * @param {any} tx @param {string} hotelId @param {string | string[]} reservationIds
 */
export async function lockWithSharers(tx, hotelId, reservationIds) {
  const wanted = [reservationIds].flat();
  const locked = await lockReservations(tx, hotelId, [...wanted, ...(await shareMemberIds(tx, hotelId, wanted))]);
  if (wanted.some((id) => !locked.has(id))) throw new NotFoundError('Rezervasyon bulunamadı');
  const late = (await shareMemberIds(tx, hotelId, wanted)).filter((id) => !locked.has(id));
  if (late.length) await lockReservations(tx, hotelId, late);
}

/**
 * Paylaşımın sığması gereken yer: oda verilmişse o odanın tipi, verilmemişse satılan tip.
 * @param {any} client @param {string} hotelId @param {{ roomId: string | null, roomTypeId: string }} stay
 * @returns {Promise<{ label: string, capacityAdults: number, capacityChildren: number }>}
 */
export async function shareCapacity(client, hotelId, { roomId, roomTypeId }) {
  const limits = { capacityAdults: true, capacityChildren: true };
  if (roomId) {
    const room = await client.room.findFirst({ where: { id: roomId, hotelId }, select: { number: true, roomType: { select: limits } } });
    if (room) return { label: `${room.number} numaralı oda`, ...room.roomType };
  }
  const type = await client.roomType.findFirst({ where: { id: roomTypeId, hotelId }, select: { name: true, ...limits } });
  if (!type) throw new NotFoundError('Oda tipi bulunamadı');
  return { label: type.name, capacityAdults: type.capacityAdults, capacityChildren: type.capacityChildren };
}

/**
 * Liste satırlarında oda arkadaşlarının adları; satırların hepsi için tek sorgu.
 * @param {any} client @param {string} hotelId @param {Array<{ id: string, shareId?: string | null }>} rows
 * @returns {Promise<(row: { id: string, shareId?: string | null }) => string[]>}
 */
export async function sharerNamesReader(client, hotelId, rows) {
  const shareIds = [...new Set(rows.map((row) => row.shareId).filter(Boolean))];
  if (shareIds.length === 0) return () => [];
  const members = await client.reservation.findMany({
    where: { hotelId, shareId: { in: shareIds }, status: { in: [...INVENTORY_CONSUMING_STATUSES] } },
    select: { id: true, shareId: true, guest: { select: { firstName: true, lastName: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return (row) => (row.shareId ? members.filter((member) => member.shareId === row.shareId && member.id !== row.id).map(sharerName) : []);
}

/**
 * Paylaşımın açık üyeleri (kendisi hariç).
 * @param {any} client @param {string} hotelId @param {{ id: string, shareId?: string | null }} reservation
 */
export async function liveSharers(client, hotelId, reservation) {
  if (!reservation.shareId) return [];
  return client.reservation.findMany({
    where: { hotelId, shareId: reservation.shareId, id: { not: reservation.id }, status: { in: [...INVENTORY_CONSUMING_STATUSES] } },
    select: SHARER_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: MAX_ROOM_SHARERS,
  });
}

/**
 * Aynı odadakiler o odaya sığıyor mu (en kalabalık gecede)?
 * @param {Array<{ checkIn: Date, checkOut: Date, adults: number, children: number }>} stays
 * @param {{ capacityAdults: number, capacityChildren: number }} roomType @param {string} roomLabel "312 numaralı oda" / "Deluxe"
 */
export function assertSharersFit(stays, roomType, roomLabel) {
  const party = peakParty(stays);
  if (fitsCapacity(party, roomType)) return;
  throw new ConflictError(
    `${roomLabel} en fazla ${roomType.capacityAdults} yetişkin, ${roomType.capacityChildren} çocuk alır; oda arkadaşlarıyla birlikte ${party.adults} yetişkin, ${party.children} çocuk oluyor.`,
    'CAPACITY_EXCEEDED',
  );
}

/**
 * Paylaşımın gecelerini yeniden işaretler: her geceyi bir üye sayar. Sıra kararlıdır (gelmiş olan, sonra ilk açılan), böylece
 * satılan oda rezervasyonlar arasında boş yere yer değiştirmez. Çağıran üyeleri kilitlemiş olmalı.
 *
 * @param {any} tx @param {string} hotelId @param {string | null | undefined} shareId
 */
export async function syncShareNights(tx, hotelId, shareId) {
  if (!shareId) return;
  await tx.$executeRaw`
    WITH ranked AS (
      SELECT n."id",
             ROW_NUMBER() OVER (
               PARTITION BY n."date"
               ORDER BY (r."status"::text = ANY(${[...STAYED_STATUSES]}::text[])) DESC, r."createdAt", r."id"
             ) > 1 AS "shared"
      FROM "ReservationNight" n
      JOIN "Reservation" r ON r."id" = n."reservationId"
      WHERE r."hotelId" = ${hotelId} AND r."shareId" = ${shareId} AND r."deletedAt" IS NULL AND n."deletedAt" IS NULL
        AND r."status"::text = ANY(${[...INVENTORY_CONSUMING_STATUSES, 'CHECKED_OUT']}::text[])
    )
    UPDATE "ReservationNight" n SET "shared" = ranked."shared", "updatedAt" = ${SQL_NOW}
    FROM ranked WHERE n."id" = ranked."id" AND n."shared" <> ranked."shared"`;
}

/**
 * Üye paylaşımdan ayrıldıktan (`shareId` boşaltıldıktan) sonra: onun geceleri kendi odasını sayar; geride tek rezervasyon
 * kaldıysa paylaşım biter.
 * @param {any} tx @param {string} hotelId @param {string} shareId @param {string} leftId
 */
export async function settleShare(tx, hotelId, shareId, leftId) {
  const rest = await tx.reservation.findMany({ where: { hotelId, shareId }, select: { id: true }, take: 2 });
  const free = [leftId];
  if (rest.length === 1) {
    await tx.reservation.update({ where: { id: rest[0].id }, data: { shareId: null }, select: { id: true } });
    free.push(rest[0].id);
  } else await syncShareNights(tx, hotelId, shareId);
  await tx.reservationNight.updateMany({ where: { hotelId, reservationId: { in: free }, shared: true }, data: { shared: false } });
}
