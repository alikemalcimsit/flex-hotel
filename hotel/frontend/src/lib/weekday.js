import { tNow } from '../i18n/translate.js';

/**
 * Kısa gün adı (etkin dilde): 1 = pazartesi … 7 = pazar. Adın ilk üç harfi kullanılmaz — Türkçede pazartesi de pazar da
 * "Paz" olur.
 * @param {number} day
 */
export const weekdayShort = (day) => tNow(`pos.weekdayShort.${day}`);
