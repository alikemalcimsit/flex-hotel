import { randomUUID } from 'node:crypto';

/**
 * Demo: paylaşımlı oda (paket C) — gelecek kongrede ikişer kişilik odalar, içeride aynı odada kalan iki misafir ve oda
 * arkadaşı bugün gelecek bir misafir.
 *
 * Kayıtlar ekranın kullandığı servislerle açılır; kongre grubu `demo-checkout.mjs` ile açıldığı için ondan sonra çalışır.
 */

/** Kongre katılımcısı (soyadı) → oda arkadaşı. */
const CONGRESS_MATES = Object.freeze({ Tekin: ['Dr. Murat', 'Ergin'], 'Sönmez': ['Dr. Selda', 'Kurt'], 'Aydın': ['Dr. Onur', 'Bilgin'] });
const IN_HOUSE_MATE = Object.freeze({ firstName: 'Kim', lastName: 'Lehmann', nationality: 'DE', idNumber: 'C4F7K21M9' });
const ARRIVING_MATE = Object.freeze({ firstName: 'Deniz', lastName: 'Aydoğan', nationality: 'TR' });
const DAY_MS = 86_400_000;

/**
 * @param {{ prisma: any, core: any, contracts: any, hotelId: string, today: string, actor: string, codePrefix: string }} input
 * @returns {Promise<{ congress: number, inHouse: string | null, arriving: string | null }>}
 */
export async function seedRoomShareDemo({ prisma, core, contracts, hotelId, today, actor, codePrefix }) {
  const share = await import('../src/modules/reservations/share.js');
  const frontDesk = await import('../src/modules/front-desk/service.js');
  const as = (fn) => core.runWithContext({ correlationId: randomUUID(), actor }, fn);
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  let serial = 0;

  /** Oda arkadaşını ekler; demo kaydı kod önekinden ve misafir etiketinden tanınır. */
  const addMate = async (hostId, { firstName, lastName, nationality }, { from, to }) => {
    const host = await prisma.reservation.findUnique({ where: { id: hostId }, select: { updatedAt: true } });
    const { reservation } = await as(() =>
      share.addSharer(hotelId, hostId, contracts.createSharerSchema.parse({
        guest: { firstName, lastName, nationality }, forceNewGuest: true, checkIn: from, checkOut: to, priceMode: 'EQUAL', requestId: randomUUID(), expectedUpdatedAt: host.updatedAt,
      })),
    );
    serial += 1;
    await prisma.reservation.update({ where: { id: reservation.id }, data: { confirmationCode: `${codePrefix}P${String(serial).padStart(5, '0')}` } });
    await prisma.guest.update({ where: { id: reservation.guest.id }, data: { tags: ['demo'] } });
    return reservation.id;
  };
  const stayOf = (row) => ({ from: core.toIsoDay(row.checkIn), to: core.toIsoDay(row.checkOut) });

  // ── Kongre: tek kişilik satılan odalara ikinci katılımcı ──
  const participants = await prisma.reservation.findMany({
    where: { hotelId, status: 'CONFIRMED', adults: 1, group: { code: `${codePrefix}GRP2` }, guest: { lastName: { in: Object.keys(CONGRESS_MATES) } } },
    orderBy: { confirmationCode: 'asc' },
    select: { id: true, checkIn: true, checkOut: true, guest: { select: { lastName: true } } },
  });
  for (const row of participants) {
    const [firstName, lastName] = CONGRESS_MATES[row.guest.lastName];
    await addMate(row.id, { firstName, lastName, nationality: 'TR' }, stayOf(row));
  }

  // ── İçeride: fiyatı bölünebilen (paketsiz, promosyonsuz), en az iki gecesi kalan ve odasında yatak boş konaklamalar ──
  const stays = await prisma.reservation.findMany({
    where: {
      hotelId, status: 'CHECKED_IN', confirmationCode: { startsWith: codePrefix }, groupId: null, agencyId: null, packageId: null, promotionId: null, shareId: null,
      roomId: { not: null }, checkOut: { gte: new Date(todayDate.getTime() + 2 * DAY_MS) },
    },
    orderBy: [{ adults: 'asc' }, { children: 'asc' }, { confirmationCode: 'asc' }],
    select: { id: true, checkOut: true, adults: true, room: { select: { number: true, roomType: { select: { capacityAdults: true } } } } },
  });
  const [together, waiting] = stays.filter((row) => row.adults < row.room.roomType.capacityAdults);
  let inHouse = null;
  if (together) {
    const mateId = await addMate(together.id, IN_HOUSE_MATE, { from: today, to: core.toIsoDay(together.checkOut) });
    const mate = await prisma.reservation.findUnique({ where: { id: mateId }, select: { updatedAt: true } });
    await as(() =>
      frontDesk.checkIn(hotelId, mateId, contracts.checkInSchema.parse({
        expectedUpdatedAt: mate.updatedAt, guest: { idType: 'PASSPORT', idNumber: IN_HOUSE_MATE.idNumber, nationality: IN_HOUSE_MATE.nationality }, waiveEarlyFee: true, acceptRoomNotReady: true,
      })),
    );
    inHouse = together.room.number;
  }
  if (waiting) await addMate(waiting.id, ARRIVING_MATE, { from: today, to: core.toIsoDay(waiting.checkOut) });
  return { congress: participants.length, inHouse, arriving: waiting?.room.number ?? null };
}
