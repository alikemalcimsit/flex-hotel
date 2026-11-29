import { currentActor } from '@hotelos/core';
import { DORM_ENROLLMENT_FILTERS, DORM_MAX_GUARDIANS, enrollmentState, roomAcceptsGender } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { decodeCursor, encodeCursor, olderThan } from '../../lib/cursor.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { resolveGuest } from '../reservations/guests.js';
import { allocationsFor } from './installments.js';
import { assertDormitory, calendarToday, fullName, isoOfDate, money, prisma, stageDormChange } from './shared.js';

/**
 * Öğrenci kartı ve veliler (modül 65). Ad, iletişim, kimlik ve cinsiyet misafir kartındadır (`Guest`, CRM ve ön büro
 * aynı kartı görür); burada yurda özgü alanlar (okul, bölüm, sınıf, öğrenci no, giriş kartı, beslenme notu) ve veliler.
 */

const ACTIVE_STATUSES = DORM_ENROLLMENT_FILTERS.ACTIVE;
const CARD_TAKEN = 'Bu giriş kartı başka bir öğrenciye tanımlı';

/** Kimlik alanları (misafir kartına yazılır; verilmeyene dokunulmaz). */
const IDENTITY_FIELDS = ['idType', 'idNumber', 'nationality', 'birthDate', 'birthPlace', 'fatherName', 'motherName'];

const GUEST_SELECT = { id: true, firstName: true, lastName: true, phone: true, email: true, gender: true, nationality: true, birthDate: true, idType: true, idNumber: true };

/** @param {string | undefined} search */
function searchWhere(search) {
  if (!search) return [];
  return search
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((word) => ({
      OR: [
        { guest: { firstName: { contains: word, mode: 'insensitive' } } },
        { guest: { lastName: { contains: word, mode: 'insensitive' } } },
        { studentNo: { startsWith: word, mode: 'insensitive' } },
        { school: { contains: word, mode: 'insensitive' } },
        { cardUid: { startsWith: word.toUpperCase() } },
      ],
    }));
}

/** Öğrencinin süren / başlayacak kaydı (listede tek satır). */
const CURRENT_ENROLLMENT = {
  where: { reservation: { status: { in: [...ACTIVE_STATUSES] } } },
  orderBy: [{ createdAt: 'desc' }],
  take: 1,
  select: {
    id: true,
    term: { select: { id: true, name: true } },
    reservation: { select: { id: true, status: true, checkIn: true, checkOut: true, room: { select: { number: true } } } },
  },
};

/** @param {any} row */
function toListItem(row) {
  const enrollment = row.enrollments[0] ?? null;
  return {
    id: row.id,
    guestId: row.guestId,
    name: fullName(row.guest),
    phone: row.guest.phone,
    gender: row.guest.gender,
    school: row.school,
    department: row.department,
    classYear: row.classYear,
    studentNo: row.studentNo,
    hasCard: Boolean(row.cardUid),
    presence: row.presence,
    presenceAt: row.presenceAt?.toISOString() ?? null,
    current: enrollment
      ? {
          enrollmentId: enrollment.id,
          termId: enrollment.term.id,
          termName: enrollment.term.name,
          reservationId: enrollment.reservation.id,
          bed: enrollment.reservation.room?.number ?? null,
          state: enrollmentState(enrollment.reservation.status),
          checkIn: isoOfDate(enrollment.reservation.checkIn),
          checkOut: isoOfDate(enrollment.reservation.checkOut),
        }
      : null,
  };
}

/**
 * @param {string} hotelId
 * @param {{ search?: string, filter: string, presence?: string, cursor?: string, limit: number }} query
 */
export async function listDormStudents(hotelId, { search, filter, presence, cursor, limit }) {
  await assertDormitory(hotelId);
  const after = decodeCursor(cursor);
  if (cursor && !after) throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  const and = [{ hotelId }, ...searchWhere(search)];
  if (presence) and.push({ presence });
  if (filter === 'ACTIVE') and.push({ enrollments: { some: { reservation: { status: { in: [...ACTIVE_STATUSES] } } } } });
  if (filter === 'IN_HOUSE') and.push({ enrollments: { some: { reservation: { status: 'CHECKED_IN' } } } });
  if (filter === 'NO_ENROLLMENT') and.push({ enrollments: { none: { reservation: { status: { in: [...ACTIVE_STATUSES] } } } } });
  if (after) and.push(olderThan('createdAt', after));
  const rows = await prisma.dormStudent.findMany({
    where: { AND: and },
    include: { guest: { select: GUEST_SELECT }, enrollments: CURRENT_ENROLLMENT },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map(toListItem), nextCursor: rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null };
}

/**
 * Öğrenci ayrıntısı: kart, veliler, kayıtlar (taksit durumuyla), son giriş-çıkışlar, izinler.
 * @param {string} hotelId @param {string} studentId
 */
export async function getDormStudent(hotelId, studentId) {
  const hotel = await assertDormitory(hotelId);
  const row = await prisma.dormStudent.findFirst({
    where: { id: studentId, hotelId },
    include: {
      guest: { select: { ...GUEST_SELECT, birthPlace: true, fatherName: true, motherName: true } },
      guardians: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
      enrollments: {
        orderBy: [{ createdAt: 'desc' }],
        take: 20,
        select: {
          id: true,
          reservationId: true,
          feeAmount: true,
          discountAmount: true,
          discountReason: true,
          createdAt: true,
          term: { select: { id: true, name: true, startDate: true, endDate: true } },
          reservation: { select: { status: true, checkIn: true, checkOut: true, totalPrice: true, room: { select: { number: true } } } },
          installments: { select: { seq: true, dueDate: true, amount: true }, orderBy: { seq: 'asc' } },
        },
      },
      accessLogs: { orderBy: [{ at: 'desc' }], take: 10, select: { id: true, direction: true, result: true, denyReason: true, method: true, gate: true, late: true, at: true } },
      leaves: { where: { cancelledAt: null }, orderBy: [{ startsAt: 'desc' }], take: 10 },
    },
  });
  if (!row) throw new NotFoundError('Öğrenci bulunamadı');
  const today = calendarToday(hotel);
  const allocations = await allocationsFor(prisma, hotelId, row.enrollments, today);
  return {
    id: row.id,
    guestId: row.guestId,
    name: fullName(row.guest),
    firstName: row.guest.firstName,
    lastName: row.guest.lastName,
    phone: row.guest.phone,
    email: row.guest.email,
    gender: row.guest.gender,
    nationality: row.guest.nationality,
    birthDate: row.guest.birthDate ? isoOfDate(row.guest.birthDate) : null,
    hasIdentity: Boolean(row.guest.idType && row.guest.idNumber),
    school: row.school,
    department: row.department,
    classYear: row.classYear,
    studentNo: row.studentNo,
    cardUid: row.cardUid,
    dietNote: row.dietNote,
    notes: row.notes,
    presence: row.presence,
    presenceAt: row.presenceAt?.toISOString() ?? null,
    guardians: row.guardians.map(toGuardianDto),
    enrollments: row.enrollments.map((enrollment) => {
      const allocation = allocations.get(enrollment.id);
      return {
        id: enrollment.id,
        reservationId: enrollment.reservationId,
        termId: enrollment.term.id,
        termName: enrollment.term.name,
        bed: enrollment.reservation.room?.number ?? null,
        state: enrollmentState(enrollment.reservation.status),
        checkIn: isoOfDate(enrollment.reservation.checkIn),
        checkOut: isoOfDate(enrollment.reservation.checkOut),
        fee: money(enrollment.feeAmount),
        discount: money(enrollment.discountAmount),
        total: money(enrollment.reservation.totalPrice),
        headline: allocation.headline,
        paid: allocation.paid,
        overdue: allocation.overdue,
        nextDue: allocation.nextDue,
      };
    }),
    accessLogs: row.accessLogs.map((log) => ({ ...log, at: log.at.toISOString() })),
    leaves: row.leaves.map((leave) => ({
      id: leave.id,
      startsAt: leave.startsAt.toISOString(),
      endsAt: leave.endsAt.toISOString(),
      reason: leave.reason,
      destination: leave.destination,
      guardianInformed: leave.guardianInformed,
    })),
    currency: hotel.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** @param {any} row */
function toGuardianDto(row) {
  return { id: row.id, name: row.name, relation: row.relation, phone: row.phone, email: row.email, isPrimary: row.isPrimary, notes: row.notes, updatedAt: row.updatedAt.toISOString() };
}

/**
 * Öğrenci kartı açar: misafir kartı (var olan ya da yeni; aynı telefon / e-postada başka ada kart varsa çekirdeğin
 * `GUEST_MATCH` kuralı), cinsiyet ve verilen kimlik alanları misafir kartına; okul / kart / veliler öğrenci kartına.
 * @param {string} hotelId @param {any} input `dormStudentCreateSchema` çıktısı
 */
export async function createDormStudent(hotelId, input) {
  const hotel = await assertDormitory(hotelId);
  const actor = currentActor();
  let id;
  try {
    id = await writeWithEvents(async (tx, stage) => {
      const { guest } = await resolveGuest(tx, hotelId, { guestId: input.guestId, guest: input.guest, forceNewGuest: input.forceNewGuest }, hotel);
      const existing = await tx.dormStudent.findFirst({ where: { guestId: guest.id, hotelId }, select: { id: true } });
      if (existing) throw new ConflictError('Bu kişinin öğrenci kartı zaten var', 'STUDENT_EXISTS', { studentId: existing.id });

      const identity = Object.fromEntries(IDENTITY_FIELDS.filter((key) => input[key] !== undefined && input[key] !== null).map((key) => [key, input[key]]));
      await tx.guest.update({ where: { id: guest.id }, data: { gender: input.gender, ...identity } });

      const student = await tx.dormStudent.create({
        data: {
          hotelId,
          guestId: guest.id,
          school: input.school,
          department: input.department ?? null,
          studentNo: input.studentNo ?? null,
          classYear: input.classYear ?? null,
          cardUid: input.cardUid ?? null,
          dietNote: input.dietNote ?? null,
          notes: input.notes ?? null,
          createdBy: actor,
        },
      });
      for (const guardian of input.guardians) {
        await tx.dormGuardian.create({ data: { hotelId, studentId: student.id, ...guardianData(guardian) } });
      }
      await recordAudit(tx, {
        hotelId,
        entity: 'DormStudent',
        entityId: student.id,
        action: 'CREATE',
        after: { guestId: guest.id, name: fullName(guest), gender: input.gender, school: student.school, studentNo: student.studentNo, card: Boolean(student.cardUid), guardians: input.guardians.length },
      });
      await stageDormChange(stage, hotelId, 'STUDENT', student.id);
      return student.id;
    });
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: CARD_TAKEN });
  }
  return getDormStudent(hotelId, id);
}

/** @param {any} guardian */
const guardianData = (guardian) => ({
  name: guardian.name,
  relation: guardian.relation,
  phone: guardian.phone,
  email: guardian.email ?? null,
  isPrimary: Boolean(guardian.isPrimary),
  notes: guardian.notes ?? null,
});

/**
 * Öğrenci kartını düzenler. Cinsiyet misafir kartına yazılır; süren / gelecek kaydının odasıyla çelişirse reddedilir.
 * @param {string} hotelId @param {string} studentId @param {any} input
 */
export async function updateDormStudent(hotelId, studentId, input) {
  await assertDormitory(hotelId);
  const { expectedUpdatedAt, gender, ...profile } = input;
  try {
    await writeWithEvents(async (tx, stage) => {
      const before = await tx.dormStudent.findFirst({
        where: { id: studentId, hotelId },
        include: { guest: { select: { id: true, gender: true } } },
      });
      if (!before) throw new NotFoundError('Öğrenci bulunamadı');
      if (gender && gender !== before.guest.gender) {
        const live = await tx.dormEnrollment.findMany({
          where: { studentId, reservation: { status: { in: [...ACTIVE_STATUSES] } } },
          select: { reservation: { select: { room: { select: { number: true, dormRoom: { select: { gender: true } } } } } } },
        });
        const clash = live.find((row) => row.reservation.room?.dormRoom && !roomAcceptsGender(row.reservation.room.dormRoom.gender, gender));
        if (clash) throw new ConflictError(`Öğrencinin ${clash.reservation.room.number} yatağı bu cinsiyete uygun değil; önce yatağını değiştirin.`, 'GENDER_CONFLICT', { field: 'gender' });
        await tx.guest.update({ where: { id: before.guest.id }, data: { gender } });
      }
      const data = Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined));
      await updateWithVersionCheck(tx, 'dormStudent', { id: studentId, hotelId }, expectedUpdatedAt, data, 'Öğrenci bulunamadı');
      await recordAudit(tx, {
        hotelId,
        entity: 'DormStudent',
        entityId: studentId,
        action: 'UPDATE',
        before: { gender: before.guest.gender, school: before.school, department: before.department, studentNo: before.studentNo, classYear: before.classYear, card: Boolean(before.cardUid) },
        after: { gender: gender ?? before.guest.gender, ...Object.fromEntries(Object.entries(data).map(([key, value]) => [key === 'cardUid' ? 'card' : key, key === 'cardUid' ? Boolean(value) : value])) },
      });
      await stageDormChange(stage, hotelId, 'STUDENT', studentId);
    });
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: CARD_TAKEN });
  }
  return getDormStudent(hotelId, studentId);
}

/** Öğrenci satırını kilitler (veli sınırı, ilk aranacak ve kayıt kuralları sıraya girsin). */
export async function lockStudent(tx, hotelId, studentId) {
  const rows = await tx.$queryRaw`SELECT id FROM "DormStudent" WHERE id = ${studentId} AND "hotelId" = ${hotelId} AND "deletedAt" IS NULL FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError('Öğrenci bulunamadı');
}

/**
 * Veli ekler (en fazla 4). "İlk aranacak" seçilirse diğerinin işareti kalkar.
 * @param {string} hotelId @param {string} studentId @param {any} input
 */
export async function addGuardian(hotelId, studentId, input) {
  await assertDormitory(hotelId);
  await writeWithEvents(async (tx, stage) => {
    await lockStudent(tx, hotelId, studentId);
    const count = await tx.dormGuardian.count({ where: { studentId } });
    if (count >= DORM_MAX_GUARDIANS) throw new ValidationError(`Öğrenci başına en fazla ${DORM_MAX_GUARDIANS} veli`);
    const primary = input.isPrimary || count === 0;
    if (primary) await tx.dormGuardian.updateMany({ where: { studentId, isPrimary: true }, data: { isPrimary: false } });
    const created = await tx.dormGuardian.create({ data: { hotelId, studentId, ...guardianData({ ...input, isPrimary: primary }) } });
    await recordAudit(tx, { hotelId, entity: 'DormGuardian', entityId: created.id, action: 'CREATE', after: { studentId, name: created.name, relation: created.relation, isPrimary: primary } });
    await stageDormChange(stage, hotelId, 'STUDENT', studentId);
  });
  return getDormStudent(hotelId, studentId);
}

/**
 * Veliyi düzenler. Tek velinin "ilk aranacak" işareti kaldırılamaz.
 * @param {string} hotelId @param {string} studentId @param {string} guardianId @param {any} input
 */
export async function updateGuardian(hotelId, studentId, guardianId, input) {
  await assertDormitory(hotelId);
  await writeWithEvents(async (tx, stage) => {
    await lockStudent(tx, hotelId, studentId);
    const before = await tx.dormGuardian.findFirst({ where: { id: guardianId, studentId, hotelId } });
    if (!before) throw new NotFoundError('Veli bulunamadı');
    let primary = input.isPrimary;
    if (before.isPrimary && !primary) {
      const other = await tx.dormGuardian.findFirst({ where: { studentId, id: { not: guardianId } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      if (!other) {
        // Tek veli: "ilk aranacak" işareti kalkmaz.
        primary = true;
      } else {
        // Sıra önemli: kısmi tekil indeks (öğrencinin tek ilk aranacağı) iki satırı aynı anda işaretli görmemeli.
        await tx.dormGuardian.update({ where: { id: guardianId }, data: { isPrimary: false } });
        await tx.dormGuardian.update({ where: { id: other.id }, data: { isPrimary: true } });
      }
    } else if (primary && !before.isPrimary) {
      await tx.dormGuardian.updateMany({ where: { studentId, isPrimary: true }, data: { isPrimary: false } });
    }
    const after = await tx.dormGuardian.update({ where: { id: guardianId }, data: guardianData({ ...input, isPrimary: primary }) });
    await recordAudit(tx, {
      hotelId,
      entity: 'DormGuardian',
      entityId: guardianId,
      action: 'UPDATE',
      before: { name: before.name, relation: before.relation, phone: before.phone, email: before.email, isPrimary: before.isPrimary },
      after: { name: after.name, relation: after.relation, phone: after.phone, email: after.email, isPrimary: after.isPrimary },
    });
    await stageDormChange(stage, hotelId, 'STUDENT', studentId);
  });
  return getDormStudent(hotelId, studentId);
}

/**
 * Veliyi siler; en az bir veli kalır. İlk aranacak silinirse en eski kalan ilk aranacak olur.
 * @param {string} hotelId @param {string} studentId @param {string} guardianId
 */
export async function deleteGuardian(hotelId, studentId, guardianId) {
  await assertDormitory(hotelId);
  await writeWithEvents(async (tx, stage) => {
    await lockStudent(tx, hotelId, studentId);
    const row = await tx.dormGuardian.findFirst({ where: { id: guardianId, studentId, hotelId } });
    if (!row) throw new NotFoundError('Veli bulunamadı');
    const count = await tx.dormGuardian.count({ where: { studentId } });
    if (count <= 1) throw new ConflictError('Öğrencinin en az bir velisi / yakını kayıtlı olmalı', 'LAST_GUARDIAN');
    await tx.dormGuardian.delete({ where: { id: guardianId } });
    if (row.isPrimary) {
      const next = await tx.dormGuardian.findFirst({ where: { studentId }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      await tx.dormGuardian.update({ where: { id: next.id }, data: { isPrimary: true } });
    }
    await recordAudit(tx, { hotelId, entity: 'DormGuardian', entityId: guardianId, action: 'DELETE', before: { studentId, name: row.name, relation: row.relation, phone: row.phone } });
    await stageDormChange(stage, hotelId, 'STUDENT', studentId);
  });
  return getDormStudent(hotelId, studentId);
}
