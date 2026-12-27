import { currentActor, runWithContext } from '@hotelos/core';
import { PERMISSIONS, leasePeriods, periodAmount, periodIsDue } from '@hotelos/hotel-contracts';
import { randomUUID } from 'node:crypto';
import { AppError, ConflictError, NotFoundError } from '../../lib/errors.js';
import { lockFolios, lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { createStayFolio, refreshFolioTotals } from '../folios/posting.js';
import { closeFolioLocked, moveFolioItemsLocked } from '../folios/service.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { transferFolioToLedgerInTx } from '../payments/service.js';
import { APARTMENT_SYSTEM_ACTOR, addIsoDays, assertApartment, businessToday, dayDate, fullName, isoOfDate, loadApartmentSettings, money, postApartmentCharge, prisma, stageApartmentChange } from './shared.js';

/**
 * Kira sözleşmesinin aylık döngüsü (modül 64). Dönem = takvim ayı ∩ sözleşme; sırayla, bir önceki bitmeden sonraki başlamaz.
 *
 * Dönem bitince (dönemin son gecesinin gün kapanışı yapılmış; son dönem için kiracı çıkmış):
 * 1. Dönemin aidatı (kısmi ayda orantılı) dönem folyosuna — en küçük pencereli açık folyo (anahtar `APT_DUES:<sözleşme>:<ay>`).
 * 2. Son dönem değilse yeni folyo penceresi açılır; dönem folyosunda sonraki aya ait kalem varsa (döngü geç çalıştıysa) oraya taşınır.
 * 3. Dönem folyosunun bakiyesi kiracının carisine aktarılır ("Acente / cari" yöntemi, sistem aktarımı), folyo kapanır →
 *    `folio.closed` → fatura taslağı (çekirdek, ayarda otomatik taslak açıksa).
 * 4. `LeaseBillingPeriod` satırı `DONE`. Kural hatası (fazla ödeme, bekleyen iptal / onay, …) → `FAILED` + zil; sonraki çalışma
 *    yeniden dener (folyo düzeltildikten sonra).
 */

/** Bir çalışmada bir sözleşmenin işlenebilecek en fazla dönemi (geç kalmış döngü yetişir). */
const MAX_PERIODS_PER_RUN = 13;

/**
 * Sözleşmenin sıradaki dönemini işler (tek transaction).
 * @param {string} hotelId @param {string} leaseId @param {string} businessDay
 * @returns {Promise<{ period: string, status: 'DONE' } | null>} işlenen dönem; sırada dönem yoksa / vadesi gelmediyse null
 */
async function billNextPeriod(hotelId, leaseId, businessDay) {
  const actor = currentActor();
  return writeWithEvents(async (tx, stage) => {
    const head = await tx.lease.findFirst({ where: { id: leaseId, hotelId }, select: { reservationId: true } });
    if (!head) throw new NotFoundError('Kira sözleşmesi bulunamadı');
    await lockReservations(tx, hotelId, [head.reservationId]);
    const lease = await tx.lease.findFirst({
      where: { id: leaseId, hotelId },
      select: { id: true, ledgerAccountId: true, monthlyDues: true, guest: { select: { firstName: true, lastName: true } }, periods: { where: { status: 'DONE' }, select: { period: true } }, reservation: { select: { id: true, guestId: true, currency: true, status: true, checkIn: true, checkOut: true, deletedAt: true, room: { select: { number: true } } } } },
    });
    const stay = lease.reservation;
    if (stay.deletedAt || !['CHECKED_IN', 'CHECKED_OUT'].includes(stay.status)) return null;
    const ended = stay.status === 'CHECKED_OUT';
    const checkOut = isoOfDate(stay.checkOut);
    const done = new Set(lease.periods.map((row) => row.period));
    const period = leasePeriods(isoOfDate(stay.checkIn), checkOut).find((row) => !done.has(row.period));
    if (!period) return null;
    const isFinal = period.to === checkOut;
    if (!periodIsDue(period, businessDay, ended) || (isFinal && !ended)) return null;
    try {
      return await billPeriod(tx, stage, { hotelId, lease, stay, period, ended, isFinal, actor });
    } catch (error) {
      if (error instanceof AppError) error.leasePeriod = period.period;
      throw error;
    }
  });
}

/**
 * Dönemin döngüsü (çağıranın transaction'ında, rezervasyon kilitli).
 * @param {any} tx @param {Function} stage @param {{ hotelId: string, lease: any, stay: any, period: any, ended: boolean, isFinal: boolean, actor: string }} input
 */
async function billPeriod(tx, stage, { hotelId, lease, stay, period, ended, isFinal, actor }) {
  // 1. Aidat (dönemin son günü tarihli).
  const dues = periodAmount(money(lease.monthlyDues), period);
  if (Number(dues) > 0) {
    await postApartmentCharge(tx, stage, hotelId, { reservationId: stay.id, description: `Aidat ${period.period}${period.days < period.monthDays ? ` (${period.days} gün)` : ''}`, amount: dues, serviceDate: addIsoDays(period.to, -1), sourceKey: `APT_DUES:${lease.id}:${period.period}` }, { allowNewFolio: ended });
  }
  const open = await tx.folio.findMany({ where: { hotelId, reservationId: stay.id, deletedAt: null, status: 'OPEN' }, orderBy: { window: 'asc' }, select: { id: true } });
  let folioId = open[0]?.id ?? null;
  let transferred = '0.00';
  let total = '0.00';
  if (folioId) {
    await lockFolios(tx, hotelId, [folioId]);
    // 2. Sonraki ayın penceresi (son dönem değilse): döngü geç çalıştıysa ya da kiracı erken çıktıysa sonraki ayların kalemleri oraya taşınır.
    if (!isFinal) {
      const windows = await tx.folio.findMany({ where: { hotelId, reservationId: stay.id }, select: { window: true } });
      const next = await createStayFolio(tx, stage, { hotelId, stay, windows: windows.map((row) => row.window), payerName: null });
      const later = await tx.folioItem.findMany({ where: { hotelId, folioId, serviceDate: { gte: dayDate(period.to) }, voidedAt: null, reversalOfId: null, reversal: { is: null } }, select: { id: true } });
      if (later.length > 0) {
        await moveFolioItemsLocked(tx, { hotelId, source: { id: folioId }, itemIds: later.map((row) => row.id), targetId: next.id, actor });
        await refreshFolioTotals(tx, [next.id]);
      }
    }
    // 3. Bakiye cariye, folyo kapanır.
    const totals = (await refreshFolioTotals(tx, [folioId])).get(folioId);
    total = Number(totals?.chargesTotal ?? 0).toFixed(2);
    const balance = Number(totals?.balance ?? 0);
    if (balance < 0) throw new ConflictError(`Dönem folyosunda fazla ödeme var (${(-balance).toFixed(2)}); iade edin ya da sonraki aya mahsup için folyodan elle aktarın.`, 'LEASE_PERIOD_OVERPAID');
    if (balance > 0) {
      transferred = balance.toFixed(2);
      await transferFolioToLedgerInTx(tx, stage, { hotelId, folioId, ledgerAccountId: lease.ledgerAccountId, amount: transferred, sourceKey: `APT_RENT:${lease.id}:${period.period}`, note: `Kira dönemi ${period.period} — kiracı carisine`, receivedBy: 'system:apartment' });
    }
    await closeFolioLocked(tx, stage, { hotelId, folioId, actorLabel: APARTMENT_SYSTEM_ACTOR });
  }
  // 4. Dönem kaydı.
  const data = { folioId, fromDate: dayDate(period.from), toDate: dayDate(period.to), duesAmount: dues, transferred, total, status: 'DONE', message: folioId ? null : 'Folyo çıkışta kapanmıştı; dönem kalemleri o folyoda', createdBy: actor };
  await tx.leaseBillingPeriod.upsert({ where: { leaseId_period: { leaseId: lease.id, period: period.period } }, create: { hotelId, leaseId: lease.id, period: period.period, ...data }, update: data });
  await stageApartmentChange(stage, hotelId, 'PERIOD', lease.id);
  return { period: period.period, status: 'DONE' };
}

/**
 * Dönemi işlenemeyen sözleşmeyi `FAILED` işaretler; ilk kez (ya da sebep değiştiyse) zil çalar.
 * @param {string} hotelId @param {string} leaseId @param {string} businessDay @param {string} message @param {string | null} failedPeriod hatanın çıktığı dönem
 */
async function markFailed(hotelId, leaseId, businessDay, message, failedPeriod) {
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const head = await tx.lease.findFirst({ where: { id: leaseId, hotelId }, select: { reservationId: true } });
    if (!head) return;
    // Döngüyle aynı kilit: bu arada başka süreç dönemi bitirdiyse sıradaki dönem yanlışlıkla FAILED olmaz.
    await lockReservations(tx, hotelId, [head.reservationId]);
    const lease = await tx.lease.findFirst({ where: { id: leaseId, hotelId }, select: { id: true, guest: { select: { firstName: true, lastName: true } }, periods: { where: { status: 'DONE' }, select: { period: true } }, reservation: { select: { checkIn: true, checkOut: true, room: { select: { number: true } } } } } });
    const done = new Set(lease.periods.map((row) => row.period));
    const period = leasePeriods(isoOfDate(lease.reservation.checkIn), isoOfDate(lease.reservation.checkOut)).find((row) => !done.has(row.period));
    if (!period || period.period !== failedPeriod) return;
    const before = await tx.leaseBillingPeriod.findUnique({ where: { leaseId_period: { leaseId, period: period.period } }, select: { status: true, message: true } });
    const data = { fromDate: dayDate(period.from), toDate: dayDate(period.to), status: 'FAILED', message: message.slice(0, 500), createdBy: actor };
    await tx.leaseBillingPeriod.upsert({ where: { leaseId_period: { leaseId, period: period.period } }, create: { hotelId, leaseId, period: period.period, ...data }, update: data });
    if (before?.status === 'FAILED' && before.message === data.message) return;
    await raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'APARTMENT',
      severity: 'WARNING',
      title: `Kira dönemi kapanamadı: ${lease.reservation.room?.number ?? '—'} ${period.period}`,
      body: `${fullName(lease.guest)} — ${data.message}`,
      link: `/apart/sozlesmeler/${leaseId}`,
      permission: PERMISSIONS.APARTMENT_VIEW,
      entityType: 'Lease',
      entityId: leaseId,
      dedupeKey: `apt-period:${leaseId}:${period.period}:${businessDay}`,
    });
    await stageApartmentChange(stage, hotelId, 'PERIOD', leaseId);
  });
}

/**
 * Bir sözleşmenin vadesi gelmiş dönemlerini sırayla işler. Kural hatası dönemi `FAILED` yapar ve durur (sonrakiler beklemede).
 * @param {string} hotelId @param {string} leaseId @param {string} businessDay
 * @returns {Promise<{ done: string[], failed: string | null }>}
 */
export async function billLease(hotelId, leaseId, businessDay) {
  const done = [];
  for (let index = 0; index < MAX_PERIODS_PER_RUN; index += 1) {
    try {
      const result = await billNextPeriod(hotelId, leaseId, businessDay);
      if (!result) break;
      done.push(result.period);
    } catch (error) {
      if (!(error instanceof AppError) || error.statusCode >= 500 || error instanceof NotFoundError) throw error;
      await markFailed(hotelId, leaseId, businessDay, error.message, error.leasePeriod ?? null);
      return { done, failed: error.message };
    }
  }
  return { done, failed: null };
}

/**
 * Personel "Döngüyü çalıştır" (sözleşme ekranı; `apartment.manage`): ayardaki otomatik döngü kapalıyken de çalışır.
 * @param {string} hotelId @param {string} leaseId
 */
export async function runLeaseBilling(hotelId, leaseId) {
  await assertApartment(hotelId);
  const exists = await prisma.lease.findFirst({ where: { id: leaseId, hotelId }, select: { id: true } });
  if (!exists) throw new NotFoundError('Kira sözleşmesi bulunamadı');
  return billLease(hotelId, leaseId, await businessToday(hotelId));
}

/**
 * Tesisin bütün sözleşmelerinin döngüsü (zamanlanmış iş). Otomatik döngü kapalıysa çalışmaz.
 * @param {{ id: string }} hotel @param {{ logger?: any }} [options]
 * @returns {Promise<{ done: number, failed: number }>}
 */
export async function runHotelBilling(hotel, { logger } = {}) {
  const settings = await loadApartmentSettings(prisma, hotel.id);
  if (!settings.autoBilling) return { done: 0, failed: 0 };
  const businessDay = await businessToday(hotel.id);
  const leases = await prisma.lease.findMany({
    where: { hotelId: hotel.id, reservation: { deletedAt: null, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] }, checkOut: { gte: dayDate(addIsoDays(businessDay, -400)) } } },
    select: { id: true, reservation: { select: { checkIn: true, checkOut: true, status: true } }, periods: { where: { status: 'DONE' }, select: { period: true } } },
  });
  let done = 0;
  let failed = 0;
  for (const lease of leases) {
    const billed = new Set(lease.periods.map((row) => row.period));
    const pending = leasePeriods(isoOfDate(lease.reservation.checkIn), isoOfDate(lease.reservation.checkOut)).find((row) => !billed.has(row.period));
    if (!pending || !periodIsDue(pending, businessDay, lease.reservation.status === 'CHECKED_OUT')) continue;
    try {
      const result = await runWithContext({ correlationId: randomUUID(), actor: APARTMENT_SYSTEM_ACTOR }, () => billLease(hotel.id, lease.id, businessDay));
      done += result.done.length;
      if (result.failed) failed += 1;
    } catch (error) {
      failed += 1;
      logger?.error?.({ err: error, hotelId: hotel.id, leaseId: lease.id }, 'Apart: kira dönemi işlenemedi');
    }
  }
  return { done, failed };
}
