import { BOARD_TYPES, MAX_STAY_NIGHTS } from './constants.js';
import { EMAIL_PATTERN, TIME_PATTERN, expectedUpdatedAt, isoDayField } from './fields.js';
import { PERSON_GENDERS, optionalIdentityShape, refineOptionalIdentity } from './front-desk.js';
import { z } from './locale.js';
import { guestInputSchema, moneyInputField } from './reservations.js';
import { utcToZonedWallTime, zonedWallTimeToUtc } from './zoned-time.js';

/**
 * Öğrenci yurdu sözleşmeleri (modül 65 — ilk dikey paket, bkz. `verticals.js`).
 *
 * ### Kavramlar
 *
 * - **Yatak = çekirdeğin odası.** Yurt odası (`DormRoom`: numara, kat, blok, kız / erkek / karma) yataklara bölünür; her
 *   yatak bir `Room` satırıdır ("101-A"). Rezervasyon, müsaitlik, oda planı, folyo, kasa, fatura ve KBS yatak bazında
 *   olduğu gibi çalışır.
 * - **Öğrenci kartı** (`DormStudent`): misafir kartına (`Guest`: ad, iletişim, kimlik, cinsiyet) okul, bölüm, sınıf,
 *   öğrenci no, giriş kartı ve veliler eklenir.
 * - **Dönem** (`DormTerm`): tarih aralığı, pansiyon, yatak tipine göre dönem ücreti ve varsayılan taksit planı.
 * - **Dönemlik kayıt** (`DormEnrollment`): öğrencinin bir dönem için bir yatağa kaydı = o yatağa dönem boyunca açılan
 *   **rezervasyon** (elle fiyat: dönem ücreti − indirim, gecelere dağılır; gün kapanışı her gece tahakkuk eder) +
 *   **taksit planı** (ne zaman ne kadar ödenecek). Taksitlerin durumu folyoya alınan ödemelerden hesaplanır (en eski
 *   taksit önce kapanır); ayrı bir ödeme defteri yoktur.
 * - **Giriş-çıkış**: kart okuyucu (kapı ekranında USB okuyucu ya da açık API), elle kayıt. Kart okutulunca yön
 *   öğrencinin son durumuna göre değişir (içerideyse çıkış). Yalnız yerleşmiş (giriş yapılmış) kaydı olan öğrenci geçer.
 * - **Yoklama**: giriş saati sınırından (ör. 23:00) sonra içeride olmayan ve izinli olmayan öğrenciler; sınırdan sonra
 *   girişler "geç giriş" işaretlenir.
 * - **Yemek listesi**: günün kahvaltı / öğle / akşam menüsü, haftalık ekran.
 *
 * Bu dosya tarayıcıda da çalışır (form doğrulaması ve taksit önizlemesi aynı kuralı kullanır).
 */

const uuid = (message) => z.string().uuid({ message });
const DAY_MS = 86_400_000;

/* ─────────────── Sınırlar ─────────────── */

/** Bir yurt odasındaki en fazla yatak (harf A–L). */
export const DORM_MAX_BEDS_PER_ROOM = 12;
/** Öğrenci başına en fazla veli / yakın. */
export const DORM_MAX_GUARDIANS = 4;
/** Bir kaydın en fazla taksiti. */
export const DORM_MAX_INSTALLMENTS = 12;
/** Taksitler arası en fazla ay. */
export const DORM_MAX_INSTALLMENT_INTERVAL = 6;
/** Bir öğünde en fazla kalem. */
export const DORM_MEAL_MAX_ITEMS = 12;
/** Aynı kart / öğrenci bu kadar saniye içinde aynı yönde yeniden okutulursa yeni kayıt açılmaz (çift okutma). */
export const DORM_SCAN_DEBOUNCE_SECONDS = 20;
/** Bir izin en fazla bu kadar gün sürer. */
export const DORM_LEAVE_MAX_DAYS = 30;
/** Gece penceresinin bittiği saat: giriş saati sınırından bu saate kadarki girişler "geç giriş". */
export const DORM_NIGHT_END = '06:00';
/** Listelerde bir sayfa. */
export const DORM_PAGE_DEFAULT = 50;
export const DORM_PAGE_MAX = 200;
/** Bir dönemde en fazla yatak tipi ücreti. */
export const DORM_MAX_TERM_FEES = 50;
/** Varsayılan ayarlar (ayar satırı yoksa). */
export const DORM_DEFAULT_SETTINGS = Object.freeze({
  curfewTime: '23:00',
  lateGraceMinutes: 0,
  curfewAlert: true,
  overdueAlert: true,
});

/* ─────────────── Sabitler (Prisma enum'larıyla birebir) ─────────────── */

export const DORM_ROOM_GENDERS = Object.freeze(['FEMALE', 'MALE', 'MIXED']);
export const DORM_ROOM_GENDER_LABELS = Object.freeze({ FEMALE: 'Kız', MALE: 'Erkek', MIXED: 'Karma' });

export const DORM_GUARDIAN_RELATIONS = Object.freeze(['MOTHER', 'FATHER', 'GUARDIAN', 'SIBLING', 'RELATIVE', 'OTHER']);
export const DORM_GUARDIAN_RELATION_LABELS = Object.freeze({
  MOTHER: 'Anne',
  FATHER: 'Baba',
  GUARDIAN: 'Vasi',
  SIBLING: 'Kardeş',
  RELATIVE: 'Akraba',
  OTHER: 'Diğer',
});

export const DORM_CLASS_YEARS = Object.freeze(['PREP', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'MASTERS', 'PHD', 'HIGH_SCHOOL', 'OTHER']);
export const DORM_CLASS_YEAR_LABELS = Object.freeze({
  PREP: 'Hazırlık',
  Y1: '1. sınıf',
  Y2: '2. sınıf',
  Y3: '3. sınıf',
  Y4: '4. sınıf',
  Y5: '5. sınıf',
  Y6: '6. sınıf',
  MASTERS: 'Yüksek lisans',
  PHD: 'Doktora',
  HIGH_SCHOOL: 'Lise',
  OTHER: 'Diğer',
});

export const DORM_TERM_STATUSES = Object.freeze(['OPEN', 'CLOSED']);
export const DORM_TERM_STATUS_LABELS = Object.freeze({ OPEN: 'Kayıt açık', CLOSED: 'Kayıt kapalı' });

export const DORM_PRESENCES = Object.freeze(['IN', 'OUT', 'UNKNOWN']);
export const DORM_PRESENCE_LABELS = Object.freeze({ IN: 'İçeride', OUT: 'Dışarıda', UNKNOWN: 'Bilinmiyor' });

export const DORM_ACCESS_DIRECTIONS = Object.freeze(['IN', 'OUT']);
export const DORM_ACCESS_DIRECTION_LABELS = Object.freeze({ IN: 'Giriş', OUT: 'Çıkış' });

export const DORM_ACCESS_METHODS = Object.freeze(['CARD', 'MANUAL', 'API']);
export const DORM_ACCESS_METHOD_LABELS = Object.freeze({ CARD: 'Kart', MANUAL: 'Elle', API: 'Turnike (API)' });

export const DORM_ACCESS_RESULTS = Object.freeze(['ALLOWED', 'DENIED']);
export const DORM_ACCESS_RESULT_LABELS = Object.freeze({ ALLOWED: 'Geçti', DENIED: 'Reddedildi' });

/** Reddin sebebi (kapı ekranı ve turnike gösterir). */
export const DORM_DENY_REASONS = Object.freeze(['UNKNOWN_CARD', 'NO_ACTIVE_STAY']);
export const DORM_DENY_REASON_LABELS = Object.freeze({
  UNKNOWN_CARD: 'Kart tanımlı değil',
  NO_ACTIVE_STAY: 'Yurtta yerleşik kaydı yok (kayıt başlamamış, bitmiş ya da giriş yapılmamış)',
});

export const DORM_MEAL_TYPES = Object.freeze(['BREAKFAST', 'LUNCH', 'DINNER']);
export const DORM_MEAL_TYPE_LABELS = Object.freeze({ BREAKFAST: 'Kahvaltı', LUNCH: 'Öğle', DINNER: 'Akşam' });

/** Taksit durumu (ödemelerden hesaplanır). */
export const DORM_INSTALLMENT_STATUSES = Object.freeze(['PAID', 'PARTIAL', 'OVERDUE', 'DUE', 'UPCOMING']);
export const DORM_INSTALLMENT_STATUS_LABELS = Object.freeze({
  PAID: 'Ödendi',
  PARTIAL: 'Kısmen ödendi',
  OVERDUE: 'Gecikmiş',
  DUE: 'Bugün',
  UPCOMING: 'Vadesi gelmedi',
});

/** Kaydın durumu (rezervasyonun durumundan türetilir). */
export const DORM_ENROLLMENT_STATES = Object.freeze(['UPCOMING', 'IN_HOUSE', 'ENDED', 'CANCELLED']);
export const DORM_ENROLLMENT_STATE_LABELS = Object.freeze({
  UPCOMING: 'Yerleşmedi',
  IN_HOUSE: 'Yurtta',
  ENDED: 'Ayrıldı',
  CANCELLED: 'İptal',
});

/** Rezervasyon durumu → kayıt durumu. */
export function enrollmentState(reservationStatus) {
  if (reservationStatus === 'CHECKED_IN') return 'IN_HOUSE';
  if (reservationStatus === 'CHECKED_OUT') return 'ENDED';
  if (reservationStatus === 'CANCELLED' || reservationStatus === 'NO_SHOW') return 'CANCELLED';
  return 'UPCOMING';
}

/** Kayıt listesi süzgeci → rezervasyon durumları. */
export const DORM_ENROLLMENT_FILTERS = Object.freeze({
  ACTIVE: Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']),
  UPCOMING: Object.freeze(['PENDING', 'CONFIRMED']),
  IN_HOUSE: Object.freeze(['CHECKED_IN']),
  ENDED: Object.freeze(['CHECKED_OUT']),
  CANCELLED: Object.freeze(['CANCELLED', 'NO_SHOW']),
});
export const DORM_ENROLLMENT_FILTER_LABELS = Object.freeze({
  ACTIVE: 'Süren ve başlayacak',
  UPCOMING: 'Yerleşmedi',
  IN_HOUSE: 'Yurtta',
  ENDED: 'Ayrıldı',
  CANCELLED: 'İptal',
  ALL: 'Tümü',
});

/* ─────────────── Yardımcılar (saf) ─────────────── */

/** "YYYY-AA-GG" → UTC gece yarısı ms. */
const dayMs = (isoDay) => Date.UTC(Number(isoDay.slice(0, 4)), Number(isoDay.slice(5, 7)) - 1, Number(isoDay.slice(8, 10)));
/** ms → "YYYY-AA-GG". */
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** İki gün arasındaki gece sayısı. */
export function nightsBetween(fromDay, toDay) {
  return Math.round((dayMs(toDay) - dayMs(fromDay)) / DAY_MS);
}

/**
 * Güne ay ekler; ayın günü hedef ayda yoksa ayın son günü (31 Ocak + 1 ay = 28/29 Şubat).
 * @param {string} isoDay @param {number} months
 */
export function addMonthsClamped(isoDay, months) {
  const year = Number(isoDay.slice(0, 4));
  const month = Number(isoDay.slice(5, 7)) - 1 + months;
  const day = Number(isoDay.slice(8, 10));
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return isoOf(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
}

/** Tutar metni → kuruş (tam sayı). Negatif ve 2'den fazla ondalık kabul edilmez. */
function toCents(amount) {
  const text = String(amount).trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Geçersiz tutar: "${amount}"`);
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || 0);
}

/** Kuruş → "1234.50". */
function fromCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Yatak harfleri: 1 → ["A"], 4 → ["A", "B", "C", "D"]; `from` mevcut yatak sayısıdır (ekleme için). */
export function bedLabels(count, from = 0) {
  return Array.from({ length: count }, (_, index) => String.fromCharCode(65 + from + index));
}

/** Yatağın çekirdek oda numarası: "101" + "A" → "101-A". */
export function bedNumber(roomNumber, label) {
  return `${roomNumber}-${label}`;
}

/** Oda öğrencinin cinsiyetine uygun mu? Karma oda herkese; cinsiyeti girilmemiş öğrenci yalnız karma odaya. */
export function roomAcceptsGender(roomGender, studentGender) {
  if (roomGender === 'MIXED') return true;
  return Boolean(studentGender) && roomGender === studentGender;
}

/** Giriş kartı numarası: boşluk, iki nokta ve tire atılır, büyük harf. Biçim dışıysa `null`. */
export function normalizeCardUid(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/[\s:-]/g, '').toUpperCase();
  return /^[0-9A-Z]{4,32}$/.test(text) ? text : null;
}

/** Kart okutulduğunda yön verilmemişse: içerideyse çıkış, değilse giriş. */
export function nextAccessDirection(presence) {
  return presence === 'IN' ? 'OUT' : 'IN';
}

/**
 * Dönem başladıktan sonraki kayıt için kalan gecelere düşen ücret (öneri; personel indirim olarak uygular).
 * @param {{ fee: string, termStart: string, termEnd: string, from: string }} input
 * @returns {{ nights: number, totalNights: number, suggested: string, discount: string }}
 */
export function proRataFee({ fee, termStart, termEnd, from }) {
  const totalNights = nightsBetween(termStart, termEnd);
  const start = from > termStart ? from : termStart;
  const nights = Math.max(0, Math.min(totalNights, nightsBetween(start, termEnd)));
  const feeCents = toCents(fee);
  const suggestedCents = totalNights > 0 ? Math.round((feeCents * nights) / totalNights) : feeCents;
  return { nights, totalNights, suggested: fromCents(suggestedCents), discount: fromCents(feeCents - suggestedCents) };
}

/**
 * Taksit planı: toplam eşit bölünür, kuruş artığı ilk taksite; vadeler ilk vadeden itibaren `intervalMonths` ay arayla.
 * Vadesi bugünden önce kalan taksitler bugüne alınıp tek taksitte birleşir (dönem ortasında kayıt: geçmiş vade olmaz).
 *
 * @param {{ total: string, count: number, firstDueDate: string, intervalMonths?: number, today?: string | null }} input
 * @returns {Array<{ seq: number, dueDate: string, amount: string }>}
 */
export function buildInstallmentPlan({ total, count, firstDueDate, intervalMonths = 1, today = null }) {
  const totalCents = toCents(total);
  const safeCount = Math.max(1, Math.min(DORM_MAX_INSTALLMENTS, Math.trunc(count)));
  const base = Math.floor(totalCents / safeCount);
  const remainder = totalCents - base * safeCount;
  const raw = Array.from({ length: safeCount }, (_, index) => ({
    dueDate: addMonthsClamped(firstDueDate, index * intervalMonths),
    cents: base + (index === 0 ? remainder : 0),
  }));
  const merged = [];
  for (const row of raw) {
    const dueDate = today && row.dueDate < today ? today : row.dueDate;
    const last = merged[merged.length - 1];
    if (last && last.dueDate === dueDate) last.cents += row.cents;
    else merged.push({ dueDate, cents: row.cents });
  }
  return merged.map((row, index) => ({ seq: index + 1, dueDate: row.dueDate, amount: fromCents(row.cents) }));
}

/**
 * Ödemelerin taksitlere dağılımı: ödenen toplam en eski vadeden başlayarak kapatır.
 *
 * @param {Array<{ seq: number, dueDate: string, amount: string }>} installments
 * @param {string} paidTotal kayda (rezervasyonun folyolarına) alınan ödemelerin toplamı
 * @param {string} today otelin bugünü
 * @returns {{
 *   rows: Array<{ seq: number, dueDate: string, amount: string, paid: string, remaining: string, status: string }>,
 *   planned: string, paid: string, overdue: string, dueNow: string, credit: string,
 *   nextDue: { seq: number, dueDate: string, remaining: string } | null, overdueSince: string | null,
 * }}
 */
export function allocateInstallments(installments, paidTotal, today) {
  const sorted = [...installments].sort((a, b) => (a.dueDate === b.dueDate ? a.seq - b.seq : a.dueDate < b.dueDate ? -1 : 1));
  // İade ödemeden fazlaysa toplam eksiye düşebilir: taksit kapatacak para yok.
  const paidCents = String(paidTotal).trim().startsWith('-') ? 0 : toCents(paidTotal);
  let pool = paidCents;
  let planned = 0;
  let overdue = 0;
  let dueNow = 0;
  let nextDue = null;
  let overdueSince = null;
  const rows = sorted.map((row) => {
    const amount = toCents(row.amount);
    planned += amount;
    const paid = Math.min(amount, pool);
    pool -= paid;
    const remaining = amount - paid;
    let status;
    if (remaining === 0) status = 'PAID';
    else if (row.dueDate < today) status = 'OVERDUE';
    else if (row.dueDate === today) status = 'DUE';
    else status = paid > 0 ? 'PARTIAL' : 'UPCOMING';
    if (status === 'OVERDUE') {
      overdue += remaining;
      overdueSince ??= row.dueDate;
    }
    if (status === 'OVERDUE' || status === 'DUE') dueNow += remaining;
    if (remaining > 0 && row.dueDate >= today && !nextDue) nextDue = { seq: row.seq, dueDate: row.dueDate, remaining: fromCents(remaining) };
    return { seq: row.seq, dueDate: row.dueDate, amount: fromCents(amount), paid: fromCents(paid), remaining: fromCents(remaining), status };
  });
  return {
    rows,
    planned: fromCents(planned),
    paid: fromCents(Math.min(paidCents, planned)),
    overdue: fromCents(overdue),
    dueNow: fromCents(dueNow),
    credit: fromCents(pool),
    nextDue,
    overdueSince,
  };
}

/**
 * Bir kaydın taksit özeti tek satırda (listeler): en kötü durum.
 * @param {ReturnType<typeof allocateInstallments>} allocation
 */
export function installmentHeadline(allocation) {
  if (allocation.rows.length === 0) return 'UPCOMING';
  if (allocation.rows.every((row) => row.status === 'PAID')) return 'PAID';
  if (allocation.rows.some((row) => row.status === 'OVERDUE')) return 'OVERDUE';
  if (allocation.rows.some((row) => row.status === 'DUE')) return 'DUE';
  return allocation.rows.some((row) => row.status === 'PARTIAL') ? 'PARTIAL' : 'UPCOMING';
}

/* ─────────────── Giriş saati sınırı (yoklama) ─────────────── */

/**
 * `now` anından önceki (ya da tam o andaki) en son giriş saati sınırı anı, otelin saat diliminde.
 * Sınır 23:00 ise 22:59'da bir önceki günün 23:00'ı döner.
 * @param {Date} now @param {string} curfewTime "HH:mm" @param {string} timeZone
 * @returns {Date}
 */
export function latestCurfewAt(now, curfewTime, timeZone) {
  const wall = /** @type {string} */ (utcToZonedWallTime(now, timeZone));
  const today = wall.slice(0, 10);
  const candidate = /** @type {Date} */ (zonedWallTimeToUtc(`${today}T${curfewTime}`, timeZone));
  if (candidate.getTime() <= now.getTime()) return candidate;
  return /** @type {Date} */ (zonedWallTimeToUtc(`${isoOf(dayMs(today) - DAY_MS)}T${curfewTime}`, timeZone));
}

/**
 * Bir giriş "geç" mi? Giriş saati sınırı (+ hoşgörü) ile `DORM_NIGHT_END` arasındaki girişler geçtir.
 * @param {Date} at @param {{ curfewTime: string, lateGraceMinutes?: number }} settings @param {string} timeZone
 */
export function isLateEntry(at, { curfewTime, lateGraceMinutes = 0 }, timeZone) {
  const curfew = latestCurfewAt(at, curfewTime, timeZone);
  const sinceCurfew = at.getTime() - curfew.getTime() - lateGraceMinutes * 60_000;
  if (sinceCurfew < 0) return false;
  const wallCurfew = /** @type {string} */ (utcToZonedWallTime(curfew, timeZone));
  // Gece penceresinin sonu: sınırdan sonraki ilk 06:00.
  let endDay = wallCurfew.slice(0, 10);
  if (wallCurfew.slice(11) >= DORM_NIGHT_END) endDay = isoOf(dayMs(endDay) + DAY_MS);
  const nightEnd = /** @type {Date} */ (zonedWallTimeToUtc(`${endDay}T${DORM_NIGHT_END}`, timeZone));
  return at.getTime() < nightEnd.getTime();
}

/**
 * Yoklamadaki durum: içerideyse IN; o an süren izni varsa ON_LEAVE; değilse MISSING.
 * @param {{ presence: string }} student @param {boolean} onLeave
 */
export function rollCallStatus(student, onLeave) {
  if (student.presence === 'IN') return 'IN';
  return onLeave ? 'ON_LEAVE' : 'MISSING';
}
export const DORM_ROLL_CALL_STATUSES = Object.freeze(['MISSING', 'ON_LEAVE', 'IN']);
export const DORM_ROLL_CALL_STATUS_LABELS = Object.freeze({ MISSING: 'Yok (izinsiz)', ON_LEAVE: 'İzinli', IN: 'İçeride' });

/* ─────────────── Yemek listesi ─────────────── */

/** Günün haftasının pazartesisi. */
export function mondayOf(isoDay) {
  const ms = dayMs(isoDay);
  const weekday = (new Date(ms).getUTCDay() + 6) % 7; // pazartesi 0
  return isoOf(ms - weekday * DAY_MS);
}

/** Haftanın yedi günü (pazartesiden). */
export function weekDays(weekStart) {
  const ms = dayMs(weekStart);
  return Array.from({ length: 7 }, (_, index) => isoOf(ms + index * DAY_MS));
}

/** Gün kaydırma. */
export function dormShiftDay(isoDay, days) {
  return isoOf(dayMs(isoDay) + days * DAY_MS);
}

/* ─────────────── Alanlar ─────────────── */

const pageLimit = z.coerce
  .number({ error: 'Sayfa boyutu sayı olmalı' })
  .int('Sayfa boyutu tam sayı olmalı')
  .min(1, 'Sayfa boyutu en az 1')
  .max(DORM_PAGE_MAX, `Sayfa boyutu en fazla ${DORM_PAGE_MAX}`)
  .default(DORM_PAGE_DEFAULT);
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

const phoneField = z
  .string({ error: 'Telefon zorunlu' })
  .trim()
  .min(1, 'Telefon zorunlu')
  .max(40, 'Telefon en fazla 40 karakter')
  .refine((value) => /^\+?[\d\s()-]{7,}$/.test(value) && value.replace(/\D/g, '').length >= 7, { message: 'Telefon geçersiz' });

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(200, 'E-posta en fazla 200 karakter')
  .refine((value) => value === '' || EMAIL_PATTERN.test(value), { message: 'E-posta geçersiz' })
  .transform((value) => value || null)
  .nullish();

const cardUidField = z
  .string()
  .trim()
  .max(64, 'Kart numarası çok uzun')
  .transform((value, ctx) => {
    if (value === '') return null;
    const normalized = normalizeCardUid(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Kart numarası 4–32 harf / rakam olmalı' });
      return z.NEVER;
    }
    return normalized;
  })
  .nullish();

const roomNumberField = z
  .string({ error: 'Oda numarası zorunlu' })
  .trim()
  .min(1, 'Oda numarası zorunlu')
  .max(16, 'Oda numarası en fazla 16 karakter')
  .regex(/^[0-9A-Za-zÇĞİÖŞÜçğıöşü./]+$/, 'Oda numarası yalnız harf, rakam, nokta ve / içerebilir (tire yatak için ayrılmış)');

const floorField = z.coerce.number({ error: 'Kat sayı olmalı' }).int('Kat tam sayı olmalı').min(-5, 'Kat en az -5').max(200, 'Kat en fazla 200');
const bedCountField = z.coerce
  .number({ error: 'Yatak sayısı sayı olmalı' })
  .int('Yatak sayısı tam sayı olmalı')
  .min(1, 'En az 1 yatak')
  .max(DORM_MAX_BEDS_PER_ROOM, `Bir odada en fazla ${DORM_MAX_BEDS_PER_ROOM} yatak`);
const installmentCountField = z.coerce
  .number({ error: 'Taksit sayısı sayı olmalı' })
  .int('Taksit sayısı tam sayı olmalı')
  .min(1, 'En az 1 taksit')
  .max(DORM_MAX_INSTALLMENTS, `En fazla ${DORM_MAX_INSTALLMENTS} taksit`);
const intervalField = z.coerce
  .number({ error: 'Taksit aralığı sayı olmalı' })
  .int('Taksit aralığı tam sayı olmalı')
  .min(1, 'Taksit aralığı en az 1 ay')
  .max(DORM_MAX_INSTALLMENT_INTERVAL, `Taksit aralığı en fazla ${DORM_MAX_INSTALLMENT_INTERVAL} ay`);
const wallTimeField = z.string({ error: 'Tarih ve saat seçin' }).regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Tarih ve saat geçersiz');

/* ─────────────── Yurt odaları ve yataklar ─────────────── */

export const dormRoomCreateSchema = z.object({
  number: roomNumberField,
  floor: floorField.default(1),
  block: optionalText('Blok', 40),
  gender: z.enum(DORM_ROOM_GENDERS, { error: 'Oda kız / erkek / karma seçin' }),
  /** Yatakların çekirdek oda tipi (dönem ücreti bu tipe göre). */
  roomTypeId: uuid('Yatak tipini seçin'),
  bedCount: bedCountField,
  notes: optionalText('Not', 500),
});

export const dormRoomUpdateSchema = z.object({
  number: roomNumberField.optional(),
  floor: floorField.optional(),
  block: optionalText('Blok', 40),
  gender: z.enum(DORM_ROOM_GENDERS, { error: 'Oda kız / erkek / karma seçin' }).optional(),
  notes: optionalText('Not', 500),
  expectedUpdatedAt,
});

export const dormRoomBedsSchema = z.object({
  /** Eklenecek yatak sayısı (yeni harfler sondan devam eder). */
  count: bedCountField,
  expectedUpdatedAt,
});

export const dormRoomListQuerySchema = z.object({
  search: searchField,
  gender: z.enum(DORM_ROOM_GENDERS, { error: 'Geçersiz cinsiyet' }).optional(),
  floor: z.preprocess((value) => (value === '' ? undefined : value), floorField.optional()),
  cursor: cursorField,
  limit: pageLimit,
});

export const dormParamSchema = z.object({ id: uuid('Geçersiz kayıt') });
export const dormBedParamSchema = z.object({ id: uuid('Geçersiz oda'), bedId: uuid('Geçersiz yatak') });
export const dormGuardianParamSchema = z.object({ id: uuid('Geçersiz öğrenci'), guardianId: uuid('Geçersiz veli') });

/* ─────────────── Öğrenci kartı ve veliler ─────────────── */

export const dormGuardianSchema = z.object({
  name: requiredText('Veli adı', 2, 120),
  relation: z.enum(DORM_GUARDIAN_RELATIONS, { error: 'Yakınlık seçin' }),
  phone: phoneField,
  email: emailField,
  isPrimary: z.boolean().default(false),
  notes: optionalText('Not', 300),
});

/** Velilerin listesi: en az bir, en fazla `DORM_MAX_GUARDIANS`; birden çok "ilk aranacak" olamaz. */
const guardiansField = z
  .array(dormGuardianSchema, { error: 'Veli bilgisi geçersiz' })
  .min(1, 'En az bir veli / yakın girin')
  .max(DORM_MAX_GUARDIANS, `En fazla ${DORM_MAX_GUARDIANS} veli`)
  .superRefine((rows, ctx) => {
    if (rows.filter((row) => row.isPrimary).length > 1) {
      ctx.addIssue({ code: 'custom', message: 'Yalnız bir veli "ilk aranacak" olabilir' });
    }
  })
  .transform((rows) => (rows.some((row) => row.isPrimary) ? rows : rows.map((row, index) => ({ ...row, isPrimary: index === 0 }))));

const studentProfileShape = {
  school: requiredText('Okul', 2, 160),
  department: optionalText('Bölüm', 160),
  studentNo: optionalText('Öğrenci numarası', 40),
  classYear: z.enum(DORM_CLASS_YEARS, { error: 'Sınıf seçin' }).nullish(),
  cardUid: cardUidField,
  dietNote: optionalText('Beslenme / alerji notu', 300),
  notes: optionalText('Not', 1000),
};

/**
 * Öğrenci kartı: var olan misafir kartı (`guestId`) ya da yeni kart (`guest`). Cinsiyet zorunlu (oda kız / erkek).
 * Kimlik isteğe bağlı (yerleşmede çekirdeğin kuralıyla zorunlu olur).
 */
export const dormStudentCreateSchema = z
  .object({
    guestId: uuid('Geçersiz misafir').nullish(),
    guest: guestInputSchema.nullish(),
    forceNewGuest: z.boolean().default(false),
    ...optionalIdentityShape,
    // Kimlik alanlarındaki isteğe bağlı cinsiyetin yerine: yurtta zorunlu (oda kız / erkek).
    gender: z.enum(PERSON_GENDERS, { error: 'Cinsiyet seçin' }),
    ...studentProfileShape,
    guardians: guardiansField,
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.guestId) === Boolean(value.guest)) {
      ctx.addIssue({ code: 'custom', path: ['guestId'], message: 'Var olan bir misafir kartı seçin ya da yeni öğrenci bilgisi girin' });
    }
    refineOptionalIdentity(value, ctx);
  });

export const dormStudentUpdateSchema = z.object({
  gender: z.enum(PERSON_GENDERS, { error: 'Cinsiyet seçin' }).optional(),
  school: studentProfileShape.school.optional(),
  department: studentProfileShape.department,
  studentNo: studentProfileShape.studentNo,
  classYear: studentProfileShape.classYear,
  cardUid: studentProfileShape.cardUid,
  dietNote: studentProfileShape.dietNote,
  notes: studentProfileShape.notes,
  expectedUpdatedAt,
});

export const DORM_STUDENT_FILTERS = Object.freeze(['ACTIVE', 'IN_HOUSE', 'NO_ENROLLMENT', 'ALL']);
export const DORM_STUDENT_FILTER_LABELS = Object.freeze({
  ACTIVE: 'Kaydı süren / başlayacak',
  IN_HOUSE: 'Yurtta',
  NO_ENROLLMENT: 'Aktif kaydı yok',
  ALL: 'Tümü',
});

export const dormStudentListQuerySchema = z.object({
  search: searchField,
  filter: z.enum(DORM_STUDENT_FILTERS, { error: 'Geçersiz süzgeç' }).default('ACTIVE'),
  presence: z.enum(DORM_PRESENCES, { error: 'Geçersiz durum' }).optional(),
  cursor: cursorField,
  limit: pageLimit,
});

/* ─────────────── Dönem ─────────────── */

const termFeeSchema = z.object({
  roomTypeId: uuid('Yatak tipini seçin'),
  amount: moneyInputField,
});

const termShape = {
  name: requiredText('Dönem adı', 2, 80),
  startDate: isoDayField,
  endDate: isoDayField,
  boardType: z.enum(BOARD_TYPES, { error: 'Pansiyon seçin' }).default('HB'),
  installmentCount: installmentCountField.default(1),
  firstDueDate: isoDayField,
  intervalMonths: intervalField.default(1),
  fees: z
    .array(termFeeSchema, { error: 'Ücretler geçersiz' })
    .min(1, 'En az bir yatak tipinin dönem ücretini girin')
    .max(DORM_MAX_TERM_FEES, `En fazla ${DORM_MAX_TERM_FEES} yatak tipi`),
};

/** @param {any} value @param {import('zod').RefinementCtx} ctx */
function refineTerm(value, ctx) {
  if (value.startDate && value.endDate) {
    if (value.endDate <= value.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Bitiş başlangıçtan sonra olmalı' });
    else if (nightsBetween(value.startDate, value.endDate) > MAX_STAY_NIGHTS) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: `Dönem en fazla ${MAX_STAY_NIGHTS} gece olabilir` });
    }
  }
  if (value.firstDueDate && value.endDate && value.firstDueDate >= value.endDate) {
    ctx.addIssue({ code: 'custom', path: ['firstDueDate'], message: 'İlk taksit dönem bitmeden olmalı' });
  }
  if (value.fees) {
    const seen = new Set();
    value.fees.forEach((fee, index) => {
      if (seen.has(fee.roomTypeId)) ctx.addIssue({ code: 'custom', path: ['fees', index, 'roomTypeId'], message: 'Bu yatak tipi iki kez girilmiş' });
      seen.add(fee.roomTypeId);
    });
  }
}

export const dormTermCreateSchema = z.object(termShape).superRefine(refineTerm);
export const dormTermUpdateSchema = z.object({ ...termShape, expectedUpdatedAt }).superRefine(refineTerm);
export const dormTermStatusSchema = z.object({
  status: z.enum(DORM_TERM_STATUSES, { error: 'Geçersiz durum' }),
  expectedUpdatedAt,
});
export const dormTermListQuerySchema = z.object({
  status: z.enum(DORM_TERM_STATUSES, { error: 'Geçersiz durum' }).optional(),
  cursor: cursorField,
  limit: pageLimit,
});

/* ─────────────── Dönemlik kayıt ─────────────── */

export const dormEnrollmentCreateSchema = z
  .object({
    /** Formun açılışında üretilen istek kimliği: çift tık / ağ tekrarı ikinci kayıt açmaz. */
    requestId: uuid('Geçersiz istek kimliği'),
    studentId: uuid('Öğrenci seçin'),
    termId: uuid('Dönem seçin'),
    bedId: uuid('Yatak seçin'),
    /** Dönem başladıysa yerleşme günü (bugünden önce olamaz); verilmezse dönem başı ya da bugün. */
    startDate: isoDayField.nullish(),
    discountAmount: moneyInputField.default('0'),
    discountReason: optionalText('İndirim gerekçesi', 200),
    installmentCount: installmentCountField.nullish(),
    firstDueDate: isoDayField.nullish(),
    intervalMonths: intervalField.nullish(),
    notes: optionalText('Not', 500),
  })
  .superRefine((value, ctx) => {
    if (toCents(value.discountAmount) > 0 && !value.discountReason) {
      ctx.addIssue({ code: 'custom', path: ['discountReason'], message: 'İndirimin gerekçesini yazın (burs, kardeş indirimi, geç kayıt)' });
    }
  });

/** Taksit planını yeniden kurar (ücret değiştiyse, öğrenci planı değiştirmek istediyse). Ödemeler korunur. */
export const dormEnrollmentPlanSchema = z.object({
  installmentCount: installmentCountField,
  firstDueDate: isoDayField,
  intervalMonths: intervalField.default(1),
  expectedUpdatedAt,
});

export const dormEnrollmentListQuerySchema = z.object({
  termId: uuid('Geçersiz dönem').optional(),
  filter: z.enum([...Object.keys(DORM_ENROLLMENT_FILTERS), 'ALL'], { error: 'Geçersiz süzgeç' }).default('ACTIVE'),
  search: searchField,
  cursor: cursorField,
  limit: pageLimit,
});

/** Yerleştirilebilir yataklar (kayıt formu). */
export const dormBedOptionsQuerySchema = z.object({
  termId: uuid('Dönem seçin'),
  studentId: uuid('Öğrenci seçin'),
  startDate: isoDayField.optional(),
  search: searchField,
  limit: pageLimit,
});

/* ─────────────── Taksitler ─────────────── */

export const DORM_INSTALLMENT_FILTERS = Object.freeze(['OVERDUE', 'DUE_SOON', 'OPEN', 'PAID', 'ALL']);
export const DORM_INSTALLMENT_FILTER_LABELS = Object.freeze({
  OVERDUE: 'Gecikmiş',
  DUE_SOON: '7 gün içinde vadesi gelecek',
  OPEN: 'Borcu olan',
  PAID: 'Tamamı ödenmiş',
  ALL: 'Tümü',
});
/** "Vadesi yaklaşan" penceresi (gün). */
export const DORM_DUE_SOON_DAYS = 7;

export const dormInstallmentListQuerySchema = z.object({
  termId: uuid('Dönem seçin'),
  filter: z.enum(DORM_INSTALLMENT_FILTERS, { error: 'Geçersiz süzgeç' }).default('OVERDUE'),
  search: searchField,
  page: z.coerce.number({ error: 'Sayfa sayı olmalı' }).int().min(1).default(1),
  limit: pageLimit,
});

/* ─────────────── Giriş-çıkış ─────────────── */

export const dormAccessScanSchema = z
  .object({
    cardUid: cardUidField,
    studentId: uuid('Geçersiz öğrenci').nullish(),
    /** Verilmezse öğrencinin son durumuna göre (içerideyse çıkış). */
    direction: z.enum(DORM_ACCESS_DIRECTIONS, { error: 'Geçersiz yön' }).nullish(),
    gate: optionalText('Kapı', 40),
    note: optionalText('Not', 200),
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.cardUid) === Boolean(value.studentId)) {
      ctx.addIssue({ code: 'custom', path: ['cardUid'], message: 'Kart okutun ya da öğrenci seçin' });
    }
  });

export const dormAccessListQuerySchema = z.object({
  from: isoDayField.optional(),
  to: isoDayField.optional(),
  studentId: uuid('Geçersiz öğrenci').optional(),
  result: z.enum(DORM_ACCESS_RESULTS, { error: 'Geçersiz sonuç' }).optional(),
  lateOnly: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
  cursor: cursorField,
  limit: pageLimit,
});

/* ─────────────── İzin ve yoklama ─────────────── */

export const dormLeaveCreateSchema = z
  .object({
    studentId: uuid('Öğrenci seçin'),
    /** Otelin duvar saati ("2026-11-28T18:00"). */
    startsAt: wallTimeField,
    endsAt: wallTimeField,
    reason: requiredText('İzin sebebi', 2, 200),
    destination: optionalText('Gideceği yer', 120),
    guardianInformed: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.endsAt <= value.startsAt) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Dönüş çıkıştan sonra olmalı' });
      return;
    }
    const span = Date.parse(`${value.endsAt}:00Z`) - Date.parse(`${value.startsAt}:00Z`);
    if (span > DORM_LEAVE_MAX_DAYS * DAY_MS) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: `İzin en fazla ${DORM_LEAVE_MAX_DAYS} gün` });
    }
  });

export const dormLeaveCancelSchema = z.object({ reason: optionalText('Gerekçe', 200) });

export const dormLeaveListQuerySchema = z.object({
  studentId: uuid('Geçersiz öğrenci').optional(),
  /** Yalnız bu günle kesişen izinler. */
  on: isoDayField.optional(),
  includeCancelled: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
  cursor: cursorField,
  limit: pageLimit,
});

export const dormRollCallQuerySchema = z.object({
  status: z.enum(DORM_ROLL_CALL_STATUSES, { error: 'Geçersiz durum' }).optional(),
  search: searchField,
  page: z.coerce.number({ error: 'Sayfa sayı olmalı' }).int().min(1).default(1),
  limit: pageLimit,
});

export const dormSettingsSchema = z.object({
  curfewTime: z.string({ error: 'Giriş saati sınırını girin' }).regex(TIME_PATTERN, 'Saat SS:DD biçiminde olmalı'),
  lateGraceMinutes: z.coerce
    .number({ error: 'Hoşgörü sayı olmalı' })
    .int('Hoşgörü tam sayı olmalı')
    .min(0, 'Hoşgörü negatif olamaz')
    .max(120, 'Hoşgörü en fazla 120 dakika'),
  curfewAlert: z.boolean(),
  overdueAlert: z.boolean(),
});

/* ─────────────── Yemek listesi ─────────────── */

export const dormMealWeekQuerySchema = z.object({ weekStart: isoDayField });

export const dormMealUpsertSchema = z.object({
  date: isoDayField,
  meal: z.enum(DORM_MEAL_TYPES, { error: 'Öğün seçin' }),
  /** Boş liste öğünü siler. */
  items: z
    .array(z.string().trim().min(1, 'Boş satır olamaz').max(80, 'Bir kalem en fazla 80 karakter'), { error: 'Menü geçersiz' })
    .max(DORM_MEAL_MAX_ITEMS, `Bir öğünde en fazla ${DORM_MEAL_MAX_ITEMS} kalem`),
  calories: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number({ error: 'Kalori sayı olmalı' }).int('Kalori tam sayı olmalı').min(0, 'Kalori negatif olamaz').max(5000, 'Kalori çok yüksek').optional(),
  ),
  note: optionalText('Not', 200),
  /** Ekranın gördüğü sürüm; öğün boşken `null`. Başkası arada değiştirdiyse yazılmaz (409). */
  expectedUpdatedAt: expectedUpdatedAt.nullable().optional(),
});

export const dormMealCopyWeekSchema = z
  .object({
    fromWeekStart: isoDayField,
    toWeekStart: isoDayField,
    /** Hedef haftada dolu öğünlerin üzerine yazılsın mı (yazılmazsa yalnız boş öğünler dolar). */
    overwrite: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (mondayOf(value.fromWeekStart) !== value.fromWeekStart) ctx.addIssue({ code: 'custom', path: ['fromWeekStart'], message: 'Hafta pazartesi başlar' });
    if (mondayOf(value.toWeekStart) !== value.toWeekStart) ctx.addIssue({ code: 'custom', path: ['toWeekStart'], message: 'Hafta pazartesi başlar' });
    if (value.fromWeekStart === value.toWeekStart) ctx.addIssue({ code: 'custom', path: ['toWeekStart'], message: 'Aynı haftaya kopyalanamaz' });
  });

/* ─────────────── Açık API: turnike (modül 61 altyapısı) ─────────────── */

export const publicDormAccessSchema = z.object({
  cardUid: z
    .string({ error: 'cardUid zorunlu' })
    .trim()
    .min(1, 'cardUid zorunlu')
    .max(64, 'cardUid çok uzun')
    .transform((value, ctx) => {
      const normalized = normalizeCardUid(value);
      if (!normalized) {
        ctx.addIssue({ code: 'custom', message: 'cardUid 4–32 harf / rakam olmalı (boşluk, iki nokta ve tire atılır)' });
        return z.NEVER;
      }
      return normalized;
    })
    .describe('Kartın numarası (UID); okuyucunun verdiği biçimde'),
  direction: z.enum(DORM_ACCESS_DIRECTIONS).optional().describe('Turnikenin yönü; verilmezse öğrencinin son durumuna göre'),
  gate: z.string().trim().max(40, 'gate en fazla 40 karakter').optional().describe('Kapı / turnike adı (kayıtta görünür)'),
});

export const publicDormAccessResultSchema = z.object({
  result: z.enum(DORM_ACCESS_RESULTS),
  reason: z.enum(DORM_DENY_REASONS).nullable(),
  direction: z.enum(DORM_ACCESS_DIRECTIONS).nullable(),
  late: z.boolean().describe('Giriş saati sınırından sonraki giriş'),
  studentName: z.string().nullable().describe('Yalnız ad soyad (turnike ekranı için)'),
  at: z.string().describe('ISO 8601 zaman damgası'),
});
