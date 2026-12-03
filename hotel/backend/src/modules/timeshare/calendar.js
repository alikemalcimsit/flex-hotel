import { timeshareWeekDates, timeshareWeeksInYear } from '@hotelos/hotel-contracts';
import { assertTimeshare, dayDate, fullName, isoOfDate, loadTimeshareSettings, prisma, shareCovers } from './shared.js';

/**
 * Hak sahipliği takvimi (modül 66): satır = daire, sütun = yılın devremülk haftaları (52 / 53). Hücre:
 * - `OWNER` malik kullanımı (rezervasyonlu), `RENTAL` kiralama havuzu, `BLOCKED` aidat borcu, `CONFLICT` açılamadı,
 *   `PENDING` hissesi var ama henüz dağıtılmadı, `POINTS` puanla konaklama, `SOLD` otelin sattığı (hissesiz ya da havuzdaki
 *   haftada misafir), `FREE` boş.
 * - Takasla yer değiştirmiş kullanımda `swapped`; hücrenin sahibi kullanımın hissesinin malikidir (tapu başka dairede olabilir).
 */

/** @param {string} hotelId @param {number} year */
export async function rightsCalendar(hotelId, year) {
  await assertTimeshare(hotelId);
  const settings = await loadTimeshareSettings(prisma, hotelId);
  const count = timeshareWeeksInYear(year, settings.weekStartDay);
  const weeks = Array.from({ length: count }, (_, index) => ({ week: index + 1, ...timeshareWeekDates(year, index + 1, settings.weekStartDay), season: settings.weekSeasons[index] }));
  const from = weeks[0].checkIn;
  const to = weeks[count - 1].checkOut;
  const [rooms, shares, usages, stays] = await Promise.all([
    prisma.room.findMany({ where: { hotelId, deletedAt: null }, orderBy: { number: 'asc' }, select: { id: true, number: true, roomType: { select: { id: true, name: true } } } }),
    prisma.timeshareShare.findMany({ where: { hotelId, startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] }, select: { id: true, roomId: true, weekNumber: true, season: true, startYear: true, endYear: true, owner: { select: { id: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } } }),
    prisma.timeshareUsage.findMany({ where: { hotelId, year }, select: { id: true, shareId: true, status: true, roomId: true, weekNumber: true, swapId: true, reservationId: true, message: true, share: { select: { owner: { select: { id: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } } } } }),
    prisma.reservation.findMany({
      where: { hotelId, deletedAt: null, roomId: { not: null }, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] }, checkIn: { lt: dayDate(to) }, checkOut: { gt: dayDate(from) } },
      select: { id: true, roomId: true, checkIn: true, checkOut: true, guest: { select: { firstName: true, lastName: true } }, timesharePointsBooking: { select: { id: true } } },
    }),
  ]);
  const cellKey = (roomId, week) => `${roomId}|${week}`;
  const cells = new Map();
  const owner = (row) => ({ ownerId: row.id, ownerNo: row.ownerNo, owner: fullName(row.guest) });
  for (const share of shares) {
    if (!shareCovers(share, year) || share.weekNumber > count) continue;
    cells.set(cellKey(share.roomId, share.weekNumber), { kind: 'PENDING', shareId: share.id, season: share.season, ...owner(share.owner) });
  }
  // Kullanımlar hisse hücresinin üstüne yazılır (takasta başka daire / hafta).
  const usageReservations = new Set();
  for (const usage of usages) {
    if (usage.status === 'SKIPPED') continue;
    if (usage.reservationId) usageReservations.add(usage.reservationId);
    const kind = { RESERVED: 'OWNER', RENTAL: 'RENTAL', BLOCKED: 'BLOCKED', CONFLICT: 'CONFLICT' }[usage.status];
    cells.set(cellKey(usage.roomId, usage.weekNumber), { kind, usageId: usage.id, swapped: Boolean(usage.swapId), message: usage.message, reservationId: usage.reservationId, ...owner(usage.share.owner) });
  }
  for (const stay of stays) {
    if (usageReservations.has(stay.id)) continue;
    const checkIn = isoOfDate(stay.checkIn);
    const checkOut = isoOfDate(stay.checkOut);
    for (const week of weeks) {
      if (!(checkIn < week.checkOut && checkOut > week.checkIn)) continue;
      const key = cellKey(stay.roomId, week.week);
      const current = cells.get(key);
      const guest = fullName(stay.guest);
      if (stay.timesharePointsBooking) cells.set(key, { kind: 'POINTS', reservationId: stay.id, guest });
      else if (!current) cells.set(key, { kind: 'SOLD', reservationId: stay.id, guest });
      else if (current.kind === 'RENTAL') cells.set(key, { ...current, soldTo: guest });
    }
  }
  return {
    year,
    weekStartDay: settings.weekStartDay,
    weeks,
    rows: rooms.map((room) => ({ roomId: room.id, number: room.number, roomType: room.roomType, cells: weeks.map((week) => ({ week: week.week, ...(cells.get(cellKey(room.id, week.week)) ?? { kind: 'FREE' }) })) })),
  };
}
