import { randomUUID } from 'node:crypto';
import { runWithContext } from '@hotelos/core';
import { PERMISSIONS } from '@hotelos/hotel-contracts';
import { startRecurringJobs } from '../../lib/recurring.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { LIVE_STATUSES, MARINA_SYSTEM_ACTOR, addIsoDays, calendarToday, dayDate, isoOfDate, loadMarinaSettings, prisma } from './shared.js';
import { licensedHotels } from '../licensing/service.js';

/**
 * Marinanın zamanlanmış işi (yalnız sunucu sürecinde, modül 67).
 *
 * | İş            | Sıklık | Neden |
 * |---------------|--------|-------|
 * | Günlük uyarı  | 30 dk  | Günde bir kez: `expiryAlertDays` gün içinde biten sözleşme (yenileme görüşmesi) ve sigortası bitmiş, yerde bağlı tekne varsa zil |
 *
 * Otel başına **sahiplenir** (ayar satırındaki son gün koşullu yazılır; zil aynı transaction'da): iki süreç aynı anda
 * çalışsa da tek zil çalar, zil yazılamazsa sahiplenme de geri alınır.
 */

const DAILY_INTERVAL_MS = 30 * 60_000;
/** Zilde adı yazılan en fazla tekne. */
const NAMES_IN_ALERT = 5;
/** Sayım için okunan en fazla satır (zil yalnız özet yazar). */
const SCAN_LIMIT = 500;

const marinaHotels = async () => licensedHotels(await prisma.hotel.findMany({ where: { vertical: 'MARINA' }, select: { id: true, timezone: true } }), 'marina');

/** @param {string[]} names @param {number} count */
const nameList = (names, count) => `${names.join(', ')}${count > names.length ? ` ve ${count - names.length} tekne daha` : ''}`;

/**
 * Bitecek sözleşmeler ve sigortası bitmiş bağlı tekneler (bugün itibarıyla).
 * @param {any} client @param {string} hotelId @param {string} today @param {number} days
 */
export async function marinaAlertSummary(client, hotelId, today, days) {
  const [ending, uninsured] = await Promise.all([
    client.marinaContract.findMany({
      where: {
        hotelId,
        reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] }, checkOut: { gte: dayDate(today), lt: dayDate(addIsoDays(today, days + 1)) } },
      },
      select: {
        id: true,
        boat: {
          select: {
            name: true,
            // Yenileme: aynı teknenin bu sözleşme bitince (ya da sonra) başlayan süren / gelecek sözleşmesi.
            contracts: { where: { reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] } } }, select: { id: true, reservation: { select: { checkIn: true } } }, take: 5 },
          },
        },
        reservation: { select: { checkOut: true, room: { select: { number: true } } } },
      },
      orderBy: [{ reservation: { checkOut: 'asc' } }],
      take: SCAN_LIMIT,
    }),
    client.marinaBoat.findMany({
      where: {
        hotelId,
        OR: [{ insuranceExpiresOn: null }, { insuranceExpiresOn: { lt: dayDate(today) } }],
        contracts: { some: { reservation: { deletedAt: null, status: 'CHECKED_IN' } } },
      },
      select: { name: true, insuranceExpiresOn: true },
      orderBy: [{ name: 'asc' }],
      take: SCAN_LIMIT,
    }),
  ]);
  const notRenewed = ending.filter((row) => {
    const endDay = isoOfDate(row.reservation.checkOut);
    return !row.boat.contracts.some((other) => other.id !== row.id && isoOfDate(other.reservation.checkIn) >= endDay);
  });
  return {
    ending: { count: notRenewed.length, names: notRenewed.slice(0, NAMES_IN_ALERT).map((row) => `${row.boat.name} (${row.reservation.room?.number ?? '—'}, ${isoOfDate(row.reservation.checkOut)})`) },
    uninsured: { count: uninsured.length, names: uninsured.slice(0, NAMES_IN_ALERT).map((row) => `${row.name}${row.insuranceExpiresOn ? ` (${isoOfDate(row.insuranceExpiresOn)})` : ' (girilmemiş)'}`) },
  };
}

/**
 * Bir tesisin günlük uyarısı.
 * @param {{ id: string, timezone: string }} hotel @param {{ now?: Date }} [options]
 * @returns {Promise<number>} zil çalan uyarı sayısı (0–2)
 */
export async function runMarinaDailyCheck(hotel, { now = new Date() } = {}) {
  const settings = await loadMarinaSettings(prisma, hotel.id);
  const today = calendarToday(hotel, now);
  if (settings.lastAlertDay && settings.lastAlertDay >= today) return 0;
  return writeWithEvents(async (tx, stage) => {
    await tx.marinaSettings.upsert({ where: { hotelId: hotel.id }, create: { hotelId: hotel.id }, update: {} });
    const claimed = await tx.$executeRaw`
      UPDATE "MarinaSettings" SET "lastAlertDay" = ${today}::date
      WHERE "hotelId" = ${hotel.id} AND ("lastAlertDay" IS NULL OR "lastAlertDay" < ${today}::date)`;
    if (!claimed) return 0;
    const summary = await marinaAlertSummary(tx, hotel.id, today, settings.expiryAlertDays);
    let raised = 0;
    if (settings.expiryAlertDays > 0 && summary.ending.count > 0) {
      await raiseStaffAlert(tx, stage, {
        hotelId: hotel.id,
        kind: 'MARINA',
        severity: 'INFO',
        title: `${summary.ending.count} bağlama sözleşmesi ${settings.expiryAlertDays} gün içinde bitiyor`,
        body: `${nameList(summary.ending.names, summary.ending.count)}. Yenileme için sahipleriyle görüşün.`,
        link: '/marina/sozlesmeler',
        permission: PERMISSIONS.MARINA_VIEW,
        entityType: 'MarinaContract',
        dedupeKey: `marina-ending:${today}`,
      });
      raised += 1;
    }
    if (summary.uninsured.count > 0) {
      await raiseStaffAlert(tx, stage, {
        hotelId: hotel.id,
        kind: 'MARINA',
        severity: 'WARNING',
        title: `Sigortası olmayan / bitmiş ${summary.uninsured.count} tekne bağlı`,
        body: `${nameList(summary.uninsured.names, summary.uninsured.count)}. Poliçe bilgisini tekne kartına girin.`,
        link: '/marina/tekneler?filter=INSURANCE',
        permission: PERMISSIONS.MARINA_VIEW,
        entityType: 'MarinaBoat',
        dedupeKey: `marina-insurance:${today}`,
      });
      raised += 1;
    }
    return raised;
  });
}

/**
 * @param {{ info: Function, warn: Function, error: Function }} logger
 * @returns {() => void}
 */
export function startMarinaJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'marina-daily',
      intervalMs: DAILY_INTERVAL_MS,
      run: async () => {
        let raised = 0;
        for (const hotel of await marinaHotels()) {
          try {
            raised += await runWithContext({ correlationId: randomUUID(), actor: MARINA_SYSTEM_ACTOR }, () => runMarinaDailyCheck(hotel));
          } catch (error) {
            logger.error?.({ err: error, hotelId: hotel.id }, 'Marina günlük uyarısı çalınamadı');
          }
        }
        if (raised > 0) logger.info({ raised }, 'Marina: günlük uyarı zili');
      },
    },
  ]);
}
