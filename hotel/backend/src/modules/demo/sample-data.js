import { addDays, runWithContext, toIsoDay } from '@hotelos/core';
import { createReservationSchema } from '@hotelos/hotel-contracts';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { createReservation } from '../reservations/service.js';

/**
 * Demo oteline örnek rezervasyonlar (modül 105): gerçek rezervasyon servisinden geçer (fiyat, müsaitlik, misafir kartı,
 * olaylar). Her biri ayrı denenir; biri başarısız olursa diğerleri açılır. Kişisel veri yoktur: adlar uydurmadır, telefonlar
 * geçersiz (`+90 500 000 00 xx`) örnek aralıktadır.
 */

export const SAMPLE_ACTOR = 'demo · örnek veri';

const GUESTS = Object.freeze([
  ['Elif', 'Yıldız'], ['Mehmet', 'Kaya'], ['Zeynep', 'Demir'], ['Can', 'Aksoy'], ['Ayşe', 'Çelik'],
  ['Burak', 'Şahin'], ['Deniz', 'Arslan'], ['Selin', 'Koç'], ['Emre', 'Polat'], ['Gül', 'Özkan'],
]);

/** (başlangıç günü, gece sayısı, yetişkin, çocuk) — bugünden itibaren dağılmış. */
const STAYS = Object.freeze([
  [0, 2, 2, 0], [0, 3, 2, 1], [1, 2, 1, 0], [1, 4, 2, 2], [2, 3, 2, 0],
  [3, 2, 2, 1], [4, 5, 2, 0], [5, 2, 1, 0], [7, 3, 3, 1], [9, 2, 2, 0],
]);

/**
 * @param {string} hotelId
 * @returns {Promise<number>} açılan rezervasyon sayısı
 */
export async function seedSampleReservations(hotelId) {
  const [types, businessDate] = await Promise.all([
    prisma.roomType.findMany({ where: { hotelId, deletedAt: null }, select: { id: true }, orderBy: { code: 'asc' } }),
    getBusinessDate(hotelId),
  ]);
  if (types.length === 0) return 0;

  let created = 0;
  for (const [index, [offset, nights, adults, children]] of STAYS.entries()) {
    const [firstName, lastName] = GUESTS[index % GUESTS.length];
    const type = types[index % types.length];
    const checkIn = toIsoDay(addDays(businessDate, offset));
    const checkOut = toIsoDay(addDays(businessDate, offset + nights));
    try {
      const input = createReservationSchema.parse({
        guest: { firstName, lastName, phone: `+90 500 000 00 ${String(10 + index)}`, nationality: 'TR' },
        roomTypeId: type.id,
        adults,
        children,
        boardType: 'BB',
        checkIn,
        checkOut,
        requestId: randomUUID(),
        notes: 'Örnek veri',
      });
      await runWithContext({ actor: SAMPLE_ACTOR }, () => createReservation(hotelId, input, { createdBy: SAMPLE_ACTOR }));
      created += 1;
    } catch {
      // Örnek veri en iyi çabayla: bir rezervasyon (ör. oda tipinde yer yok) kurulumu bozmaz.
    }
  }
  return created;
}
