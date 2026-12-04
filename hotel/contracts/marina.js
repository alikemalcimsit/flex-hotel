import { MAX_STAY_NIGHTS } from './constants.js';
import { addMonthsClamped, nightsBetween, proRataFee } from './dormitory.js';
import { COUNTRY_CODES } from './front-desk.js';
import { expectedUpdatedAt, isoDayField } from './fields.js';
import { z } from './locale.js';
import { moneyInputField } from './reservations.js';
import { normalizeDecimalInput } from './decimal.js';

/**
 * Marina sözleşmeleri (modül 67 — ikinci dikey paket, bkz. `verticals.js`).
 *
 * ### Kavramlar
 *
 * - **Bağlama yeri = çekirdeğin odası.** İskele (`MarinaPier`: A, B, …) bağlama yerlerinden oluşur; her bağlama yeri
 *   bir `Room` satırıdır ("A-12") ve boy / en / su çekimi sınırını, elektrik gücünü ve sayaç numaralarını taşır
 *   (`MarinaBerth`). Oda tipi bağlama sınıfıdır ("12 m'ye kadar"): tarife ona göre seçilebilir.
 * - **Tekne kartı** (`MarinaBoat`): ad, tür, boy (LOA), en, su çekimi, bayrak, sahip (misafir kartı), kaptan, sigorta.
 * - **Bağlama sözleşmesi** (`MarinaContract`): günlük, aylık ya da sezonluk; bağlama yerine o süre için açılan
 *   **rezervasyon** + sözleşme satırı. Fiyat marina usulü: **metre başına** (tekne boyu yukarı yuvarlanır, tarifenin
 *   en küçük boyundan az sayılmaz) × gün / ay / sezon. Tutar rezervasyonun elle fiyatıdır, gecelere dağılır.
 * - **Sayaç okuma**: bağlama yerinin elektrik / su sayacı; tüketim × birim fiyat sözleşmenin folyosuna kalem olarak
 *   işlenir. Sözleşme yokken okuma yalnız başlangıç değeri olur.
 * - **Kara hizmetleri** (çekme, indirme, yıkama, karada bekleme): hizmet listesinden sipariş, tamamlanınca folyo kalemi.
 *
 * Bu dosya tarayıcıda da çalışır (form doğrulaması ve tutar önizlemesi aynı kuralı kullanır).
 */

const uuid = (message) => z.string().uuid({ message });

/* ─────────────── Sınırlar ─────────────── */

export const MARINA_PAGE_DEFAULT = 50;
export const MARINA_PAGE_MAX = 200;
/** Bir iskelede en fazla bağlama yeri. */
export const MARINA_MAX_BERTHS_PER_PIER = 200;
/** Aylık sözleşmede en fazla ay. */
export const MARINA_MAX_MONTHS = 12;
/** Tekne / bağlama yeri ölçü sınırları (m). */
export const MARINA_MAX_LENGTH = 150;
export const MARINA_MAX_BEAM = 40;
export const MARINA_MAX_DRAFT = 15;
/** Bir okumada makul en büyük tüketim (yazım hatasını yakalar: kWh / m³). */
export const MARINA_MAX_CONSUMPTION = Object.freeze({ ELECTRICITY: 50_000, WATER: 5_000 });
/** İskele planında en fazla gün. */
export const MARINA_PLAN_MAX_DAYS = 62;
export const MARINA_PLAN_DAY_OPTIONS = Object.freeze([14, 31, 62]);
/** Varsayılan ayar (satır yoksa). */
export const MARINA_DEFAULT_SETTINGS = Object.freeze({
  electricityPrice: '0',
  waterPrice: '0',
  lengthRounding: 'WHOLE_METER',
  expiryAlertDays: 7,
});

/* ─────────────── Sabitler (Prisma enum'larıyla birebir) ─────────────── */

export const MARINA_BOAT_TYPES = Object.freeze(['SAILBOAT', 'MOTORBOAT', 'GULET', 'CATAMARAN', 'RIB', 'OTHER']);
export const MARINA_BOAT_TYPE_LABELS = Object.freeze({
  SAILBOAT: 'Yelkenli',
  MOTORBOAT: 'Motoryat',
  GULET: 'Gulet',
  CATAMARAN: 'Katamaran',
  RIB: 'Şişme bot (RIB)',
  OTHER: 'Diğer',
});

export const MARINA_CONTRACT_KINDS = Object.freeze(['DAILY', 'MONTHLY', 'SEASONAL']);
export const MARINA_CONTRACT_KIND_LABELS = Object.freeze({ DAILY: 'Günlük', MONTHLY: 'Aylık', SEASONAL: 'Sezonluk' });
/** Tarifenin birimi (ekranda "€ / m / gün"). */
export const MARINA_CONTRACT_KIND_UNITS = Object.freeze({ DAILY: 'm / gün', MONTHLY: 'm / ay', SEASONAL: 'm / sezon' });

export const MARINA_METER_KINDS = Object.freeze(['ELECTRICITY', 'WATER']);
export const MARINA_METER_KIND_LABELS = Object.freeze({ ELECTRICITY: 'Elektrik', WATER: 'Su' });
export const MARINA_METER_UNITS = Object.freeze({ ELECTRICITY: 'kWh', WATER: 'm³' });

export const MARINA_SERVICE_UNITS = Object.freeze(['FIXED', 'PER_METER']);
export const MARINA_SERVICE_UNIT_LABELS = Object.freeze({ FIXED: 'Adet başına', PER_METER: 'Tekne metresi başına' });

export const MARINA_ORDER_STATUSES = Object.freeze(['PLANNED', 'DONE', 'CANCELLED']);
export const MARINA_ORDER_STATUS_LABELS = Object.freeze({ PLANNED: 'Planlandı', DONE: 'Yapıldı', CANCELLED: 'İptal' });

export const MARINA_LENGTH_ROUNDINGS = Object.freeze(['WHOLE_METER', 'HALF_METER']);
export const MARINA_LENGTH_ROUNDING_LABELS = Object.freeze({ WHOLE_METER: 'Bir üst metreye', HALF_METER: 'Bir üst yarım metreye' });

/** Sözleşmenin durumu (rezervasyonun durumundan). */
export const MARINA_CONTRACT_STATES = Object.freeze(['UPCOMING', 'BERTHED', 'ENDED', 'CANCELLED']);
export const MARINA_CONTRACT_STATE_LABELS = Object.freeze({ UPCOMING: 'Gelmedi', BERTHED: 'Bağlı', ENDED: 'Ayrıldı', CANCELLED: 'İptal' });
export function marinaContractState(reservationStatus) {
  if (reservationStatus === 'CHECKED_IN') return 'BERTHED';
  if (reservationStatus === 'CHECKED_OUT') return 'ENDED';
  if (reservationStatus === 'CANCELLED' || reservationStatus === 'NO_SHOW') return 'CANCELLED';
  return 'UPCOMING';
}
export const MARINA_CONTRACT_FILTERS = Object.freeze({
  ACTIVE: Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']),
  UPCOMING: Object.freeze(['PENDING', 'CONFIRMED']),
  BERTHED: Object.freeze(['CHECKED_IN']),
  ENDED: Object.freeze(['CHECKED_OUT']),
  CANCELLED: Object.freeze(['CANCELLED', 'NO_SHOW']),
});
export const MARINA_CONTRACT_FILTER_LABELS = Object.freeze({
  ACTIVE: 'Süren ve başlayacak',
  UPCOMING: 'Gelmedi',
  BERTHED: 'Bağlı',
  ENDED: 'Ayrıldı',
  CANCELLED: 'İptal',
  ALL: 'Tümü',
});

/* ─────────────── Hesaplar (saf) ─────────────── */

/** Ondalık metni → yüzde birlik tam sayı (ölçü ve tutar için; negatif yok). */
function toHundredths(value) {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(text);
  if (!match) throw new Error(`Geçersiz sayı: "${value}"`);
  const fraction = (match[2] ?? '').padEnd(4, '0');
  // Dört basamağa kadar kabul edilir; yüzde birliğe yuvarlanır (yarım yukarı).
  return Number(match[1]) * 100 + Math.round(Number(fraction) / 100);
}
const fromHundredths = (value) => `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;

/** Birim fiyat metni (4 ondalığa kadar) → on binde bir tam sayı (yuvarlamasız). */
function toTenThousandths(value) {
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(value).trim());
  if (!match) throw new Error(`Geçersiz fiyat: "${value}"`);
  return Number(match[1]) * 10_000 + Number((match[2] ?? '').padEnd(4, '0'));
}

/**
 * Faturalanan boy: tekne boyu yukarı yuvarlanır (bir üst metre ya da yarım metre); tarifenin en küçük boyundan az
 * sayılmaz. 11,2 m → 12 m (bir üst metre) / 11,5 m (yarım metre).
 * @param {string} length @param {{ rounding?: string, minLength?: string }} [options]
 * @returns {string} "12.00"
 */
export function marinaBilledLength(length, { rounding = 'WHOLE_METER', minLength = '0' } = {}) {
  const step = rounding === 'HALF_METER' ? 50 : 100;
  const raw = toHundredths(length);
  const rounded = Math.ceil(raw / step) * step;
  return fromHundredths(Math.max(rounded, toHundredths(minLength)));
}

/** Ölçü (m) karşılaştırması için. */
const meters = (value) => (value === null || value === undefined || value === '' ? null : toHundredths(value));

/**
 * Tekne bağlama yerine sığıyor mu? Sığmıyorsa sebepler (boy, en, su çekimi). Sınırı girilmemiş ölçü denetlenmez.
 * @param {{ length: string, beam: string, draft?: string | null }} boat
 * @param {{ maxLength: string, maxBeam: string, maxDraft?: string | null }} berth
 * @returns {string[]}
 */
export function boatFitProblems(boat, berth) {
  const problems = [];
  // Mesajda ondalık virgül (12,40 m): personel ekranı Türkçe.
  const text = (value) => String(value).replace('.', ',');
  if (meters(boat.length) > meters(berth.maxLength)) problems.push(`boy ${text(boat.length)} m > ${text(berth.maxLength)} m`);
  if (meters(boat.beam) > meters(berth.maxBeam)) problems.push(`en ${text(boat.beam)} m > ${text(berth.maxBeam)} m`);
  const draft = meters(boat.draft);
  const maxDraft = meters(berth.maxDraft);
  if (draft !== null && maxDraft !== null && draft > maxDraft) problems.push(`su çekimi ${text(boat.draft)} m > ${text(berth.maxDraft)} m`);
  return problems;
}

/**
 * Sözleşmenin dönemi ve birim sayısı.
 * - Günlük: başlangıç → bitiş (gece sayısı).
 * - Aylık: başlangıç + ay sayısı (ay sonu kırpılır).
 * - Sezonluk: tarifenin sezonu (başlangıç sezon içinde, bitiş sezon sonu); birim 1.
 * @param {{ kind: string, startDate: string, endDate?: string | null, months?: number | null, season?: { start: string, end: string } | null }} input
 * @returns {{ startDate: string, endDate: string, units: number, nights: number }}
 */
export function marinaContractPeriod({ kind, startDate, endDate = null, months = null, season = null }) {
  if (kind === 'DAILY') {
    if (!endDate) throw new Error('Günlük sözleşmede bitiş günü gerekli');
    const nights = nightsBetween(startDate, endDate);
    return { startDate, endDate, units: nights, nights };
  }
  if (kind === 'MONTHLY') {
    const count = Math.max(1, Math.min(MARINA_MAX_MONTHS, Math.trunc(months ?? 1)));
    const end = addMonthsClamped(startDate, count);
    return { startDate, endDate: end, units: count, nights: nightsBetween(startDate, end) };
  }
  if (!season) throw new Error('Sezonluk sözleşmede sezon gerekli');
  const start = startDate > season.start ? startDate : season.start;
  return { startDate: start, endDate: season.end, units: 1, nights: nightsBetween(start, season.end) };
}

/**
 * Sözleşme tutarı: metre fiyatı × faturalanan boy × birim (gün / ay / sezon); kuruşa yuvarlanır. Sezon ortasında
 * başlayan sezonluk sözleşmede kalan geceye düşen tutar öneri olarak döner (uygulamak yetkilinin indirimidir).
 * @param {{ kind: string, ratePerMeter: string, billedLength: string, units: number, season?: { start: string, end: string } | null, startDate?: string }} input
 * @returns {{ total: string, suggestedProRata: { nights: number, totalNights: number, suggested: string, discount: string } | null }}
 */
export function marinaContractTotal({ kind, ratePerMeter, billedLength: length, units, season = null, startDate = null }) {
  // Kuruş × santimetre / 100: tam sayıyla, kayan nokta birikmesin.
  const cents = Math.round((toHundredths(ratePerMeter) * toHundredths(length) * units) / 100);
  const total = fromHundredths(cents);
  const suggestedProRata =
    kind === 'SEASONAL' && season && startDate && startDate > season.start ? proRataFee({ fee: total, termStart: season.start, termEnd: season.end, from: startDate }) : null;
  return { total, suggestedProRata };
}

/**
 * Sayaç okumasının tüketimi ve tutarı. Sayaç değiştiyse (yeni sayaç sıfırdan) tüketim yeni değerdir. İlk okuma
 * (öncesi yok) başlangıç değeridir: tüketim 0.
 * @param {{ value: string, previousValue: string | null, meterReplaced?: boolean, unitPrice: string, kind: string }} input
 * @returns {{ consumption: string, amount: string, problem: string | null }}
 */
export function marinaMeterCharge({ value, previousValue, meterReplaced = false, unitPrice, kind }) {
  const current = toHundredths(value);
  let consumption = 0;
  if (meterReplaced) consumption = current;
  else if (previousValue !== null && previousValue !== undefined) consumption = current - toHundredths(previousValue);
  if (consumption < 0) {
    return { consumption: '0.00', amount: '0.00', problem: `Okunan değer önceki okumadan (${previousValue}) küçük; sayaç değiştiyse işaretleyin` };
  }
  if (consumption > (MARINA_MAX_CONSUMPTION[kind] ?? Infinity) * 100) {
    return { consumption: fromHundredths(consumption), amount: '0.00', problem: 'Tüketim olağan dışı yüksek; değeri kontrol edin' };
  }
  // tüketim (yüzde bir) × fiyat (on binde bir: 0,4550 €/kWh) / 10 000 = kuruş
  const amount = Math.round((consumption * toTenThousandths(unitPrice)) / 10_000);
  return { consumption: fromHundredths(consumption), amount: fromHundredths(amount), problem: null };
}

/**
 * Kara hizmeti tutarı: adet başına ya da tekne metresi başına × adet.
 * @param {{ unit: string, price: string, quantity: string, billedLength: string }} input
 */
export function marinaServiceCharge({ unit, price, quantity, billedLength: length }) {
  const base = unit === 'PER_METER' ? Math.round((toHundredths(price) * toHundredths(length)) / 100) : toHundredths(price);
  return fromHundredths(Math.round((base * toHundredths(quantity)) / 100));
}

/** Bağlama yeri numarası: iskele kodu + numara ("A" + "12" → "A-12"). */
export function berthNumber(pierCode, number) {
  return `${pierCode}-${number}`;
}

/**
 * Bağlama yerinin sıralama anahtarı: iskele kodu, sonra numaranın sayısı, sonra harfi — metin sırası doğal sıra olur
 * (A-2 < A-10 < A-10A < B-1). Listeler ve plan bu anahtarla sıralanır ve sayfalanır.
 * @param {string} pierCode @param {string} number
 */
export function berthSortKey(pierCode, number) {
  const match = /^(\d{1,4})([A-Z]?)$/.exec(number);
  const digits = match ? match[1].padStart(4, '0') : number;
  return `${pierCode.padEnd(4, ' ')}${digits}${match?.[2] ?? ''}`;
}

/* ─────────────── Alanlar ─────────────── */

const pageLimit = z.coerce
  .number({ error: 'Sayfa boyutu sayı olmalı' })
  .int('Sayfa boyutu tam sayı olmalı')
  .min(1, 'Sayfa boyutu en az 1')
  .max(MARINA_PAGE_MAX, `Sayfa boyutu en fazla ${MARINA_PAGE_MAX}`)
  .default(MARINA_PAGE_DEFAULT);
const cursorField = z.string().max(200, 'Geçersiz sayfa imleci').optional();
const searchField = z.string().trim().max(120, 'Arama en fazla 120 karakter').optional();

/** @param {string} label @param {number} max */
const optionalText = (label, max) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter`)
    .transform((value) => value || null)
    .nullish();

/** @param {string} label @param {number} min @param {number} max */
const requiredText = (label, min, max) =>
  z
    .string({ error: `${label} zorunlu` })
    .trim()
    .min(min, min > 1 ? `${label} en az ${min} karakter` : `${label} zorunlu`)
    .max(max, `${label} en fazla ${max} karakter`);

/**
 * Ölçü alanı (m): 0'dan büyük, iki ondalığa kadar, üst sınırlı. Virgül kabul edilir.
 * @param {string} label @param {number} max
 */
const measureField = (label, max) =>
  z.union([z.string(), z.number()], { error: `${label} girin` }).transform((value, ctx) => {
    const text = normalizeDecimalInput(value);
    if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0) {
      ctx.addIssue({ code: 'custom', message: `${label} 0'dan büyük bir sayı olmalı (ör. 12,5)` });
      return z.NEVER;
    }
    if (Number(text) > max) {
      ctx.addIssue({ code: 'custom', message: `${label} en fazla ${max} m` });
      return z.NEVER;
    }
    return Number(text).toFixed(2);
  });
const optionalMeasure = (label, max) =>
  z.preprocess((value) => (value === '' || value === null ? undefined : value), measureField(label, max).optional()).transform((value) => value ?? null);

/** Birim fiyat (4 ondalığa kadar: kWh fiyatı 0,4550). */
const unitPriceField = z.union([z.string(), z.number()], { error: 'Fiyat girin' }).transform((value, ctx) => {
  const text = normalizeDecimalInput(value, 4);
  if (!/^\d+(\.\d{1,4})?$/.test(text)) {
    ctx.addIssue({ code: 'custom', message: 'Fiyat geçersiz (ör. 0,45; en fazla 4 ondalık)' });
    return z.NEVER;
  }
  if (Number(text) > 100_000) {
    ctx.addIssue({ code: 'custom', message: 'Fiyat çok yüksek; yazım hatası olabilir' });
    return z.NEVER;
  }
  return text;
});

/** Sayaç değeri (iki ondalığa kadar). */
const meterValueField = z.union([z.string(), z.number()], { error: 'Sayaç değerini girin' }).transform((value, ctx) => {
  const text = normalizeDecimalInput(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) > 99_999_999) {
    ctx.addIssue({ code: 'custom', message: 'Sayaç değeri geçersiz (ör. 15234,5)' });
    return z.NEVER;
  }
  return Number(text).toFixed(2);
});

const quantityField = z.union([z.string(), z.number()], { error: 'Adet girin' }).transform((value, ctx) => {
  const text = normalizeDecimalInput(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0 || Number(text) > 1000) {
    ctx.addIssue({ code: 'custom', message: 'Adet 0 ile 1000 arasında olmalı (ör. 1 ya da 3,5 gün)' });
    return z.NEVER;
  }
  return Number(text).toFixed(2);
});

const codeField = z
  .string({ error: 'İskele kodu zorunlu' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,4}$/, 'İskele kodu 1–4 harf / rakam (ör. A, B, P1)');
const berthNoField = z
  .string({ error: 'Numara zorunlu' })
  .trim()
  .regex(/^[0-9]{1,4}[A-Z]?$/, 'Numara 1–4 rakam, isteğe bağlı bir harf (ör. 12, 12A)');

/* ─────────────── İskeleler ve bağlama yerleri ─────────────── */

export const marinaPierSchema = z.object({
  code: codeField,
  name: requiredText('İskele adı', 2, 60),
  notes: optionalText('Not', 300),
});
export const marinaPierUpdateSchema = marinaPierSchema.extend({ expectedUpdatedAt });

const berthShape = {
  roomTypeId: uuid('Bağlama sınıfını seçin'),
  maxLength: measureField('En büyük boy', MARINA_MAX_LENGTH),
  maxBeam: measureField('En büyük en', MARINA_MAX_BEAM),
  maxDraft: optionalMeasure('En büyük su çekimi', MARINA_MAX_DRAFT),
  powerAmps: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number({ error: 'Güç sayı olmalı' }).int('Güç tam sayı olmalı').min(0, 'Güç negatif olamaz').max(1000, 'Güç en fazla 1000 A').optional(),
  ),
  hasWater: z.boolean().default(true),
  electricMeterNo: optionalText('Elektrik sayaç no', 40),
  waterMeterNo: optionalText('Su sayaç no', 40),
  notes: optionalText('Not', 300),
};

/** Tek bağlama yeri. */
export const marinaBerthCreateSchema = z.object({ pierId: uuid('İskele seçin'), number: berthNoField, ...berthShape });
/** Aynı ölçüde bir dizi bağlama yeri (1, 2, … n): yeni iskeleyi tek seferde doldurmak için. */
export const marinaBerthBulkSchema = z
  .object({
    pierId: uuid('İskele seçin'),
    from: z.coerce.number({ error: 'Başlangıç numarası sayı olmalı' }).int().min(1, 'Numara 1 ve üstü').max(9999),
    count: z.coerce.number({ error: 'Adet sayı olmalı' }).int().min(1, 'En az 1').max(MARINA_MAX_BERTHS_PER_PIER, `En fazla ${MARINA_MAX_BERTHS_PER_PIER}`),
    ...berthShape,
  })
  .superRefine((value, ctx) => {
    if (value.from + value.count - 1 > 9999) ctx.addIssue({ code: 'custom', path: ['count'], message: 'Numara 9999\'u geçemez' });
  });
export const marinaBerthUpdateSchema = z.object({ ...berthShape, expectedUpdatedAt });

export const marinaBerthListQuerySchema = z.object({
  pierId: uuid('Geçersiz iskele').optional(),
  search: searchField,
  minLength: optionalMeasure('Boy', MARINA_MAX_LENGTH).optional(),
  cursor: cursorField,
  limit: pageLimit,
});

export const marinaParamSchema = z.object({ id: uuid('Geçersiz kayıt') });

/* ─────────────── Tekne kartı ─────────────── */

const boatShape = {
  name: requiredText('Tekne adı', 2, 80),
  type: z.enum(MARINA_BOAT_TYPES, { error: 'Tekne türünü seçin' }),
  length: measureField('Boy (LOA)', MARINA_MAX_LENGTH),
  beam: measureField('En', MARINA_MAX_BEAM),
  draft: optionalMeasure('Su çekimi', MARINA_MAX_DRAFT),
  flag: z
    .string({ error: 'Bayrak seçin' })
    .trim()
    .toUpperCase()
    .refine((value) => COUNTRY_CODES.includes(value), { message: 'Bayrak listeden seçilmeli' }),
  registrationNo: optionalText('Ruhsat / sicil no', 40),
  homePort: optionalText('Bağlama limanı', 60),
  captainName: optionalText('Kaptan adı', 120),
  captainPhone: z
    .string()
    .trim()
    .max(40, 'Telefon en fazla 40 karakter')
    .refine((value) => value === '' || (/^\+?[\d\s()-]{7,}$/.test(value) && value.replace(/\D/g, '').length >= 7), { message: 'Telefon geçersiz' })
    .transform((value) => value || null)
    .nullish(),
  insuranceCompany: optionalText('Sigorta şirketi', 80),
  insurancePolicyNo: optionalText('Poliçe no', 60),
  insuranceExpiresOn: isoDayField.nullish(),
  notes: optionalText('Not', 1000),
};

/** Tekne kartı: sahibi var olan misafir kartı (`ownerGuestId`) ya da yeni kart (`owner`). */
export const marinaBoatCreateSchema = z
  .object({
    ownerGuestId: uuid('Geçersiz sahip').nullish(),
    owner: z
      .object({
        firstName: requiredText('Sahibin adı', 1, 100),
        lastName: requiredText('Sahibin soyadı', 1, 100),
        phone: optionalText('Telefon', 40),
        email: optionalText('E-posta', 200),
        nationality: z
          .string()
          .trim()
          .toUpperCase()
          .refine((value) => value === '' || COUNTRY_CODES.includes(value), { message: 'Uyruk listeden seçilmeli' })
          .transform((value) => value || null)
          .nullish(),
      })
      .refine((value) => value.phone || value.email, { path: ['phone'], message: 'Sahibe ulaşmak için telefon ya da e-posta girin' })
      .nullish(),
    forceNewGuest: z.boolean().default(false),
    ...boatShape,
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.ownerGuestId) === Boolean(value.owner)) {
      ctx.addIssue({ code: 'custom', path: ['ownerGuestId'], message: 'Var olan bir misafir kartını sahip seçin ya da yeni sahip bilgisi girin' });
    }
  });
export const marinaBoatUpdateSchema = z.object({ ...boatShape, expectedUpdatedAt });

export const MARINA_BOAT_FILTERS = Object.freeze(['ALL', 'BERTHED', 'ACTIVE', 'NO_CONTRACT', 'INSURANCE']);
export const MARINA_BOAT_FILTER_LABELS = Object.freeze({
  ALL: 'Tümü',
  BERTHED: 'Bağlı',
  ACTIVE: 'Sözleşmesi süren / başlayacak',
  NO_CONTRACT: 'Sözleşmesi yok',
  INSURANCE: 'Sigortası girilmemiş, bitmiş ya da 30 gün içinde bitecek',
});
export const MARINA_INSURANCE_WARN_DAYS = 30;
export const marinaBoatListQuerySchema = z.object({
  search: searchField,
  filter: z.enum(MARINA_BOAT_FILTERS, { error: 'Geçersiz süzgeç' }).default('ALL'),
  cursor: cursorField,
  limit: pageLimit,
});

/* ─────────────── Tarife ─────────────── */

export const marinaTariffSchema = z
  .object({
    name: requiredText('Tarife adı', 2, 80),
    kind: z.enum(MARINA_CONTRACT_KINDS, { error: 'Sözleşme türünü seçin' }),
    /** Boşsa bütün bağlama sınıflarına. */
    roomTypeId: uuid('Geçersiz bağlama sınıfı').nullish(),
    ratePerMeter: moneyInputField,
    minLength: optionalMeasure('En küçük boy', MARINA_MAX_LENGTH),
    seasonStart: isoDayField.nullish(),
    seasonEnd: isoDayField.nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'SEASONAL') {
      if (!value.seasonStart) ctx.addIssue({ code: 'custom', path: ['seasonStart'], message: 'Sezonun başlangıcını girin' });
      if (!value.seasonEnd) ctx.addIssue({ code: 'custom', path: ['seasonEnd'], message: 'Sezonun bitişini girin' });
      if (value.seasonStart && value.seasonEnd) {
        if (value.seasonEnd <= value.seasonStart) ctx.addIssue({ code: 'custom', path: ['seasonEnd'], message: 'Sezon bitişi başlangıçtan sonra olmalı' });
        else if (nightsBetween(value.seasonStart, value.seasonEnd) > MAX_STAY_NIGHTS) ctx.addIssue({ code: 'custom', path: ['seasonEnd'], message: `Sezon en fazla ${MAX_STAY_NIGHTS} gece` });
      }
    } else if (value.seasonStart || value.seasonEnd) {
      ctx.addIssue({ code: 'custom', path: ['seasonStart'], message: 'Sezon tarihleri yalnız sezonluk tarifede' });
    }
  });
export const marinaTariffUpdateSchema = z.object({ active: z.boolean(), expectedUpdatedAt });
export const marinaTariffListQuerySchema = z.object({
  kind: z.enum(MARINA_CONTRACT_KINDS, { error: 'Geçersiz tür' }).optional(),
  includeInactive: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
  limit: pageLimit,
});

/* ─────────────── Bağlama sözleşmesi ─────────────── */

export const marinaContractCreateSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    boatId: uuid('Tekne seçin'),
    berthId: uuid('Bağlama yeri seçin'),
    tariffId: uuid('Tarife seçin'),
    startDate: isoDayField,
    /** Günlük: ayrılış günü. */
    endDate: isoDayField.nullish(),
    /** Aylık: ay sayısı. */
    months: z.coerce.number({ error: 'Ay sayısı sayı olmalı' }).int().min(1, 'En az 1 ay').max(MARINA_MAX_MONTHS, `En fazla ${MARINA_MAX_MONTHS} ay`).nullish(),
    discountAmount: moneyInputField.default('0'),
    discountReason: optionalText('İndirim gerekçesi', 200),
    notes: optionalText('Not', 500),
  })
  .superRefine((value, ctx) => {
    if (value.endDate && value.endDate <= value.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Ayrılış başlangıçtan sonra olmalı' });
    if (value.endDate && nightsBetween(value.startDate, value.endDate) > MAX_STAY_NIGHTS) ctx.addIssue({ code: 'custom', path: ['endDate'], message: `En fazla ${MAX_STAY_NIGHTS} gece` });
    if (Number(value.discountAmount) > 0 && !value.discountReason) ctx.addIssue({ code: 'custom', path: ['discountReason'], message: 'İndirimin gerekçesini yazın' });
  });

export const marinaContractListQuerySchema = z.object({
  filter: z.enum([...Object.keys(MARINA_CONTRACT_FILTERS), 'ALL'], { error: 'Geçersiz süzgeç' }).default('ACTIVE'),
  kind: z.enum(MARINA_CONTRACT_KINDS, { error: 'Geçersiz tür' }).optional(),
  pierId: uuid('Geçersiz iskele').optional(),
  search: searchField,
  cursor: cursorField,
  limit: pageLimit,
});

/** Sözleşme formu: tekneye uygun, tarihlerde boş bağlama yerleri. */
export const marinaBerthOptionsQuerySchema = z.object({
  boatId: uuid('Tekne seçin'),
  tariffId: uuid('Tarife seçin'),
  startDate: isoDayField,
  endDate: isoDayField.optional(),
  months: z.coerce.number().int().min(1).max(MARINA_MAX_MONTHS).optional(),
  pierId: uuid('Geçersiz iskele').optional(),
  limit: pageLimit,
});

/* ─────────────── Sayaç ─────────────── */

export const marinaMeterReadingSchema = z.object({
  berthId: uuid('Bağlama yeri seçin'),
  kind: z.enum(MARINA_METER_KINDS, { error: 'Sayaç türünü seçin' }),
  value: meterValueField,
  meterReplaced: z.boolean().default(false),
  note: optionalText('Not', 200),
  /** Formun istek kimliği (çift gönderim ikinci okuma / ikinci kalem yazmaz). */
  requestId: uuid('Geçersiz istek kimliği'),
});
export const marinaMeterListQuerySchema = z.object({
  berthId: uuid('Geçersiz bağlama yeri').optional(),
  kind: z.enum(MARINA_METER_KINDS, { error: 'Geçersiz tür' }).optional(),
  from: isoDayField.optional(),
  to: isoDayField.optional(),
  cursor: cursorField,
  limit: pageLimit,
});
/** Son okumayı geri alma (yanlış yazılan değer): gerekçe zorunlu. */
export const marinaReadingVoidSchema = z.object({ reason: requiredText('Gerekçe', 3, 200) });
/** Sayaç turu: bir iskelenin bağlama yerleri ve son okumaları (okuma ekranı). */
export const marinaMeterRoundQuerySchema = z.object({ pierId: uuid('İskele seçin'), kind: z.enum(MARINA_METER_KINDS, { error: 'Sayaç türünü seçin' }) });

/* ─────────────── Kara hizmetleri ─────────────── */

export const marinaServiceSchema = z.object({
  name: requiredText('Hizmet adı', 2, 80),
  unit: z.enum(MARINA_SERVICE_UNITS, { error: 'Fiyat birimini seçin' }),
  price: moneyInputField,
  active: z.boolean().default(true),
});
export const marinaServiceUpdateSchema = marinaServiceSchema.extend({ expectedUpdatedAt });
export const marinaServiceListQuerySchema = z.object({
  includeInactive: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
  limit: pageLimit,
});

export const marinaOrderCreateSchema = z.object({
  requestId: uuid('Geçersiz istek kimliği'),
  boatId: uuid('Tekne seçin'),
  serviceId: uuid('Hizmet seçin'),
  plannedFor: isoDayField,
  quantity: quantityField.default('1'),
  note: optionalText('Not', 300),
});
export const marinaOrderActionSchema = z.object({
  action: z.enum(['COMPLETE', 'CANCEL'], { error: 'Geçersiz işlem' }),
  reason: optionalText('Gerekçe', 200),
  expectedUpdatedAt,
});
export const marinaOrderListQuerySchema = z.object({
  status: z.enum(MARINA_ORDER_STATUSES, { error: 'Geçersiz durum' }).optional(),
  boatId: uuid('Geçersiz tekne').optional(),
  from: isoDayField.optional(),
  to: isoDayField.optional(),
  cursor: cursorField,
  limit: pageLimit,
});

/* ─────────────── İskele planı ve ayar ─────────────── */

export const marinaPlanQuerySchema = z.object({
  from: isoDayField,
  days: z.coerce.number({ error: 'Gün sayısı sayı olmalı' }).int().min(1).max(MARINA_PLAN_MAX_DAYS, `En fazla ${MARINA_PLAN_MAX_DAYS} gün`).default(31),
  pierId: uuid('İskele seçin').optional(),
});

export const marinaSettingsSchema = z.object({
  electricityPrice: unitPriceField,
  waterPrice: unitPriceField,
  lengthRounding: z.enum(MARINA_LENGTH_ROUNDINGS, { error: 'Yuvarlama seçin' }),
  expiryAlertDays: z.coerce.number({ error: 'Gün sayı olmalı' }).int().min(0, 'Gün negatif olamaz').max(60, 'En fazla 60 gün'),
});
