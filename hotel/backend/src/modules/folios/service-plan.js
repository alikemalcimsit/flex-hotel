import { toIsoDay, toMoneyString } from '@hotelos/core';
import { stayServiceDates } from '@hotelos/hotel-contracts';

/**
 * Planlı hizmetlerin günü gelmiş kalemleri (paket B), yazmadan. Gece çalışması, çıkış ve ekranların önizlemesi
 * aynı listeyi kullanır. Her günün anahtarı tekildir (`service:<hizmet>:<gün>`): işlenmiş gün, sonradan iptal
 * edilmiş olsa da yeniden işlenmez (misafir o gün hizmeti almadıysa kararı personel vermiştir).
 */

/** @param {string} serviceId @param {string} day */
export const serviceSourceKey = (serviceId, day) => `service:${serviceId}:${day}`;

/** Tablo satırı → sözleşmenin okuduğu hâli. @param {any} row */
export const servicePlan = (row) => ({ weekdays: row.weekdays, fromDate: toIsoDay(row.fromDate), toDate: toIsoDay(row.toDate) });

/**
 * @param {import('@prisma/client').Prisma.TransactionClient | any} client
 * @param {string} hotelId
 * @param {string[]} reservationIds
 * @param {{ through: string }} options bu güne kadar (dahil)
 * @returns {Promise<import('./posting.js').PostingSpec[]>}
 */
export async function planServiceSpecs(client, hotelId, reservationIds, { through }) {
  const services = await client.stayService.findMany({
    where: { hotelId, reservationId: { in: reservationIds }, cancelledAt: null, fromDate: { lte: new Date(`${through}T00:00:00.000Z`) } },
    select: {
      id: true,
      reservationId: true,
      type: true,
      description: true,
      amount: true,
      quantity: true,
      weekdays: true,
      fromDate: true,
      toDate: true,
      reservation: { select: { checkIn: true, checkOut: true } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const specs = services.flatMap((service) =>
    stayServiceDates(servicePlan(service), {
      checkIn: toIsoDay(service.reservation.checkIn),
      checkOut: toIsoDay(service.reservation.checkOut),
      through,
    }).map((day) => ({
      reservationId: service.reservationId,
      type: service.type,
      taxCategory: service.type,
      description: service.description,
      amount: toMoneyString(String(service.amount)),
      quantity: service.quantity,
      serviceDate: day,
      source: 'PLANNED_SERVICE',
      sourceKey: serviceSourceKey(service.id, day),
    })),
  );
  if (specs.length === 0) return [];
  const posted = await client.folioItem.findMany({
    where: { hotelId, sourceKey: { in: specs.map((spec) => spec.sourceKey) } },
    select: { sourceKey: true },
  });
  const done = new Set(posted.map((item) => item.sourceKey));
  return specs.filter((spec) => !done.has(spec.sourceKey));
}
