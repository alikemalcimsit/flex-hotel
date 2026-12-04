import { TAX_APPLIES_TO } from '@hotelos/hotel-contracts';

/**
 * Hiçbir verginin uygulanmadığı folyo kalemleri (ör. spa, minibar): bu kalemler folyoya vergisiz yazılır.
 * Hiç vergi yoksa boş döner — o durumu boş liste ayrıca anlatır.
 * @param {Array<{ appliesTo: string[] }>} taxes
 * @returns {string[]}
 */
export function untaxedCategories(taxes) {
  if (taxes.length === 0) return [];
  const covered = new Set(taxes.flatMap((tax) => tax.appliesTo));
  return TAX_APPLIES_TO.filter((key) => !covered.has(key));
}
