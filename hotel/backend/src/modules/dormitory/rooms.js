import { currentActor } from '@hotelos/core';
import { DORM_MAX_BEDS_PER_ROOM, bedLabels, bedNumber, roomAcceptsGender } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockRoomTypes } from '../../lib/locks.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { deleteRoomInTransaction } from '../rooms/service.js';
import { assertDormitory, businessToday, dayDate, decodeKeyCursor, encodeKeyCursor, fullName, prisma, stageDormChange } from './shared.js';

/**
 * Yurt odaları ve yatakları (modül 65). Oda = `DormRoom`; her yatak çekirdeğin `Room` satırıdır ("101-A"): rezervasyon,
 * oda planı, kat hizmetleri ve müsaitlik yatağı oda gibi görür. Yatak eklemek / silmek çekirdeğin envanter olaylarını
 * (`inventory.room.*`) yayar — müsaitlik önbelleği tazelenir.
 */

/** Yatakta "süren ya da gelecek" sayılan rezervasyon durumları. */
const LIVE_STATUSES = ['PENDING', 'CONFIRMED', 'CHECKED_IN'];

/**
 * Yatakların şimdiki ve sıradaki konaklaması (tek sorgu).
 * @param {any} client @param {string} hotelId @param {string[]} bedIds @param {string} today
 * @returns {Promise<Map<string, { current: object | null, next: object | null }>>}
 */
export async function bedOccupancy(client, hotelId, bedIds, today) {
  const map = new Map(bedIds.map((id) => [id, { current: null, next: null }]));
  if (bedIds.length === 0) return map;
  const rows = await client.reservation.findMany({
    where: { hotelId, roomId: { in: bedIds }, status: { in: LIVE_STATUSES }, checkOut: { gt: dayDate(today) } },
    select: {
      id: true,
      roomId: true,
      status: true,
      checkIn: true,
      checkOut: true,
      guest: { select: { id: true, firstName: true, lastName: true, gender: true } },
      dormEnrollment: { select: { id: true, studentId: true } },
    },
    orderBy: [{ checkIn: 'asc' }, { id: 'asc' }],
  });
  for (const row of rows) {
    const slot = map.get(row.roomId);
    const stay = {
      reservationId: row.id,
      enrollmentId: row.dormEnrollment?.id ?? null,
      studentId: row.dormEnrollment?.studentId ?? null,
      name: fullName(row.guest),
      gender: row.guest.gender,
      status: row.status,
      checkIn: row.checkIn.toISOString().slice(0, 10),
      checkOut: row.checkOut.toISOString().slice(0, 10),
    };
    if (row.status === 'CHECKED_IN' || stay.checkIn <= today) slot.current ??= stay;
    else slot.next ??= stay;
  }
  return map;
}

/** @param {any} room satır (yataklarıyla) @param {Map<string, any>} occupancy */
function toRoomDto(room, occupancy) {
  const beds = [...room.beds]
    .sort((a, b) => (a.bedLabel < b.bedLabel ? -1 : 1))
    .map((bed) => {
      const slot = occupancy.get(bed.id) ?? { current: null, next: null };
      return {
        id: bed.id,
        label: bed.bedLabel,
        number: bed.number,
        roomTypeId: bed.roomTypeId,
        roomTypeName: bed.roomType?.name ?? null,
        housekeepingStatus: bed.housekeepingStatus,
        current: slot.current,
        next: slot.next,
      };
    });
  return {
    id: room.id,
    number: room.number,
    floor: room.floor,
    block: room.block,
    gender: room.gender,
    notes: room.notes,
    bedCount: beds.length,
    occupied: beds.filter((bed) => bed.current).length,
    beds,
    updatedAt: room.updatedAt.toISOString(),
  };
}

const ROOM_INCLUDE = {
  beds: {
    where: { deletedAt: null },
    select: { id: true, number: true, bedLabel: true, roomTypeId: true, housekeepingStatus: true, roomType: { select: { name: true } } },
  },
};

/**
 * @param {string} hotelId
 * @param {{ search?: string, gender?: string, floor?: number, cursor?: string, limit: number }} query
 */
export async function listDormRooms(hotelId, { search, gender, floor, cursor, limit }) {
  await assertDormitory(hotelId);
  const after = decodeKeyCursor(cursor);
  const and = [{ hotelId }];
  if (gender) and.push({ gender });
  if (floor !== undefined) and.push({ floor });
  if (search) and.push({ OR: [{ number: { startsWith: search, mode: 'insensitive' } }, { block: { contains: search, mode: 'insensitive' } }] });
  if (after) and.push({ OR: [{ number: { gt: after.key } }, { number: after.key, id: { gt: after.id } }] });
  const rows = await prisma.dormRoom.findMany({
    where: { AND: and },
    include: ROOM_INCLUDE,
    orderBy: [{ number: 'asc' }, { id: 'asc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const today = await businessToday(hotelId);
  const occupancy = await bedOccupancy(prisma, hotelId, page.flatMap((room) => room.beds.map((bed) => bed.id)), today);
  const last = page[page.length - 1];
  return {
    items: page.map((room) => toRoomDto(room, occupancy)),
    nextCursor: rows.length > limit && last ? encodeKeyCursor(last.number, last.id) : null,
  };
}

/** @param {string} hotelId @param {string} roomId */
export async function getDormRoom(hotelId, roomId) {
  await assertDormitory(hotelId);
  const room = await prisma.dormRoom.findFirst({ where: { id: roomId, hotelId }, include: ROOM_INCLUDE });
  if (!room) throw new NotFoundError('Yurt odası bulunamadı');
  const occupancy = await bedOccupancy(prisma, hotelId, room.beds.map((bed) => bed.id), await businessToday(hotelId));
  return toRoomDto(room, occupancy);
}

/** Yatak tipi: silinmemiş, en az bir yetişkin alan oda tipi. */
async function assertBedType(tx, hotelId, roomTypeId) {
  const locked = await lockRoomTypes(tx, hotelId, [roomTypeId]);
  if (!locked.has(roomTypeId)) throw new ValidationError('Seçilen yatak tipi bulunamadı', { field: 'roomTypeId' });
  const type = await tx.roomType.findFirst({ where: { id: roomTypeId, hotelId }, select: { capacityAdults: true } });
  if (!type || type.capacityAdults < 1) throw new ValidationError('Yatak tipi en az bir kişi almalı', { field: 'roomTypeId' });
}

/**
 * Yatakları açar (çekirdek oda olarak) ve envanter olayını yayar.
 * @param {any} tx @param {Function} stage @param {string} hotelId
 * @param {{ id: string, number: string, floor: number }} room @param {string[]} labels @param {string} roomTypeId
 */
async function createBeds(tx, stage, hotelId, room, labels, roomTypeId) {
  const created = [];
  for (const label of labels) {
    const bed = await tx.room.create({
      data: { hotelId, number: bedNumber(room.number, label), floor: room.floor, roomTypeId, dormRoomId: room.id, bedLabel: label },
      select: { id: true, number: true },
    });
    await recordAudit(tx, { hotelId, entity: 'Room', entityId: bed.id, action: 'CREATE', after: { number: bed.number, floor: room.floor, roomTypeId, dormRoomId: room.id } });
    await stage('inventory.room.created', { hotelId, id: bed.id, label: bed.number, roomTypeId });
    created.push(bed);
  }
  return created;
}

/**
 * Oda ve yataklarını verilen transaction içinde açar (yurt ekranı ve demo kurulumu aynı yoldan geçer). Türü çağıran denetler.
 * @param {any} tx @param {Function} stage @param {string} hotelId @param {any} input `dormRoomCreateSchema` çıktısı
 * @param {string} actor
 * @returns {Promise<string>} yurt odasının kimliği
 */
export async function openDormRoom(tx, stage, hotelId, input, actor) {
  await assertBedType(tx, hotelId, input.roomTypeId);
  const room = await tx.dormRoom.create({
    data: { hotelId, number: input.number, floor: input.floor, block: input.block ?? null, gender: input.gender, notes: input.notes ?? null, createdBy: actor },
  });
  const beds = await createBeds(tx, stage, hotelId, room, bedLabels(input.bedCount), input.roomTypeId);
  await recordAudit(tx, {
    hotelId,
    entity: 'DormRoom',
    entityId: room.id,
    action: 'CREATE',
    after: { number: room.number, floor: room.floor, block: room.block, gender: room.gender, beds: beds.map((bed) => bed.number) },
  });
  await stageDormChange(stage, hotelId, 'ROOM', room.id);
  return room.id;
}

/**
 * Oda ve yataklarını açar.
 * @param {string} hotelId @param {any} input `dormRoomCreateSchema` çıktısı
 */
export async function createDormRoom(hotelId, input) {
  await assertDormitory(hotelId);
  const actor = currentActor();
  let id;
  try {
    id = await writeWithEvents((tx, stage) => openDormRoom(tx, stage, hotelId, input, actor));
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: `"${input.number}" numaralı oda (ya da yatak numarası) zaten var` });
  }
  return getDormRoom(hotelId, id);
}

/**
 * Oda numarası / kat / blok / cinsiyet / not. Numara ve kat yataklara da yazılır. Cinsiyet, yatakta süren ya da gelecek
 * konaklaması olan öğrenciyle çelişirse reddedilir.
 * @param {string} hotelId @param {string} roomId @param {any} input
 */
export async function updateDormRoom(hotelId, roomId, input) {
  await assertDormitory(hotelId);
  const { expectedUpdatedAt, ...data } = input;
  try {
    await writeWithEvents(async (tx, stage) => {
      const before = await tx.dormRoom.findFirst({ where: { id: roomId, hotelId }, include: { beds: { where: { deletedAt: null }, select: { id: true, bedLabel: true, roomTypeId: true } } } });
      if (!before) throw new NotFoundError('Yurt odası bulunamadı');
      const next = {
        number: data.number ?? before.number,
        floor: data.floor ?? before.floor,
        block: data.block === undefined ? before.block : data.block,
        gender: data.gender ?? before.gender,
        notes: data.notes === undefined ? before.notes : data.notes,
      };
      if (next.gender !== before.gender) {
        const today = await businessToday(hotelId);
        const occupancy = await bedOccupancy(tx, hotelId, before.beds.map((bed) => bed.id), today);
        const clash = [...occupancy.values()].flatMap((slot) => [slot.current, slot.next]).find((stay) => stay && !roomAcceptsGender(next.gender, stay.gender));
        if (clash) {
          throw new ConflictError(`Bu odada ${clash.name} kalıyor / kalacak; oda cinsiyeti onunla çelişiyor. Önce öğrenciyi başka yatağa taşıyın.`, 'GENDER_CONFLICT', { field: 'gender' });
        }
      }
      await updateWithVersionCheck(tx, 'dormRoom', { id: roomId, hotelId }, expectedUpdatedAt, next, 'Yurt odası bulunamadı');
      if (next.number !== before.number || next.floor !== before.floor) {
        for (const bed of before.beds) {
          const number = bedNumber(next.number, bed.bedLabel);
          await tx.room.update({ where: { id: bed.id }, data: { number, floor: next.floor } });
          await stage('inventory.room.updated', { hotelId, id: bed.id, label: number, roomTypeId: bed.roomTypeId, changedFields: ['number', 'floor'] });
        }
      }
      await recordAudit(tx, {
        hotelId,
        entity: 'DormRoom',
        entityId: roomId,
        action: 'UPDATE',
        before: { number: before.number, floor: before.floor, block: before.block, gender: before.gender, notes: before.notes },
        after: next,
      });
      await stageDormChange(stage, hotelId, 'ROOM', roomId);
    });
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: `"${data.number}" numaralı oda (ya da yatak numarası) zaten var` });
  }
  return getDormRoom(hotelId, roomId);
}

/**
 * Odaya yatak ekler (boş harfler A'dan doldurulur; toplam en fazla 12). Yeni yataklar odanın ilk yatağının tipini alır.
 * @param {string} hotelId @param {string} roomId @param {{ count: number, expectedUpdatedAt: Date }} input
 */
export async function addDormBeds(hotelId, roomId, { count, expectedUpdatedAt }) {
  await assertDormitory(hotelId);
  try {
    await writeWithEvents(async (tx, stage) => {
      const room = await tx.dormRoom.findFirst({ where: { id: roomId, hotelId }, include: { beds: { where: { deletedAt: null }, select: { bedLabel: true, roomTypeId: true } } } });
      if (!room) throw new NotFoundError('Yurt odası bulunamadı');
      // Sürüm ilerler: aynı anda iki ekleme aynı harfi seçemez (ikincisi bayat sürümle düşer).
      await updateWithVersionCheck(tx, 'dormRoom', { id: roomId, hotelId }, expectedUpdatedAt, { updatedAt: new Date() }, 'Yurt odası bulunamadı');
      if (room.beds.length + count > DORM_MAX_BEDS_PER_ROOM) {
        throw new ValidationError(`Bir odada en fazla ${DORM_MAX_BEDS_PER_ROOM} yatak olabilir (şu an ${room.beds.length})`, { field: 'count' });
      }
      const used = new Set(room.beds.map((bed) => bed.bedLabel));
      const labels = bedLabels(DORM_MAX_BEDS_PER_ROOM).filter((label) => !used.has(label)).slice(0, count);
      const roomTypeId = room.beds[0]?.roomTypeId;
      if (!roomTypeId) throw new ConflictError('Odanın hiç yatağı yok; odayı silip yeniden açın', 'NO_BEDS');
      await assertBedType(tx, hotelId, roomTypeId);
      const beds = await createBeds(tx, stage, hotelId, room, labels, roomTypeId);
      await recordAudit(tx, { hotelId, entity: 'DormRoom', entityId: roomId, action: 'UPDATE', after: { addedBeds: beds.map((bed) => bed.number) } });
      await stageDormChange(stage, hotelId, 'ROOM', roomId);
    });
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: 'Yatak numarası başka bir odada kullanılıyor' });
  }
  return getDormRoom(hotelId, roomId);
}

/**
 * Yatağı kaldırır (silinir; geçmiş kayıtları durur). Çekirdeğin oda silme kuralları aynen (`deleteRoomInTransaction`):
 * aktif rezervasyonu olan yatak kaldırılmaz, envanter azalınca yeni fazla satış oluşmaz, açık arıza kaydı kapanır; kilit
 * sırası oda tipi → oda. Odanın son yatağı kaldırılmaz (odayı silin).
 * @param {string} hotelId @param {string} roomId @param {string} bedId
 */
export async function removeDormBed(hotelId, roomId, bedId) {
  await assertDormitory(hotelId);
  const businessDate = await getBusinessDate(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const room = await tx.dormRoom.findFirst({ where: { id: roomId, hotelId }, include: { beds: { where: { deletedAt: null }, select: { id: true, number: true } } } });
    if (!room) throw new NotFoundError('Yurt odası bulunamadı');
    const bed = room.beds.find((row) => row.id === bedId);
    if (!bed) throw new NotFoundError('Yatak bu odada bulunamadı');
    if (room.beds.length === 1) throw new ConflictError('Odanın son yatağı kaldırılamaz; odayı silin', 'LAST_BED');
    await deleteRoomInTransaction(tx, stage, hotelId, bed.id, businessDate);
    await tx.dormRoom.update({ where: { id: roomId }, data: { updatedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'DormRoom', entityId: roomId, action: 'UPDATE', after: { removedBed: bed.number } });
    await stageDormChange(stage, hotelId, 'ROOM', roomId);
  });
  return getDormRoom(hotelId, roomId);
}

/**
 * Odayı ve yataklarını siler: her yatak çekirdeğin kuralıyla (aktif rezervasyonu olan yatak varsa hiçbiri silinmez).
 * @param {string} hotelId @param {string} roomId
 */
export async function deleteDormRoom(hotelId, roomId) {
  await assertDormitory(hotelId);
  const businessDate = await getBusinessDate(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const room = await tx.dormRoom.findFirst({ where: { id: roomId, hotelId }, include: { beds: { where: { deletedAt: null }, select: { id: true, number: true } } } });
    if (!room) throw new NotFoundError('Yurt odası bulunamadı');
    for (const bed of room.beds) await deleteRoomInTransaction(tx, stage, hotelId, bed.id, businessDate);
    await tx.dormRoom.update({ where: { id: roomId }, data: { deletedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'DormRoom', entityId: roomId, action: 'DELETE', before: { number: room.number, beds: room.beds.map((bed) => bed.number) } });
    await stageDormChange(stage, hotelId, 'ROOM', roomId);
  });
}
