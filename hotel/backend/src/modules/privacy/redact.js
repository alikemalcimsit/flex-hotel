/**
 * Silinen metnin yerine geçenler ve denetim kaydındaki izlerin temizliği (KVKK, modül 71) — saf fonksiyonlar.
 */

/** Boş bırakılamayan alanlara yazılan. */
export const REDACTED = 'Silindi';
/** `DeliveryOrder` / `OnlineOrder` / `Lead` telefonsuz ve adressiz olamaz (veritabanı kuralı). */
export const REDACTED_PHONE = '0000000000';
export const REDACTED_ADDRESS = 'Adres silindi';

/** Bundan kısa bir parça metnin içinde aranmaz ("Al" → "Alacak" bozulmasın); yalnız değerin tamamı eşitse silinir. */
const MIN_CONTAINED_LENGTH = 5;
const PHONE_MATCH_DIGITS = 10;

const lower = (value) => value.toLocaleLowerCase('tr-TR');
/** Özel karakterler kaçışlı; dört "i" birbirine eşit ("YILMAZ" = "Yılmaz": düzenli ifadenin harf kuralı Türkçe bilmez). */
const pattern = (value) => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[iıİI]/g, '[iıİI]'), 'giu');

/** Telefonun karşılaştırılan son 10 hanesi; kısa ya da boş numara eşleşmez. @param {string | null | undefined} phone */
export function phoneTail(phone) {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= PHONE_MATCH_DIGITS ? digits.slice(-PHONE_MATCH_DIGITS) : null;
}

/** Aranacak parçalar: boşlar ve tekrarlar atılır, uzundan kısaya (ad soyad, addan önce silinsin). @param {Array<string | null | undefined>} values */
export function personTokens(values) {
  const unique = new Map();
  for (const value of values) {
    const text = value?.trim();
    if (text) unique.set(lower(text), text);
  }
  return [...unique.values()].sort((a, b) => b.length - a.length);
}

/** @param {string} text @param {string[]} tokens */
export function redactText(text, tokens) {
  let result = text;
  for (const token of tokens) {
    if (lower(result.trim()) === lower(token)) return REDACTED;
    if (token.length >= MIN_CONTAINED_LENGTH) result = result.replace(pattern(token), REDACTED);
  }
  return result;
}

/**
 * JSON'un içindeki bütün metinlerde parçaları siler; sayı, tarih ve yapı aynı kalır.
 * @template T @param {T} value @param {string[]} tokens @returns {T}
 */
export function redactJson(value, tokens) {
  if (typeof value === 'string') return /** @type {T} */ (redactText(value, tokens));
  if (Array.isArray(value)) return /** @type {T} */ (value.map((item) => redactJson(item, tokens)));
  if (value && typeof value === 'object') return /** @type {T} */ (Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactJson(item, tokens)])));
  return value;
}
