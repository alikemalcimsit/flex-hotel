import { Prisma } from '@prisma/client';
import { MIGRATION_BATCH, MIGRATION_ENTITIES, MIGRATION_MAPPED_FIELDS, parseMigrationRow } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { checkGuests } from '../data-import/guests.js';
import { mappingKey, mappingTable } from './mappings.js';

/**
 * Prova (modül 69): hiçbir kayıt yazmadan satırları denetler ve her satıra sonuç yazar (OK / SKIP / ERROR + gerekçe).
 * Uzun işin partisi olarak çalışır (imleç: varlık + son satır sırası + oda tipi × gün yükü). Daha önce aktarılmış satır
 * (`MigrationRecord`) "zaten aktarıldı" olarak atlanır: proje yeniden çalıştırılabilir.
 */

const DAY_MS = 86_400_000;
const isoDay = (date) => date.toISOString().slice(0, 10);

/** @param {string} from @param {string} to @returns {string[]} gece günleri (çıkış hariç) */
function nightsOf(from, to) {
  const days = [];
  for (let time = Date.parse(`${from}T00:00:00Z`); time < Date.parse(`${to}T00:00:00Z`); time += DAY_MS) days.push(isoDay(new Date(time)));
  return days;
}

/** Partide birden çok kez geçen değil, projede tekrar eden kaynak numaraları. @param {string} projectId @param {string} entity @param {string[]} refs */
async function repeatedRefs(projectId, entity, refs) {
  if (refs.length === 0) return new Set();
  const rows = await prisma.$queryRaw`
    SELECT "sourceRef" FROM "MigrationRow"
     WHERE "projectId" = ${projectId} AND "entity" = ${entity}::"MigrationEntity" AND "sourceRef" = ANY(${refs}::text[])
     GROUP BY "sourceRef" HAVING count(*) > 1`;
  return new Set(rows.map((row) => row.sourceRef));
}

/** Daha önce aktarılmış kaynak numaraları. @param {string} projectId @param {string} entity @param {string[]} refs */
async function importedRefs(projectId, entity, refs) {
  const rows = await prisma.migrationRecord.findMany({ where: { projectId, entity, sourceRef: { in: refs } }, select: { sourceRef: true } });
  return new Set(rows.map((row) => row.sourceRef));
}

/**
 * Misafir partisi. Mevcut kart / dosyada tekrar 26'nın kuralıyla (`checkGuests`).
 * @param {string} hotelId @param {any[]} rows
 */
async function checkGuestRows(hotelId, rows) {
  const parsed = rows.map((row) => parseMigrationRow('GUESTS', row.data));
  const valid = rows.filter((_, index) => parsed[index].data);
  const checked = await checkGuests(hotelId, valid.map((row) => row.data));
  const byRow = new Map(valid.map((row, index) => [row.id, checked[index]]));
  return rows.map((row, index) => {
    if (!parsed[index].data) return { status: 'ERROR', errors: parsed[index].errors, note: null };
    const result = byRow.get(row.id);
    if (result.status === 'ERROR') return { status: 'ERROR', errors: result.errors, note: null };
    return { status: result.status, errors: [], note: result.note };
  });
}

/**
 * Rezervasyon partisi: satır şeması, kod eşlemeleri, geçmiş tarih; geçerli satırların gecelerini yüke ekler.
 * @param {any[]} rows @param {Map<string, string | null>} mappings @param {string} today @param {Record<string, Record<string, number>>} load
 */
function checkReservationRows(rows, mappings, today, load) {
  return rows.map((row) => {
    const { data, errors } = parseMigrationRow('RESERVATIONS', row.data);
    if (!data) return { status: 'ERROR', errors, note: null };
    const problems = [];
    for (const [field, domain] of Object.entries(MIGRATION_MAPPED_FIELDS.RESERVATIONS)) {
      const key = mappingKey(domain, data[field]);
      if (!key) continue;
      const target = mappings.get(`${domain}:${key}`);
      if (target === undefined || (target === null && domain !== 'AGENCY')) problems.push({ field, message: `${key}: eşleme yok (Kod eşleştirme adımında seçin)` });
    }
    if (data.checkIn < today) problems.push({ field: 'checkIn', message: 'Giriş geçmiş tarihte; içerideki / geçmiş konaklamalar bu aktarıma girmez' });
    if (problems.length) return { status: 'ERROR', errors: problems, note: null };
    const roomTypeId = mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', data.roomType)}`);
    const perDay = (load[roomTypeId] ??= {});
    for (const day of nightsOf(data.checkIn, data.checkOut)) perDay[day] = (perDay[day] ?? 0) + 1;
    return { status: 'OK', errors: [], note: null };
  });
}

/**
 * Kapasite: dosyadaki yük + sistemdeki mevcut rezervasyonlar oda sayısını aşan günler (uyarı; aktarımda o satırlar "yer
 * yok" hatası alır).
 * @param {string} hotelId @param {Record<string, Record<string, number>>} load
 */
async function capacityWarnings(hotelId, load) {
  const typeIds = Object.keys(load);
  if (typeIds.length === 0) return [];
  const types = await prisma.roomType.findMany({ where: { id: { in: typeIds }, hotelId }, select: { id: true, code: true, _count: { select: { rooms: { where: { deletedAt: null } } } } } });
  const warnings = [];
  for (const type of types) {
    const days = Object.keys(load[type.id]).sort();
    const booked = await prisma.$queryRaw`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, count(r."id")::int AS count
        FROM generate_series(${days[0]}::date, ${days.at(-1)}::date, interval '1 day') AS day
        LEFT JOIN "Reservation" r ON r."hotelId" = ${hotelId} AND r."roomTypeId" = ${type.id}
             AND r."status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN')
             AND r."checkIn" <= day AND r."checkOut" > day
       GROUP BY day`;
    const existing = new Map(booked.map((row) => [row.day, row.count]));
    for (const day of days) {
      const total = load[type.id][day] + (existing.get(day) ?? 0);
      if (total > type._count.rooms) warnings.push({ roomType: type.code, day, demand: total, rooms: type._count.rooms });
    }
  }
  return warnings.slice(0, 200);
}

/**
 * Uzun iş partisi.
 * @param {{ hotelId: string, input: { projectId: string }, cursor: any }} context
 */
export async function runValidation({ hotelId, input, cursor }) {
  const state = cursor ?? { entityIndex: 0, after: -1, load: {} };
  const entity = MIGRATION_ENTITIES[state.entityIndex];
  const { projectId } = input;
  const progress = await validationProgress(projectId);
  if (!entity) return { cursor: state, progress, done: true, result: await finishReport(hotelId, projectId, state.load) };

  const rows = await prisma.migrationRow.findMany({ where: { projectId, entity, rowIndex: { gt: state.after } }, orderBy: { rowIndex: 'asc' }, take: MIGRATION_BATCH, select: { id: true, rowIndex: true, sourceRef: true, data: true } });
  if (rows.length === 0) return { cursor: { ...state, entityIndex: state.entityIndex + 1, after: -1 }, progress, done: false };

  const refs = rows.map((row) => row.sourceRef).filter(Boolean);
  const [repeated, imported] = await Promise.all([repeatedRefs(projectId, entity, refs), importedRefs(projectId, entity, refs)]);
  const today = isoDay(await getBusinessDate(hotelId));
  const results = entity === 'GUESTS' ? await checkGuestRows(hotelId, rows) : checkReservationRows(rows, await mappingTable(projectId), today, state.load);

  await prisma.$transaction(
    rows.map((row, index) => {
      let result = results[index];
      if (row.sourceRef && imported.has(row.sourceRef)) result = { status: 'SKIP', errors: [], note: 'Daha önce aktarıldı' };
      else if (row.sourceRef && repeated.has(row.sourceRef)) result = { status: 'ERROR', errors: [{ field: 'sourceRef', message: `Kaynak no ${row.sourceRef} dosyada birden çok kez geçiyor` }], note: null };
      return prisma.migrationRow.update({ where: { id: row.id }, data: { status: result.status, errors: result.errors.length ? result.errors : Prisma.DbNull, note: result.note } });
    }),
  );
  return { cursor: { ...state, after: rows.at(-1).rowIndex }, progress, done: false };
}

/** @param {string} projectId */
async function validationProgress(projectId) {
  const [total, done] = await Promise.all([prisma.migrationRow.count({ where: { projectId } }), prisma.migrationRow.count({ where: { projectId, status: { not: null } } })]);
  return { done, total, label: 'Prova' };
}

/** @param {string} hotelId @param {string} projectId @param {Record<string, Record<string, number>>} load */
async function finishReport(hotelId, projectId, load) {
  const groups = await prisma.migrationRow.groupBy({ by: ['entity', 'status'], where: { projectId }, _count: { _all: true } });
  const counts = Object.fromEntries(MIGRATION_ENTITIES.map((entity) => [entity, { OK: 0, SKIP: 0, ERROR: 0 }]));
  for (const group of groups) if (group.status) counts[group.entity][group.status] = group._count._all;
  const channel = await prisma.channel.findFirst({ where: { hotelId, status: 'ACTIVE' }, select: { id: true } });
  return {
    counts,
    capacity: await capacityWarnings(hotelId, load),
    warnings: channel ? ['Kanal yöneticisi açık: aktarılan rezervasyonlar kanala da yansır; aktarımdan sonra tam senkron yapın.'] : [],
    checkedAt: new Date().toISOString(),
  };
}
