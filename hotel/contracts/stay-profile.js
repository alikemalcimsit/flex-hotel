import { isCountryCode } from './countries.js';
import { PAYMENT_METHODS } from './folios.js';
import { z } from './locale.js';

/**
 * Misafiri tanıma ve rezervasyon kartı (paket A, otelci geri bildirimi).
 *
 * - **VIP**: kartta kalıcı ya da yalnızca bir konaklama için; geçerli seviye ikisinin
 *   üstünü olanıdır (`effectiveVipLevel`).
 * - **Sorunlu misafir**: sebebiyle işaretlenir; sebep olanı anlatır (misafirin KVKK
 *   başvurusunda dökümünde çıkar), yalnız misafir kartını görebilen okur.
 * - **Pazar bölümü**: konaklamayı satışın hangi bölümüne yazacağımız. Kaynak "nereden
 *   geldi", pazar bölümü "ne tür iş" sorusunun cevabıdır; walk-in ile münferit ayrı sayılır.
 * - **Aşamalı uyarılar**: rezervasyona yazılan not, seçilen anda ekrana çıkar.
 */

/* ─────────────── VIP, sorunlu, sadık ─────────────── */

/** 1 en üst seviye. Veritabanı kısıtıyla aynı aralık. */
export const VIP_LEVELS = Object.freeze([1, 2, 3]);

export const VIP_LEVEL_LABELS = Object.freeze({ 1: 'VIP 1 (en üst)', 2: 'VIP 2', 3: 'VIP 3' });

/** Eski "VIP" etiketi seviye taşımıyordu: en alt seviyeye çevrilir, otel isterse yükseltir. */
export const LEGACY_VIP_LEVEL = 3;

/** Misafir listesi süzgeci. */
export const GUEST_STANDINGS = Object.freeze(['VIP', 'PROBLEM', 'LOYAL']);

export const GUEST_STANDING_LABELS = Object.freeze({ VIP: 'VIP', PROBLEM: 'Sorunlu', LOYAL: 'Sadık' });

/** Sadakat üyeliği olmayan ama otelin "sadık" saydığı misafirin etiketi. */
export const LOYAL_GUEST_TAG = 'Sadık';

export const MAX_PROBLEM_REASON_LENGTH = 500;

/**
 * Etiketin karşılaştırma biçimi: I / İ / ı tek harf sayılır, sonra küçültülür ("VIP" = "VİP" = "vip";
 * Türkçe küçültme "VIP"i "vıp" yapardı). Migration'daki dönüşümle aynı kural.
 * @param {string} tag
 */
const tagKey = (tag) => tag.trim().replace(/[Iİı]/g, 'i').toLowerCase();

/** @param {string} tag */
const isVipTag = (tag) => tagKey(tag) === 'vip';
/** @param {string} tag */
const isProblemTag = (tag) => tagKey(tag) === 'sorunlu';
/** @param {string} tag */
const isLoyalTag = (tag) => tagKey(tag) === 'sadik';

/**
 * "VIP" ve "Sorunlu" artık etiket değil, kendi alanı olan işaretlerdir. Dosyadan ya da eski
 * sistemden etiket olarak gelirlerse ayrılır (elle giriş zaten sözleşmede yönlendirilir).
 *
 * @param {readonly string[] | null | undefined} tags
 * @returns {{ tags: string[], vip: boolean, problem: boolean }}
 */
export function splitStandingTags(tags) {
  const list = [...(tags ?? [])];
  return {
    tags: list.filter((tag) => !isVipTag(tag) && !isProblemTag(tag)),
    vip: list.some(isVipTag),
    problem: list.some(isProblemTag),
  };
}

/** @param {readonly string[] | null | undefined} tags */
export const hasLoyalTag = (tags) => (tags ?? []).some(isLoyalTag);

/**
 * Konaklamanın geçerli VIP seviyesi: karttaki ile o konaklamaya özel olanın üstü.
 * @param {number | null | undefined} guestLevel
 * @param {number | null | undefined} stayLevel
 * @returns {number | null}
 */
export function effectiveVipLevel(guestLevel, stayLevel) {
  const levels = [guestLevel, stayLevel].filter((level) => VIP_LEVELS.includes(/** @type {number} */ (level)));
  return levels.length ? Math.min(.../** @type {number[]} */ (levels)) : null;
}

/* ─────────────── Pazar bölümü ─────────────── */

/** Prisma `MarketSegment` ile birebir. */
export const MARKET_SEGMENTS = Object.freeze([
  'INDIVIDUAL',
  'WALK_IN',
  'CORPORATE',
  'TOUR',
  'GROUP',
  'CONGRESS',
  'ONLINE',
  'GOVERNMENT',
  'LONG_STAY',
  'COMPLIMENTARY',
  'HOUSE_USE',
  'OTHER',
]);

export const MARKET_SEGMENT_LABELS = Object.freeze({
  INDIVIDUAL: 'Münferit',
  WALK_IN: 'Walk-in',
  CORPORATE: 'Kurumsal',
  TOUR: 'Tur / acente',
  GROUP: 'Grup',
  CONGRESS: 'Kongre / toplantı',
  ONLINE: 'Online',
  GOVERNMENT: 'Kamu',
  LONG_STAY: 'Uzun konaklama',
  COMPLIMENTARY: 'Ücretsiz (complimentary)',
  HOUSE_USE: 'Otel kullanımı (house use)',
  OTHER: 'Diğer',
});

/** Oda bedeli alınmayan bölümler: konaklama tutarı sıfır olmak zorunda. */
export const FREE_MARKET_SEGMENTS = Object.freeze(['COMPLIMENTARY', 'HOUSE_USE']);

/** @param {string | null | undefined} segment */
export const isFreeSegment = (segment) => FREE_MARKET_SEGMENTS.includes(/** @type {string} */ (segment));

/**
 * Personel seçmediyse pazar bölümü. Ücretsiz konaklama her şeyin önündedir (0 TL'lik acente
 * odası da ücretsizdir); sonra acente, grup, walk-in, online; kalanı münferittir.
 *
 * @param {{ source?: string | null, hasAgency?: boolean, isGroup?: boolean, isFree?: boolean }} stay
 * @returns {string}
 */
export function defaultMarketSegment({ source = null, hasAgency = false, isGroup = false, isFree = false }) {
  if (isFree) return 'COMPLIMENTARY';
  if (hasAgency || source === 'AGENCY') return 'TOUR';
  if (isGroup) return 'GROUP';
  if (source === 'WALK_IN') return 'WALK_IN';
  if (source === 'OTA' || source === 'WIDGET') return 'ONLINE';
  return 'INDIVIDUAL';
}

/* ─────────────── Aşamalı uyarılar ─────────────── */

/** Prisma `ReservationAlertStage` ile birebir; sıra konaklamanın akışıdır. */
export const RESERVATION_ALERT_STAGES = Object.freeze(['RESERVATION', 'CHECK_IN', 'IN_HOUSE', 'CHECK_OUT']);

export const RESERVATION_ALERT_STAGE_LABELS = Object.freeze({
  RESERVATION: 'Rezervasyon açılınca',
  CHECK_IN: 'Girişte',
  IN_HOUSE: 'Konaklarken',
  CHECK_OUT: 'Çıkışta',
});

/** Uyarının çıkabildiği ekranlar. */
export const ALERT_SCREENS = Object.freeze(['RESERVATION', 'FOLIO', 'CHECK_IN', 'CHECK_OUT']);

export const MAX_RESERVATION_ALERTS = 10;
export const MAX_ALERT_MESSAGE_LENGTH = 500;

/**
 * Bu ekranda, konaklamanın bu durumunda hangi aşamaların uyarısı çıkar?
 * "Konaklarken" uyarısı misafir içerideyken rezervasyon ya da folyo açılınca çıkar.
 *
 * @param {string} screen `ALERT_SCREENS`
 * @param {string} status rezervasyon durumu
 * @returns {string[]}
 */
export function alertStagesFor(screen, status) {
  switch (screen) {
    case 'RESERVATION':
      return status === 'CHECKED_IN' ? ['RESERVATION', 'IN_HOUSE'] : ['RESERVATION'];
    case 'FOLIO':
      return status === 'CHECKED_IN' ? ['IN_HOUSE'] : [];
    case 'CHECK_IN':
      return ['CHECK_IN'];
    case 'CHECK_OUT':
      return ['CHECK_OUT'];
    default:
      return [];
  }
}

/**
 * @template {{ stages: readonly string[] }} T
 * @param {readonly T[] | null | undefined} alerts
 * @param {string} screen
 * @param {string} status
 * @returns {T[]}
 */
export function alertsForScreen(alerts, screen, status) {
  const stages = alertStagesFor(screen, status);
  return (alerts ?? []).filter((alert) => alert.stages.some((stage) => stages.includes(stage)));
}

/* ─────────────── Voucher ─────────────── */

export const MAX_VOUCHER_LENGTH = 60;

/**
 * Voucher karşılaştırma biçimi: boşluk, tire, nokta, eğik çizgi ve harf büyüklüğü fark
 * sayılmaz ("ATL 2026/145" = "atl-2026-145"); rakam ve harf farkı sayılır.
 * @param {string | null | undefined} value
 */
export function normalizeVoucher(value) {
  return String(value ?? '')
    .toUpperCase()
    .replaceAll('\u0130', 'I')
    .replace(/[\s\-./\\_]/g, '');
}

/**
 * İki voucher aynı mı? Biri boşsa karşılaştırılacak bir şey yoktur (`null`).
 * @param {string | null | undefined} expected rezervasyondaki
 * @param {string | null | undefined} presented misafirin elindeki
 * @returns {boolean | null}
 */
export function vouchersMatch(expected, presented) {
  const a = normalizeVoucher(expected);
  const b = normalizeVoucher(presented);
  return a && b ? a === b : null;
}

/* ─────────────── Dil, ülke, üyelik ─────────────── */

/** Misafirin konuştuğu dil (ISO 639-1). Adları ekranda `Intl.DisplayNames` ile gösterilir. */
export const GUEST_LANGUAGES = Object.freeze(
  'tr en de ru ar fr nl it es pl uk ro bg fa he az el cs sk hu sr hr bs sq mk da sv no fi pt et lv lt ka hy kk uz zh ja ko hi'.split(' '),
);

export const MAX_GUEST_MEMBERSHIPS = 5;
export const MAX_MEMBERSHIP_PROGRAM_LENGTH = 60;
export const MAX_MEMBERSHIP_NUMBER_LENGTH = 40;

/** Boş metin "yok" demektir; gönderilmeyen alan değişmez. */
const blankToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const vipLevelField = z.preprocess(
  blankToNull,
  z.coerce
    .number({ error: 'VIP seviyesi geçersiz' })
    .refine((value) => VIP_LEVELS.includes(value), { message: 'VIP seviyesi listeden seçilmeli' })
    .nullish(),
);

export const countryField = (label) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value),
    z
      .string({ error: `${label} geçersiz` })
      .refine((value) => isCountryCode(value), { message: `${label} listeden seçilmeli` })
      .nullish(),
  );

export const guestLanguageField = z.preprocess(blankToNull, z.enum(GUEST_LANGUAGES, { error: 'Dil listeden seçilmeli' }).nullish());

/**
 * Başka programlardaki üyelikler (Hilton Honors, Miles&Smiles…). Otelin kendi sadakat programı
 * ayrıdır (modül 56).
 */
export const guestMembershipSchema = z.object({
  program: z
    .string({ error: 'Üyelik türü zorunlu' })
    .trim()
    .min(1, 'Üyelik türü zorunlu')
    .max(MAX_MEMBERSHIP_PROGRAM_LENGTH, `Üyelik türü en fazla ${MAX_MEMBERSHIP_PROGRAM_LENGTH} karakter`),
  number: z
    .string({ error: 'Üyelik numarası zorunlu' })
    .trim()
    .min(1, 'Üyelik numarası zorunlu')
    .max(MAX_MEMBERSHIP_NUMBER_LENGTH, `Üyelik numarası en fazla ${MAX_MEMBERSHIP_NUMBER_LENGTH} karakter`),
});

export const guestMembershipsField = z
  .array(guestMembershipSchema)
  .max(MAX_GUEST_MEMBERSHIPS, `En fazla ${MAX_GUEST_MEMBERSHIPS} üyelik`)
  .superRefine((list, ctx) => {
    const seen = new Set();
    list.forEach((entry, index) => {
      const key = membershipKey(entry);
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path: [index, 'number'], message: 'Bu üyelik iki kez yazılmış' });
      seen.add(key);
    });
  });

/** @param {{ program: string, number: string }} entry */
const membershipKey = (entry) => `${entry.program.trim().toLocaleLowerCase('tr')}|${normalizeVoucher(entry.number)}`;

/**
 * İki kartın üyelikleri (birleştirmede): hedefinkiler önce, tekrarlar atılır, sınır aşılmaz.
 * @param {Array<{ program: string, number: string }>} target
 * @param {Array<{ program: string, number: string }>} source
 */
export function mergeMemberships(target, source) {
  const seen = new Set();
  const merged = [];
  for (const entry of [...(target ?? []), ...(source ?? [])]) {
    const key = membershipKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ program: entry.program, number: entry.number });
  }
  return merged.slice(0, MAX_GUEST_MEMBERSHIPS);
}

/* ─────────────── Rezervasyon alanları ─────────────── */

/** Tahmini giriş / çıkış saati "SS:DD" (otelin saati). */
export const stayTimeField = (label) =>
  z.preprocess(
    blankToNull,
    z
      .string({ error: `${label} geçersiz` })
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${label} SS:DD biçiminde olmalı (ör. 14:30)`)
      .nullish(),
  );

const voucherField = (label) =>
  z.preprocess(
    blankToNull,
    z
      .string({ error: `${label} geçersiz` })
      .trim()
      .max(MAX_VOUCHER_LENGTH, `${label} en fazla ${MAX_VOUCHER_LENGTH} karakter`)
      .refine((value) => normalizeVoucher(value).length > 0, { message: `${label} en az bir harf ya da rakam içermeli` })
      .nullish(),
  );

/**
 * Rezervasyon kartının ortak alanları (açma ve düzenleme). Gönderilmeyen alan açmada
 * varsayılanı alır, düzenlemede değişmez; `null` temizler.
 */
export const stayProfileShape = {
  /** Verilmezse kaynaktan, acenteden ve fiyattan çıkarılır (`defaultMarketSegment`). */
  marketSegment: z.preprocess(blankToNull, z.enum(MARKET_SEGMENTS, { error: 'Pazar bölümü listeden seçilmeli' }).nullish()),
  /** Yalnız bu konaklama için VIP; karttaki kalıcı seviye ayrıca durur. */
  vipLevel: vipLevelField,
  /** Misafirin ödeme şekli. "Acente / cari": oda ücreti çıkışta acentenin carisine yazılır. */
  plannedPayment: z.preprocess(blankToNull, z.enum(PAYMENT_METHODS, { error: 'Ödeme şekli listeden seçilmeli' }).nullish()),
  voucherNo: voucherField('Voucher no'),
  agencyReservationNo: voucherField('Acente rezervasyon no'),
  expectedArrivalTime: stayTimeField('Tahmini giriş saati'),
  expectedDepartureTime: stayTimeField('Tahmini çıkış saati'),
};

/** Acentesiz rezervasyonda anlamı olmayan alanlar. */
const AGENCY_ONLY_FIELDS = Object.freeze({
  voucherNo: 'Voucher no yalnız acente rezervasyonunda yazılır',
  agencyReservationNo: 'Acente rezervasyon no yalnız acente rezervasyonunda yazılır',
});

export const AGENCY_PAYMENT_NEEDS_AGENCY = '"Acente / cari" ödemesi için önce acenteyi seçin';

/**
 * Acenteye bağlı alanların denetimi (açmada).
 * @param {{ agencyId?: string | null, plannedPayment?: string | null }} value
 * @param {import('zod').RefinementCtx} ctx
 */
export function refineAgencyFields(value, ctx) {
  if (value.agencyId) return;
  for (const [field, message] of Object.entries(AGENCY_ONLY_FIELDS)) {
    if (value[field]) ctx.addIssue({ code: 'custom', path: [field], message });
  }
  if (value.plannedPayment === 'AGENCY') ctx.addIssue({ code: 'custom', path: ['plannedPayment'], message: AGENCY_PAYMENT_NEEDS_AGENCY });
}

/* ─────────────── Uyarı şemaları ─────────────── */

export const reservationAlertSchema = z.object({
  message: z
    .string({ error: 'Uyarı metnini yazın' })
    .trim()
    .min(1, 'Uyarı metnini yazın')
    .max(MAX_ALERT_MESSAGE_LENGTH, `Uyarı en fazla ${MAX_ALERT_MESSAGE_LENGTH} karakter`),
  stages: z
    .array(z.enum(RESERVATION_ALERT_STAGES, { error: 'Geçersiz aşama' }), { error: 'Uyarının çıkacağı anı seçin' })
    .min(1, 'Uyarının çıkacağı en az bir an seçin')
    // Seçim sırası değil akış sırası saklanır; tekrar atılır.
    .transform((stages) => RESERVATION_ALERT_STAGES.filter((stage) => stages.includes(stage))),
});

export const reservationAlertParamSchema = z.object({
  reservationId: z.string().uuid({ message: 'Geçersiz rezervasyon' }),
  alertId: z.string().uuid({ message: 'Geçersiz uyarı' }),
});
