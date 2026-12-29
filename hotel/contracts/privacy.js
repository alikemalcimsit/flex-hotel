import { expectedUpdatedAt, isoDayField, paginationQuerySchema } from './fields.js';
import { z } from './locale.js';

/**
 * Kişisel veri (KVKK, modül 71 3. parça): saklama süreleri, süresi dolanı silme ve kişinin başvurusu.
 *
 * Dayanaklar:
 * - Silme Yönetmeliği (28.10.2017): düzenli silme en geç 6 ayda bir (md. 11); silme kayıtları en az 3 yıl saklanır (md. 7).
 * - Başvuru Tebliği (10.03.2018): başvuru en geç 30 günde cevaplanır (md. 6); telefonla başvuru geçerli değildir (md. 5).
 * - Kimlik Bildirme Yönetmeliği md. 24: konaklama kaydı, izleyen takvim yılından başlayarak 5 yıl; konaklama belgesi 1 yıl.
 * - Kurul kararı 2025/2120 (R.G. 09.12.2025): T.C. kimlik belgesinin kopyası alınmaz, alınmış olan imha edilir.
 */

/* ─────────────── Saklama süreleri ─────────────── */

/**
 * Süresi dolunca silinen veri grupları. Süreler ay cinsindendir; `min` yasal ya da işletme alt sınırıdır, otel altına inemez.
 *
 * - `calendarYear`: süre, kaydın yapıldığı yılı izleyen takvim yılından işler (mevzuatın hesap biçimi).
 * - `action`: `DELETE` içeriği yok eder; `ANONYMIZE` kişiyi siler, sayılar (konaklama, ciro) raporlarda kalır.
 */
export const RETENTION_RULES = Object.freeze({
  /** Konaklamış misafirin kartı. Kontak kişi (şirketi adına görüşülen) iş ilişkisi sürdükçe silinmez. */
  GUEST_CARD: Object.freeze({ months: 60, min: 60, max: 120, calendarYear: true, action: 'ANONYMIZE' }),
  /** Hiç konaklamamış kişi: teklif isteyen, iptal eden, bekleme listesindeki. */
  PROSPECT: Object.freeze({ months: 24, min: 1, max: 60, calendarYear: false, action: 'ANONYMIZE' }),
  /** Konuşmalar, misafir istekleri, gönderilen bildirimler. */
  MESSAGES: Object.freeze({ months: 24, min: 1, max: 120, calendarYear: false, action: 'DELETE' }),
  /** Online check-in formu ve imzası. */
  CHECKIN_FORM: Object.freeze({ months: 12, min: 12, max: 120, calendarYear: true, action: 'DELETE' }),
  /** Paket servis, online sipariş, oda servisi, spa ve kapatılmış müşteri hesabındaki ad, telefon, adres. */
  ORDERS: Object.freeze({ months: 24, min: 1, max: 120, calendarYear: false, action: 'ANONYMIZE' }),
  /** Anket ve yorumlardaki serbest metin ile yazan adı. */
  FEEDBACK: Object.freeze({ months: 24, min: 1, max: 120, calendarYear: false, action: 'ANONYMIZE' }),
  /** Kapanmış kayıp eşya: teslim alan, kargo adresi, fotoğraf. */
  LOST_ITEM: Object.freeze({ months: 24, min: 6, max: 120, calendarYear: false, action: 'ANONYMIZE' }),
  /** Kanaldan gelen rezervasyonun ham içeriği. */
  CHANNEL: Object.freeze({ months: 24, min: 6, max: 120, calendarYear: false, action: 'DELETE' }),
  /** İşten ayrılan personelin dosyası. */
  STAFF: Object.freeze({ months: 120, min: 120, max: 240, calendarYear: true, action: 'ANONYMIZE' }),
  /** Cevaplanmış KVKK başvuruları. */
  REQUESTS: Object.freeze({ months: 36, min: 36, max: 120, calendarYear: false, action: 'ANONYMIZE' }),
});

export const RETENTION_KEYS = Object.freeze(Object.keys(RETENTION_RULES));

/** @param {string} day `YYYY-MM-DD` @param {number} months */
function shiftMonths(day, months) {
  const [year, month, date] = day.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date, lastDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Bu günden ÖNCEKİ kayıtların süresi dolmuştur.
 * @param {keyof typeof RETENTION_RULES} key @param {number} months @param {string} today otelin günü (`YYYY-MM-DD`)
 */
export function retentionCutoff(key, months, today) {
  const cut = shiftMonths(today, -months);
  return RETENTION_RULES[key].calendarYear ? `${cut.slice(0, 4)}-01-01` : cut;
}

/** Kaydın saklanacağı son gün (dahil). @param {keyof typeof RETENTION_RULES} key @param {number} months @param {string} day */
export function retentionLastDay(key, months, day) {
  return shiftMonths(RETENTION_RULES[key].calendarYear ? `${day.slice(0, 4)}-12-31` : day, months);
}

/** Otelin kaydettiği süreler + kaydetmedikleri için varsayılan; sınır dışı değer sınıra çekilir. @param {any} stored */
export function resolveRetention(stored) {
  return /** @type {Record<keyof typeof RETENTION_RULES, number>} */ (
    Object.fromEntries(
      Object.entries(RETENTION_RULES).map(([key, rule]) => {
        const value = Number.isInteger(stored?.[key]) ? stored[key] : rule.months;
        return [key, Math.min(rule.max, Math.max(rule.min, value))];
      }),
    )
  );
}

/* ─────────────── Başvurular ─────────────── */

/** Ne istiyor: bilgi, silme, düzeltme ya da itiraz. */
export const PRIVACY_REQUEST_KINDS = Object.freeze(['ACCESS', 'ERASE', 'CORRECT', 'OBJECT']);
export const PRIVACY_REQUEST_KIND_LABELS = Object.freeze({
  ACCESS: 'Verilerini öğrenmek istiyor',
  ERASE: 'Verilerinin silinmesini istiyor',
  CORRECT: 'Verilerinin düzeltilmesini istiyor',
  OBJECT: 'Verisinin kullanılmasına itiraz ediyor',
});

/** Tebliğ'in kabul ettiği yollar; telefon bilerek yok. `PORTAL` yalnız misafir portalından gelir. */
export const PRIVACY_REQUEST_CHANNELS = Object.freeze(['PORTAL', 'EMAIL', 'LETTER', 'KEP', 'IN_PERSON']);
export const PRIVACY_REQUEST_MANUAL_CHANNELS = Object.freeze(['EMAIL', 'LETTER', 'KEP', 'IN_PERSON']);

export const PRIVACY_REQUEST_STATUSES = Object.freeze(['OPEN', 'ANSWERED', 'REJECTED', 'WITHDRAWN']);

/** Cevap süresi (Tebliğ md. 6): başvurunun ulaştığı günden. */
export const PRIVACY_REQUEST_DUE_DAYS = 30;
/** Bu kadar gün kala zile uyarı düşer. */
export const PRIVACY_REQUEST_WARN_DAYS = 7;

/** Misafirin bir rezervasyonda aynı türden aynı anda tek açık başvurusu olur. */
export const PRIVACY_MESSAGE_MAX = 2000;
export const PRIVACY_ANSWER_MAX = 6000;

/** @param {string} receivedOn `YYYY-MM-DD` */
export function privacyDueOn(receivedOn) {
  const date = new Date(`${receivedOn}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + PRIVACY_REQUEST_DUE_DAYS);
  return date.toISOString().slice(0, 10);
}

/** Son güne kalan gün (geçtiyse eksi). @param {string} dueOn @param {string} today */
export const privacyDaysLeft = (dueOn, today) => Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/**
 * Silme engelleri: bunlar varken misafirin verisine dokunulmaz (önce iş bitirilir).
 */
export const ERASE_BLOCKERS = Object.freeze(['STAY', 'BALANCE', 'KBS', 'INVOICE', 'LOST_ITEM', 'HOUSE_ACCOUNT', 'OWNERSHIP']);

/** Silmenin kapsamı: `LIMITED` yasal saklama sürerken (kimlik ve konaklama kaydı kalır), `FULL` süre bitince ya da hiç konaklama yoksa. */
export const ERASE_LEVELS = Object.freeze(['LIMITED', 'FULL']);

/** Silinen kişinin adı yerine yazılan. */
export const ERASED_FIRST_NAME = 'Silinmiş';
export const ERASED_LAST_NAME = 'Misafir';
export const ERASED_NAME = `${ERASED_FIRST_NAME} ${ERASED_LAST_NAME}`;

/* ─────────────── Şemalar ─────────────── */

const uuid = (message) => z.string({ error: message }).uuid({ message });
const text = (label, max) => z.string({ error: `${label} yazın` }).trim().min(1, `${label} yazın`).max(max, `${label} en fazla ${max} karakter olabilir`);
const optionalText = (label, max) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter olabilir`)
    .nullish()
    .transform((value) => value || null);

const monthsField = (key) => {
  const { min, max } = RETENTION_RULES[key];
  return z
    .number({ error: 'Süreyi yazın' })
    .int('Süre tam ay olmalı')
    .min(min, `En az ${min} ay saklanmalı`)
    .max(max, `En fazla ${max} ay saklanabilir`);
};

export const privacyPolicySchema = z.object({
  autoErase: z.boolean({ error: 'Otomatik silme açık mı kapalı mı seçin' }),
  retention: z.object(/** @type {Record<keyof typeof RETENTION_RULES, ReturnType<typeof monthsField>>} */ (Object.fromEntries(RETENTION_KEYS.map((key) => [key, monthsField(key)])))),
  expectedUpdatedAt: expectedUpdatedAt.nullable(),
});

export const privacyRequestCreateSchema = z.object({
  kind: z.enum(PRIVACY_REQUEST_KINDS, { error: 'Ne istediğini seçin' }),
  channel: z.enum(PRIVACY_REQUEST_MANUAL_CHANNELS, { error: 'Başvurunun nasıl geldiğini seçin' }),
  name: text('Başvuranın adını', 200),
  contact: text('Cevabın gideceği adresi', 300),
  message: text('Başvuruyu', PRIVACY_MESSAGE_MAX),
  receivedOn: isoDayField,
  guestId: uuid('Geçersiz misafir').nullish().transform((value) => value ?? null),
}).refine(({ channel, contact }) => channel !== 'EMAIL' || z.string().email().safeParse(contact).success, { message: 'Başvurunun geldiği e-posta adresini yazın', path: ['contact'] });

/** Misafir portalından: kim olduğu bağlantıdan bellidir. Düzeltme ve itiraz neyi anlatmadan yürütülemez. */
export const guestPrivacyRequestSchema = z
  .object({
    kind: z.enum(PRIVACY_REQUEST_KINDS, { error: 'Ne istediğinizi seçin' }),
    message: optionalText('Mesaj', PRIVACY_MESSAGE_MAX),
    contact: z.string({ error: 'Cevabın gideceği e-posta adresini yazın' }).trim().toLowerCase().max(200, 'E-posta en fazla 200 karakter olabilir').email('Geçerli bir e-posta adresi yazın'),
  })
  .refine(({ kind, message }) => message || !['CORRECT', 'OBJECT'].includes(kind), { message: 'Ne istediğinizi kısaca yazın', path: ['message'] });

export const privacyRequestLinkSchema = z.object({ guestId: uuid('Misafir kartını seçin').nullable() });

export const privacyRequestVerifySchema = z.object({ note: text('Kimliği nasıl doğruladığınızı', 300) });

export const privacyRequestAnswerSchema = z.object({
  outcome: z.enum(['ANSWERED', 'REJECTED'], { error: 'Sonucu seçin' }),
  answer: text('Verdiğiniz cevabı', PRIVACY_ANSWER_MAX),
});

export const privacyRequestWithdrawSchema = z.object({ note: optionalText('Not', 300) });

/** Silme geri alınamaz: ekranda gösterilen kapsam gövdede geri gelir, arada değiştiyse işlem durur. */
export const privacyEraseSchema = z.object({
  level: z.enum(ERASE_LEVELS, { error: 'Silmenin kapsamı belirsiz' }),
  confirm: z.literal(true, { error: 'Silmenin geri alınamayacağını onaylayın' }),
});

export const privacyRequestParamSchema = z.object({ requestId: uuid('Geçersiz başvuru') });

export const privacyRequestListQuerySchema = paginationQuerySchema.extend({
  view: z.enum(['OPEN', 'CLOSED'], { error: 'Geçersiz görünüm' }).default('OPEN'),
  search: z.string().trim().max(200, 'Arama metni en fazla 200 karakter').optional(),
});

export const erasureRecordListQuerySchema = paginationQuerySchema;

/** Başvuru formunda misafir kartı arama. */
export const privacyGuestSearchSchema = z.object({ q: z.string().trim().min(2, 'En az 2 harf yazın').max(200, 'Arama metni en fazla 200 karakter') });
