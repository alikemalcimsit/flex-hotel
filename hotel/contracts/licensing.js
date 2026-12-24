import { z } from './locale.js';
import { EMAIL_PATTERN } from './fields.js';
import { MODULE_KEYS } from './modules.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordField } from './users.js';

/**
 * Paket, lisans ve kullanım ölçümü sözleşmeleri (modül 72). Bu dosya tarayıcıda da çalışır.
 *
 * - **Paket** (`Package`): adlandırılmış modül kümesi + fiyat kuralı. Satış ekibi (platform) tasarlar.
 * - **Abonelik** (`HotelSubscription`): otele paket + ek / çıkarılan modül + dönem + durum.
 * - **Kural: aboneliği olmayan otel her şeyi görür** (eski / yeni kurulmuş otel). Lisans yalnız abonelik satırı olan otelde
 *   kısıtlar; canlıdaki oteller migration ile `FULL` pakete bağlandı, davranış değişmedi.
 * - Fiyatlandırma bilinçli olarak kapsam dışı: paket / lisans yüzeyinde fiyat, para birimi ya da teklif yoktur.
 */

export const LICENSE_STATUSES = Object.freeze(['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED']);

export const LICENSE_STATUS_LABELS = Object.freeze({
  TRIAL: 'Deneme',
  ACTIVE: 'Etkin',
  SUSPENDED: 'Askıda',
  CANCELLED: 'İptal',
});

/** Hesaplanan durum: kayıtlı durum + tarihlerden. */
export const EFFECTIVE_LICENSE_STATES = Object.freeze(['LEGACY', 'TRIAL', 'ACTIVE', 'NOT_STARTED', 'EXPIRED', 'SUSPENDED', 'CANCELLED']);

export const EFFECTIVE_LICENSE_STATE_LABELS = Object.freeze({
  LEGACY: 'Sınırsız (abonelik tanımlı değil)',
  TRIAL: 'Deneme süresi',
  ACTIVE: 'Etkin',
  NOT_STARTED: 'Henüz başlamadı',
  EXPIRED: 'Süresi doldu',
  SUSPENDED: 'Askıda',
  CANCELLED: 'İptal edildi',
});

/** Bitişe bu kadar gün kala (ve sonra) personele zil uyarısı gider. */
export const LICENSE_ALERT_DAYS = Object.freeze([7, 3, 1]);

/** Etkin modül listesi bu kadar saniye önbellekte durur; `license.changed` olayı anında temizler. */
export const LICENSE_CACHE_TTL_SECONDS = 45;

/** "Etkin kullanıcı": bu kadar gün içinde giriş yapmış ve pasife alınmamış. */
export const ACTIVE_USER_WINDOW_DAYS = 30;

/** Kapı reddi hata kodu (403). */
export const MODULE_NOT_LICENSED_CODE = 'MODULE_NOT_LICENSED';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Aboneliğin şu an ne verdiği.
 *
 * - satır yok → `LEGACY` (tam erişim)
 * - SUSPENDED / CANCELLED → yalnız çekirdek
 * - başlangıç tarihi gelecekte → `NOT_STARTED` (yalnız çekirdek)
 * - TRIAL: `trialEndsAt`'a kadar tam (boşsa süresiz); sonra `EXPIRED` (yalnız çekirdek)
 * - ACTIVE: `validTo`'ya kadar tam (boşsa süresiz); sonra `EXPIRED`
 *
 * @param {{ status: string, trialEndsAt?: Date | string | null, validFrom?: Date | string | null, validTo?: Date | string | null } | null | undefined} subscription
 * @param {Date} [now]
 * @returns {{ state: string, full: boolean, endsAt: string | null, daysLeft: number | null }}
 */
export function licenseState(subscription, now = new Date()) {
  if (!subscription) return { state: 'LEGACY', full: true, endsAt: null, daysLeft: null };
  const date = (value) => (value ? new Date(value) : null);
  const trialEndsAt = date(subscription.trialEndsAt);
  const validTo = date(subscription.validTo);
  const validFrom = date(subscription.validFrom);
  const endsAt = subscription.status === 'TRIAL' ? trialEndsAt : validTo;
  const daysLeft = endsAt ? Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS) : null;
  const result = (state, full) => ({ state, full, endsAt: endsAt ? endsAt.toISOString() : null, daysLeft: full ? daysLeft : null });

  if (subscription.status === 'SUSPENDED') return result('SUSPENDED', false);
  if (subscription.status === 'CANCELLED') return result('CANCELLED', false);
  if (validFrom && validFrom.getTime() > now.getTime()) return result('NOT_STARTED', false);
  if (endsAt && endsAt.getTime() <= now.getTime()) return result('EXPIRED', false);
  return result(subscription.status === 'TRIAL' ? 'TRIAL' : 'ACTIVE', true);
}

/* ─────────────── Şemalar ─────────────── */

const moduleKeyList = z.array(z.string().refine((key) => MODULE_KEYS.includes(key), 'Bilinmeyen modül')).max(MODULE_KEYS.length, 'Çok fazla modül');
const uniqueKeys = (keys) => [...new Set(keys)];

export const MAX_PACKAGE_NAME_LENGTH = 80;
export const MAX_NOTES_LENGTH = 1000;
export const PACKAGE_KEY_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

export const licensePackageInputSchema = z.object({
  key: z.string().trim().toUpperCase().regex(PACKAGE_KEY_PATTERN, 'Anahtar 2–40 karakter: büyük harf, rakam, tire, alt çizgi'),
  name: z.string().trim().min(1, 'Paket adı gerekli').max(MAX_PACKAGE_NAME_LENGTH),
  description: z.string().trim().max(MAX_NOTES_LENGTH).nullable().optional(),
  modules: moduleKeyList.transform(uniqueKeys),
  isActive: z.boolean().default(true),
  isPublic: z.boolean().default(false),
});

/** Güncellemede anahtar değişmez. */
export const licensePackageUpdateSchema = licensePackageInputSchema.omit({ key: true });

export const licensePackageParamSchema = z.object({ packageId: z.string().uuid({ message: 'Geçersiz paket' }) });
export const hotelParamSchema = z.object({ hotelId: z.string().uuid({ message: 'Geçersiz otel' }) });

const optionalDate = z.union([z.string().datetime({ offset: true }), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG olmalı')]).nullable().optional();

/**
 * Abonelik yazımı (tam değiştirme). Tarih yalnız gün verilirse (`2027-01-31`) o günün sonuna (UTC 23:59:59) kadar geçerli
 * sayılır; başlangıç gün başıdır.
 */
export const subscriptionInputSchema = z
  .object({
    packageId: z.string().uuid({ message: 'Geçersiz paket' }).nullable().default(null),
    extraModules: moduleKeyList.transform(uniqueKeys).default([]),
    removedModules: moduleKeyList.transform(uniqueKeys).default([]),
    status: z.enum(LICENSE_STATUSES, { error: 'Geçersiz durum' }),
    trialEndsAt: optionalDate,
    validFrom: optionalDate,
    validTo: optionalDate,
    notes: z.string().trim().max(MAX_NOTES_LENGTH).nullable().optional(),
  })
  .refine((value) => value.status !== 'TRIAL' || Boolean(value.trialEndsAt), { message: 'Deneme için bitiş tarihi gerekli', path: ['trialEndsAt'] });

export const platformHotelListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  /** Kayıtlı durum ya da `LEGACY` (aboneliği olmayan, sınırsız otel). */
  status: z.enum([...LICENSE_STATUSES, 'LEGACY']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const usageQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).default(6),
});

export const platformLoginSchema = z.object({
  email: z.string().trim().toLowerCase().regex(EMAIL_PATTERN, 'Geçersiz e-posta').max(200),
  password: z.string().min(1, 'Şifre gerekli').max(MAX_PASSWORD_LENGTH),
});

export const PLATFORM_PASSWORD_MIN_LENGTH = Math.max(MIN_PASSWORD_LENGTH, 12);

const platformCurrentPassword = z.string({ error: 'Şifrenizi yazın' }).min(1, 'Şifrenizi yazın').max(MAX_PASSWORD_LENGTH, `Şifre en fazla ${MAX_PASSWORD_LENGTH} karakter`);

/** Platform hesabının kendi şifresini değiştirmesi (modül 71). */
export const platformPasswordSchema = z
  .object({
    currentPassword: platformCurrentPassword,
    newPassword: passwordField.refine((value) => value.length >= PLATFORM_PASSWORD_MIN_LENGTH, { message: `Şifre en az ${PLATFORM_PASSWORD_MIN_LENGTH} karakter olmalı` }),
  })
  .superRefine((value, ctx) => {
    if (value.currentPassword === value.newPassword) ctx.addIssue({ code: 'custom', path: ['newPassword'], message: 'Yeni şifre eskisiyle aynı olamaz' });
  });

/** İki adımlı giriş kurulumu: ilk kurulumda şifre sorulmaz (kişi az önce girdi), telefon değiştirirken sorulur. */
export const platformTwoFactorSetupSchema = z.object({ password: platformCurrentPassword.optional() });
export const platformReauthSchema = z.object({ password: platformCurrentPassword });
