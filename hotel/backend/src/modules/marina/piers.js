import { currentActor } from '@hotelos/core';
import { MARINA_MAX_BERTHS_PER_PIER, berthNumber, berthSortKey, boatFitProblems } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockRoomTypes, lockRooms } from '../../lib/locks.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { changeRoomTypeInTransaction, deleteRoomInTransaction } from '../rooms/service.js';
import { LIVE_STATUSES, assertMarina, businessToday, dayDate, decodeKeyCursor, encodeKeyCursor, fullName, meters, prisma, stageMarinaChange } from './shared.js';

/**
 * İskeleler ve bağlama yerleri (modül 67). Bağlama yeri çekirdeğin `Room` satırıdır ("A-12", oda tipi = bağlama sınıfı);
 * ölçüleri ve sayaçları `MarinaBerth`'te. Açmak / kaldırmak çekirdeğin envanter olaylarını yayar (müsaitlik önbelleği
 * tazelenir); kaldırma çekirdeğin oda silme kurallarıyla (`deleteRoomInTransaction`).
 */

/* ─────────────── İskele ─────────────── */

/** @param {any} row */
const toPierDto = (row) => ({
  id: row.id,
  code: row.code,
  name: row.name,
  notes: row.notes,
  berthCount: row._count?.berths ?? undefined,
  updatedAt: row.updatedAt.toISOString(),
});

/** İskeleler (koda göre; bir marinada onlarca, sayfa gerekmez ama üst sınırlı). @param {string} hotelId */
export async function listPiers(hotelId) {
  await assertMarina(hotelId);
  const rows = await prisma.marinaPier.findMany({
    where: { hotelId },
    include: { _count: { select: { berths: { where: { deletedAt: null } } } } },
    orderBy: [{ code: 'asc' }],
    take: 200,
  });
  return rows.map(toPierDto);
}

/**
 * İskeleyi verilen transaction içinde açar (marina ekranı ve demo kurulumu aynı yoldan geçer). Türü çağıran denetler.
 * @param {any} tx @param {Function} stage @param {string} hotelId @param {{ code: string, name: string, notes?: string | null }} input
 * @param {string} actor
 */
export async function openPier(tx, stage, hotelId, input, actor) {
  const pier = await tx.marinaPier.create({ data: { hotelId, code: input.code, name: input.name, notes: input.notes ?? null, createdBy: actor } });
  await recordAudit(tx, { hotelId, entity: 'MarinaPier', entityId: pier.id, action: 'CREATE', after: { code: pier.code, name: pier.name } });
  await stageMarinaChange(stage, hotelId, 'PIER', pier.id);
  return pier;
}

/** @param {string} hotelId @param {{ code: string, name: string, notes?: string | null }} input */
export async function createPier(hotelId, input) {
  await assertMarina(hotelId);
  const actor = currentActor();
  try {
    return await writeWithEvents(async (tx, stage) => toPierDto({ ...(await openPier(tx, stage, hotelId, input, actor)), _count: { berths: 0 } }));
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: `"${input.code}" kodlu bir iskele zaten var` });
  }
}

/**
 * İskele adı / notu. Kod değişince bağlama yerlerinin numarası da değişir ("A-12" → "P-12").
 * @param {string} hotelId @param {string} pierId @param {any} input
 */
export async function updatePier(hotelId, pierId, input) {
  await assertMarina(hotelId);
  const { expectedUpdatedAt, ...data } = input;
  try {
    return await writeWithEvents(async (tx, stage) => {
      const before = await tx.marinaPier.findFirst({ where: { id: pierId, hotelId } });
      if (!before) throw new NotFoundError('İskele bulunamadı');
      await updateWithVersionCheck(tx, 'marinaPier', { id: pierId, hotelId }, expectedUpdatedAt, { code: data.code, name: data.name, notes: data.notes ?? null }, 'İskele bulunamadı');
      if (data.code !== before.code) {
        const berths = await tx.marinaBerth.findMany({ where: { pierId, hotelId }, select: { roomId: true, number: true, room: { select: { roomTypeId: true } } } });
        for (const berth of berths) {
          const number = berthNumber(data.code, berth.number);
          await tx.room.update({ where: { id: berth.roomId }, data: { number } });
          await tx.marinaBerth.update({ where: { roomId: berth.roomId }, data: { sortKey: berthSortKey(data.code, berth.number) } });
          await stage('inventory.room.updated', { hotelId, id: berth.roomId, label: number, roomTypeId: berth.room.roomTypeId, changedFields: ['number'] });
        }
      }
      await recordAudit(tx, { hotelId, entity: 'MarinaPier', entityId: pierId, action: 'UPDATE', before: { code: before.code, name: before.name, notes: before.notes }, after: data });
      await stageMarinaChange(stage, hotelId, 'PIER', pierId);
      const after = await tx.marinaPier.findFirst({ where: { id: pierId, hotelId }, include: { _count: { select: { berths: { where: { deletedAt: null } } } } } });
      return toPierDto(after);
    });
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: `"${data.code}" kodlu bir iskele (ya da bağlama yeri numarası) zaten var` });
  }
}

/** Boş iskeleyi siler (bağlama yeri varsa önce onlar kaldırılır). @param {string} hotelId @param {string} pierId */
export async function deletePier(hotelId, pierId) {
  await assertMarina(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const pier = await tx.marinaPier.findFirst({ where: { id: pierId, hotelId } });
    if (!pier) throw new NotFoundError('İskele bulunamadı');
    const berths = await tx.marinaBerth.count({ where: { pierId, hotelId } });
    if (berths > 0) throw new ConflictError(`İskelede ${berths} bağlama yeri var; önce onları kaldırın`, 'PIER_IN_USE');
    await tx.marinaPier.update({ where: { id: pierId }, data: { deletedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'MarinaPier', entityId: pierId, action: 'DELETE', before: { code: pier.code, name: pier.name } });
    await stageMarinaChange(stage, hotelId, 'PIER', pierId);
  });
}

/* ─────────────── Bağlama yeri ─────────────── */

/** Bağlama yerinin şimdiki ve sıradaki sözleşmesi (tek sorgu). */
async function berthOccupancy(client, hotelId, berthIds, today) {
  const map = new Map(berthIds.map((id) => [id, { current: null, next: null }]));
  if (berthIds.length === 0) return map;
  const rows = await client.reservation.findMany({
    where: { hotelId, roomId: { in: berthIds }, status: { in: [...LIVE_STATUSES] }, checkOut: { gt: dayDate(today) } },
    select: {
      id: true,
      roomId: true,
      status: true,
      checkIn: true,
      checkOut: true,
      guest: { select: { firstName: true, lastName: true } },
      marinaContract: { select: { id: true, kind: true, boat: { select: { id: true, name: true, length: true } } } },
    },
    orderBy: [{ checkIn: 'asc' }, { id: 'asc' }],
  });
  for (const row of rows) {
    const slot = map.get(row.roomId);
    const stay = {
      reservationId: row.id,
      contractId: row.marinaContract?.id ?? null,
      kind: row.marinaContract?.kind ?? null,
      boat: row.marinaContract ? { id: row.marinaContract.boat.id, name: row.marinaContract.boat.name, length: meters(row.marinaContract.boat.length) } : null,
      owner: fullName(row.guest),
      status: row.status,
      checkIn: row.checkIn.toISOString().slice(0, 10),
      checkOut: row.checkOut.toISOString().slice(0, 10),
    };
    if (row.status === 'CHECKED_IN' || stay.checkIn <= today) slot.current ??= stay;
    else slot.next ??= stay;
  }
  return map;
}

const BERTH_SELECT = {
  roomId: true,
  pierId: true,
  number: true,
  sortKey: true,
  maxLength: true,
  maxBeam: true,
  maxDraft: true,
  powerAmps: true,
  hasWater: true,
  electricMeterNo: true,
  waterMeterNo: true,
  notes: true,
  updatedAt: true,
  pier: { select: { code: true, name: true } },
  room: { select: { number: true, roomTypeId: true, housekeepingStatus: true, roomType: { select: { name: true } } } },
};

/** @param {any} row @param {Map<string, any>} occupancy */
function toBerthDto(row, occupancy) {
  const slot = occupancy?.get(row.roomId) ?? { current: null, next: null };
  return {
    id: row.roomId,
    number: row.room.number,
    pierId: row.pierId,
    pierCode: row.pier.code,
    pierName: row.pier.name,
    berthNo: row.number,
    roomTypeId: row.room.roomTypeId,
    roomTypeName: row.room.roomType.name,
    maxLength: meters(row.maxLength),
    maxBeam: meters(row.maxBeam),
    maxDraft: meters(row.maxDraft),
    powerAmps: row.powerAmps,
    hasWater: row.hasWater,
    electricMeterNo: row.electricMeterNo,
    waterMeterNo: row.waterMeterNo,
    notes: row.notes,
    current: slot.current,
    next: slot.next,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Bağlama yerleri: iskele + doğal numara sırası (`sortKey`, indeksli), anahtar imleçle sayfalı.
 * @param {string} hotelId @param {{ pierId?: string, search?: string, minLength?: string | null, cursor?: string, limit: number }} query
 */
export async function listBerths(hotelId, { pierId, search, minLength, cursor, limit }) {
  await assertMarina(hotelId);
  const after = decodeKeyCursor(cursor);
  const and = [{ hotelId }, { room: { deletedAt: null } }];
  if (pierId) and.push({ pierId });
  if (minLength) and.push({ maxLength: { gte: minLength } });
  if (search) and.push({ room: { number: { startsWith: search.toUpperCase() } } });
  if (after) and.push({ OR: [{ sortKey: { gt: after.key } }, { sortKey: after.key, roomId: { gt: after.id } }] });
  const rows = await prisma.marinaBerth.findMany({
    where: { AND: and },
    select: BERTH_SELECT,
    orderBy: [{ sortKey: 'asc' }, { roomId: 'asc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const occupancy = await berthOccupancy(prisma, hotelId, page.map((row) => row.roomId), await businessToday(hotelId));
  const last = page[page.length - 1];
  return {
    items: page.map((row) => toBerthDto(row, occupancy)),
    nextCursor: rows.length > limit && last ? encodeKeyCursor(last.sortKey, last.roomId) : null,
  };
}

/** @param {string} hotelId @param {string} berthId */
export async function getBerth(hotelId, berthId) {
  await assertMarina(hotelId);
  const row = await prisma.marinaBerth.findFirst({ where: { roomId: berthId, hotelId, room: { deletedAt: null } }, select: BERTH_SELECT });
  if (!row) throw new NotFoundError('Bağlama yeri bulunamadı');
  return toBerthDto(row, await berthOccupancy(prisma, hotelId, [berthId], await businessToday(hotelId)));
}

/** Bağlama sınıfı: silinmemiş, kilitli oda tipi. */
async function assertBerthClass(tx, hotelId, roomTypeId) {
  const locked = await lockRoomTypes(tx, hotelId, [roomTypeId]);
  if (!locked.has(roomTypeId)) throw new ValidationError('Seçilen bağlama sınıfı bulunamadı', { field: 'roomTypeId' });
}

/** @param {any} input */
const berthData = (input) => ({
  maxLength: input.maxLength,
  maxBeam: input.maxBeam,
  maxDraft: input.maxDraft ?? null,
  powerAmps: input.powerAmps ?? null,
  hasWater: input.hasWater,
  electricMeterNo: input.electricMeterNo ?? null,
  waterMeterNo: input.waterMeterNo ?? null,
  notes: input.notes ?? null,
});

/**
 * Bağlama yerlerini verilen transaction içinde açar (marina ekranı ve demo kurulumu aynı yoldan geçer). Türü çağıran denetler.
 * @param {any} tx @param {Function} stage @param {string} hotelId
 * @param {{ pierId: string, numbers: string[], roomTypeId: string } & Record<string, any>} input
 * @returns {Promise<string[]>} açılan yerlerin (çekirdek oda) kimlikleri
 */
export async function openBerths(tx, stage, hotelId, input) {
  // İskele kilitli: eşzamanlı iki açılış iskele sınırını birlikte aşamaz. Kilit sırası: oda tipi → iskele.
  await assertBerthClass(tx, hotelId, input.roomTypeId);
  const locked = await tx.$queryRaw`SELECT id FROM "MarinaPier" WHERE id = ${input.pierId} AND "hotelId" = ${hotelId} AND "deletedAt" IS NULL FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('İskele bulunamadı');
  const pier = await tx.marinaPier.findFirst({ where: { id: input.pierId, hotelId } });
  const existing = await tx.marinaBerth.count({ where: { pierId: pier.id, hotelId } });
  if (existing + input.numbers.length > MARINA_MAX_BERTHS_PER_PIER) {
    throw new ValidationError(`Bir iskelede en fazla ${MARINA_MAX_BERTHS_PER_PIER} bağlama yeri olur (şu an ${existing}); yeni bir iskele açın`, { field: 'count' });
  }
  const ids = [];
  for (const no of input.numbers) {
    const number = berthNumber(pier.code, no);
    const room = await tx.room.create({ data: { hotelId, number, floor: 0, roomTypeId: input.roomTypeId } });
    await tx.marinaBerth.create({ data: { roomId: room.id, hotelId, pierId: pier.id, number: no, sortKey: berthSortKey(pier.code, no), ...berthData(input) } });
    await recordAudit(tx, { hotelId, entity: 'MarinaBerth', entityId: room.id, action: 'CREATE', after: { number, roomTypeId: input.roomTypeId, ...berthData(input) } });
    await stage('inventory.room.created', { hotelId, id: room.id, label: number, roomTypeId: input.roomTypeId });
    ids.push(room.id);
  }
  await stageMarinaChange(stage, hotelId, 'BERTH', ids.length === 1 ? ids[0] : null);
  return ids;
}

/**
 * Bağlama yerleri açar (tek ya da dizi): her biri çekirdek oda + ölçüler.
 * @param {string} hotelId @param {{ pierId: string, numbers: string[], roomTypeId: string } & Record<string, any>} input
 */
async function createBerths(hotelId, input) {
  await assertMarina(hotelId);
  try {
    return await writeWithEvents((tx, stage) => openBerths(tx, stage, hotelId, input));
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: 'Bu numarada bir bağlama yeri (ya da oda) zaten var' });
  }
}

/** @param {string} hotelId @param {any} input `marinaBerthCreateSchema` çıktısı */
export async function createBerth(hotelId, input) {
  const [id] = await createBerths(hotelId, { ...input, numbers: [input.number] });
  return getBerth(hotelId, id);
}

/** @param {string} hotelId @param {any} input `marinaBerthBulkSchema` çıktısı */
export async function createBerthRange(hotelId, input) {
  const numbers = Array.from({ length: input.count }, (_, index) => String(input.from + index));
  const ids = await createBerths(hotelId, { ...input, numbers });
  return { created: ids.length };
}

/**
 * Ölçüler, sınıf, sayaçlar. Küçültme, yerdeki / gelecek teknelere uymazsa reddedilir. Bağlama sınıfı (oda tipi)
 * değişikliği çekirdeğin kurallarıyla: aktif sözleşmesi olan yerin sınıfı değişmez, eski sınıfın gelecek talebi
 * karşılanmalı.
 *
 * Kilit: sınıflar → bağlama yeri (çekirdeğin oda tipi → oda sırası). Sözleşme açılışı aynı sınıfı kilitlediği için ölçü
 * denetimi ile yeni sözleşme birbirini görür.
 * @param {string} hotelId @param {string} berthId @param {any} input
 */
export async function updateBerth(hotelId, berthId, input) {
  await assertMarina(hotelId);
  const businessDate = await getBusinessDate(hotelId);
  const { expectedUpdatedAt, roomTypeId, ...data } = input;
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.marinaBerth.findFirst({ where: { roomId: berthId, hotelId, room: { deletedAt: null } }, select: BERTH_SELECT });
    if (!before) throw new NotFoundError('Bağlama yeri bulunamadı');
    const types = await lockRoomTypes(tx, hotelId, [before.room.roomTypeId, roomTypeId]);
    if (!types.has(roomTypeId)) throw new ValidationError('Seçilen bağlama sınıfı bulunamadı', { field: 'roomTypeId' });
    if (!(await lockRooms(tx, hotelId, [berthId])).has(berthId)) throw new NotFoundError('Bağlama yeri bulunamadı');

    // Yerdeki ve gelecek teknelerin ölçüleri yeni sınıra uymalı.
    const live = await tx.reservation.findMany({
      where: { hotelId, roomId: berthId, status: { in: [...LIVE_STATUSES] }, marinaContract: { isNot: null } },
      select: { marinaContract: { select: { boat: { select: { name: true, length: true, beam: true, draft: true } } } } },
      take: 50,
    });
    for (const row of live) {
      const boat = row.marinaContract.boat;
      const problems = boatFitProblems(
        { length: meters(boat.length), beam: meters(boat.beam), draft: meters(boat.draft) },
        { maxLength: data.maxLength, maxBeam: data.maxBeam, maxDraft: data.maxDraft ?? null },
      );
      if (problems.length > 0) {
        throw new ConflictError(`${boat.name} bu yerde bağlı ya da sözleşmesi var; yeni ölçülere sığmıyor (${problems.join(', ')}).`, 'BOAT_DOES_NOT_FIT', { field: 'maxLength' });
      }
    }

    await changeRoomTypeInTransaction(tx, stage, hotelId, berthId, roomTypeId, businessDate);
    // Anahtar `roomId` (genel `updateWithVersionCheck` `id` arar): sürüm denetimi burada.
    const written = await tx.marinaBerth.updateMany({ where: { roomId: berthId, hotelId, updatedAt: expectedUpdatedAt }, data: berthData(data) });
    if (written.count === 0) throw new StaleWriteError();
    await recordAudit(tx, {
      hotelId,
      entity: 'MarinaBerth',
      entityId: berthId,
      action: 'UPDATE',
      before: { roomTypeId: before.room.roomTypeId, maxLength: meters(before.maxLength), maxBeam: meters(before.maxBeam), maxDraft: meters(before.maxDraft), powerAmps: before.powerAmps, hasWater: before.hasWater },
      after: { roomTypeId, ...berthData(data) },
    });
    await stageMarinaChange(stage, hotelId, 'BERTH', berthId);
  });
  return getBerth(hotelId, berthId);
}

/**
 * Bağlama yerini kaldırır: çekirdeğin oda silme kuralları (aktif sözleşme, fazla satış, açık arıza; kilit sırası oda tipi →
 * oda); ölçü satırı silinmiş işaretlenir (numara yeniden kullanılabilir). Geçmiş okumalar ve sözleşmeler durur.
 * @param {string} hotelId @param {string} berthId
 */
export async function deleteBerth(hotelId, berthId) {
  await assertMarina(hotelId);
  const businessDate = await getBusinessDate(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const berth = await tx.marinaBerth.findFirst({ where: { roomId: berthId, hotelId }, select: { roomId: true } });
    if (!berth) throw new NotFoundError('Bağlama yeri bulunamadı');
    await deleteRoomInTransaction(tx, stage, hotelId, berthId, businessDate);
    await tx.marinaBerth.update({ where: { roomId: berthId }, data: { deletedAt: new Date() } });
    await stageMarinaChange(stage, hotelId, 'BERTH', berthId);
  });
}
