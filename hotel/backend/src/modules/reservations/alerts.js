import { currentActor } from '@hotelos/core';
import { MAX_RESERVATION_ALERTS, alertsForScreen } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { GUEST_STANDING_SELECT, guestStandingReader } from '../guests/standing.js';
import { guestFullName } from './guests.js';

/**
 * Rezervasyon uyarıları ve "dikkat" özeti (paket A).
 *
 * Uyarı rezervasyon kartına yazılır ve seçilen anlarda ekrana çıkar: rezervasyon açılınca, girişte, konaklarken,
 * çıkışta. İşi biten uyarı kapatılır; silinmez (kim, ne zaman kapattı kalır). Her değişiklik rezervasyonun geçmişine
 * düşer ve listeleri tazeler (`reservation.updated`, `changedFields: ['alerts']`).
 */

const ALERT_SELECT = Object.freeze({ id: true, message: true, stages: true, createdBy: true, createdAt: true, updatedAt: true });

/** @param {any} row */
const toAlertDto = (row) => ({
  id: row.id,
  message: row.message,
  stages: row.stages,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** Açık uyarılar. @param {any} db @param {string} hotelId @param {string} reservationId */
async function openAlerts(db, hotelId, reservationId) {
  const rows = await db.reservationAlert.findMany({
    where: { hotelId, reservationId, closedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: MAX_RESERVATION_ALERTS,
    select: ALERT_SELECT,
  });
  return rows.map(toAlertDto);
}

/**
 * Konaklama açılırken, girişte ve çıkışta personele gösterilecekler: açık uyarılar ve misafirin işaretleri. Sorunlu
 * misafirin sebebi yalnız misafir kartını görebilen kullanıcıya döner; başkası işareti görür, sebebi görmez.
 *
 * @param {string} hotelId @param {string} reservationId @param {{ canSeeReason: boolean }} viewer
 */
export async function getReservationAttention(hotelId, reservationId, { canSeeReason }) {
  const [row, alerts, standingOf] = await Promise.all([
    prisma.reservation.findFirst({
      where: { id: reservationId, hotelId },
      select: {
        id: true,
        status: true,
        vipLevel: true,
        guest: { select: { id: true, firstName: true, lastName: true, problemReason: true, ...GUEST_STANDING_SELECT } },
      },
    }),
    openAlerts(prisma, hotelId, reservationId),
    guestStandingReader(hotelId),
  ]);
  if (!row) throw new NotFoundError('Rezervasyon bulunamadı');
  const standing = standingOf(row.guest, row.vipLevel);
  return {
    reservationId: row.id,
    status: row.status,
    alerts,
    guest: {
      id: row.guest.id,
      name: guestFullName(row.guest),
      standing,
      problem: standing.isProblem
        ? { at: row.guest.problemAt.toISOString(), reason: canSeeReason ? row.guest.problemReason : null, reasonHidden: !canSeeReason }
        : null,
    },
  };
}

/**
 * Toplu giriş / çıkışta ekrana pencere çıkmaz: okunması gereken uyarısı olan (girişte ayrıca sorunlu işaretli) konaklama
 * toplu işlemde atlanır, personel tek tek alır ve uyarıyı görür.
 * @param {string} hotelId @param {string} reservationId @param {'CHECK_IN' | 'CHECK_OUT'} screen
 */
export async function assertNothingToRead(hotelId, reservationId, screen) {
  const attention = await getReservationAttention(hotelId, reservationId, { canSeeReason: false });
  const [first] = alertsForScreen(attention.alerts, screen, attention.status);
  const how = screen === 'CHECK_IN' ? 'Girişini' : 'Çıkışını';
  if (first) throw new ConflictError(`Okunması gereken uyarı var: "${first.message}". ${how} tek tek yapın.`, 'ALERT_TO_READ');
  if (screen === 'CHECK_IN' && attention.guest.problem) throw new ConflictError(`Sorunlu olarak işaretli misafir. ${how} tek tek yapın.`, 'ALERT_TO_READ');
}

/**
 * Uyarıyı rezervasyon kilidi altında yazar; geçmişe ve listelere yansıtır.
 * @template T
 * @param {string} hotelId @param {string} reservationId
 * @param {(tx: import('@prisma/client').Prisma.TransactionClient) => Promise<{ result: T, before: object | null, after: object | null }>} change
 * @returns {Promise<T>}
 */
async function changeAlerts(hotelId, reservationId, change) {
  return writeWithEvents(async (tx, stage) => {
    if (!(await lockReservations(tx, hotelId, [reservationId])).has(reservationId)) throw new NotFoundError('Rezervasyon bulunamadı');
    const stay = await tx.reservation.findFirst({
      where: { id: reservationId, hotelId },
      select: { id: true, roomTypeId: true, checkIn: true, checkOut: true },
    });
    const { result, before, after } = await change(tx);
    await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: reservationId, action: 'UPDATE', before: { alert: before }, after: { alert: after } });
    await stage('reservation.updated', { hotelId, reservationId, roomTypeId: stay.roomTypeId, checkIn: stay.checkIn, checkOut: stay.checkOut, changedFields: ['alerts'] });
    return result;
  });
}

/** @param {any} row */
const auditOf = (row) => ({ message: row.message, stages: row.stages });

/** @param {any} tx @param {string} hotelId @param {string} reservationId @param {string} alertId */
async function requireOpenAlert(tx, hotelId, reservationId, alertId) {
  const row = await tx.reservationAlert.findFirst({ where: { id: alertId, hotelId, reservationId }, select: { ...ALERT_SELECT, closedAt: true } });
  if (!row) throw new NotFoundError('Uyarı bulunamadı');
  if (row.closedAt) throw new ConflictError('Bu uyarı kapatılmış', 'ALERT_CLOSED');
  return row;
}

/** @param {string} hotelId @param {string} reservationId @param {{ message: string, stages: string[] }} input */
export async function createReservationAlert(hotelId, reservationId, input) {
  return changeAlerts(hotelId, reservationId, async (tx) => {
    const open = await tx.reservationAlert.count({ where: { hotelId, reservationId, closedAt: null } });
    if (open >= MAX_RESERVATION_ALERTS) {
      throw new ConflictError(`Bir rezervasyonda en fazla ${MAX_RESERVATION_ALERTS} açık uyarı olabilir; işi biteni kapatın`, 'ALERT_LIMIT');
    }
    const row = await tx.reservationAlert.create({
      data: { hotelId, reservationId, message: input.message, stages: input.stages, createdBy: currentActor() },
      select: ALERT_SELECT,
    });
    return { result: toAlertDto(row), before: null, after: auditOf(row) };
  });
}

/** @param {string} hotelId @param {string} reservationId @param {string} alertId @param {{ message: string, stages: string[] }} input */
export async function updateReservationAlert(hotelId, reservationId, alertId, input) {
  return changeAlerts(hotelId, reservationId, async (tx) => {
    const current = await requireOpenAlert(tx, hotelId, reservationId, alertId);
    const row = await tx.reservationAlert.update({ where: { id: alertId }, data: { message: input.message, stages: input.stages }, select: ALERT_SELECT });
    return { result: toAlertDto(row), before: auditOf(current), after: auditOf(row) };
  });
}

/** @param {string} hotelId @param {string} reservationId @param {string} alertId */
export async function closeReservationAlert(hotelId, reservationId, alertId) {
  return changeAlerts(hotelId, reservationId, async (tx) => {
    const current = await requireOpenAlert(tx, hotelId, reservationId, alertId);
    await tx.reservationAlert.update({ where: { id: alertId }, data: { closedAt: new Date(), closedBy: currentActor() } });
    return { result: { id: alertId }, before: auditOf(current), after: null };
  });
}
