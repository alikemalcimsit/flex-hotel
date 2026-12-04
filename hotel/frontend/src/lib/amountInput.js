/** Yalnız binlik noktalı tam sayı ("1.250", "1.250.000"): Türkçe okunuşla binlik ayırıcı. */
const THOUSANDS_ONLY = /^\d{1,3}(\.\d{3})+$/;
const CANONICAL = /^\d+(\.\d{1,2})?$/;

/**
 * Elle yazılan tutar → sunucu biçimi ("11496.25"). Ekran tutarı Türkçe gösterdiği için ("11.496,25") kullanıcı da
 * öyle yazar; noktalı ondalık ("11496.25") da kabul edilir. Boşsa "", okunamıyorsa null (eksi tutar da okunamaz).
 * @param {string | null | undefined} text
 * @returns {string | null}
 */
export function parseAmountInput(text) {
  const compact = String(text ?? '').replace(/\s/g, '');
  if (compact === '') return '';
  const dotted = compact.includes(',')
    ? compact.replace(/\./g, '').replace(',', '.')
    : THOUSANDS_ONLY.test(compact)
      ? compact.replace(/\./g, '')
      : compact;
  return CANONICAL.test(dotted) ? Number(dotted).toFixed(2) : null;
}
