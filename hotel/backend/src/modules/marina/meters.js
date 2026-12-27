import { currentActor } from '@hotelos/core';
import { MARINA_MAX_BERTHS_PER_PIER, MARINA_METER_KIND_LABELS, MARINA_METER_UNITS, marinaMeterCharge, zonedWallTimeToUtc } from '@hotelos/hotel-contracts';
import { Prisma } from '@prisma/client';
import { recordAudit } from '../../lib/audit.js';
import { decodeCursor, encodeCursor, olderThan } from '../../lib/cursor.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { reverseItems } from '../folios/posting.js';
import { addIsoDays, assertMarina, berthedContract, businessToday, loadMarinaSettings, money, postMarinaCharge, prisma, stageMarinaChange } from './shared.js';

/**
 * Sayaç okuma (modül 67): bağlama yerinin elektrik / su sayacı okunur, tüketim önceki okumadan hesaplanır ve yerdeki
 * (bağlı) teknenin folyosuna kalem yazılır (birim fiyat ayardan, okuma anında okumaya yazılır). Yer boşsa okuma
 * başlangıç değeri olur (kimseye yazılmaz). Sayaç değiştiyse tüketim yeni değerdir.
 *
 * Eşzamanlılık: okuma bağlama yeri satırını kilitler (aynı sayacın iki okuması sıraya girer, "önceki okuma" tutarlı).
 * Kilit sırası: bağlama yeri → rezervasyon → folyo. Çift gönderim (aynı istek kimliği) ikinci okuma / ikinci kalem
 * yazmaz.
 */

const PRICE_FIELD = { ELECTRICITY: 'electricityPrice', WATER: 'waterPrice' };
const decimalText = (value) => String(value).replace('.', ',');

/** Bağlama yeri satırını kilitler (silinmişse 404). */
async function lockBerth(tx, hotelId, berthId) {
  const rows = await tx.$queryRaw`SELECT "roomId", "hasWater" FROM "MarinaBerth" WHERE "roomId" = ${berthId} AND "hotelId" = ${hotelId} AND "deletedAt" IS NULL FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError('Bağlama yeri bulunamadı');
  return rows[0];
}

/** @param {any} row */
function toReadingDto(row) {
  return {
    id: row.id,
    berthId: row.berthId,
    berth: row.berth?.room?.number ?? null,
    kind: row.kind,
    value: money(row.value),
    previousValue: money(row.previousValue),
    consumption: money(row.consumption),
    unitPrice: row.unitPrice.toFixed(4),
    amount: money(row.amount),
    meterReplaced: row.meterReplaced,
    contractId: row.contractId,
    boatName: row.contract?.boat?.name ?? null,
    charged: Boolean(row.folioItemId),
    note: row.note,
    readAt: row.readAt.toISOString(),
    recordedBy: row.recordedBy,
  };
}

const READING_INCLUDE = { berth: { select: { room: { select: { number: true } } } }, contract: { select: { boat: { select: { name: true } } } } };

/**
 * Sayaç turu: iskelenin bağlama yerleri (doğal sırayla), sayaç numaraları, son okuma ve yerdeki tekne. Su turunda
 * yalnız suyu olan yerler. Bir iskele en fazla `MARINA_MAX_BERTHS_PER_PIER` yerdir (açılışta sınırlı).
 * @param {string} hotelId @param {{ pierId: string, kind: 'ELECTRICITY' | 'WATER' }} query
 */
export async function meterRound(hotelId, { pierId, kind }) {
  const hotel = await assertMarina(hotelId);
  const pier = await prisma.marinaPier.findFirst({ where: { id: pierId, hotelId }, select: { id: true, code: true, name: true } });
  if (!pier) throw new NotFoundError('İskele bulunamadı');
  const [berths, settings] = await Promise.all([
    prisma.marinaBerth.findMany({
      where: { hotelId, pierId, room: { deletedAt: null }, ...(kind === 'WATER' ? { hasWater: true } : {}) },
      select: {
        roomId: true,
        electricMeterNo: true,
        waterMeterNo: true,
        room: {
          select: {
            number: true,
            reservations: {
              where: { deletedAt: null, status: 'CHECKED_IN', marinaContract: { isNot: null } },
              take: 1,
              select: { marinaContract: { select: { id: true, boat: { select: { name: true } } } } },
            },
          },
        },
      },
      orderBy: [{ sortKey: 'asc' }],
      take: MARINA_MAX_BERTHS_PER_PIER,
    }),
    loadMarinaSettings(prisma, hotelId),
  ]);
  const ids = berths.map((berth) => berth.roomId);
  // Her sayacın son okuması tek sorguda (DISTINCT ON; [berthId, kind, readAt] indeksiyle).
  const last =
    ids.length === 0
      ? []
      : await prisma.$queryRaw`
          SELECT DISTINCT ON ("berthId") "berthId", "value", "readAt"
          FROM "MarinaMeterReading"
          WHERE "hotelId" = ${hotelId} AND "kind"::text = ${kind} AND "berthId" IN (${Prisma.join(ids)})
          ORDER BY "berthId", "readAt" DESC`;
  const lastBy = new Map(last.map((row) => [row.berthId, row]));
  return {
    pier,
    kind,
    unit: MARINA_METER_UNITS[kind],
    unitPrice: settings[PRICE_FIELD[kind]],
    currency: hotel.currency,
    items: berths.map((berth) => {
      const previous = lastBy.get(berth.roomId);
      const contract = berth.room.reservations[0]?.marinaContract ?? null;
      return {
        berthId: berth.roomId,
        number: berth.room.number,
        meterNo: kind === 'WATER' ? berth.waterMeterNo : berth.electricMeterNo,
        lastValue: previous ? Number(previous.value).toFixed(2) : null,
        lastReadAt: previous ? previous.readAt.toISOString() : null,
        contractId: contract?.id ?? null,
        boatName: contract?.boat.name ?? null,
      };
    }),
  };
}

/**
 * Okuma kaydeder; yerde bağlı tekne ve tutar varsa folyosuna kalem yazar.
 * @param {string} hotelId @param {any} input `marinaMeterReadingSchema` çıktısı
 */
export async function recordReading(hotelId, input) {
  await assertMarina(hotelId);
  const prior = await prisma.marinaMeterReading.findFirst({ where: { hotelId, requestId: input.requestId }, include: READING_INCLUDE });
  if (prior) return toReadingDto(prior);
  const today = await businessToday(hotelId);
  const actor = currentActor();
  try {
    const id = await writeWithEvents(async (tx, stage) => {
      const berth = await lockBerth(tx, hotelId, input.berthId);
      if (input.kind === 'WATER' && !berth.hasWater) throw new ValidationError('Bu bağlama yerinde su yok', { field: 'kind' });
      const [previous, contract, settings, room] = await Promise.all([
        tx.marinaMeterReading.findFirst({ where: { hotelId, berthId: input.berthId, kind: input.kind }, orderBy: [{ readAt: 'desc' }, { id: 'desc' }], select: { value: true } }),
        berthedContract(tx, hotelId, input.berthId),
        loadMarinaSettings(tx, hotelId),
        tx.room.findFirst({ where: { id: input.berthId, hotelId }, select: { number: true } }),
      ]);
      const unitPrice = settings[PRICE_FIELD[input.kind]];
      const previousValue = previous ? money(previous.value) : null;
      const charge = marinaMeterCharge({ value: input.value, previousValue, meterReplaced: input.meterReplaced, unitPrice, kind: input.kind });
      if (charge.problem) throw new ValidationError(charge.problem, { field: 'value' });

      const reading = await tx.marinaMeterReading.create({
        data: {
          hotelId,
          berthId: input.berthId,
          kind: input.kind,
          value: input.value,
          previousValue,
          consumption: charge.consumption,
          unitPrice,
          amount: contract ? charge.amount : '0',
          meterReplaced: input.meterReplaced,
          contractId: contract?.marinaContract.id ?? null,
          requestId: input.requestId,
          note: input.note ?? null,
          recordedBy: actor,
        },
      });
      let folioItemId = null;
      if (contract && Number(charge.amount) > 0) {
        const unit = MARINA_METER_UNITS[input.kind];
        folioItemId = await postMarinaCharge(tx, stage, hotelId, {
          reservationId: contract.id,
          description: `${MARINA_METER_KIND_LABELS[input.kind]} ${room.number}: ${decimalText(charge.consumption)} ${unit} × ${decimalText(unitPrice)} (${previousValue === null ? '—' : decimalText(previousValue)} → ${decimalText(input.value)})`,
          amount: charge.amount,
          serviceDate: today,
          sourceKey: `marina-meter:${reading.id}`,
        });
        await tx.marinaMeterReading.update({ where: { id: reading.id }, data: { folioItemId } });
      }
      await recordAudit(tx, {
        hotelId,
        entity: 'MarinaMeterReading',
        entityId: reading.id,
        action: 'CREATE',
        after: { berth: room.number, kind: input.kind, value: input.value, previousValue, consumption: charge.consumption, unitPrice, amount: contract ? charge.amount : '0.00', meterReplaced: input.meterReplaced, boat: contract?.marinaContract.boat.name ?? null, folioItemId },
      });
      await stageMarinaChange(stage, hotelId, 'METER', reading.id);
      return reading.id;
    });
    return toReadingDto(await prisma.marinaMeterReading.findFirst({ where: { id, hotelId }, include: READING_INCLUDE }));
  } catch (error) {
    // Aynı istek kimliğiyle eşzamanlı ikinci gönderim: birincinin okuması döner.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.marinaMeterReading.findFirst({ where: { hotelId, requestId: input.requestId }, include: READING_INCLUDE });
      if (existing) return toReadingDto(existing);
    }
    throw error;
  }
}

/**
 * Sayacın SON okumasını geri alır (yanlış yazılan değer): folyo kalemi ters kayıtla düşer, okuma silinir (denetim
 * kaydında durur); sonraki okuma bir öncekinden hesaplanır. Yalnız son okuma geri alınır (ara okuma zinciri bozar).
 * @param {string} hotelId @param {string} readingId @param {{ reason: string }} input
 */
export async function voidReading(hotelId, readingId, { reason }) {
  await assertMarina(hotelId);
  const today = await businessToday(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const found = await tx.marinaMeterReading.findFirst({ where: { id: readingId, hotelId }, select: { berthId: true } });
    if (!found) throw new NotFoundError('Okuma bulunamadı');
    await lockBerth(tx, hotelId, found.berthId);
    const reading = await tx.marinaMeterReading.findFirst({ where: { id: readingId, hotelId }, include: { ...READING_INCLUDE, contract: { select: { reservationId: true, boat: { select: { name: true } } } } } });
    if (!reading) throw new NotFoundError('Okuma bulunamadı');
    const latest = await tx.marinaMeterReading.findFirst({ where: { hotelId, berthId: reading.berthId, kind: reading.kind }, orderBy: [{ readAt: 'desc' }, { id: 'desc' }], select: { id: true } });
    if (latest.id !== reading.id) throw new ConflictError('Yalnız sayacın son okuması geri alınabilir; önce sonrakileri geri alın', 'NOT_LATEST_READING');
    if (reading.folioItemId) {
      await lockReservations(tx, hotelId, [reading.contract.reservationId]);
      await reverseItems(tx, stage, { hotelId, itemIds: [reading.folioItemId], withSplits: true, reason: `Sayaç okuması geri alındı: ${reason}`, serviceDate: today });
    }
    await tx.marinaMeterReading.delete({ where: { id: reading.id } });
    await recordAudit(tx, { hotelId, entity: 'MarinaMeterReading', entityId: reading.id, action: 'DELETE', before: { ...toReadingDto(reading), reason } });
    await stageMarinaChange(stage, hotelId, 'METER', reading.id);
  });
}

/**
 * Okumalar (en yeni önce). Gün aralığı otelin saat dilimindedir.
 * @param {string} hotelId @param {{ berthId?: string, kind?: string, from?: string, to?: string, cursor?: string, limit: number }} query
 */
export async function listReadings(hotelId, { berthId, kind, from, to, cursor, limit }) {
  const hotel = await assertMarina(hotelId);
  const after = decodeCursor(cursor);
  if (cursor && !after) throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  if (from && to && to < from) throw new ValidationError('Bitiş günü başlangıçtan önce olamaz', { field: 'to' });
  const and = [{ hotelId }];
  if (berthId) and.push({ berthId });
  if (kind) and.push({ kind });
  if (from) and.push({ readAt: { gte: zonedWallTimeToUtc(`${from}T00:00`, hotel.timezone) } });
  if (to) and.push({ readAt: { lt: zonedWallTimeToUtc(`${addIsoDays(to, 1)}T00:00`, hotel.timezone) } });
  if (after) and.push(olderThan('readAt', after));
  const rows = await prisma.marinaMeterReading.findMany({ where: { AND: and }, include: READING_INCLUDE, orderBy: [{ readAt: 'desc' }, { id: 'desc' }], take: limit + 1 });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map(toReadingDto), nextCursor: rows.length > limit && last ? encodeCursor({ at: last.readAt, id: last.id }) : null };
}
