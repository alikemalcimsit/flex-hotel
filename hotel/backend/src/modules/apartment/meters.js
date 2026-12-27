import { currentActor } from '@hotelos/core';
import { APARTMENT_METER_KIND_LABELS, APARTMENT_METER_UNITS, apartmentMeterCharge } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { lockReservations, lockRooms } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { reverseItems } from '../folios/posting.js';
import { assertApartment, businessToday, dayDate, fullName, isoOfDate, loadApartmentSettings, money, postApartmentCharge, prisma, stageApartmentChange } from './shared.js';

/**
 * Sayaç okuması (modül 64): daire + tür başına son okumadan tüketim × birim fiyat (ayar) → okuma günü dairede oturan kiracının
 * folyosuna kalem (kaynak APARTMENT; geriye tarihli okuma o gün oturan kiracıya). Boş dairede okuma başlangıç değeri olur (kalem yok). Yalnız son okuma geri alınır (ters kayıt).
 */

/** @param {any} row */
const toDto = (row) => ({
  id: row.id,
  roomId: row.roomId,
  unit: row.room?.number ?? null,
  kind: row.kind,
  kindLabel: APARTMENT_METER_KIND_LABELS[row.kind],
  unitLabel: APARTMENT_METER_UNITS[row.kind],
  value: money(row.value),
  previousValue: money(row.previousValue),
  consumption: money(row.consumption),
  unitPrice: row.unitPrice.toFixed(4),
  amount: money(row.amount),
  meterReplaced: row.meterReplaced,
  readOn: isoOfDate(row.readOn),
  reservationId: row.reservationId,
  folioItemId: row.folioItemId,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
});

/** @param {string} hotelId @param {any} input `apartmentMeterReadingSchema` çıktısı */
export async function recordReading(hotelId, input) {
  await assertApartment(hotelId);
  const prior = await prisma.apartmentMeterReading.findFirst({ where: { hotelId, requestId: input.requestId }, include: { room: { select: { number: true } } } });
  if (prior) return toDto(prior);
  const [today, settings] = await Promise.all([businessToday(hotelId), loadApartmentSettings(prisma, hotelId)]);
  const readOn = input.readOn ?? today;
  if (readOn > today) throw new ValidationError('Okuma günü bugünden sonra olamaz', { field: 'readOn' });
  const actor = currentActor();
  // Okuma gününde dairede oturan kiracı (çıkış günü çıkan kiracıya sayılır).
  const coveringLease = (client) =>
    client.lease.findFirst({
      where: { hotelId, reservation: { roomId: input.unitId, deletedAt: null, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] }, checkIn: { lte: dayDate(readOn) }, checkOut: { gte: dayDate(readOn) } } },
      orderBy: { reservation: { checkIn: 'asc' } },
      select: { reservationId: true, guest: { select: { firstName: true, lastName: true } } },
    });
  let id;
  try {
    id = await writeWithEvents(async (tx, stage) => {
      // Kilit sırası çekirdekle aynı: önce rezervasyon, sonra oda (oda kilidinden sonra rezervasyon kilitlenmez).
      const candidate = await coveringLease(tx);
      if (candidate) await lockReservations(tx, hotelId, [candidate.reservationId]);
      await lockRooms(tx, hotelId, [input.unitId]);
      const room = await tx.room.findFirst({ where: { id: input.unitId, hotelId, deletedAt: null }, select: { id: true, number: true } });
      if (!room) throw new NotFoundError('Daire bulunamadı');
      const tenant = await coveringLease(tx);
      if ((tenant?.reservationId ?? null) !== (candidate?.reservationId ?? null)) throw new ConflictError('Dairenin kiracısı bu arada değişti; tekrar deneyin', 'TENANT_CHANGED');
      const last = await tx.apartmentMeterReading.findFirst({ where: { hotelId, roomId: room.id, kind: input.kind, undoneAt: null }, orderBy: [{ readOn: 'desc' }, { createdAt: 'desc' }], select: { value: true, readOn: true } });
      if (last && isoOfDate(last.readOn) > readOn) throw new ValidationError(`Bu sayacın ${isoOfDate(last.readOn)} tarihli okuması var; daha eski güne okuma girilemez`, { field: 'readOn' });
      const unitPrice = settings.meterPrices[input.kind];
      const charge = apartmentMeterCharge({ value: input.value, previousValue: last ? money(last.value) : null, meterReplaced: input.meterReplaced, unitPrice, kind: input.kind });
      if (charge.problem) throw new ValidationError(charge.problem, { field: 'value' });
      const created = await tx.apartmentMeterReading.create({
        data: { hotelId, roomId: room.id, kind: input.kind, value: input.value, previousValue: last ? last.value : null, consumption: charge.consumption, unitPrice, amount: tenant ? charge.amount : '0', meterReplaced: input.meterReplaced, readOn: dayDate(readOn), reservationId: tenant?.reservationId ?? null, requestId: input.requestId, createdBy: actor },
      });
      if (tenant && Number(charge.amount) > 0) {
        const label = `${APARTMENT_METER_KIND_LABELS[input.kind]} ${charge.consumption} ${APARTMENT_METER_UNITS[input.kind]} × ${unitPrice}`;
        const folioItemId = await postApartmentCharge(tx, stage, hotelId, { reservationId: tenant.reservationId, description: label, amount: charge.amount, serviceDate: readOn, sourceKey: `APT_METER:${created.id}` });
        await tx.apartmentMeterReading.update({ where: { id: created.id }, data: { folioItemId } });
      }
      await recordAudit(tx, { hotelId, entity: 'ApartmentMeterReading', entityId: created.id, action: 'CREATE', after: { unit: room.number, kind: input.kind, value: input.value, consumption: charge.consumption, amount: tenant ? charge.amount : '0', tenant: tenant ? fullName(tenant.guest) : null } });
      await stageApartmentChange(stage, hotelId, 'METER', created.id);
      return created.id;
    });
  } catch (error) {
    // Aynı istek kimliğiyle eşzamanlı ikinci gönderim: ilk kayıt döner.
    if (error?.code !== 'P2002') throw error;
    const existing = await prisma.apartmentMeterReading.findFirst({ where: { hotelId, requestId: input.requestId }, include: { room: { select: { number: true } } } });
    if (!existing) throw error;
    return toDto(existing);
  }
  return toDto(await prisma.apartmentMeterReading.findUnique({ where: { id }, include: { room: { select: { number: true } } } }));
}

/**
 * Son okumayı geri al (gerekçeli): kalemi ters kayıtla düşer, okuma "geri alındı" işaretlenir (silinmez).
 * @param {string} hotelId @param {string} readingId @param {{ reason: string }} input
 */
export async function undoReading(hotelId, readingId, { reason }) {
  await assertApartment(hotelId);
  const [today, actor] = [await businessToday(hotelId), currentActor()];
  await writeWithEvents(async (tx, stage) => {
    const found = await tx.apartmentMeterReading.findFirst({ where: { id: readingId, hotelId }, select: { roomId: true, reservationId: true } });
    if (!found) throw new NotFoundError('Okuma bulunamadı');
    // Kilit sırası: rezervasyon → oda.
    if (found.reservationId) await lockReservations(tx, hotelId, [found.reservationId]);
    await lockRooms(tx, hotelId, [found.roomId]);
    const reading = await tx.apartmentMeterReading.findFirst({ where: { id: readingId, hotelId } });
    if (reading.undoneAt) throw new ConflictError('Okuma zaten geri alınmış', 'ALREADY_UNDONE');
    const latest = await tx.apartmentMeterReading.findFirst({ where: { hotelId, roomId: reading.roomId, kind: reading.kind, undoneAt: null }, orderBy: [{ readOn: 'desc' }, { createdAt: 'desc' }], select: { id: true } });
    if (latest?.id !== reading.id) throw new ConflictError('Yalnız sayacın son okuması geri alınabilir; önce sonrakileri geri alın', 'NOT_LATEST_READING');
    if (reading.folioItemId && reading.reservationId) {
      const item = await tx.folioItem.findFirst({ where: { id: reading.folioItemId, hotelId }, select: { folio: { select: { status: true } } } });
      if (item?.folio.status !== 'OPEN') throw new ConflictError('Kalemin folyosu kapanmış (dönem faturalandı); düzeltmeyi açık folyoya elle indirim / iade olarak yapın.', 'FOLIO_CLOSED');
      await reverseItems(tx, stage, { hotelId, itemIds: [reading.folioItemId], withSplits: true, reason: `Sayaç okuması geri alındı: ${reason}`, serviceDate: today });
    }
    await tx.apartmentMeterReading.update({ where: { id: reading.id }, data: { undoneAt: new Date(), undoneBy: actor, undoReason: reason } });
    await recordAudit(tx, { hotelId, entity: 'ApartmentMeterReading', entityId: reading.id, action: 'UPDATE', after: { undone: true, reason } });
    await stageApartmentChange(stage, hotelId, 'METER', reading.id);
  });
}

/** Okumalar (en yeni önce, en çok 200). @param {string} hotelId @param {{ unitId?: string, kind?: string }} query */
export async function listReadings(hotelId, { unitId, kind } = {}) {
  await assertApartment(hotelId);
  const rows = await prisma.apartmentMeterReading.findMany({
    where: { hotelId, undoneAt: null, ...(unitId ? { roomId: unitId } : {}), ...(kind ? { kind } : {}) },
    include: { room: { select: { number: true } } },
    orderBy: [{ readOn: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });
  return rows.map(toDto);
}
