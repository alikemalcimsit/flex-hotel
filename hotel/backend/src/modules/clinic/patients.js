import { currentActor } from '@hotelos/core';
import { CLINIC_ACCESS_ACTION_LABELS, consentStatus, retentionExpired, retentionUntil } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, rethrowPrismaError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { resolveGuest } from '../reservations/guests.js';
import { CLINICAL_FIELDS, NOTE_FIELDS, openFields, sealFields } from './crypto.js';
import { accountSummary, assertClinic, clinicContext, dayDate, fullName, iso, isoDay, loadClinicSettings, lockClinicRows, nextClinicNumber, prisma, sameVersion, stageClinicChange } from './shared.js';

/**
 * Hasta kartı (modül 68; 22'nin uyarlaması): misafir kartı + dosya no, doğum günü, cinsiyet, turist / tercüman, idari not.
 *
 * **İdari / klinik ayrımı:** `clinic.view` idari kartı (kimlik, iletişim, onay durumu, randevu, plan, hesap) görür;
 * klinik bilgi (alerji, ilaç, kronik hastalık, kan grubu, muayene notları) yalnız `clinic.clinical` ile, ayrı uçtan okunur
 * ve **her okuma erişim izine yazılır** (`ClinicAccessLog`: kim, ne zaman, hangi hasta, ne yaptı). Klinik veri şifrelidir
 * (`crypto.js`). Klinik veri **yazmak** güncel sürümde KVKK aydınlatma + açık rıza ister (409 `CONSENT_REQUIRED`);
 * rıza geri çekilince yeni klinik veri yazılamaz, var olan veri yasal saklama süresince saklanır ve okunabilir (izle).
 */

const PATIENT_SELECT = Object.freeze({
  id: true,
  fileNo: true,
  birthDate: true,
  gender: true,
  isTourist: true,
  interpreterLanguage: true,
  adminNote: true,
  lastVisitAt: true,
  purgedAt: true,
  clinicalUpdatedAt: true,
  createdAt: true,
  createdBy: true,
  updatedAt: true,
  guest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, nationality: true, idNumber: true } },
});

/** @param {any} row */
const patientListItem = (row) => ({
  id: row.id,
  fileNo: row.fileNo,
  guestId: row.guest.id,
  name: fullName(row.guest),
  firstName: row.guest.firstName,
  lastName: row.guest.lastName,
  phone: row.guest.phone,
  email: row.guest.email,
  nationality: row.guest.nationality,
  birthDate: isoDay(row.birthDate),
  gender: row.gender,
  isTourist: row.isTourist,
  interpreterLanguage: row.interpreterLanguage,
  lastVisitAt: iso(row.lastVisitAt),
  createdAt: iso(row.createdAt),
});

/** @param {string} hotelId @param {{ search?: string, page: number, pageSize: number }} query */
export async function listPatients(hotelId, query) {
  await assertClinic(hotelId);
  const term = query.search?.trim();
  const where = {
    hotelId,
    ...(term
      ? {
          OR: [
            { fileNo: { contains: term, mode: 'insensitive' } },
            { guest: { firstName: { contains: term, mode: 'insensitive' } } },
            { guest: { lastName: { contains: term, mode: 'insensitive' } } },
            { guest: { phone: { contains: term } } },
            { guest: { email: { contains: term, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const { skip, take } = toSkipTake(query);
  const [rows, total] = await Promise.all([
    prisma.clinicPatient.findMany({ where: /** @type {any} */ (where), select: PATIENT_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip, take }),
    prisma.clinicPatient.count({ where: /** @type {any} */ (where) }),
  ]);
  return buildPage(rows.map(patientListItem), total, query);
}

/**
 * Hasta kartı: var olan misafir kartı ya da yeni kart (çekirdeğin eşleştirme kuralı: aynı ad + telefon / e-posta → var olan
 * kart; başka ada kayıtlı telefon → `GUEST_MATCH`). Misafirin zaten hasta kartı varsa o döner (`created: false`).
 * @param {string} hotelId @param {any} input `clinicPatientCreateSchema`
 */
export async function createPatient(hotelId, input) {
  const hotel = await assertClinic(hotelId);
  const actor = currentActor();
  const year = Number((await clinicContext(hotelId)).today.slice(0, 4));
  try {
    const outcome = await writeWithEvents(async (tx, stage) => {
      const { guest } = await resolveGuest(tx, hotelId, { guestId: input.guestId, guest: input.guest, forceNewGuest: input.forceNewGuest }, hotel);
      await tx.$executeRaw`SELECT "id" FROM "Guest" WHERE "id" = ${guest.id} FOR UPDATE`;
      const existing = await tx.clinicPatient.findFirst({ where: { guestId: guest.id }, select: { id: true, hotelId: true } });
      if (existing) {
        if (existing.hotelId !== hotelId) throw new NotFoundError('Misafir kartı bulunamadı');
        return { id: existing.id, created: false };
      }
      const fileNo = `H-${year}-${String(await nextClinicNumber(tx, hotelId, 'PATIENT', year)).padStart(5, '0')}`;
      const row = await tx.clinicPatient.create({
        data: { hotelId, guestId: guest.id, fileNo, birthDate: input.birthDate ? dayDate(input.birthDate) : null, gender: input.gender ?? null, isTourist: input.isTourist, interpreterLanguage: input.interpreterLanguage ?? null, adminNote: input.adminNote ?? null, createdBy: actor },
        select: { id: true },
      });
      await recordAudit(tx, { hotelId, entity: 'ClinicPatient', entityId: row.id, action: 'CREATE', after: { fileNo, guestId: guest.id, isTourist: input.isTourist } });
      await stageClinicChange(stage, hotelId, 'PATIENT', row.id);
      return { id: row.id, created: true };
    });
    return { ...(await getPatient(hotelId, outcome.id)), created: outcome.created };
  } catch (error) {
    rethrowPrismaError(error, { uniqueMessage: 'Bu misafirin hasta kartı az önce açıldı; listeyi yenileyin.' });
  }
}

/**
 * İdari kart: kimlik / iletişim, KVKK onay durumu, randevu ve plan özeti, hesapları (folyo bakiyesi). Klinik bilgi yok.
 * @param {string} hotelId @param {string} id
 */
export async function getPatient(hotelId, id) {
  await assertClinic(hotelId);
  const [row, settings] = await Promise.all([prisma.clinicPatient.findFirst({ where: { id, hotelId }, select: PATIENT_SELECT }), loadClinicSettings(prisma, hotelId)]);
  if (!row) throw new NotFoundError('Hasta bulunamadı');
  const [consents, accounts, upcoming, plans, noteCount] = await Promise.all([
    prisma.clinicConsent.findMany({ where: { hotelId, patientId: id }, orderBy: { givenAt: 'desc' } }),
    prisma.clinicAccount.findMany({ where: { hotelId, patientId: id }, orderBy: { createdAt: 'desc' }, select: { id: true, planId: true, reservationId: true, createdAt: true, plan: { select: { code: true, title: true } } } }),
    prisma.clinicAppointment.count({ where: { hotelId, patientId: id, status: { in: ['PLANNED', 'CONFIRMED'] }, startsAt: { gte: new Date() } } }),
    prisma.clinicPlan.count({ where: { hotelId, patientId: id, status: { in: ['DRAFT', 'QUOTED', 'ACCEPTED'] } } }),
    prisma.clinicNote.count({ where: { hotelId, patientId: id, purgedAt: null } }),
  ]);
  const summaries = await Promise.all(accounts.map(async (account) => ({ id: account.id, planId: account.planId, plan: account.plan ? `${account.plan.code} · ${account.plan.title}` : null, createdAt: iso(account.createdAt), ...(await accountSummary(prisma, hotelId, account.reservationId)) })));
  const lastDay = isoDay(row.lastVisitAt ?? row.createdAt);
  return {
    ...patientListItem(row),
    idNumberMasked: row.guest.idNumber ? `${'•'.repeat(Math.max(0, row.guest.idNumber.length - 3))}${row.guest.idNumber.slice(-3)}` : null,
    adminNote: row.adminNote,
    createdBy: row.createdBy,
    updatedAt: iso(row.updatedAt),
    purgedAt: iso(row.purgedAt),
    hasClinicalData: Boolean(row.clinicalUpdatedAt) || noteCount > 0,
    consent: { ...consentStatus(consents, settings.consentVersion), records: consents.map(consentView) },
    retentionUntil: retentionUntil(lastDay, settings.retentionYears),
    upcomingAppointments: upcoming,
    openPlans: plans,
    accounts: summaries,
  };
}

/** @param {any} row */
const consentView = (row) => ({
  id: row.id,
  kind: row.kind,
  version: row.version,
  method: row.method,
  givenAt: iso(row.givenAt),
  recordedBy: row.recordedBy,
  note: row.note,
  withdrawnAt: iso(row.withdrawnAt),
  withdrawnBy: row.withdrawnBy,
  withdrawReason: row.withdrawReason,
});

/** @param {string} hotelId @param {string} id @param {any} input `clinicPatientUpdateSchema` */
export async function updatePatient(hotelId, id, input) {
  await assertClinic(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.clinicPatient.findFirst({ where: { id, hotelId } });
    if (!before) throw new NotFoundError('Hasta bulunamadı');
    if (input.expectedUpdatedAt && !sameVersion(before.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
    const data = { birthDate: input.birthDate ? dayDate(input.birthDate) : null, gender: input.gender ?? null, isTourist: input.isTourist, interpreterLanguage: input.interpreterLanguage ?? null, adminNote: input.adminNote ?? null };
    await tx.clinicPatient.update({ where: { id }, data });
    await recordAudit(tx, { hotelId, entity: 'ClinicPatient', entityId: id, action: 'UPDATE', before: { birthDate: isoDay(before.birthDate), gender: before.gender, isTourist: before.isTourist, interpreterLanguage: before.interpreterLanguage, adminNote: before.adminNote }, after: { ...data, birthDate: input.birthDate ?? null } });
    await stageClinicChange(stage, hotelId, 'PATIENT', id);
  });
  return getPatient(hotelId, id);
}

/* ══════════════════ KVKK onayı ══════════════════ */

/**
 * Onay kaydı (güncel metin sürümüyle). Aynı türün güncel sürümde geri çekilmemiş onayı varsa ikinci satır açılmaz.
 * @param {string} hotelId @param {string} patientId @param {{ kinds: string[], method: string, note?: string | null }} input
 */
export async function recordConsent(hotelId, patientId, input) {
  await assertClinic(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPatient', hotelId, [patientId])).has(patientId)) throw new NotFoundError('Hasta bulunamadı');
    const { consentVersion } = await loadClinicSettings(tx, hotelId);
    for (const kind of input.kinds) {
      const live = await tx.clinicConsent.findFirst({ where: { hotelId, patientId, kind, version: consentVersion, withdrawnAt: null }, select: { id: true } });
      if (live) continue;
      const row = await tx.clinicConsent.create({ data: { hotelId, patientId, kind, version: consentVersion, method: input.method, note: input.note ?? null, recordedBy: actor }, select: { id: true } });
      await recordAudit(tx, { hotelId, entity: 'ClinicConsent', entityId: row.id, action: 'CREATE', after: { patientId, kind, version: consentVersion, method: input.method } });
    }
    await stageClinicChange(stage, hotelId, 'CONSENT', patientId);
  });
  return getPatient(hotelId, patientId);
}

/**
 * Açık rızanın geri çekilmesi (KVKK 11): bundan sonra klinik veri yazılamaz; var olan veri yasal saklama süresince kalır.
 * @param {string} hotelId @param {string} patientId @param {{ reason: string }} input
 */
export async function withdrawConsent(hotelId, patientId, { reason }) {
  await assertClinic(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPatient', hotelId, [patientId])).has(patientId)) throw new NotFoundError('Hasta bulunamadı');
    const live = await tx.clinicConsent.findMany({ where: { hotelId, patientId, kind: 'KVKK_EXPLICIT', withdrawnAt: null }, select: { id: true } });
    if (!live.length) throw new ConflictError('Geri çekilecek açık rıza yok', 'NO_CONSENT');
    await tx.clinicConsent.updateMany({ where: { id: { in: live.map((row) => row.id) } }, data: { withdrawnAt: new Date(), withdrawnBy: actor, withdrawReason: reason } });
    await recordAudit(tx, { hotelId, entity: 'ClinicConsent', entityId: patientId, action: 'UPDATE', before: { explicitConsent: true }, after: { explicitConsent: false, reason } });
    await stageClinicChange(stage, hotelId, 'CONSENT', patientId);
  });
  return getPatient(hotelId, patientId);
}

/** Klinik veri yazmadan önce: güncel sürümde iki onay da olmalı. @param {any} tx @param {string} hotelId @param {string} patientId */
async function assertConsent(tx, hotelId, patientId) {
  const [{ consentVersion }, records] = await Promise.all([loadClinicSettings(tx, hotelId), tx.clinicConsent.findMany({ where: { hotelId, patientId }, select: { kind: true, version: true, withdrawnAt: true } })]);
  const status = consentStatus(records, consentVersion);
  if (!status.valid) {
    throw new ConflictError(
      status.withdrawn
        ? 'Hasta sağlık verisi için açık rızasını geri çekti; yeni klinik veri yazılamaz.'
        : `Klinik veri için hastanın güncel (sürüm ${consentVersion}) KVKK aydınlatma ve açık rıza onayı alınmalı. Hasta kartı → Onaylar.`,
      'CONSENT_REQUIRED',
      { missing: status.missing },
    );
  }
}

/* ══════════════════ Klinik veri (clinic.clinical) ══════════════════ */

/**
 * Erişim izi (yalnız eklenir; çağıranın transaction'ında).
 * @param {any} tx @param {{ hotelId: string, patientId: string, action: string, userId?: string | null, detail?: string | null }} entry
 */
async function logAccess(tx, { hotelId, patientId, action, userId = null, detail = null }) {
  await tx.clinicAccessLog.create({ data: { hotelId, patientId, action, actor: currentActor(), userId, detail } });
}

const NOTE_SELECT = Object.freeze({ id: true, appointmentId: true, sealed: true, createdBy: true, createdAt: true, purgedAt: true, doctor: { select: { name: true, title: true } }, appointment: { select: { startsAt: true } } });

/**
 * Klinik bilgi ve muayene notları (açılmış). Okuma erişim izine yazılır.
 * @param {string} hotelId @param {string} patientId @param {{ userId?: string | null }} who
 */
export async function getClinical(hotelId, patientId, { userId = null } = {}) {
  await assertClinic(hotelId);
  const patient = await prisma.clinicPatient.findFirst({ where: { id: patientId, hotelId }, select: { id: true, clinicalSealed: true, clinicalUpdatedAt: true, clinicalUpdatedBy: true, updatedAt: true, purgedAt: true } });
  if (!patient) throw new NotFoundError('Hasta bulunamadı');
  const notes = await prisma.clinicNote.findMany({ where: { hotelId, patientId }, orderBy: { createdAt: 'desc' }, take: 200, select: NOTE_SELECT });
  // Önce aç (anahtar yoksa okuma da olmaz), sonra izi yaz: açılamayan veri "okundu" sayılmaz.
  const clinical = openFields(patient.clinicalSealed, CLINICAL_FIELDS);
  const opened = notes.map((note) => ({
    id: note.id,
    appointmentId: note.appointmentId,
    appointmentAt: iso(note.appointment?.startsAt),
    doctor: note.doctor ? [note.doctor.title, note.doctor.name].filter(Boolean).join(' ') : null,
    createdBy: note.createdBy,
    createdAt: iso(note.createdAt),
    purged: Boolean(note.purgedAt),
    ...openFields(note.purgedAt ? null : note.sealed, NOTE_FIELDS),
  }));
  await writeWithEvents((tx) => logAccess(tx, { hotelId, patientId, action: 'VIEW_CLINICAL', userId, detail: `${notes.length} not` }));
  return { ...clinical, updatedAt: iso(patient.clinicalUpdatedAt), updatedBy: patient.clinicalUpdatedBy, version: iso(patient.updatedAt), purgedAt: iso(patient.purgedAt), notes: opened };
}

/**
 * Klinik bilgiyi yazar (şifreli). Denetim izine içerik değil yalnız "hangi alanlar değişti" yazılır.
 * @param {string} hotelId @param {string} patientId @param {any} input `clinicClinicalSchema` @param {{ userId?: string | null }} who
 */
export async function updateClinical(hotelId, patientId, input, { userId = null } = {}) {
  await assertClinic(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPatient', hotelId, [patientId])).has(patientId)) throw new NotFoundError('Hasta bulunamadı');
    const before = await tx.clinicPatient.findFirst({ where: { id: patientId }, select: { clinicalSealed: true, updatedAt: true } });
    if (input.expectedUpdatedAt && !sameVersion(before.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
    await assertConsent(tx, hotelId, patientId);
    const old = openFields(before.clinicalSealed, CLINICAL_FIELDS);
    const changed = CLINICAL_FIELDS.filter((field) => (old[field] ?? null) !== (input[field] ?? null));
    await tx.clinicPatient.update({ where: { id: patientId }, data: { clinicalSealed: sealFields(input, CLINICAL_FIELDS), clinicalUpdatedAt: new Date(), clinicalUpdatedBy: actor, purgedAt: null } });
    await logAccess(tx, { hotelId, patientId, action: 'UPDATE_CLINICAL', userId, detail: changed.join(', ') || 'değişiklik yok' });
    await recordAudit(tx, { hotelId, entity: 'ClinicPatient', entityId: patientId, action: 'UPDATE', before: { clinicalFields: 'şifreli' }, after: { clinicalFieldsChanged: changed } });
    await stageClinicChange(stage, hotelId, 'CLINICAL', patientId);
  });
  return getClinical(hotelId, patientId, { userId });
}

/**
 * Muayene notu (şifreli; silinmez, düzeltme yeni notla).
 * @param {string} hotelId @param {string} patientId @param {any} input `clinicNoteSchema` @param {{ userId?: string | null }} who
 */
export async function addNote(hotelId, patientId, input, { userId = null } = {}) {
  await assertClinic(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPatient', hotelId, [patientId])).has(patientId)) throw new NotFoundError('Hasta bulunamadı');
    await assertConsent(tx, hotelId, patientId);
    if (input.appointmentId && !(await tx.clinicAppointment.findFirst({ where: { id: input.appointmentId, hotelId, patientId }, select: { id: true } }))) throw new NotFoundError('Randevu bu hastanın değil');
    if (input.doctorId && !(await tx.clinicDoctor.findFirst({ where: { id: input.doctorId, hotelId }, select: { id: true } }))) throw new NotFoundError('Hekim bulunamadı');
    const note = await tx.clinicNote.create({ data: { hotelId, patientId, appointmentId: input.appointmentId ?? null, doctorId: input.doctorId ?? null, sealed: /** @type {string} */ (sealFields(input, NOTE_FIELDS)), createdBy: actor }, select: { id: true } });
    await tx.clinicPatient.update({ where: { id: patientId }, data: { lastVisitAt: new Date() } });
    await logAccess(tx, { hotelId, patientId, action: 'ADD_NOTE', userId, detail: note.id });
    await recordAudit(tx, { hotelId, entity: 'ClinicNote', entityId: note.id, action: 'CREATE', after: { patientId, appointmentId: input.appointmentId ?? null, content: 'şifreli' } });
    await stageClinicChange(stage, hotelId, 'CLINICAL', patientId);
  });
  return getClinical(hotelId, patientId, { userId });
}

/** Hastanın erişim izi (son 500). @param {string} hotelId @param {string} patientId */
export async function listAccessLog(hotelId, patientId) {
  await assertClinic(hotelId);
  const rows = await prisma.clinicAccessLog.findMany({ where: { hotelId, patientId }, orderBy: { at: 'desc' }, take: 500 });
  return rows.map((row) => ({ id: row.id, action: row.action, actionLabel: CLINIC_ACCESS_ACTION_LABELS[row.action] ?? row.action, actor: row.actor, detail: row.detail, at: iso(row.at) }));
}

/* ══════════════════ Saklama süresi ══════════════════ */

/**
 * Saklama süresi dolmuş, klinik verisi duran hastalar (son işlem + ayardaki yıl ≤ bugün).
 * @param {string} hotelId
 */
export async function retentionDue(hotelId) {
  await assertClinic(hotelId);
  const [{ retentionYears }, { today }] = await Promise.all([loadClinicSettings(prisma, hotelId), clinicContext(hotelId)]);
  const rows = await prisma.clinicPatient.findMany({
    where: { hotelId, purgedAt: null, OR: [{ clinicalSealed: { not: null } }, { notes: { some: { purgedAt: null } } }] },
    select: { id: true, fileNo: true, lastVisitAt: true, createdAt: true },
  });
  return rows
    .filter((row) => retentionExpired(isoDay(row.lastVisitAt ?? row.createdAt), retentionYears, today))
    .map((row) => ({ id: row.id, fileNo: row.fileNo, lastActivity: isoDay(row.lastVisitAt ?? row.createdAt), retentionUntil: retentionUntil(isoDay(row.lastVisitAt ?? row.createdAt), retentionYears) }));
}

/**
 * Süresi dolan klinik veriyi imha eder (şifreli alanlar ve not içerikleri silinir; satırlar ve erişim izi kalır). Geri alınamaz.
 * Kimlik, randevu ve fatura (yasal muhasebe kaydı) silinmez.
 * @param {string} hotelId @param {{ userId?: string | null }} who
 */
export async function purgeExpired(hotelId, { userId = null } = {}) {
  const due = await retentionDue(hotelId);
  for (const row of due) {
    await writeWithEvents(async (tx, stage) => {
      await tx.clinicPatient.update({ where: { id: row.id }, data: { clinicalSealed: null, purgedAt: new Date() } });
      await tx.clinicNote.updateMany({ where: { hotelId, patientId: row.id, purgedAt: null }, data: { sealed: '', purgedAt: new Date() } });
      await logAccess(tx, { hotelId, patientId: row.id, action: 'PURGE', userId, detail: `saklama bitişi ${row.retentionUntil}` });
      await recordAudit(tx, { hotelId, entity: 'ClinicPatient', entityId: row.id, action: 'UPDATE', before: { clinical: 'şifreli' }, after: { clinical: 'imha edildi', retentionUntil: row.retentionUntil } });
      await stageClinicChange(stage, hotelId, 'CLINICAL', row.id);
    });
  }
  return { purged: due.length };
}
