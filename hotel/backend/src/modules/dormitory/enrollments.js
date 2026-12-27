import { currentActor } from '@hotelos/core';
import {
  DORM_ENROLLMENT_FILTERS,
  buildInstallmentPlan,
  createReservationSchema,
  enrollmentState,
  proRataFee,
  roomAcceptsGender,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { decodeCursor, encodeCursor, olderThan } from '../../lib/cursor.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { createReservation } from '../reservations/service.js';
import { allocationsFor } from './installments.js';
import { bedOccupancy } from './rooms.js';
import { overlapsDays } from '../../lib/vertical.js';
import { assertDormitory, businessToday, calendarToday, dayDate, fullName, isoOfDate, money, prisma, stageDormChange } from './shared.js';
import { lockStudent } from './students.js';

/**
 * Dönemlik kayıt (modül 65) = öğrencinin bir dönem için bir yatağa kaydı. Çekirdeğin rezervasyonu açılır (yatak oda
 * olarak atanır, elle fiyat = dönem ücreti − indirim, gecelere dağılır; yerleşme / ayrılış ön büroda, KBS ve folyo
 * çekirdekte) ve AYNI transaction'da kayıt + taksit planı yazılır (`createReservation` `onCreated` kancası).
 *
 * Kurallar: dönem kayda açık; yatak yurt odasında ve oda öğrencinin cinsiyetine uygun; yatak tipinin dönem ücreti var;
 * öğrencinin aynı dönemde süren başka kaydı yok (öğrenci satırı kilitli denetlenir); indirim gerekçeli ve ücreti
 * aşamaz. Yatak doluysa çekirdeğin müsaitlik kuralı reddeder (`NO_AVAILABILITY`).
 */

const LIVE_STATUSES = DORM_ENROLLMENT_FILTERS.ACTIVE;

/** Kayıt formunun yerleşme günü: verilen gün, yoksa dönem başı ya da (dönem başladıysa) bugün. */
function startOf(term, requested, today) {
  const termStart = isoOfDate(term.startDate);
  return requested ?? (termStart > today ? termStart : today);
}

/**
 * Kayıt formu: dönem + öğrenci için uygun yataklar (cinsiyet, ücreti olan tip, tarihlerde boş), oda arkadaşlarıyla.
 * @param {string} hotelId
 * @param {{ termId: string, studentId: string, startDate?: string, search?: string, limit: number }} query
 */
export async function listBedOptions(hotelId, { termId, studentId, startDate, search, limit }) {
  await assertDormitory(hotelId);
  const [term, student, today] = await Promise.all([
    prisma.dormTerm.findFirst({ where: { id: termId, hotelId }, include: { fees: true } }),
    prisma.dormStudent.findFirst({ where: { id: studentId, hotelId }, select: { guest: { select: { gender: true } } } }),
    businessToday(hotelId),
  ]);
  if (!term) throw new NotFoundError('Dönem bulunamadı');
  if (!student) throw new NotFoundError('Öğrenci bulunamadı');
  const from = startOf(term, startDate, today);
  const to = isoOfDate(term.endDate);
  const feeByType = new Map(term.fees.map((fee) => [fee.roomTypeId, money(fee.amount)]));
  const genders = ['MIXED', ...(student.guest.gender ? [student.guest.gender] : [])];

  const beds = await prisma.room.findMany({
    where: {
      hotelId,
      dormRoomId: { not: null },
      roomTypeId: { in: [...feeByType.keys()] },
      dormRoom: { deletedAt: null, gender: { in: genders } },
      ...(search ? { number: { startsWith: search, mode: 'insensitive' } } : {}),
      // Tarihlerde süren / gelecek konaklaması olmayan, arızaya alınmamış yataklar.
      // İlişki süzgecinde silinmiş satırlar elle dışarıda bırakılır (üst düzey süzgeç ilişkiye uygulanmaz).
      reservations: { none: { deletedAt: null, status: { in: [...LIVE_STATUSES] }, ...overlapsDays(from, to) } },
      blocks: { none: { deletedAt: null, startDate: { lt: dayDate(to) }, OR: [{ endDate: null }, { endDate: { gt: dayDate(from) } }] } },
    },
    select: {
      id: true,
      number: true,
      bedLabel: true,
      roomTypeId: true,
      roomType: { select: { name: true } },
      dormRoom: { select: { id: true, number: true, floor: true, block: true, gender: true, beds: { where: { deletedAt: null }, select: { id: true } } } },
    },
    orderBy: [{ number: 'asc' }],
    take: limit,
  });
  // Oda arkadaşları: aynı odadaki diğer yatakların bu dönemdeki konaklaması (tek sorgu).
  const otherBedIds = [...new Set(beds.flatMap((bed) => bed.dormRoom.beds.map((row) => row.id)))];
  const occupancy = await bedOccupancy(prisma, hotelId, otherBedIds, from);
  return {
    from,
    to,
    items: beds.map((bed) => ({
      bedId: bed.id,
      number: bed.number,
      label: bed.bedLabel,
      roomId: bed.dormRoom.id,
      roomNumber: bed.dormRoom.number,
      floor: bed.dormRoom.floor,
      block: bed.dormRoom.block,
      gender: bed.dormRoom.gender,
      roomTypeId: bed.roomTypeId,
      roomTypeName: bed.roomType.name,
      fee: feeByType.get(bed.roomTypeId),
      roommates: bed.dormRoom.beds
        .filter((row) => row.id !== bed.id)
        .map((row) => occupancy.get(row.id))
        .flatMap((slot) => [slot?.current, slot?.next])
        .filter(Boolean)
        .map((stay) => stay.name),
    })),
  };
}

/**
 * Kaydı açar.
 * @param {string} hotelId
 * @param {any} input `dormEnrollmentCreateSchema` çıktısı
 * @param {{ canDiscount: boolean }} options indirim yetkisi (`dormitory.manage`)
 */
export async function createEnrollment(hotelId, input, { canDiscount }) {
  const hotel = await assertDormitory(hotelId);
  const prior = await prisma.dormEnrollment.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getEnrollment(hotelId, prior.id);

  const [term, student, bed, today] = await Promise.all([
    prisma.dormTerm.findFirst({ where: { id: input.termId, hotelId }, include: { fees: true } }),
    prisma.dormStudent.findFirst({ where: { id: input.studentId, hotelId }, include: { guest: { select: { id: true, firstName: true, lastName: true, gender: true } } } }),
    prisma.room.findFirst({ where: { id: input.bedId, hotelId, dormRoomId: { not: null } }, select: { id: true, number: true, roomTypeId: true, dormRoom: { select: { gender: true, deletedAt: true } } } }),
    businessToday(hotelId),
  ]);
  if (!term) throw new NotFoundError('Dönem bulunamadı');
  if (!student) throw new NotFoundError('Öğrenci bulunamadı');
  if (!bed || bed.dormRoom.deletedAt) throw new NotFoundError('Yatak bulunamadı');
  if (term.status !== 'OPEN') throw new ConflictError(`"${term.name}" dönemi yeni kayda kapalı`, 'TERM_CLOSED');
  if (!roomAcceptsGender(bed.dormRoom.gender, student.guest.gender)) {
    throw new ValidationError(
      student.guest.gender ? `${bed.number} yatağı bu öğrencinin cinsiyetine uygun bir odada değil` : 'Öğrencinin cinsiyeti girilmemiş; önce öğrenci kartından girin',
      { field: 'bedId' },
    );
  }
  const fee = term.fees.find((row) => row.roomTypeId === bed.roomTypeId);
  if (!fee) throw new ValidationError(`Bu yatağın tipi için "${term.name}" döneminde ücret girilmemiş`, { field: 'bedId' });

  const termStart = isoOfDate(term.startDate);
  const termEnd = isoOfDate(term.endDate);
  const start = startOf(term, input.startDate, today);
  if (start < termStart || start >= termEnd) throw new ValidationError('Yerleşme günü dönemin içinde olmalı', { field: 'startDate' });
  if (start < today) throw new ValidationError('Yerleşme günü bugünden önce olamaz', { field: 'startDate' });

  const feeAmount = money(fee.amount);
  const discount = input.discountAmount ?? '0';
  if (Number(discount) > 0 && !canDiscount) throw new ForbiddenError('İndirim için yurt yönetimi yetkisi gerekir');
  if (Number(discount) > Number(feeAmount)) throw new ValidationError('İndirim ücreti aşamaz', { field: 'discountAmount' });
  const total = (Math.round(Number(feeAmount) * 100) - Math.round(Number(discount) * 100)) / 100;
  const totalText = total.toFixed(2);

  const firstDueDate = input.firstDueDate ?? isoOfDate(term.firstDueDate);
  if (firstDueDate >= termEnd) throw new ValidationError('İlk taksit dönem bitmeden olmalı', { field: 'firstDueDate' });
  const plan = buildInstallmentPlan({
    total: totalText,
    count: input.installmentCount ?? term.installmentCount,
    firstDueDate,
    intervalMonths: input.intervalMonths ?? term.intervalMonths,
    today: calendarToday(hotel),
  });

  const priceNote = Number(discount) > 0 ? `Yurt dönem ücreti (${term.name}) − indirim: ${input.discountReason}` : `Yurt dönem ücreti (${term.name})`;
  const reservationInput = createReservationSchema.parse({
    guestId: student.guestId,
    roomTypeId: bed.roomTypeId,
    adults: 1,
    children: 0,
    boardType: term.boardType,
    checkIn: start,
    checkOut: termEnd,
    status: 'CONFIRMED',
    source: 'UI',
    notes: `Yurt kaydı: ${term.name}${input.notes ? ` — ${input.notes}` : ''}`.slice(0, 1000),
    requestId: input.requestId,
    roomId: bed.id,
    manualTotal: totalText,
    marketSegment: 'LONG_STAY',
    priceNote: priceNote.slice(0, 200),
  });

  const actor = currentActor();
  const result = await createReservation(hotelId, reservationInput, {
    canOverridePrice: true,
    approvalAllowed: false,
    assignReason: 'Yurt kaydı',
    onCreated: async (tx, stage, reservationId) => {
      // Öğrenci kilitli: aynı öğrenciye aynı dönemde eşzamanlı iki kayıt açılamaz (ikincisi birincinin commit'ini görür).
      await lockStudent(tx, hotelId, student.id);
      const clash = await tx.dormEnrollment.findFirst({
        where: { hotelId, termId: term.id, studentId: student.id, reservationId: { not: reservationId }, reservation: { status: { in: [...LIVE_STATUSES] } } },
        select: { reservation: { select: { room: { select: { number: true } } } } },
      });
      if (clash) {
        throw new ConflictError(`${fullName(student.guest)} bu dönemde zaten kayıtlı (${clash.reservation.room?.number ?? 'yatak atanmamış'}).`, 'ALREADY_ENROLLED');
      }
      const enrollment = await tx.dormEnrollment.create({
        data: {
          hotelId,
          termId: term.id,
          studentId: student.id,
          reservationId,
          requestId: input.requestId,
          feeAmount,
          discountAmount: discount,
          discountReason: Number(discount) > 0 ? input.discountReason : null,
          notes: input.notes ?? null,
          createdBy: actor,
          installments: { create: plan.map((row) => ({ hotelId, seq: row.seq, dueDate: dayDate(row.dueDate), amount: row.amount })) },
        },
      });
      await recordAudit(tx, {
        hotelId,
        entity: 'DormEnrollment',
        entityId: enrollment.id,
        action: 'CREATE',
        after: { student: fullName(student.guest), term: term.name, bed: bed.number, start, end: termEnd, fee: feeAmount, discount, discountReason: input.discountReason ?? null, plan },
      });
      await stageDormChange(stage, hotelId, 'ENROLLMENT', enrollment.id);
    },
  });
  if (!result.reservationId) throw new ConflictError('Kayıt açılamadı', 'NOT_CREATED');
  const enrollment = await prisma.dormEnrollment.findFirst({ where: { hotelId, reservationId: result.reservationId }, select: { id: true } });
  if (!enrollment) throw new ConflictError('Bu istek kimliğiyle yurt dışı bir rezervasyon açılmış; formu yenileyip tekrar deneyin', 'REQUEST_ID_IN_USE');
  return getEnrollment(hotelId, enrollment.id);
}

const LIST_SELECT = {
  id: true,
  reservationId: true,
  studentId: true,
  feeAmount: true,
  discountAmount: true,
  createdAt: true,
  term: { select: { id: true, name: true } },
  student: { select: { guest: { select: { firstName: true, lastName: true } } } },
  reservation: { select: { status: true, checkIn: true, checkOut: true, totalPrice: true, room: { select: { number: true } } } },
  installments: { select: { seq: true, dueDate: true, amount: true }, orderBy: { seq: 'asc' } },
};

/**
 * Kayıtlar (en yeni önce).
 * @param {string} hotelId
 * @param {{ termId?: string, filter: string, search?: string, cursor?: string, limit: number }} query
 */
export async function listEnrollments(hotelId, { termId, filter, search, cursor, limit }) {
  const hotel = await assertDormitory(hotelId);
  const after = decodeCursor(cursor);
  if (cursor && !after) throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  const and = [{ hotelId }];
  if (termId) and.push({ termId });
  if (filter !== 'ALL') and.push({ reservation: { status: { in: [...DORM_ENROLLMENT_FILTERS[filter]] } } });
  if (search) {
    for (const word of search.split(/\s+/).filter(Boolean).slice(0, 3)) {
      and.push({
        OR: [
          { student: { guest: { firstName: { contains: word, mode: 'insensitive' } } } },
          { student: { guest: { lastName: { contains: word, mode: 'insensitive' } } } },
          { student: { studentNo: { startsWith: word, mode: 'insensitive' } } },
          { reservation: { room: { number: { startsWith: word, mode: 'insensitive' } } } },
        ],
      });
    }
  }
  if (after) and.push(olderThan('createdAt', after));
  const rows = await prisma.dormEnrollment.findMany({ where: { AND: and }, select: LIST_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1 });
  const page = rows.slice(0, limit);
  const allocations = await allocationsFor(prisma, hotelId, page, calendarToday(hotel));
  const last = page[page.length - 1];
  return {
    items: page.map((row) => {
      const allocation = allocations.get(row.id);
      return {
        id: row.id,
        reservationId: row.reservationId,
        studentId: row.studentId,
        studentName: fullName(row.student.guest),
        termId: row.term.id,
        termName: row.term.name,
        bed: row.reservation.room?.number ?? null,
        state: enrollmentState(row.reservation.status),
        checkIn: isoOfDate(row.reservation.checkIn),
        checkOut: isoOfDate(row.reservation.checkOut),
        total: money(row.reservation.totalPrice),
        paid: allocation.paid,
        overdue: allocation.overdue,
        headline: allocation.headline,
        nextDue: allocation.nextDue,
      };
    }),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
  };
}

/**
 * Kayıt ayrıntısı: konaklama, ücret, taksit planı ve ödemeler, folyo bakiyesi.
 * @param {string} hotelId @param {string} enrollmentId
 */
export async function getEnrollment(hotelId, enrollmentId) {
  const hotel = await assertDormitory(hotelId);
  const row = await prisma.dormEnrollment.findFirst({
    where: { id: enrollmentId, hotelId },
    select: {
      ...LIST_SELECT,
      discountReason: true,
      notes: true,
      createdBy: true,
      updatedAt: true,
      term: { select: { id: true, name: true, startDate: true, endDate: true, boardType: true, installmentCount: true, firstDueDate: true, intervalMonths: true } },
      reservation: {
        select: {
          status: true,
          checkIn: true,
          checkOut: true,
          totalPrice: true,
          confirmationCode: true,
          room: { select: { id: true, number: true } },
          folios: { where: { deletedAt: null, status: { not: 'TRANSFERRED' } }, select: { id: true, window: true, balance: true, chargesTotal: true, paymentsTotal: true, status: true } },
        },
      },
      student: { select: { id: true, guest: { select: { firstName: true, lastName: true, phone: true } } } },
    },
  });
  if (!row) throw new NotFoundError('Kayıt bulunamadı');
  const today = calendarToday(hotel);
  const allocation = (await allocationsFor(prisma, hotelId, [row], today)).get(row.id);
  const termStart = isoOfDate(row.term.startDate);
  const termEnd = isoOfDate(row.term.endDate);
  return {
    id: row.id,
    reservationId: row.reservationId,
    confirmationCode: row.reservation.confirmationCode ?? null,
    student: { id: row.student.id, name: fullName(row.student.guest), phone: row.student.guest.phone },
    term: { id: row.term.id, name: row.term.name, startDate: termStart, endDate: termEnd, boardType: row.term.boardType },
    bed: row.reservation.room ? { id: row.reservation.room.id, number: row.reservation.room.number } : null,
    state: enrollmentState(row.reservation.status),
    reservationStatus: row.reservation.status,
    checkIn: isoOfDate(row.reservation.checkIn),
    checkOut: isoOfDate(row.reservation.checkOut),
    fee: money(row.feeAmount),
    discount: money(row.discountAmount),
    discountReason: row.discountReason,
    total: money(row.reservation.totalPrice),
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    installments: allocation.rows,
    planned: allocation.planned,
    paid: allocation.paid,
    overdue: allocation.overdue,
    dueNow: allocation.dueNow,
    credit: allocation.credit,
    headline: allocation.headline,
    nextDue: allocation.nextDue,
    planMismatch: allocation.planned !== money(row.reservation.totalPrice),
    folios: row.reservation.folios.map((folio) => ({ id: folio.id, window: folio.window, status: folio.status, balance: money(folio.balance), charges: money(folio.chargesTotal), payments: money(folio.paymentsTotal) })),
    proRata: proRataFee({ fee: money(row.feeAmount), termStart, termEnd, from: isoOfDate(row.reservation.checkIn) }),
    planDefaults: { installmentCount: row.term.installmentCount, firstDueDate: isoOfDate(row.term.firstDueDate), intervalMonths: row.term.intervalMonths },
    currency: hotel.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Taksit planını yeniden kurar: toplam rezervasyonun güncel tutarıdır (ön büroda kısalan / uzayan konaklama, fiyat
 * düzeltmesi planı bozar; bu iş onu düzeltir). Ödemeler korunur (dağılım hesaplanır, saklanmaz). İptal / ayrılmış
 * kaydın planı değişmez.
 * @param {string} hotelId @param {string} enrollmentId
 * @param {{ installmentCount: number, firstDueDate: string, intervalMonths: number, expectedUpdatedAt: Date }} input
 */
export async function replanEnrollment(hotelId, enrollmentId, input) {
  const hotel = await assertDormitory(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const row = await tx.dormEnrollment.findFirst({
      where: { id: enrollmentId, hotelId },
      select: {
        id: true,
        installments: { select: { seq: true, dueDate: true, amount: true }, orderBy: { seq: 'asc' } },
        reservation: { select: { status: true, totalPrice: true, checkOut: true } },
      },
    });
    if (!row) throw new NotFoundError('Kayıt bulunamadı');
    if (!LIVE_STATUSES.includes(row.reservation.status)) throw new ConflictError('Ayrılmış ya da iptal edilmiş kaydın planı değiştirilemez', 'ENROLLMENT_CLOSED');
    if (input.firstDueDate >= isoOfDate(row.reservation.checkOut)) throw new ValidationError('İlk taksit ayrılış gününden önce olmalı', { field: 'firstDueDate' });
    await updateWithVersionCheck(tx, 'dormEnrollment', { id: enrollmentId, hotelId }, input.expectedUpdatedAt, { updatedAt: new Date() }, 'Kayıt bulunamadı');
    const plan = buildInstallmentPlan({
      total: money(row.reservation.totalPrice),
      count: input.installmentCount,
      firstDueDate: input.firstDueDate,
      intervalMonths: input.intervalMonths,
      today: calendarToday(hotel),
    });
    await tx.dormInstallment.deleteMany({ where: { enrollmentId } });
    await tx.dormInstallment.createMany({ data: plan.map((item) => ({ hotelId, enrollmentId, seq: item.seq, dueDate: dayDate(item.dueDate), amount: item.amount })) });
    await recordAudit(tx, {
      hotelId,
      entity: 'DormEnrollment',
      entityId: enrollmentId,
      action: 'UPDATE',
      before: { plan: row.installments.map((item) => ({ seq: item.seq, dueDate: isoOfDate(item.dueDate), amount: money(item.amount) })) },
      after: { plan },
    });
    await stageDormChange(stage, hotelId, 'ENROLLMENT', enrollmentId);
  });
  return getEnrollment(hotelId, enrollmentId);
}
