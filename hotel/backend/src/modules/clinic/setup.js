import { currentActor } from '@hotelos/core';
import { clinicMinuteOfDay, clinicTimeOfMinute } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertClinic, dayBounds, dayDate, iso, isoDay, loadClinicSettings, money, prisma, sameVersion, stageClinicChange, wallToUtc } from './shared.js';

/**
 * Klinik tanımları (modül 68): ayar (takvim, hatırlatma, gelmedi, depozito, KVKK metni ve sürümü, saklama süresi),
 * uzmanlıklar, cihazlar, hekimler + haftalık çalışma saatleri, hekim istisnaları (izin / ek çalışma), hizmet kataloğu.
 */

const minuteOf = (time) => (time === '24:00' ? 1440 : clinicMinuteOfDay(time));

/** @param {string} hotelId */
export async function getClinicSettings(hotelId) {
  await assertClinic(hotelId);
  return loadClinicSettings(prisma, hotelId);
}

/**
 * KVKK metinlerinden biri değişirse sürüm artar: hastalardan yeni sürüme onay istenir (eski onay klinik veri yazmaya yetmez).
 * @param {string} hotelId @param {any} input `clinicSettingsSchema` çıktısı
 */
export async function saveClinicSettings(hotelId, input) {
  await assertClinic(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await loadClinicSettings(tx, hotelId);
    if (input.expectedUpdatedAt && before.updatedAt && !sameVersion(new Date(before.updatedAt), input.expectedUpdatedAt)) throw new StaleWriteError();
    const textChanged = before.consentNoticeText !== input.consentNoticeText || before.consentExplicitText !== input.consentExplicitText;
    const consentVersion = textChanged ? before.consentVersion + 1 : before.consentVersion;
    const data = {
      slotMinutes: input.slotMinutes,
      dayStartMinute: clinicMinuteOfDay(input.dayStart),
      dayEndMinute: minuteOf(input.dayEnd),
      reminderHours: input.reminderHours,
      noShowGraceMinutes: input.noShowGraceMinutes,
      noShowFee: input.noShowFee,
      depositPct: input.depositPct,
      quoteValidDays: input.quoteValidDays,
      retentionYears: input.retentionYears,
      consentVersion,
      consentNoticeText: input.consentNoticeText,
      consentExplicitText: input.consentExplicitText,
      updatedBy: actor,
    };
    await tx.clinicSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, {
      hotelId,
      entity: 'ClinicSettings',
      entityId: hotelId,
      action: before.isDefault ? 'CREATE' : 'UPDATE',
      before: before.isDefault ? null : { ...before, consentNoticeText: undefined, consentExplicitText: undefined },
      after: { ...data, consentNoticeText: undefined, consentExplicitText: undefined, consentTextsChanged: textChanged },
    });
    await stageClinicChange(stage, hotelId, 'SETTINGS');
  });
  return getClinicSettings(hotelId);
}

/* ══════════════════ Liste (tanımlar ekranı ve formlar) ══════════════════ */

const DOCTOR_SELECT = Object.freeze({
  id: true,
  name: true,
  title: true,
  specialtyId: true,
  userId: true,
  defaultRoomId: true,
  color: true,
  sortOrder: true,
  active: true,
  updatedAt: true,
  specialty: { select: { name: true } },
  hours: { orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }], select: { weekday: true, startMinute: true, endMinute: true } },
});

/** @param {any} row */
export const doctorView = (row) => ({
  id: row.id,
  name: row.name,
  title: row.title,
  displayName: [row.title, row.name].filter(Boolean).join(' '),
  specialtyId: row.specialtyId,
  specialty: row.specialty?.name ?? null,
  userId: row.userId,
  defaultRoomId: row.defaultRoomId,
  color: row.color,
  sortOrder: row.sortOrder,
  active: row.active,
  updatedAt: iso(row.updatedAt),
  hours: row.hours.map((hour) => ({ weekday: hour.weekday, start: clinicTimeOfMinute(hour.startMinute), end: clinicTimeOfMinute(hour.endMinute) })),
});

/** @param {any} row */
export const serviceView = (row) => ({
  id: row.id,
  name: row.name,
  specialtyId: row.specialtyId,
  specialty: row.specialty?.name ?? null,
  durationMinutes: row.durationMinutes,
  price: money(row.price),
  taxCategory: row.taxCategory,
  deviceId: row.deviceId,
  device: row.device?.name ?? null,
  active: row.active,
  updatedAt: iso(row.updatedAt),
});

/**
 * Tanımların hepsi (ekran ve formlar için): uzmanlıklar, cihazlar, hekimler (saatleriyle), hizmetler, muayene odaları
 * (çekirdeğin odaları; hesap oda tipi hariç), hekime bağlanabilecek personel.
 * @param {string} hotelId
 */
export async function getClinicSetup(hotelId) {
  await assertClinic(hotelId);
  const settings = await loadClinicSettings(prisma, hotelId);
  const [specialties, devices, doctors, services, rooms, users, roomTypes] = await Promise.all([
    prisma.clinicSpecialty.findMany({ where: { hotelId }, orderBy: { name: 'asc' }, select: { id: true, name: true, active: true } }),
    prisma.clinicDevice.findMany({ where: { hotelId }, orderBy: { name: 'asc' }, select: { id: true, name: true, note: true, active: true } }),
    prisma.clinicDoctor.findMany({ where: { hotelId }, orderBy: [{ active: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }], select: DOCTOR_SELECT }),
    prisma.clinicService.findMany({ where: { hotelId }, orderBy: [{ active: 'desc' }, { name: 'asc' }], include: { specialty: { select: { name: true } }, device: { select: { name: true } } } }),
    prisma.room.findMany({ where: { hotelId, ...(settings.accountRoomTypeId ? { roomTypeId: { not: settings.accountRoomTypeId } } : {}) }, orderBy: { number: 'asc' }, select: { id: true, number: true, roomType: { select: { name: true } } } }),
    prisma.user.findMany({ where: { hotelId, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true } }),
    // Sağlık turizmi konaklaması için oda tipleri (hesap tipi hariç).
    prisma.roomType.findMany({ where: { hotelId, ...(settings.accountRoomTypeId ? { id: { not: settings.accountRoomTypeId } } : {}) }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } }),
  ]);
  return {
    specialties,
    devices,
    doctors: doctors.map(doctorView),
    services: services.map(serviceView),
    rooms: rooms.map((room) => ({ id: room.id, number: room.number, roomType: room.roomType?.name ?? null })),
    users,
    roomTypes,
  };
}

/* ══════════════════ Uzmanlık ve cihaz ══════════════════ */

/** @param {'clinicSpecialty' | 'clinicDevice'} model @param {string} entity @param {string} area */
function simpleCrud(model, entity, area) {
  return {
    /** @param {string} hotelId @param {any} input */
    async create(hotelId, input) {
      await assertClinic(hotelId);
      try {
        return await writeWithEvents(async (tx, stage) => {
          const row = await tx[model].create({ data: { hotelId, ...input } });
          await recordAudit(tx, { hotelId, entity, entityId: row.id, action: 'CREATE', after: input });
          await stageClinicChange(stage, hotelId, area, row.id);
          return row;
        });
      } catch (error) {
        rethrowPrismaError(error, { uniqueMessage: `"${input.name}" adıyla bir kayıt zaten var` });
      }
    },
    /** @param {string} hotelId @param {string} id @param {any} input */
    async update(hotelId, id, input) {
      await assertClinic(hotelId);
      try {
        return await writeWithEvents(async (tx, stage) => {
          const before = await tx[model].findFirst({ where: { id, hotelId } });
          if (!before) throw new NotFoundError('Kayıt bulunamadı');
          const row = await tx[model].update({ where: { id }, data: input });
          await recordAudit(tx, { hotelId, entity, entityId: id, action: 'UPDATE', before: { name: before.name, active: before.active }, after: input });
          await stageClinicChange(stage, hotelId, area, id);
          return row;
        });
      } catch (error) {
        rethrowPrismaError(error, { uniqueMessage: `"${input.name}" adıyla bir kayıt zaten var` });
      }
    },
  };
}

export const specialties = simpleCrud('clinicSpecialty', 'ClinicSpecialty', 'SETUP');
export const devices = simpleCrud('clinicDevice', 'ClinicDevice', 'SETUP');

/* ══════════════════ Hekim ══════════════════ */

/**
 * Bağlı kayıtların bu otelde olduğunu denetler (uzmanlık, kullanıcı, oda).
 * @param {any} tx @param {string} hotelId @param {any} input
 */
async function assertDoctorRefs(tx, hotelId, input) {
  const [specialty, user, room] = await Promise.all([
    input.specialtyId ? tx.clinicSpecialty.findFirst({ where: { id: input.specialtyId, hotelId }, select: { id: true } }) : true,
    input.userId ? tx.user.findFirst({ where: { id: input.userId, hotelId }, select: { id: true } }) : true,
    input.defaultRoomId ? tx.room.findFirst({ where: { id: input.defaultRoomId, hotelId }, select: { id: true } }) : true,
  ]);
  if (!specialty) throw new ValidationError('Uzmanlık bulunamadı', { field: 'specialtyId' });
  if (!user) throw new ValidationError('Personel bulunamadı', { field: 'userId' });
  if (!room) throw new ValidationError('Oda bulunamadı', { field: 'defaultRoomId' });
}

const doctorData = (input) => ({
  name: input.name,
  title: input.title ?? null,
  specialtyId: input.specialtyId ?? null,
  userId: input.userId ?? null,
  defaultRoomId: input.defaultRoomId ?? null,
  color: input.color ?? null,
  sortOrder: input.sortOrder,
  active: input.active,
});
const hourRows = (hotelId, doctorId, hours) => hours.map((hour) => ({ hotelId, doctorId, weekday: hour.weekday, startMinute: clinicMinuteOfDay(hour.start), endMinute: minuteOf(hour.end) }));

/** @param {string} hotelId @param {any} input `clinicDoctorSchema` */
export async function createDoctor(hotelId, input) {
  await assertClinic(hotelId);
  const id = await writeWithEvents(async (tx, stage) => {
    await assertDoctorRefs(tx, hotelId, input);
    const row = await tx.clinicDoctor.create({ data: { hotelId, ...doctorData(input) }, select: { id: true } });
    if (input.hours.length) await tx.clinicWorkingHour.createMany({ data: hourRows(hotelId, row.id, input.hours) });
    await recordAudit(tx, { hotelId, entity: 'ClinicDoctor', entityId: row.id, action: 'CREATE', after: { ...doctorData(input), hours: input.hours } });
    await stageClinicChange(stage, hotelId, 'DOCTOR', row.id);
    return row.id;
  });
  return getDoctor(hotelId, id);
}

/** @param {string} hotelId @param {string} id */
export async function getDoctor(hotelId, id) {
  const row = await prisma.clinicDoctor.findFirst({ where: { id, hotelId }, select: DOCTOR_SELECT });
  if (!row) throw new NotFoundError('Hekim bulunamadı');
  return doctorView(row);
}

/**
 * Hekim bilgisi ve haftalık saatler (saatler bütünüyle değişir). Saat değişikliği var olan randevuları taşımaz; dışarıda
 * kalan randevular takvimde uyarıyla görünür.
 * @param {string} hotelId @param {string} id @param {any} input
 */
export async function updateDoctor(hotelId, id, input) {
  await assertClinic(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.clinicDoctor.findFirst({ where: { id, hotelId }, select: DOCTOR_SELECT });
    if (!before) throw new NotFoundError('Hekim bulunamadı');
    if (input.expectedUpdatedAt && !sameVersion(before.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
    await assertDoctorRefs(tx, hotelId, input);
    await tx.clinicDoctor.update({ where: { id }, data: doctorData(input) });
    await tx.clinicWorkingHour.deleteMany({ where: { doctorId: id } });
    if (input.hours.length) await tx.clinicWorkingHour.createMany({ data: hourRows(hotelId, id, input.hours) });
    const view = doctorView(before);
    await recordAudit(tx, { hotelId, entity: 'ClinicDoctor', entityId: id, action: 'UPDATE', before: { ...doctorData(view), hours: view.hours }, after: { ...doctorData(input), hours: input.hours } });
    await stageClinicChange(stage, hotelId, 'DOCTOR', id);
  });
  return getDoctor(hotelId, id);
}

/** @param {string} hotelId @param {string} doctorId @param {{ from?: string, to?: string }} query */
export async function listExceptions(hotelId, doctorId, { from, to } = {}) {
  await assertClinic(hotelId);
  const rows = await prisma.clinicScheduleException.findMany({
    where: { hotelId, doctorId, ...(from || to ? { day: { ...(from ? { gte: dayDate(from) } : {}), ...(to ? { lte: dayDate(to) } : {}) } } : {}) },
    orderBy: [{ day: 'asc' }, { startMinute: 'asc' }],
  });
  return rows.map(exceptionView);
}

/** @param {any} row */
export const exceptionView = (row) => ({
  id: row.id,
  doctorId: row.doctorId,
  day: isoDay(row.day),
  kind: row.kind,
  allDay: row.startMinute === null,
  start: row.startMinute === null ? null : clinicTimeOfMinute(row.startMinute),
  end: row.endMinute === null ? null : clinicTimeOfMinute(row.endMinute),
  note: row.note,
  createdBy: row.createdBy,
});

/**
 * İzin / ek çalışma. İzin, o aralıkta açık randevusu olan hekime verilemez (önce randevular taşınır).
 * @param {string} hotelId @param {string} doctorId @param {any} input `clinicExceptionSchema`
 */
export async function createException(hotelId, doctorId, input) {
  const { timezone } = await assertClinic(hotelId);
  const startMinute = input.allDay ? null : clinicMinuteOfDay(input.start);
  const endMinute = input.allDay ? null : clinicMinuteOfDay(input.end);
  const row = await writeWithEvents(async (tx, stage) => {
    const doctor = await tx.clinicDoctor.findFirst({ where: { id: doctorId, hotelId }, select: { id: true } });
    if (!doctor) throw new NotFoundError('Hekim bulunamadı');
    if (input.kind === 'OFF') {
      const from = wallToUtc(`${input.day}T${clinicTimeOfMinute(startMinute ?? 0)}`, timezone, 'start');
      const to = endMinute === null ? dayBounds(input.day, timezone).end : wallToUtc(`${input.day}T${clinicTimeOfMinute(endMinute)}`, timezone, 'end');
      const busy = await tx.clinicAppointment.count({ where: { hotelId, doctorId, status: { in: ['PLANNED', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS'] }, startsAt: { lt: to }, endsAt: { gt: from } } });
      if (busy > 0) throw new ConflictError(`Hekimin bu aralıkta ${busy} açık randevusu var; önce randevuları taşıyın ya da iptal edin.`, 'DOCTOR_HAS_APPOINTMENTS');
    }
    const created = await tx.clinicScheduleException.create({ data: { hotelId, doctorId, day: dayDate(input.day), kind: input.kind, startMinute, endMinute, note: input.note ?? null, createdBy: currentActor() } });
    await recordAudit(tx, { hotelId, entity: 'ClinicScheduleException', entityId: created.id, action: 'CREATE', after: { doctorId, day: input.day, kind: input.kind, startMinute, endMinute } });
    await stageClinicChange(stage, hotelId, 'DOCTOR', doctorId);
    return created;
  });
  return exceptionView(row);
}

/** @param {string} hotelId @param {string} id */
export async function deleteException(hotelId, id) {
  await assertClinic(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const row = await tx.clinicScheduleException.findFirst({ where: { id, hotelId } });
    if (!row) throw new NotFoundError('İstisna bulunamadı');
    await tx.clinicScheduleException.delete({ where: { id } });
    await recordAudit(tx, { hotelId, entity: 'ClinicScheduleException', entityId: id, action: 'DELETE', before: exceptionView(row) });
    await stageClinicChange(stage, hotelId, 'DOCTOR', row.doctorId);
  });
  return { deleted: true };
}

/* ══════════════════ Hizmet ══════════════════ */

/** @param {any} tx @param {string} hotelId @param {any} input */
async function assertServiceRefs(tx, hotelId, input) {
  const [specialty, device] = await Promise.all([
    input.specialtyId ? tx.clinicSpecialty.findFirst({ where: { id: input.specialtyId, hotelId }, select: { id: true } }) : true,
    input.deviceId ? tx.clinicDevice.findFirst({ where: { id: input.deviceId, hotelId }, select: { id: true } }) : true,
  ]);
  if (!specialty) throw new ValidationError('Uzmanlık bulunamadı', { field: 'specialtyId' });
  if (!device) throw new ValidationError('Cihaz bulunamadı', { field: 'deviceId' });
}

const serviceData = (input) => ({ name: input.name, specialtyId: input.specialtyId ?? null, durationMinutes: input.durationMinutes, price: input.price, taxCategory: input.taxCategory, deviceId: input.deviceId ?? null, active: input.active });

/** @param {string} hotelId @param {any} input */
export async function createService(hotelId, input) {
  await assertClinic(hotelId);
  const row = await writeWithEvents(async (tx, stage) => {
    await assertServiceRefs(tx, hotelId, input);
    const created = await tx.clinicService.create({ data: { hotelId, ...serviceData(input) }, include: { specialty: { select: { name: true } }, device: { select: { name: true } } } });
    await recordAudit(tx, { hotelId, entity: 'ClinicService', entityId: created.id, action: 'CREATE', after: serviceData(input) });
    await stageClinicChange(stage, hotelId, 'SERVICE', created.id);
    return created;
  });
  return serviceView(row);
}

/** Fiyat değişikliği yalnız sonraki randevu / planlara yansır (açık randevunun fiyatı açılıştaki). @param {string} hotelId @param {string} id @param {any} input */
export async function updateService(hotelId, id, input) {
  await assertClinic(hotelId);
  const row = await writeWithEvents(async (tx, stage) => {
    const before = await tx.clinicService.findFirst({ where: { id, hotelId } });
    if (!before) throw new NotFoundError('Hizmet bulunamadı');
    if (input.expectedUpdatedAt && !sameVersion(before.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
    await assertServiceRefs(tx, hotelId, input);
    const updated = await tx.clinicService.update({ where: { id }, data: serviceData(input), include: { specialty: { select: { name: true } }, device: { select: { name: true } } } });
    await recordAudit(tx, { hotelId, entity: 'ClinicService', entityId: id, action: 'UPDATE', before: { ...serviceData(before), price: money(before.price) }, after: serviceData(input) });
    await stageClinicChange(stage, hotelId, 'SERVICE', id);
    return updated;
  });
  return serviceView(row);
}
