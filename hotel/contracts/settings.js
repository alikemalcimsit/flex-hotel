import { z } from './locale.js';
import { BOARD_TYPES, TAX_APPLIES_TO } from './constants.js';
import { decimalField, dateField, EMAIL_PATTERN, expectedUpdatedAt, isHttpUrl, queryBoolean, TIME_PATTERN } from './fields.js';
import { OVERBOOKING_POLICIES } from './reservations.js';
import { IDENTITY_POLICIES, STAY_FEE_MODES, stayFeePolicyError } from './front-desk.js';
import { HOTEL_VERTICALS } from './verticals.js';

/**
 * Ayarlar modülünün girdi sözleşmeleri.
 *
 * Sunucu bunları istek doğrulamasında, tarayıcı ise formu göndermeden önce
 * kullanır. Tek kaynak olmaları şart: kuralları iki yerde elle tutmak,
 * er ya da geç "tarayıcı kabul etti, sunucu reddetti" durumunu doğurur.
 */

/* ─────────────── Otel bilgileri ─────────────── */

const hotelInfoBase = z.object({
  name: z
    .string({ error: 'Otel adı zorunlu' })
    .trim()
    .min(1, 'Otel adı zorunlu')
    .max(200, 'Otel adı en fazla 200 karakter'),
  address: z.string().trim().max(500, 'Adres en fazla 500 karakter').optional().nullable(),
  phone: z.string().trim().max(40, 'Telefon en fazla 40 karakter').optional().nullable(),
  email: z
    .string()
    .trim()
    .max(200)
    .refine((value) => value === '' || EMAIL_PATTERN.test(value), { message: 'Geçerli bir e-posta girin' })
    .optional()
    .nullable(),
  logoUrl: z
    .string()
    .trim()
    .max(1000, 'Logo adresi en fazla 1000 karakter')
    .refine((value) => value === '' || isHttpUrl(value), { message: 'Logo adresi http:// veya https:// ile başlamalı' })
    .optional()
    .nullable(),
  currency: z
    .string({ error: 'Para birimi zorunlu' })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Para birimi 3 harfli ISO kodu olmalı (TRY, EUR, USD)'),
  timezone: z.string({ error: 'Saat dilimi zorunlu' }).trim().min(1, 'Saat dilimi zorunlu').max(100),
  checkInTime: z
    .string({ error: 'Giriş saati zorunlu' })
    .trim()
    .regex(TIME_PATTERN, 'Giriş saati SS:DD biçiminde olmalı'),
  checkOutTime: z
    .string({ error: 'Çıkış saati zorunlu' })
    .trim()
    .regex(TIME_PATTERN, 'Çıkış saati SS:DD biçiminde olmalı'),
  /** Tesisin türü (dikey paket, modül 65). Verilmezse değişmez (eski istemciler). */
  vertical: z.enum(HOTEL_VERTICALS, { error: 'Tesis türü seçin' }).optional(),
});

/**
 * Çıkış saati girişten önce olmalı.
 *
 * Müsaitlik hesabı "18'de çıkan odaya 18'de yeni misafir girer" varsayımıyla
 * çalışıyor (yarı açık `[)` aralık). Çıkış 15:00, giriş 14:00 olursa yeni
 * misafir geldiğinde oda hâlâ doludur; sistem satılabilir dediği odayı
 * veremez. Biçim sabit (SS:DD) olduğu için metin karşılaştırması yeterli.
 *
 * @param {{ checkInTime: string, checkOutTime: string }} value
 * @param {import('zod').RefinementCtx} ctx
 */
function refineTurnoverTimes(value, ctx) {
  if (!TIME_PATTERN.test(value.checkInTime) || !TIME_PATTERN.test(value.checkOutTime)) return;
  if (value.checkOutTime >= value.checkInTime) {
    ctx.addIssue({
      code: 'custom',
      path: ['checkOutTime'],
      message: 'Çıkış saati giriş saatinden önce olmalı; yoksa aynı gün odayı yeni misafire veremezsiniz',
    });
  }
}

export const hotelInfoSchema = hotelInfoBase.superRefine(refineTurnoverTimes);

export const updateHotelSchema = hotelInfoBase.extend({ expectedUpdatedAt }).superRefine(refineTurnoverTimes);

/* ─────────────── Genel parametreler ─────────────── */

const generalSettingsBase = z.object({
  defaultBoardType: z.enum(BOARD_TYPES, { error: 'Geçersiz pansiyon tipi' }),
  cancellationPolicyDays: z.coerce
    .number({ error: 'Gün sayısı sayı olmalı' })
    .int('Gün sayısı tam sayı olmalı')
    .min(0, 'Gün sayısı negatif olamaz')
    .max(365, 'Gün sayısı 365\'ten büyük olamaz'),
  cancellationPolicyPenaltyPct: decimalField({ scale: 2, min: 0, max: 100, label: 'Ceza oranı' }),
  // İsteğe bağlı: gönderilmezse değişmez. Yer yokken rezervasyon reddedilir ya da onaya gider.
  overbookingPolicy: z.enum(OVERBOOKING_POLICIES, { error: 'Geçersiz overbooking politikası' }).optional(),
  // İsteğe bağlı (modül 6): erken giriş / geç çıkış ücreti ve girişte kimliği istenenler.
  earlyCheckInFeeMode: z.enum(STAY_FEE_MODES, { error: 'Geçersiz ücret türü' }).optional(),
  earlyCheckInFeeValue: decimalField({ scale: 2, min: 0, max: 1_000_000, label: 'Erken giriş ücreti' }).optional(),
  lateCheckOutFeeMode: z.enum(STAY_FEE_MODES, { error: 'Geçersiz ücret türü' }).optional(),
  lateCheckOutFeeValue: decimalField({ scale: 2, min: 0, max: 1_000_000, label: 'Geç çıkış ücreti' }).optional(),
  checkInIdentityPolicy: z.enum(IDENTITY_POLICIES, { error: 'Geçersiz kimlik politikası' }).optional(),
  // İsteğe bağlı (modül 17): bu tutar ve üstü ödeme ikinci bir yetkilinin onayına gider. 0: onay yok.
  largePaymentThreshold: decimalField({ scale: 2, min: 0, max: 100_000_000, label: 'Büyük ödeme eşiği' }).optional(),
  // İsteğe bağlı: gönderilmezse değişmez. Başta "+" yazılabilir.
  phoneCountryCode: z
    .string({ error: 'Ülke kodu metin olmalı' })
    .trim()
    .transform((value) => value.replace(/^\+/, ''))
    .pipe(z.string().regex(/^[1-9]\d{0,2}$/, 'Ülke kodu 1-3 rakam olmalı (Türkiye için 90)'))
    .optional(),
});

/**
 * Yarım iptal politikası sessizce hiçbir şey yapmaz: süre girilip ceza
 * girilmezse hiçbir rezervasyon ceza almaz, tersi de anlamsızdır.
 * @param {{ cancellationPolicyDays: number, cancellationPolicyPenaltyPct: string }} value
 * @param {import('zod').RefinementCtx} ctx
 */
function refineCancellationPolicy(value, ctx) {
  const penalty = Number(value.cancellationPolicyPenaltyPct);
  if (value.cancellationPolicyDays > 0 && penalty === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['cancellationPolicyPenaltyPct'],
      message: 'İptal süresi girildiyse ceza oranı da 0\'dan büyük olmalı',
    });
  }
  if (value.cancellationPolicyDays === 0 && penalty > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['cancellationPolicyDays'],
      message: 'Ceza oranı girildiyse kaç gün öncesine kadar ücretsiz olduğunu da belirtin',
    });
  }
}

/**
 * Erken giriş / geç çıkış: "ücret yok" dışında değer pozitif, yüzde 100'ü geçmez.
 * @param {{ earlyCheckInFeeMode?: string, earlyCheckInFeeValue?: string, lateCheckOutFeeMode?: string, lateCheckOutFeeValue?: string }} value
 * @param {import('zod').RefinementCtx} ctx
 */
function refineStayFees(value, ctx) {
  const early = stayFeePolicyError({ mode: value.earlyCheckInFeeMode, value: value.earlyCheckInFeeValue });
  if (early) ctx.addIssue({ code: 'custom', path: ['earlyCheckInFeeValue'], message: early });
  const late = stayFeePolicyError({ mode: value.lateCheckOutFeeMode, value: value.lateCheckOutFeeValue });
  if (late) ctx.addIssue({ code: 'custom', path: ['lateCheckOutFeeValue'], message: late });
}

/** @param {any} value @param {import('zod').RefinementCtx} ctx */
function refineGeneralSettings(value, ctx) {
  refineCancellationPolicy(value, ctx);
  refineStayFees(value, ctx);
}

export const generalSettingsSchema = generalSettingsBase.superRefine(refineGeneralSettings);

export const updateGeneralSettingsSchema = generalSettingsBase
  .extend({ expectedUpdatedAt })
  .superRefine(refineGeneralSettings);

/* ─────────────── Oda tipleri ─────────────── */

export const roomTypeInputSchema = z.object({
  code: z
    .string({ error: 'Kod zorunlu' })
    .trim()
    .toUpperCase()
    .min(1, 'Kod zorunlu')
    .max(20, 'Kod en fazla 20 karakter')
    .regex(/^[A-Z0-9_-]+$/, 'Kod yalnızca harf, rakam, - ve _ içerebilir'),
  name: z.string({ error: 'Ad zorunlu' }).trim().min(1, 'Ad zorunlu').max(200, 'Ad en fazla 200 karakter'),
  capacityAdults: z.coerce
    .number({ error: 'Yetişkin kapasitesi sayı olmalı' })
    .int('Yetişkin kapasitesi tam sayı olmalı')
    .min(1, 'En az 1 yetişkin kapasitesi olmalı')
    .max(20, 'Yetişkin kapasitesi 20\'den fazla olamaz'),
  capacityChildren: z.coerce
    .number({ error: 'Çocuk kapasitesi sayı olmalı' })
    .int('Çocuk kapasitesi tam sayı olmalı')
    .min(0, 'Çocuk kapasitesi negatif olamaz')
    .max(20, 'Çocuk kapasitesi 20\'den fazla olamaz'),
  basePrice: decimalField({ scale: 2, min: 0, max: 10_000_000, label: 'Taban fiyat' }),
  description: z.string().trim().max(2000, 'Açıklama en fazla 2000 karakter').optional().nullable(),
});

export const updateRoomTypeSchema = roomTypeInputSchema.extend({ expectedUpdatedAt });

/* ─────────────── Vergiler ─────────────── */

export const taxInputSchema = z.object({
  name: z
    .string({ error: 'Vergi adı zorunlu' })
    .trim()
    .min(1, 'Vergi adı zorunlu')
    .max(100, 'Vergi adı en fazla 100 karakter'),
  rate: decimalField({ scale: 3, min: 0, max: 100, label: 'Vergi oranı' }),
  // `z.coerce.boolean()` "false" metnini true yapardı; bkz. `queryBoolean`.
  isIncluded: queryBoolean,
  appliesTo: z
    .array(z.enum(TAX_APPLIES_TO, { error: 'Geçersiz kalem tipi' }))
    .min(1, 'En az bir kalem tipi seçin')
    .refine((values) => new Set(values).size === values.length, { message: 'Aynı kalem tipi iki kez seçilemez' }),
});

export const updateTaxSchema = taxInputSchema.extend({ expectedUpdatedAt });

/* ─────────────── Sezonlar ─────────────── */

const seasonBase = z.object({
  name: z
    .string({ error: 'Sezon adı zorunlu' })
    .trim()
    .min(1, 'Sezon adı zorunlu')
    .max(100, 'Sezon adı en fazla 100 karakter'),
  startDate: dateField,
  endDate: dateField,
  // 0 çarpan fiyatı sıfırlar; üst sınır insan hatasına karşı emniyet supabı.
  multiplier: decimalField({ scale: 3, min: 0.001, max: 100, label: 'Çarpan' }),
});

const rangeRefinement = /** @type {const} */ ([
  (value) => value.endDate >= value.startDate,
  { path: ['endDate'], message: 'Sezon bitiş tarihi başlangıç tarihinden önce olamaz' },
]);

export const seasonInputSchema = seasonBase.refine(...rangeRefinement);

export const updateSeasonSchema = seasonBase.extend({ expectedUpdatedAt }).refine(...rangeRefinement);
