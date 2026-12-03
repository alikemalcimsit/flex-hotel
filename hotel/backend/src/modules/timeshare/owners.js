import { currentActor } from '@hotelos/core';
import { TIMESHARE_SWAP_OPEN_STATUSES, timesharePointsAvailable, timesharePointsExpiry } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, rethrowPrismaError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { resolveGuest } from '../reservations/guests.js';
import { pointBuckets } from './points.js';
import { assertTimeshare, businessToday, ensureAccountingSettings, fullName, isoOfDate, loadTimeshareSettings, money, openOwnerAccount, ownerDuesState, prisma, stageTimeshareChange } from './shared.js';

/**
 * Malik kartı (modül 66): misafir kartı + malik carisi (aidat borcu, kiralama payı alacağı) + yıllık puan. Malik numarası tesis
 * içinde sıralı ("M-0001"). Bir misafir kartının tek malik kartı olur.
 */

const OWNER_SELECT = Object.freeze({
  id: true,
  ownerNo: true,
  annualPoints: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  guest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
  ledgerAccount: { select: { id: true, code: true, balance: true } },
  shares: { select: { id: true, endYear: true } },
});

/** @param {any} row @param {number} year */
const ownerItem = (row, year) => ({
  id: row.id,
  ownerNo: row.ownerNo,
  guestId: row.guest.id,
  name: fullName(row.guest),
  phone: row.guest.phone,
  email: row.guest.email,
  annualPoints: row.annualPoints,
  activeShares: row.shares.filter((share) => share.endYear === null || share.endYear >= year).length,
  ledgerAccount: { id: row.ledgerAccount.id, code: row.ledgerAccount.code, balance: money(row.ledgerAccount.balance) },
  notes: row.notes,
  updatedAt: row.updatedAt.toISOString(),
});

/** @param {string} hotelId @param {{ search?: string }} [query] */
export async function listOwners(hotelId, query = {}) {
  await assertTimeshare(hotelId);
  const search = query.search?.trim();
  const rows = await prisma.timeshareOwner.findMany({
    where: {
      hotelId,
      ...(search ? { OR: [{ ownerNo: { contains: search, mode: 'insensitive' } }, { guest: { lastName: { contains: search, mode: 'insensitive' } } }, { guest: { firstName: { contains: search, mode: 'insensitive' } } }] } : {}),
    },
    orderBy: { ownerNo: 'asc' },
    take: 500,
    select: OWNER_SELECT,
  });
  const year = Number((await businessToday(hotelId)).slice(0, 4));
  return rows.map((row) => ownerItem(row, year));
}

/** Malik kartı: hisseler, yılların kullanımı, puan kovaları, aidatlar (ödenmemiş kısım), takaslar, puanlı konaklamalar. @param {string} hotelId @param {string} ownerId */
export async function getOwner(hotelId, ownerId) {
  await assertTimeshare(hotelId);
  const row = await prisma.timeshareOwner.findFirst({ where: { id: ownerId, hotelId }, select: OWNER_SELECT });
  if (!row) throw new NotFoundError('Malik bulunamadı');
  const today = await businessToday(hotelId);
  const year = Number(today.slice(0, 4));
  const [settings, shares, buckets, dues, bookings, entries] = await Promise.all([
    loadTimeshareSettings(prisma, hotelId),
    prisma.timeshareShare.findMany({
      where: { hotelId, ownerId },
      orderBy: [{ startYear: 'asc' }, { weekNumber: 'asc' }],
      select: {
        id: true, weekNumber: true, season: true, deedNumber: true, startYear: true, endYear: true, annualDues: true, notes: true, updatedAt: true,
        room: { select: { id: true, number: true, roomType: { select: { name: true } } } },
        usages: { where: { year: { gte: year - 2 } }, orderBy: { year: 'asc' }, select: { id: true, year: true, status: true, weekNumber: true, checkIn: true, checkOut: true, message: true, ownerShare: true, settledAt: true, room: { select: { number: true } }, reservation: { select: { id: true, status: true, confirmationCode: true } } } },
      },
    }),
    pointBuckets(prisma, hotelId, ownerId),
    prisma.timeshareDues.findMany({ where: { hotelId, ownerId }, orderBy: { dueDate: 'desc' }, select: { id: true, period: true, amount: true, dueDate: true, share: { select: { weekNumber: true, room: { select: { number: true } } } } } }),
    prisma.timesharePointsBooking.findMany({ where: { hotelId, ownerId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, points: true, refundedPoints: true, status: true, createdAt: true, reservation: { select: { id: true, checkIn: true, checkOut: true, status: true, confirmationCode: true, room: { select: { number: true } } } } } }),
    prisma.timesharePointsEntry.findMany({ where: { hotelId, ownerId }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, kind: true, pointYear: true, points: true, note: true, createdAt: true, createdBy: true } }),
  ]);
  const usageIds = shares.flatMap((share) => share.usages.map((usage) => usage.id));
  const [state, swaps] = await Promise.all([
    ownerDuesState(prisma, hotelId, ownerId, today),
    usageIds.length ? prisma.timeshareSwap.findMany({ where: { hotelId, OR: [{ usageId: { in: usageIds } }, { counterpartUsageId: { in: usageIds } }] }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, kind: true, status: true, year: true, usageId: true, createdAt: true } }) : [],
  ]);
  return {
    ...ownerItem(row, year),
    shares: shares.map((share) => ({
      id: share.id,
      roomId: share.room.id,
      unit: share.room.number,
      roomType: share.room.roomType.name,
      weekNumber: share.weekNumber,
      season: share.season,
      deedNumber: share.deedNumber,
      startYear: share.startYear,
      endYear: share.endYear,
      annualDues: money(share.annualDues),
      notes: share.notes,
      updatedAt: share.updatedAt.toISOString(),
      usages: share.usages.map((usage) => ({
        id: usage.id,
        year: usage.year,
        status: usage.status,
        unit: usage.room.number,
        weekNumber: usage.weekNumber,
        checkIn: usage.checkIn ? isoOfDate(usage.checkIn) : null,
        checkOut: usage.checkOut ? isoOfDate(usage.checkOut) : null,
        message: usage.message,
        ownerShare: money(usage.ownerShare),
        settled: Boolean(usage.settledAt),
        reservation: usage.reservation,
      })),
    })),
    points: {
      enabled: settings.mode !== 'FIXED',
      available: timesharePointsAvailable(buckets, today, settings.pointsValidityYears),
      buckets: buckets.map((bucket) => ({ ...bucket, expiresOn: timesharePointsExpiry(bucket.year, settings.pointsValidityYears), expired: timesharePointsExpiry(bucket.year, settings.pointsValidityYears) < today })),
      entries: entries.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })),
      bookings: bookings.map((booking) => ({
        id: booking.id,
        points: booking.points,
        refundedPoints: booking.refundedPoints,
        status: booking.status,
        createdAt: booking.createdAt.toISOString(),
        reservationId: booking.reservation.id,
        confirmationCode: booking.reservation.confirmationCode,
        unit: booking.reservation.room?.number ?? null,
        checkIn: isoOfDate(booking.reservation.checkIn),
        checkOut: isoOfDate(booking.reservation.checkOut),
        reservationStatus: booking.reservation.status,
      })),
    },
    dues: {
      open: state.open,
      overdue: state.overdue,
      blocked: settings.duesBlocksUsage && Number(state.overdue) > 0,
      items: dues.map((item) => {
        const dueDate = isoOfDate(item.dueDate);
        const unpaid = state.unpaid.get(item.id) ?? '0.00';
        return { id: item.id, period: item.period, unit: item.share.room.number, weekNumber: item.share.weekNumber, amount: money(item.amount), dueDate, unpaid, overdue: Number(unpaid) > 0 && dueDate < today };
      }),
    },
    swaps: swaps.map((swap) => ({ ...swap, open: TIMESHARE_SWAP_OPEN_STATUSES.includes(swap.status), createdAt: swap.createdAt.toISOString() })),
  };
}

/** @param {string} hotelId @param {any} input `timeshareOwnerCreateSchema` çıktısı */
export async function createOwner(hotelId, input) {
  const hotel = await assertTimeshare(hotelId);
  const prior = await prisma.timeshareOwner.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getOwner(hotelId, prior.id);
  await ensureAccountingSettings(hotelId, await businessToday(hotelId));
  const actor = currentActor();
  let ownerId;
  try {
    ownerId = await writeWithEvents(async (tx, stage) => {
      const { guest } = await resolveGuest(tx, hotelId, { guestId: input.guestId ?? null, guest: input.guest ?? null, forceNewGuest: input.forceNewGuest }, hotel);
      const card = await tx.guest.findFirst({ where: { id: guest.id, hotelId }, select: { id: true, firstName: true, lastName: true, phone: true, email: true, idType: true, idNumber: true, nationality: true } });
      await tx.$executeRaw`SELECT "id" FROM "Guest" WHERE "id" = ${card.id} FOR UPDATE`;
      const existing = await tx.timeshareOwner.findFirst({ where: { guestId: card.id }, select: { ownerNo: true } });
      if (existing) throw new ConflictError(`${fullName(card)} zaten malik (${existing.ownerNo}).`, 'OWNER_EXISTS');
      const { ledgerAccountId, ownerNo } = await openOwnerAccount(tx, hotelId, card, actor);
      const owner = await tx.timeshareOwner.create({ data: { hotelId, guestId: card.id, ledgerAccountId, ownerNo, annualPoints: input.annualPoints, notes: input.notes ?? null, requestId: input.requestId, createdBy: actor, updatedBy: actor }, select: { id: true } });
      await recordAudit(tx, { hotelId, entity: 'TimeshareOwner', entityId: owner.id, action: 'CREATE', after: { ownerNo, guest: fullName(card), annualPoints: input.annualPoints } });
      await stageTimeshareChange(stage, hotelId, 'OWNER', owner.id);
      return owner.id;
    });
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'P2002') {
      const raced = await prisma.timeshareOwner.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
      if (raced) return getOwner(hotelId, raced.id);
    }
    rethrowPrismaError(error);
  }
  return getOwner(hotelId, ownerId);
}

/** @param {string} hotelId @param {string} ownerId @param {any} input `timeshareOwnerUpdateSchema` çıktısı */
export async function updateOwner(hotelId, ownerId, input) {
  await assertTimeshare(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.timeshareOwner.findFirst({ where: { id: ownerId, hotelId }, select: { updatedAt: true, annualPoints: true, notes: true } });
    if (!before) throw new NotFoundError('Malik bulunamadı');
    if (input.expectedUpdatedAt && before.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) throw new StaleWriteError();
    await tx.timeshareOwner.update({ where: { id: ownerId }, data: { annualPoints: input.annualPoints, notes: input.notes ?? null, updatedBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'TimeshareOwner', entityId: ownerId, action: 'UPDATE', before: { annualPoints: before.annualPoints, notes: before.notes }, after: { annualPoints: input.annualPoints, notes: input.notes ?? null } });
    await stageTimeshareChange(stage, hotelId, 'OWNER', ownerId);
  });
  return getOwner(hotelId, ownerId);
}
