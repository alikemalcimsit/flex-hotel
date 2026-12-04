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

const TR_AMOUNT = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Tutar alanının ön dolumu: Türkçe ekranda "3.934,00" (kullanıcının yazacağı biçim), diğer dillerde "3934.00" —
 * İngilizcede "3,934.00" yazılsa virgül ondalık sanılırdı. `parseAmountInput` ikisini de okur.
 * @param {string | number | null | undefined} value sunucu biçimi ("3934.00")
 * @param {string} locale arayüz dili ("tr" | "en")
 */
export function formatAmountInput(value, locale) {
  if (value === null || value === undefined || value === '') return '';
  return locale === 'tr' ? TR_AMOUNT.format(Number(value)) : Number(value).toFixed(2);
}
