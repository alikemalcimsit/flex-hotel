import {
  MIGRATION_BATCH,
  MIGRATION_CONTRACT_GROUPS,
  MIGRATION_ENTITIES,
  MIGRATION_MAPPED_FIELDS,
  MIGRATION_NEW_AGENCY,
  inHouseRemaining,
  migrationContractProblems,
  overlappingContracts,
  parseMigrationRow,
  reservationChanges,
} from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { checkGuests } from '../data-import/guests.js';
import { advanceCursor, cursorEntity, firstCursor } from './cursor.js';
import { mappingKey, mappingTable } from './mappings.js';
import { openMissingRecords } from './reconcile.js';
import { saveRowResults } from './row-results.js';

/**
 * Prova (modül 69): hiçbir kayıt yazmadan satırları denetler ve her satıra sonuç yazar (OK / SKIP / ERROR / IMPORTED +
 * gerekçe). Uzun işin partisi olarak çalışır (imleç: varlık + son satır sırası ya da son kontrat no + oda tipi × gün yükü).
 *
 * Daha önce aktarılmış satır (`MigrationRecord`) **IMPORTED** olur (kesme günü delta: son dosyalar yeniden yüklenir,
 * aktarılanlar ikinci kez açılmaz ve mutabakatta sayılır). Aktarılmış rezervasyon eski sistemde değişmişse ya da bizde iptal
 * edilmişse satır gerekçesiyle hatalıdır: değişiklik otomatik uygulanmaz (misafire bildirim, fiyat, oda ataması), kullanıcı
 * bizdeki kaydı düzeltir ve provayı yineler.
 */

const DAY_MS = 86_400_000;
const isoDay = (date) => date.toISOString().slice(0, 10);
const dotted = (day) => day.split('-').reverse().join('.');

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

/** Daha önce aktarılmış kaynak numaraları → bizdeki kayıt. @param {string} projectId @param {string} entity @param {string[]} refs */
async function importedRecords(projectId, entity, refs) {
  if (refs.length === 0) return new Map();
  const rows = await prisma.migrationRecord.findMany({ where: { projectId, entity, sourceRef: { in: refs } }, select: { sourceRef: true, targetId: true } });
  return new Map(rows.map((row) => [row.sourceRef, row.targetId]));
}

/** Satırın para birimi otelin parası değilse sorun (tutarlar otelin parasıyla yazılır; mutabakat tek para birimiyle). */
function currencyProblem(data, hotelCurrency) {
  if (!data?.currency || data.currency === hotelCurrency) return null;
  return { field: 'currency', message: `Tutar ${data.currency} cinsinden; otelin parası ${hotelCurrency}. Tutarı otelin parasına çevirip yükleyin` };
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
 * Rezervasyon / içerideki konaklama partisi: satır şeması, kod eşlemeleri, para birimi, tarih (gelecek rezervasyon bugünden
 * önce başlayamaz; içerideki konaklama bugünü kapsamalı), oda; geçerli satırların (bizdeki) gecelerini yüke ekler.
 * Daha önce aktarılmış satırlar yüke eklenmez (bizde zaten rezervasyon olarak sayılıyorlar).
 * @param {string} entity @param {any[]} rows @param {Map<string, string | null>} mappings @param {string} today
 * @param {Record<string, Record<string, number>>} load @param {Awaited<ReturnType<typeof roomContext>> | null} rooms
 * @param {string} hotelCurrency @param {Map<string, string>} imported
 */
function checkStayRows(entity, rows, mappings, today, load, rooms, hotelCurrency, imported) {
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
    const currency = currencyProblem(data, hotelCurrency);
    if (currency) problems.push(currency);
    const roomTypeId = mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', data.roomType)}`) ?? undefined;
    let from = data.checkIn;
    if (entity === 'RESERVATIONS' && data.checkIn < today) problems.push({ field: 'checkIn', message: 'Giriş geçmiş tarihte; şu an içerideyse "İçerideki konaklamalar" dosyasına alın' });
    if (entity === 'IN_HOUSE') {
      const remaining = inHouseRemaining(data, today);
      if (!remaining) problems.push({ field: 'checkIn', message: `Kesme günü (${today}) içeride değil: giriş bugün ya da önce, çıkış bugünden sonra olmalı` });
      else from = remaining.checkIn;
      if (!imported.has(row.sourceRef)) problems.push(...roomProblems(data, roomTypeId, rooms));
    }
    if (problems.length) return { status: 'ERROR', errors: problems, note: null };
    if (!imported.has(row.sourceRef)) {
      const perDay = (load[roomTypeId] ??= {});
      for (const day of nightsOf(from, data.checkOut)) perDay[day] = (perDay[day] ?? 0) + 1;
    }
    return { status: 'OK', errors: [], note: null };
  });
}

/**
 * Daha önce aktarılmış rezervasyon / içerideki konaklama satırları: bizdeki kayıt hâlâ açık mı, gelecek rezervasyonda
 * kaynak değişmiş mi. Değişmemişse IMPORTED (mutabakatta sayılır), değişmiş / bizde iptal / bulunamıyorsa ERROR.
 * @param {string} entity @param {any[]} rows @param {Map<string, string>} imported kaynak no → rezervasyon
 * @param {Map<string, string | null>} mappings
 * @returns {Promise<Map<string, { status: string, errors: any[], note: string | null, targetId?: string }>>} satır kimliği → sonuç
 */
async function importedStayResults(entity, rows, imported, mappings) {
  const ids = rows.map((row) => imported.get(row.sourceRef)).filter(Boolean);
  if (ids.length === 0) return new Map();
  const stays = new Map(
    (await prisma.reservation.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, checkIn: true, checkOut: true, roomTypeId: true, boardType: true, adults: true, children: true, totalPrice: true } })).map((stay) => [stay.id, stay]),
  );
  const results = new Map();
  for (const row of rows) {
    const targetId = imported.get(row.sourceRef);
    if (!targetId) continue;
    const stay = stays.get(targetId);
    if (!stay) {
      results.set(row.id, { status: 'ERROR', errors: [{ field: 'sourceRef', message: 'Daha önce aktarılan rezervasyon bizde bulunamadı' }], note: null });
      continue;
    }
    if (stay.status === 'CANCELLED') {
      results.set(row.id, { status: 'ERROR', errors: [{ field: 'sourceRef', message: 'Bizde iptal edilmiş, eski sistemde hâlâ açık: eski sistemde de iptalse satırı dosyadan çıkarın, değilse bizde yeniden açın' }], note: null });
      continue;
    }
    const { data } = parseMigrationRow(entity, row.data);
    if (entity === 'RESERVATIONS' && data) {
      const changes = reservationChanges(
        {
          checkIn: data.checkIn,
          checkOut: data.checkOut,
          roomTypeId: mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', data.roomType)}`) ?? null,
          boardType: mappings.get(`BOARD:${mappingKey('BOARD', data.board)}`) ?? null,
          adults: data.adults,
          children: data.children,
          total: data.total,
        },
        { checkIn: isoDay(stay.checkIn), checkOut: isoDay(stay.checkOut), roomTypeId: stay.roomTypeId, boardType: stay.boardType, adults: stay.adults, children: stay.children, total: stay.totalPrice.toString() },
      );
      if (changes.length) {
        results.set(row.id, { status: 'ERROR', errors: [{ field: 'sourceRef', message: `Aktarıldıktan sonra eski sistemde değişmiş (${changes.join('; ')}): bizdeki rezervasyonu aynı şekilde düzenleyin, sonra provayı yineleyin` }], note: null });
        continue;
      }
    }
    results.set(row.id, { status: 'IMPORTED', errors: [], note: 'Daha önce aktarıldı', targetId });
  }
  return results;
}

/**
 * İçerideki konaklama satırı, aynı kaynak noyla daha önce **gelecek rezervasyon** olarak aktarılmışsa (misafir aradaki
 * günlerde geldi): ikinci konaklama açılmaz. Bizdeki rezervasyon açıksa satır hatalıdır.
 * @param {string} projectId @param {string[]} refs
 * @returns {Promise<Set<string>>}
 */
async function arrivedFutureRefs(projectId, refs) {
  if (refs.length === 0) return new Set();
  const rows = await prisma.$queryRaw`
    SELECT m."sourceRef" FROM "MigrationRecord" m JOIN "Reservation" r ON r."id" = m."targetId"
     WHERE m."projectId" = ${projectId} AND m."entity" = 'RESERVATIONS' AND m."sourceRef" = ANY(${refs}::text[]) AND r."status" <> 'CANCELLED'`;
  return new Set(rows.map((row) => row.sourceRef));
}

/**
 * Acente bakiyesi partisi: acente eşlemesi (doğrudan satış olamaz), sıfır bakiye atlanır, açılış bakiyesi zaten girilmiş
 * acente hatadır (muhasebede cari başına tek açılış).
 * @param {string} hotelId @param {any[]} rows @param {Map<string, string | null>} mappings @param {string} hotelCurrency
 */
async function checkAgencyRows(hotelId, rows, mappings, hotelCurrency) {
  const opened = new Set(
    (await prisma.accountingVoucher.findMany({ where: { hotelId, type: 'OPENING', status: { not: 'VOIDED' }, ledgerAccount: { agencyId: { not: null } } }, select: { ledgerAccount: { select: { agencyId: true } } } })).map((row) => row.ledgerAccount.agencyId),
  );
  return rows.map((row) => {
    const { data, errors } = parseMigrationRow('AGENCY_BALANCES', row.data);
    if (!data) return { status: 'ERROR', errors, note: null };
    const currency = currencyProblem(data, hotelCurrency);
    if (currency) return { status: 'ERROR', errors: [currency], note: null };
    const agencyId = mappings.get(`AGENCY:${mappingKey('AGENCY', data.sourceRef)}`);
    if (!agencyId) return { status: 'ERROR', errors: [{ field: 'sourceRef', message: `${data.sourceRef}: bizdeki acenteyi seçin (Kod eşleştirme)` }], note: null };
    if (opened.has(agencyId)) return { status: 'ERROR', errors: [{ field: 'sourceRef', message: `${data.sourceRef}: bu acentenin açılış bakiyesi muhasebede zaten girilmiş` }], note: null };
    if (Number(data.balance) === 0) return { status: 'SKIP', errors: [], note: 'Bakiye sıfır' };
    return { status: 'OK', errors: [], note: null };
  });
}

/**
 * Çek / senet partisi: cari (ve verilen çekte ödeme hesabı) eşlemesi, vadesi geçmiş verilen çek (ödenmiş olabilir),
 * aynı çek / senedin bizde zaten kayıtlı olması. Bu projeden aktarılmış olan (fişi projenin kaydında) IMPORTED olur.
 * @param {string} hotelId @param {string} projectId @param {any[]} rows @param {Map<string, string | null>} mappings @param {string} today @param {string} hotelCurrency
 */
async function checkInstrumentRows(hotelId, projectId, rows, mappings, today, hotelCurrency) {
  const parsed = rows.map((row) => parseMigrationRow('INSTRUMENTS', row.data));
  const numbers = [...new Set(parsed.filter((entry) => entry.data).map((entry) => entry.data.sourceRef))];
  const existing = await prisma.instrument.findMany({ where: { hotelId, number: { in: numbers }, status: { not: 'CANCELLED' } }, select: { number: true, kind: true, direction: true, bankName: true, voucherId: true } });
  const vouchers = existing.map((row) => row.voucherId).filter(Boolean);
  const ours = new Set(
    vouchers.length ? (await prisma.migrationRecord.findMany({ where: { projectId, entity: 'INSTRUMENTS', targetId: { in: vouchers } }, select: { targetId: true } })).map((row) => row.targetId) : [],
  );
  const known = new Map(existing.map((row) => [`${row.kind}|${row.direction}|${row.number}|${row.bankName ?? ''}`, row.voucherId]));
  return parsed.map(({ data, errors }) => {
    if (!data) return { status: 'ERROR', errors, note: null };
    const key = `${data.kind}|${data.direction}|${data.sourceRef}|${data.bankName ?? ''}`;
    if (known.has(key) && ours.has(known.get(key))) return { status: 'IMPORTED', errors: [], note: 'Daha önce aktarıldı', targetId: known.get(key) };
    const problems = [];
    const currency = currencyProblem(data, hotelCurrency);
    if (currency) problems.push(currency);
    if (!mappings.get(`ACCOUNT:${mappingKey('ACCOUNT', data.account)}`)) problems.push({ field: 'account', message: `${data.account}: bizdeki cariyi seçin (Kod eşleştirme; ön muhasebe başlamış olmalı)` });
    if (data.treasury && !mappings.get(`TREASURY:${mappingKey('TREASURY', data.treasury)}`)) problems.push({ field: 'treasury', message: `${data.treasury}: bizdeki banka hesabını seçin (Kod eşleştirme)` });
    if (data.direction === 'ISSUED' && data.dueDate < today) problems.push({ field: 'dueDate', message: 'Verilen çek / senedin vadesi geçmiş: ödendiyse aktarmayın, ödenmediyse vadeyi güncelleyin' });
    if (known.has(key)) problems.push({ field: 'sourceRef', message: `${data.sourceRef} bizde zaten kayıtlı` });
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
 * yok" hatası alır). Paylaşımlı oda bir kez sayılır.
 * @param {string} hotelId @param {Record<string, Record<string, number>>} load
 */
async function capacityWarnings(hotelId, load) {
  const typeIds = Object.keys(load).filter((id) => Object.keys(load[id]).length > 0);
  if (typeIds.length === 0) return [];
  const types = await prisma.roomType.findMany({ where: { id: { in: typeIds }, hotelId }, select: { id: true, code: true, _count: { select: { rooms: { where: { deletedAt: null } } } } } });
  const warnings = [];
  for (const type of types) {
    const days = Object.keys(load[type.id]).sort();
    const booked = await prisma.$queryRaw`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, count(DISTINCT coalesce(r."shareId", r."id"))::int AS count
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

/* ─────────────── Kontratlar ─────────────── */

/**
 * Kontrat partisi: kontrat no'ları sırayla, her kontrat bütün satırlarıyla (fiyat satırları birlikte denetlenir ve
 * birlikte aktarılır). Denetim: satır şeması, eşlemeler (acente doğrudan satış olamaz), para birimi, başlık her satırda
 * aynı, fiyat dönemi kontratın içinde ve çakışmasız, acente aktif, acentenin dosyadaki ya da bizdeki aktif kontratıyla dönem
 * çakışması yok. Süresi bitmiş kontrat atlanır (satışa açılamaz); daha önce aktarılmış kontrat IMPORTED.
 * @param {string} hotelId @param {string} projectId @param {any} state @param {string} today @param {string} hotelCurrency
 * @returns {Promise<any | null>} yeni imleç; kontrat kalmadıysa null
 */
async function validateContracts(hotelId, projectId, state, today, hotelCurrency) {
  const mappings = await mappingTable(projectId);
  // Aktarımda açılacak acente ("yeni acente") kendi anahtarıyla: iki farklı yeni acente birbirinin kontratıyla çakışmasın.
  const agencyOf = (data) => {
    const key = mappingKey('AGENCY', data.agency);
    const target = mappings.get(`AGENCY:${key}`) ?? null;
    return target === MIGRATION_NEW_AGENCY ? `${MIGRATION_NEW_AGENCY}:${key}` : target;
  };
  const isNew = (agencyId) => agencyId.startsWith(`${MIGRATION_NEW_AGENCY}:`);
  if (!state.nullsDone) {
    const nulls = await prisma.migrationRow.updateMany({ where: { projectId, entity: 'CONTRACTS', sourceRef: null }, data: { status: 'ERROR', errors: [{ field: 'sourceRef', message: 'Kontrat no boş' }], note: null, targetId: null } });
    state.checked += nulls.count;
    // Dosyadaki bütün kontratların başlığı (ilk satır) bir kez okunur: acente içi dönem çakışması dosyanın tamamında aranır.
    const heads = await prisma.$queryRaw`
      SELECT "sourceRef" AS ref, (array_agg("data" ORDER BY "rowIndex"))[1] AS data FROM "MigrationRow"
       WHERE "projectId" = ${projectId} AND "entity" = 'CONTRACTS' AND "sourceRef" IS NOT NULL
       GROUP BY "sourceRef"`;
    const fileContracts = heads
      .map((head) => ({ ref: head.ref, data: parseMigrationRow('CONTRACTS', head.data).data }))
      .filter((head) => head.data && head.data.endDate >= today && agencyOf(head.data))
      // Dönemin tamamı (geçmiş günler dahil): acentenin aktif kontratları hiçbir günde kesişemez (veritabanı kısıtı).
      .map((head) => ({ ref: head.ref, agencyId: agencyOf(head.data), startDate: head.data.startDate, endDate: head.data.endDate }));
    return { ...state, nullsDone: true, overlaps: Object.fromEntries(overlappingContracts(fileContracts)) };
  }
  const refs = (
    await prisma.$queryRaw`
      SELECT DISTINCT "sourceRef" AS ref FROM "MigrationRow"
       WHERE "projectId" = ${projectId} AND "entity" = 'CONTRACTS' AND "sourceRef" IS NOT NULL AND (${state.ref}::text IS NULL OR "sourceRef" > ${state.ref}::text)
       ORDER BY 1 LIMIT ${MIGRATION_CONTRACT_GROUPS}`
  ).map((row) => row.ref);
  if (refs.length === 0) return null;

  const [rows, records] = await Promise.all([
    prisma.migrationRow.findMany({ where: { projectId, entity: 'CONTRACTS', sourceRef: { in: refs } }, orderBy: [{ sourceRef: 'asc' }, { rowIndex: 'asc' }], select: { id: true, rowIndex: true, sourceRef: true, data: true } }),
    importedRecords(projectId, 'CONTRACTS', refs),
  ]);
  const fileOverlaps = new Map(Object.entries(state.overlaps ?? {}));
  /** @type {Map<string, any[]>} */
  const groups = new Map(refs.map((ref) => [ref, []]));
  for (const row of rows) groups.get(row.sourceRef)?.push(row);
  const agencyIds = [
    ...new Set(
      refs
        .map((ref) => parseMigrationRow('CONTRACTS', groups.get(ref)[0]?.data ?? {}).data)
        .filter(Boolean)
        .map(agencyOf)
        .filter(Boolean),
    ),
  ];
  const [agencies, activeContracts] = await Promise.all([
    prisma.agency.findMany({ where: { hotelId, id: { in: agencyIds.filter((id) => !isNew(id)) } }, select: { id: true, status: true } }),
    prisma.contract.findMany({ where: { hotelId, agencyId: { in: agencyIds.filter((id) => !isNew(id)) }, status: 'ACTIVE' }, select: { id: true, agencyId: true, name: true, startDate: true, endDate: true } }),
  ]);
  const agencyStatus = new Map(agencies.map((agency) => [agency.id, agency.status]));

  const updates = [];
  for (const ref of refs) {
    const group = groups.get(ref);
    const set = (row, result) => updates.push({ id: row.id, ...result });
    if (records.has(ref)) {
      for (const row of group) set(row, { status: 'IMPORTED', errors: [], note: 'Daha önce aktarıldı (değişiklik Acenteler → kontrat ekranından)', targetId: records.get(ref) });
      continue;
    }
    const parsed = group.map((row) => ({ row, ...parseMigrationRow('CONTRACTS', row.data) }));
    const head = parsed[0].data;
    if (head && head.endDate < today) {
      for (const row of group) set(row, { status: 'SKIP', errors: [], note: `Kontrat ${dotted(head.endDate)} tarihinde bitmiş: aktarılmaz` });
      continue;
    }
    /** @type {Map<string, any[]>} */
    const problems = new Map(parsed.map((entry) => [entry.row.id, [...entry.errors]]));
    const mapped = [];
    for (const entry of parsed) {
      if (!entry.data) continue;
      const own = problems.get(entry.row.id);
      for (const [field, domain] of Object.entries(MIGRATION_MAPPED_FIELDS.CONTRACTS)) {
        const target = mappings.get(`${domain}:${mappingKey(domain, entry.data[field])}`);
        if (!target) own.push({ field, message: `${mappingKey(domain, entry.data[field])}: ${domain === 'AGENCY' ? 'bizdeki acenteyi seçin (kontrat doğrudan satışa bağlanamaz)' : 'eşleme yok (Kod eşleştirme adımında seçin)'}` });
      }
      const currency = currencyProblem(entry.data, hotelCurrency);
      if (currency) own.push(currency);
      mapped.push({ key: entry.row.id, data: entry.data, roomTypeId: mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', entry.data.roomType)}`) ?? entry.data.roomType, boardType: mappings.get(`BOARD:${mappingKey('BOARD', entry.data.board)}`) ?? entry.data.board });
    }
    if (mapped.length === group.length) {
      for (const problem of migrationContractProblems(mapped)) problems.get(problem.key).push({ field: problem.field, message: problem.message });
    }
    const first = problems.get(group[0].id);
    const agencyId = head ? agencyOf(head) : null;
    if (agencyId) {
      if (!isNew(agencyId) && agencyStatus.get(agencyId) !== 'ACTIVE') first.push({ field: 'agency', message: 'Acente pasif: kontrat satışa açılamaz (önce Acenteler ekranından aktif yapın)' });
      if (fileOverlaps.has(ref)) first.push({ field: 'startDate', message: `Aynı acentenin ${fileOverlaps.get(ref)} no'lu kontratıyla dönemi çakışıyor (acentenin aynı günü kapsayan tek kontratı olur)` });
      const clash = activeContracts.find((contract) => contract.agencyId === agencyId && isoDay(contract.startDate) <= head.endDate && isoDay(contract.endDate) >= head.startDate);
      if (clash) first.push({ field: 'startDate', message: `Acentenin bizdeki "${clash.name}" kontratıyla (${dotted(isoDay(clash.startDate))} – ${dotted(isoDay(clash.endDate))}) çakışıyor; o kontratı sonlandırın ya da dönemi düzeltin` });
    }
    const broken = group.filter((row) => problems.get(row.id).length > 0);
    for (const row of group) {
      const own = problems.get(row.id);
      if (own.length) set(row, { status: 'ERROR', errors: own, note: null });
      else if (broken.length) set(row, { status: 'ERROR', errors: [{ field: 'sourceRef', message: `Kontratın başka satırında hata var (satır ${broken[0].rowIndex + 2}); kontrat bir bütün olarak aktarılır` }], note: null });
      else set(row, { status: 'OK', errors: [], note: null });
    }
  }
  await saveRowResults(prisma, updates);
  return { ...state, ref: refs.at(-1), checked: state.checked + updates.length };
}

/* ─────────────── İş ─────────────── */

/**
 * Uzun iş partisi.
 * @param {{ hotelId: string, input: { projectId: string }, cursor: any }} context
 */
export async function runValidation({ hotelId, input, cursor }) {
  const { projectId } = input;
  const state = cursor ?? firstCursor({ load: {} });
  state.load ??= {};
  // İlerleme imleçte: satırlar prova sürerken değişmez (yükleme kilitli), toplam bir kez sayılır.
  state.total ??= await prisma.migrationRow.count({ where: { projectId } });
  state.checked ??= 0;
  const entity = cursorEntity(state);
  const progress = { done: state.checked, total: state.total, label: 'Prova' };
  if (!entity) return { cursor: state, progress, done: true, result: await finishReport(hotelId, projectId, state.load) };

  const [businessDate, hotel] = await Promise.all([getBusinessDate(hotelId), prisma.hotel.findUnique({ where: { id: hotelId }, select: { currency: true } })]);
  const today = isoDay(businessDate);
  if (entity === 'CONTRACTS') {
    const next = await validateContracts(hotelId, projectId, state, today, hotel.currency);
    return { cursor: next ?? advanceCursor(state, entity), progress, done: false };
  }

  const rows = await prisma.migrationRow.findMany({ where: { projectId, entity, rowIndex: { gt: state.after } }, orderBy: { rowIndex: 'asc' }, take: MIGRATION_BATCH, select: { id: true, rowIndex: true, sourceRef: true, data: true } });
  if (rows.length === 0) return { cursor: advanceCursor(state, entity), progress, done: false };

  const refs = rows.map((row) => row.sourceRef).filter(Boolean);
  // Çek / senet kaydı satır sırasıyla tutulur (aynı no farklı bankada olabilir): aktarılmışı fişinden tanınır.
  const [repeated, imported] = await Promise.all([repeatedRefs(projectId, entity, refs), entity === 'INSTRUMENTS' ? new Map() : importedRecords(projectId, entity, refs)]);
  const stay = entity === 'RESERVATIONS' || entity === 'IN_HOUSE';
  const mappings = entity === 'GUESTS' ? null : await mappingTable(projectId);
  const results =
    entity === 'GUESTS'
      ? await checkGuestRows(hotelId, rows)
      : entity === 'AGENCY_BALANCES'
        ? await checkAgencyRows(hotelId, rows, mappings, hotel.currency)
        : entity === 'INSTRUMENTS'
          ? await checkInstrumentRows(hotelId, projectId, rows, mappings, today, hotel.currency)
          : checkStayRows(entity, rows, mappings, today, state.load, entity === 'IN_HOUSE' ? await roomContext(hotelId, projectId) : null, hotel.currency, imported);
  const importedStays = stay ? await importedStayResults(entity, rows, imported, mappings) : new Map();
  const arrived = entity === 'IN_HOUSE' ? await arrivedFutureRefs(projectId, refs.filter((ref) => !imported.has(ref))) : new Set();

  await saveRowResults(
    prisma,
    rows.map((row, index) => {
      let result = results[index];
      if (row.sourceRef && imported.has(row.sourceRef)) result = importedStays.get(row.id) ?? { status: 'IMPORTED', errors: [], note: 'Daha önce aktarıldı', targetId: imported.get(row.sourceRef) };
      else if (row.sourceRef && repeated.has(row.sourceRef)) result = { status: 'ERROR', errors: [{ field: 'sourceRef', message: `Kaynak no ${row.sourceRef} dosyada birden çok kez geçiyor` }], note: null };
      else if (row.sourceRef && arrived.has(row.sourceRef)) {
        result = { status: 'ERROR', errors: [{ field: 'sourceRef', message: 'Bu konaklama gelecek rezervasyon olarak aktarılmıştı: misafiri bizde odaya yerleştirip girişini yapın ve satırı bu dosyadan çıkarın' }], note: null };
      }
      return { id: row.id, status: result.status, errors: result.errors, note: result.note, targetId: result.status === 'IMPORTED' ? result.targetId : null };
    }),
  );
  return { cursor: { ...state, after: rows.at(-1).rowIndex, checked: state.checked + rows.length }, progress, done: false };
}

/** @param {string} hotelId @param {string} projectId @param {Record<string, Record<string, number>>} load */
async function finishReport(hotelId, projectId, load) {
  const groups = await prisma.migrationRow.groupBy({ by: ['entity', 'status'], where: { projectId }, _count: { _all: true } });
  const counts = Object.fromEntries(MIGRATION_ENTITIES.map((entity) => [entity, { OK: 0, SKIP: 0, ERROR: 0, IMPORTED: 0 }]));
  for (const group of groups) if (group.status && group.status in counts[group.entity]) counts[group.entity][group.status] = group._count._all;
  // Senkrondaki kanal raporda değil, kesme günü kartında canlı gösterilir (kesme başlayınca bayat uyarı kalmasın).
  const missing = await openMissingRecords(hotelId, projectId);
  return {
    counts,
    capacity: await capacityWarnings(hotelId, load),
    // Eski raporlarla aynı biçim (ekran listeler); bugün uyarı yok.
    warnings: [],
    // Daha önce aktarılıp son dosyalarda olmayan açık konaklamalar (ekran listeler; mutabakat bunlar çözülmeden tutmaz).
    missing,
    checkedAt: new Date().toISOString(),
  };
}
