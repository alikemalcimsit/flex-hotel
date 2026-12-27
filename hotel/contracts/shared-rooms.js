import { z } from './locale.js';
import { dateField, expectedUpdatedAt } from './fields.js';
import { MAX_PRICE_NOTE_LENGTH, MAX_RESERVATION_NOTES_LENGTH, guestChoiceShape, moneyInputField, refineGuestChoice, refineStay } from './reservations.js';

/**
 * Paylaşımlı oda (107, paket C): iki ayrı rezervasyon aynı odada. Kongre otellerinde iki katılımcı aynı odada kalır ama
 * rezervasyonları, tarihleri ve hesapları ayrıdır.
 */

const uuid = (message) => z.string({ error: message }).uuid({ message });

const trimmedOptional = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter olabilir`)
    .nullish()
    .transform((value) => value || null);

/** Bir odayı paylaşabilecek en çok rezervasyon (oda tipinin kişi kapasitesi ayrıca denetlenir). */
export const MAX_ROOM_SHARERS = 4;

export const SHARE_PRICE_MODES = Object.freeze(['EQUAL', 'OWN', 'NONE']);
export const SHARE_PRICE_LABELS = Object.freeze({
  EQUAL: 'Oda ücretini eşit böl',
  OWN: 'Kendi fiyatını ödesin',
  NONE: 'Oda ücretinin tamamı diğer misafirde kalsın',
});

/** Paylaşımlı odanın misafiri taşınırken: hepsi birlikte mi, yalnız bu misafir mi (paylaşımdan ayrılır). */
export const SHARE_MOVE_MODES = Object.freeze(['TOGETHER', 'SEPARATE']);

const partyField = (label, min) =>
  z.coerce.number({ error: `${label} sayısı geçersiz` }).int(`${label} sayısı tam sayı olmalı`).min(min, `${label} en az ${min} olmalı`).max(20, `${label} en fazla 20 olabilir`);

const sharerStayShape = {
  checkIn: dateField,
  checkOut: dateField,
  adults: partyField('Yetişkin', 1).default(1),
  children: partyField('Çocuk', 0).default(0),
  priceMode: z.enum(SHARE_PRICE_MODES, { error: 'Oda ücretinin nasıl paylaşılacağını seçin' }).default('EQUAL'),
  /** Yalnız "kendi fiyatı" seçiliyken: elle toplam ve gerekçesi (`reservations.price_override`). */
  manualTotal: moneyInputField.nullish(),
  priceNote: trimmedOptional(MAX_PRICE_NOTE_LENGTH, 'Fiyat gerekçesi'),
};

/** @param {any} value @param {import('zod').RefinementCtx} ctx */
function refineSharerPrice(value, ctx) {
  if (value.manualTotal === null || value.manualTotal === undefined) return;
  if (value.priceMode !== 'OWN') ctx.addIssue({ code: 'custom', path: ['manualTotal'], message: 'Elle fiyat yalnız "Kendi fiyatını ödesin" seçiliyken girilir' });
  if (!value.priceNote) ctx.addIssue({ code: 'custom', path: ['priceNote'], message: 'Elle fiyatın gerekçesini yazın' });
}

/** Odaya ikinci misafir: ayrı rezervasyon açılır, oda tipi / pansiyon / acente / grup ev sahibi rezervasyondan gelir. */
export const createSharerSchema = z
  .object({
    ...guestChoiceShape,
    ...sharerStayShape,
    notes: trimmedOptional(MAX_RESERVATION_NOTES_LENGTH, 'Not'),
    requestId: uuid('Geçersiz istek kimliği'),
    expectedUpdatedAt,
  })
  // Kongre listesinde ikinci misafirin çoğu zaman yalnız adı olur; ulaşmak için odanın ilk rezervasyonu yeter.
  .superRefine((value, ctx) => refineGuestChoice(value, ctx, { contactRequired: false }))
  .superRefine(refineStay)
  .superRefine(refineSharerPrice);

/** Paylaşımın fiyat önizlemesi (yazmadan). */
export const sharerPreviewSchema = z.object(sharerStayShape).superRefine(refineStay).superRefine(refineSharerPrice);

/** Zaten açılmış iki rezervasyonu aynı odada birleştirir; fiyatlar değişmez. */
export const linkSharerSchema = z.object({ otherReservationId: uuid('Paylaşacak rezervasyonu seçin'), expectedUpdatedAt });

export const leaveShareSchema = z.object({ expectedUpdatedAt });

export const shareCandidatesQuerySchema = z.object({ search: z.string().trim().max(80, 'Arama en fazla 80 karakter').optional() });

const DAY_MS = 86_400_000;
const dayOf = (value) => Math.floor(new Date(value).getTime() / DAY_MS);

/** İki konaklamanın ortak gecesi var mı (çıkış günü sayılmaz). */
export function staysOverlap(a, b) {
  return dayOf(a.checkIn) < dayOf(b.checkOut) && dayOf(b.checkIn) < dayOf(a.checkOut);
}

/**
 * Aynı odadaki konaklamaların en kalabalık gecesindeki kişi sayısı. Kalabalık yalnız bir girişte artar: girişleri denemek yeter.
 * @param {Array<{ checkIn: Date | string, checkOut: Date | string, adults: number, children: number }>} stays
 * @returns {{ adults: number, children: number }}
 */
export function peakParty(stays) {
  const peak = { adults: 0, children: 0 };
  for (const { checkIn } of stays) {
    const day = dayOf(checkIn);
    const present = stays.filter((stay) => dayOf(stay.checkIn) <= day && day < dayOf(stay.checkOut));
    peak.adults = Math.max(peak.adults, present.reduce((sum, stay) => sum + stay.adults, 0));
    peak.children = Math.max(peak.children, present.reduce((sum, stay) => sum + stay.children, 0));
  }
  return peak;
}

/**
 * Tutarı eşit böler; kuruş artığı ilk paylara gider, toplam korunur.
 * @param {string} total "1000.01" @param {number} parts
 * @returns {string[]}
 */
export function splitEvenly(total, parts) {
  const cents = Math.round(Number(total) * 100);
  const base = Math.floor(cents / parts);
  const extra = cents - base * parts;
  return Array.from({ length: parts }, (_, index) => ((base + (index < extra ? 1 : 0)) / 100).toFixed(2));
}
