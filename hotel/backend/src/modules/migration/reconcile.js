import { parseMigrationRow, reconcile } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';

/**
 * Mutabakat (modül 69): kaynak (provadan geçen rezervasyon satırları) ile hedef (aktarılan rezervasyonların bizdeki
 * kaydı) — adet, oda-gece, toplam tutar (otelin para birimi). Misafirde adet: aktarılacak (OK + aktarıldı) ile açılan
 * kart. Aktarılamayan satır varsa ya da toplamlar kuruşu kuruşuna tutmazsa canlıya alma kapalı.
 */

const DAY_MS = 86_400_000;
const PAGE = 2_000;

/** Kaynak satırların toplamı (sayfa sayfa; 50 bin satır belleğe tek seferde alınmaz). @param {string} projectId */
async function sourceTotals(projectId) {
  const totals = { count: 0, nights: 0, minor: 0 };
  for (let after = -1; ; ) {
    const rows = await prisma.migrationRow.findMany({
      where: { projectId, entity: 'RESERVATIONS', status: { in: ['OK', 'IMPORTED', 'FAILED'] }, rowIndex: { gt: after } },
      orderBy: { rowIndex: 'asc' },
      take: PAGE,
      select: { rowIndex: true, data: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      const { data } = parseMigrationRow('RESERVATIONS', row.data);
      if (!data) continue;
      totals.count += 1;
      totals.nights += Math.round((Date.parse(data.checkOut) - Date.parse(data.checkIn)) / DAY_MS);
      totals.minor += Math.round(Number(data.total) * 100);
    }
    after = rows.at(-1).rowIndex;
  }
  return { count: totals.count, nights: totals.nights, total: (totals.minor / 100).toFixed(2) };
}

/** Aktarılan rezervasyonların bizdeki toplamı (projenin kayıtları üzerinden). @param {string} hotelId @param {string} projectId */
async function targetTotals(hotelId, projectId) {
  const [row] = await prisma.$queryRaw`
    SELECT count(r."id")::int AS count,
           coalesce(sum((r."checkOut"::date - r."checkIn"::date)), 0)::int AS nights,
           coalesce(sum(r."totalPrice"), 0)::text AS total
      FROM "MigrationRecord" m JOIN "Reservation" r ON r."id" = m."targetId" AND r."hotelId" = ${hotelId}
     WHERE m."projectId" = ${projectId} AND m."entity" = 'RESERVATIONS'`;
  return { count: row.count, nights: row.nights, total: Number(row.total).toFixed(2) };
}

/** @param {string} hotelId @param {string} projectId */
export async function computeReconciliation(hotelId, projectId) {
  const [source, target, failed, guestsPlanned, guestsCreated] = await Promise.all([
    sourceTotals(projectId),
    targetTotals(hotelId, projectId),
    prisma.migrationRow.count({ where: { projectId, status: 'FAILED' } }),
    prisma.migrationRow.count({ where: { projectId, entity: 'GUESTS', status: { in: ['OK', 'IMPORTED'] } } }),
    prisma.migrationRow.count({ where: { projectId, entity: 'GUESTS', status: 'IMPORTED' } }),
  ]);
  const reservations = reconcile(source, target);
  const balanced = reservations.balanced && failed === 0 && guestsPlanned === guestsCreated;
  return {
    reservations: { source, target, diff: reservations.diff },
    guests: { planned: guestsPlanned, created: guestsCreated },
    failed,
    balanced,
    computedAt: new Date().toISOString(),
  };
}
