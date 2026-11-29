import { currentActor } from '@hotelos/core';
import { latestCurfewAt, rollCallStatus, zonedWallTimeToUtc } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { decodeCursor, encodeCursor, olderThan } from '../../lib/cursor.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertDormitory, fullName, loadDormSettings, prisma, stageDormChange } from './shared.js';
import { lockStudent } from './students.js';

/**
 * İzin ve yoklama (modül 65). İzin (hafta sonu aile ziyareti, staj) bir aralıktır; o aralıkta dışarıda olan öğrenci
 * yoklamada "izinli" görünür ve geç dönüşü "geç giriş" sayılmaz. Saatler otelin duvar saatiyle girilir.
 *
 * Yoklama: yurtta yerleşik (rezervasyonu `CHECKED_IN`) her öğrenci — son kapı kaydına göre içeride mi, değilse o an
 * süren izni var mı. Liste yerleşik öğrenci sayısıyla sınırlıdır (yatak sayısı); iki sorguda okunur, bellekte süzülür.
 */

/**
 * @param {string} hotelId @param {any} input `dormLeaveCreateSchema` çıktısı
 */
export async function createLeave(hotelId, input) {
  const hotel = await assertDormitory(hotelId);
  const startsAt = zonedWallTimeToUtc(input.startsAt, hotel.timezone);
  const endsAt = zonedWallTimeToUtc(input.endsAt, hotel.timezone);
  if (!startsAt || !endsAt) throw new ValidationError('Tarih ve saat geçersiz', { field: 'startsAt' });
  const actor = currentActor();
  const id = await writeWithEvents(async (tx, stage) => {
    await lockStudent(tx, hotelId, input.studentId);
    const overlap = await tx.dormLeave.findFirst({
      where: { studentId: input.studentId, cancelledAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { id: true },
    });
    if (overlap) throw new ConflictError('Öğrencinin bu aralıkla çakışan bir izni var', 'LEAVE_OVERLAP', { field: 'startsAt' });
    const leave = await tx.dormLeave.create({
      data: {
        hotelId,
        studentId: input.studentId,
        startsAt,
        endsAt,
        reason: input.reason,
        destination: input.destination ?? null,
        guardianInformed: input.guardianInformed,
        createdBy: actor,
      },
    });
    await recordAudit(tx, {
      hotelId,
      entity: 'DormLeave',
      entityId: leave.id,
      action: 'CREATE',
      after: { studentId: input.studentId, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason, guardianInformed: input.guardianInformed },
    });
    await stageDormChange(stage, hotelId, 'LEAVE', leave.id);
    return leave.id;
  });
  return getLeave(hotelId, id);
}

/** @param {string} hotelId @param {string} leaveId */
async function getLeave(hotelId, leaveId) {
  const row = await prisma.dormLeave.findFirst({ where: { id: leaveId, hotelId }, include: { student: { select: { id: true, guest: { select: { firstName: true, lastName: true } } } } } });
  if (!row) throw new NotFoundError('İzin bulunamadı');
  return toLeaveDto(row);
}

/** @param {any} row */
function toLeaveDto(row) {
  return {
    id: row.id,
    student: { id: row.student.id, name: fullName(row.student.guest) },
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    reason: row.reason,
    destination: row.destination,
    guardianInformed: row.guardianInformed,
    createdBy: row.createdBy,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelledBy: row.cancelledBy,
    cancelReason: row.cancelReason,
  };
}

/**
 * İzni iptal eder (öğrenci erken döndü / gitmedi).
 * @param {string} hotelId @param {string} leaveId @param {{ reason?: string | null }} input
 */
export async function cancelLeave(hotelId, leaveId, { reason }) {
  await assertDormitory(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const { count } = await tx.dormLeave.updateMany({
      where: { id: leaveId, hotelId, cancelledAt: null },
      data: { cancelledAt: new Date(), cancelledBy: actor, cancelReason: reason ?? null },
    });
    if (!count) {
      const exists = await tx.dormLeave.findFirst({ where: { id: leaveId, hotelId }, select: { id: true } });
      if (!exists) throw new NotFoundError('İzin bulunamadı');
      throw new ConflictError('İzin zaten iptal edilmiş', 'LEAVE_CANCELLED');
    }
    await recordAudit(tx, { hotelId, entity: 'DormLeave', entityId: leaveId, action: 'UPDATE', after: { cancelled: true, reason: reason ?? null } });
    await stageDormChange(stage, hotelId, 'LEAVE', leaveId);
  });
  return getLeave(hotelId, leaveId);
}

/**
 * İzinler (en yeni başlayan önce).
 * @param {string} hotelId
 * @param {{ studentId?: string, on?: string, includeCancelled?: boolean, cursor?: string, limit: number }} query
 */
export async function listLeaves(hotelId, { studentId, on, includeCancelled, cursor, limit }) {
  const hotel = await assertDormitory(hotelId);
  const after = decodeCursor(cursor);
  if (cursor && !after) throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  const and = [{ hotelId }];
  if (studentId) and.push({ studentId });
  if (!includeCancelled) and.push({ cancelledAt: null });
  if (on) {
    const dayStart = zonedWallTimeToUtc(`${on}T00:00`, hotel.timezone);
    const next = new Date(Date.parse(`${on}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const dayEnd = zonedWallTimeToUtc(`${next}T00:00`, hotel.timezone);
    and.push({ startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } });
  }
  if (after) and.push(olderThan('startsAt', after));
  const rows = await prisma.dormLeave.findMany({
    where: { AND: and },
    include: { student: { select: { id: true, guest: { select: { firstName: true, lastName: true } } } } },
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map(toLeaveDto), nextCursor: rows.length > limit && last ? encodeCursor({ at: last.startsAt, id: last.id }) : null };
}

/**
 * Yerleşik öğrencilerin yoklaması (şu an).
 * @param {any} client @param {string} hotelId @param {Date} now
 * @returns {Promise<Array<{ studentId: string, name: string, bed: string | null, presence: string, presenceAt: string | null, status: string, leaveUntil: string | null, guardian: object | null, phone: string | null }>>}
 */
export async function rollCallRows(client, hotelId, now) {
  const students = await client.dormStudent.findMany({
    where: { hotelId, enrollments: { some: { reservation: { status: 'CHECKED_IN' } } } },
    select: {
      id: true,
      presence: true,
      presenceAt: true,
      guest: { select: { firstName: true, lastName: true, phone: true } },
      guardians: { where: { isPrimary: true }, take: 1, select: { name: true, phone: true, relation: true } },
      enrollments: { where: { reservation: { status: 'CHECKED_IN' } }, take: 1, select: { reservation: { select: { room: { select: { number: true } } } } } },
    },
  });
  const leaves = await client.dormLeave.findMany({
    where: { hotelId, cancelledAt: null, startsAt: { lte: now }, endsAt: { gt: now }, studentId: { in: students.map((row) => row.id) } },
    select: { studentId: true, endsAt: true },
  });
  const leaveBy = new Map(leaves.map((leave) => [leave.studentId, leave.endsAt]));
  return students.map((row) => {
    const leaveUntil = leaveBy.get(row.id) ?? null;
    return {
      id: row.id,
      studentId: row.id,
      name: fullName(row.guest),
      phone: row.guest.phone,
      bed: row.enrollments[0]?.reservation.room?.number ?? null,
      presence: row.presence,
      presenceAt: row.presenceAt?.toISOString() ?? null,
      status: rollCallStatus(row, Boolean(leaveUntil)),
      leaveUntil: leaveUntil?.toISOString() ?? null,
      guardian: row.guardians[0] ?? null,
    };
  });
}

const STATUS_ORDER = { MISSING: 0, ON_LEAVE: 1, IN: 2 };

/**
 * Yoklama ekranı: özet + süzülmüş, sayfalı liste (eksikler önce).
 * @param {string} hotelId @param {{ status?: string, search?: string, page: number, limit: number }} query
 */
export async function rollCall(hotelId, { status, search, page, limit }) {
  const hotel = await assertDormitory(hotelId);
  const settings = await loadDormSettings(prisma, hotelId);
  const now = new Date();
  const rows = await rollCallRows(prisma, hotelId, now);
  const summary = { total: rows.length, in: 0, onLeave: 0, missing: 0 };
  for (const row of rows) {
    if (row.status === 'IN') summary.in += 1;
    else if (row.status === 'ON_LEAVE') summary.onLeave += 1;
    else summary.missing += 1;
  }
  const term = search?.toLocaleLowerCase('tr');
  const filtered = rows
    .filter((row) => !status || row.status === status)
    .filter((row) => !term || row.name.toLocaleLowerCase('tr').includes(term) || (row.bed ?? '').toLocaleLowerCase('tr').startsWith(term))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name, 'tr'));
  const start = (page - 1) * limit;
  return {
    at: now.toISOString(),
    curfewTime: settings.curfewTime,
    lastCurfewAt: latestCurfewAt(now, settings.curfewTime, hotel.timezone).toISOString(),
    summary,
    items: filtered.slice(start, start + limit),
    meta: { page, pageSize: limit, total: filtered.length, totalPages: Math.ceil(filtered.length / limit) },
  };
}
