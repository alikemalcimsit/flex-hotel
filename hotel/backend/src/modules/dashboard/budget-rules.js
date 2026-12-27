import { toDecimal, toMoneyString } from '@hotelos/core';
import { DASHBOARD_BUDGET_METRICS } from '@hotelos/hotel-contracts';
import { daysInMonth, varianceOf } from '../budget/rules.js';

/**
 * Bütçe kartının saf kuralları (107, paket C) — veritabanı bilmez, birim testli.
 *
 * Bütçe aylıktır; günün hedefi ayın hedefinden çıkar:
 * - doluluk ve ADR: ayın her günü aynı hedef,
 * - oda geliri ve kişi: ayın toplamı gün sayısına eşit bölünür,
 * - RevPAR: doluluk hedefi × ADR hedefi (ikisinden biri yoksa günlük gelir hedefi / satılabilir oda).
 */

/** @param {string | null | undefined} value */
const has = (value) => value !== null && value !== undefined;

/**
 * Bir günün hedefleri.
 * @param {Map<string, Array<string | null>> | null} plans yılın aylık planı (kalem → 12 ay)
 * @param {string} day "YYYY-AA-GG"
 * @param {number} sellable o gece satılabilir oda
 * @returns {Record<string, import('@hotelos/core').Decimal | number | null>}
 */
export function dayTargets(plans, day, sellable) {
  const [year, month] = day.split('-').map(Number);
  const of = (item) => plans?.get(item)?.[month - 1] ?? null;
  const perDay = (value) => (has(value) ? toDecimal(value).dividedBy(daysInMonth(year, month)) : null);
  const occupancy = has(of('OCCUPANCY')) ? Number(of('OCCUPANCY')) : null;
  const adr = has(of('ADR')) ? toDecimal(of('ADR')) : null;
  const revenue = perDay(of('ROOM_REVENUE'));
  return { OCCUPANCY: occupancy, ADR: adr, REVPAR: plannedRevpar({ occupancy, adr, revenue, sellable }), ROOM_REVENUE: revenue, GUESTS: perDay(of('GUESTS')) };
}

/**
 * RevPAR hedefi: doluluk × ADR; ikisinden biri yoksa gelir hedefi / satılabilir oda gecesi.
 * @param {{ occupancy: number | null, adr: any, revenue: any, sellable: number }} input
 */
export function plannedRevpar({ occupancy, adr, revenue, sellable }) {
  if (occupancy !== null && adr !== null) return toDecimal(adr).times(occupancy).dividedBy(100);
  return revenue !== null && sellable > 0 ? toDecimal(revenue).dividedBy(sellable) : null;
}

/** Ekrana giden değer: yüzde ve adet sayı, para metin. */
function shown(unit, value) {
  if (!has(value)) return null;
  if (unit === 'PCT') return Math.round(Number(value) * 10) / 10;
  if (unit === 'COUNT') return toDecimal(value).round().toNumber();
  return toMoneyString(toDecimal(value));
}

/**
 * Bir sütunun satırları: hedef, gerçekleşen, fark.
 * @param {Record<string, any>} plan @param {Record<string, any>} actual
 */
export function compareMetrics(plan, actual) {
  return DASHBOARD_BUDGET_METRICS.map(({ key, unit }) => ({
    key,
    unit,
    plan: shown(unit, plan[key]),
    actual: shown(unit, actual[key]),
    ...varianceOf({ kind: 'KPI', unit, plan: shown(unit, plan[key]), actual: shown(unit, actual[key]) }),
  }));
}
