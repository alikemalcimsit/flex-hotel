import { currentActor } from '@hotelos/core';
import {
  CLINIC_ACTIVE_STATUSES,
  CLINIC_APPOINTMENT_STATUS_LABELS,
  CLINIC_UPCOMING_STATUSES,
  appointmentConflicts,
  canTransitionAppointment,
  doctorWindows,
  freeSlots,
  windowsCover,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { sendClinicNotification } from './notify.js';
import { completeSessionInTx, refreshPlanCompletion } from './plans.js';
import {
  assertClinic,
  clinicContext,
  dayBounds,
  dayDate,
  ensureAccount,
  fullName,
  iso,
  loadClinicSettings,
  lockClinicRows,
  money,
  postClinicCharge,
  prisma,
  sameVersion,
  stageClinicChange,
  wallParts,
  wallToUtc,
} from './shared.js';

/**
 * Hekim takvimi ve randevu (modül 68; 57'nin uyarlaması).
 *
 * - Randevu = hasta + hekim + (isteğe bağlı) muayene odası + (isteğe bağlı) cihaz + (isteğe bağlı) hizmet ya da plan seansı.
 * - **Çakışma:** aynı hekim / oda / cihaz aynı ana iki açık randevuya verilemez — önce okunur (anlaşılır mesaj), son
 *   savunma veritabanının EXCLUDE kısıtları (yarışta da çift kayıt olmaz). İptal ve gelmedi yer tutmaz.
 * - **Çalışma saati:** hekimin o günkü dilimleri (haftalık + istisna) randevuyu bütünüyle kapsamalı; kapsamıyorsa yalnız
 *   "çalışma saati dışında" onayıyla (`allowOutsideHours`).
 * - **Durumlar:** planlandı → teyit → geldi → muayenede → tamamlandı; planlandı / teyitli → gelmedi; açık → iptal.
 *   Tamamlanınca: seanslı randevuda seans "yapıldı" + seans bedeli planın hesabına; plansız randevuda hizmet bedeli hastanın
 *   genel hesabına. Gelmedide ayardaki bedel (varsa, silinebilir) genel hesaba.
 */

const APPOINTMENT_SELECT = Object.freeze({
  id: true,
  patientId: true,
  doctorId: true,
  roomId: true,
  deviceId: true,
  serviceId: true,
  sessionId: true,
  startsAt: true,
  endsAt: true,
  status: true,
  price: true,
  note: true,
  cancelReason: true,
  folioItemId: true,
  arrivedAt: true,
  startedAt: true,
  doneAt: true,
  noShowAt: true,
  cancelledAt: true,
  statusBy: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  patient: { select: { fileNo: true, guest: { select: { firstName: true, lastName: true, phone: true } } } },
  doctor: { select: { name: true, title: true, color: true } },
  room: { select: { number: true } },
  device: { select: { name: true } },
  service: { select: { name: true, taxCategory: true } },
  session: { select: { number: true, planId: true, item: { select: { description: true, sessions: true } }, plan: { select: { code: true } } } },
});

/** @param {any} row @param {string} timezone */
export function appointmentView(row, timezone) {
  const start = wallParts(row.startsAt, timezone);
  const end = wallParts(row.endsAt, timezone);
  return {
    id: row.id,
    patientId: row.patientId,
    patientName: fullName(row.patient.guest),
    fileNo: row.patient.fileNo,
    phone: row.patient.guest.phone,
    doctorId: row.doctorId,
    doctorName: [row.doctor.title, row.doctor.name].filter(Boolean).join(' '),
    doctorColor: row.doctor.color,
    roomId: row.roomId,
    roomNumber: row.room?.number ?? null,
    deviceId: row.deviceId,
    deviceName: row.device?.name ?? null,
    serviceId: row.serviceId,
    serviceName: row.service?.name ?? (row.session ? row.session.item.description : null),
    sessionId: row.sessionId,
    planId: row.session?.planId ?? null,
    sessionLabel: row.session ? `${row.session.plan.code} · ${row.session.item.description} ${row.session.number}/${row.session.item.sessions}` : null,
    day: start.day,
    start: start.time,
    end: end.day === start.day ? end.time : '24:00',
    startsAt: iso(row.startsAt),
    endsAt: iso(row.endsAt),
    durationMinutes: Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000),
    status: row.status,
    statusLabel: CLINIC_APPOINTMENT_STATUS_LABELS[row.status],
    price: money(row.price),
    note: row.note,
    cancelReason: row.cancelReason,
    charged: Boolean(row.folioItemId),
    arrivedAt: iso(row.arrivedAt),
    startedAt: iso(row.startedAt),
    doneAt: iso(row.doneAt),
    statusBy: row.statusBy,
    createdBy: row.createdBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/**
 * Hekimlerin o günkü çalışma aralıkları (dakika).
 * @param {any} client @param {string} hotelId @param {string} day @param {string[]} [doctorIds]
 * @returns {Promise<Map<string, Array<{ start: number, end: number }>>>}
 */
async function doctorDayWindows(client, hotelId, day, doctorIds) {
  const [hours, exceptions] = await Promise.all([
    client.clinicWorkingHour.findMany({ where: { hotelId, ...(doctorIds ? { doctorId: { in: doctorIds } } : {}) }, select: { doctorId: true, weekday: true, startMinute: true, endMinute: true } }),
    client.clinicScheduleException.findMany({ where: { hotelId, day: dayDate(day), ...(doctorIds ? { doctorId: { in: doctorIds } } : {}) }, select: { doctorId: true, kind: true, startMinute: true, endMinute: true } }),
  ]);
  const ids = doctorIds ?? [...new Set([...hours, ...exceptions].map((row) => row.doctorId))];
  return new Map(
    ids.map((id) => [
      id,
      doctorWindows({ day, hours: hours.filter((row) => row.doctorId === id), exceptions: exceptions.filter((row) => row.doctorId === id).map((row) => ({ ...row, day })) }),
    ]),
  );
}

/**
 * Günün takvimi: hekim sütunları (çalışma aralıkları) × randevular.
 * @param {string} hotelId @param {{ day: string, doctorId?: string }} query
 */
export async function getCalendar(hotelId, { day, doctorId }) {
  await assertClinic(hotelId);
  const [{ timezone }, settings] = await Promise.all([clinicContext(hotelId), loadClinicSettings(prisma, hotelId)]);
  const { start, end } = dayBounds(day, timezone);
  const doctors = await prisma.clinicDoctor.findMany({ where: { hotelId, active: true, ...(doctorId ? { id: doctorId } : {}) }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, title: true, color: true, specialty: { select: { name: true } } } });
  const [windows, rows] = await Promise.all([
    doctorDayWindows(prisma, hotelId, day, doctors.map((doctor) => doctor.id)),
    prisma.clinicAppointment.findMany({ where: { hotelId, startsAt: { lt: end }, endsAt: { gt: start }, ...(doctorId ? { doctorId } : {}) }, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], select: APPOINTMENT_SELECT }),
  ]);
  const toTime = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  return {
    day,
    slotMinutes: settings.slotMinutes,
    dayStart: settings.dayStart,
    dayEnd: settings.dayEnd,
    doctors: doctors.map((doctor) => ({
      id: doctor.id,
      name: [doctor.title, doctor.name].filter(Boolean).join(' '),
      color: doctor.color,
      specialty: doctor.specialty?.name ?? null,
      windows: (windows.get(doctor.id) ?? []).map((range) => ({ start: toTime(range.start), end: toTime(range.end) })),
    })),
    appointments: rows.map((row) => appointmentView(row, timezone)),
  };
}

/** Günün meşgul aralıkları (dakika) bir kaynak için. @param {any[]} rows @param {(row: any) => boolean} match @param {string} day @param {string} timezone */
function busyMinutes(rows, match, day, timezone) {
  return rows.filter(match).map((row) => {
    const start = wallParts(row.startsAt, timezone);
    const end = wallParts(row.endsAt, timezone);
    return { start: start.day < day ? 0 : start.minute, end: end.day > day ? 1440 : end.minute };
  });
}

/**
 * Boş başlangıç saatleri: hekimin çalışma aralığı içinde, hekim (ve verildiyse oda / cihaz) boş.
 * @param {string} hotelId @param {{ doctorId: string, day: string, durationMinutes: number, roomId?: string, deviceId?: string }} query
 */
export async function availability(hotelId, { doctorId, day, durationMinutes, roomId, deviceId }) {
  await assertClinic(hotelId);
  const [{ timezone, wallNow }, settings] = await Promise.all([clinicContext(hotelId), loadClinicSettings(prisma, hotelId)]);
  const { start, end } = dayBounds(day, timezone);
  const [windows, rows] = await Promise.all([
    doctorDayWindows(prisma, hotelId, day, [doctorId]),
    prisma.clinicAppointment.findMany({
      where: { hotelId, status: { in: [...CLINIC_ACTIVE_STATUSES] }, startsAt: { lt: end }, endsAt: { gt: start }, OR: [{ doctorId }, ...(roomId ? [{ roomId }] : []), ...(deviceId ? [{ deviceId }] : [])] },
      select: { doctorId: true, roomId: true, deviceId: true, startsAt: true, endsAt: true },
    }),
  ]);
  const busy = busyMinutes(rows, () => true, day, timezone);
  const notBefore = wallNow.slice(0, 10) === day ? Number(wallNow.slice(11, 13)) * 60 + Number(wallNow.slice(14, 16)) : wallNow.slice(0, 10) > day ? 1440 : 0;
  const slots = freeSlots({ windows: windows.get(doctorId) ?? [], busy, durationMinutes, stepMinutes: settings.slotMinutes, notBefore });
  return { day, doctorId, durationMinutes, slots: slots.map((minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`) };
}

/**
 * Kaynaklar ve süre: hizmet / seanstan, yoksa girilen süreden. Oda hesap oda tipinden olamaz.
 * @param {any} tx @param {string} hotelId @param {any} input
 */
async function resolveBooking(tx, hotelId, input) {
  const [patient, doctor, service, session, room, device, settings] = await Promise.all([
    tx.clinicPatient.findFirst({ where: { id: input.patientId, hotelId }, select: { id: true } }),
    tx.clinicDoctor.findFirst({ where: { id: input.doctorId, hotelId }, select: { id: true, active: true, defaultRoomId: true } }),
    input.serviceId ? tx.clinicService.findFirst({ where: { id: input.serviceId, hotelId }, select: { id: true, active: true, durationMinutes: true, price: true, deviceId: true } }) : null,
    input.sessionId
      ? tx.clinicSession.findFirst({ where: { id: input.sessionId, hotelId }, select: { id: true, status: true, plan: { select: { id: true, patientId: true, status: true } }, item: { select: { service: { select: { id: true, durationMinutes: true, deviceId: true } } } } } })
      : null,
    input.roomId ? tx.room.findFirst({ where: { id: input.roomId, hotelId }, select: { id: true, roomTypeId: true } }) : null,
    input.deviceId ? tx.clinicDevice.findFirst({ where: { id: input.deviceId, hotelId }, select: { id: true, active: true } }) : null,
    loadClinicSettings(tx, hotelId),
  ]);
  if (!patient) throw new NotFoundError('Hasta bulunamadı');
  if (!doctor) throw new ValidationError('Hekim bulunamadı', { field: 'doctorId' });
  if (!doctor.active) throw new ValidationError('Hekim pasif; randevu verilemez', { field: 'doctorId' });
  if (input.serviceId && (!service || !service.active)) throw new ValidationError('Hizmet bulunamadı ya da pasif', { field: 'serviceId' });
  if (input.sessionId) {
    if (!session || session.plan.patientId !== input.patientId) throw new ValidationError('Seans bu hastanın planında değil', { field: 'sessionId' });
    if (session.plan.status !== 'ACCEPTED') throw new ConflictError('Plan kabul edilmeden seans randevusu verilemez', 'PLAN_NOT_ACCEPTED');
    if (session.status !== 'PLANNED') throw new ConflictError('Bu seans yapılmış ya da iptal edilmiş', 'SESSION_CLOSED');
    const other = await tx.clinicAppointment.findFirst({ where: { hotelId, sessionId: input.sessionId, status: { in: ['PLANNED', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS'] }, ...(input.ignoreId ? { id: { not: input.ignoreId } } : {}) }, select: { id: true } });
    if (other) throw new ConflictError('Bu seansın açık bir randevusu zaten var; onu taşıyın.', 'SESSION_BOOKED');
  }
  if (input.roomId && (!room || room.roomTypeId === settings.accountRoomTypeId)) throw new ValidationError('Muayene odası bulunamadı', { field: 'roomId' });
  if (input.deviceId && (!device || !device.active)) throw new ValidationError('Cihaz bulunamadı ya da pasif', { field: 'deviceId' });
  const sessionService = session?.item.service ?? null;
  const durationMinutes = input.durationMinutes ?? service?.durationMinutes ?? sessionService?.durationMinutes;
  if (!durationMinutes) throw new ValidationError('Süreyi girin', { field: 'durationMinutes' });
  return {
    durationMinutes,
    price: input.sessionId ? null : service ? money(service.price) : null,
    roomId: input.roomId === undefined ? (doctor.defaultRoomId ?? null) : (input.roomId ?? null),
    deviceId: input.deviceId === undefined ? (service?.deviceId ?? sessionService?.deviceId ?? null) : (input.deviceId ?? null),
    serviceId: input.serviceId ?? sessionService?.id ?? null,
  };
}

const RESOURCE_TEXT = Object.freeze({ DOCTOR: 'Hekim bu saatte başka bir randevuda', ROOM: 'Muayene odası bu saatte dolu', DEVICE: 'Cihaz bu saatte başka randevuda' });

/**
 * Bugünün geçmiş saatine randevu yazılır (gelen hasta sonradan girilir); önceki güne yazılmaz — gelmedi işi onu hemen
 * "gelmedi" yapıp bedel yazardı (spa ile aynı kural).
 * @param {string} start duvar saati "YYYY-AA-GGTSS:DD" @param {string} today otelin bugünü
 */
function assertNotPastDay(start, today) {
  if (start.slice(0, 10) < today) throw new ValidationError('Geçmiş güne randevu açılmaz.', { field: 'start' });
}

/**
 * Çalışma saati ve çakışma denetimi (anlaşılır mesajla; son savunma EXCLUDE).
 * @param {any} tx @param {string} hotelId @param {{ doctorId: string, roomId: string | null, deviceId: string | null, startsAt: Date, endsAt: Date, allowOutsideHours: boolean, ignoreId?: string | null, timezone: string }} slot
 */
async function assertSlot(tx, hotelId, { doctorId, roomId, deviceId, startsAt, endsAt, allowOutsideHours, ignoreId = null, timezone }) {
  const start = wallParts(startsAt, timezone);
  const end = wallParts(endsAt, timezone);
  if (!allowOutsideHours) {
    const windows = (await doctorDayWindows(tx, hotelId, start.day, [doctorId])).get(doctorId) ?? [];
    const endMinute = end.day > start.day ? 1440 + end.minute : end.minute;
    if (!windowsCover(windows, start.minute, endMinute)) {
      throw new ConflictError('Randevu hekimin çalışma saati dışında (izin, öğle arası ya da çalışmadığı gün). Gerekirse "çalışma saati dışında" işaretleyin.', 'OUTSIDE_HOURS');
    }
  }
  const rows = await tx.clinicAppointment.findMany({
    where: { hotelId, status: { in: [...CLINIC_ACTIVE_STATUSES] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, OR: [{ doctorId }, ...(roomId ? [{ roomId }] : []), ...(deviceId ? [{ deviceId }] : [])] },
    select: { id: true, doctorId: true, roomId: true, deviceId: true, startsAt: true, endsAt: true, status: true },
  });
  const conflicts = appointmentConflicts({
    candidate: { doctorId, roomId, deviceId, start: startsAt.getTime(), end: endsAt.getTime() },
    existing: rows.map((row) => ({ ...row, start: row.startsAt.getTime(), end: row.endsAt.getTime() })),
    ignoreId,
  });
  if (conflicts.length) {
    const first = rows.find((row) => row.id === conflicts[0].appointmentId);
    const at = first ? `${wallParts(first.startsAt, timezone).time}–${wallParts(first.endsAt, timezone).time}` : '';
    throw new ConflictError(`${RESOURCE_TEXT[conflicts[0].resource]} (${at}). Başka bir saat ya da kaynak seçin.`, 'CLINIC_SLOT_TAKEN', { conflicts });
  }
}

/**
 * Randevu açar (istek kimliğiyle tekrar gönderim ikinci kayıt açmaz). Hastaya bildirim (şablon ve kanal varsa) commit'ten
 * sonra; gönderilemezse randevu bozulmaz.
 * @param {string} hotelId @param {any} input `clinicAppointmentCreateSchema` @param {{ logger?: any }} [options]
 */
export async function createAppointment(hotelId, input, { logger } = {}) {
  await assertClinic(hotelId);
  const { timezone, today } = await clinicContext(hotelId);
  const prior = await prisma.clinicAppointment.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return { ...(await getAppointment(hotelId, prior.id)), created: false };
  assertNotPastDay(input.start, today);
  const startsAt = wallToUtc(input.start, timezone, 'start');
  const actor = currentActor();
  let id;
  try {
    id = await writeWithEvents(async (tx, stage) => {
      if (input.sessionId) await tx.$executeRaw`SELECT "id" FROM "ClinicSession" WHERE "id" = ${input.sessionId} FOR UPDATE`;
      const booking = await resolveBooking(tx, hotelId, input);
      const endsAt = new Date(startsAt.getTime() + booking.durationMinutes * 60_000);
      await assertSlot(tx, hotelId, { doctorId: input.doctorId, roomId: booking.roomId, deviceId: booking.deviceId, startsAt, endsAt, allowOutsideHours: input.allowOutsideHours, timezone });
      const row = await tx.clinicAppointment.create({
        data: { hotelId, patientId: input.patientId, doctorId: input.doctorId, roomId: booking.roomId, deviceId: booking.deviceId, serviceId: booking.serviceId, sessionId: input.sessionId ?? null, startsAt, endsAt, price: booking.price, note: input.note ?? null, requestId: input.requestId, createdBy: actor },
        select: { id: true },
      });
      await recordAudit(tx, { hotelId, entity: 'ClinicAppointment', entityId: row.id, action: 'CREATE', after: { patientId: input.patientId, doctorId: input.doctorId, roomId: booking.roomId, deviceId: booking.deviceId, serviceId: booking.serviceId, sessionId: input.sessionId ?? null, start: input.start, durationMinutes: booking.durationMinutes, outsideHours: input.allowOutsideHours } });
      await stageClinicChange(stage, hotelId, 'APPOINTMENT', row.id);
      return row.id;
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const again = await prisma.clinicAppointment.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
      if (again) return { ...(await getAppointment(hotelId, again.id)), created: false };
    }
    rethrowPrismaError(error);
  }
  await sendClinicNotification(hotelId, id, 'CLINIC_BOOKED', logger);
  return { ...(await getAppointment(hotelId, id)), created: true };
}

/** @param {string} hotelId @param {string} id */
export async function getAppointment(hotelId, id) {
  await assertClinic(hotelId);
  const { timezone } = await clinicContext(hotelId);
  const row = await prisma.clinicAppointment.findFirst({ where: { id, hotelId }, select: APPOINTMENT_SELECT });
  if (!row) throw new NotFoundError('Randevu bulunamadı');
  return appointmentView(row, timezone);
}

/** @param {string} hotelId @param {{ patientId?: string, from?: string, to?: string, status?: string, page: number, pageSize: number }} query */
export async function listAppointments(hotelId, query) {
  await assertClinic(hotelId);
  const { timezone } = await clinicContext(hotelId);
  const where = {
    hotelId,
    ...(query.patientId ? { patientId: query.patientId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.from || query.to ? { startsAt: { ...(query.from ? { gte: dayBounds(query.from, timezone).start } : {}), ...(query.to ? { lt: dayBounds(query.to, timezone).end } : {}) } } : {}),
  };
  const { skip, take } = toSkipTake(query);
  const [rows, total] = await Promise.all([
    prisma.clinicAppointment.findMany({ where: /** @type {any} */ (where), orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], skip, take, select: APPOINTMENT_SELECT }),
    prisma.clinicAppointment.count({ where: /** @type {any} */ (where) }),
  ]);
  return buildPage(rows.map((row) => appointmentView(row, timezone)), total, query);
}

/**
 * Taşıma / düzenleme (yalnız gelmemiş randevu). Saat değişince yeni bildirim gider.
 * @param {string} hotelId @param {string} id @param {any} input `clinicAppointmentUpdateSchema` @param {{ logger?: any }} [options]
 */
export async function updateAppointment(hotelId, id, input, { logger } = {}) {
  await assertClinic(hotelId);
  const { timezone, today } = await clinicContext(hotelId);
  const startsAt = wallToUtc(input.start, timezone, 'start');
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  let moved = false;
  try {
    await writeWithEvents(async (tx, stage) => {
      if (!(await lockClinicRows(tx, 'ClinicAppointment', hotelId, [id])).has(id)) throw new NotFoundError('Randevu bulunamadı');
      const before = await tx.clinicAppointment.findFirst({ where: { id }, select: { patientId: true, doctorId: true, roomId: true, deviceId: true, sessionId: true, startsAt: true, endsAt: true, status: true, note: true, updatedAt: true } });
      if (!sameVersion(before.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
      if (!CLINIC_UPCOMING_STATUSES.includes(before.status)) throw new ConflictError('Yalnız gelmemiş (planlandı / teyitli) randevu taşınır', 'APPOINTMENT_LOCKED');
      const doctor = await tx.clinicDoctor.findFirst({ where: { id: input.doctorId, hotelId, active: true }, select: { id: true } });
      if (!doctor) throw new ValidationError('Hekim bulunamadı ya da pasif', { field: 'doctorId' });
      const roomId = input.roomId ?? null;
      const deviceId = input.deviceId ?? null;
      const { accountRoomTypeId } = await loadClinicSettings(tx, hotelId);
      if (roomId && !(await tx.room.findFirst({ where: { id: roomId, hotelId, ...(accountRoomTypeId ? { roomTypeId: { not: accountRoomTypeId } } : {}) }, select: { id: true } }))) throw new ValidationError('Muayene odası bulunamadı', { field: 'roomId' });
      if (deviceId && !(await tx.clinicDevice.findFirst({ where: { id: deviceId, hotelId, active: true }, select: { id: true } }))) throw new ValidationError('Cihaz bulunamadı ya da pasif', { field: 'deviceId' });
      await assertSlot(tx, hotelId, { doctorId: input.doctorId, roomId, deviceId, startsAt, endsAt, allowOutsideHours: input.allowOutsideHours, ignoreId: id, timezone });
      moved = before.startsAt.getTime() !== startsAt.getTime();
      if (moved) assertNotPastDay(input.start, today);
      await tx.clinicAppointment.update({ where: { id }, data: { doctorId: input.doctorId, roomId, deviceId, startsAt, endsAt, note: input.note ?? null, ...(moved ? { reminderSentAt: null } : {}) } });
      await recordAudit(tx, {
        hotelId,
        entity: 'ClinicAppointment',
        entityId: id,
        action: 'UPDATE',
        before: { doctorId: before.doctorId, roomId: before.roomId, deviceId: before.deviceId, startsAt: iso(before.startsAt), endsAt: iso(before.endsAt), note: before.note },
        after: { doctorId: input.doctorId, roomId, deviceId, startsAt: iso(startsAt), endsAt: iso(endsAt), note: input.note ?? null },
      });
      await stageClinicChange(stage, hotelId, 'APPOINTMENT', id);
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  if (moved) await sendClinicNotification(hotelId, id, 'CLINIC_BOOKED', logger);
  return getAppointment(hotelId, id);
}

/**
 * Durum değişikliği. Tamamlanınca / gelmedide bedel folyoya (hesap transaction'dan önce hazırlanır: hesap açmak çekirdekte
 * ayrı bir rezervasyon işlemidir).
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date, status: string, reason?: string | null, waiveFee?: boolean }} input
 * @param {{ system?: boolean }} [options] `system`: zamanlanmış işin "gelmedi"si (sürüm denetimi yok)
 */
export async function changeAppointmentStatus(hotelId, id, input, { system = false } = {}) {
  await assertClinic(hotelId);
  const [{ today, timezone }, settings] = await Promise.all([clinicContext(hotelId), loadClinicSettings(prisma, hotelId)]);
  const seed = await prisma.clinicAppointment.findFirst({ where: { id, hotelId }, select: { patientId: true, sessionId: true, price: true, session: { select: { planId: true } } } });
  if (!seed) throw new NotFoundError('Randevu bulunamadı');
  // Bedelin gideceği hesap: seans → planın hesabı; plansız tamamlanan / gelmedi bedeli → hastanın genel hesabı.
  let account = null;
  if (input.status === 'DONE' && seed.sessionId) account = await ensureAccount(hotelId, { patientId: seed.patientId, planId: seed.session.planId });
  else if ((input.status === 'DONE' && Number(seed.price ?? 0) > 0) || (input.status === 'NO_SHOW' && !input.waiveFee && Number(settings.noShowFee) > 0)) account = await ensureAccount(hotelId, { patientId: seed.patientId });
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicAppointment', hotelId, [id])).has(id)) throw new NotFoundError('Randevu bulunamadı');
    const row = await tx.clinicAppointment.findFirst({ where: { id }, select: { ...APPOINTMENT_SELECT, session: { select: { id: true, planId: true, number: true, status: true, amount: true, item: { select: { description: true, sessions: true, taxCategory: true } }, plan: { select: { code: true } } } } } });
    if (!system && !sameVersion(row.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
    if (!canTransitionAppointment(row.status, input.status)) throw new ConflictError(`"${CLINIC_APPOINTMENT_STATUS_LABELS[row.status]}" durumundaki randevu "${CLINIC_APPOINTMENT_STATUS_LABELS[input.status]}" yapılamaz`, 'INVALID_TRANSITION');
    const now = new Date();
    const stamp = { CONFIRMED: {}, ARRIVED: { arrivedAt: now }, IN_PROGRESS: { startedAt: now }, DONE: { doneAt: now }, NO_SHOW: { noShowAt: now }, CANCELLED: { cancelledAt: now, cancelReason: input.reason ?? null } }[input.status];
    let folioItemId = null;
    if (input.status === 'DONE') {
      if (row.session && row.session.status === 'PLANNED') {
        folioItemId = await completeSessionInTx(tx, stage, { hotelId, session: row.session, reservationId: /** @type {any} */ (account).reservationId, today, actor });
      } else if (Number(row.price ?? 0) > 0 && account) {
        folioItemId = await postClinicCharge(tx, stage, hotelId, { reservationId: account.reservationId, description: `${row.service?.name ?? 'Muayene'} · ${[row.doctor.title, row.doctor.name].filter(Boolean).join(' ')}`, amount: money(row.price), taxCategory: row.service?.taxCategory ?? 'OTHER', serviceDate: today, sourceKey: `clinic-appt:${id}` });
      }
      await tx.clinicPatient.update({ where: { id: row.patientId }, data: { lastVisitAt: now } });
    }
    if (input.status === 'NO_SHOW' && account) {
      folioItemId = await postClinicCharge(tx, stage, hotelId, { reservationId: account.reservationId, description: `Gelmedi bedeli · ${wallParts(row.startsAt, timezone).day}`, amount: settings.noShowFee, taxCategory: row.service?.taxCategory ?? 'OTHER', serviceDate: today, sourceKey: `clinic-noshow:${id}` });
    }
    await tx.clinicAppointment.update({ where: { id }, data: { status: input.status, statusBy: actor, ...stamp, ...(folioItemId ? { folioItemId } : {}) } });
    await recordAudit(tx, { hotelId, entity: 'ClinicAppointment', entityId: id, action: 'UPDATE', before: { status: row.status }, after: { status: input.status, reason: input.reason ?? null, folioItemId, waiveFee: input.waiveFee ?? false } });
    if (row.session) await refreshPlanCompletion(tx, stage, hotelId, row.session.planId);
    await stageClinicChange(stage, hotelId, 'APPOINTMENT', id);
  });
  return getAppointment(hotelId, id);
}

/**
 * Zamanlanmış iş: bitişinden ayardaki süre kadar geçmiş, gelinmemiş randevuları "gelmedi" yapar (bedel ayarına göre).
 * @param {{ id: string }} hotel @param {{ now?: Date, logger?: any }} [options]
 * @returns {Promise<{ marked: number, failed: number }>}
 */
export async function markNoShows(hotel, { now = new Date(), logger } = {}) {
  const settings = await loadClinicSettings(prisma, hotel.id);
  if (settings.noShowGraceMinutes <= 0) return { marked: 0, failed: 0 };
  const due = await prisma.clinicAppointment.findMany({
    where: { hotelId: hotel.id, status: { in: [...CLINIC_UPCOMING_STATUSES] }, endsAt: { lte: new Date(now.getTime() - settings.noShowGraceMinutes * 60_000) } },
    select: { id: true, updatedAt: true },
    take: 200,
  });
  let marked = 0;
  let failed = 0;
  for (const row of due) {
    try {
      await changeAppointmentStatus(hotel.id, row.id, { expectedUpdatedAt: row.updatedAt, status: 'NO_SHOW', reason: 'Kendiliğinden (bekleme süresi doldu)', waiveFee: false }, { system: true });
      marked += 1;
    } catch (error) {
      failed += 1;
      logger?.warn?.({ err: error, hotelId: hotel.id, appointmentId: row.id }, 'Klinik: gelmedi işaretlenemedi');
    }
  }
  return { marked, failed };
}

