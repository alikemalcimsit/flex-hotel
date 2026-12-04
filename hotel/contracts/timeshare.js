import { expectedUpdatedAt, isoDayField } from './fields.js';
import { COUNTRY_CODES } from './front-desk.js';
import { z } from './locale.js';
import { moneyInputField } from './reservations.js';
import { normalizeDecimalInput } from './decimal.js';

/**
 * Devremülk (modül 66; dördüncü dikey paket, 64 / 65 / 67 deseni).
 *
 * - **Daire = çekirdeğin odası.** **Hisse (tapu)** = bir daire + yılın bir haftası (ör. A-12, 27. hafta) + sezon sınıfı
 *   (Kırmızı / Beyaz / Mavi). **Malik** = misafir kartı + malik carisi (+ puan üyeliği).
 * - **Devremülk haftası:** tesisin seçtiği gün (varsayılan cumartesi) giriş, ertesi aynı gün çıkış (7 gece). Yılın 1. haftası
 *   o yılın İLK giriş günüdür (1 Ocak'tan sonraki ilk cumartesi); N. hafta = ilk giriş günü + 7 × (N − 1). Yılda giriş günü 53
 *   kez geçiyorsa 53. hafta vardır (ör. cumartesi girişte 2028), yoksa 52. Ocak'ın ilk giriş gününden önceki günleri bir önceki
 *   yılın son haftasıdır (`timeshareWeekOf`).
 * - **Yıllık dağıtım:** her yıl hissenin haftası malikin adına 0 TL'lik "Malik kullanımı" rezervasyonu olur (iş + elle). Malik
 *   haftasını kullanır, kiraya verir (otel satar, gelirin ayardaki payı malikin carisine alacak) ya da takas ister.
 * - **Puan / kulüp (ayar):** malikin yıllık puanı; puan tablosu (oda tipi × sezon, gece başına) ile boş daireye puanla konaklama;
 *   puan yılı kovası, geçerlilik süresi ayarda; iptalde ayardaki gün kuralına göre iade.
 * - **Aidat:** dönem (yıllık / 6 aylık / 3 aylık) × hisse; tutar hissenin özel aidatı ya da sezon sınıfının yıllık aidatı.
 *   Malikin carisine borç (vadeli); tahsilat ön muhasebenin tahsilat fişiyle. Ödenmemiş kısım cari bakiyesinden en eski aidat
 *   önce ödenmiş sayılarak bulunur (`duesUnpaid`).
 */

export const TIMESHARE_MODES = Object.freeze(['FIXED', 'FIXED_POINTS', 'POINTS']);
export const TIMESHARE_MODE_LABELS = Object.freeze({
  FIXED: 'Sabit hafta + daire',
  FIXED_POINTS: 'Sabit hafta + puan (ikisi birden)',
  POINTS: 'Yalnız puan / kulüp',
});
/** @param {string} mode */
export const timeshareUsesFixedWeeks = (mode) => mode === 'FIXED' || mode === 'FIXED_POINTS';
/** @param {string} mode */
export const timeshareUsesPoints = (mode) => mode === 'FIXED_POINTS' || mode === 'POINTS';

export const TIMESHARE_SEASONS = Object.freeze(['RED', 'WHITE', 'BLUE']);
export const TIMESHARE_SEASON_LABELS = Object.freeze({ RED: 'Kırmızı (yüksek sezon)', WHITE: 'Beyaz (orta sezon)', BLUE: 'Mavi (düşük sezon)' });
export const TIMESHARE_SEASON_SHORT = Object.freeze({ RED: 'Kırmızı', WHITE: 'Beyaz', BLUE: 'Mavi' });

/** 0 = pazar … 6 = cumartesi (`Date.getUTCDay`). */
export const TIMESHARE_WEEKDAY_LABELS = Object.freeze(['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']);
export const TIMESHARE_MAX_WEEKS = 53;
/** Bir puanlı konaklamanın en çok gecesi. */
export const TIMESHARE_MAX_POINTS_NIGHTS = 28;

export const TIMESHARE_DUES_FREQUENCIES = Object.freeze(['YEARLY', 'HALF_YEARLY', 'QUARTERLY']);
export const TIMESHARE_DUES_FREQUENCY_LABELS = Object.freeze({ YEARLY: 'Yıllık', HALF_YEARLY: '6 aylık', QUARTERLY: '3 aylık' });

export const TIMESHARE_USAGE_STATUSES = Object.freeze(['RESERVED', 'RENTAL', 'BLOCKED', 'CONFLICT', 'SKIPPED']);
export const TIMESHARE_USAGE_STATUS_LABELS = Object.freeze({
  RESERVED: 'Malik kullanımı',
  RENTAL: 'Kiralama havuzunda',
  BLOCKED: 'Aidat borcu — bekliyor',
  CONFLICT: 'Daire dolu / açılamadı',
  SKIPPED: 'Bu yıl yok',
});

export const TIMESHARE_SWAP_KINDS = Object.freeze(['OWNER', 'HOTEL']);
export const TIMESHARE_SWAP_KIND_LABELS = Object.freeze({ OWNER: 'Başka malikin haftasıyla', HOTEL: 'Otelin boş haftasıyla' });
export const TIMESHARE_SWAP_STATUSES = Object.freeze(['PENDING_OWNER', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'DECLINED', 'CANCELLED']);
export const TIMESHARE_SWAP_STATUS_LABELS = Object.freeze({
  PENDING_OWNER: 'Karşı malikin cevabı bekleniyor',
  PENDING_APPROVAL: 'Yönetim onayı bekleniyor',
  APPROVED: 'Onaylandı (takas yapıldı)',
  REJECTED: 'Yönetim reddetti',
  DECLINED: 'Karşı malik kabul etmedi',
  CANCELLED: 'Vazgeçildi',
});
export const TIMESHARE_SWAP_OPEN_STATUSES = Object.freeze(['PENDING_OWNER', 'PENDING_APPROVAL']);

export const TIMESHARE_POINTS_KINDS = Object.freeze(['ALLOCATION', 'SPEND', 'REFUND', 'ADJUST']);
export const TIMESHARE_POINTS_KIND_LABELS = Object.freeze({ ALLOCATION: 'Yıllık puan', SPEND: 'Konaklama', REFUND: 'İade', ADJUST: 'Elle düzeltme' });

/** Varsayılan sezon takvimi: 23–36. haftalar Kırmızı, 14–22 ve 37–44 Beyaz, kalanı Mavi. */
export function defaultWeekSeasons() {
  return Array.from({ length: TIMESHARE_MAX_WEEKS }, (_, index) => {
    const week = index + 1;
    if (week >= 23 && week <= 36) return 'RED';
    if ((week >= 14 && week <= 22) || (week >= 37 && week <= 44)) return 'WHITE';
    return 'BLUE';
  });
}

export const TIMESHARE_DEFAULT_SETTINGS = Object.freeze({
  mode: 'FIXED',
  weekStartDay: 6,
  weekSeasons: Object.freeze(defaultWeekSeasons()),
  pointsChart: Object.freeze({}),
  pointsValidityYears: 2,
  pointsRefundMinDays: 14,
  rentalSharePercent: '50.00',
  duesRates: Object.freeze({ RED: '0.00', WHITE: '0.00', BLUE: '0.00' }),
  duesFrequency: 'YEARLY',
  duesBlocksUsage: true,
  autoAllocate: true,
});

/* ─────────────── Saf kurallar: hafta takvimi ─────────────── */

const DAY_MS = 86_400_000;
const cents = (value) => Math.round(Number(value ?? 0) * 100);
const fromCents = (value) => (value / 100).toFixed(2);
const toDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const msOf = (isoDay) => Date.parse(`${isoDay}T00:00:00Z`);
/** "YYYY-AA-GG" + n gün. */
export const timeshareAddDays = (isoDay, days) => toDay(msOf(isoDay) + days * DAY_MS);
/** İki gün arasındaki gün sayısı (to − from). */
export const timeshareDaysBetween = (from, to) => Math.round((msOf(to) - msOf(from)) / DAY_MS);

/** Yılın ilk giriş günü (1 Ocak ya da sonrası, haftanın giriş günü). @param {number} year @param {number} weekStartDay */
export function timeshareFirstWeekStart(year, weekStartDay) {
  const jan1 = Date.UTC(year, 0, 1);
  const offset = (weekStartDay - new Date(jan1).getUTCDay() + 7) % 7;
  return toDay(jan1 + offset * DAY_MS);
}

/** Yılın devremülk haftası sayısı (52 ya da 53). @param {number} year @param {number} weekStartDay */
export function timeshareWeeksInYear(year, weekStartDay) {
  const week53 = timeshareAddDays(timeshareFirstWeekStart(year, weekStartDay), 52 * 7);
  return week53.slice(0, 4) === String(year) ? 53 : 52;
}

/**
 * Haftanın giriş / çıkış günü; o yılda o hafta yoksa (53. hafta, 52 haftalık yıl) `null`.
 * @param {number} year @param {number} week @param {number} weekStartDay
 * @returns {{ checkIn: string, checkOut: string } | null}
 */
export function timeshareWeekDates(year, week, weekStartDay) {
  if (!Number.isInteger(week) || week < 1 || week > timeshareWeeksInYear(year, weekStartDay)) return null;
  const checkIn = timeshareAddDays(timeshareFirstWeekStart(year, weekStartDay), (week - 1) * 7);
  return { checkIn, checkOut: timeshareAddDays(checkIn, 7) };
}

/**
 * Günün devremülk haftası: ilk giriş gününden önceki ocak günleri önceki yılın son haftasıdır.
 * @param {string} isoDay @param {number} weekStartDay @returns {{ year: number, week: number }}
 */
export function timeshareWeekOf(isoDay, weekStartDay) {
  let year = Number(isoDay.slice(0, 4));
  let first = timeshareFirstWeekStart(year, weekStartDay);
  if (isoDay < first) {
    year -= 1;
    first = timeshareFirstWeekStart(year, weekStartDay);
  }
  return { year, week: Math.floor(timeshareDaysBetween(first, isoDay) / 7) + 1 };
}

/** Günün sezon sınıfı (sezon takviminden). @param {string} isoDay @param {{ weekStartDay: number, weekSeasons: string[] }} settings */
export function timeshareSeasonOf(isoDay, settings) {
  const { week } = timeshareWeekOf(isoDay, settings.weekStartDay);
  return settings.weekSeasons[week - 1] ?? settings.weekSeasons[settings.weekSeasons.length - 1] ?? 'BLUE';
}

/* ─────────────── Saf kurallar: puan ─────────────── */

/**
 * Puanlı konaklamanın bedeli: her gece, gecenin sezonunda oda tipinin gece puanı.
 * @param {{ checkIn: string, checkOut: string, roomTypeId: string, settings: { weekStartDay: number, weekSeasons: string[], pointsChart: Record<string, Record<string, number>> } }} input
 * @returns {{ total: number, nights: Array<{ date: string, season: string, points: number }>, problem: string | null }}
 */
export function timesharePointsCost({ checkIn, checkOut, roomTypeId, settings }) {
  const row = settings.pointsChart?.[roomTypeId];
  const nights = [];
  let total = 0;
  for (let date = checkIn; date < checkOut; date = timeshareAddDays(date, 1)) {
    const season = timeshareSeasonOf(date, settings);
    const points = row?.[season];
    if (!Number.isInteger(points) || points <= 0) return { total: 0, nights: [], problem: `Puan tablosunda bu daire tipinin ${TIMESHARE_SEASON_SHORT[season] ?? season} sezonu puanı yok` };
    nights.push({ date, season, points });
    total += points;
  }
  return { total, nights, problem: null };
}

/** Puan yılının son geçerli günü (yıl + geçerlilik − 1 yılının 31 Aralık'ı). @param {number} pointYear @param {number} validityYears */
export const timesharePointsExpiry = (pointYear, validityYears) => `${pointYear + Math.max(1, validityYears) - 1}-12-31`;

/**
 * Harcama planı: geçerli (süresi dolmamış) kovalar en eskiden başlayarak kullanılır.
 * @param {Array<{ year: number, balance: number }>} buckets @param {number} cost @param {string} today @param {number} validityYears
 * @returns {Array<{ year: number, points: number }> | null} yetmiyorsa `null`
 */
export function timesharePointsSpendPlan(buckets, cost, today, validityYears) {
  const plan = [];
  let left = cost;
  const usable = buckets.filter((bucket) => bucket.balance > 0 && timesharePointsExpiry(bucket.year, validityYears) >= today).sort((a, b) => a.year - b.year);
  for (const bucket of usable) {
    if (left <= 0) break;
    const take = Math.min(bucket.balance, left);
    plan.push({ year: bucket.year, points: take });
    left -= take;
  }
  return left > 0 ? null : plan;
}

/** Kullanılabilir puan (süresi dolmamış kovaların artı bakiyesi). @param {Array<{ year: number, balance: number }>} buckets @param {string} today @param {number} validityYears */
export const timesharePointsAvailable = (buckets, today, validityYears) =>
  buckets.filter((bucket) => bucket.balance > 0 && timesharePointsExpiry(bucket.year, validityYears) >= today).reduce((sum, bucket) => sum + bucket.balance, 0);

/** İptalde puan iadesi: girişe en az `minDays` gün varsa tam iade, yoksa iade yok. */
export const timesharePointsRefundable = ({ checkIn, today, minDays }) => timeshareDaysBetween(today, checkIn) >= minDays;

/* ─────────────── Saf kurallar: kiralama ve aidat ─────────────── */

/** Kiralama gelirinden malikin payı (kuruşa yuvarlanır). @param {string} revenue @param {string} percent */
export const timeshareOwnerShare = (revenue, percent) => fromCents(Math.round((cents(revenue) * Math.round(Number(percent) * 100)) / 10_000));

/** Yılın aidat dönemleri. @param {number} year @param {string} frequency */
export function timeshareDuesPeriods(year, frequency) {
  if (frequency === 'HALF_YEARLY') return [`${year}-H1`, `${year}-H2`];
  if (frequency === 'QUARTERLY') return [`${year}-Q1`, `${year}-Q2`, `${year}-Q3`, `${year}-Q4`];
  return [String(year)];
}

/** Dönem metninden yıl ve dönem sırası. @param {string} period */
export function timeshareParseDuesPeriod(period) {
  const match = /^(\d{4})(?:-(H|Q)([1-4]))?$/.exec(period ?? '');
  if (!match) return null;
  const year = Number(match[1]);
  if (!match[2]) return { year, frequency: 'YEARLY', index: 0, count: 1 };
  const count = match[2] === 'H' ? 2 : 4;
  const index = Number(match[3]) - 1;
  if (index >= count) return null;
  return { year, frequency: match[2] === 'H' ? 'HALF_YEARLY' : 'QUARTERLY', index, count };
}

/** "2027" → "2027", "2027-H1" → "2027 1. yarı", "2027-Q3" → "2027 3. çeyrek". @param {string} period */
export function timeshareDuesPeriodLabel(period) {
  const parsed = timeshareParseDuesPeriod(period);
  if (!parsed || parsed.count === 1) return period;
  return `${parsed.year} ${parsed.index + 1}. ${parsed.count === 2 ? 'yarı' : 'çeyrek'}`;
}

/**
 * Dönemin aidatı: yıllık tutar dönem sayısına eşit bölünür, kuruş farkı son dönemde.
 * @param {string} annual @param {string} period
 */
export function timeshareDuesAmount(annual, period) {
  const parsed = timeshareParseDuesPeriod(period);
  if (!parsed) return '0.00';
  const total = cents(annual);
  const each = Math.floor(total / parsed.count);
  return fromCents(parsed.index === parsed.count - 1 ? total - each * (parsed.count - 1) : each);
}

/**
 * Aidatların ödenmemiş kısmı: carinin borç bakiyesi en yeni aidattan geriye dağıtılır (ödemeler en eski aidatı önce kapatır).
 * @param {Array<{ id: string, amount: string, dueDate: string }>} assessments @param {string} balance carinin bakiyesi (borç +)
 * @returns {Map<string, string>} aidat → ödenmemiş tutar
 */
export function timeshareDuesUnpaid(assessments, balance) {
  let left = Math.max(0, cents(balance));
  const ordered = [...assessments].sort((a, b) => (a.dueDate === b.dueDate ? a.id.localeCompare(b.id) : a.dueDate < b.dueDate ? -1 : 1));
  const result = new Map();
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const unpaid = Math.min(cents(ordered[index].amount), left);
    left -= unpaid;
    result.set(ordered[index].id, fromCents(unpaid));
  }
  return result;
}

/* ─────────────── Şemalar ─────────────── */

const uuid = (message) => z.string().uuid({ message });
const text = (label, max) => z.string().trim().max(max, `${label} en fazla ${max} karakter`).transform((value) => value || null).nullish();
const yearField = z.coerce.number({ error: 'Yıl sayı olmalı' }).int().min(2000, 'Yıl 2000 ile 2100 arasında olmalı').max(2100, 'Yıl 2000 ile 2100 arasında olmalı');
const pointsPerNight = z.coerce.number({ error: 'Puan sayı olmalı' }).int('Puan tam sayı olmalı').min(1, 'En az 1 puan').max(100_000, 'Puan çok yüksek');
const percentField = z
  .union([z.string(), z.number()])
  .transform((value) => normalizeDecimalInput(value))
  .refine((value) => /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100, { message: 'Yüzde 0 ile 100 arasında olmalı' });

export const timeshareSettingsSchema = z.object({
  expectedUpdatedAt: z.union([expectedUpdatedAt, z.null()]).default(null),
  mode: z.enum(TIMESHARE_MODES, { error: 'Hak modelini seçin' }),
  weekStartDay: z.coerce.number().int().min(0).max(6),
  weekSeasons: z.array(z.enum(TIMESHARE_SEASONS)).length(TIMESHARE_MAX_WEEKS, `Sezon takvimi ${TIMESHARE_MAX_WEEKS} hafta olmalı`),
  pointsChart: z.record(z.string().uuid(), z.object({ RED: pointsPerNight, WHITE: pointsPerNight, BLUE: pointsPerNight })).default({}),
  pointsValidityYears: z.coerce.number().int().min(1, 'En az 1 yıl').max(5, 'En çok 5 yıl'),
  pointsRefundMinDays: z.coerce.number().int().min(0).max(365),
  rentalSharePercent: percentField,
  duesRates: z.object({ RED: moneyInputField, WHITE: moneyInputField, BLUE: moneyInputField }),
  duesFrequency: z.enum(TIMESHARE_DUES_FREQUENCIES),
  duesBlocksUsage: z.boolean(),
  autoAllocate: z.boolean(),
});

const ownerGuestSchema = z
  .object({
    firstName: z.string({ error: 'Malikin adını yazın' }).trim().min(1, 'Malikin adını yazın').max(100),
    lastName: z.string({ error: 'Malikin soyadını yazın' }).trim().min(1, 'Malikin soyadını yazın').max(100),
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
  .refine((value) => value.phone || value.email, { path: ['phone'], message: 'Malike ulaşmak için telefon ya da e-posta girin' });

export const timeshareOwnerCreateSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    guestId: uuid('Malik kartını seçin').nullish(),
    guest: ownerGuestSchema.nullish(),
    forceNewGuest: z.boolean().default(false),
    annualPoints: z.coerce.number().int().min(0).max(1_000_000).default(0),
    notes: text('Not', 500),
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.guestId) === Boolean(value.guest)) ctx.addIssue({ code: 'custom', path: ['guestId'], message: 'Var olan bir misafir kartını seçin ya da yeni malik bilgisi girin' });
  });

export const timeshareOwnerUpdateSchema = z.object({
  expectedUpdatedAt: z.union([expectedUpdatedAt, z.null()]).default(null),
  annualPoints: z.coerce.number().int().min(0).max(1_000_000),
  notes: text('Not', 500),
});

export const timeshareShareCreateSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    ownerId: uuid('Malik seçin'),
    roomId: uuid('Daire seçin'),
    weekNumber: z.coerce.number({ error: 'Haftayı seçin' }).int().min(1, 'Hafta 1–53').max(TIMESHARE_MAX_WEEKS, 'Hafta 1–53'),
    season: z.enum(TIMESHARE_SEASONS, { error: 'Sezon sınıfını seçin' }),
    deedNumber: text('Tapu no', 60),
    startYear: yearField,
    endYear: yearField.nullish(),
    annualDues: moneyInputField.nullish(),
    notes: text('Not', 500),
  })
  .superRefine((value, ctx) => {
    if (value.endYear && value.endYear < value.startYear) ctx.addIssue({ code: 'custom', path: ['endYear'], message: 'Bitiş yılı başlangıçtan önce olamaz' });
  });

export const timeshareShareUpdateSchema = z.object({
  expectedUpdatedAt: z.union([expectedUpdatedAt, z.null()]).default(null),
  /** Devir: hisse başka malike geçer (sonraki dağıtımlar yeni malik adına). */
  ownerId: uuid('Malik seçin'),
  season: z.enum(TIMESHARE_SEASONS, { error: 'Sezon sınıfını seçin' }),
  deedNumber: text('Tapu no', 60),
  endYear: yearField.nullish(),
  annualDues: moneyInputField.nullish(),
  notes: text('Not', 500),
});

export const timeshareAllocateSchema = z.object({ year: yearField });
export const timeshareCalendarQuerySchema = z.object({ year: yearField });

export const timeshareSwapCreateSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    usageId: uuid('Takas edilecek haftayı seçin'),
    kind: z.enum(TIMESHARE_SWAP_KINDS, { error: 'Takas türünü seçin' }),
    counterpartUsageId: uuid('Karşı malikin haftasını seçin').nullish(),
    targetRoomId: uuid('Daire seçin').nullish(),
    targetWeek: z.coerce.number().int().min(1).max(TIMESHARE_MAX_WEEKS).nullish(),
    note: text('Not', 500),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'OWNER' && !value.counterpartUsageId) ctx.addIssue({ code: 'custom', path: ['counterpartUsageId'], message: 'Karşı malikin haftasını seçin' });
    if (value.kind === 'HOTEL' && (!value.targetRoomId || !value.targetWeek)) ctx.addIssue({ code: 'custom', path: ['targetRoomId'], message: 'İstenen daireyi ve haftayı seçin' });
  });

export const timeshareSwapDecisionSchema = z.object({ reason: text('Gerekçe', 300) });
export const timeshareSwapListQuerySchema = z.object({ status: z.enum([...TIMESHARE_SWAP_STATUSES, 'OPEN', 'ALL']).default('OPEN') });

export const timesharePointsBookingSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    ownerId: uuid('Malik seçin'),
    roomId: uuid('Daire seçin'),
    checkIn: isoDayField,
    checkOut: isoDayField,
    notes: text('Not', 500),
  })
  .superRefine((value, ctx) => {
    const nights = timeshareDaysBetween(value.checkIn, value.checkOut);
    if (nights < 1) ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Çıkış girişten sonra olmalı' });
    if (nights > TIMESHARE_MAX_POINTS_NIGHTS) ctx.addIssue({ code: 'custom', path: ['checkOut'], message: `Puanla en çok ${TIMESHARE_MAX_POINTS_NIGHTS} gece` });
  });

export const timesharePointsQuoteSchema = z.object({ roomId: uuid('Daire seçin'), checkIn: isoDayField, checkOut: isoDayField });
export const timesharePointsCancelSchema = z.object({ reason: z.string({ error: 'Gerekçe yazın' }).trim().min(3, 'Gerekçe yazın').max(300) });
export const timesharePointsAdjustSchema = z.object({
  requestId: uuid('Geçersiz istek kimliği'),
  pointYear: yearField,
  points: z.coerce.number().int().refine((value) => value !== 0, { message: 'Puan 0 olamaz' }).refine((value) => Math.abs(value) <= 1_000_000, { message: 'Puan çok yüksek' }),
  note: z.string({ error: 'Açıklama yazın' }).trim().min(3, 'Açıklama yazın').max(200),
});

export const timeshareDuesGenerateSchema = z
  .object({
    period: z.string().trim().refine((value) => timeshareParseDuesPeriod(value) !== null, { message: 'Dönem 2027, 2027-H1 ya da 2027-Q1 biçiminde olmalı' }),
    dueDate: isoDayField,
  })
  .superRefine((value, ctx) => {
    const parsed = timeshareParseDuesPeriod(value.period);
    if (parsed && Math.abs(Number(value.dueDate.slice(0, 4)) - parsed.year) > 1) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Vade dönemin yılına yakın olmalı' });
  });
export const timeshareDuesListQuerySchema = z.object({ period: z.string().trim().max(10).optional(), state: z.enum(['ALL', 'UNPAID', 'OVERDUE', 'PAID']).default('ALL') });

export const timeshareIdParamsSchema = z.object({ id: uuid('Geçersiz kayıt') });
