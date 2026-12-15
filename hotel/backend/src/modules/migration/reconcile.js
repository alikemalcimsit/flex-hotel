import { MIGRATION_STAY_ENTITIES, inHouseRemaining, parseMigrationRow, reconcile } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';

/**
 * Mutabakat (modül 69): kaynak (provadan geçen satırlar) ile hedef (aktarılan kayıtların bizdeki karşılığı).
 * - Gelecek rezervasyon: adet, oda-gece, toplam tutar.
 * - İçerideki konaklama: adet, bizdeki (kesme gününden kalan) oda-gece ve tutar, ayrıca folyoya geçen devir bakiyesi.
 * - Misafir: aktarılacak (OK + aktarıldı) ile açılan kart.
 * - Acente kontratı: kontrat adedi, fiyat satırı, fiyatların toplamı.
 * Aktarılamayan satır varsa, daha önce aktarılıp son dosyada olmayan açık konaklama varsa ya da herhangi bir toplam
 * kuruşu kuruşuna tutmazsa canlıya alma kapalı. Tutarlar otelin parasıyla (başka para birimli satır provada reddedilir).
 */

const DAY_MS = 86_400_000;
const PAGE = 2_000;
const toMinor = (value) => Math.round(Number(value) * 100);
const fromMinor = (minor) => (minor / 100).toFixed(2);

/**
 * Kaynak satırların toplamı (sayfa sayfa). İçerideki konaklamada bizdeki kısım (kesme gününden kalan) sayılır.
 * @param {string} projectId @param {string} entity @param {string} cutover
 */
async function sourceTotals(projectId, entity, cutover) {
  const totals = { count: 0, nights: 0, minor: 0, balanceMinor: 0 };
  for (let after = -1; ; ) {
    const rows = await prisma.migrationRow.findMany({
      where: { projectId, entity, status: { in: ['OK', 'IMPORTED', 'FAILED'] }, rowIndex: { gt: after } },
      orderBy: { rowIndex: 'asc' },
      take: PAGE,
      select: { rowIndex: true, data: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      const { data } = parseMigrationRow(entity, row.data);
      if (!data) continue;
      const part = entity === 'IN_HOUSE' ? inHouseRemaining(data, cutover) : { checkIn: data.checkIn, amount: data.total };
      if (!part) continue;
      totals.count += 1;
      totals.nights += Math.round((Date.parse(data.checkOut) - Date.parse(part.checkIn)) / DAY_MS);
      totals.minor += toMinor(part.amount);
      if (entity === 'IN_HOUSE') totals.balanceMinor += toMinor(data.balance);
    }
    after = rows.at(-1).rowIndex;
  }
  return { count: totals.count, nights: totals.nights, total: fromMinor(totals.minor), balance: fromMinor(totals.balanceMinor) };
}

/**
 * Aktarılan kayıtların bizdeki toplamı: kaynak no'su son dosyada olan (kaynakta sayılan) ve bizde iptal edilmemiş kayıtlar.
 * Son dosyada olmayan kayıtlar ayrıca sayılır (`openMissingRecords`): kesme günü delta'sında kaybolan rezervasyon.
 * @param {string} hotelId @param {string} projectId @param {string} entity
 */
async function targetTotals(hotelId, projectId, entity) {
  const [row] = await prisma.$queryRaw`
    WITH kept AS (
      SELECT m."targetId" FROM "MigrationRecord" m
       WHERE m."projectId" = ${projectId} AND m."entity" = ${entity}::"MigrationEntity"
         AND EXISTS (SELECT 1 FROM "MigrationRow" w
                      WHERE w."projectId" = m."projectId" AND w."entity" = m."entity" AND w."sourceRef" = m."sourceRef"
                        AND w."status" IN ('OK', 'IMPORTED', 'FAILED'))
    )
    SELECT count(r."id")::int AS count,
           coalesce(sum((r."checkOut"::date - r."checkIn"::date)), 0)::int AS nights,
           coalesce(sum(r."totalPrice"), 0)::text AS total,
           coalesce((SELECT sum(i."total") FROM "FolioItem" i JOIN kept k2 ON k2."targetId" = i."reservationId"
                     WHERE i."hotelId" = ${hotelId} AND i."source" = 'MIGRATION' AND i."deletedAt" IS NULL), 0)::text AS balance
      FROM kept k JOIN "Reservation" r ON r."id" = k."targetId" AND r."hotelId" = ${hotelId} AND r."status" <> 'CANCELLED'`;
  return { count: row.count, nights: row.nights, total: Number(row.total).toFixed(2), balance: Number(row.balance).toFixed(2) };
}

const MISSING_SAMPLE = 50;

/**
 * Daha önce aktarılıp son dosyalarda olmayan ve bizde hâlâ açık konaklamalar (kesme günü delta): gelecek rezervasyon
 * bekliyor / onaylı, içerideki konaklama içeride. Eski sistemde iptal edildiyse bizde de iptal, geldiyse giriş, çıktıysa
 * çıkış yapılınca listeden düşer. Liste boş değilse mutabakat tutmaz.
 * @param {string} hotelId @param {string} projectId
 * @returns {Promise<{ count: number, items: Array<{ entity: string, sourceRef: string, reservationId: string, status: string }> }>}
 */
export async function openMissingRecords(hotelId, projectId) {
  const rows = await prisma.$queryRaw`
    SELECT m."entity"::text AS entity, m."sourceRef", r."id" AS "reservationId", r."status"::text AS status, count(*) OVER ()::int AS total
      FROM "MigrationRecord" m JOIN "Reservation" r ON r."id" = m."targetId" AND r."hotelId" = ${hotelId}
     WHERE m."projectId" = ${projectId}
       AND ((m."entity" = 'RESERVATIONS' AND r."status" IN ('PENDING', 'CONFIRMED')) OR (m."entity" = 'IN_HOUSE' AND r."status" = 'CHECKED_IN'))
       AND NOT EXISTS (SELECT 1 FROM "MigrationRow" w WHERE w."projectId" = m."projectId" AND w."entity" = m."entity" AND w."sourceRef" = m."sourceRef")
     ORDER BY m."entity", m."sourceRef"
     LIMIT ${MISSING_SAMPLE}`;
  return { count: rows[0]?.total ?? 0, items: rows.map(({ total: _total, ...item }) => item) };
}

/**
 * Kontratlar: kaynak (aktarılacak kontrat no'ları: adet, fiyat satırı, fiyatların toplamı) ile bizde satıştaki kontratlar.
 * @param {string} hotelId @param {string} projectId
 */
async function contractTotals(hotelId, projectId) {
  const source = { refs: new Set(), rates: 0, minor: 0 };
  for (let after = -1; ; ) {
    const rows = await prisma.migrationRow.findMany({
      where: { projectId, entity: 'CONTRACTS', status: { in: ['OK', 'IMPORTED', 'FAILED'] }, rowIndex: { gt: after } },
      orderBy: { rowIndex: 'asc' },
      take: PAGE,
      select: { rowIndex: true, sourceRef: true, data: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      const { data } = parseMigrationRow('CONTRACTS', row.data);
      if (!data) continue;
      source.refs.add(row.sourceRef);
      source.rates += 1;
      source.minor += toMinor(data.price);
    }
    after = rows.at(-1).rowIndex;
  }
  const [target] = await prisma.$queryRaw`
    SELECT count(DISTINCT c."id")::int AS count, count(cr."id")::int AS rates, coalesce(sum(cr."price"), 0)::text AS total
      FROM "MigrationRecord" m
      JOIN "Contract" c ON c."id" = m."targetId" AND c."hotelId" = ${hotelId} AND c."status" = 'ACTIVE'
      LEFT JOIN "ContractRate" cr ON cr."contractId" = c."id"
     WHERE m."projectId" = ${projectId} AND m."entity" = 'CONTRACTS'
       AND EXISTS (SELECT 1 FROM "MigrationRow" w WHERE w."projectId" = m."projectId" AND w."entity" = 'CONTRACTS' AND w."sourceRef" = m."sourceRef" AND w."status" IN ('OK', 'IMPORTED', 'FAILED'))`;
  const result = {
    source: { count: source.refs.size, rates: source.rates, total: fromMinor(source.minor) },
    target: { count: target.count, rates: target.rates, total: Number(target.total).toFixed(2) },
  };
  const diff = { count: result.target.count - result.source.count, rates: result.target.rates - result.source.rates, totalMinor: toMinor(result.target.total) - source.minor };
  return { ...result, diff, balanced: diff.count === 0 && diff.rates === 0 && diff.totalMinor === 0 };
}

/**
 * Acente bakiyeleri: kaynak (sıfır olmayan satırlar, işaretli) ile açılış fişleri (borç artı, alacak eksi).
 * @param {string} hotelId @param {string} projectId
 */
async function agencyTotals(hotelId, projectId) {
  const rows = await prisma.migrationRow.findMany({ where: { projectId, entity: 'AGENCY_BALANCES', status: { in: ['OK', 'IMPORTED', 'FAILED'] } }, select: { data: true } });
  let count = 0;
  let minor = 0;
  for (const row of rows) {
    const { data } = parseMigrationRow('AGENCY_BALANCES', row.data);
    if (!data) continue;
    count += 1;
    minor += toMinor(data.balance);
  }
  const [target] = await prisma.$queryRaw`
    SELECT count(v."id")::int AS count,
           coalesce(sum(CASE WHEN v."openingSide" = 'CREDIT' THEN -v."amount" ELSE v."amount" END), 0)::text AS total
      FROM "MigrationRecord" m JOIN "AccountingVoucher" v ON v."id" = m."targetId" AND v."hotelId" = ${hotelId} AND v."status" <> 'VOIDED'
     WHERE m."projectId" = ${projectId} AND m."entity" = 'AGENCY_BALANCES'`;
  const source = { count, total: fromMinor(minor) };
  const result = { count: target.count, total: Number(target.total).toFixed(2) };
  const diff = { count: result.count - source.count, totalMinor: toMinor(result.total) - minor };
  return { source, target: result, diff, balanced: diff.count === 0 && diff.totalMinor === 0 };
}

/**
 * Çek / senet: alınan ve verilen ayrı — kaynak satırlar ile portföye giren çek / senetler (adet, tutar).
 * @param {string} hotelId @param {string} projectId
 */
async function instrumentTotals(hotelId, projectId) {
  const rows = await prisma.migrationRow.findMany({ where: { projectId, entity: 'INSTRUMENTS', status: { in: ['OK', 'IMPORTED', 'FAILED'] } }, select: { data: true } });
  const source = { RECEIVED: { count: 0, minor: 0 }, ISSUED: { count: 0, minor: 0 } };
  for (const row of rows) {
    const { data } = parseMigrationRow('INSTRUMENTS', row.data);
    if (!data) continue;
    source[data.direction].count += 1;
    source[data.direction].minor += toMinor(data.amount);
  }
  const targets = await prisma.$queryRaw`
    SELECT i."direction"::text AS direction, count(i."id")::int AS count, coalesce(sum(i."amount"), 0)::text AS total
      FROM "MigrationRecord" m JOIN "Instrument" i ON i."voucherId" = m."targetId" AND i."hotelId" = ${hotelId} AND i."status" <> 'CANCELLED'
     WHERE m."projectId" = ${projectId} AND m."entity" = 'INSTRUMENTS'
     GROUP BY i."direction"`;
  const result = {};
  let balanced = true;
  for (const direction of ['RECEIVED', 'ISSUED']) {
    const target = targets.find((row) => row.direction === direction) ?? { count: 0, total: '0' };
    const entry = {
      source: { count: source[direction].count, total: fromMinor(source[direction].minor) },
      target: { count: target.count, total: Number(target.total).toFixed(2) },
    };
    entry.diff = { count: entry.target.count - entry.source.count, totalMinor: toMinor(entry.target.total) - source[direction].minor };
    balanced = balanced && entry.diff.count === 0 && entry.diff.totalMinor === 0;
    result[direction] = entry;
  }
  return { ...result, balanced };
}

/**
 * @param {string} hotelId @param {string} projectId @param {string} cutover aktarımın kesme günü ("YYYY-AA-GG")
 */
export async function computeReconciliation(hotelId, projectId, cutover) {
  const stays = {};
  let balanced = true;
  for (const entity of MIGRATION_STAY_ENTITIES) {
    const [source, target] = await Promise.all([sourceTotals(projectId, entity, cutover), targetTotals(hotelId, projectId, entity)]);
    const result = reconcile(source, target);
    const balanceDiffMinor = toMinor(target.balance) - toMinor(source.balance);
    stays[entity] = { source, target, diff: { ...result.diff, balanceMinor: balanceDiffMinor } };
    balanced = balanced && result.balanced && balanceDiffMinor === 0;
  }
  const agencies = await agencyTotals(hotelId, projectId);
  const instruments = await instrumentTotals(hotelId, projectId);
  const contracts = await contractTotals(hotelId, projectId);
  const [failed, guestsPlanned, guestsCreated, missing, hotel] = await Promise.all([
    prisma.migrationRow.count({ where: { projectId, status: 'FAILED' } }),
    prisma.migrationRow.count({ where: { projectId, entity: 'GUESTS', status: { in: ['OK', 'IMPORTED'] } } }),
    prisma.migrationRow.count({ where: { projectId, entity: 'GUESTS', status: 'IMPORTED' } }),
    openMissingRecords(hotelId, projectId),
    prisma.hotel.findUnique({ where: { id: hotelId }, select: { currency: true } }),
  ]);
  return {
    cutover,
    // Bütün tutarlar otelin parasıyla: farklı para birimli satır provada reddedilir.
    currency: hotel.currency,
    contracts: { source: contracts.source, target: contracts.target, diff: contracts.diff },
    reservations: stays.RESERVATIONS,
    inHouse: stays.IN_HOUSE,
    agencyBalances: { source: agencies.source, target: agencies.target, diff: agencies.diff },
    instruments: { received: instruments.RECEIVED, issued: instruments.ISSUED },
    guests: { planned: guestsPlanned, created: guestsCreated },
    missing,
    failed,
    balanced: balanced && contracts.balanced && agencies.balanced && instruments.balanced && failed === 0 && guestsPlanned === guestsCreated && missing.count === 0,
    computedAt: new Date().toISOString(),
  };
}
