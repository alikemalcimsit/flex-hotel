import { randomUUID } from 'node:crypto';
import { runWithContext } from '@hotelos/core';
import { timeshareUsesFixedWeeks, timeshareUsesPoints } from '@hotelos/hotel-contracts';
import { startRecurringJobs } from '../../lib/recurring.js';
import { allocateYear } from './allocation.js';
import { raiseOverdueDuesAlerts } from './dues.js';
import { allocatePoints } from './points.js';
import { settleHotelRentals } from './rental.js';
import { TIMESHARE_SYSTEM_ACTOR, businessToday, loadTimeshareSettings, prisma } from './shared.js';
import { licensedHotels } from '../licensing/service.js';

/**
 * Devremülkün zamanlanmış işi (yalnız sunucu sürecinde, modül 66).
 *
 * | İş                  | Sıklık | Neden |
 * |---------------------|--------|-------|
 * | Devremülk döngüsü   | 60 dk  | Yıllık dağıtım (bu yıl + gelecek yıl; ayarda otomatik dağıtım açıksa, çakışanlar elle), yılın puanları, biten kiralama haftalarının malik payı, vadesi geçmiş aidat zili |
 *
 * Her adım tekrar güvenlidir (hisse yılı / puan anahtarı / `settledAt` / `alertedAt`).
 */
const CYCLE_INTERVAL_MS = 60 * 60_000;

/** Bir tesisin döngüsü. @param {{ id: string }} hotel */
export async function runTimeshareCycle(hotel) {
  const settings = await loadTimeshareSettings(prisma, hotel.id);
  const year = Number((await businessToday(hotel.id)).slice(0, 4));
  const result = { allocated: 0, points: 0, settled: 0, alerts: 0 };
  if (settings.autoAllocate && timeshareUsesFixedWeeks(settings.mode)) {
    for (const target of [year, year + 1]) result.allocated += (await allocateYear(hotel.id, target, { retryConflicts: false })).RESERVED;
  }
  if (timeshareUsesPoints(settings.mode)) result.points = (await allocatePoints(hotel.id, year)).allocated;
  result.settled = await settleHotelRentals(hotel);
  result.alerts = await raiseOverdueDuesAlerts(hotel);
  return result;
}

/** @param {{ info: Function, warn: Function, error: Function }} logger @returns {() => void} */
export function startTimeshareJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'timeshare-cycle',
      intervalMs: CYCLE_INTERVAL_MS,
      run: async () => {
        const hotels = await licensedHotels(await prisma.hotel.findMany({ where: { vertical: 'TIMESHARE' }, select: { id: true } }), 'timeshare');
        for (const hotel of hotels) {
          try {
            const result = await runWithContext({ correlationId: randomUUID(), actor: TIMESHARE_SYSTEM_ACTOR }, () => runTimeshareCycle(hotel));
            if (Object.values(result).some((value) => value > 0)) logger.info({ hotelId: hotel.id, ...result }, 'Devremülk döngüsü');
          } catch (error) {
            logger.error?.({ err: error, hotelId: hotel.id }, 'Devremülk döngüsü çalışamadı');
          }
        }
      },
    },
  ]);
}
