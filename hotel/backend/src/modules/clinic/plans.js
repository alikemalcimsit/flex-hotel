import { currentActor } from '@hotelos/core';
import {
  CLINIC_PLAN_STATUS_LABELS,
  CLINIC_SESSION_STATUS_LABELS,
  CLINIC_TRANSFER_DIRECTION_LABELS,
  CLINIC_TRANSFER_STATUS_LABELS,
  addClinicDays,
  createReservationSchema,
  depositFor,
  depositStatus,
  planPricing,
  sessionAmounts,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { createReservation } from '../reservations/service.js';
import {
  accountSummary,
  assertClinic,
  clinicContext,
  dayDate,
  ensureAccount,
  fullName,
  grossOf,
  iso,
  isoDay,
  loadClinicSettings,
  lockClinicRows,
  money,
  nextClinicNumber,
  postClinicCharge,
  prisma,
  sameVersion,
  stageClinicChange,
  wallParts,
  wallToUtc,
} from './shared.js';

/**
 * Tedavi planı ve seans takibi (modül 68).
 *
 * **Akış:** taslak (kalemler: hizmet × seans × birim fiyat, indirim, depozito yüzdesi) → **teklif** (geçerlilik günü;
 * kalemler kilitlenir, düzenlenirse taslağa döner) → **kabul** (seanslar açılır, planın hesabı = çekirdekte odasız
 * rezervasyon açılır) → **depozito** çekirdeğin ödeme ucuyla (17) hesaba → **seanslar** (randevuyla ya da elle "yapıldı");
 * her seansın bedeli planın hesabının folyosuna (seans tutarları toplamı teklifle kuruşu kuruşuna aynı) → son seansta plan
 * tamamlanır → bakiye kapanınca folyo kapanır, fatura taslağı çekirdekten (16).
 *
 * İlk seans **depozito alınmadan yapılamaz** (409 `DEPOSIT_REQUIRED`); depozito yüzdesi 0 ise koşul yok.
 *
 * **Sağlık turizmi:** plana konaklama (çekirdeğin rezervasyonu: kendi otel / anlaşmalı otel oda tipi), transferler (fiyatlıysa
 * yapılınca planın hesabına) ve tercüman notu bağlanır.
 */

const PLAN_SELECT = Object.freeze({
  id: true,
  patientId: true,
  doctorId: true,
  code: true,
  title: true,
  status: true,
  discountPct: true,
  depositPct: true,
  subtotal: true,
  total: true,
  depositAmount: true,
  validUntil: true,
  quotedAt: true,
  acceptedAt: true,
  acceptedBy: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  stayReservationId: true,
  interpreterLanguage: true,
  interpreterNote: true,
  note: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  patient: { select: { fileNo: true, isTourist: true, guest: { select: { firstName: true, lastName: true } } } },
  doctor: { select: { name: true, title: true } },
  account: { select: { id: true, reservationId: true } },
  _count: { select: { sessions: true } },
});

/** @param {any} row */
const planListItem = (row) => ({
  id: row.id,
  code: row.code,
  title: row.title,
  status: row.status,
  statusLabel: CLINIC_PLAN_STATUS_LABELS[row.status],
  patientId: row.patientId,
  patientName: fullName(row.patient.guest),
  fileNo: row.patient.fileNo,
  isTourist: row.patient.isTourist,
  doctorId: row.doctorId,
  doctorName: row.doctor ? [row.doctor.title, row.doctor.name].filter(Boolean).join(' ') : null,
  discountPct: Number(row.discountPct).toFixed(2),
  depositPct: Number(row.depositPct).toFixed(2),
  subtotal: money(row.subtotal),
  total: money(row.total),
  depositAmount: money(row.depositAmount),
  validUntil: isoDay(row.validUntil),
  quotedAt: iso(row.quotedAt),
  acceptedAt: iso(row.acceptedAt),
  acceptedBy: row.acceptedBy,
  completedAt: iso(row.completedAt),
  cancelledAt: iso(row.cancelledAt),
  cancelReason: row.cancelReason,
  stayReservationId: row.stayReservationId,
  interpreterLanguage: row.interpreterLanguage,
  interpreterNote: row.interpreterNote,
  note: row.note,
  createdBy: row.createdBy,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
  accountReservationId: row.account?.reservationId ?? null,
});

const STATUS_FILTER = Object.freeze({ OPEN: { in: ['DRAFT', 'QUOTED', 'ACCEPTED'] } });

/** @param {string} hotelId @param {{ status: string, patientId?: string, search?: string, page: number, pageSize: number }} query */
export async function listPlans(hotelId, query) {
  await assertClinic(hotelId);
  const term = query.search?.trim();
  const where = {
    hotelId,
    ...(query.status === 'ALL' ? {} : { status: STATUS_FILTER[query.status] ?? query.status }),
    ...(query.patientId ? { patientId: query.patientId } : {}),
    ...(term ? { OR: [{ code: { contains: term, mode: 'insensitive' } }, { title: { contains: term, mode: 'insensitive' } }, { patient: { guest: { lastName: { contains: term, mode: 'insensitive' } } } }, { patient: { fileNo: { contains: term, mode: 'insensitive' } } }] } : {}),
  };
  const { skip, take } = toSkipTake(query);
  const [rows, total] = await Promise.all([
    prisma.clinicPlan.findMany({ where: /** @type {any} */ (where), select: PLAN_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip, take }),
    prisma.clinicPlan.count({ where: /** @type {any} */ (where) }),
  ]);
  const done = rows.length ? await prisma.clinicSession.groupBy({ by: ['planId', 'status'], where: { planId: { in: rows.map((row) => row.id) } }, _count: { _all: true } }) : [];
  return buildPage(
    rows.map((row) => {
      const of = (status) => done.find((group) => group.planId === row.id && group.status === status)?._count._all ?? 0;
      return { ...planListItem(row), progress: { done: of('DONE'), total: row._count.sessions - of('CANCELLED') } };
    }),
    total,
    query,
  );
}

/**
 * Plan: kalemler, seanslar (randevusuyla), transferler, hesap (folyo bakiyesi, alınan, depozito durumu), konaklama.
 * @param {string} hotelId @param {string} id
 */
export async function getPlan(hotelId, id) {
  await assertClinic(hotelId);
  const { timezone } = await clinicContext(hotelId);
  const row = await prisma.clinicPlan.findFirst({ where: { id, hotelId }, select: PLAN_SELECT });
  if (!row) throw new NotFoundError('Tedavi planı bulunamadı');
  const [items, sessions, transfers, stay] = await Promise.all([
    prisma.clinicPlanItem.findMany({ where: { planId: id }, orderBy: { sortOrder: 'asc' }, select: { id: true, serviceId: true, description: true, sessions: true, unitPrice: true, taxCategory: true } }),
    prisma.clinicSession.findMany({
      where: { planId: id },
      orderBy: [{ item: { sortOrder: 'asc' } }, { number: 'asc' }],
      select: { id: true, itemId: true, number: true, status: true, amount: true, doneAt: true, doneBy: true, folioItemId: true, appointments: { where: { status: { notIn: ['CANCELLED', 'NO_SHOW'] } }, orderBy: { startsAt: 'desc' }, take: 1, select: { id: true, startsAt: true, status: true, doctor: { select: { name: true, title: true } } } } },
    }),
    prisma.clinicTransfer.findMany({ where: { planId: id }, orderBy: { at: 'asc' } }),
    row.stayReservationId ? prisma.reservation.findFirst({ where: { id: row.stayReservationId, hotelId }, select: { id: true, confirmationCode: true, status: true, checkIn: true, checkOut: true, totalPrice: true, roomType: { select: { name: true } }, room: { select: { number: true } } } }) : null,
  ]);
  const account = row.account ? await accountSummary(prisma, hotelId, row.account.reservationId) : null;
  const itemOf = new Map(items.map((item) => [item.id, item]));
  return {
    ...planListItem(row),
    items: items.map((item) => ({ id: item.id, serviceId: item.serviceId, description: item.description, sessions: item.sessions, unitPrice: money(item.unitPrice), taxCategory: item.taxCategory })),
    sessions: sessions.map((session) => {
      const appointment = session.appointments[0];
      return {
        id: session.id,
        itemId: session.itemId,
        label: `${itemOf.get(session.itemId)?.description ?? ''} ${session.number}/${itemOf.get(session.itemId)?.sessions ?? ''}`.trim(),
        number: session.number,
        status: session.status,
        statusLabel: CLINIC_SESSION_STATUS_LABELS[session.status],
        amount: money(session.amount),
        doneAt: iso(session.doneAt),
        doneBy: session.doneBy,
        charged: Boolean(session.folioItemId),
        appointment: appointment ? { id: appointment.id, startsAt: iso(appointment.startsAt), wall: wallParts(appointment.startsAt, timezone).wall, status: appointment.status, doctor: [appointment.doctor.title, appointment.doctor.name].filter(Boolean).join(' ') } : null,
      };
    }),
    progress: { done: sessions.filter((session) => session.status === 'DONE').length, total: sessions.filter((session) => session.status !== 'CANCELLED').length },
    transfers: transfers.map((transfer) => transferView(transfer, timezone)),
    stay: stay ? { id: stay.id, confirmationCode: stay.confirmationCode, status: stay.status, checkIn: isoDay(stay.checkIn), checkOut: isoDay(stay.checkOut), total: money(stay.totalPrice), roomType: stay.roomType?.name ?? null, room: stay.room?.number ?? null } : null,
    account,
    deposit: account ? depositStatus({ depositAmount: money(row.depositAmount), paid: account.payments }) : { due: money(row.depositAmount), satisfied: Number(row.depositAmount) === 0 },
  };
}

/** @param {any} row @param {string} timezone */
const transferView = (row, timezone) => ({
  id: row.id,
  direction: row.direction,
  directionLabel: CLINIC_TRANSFER_DIRECTION_LABELS[row.direction],
  at: iso(row.at),
  wall: wallParts(row.at, timezone).wall,
  fromPlace: row.fromPlace,
  toPlace: row.toPlace,
  flightNo: row.flightNo,
  price: money(row.price),
  status: row.status,
  statusLabel: CLINIC_TRANSFER_STATUS_LABELS[row.status],
  note: row.note,
  charged: Boolean(row.folioItemId),
});

/**
 * Kalemlerden planın tutarları: indirimli esas toplam, vergili toplam (seans seans folyonun vergi motoruyla), depozito.
 * @param {Array<{ unitPrice: string, sessions: number, taxCategory: string }>} items @param {string} discountPct @param {string} depositPct @param {any[]} taxes
 */
export function planAmounts(items, discountPct, depositPct, taxes) {
  const { subtotal } = planPricing({ items, discountPct });
  let totalCents = 0;
  for (const item of items) {
    for (const amount of sessionAmounts({ ...item, discountPct })) totalCents += Math.round(Number(grossOf(amount, item.taxCategory, taxes)) * 100);
  }
  const total = (totalCents / 100).toFixed(2);
  return { subtotal, total, depositAmount: depositFor(total, depositPct) };
}

/** @param {any} tx @param {string} hotelId @param {any} input */
async function assertPlanRefs(tx, hotelId, input) {
  const [patient, doctor] = await Promise.all([
    tx.clinicPatient.findFirst({ where: { id: input.patientId, hotelId }, select: { id: true } }),
    input.doctorId ? tx.clinicDoctor.findFirst({ where: { id: input.doctorId, hotelId }, select: { id: true } }) : true,
  ]);
  if (!patient) throw new ValidationError('Hasta bulunamadı', { field: 'patientId' });
  if (!doctor) throw new ValidationError('Hekim bulunamadı', { field: 'doctorId' });
  const serviceIds = input.items.map((item) => item.serviceId).filter(Boolean);
  if (serviceIds.length) {
    const found = await tx.clinicService.count({ where: { hotelId, id: { in: [...new Set(serviceIds)] } } });
    if (found !== new Set(serviceIds).size) throw new ValidationError('Kalemdeki hizmet bulunamadı', { field: 'items' });
  }
}

/** @param {string} hotelId @param {string} planId @param {any[]} items */
const itemRows = (hotelId, planId, items) => items.map((item, index) => ({ hotelId, planId, serviceId: item.serviceId ?? null, description: item.description, sessions: item.sessions, unitPrice: item.unitPrice, taxCategory: item.taxCategory, sortOrder: index }));

/** @param {string} hotelId @param {any} input `clinicPlanSchema` */
export async function createPlan(hotelId, input) {
  await assertClinic(hotelId);
  const [{ taxes, today }, settings] = await Promise.all([clinicContext(hotelId), loadClinicSettings(prisma, hotelId)]);
  const depositPct = input.depositPct ?? settings.depositPct;
  const amounts = planAmounts(input.items, input.discountPct, depositPct, taxes);
  const actor = currentActor();
  const year = Number(today.slice(0, 4));
  const id = await writeWithEvents(async (tx, stage) => {
    await assertPlanRefs(tx, hotelId, input);
    const code = `TP-${year}-${String(await nextClinicNumber(tx, hotelId, 'PLAN', year)).padStart(4, '0')}`;
    const row = await tx.clinicPlan.create({
      data: { hotelId, patientId: input.patientId, doctorId: input.doctorId ?? null, code, title: input.title, discountPct: input.discountPct, depositPct, ...amounts, note: input.note ?? null, createdBy: actor },
      select: { id: true },
    });
    await tx.clinicPlanItem.createMany({ data: itemRows(hotelId, row.id, input.items) });
    await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: row.id, action: 'CREATE', after: { code, title: input.title, items: input.items.length, discountPct: input.discountPct, depositPct, ...amounts } });
    await stageClinicChange(stage, hotelId, 'PLAN', row.id);
    return row.id;
  });
  return getPlan(hotelId, id);
}

/**
 * Taslak ya da teklif düzenlenir (teklifteki plan düzenlenince taslağa döner; yeniden teklif verilir). Kabul edilmiş plan
 * değişmez (yeni plan açılır).
 * @param {string} hotelId @param {string} id @param {any} input
 */
export async function updatePlan(hotelId, id, input) {
  await assertClinic(hotelId);
  const [{ taxes }, settings] = await Promise.all([clinicContext(hotelId), loadClinicSettings(prisma, hotelId)]);
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPlan', hotelId, [id])).has(id)) throw new NotFoundError('Tedavi planı bulunamadı');
    const before = await tx.clinicPlan.findFirst({ where: { id }, select: { patientId: true, status: true, updatedAt: true, total: true } });
    if (input.expectedUpdatedAt && !sameVersion(before.updatedAt, input.expectedUpdatedAt)) throw new StaleWriteError();
    if (!['DRAFT', 'QUOTED'].includes(before.status)) throw new ConflictError('Kabul edilmiş / kapanmış plan değiştirilemez; gerekiyorsa yeni plan açın.', 'PLAN_LOCKED');
    if (input.patientId !== before.patientId) throw new ValidationError('Planın hastası değiştirilemez', { field: 'patientId' });
    await assertPlanRefs(tx, hotelId, input);
    const depositPct = input.depositPct ?? settings.depositPct;
    const amounts = planAmounts(input.items, input.discountPct, depositPct, taxes);
    await tx.clinicPlanItem.deleteMany({ where: { planId: id } });
    await tx.clinicPlanItem.createMany({ data: itemRows(hotelId, id, input.items) });
    await tx.clinicPlan.update({ where: { id }, data: { doctorId: input.doctorId ?? null, title: input.title, discountPct: input.discountPct, depositPct, ...amounts, note: input.note ?? null, status: 'DRAFT', quotedAt: null, validUntil: null } });
    await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: id, action: 'UPDATE', before: { status: before.status, total: money(before.total) }, after: { status: 'DRAFT', items: input.items.length, ...amounts } });
    await stageClinicChange(stage, hotelId, 'PLAN', id);
  });
  return getPlan(hotelId, id);
}

/** Teklif: geçerlilik ayardaki gün kadar. @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date }} input */
export async function quotePlan(hotelId, id, { expectedUpdatedAt }) {
  await assertClinic(hotelId);
  const [{ today }, settings] = await Promise.all([clinicContext(hotelId), loadClinicSettings(prisma, hotelId)]);
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPlan', hotelId, [id])).has(id)) throw new NotFoundError('Tedavi planı bulunamadı');
    const plan = await tx.clinicPlan.findFirst({ where: { id }, select: { status: true, updatedAt: true } });
    if (!sameVersion(plan.updatedAt, expectedUpdatedAt)) throw new StaleWriteError();
    if (!['DRAFT', 'QUOTED'].includes(plan.status)) throw new ConflictError('Yalnız taslak plan teklif edilir', 'PLAN_LOCKED');
    const validUntil = addClinicDays(today, settings.quoteValidDays);
    await tx.clinicPlan.update({ where: { id }, data: { status: 'QUOTED', quotedAt: new Date(), validUntil: dayDate(validUntil) } });
    await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: id, action: 'UPDATE', before: { status: plan.status }, after: { status: 'QUOTED', validUntil } });
    await stageClinicChange(stage, hotelId, 'PLAN', id);
  });
  return getPlan(hotelId, id);
}

/**
 * Kabul: teklif geçerliyse seanslar açılır (kalem × seans; tutarlar indirimli, kuruş farkı son seansta), sonra planın hesabı
 * (çekirdekte odasız rezervasyon) açılır — depozito o hesaba alınır.
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date }} input
 */
export async function acceptPlan(hotelId, id, { expectedUpdatedAt }) {
  await assertClinic(hotelId);
  const { today } = await clinicContext(hotelId);
  const actor = currentActor();
  const patientId = await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPlan', hotelId, [id])).has(id)) throw new NotFoundError('Tedavi planı bulunamadı');
    const plan = await tx.clinicPlan.findFirst({ where: { id }, select: { patientId: true, status: true, updatedAt: true, validUntil: true, discountPct: true, items: { orderBy: { sortOrder: 'asc' } } } });
    if (!sameVersion(plan.updatedAt, expectedUpdatedAt)) throw new StaleWriteError();
    if (plan.status !== 'QUOTED') throw new ConflictError('Yalnız teklif verilmiş plan kabul edilir (önce "Teklif ver")', 'PLAN_NOT_QUOTED');
    if (plan.validUntil && isoDay(plan.validUntil) < today) throw new ConflictError(`Teklifin geçerliliği ${isoDay(plan.validUntil)} tarihinde bitti; yeniden teklif verin.`, 'QUOTE_EXPIRED');
    const rows = plan.items.flatMap((item) => sessionAmounts({ unitPrice: money(item.unitPrice), sessions: item.sessions, discountPct: Number(plan.discountPct) }).map((amount, index) => ({ hotelId, planId: id, itemId: item.id, number: index + 1, amount })));
    await tx.clinicSession.createMany({ data: rows });
    await tx.clinicPlan.update({ where: { id }, data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: id, action: 'UPDATE', before: { status: 'QUOTED' }, after: { status: 'ACCEPTED', sessions: rows.length } });
    await stageClinicChange(stage, hotelId, 'PLAN', id);
    return plan.patientId;
  });
  await ensureAccount(hotelId, { patientId, planId: id, label: 'tedavi planı' });
  return getPlan(hotelId, id);
}

/** Kabul edilmiş planın hesabı açılamadıysa (ör. ağ) yeniden dener. @param {string} hotelId @param {string} id */
export async function openPlanAccount(hotelId, id) {
  await assertClinic(hotelId);
  const plan = await prisma.clinicPlan.findFirst({ where: { id, hotelId }, select: { patientId: true, status: true } });
  if (!plan) throw new NotFoundError('Tedavi planı bulunamadı');
  if (!['ACCEPTED', 'COMPLETED'].includes(plan.status)) throw new ConflictError('Hesap plan kabul edilince açılır', 'PLAN_NOT_ACCEPTED');
  await ensureAccount(hotelId, { patientId: plan.patientId, planId: id, label: 'tedavi planı' });
  return getPlan(hotelId, id);
}

/**
 * İptal: bekleyen seanslar iptal, seansların gelmemiş randevuları iptal; yapılmış seansların bedeli folyoda kalır (iade /
 * düzeltme çekirdeğin folyo ve ödeme ekranından). Hastası gelmiş ya da muayenede olan randevu varsa iptal edilmez.
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date, reason: string }} input
 */
export async function cancelPlan(hotelId, id, { expectedUpdatedAt, reason }) {
  await assertClinic(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    if (!(await lockClinicRows(tx, 'ClinicPlan', hotelId, [id])).has(id)) throw new NotFoundError('Tedavi planı bulunamadı');
    const plan = await tx.clinicPlan.findFirst({ where: { id }, select: { status: true, updatedAt: true } });
    if (!sameVersion(plan.updatedAt, expectedUpdatedAt)) throw new StaleWriteError();
    if (['COMPLETED', 'CANCELLED'].includes(plan.status)) throw new ConflictError('Plan zaten kapanmış', 'PLAN_LOCKED');
    const inside = await tx.clinicAppointment.count({ where: { hotelId, session: { planId: id }, status: { in: ['ARRIVED', 'IN_PROGRESS'] } } });
    if (inside) throw new ConflictError('Planın bir seansında hasta şu an klinikte; önce randevuyu tamamlayın.', 'PLAN_IN_USE');
    const now = new Date();
    const cancelled = await tx.clinicAppointment.updateMany({ where: { hotelId, session: { planId: id }, status: { in: ['PLANNED', 'CONFIRMED'] } }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: `Plan iptal: ${reason}`.slice(0, 300), statusBy: actor } });
    await tx.clinicSession.updateMany({ where: { planId: id, status: 'PLANNED' }, data: { status: 'CANCELLED' } });
    await tx.clinicPlan.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason } });
    await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: id, action: 'UPDATE', before: { status: plan.status }, after: { status: 'CANCELLED', reason, cancelledAppointments: cancelled.count } });
    await stageClinicChange(stage, hotelId, 'PLAN', id);
  });
  return getPlan(hotelId, id);
}

/**
 * Seansı "yapıldı" yapar ve bedelini planın hesabının folyosuna yazar (çağıranın transaction'ında). Depozito alınmadan
 * yapılamaz. Kalemin kaynak anahtarı seansın kimliğiyle: iki kez yazılmaz.
 * @param {any} tx @param {Function} stage
 * @param {{ hotelId: string, session: { id: string, planId: string, number: number, amount: any, item: { description: string, sessions: number, taxCategory: string }, plan: { code: string } }, reservationId: string, today: string, actor: string }} input
 * @returns {Promise<string | null>} folyo kalemi
 */
export async function completeSessionInTx(tx, stage, { hotelId, session, reservationId, today, actor }) {
  const plan = await tx.clinicPlan.findFirst({ where: { id: session.planId, hotelId }, select: { status: true, depositAmount: true } });
  if (plan.status !== 'ACCEPTED') throw new ConflictError('Plan kabul edilmiş (tedavide) değil; seans işlenemez', 'PLAN_NOT_ACCEPTED');
  const summary = await accountSummary(tx, hotelId, reservationId);
  const deposit = depositStatus({ depositAmount: money(plan.depositAmount), paid: summary.payments });
  if (!deposit.satisfied) throw new ConflictError(`Depozito alınmadan seans yapılamaz: kalan depozito ${deposit.due}. Plan → "Depozito al".`, 'DEPOSIT_REQUIRED', { due: deposit.due });
  const folioItemId = await postClinicCharge(tx, stage, hotelId, {
    reservationId,
    description: `${session.plan.code} · ${session.item.description} (seans ${session.number}/${session.item.sessions})`,
    amount: money(session.amount),
    taxCategory: session.item.taxCategory,
    serviceDate: today,
    sourceKey: `clinic-session:${session.id}`,
  });
  await tx.clinicSession.update({ where: { id: session.id }, data: { status: 'DONE', doneAt: new Date(), doneBy: actor, folioItemId } });
  await recordAudit(tx, { hotelId, entity: 'ClinicSession', entityId: session.id, action: 'UPDATE', before: { status: 'PLANNED' }, after: { status: 'DONE', amount: money(session.amount), folioItemId } });
  return folioItemId;
}

/** Bekleyen seansı kalmayan kabul edilmiş plan tamamlanır. @param {any} tx @param {Function} stage @param {string} hotelId @param {string} planId */
export async function refreshPlanCompletion(tx, stage, hotelId, planId) {
  const [plan, open] = await Promise.all([tx.clinicPlan.findFirst({ where: { id: planId, hotelId }, select: { status: true } }), tx.clinicSession.count({ where: { planId, status: 'PLANNED' } })]);
  if (plan?.status !== 'ACCEPTED' || open > 0) return;
  await tx.clinicPlan.update({ where: { id: planId }, data: { status: 'COMPLETED', completedAt: new Date() } });
  await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: planId, action: 'UPDATE', before: { status: 'ACCEPTED' }, after: { status: 'COMPLETED' } });
  await stageClinicChange(stage, hotelId, 'PLAN', planId);
}

/**
 * Seansı randevusuz "yapıldı" yapar (ör. randevu kâğıtta kaldı). Seansın açık randevusu varsa randevudan tamamlanır.
 * @param {string} hotelId @param {string} sessionId
 */
export async function completeSession(hotelId, sessionId) {
  await assertClinic(hotelId);
  const { today } = await clinicContext(hotelId);
  const seed = await prisma.clinicSession.findFirst({ where: { id: sessionId, hotelId }, select: { planId: true, plan: { select: { patientId: true, status: true } } } });
  if (!seed) throw new NotFoundError('Seans bulunamadı');
  if (seed.plan.status !== 'ACCEPTED') throw new ConflictError('Plan kabul edilmiş (tedavide) değil; seans işlenemez', 'PLAN_NOT_ACCEPTED');
  const account = await ensureAccount(hotelId, { patientId: seed.plan.patientId, planId: seed.planId, label: 'tedavi planı' });
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    await lockClinicRows(tx, 'ClinicPlan', hotelId, [seed.planId]);
    const session = await tx.clinicSession.findFirst({ where: { id: sessionId }, select: { id: true, planId: true, number: true, status: true, amount: true, item: { select: { description: true, sessions: true, taxCategory: true } }, plan: { select: { code: true } } } });
    if (session.status !== 'PLANNED') throw new ConflictError('Seans zaten yapılmış ya da iptal', 'SESSION_CLOSED');
    const open = await tx.clinicAppointment.findFirst({ where: { hotelId, sessionId, status: { in: ['PLANNED', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS'] } }, select: { id: true } });
    if (open) throw new ConflictError('Seansın açık randevusu var; randevuyu "Tamamlandı" yapın.', 'SESSION_BOOKED');
    await completeSessionInTx(tx, stage, { hotelId, session, reservationId: account.reservationId, today, actor });
    await refreshPlanCompletion(tx, stage, hotelId, seed.planId);
    await stageClinicChange(stage, hotelId, 'SESSION', sessionId);
  });
  return getPlan(hotelId, seed.planId);
}

/* ══════════════════ Sağlık turizmi ══════════════════ */

/**
 * Plana konaklama (çekirdeğin rezervasyonu: hasta kartıyla, seçilen oda tipinde — kendi otel ya da anlaşmalı otel için
 * tanımlanmış tip), transferler ve tercüman. Konaklama bir kez bağlanır (değişiklik çekirdeğin rezervasyon ekranından).
 * @param {string} hotelId @param {string} id @param {any} input `clinicTourismSchema`
 */
export async function addTourism(hotelId, id, input) {
  await assertClinic(hotelId);
  const { timezone } = await clinicContext(hotelId);
  const plan = await prisma.clinicPlan.findFirst({ where: { id, hotelId }, select: { status: true, code: true, stayReservationId: true, patient: { select: { id: true, guestId: true } } } });
  if (!plan) throw new NotFoundError('Tedavi planı bulunamadı');
  if (plan.status === 'CANCELLED') throw new ConflictError('İptal edilmiş plana paket eklenmez', 'PLAN_LOCKED');
  if (input.stay && plan.stayReservationId) throw new ConflictError('Planın konaklaması zaten var; değişiklik rezervasyon ekranından yapılır.', 'STAY_EXISTS');
  const actor = currentActor();
  let stayId = null;
  if (input.stay) {
    const manual = input.stay.manualTotal !== null && input.stay.manualTotal !== undefined;
    const reservation = createReservationSchema.parse({
      guestId: plan.patient.guestId,
      roomTypeId: input.stay.roomTypeId,
      roomId: input.stay.roomId ?? null,
      adults: input.stay.adults,
      children: 0,
      boardType: 'RO',
      checkIn: input.stay.checkIn,
      checkOut: input.stay.checkOut,
      status: 'CONFIRMED',
      source: 'UI',
      requestId: input.requestId,
      notes: `Sağlık turizmi · ${plan.code}${input.interpreterLanguage ? ` · tercüman: ${input.interpreterLanguage}` : ''}`.slice(0, 1000),
      // Tedavi paketinin konaklaması 0 fiyatla da açılabilir; "ücretsiz oda" değildir.
      marketSegment: 'OTHER',
      ...(manual ? { manualTotal: input.stay.manualTotal, priceNote: input.stay.priceNote } : {}),
    });
    const result = await createReservation(hotelId, reservation, {
      canOverridePrice: manual,
      approvalAllowed: false,
      assignReason: 'Sağlık turizmi paketi',
      onCreated: async (tx, stage, reservationId) => {
        if (!(await lockClinicRows(tx, 'ClinicPlan', hotelId, [id])).has(id)) throw new NotFoundError('Tedavi planı bulunamadı');
        const current = await tx.clinicPlan.findFirst({ where: { id }, select: { stayReservationId: true } });
        if (current.stayReservationId) throw new ConflictError('Planın konaklaması az önce bağlandı', 'STAY_EXISTS');
        await tx.clinicPlan.update({ where: { id }, data: { stayReservationId: reservationId } });
        await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: id, action: 'UPDATE', before: { stayReservationId: null }, after: { stayReservationId: reservationId } });
        await stageClinicChange(stage, hotelId, 'PLAN', id);
      },
    });
    if (!result.reservationId) throw new ConflictError('Konaklama açılamadı', 'NOT_CREATED');
    stayId = result.reservationId;
  }
  await writeWithEvents(async (tx, stage) => {
    if (input.transfers.length) {
      await tx.clinicTransfer.createMany({
        data: input.transfers.map((transfer) => ({ hotelId, planId: id, direction: transfer.direction, at: wallToUtc(transfer.at, timezone, 'transfers'), fromPlace: transfer.fromPlace, toPlace: transfer.toPlace, flightNo: transfer.flightNo ?? null, price: transfer.price, note: transfer.note ?? null, createdBy: actor })),
      });
    }
    if (input.interpreterLanguage || input.interpreterNote) {
      await tx.clinicPlan.update({ where: { id }, data: { interpreterLanguage: input.interpreterLanguage ?? undefined, interpreterNote: input.interpreterNote ?? undefined } });
    }
    await tx.clinicPatient.update({ where: { id: plan.patient.id }, data: { isTourist: true, ...(input.interpreterLanguage ? { interpreterLanguage: input.interpreterLanguage } : {}) } });
    await recordAudit(tx, { hotelId, entity: 'ClinicPlan', entityId: id, action: 'UPDATE', after: { tourism: true, stayReservationId: stayId, transfers: input.transfers.length, interpreterLanguage: input.interpreterLanguage ?? null } });
    await stageClinicChange(stage, hotelId, 'TRANSFER', id);
  });
  return getPlan(hotelId, id);
}

/** @param {string} hotelId @param {string} planId @param {any} input `clinicTransferSchema` */
export async function addTransfer(hotelId, planId, input) {
  await assertClinic(hotelId);
  const { timezone } = await clinicContext(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const plan = await tx.clinicPlan.findFirst({ where: { id: planId, hotelId }, select: { status: true } });
    if (!plan) throw new NotFoundError('Tedavi planı bulunamadı');
    if (plan.status === 'CANCELLED') throw new ConflictError('İptal edilmiş plana transfer eklenmez', 'PLAN_LOCKED');
    const row = await tx.clinicTransfer.create({ data: { hotelId, planId, direction: input.direction, at: wallToUtc(input.at, timezone, 'at'), fromPlace: input.fromPlace, toPlace: input.toPlace, flightNo: input.flightNo ?? null, price: input.price, note: input.note ?? null, createdBy: currentActor() }, select: { id: true } });
    await recordAudit(tx, { hotelId, entity: 'ClinicTransfer', entityId: row.id, action: 'CREATE', after: { planId, direction: input.direction, at: input.at, price: input.price } });
    await stageClinicChange(stage, hotelId, 'TRANSFER', planId);
  });
  return getPlan(hotelId, planId);
}

/**
 * Transfer yapıldı (fiyatı varsa planın hesabına) ya da iptal.
 * @param {string} hotelId @param {string} transferId @param {{ status: 'DONE' | 'CANCELLED' }} input
 */
export async function setTransferStatus(hotelId, transferId, { status }) {
  await assertClinic(hotelId);
  const { today, timezone } = await clinicContext(hotelId);
  const seed = await prisma.clinicTransfer.findFirst({ where: { id: transferId, hotelId }, select: { planId: true, price: true, plan: { select: { patientId: true } } } });
  if (!seed) throw new NotFoundError('Transfer bulunamadı');
  const account = status === 'DONE' && Number(seed.price) > 0 ? await ensureAccount(hotelId, { patientId: seed.plan.patientId, planId: seed.planId, label: 'tedavi planı' }) : null;
  try {
    await writeWithEvents(async (tx, stage) => {
      await lockClinicRows(tx, 'ClinicPlan', hotelId, [seed.planId]);
      const row = await tx.clinicTransfer.findFirst({ where: { id: transferId } });
      if (row.status !== 'PLANNED') throw new ConflictError('Transfer zaten kapanmış', 'TRANSFER_CLOSED');
      const folioItemId = account
        ? await postClinicCharge(tx, stage, hotelId, { reservationId: account.reservationId, description: `Transfer · ${row.fromPlace} → ${row.toPlace} (${wallParts(row.at, timezone).wall.replace('T', ' ')})`, amount: money(row.price), taxCategory: 'OTHER', serviceDate: today, sourceKey: `clinic-transfer:${transferId}` })
        : null;
      await tx.clinicTransfer.update({ where: { id: transferId }, data: { status, folioItemId } });
      await recordAudit(tx, { hotelId, entity: 'ClinicTransfer', entityId: transferId, action: 'UPDATE', before: { status: 'PLANNED' }, after: { status, folioItemId } });
      await stageClinicChange(stage, hotelId, 'TRANSFER', seed.planId);
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getPlan(hotelId, seed.planId);
}
