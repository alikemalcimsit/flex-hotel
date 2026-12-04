import { toDecimal, toMoneyString } from '@hotelos/core';

/**
 * Misafirin ödediği (vergili) toplamdan vergi hariç harcama: puan "vergiler hariç" kazanılır. Kategorinin bütün
 * vergileri düşülür; fiyata dahil vergi zaten ödenen tutarın içinde, hariç vergi de ödemeye eklenmiştir.
 * @param {string} paid ödenen toplam
 * @param {Array<{ rate: string | number, appliesTo?: string[] }>} taxes otelin vergileri
 * @param {string} category `TAX_APPLIES_TO`
 * @returns {string}
 */
export function netOfTaxes(paid, taxes, category) {
  const rate = taxes.filter((tax) => (tax.appliesTo ?? []).includes(category)).reduce((sum, tax) => sum.plus(toDecimal(tax.rate)), toDecimal(0));
  return toMoneyString(toDecimal(paid).dividedBy(toDecimal(1).plus(rate.dividedBy(100))));
}
