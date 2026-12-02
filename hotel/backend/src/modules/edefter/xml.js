/**
 * e-Defter XML yazımı için küçük yardımcılar (modül 49). Saf; dış kütüphane yok.
 *
 * GİB önekleri örneklerdeki gibi sabittir (`edefter`, `xbrli`, `gl-cor`, `gl-bus`, `ds`, `xades`…): Teknik Kılavuz 2.1 "ns1, ns2
 * gibi kullanımlar usule uygun bulunmamaktadır".
 */

/** XML 1.0'da izin verilmeyen denetim karakterleri (sekme, satır sonu hariç). */
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

/** Metin düğümü için kaçış. @param {unknown} value */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(INVALID_XML_CHARS, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Bağlamlı XBRL öğesi: `<gl-cor:x contextRef="journal_context">değer</gl-cor:x>`. Değer boş / null ise öğe yazılmaz
 * (`keepEmpty` ile boş öğe yazılır).
 * @param {string} name @param {string} context @param {unknown} value
 * @param {{ unit?: 'try' | 'countable', decimals?: boolean, keepEmpty?: boolean }} [options]
 */
export function item(name, context, value, options = {}) {
  const empty = value === null || value === undefined || String(value).trim() === '';
  if (empty && !options.keepEmpty) return '';
  const decimals = options.decimals ? ' decimals="INF"' : '';
  const unit = options.unit ? ` unitRef="${options.unit}"` : '';
  return `<${name} contextRef="${context}"${decimals}${unit}>${escapeXml(empty ? '' : value)}</${name}>`;
}

/** Parasal öğe (TRY, decimals INF). @param {string} name @param {string} context @param {string} amount */
export const moneyItem = (name, context, amount) => item(name, context, amount, { unit: 'try', decimals: true, keepEmpty: true });

/** Sayaç öğesi (countable). @param {string} name @param {string} context @param {number} value */
export const countItem = (name, context, value) => item(name, context, value, { unit: 'countable', decimals: true, keepEmpty: true });

/** Grup öğesi: içi boşsa hiç yazılmaz. @param {string} name @param {string[]} children */
export function group(name, children) {
  const body = children.filter(Boolean).join('');
  return body ? `<${name}>${body}</${name}>` : '';
}

/** Yalnız rakamlar (telefon / faks). @param {string | null | undefined} value */
export const digits = (value) => (value ? String(value).replace(/\D/g, '') : '');

/** Kuruş (BigInt) → "1234.56" (negatif olmaz; çağıran işareti ayırır). @param {bigint} cents */
export function centsText(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const text = `${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
  return negative ? `-${text}` : text;
}

/** "1234.5" / "1234.56" / "1234" → kuruş. Biçim dışı tutar hata. @param {string} value */
export function toCentsStrict(value) {
  const text = String(value).trim();
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Tutar biçimi geçersiz: ${text}`);
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0') || '0');
  return match[1] ? -cents : cents;
}

/** Bayt → MB, iki hane (Berat Kılavuzu 2.2.3: bayt iki kez 1024'e bölünür, yuvarlanır). @param {number} bytes */
export const megabytes = (bytes) => (Math.round((bytes / 1024 / 1024) * 100) / 100).toFixed(2).replace(/\.?0+$/, '') || '0';
