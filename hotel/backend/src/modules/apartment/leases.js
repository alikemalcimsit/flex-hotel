import { currentActor } from '@hotelos/core';
import { createReservationSchema, leaseEndDate, leasePeriods, leaseState, rentNights } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { resolveGuest } from '../reservations/guests.js';
import { createReservation } from '../reservations/service.js';
import { LIVE_STATUSES, assertApartment, businessToday, dayDate, ensureAccountingSettings, ensureTenantAccount, fullName, isoOfDate, money, overlapsDays, prisma, stageApartmentChange } from './shared.js';

/**
 * Kira sözleşmesi (modül 64) = daireye açılan rezervasyon (`createReservation` `onCreated` kancasıyla tek transaction). Kira gecelere
 * ay ay dağılır (`rentNights`): gün kapanışı gecelik "Kira" kalemini yazar. Kiracının carisi sözleşmeyle açılır / önceki
 * sözleşmeden gelir; aylık dönemin bakiyesi oraya aktarılır (`billing.js`). Aynı kiracının çakışan iki sözleşmesi olmaz; ardışık
 * sözleşme (uzatma) serbest.
 */

/** @param {string} hotelId @param {any} input `leaseCreateSchema` çıktısı */
export async function createLease(hotelId, input, { canSetRent = false } = {}) {
  const hotel = await assertApartment(hotelId);
  const prior = await prisma.lease.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getLease(hotelId, prior.id);
  const endDate = leaseEndDate(input);
  // Yeni kiracı: misafir kartı önce açılır (çekirdeğin eşleştirme kuralı: aynı ad + telefon / e-posta → var olan kart).
  const guestId = input.guestId ?? (await writeWithEvents(async (tx) => (await resolveGuest(tx, hotelId, { guest: input.tenant, forceNewGuest: input.forceNewGuest }, hotel)).guest.id));
  const [room, guest, today] = await Promise.all([
    prisma.room.findFirst({ where: { id: input.unitId, hotelId, deletedAt: null }, select: { id: true, number: true, roomTypeId: true } }),
    prisma.guest.findFirst({ where: { id: guestId, hotelId, deletedAt: null }, select: { id: true, firstName: true, lastName: true, phone: true, email: true, idType: true, idNumber: true, nationality: true } }),
    businessToday(hotelId),
  ]);
  if (!room) throw new NotFoundError('Daire bulunamadı');
  if (!guest) throw new NotFoundError('Kiracı (misafir kartı) bulunamadı');
  if (endDate <= today) throw new ValidationError('Sözleşme bugünden sonra bitmeli', { field: 'endDate' });
  // Kira dairenin varsayılan kirasından farklıysa (ya da varsayılan yoksa) fiyat yetkisi gerekir.
  const unit = await prisma.apartmentUnit.findUnique({ where: { roomId: room.id }, select: { defaultRent: true } });
  const listed = unit?.defaultRent ? Number(unit.defaultRent) : null;
  if (!canSetRent && (listed === null || Math.round(listed * 100) !== Math.round(Number(input.monthlyRent) * 100))) {
    throw new ForbiddenError(listed === null ? 'Dairenin varsayılan kirası girilmemiş; kirayı yalnız apart yönetimi ya da fiyat yetkisi olan belirler' : `Kira dairenin varsayılan kirası (${money(unit.defaultRent)}) dışında; farklı kira için apart yönetimi ya da fiyat yetkisi gerekir`);
  }
  await ensureAccountingSettings(hotelId, today);
  const { nights, total } = rentNights({ startDate: input.startDate, endDate, monthlyRent: input.monthlyRent });
  const reservationInput = createReservationSchema.parse({
    guestId: guest.id,
    roomTypeId: room.roomTypeId,
    adults: 1,
    children: 0,
    boardType: 'RO',
    checkIn: input.startDate,
    checkOut: endDate,
    status: 'CONFIRMED',
    source: 'UI',
    notes: `Kira sözleşmesi: ${room.number}${input.notes ? ` — ${input.notes}` : ''}`.slice(0, 1000),
    requestId: input.requestId,
    roomId: room.id,
    manualTotal: total,
    marketSegment: 'LONG_STAY',
    priceNote: `Aylık kira ${money(Number(input.monthlyRent))} (kısmi ay orantılı)`.slice(0, 200),
  });
  const actor = currentActor();
  const result = await createReservation(hotelId, reservationInput, {
    canOverridePrice: true,
    approvalAllowed: false,
    assignReason: 'Kira sözleşmesi',
    onCreated: async (tx, stage, reservationId) => {
      await tx.$executeRaw`SELECT "id" FROM "Guest" WHERE "id" = ${guest.id} FOR UPDATE`;
      const clash = await tx.lease.findFirst({
        where: { hotelId, guestId: guest.id, reservationId: { not: reservationId }, reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] }, ...overlapsDays(input.startDate, endDate) } },
        select: { reservation: { select: { checkIn: true, checkOut: true, room: { select: { number: true } } } } },
      });
      if (clash) throw new ConflictError(`${fullName(guest)} bu tarihlerde zaten kiracı (${clash.reservation.room?.number ?? '—'}, ${isoOfDate(clash.reservation.checkIn)} – ${isoOfDate(clash.reservation.checkOut)}).`, 'TENANT_ALREADY_LEASED');
      // Kira ay ay: gecelerin tutarı (tam ay = aylık kira; kısmi ay orantılı, kuruş farkı son gecede).
      const dates = nights.map((night) => night.date);
      const amounts = nights.map((night) => night.amount);
      await tx.$executeRaw`
        UPDATE "ReservationNight" n SET "amount" = v."amount", "discount" = 0, "baseRate" = NULL, "multiplier" = NULL, "seasonName" = NULL, "updatedAt" = NOW()
        FROM (SELECT unnest(${dates}::date[]) AS "day", unnest(${amounts}::numeric[]) AS "amount") v
        WHERE n."reservationId" = ${reservationId} AND n."deletedAt" IS NULL AND n."date"::date = v."day"`;
      const ledgerAccountId = await ensureTenantAccount(tx, hotelId, guest, actor);
      const lease = await tx.lease.create({
        data: { hotelId, reservationId, guestId: guest.id, ledgerAccountId, monthlyRent: input.monthlyRent, monthlyDues: input.monthlyDues, depositAmount: input.depositAmount, requestId: input.requestId, notes: input.notes ?? null, createdBy: actor },
      });
      await recordAudit(tx, { hotelId, entity: 'Lease', entityId: lease.id, action: 'CREATE', after: { unit: room.number, tenant: fullName(guest), start: input.startDate, end: endDate, monthlyRent: input.monthlyRent, monthlyDues: input.monthlyDues, deposit: input.depositAmount, total } });
      await stageApartmentChange(stage, hotelId, 'LEASE', lease.id);
    },
  });
  if (!result.reservationId) throw new ConflictError('Sözleşme açılamadı', 'NOT_CREATED');
  const lease = await prisma.lease.findFirst({ where: { hotelId, reservationId: result.reservationId }, select: { id: true } });
  if (!lease) throw new ConflictError('Bu istek kimliğiyle apart dışı bir rezervasyon açılmış; formu yenileyip tekrar deneyin', 'REQUEST_ID_IN_USE');
  return getLease(hotelId, lease.id);
}

const LIST_SELECT = Object.freeze({
  id: true,
  monthlyRent: true,
  monthlyDues: true,
  depositAmount: true,
  createdAt: true,
  ledgerAccountId: true,
  guest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
  ledgerAccount: { select: { id: true, code: true, balance: true } },
  reservation: { select: { id: true, status: true, checkIn: true, checkOut: true, totalPrice: true, confirmationCode: true, room: { select: { id: true, number: true } } } },
});

/** @param {any} row */
const listItem = (row) => ({
  id: row.id,
  reservationId: row.reservation.id,
  confirmationCode: row.reservation.confirmationCode,
  state: leaseState(row.reservation.status),
  unitId: row.reservation.room?.id ?? null,
  unit: row.reservation.room?.number ?? null,
  tenantId: row.guest.id,
  tenant: fullName(row.guest),
  phone: row.guest.phone,
  email: row.guest.email,
  startDate: isoOfDate(row.reservation.checkIn),
  endDate: isoOfDate(row.reservation.checkOut),
  monthlyRent: money(row.monthlyRent),
  monthlyDues: money(row.monthlyDues),
  depositAmount: money(row.depositAmount),
  total: money(row.reservation.totalPrice),
  ledgerAccount: { id: row.ledgerAccount.id, code: row.ledgerAccount.code, balance: money(row.ledgerAccount.balance) },
  createdAt: row.createdAt.toISOString(),
});

const STATE_WHERE = Object.freeze({ UPCOMING: { in: ['PENDING', 'CONFIRMED'] }, ACTIVE: { in: ['CHECKED_IN'] }, ENDED: { in: ['CHECKED_OUT'] }, CANCELLED: { in: ['CANCELLED', 'NO_SHOW'] } });

/** @param {string} hotelId @param {{ state: string, search?: string, page: number, pageSize: number }} query */
export async function listLeases(hotelId, query) {
  await assertApartment(hotelId);
  const where = {
    hotelId,
    reservation: { deletedAt: null, ...(query.state !== 'ALL' ? { status: STATE_WHERE[query.state] } : {}) },
    ...(query.search ? { OR: [{ guest: { lastName: { contains: query.search, mode: 'insensitive' } } }, { guest: { firstName: { contains: query.search, mode: 'insensitive' } } }, { reservation: { room: { number: query.search } } }] } : {}),
  };
  const { skip, take } = toSkipTake(query);
  const [rows, total] = await Promise.all([
    prisma.lease.findMany({ where: /** @type {any} */ (where), select: LIST_SELECT, orderBy: [{ reservation: { checkIn: 'desc' } }, { id: 'asc' }], skip, take }),
    prisma.lease.count({ where: /** @type {any} */ (where) }),
  ]);
  return buildPage(rows.map(listItem), total, query);
}

/** @param {string} hotelId @param {string} leaseId */
export async function getLease(hotelId, leaseId) {
  await assertApartment(hotelId);
  const row = await prisma.lease.findFirst({ where: { id: leaseId, hotelId }, select: { ...LIST_SELECT, notes: true, createdBy: true, periods: { orderBy: { period: 'asc' } } } });
  if (!row) throw new NotFoundError('Kira sözleşmesi bulunamadı');
  const [folios, invoices, readings] = await Promise.all([
    prisma.folio.findMany({ where: { hotelId, reservationId: row.reservation.id, deletedAt: null, status: { not: 'TRANSFERRED' } }, orderBy: { window: 'asc' }, select: { id: true, window: true, status: true, chargesTotal: true, paymentsTotal: true, balance: true, closedAt: true } }),
    prisma.invoice.findMany({ where: { hotelId, folio: { reservationId: row.reservation.id }, status: { not: 'CANCELLED' } }, select: { id: true, folioId: true, number: true, status: true, total: true, issueDate: true } }),
    row.reservation.room ? prisma.apartmentMeterReading.findMany({ where: { hotelId, roomId: row.reservation.room.id, reservationId: row.reservation.id, undoneAt: null }, orderBy: { readOn: 'desc' }, take: 24 }) : [],
  ]);
  const invoiceOf = new Map(invoices.map((invoice) => [invoice.folioId, invoice]));
  const billed = new Map(row.periods.map((period) => [period.period, period]));
  const schedule = leasePeriods(isoOfDate(row.reservation.checkIn), isoOfDate(row.reservation.checkOut));
  return {
    ...listItem(row),
    notes: row.notes,
    createdBy: row.createdBy,
    periods: schedule.map((period) => {
      const done = billed.get(period.period);
      const invoice = done?.folioId ? invoiceOf.get(done.folioId) : null;
      return {
        period: period.period,
        from: period.from,
        to: period.to,
        days: period.days,
        status: done ? done.status : 'OPEN',
        duesAmount: done ? money(done.duesAmount) : null,
        transferred: done ? money(done.transferred) : null,
        total: done ? money(done.total) : null,
        message: done?.message ?? null,
        folioId: done?.folioId ?? null,
        invoice: invoice ? { id: invoice.id, number: invoice.number, status: invoice.status, total: money(invoice.total) } : null,
      };
    }),
    folios: folios.map((folio) => ({ id: folio.id, window: folio.window, status: folio.status, chargesTotal: money(folio.chargesTotal), paymentsTotal: money(folio.paymentsTotal), balance: money(folio.balance), closedAt: folio.closedAt?.toISOString() ?? null })),
    readings: readings.map((reading) => ({ id: reading.id, kind: reading.kind, value: money(reading.value), consumption: money(reading.consumption), unitPrice: reading.unitPrice.toFixed(4), amount: money(reading.amount), readOn: isoOfDate(reading.readOn) })),
  };
}

export { dayDate };
