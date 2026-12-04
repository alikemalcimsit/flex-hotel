import { TAX_APPLIES_TO } from './constants.js';
import { expectedUpdatedAt, isoDayField } from './fields.js';
import { COUNTRY_CODES } from './front-desk.js';
import { z } from './locale.js';
import { moneyInputField } from './reservations.js';
import { normalizeDecimalInput } from './decimal.js';

/**
 * Klinik sözleşmeleri (modül 68; dördüncü dikey paket, 64 / 65 / 67 deseni). Tür: **ayakta tedavi + sağlık turizmi**
 * (muayenehane, poliklinik, diş, estetik, fizik tedavi).
 *
 * - **Oda = muayene odası / yatak** (çekirdeğin odası). **Hasta = misafir kartı** (CRM, 22) + `ClinicPatient` (dosya no,
 *   doğum günü, klinik bilgi — şifreli).
 * - **Hekim takvimi** (57'nin uyarlaması): haftalık çalışma dilimleri + güne özel istisna (izin / ek çalışma). Randevu
 *   hekim + isteğe bağlı oda + isteğe bağlı cihaz; üçü de aynı ana iki açık randevuya verilemez.
 * - **Tedavi planı:** kalemler (hizmet × seans) → teklif → kabul (seanslar açılır, planın hesabı açılır) → depozito
 *   (çekirdeğin ödemesi, 17) → seanslar yapıldıkça folyoya kalem → kapanış → fatura (16). Hiçbiri çekirdeği değiştirmez.
 * - **KVKK:** klinik veri yazmadan önce güncel sürümde aydınlatma + açık rıza; her klinik okuma erişim izine yazılır.
 * - Medula / SGK / e-Nabız bağlantısı **yok** (bilinçli; sonraya).
 */

/* ─────────────── Sabitler ─────────────── */

export const CLINIC_APPOINTMENT_STATUSES = Object.freeze(['PLANNED', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS', 'DONE', 'NO_SHOW', 'CANCELLED']);
export const CLINIC_APPOINTMENT_STATUS_LABELS = Object.freeze({
  PLANNED: 'Planlandı',
  CONFIRMED: 'Teyit edildi',
  ARRIVED: 'Geldi (bekliyor)',
  IN_PROGRESS: 'Muayenede',
  DONE: 'Tamamlandı',
  NO_SHOW: 'Gelmedi',
  CANCELLED: 'İptal',
});
/** Yer tutan (açık) durumlar: takvimde hekimi / odayı / cihazı meşgul eder. */
export const CLINIC_ACTIVE_STATUSES = Object.freeze(['PLANNED', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS', 'DONE']);
/** Henüz gelmemiş randevu (gelmedi, hatırlatma, taşıma). */
export const CLINIC_UPCOMING_STATUSES = Object.freeze(['PLANNED', 'CONFIRMED']);
/** Kapanmış durumlar: değiştirilemez. */
export const CLINIC_FINAL_STATUSES = Object.freeze(['DONE', 'NO_SHOW', 'CANCELLED']);

/** İzinli geçişler (durum → gidebileceği durumlar). */
export const CLINIC_APPOINTMENT_TRANSITIONS = Object.freeze({
  PLANNED: Object.freeze(['CONFIRMED', 'ARRIVED', 'NO_SHOW', 'CANCELLED']),
  CONFIRMED: Object.freeze(['ARRIVED', 'NO_SHOW', 'CANCELLED']),
  ARRIVED: Object.freeze(['IN_PROGRESS', 'DONE', 'CANCELLED']),
  IN_PROGRESS: Object.freeze(['DONE']),
  DONE: Object.freeze([]),
  NO_SHOW: Object.freeze([]),
  CANCELLED: Object.freeze([]),
});

export const CLINIC_PLAN_STATUSES = Object.freeze(['DRAFT', 'QUOTED', 'ACCEPTED', 'COMPLETED', 'CANCELLED']);
export const CLINIC_PLAN_STATUS_LABELS = Object.freeze({ DRAFT: 'Taslak', QUOTED: 'Teklif verildi', ACCEPTED: 'Kabul edildi (tedavide)', COMPLETED: 'Tamamlandı', CANCELLED: 'İptal' });
export const CLINIC_SESSION_STATUSES = Object.freeze(['PLANNED', 'DONE', 'CANCELLED']);
export const CLINIC_SESSION_STATUS_LABELS = Object.freeze({ PLANNED: 'Bekliyor', DONE: 'Yapıldı', CANCELLED: 'İptal' });

export const CLINIC_CONSENT_KINDS = Object.freeze(['KVKK_NOTICE', 'KVKK_EXPLICIT']);
export const CLINIC_CONSENT_KIND_LABELS = Object.freeze({ KVKK_NOTICE: 'KVKK aydınlatma metni (okundu)', KVKK_EXPLICIT: 'Sağlık verisi için açık rıza' });
export const CLINIC_CONSENT_METHODS = Object.freeze(['WET_SIGNATURE', 'DIGITAL']);
export const CLINIC_CONSENT_METHOD_LABELS = Object.freeze({ WET_SIGNATURE: 'Islak imzalı form', DIGITAL: 'Elektronik onay (tablet / portal)' });

export const CLINIC_EXCEPTION_KINDS = Object.freeze(['OFF', 'EXTRA']);
export const CLINIC_EXCEPTION_KIND_LABELS = Object.freeze({ OFF: 'İzin / kapalı', EXTRA: 'Ek çalışma' });

export const CLINIC_TRANSFER_DIRECTIONS = Object.freeze(['ARRIVAL', 'DEPARTURE', 'OTHER']);
export const CLINIC_TRANSFER_DIRECTION_LABELS = Object.freeze({ ARRIVAL: 'Karşılama (havalimanı → otel)', DEPARTURE: 'Uğurlama (otel → havalimanı)', OTHER: 'Diğer (otel ↔ klinik)' });
export const CLINIC_TRANSFER_STATUSES = Object.freeze(['PLANNED', 'DONE', 'CANCELLED']);
export const CLINIC_TRANSFER_STATUS_LABELS = Object.freeze({ PLANNED: 'Planlandı', DONE: 'Yapıldı', CANCELLED: 'İptal' });

export const CLINIC_ACCESS_ACTIONS = Object.freeze(['VIEW_CLINICAL', 'UPDATE_CLINICAL', 'ADD_NOTE', 'PURGE']);
export const CLINIC_ACCESS_ACTION_LABELS = Object.freeze({ VIEW_CLINICAL: 'Klinik bilgiyi görüntüledi', UPDATE_CLINICAL: 'Klinik bilgiyi değiştirdi', ADD_NOTE: 'Klinik not ekledi', PURGE: 'Saklama süresi dolan veriyi imha etti' });

export const CLINIC_GENDERS = Object.freeze(['F', 'M', 'OTHER']);
export const CLINIC_GENDER_LABELS = Object.freeze({ F: 'Kadın', M: 'Erkek', OTHER: 'Belirtilmedi / diğer' });
export const CLINIC_BLOOD_TYPES = Object.freeze(['0+', '0-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']);
export const CLINIC_SLOT_MINUTES = Object.freeze([5, 10, 15, 20, 30, 60]);
export const CLINIC_TAX_CATEGORIES = TAX_APPLIES_TO;

/** Klinik kalemlerinin folyo kaynağı ve tipi (çekirdek `FolioItemSource` / `FolioItemType`). */
export const CLINIC_FOLIO_SOURCE = 'CLINIC';

export const CLINIC_DEFAULT_NOTICE_TEXT =
  'Kişisel verileriniz (kimlik, iletişim, sağlık verisi) 6698 sayılı KVKK kapsamında veri sorumlusu sıfatıyla kliniğimiz ' +
  'tarafından; muayene, teşhis, tedavi, randevu ve faturalama amaçlarıyla, sağlık hizmetinin yürütülmesi ve yasal saklama ' +
  'yükümlülükleri için işlenir. Verileriniz kanunen yetkili kurumlar dışında üçüncü kişilerle paylaşılmaz. KVKK 11. maddedeki ' +
  'haklarınız için kliniğe yazılı olarak başvurabilirsiniz.';
export const CLINIC_DEFAULT_EXPLICIT_TEXT =
  'Sağlık verilerimin (şikâyet, tanı, tedavi, ilaç ve alerji bilgisi, muayene notları) yukarıdaki amaçlarla kliniğin yetkili ' +
  'sağlık personeli tarafından işlenmesine ve saklama süresi boyunca saklanmasına açık rıza veriyorum. Rızamı her zaman ' +
  'geri çekebileceğimi biliyorum.';

export const CLINIC_DEFAULT_SETTINGS = Object.freeze({
  slotMinutes: 15,
  dayStartMinute: 480,
  dayEndMinute: 1200,
  reminderHours: 24,
  noShowGraceMinutes: 30,
  noShowFee: '0.00',
  depositPct: '30.00',
  quoteValidDays: 30,
  retentionYears: 15,
  consentVersion: 1,
});

/** Hasta hesabının (odasız rezervasyon) oda tipi kodu: otelde yoksa açılır, odası olmaz. */
export const CLINIC_ACCOUNT_ROOM_TYPE_CODE = 'KLINIK-HESAP';

/* ─────────────── Saf kurallar: takvim ─────────────── */

const DAY_MS = 86_400_000;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "14:30" → 870 (geçersizse NaN). @param {string} time */
export function clinicMinuteOfDay(time) {
  const match = TIME_RE.exec(time ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN;
}

/** 870 → "14:30" (1440 → "24:00"). @param {number} minute */
export const clinicTimeOfMinute = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** ISO hafta günü: 1 = Pazartesi … 7 = Pazar. @param {string} day "YYYY-AA-GG" */
export function clinicWeekday(day) {
  const index = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return index === 0 ? 7 : index;
}

/** @param {string} day @param {number} count */
export const addClinicDays = (day, count) => new Date(Date.parse(`${day}T00:00:00.000Z`) + count * DAY_MS).toISOString().slice(0, 10);

/**
 * Aralıkları sıralayıp birleştirir (bitişikler tek aralık).
 * @param {Array<{ start: number, end: number }>} ranges
 */
export function mergeRanges(ranges) {
  const sorted = ranges.filter((row) => row.end > row.start).map((row) => ({ start: row.start, end: row.end })).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push(range);
  }
  return merged;
}

/** `ranges`'tan `cut` aralıklarını çıkarır. @param {Array<{ start: number, end: number }>} ranges @param {Array<{ start: number, end: number }>} cut */
export function subtractRanges(ranges, cut) {
  let result = mergeRanges(ranges);
  for (const hole of mergeRanges(cut)) {
    result = result.flatMap((range) => {
      if (hole.end <= range.start || hole.start >= range.end) return [range];
      const parts = [];
      if (hole.start > range.start) parts.push({ start: range.start, end: hole.start });
      if (hole.end < range.end) parts.push({ start: hole.end, end: range.end });
      return parts;
    });
  }
  return result;
}

/**
 * Hekimin o günkü çalışma aralıkları (dakika): haftalık dilimler + ek çalışma − izin. Saatsiz izin bütün günü kapatır
 * (ek çalışma da açmaz: "o gün yok").
 * @param {{ day: string, hours: Array<{ weekday: number, startMinute: number, endMinute: number }>, exceptions?: Array<{ day: string, kind: 'OFF' | 'EXTRA', startMinute: number | null, endMinute: number | null }> }} input
 * @returns {Array<{ start: number, end: number }>}
 */
export function doctorWindows({ day, hours, exceptions = [] }) {
  const weekday = clinicWeekday(day);
  const today = exceptions.filter((row) => row.day === day);
  if (today.some((row) => row.kind === 'OFF' && row.startMinute === null)) return [];
  const base = hours.filter((row) => row.weekday === weekday).map((row) => ({ start: row.startMinute, end: row.endMinute }));
  const extra = today.filter((row) => row.kind === 'EXTRA').map((row) => ({ start: /** @type {number} */ (row.startMinute), end: /** @type {number} */ (row.endMinute) }));
  const off = today.filter((row) => row.kind === 'OFF').map((row) => ({ start: /** @type {number} */ (row.startMinute), end: /** @type {number} */ (row.endMinute) }));
  return subtractRanges([...base, ...extra], off);
}

/** [başlangıç, bitiş) tamamen bir çalışma aralığının içinde mi? @param {Array<{ start: number, end: number }>} windows @param {number} start @param {number} end */
export const windowsCover = (windows, start, end) => mergeRanges(windows).some((range) => range.start <= start && end <= range.end);

/** İki yarı açık aralık kesişiyor mu? @param {number} aStart @param {number} aEnd @param {number} bStart @param {number} bEnd */
export const clinicRangesOverlap = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/**
 * Boş başlangıç dakikaları: çalışma aralığının içinde, adımla, süresi sığan ve meşgul aralıklarla kesişmeyenler.
 * @param {{ windows: Array<{ start: number, end: number }>, busy: Array<{ start: number, end: number }>, durationMinutes: number, stepMinutes: number, notBefore?: number }} input
 * @returns {number[]}
 */
export function freeSlots({ windows, busy, durationMinutes, stepMinutes, notBefore = 0 }) {
  const starts = [];
  for (const range of mergeRanges(windows)) {
    // Adım ızgarası günün başından: 09:10'da başlayan dilim 15 dk adımda 09:15'ten başlar.
    let minute = Math.ceil(range.start / stepMinutes) * stepMinutes;
    for (; minute + durationMinutes <= range.end; minute += stepMinutes) {
      if (minute < notBefore) continue;
      if (busy.some((row) => clinicRangesOverlap(minute, minute + durationMinutes, row.start, row.end))) continue;
      starts.push(minute);
    }
  }
  return starts;
}

/**
 * Yeni / taşınan randevunun çakışmaları: aynı hekim, aynı oda, aynı cihaz (açık durumlarda). Zaman birimi serbest (dakika
 * ya da epoch ms), yeter ki aynı olsun. Taşınan randevunun kendisi `ignoreId` ile dışarıda kalır.
 * @param {{ candidate: { doctorId: string, roomId?: string | null, deviceId?: string | null, start: number, end: number }, existing: Array<{ id: string, doctorId: string, roomId?: string | null, deviceId?: string | null, start: number, end: number, status: string }>, ignoreId?: string | null }} input
 * @returns {Array<{ resource: 'DOCTOR' | 'ROOM' | 'DEVICE', appointmentId: string }>}
 */
export function appointmentConflicts({ candidate, existing, ignoreId = null }) {
  const conflicts = [];
  for (const row of existing) {
    if (row.id === ignoreId || !CLINIC_ACTIVE_STATUSES.includes(row.status)) continue;
    if (!clinicRangesOverlap(candidate.start, candidate.end, row.start, row.end)) continue;
    if (row.doctorId === candidate.doctorId) conflicts.push({ resource: 'DOCTOR', appointmentId: row.id });
    if (candidate.roomId && row.roomId === candidate.roomId) conflicts.push({ resource: 'ROOM', appointmentId: row.id });
    if (candidate.deviceId && row.deviceId === candidate.deviceId) conflicts.push({ resource: 'DEVICE', appointmentId: row.id });
  }
  return conflicts;
}

/** Durum geçişi izinli mi? @param {string} from @param {string} to */
export const canTransitionAppointment = (from, to) => (CLINIC_APPOINTMENT_TRANSITIONS[from] ?? []).includes(to);

/**
 * Gelmedi: açık (planlandı / teyitli) randevunun bitişinden bu yana süre doldu mu? Süre 0 ise kendiliğinden işaretlenmez.
 * @param {{ status: string, endsAt: Date, graceMinutes: number, now: Date }} input
 */
export const noShowDue = ({ status, endsAt, graceMinutes, now }) => graceMinutes > 0 && CLINIC_UPCOMING_STATUSES.includes(status) && now.getTime() >= endsAt.getTime() + graceMinutes * 60_000;

/**
 * Hatırlatma zamanı geldi mi: randevuya `reminderHours` saatten az kaldı, randevu açık ve geçmemiş, daha önce gitmemiş.
 * @param {{ status: string, startsAt: Date, reminderHours: number, reminderSentAt: Date | null, now: Date }} input
 */
export function reminderDue({ status, startsAt, reminderHours, reminderSentAt, now }) {
  if (reminderHours <= 0 || reminderSentAt || !CLINIC_UPCOMING_STATUSES.includes(status)) return false;
  const left = startsAt.getTime() - now.getTime();
  return left > 0 && left <= reminderHours * 3_600_000;
}

/* ─────────────── Saf kurallar: para ─────────────── */

const cents = (value) => Math.round(Number(value ?? 0) * 100);
const fromCents = (value) => (value / 100).toFixed(2);

/**
 * Kalemin seans tutarları (esas): satır = birim × seans × (1 − indirim), kuruşa yuvarlanır; seanslara eşit bölünür, kuruş
 * farkı son seansta (seanslar toplamı satır tutarına eşit — folyoya yazılan toplam teklifle kuruşu kuruşuna aynı).
 * @param {{ unitPrice: string, sessions: number, discountPct?: string | number }} input
 * @returns {string[]}
 */
export function sessionAmounts({ unitPrice, sessions, discountPct = 0 }) {
  const line = Math.round((cents(unitPrice) * sessions * (10_000 - Math.round(Number(discountPct) * 100))) / 10_000);
  const each = Math.floor(line / sessions);
  return Array.from({ length: sessions }, (_, index) => fromCents(index === sessions - 1 ? line - each * (sessions - 1) : each));
}

/**
 * Planın esas toplamları: indirimsiz, indirim, indirimli (seansların toplamı).
 * @param {{ items: Array<{ unitPrice: string, sessions: number }>, discountPct?: string | number }} input
 * @returns {{ gross: string, discount: string, subtotal: string }}
 */
export function planPricing({ items, discountPct = 0 }) {
  let gross = 0;
  let subtotal = 0;
  for (const item of items) {
    gross += cents(item.unitPrice) * item.sessions;
    subtotal += sessionAmounts({ ...item, discountPct }).reduce((sum, amount) => sum + cents(amount), 0);
  }
  return { gross: fromCents(gross), discount: fromCents(gross - subtotal), subtotal: fromCents(subtotal) };
}

/** Depozito: vergili toplamın yüzdesi, kuruşa yuvarlanmış. @param {string} total @param {string | number} pct */
export const depositFor = (total, pct) => fromCents(Math.round((cents(total) * Math.round(Number(pct) * 100)) / 10_000));

/**
 * Depozito durumu: planın hesabına alınan (net) tahsilat depozitoyu karşılıyor mu, kalan ne?
 * @param {{ depositAmount: string, paid: string }} input
 * @returns {{ due: string, satisfied: boolean }}
 */
export function depositStatus({ depositAmount, paid }) {
  const due = Math.max(0, cents(depositAmount) - cents(paid));
  return { due: fromCents(due), satisfied: due === 0 };
}

/* ─────────────── Saf kurallar: KVKK ─────────────── */

/**
 * Hastanın güncel sürümdeki onay durumu: iki tür de (aydınlatma + açık rıza) güncel sürümde verilmiş ve geri çekilmemiş
 * olmalı. Eski sürümde verilmiş onay yeni sürüm için sayılmaz.
 * @param {Array<{ kind: string, version: number, withdrawnAt: Date | string | null }>} records @param {number} currentVersion
 * @returns {{ valid: boolean, missing: string[], withdrawn: boolean, version: number }}
 */
export function consentStatus(records, currentVersion) {
  const live = records.filter((row) => row.version === currentVersion && !row.withdrawnAt);
  const missing = CLINIC_CONSENT_KINDS.filter((kind) => !live.some((row) => row.kind === kind));
  const withdrawn = records.some((row) => row.kind === 'KVKK_EXPLICIT' && row.withdrawnAt) && missing.includes('KVKK_EXPLICIT');
  return { valid: missing.length === 0, missing, withdrawn, version: currentVersion };
}

/**
 * Klinik verinin saklama bitişi: son işlem günü + yıl (29 Şubat → 28 Şubat). Son işlem yoksa kart açılışı.
 * @param {string} lastActivityDay "YYYY-AA-GG" @param {number} years
 */
export function retentionUntil(lastActivityDay, years) {
  const [year, month, day] = lastActivityDay.split('-').map(Number);
  const target = new Date(Date.UTC(year + years, month - 1, day));
  if (target.getUTCMonth() !== month - 1) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

/** @param {string} lastActivityDay @param {number} years @param {string} today */
export const retentionExpired = (lastActivityDay, years, today) => retentionUntil(lastActivityDay, years) <= today;

/* ─────────────── Şemalar ─────────────── */

const uuid = (message) => z.string().uuid({ message });
const text = (label, max) => z.string().trim().max(max, `${label} en fazla ${max} karakter`).transform((value) => value || null).nullish();
const required = (label, max) => z.string({ error: `${label} zorunlu` }).trim().min(1, `${label} zorunlu`).max(max, `${label} en fazla ${max} karakter`);
const minuteField = (label) => z.coerce.number({ error: `${label} sayı olmalı` }).int().min(0, `${label} geçersiz`).max(1440, `${label} geçersiz`);
const timeField = (label) => z.string({ error: `${label} zorunlu` }).regex(TIME_RE, `${label} SS:DD biçiminde olmalı`);
const percentField = (label) =>
  z
    .union([z.string(), z.number()], { error: `${label} geçersiz` })
    .transform((value) => normalizeDecimalInput(value))
    .refine((value) => /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100, { message: `${label} 0–100 arasında olmalı` });
const wallField = z.string({ error: 'Gün ve saat zorunlu' }).regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, 'Gün ve saat YYYY-AA-GGTSS:DD biçiminde olmalı');
const versionField = z.union([expectedUpdatedAt, z.null()]).default(null);

export const clinicIdParamsSchema = z.object({ id: uuid('Geçersiz kayıt') });

export const clinicSettingsSchema = z
  .object({
    expectedUpdatedAt: versionField,
    slotMinutes: z.coerce.number().int().refine((value) => CLINIC_SLOT_MINUTES.includes(value), { message: 'Takvim adımı 5, 10, 15, 20, 30 ya da 60 dakika' }),
    dayStart: timeField('Takvim başlangıcı'),
    dayEnd: timeField('Takvim bitişi'),
    reminderHours: z.coerce.number().int().min(0, 'Hatırlatma 0–168 saat').max(168, 'Hatırlatma 0–168 saat'),
    noShowGraceMinutes: z.coerce.number().int().min(0, 'Bekleme 0–1440 dakika').max(1440, 'Bekleme 0–1440 dakika'),
    noShowFee: moneyInputField.default('0'),
    depositPct: percentField('Depozito yüzdesi'),
    quoteValidDays: z.coerce.number().int().min(1, 'Teklif geçerliliği 1–365 gün').max(365, 'Teklif geçerliliği 1–365 gün'),
    retentionYears: z.coerce.number().int().min(1, 'Saklama süresi 1–100 yıl').max(100, 'Saklama süresi 1–100 yıl'),
    consentNoticeText: z.string().trim().min(50, 'Aydınlatma metni çok kısa').max(10_000, 'Aydınlatma metni en fazla 10.000 karakter'),
    consentExplicitText: z.string().trim().min(30, 'Açık rıza metni çok kısa').max(10_000, 'Açık rıza metni en fazla 10.000 karakter'),
  })
  .superRefine((value, ctx) => {
    if (clinicMinuteOfDay(value.dayEnd) <= clinicMinuteOfDay(value.dayStart)) ctx.addIssue({ code: 'custom', path: ['dayEnd'], message: 'Takvim bitişi başlangıçtan sonra olmalı' });
  });

export const clinicSpecialtySchema = z.object({ name: required('Uzmanlık adı', 100), active: z.boolean().default(true) });
export const clinicDeviceSchema = z.object({ name: required('Cihaz adı', 100), note: text('Not', 300), active: z.boolean().default(true) });

const hourSchema = z
  .object({ weekday: z.coerce.number().int().min(1).max(7), start: timeField('Başlangıç'), end: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Bitiş SS:DD biçiminde olmalı') })
  .refine((value) => (value.end === '24:00' ? 1440 : clinicMinuteOfDay(value.end)) > clinicMinuteOfDay(value.start), { path: ['end'], message: 'Bitiş başlangıçtan sonra olmalı' });

export const clinicDoctorSchema = z
  .object({
    expectedUpdatedAt: versionField,
    name: required('Hekimin adı', 120),
    title: text('Unvan', 40),
    specialtyId: uuid('Geçersiz uzmanlık').nullish(),
    userId: uuid('Geçersiz kullanıcı').nullish(),
    defaultRoomId: uuid('Geçersiz oda').nullish(),
    color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Renk #RRGGBB biçiminde').nullish(),
    sortOrder: z.coerce.number().int().min(0).max(999).default(0),
    active: z.boolean().default(true),
    hours: z.array(hourSchema).max(42, 'En fazla 42 çalışma dilimi').default([]),
  })
  .superRefine((value, ctx) => {
    for (let weekday = 1; weekday <= 7; weekday += 1) {
      const slices = value.hours.filter((row) => row.weekday === weekday).map((row) => ({ start: clinicMinuteOfDay(row.start), end: row.end === '24:00' ? 1440 : clinicMinuteOfDay(row.end) })).sort((a, b) => a.start - b.start);
      for (let index = 1; index < slices.length; index += 1) {
        if (slices[index].start < slices[index - 1].end) ctx.addIssue({ code: 'custom', path: ['hours'], message: 'Aynı günde çakışan çalışma dilimleri var' });
      }
    }
  });

export const clinicExceptionSchema = z
  .object({
    day: isoDayField,
    kind: z.enum(CLINIC_EXCEPTION_KINDS, { error: 'İstisna türünü seçin' }),
    allDay: z.boolean().default(false),
    start: timeField('Başlangıç').nullish(),
    end: timeField('Bitiş').nullish(),
    note: text('Not', 200),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'EXTRA' && value.allDay) ctx.addIssue({ code: 'custom', path: ['allDay'], message: 'Ek çalışma için saat aralığı girin' });
    if (value.allDay) return;
    if (!value.start || !value.end) ctx.addIssue({ code: 'custom', path: ['start'], message: 'Başlangıç ve bitiş saatini girin' });
    else if (clinicMinuteOfDay(value.end) <= clinicMinuteOfDay(value.start)) ctx.addIssue({ code: 'custom', path: ['end'], message: 'Bitiş başlangıçtan sonra olmalı' });
  });

export const clinicServiceSchema = z.object({
  expectedUpdatedAt: versionField,
  name: required('Hizmet adı', 160),
  specialtyId: uuid('Geçersiz uzmanlık').nullish(),
  durationMinutes: z.coerce.number({ error: 'Süre sayı olmalı' }).int().min(5, 'Süre 5–600 dakika').max(600, 'Süre 5–600 dakika'),
  price: moneyInputField,
  taxCategory: z.enum(CLINIC_TAX_CATEGORIES, { error: 'Vergi kategorisini seçin' }).default('OTHER'),
  deviceId: uuid('Geçersiz cihaz').nullish(),
  active: z.boolean().default(true),
});

const patientGuestSchema = z
  .object({
    firstName: required('Ad', 100),
    lastName: required('Soyad', 100),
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
  .refine((value) => value.phone || value.email, { path: ['phone'], message: 'Hastaya ulaşmak için telefon ya da e-posta girin' });

const patientFields = {
  birthDate: isoDayField.nullish(),
  gender: z.enum(CLINIC_GENDERS, { error: 'Cinsiyet geçersiz' }).nullish(),
  isTourist: z.boolean().default(false),
  interpreterLanguage: text('Tercüman dili', 60),
  adminNote: text('İdari not', 500),
};

export const clinicPatientCreateSchema = z
  .object({ guestId: uuid('Misafir kartını seçin').nullish(), guest: patientGuestSchema.nullish(), forceNewGuest: z.boolean().default(false), ...patientFields })
  .superRefine((value, ctx) => {
    if (Boolean(value.guestId) === Boolean(value.guest)) ctx.addIssue({ code: 'custom', path: ['guestId'], message: 'Var olan bir misafir kartını seçin ya da yeni hasta bilgisi girin' });
  });
export const clinicPatientUpdateSchema = z.object({ expectedUpdatedAt: versionField, ...patientFields });
export const clinicPatientListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

/** Klinik bilgi (şifreli saklanır): alerji, ilaç, kronik hastalık, kan grubu, genel not. */
export const clinicClinicalSchema = z.object({
  expectedUpdatedAt: versionField,
  bloodType: z.enum(CLINIC_BLOOD_TYPES, { error: 'Kan grubu geçersiz' }).nullish(),
  allergies: text('Alerjiler', 2000),
  medications: text('Kullandığı ilaçlar', 2000),
  chronicConditions: text('Kronik hastalıklar', 2000),
  notes: text('Genel klinik not', 5000),
});

/** Muayene notu (şifreli saklanır). */
export const clinicNoteSchema = z
  .object({
    appointmentId: uuid('Geçersiz randevu').nullish(),
    doctorId: uuid('Geçersiz hekim').nullish(),
    complaint: text('Şikâyet', 2000),
    findings: text('Bulgular', 5000),
    diagnosis: text('Tanı', 2000),
    icdCode: text('ICD-10 kodu', 20),
    treatment: text('Tedavi / öneri', 5000),
  })
  .refine((value) => value.complaint || value.findings || value.diagnosis || value.treatment, { path: ['complaint'], message: 'Notun en az bir alanını doldurun' });

export const clinicConsentSchema = z.object({
  kinds: z.array(z.enum(CLINIC_CONSENT_KINDS)).min(1, 'En az bir onay seçin').max(2).refine((values) => new Set(values).size === values.length, { message: 'Aynı onay iki kez seçilemez' }),
  method: z.enum(CLINIC_CONSENT_METHODS, { error: 'Onayın alınış şeklini seçin' }),
  note: text('Not', 300),
});
export const clinicConsentWithdrawSchema = z.object({ reason: z.string({ error: 'Gerekçe yazın' }).trim().min(3, 'Gerekçe yazın').max(300) });

export const clinicAppointmentCreateSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    patientId: uuid('Hastayı seçin'),
    doctorId: uuid('Hekimi seçin'),
    serviceId: uuid('Geçersiz hizmet').nullish(),
    sessionId: uuid('Geçersiz seans').nullish(),
    roomId: uuid('Geçersiz oda').nullish(),
    deviceId: uuid('Geçersiz cihaz').nullish(),
    start: wallField,
    durationMinutes: z.coerce.number().int().min(5, 'Süre 5–600 dakika').max(600, 'Süre 5–600 dakika').nullish(),
    note: text('Not', 500),
    /** Hekimin çalışma saati dışında (yetkiliyle konuşulmuş) randevu. */
    allowOutsideHours: z.boolean().default(false),
  })
  .refine((value) => value.serviceId || value.sessionId || value.durationMinutes, { path: ['durationMinutes'], message: 'Hizmet seçin ya da süreyi girin' });

export const clinicAppointmentUpdateSchema = z.object({
  expectedUpdatedAt: expectedUpdatedAt,
  doctorId: uuid('Hekimi seçin'),
  roomId: uuid('Geçersiz oda').nullish(),
  deviceId: uuid('Geçersiz cihaz').nullish(),
  start: wallField,
  durationMinutes: z.coerce.number().int().min(5, 'Süre 5–600 dakika').max(600, 'Süre 5–600 dakika'),
  note: text('Not', 500),
  allowOutsideHours: z.boolean().default(false),
});

export const clinicAppointmentStatusSchema = z
  .object({
    expectedUpdatedAt: expectedUpdatedAt,
    status: z.enum(['CONFIRMED', 'ARRIVED', 'IN_PROGRESS', 'DONE', 'NO_SHOW', 'CANCELLED'], { error: 'Geçersiz durum' }),
    reason: text('Gerekçe', 300),
    /** Gelmedi bedelini yazma (ayardaki bedel). */
    waiveFee: z.boolean().default(false),
  })
  .refine((value) => value.status !== 'CANCELLED' || value.reason, { path: ['reason'], message: 'İptal gerekçesini yazın' });

export const clinicCalendarQuerySchema = z.object({ day: isoDayField, doctorId: uuid('Geçersiz hekim').optional() });
export const clinicAvailabilityQuerySchema = z.object({
  doctorId: uuid('Hekimi seçin'),
  day: isoDayField,
  durationMinutes: z.coerce.number().int().min(5).max(600),
  roomId: uuid('Geçersiz oda').optional(),
  deviceId: uuid('Geçersiz cihaz').optional(),
});
export const clinicAppointmentListQuerySchema = z.object({
  patientId: uuid('Geçersiz hasta').optional(),
  from: isoDayField.optional(),
  to: isoDayField.optional(),
  status: z.enum(CLINIC_APPOINTMENT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

const planItemSchema = z.object({
  serviceId: uuid('Geçersiz hizmet').nullish(),
  description: required('Kalem açıklaması', 200),
  sessions: z.coerce.number({ error: 'Seans sayısı sayı olmalı' }).int().min(1, 'Seans 1–100').max(100, 'Seans 1–100'),
  unitPrice: moneyInputField,
  taxCategory: z.enum(CLINIC_TAX_CATEGORIES).default('OTHER'),
});

export const clinicPlanSchema = z.object({
  expectedUpdatedAt: versionField,
  patientId: uuid('Hastayı seçin'),
  doctorId: uuid('Geçersiz hekim').nullish(),
  title: required('Plan adı', 160),
  items: z.array(planItemSchema).min(1, 'En az bir kalem ekleyin').max(50, 'En fazla 50 kalem'),
  discountPct: percentField('İndirim').default('0'),
  depositPct: percentField('Depozito').nullish(),
  note: text('Not', 1000),
});
export const clinicPlanActionSchema = z.object({ expectedUpdatedAt: expectedUpdatedAt });
export const clinicPlanCancelSchema = z.object({ expectedUpdatedAt: expectedUpdatedAt, reason: z.string({ error: 'Gerekçe yazın' }).trim().min(3, 'Gerekçe yazın').max(300) });
export const clinicPlanListQuerySchema = z.object({
  status: z.enum([...CLINIC_PLAN_STATUSES, 'OPEN', 'ALL']).default('OPEN'),
  patientId: uuid('Geçersiz hasta').optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export const clinicSessionDoneSchema = z.object({ note: text('Not', 300) });

const transferSchema = z.object({
  direction: z.enum(CLINIC_TRANSFER_DIRECTIONS, { error: 'Transfer yönünü seçin' }),
  at: wallField,
  fromPlace: required('Nereden', 120),
  toPlace: required('Nereye', 120),
  flightNo: text('Uçuş no', 20),
  price: moneyInputField.default('0'),
  note: text('Not', 300),
});
export const clinicTransferSchema = transferSchema;
export const clinicTransferStatusSchema = z.object({ status: z.enum(['DONE', 'CANCELLED'], { error: 'Geçersiz durum' }) });

/** Sağlık turizmi paketi: konaklama (çekirdeğin rezervasyonu) + transferler + tercüman. */
export const clinicTourismSchema = z
  .object({
    requestId: uuid('Geçersiz istek kimliği'),
    stay: z
      .object({
        roomTypeId: uuid('Oda tipini seçin'),
        roomId: uuid('Geçersiz oda').nullish(),
        checkIn: isoDayField,
        checkOut: isoDayField,
        adults: z.coerce.number().int().min(1).max(10).default(1),
        manualTotal: moneyInputField.nullish(),
        priceNote: text('Fiyat notu', 200),
      })
      .refine((value) => value.checkOut > value.checkIn, { path: ['checkOut'], message: 'Çıkış girişten sonra olmalı' })
      .refine((value) => value.manualTotal === null || value.manualTotal === undefined || value.priceNote, { path: ['priceNote'], message: 'Elle fiyat için not yazın (ör. "anlaşmalı otel paketi")' })
      .nullish(),
    transfers: z.array(transferSchema).max(10, 'En fazla 10 transfer').default([]),
    interpreterLanguage: text('Tercüman dili', 60),
    interpreterNote: text('Tercüman notu', 500),
  })
  .refine((value) => value.stay || value.transfers.length || value.interpreterLanguage || value.interpreterNote, { path: ['stay'], message: 'Konaklama, transfer ya da tercüman bilgisi girin' });
