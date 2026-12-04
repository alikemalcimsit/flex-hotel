import { MAX_STAY_NIGHTS } from './constants.js';
import { addMonthsClamped, nightsBetween } from './dormitory.js';
import { expectedUpdatedAt, isoDayField } from './fields.js';
import { COUNTRY_CODES } from './front-desk.js';
import { z } from './locale.js';
import { moneyInputField } from './reservations.js';
import { normalizeDecimalInput } from './decimal.js';

/**
 * Apart / rezidans sözleşmeleri (modül 64; üçüncü dikey paket, 65 / 67 deseni).
 *
 * - **Daire = çekirdeğin odası** (+ `ApartmentUnit` bilgileri); **kira sözleşmesi = daireye açılan rezervasyon** (en çok 12 ay;
 *   uzatma ardışık yeni sözleşme). Kira gecelere ay ay dağılır (`rentNights`): tam ay = aylık kira, kısmi ay orantılı.
 * - **Aylık döngü:** dönem = takvim ayı ∩ sözleşme. Dönem bitince aidat yazılır, dönem folyosu kiracının carisine aktarılıp kapanır
 *   (fatura taslağı çekirdekten), sonraki ay yeni folyoda (`leasePeriods`, `periodIsDue`).
 * - **Sayaç:** tüketim × birim fiyat (ayar) → dairede oturan kiracının folyosu.
 */

export const LEASE_MAX_MONTHS = 12;
export const APARTMENT_LAYOUTS = Object.freeze(['1+0', '1+1', '2+1', '3+1', '4+1', '5+1']);
export const APARTMENT_METER_KINDS = Object.freeze(['ELECTRICITY', 'WATER', 'GAS', 'HEATING']);
export const APARTMENT_METER_KIND_LABELS = Object.freeze({ ELECTRICITY: 'Elektrik', WATER: 'Su', GAS: 'Doğalgaz', HEATING: 'Isınma (pay ölçer)' });
export const APARTMENT_METER_UNITS = Object.freeze({ ELECTRICITY: 'kWh', WATER: 'm³', GAS: 'm³', HEATING: 'birim' });
/** Olağan dışı tüketim sınırı (bir okumada). */
export const APARTMENT_MAX_CONSUMPTION = Object.freeze({ ELECTRICITY: 20_000, WATER: 2_000, GAS: 5_000, HEATING: 50_000 });
export const APARTMENT_DEFAULT_SETTINGS = Object.freeze({ autoBilling: true, meterPrices: Object.freeze({ ELECTRICITY: '3.2000', WATER: '45.0000', GAS: '12.5000', HEATING: '1.0000' }) });

export const LEASE_STATES = Object.freeze(['UPCOMING', 'ACTIVE', 'ENDED', 'CANCELLED']);
export const LEASE_STATE_LABELS = Object.freeze({ UPCOMING: 'Başlamadı', ACTIVE: 'Oturuyor', ENDED: 'Bitti', CANCELLED: 'İptal' });
/** @param {string} reservationStatus */
export function leaseState(reservationStatus) {
  if (reservationStatus === 'CHECKED_IN') return 'ACTIVE';
  if (reservationStatus === 'CHECKED_OUT') return 'ENDED';
  if (reservationStatus === 'CANCELLED' || reservationStatus === 'NO_SHOW') return 'CANCELLED';
  return 'UPCOMING';
}
export const LEASE_PERIOD_STATUSES = Object.freeze(['DONE', 'FAILED']);
export const LEASE_PERIOD_STATUS_LABELS = Object.freeze({ DONE: 'Faturaya hazır', FAILED: 'Elle bakılmalı' });

/* ─────────────── Saf kurallar ─────────────── */

const cents = (value) => Math.round(Number(value ?? 0) * 100);
const fromCents = (value) => (value / 100).toFixed(2);
const DAY_MS = 86_400_000;
const addDays = (day, count) => new Date(new Date(`${day}T00:00:00Z`).getTime() + count * DAY_MS).toISOString().slice(0, 10);
/** "YYYY-AA" ayının gün sayısı. @param {string} period */
const daysInMonth = (period) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate();

/**
 * Sözleşmenin dönemleri: takvim ayı ∩ [başlangıç, bitiş). `to` dahil olmayan son gün (sonraki gün).
 * @param {string} startDate @param {string} endDate
 * @returns {Array<{ period: string, from: string, to: string, days: number, monthDays: number }>}
 */
export function leasePeriods(startDate, endDate) {
  const periods = [];
  let cursor = startDate;
  while (cursor < endDate) {
    const period = cursor.slice(0, 7);
    const monthEnd = addDays(`${period}-${String(daysInMonth(period)).padStart(2, '0')}`, 1);
    const to = monthEnd < endDate ? monthEnd : endDate;
    periods.push({ period, from: cursor, to, days: nightsBetween(cursor, to), monthDays: daysInMonth(period) });
    cursor = to;
  }
  return periods;
}

/** Dönemin tutarı: tam ay = aylık tutar, kısmi ay = tutar × gün / ayın günü. @param {string} monthly @param {{ days: number, monthDays: number }} period */
export const periodAmount = (monthly, period) => fromCents(period.days === period.monthDays ? cents(monthly) : Math.round((cents(monthly) * period.days) / period.monthDays));

/**
 * Kiranın geceleri: her dönemin tutarı gecelerine eşit dağılır, kuruş farkı dönemin son gecesine.
 * @param {{ startDate: string, endDate: string, monthlyRent: string }} input
 * @returns {{ nights: Array<{ date: string, amount: string }>, total: string }}
 */
export function rentNights({ startDate, endDate, monthlyRent }) {
  const nights = [];
  let total = 0;
  for (const period of leasePeriods(startDate, endDate)) {
    const amount = cents(periodAmount(monthlyRent, period));
    const each = Math.floor(amount / period.days);
    for (let index = 0; index < period.days; index += 1) {
      const value = index === period.days - 1 ? amount - each * (period.days - 1) : each;
      nights.push({ date: addDays(period.from, index), amount: fromCents(value) });
    }
    total += amount;
  }
  return { nights, total: fromCents(total) };
}

/**
 * Dönemin döngüsü çalışabilir mi: dönemin son gecesinin gün kapanışı yapılmış (iş günü ≥ dönem sonu `to`) ya da konaklama
 * bitmiş (çıkış). @param {{ to: string }} period @param {string} businessDay @param {boolean} ended
 */
export const periodIsDue = (period, businessDay, ended) => ended || businessDay >= period.to;

/**
 * Sayaç tüketimi ve tutarı (iki ondalık tüketim, dört ondalık birim fiyat).
 * @param {{ value: string, previousValue: string | null, meterReplaced?: boolean, unitPrice: string, kind: string }} input
 */
export function apartmentMeterCharge({ value, previousValue, meterReplaced = false, unitPrice, kind }) {
  const current = Math.round(Number(value) * 100);
  let consumption = 0;
  if (meterReplaced) consumption = current;
  else if (previousValue !== null && previousValue !== undefined) consumption = current - Math.round(Number(previousValue) * 100);
  if (consumption < 0) return { consumption: '0.00', amount: '0.00', problem: `Okunan değer önceki okumadan (${previousValue}) küçük; sayaç değiştiyse işaretleyin` };
  if (consumption > (APARTMENT_MAX_CONSUMPTION[kind] ?? Infinity) * 100) return { consumption: fromCents(consumption), amount: '0.00', problem: 'Tüketim olağan dışı yüksek; değeri kontrol edin' };
  const amount = Math.round((consumption * Math.round(Number(unitPrice) * 10_000)) / 10_000);
  return { consumption: fromCents(consumption), amount: fromCents(amount), problem: null };
}

/* ─────────────── Şemalar ─────────────── */

const uuid = (message) => z.string().uuid({ message });
const text = (label, max) => z.string().trim().max(max, `${label} en fazla ${max} karakter`).transform((value) => value || null).nullish();
const unitPriceField = z
  .union([z.string(), z.number()])
  .transform((value) => normalizeDecimalInput(value, 4))
  .refine((value) => /^\d{1,6}(\.\d{1,4})?$/.test(value), { message: 'Birim fiyat en çok 4 ondalık' });

export const apartmentUnitSchema = z.object({
  expectedUpdatedAt: z.union([expectedUpdatedAt, z.null()]).default(null),
  block: text('Blok', 20),
  floor: z.coerce.number().int().min(-5).max(200).nullish(),
  layout: z.enum(APARTMENT_LAYOUTS, { error: 'Daire tipini seçin' }).nullish(),
  grossM2: z.coerce.number().min(0).max(10_000).nullish(),
  netM2: z.coerce.number().min(0).max(10_000).nullish(),
  furnished: z.boolean().default(false),
  meterNumbers: z.partialRecord(z.enum(APARTMENT_METER_KINDS), z.string().trim().max(40)).default({}),
  defaultRent: moneyInputField.nullish(),
  defaultDues: moneyInputField.nullish(),
  notes: text('Not', 500),
});

export const apartmentSettingsSchema = z.object({
  expectedUpdatedAt: z.union([expectedUpdatedAt, z.null()]).default(null),
  autoBilling: z.boolean(),
  meterPrices: z.object(Object.fromEntries(APARTMENT_METER_KINDS.map((kind) => [kind, unitPriceField]))),
});

export const leaseCreateSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    unitId: uuid('Daire seçin'),
    /** Var olan misafir kartı ya da yeni kiracı bilgisi (`tenant`). */
    guestId: uuid('Kiracıyı seçin').nullish(),
    tenant: z
      .object({
        firstName: z.string({ error: 'Kiracının adını yazın' }).trim().min(1, 'Kiracının adını yazın').max(100),
        lastName: z.string({ error: 'Kiracının soyadını yazın' }).trim().min(1, 'Kiracının soyadını yazın').max(100),
        phone: text('Telefon', 40),
        email: text('E-posta', 200),
        nationality: z
          .string()
          .trim()
          .toUpperCase()
          .refine((value) => value === '' || COUNTRY_CODES.includes(value), { message: 'Uyruk listeden seçilmeli' })
          .transform((value) => value || null)
          .nullish(),
      })
      .refine((value) => value.phone || value.email, { path: ['phone'], message: 'Kiracıya ulaşmak için telefon ya da e-posta girin' })
      .nullish(),
    /** Aynı telefon / e-postada başka ada kart varsa yeni kart açmayı onaylar (`GUEST_MATCH`). */
    forceNewGuest: z.boolean().default(false),
    startDate: isoDayField,
    months: z.coerce.number({ error: 'Ay sayısı sayı olmalı' }).int().min(1, 'En az 1 ay').max(LEASE_MAX_MONTHS, `En fazla ${LEASE_MAX_MONTHS} ay (uzatma yeni sözleşmeyle)`).nullish(),
    /** Ay yerine bitiş günü (çıkış günü). */
    endDate: isoDayField.nullish(),
    monthlyRent: moneyInputField,
    monthlyDues: moneyInputField.default('0'),
    depositAmount: moneyInputField.default('0'),
    notes: text('Not', 500),
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.guestId) === Boolean(value.tenant)) ctx.addIssue({ code: 'custom', path: ['guestId'], message: 'Var olan bir misafir kartını seçin ya da yeni kiracı bilgisi girin' });
    if (!value.months && !value.endDate) ctx.addIssue({ code: 'custom', path: ['months'], message: 'Süreyi (ay) ya da bitiş gününü girin' });
    const end = value.endDate ?? (value.months ? addMonthsClamped(value.startDate, value.months) : null);
    if (end && end <= value.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Bitiş başlangıçtan sonra olmalı' });
    if (end && nightsBetween(value.startDate, end) > MAX_STAY_NIGHTS) ctx.addIssue({ code: 'custom', path: ['endDate'], message: `En fazla ${LEASE_MAX_MONTHS} ay (uzatma yeni sözleşmeyle)` });
    if (Number(value.monthlyRent) <= 0) ctx.addIssue({ code: 'custom', path: ['monthlyRent'], message: 'Aylık kirayı girin' });
  });

/** Sözleşmenin bitiş günü (çıkış). @param {{ startDate: string, months?: number | null, endDate?: string | null }} input */
export const leaseEndDate = (input) => input.endDate ?? addMonthsClamped(input.startDate, input.months);

export const leaseListQuerySchema = z.object({
  state: z.enum([...LEASE_STATES, 'ALL']).default('ACTIVE'),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const apartmentMeterReadingSchema = z.object({
  requestId: uuid('Geçersiz istek kimliği'),
  unitId: uuid('Daire seçin'),
  kind: z.enum(APARTMENT_METER_KINDS),
  value: z.union([z.string(), z.number()]).transform((value) => normalizeDecimalInput(value)).refine((value) => /^\d{1,9}(\.\d{1,2})?$/.test(value), { message: 'Sayaç değeri en çok 2 ondalık' }),
  meterReplaced: z.boolean().default(false),
  readOn: isoDayField.nullish(),
});
export const apartmentMeterUndoSchema = z.object({ reason: z.string({ error: 'Gerekçe yazın' }).trim().min(3, 'Gerekçe yazın').max(200) });

export const apartmentIdParamsSchema = z.object({ id: uuid('Geçersiz kayıt') });
