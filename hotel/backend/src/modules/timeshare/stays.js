import { randomUUID } from 'node:crypto';
import { createReservationSchema } from '@hotelos/hotel-contracts';
import { ConflictError } from '../../lib/errors.js';
import { createReservation } from '../reservations/service.js';

/**
 * Devremülk konaklamaları (modül 66) çekirdeğin rezervasyonudur: malik kullanımı ve puanla konaklama 0 TL (elle fiyat, not
 * "Malik kullanımı" / "Puanla konaklama"), daire atanmış, onaylı. Devremülk kaydı `onCreated` kancasıyla aynı transaction'da
 * yazılır: kayıt yazılamazsa rezervasyon da açılmaz.
 */

/** Dağıtım yarışında ikinci süreç: kancadan atılır, rezervasyon geri alınır. */
export class AlreadyAllocatedError extends ConflictError {
  constructor() {
    super('Bu hissenin bu yılı zaten dağıtılmış', 'ALREADY_ALLOCATED');
  }
}

/**
 * @param {string} hotelId
 * @param {{ guestId: string, room: { id: string, roomTypeId: string }, checkIn: string, checkOut: string, notes: string, priceNote: string, reason: string,
 *   onCreated: (tx: any, stage: Function, reservationId: string) => Promise<void> }} input
 * @returns {Promise<string>} rezervasyon kimliği
 */
export async function openTimeshareStay(hotelId, { guestId, room, checkIn, checkOut, notes, priceNote, reason, onCreated }) {
  const reservationInput = createReservationSchema.parse({
    guestId,
    roomTypeId: room.roomTypeId,
    adults: 1,
    children: 0,
    boardType: 'RO',
    checkIn,
    checkOut,
    status: 'CONFIRMED',
    source: 'UI',
    notes: notes.slice(0, 1000),
    requestId: randomUUID(),
    roomId: room.id,
    manualTotal: '0',
    // Malik kendi hakkını kullanır: "ücretsiz oda" değildir.
    marketSegment: 'OTHER',
    priceNote: priceNote.slice(0, 200),
  });
  const result = await createReservation(hotelId, reservationInput, { canOverridePrice: true, approvalAllowed: false, assignReason: reason, onCreated });
  if (!result.reservationId) throw new ConflictError('Rezervasyon açılamadı', 'NOT_CREATED');
  return result.reservationId;
}

/**
 * İki rezervasyonun misafirini (ödeyeni) değiştirir — malikler arası takas (çağıranın transaction'ında, rezervasyonlar kilitli).
 * Konaklamaya henüz girilmemiştir; folyo varsa ödeyen de değişir.
 * @param {any} tx @param {Function} stage @param {string} hotelId
 * @param {Array<{ reservationId: string, fromGuestId: string, toGuestId: string }>} moves
 */
export async function moveStayGuests(tx, stage, hotelId, moves) {
  for (const move of moves) {
    // Konuk satırları girişte yazılır; girişten önce varsa (eski / yeni malik) silinir, girişte yeniden kurulur.
    await tx.reservationGuest.deleteMany({ where: { hotelId, reservationId: move.reservationId, guestId: { in: [move.fromGuestId, move.toGuestId] } } });
  }
  for (const move of moves) {
    const updated = await tx.reservation.update({ where: { id: move.reservationId }, data: { guestId: move.toGuestId }, select: { id: true, hotelId: true, roomTypeId: true, checkIn: true, checkOut: true } });
    await tx.folio.updateMany({ where: { hotelId, reservationId: move.reservationId, guestId: move.fromGuestId }, data: { guestId: move.toGuestId } });
    await stage('reservation.updated', { hotelId, reservationId: updated.id, roomTypeId: updated.roomTypeId, checkIn: updated.checkIn, checkOut: updated.checkOut, changedFields: ['guestId'] });
  }
}
