import { DORM_DUE_SOON_DAYS, allocateInstallments, dormShiftDay, installmentHeadline } from '@hotelos/hotel-contracts';
import { NotFoundError } from '../../lib/errors.js';
import { assertDormitory, calendarToday, fullName, isoOfDate, money, prisma } from './shared.js';

/**
 * Taksit durumu (modül 65). Taksit planı `DormInstallment`'tadır; ödenen kısım kaydın rezervasyonuna bağlı folyolara
 * alınan ödemelerin toplamıdır (`Folio.paymentsTotal`, birleştirilip taşınmış folyolar hariç) — kasada, folyoda, sanal
 * POS'ta alınan her ödeme kendiliğinden sayılır. Dağılım `allocateInstallments` ile (en eski vade önce).
 *
 * Ölçek: taksit ekranı bir dönemin kayıtlarını (yatak sayısıyla sınırlı) üç sorguda okur — kayıtlar + taksitler, folyo
 * toplamları (tek `groupBy`), durum bellekte hesaplanır; süzgeç ve sayfa ondan sonra. Tek dönemde
 * `DORM_INSTALLMENT_SCAN_MAX`'tan çok kayıt beklenmez (en büyük yurt birkaç bin yatak).
 */

export const DORM_INSTALLMENT_SCAN_MAX = 10_000;
/** Taksit hesabına girmeyen (iptal) rezervasyon durumları. */
const DROPPED_STATUSES = ['CANCELLED', 'NO_SHOW'];

/**
 * Rezervasyonların ödeme toplamı (tek sorgu).
 * @param {any} client @param {string} hotelId @param {string[]} reservationIds
 * @returns {Promise<Map<string, string>>}
 */
export async function paymentTotals(client, hotelId, reservationIds) {
  const map = new Map();
  if (reservationIds.length === 0) return map;
  const rows = await client.folio.groupBy({
    by: ['reservationId'],
    where: { hotelId, reservationId: { in: reservationIds }, status: { not: 'TRANSFERRED' } },
    _sum: { paymentsTotal: true },
  });
  for (const row of rows) map.set(row.reservationId, row._sum.paymentsTotal ? row._sum.paymentsTotal.toFixed(2) : '0.00');
  return map;
}

/**
 * Kayıtların taksit dağılımı.
 * @param {any} client @param {string} hotelId
 * @param {Array<{ id: string, reservationId: string, installments: Array<{ seq: number, dueDate: Date, amount: any }> }>} enrollments
 * @param {string} today
 * @returns {Promise<Map<string, ReturnType<typeof allocateInstallments> & { headline: string }>>}
 */
export async function allocationsFor(client, hotelId, enrollments, today) {
  const paid = await paymentTotals(client, hotelId, enrollments.map((row) => row.reservationId));
  const map = new Map();
  for (const enrollment of enrollments) {
    const plan = enrollment.installments.map((row) => ({ seq: row.seq, dueDate: isoOfDate(row.dueDate), amount: money(row.amount) }));
    const allocation = allocateInstallments(plan, paid.get(enrollment.reservationId) ?? '0.00', today);
    map.set(enrollment.id, { ...allocation, headline: installmentHeadline(allocation) });
  }
  return map;
}

/** Tutar metni ("1234.50") → kuruş; toplamlar kuruşla (kayan nokta birikmesin). */
const cents = (text) => Math.round(Number(text) * 100);
/** Kuruş → "1234.50". */
const fromCentsText = (value) => `${value < 0 ? '-' : ''}${Math.floor(Math.abs(value) / 100)}.${String(Math.abs(value) % 100).padStart(2, '0')}`;

/** Listede bir kaydın taksit satırı. */
function toRow(enrollment, allocation, today) {
  const guardian = enrollment.student.guardians[0] ?? null;
  return {
    id: enrollment.id,
    enrollmentId: enrollment.id,
    reservationId: enrollment.reservationId,
    studentId: enrollment.studentId,
    studentName: fullName(enrollment.student.guest),
    studentPhone: enrollment.student.guest.phone,
    studentNo: enrollment.student.studentNo,
    guardian: guardian ? { name: guardian.name, phone: guardian.phone, relation: guardian.relation } : null,
    bed: enrollment.reservation.room?.number ?? null,
    reservationStatus: enrollment.reservation.status,
    total: money(enrollment.reservation.totalPrice),
    planned: allocation.planned,
    paid: allocation.paid,
    overdue: allocation.overdue,
    dueNow: allocation.dueNow,
    credit: allocation.credit,
    remaining: fromCentsText(cents(allocation.planned) - cents(allocation.paid)),
    headline: allocation.headline,
    nextDue: allocation.nextDue,
    overdueSince: allocation.overdueSince,
    overdueDays: allocation.overdueSince ? Math.round((Date.parse(today) - Date.parse(allocation.overdueSince)) / 86_400_000) : 0,
    planMismatch: allocation.planned !== money(enrollment.reservation.totalPrice),
  };
}

/** Süzgeç. @param {string} filter @param {ReturnType<typeof toRow>} row @param {string} today */
function matches(filter, row, today) {
  switch (filter) {
    case 'OVERDUE':
      return row.headline === 'OVERDUE';
    case 'DUE_SOON':
      return row.headline !== 'PAID' && Boolean(row.nextDue) && row.nextDue.dueDate <= dormShiftDay(today, DORM_DUE_SOON_DAYS);
    case 'OPEN':
      return row.headline !== 'PAID';
    case 'PAID':
      return row.headline === 'PAID';
    default:
      return true;
  }
}

/**
 * Bir dönemin taksit durumu (süzgeç, arama, sayfa) ve dönem özeti.
 * @param {string} hotelId
 * @param {{ termId: string, filter: string, search?: string, page: number, limit: number }} query
 */
export async function listInstallments(hotelId, { termId, filter, search, page, limit }) {
  const hotel = await assertDormitory(hotelId);
  const term = await prisma.dormTerm.findFirst({ where: { id: termId, hotelId }, select: { id: true, name: true } });
  if (!term) throw new NotFoundError('Dönem bulunamadı');
  const today = calendarToday(hotel);
  const enrollments = await prisma.dormEnrollment.findMany({
    where: { hotelId, termId, reservation: { status: { notIn: DROPPED_STATUSES } } },
    select: {
      id: true,
      reservationId: true,
      studentId: true,
      installments: { select: { seq: true, dueDate: true, amount: true }, orderBy: { seq: 'asc' } },
      reservation: { select: { status: true, totalPrice: true, room: { select: { number: true } } } },
      student: {
        select: {
          studentNo: true,
          guest: { select: { firstName: true, lastName: true, phone: true } },
          guardians: { where: { isPrimary: true }, select: { name: true, phone: true, relation: true }, take: 1 },
        },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: DORM_INSTALLMENT_SCAN_MAX,
  });
  const allocations = await allocationsFor(prisma, hotelId, enrollments, today);
  const rows = enrollments.map((enrollment) => toRow(enrollment, allocations.get(enrollment.id), today));

  const summary = rows.reduce(
    (acc, row) => {
      acc.enrollments += 1;
      acc.planned += cents(row.planned);
      acc.paid += cents(row.paid);
      acc.overdue += cents(row.overdue);
      if (row.headline === 'OVERDUE') acc.overdueCount += 1;
      if (row.headline === 'PAID') acc.paidCount += 1;
      return acc;
    },
    { enrollments: 0, planned: 0, paid: 0, overdue: 0, overdueCount: 0, paidCount: 0 },
  );

  const term_ = search?.toLocaleLowerCase('tr');
  const filtered = rows
    .filter((row) => matches(filter, row, today))
    .filter((row) => !term_ || row.studentName.toLocaleLowerCase('tr').includes(term_) || (row.studentNo ?? '').toLocaleLowerCase('tr').startsWith(term_) || (row.bed ?? '').toLocaleLowerCase('tr').startsWith(term_));
  filtered.sort((a, b) => {
    if (filter === 'OVERDUE') return (a.overdueSince ?? '').localeCompare(b.overdueSince ?? '') || Number(b.overdue) - Number(a.overdue);
    if (filter === 'DUE_SOON') return (a.nextDue?.dueDate ?? '').localeCompare(b.nextDue?.dueDate ?? '');
    return a.studentName.localeCompare(b.studentName, 'tr');
  });
  const start = (page - 1) * limit;
  return {
    term,
    today,
    summary: {
      ...summary,
      planned: fromCentsText(summary.planned),
      paid: fromCentsText(summary.paid),
      overdue: fromCentsText(summary.overdue),
      currency: hotel.currency,
      truncated: enrollments.length >= DORM_INSTALLMENT_SCAN_MAX,
    },
    items: filtered.slice(start, start + limit),
    meta: { page, pageSize: limit, total: filtered.length, totalPages: Math.ceil(filtered.length / limit) },
  };
}

/**
 * Otelin bütün dönemlerinde gecikmiş taksiti olan kayıtlar (zamanlanmış iş ve özet). Yalnız iptal edilmemiş kayıtlar.
 * @param {any} client @param {string} hotelId @param {string} today
 * @returns {Promise<{ count: number, amount: string, names: string[] }>}
 */
export async function overdueSummary(client, hotelId, today) {
  const enrollments = await client.dormEnrollment.findMany({
    where: { hotelId, reservation: { status: { notIn: DROPPED_STATUSES } }, installments: { some: { dueDate: { lt: new Date(`${today}T00:00:00.000Z`) } } } },
    select: {
      id: true,
      reservationId: true,
      installments: { select: { seq: true, dueDate: true, amount: true }, orderBy: { seq: 'asc' } },
      student: { select: { guest: { select: { firstName: true, lastName: true } } } },
    },
    take: DORM_INSTALLMENT_SCAN_MAX,
  });
  const allocations = await allocationsFor(client, hotelId, enrollments, today);
  let count = 0;
  let amount = 0;
  const names = [];
  for (const enrollment of enrollments) {
    const allocation = allocations.get(enrollment.id);
    if (allocation.headline !== 'OVERDUE') continue;
    count += 1;
    amount += cents(allocation.overdue);
    if (names.length < 5) names.push(fullName(enrollment.student.guest));
  }
  return { count, amount: fromCentsText(amount), names };
}
