import { currentActor } from '@hotelos/core';
import { timeshareOwnerShare } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { lockLedgerAccounts } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { postLedger } from '../accounting/shared.js';
import { lockedUsage, usageView } from './allocation.js';
import { assertTimeshare, businessToday, dayDate, ensureAccountingSettings, isoOfDate, loadTimeshareSettings, prisma, stageTimeshareChange } from './shared.js';

/**
 * Kiralama havuzu hesabı (modül 66). Malikin kiraya verdiği haftada otel daireyi normal satar. Hafta bitip (çıkış günü ≤ iş
 * günü) o daireye o hafta gecesi düşen bütün konaklamalar sonuçlanınca (çıkış / iptal / gelmedi; içeride ya da beklenen kalmadı)
 * hafta gecelerinin konaklama geliri (çıkışı yapılmış rezervasyonların gece tutarları, indirimli) toplanır; ayardaki yüzde
 * malikin payıdır ve malikin carisine **alacak** yazılır (kaynak TIMESHARE; sonra aidat borcuyla mahsup edilir ya da ödenir).
 * Hesap bir kez yapılır (`settledAt`); satılmamış haftada gelir 0, cariye kayıt düşmez.
 */

/**
 * @param {string} hotelId @param {string} usageId @param {{ today: string, percent: string }} context
 * @returns {Promise<'SETTLED' | 'WAITING' | 'SKIPPED'>}
 */
async function settleUsage(hotelId, usageId, { today, percent }) {
  const actor = currentActor();
  return writeWithEvents(async (tx, stage) => {
    const usage = await lockedUsage(tx, hotelId, usageId);
    if (usage.status !== 'RENTAL' || usage.settledAt || !usage.checkOut) return 'SKIPPED';
    const from = isoOfDate(usage.checkIn);
    const to = isoOfDate(usage.checkOut);
    if (to > today) return 'WAITING';
    const nights = await tx.reservationNight.findMany({
      where: { hotelId, deletedAt: null, date: { gte: dayDate(from), lt: dayDate(to) }, reservation: { roomId: usage.roomId, deletedAt: null, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] } } },
      select: { amount: true, reservation: { select: { status: true } } },
    });
    if (nights.some((night) => night.reservation.status !== 'CHECKED_OUT')) return 'WAITING';
    const revenue = (nights.reduce((sum, night) => sum + Math.round(Number(night.amount) * 100), 0) / 100).toFixed(2);
    const share = timeshareOwnerShare(revenue, percent);
    const owner = usage.share.owner;
    if (Number(share) > 0) {
      const account = await tx.timeshareOwner.findFirst({ where: { id: owner.id }, select: { ledgerAccountId: true } });
      await lockLedgerAccounts(tx, hotelId, [account.ledgerAccountId]);
      await postLedger(tx, { hotelId, accountId: account.ledgerAccountId, date: today, credit: share, description: `Devremülk kiralama payı %${percent} · ${usage.room.number} ${usage.weekNumber}. hafta (${usage.year}) · gelir ${revenue}`, reference: owner.ownerNo, sourceType: 'TIMESHARE', sourceId: usageId, sourceKey: `TIMESHARE_RENTAL:${usageId}` });
      await stage('accounting.posted', { hotelId, source: 'TIMESHARE', sourceId: usageId, ledgerAccountIds: [account.ledgerAccountId], treasuryAccountIds: [] });
    }
    await tx.timeshareUsage.update({ where: { id: usageId }, data: { rentalRevenue: revenue, ownerShare: share, settledAt: new Date(), message: Number(revenue) > 0 ? `Kiralandı: gelir ${revenue}, malik payı ${share}` : 'Hafta satılmadı; pay yok' } });
    await recordAudit(tx, { hotelId, entity: 'TimeshareUsage', entityId: usageId, action: 'UPDATE', after: { rentalRevenue: revenue, ownerShare: share, percent, by: actor } });
    await stageTimeshareChange(stage, hotelId, 'USAGE', usageId);
    return 'SETTLED';
  });
}

/** Personel "Kiralama payını hesapla" (bir hafta). @param {string} hotelId @param {string} usageId */
export async function settleRental(hotelId, usageId) {
  await assertTimeshare(hotelId);
  const [today, settings] = await Promise.all([businessToday(hotelId), loadTimeshareSettings(prisma, hotelId)]);
  const usage = await prisma.timeshareUsage.findFirst({ where: { id: usageId, hotelId }, select: { status: true } });
  if (!usage) throw new NotFoundError('Hafta kaydı bulunamadı');
  if (usage.status !== 'RENTAL') throw new ConflictError('Hafta kiralama havuzunda değil', 'USAGE_NOT_RENTAL');
  await ensureAccountingSettings(hotelId, today);
  const result = await settleUsage(hotelId, usageId, { today, percent: settings.rentalSharePercent });
  if (result === 'WAITING') throw new ConflictError('Hafta bitmedi ya da o haftanın konaklamaları henüz çıkış yapmadı', 'RENTAL_NOT_DUE');
  return usageView(hotelId, usageId);
}

/** Tesisin bitmiş kiralama haftaları (zamanlanmış iş). @param {{ id: string }} hotel */
export async function settleHotelRentals(hotel) {
  const today = await businessToday(hotel.id);
  const due = await prisma.timeshareUsage.findMany({ where: { hotelId: hotel.id, status: 'RENTAL', settledAt: null, checkOut: { lte: dayDate(today) } }, select: { id: true }, take: 500 });
  if (!due.length) return 0;
  const settings = await loadTimeshareSettings(prisma, hotel.id);
  await ensureAccountingSettings(hotel.id, today);
  let settled = 0;
  for (const row of due) {
    if ((await settleUsage(hotel.id, row.id, { today, percent: settings.rentalSharePercent })) === 'SETTLED') settled += 1;
  }
  return settled;
}
