import { toDecimal, toMoneyString } from '@hotelos/core';
import { isWithinOnlineHours } from '@hotelos/hotel-contracts';
import { checkTotals } from './rules.js';

/**
 * Online paket siparişin saf kuralları (modül 42'nin public sayfası): toplam (POS'un vergi motoruyla — adisyon aynı
 * toplamı bulur), mutfağa düşerken hangi vardiya, sipariş şu an alınır mı.
 */

/** Paket ücreti sistem ürününün vergi kategorisi (`setup.js` → `ensureSystemItem`). */
export const DELIVERY_FEE_TAX_CATEGORY = 'FNB';

/**
 * Siparişin toplamı: ürünler (vergi dahil liste fiyatı) + paket ücreti; otelin hariç vergisi (servis ücreti) varsa
 * üstüne eklenir. Adisyon mutfağa düşünce aynı kalemlerle aynı motordan geçer: müşterinin ödediği = adisyon toplamı.
 *
 * @param {{
 *   items: Array<{ unitPrice: string, quantity: number, taxCategory: string }>,
 *   fee: string,
 *   taxes: Array<{ id: string, name: string, rate: string, isIncluded: boolean, appliesTo: string[] }>,
 * }} input
 * @returns {{ itemsTotal: string, deliveryFee: string, grandTotal: string }}
 */
export function onlineOrderTotals({ items, fee, taxes }) {
  const itemsTotal = items.reduce((sum, item) => sum.plus(toDecimal(item.unitPrice).times(item.quantity)), toDecimal(0));
  const lines = items.map((item) => ({ quantity: item.quantity, voidedQuantity: 0, compedQuantity: 0, unitPrice: item.unitPrice, taxCategory: item.taxCategory }));
  if (toDecimal(fee).greaterThan(0)) lines.push({ quantity: 1, voidedQuantity: 0, compedQuantity: 0, unitPrice: toMoneyString(toDecimal(fee)), taxCategory: DELIVERY_FEE_TAX_CATEGORY });
  const totals = checkTotals({ lines, discountPct: null, discountAmount: null, taxes });
  return { itemsTotal: toMoneyString(itemsTotal), deliveryFee: toMoneyString(toDecimal(fee)), grandTotal: totals.grandTotal };
}

/**
 * Mutfağa düşen online siparişin vardiyası: onaylayan garsonun açık vardiyası (personel onayında), yoksa paket servis
 * noktasında en erken açılmış, o da yoksa noktası boş (genel) en erken açılmış vardiya. Hiçbiri yoksa düşmez.
 *
 * @param {Array<{ id: string, waiterEmail: string, outletId: string | null, openedAt: Date }>} openShifts
 * @param {{ outletId: string, staffEmail?: string | null }} order
 * @returns {{ id: string, waiterEmail: string } | null}
 */
export function pickOnlineShift(openShifts, { outletId, staffEmail = null }) {
  const own = staffEmail ? openShifts.find((shift) => shift.waiterEmail === staffEmail) : null;
  if (own) return own;
  const earliest = (rows) => [...rows].sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime() || a.id.localeCompare(b.id))[0] ?? null;
  return earliest(openShifts.filter((shift) => shift.outletId === outletId)) ?? earliest(openShifts.filter((shift) => shift.outletId === null));
}

/**
 * Sipariş şu an alınır mı: saat dışında (`HOURS`) ya da siparişi pişirip götürecek açık vardiya yoksa (`NO_STAFF`)
 * kapalı.
 * @param {{ hours: Array<{ day: number, from: string, to: string }>, now: Date, timeZone: string, hasShift: boolean }} input
 * @returns {'HOURS' | 'NO_STAFF' | null}
 */
export function closedReason({ hours, now, timeZone, hasShift }) {
  if (!isWithinOnlineHours(hours, now, timeZone)) return 'HOURS';
  return hasShift ? null : 'NO_STAFF';
}
