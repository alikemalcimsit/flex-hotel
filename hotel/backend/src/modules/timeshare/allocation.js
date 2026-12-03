import { currentActor } from '@hotelos/core';
import { TIMESHARE_SEASON_SHORT, timeshareUsesFixedWeeks, timeshareWeekDates } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { AppError, ConflictError, NotFoundError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { cancelReservationLocked } from '../reservations/service.js';
import { assertTimeshare, businessToday, dayDate, fullName, isoOfDate, loadTimeshareSettings, lockShares, ownerDuesState, prisma, shareCovers, stageTimeshareChange } from './shared.js';
import { AlreadyAllocatedError, openTimeshareStay } from './stays.js';

/**
 * Yıllık dağıtım (modül 66): hissenin o yılki haftası malikin adına 0 TL'lik "Malik kullanımı" rezervasyonu olur
 * (`TimeshareUsage` RESERVED). Hafta o yıl yoksa (53. hafta) SKIPPED; malikin vadesi geçmiş aidatı varsa ve ayar engelliyorsa
 * BLOCKED; daire doluysa / rezervasyon açılamazsa CONFLICT (sebebiyle). Geçmiş haftalar dağıtılmaz. Aynı hisse yılı iki kez
 * dağıtılmaz (hisse satırı kilidi + tekil satır): iş ve elle çalıştırma güvenle tekrarlanır.
 *
 * Malikin seçimi: **kiraya ver** (rezervasyon iptal, hafta otelin satışına açılır → RENTAL; gelir payı `rental.js`) ya da
 * **geri al** (hafta hâlâ boşsa yeniden malik kullanımı).
 */

const SHARE_SELECT = Object.freeze({
  id: true,
  weekNumber: true,
  season: true,
  startYear: true,
  endYear: true,
  room: { select: { id: true, number: true, roomTypeId: true, deletedAt: true } },
  owner: { select: { id: true, ownerNo: true, guestId: true, guest: { select: { firstName: true, lastName: true } } } },
});

/** Bu durumdaki hisse yılı yeniden dağıtılmaz. */
const SETTLED_STATUSES = Object.freeze(['RESERVED', 'RENTAL', 'SKIPPED']);

const stayNote = (share, unit, week, year, label) => `Devremülk: ${unit} · ${week}. hafta (${year}) · ${label} — ${fullName(share.owner.guest)} (${share.owner.ownerNo}), ${TIMESHARE_SEASON_SHORT[share.season] ?? share.season}`;

/**
 * Hissenin o yılki satırını yazar (RESERVED dışı durumlar; rezervasyon yok).
 * @param {any} tx @param {{ hotelId: string, share: any, year: number, status: string, dates: { checkIn: string, checkOut: string } | null, message: string | null, actor: string }} input
 */
async function writeUsage(tx, { hotelId, share, year, status, dates, message, actor }) {
  const data = { status, roomId: share.room.id, weekNumber: share.weekNumber, checkIn: dates ? dayDate(dates.checkIn) : null, checkOut: dates ? dayDate(dates.checkOut) : null, reservationId: null, message };
  await tx.timeshareUsage.upsert({ where: { shareId_year: { shareId: share.id, year } }, create: { hotelId, shareId: share.id, year, createdBy: actor, ...data }, update: data });
}

/**
 * Bir hissenin bir yılını dağıtır.
 * @param {string} hotelId @param {any} share `SHARE_SELECT` @param {number} year
 * @param {{ today: string, settings: any, retryConflicts: boolean }} context
 * @returns {Promise<string>} sonuç: RESERVED | RENTAL | SKIPPED | BLOCKED | CONFLICT | PAST | KEPT
 */
async function allocateShareYear(hotelId, share, year, { today, settings, retryConflicts }) {
  const actor = currentActor();
  const existing = await prisma.timeshareUsage.findUnique({ where: { shareId_year: { shareId: share.id, year } }, select: { status: true } });
  if (existing && SETTLED_STATUSES.includes(existing.status)) return existing.status;
  if (existing?.status === 'CONFLICT' && !retryConflicts) return 'KEPT';
  const dates = timeshareWeekDates(year, share.weekNumber, settings.weekStartDay);
  if (!dates) {
    await writeWithEvents(async (tx, stage) => {
      await writeUsage(tx, { hotelId, share, year, status: 'SKIPPED', dates: null, message: `${year} yılı 52 haftalık; ${share.weekNumber}. hafta yok`, actor });
      await stageTimeshareChange(stage, hotelId, 'USAGE', share.id);
    });
    return 'SKIPPED';
  }
  if (dates.checkIn < today) return existing ? 'KEPT' : 'PAST';
  if (share.room.deletedAt) {
    await writeWithEvents((tx) => writeUsage(tx, { hotelId, share, year, status: 'CONFLICT', dates, message: 'Daire silinmiş', actor }));
    return 'CONFLICT';
  }
  if (settings.duesBlocksUsage) {
    const dues = await ownerDuesState(prisma, hotelId, share.owner.id, today);
    if (Number(dues.overdue) > 0) {
      await writeWithEvents(async (tx, stage) => {
        await writeUsage(tx, { hotelId, share, year, status: 'BLOCKED', dates, message: `Vadesi geçmiş aidat borcu ${dues.overdue}; ödenince sonraki dağıtımda açılır`, actor });
        await stageTimeshareChange(stage, hotelId, 'USAGE', share.id);
      });
      return 'BLOCKED';
    }
  }
  try {
    await openTimeshareStay(hotelId, {
      guestId: share.owner.guestId,
      room: share.room,
      checkIn: dates.checkIn,
      checkOut: dates.checkOut,
      notes: stayNote(share, share.room.number, share.weekNumber, year, 'Malik kullanımı'),
      priceNote: 'Devremülk malik kullanımı',
      reason: 'Devremülk yıllık dağıtımı',
      onCreated: async (tx, stage, reservationId) => {
        await lockShares(tx, [share.id]);
        const current = await tx.timeshareUsage.findUnique({ where: { shareId_year: { shareId: share.id, year } }, select: { status: true } });
        if (current && SETTLED_STATUSES.includes(current.status)) throw new AlreadyAllocatedError();
        const data = { status: 'RESERVED', roomId: share.room.id, weekNumber: share.weekNumber, checkIn: dayDate(dates.checkIn), checkOut: dayDate(dates.checkOut), reservationId, message: null };
        const usage = await tx.timeshareUsage.upsert({ where: { shareId_year: { shareId: share.id, year } }, create: { hotelId, shareId: share.id, year, createdBy: actor, ...data }, update: data, select: { id: true } });
        await recordAudit(tx, { hotelId, entity: 'TimeshareUsage', entityId: usage.id, action: 'CREATE', after: { unit: share.room.number, week: share.weekNumber, year, owner: share.owner.ownerNo, reservationId } });
        await stageTimeshareChange(stage, hotelId, 'USAGE', usage.id);
      },
    });
    return 'RESERVED';
  } catch (error) {
    if (error instanceof AlreadyAllocatedError) return 'KEPT';
    if (!(error instanceof AppError) || error.statusCode >= 500) throw error;
    await writeWithEvents(async (tx, stage) => {
      await writeUsage(tx, { hotelId, share, year, status: 'CONFLICT', dates, message: error.message.slice(0, 500), actor });
      await stageTimeshareChange(stage, hotelId, 'USAGE', share.id);
    });
    return 'CONFLICT';
  }
}

/**
 * Yılın dağıtımı: o yıl geçerli bütün hisseler (elle: çakışanları da yeniden dener; iş: çakışanları bırakır).
 * @param {string} hotelId @param {number} year @param {{ retryConflicts?: boolean }} [options]
 */
export async function allocateYear(hotelId, year, { retryConflicts = true } = {}) {
  await assertTimeshare(hotelId);
  const settings = await loadTimeshareSettings(prisma, hotelId);
  if (!timeshareUsesFixedWeeks(settings.mode)) throw new ConflictError('Tesis yalnız puan / kulüp modunda: sabit hafta dağıtılmaz (Devremülk ayarı).', 'FIXED_WEEKS_OFF');
  const today = await businessToday(hotelId);
  const shares = await prisma.timeshareShare.findMany({ where: { hotelId, startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] }, orderBy: [{ weekNumber: 'asc' }, { id: 'asc' }], select: SHARE_SELECT });
  const summary = { year, RESERVED: 0, RENTAL: 0, SKIPPED: 0, BLOCKED: 0, CONFLICT: 0, PAST: 0, KEPT: 0 };
  for (const share of shares) {
    if (!shareCovers(share, year)) continue;
    summary[await allocateShareYear(hotelId, share, year, { today, settings, retryConflicts })] += 1;
  }
  return summary;
}

/**
 * Kullanım satırını kilitli okur (hisse kilidiyle).
 * @param {any} tx @param {string} hotelId @param {string} usageId
 */
export async function lockedUsage(tx, hotelId, usageId) {
  const head = await tx.timeshareUsage.findFirst({ where: { id: usageId, hotelId }, select: { shareId: true } });
  if (!head) throw new NotFoundError('Hafta kaydı bulunamadı');
  await lockShares(tx, [head.shareId]);
  return tx.timeshareUsage.findFirst({
    where: { id: usageId, hotelId },
    select: { id: true, shareId: true, year: true, status: true, roomId: true, weekNumber: true, checkIn: true, checkOut: true, reservationId: true, settledAt: true, share: { select: SHARE_SELECT }, room: { select: { id: true, number: true, roomTypeId: true } }, reservation: { select: { id: true, status: true, guestId: true } } },
  });
}

/** Rezervasyonu henüz başlamamış (girişi yapılmamış) malik kullanımı mı. @param {any} usage */
export const usageOpen = (usage) => usage.status === 'RESERVED' && usage.reservation && ['PENDING', 'CONFIRMED'].includes(usage.reservation.status);

/**
 * Kiraya ver: malik kullanımı iptal edilir, hafta otelin satışına açılır (RENTAL). Gelir payı hafta bitip konaklamalar
 * çıkınca malikin carisine alacak yazılır (`rental.js`).
 * @param {string} hotelId @param {string} usageId
 */
export async function releaseUsage(hotelId, usageId) {
  await assertTimeshare(hotelId);
  const today = await businessToday(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const usage = await lockedUsage(tx, hotelId, usageId);
    if (!usageOpen(usage)) throw new ConflictError('Yalnız girişi yapılmamış malik kullanımı kiraya verilir', 'USAGE_NOT_OPEN');
    if (isoOfDate(usage.checkIn) <= today) throw new ConflictError('Hafta başladı; kiraya verilemez', 'WEEK_STARTED');
    const openSwap = await tx.timeshareSwap.count({ where: { hotelId, status: { in: ['PENDING_OWNER', 'PENDING_APPROVAL'] }, OR: [{ usageId }, { counterpartUsageId: usageId }] } });
    if (openSwap) throw new ConflictError('Bu hafta için açık takas talebi var; önce sonuçlandırın', 'SWAP_PENDING');
    await lockReservations(tx, hotelId, [usage.reservationId]);
    await cancelReservationLocked(tx, stage, { hotelId, reservationId: usage.reservationId, reason: 'Devremülk: malik haftasını kiralama havuzuna verdi', waiveFee: true });
    await tx.timeshareUsage.update({ where: { id: usageId }, data: { status: 'RENTAL', reservationId: null, message: `Kiralama havuzunda (${actor})` } });
    await recordAudit(tx, { hotelId, entity: 'TimeshareUsage', entityId: usageId, action: 'UPDATE', before: { status: 'RESERVED', reservationId: usage.reservationId }, after: { status: 'RENTAL' } });
    await stageTimeshareChange(stage, hotelId, 'USAGE', usageId);
  });
  return usageView(hotelId, usageId);
}

/**
 * Geri al: kiralama havuzundaki hafta hâlâ boşsa yeniden malik kullanımı olur.
 * @param {string} hotelId @param {string} usageId
 */
export async function reclaimUsage(hotelId, usageId) {
  await assertTimeshare(hotelId);
  const today = await businessToday(hotelId);
  const actor = currentActor();
  const usage = await prisma.timeshareUsage.findFirst({ where: { id: usageId, hotelId }, select: { status: true, year: true, checkIn: true, checkOut: true, settledAt: true, weekNumber: true, share: { select: SHARE_SELECT }, room: { select: { id: true, number: true, roomTypeId: true } } } });
  if (!usage) throw new NotFoundError('Hafta kaydı bulunamadı');
  if (!['RENTAL', 'CONFLICT', 'BLOCKED'].includes(usage.status) || !usage.checkIn) throw new ConflictError('Yalnız kiralama havuzundaki, çakışan ya da bekleyen hafta geri alınır', 'USAGE_NOT_RENTAL');
  if (isoOfDate(usage.checkIn) <= today) throw new ConflictError('Hafta başladı; geri alınamaz', 'WEEK_STARTED');
  const settings = await loadTimeshareSettings(prisma, hotelId);
  if (settings.duesBlocksUsage && Number((await ownerDuesState(prisma, hotelId, usage.share.owner.id, today)).overdue) > 0) throw new ConflictError('Malikin vadesi geçmiş aidat borcu var', 'DUES_OVERDUE');
  await openTimeshareStay(hotelId, {
    guestId: usage.share.owner.guestId,
    room: usage.room,
    checkIn: isoOfDate(usage.checkIn),
    checkOut: isoOfDate(usage.checkOut),
    notes: stayNote(usage.share, usage.room.number, usage.weekNumber, usage.year, 'Malik kullanımı (geri alındı)'),
    priceNote: 'Devremülk malik kullanımı',
    reason: 'Devremülk: hafta geri alındı',
    onCreated: async (tx, stage, reservationId) => {
      const current = await lockedUsage(tx, hotelId, usageId);
      if (current.status !== usage.status || current.settledAt) throw new ConflictError('Hafta bu arada değişti; yenileyip tekrar deneyin', 'USAGE_CHANGED');
      await tx.timeshareUsage.update({ where: { id: usageId }, data: { status: 'RESERVED', reservationId, message: null } });
      await recordAudit(tx, { hotelId, entity: 'TimeshareUsage', entityId: usageId, action: 'UPDATE', before: { status: usage.status }, after: { status: 'RESERVED', reservationId, by: actor } });
      await stageTimeshareChange(stage, hotelId, 'USAGE', usageId);
    },
  });
  return usageView(hotelId, usageId);
}

/** @param {string} hotelId @param {string} usageId */
export async function usageView(hotelId, usageId) {
  const row = await prisma.timeshareUsage.findFirst({
    where: { id: usageId, hotelId },
    select: { id: true, year: true, status: true, weekNumber: true, checkIn: true, checkOut: true, message: true, swapId: true, rentalRevenue: true, ownerShare: true, settledAt: true, room: { select: { id: true, number: true } }, reservation: { select: { id: true, status: true, confirmationCode: true } }, share: { select: { id: true, weekNumber: true, room: { select: { number: true } }, owner: { select: { id: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } } } },
  });
  if (!row) throw new NotFoundError('Hafta kaydı bulunamadı');
  return {
    id: row.id,
    year: row.year,
    status: row.status,
    roomId: row.room.id,
    unit: row.room.number,
    weekNumber: row.weekNumber,
    checkIn: row.checkIn ? isoOfDate(row.checkIn) : null,
    checkOut: row.checkOut ? isoOfDate(row.checkOut) : null,
    message: row.message,
    swapped: Boolean(row.swapId),
    rentalRevenue: row.rentalRevenue === null ? null : Number(row.rentalRevenue).toFixed(2),
    ownerShare: row.ownerShare === null ? null : Number(row.ownerShare).toFixed(2),
    settledAt: row.settledAt?.toISOString() ?? null,
    reservation: row.reservation,
    share: { id: row.share.id, unit: row.share.room.number, weekNumber: row.share.weekNumber },
    owner: { id: row.share.owner.id, ownerNo: row.share.owner.ownerNo, name: fullName(row.share.owner.guest) },
  };
}
