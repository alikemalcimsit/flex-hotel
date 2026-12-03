import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockRooms } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertTimeshare, fullName, money, prisma, stageTimeshareChange } from './shared.js';

/**
 * Hisse / tapu (modül 66): bir daire + yılın bir haftası (1–53) + sezon sınıfı, başlangıç (ve varsa bitiş) yılı, tapu no, özel
 * aidat. Aynı daire + haftada yılları çakışan iki hisse olmaz (daire satırı kilitlenerek denetlenir; açık uçlu hisse için
 * veritabanında kısmi tekil index de var). Daire ve hafta sonradan değişmez (yeni tapu = yeni hisse); malik devri, sezon,
 * bitiş yılı ve aidat değişir.
 */

const SHARE_SELECT = Object.freeze({
  id: true,
  weekNumber: true,
  season: true,
  deedNumber: true,
  startYear: true,
  endYear: true,
  annualDues: true,
  notes: true,
  updatedAt: true,
  room: { select: { id: true, number: true, roomType: { select: { id: true, name: true } } } },
  owner: { select: { id: true, ownerNo: true, guest: { select: { firstName: true, lastName: true } } } },
});

/** @param {any} row */
const shareView = (row) => ({
  id: row.id,
  roomId: row.room.id,
  unit: row.room.number,
  roomType: row.room.roomType,
  weekNumber: row.weekNumber,
  season: row.season,
  deedNumber: row.deedNumber,
  startYear: row.startYear,
  endYear: row.endYear,
  annualDues: money(row.annualDues),
  notes: row.notes,
  ownerId: row.owner.id,
  ownerNo: row.owner.ownerNo,
  owner: fullName(row.owner.guest),
  updatedAt: row.updatedAt.toISOString(),
});

/** @param {string} hotelId @param {{ roomId?: string, ownerId?: string }} [query] */
export async function listShares(hotelId, query = {}) {
  await assertTimeshare(hotelId);
  const rows = await prisma.timeshareShare.findMany({
    where: { hotelId, ...(query.roomId ? { roomId: query.roomId } : {}), ...(query.ownerId ? { ownerId: query.ownerId } : {}) },
    orderBy: [{ room: { number: 'asc' } }, { weekNumber: 'asc' }, { startYear: 'asc' }],
    take: 5000,
    select: SHARE_SELECT,
  });
  return rows.map(shareView);
}

/** @param {string} hotelId @param {string} shareId */
export async function getShare(hotelId, shareId) {
  await assertTimeshare(hotelId);
  const row = await prisma.timeshareShare.findFirst({ where: { id: shareId, hotelId }, select: SHARE_SELECT });
  if (!row) throw new NotFoundError('Hisse bulunamadı');
  return shareView(row);
}

/**
 * Aynı daire + haftada yılları çakışan başka hisse (çağıran daireyi kilitler).
 * @param {any} tx @param {{ hotelId: string, roomId: string, weekNumber: number, startYear: number, endYear: number | null, exceptId?: string }} input
 */
async function overlappingShare(tx, { hotelId, roomId, weekNumber, startYear, endYear, exceptId }) {
  return tx.timeshareShare.findFirst({
    where: {
      hotelId,
      roomId,
      weekNumber,
      ...(exceptId ? { id: { not: exceptId } } : {}),
      AND: [{ OR: [{ endYear: null }, { endYear: { gte: startYear } }] }, ...(endYear === null ? [] : [{ startYear: { lte: endYear } }])],
    },
    select: { startYear: true, endYear: true, owner: { select: { ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } },
  });
}

const takenMessage = (clash, number, week) =>
  `${number} dairesinin ${week}. haftası ${clash.startYear}${clash.endYear ? `–${clash.endYear}` : ' ve sonrası'} için ${fullName(clash.owner.guest)} (${clash.owner.ownerNo}) adına kayıtlı.`;

/** @param {string} hotelId @param {any} input `timeshareShareCreateSchema` çıktısı */
export async function createShare(hotelId, input) {
  await assertTimeshare(hotelId);
  const prior = await prisma.timeshareShare.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getShare(hotelId, prior.id);
  const actor = currentActor();
  let shareId;
  try {
    shareId = await writeWithEvents(async (tx, stage) => {
      const [room, owner] = await Promise.all([
        tx.room.findFirst({ where: { id: input.roomId, hotelId, deletedAt: null }, select: { id: true, number: true } }),
        tx.timeshareOwner.findFirst({ where: { id: input.ownerId, hotelId }, select: { id: true, ownerNo: true } }),
      ]);
      if (!room) throw new NotFoundError('Daire bulunamadı');
      if (!owner) throw new NotFoundError('Malik bulunamadı');
      await lockRooms(tx, hotelId, [room.id]);
      const clash = await overlappingShare(tx, { hotelId, roomId: room.id, weekNumber: input.weekNumber, startYear: input.startYear, endYear: input.endYear ?? null });
      if (clash) throw new ConflictError(takenMessage(clash, room.number, input.weekNumber), 'WEEK_TAKEN');
      const share = await tx.timeshareShare.create({
        data: { hotelId, ownerId: owner.id, roomId: room.id, weekNumber: input.weekNumber, season: input.season, deedNumber: input.deedNumber ?? null, startYear: input.startYear, endYear: input.endYear ?? null, annualDues: input.annualDues ?? null, notes: input.notes ?? null, requestId: input.requestId, createdBy: actor, updatedBy: actor },
        select: { id: true },
      });
      await recordAudit(tx, { hotelId, entity: 'TimeshareShare', entityId: share.id, action: 'CREATE', after: { unit: room.number, week: input.weekNumber, season: input.season, owner: owner.ownerNo, startYear: input.startYear, endYear: input.endYear ?? null, deed: input.deedNumber ?? null } });
      await stageTimeshareChange(stage, hotelId, 'SHARE', share.id);
      return share.id;
    });
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'P2002') {
      const raced = await prisma.timeshareShare.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
      if (raced) return getShare(hotelId, raced.id);
      throw new ConflictError('Bu daire + hafta açık uçlu başka bir hisseye kayıtlı.', 'WEEK_TAKEN');
    }
    rethrowPrismaError(error);
  }
  return getShare(hotelId, shareId);
}

/** Devir / düzeltme. @param {string} hotelId @param {string} shareId @param {any} input `timeshareShareUpdateSchema` çıktısı */
export async function updateShare(hotelId, shareId, input) {
  await assertTimeshare(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.timeshareShare.findFirst({ where: { id: shareId, hotelId }, select: { id: true, roomId: true, weekNumber: true, startYear: true, endYear: true, ownerId: true, season: true, deedNumber: true, annualDues: true, updatedAt: true, room: { select: { number: true } } } });
    if (!before) throw new NotFoundError('Hisse bulunamadı');
    if (input.expectedUpdatedAt && before.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) throw new StaleWriteError();
    const endYear = input.endYear ?? null;
    if (endYear !== null && endYear < before.startYear) throw new ValidationError('Bitiş yılı başlangıçtan önce olamaz', { field: 'endYear' });
    const owner = await tx.timeshareOwner.findFirst({ where: { id: input.ownerId, hotelId }, select: { id: true, ownerNo: true } });
    if (!owner) throw new NotFoundError('Malik bulunamadı');
    await lockRooms(tx, hotelId, [before.roomId]);
    const clash = await overlappingShare(tx, { hotelId, roomId: before.roomId, weekNumber: before.weekNumber, startYear: before.startYear, endYear, exceptId: shareId });
    if (clash) throw new ConflictError(takenMessage(clash, before.room.number, before.weekNumber), 'WEEK_TAKEN');
    const data = { ownerId: owner.id, season: input.season, deedNumber: input.deedNumber ?? null, endYear, annualDues: input.annualDues ?? null, notes: input.notes ?? null, updatedBy: actor };
    await tx.timeshareShare.update({ where: { id: shareId }, data });
    await recordAudit(tx, { hotelId, entity: 'TimeshareShare', entityId: shareId, action: 'UPDATE', before: { ownerId: before.ownerId, season: before.season, endYear: before.endYear, annualDues: money(before.annualDues) }, after: { ownerId: owner.id, owner: owner.ownerNo, season: input.season, endYear, annualDues: input.annualDues ?? null } });
    await stageTimeshareChange(stage, hotelId, 'SHARE', shareId);
  });
  return getShare(hotelId, shareId);
}
