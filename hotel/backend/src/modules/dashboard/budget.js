import { addDays, toDecimal, toIsoDay } from '@hotelos/core';
import { shiftDay } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { sqlTimestamp } from '../../lib/sql-time.js';
import { getMonthlyPlan, getVarianceReport } from '../budget/variance.js';
import { soldNightSql } from '../rooms/sql.js';
import { compareMetrics, dayTargets, plannedRevpar } from './budget-rules.js';
import { getDashboardToday } from './service.js';

/**
 * Günlük bütçe karşılaştırması (107, paket C): genel müdür sabah "dün gece ve bu ay hedefin neresindeyiz" diye bakar.
 *
 * Dün gece ve bu gecenin gerçekleşeni ekranın üstündeki kartlarla **aynı** hesaptan (`getDashboardToday`), ay başından
 * düne toplam Bütçe → Sapma raporuyla **aynı** hesaptan (`getVarianceReport`) gelir: üç ekran farklı sayı göstermez.
 * Bu gecenin değeri eldeki rezervasyondur, gün bitene kadar değişir.
 */

/**
 * Gecelerin kişi sayısı (yetişkin + çocuk), satılan gece kuralıyla.
 * @param {string} hotelId @param {{ from: Date, to: Date }} window @param {Date} businessDate
 * @returns {Promise<Map<string, number>>} ISO günü → kişi
 */
async function guestsByNight(hotelId, { from, to }, businessDate) {
  const rows = await prisma.$queryRaw`
    SELECT n."date" AS "date", SUM(r."adults" + r."children")::int AS "guests"
    FROM "ReservationNight" n
    JOIN "Reservation" r ON r."id" = n."reservationId" AND r."hotelId" = ${hotelId}
    WHERE n."hotelId" = ${hotelId}
      AND n."date" >= ${sqlTimestamp(from)} AND n."date" < ${sqlTimestamp(to)}
      AND n."deletedAt" IS NULL AND r."deletedAt" IS NULL
      AND ${soldNightSql(sqlTimestamp(businessDate))}
    GROUP BY n."date"`;
  return new Map(rows.map((row) => [toIsoDay(row.date), row.guests]));
}

/** Ekranın gün satırı → bütçe kartının gerçekleşeni. @param {any} row @param {number | undefined} guests */
const dayActual = (row, guests) => ({ OCCUPANCY: row.occupancyPct, ADR: row.adr, REVPAR: row.revpar, ROOM_REVENUE: row.revenue, GUESTS: guests ?? 0 });

/**
 * Ay başından düne: Sapma raporunun satırları; RevPAR aynı gelir ve satılabilir oda gecesinden.
 * @param {Awaited<ReturnType<typeof getVarianceReport>>} report
 */
function monthColumn(report) {
  const row = (item) => report.rows.find((entry) => entry.item === item);
  const pick = (field) => Object.fromEntries(['OCCUPANCY', 'ADR', 'ROOM_REVENUE', 'GUESTS'].map((item) => [item, row(item)?.[field] ?? null]));
  const { sellable } = report.nights;
  const plan = pick('plan');
  const actual = pick('actual');
  return compareMetrics(
    { ...plan, REVPAR: plannedRevpar({ occupancy: plan.OCCUPANCY, adr: plan.ADR, revenue: plan.ROOM_REVENUE, sellable }) },
    { ...actual, REVPAR: sellable > 0 ? toDecimal(actual.ROOM_REVENUE ?? 0).dividedBy(sellable) : null },
  );
}

/**
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function getDashboardBudget(hotelId, { now = new Date() } = {}) {
  const board = await getDashboardToday(hotelId, { now });
  const today = board.businessDate;
  const yesterday = shiftDay(today, -1);
  const [year, month, day] = today.split('-').map(Number);
  const yearOfYesterday = Number(yesterday.slice(0, 4));
  const businessDate = new Date(`${today}T00:00:00.000Z`);

  const [plan, planOfYesterday] = await Promise.all([getMonthlyPlan(hotelId, year), yearOfYesterday === year ? null : getMonthlyPlan(hotelId, yearOfYesterday)]);
  const head = { businessDate: today, currency: board.currency, basis: plan?.basis ?? null };
  if (!plan) return { ...head, periods: [] };

  const [guests, report] = await Promise.all([
    guestsByNight(hotelId, { from: addDays(businessDate, -1), to: addDays(businessDate, 1) }, businessDate),
    // Ayın ilk gününde kapanmış gece yok: sütun çıkmaz.
    day > 1 ? getVarianceReport(hotelId, { year, month, scope: 'MONTH' }, { now }) : null,
  ]);
  const column = (key, plans, row) => ({ key, from: row.date, to: row.date, metrics: compareMetrics(dayTargets(plans, row.date, row.sellable), dayActual(row, guests.get(row.date))) });
  return {
    ...head,
    periods: [
      column('YESTERDAY', (yearOfYesterday === year ? plan : planOfYesterday)?.plans ?? null, board.yesterday),
      column('TODAY', plan.plans, board.today),
      ...(report ? [{ key: 'MONTH_TO_DATE', from: `${today.slice(0, 7)}-01`, to: yesterday, metrics: monthColumn(report) }] : []),
    ],
  };
}
