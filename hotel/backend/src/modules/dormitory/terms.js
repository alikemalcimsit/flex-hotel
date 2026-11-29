import { currentActor } from '@hotelos/core';
import { DORM_ENROLLMENT_FILTERS } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertDormitory, dayDate, decodeKeyCursor, encodeKeyCursor, isoOfDate, money, prisma, stageDormChange } from './shared.js';

/**
 * Kayıt dönemleri (modül 65): tarih aralığı (bitiş = ayrılış günü), pansiyon, varsayılan taksit planı ve yatak tipine
 * göre dönem ücreti. Ücret ve plan yalnız YENİ kayıtlara uygulanır (açılmış kaydın tutarı rezervasyonundadır). Kaydı
 * olan dönemin tarihleri ve pansiyonu değişmez.
 */

const LIVE_STATUSES = DORM_ENROLLMENT_FILTERS.ACTIVE;

const TERM_SELECT = {
  id: true,
  name: true,
  startDate: true,
  endDate: true,
  boardType: true,
  installmentCount: true,
  firstDueDate: true,
  intervalMonths: true,
  status: true,
  updatedAt: true,
  fees: { select: { roomTypeId: true, amount: true, roomType: { select: { name: true, code: true } } }, orderBy: { roomType: { code: 'asc' } } },
  _count: { select: { enrollments: { where: { reservation: { status: { in: [...LIVE_STATUSES] } } } } } },
};

/** @param {any} row */
function toTermDto(row) {
  return {
    id: row.id,
    name: row.name,
    startDate: isoOfDate(row.startDate),
    endDate: isoOfDate(row.endDate),
    boardType: row.boardType,
    installmentCount: row.installmentCount,
    firstDueDate: isoOfDate(row.firstDueDate),
    intervalMonths: row.intervalMonths,
    status: row.status,
    fees: row.fees.map((fee) => ({ roomTypeId: fee.roomTypeId, roomTypeName: fee.roomType.name, roomTypeCode: fee.roomType.code, amount: money(fee.amount) })),
    activeEnrollments: row._count.enrollments,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Dönemler (en yeni başlangıç önce).
 * @param {string} hotelId @param {{ status?: string, cursor?: string, limit: number }} query
 */
export async function listTerms(hotelId, { status, cursor, limit }) {
  await assertDormitory(hotelId);
  const after = decodeKeyCursor(cursor);
  const and = [{ hotelId }];
  if (status) and.push({ status });
  if (after) {
    const at = dayDate(after.key);
    and.push({ OR: [{ startDate: { lt: at } }, { startDate: at, id: { lt: after.id } }] });
  }
  const rows = await prisma.dormTerm.findMany({ where: { AND: and }, select: TERM_SELECT, orderBy: [{ startDate: 'desc' }, { id: 'desc' }], take: limit + 1 });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map(toTermDto), nextCursor: rows.length > limit && last ? encodeKeyCursor(isoOfDate(last.startDate), last.id) : null };
}

/** @param {string} hotelId @param {string} termId */
export async function getTerm(hotelId, termId) {
  await assertDormitory(hotelId);
  const row = await prisma.dormTerm.findFirst({ where: { id: termId, hotelId }, select: TERM_SELECT });
  if (!row) throw new NotFoundError('Dönem bulunamadı');
  return toTermDto(row);
}

/** Ücretlerdeki yatak tipleri otelde (silinmemiş) olmalı. */
async function assertRoomTypes(tx, hotelId, fees) {
  const ids = fees.map((fee) => fee.roomTypeId);
  const found = await tx.roomType.findMany({ where: { id: { in: ids }, hotelId }, select: { id: true } });
  if (found.length !== new Set(ids).size) throw new ValidationError('Ücret girilen yatak tiplerinden biri bulunamadı', { field: 'fees' });
}

/** @param {any} term */
const termSnapshot = (term) => ({
  name: term.name,
  startDate: term.startDate,
  endDate: term.endDate,
  boardType: term.boardType,
  installmentCount: term.installmentCount,
  firstDueDate: term.firstDueDate,
  intervalMonths: term.intervalMonths,
  fees: term.fees.map((fee) => ({ roomTypeId: fee.roomTypeId, amount: String(fee.amount) })),
});

/** @param {string} hotelId @param {any} input `dormTermCreateSchema` çıktısı */
export async function createTerm(hotelId, input) {
  await assertDormitory(hotelId);
  const actor = currentActor();
  const id = await writeWithEvents(async (tx, stage) => {
    await assertRoomTypes(tx, hotelId, input.fees);
    const term = await tx.dormTerm.create({
      data: {
        hotelId,
        name: input.name,
        startDate: dayDate(input.startDate),
        endDate: dayDate(input.endDate),
        boardType: input.boardType,
        installmentCount: input.installmentCount,
        firstDueDate: dayDate(input.firstDueDate),
        intervalMonths: input.intervalMonths,
        createdBy: actor,
        fees: { create: input.fees.map((fee) => ({ roomTypeId: fee.roomTypeId, amount: fee.amount })) },
      },
    });
    await recordAudit(tx, { hotelId, entity: 'DormTerm', entityId: term.id, action: 'CREATE', after: termSnapshot({ ...input }) });
    await stageDormChange(stage, hotelId, 'TERM', term.id);
    return term.id;
  });
  return getTerm(hotelId, id);
}

/**
 * Dönemi düzenler. Kaydı (iptal dışında) olan dönemde tarih ve pansiyon değişmez; ücret ve plan yeni kayıtlara uygulanır.
 * @param {string} hotelId @param {string} termId @param {any} input
 */
export async function updateTerm(hotelId, termId, input) {
  await assertDormitory(hotelId);
  const { expectedUpdatedAt, fees, ...data } = input;
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.dormTerm.findFirst({ where: { id: termId, hotelId }, include: { fees: true } });
    if (!before) throw new NotFoundError('Dönem bulunamadı');
    const changesStay = data.startDate !== isoOfDate(before.startDate) || data.endDate !== isoOfDate(before.endDate) || data.boardType !== before.boardType;
    if (changesStay) {
      const used = await tx.dormEnrollment.count({ where: { termId, reservation: { status: { notIn: ['CANCELLED', 'NO_SHOW'] } } } });
      if (used > 0) {
        throw new ConflictError(`Bu dönemde ${used} kayıt var; tarih ve pansiyon değiştirilemez (kayıtların konaklaması bunlara göre açıldı).`, 'TERM_IN_USE', { field: 'startDate' });
      }
    }
    await assertRoomTypes(tx, hotelId, fees);
    await updateWithVersionCheck(
      tx,
      'dormTerm',
      { id: termId, hotelId },
      expectedUpdatedAt,
      {
        name: data.name,
        startDate: dayDate(data.startDate),
        endDate: dayDate(data.endDate),
        boardType: data.boardType,
        installmentCount: data.installmentCount,
        firstDueDate: dayDate(data.firstDueDate),
        intervalMonths: data.intervalMonths,
      },
      'Dönem bulunamadı',
    );
    await tx.dormTermFee.deleteMany({ where: { termId } });
    await tx.dormTermFee.createMany({ data: fees.map((fee) => ({ termId, roomTypeId: fee.roomTypeId, amount: fee.amount })) });
    await recordAudit(tx, { hotelId, entity: 'DormTerm', entityId: termId, action: 'UPDATE', before: termSnapshot(before), after: termSnapshot({ ...data, fees }) });
    await stageDormChange(stage, hotelId, 'TERM', termId);
  });
  return getTerm(hotelId, termId);
}

/**
 * Kayıt açık / kapalı (kapalı dönemde yeni kayıt açılmaz; var olanlar sürer).
 * @param {string} hotelId @param {string} termId @param {{ status: string, expectedUpdatedAt: Date }} input
 */
export async function setTermStatus(hotelId, termId, { status, expectedUpdatedAt }) {
  await assertDormitory(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.dormTerm.findFirst({ where: { id: termId, hotelId }, select: { status: true } });
    if (!before) throw new NotFoundError('Dönem bulunamadı');
    await updateWithVersionCheck(tx, 'dormTerm', { id: termId, hotelId }, expectedUpdatedAt, { status }, 'Dönem bulunamadı');
    await recordAudit(tx, { hotelId, entity: 'DormTerm', entityId: termId, action: 'UPDATE', before: { status: before.status }, after: { status } });
    await stageDormChange(stage, hotelId, 'TERM', termId);
  });
  return getTerm(hotelId, termId);
}
