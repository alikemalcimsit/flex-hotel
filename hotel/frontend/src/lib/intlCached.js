import { getIntlLocale } from '../i18n/current.js';

/** @type {Map<string, Intl.NumberFormat | Intl.DateTimeFormat>} */
const cache = new Map();

/**
 * Etkin arayüz dilinde (modül 60) önbellekli `Intl` biçimlendirici; modül düzeyinde sabit 'tr-TR' yerine.
 * `const MONEY = numberFormat('money', {...})` → çağrıldığında `MONEY().format(x)`.
 * @param {string} name @param {Intl.NumberFormatOptions} options @returns {() => Intl.NumberFormat}
 */
export const numberFormat = (name, options) => () => cachedFormat('number', name, options);

/** @param {string} name @param {Intl.DateTimeFormatOptions} options @returns {() => Intl.DateTimeFormat} */
export const dateTimeFormat = (name, options) => () => cachedFormat('date', name, options);

function cachedFormat(kind, name, options) {
  const locale = getIntlLocale();
  const key = `${kind}|${name}|${locale}`;
  if (!cache.has(key)) cache.set(key, kind === 'number' ? new Intl.NumberFormat(locale, options) : new Intl.DateTimeFormat(locale, options));
  return cache.get(key);
}
