import { boatFitProblems, roomAcceptsGender } from '@hotelos/hotel-contracts';
import { ConflictError } from '../../lib/errors.js';

/** Ölçü (Decimal) → "12.40" (karşılaştırma metinle, kayan noktasız). */
const size = (value) => (value === null || value === undefined ? null : value.toFixed(2));

/**
 * Dikey paketlerin yerleştirme kuralı — çekirdeğin oda atamasında ve oda değişikliğinde (oda tipi ve oda kilitliyken):
 *
 * - Marina (modül 67): sözleşmeli tekne yalnız bağlama yerine ve sığdığı yere (boy, en, su çekimi) taşınır.
 * - Yurt (modül 65): kayıtlı öğrenci yalnız yurt yatağına ve cinsiyetine uygun odaya taşınır.
 *
 * Paket kaydı olmayan konaklamaya (sıradan otel rezervasyonu) dokunmaz. Anahtarla iki küçük sorgu; paket kaydı yeni
 * açılırken (aynı transaction'da, atamadan sonra yazılır) kural paketin kendi servisinde denetlenir.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ id: string, number: string, dormRoomId?: string | null }} room hedef oda
 */
export async function assertVerticalPlacement(tx, hotelId, reservationId, room) {
  const contract = await tx.marinaContract.findFirst({
    where: { reservationId, hotelId },
    select: { boat: { select: { name: true, length: true, beam: true, draft: true } } },
  });
  if (contract) {
    const berth = await tx.marinaBerth.findFirst({ where: { roomId: room.id, hotelId }, select: { maxLength: true, maxBeam: true, maxDraft: true } });
    if (!berth) throw new ConflictError(`${room.number} bir bağlama yeri değil; tekne yalnız bağlama yerine taşınabilir.`, 'NOT_A_BERTH');
    const problems = boatFitProblems(
      { length: size(contract.boat.length), beam: size(contract.boat.beam), draft: size(contract.boat.draft) },
      { maxLength: size(berth.maxLength), maxBeam: size(berth.maxBeam), maxDraft: size(berth.maxDraft) },
    );
    if (problems.length > 0) {
      throw new ConflictError(`${contract.boat.name} ${room.number} yerine sığmıyor: ${problems.join(', ')}.`, 'BOAT_DOES_NOT_FIT', { problems });
    }
    return;
  }

  const enrollment = await tx.dormEnrollment.findFirst({
    where: { reservationId, hotelId },
    select: { student: { select: { guest: { select: { gender: true } } } } },
  });
  if (enrollment) {
    const dormRoom = room.dormRoomId ? await tx.dormRoom.findFirst({ where: { id: room.dormRoomId, hotelId }, select: { gender: true } }) : null;
    if (!dormRoom) throw new ConflictError(`${room.number} bir yurt yatağı değil; öğrenci yalnız yurt yatağına taşınabilir.`, 'NOT_A_BED');
    if (!roomAcceptsGender(dormRoom.gender, enrollment.student.guest.gender)) {
      throw new ConflictError(`${room.number} yatağının odası bu öğrencinin cinsiyetine uygun değil.`, 'GENDER_CONFLICT');
    }
  }
}
