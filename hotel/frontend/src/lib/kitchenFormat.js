import { tNow } from '../i18n/translate.js';
import { formatPercent } from './format.js';
import { numberFormat } from './intlCached.js';

/**
 * Mutfak ekranlarının saf biçimleri (modül 43): miktar + birim, alerjen, gıda maliyeti
 * yüzdesinin tonu. Değerler sunucudan metin gelir; burada yalnızca gösterim.
 */

const QUANTITY = numberFormat('kitchenQuantity', { maximumFractionDigits: 3 });

/** Birim kısaltması (etkin dilde): KG → "kg", PIECE → "adet". @param {string} unit */
export const unitText = (unit) => tNow(`kitchen.unit.${unit}`, unit);

/** "103.445" + KG → "103,445 kg". @param {string | number | null | undefined} value @param {string} unit */
export const quantityText = (value, unit) => (value === null || value === undefined || value === '' ? '—' : `${QUANTITY().format(Number(value))} ${unitText(unit)}`);

/** Alerjen adları (sabit sırayla gelir). @param {string[] | null | undefined} list */
export const allergenText = (list) => (list?.length ? list.map((allergen) => tNow(`kitchen.allergen.${allergen}`, allergen)).join(', ') : '—');

/** "18.7" → "%18,7" (İngilizcede "18.7%"). @param {string | null | undefined} value */
export const pctText = (value) => (value === null || value === undefined ? '—' : formatPercent(value));

/**
 * Hazırlık süresi, dakika → "1 gün 2 sa 30 dk"; 0 → "servisle birlikte" (sözleşmedeki `leadText`'in etkin dildeki karşılığı).
 * @param {number} minutes
 */
export function leadText(minutes) {
  if (!minutes) return tNow('kitchen.lead.withService');
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days ? tNow('kitchen.lead.days', { days }) : null, hours ? tNow('kitchen.lead.hours', { hours }) : null, rest ? tNow('kitchen.lead.minutes', { minutes: rest }) : null]
    .filter(Boolean)
    .join(' ');
}

/** Politika yüzdesi, sondaki sıfırlar atılarak: "5.00" → "%5", "2.50" → "%2,5". @param {string | number} value */
export const policyPctText = (value) => pctText(String(Number(value)));

/**
 * Gıda maliyeti yüzdesinin uyarı eşikleri: banket ve restoranda hedef çoğunlukla %25–30;
 * %30'u geçen ürün / menü fiyat ya da reçete gözden geçirilmeli, %38 üstü zarar riskidir.
 */
export const FOOD_COST_WARNING_PCT = 30;
export const FOOD_COST_DANGER_PCT = 38;

/** @param {string | null | undefined} pct */
export function foodCostTone(pct) {
  if (pct === null || pct === undefined) return 'neutral';
  const value = Number(pct);
  if (value >= FOOD_COST_DANGER_PCT) return 'danger';
  if (value >= FOOD_COST_WARNING_PCT) return 'warning';
  return 'success';
}
