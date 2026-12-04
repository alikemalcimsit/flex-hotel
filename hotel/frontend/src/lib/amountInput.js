import { normalizeDecimalInput } from '@hotelos/hotel-contracts';

const CANONICAL = /^\d+(\.\d{1,2})?$/;

/**
 * Elle yazılan tutar → sunucu biçimi ("11496.25"). Türkçe yazım sözleşmelerdeki ortak kuralla okunur
 * (`normalizeDecimalInput`: "11.496,25", "11496,25", "1.000"); noktalı ondalık da kabul. Boşsa "", okunamıyorsa null
 * (eksi tutar da okunamaz).
 * @param {string | null | undefined} text
 * @returns {string | null}
 */
export function parseAmountInput(text) {
  const normalized = normalizeDecimalInput(text);
  if (normalized === '') return '';
  return CANONICAL.test(normalized) ? Number(normalized).toFixed(2) : null;
}
