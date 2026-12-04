import { createHash, randomUUID } from 'node:crypto';
import { MIGRATION_BATCH, MIGRATION_ENTITIES, MIGRATION_RESERVATION_BATCH, createReservationSchema, parseMigrationRow } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { checkGuests, guestRowData } from '../data-import/guests.js';
import { createReservation } from '../reservations/service.js';
import { mappingKey, mappingTable } from './mappings.js';

/**
 * Aktarım (modül 69): provada OK çıkan satırlar, önce misafirler sonra rezervasyonlar. Uzun işin partisi olarak çalışır;
 * parti yarıda kesilse de tekrar çalıştırmada çift kayıt açılmaz:
 * - misafir: `MigrationRecord` (proje + kaynak no) aynı transaction'da yazılır;
 * - rezervasyon: istek kimliği kaynak nodan türetilir (`createReservation` aynı kimliği ikinci kez açmaz), kayıt
 *   `onCreated` ile aynı transaction'da.
 * Rezervasyon rezervasyon servisinden açılır (envanter kilidi, acente stop-sale, kapasite); fiyat kaynaktaki tutardır
 * (elle fiyat, gerekçe "Göç: <kaynak no>"). Yer yoksa onaya gitmez, satır "aktarılamadı" olur.
 */

/** (proje, kaynak no) → sabit UUID (sürüm 5 biçimi): aynı satır her denemede aynı istek kimliğini taşır. @param {string} seed */
export function stableUuid(seed) {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** İş kuralı hatası mı (satır "aktarılamadı" olur); değilse altyapı hatası (parti yeniden denenir). @param {any} error */
const isRowError = (error) => error instanceof AppError && error.statusCode < 500;

/** @param {string} projectId @param {string} entity @param {string[]} refs */
async function recordsFor(projectId, entity, refs) {
  const rows = await prisma.migrationRecord.findMany({ where: { projectId, entity, sourceRef: { in: refs } }, select: { sourceRef: true, targetId: true } });
  return new Map(rows.map((row) => [row.sourceRef, row.targetId]));
}

/**
 * Misafir partisi: kayıtlı olanlar işaretlenir; kalanlar güncel duruma göre yeniden denetlenir (arada açılan kart
 * çift olmasın) ve tek transaction'da kart + kayıt yazılır.
 * @param {string} hotelId @param {string} projectId @param {any[]} rows
 */
async function importGuests(hotelId, projectId, rows) {
  const done = await recordsFor(projectId, 'GUESTS', rows.map((row) => row.sourceRef));
  const pending = rows.filter((row) => !done.has(row.sourceRef));
  // Ham hücreler (provadaki gibi): `checkGuests` satırı kendi şemasıyla okur.
  const checked = await checkGuests(hotelId, pending.map((row) => row.data));
  await prisma.$transaction(async (tx) => {
    for (const row of rows.filter((item) => done.has(item.sourceRef))) {
      await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: done.get(row.sourceRef) } });
    }
    for (const [index, row] of pending.entries()) {
      const result = checked[index];
      if (result.status === 'ERROR') {
        await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: result.errors } });
        continue;
      }
      if (result.status === 'SKIP') {
        await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'SKIP', note: result.note } });
        continue;
      }
      const id = randomUUID();
      await tx.guest.create({ data: { id, ...guestRowData(hotelId, result.data) } });
      await tx.migrationRecord.create({ data: { projectId, entity: 'GUESTS', sourceRef: row.sourceRef, targetId: id } });
      await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: id } });
    }
  }, { timeout: 60_000 });
}

/**
 * İletişim bilgisi olmayan misafirin kartı (rezervasyon şeması telefon ya da e-posta ister; eski sistemlerde acente
 * misafirinin çoğunda yoktur). Kayıtla birlikte açılır: tekrar çalıştırmada ikinci kart açılmaz.
 * @param {string} hotelId @param {string} projectId @param {string} sourceRef @param {any} data
 */
async function contactlessGuest(hotelId, projectId, sourceRef, data) {
  const key = `R:${sourceRef}`;
  const existing = await prisma.migrationRecord.findUnique({ where: { projectId_entity_sourceRef: { projectId, entity: 'GUESTS', sourceRef: key } } });
  if (existing) return existing.targetId;
  return prisma.$transaction(async (tx) => {
    const guest = await tx.guest.create({ data: { hotelId, firstName: data.firstName, lastName: data.lastName, nationality: data.nationality } });
    await tx.migrationRecord.create({ data: { projectId, entity: 'GUESTS', sourceRef: key, targetId: guest.id } });
    return guest.id;
  });
}

/**
 * Tek rezervasyon satırı. İş kuralı hatası satırı "aktarılamadı" yapar (gerekçeyle); altyapı hatası fırlatılır.
 * @param {string} hotelId @param {string} projectId @param {any} row @param {Map<string, string | null>} mappings
 */
async function importReservation(hotelId, projectId, row, mappings) {
  const data = parseMigrationRow('RESERVATIONS', row.data).data;
  const agencyId = data.agency ? mappings.get(`AGENCY:${mappingKey('AGENCY', data.agency)}`) ?? null : null;
  const hasContact = Boolean(data.phone || data.email);
  try {
    const input = createReservationSchema.parse({
      guestId: hasContact ? null : await contactlessGuest(hotelId, projectId, row.sourceRef, data),
      guest: hasContact ? { firstName: data.firstName, lastName: data.lastName, phone: data.phone, email: data.email, nationality: data.nationality } : null,
      roomTypeId: mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', data.roomType)}`),
      boardType: mappings.get(`BOARD:${mappingKey('BOARD', data.board)}`),
      adults: data.adults,
      children: data.children,
      checkIn: data.checkIn,
      checkOut: data.checkOut,
      status: 'CONFIRMED',
      source: agencyId ? 'AGENCY' : 'PHONE',
      agencyId,
      notes: data.notes,
      requestId: stableUuid(`${projectId}:${row.sourceRef}`),
      manualTotal: data.total,
      priceNote: `Göç: ${row.sourceRef}`.slice(0, 120),
    });
    // Doğrudan satış "Göç" kaynağıyla (raporlar ayırır); acente satışı acente kaynağında kalır (acente raporları).
    const result = await createReservation(hotelId, { ...input, source: agencyId ? 'AGENCY' : 'MIGRATION' }, {
      approvalAllowed: false,
      canOverridePrice: true,
      onCreated: async (tx, _stage, reservationId) => {
        await tx.migrationRecord.create({ data: { projectId, entity: 'RESERVATIONS', sourceRef: row.sourceRef, targetId: reservationId } });
      },
    });
    const reservationId = result.reservation?.id ?? result.reservationId;
    // Önceki denemede açılmış (aynı istek kimliği): kayıt eksikse tamamlanır.
    await prisma.migrationRecord.upsert({
      where: { projectId_entity_sourceRef: { projectId, entity: 'RESERVATIONS', sourceRef: row.sourceRef } },
      create: { projectId, entity: 'RESERVATIONS', sourceRef: row.sourceRef, targetId: reservationId },
      update: {},
    });
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: reservationId } });
  } catch (error) {
    if (!isRowError(error) && error?.name !== 'ZodError') throw error;
    const message = error?.name === 'ZodError' ? error.issues.map((issue) => issue.message).join('; ') : error.message;
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: [{ field: '', message: String(message).slice(0, 300) }] } });
  }
}

/**
 * Uzun iş partisi.
 * @param {{ hotelId: string, input: { projectId: string }, cursor: any }} context
 */
export async function runImport({ hotelId, input, cursor }) {
  const state = cursor ?? { entityIndex: 0, after: -1 };
  const entity = MIGRATION_ENTITIES[state.entityIndex];
  const { projectId } = input;
  const progress = await importProgress(projectId);
  if (!entity) return { cursor: state, progress, done: true };

  const rows = await prisma.migrationRow.findMany({
    where: { projectId, entity, rowIndex: { gt: state.after }, status: { in: ['OK', 'IMPORTED'] } },
    orderBy: { rowIndex: 'asc' },
    take: entity === 'GUESTS' ? MIGRATION_BATCH : MIGRATION_RESERVATION_BATCH,
    select: { id: true, rowIndex: true, sourceRef: true, data: true, status: true },
  });
  if (rows.length === 0) return { cursor: { entityIndex: state.entityIndex + 1, after: -1 }, progress, done: false };

  if (entity === 'GUESTS') await importGuests(hotelId, projectId, rows.filter((row) => row.status === 'OK'));
  else {
    const mappings = await mappingTable(projectId);
    for (const row of rows.filter((item) => item.status === 'OK')) await importReservation(hotelId, projectId, row, mappings);
  }
  return { cursor: { ...state, after: rows.at(-1).rowIndex }, progress, done: false };
}

/** @param {string} projectId */
async function importProgress(projectId) {
  const [total, done] = await Promise.all([
    prisma.migrationRow.count({ where: { projectId, status: { in: ['OK', 'IMPORTED', 'FAILED'] } } }),
    prisma.migrationRow.count({ where: { projectId, status: { in: ['IMPORTED', 'FAILED'] } } }),
  ]);
  return { done, total, label: 'Aktarım' };
}
