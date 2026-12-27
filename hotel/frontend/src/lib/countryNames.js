import { COUNTRY_CODES, GUEST_LANGUAGES } from '@hotelos/hotel-contracts';

/**
 * Ülke ve dil adları (tarayıcının `Intl` verisinden, arayüz dilinde). Uyruk, geldiği ülke ve konuşulan dil seçicileri
 * aynı listeyi kullanır. Tarayıcı adı bilmiyorsa kod görünür.
 */

/** @param {string} locale @param {'region' | 'language'} type */
function namesFor(locale, type) {
  try {
    return new Intl.DisplayNames([locale], { type });
  } catch {
    return null;
  }
}

const formatters = new Map();

/** @param {string} locale @param {'region' | 'language'} type @param {string} code */
function nameOf(locale, type, code) {
  const key = `${locale}|${type}`;
  if (!formatters.has(key)) formatters.set(key, namesFor(locale, type));
  try {
    return formatters.get(key)?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** @param {string | null | undefined} code @param {string} locale */
export const countryName = (code, locale) => (code ? nameOf(locale, 'region', code) : '');

/** Dil adı büyük harfle başlar ("almanca" → "Almanca"). @param {string | null | undefined} code @param {string} locale */
export function languageName(code, locale) {
  if (!code) return '';
  const name = nameOf(locale, 'language', code);
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

const optionCache = new Map();

/** @param {string} key @param {() => Array<{ value: string, label: string }>} build */
function cached(key, build) {
  if (!optionCache.has(key)) optionCache.set(key, Object.freeze(build()));
  return optionCache.get(key);
}

/** Ülke seçenekleri; Türkiye başta, kalanı ada göre. @param {string} locale */
export const countryOptions = (locale) =>
  cached(`country|${locale}`, () => {
    const option = (code) => ({ value: code, label: `${countryName(code, locale)} (${code})` });
    const rest = COUNTRY_CODES.filter((code) => code !== 'TR').map(option);
    return [option('TR'), ...rest.sort((a, b) => a.label.localeCompare(b.label, locale))];
  });

/** Otelde en sık konuşulanlar listenin başında. */
const COMMON_LANGUAGES = Object.freeze(['tr', 'en', 'de', 'ru', 'ar']);

/** Dil seçenekleri. @param {string} locale */
export const languageOptions = (locale) =>
  cached(`language|${locale}`, () => {
    const option = (code) => ({ value: code, label: languageName(code, locale) });
    const rest = GUEST_LANGUAGES.filter((code) => !COMMON_LANGUAGES.includes(code)).map(option);
    return [...COMMON_LANGUAGES.map(option), ...rest.sort((a, b) => a.label.localeCompare(b.label, locale))];
  });
