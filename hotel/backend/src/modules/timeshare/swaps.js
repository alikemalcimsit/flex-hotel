import { currentActor } from '@hotelos/core';
import { PERMISSIONS, TIMESHARE_SWAP_OPEN_STATUSES, timeshareWeekDates } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { cancelReservationLocked } from '../reservations/service.js';
import { lockedUsage, usageOpen } from './allocation.js';
import { assertDuesClear, assertTimeshare, businessToday, dayDate, fullName, isoOfDate, loadTimeshareSettings, lockShares, overlapsDays, prisma, stageTimeshareChange } from './shared.js';
import { moveStayGuests, openTimeshareStay } from './stays.js';

/**
 * Dönem takası (modül 66, yalnız tesis içi). Karar: çekirdeğin onay kuyruğu (modül 11) yerine modülün kendi durum makinesi —
 * takasın iki aşaması var (karşı malikin kabulü, sonra yönetim onayı), karşı malik personel değildir (onay kuyruğu personel
 * kararı içindir), onay kuyruğunun süre dolumu ve aktör devamı burada anlamsız; onay anında rezervasyonların değişmesi takas
 * satırı kilitliyken tek transaction'da yapılmalı. Yönetim kararı `timeshare.manage` izniyle; bekleyen talep zil çalar.
 *
 * - **OWNER** (başka malikin haftasıyla): PENDING_OWNER → (karşı malik kabul) PENDING_APPROVAL → (yönetim) APPROVED; karşı malik
 *   kabul etmezse DECLINED. Onayda iki rezervasyonun malikleri yer değiştirir (daire / tarih ve envanter aynı kalır), kullanım
 *   satırları da (hangi hisse yılı hangi daire / haftada) değişir.
 * - **HOTEL** (otelin boş haftasıyla): PENDING_APPROVAL → APPROVED: istenen daire + haftaya malik kullanımı açılır (çekirdeğin
 *   müsaitliği), eski rezervasyon iptal edilir — ikisi tek transaction'da; yer kalmadıysa onay 409 döner, talep bekler.
 * - Her an: talep eden vazgeçer (CANCELLED), yönetim reddeder (REJECTED).
 */

const SWAP_SELECT = Object.freeze({
  id: true, kind: true, status: true, year: true, usageId: true, counterpartUsageId: true, targetRoomId: true, targetWeek: true, note: true, requestedBy: true,
  ownerDecidedAt: true, ownerDecidedBy: true, decidedAt: true, decidedBy: true, reason: true, createdAt: true, updatedAt: true,
});

const USAGE_SUMMARY = Object.freeze({ id: true, year: true, status: true, weekNumber: true, checkIn: true, checkOut: true, room: { select: { id: true, number: true } }, share: { select: { owner: { select: { id: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } } } });

/** @param {any} usage */
const usageSummary = (usage) =>
  usage ? { id: usage.id, unit: usage.room.number, weekNumber: usage.weekNumber, checkIn: usage.checkIn ? isoOfDate(usage.checkIn) : null, checkOut: usage.checkOut ? isoOfDate(usage.checkOut) : null, status: usage.status, ownerId: usage.share.owner.id, ownerNo: usage.share.owner.ownerNo, owner: fullName(usage.share.owner.guest) } : null;

/** @param {string} hotelId @param {any[]} rows */
async function swapViews(hotelId, rows) {
  const usageIds = [...new Set(rows.flatMap((row) => [row.usageId, row.counterpartUsageId].filter(Boolean)))];
  const roomIds = [...new Set(rows.map((row) => row.targetRoomId).filter(Boolean))];
  const [usages, rooms, settings] = await Promise.all([
    usageIds.length ? prisma.timeshareUsage.findMany({ where: { hotelId, id: { in: usageIds } }, select: USAGE_SUMMARY }) : [],
    roomIds.length ? prisma.room.findMany({ where: { hotelId, id: { in: roomIds } }, select: { id: true, number: true } }) : [],
    loadTimeshareSettings(prisma, hotelId),
  ]);
  const usageOf = new Map(usages.map((row) => [row.id, row]));
  const roomOf = new Map(rooms.map((row) => [row.id, row.number]));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ownerDecidedAt: row.ownerDecidedAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    open: TIMESHARE_SWAP_OPEN_STATUSES.includes(row.status),
    requester: usageSummary(usageOf.get(row.usageId)),
    counterpart: usageSummary(usageOf.get(row.counterpartUsageId)),
    target: row.kind === 'HOTEL' ? { roomId: row.targetRoomId, unit: roomOf.get(row.targetRoomId) ?? null, weekNumber: row.targetWeek, ...(timeshareWeekDates(row.year, row.targetWeek, settings.weekStartDay) ?? {}) } : null,
  }));
}

/** @param {string} hotelId @param {{ status: string }} query */
export async function listSwaps(hotelId, query) {
  await assertTimeshare(hotelId);
  const status = query.status === 'ALL' ? undefined : query.status === 'OPEN' ? { in: [...TIMESHARE_SWAP_OPEN_STATUSES] } : query.status;
  const rows = await prisma.timeshareSwap.findMany({ where: { hotelId, ...(status ? { status } : {}) }, orderBy: { createdAt: 'desc' }, take: 300, select: SWAP_SELECT });
  return swapViews(hotelId, rows);
}

/** @param {string} hotelId @param {string} swapId */
export async function getSwap(hotelId, swapId) {
  await assertTimeshare(hotelId);
  const row = await prisma.timeshareSwap.findFirst({ where: { id: swapId, hotelId }, select: SWAP_SELECT });
  if (!row) throw new NotFoundError('Takas talebi bulunamadı');
  return (await swapViews(hotelId, [row]))[0];
}

/** Açık takas: hafta (iki taraftan biri olarak) başka açık talepte mi. @param {any} tx @param {string} hotelId @param {string[]} usageIds @param {string} [exceptId] */
async function busyUsage(tx, hotelId, usageIds, exceptId) {
  return tx.timeshareSwap.count({ where: { hotelId, status: { in: [...TIMESHARE_SWAP_OPEN_STATUSES] }, ...(exceptId ? { id: { not: exceptId } } : {}), OR: [{ usageId: { in: usageIds } }, { counterpartUsageId: { in: usageIds } }] } });
}

/** Otelin boş haftası mı: hissesi yok ve dairede o hafta süren / başlayacak rezervasyon yok. @param {any} tx */
async function hotelWeekProblem(tx, { hotelId, roomId, weekNumber, year, dates }) {
  const share = await tx.timeshareShare.findFirst({ where: { hotelId, roomId, weekNumber, startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] }, select: { id: true } });
  if (share) return 'İstenen hafta bir malikin hissesi; malikle takas türünü seçin';
  const busy = await tx.reservation.count({ where: { hotelId, roomId, deletedAt: null, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, ...overlapsDays(dates.checkIn, dates.checkOut) } });
  return busy ? 'İstenen daire o hafta dolu' : null;
}

/** @param {any} tx @param {Function} stage @param {string} hotelId @param {string} swapId @param {string} summary */
async function alertManagers(tx, stage, hotelId, swapId, summary) {
  await raiseStaffAlert(tx, stage, { hotelId, kind: 'TIMESHARE', severity: 'INFO', title: 'Takas talebi yönetim onayı bekliyor', body: summary.slice(0, 500), link: '/devremulk/takas', permission: PERMISSIONS.TIMESHARE_MANAGE, entityType: 'TimeshareSwap', entityId: swapId, dedupeKey: `ts-swap:${swapId}` });
}

/** @param {string} hotelId @param {any} input `timeshareSwapCreateSchema` çıktısı */
export async function createSwap(hotelId, input) {
  await assertTimeshare(hotelId);
  const prior = await prisma.timeshareSwap.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getSwap(hotelId, prior.id);
  const [today, settings] = await Promise.all([businessToday(hotelId), loadTimeshareSettings(prisma, hotelId)]);
  const actor = currentActor();
  let swapId;
  try {
    swapId = await writeWithEvents(async (tx, stage) => {
      const usage = await lockedUsage(tx, hotelId, input.usageId);
      if (!usageOpen(usage) || isoOfDate(usage.checkIn) <= today) throw new ConflictError('Yalnız başlamamış malik kullanımı takas edilir', 'USAGE_NOT_OPEN');
      await assertDuesClear(tx, hotelId, usage.share.owner.id, today, settings);
      if (await busyUsage(tx, hotelId, [usage.id])) throw new ConflictError('Bu hafta için açık takas talebi var', 'SWAP_PENDING');
      const data = { hotelId, kind: input.kind, year: usage.year, usageId: usage.id, note: input.note ?? null, requestId: input.requestId, requestedBy: actor };
      let summary;
      if (input.kind === 'OWNER') {
        if (input.counterpartUsageId === usage.id) throw new ValidationError('Hafta kendisiyle takas edilmez', { field: 'counterpartUsageId' });
        const other = await lockedUsage(tx, hotelId, input.counterpartUsageId);
        if (other.share.owner.id === usage.share.owner.id) throw new ValidationError('Karşı hafta aynı malikin; başka bir malikin haftasını seçin', { field: 'counterpartUsageId' });
        if (other.year !== usage.year) throw new ValidationError('Takas aynı yılın haftaları arasında yapılır', { field: 'counterpartUsageId' });
        if (!usageOpen(other) || isoOfDate(other.checkIn) <= today) throw new ConflictError('Karşı malikin haftası takasa uygun değil (başlamış ya da kullanımda değil)', 'COUNTERPART_NOT_OPEN');
        if (await busyUsage(tx, hotelId, [other.id])) throw new ConflictError('Karşı malikin haftası başka bir açık takasta', 'SWAP_PENDING');
        Object.assign(data, { status: 'PENDING_OWNER', counterpartUsageId: other.id });
        summary = `${fullName(usage.share.owner.guest)}: ${usage.room.number} ${usage.weekNumber}. hafta ↔ ${fullName(other.share.owner.guest)}: ${other.room.number} ${other.weekNumber}. hafta (${usage.year})`;
      } else {
        const room = await tx.room.findFirst({ where: { id: input.targetRoomId, hotelId, deletedAt: null }, select: { id: true, number: true } });
        if (!room) throw new NotFoundError('Daire bulunamadı');
        const dates = timeshareWeekDates(usage.year, input.targetWeek, settings.weekStartDay);
        if (!dates) throw new ValidationError(`${usage.year} yılında ${input.targetWeek}. hafta yok`, { field: 'targetWeek' });
        if (dates.checkIn <= today) throw new ValidationError('İstenen hafta geçmiş ya da başlamış', { field: 'targetWeek' });
        if (room.id === usage.roomId && input.targetWeek === usage.weekNumber) throw new ValidationError('İstenen hafta zaten malikin haftası', { field: 'targetWeek' });
        const problem = await hotelWeekProblem(tx, { hotelId, roomId: room.id, weekNumber: input.targetWeek, year: usage.year, dates });
        if (problem) throw new ConflictError(problem, 'TARGET_NOT_FREE');
        Object.assign(data, { status: 'PENDING_APPROVAL', targetRoomId: room.id, targetWeek: input.targetWeek });
        summary = `${fullName(usage.share.owner.guest)}: ${usage.room.number} ${usage.weekNumber}. hafta → ${room.number} ${input.targetWeek}. hafta (${usage.year}, otelin boş haftası)`;
      }
      const swap = await tx.timeshareSwap.create({ data, select: { id: true, status: true } });
      if (swap.status === 'PENDING_APPROVAL') await alertManagers(tx, stage, hotelId, swap.id, summary);
      await recordAudit(tx, { hotelId, entity: 'TimeshareSwap', entityId: swap.id, action: 'CREATE', after: { kind: input.kind, status: swap.status, summary } });
      await stageTimeshareChange(stage, hotelId, 'SWAP', swap.id);
      return swap.id;
    });
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'P2002') {
      const raced = await prisma.timeshareSwap.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
      if (raced) return getSwap(hotelId, raced.id);
      throw new ConflictError('Bu hafta için açık takas talebi var', 'SWAP_PENDING');
    }
    rethrowPrismaError(error);
  }
  return getSwap(hotelId, swapId);
}

/** Takas satırını kilitli okur. @param {any} tx @param {string} hotelId @param {string} swapId */
async function lockedSwap(tx, hotelId, swapId) {
  await tx.$queryRaw`SELECT "id" FROM "TimeshareSwap" WHERE "id" = ${swapId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  const swap = await tx.timeshareSwap.findFirst({ where: { id: swapId, hotelId }, select: SWAP_SELECT });
  if (!swap) throw new NotFoundError('Takas talebi bulunamadı');
  return swap;
}

/**
 * Durum geçişi (rezervasyona dokunmayan): karşı malikin cevabı, vazgeçme, ret.
 * @param {string} hotelId @param {string} swapId @param {{ from: string[], to: string, reason?: string | null, ownerStep?: boolean }} step
 */
async function transition(hotelId, swapId, { from, to, reason = null, ownerStep = false }) {
  await assertTimeshare(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const swap = await lockedSwap(tx, hotelId, swapId);
    if (!from.includes(swap.status)) throw new ConflictError(`Talep bu durumda (${swap.status}) değiştirilemez`, 'SWAP_STATE');
    const data = ownerStep ? { status: to, ownerDecidedAt: new Date(), ownerDecidedBy: actor, reason } : { status: to, decidedAt: new Date(), decidedBy: actor, reason };
    await tx.timeshareSwap.update({ where: { id: swapId }, data });
    if (to === 'PENDING_APPROVAL') await alertManagers(tx, stage, hotelId, swapId, `Karşı malik kabul etti (${swap.year}); yönetim onayı bekleniyor`);
    await recordAudit(tx, { hotelId, entity: 'TimeshareSwap', entityId: swapId, action: 'UPDATE', before: { status: swap.status }, after: { status: to, reason } });
    await stageTimeshareChange(stage, hotelId, 'SWAP', swapId);
  });
  return getSwap(hotelId, swapId);
}

/** Karşı malik kabul eder (personel malik adına kaydeder). */
export const acceptSwap = (hotelId, swapId) => transition(hotelId, swapId, { from: ['PENDING_OWNER'], to: 'PENDING_APPROVAL', ownerStep: true });
/** Karşı malik kabul etmez. */
export const declineSwap = (hotelId, swapId, reason) => transition(hotelId, swapId, { from: ['PENDING_OWNER'], to: 'DECLINED', reason, ownerStep: true });
/** Talep eden vazgeçer. */
export const cancelSwap = (hotelId, swapId, reason) => transition(hotelId, swapId, { from: [...TIMESHARE_SWAP_OPEN_STATUSES], to: 'CANCELLED', reason });
/** Yönetim reddeder. */
export const rejectSwap = (hotelId, swapId, reason) => transition(hotelId, swapId, { from: [...TIMESHARE_SWAP_OPEN_STATUSES], to: 'REJECTED', reason });

/** Kullanımın şimdiki yeri (takasta karşı tarafa geçer). @param {any} usage */
const placeOf = (usage) => ({ reservationId: usage.reservationId, roomId: usage.roomId, weekNumber: usage.weekNumber, checkIn: usage.checkIn, checkOut: usage.checkOut });

/**
 * Yönetim onayı: takas yapılır (iki tür de tek transaction).
 * @param {string} hotelId @param {string} swapId
 */
export async function approveSwap(hotelId, swapId) {
  await assertTimeshare(hotelId);
  const [today, settings] = await Promise.all([businessToday(hotelId), loadTimeshareSettings(prisma, hotelId)]);
  const head = await prisma.timeshareSwap.findFirst({ where: { id: swapId, hotelId }, select: SWAP_SELECT });
  if (!head) throw new NotFoundError('Takas talebi bulunamadı');
  if (head.status !== 'PENDING_APPROVAL') throw new ConflictError(head.status === 'PENDING_OWNER' ? 'Karşı malik henüz kabul etmedi' : 'Talep onay beklemiyor', 'SWAP_STATE');
  if (head.kind === 'OWNER') await approveOwnerSwap(hotelId, swapId, today);
  else await approveHotelSwap(hotelId, head, today, settings);
  return getSwap(hotelId, swapId);
}

/** @param {string} hotelId @param {string} swapId @param {string} today */
async function approveOwnerSwap(hotelId, swapId, today) {
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const swap = await lockedSwap(tx, hotelId, swapId);
    if (swap.status !== 'PENDING_APPROVAL') throw new ConflictError('Talep onay beklemiyor', 'SWAP_STATE');
    const head = await tx.timeshareUsage.findMany({ where: { hotelId, id: { in: [swap.usageId, swap.counterpartUsageId] } }, select: { shareId: true } });
    await lockShares(tx, head.map((row) => row.shareId));
    const mine = await lockedUsage(tx, hotelId, swap.usageId);
    const theirs = await lockedUsage(tx, hotelId, swap.counterpartUsageId);
    for (const usage of [mine, theirs]) {
      if (!usageOpen(usage) || isoOfDate(usage.checkIn) <= today) throw new ConflictError(`${usage.room.number} ${usage.weekNumber}. hafta artık takasa uygun değil (başladı, kiraya verildi ya da iptal)`, 'USAGE_NOT_OPEN');
    }
    await lockReservations(tx, hotelId, [mine.reservationId, theirs.reservationId]);
    await moveStayGuests(tx, stage, hotelId, [
      { reservationId: mine.reservationId, fromGuestId: mine.reservation.guestId, toGuestId: theirs.share.owner.guestId },
      { reservationId: theirs.reservationId, fromGuestId: theirs.reservation.guestId, toGuestId: mine.share.owner.guestId },
    ]);
    const minePlace = placeOf(mine);
    const theirPlace = placeOf(theirs);
    // reservationId tekil: önce boşaltılır (geçici durum; RESERVED satırın rezervasyonu olmalı), sonra çapraz yazılır.
    await tx.timeshareUsage.update({ where: { id: mine.id }, data: { status: 'CONFLICT', reservationId: null } });
    await tx.timeshareUsage.update({ where: { id: theirs.id }, data: { ...minePlace, swapId, message: `Takas: ${mine.room.number} ${mine.weekNumber}. hafta` } });
    await tx.timeshareUsage.update({ where: { id: mine.id }, data: { ...theirPlace, status: 'RESERVED', swapId, message: `Takas: ${theirs.room.number} ${theirs.weekNumber}. hafta` } });
    await tx.timeshareSwap.update({ where: { id: swapId }, data: { status: 'APPROVED', decidedAt: new Date(), decidedBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'TimeshareSwap', entityId: swapId, action: 'UPDATE', before: { status: 'PENDING_APPROVAL' }, after: { status: 'APPROVED', [mine.share.owner.ownerNo]: `${theirs.room.number}/${theirs.weekNumber}`, [theirs.share.owner.ownerNo]: `${mine.room.number}/${mine.weekNumber}` } });
    await stageTimeshareChange(stage, hotelId, 'SWAP', swapId);
  });
}

/** @param {string} hotelId @param {any} swap @param {string} today @param {any} settings */
async function approveHotelSwap(hotelId, swap, today, settings) {
  const actor = currentActor();
  const usage = await prisma.timeshareUsage.findFirst({ where: { id: swap.usageId, hotelId }, select: { reservationId: true, share: { select: { owner: { select: { guestId: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } } } } });
  const room = await prisma.room.findFirst({ where: { id: swap.targetRoomId, hotelId, deletedAt: null }, select: { id: true, number: true, roomTypeId: true } });
  if (!usage || !room) throw new NotFoundError('Takasın haftası ya da dairesi bulunamadı');
  const dates = timeshareWeekDates(swap.year, swap.targetWeek, settings.weekStartDay);
  if (!dates || dates.checkIn <= today) throw new ConflictError('İstenen hafta geçti', 'WEEK_STARTED');
  await openTimeshareStay(hotelId, {
    guestId: usage.share.owner.guestId,
    room,
    checkIn: dates.checkIn,
    checkOut: dates.checkOut,
    notes: `Devremülk: ${room.number} · ${swap.targetWeek}. hafta (${swap.year}) · Malik kullanımı (takas) — ${fullName(usage.share.owner.guest)} (${usage.share.owner.ownerNo})`,
    priceNote: 'Devremülk malik kullanımı (takas)',
    reason: 'Devremülk takası',
    onCreated: async (tx, stage, reservationId) => {
      const current = await lockedSwap(tx, hotelId, swap.id);
      if (current.status !== 'PENDING_APPROVAL') throw new ConflictError('Talep onay beklemiyor', 'SWAP_STATE');
      const mine = await lockedUsage(tx, hotelId, swap.usageId);
      if (!usageOpen(mine) || isoOfDate(mine.checkIn) <= today) throw new ConflictError('Malikin haftası artık takasa uygun değil (başladı, kiraya verildi ya da iptal)', 'USAGE_NOT_OPEN');
      const share = await tx.timeshareShare.findFirst({ where: { hotelId, roomId: room.id, weekNumber: swap.targetWeek, startYear: { lte: swap.year }, OR: [{ endYear: null }, { endYear: { gte: swap.year } }] }, select: { id: true } });
      if (share) throw new ConflictError('İstenen hafta bu arada bir malikin hissesi oldu', 'TARGET_NOT_FREE');
      await cancelReservationLocked(tx, stage, { hotelId, reservationId: mine.reservationId, reason: 'Devremülk takası: malik otelin başka haftasına geçti', waiveFee: true });
      await tx.timeshareUsage.update({ where: { id: mine.id }, data: { reservationId, roomId: room.id, weekNumber: swap.targetWeek, checkIn: dayDate(dates.checkIn), checkOut: dayDate(dates.checkOut), swapId: swap.id, message: `Takas: ${mine.room.number} ${mine.weekNumber}. hafta otele` } });
      await tx.timeshareSwap.update({ where: { id: swap.id }, data: { status: 'APPROVED', decidedAt: new Date(), decidedBy: actor } });
      await recordAudit(tx, { hotelId, entity: 'TimeshareSwap', entityId: swap.id, action: 'UPDATE', before: { status: 'PENDING_APPROVAL', reservationId: mine.reservationId }, after: { status: 'APPROVED', reservationId, unit: room.number, week: swap.targetWeek } });
      await stageTimeshareChange(stage, hotelId, 'SWAP', swap.id);
    },
  });
}
