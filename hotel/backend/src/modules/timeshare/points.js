import { currentActor } from '@hotelos/core';
import { timeshareDaysBetween, timesharePointsAvailable, timesharePointsCost, timesharePointsRefundable, timesharePointsSpendPlan, timeshareUsesPoints } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { cancelReservationLocked } from '../reservations/service.js';
import { assertDuesClear, assertTimeshare, businessToday, fullName, isoOfDate, loadTimeshareSettings, lockOwner, prisma, stageTimeshareChange } from './shared.js';
import { openTimeshareStay } from './stays.js';

/**
 * Puan / kulüp (modül 66; ayarda "sabit hafta + puan" ya da "yalnız puan"). Malikin yıllık puanı her yıl o yılın kovasına
 * yazılır (`ALLOCATION`, tekrar yazılmaz). Puanla konaklama: boş daireye 0 TL rezervasyon + harcama (en eski geçerli kovadan,
 * `timesharePointsSpendPlan`); kova `yıl + geçerlilik − 1` yılının sonuna kadar kullanılır. İptalde girişe ayardaki günden
 * fazla varsa puan aynı kovalara iade edilir, yoksa yanar. Elle düzeltme (`ADJUST`) gerekçeyle.
 */

/**
 * Malikin puan kovaları (yıl → bakiye), eski yıl önce.
 * @param {any} client @param {string} hotelId @param {string} ownerId
 * @returns {Promise<Array<{ year: number, balance: number }>>}
 */
export async function pointBuckets(client, hotelId, ownerId) {
  const rows = await client.timesharePointsEntry.groupBy({ by: ['pointYear'], where: { hotelId, ownerId }, _sum: { points: true }, orderBy: { pointYear: 'asc' } });
  return rows.map((row) => ({ year: row.pointYear, balance: row._sum.points ?? 0 }));
}

/** @param {any} settings */
function assertPointsMode(settings) {
  if (!timeshareUsesPoints(settings.mode)) throw new ConflictError('Puan / kulüp sistemi kapalı (Devremülk ayarı → Hak modeli).', 'POINTS_OFF');
}

/**
 * Yılın puanlarını yazar (yıllık puanı olan her malik; tekrar yazılmaz).
 * @param {string} hotelId @param {number} year
 */
export async function allocatePoints(hotelId, year) {
  await assertTimeshare(hotelId);
  const settings = await loadTimeshareSettings(prisma, hotelId);
  assertPointsMode(settings);
  const actor = currentActor();
  return writeWithEvents(async (tx, stage) => {
    const owners = await tx.timeshareOwner.findMany({ where: { hotelId, annualPoints: { gt: 0 } }, select: { id: true, annualPoints: true } });
    const keys = owners.map((owner) => `TS_POINTS:ALLOC:${owner.id}:${year}`);
    const done = new Set((await tx.timesharePointsEntry.findMany({ where: { hotelId, sourceKey: { in: keys } }, select: { sourceKey: true } })).map((row) => row.sourceKey));
    const data = owners.filter((owner) => !done.has(`TS_POINTS:ALLOC:${owner.id}:${year}`)).map((owner) => ({ hotelId, ownerId: owner.id, kind: 'ALLOCATION', pointYear: year, points: owner.annualPoints, note: `${year} yıllık puanı`, sourceKey: `TS_POINTS:ALLOC:${owner.id}:${year}`, createdBy: actor }));
    if (data.length) {
      await tx.timesharePointsEntry.createMany({ data, skipDuplicates: true });
      await stageTimeshareChange(stage, hotelId, 'POINTS', null);
    }
    return { year, allocated: data.length, points: data.reduce((sum, row) => sum + row.points, 0) };
  });
}

/** Daire + tarih için puan bedeli (ekran önizlemesi). @param {string} hotelId @param {{ roomId: string, checkIn: string, checkOut: string }} input */
export async function quotePoints(hotelId, input) {
  await assertTimeshare(hotelId);
  const settings = await loadTimeshareSettings(prisma, hotelId);
  assertPointsMode(settings);
  const room = await prisma.room.findFirst({ where: { id: input.roomId, hotelId, deletedAt: null }, select: { id: true, number: true, roomTypeId: true } });
  if (!room) throw new NotFoundError('Daire bulunamadı');
  if (timeshareDaysBetween(input.checkIn, input.checkOut) < 1) throw new ValidationError('Çıkış girişten sonra olmalı', { field: 'checkOut' });
  const cost = timesharePointsCost({ checkIn: input.checkIn, checkOut: input.checkOut, roomTypeId: room.roomTypeId, settings });
  return { unit: room.number, ...cost };
}

/**
 * Puanla konaklama: bedel hesaplanır, boş daireye rezervasyon açılır, puan aynı transaction'da düşer (malik kilitli).
 * @param {string} hotelId @param {any} input `timesharePointsBookingSchema` çıktısı
 */
export async function bookWithPoints(hotelId, input) {
  await assertTimeshare(hotelId);
  const prior = await prisma.timesharePointsBooking.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getBooking(hotelId, prior.id);
  const [settings, today] = await Promise.all([loadTimeshareSettings(prisma, hotelId), businessToday(hotelId)]);
  assertPointsMode(settings);
  const [owner, room] = await Promise.all([
    prisma.timeshareOwner.findFirst({ where: { id: input.ownerId, hotelId }, select: { id: true, ownerNo: true, guestId: true, guest: { select: { firstName: true, lastName: true } } } }),
    prisma.room.findFirst({ where: { id: input.roomId, hotelId, deletedAt: null }, select: { id: true, number: true, roomTypeId: true } }),
  ]);
  if (!owner) throw new NotFoundError('Malik bulunamadı');
  if (!room) throw new NotFoundError('Daire bulunamadı');
  await assertDuesClear(prisma, hotelId, owner.id, today, settings);
  const cost = timesharePointsCost({ checkIn: input.checkIn, checkOut: input.checkOut, roomTypeId: room.roomTypeId, settings });
  if (cost.problem) throw new ValidationError(cost.problem, { field: 'roomId' });
  const actor = currentActor();
  let bookingId;
  await openTimeshareStay(hotelId, {
    guestId: owner.guestId,
    room,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    notes: `Devremülk: puanla konaklama — ${fullName(owner.guest)} (${owner.ownerNo}), ${cost.total} puan${input.notes ? ` — ${input.notes}` : ''}`,
    priceNote: `Devremülk puanla konaklama (${cost.total} puan)`,
    reason: 'Devremülk puanla konaklama',
    onCreated: async (tx, stage, reservationId) => {
      await lockOwner(tx, owner.id);
      const plan = timesharePointsSpendPlan(await pointBuckets(tx, hotelId, owner.id), cost.total, today, settings.pointsValidityYears);
      if (!plan) {
        const available = timesharePointsAvailable(await pointBuckets(tx, hotelId, owner.id), today, settings.pointsValidityYears);
        throw new ConflictError(`Puan yetmiyor: gereken ${cost.total}, kullanılabilir ${available}`, 'POINTS_INSUFFICIENT');
      }
      const booking = await tx.timesharePointsBooking.create({ data: { hotelId, ownerId: owner.id, reservationId, points: cost.total, requestId: input.requestId, createdBy: actor }, select: { id: true } });
      await tx.timesharePointsEntry.createMany({ data: plan.map((part) => ({ hotelId, ownerId: owner.id, kind: 'SPEND', pointYear: part.year, points: -part.points, bookingId: booking.id, note: `${room.number} ${input.checkIn} – ${input.checkOut}`, sourceKey: `TS_POINTS:SPEND:${booking.id}:${part.year}`, createdBy: actor })) });
      await recordAudit(tx, { hotelId, entity: 'TimesharePointsBooking', entityId: booking.id, action: 'CREATE', after: { owner: owner.ownerNo, unit: room.number, checkIn: input.checkIn, checkOut: input.checkOut, points: cost.total, plan } });
      await stageTimeshareChange(stage, hotelId, 'POINTS', booking.id);
      bookingId = booking.id;
    },
  });
  if (!bookingId) {
    const found = await prisma.timesharePointsBooking.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
    if (!found) throw new ConflictError('Bu istek kimliğiyle devremülk dışı bir rezervasyon açılmış; formu yenileyip tekrar deneyin', 'REQUEST_ID_IN_USE');
    bookingId = found.id;
  }
  return getBooking(hotelId, bookingId);
}

/**
 * Puanlı konaklamanın iptali (rezervasyon + iade tek transaction): girişe ayardaki günden fazla varsa harcanan puan aynı
 * kovalara döner.
 * @param {string} hotelId @param {string} bookingId @param {{ reason: string }} input
 */
export async function cancelPointsBooking(hotelId, bookingId, input) {
  await assertTimeshare(hotelId);
  const [settings, today] = await Promise.all([loadTimeshareSettings(prisma, hotelId), businessToday(hotelId)]);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const head = await tx.timesharePointsBooking.findFirst({ where: { id: bookingId, hotelId }, select: { ownerId: true, reservationId: true } });
    if (!head) throw new NotFoundError('Puanlı konaklama bulunamadı');
    await lockOwner(tx, head.ownerId);
    await lockReservations(tx, hotelId, [head.reservationId]);
    const booking = await tx.timesharePointsBooking.findFirst({ where: { id: bookingId }, select: { id: true, status: true, points: true, ownerId: true, reservation: { select: { id: true, checkIn: true } }, entries: { where: { kind: 'SPEND' }, select: { pointYear: true, points: true } } } });
    if (booking.status !== 'ACTIVE') throw new ConflictError('Konaklama zaten iptal', 'ALREADY_CANCELLED');
    await cancelReservationLocked(tx, stage, { hotelId, reservationId: booking.reservation.id, reason: `Devremülk puanlı konaklama iptali: ${input.reason}`.slice(0, 500), waiveFee: true });
    const refundable = timesharePointsRefundable({ checkIn: isoOfDate(booking.reservation.checkIn), today, minDays: settings.pointsRefundMinDays });
    const refunds = refundable ? booking.entries.map((entry) => ({ hotelId, ownerId: booking.ownerId, kind: 'REFUND', pointYear: entry.pointYear, points: -entry.points, bookingId, note: `İptal iadesi: ${input.reason}`.slice(0, 200), sourceKey: `TS_POINTS:REFUND:${bookingId}:${entry.pointYear}`, createdBy: actor })) : [];
    if (refunds.length) await tx.timesharePointsEntry.createMany({ data: refunds });
    const refunded = refunds.reduce((sum, row) => sum + row.points, 0);
    await tx.timesharePointsBooking.update({ where: { id: bookingId }, data: { status: 'CANCELLED', refundedPoints: refunded, cancelledAt: new Date(), cancelledBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'TimesharePointsBooking', entityId: bookingId, action: 'UPDATE', before: { status: 'ACTIVE' }, after: { status: 'CANCELLED', refunded, reason: input.reason } });
    await stageTimeshareChange(stage, hotelId, 'POINTS', bookingId);
  });
  return getBooking(hotelId, bookingId);
}

/** Elle düzeltme (gerekçeli; eksiye düşüremez). @param {string} hotelId @param {string} ownerId @param {any} input `timesharePointsAdjustSchema` çıktısı */
export async function adjustPoints(hotelId, ownerId, input) {
  await assertTimeshare(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const owner = await tx.timeshareOwner.findFirst({ where: { id: ownerId, hotelId }, select: { id: true } });
    if (!owner) throw new NotFoundError('Malik bulunamadı');
    await lockOwner(tx, ownerId);
    const prior = await tx.timesharePointsEntry.findFirst({ where: { hotelId, sourceKey: `TS_POINTS:ADJUST:${input.requestId}` }, select: { id: true } });
    if (prior) return;
    const bucket = (await pointBuckets(tx, hotelId, ownerId)).find((row) => row.year === input.pointYear)?.balance ?? 0;
    if (bucket + input.points < 0) throw new ValidationError(`${input.pointYear} kovasında ${bucket} puan var; eksiye düşürülemez`, { field: 'points' });
    await tx.timesharePointsEntry.create({ data: { hotelId, ownerId, kind: 'ADJUST', pointYear: input.pointYear, points: input.points, note: input.note, sourceKey: `TS_POINTS:ADJUST:${input.requestId}`, createdBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'TimeshareOwner', entityId: ownerId, action: 'UPDATE', after: { pointsAdjust: input.points, pointYear: input.pointYear, note: input.note } });
    await stageTimeshareChange(stage, hotelId, 'POINTS', ownerId);
  });
  const today = await businessToday(hotelId);
  const settings = await loadTimeshareSettings(prisma, hotelId);
  const buckets = await pointBuckets(prisma, hotelId, ownerId);
  return { buckets, available: timesharePointsAvailable(buckets, today, settings.pointsValidityYears) };
}

/** @param {string} hotelId @param {string} bookingId */
export async function getBooking(hotelId, bookingId) {
  const row = await prisma.timesharePointsBooking.findFirst({
    where: { id: bookingId, hotelId },
    select: { id: true, points: true, refundedPoints: true, status: true, createdAt: true, cancelledAt: true, owner: { select: { id: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } }, reservation: { select: { id: true, status: true, confirmationCode: true, checkIn: true, checkOut: true, room: { select: { number: true } } } } },
  });
  if (!row) throw new NotFoundError('Puanlı konaklama bulunamadı');
  return {
    id: row.id,
    points: row.points,
    refundedPoints: row.refundedPoints,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    ownerId: row.owner.id,
    ownerNo: row.owner.ownerNo,
    owner: fullName(row.owner.guest),
    reservationId: row.reservation.id,
    reservationStatus: row.reservation.status,
    confirmationCode: row.reservation.confirmationCode,
    unit: row.reservation.room?.number ?? null,
    checkIn: isoOfDate(row.reservation.checkIn),
    checkOut: isoOfDate(row.reservation.checkOut),
  };
}

/** @param {string} hotelId @param {{ status?: string }} [query] */
export async function listBookings(hotelId, query = {}) {
  await assertTimeshare(hotelId);
  const rows = await prisma.timesharePointsBooking.findMany({ where: { hotelId, ...(query.status ? { status: query.status } : {}) }, orderBy: { createdAt: 'desc' }, take: 300, select: { id: true } });
  return Promise.all(rows.map((row) => getBooking(hotelId, row.id)));
}
