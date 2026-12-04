import { Prisma } from '@prisma/client';
import { MIGRATION_BATCH, MIGRATION_ENTITIES, MIGRATION_MAPPED_FIELDS, inHouseRemaining, parseMigrationRow } from '@hotelos/hotel-contracts';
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
 * İçerideki konaklamanın oda denetimi: oda bizde var, tipi eşlenen tiple aynı, dosyada tek, bizde şu an boş.
 * @param {any} data @param {string | undefined} roomTypeId @param {{ byNumber: Map<string, any>, occupied: Set<string>, repeated: Set<string> }} rooms
 */
function roomProblems(data, roomTypeId, rooms) {
  const room = rooms.byNumber.get(data.roomNumber);
  if (!room) return [{ field: 'roomNumber', message: `Oda ${data.roomNumber} bizde yok (Ayarlar → Odalar)` }];
  if (roomTypeId && room.roomTypeId !== roomTypeId) return [{ field: 'roomNumber', message: `Oda ${data.roomNumber} bizde ${room.roomType.code} tipinde; dosyadaki oda tipiyle uyuşmuyor` }];
  if (rooms.repeated.has(data.roomNumber)) return [{ field: 'roomNumber', message: `Oda ${data.roomNumber} dosyada birden çok konaklamada` }];
  if (rooms.occupied.has(room.id)) return [{ field: 'roomNumber', message: `Oda ${data.roomNumber} bizde şu an dolu` }];
  return [];
}

/**
 * Rezervasyon / içerideki konaklama partisi: satır şeması, kod eşlemeleri, tarih (gelecek rezervasyon bugünden önce
 * başlayamaz; içerideki konaklama bugünü kapsamalı), oda; geçerli satırların (bizdeki) gecelerini yüke ekler.
 * @param {string} entity @param {any[]} rows @param {Map<string, string | null>} mappings @param {string} today
 * @param {Record<string, Record<string, number>>} load @param {Awaited<ReturnType<typeof roomContext>> | null} rooms
 */
function checkStayRows(entity, rows, mappings, today, load, rooms) {
  return rows.map((row) => {
    const { data, errors } = parseMigrationRow(entity, row.data);
    if (!data) return { status: 'ERROR', errors, note: null };
    const problems = [];
    for (const [field, domain] of Object.entries(MIGRATION_MAPPED_FIELDS[entity])) {
      const key = mappingKey(domain, data[field]);
      if (!key) continue;
      const target = mappings.get(`${domain}:${key}`);
      if (target === undefined || (target === null && domain !== 'AGENCY')) problems.push({ field, message: `${key}: eşleme yok (Kod eşleştirme adımında seçin)` });
    }
    const roomTypeId = mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', data.roomType)}`) ?? undefined;
    let from = data.checkIn;
    if (entity === 'RESERVATIONS' && data.checkIn < today) problems.push({ field: 'checkIn', message: 'Giriş geçmiş tarihte; şu an içerideyse "İçerideki konaklamalar" dosyasına alın' });
    if (entity === 'IN_HOUSE') {
      const remaining = inHouseRemaining(data, today);
      if (!remaining) problems.push({ field: 'checkIn', message: `Kesme günü (${today}) içeride değil: giriş bugün ya da önce, çıkış bugünden sonra olmalı` });
      else from = remaining.checkIn;
      problems.push(...roomProblems(data, roomTypeId, rooms));
    }
    if (problems.length) return { status: 'ERROR', errors: problems, note: null };
    const perDay = (load[roomTypeId] ??= {});
    for (const day of nightsOf(from, data.checkOut)) perDay[day] = (perDay[day] ?? 0) + 1;
    return { status: 'OK', errors: [], note: null };
  });
}

/**
 * Acente bakiyesi partisi: acente eşlemesi (doğrudan satış olamaz), sıfır bakiye atlanır, açılış bakiyesi zaten girilmiş
 * acente hatadır (muhasebede cari başına tek açılış).
 * @param {string} hotelId @param {any[]} rows @param {Map<string, string | null>} mappings
 */
async function checkAgencyRows(hotelId, rows, mappings) {
  const opened = new Set(
    (await prisma.accountingVoucher.findMany({ where: { hotelId, type: 'OPENING', status: { not: 'VOIDED' }, ledgerAccount: { agencyId: { not: null } } }, select: { ledgerAccount: { select: { agencyId: true } } } })).map((row) => row.ledgerAccount.agencyId),
  );
  return rows.map((row) => {
    const { data, errors } = parseMigrationRow('AGENCY_BALANCES', row.data);
    if (!data) return { status: 'ERROR', errors, note: null };
    const agencyId = mappings.get(`AGENCY:${mappingKey('AGENCY', data.sourceRef)}`);
    if (!agencyId) return { status: 'ERROR', errors: [{ field: 'sourceRef', message: `${data.sourceRef}: bizdeki acenteyi seçin (Kod eşleştirme)` }], note: null };
    if (opened.has(agencyId)) return { status: 'ERROR', errors: [{ field: 'sourceRef', message: `${data.sourceRef}: bu acentenin açılış bakiyesi muhasebede zaten girilmiş` }], note: null };
    if (Number(data.balance) === 0) return { status: 'SKIP', errors: [], note: 'Bakiye sıfır' };
    return { status: 'OK', errors: [], note: null };
  });
}

/**
 * Çek / senet partisi: cari (ve verilen çekte ödeme hesabı) eşlemesi, vadesi geçmiş verilen çek (ödenmiş olabilir),
 * aynı çek / senedin bizde zaten kayıtlı olması.
 * @param {string} hotelId @param {any[]} rows @param {Map<string, string | null>} mappings @param {string} today
 */
async function checkInstrumentRows(hotelId, rows, mappings, today) {
  const parsed = rows.map((row) => parseMigrationRow('INSTRUMENTS', row.data));
  const numbers = [...new Set(parsed.filter((entry) => entry.data).map((entry) => entry.data.sourceRef))];
  const existing = await prisma.instrument.findMany({ where: { hotelId, number: { in: numbers }, status: { not: 'CANCELLED' } }, select: { number: true, kind: true, direction: true, bankName: true } });
  const known = new Set(existing.map((row) => `${row.kind}|${row.direction}|${row.number}|${row.bankName ?? ''}`));
  return parsed.map(({ data, errors }) => {
    if (!data) return { status: 'ERROR', errors, note: null };
    const problems = [];
    if (!mappings.get(`ACCOUNT:${mappingKey('ACCOUNT', data.account)}`)) problems.push({ field: 'account', message: `${data.account}: bizdeki cariyi seçin (Kod eşleştirme; ön muhasebe başlamış olmalı)` });
    if (data.treasury && !mappings.get(`TREASURY:${mappingKey('TREASURY', data.treasury)}`)) problems.push({ field: 'treasury', message: `${data.treasury}: bizdeki banka hesabını seçin (Kod eşleştirme)` });
    if (data.direction === 'ISSUED' && data.dueDate < today) problems.push({ field: 'dueDate', message: 'Verilen çek / senedin vadesi geçmiş: ödendiyse aktarmayın, ödenmediyse vadeyi güncelleyin' });
    if (known.has(`${data.kind}|${data.direction}|${data.sourceRef}|${data.bankName ?? ''}`)) problems.push({ field: 'sourceRef', message: `${data.sourceRef} bizde zaten kayıtlı` });
    return problems.length ? { status: 'ERROR', errors: problems, note: null } : { status: 'OK', errors: [], note: null };
  });
}

/**
 * Odalar (numaraya göre), bizde şu an dolu odalar, projede birden çok konaklamada geçen oda numaraları.
 * @param {string} hotelId @param {string} projectId
 */
async function roomContext(hotelId, projectId) {
  const [rooms, occupied, repeated] = await Promise.all([
    prisma.room.findMany({ where: { hotelId, deletedAt: null }, select: { id: true, number: true, roomTypeId: true, roomType: { select: { code: true } } } }),
    prisma.reservation.findMany({ where: { hotelId, status: 'CHECKED_IN', roomId: { not: null } }, select: { roomId: true } }),
    prisma.$queryRaw`
      SELECT trim("data"->>'roomNumber') AS "number" FROM "MigrationRow"
       WHERE "projectId" = ${projectId} AND "entity" = 'IN_HOUSE' AND coalesce(trim("data"->>'roomNumber'), '') <> ''
       GROUP BY trim("data"->>'roomNumber') HAVING count(*) > 1`,
  ]);
  return { byNumber: new Map(rooms.map((room) => [room.number, room])), occupied: new Set(occupied.map((row) => row.roomId)), repeated: new Set(repeated.map((row) => row.number)) };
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
  const results =
    entity === 'GUESTS'
      ? await checkGuestRows(hotelId, rows)
      : entity === 'AGENCY_BALANCES'
        ? await checkAgencyRows(hotelId, rows, await mappingTable(projectId))
        : entity === 'INSTRUMENTS'
          ? await checkInstrumentRows(hotelId, rows, await mappingTable(projectId), today)
          : checkStayRows(entity, rows, await mappingTable(projectId), today, state.load, entity === 'IN_HOUSE' ? await roomContext(hotelId, projectId) : null);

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
