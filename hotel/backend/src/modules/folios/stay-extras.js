import { currentActor, toDecimal, toIsoDay, toMoneyString } from '@hotelos/core';
import { MAX_STAY_SERVICES, PERMISSIONS, chargeBlockedMessage, stayServiceDates, stayServiceError } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { guestFullName } from '../reservations/guests.js';
import { LIVE_STAY_STATUSES } from './owner.js';
import { servicePlan, serviceSourceKey } from './service-plan.js';

/**
 * Konaklamanın folyoya dokunan ekleri (paket B): planlı hizmetler ve harcamaya kapatma.
 *
 * Planlı hizmet yalnızca **bugünden sonrasına** yazılır: geçmiş güne harcama işlemek kapanmış günün gelirini
 * değiştirirdi. Unutulan gün folyoya elle işlenir.
 */

const dotted = (day) => day.split('-').reverse().join('.');
const dateOf = (day) => new Date(`${day}T00:00:00.000Z`);

const STAY_SELECT = Object.freeze({
  id: true,
  status: true,
  checkIn: true,
  checkOut: true,
  chargesBlockedAt: true,
  chargesBlockedBy: true,
  chargesBlockedReason: true,
  room: { select: { number: true } },
  guest: { select: { firstName: true, lastName: true } },
});

/** Harcamaya kapatmanın ekranda görünen özeti; kapalı değilse `null`. @param {any} stay */
export const chargeBlockOf = (stay) =>
  stay.chargesBlockedAt ? { at: stay.chargesBlockedAt.toISOString(), by: stay.chargesBlockedBy, reason: stay.chargesBlockedReason } : null;

/** @param {any} client @param {string} hotelId @param {string} reservationId */
async function readStay(client, hotelId, reservationId) {
  const stay = await client.reservation.findFirst({ where: { id: reservationId, hotelId }, select: STAY_SELECT });
  if (!stay) throw new NotFoundError('Konaklama bulunamadı');
  return stay;
}

/** Kilitli konaklama; bitmişse değişiklik yok. @param {any} tx @param {string} hotelId @param {string} reservationId */
async function lockedLiveStay(tx, hotelId, reservationId) {
  await lockReservations(tx, hotelId, [reservationId]);
  const stay = await readStay(tx, hotelId, reservationId);
  if (!LIVE_STAY_STATUSES.includes(stay.status)) throw new ConflictError('Konaklama bitmiş; değişiklik yapılamaz.', 'INVALID_STATUS');
  return stay;
}

/** @param {{ checkIn: Date, checkOut: Date }} stay */
const stayRange = (stay) => ({ checkIn: toIsoDay(stay.checkIn), checkOut: toIsoDay(stay.checkOut) });

/* ══════════════════ Planlı hizmetler ══════════════════ */

/**
 * Konaklamanın planlı hizmetleri, gün gün durumuyla: işlendi, sırada (günü geçti, gece çalışması işleyecek), planlı.
 * @param {string} hotelId @param {string} reservationId
 */
export async function listStayServices(hotelId, reservationId) {
  const [stay, businessDate, rows] = await Promise.all([
    readStay(prisma, hotelId, reservationId),
    getBusinessDate(hotelId),
    prisma.stayService.findMany({ where: { hotelId, reservationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  const today = toIsoDay(businessDate);
  const range = stayRange(stay);
  const days = new Map(rows.map((row) => [row.id, stayServiceDates(servicePlan(row), range)]));
  const keys = rows.flatMap((row) => days.get(row.id).map((day) => serviceSourceKey(row.id, day)));
  const postedRows = keys.length ? await prisma.folioItem.findMany({ where: { hotelId, sourceKey: { in: keys } }, select: { sourceKey: true } }) : [];
  const posted = new Set(postedRows.map((item) => item.sourceKey));
  return {
    editable: LIVE_STAY_STATUSES.includes(stay.status),
    businessDate: today,
    ...range,
    services: rows.map((row) => {
      const all = days.get(row.id).map((day) => ({ day, status: posted.has(serviceSourceKey(row.id, day)) ? 'POSTED' : day < today ? 'DUE' : 'PLANNED' }));
      // Durdurulan hizmetin yalnızca işlenmiş günleri anlamlı.
      const shown = row.cancelledAt ? all.filter((entry) => entry.status === 'POSTED') : all;
      return {
        id: row.id,
        type: row.type,
        description: row.description,
        amount: toMoneyString(String(row.amount)),
        quantity: row.quantity,
        weekdays: row.weekdays,
        fromDate: toIsoDay(row.fromDate),
        toDate: toIsoDay(row.toDate),
        createdBy: row.createdBy,
        updatedAt: row.updatedAt.toISOString(),
        cancelledAt: row.cancelledAt?.toISOString() ?? null,
        cancelledBy: row.cancelledBy,
        days: shown,
        total: toMoneyString(toDecimal(String(row.amount)).times(row.quantity).times(shown.length)),
      };
    }),
  };
}

/**
 * Yeni düşen günlerden geçmişte kalan varsa durdurur (zaten planlı olan günler sayılmaz).
 * @param {{ today: string, days: string[], before?: string[] }} input
 */
export function assertNoPastDays({ today, days, before = [] }) {
  const past = days.filter((day) => day < today && !before.includes(day));
  if (past.length === 0) return;
  throw new ValidationError(
    `Geçmiş güne hizmet planlanmaz (${past.map(dotted).join(', ')}). Başlangıcı bugün ya da sonrası yapın; geçen günü folyoya elle işleyin.`,
    { field: 'fromDate' },
  );
}

/** @param {any} input */
const serviceData = (input) => ({
  type: input.type,
  description: input.description,
  amount: input.amount,
  quantity: input.quantity,
  weekdays: input.weekdays,
  fromDate: dateOf(input.fromDate),
  toDate: dateOf(input.toDate),
});

/** @param {any} input */
const serviceAudit = ({ type, description, amount, quantity, weekdays, fromDate, toDate }) => ({ type, description, amount, quantity, weekdays, fromDate, toDate });

/**
 * @param {string} hotelId @param {string} reservationId
 * @param {any} input `createStayServiceSchema`; istek kimliği hizmetin kimliğidir, ikinci gönderim yeni satır açmaz
 */
export async function createStayService(hotelId, reservationId, input) {
  const today = toIsoDay(await getBusinessDate(hotelId));
  try {
    await writeWithEvents(async (tx, stage) => {
      const stay = await lockedLiveStay(tx, hotelId, reservationId);
      if (await tx.stayService.findFirst({ where: { id: input.requestId, hotelId, reservationId }, select: { id: true } })) return;
      const range = stayRange(stay);
      const problem = stayServiceError(input, range);
      if (problem) throw new ValidationError(problem, { field: 'fromDate' });
      assertNoPastDays({ today, days: stayServiceDates(input, range) });
      if ((await tx.stayService.count({ where: { hotelId, reservationId, cancelledAt: null } })) >= MAX_STAY_SERVICES) {
        throw new ConflictError(`Bir konaklamada en fazla ${MAX_STAY_SERVICES} planlı hizmet olabilir.`, 'SERVICE_LIMIT');
      }
      await tx.stayService.create({ data: { id: input.requestId, hotelId, reservationId, ...serviceData(input), createdBy: currentActor() }, select: { id: true } });
      await recordAudit(tx, { hotelId, entity: 'StayService', entityId: input.requestId, action: 'CREATE', after: { reservationId, ...serviceAudit(input) } });
      await stage('folio.stay.changed', { hotelId, reservationId, change: 'SERVICES' });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return listStayServices(hotelId, reservationId);
}

/** @param {any} tx @param {string} hotelId @param {string} reservationId @param {string} serviceId */
async function readService(tx, hotelId, reservationId, serviceId) {
  const row = await tx.stayService.findFirst({ where: { id: serviceId, hotelId, reservationId } });
  if (!row) throw new NotFoundError('Planlı hizmet bulunamadı');
  if (row.cancelledAt) throw new ConflictError('Bu hizmet durdurulmuş; yenisini ekleyin.', 'SERVICE_CANCELLED');
  return row;
}

/** @param {string} hotelId @param {string} reservationId @param {string} serviceId @param {any} input `updateStayServiceSchema` */
export async function updateStayService(hotelId, reservationId, serviceId, input) {
  const today = toIsoDay(await getBusinessDate(hotelId));
  try {
    await writeWithEvents(async (tx, stage) => {
      const stay = await lockedLiveStay(tx, hotelId, reservationId);
      const row = await readService(tx, hotelId, reservationId, serviceId);
      const range = stayRange(stay);
      const problem = stayServiceError(input, range);
      if (problem) throw new ValidationError(problem, { field: 'fromDate' });
      assertNoPastDays({ today, days: stayServiceDates(input, range), before: stayServiceDates(servicePlan(row), range) });
      await updateWithVersionCheck(tx, 'stayService', { id: serviceId, hotelId, reservationId }, input.expectedUpdatedAt, serviceData(input), 'Planlı hizmet bulunamadı');
      await recordAudit(tx, {
        hotelId,
        entity: 'StayService',
        entityId: serviceId,
        action: 'UPDATE',
        before: serviceAudit({ ...row, amount: toMoneyString(String(row.amount)), ...servicePlan(row) }),
        after: serviceAudit(input),
      });
      await stage('folio.stay.changed', { hotelId, reservationId, change: 'SERVICES' });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return listStayServices(hotelId, reservationId);
}

/** Hizmeti durdurur; işlenmiş günleri folyoda kalır. @param {string} hotelId @param {string} reservationId @param {string} serviceId */
export async function cancelStayService(hotelId, reservationId, serviceId) {
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    await lockedLiveStay(tx, hotelId, reservationId);
    const row = await readService(tx, hotelId, reservationId, serviceId);
    await tx.stayService.update({ where: { id: serviceId }, data: { cancelledAt: new Date(), cancelledBy: actor } });
    await recordAudit(tx, {
      hotelId,
      entity: 'StayService',
      entityId: serviceId,
      action: 'UPDATE',
      before: { cancelled: false },
      after: { cancelled: true, description: row.description },
    });
    await stage('folio.stay.changed', { hotelId, reservationId, change: 'SERVICES' });
  });
  return listStayServices(hotelId, reservationId);
}

/* ══════════════════ Harcamaya kapatma ══════════════════ */

/**
 * Konaklamayı harcamaya kapatır ya da açar. Kapalıyken restoran, oda servisi ve spa odaya yazamaz; resepsiyon
 * folyoya elle yazabilir, oda ücreti işlemeye devam eder.
 *
 * @param {string} hotelId @param {string} reservationId @param {{ blocked: boolean, reason?: string | null }} input
 */
export async function setChargeBlock(hotelId, reservationId, { blocked, reason }) {
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const stay = await lockedLiveStay(tx, hotelId, reservationId);
    if (!blocked && !stay.chargesBlockedAt) return;
    const data = blocked
      ? { chargesBlockedAt: stay.chargesBlockedAt ?? new Date(), chargesBlockedBy: actor, chargesBlockedReason: reason }
      : { chargesBlockedAt: null, chargesBlockedBy: null, chargesBlockedReason: null };
    await tx.reservation.update({ where: { id: reservationId }, data, select: { id: true } });
    await recordAudit(tx, {
      hotelId,
      entity: 'Reservation',
      entityId: reservationId,
      action: 'UPDATE',
      before: { chargesBlocked: Boolean(stay.chargesBlockedAt), reason: stay.chargesBlockedReason },
      after: { chargesBlocked: blocked, reason: data.chargesBlockedReason },
    });
    await stage('folio.stay.changed', { hotelId, reservationId, change: blocked ? 'CHARGES_BLOCKED' : 'CHARGES_ALLOWED' });
  });
  return { chargesBlocked: chargeBlockOf(await readStay(prisma, hotelId, reservationId)) };
}

/** Odaya yazmadan önce konaklamadan okunacak alanlar (`assertChargesAllowed`). */
export const CHARGE_BLOCK_SELECT = Object.freeze({ chargesBlockedAt: true, chargesBlockedReason: true });

/**
 * Harcamaya kapalı odaya yeni harcama yazılmaz (restoran, oda servisi, spa).
 * @param {{ chargesBlockedAt: Date | null, chargesBlockedReason: string | null, room?: { number: string } | null }} stay @param {string} field
 */
export function assertChargesAllowed(stay, field) {
  if (!stay.chargesBlockedAt) return;
  throw new ConflictError(chargeBlockedMessage(stay.room?.number ?? '—', stay.chargesBlockedReason), 'CHARGES_BLOCKED', { field });
}

/**
 * Kapalı odaya yine de yazılan harcama (minibar, çamaşır, telefon: tüketim çoktan olmuş): resepsiyonun ziline düşer.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} stage
 * @param {{ hotelId: string, reservationId: string, what: string, amount: string }} input
 */
export async function alertBlockedCharge(tx, stage, { hotelId, reservationId, what, amount }) {
  const stay = await readStay(tx, hotelId, reservationId);
  if (!stay.chargesBlockedAt) return;
  await raiseStaffAlert(tx, stage, {
    hotelId,
    kind: 'FOLIO_ATTENTION',
    severity: 'WARNING',
    permission: PERMISSIONS.FOLIO_POST,
    title: `Harcamaya kapalı oda ${stay.room?.number ?? '—'}: ${what} yazıldı (${amount})`,
    body: `${guestFullName(stay.guest)}. Kapatma sebebi: ${stay.chargesBlockedReason}. Misafirden ayrıca tahsil edin.`,
    link: `/folyolar/${reservationId}`,
    entityType: 'Reservation',
    entityId: reservationId,
    dedupeKey: `blocked-charge:${reservationId}`,
  });
}
