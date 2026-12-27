import { recordAudit } from '../../lib/audit.js';

/**
 * Misafirin online check-in'de yazdığı geliş saati ve ödeme tercihi rezervasyon kartına geçer (paket A): kat
 * hizmetleri odayı ona göre hazırlar, resepsiyon kartta görür.
 *
 * - Geliş saatinde misafirin son sözü geçerlidir (personelin tahminini değiştirir); boş bıraktıysa karttaki kalır.
 * - Ödeme şekli yalnız kartta boşsa yazılır: "şirket / acente öder" gibi beyanla cariye geçilmez, anlaşmayı personel bilir.
 */

/** Online check-in tercihi → rezervasyondaki ödeme şekli. Listede olmayan tercih karta yazılmaz. */
const PLANNED_PAYMENT_OF = Object.freeze({ CARD_AT_DESK: 'CARD', CASH_AT_DESK: 'CASH' });

/**
 * Çağıran rezervasyonu kilitlemiş olmalı.
 * @param {any} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {{ hotelId: string, reservationId: string, arrivalTime: string | null, paymentPreference: string }} input
 */
export async function applyGuestPlan(tx, stage, { hotelId, reservationId, arrivalTime, paymentPreference }) {
  const current = await tx.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: { roomTypeId: true, checkIn: true, checkOut: true, expectedArrivalTime: true, plannedPayment: true },
  });
  if (!current) return;
  const data = {
    ...(arrivalTime && arrivalTime !== current.expectedArrivalTime ? { expectedArrivalTime: arrivalTime } : {}),
    ...(!current.plannedPayment && PLANNED_PAYMENT_OF[paymentPreference] ? { plannedPayment: PLANNED_PAYMENT_OF[paymentPreference] } : {}),
  };
  const changedFields = Object.keys(data);
  if (changedFields.length === 0) return;
  await tx.reservation.update({ where: { id: reservationId }, data });
  await recordAudit(tx, {
    hotelId,
    entity: 'Reservation',
    entityId: reservationId,
    action: 'UPDATE',
    before: Object.fromEntries(changedFields.map((field) => [field, current[field]])),
    after: data,
  });
  await stage('reservation.updated', { hotelId, reservationId, roomTypeId: current.roomTypeId, checkIn: current.checkIn, checkOut: current.checkOut, changedFields });
}
