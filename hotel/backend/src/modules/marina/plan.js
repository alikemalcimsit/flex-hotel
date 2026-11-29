import { MARINA_MAX_BERTHS_PER_PIER, marinaContractState } from '@hotelos/hotel-contracts';
import { NotFoundError } from '../../lib/errors.js';
import { addIsoDays, assertMarina, businessToday, dayDate, fullName, isoOfDate, meters, overlapsDays, prisma } from './shared.js';

/**
 * İskele planı (modül 67; oda planının — modül 5 — marina uyarlaması): bir iskelenin bağlama yerleri satır, günler
 * sütun; her sözleşme teknenin adı, boyu ve türüyle bir şerit, arızaya / bakıma alınmış günler ayrı şerit.
 *
 * Ölçek: plan bir iskeleyi gösterir (iskele başına en fazla `MARINA_MAX_BERTHS_PER_PIER` yer, pencere en fazla 62 gün);
 * yerler, sözleşmeler ve kapatmalar üç sorguda gelir (yer başına sorgu yok).
 */

/** Pencerede görünen konaklama durumları (iptal / gelmedi şerit değildir). */
const PLAN_STATUSES = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'];

/**
 * @param {string} hotelId @param {{ from: string, days: number, pierId?: string }} query
 */
export async function getPlan(hotelId, { from, days, pierId }) {
  const hotel = await assertMarina(hotelId);
  const to = addIsoDays(from, days);
  const [piers, today] = await Promise.all([
    prisma.marinaPier.findMany({ where: { hotelId }, select: { id: true, code: true, name: true }, orderBy: [{ code: 'asc' }], take: 200 }),
    businessToday(hotelId),
  ]);
  if (piers.length === 0) return { from, to, days, today, piers: [], pier: null, berths: [], summary: { berths: 0, berthed: 0, blocked: 0, free: 0 }, currency: hotel.currency };
  const pier = pierId ? piers.find((row) => row.id === pierId) : piers[0];
  if (!pier) throw new NotFoundError('İskele bulunamadı');

  const berths = await prisma.marinaBerth.findMany({
    where: { hotelId, pierId: pier.id, room: { deletedAt: null } },
    select: {
      roomId: true,
      maxLength: true,
      maxBeam: true,
      maxDraft: true,
      powerAmps: true,
      hasWater: true,
      room: { select: { number: true, roomTypeId: true, roomType: { select: { name: true } } } },
    },
    orderBy: [{ sortKey: 'asc' }],
    take: MARINA_MAX_BERTHS_PER_PIER,
  });
  const ids = berths.map((berth) => berth.roomId);
  const [stays, blocks, berthedRows, blockedRows] = await Promise.all([
    prisma.reservation.findMany({
      where: { hotelId, roomId: { in: ids }, status: { in: PLAN_STATUSES }, ...overlapsDays(from, to) },
      select: {
        id: true,
        roomId: true,
        status: true,
        checkIn: true,
        checkOut: true,
        guest: { select: { firstName: true, lastName: true } },
        marinaContract: { select: { id: true, kind: true, boat: { select: { id: true, name: true, length: true, type: true } } } },
      },
      orderBy: [{ checkIn: 'asc' }],
      take: ids.length * (days + 1),
    }),
    prisma.roomBlock.findMany({
      where: { hotelId, roomId: { in: ids }, startDate: { lt: dayDate(to) }, OR: [{ endDate: null }, { endDate: { gt: dayDate(from) } }] },
      select: { id: true, roomId: true, type: true, startDate: true, endDate: true, reason: true },
      take: ids.length * 10,
    }),
    // Bugünün özeti pencereden bağımsız: yerdeki (bağlı) tekneler.
    prisma.reservation.findMany({ where: { hotelId, roomId: { in: ids }, status: 'CHECKED_IN' }, select: { roomId: true }, take: ids.length * 2 }),
    prisma.roomBlock.findMany({
      where: { hotelId, roomId: { in: ids }, startDate: { lt: dayDate(addIsoDays(today, 1)) }, OR: [{ endDate: null }, { endDate: { gt: dayDate(today) } }] },
      select: { roomId: true },
      take: ids.length * 2,
    }),
  ]);

  /** @type {Map<string, any[]>} */
  const segments = new Map(ids.map((id) => [id, []]));
  for (const stay of stays) {
    const contract = stay.marinaContract;
    segments.get(stay.roomId).push({
      kind: 'STAY',
      reservationId: stay.id,
      contractId: contract?.id ?? null,
      contractKind: contract?.kind ?? null,
      boatId: contract?.boat.id ?? null,
      boatName: contract?.boat.name ?? fullName(stay.guest),
      boatLength: contract ? meters(contract.boat.length) : null,
      boatType: contract?.boat.type ?? null,
      owner: fullName(stay.guest),
      state: marinaContractState(stay.status),
      start: isoOfDate(stay.checkIn),
      end: isoOfDate(stay.checkOut),
    });
  }
  for (const block of blocks) {
    segments.get(block.roomId).push({
      kind: 'BLOCK',
      blockId: block.id,
      blockType: block.type,
      reason: block.reason,
      start: isoOfDate(block.startDate),
      end: block.endDate ? isoOfDate(block.endDate) : null,
    });
  }
  const berthedToday = new Set(berthedRows.map((row) => row.roomId));
  const blockedToday = new Set(blockedRows.map((row) => row.roomId).filter((id) => !berthedToday.has(id)));
  return {
    from,
    to,
    days,
    today,
    piers,
    pier,
    berths: berths.map((berth) => ({
      id: berth.roomId,
      number: berth.room.number,
      roomTypeName: berth.room.roomType.name,
      maxLength: meters(berth.maxLength),
      maxBeam: meters(berth.maxBeam),
      maxDraft: meters(berth.maxDraft),
      powerAmps: berth.powerAmps,
      hasWater: berth.hasWater,
      segments: segments.get(berth.roomId),
    })),
    summary: { berths: berths.length, berthed: berthedToday.size, blocked: blockedToday.size, free: berths.length - berthedToday.size - blockedToday.size },
    currency: hotel.currency,
  };
}
