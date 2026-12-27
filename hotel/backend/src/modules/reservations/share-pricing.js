import { splitEvenly } from '@hotelos/hotel-contracts';
import { totalOf } from './rules.js';

/**
 * Oda paylaşımında gece fiyatları (paket C) — saf hesap.
 *
 * @typedef {{ date: string, amount: string, baseRate: string | null, multiplier: string | null, seasonName: string | null, discount?: string }} NightPrice
 */

/** Paylaşım fiyatının gerekçesi; rezervasyonun `priceNote` alanında durur. */
export const SHARE_PRICE_NOTES = Object.freeze({
  EQUAL: 'Oda ücreti oda arkadaşlarıyla eşit bölündü',
  NONE: 'Oda ücreti oda arkadaşının hesabında',
});

/**
 * Fiyatı oda paylaşımı mı belirledi? Elle girilmiş fiyattan farkı: gecelik payları bellidir, eklenen gece tek başına fiyatlanabilir.
 * @param {{ shareId?: string | null, priceMode: string, priceNote?: string | null }} reservation
 */
export function isSplitPrice({ shareId, priceMode, priceNote }) {
  return Boolean(shareId) && priceMode === 'MANUAL' && Object.values(SHARE_PRICE_NOTES).some((note) => priceNote?.includes(note));
}

/** Liste fiyatı olmayan (bölünmüş ya da bırakılmış) gece. @param {string} date @param {string} amount @returns {NightPrice} */
const plainNight = (date, amount) => ({ date, amount, baseRate: null, multiplier: null, seasonName: null, discount: '0.00' });

/**
 * Yeni oda arkadaşının geceleri ve odadakilerin değişen geceleri.
 *
 * - `EQUAL`: ortak gecede odanın o geceki toplamı herkese eşit bölünür (kuruş artığı odada ilk kalana); oda toplamı değişmez.
 * - `NONE`: ortak gece yeni misafire 0; odadakiler değişmez.
 * - `OWN`: bütün geceler yeni misafirin kendi fiyatıyla.
 *
 * Yeni misafirin odada yalnız kaldığı gecede bölüşecek kimse yoktur: her seçenekte kendi fiyatını öder.
 *
 * @param {{ mode: 'EQUAL' | 'OWN' | 'NONE', days: string[], own: NightPrice[], members: Array<{ id: string, nights: NightPrice[] }> }} input
 *   `own`: yeni misafirin kendi (liste) geceleri; yalnız gereken geceler verilebilir
 * @returns {{ nights: NightPrice[], total: string, changed: Array<{ id: string, nights: NightPrice[], total: string }> }}
 */
export function planSharePrices({ mode, days, own, members }) {
  const ownByDate = new Map(own.map((night) => [night.date, night]));
  const books = members.map((member) => ({ id: member.id, nights: new Map(member.nights.map((night) => [night.date, night])), touched: false }));

  const nights = days.map((date) => {
    const present = books.filter((book) => book.nights.has(date));
    if (mode === 'OWN' || present.length === 0) return ownByDate.get(date);
    if (mode === 'NONE') return plainNight(date, '0.00');
    const total = totalOf(present.map((book) => book.nights.get(date)));
    const parts = splitEvenly(total, present.length + 1);
    present.forEach((book, index) => {
      book.nights.set(date, plainNight(date, parts[index]));
      book.touched = true;
    });
    return plainNight(date, parts[present.length]);
  });

  const changed = books
    .filter((book) => book.touched)
    .map((book) => {
      const list = [...book.nights.values()];
      return { id: book.id, nights: list, total: totalOf(list) };
    });
  return { nights, total: totalOf(nights), changed };
}

/** Kendi fiyatı gereken geceler: `OWN`'da hepsi, yoksa odada kimsenin olmadığı geceler. */
export function daysNeedingOwnPrice({ mode, days, members }) {
  if (mode === 'OWN') return days;
  const covered = new Set(members.flatMap((member) => member.nights.map((night) => night.date)));
  return days.filter((date) => !covered.has(date));
}
