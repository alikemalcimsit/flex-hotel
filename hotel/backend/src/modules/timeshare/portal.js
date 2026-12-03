import { TIMESHARE_SWAP_OPEN_STATUSES, timesharePointsAvailable, timeshareUsesPoints } from '@hotelos/hotel-contracts';
import { pointBuckets } from './points.js';
import { businessToday, isoOfDate, loadTimeshareSettings, money, ownerDuesState, prisma } from './shared.js';

/**
 * Misafir portalındaki "Devremülk haklarım" kartı (modül 66, salt okunur): rezervasyonun misafiri malikse hisseleri, bu ve gelecek
 * yılın haftaları (rezervasyon / kiralama / engel), puan bakiyesi (puan modunda), aidat borcu ve açık takas talepleri.
 * Devremülk olmayan tesiste ya da malik olmayan misafirde `null`.
 * @param {string} hotelId @param {string} guestId
 */
export async function portalTimeshare(hotelId, guestId) {
  const owner = await prisma.timeshareOwner.findFirst({ where: { hotelId, guestId, hotel: { vertical: 'TIMESHARE' } }, select: { id: true, ownerNo: true } });
  if (!owner) return null;
  const today = await businessToday(hotelId);
  const year = Number(today.slice(0, 4));
  const [settings, shares, buckets, dues] = await Promise.all([
    loadTimeshareSettings(prisma, hotelId),
    prisma.timeshareShare.findMany({
      where: { hotelId, ownerId: owner.id, OR: [{ endYear: null }, { endYear: { gte: year } }] },
      orderBy: { weekNumber: 'asc' },
      select: { id: true, weekNumber: true, season: true, room: { select: { number: true } }, usages: { where: { year: { in: [year, year + 1] } }, orderBy: { year: 'asc' }, select: { id: true, year: true, status: true, weekNumber: true, checkIn: true, checkOut: true, ownerShare: true, room: { select: { number: true } } } } },
    }),
    pointBuckets(prisma, hotelId, owner.id),
    ownerDuesState(prisma, hotelId, owner.id, today),
  ]);
  const usageIds = shares.flatMap((share) => share.usages.map((usage) => usage.id));
  const openSwaps = usageIds.length ? await prisma.timeshareSwap.count({ where: { hotelId, status: { in: [...TIMESHARE_SWAP_OPEN_STATUSES] }, OR: [{ usageId: { in: usageIds } }, { counterpartUsageId: { in: usageIds } }] } }) : 0;
  return {
    ownerNo: owner.ownerNo,
    shares: shares.map((share) => ({
      unit: share.room.number,
      weekNumber: share.weekNumber,
      season: share.season,
      usages: share.usages.map((usage) => ({ year: usage.year, status: usage.status, unit: usage.room.number, weekNumber: usage.weekNumber, checkIn: usage.checkIn ? isoOfDate(usage.checkIn) : null, checkOut: usage.checkOut ? isoOfDate(usage.checkOut) : null, ownerShare: money(usage.ownerShare) })),
    })),
    points: timeshareUsesPoints(settings.mode) ? { available: timesharePointsAvailable(buckets, today, settings.pointsValidityYears) } : null,
    dues: { balance: dues.balance, open: dues.open, overdue: dues.overdue },
    openSwaps,
  };
}
