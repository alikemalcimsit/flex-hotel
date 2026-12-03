import { startRecurringJobs } from '../../lib/recurring.js';
import { runHotelBilling } from './billing.js';
import { prisma } from './shared.js';
import { licensedHotels } from '../licensing/service.js';

/**
 * Apart'ın zamanlanmış işi (yalnız sunucu sürecinde, modül 64).
 *
 * | İş            | Sıklık | Neden |
 * |---------------|--------|-------|
 * | Aylık döngü   | 30 dk  | Vadesi gelmiş kira dönemlerini kapatır (aidat, cariye aktarım, folyo kapanışı → fatura taslağı) |
 *
 * Dönem sözleşmenin rezervasyonu kilitlenerek işlenir; iki süreç aynı dönemi iki kez işleyemez (dönem satırı + anahtarlı kalem).
 */
const BILLING_INTERVAL_MS = 30 * 60_000;

/** @param {{ info: Function, warn: Function, error: Function }} logger @returns {() => void} */
export function startApartmentJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'apartment-billing',
      intervalMs: BILLING_INTERVAL_MS,
      run: async () => {
        const hotels = await licensedHotels(await prisma.hotel.findMany({ where: { vertical: 'APARTMENT' }, select: { id: true } }), 'apartment');
        for (const hotel of hotels) {
          try {
            const { done, failed } = await runHotelBilling(hotel, { logger });
            if (done > 0 || failed > 0) logger.info({ hotelId: hotel.id, done, failed }, 'Apart: kira dönemleri');
          } catch (error) {
            logger.error?.({ err: error, hotelId: hotel.id }, 'Apart: aylık döngü çalışamadı');
          }
        }
      },
    },
  ]);
}
