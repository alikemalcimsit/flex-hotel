import { EMAIL_PATTERN, expectedUpdatedAt } from './fields.js';
import { z } from './locale.js';

/**
 * e-Defter sözleşmeleri (modül 49'un kalanı): aylık yevmiye (Y) ve büyük defter (K) XBRL-GL dosyaları genel muhasebenin
 * (48) yevmiye fişlerinden üretilir; berat taslakları (YB / KB) ve defter raporu (DR) birlikte çıkar.
 *
 * Kararlar (GİB e-Defter paketi: Teknik Kılavuz v1.7 Eylül 2025, Yevmiye v1.5, Büyük Defter v1.5, Berat Kılavuzu Eylül 2025,
 * Defter Raporu Beratı Kılavuzu, Schematron dosyaları):
 * - **Kaynak yalnız yevmiye fişleri.** Ay **dönem kilidiyle kapanmış** olmalı (`glLockedThrough` ayın son gününü kapsar);
 *   kilit sonrası fiş ayın içine düşemez, üretilen defter sonradan değişmez.
 * - **Ay atlanmaz** (Teknik Kılavuz 2.2): önceki ayın beratı alınmadan sonraki ayın defteri oluşturulamaz.
 *   GİB'e gönderilmiş / beratı alınmış ay yeniden oluşturulamaz.
 * - **Numaralar hesap dönemi boyunca müteselsil:** yevmiye madde no (`entryNumberCounter`) ve satır no (`lineNumber`) yılın
 *   ilk maddesinden; belge kontrol no (`uniqueID`: YEV / KEB / EDR + YYYYAA + 6 hane) yıl içinde her parçada bir artar.
 *   e-Defter'e yıl ortasında geçen otel önceki sistemin son numaralarını ayarda "devreden" olarak girer.
 * - **Parça:** 200 MB'ı aşan defter bölünür (fiş bölünmez); tek parça "000000", bölünmüşte "000001"den.
 * - **Sağlayıcılar:** Test (tam çalışır; mali mühür ve GİB onayını taklit eder, geçerli imza değildir), Elle yükleme /
 *   mali müşavir (dosyalar indirilir, GİB onaylı berat geri yüklenir) ve entegratörler. Entegratörlerin servis dokümanı
 *   olmadan uç uydurulmaz: `DOCS_PENDING` — ekranda "doküman bekliyor", canlıda seçilemez, gönderim yapmaz.
 */

/* ─────────────── Sağlayıcılar ─────────────── */

export const EDEFTER_PROVIDERS = Object.freeze(['TEST', 'MANUAL', 'TURKCELL', 'UYUMSOFT', 'IZIBIZ', 'LOGO', 'SOVOS', 'EDM']);
export const EDEFTER_PROVIDER_LABELS = Object.freeze({
  TEST: 'Test ortamı (simülasyon)',
  MANUAL: 'Elle yükleme / mali müşavir',
  TURKCELL: 'Turkcell e-Şirket',
  UYUMSOFT: 'Uyumsoft',
  IZIBIZ: 'İzibiz',
  LOGO: 'Logo e-Defter',
  SOVOS: 'Sovos (Foriba)',
  EDM: 'EDM Bilişim',
});
/** READY: uçtan uca çalışır. DOCS_PENDING: adaptör iskeleti var, entegratörün servis dokümanı bekleniyor. */
export const EDEFTER_PROVIDER_STATUS = Object.freeze({
  TEST: 'READY',
  MANUAL: 'READY',
  TURKCELL: 'DOCS_PENDING',
  UYUMSOFT: 'DOCS_PENDING',
  IZIBIZ: 'DOCS_PENDING',
  LOGO: 'DOCS_PENDING',
  SOVOS: 'DOCS_PENDING',
  EDM: 'DOCS_PENDING',
});
export const EDEFTER_PROVIDER_STATUS_LABELS = Object.freeze({ READY: 'Hazır', DOCS_PENDING: 'Doküman bekliyor' });
export const EDEFTER_PROVIDER_HINTS = Object.freeze({
  TEST: 'Dışarı hiçbir şey göndermez. Defteri test mührüyle "imzalar", GİB onayını taklit eder ve beratı hemen verir. Geçerli imza değildir; akışı denemek içindir.',
  MANUAL: 'Dosyaları (defter + berat taslakları + defter raporu) indirip mali mühür / e-imza aracınızla ya da mali müşavirinizle GİB e-Defter uygulamasına yüklersiniz; GİB onaylı beratı (GIB-…-YB / KB) buraya geri yüklersiniz.',
  INTEGRATOR: 'Entegratörün servis dokümanı ve test hesabı gelince bağlanır. O güne kadar kimlik bilgileri kaydedilebilir, gönderim yapılmaz.',
});
/** Kimlik bilgisi isteyen sağlayıcılar (entegratörler): kullanıcı adı + parola, isteğe bağlı API anahtarı. */
export const EDEFTER_CREDENTIAL_PROVIDERS = Object.freeze(['TURKCELL', 'UYUMSOFT', 'IZIBIZ', 'LOGO', 'SOVOS', 'EDM']);
/** Gönderim düğmesi olan sağlayıcılar (Elle yüklemede gönderim yok; berat geri yüklenir). */
export const edefterProviderSends = (provider) => provider !== 'MANUAL';

export const EDEFTER_ENVIRONMENTS = Object.freeze(['TEST', 'LIVE']);
export const EDEFTER_ENVIRONMENT_LABELS = Object.freeze({ TEST: 'Test', LIVE: 'Canlı' });

/* ─────────────── Dönem durumu ─────────────── */

export const EDEFTER_PERIOD_STATUSES = Object.freeze(['GENERATED', 'SENDING', 'SENT', 'BERAT_RECEIVED', 'FAILED']);
export const EDEFTER_PERIOD_STATUS_LABELS = Object.freeze({
  NOT_GENERATED: 'Oluşturulmadı',
  GENERATED: 'Oluşturuldu',
  SENDING: 'Gönderiliyor',
  SENT: 'Gönderildi (berat bekleniyor)',
  BERAT_RECEIVED: 'Berat alındı',
  FAILED: 'Gönderilemedi',
});
/** Yeniden oluşturulabilen durumlar (GİB'e ulaşmamış). */
export const EDEFTER_REGENERATABLE = Object.freeze(['GENERATED', 'FAILED']);

/** Belge türü kodları (dosya adında): Y yevmiye, K kebir, YB / KB beratları, DR defter raporu. */
export const EDEFTER_FILE_KINDS = Object.freeze(['Y', 'K', 'YB', 'KB', 'DR']);
export const EDEFTER_FILE_KIND_LABELS = Object.freeze({ Y: 'Yevmiye defteri', K: 'Büyük defter (kebir)', YB: 'Yevmiye beratı', KB: 'Kebir beratı', DR: 'Defter raporu' });

/** GİB: defter dosyası 200 MB'ı geçerse bölünür. İmza payı için 1 MB eksiği hedeflenir. */
export const EDEFTER_MAX_PART_BYTES = 199 * 1024 * 1024;
export const EDEFTER_MAX_ACCOUNTANTS = 3;
export const EDEFTER_BERAT_MAX_BYTES = 2_000_000;
export const EDEFTER_BERAT_BODY_LIMIT = EDEFTER_BERAT_MAX_BYTES * 2 + 16_384;
/** Vergi detayı (beratta): bu beş ana hesabın dönem içi borç / alacak değişimi. */
export const EDEFTER_TAX_DETAIL_ACCOUNTS = Object.freeze([
  ['391', 'Hesaplanan KDV'],
  ['191', 'İndirilecek KDV'],
  ['600', 'Yurt İçi Satışlar'],
  ['601', 'Yurt Dışı Satışlar'],
  ['602', 'Diğer Gelirler Hesabı'],
]);
export const EDEFTER_DEFAULT_SOURCE_APPLICATION = 'HotelOS e-Defter##1.0';

/* ─────────────── Saf yardımcılar ─────────────── */

export const EDEFTER_PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "2026-04" → { first: "2026-04-01", last: "2026-04-30", compact: "202604" }. @param {string} period */
export function edefterMonthBounds(period) {
  const [year, month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { first: `${period}-01`, last: `${period}-${String(lastDay).padStart(2, '0')}`, compact: `${year}${String(month).padStart(2, '0')}`, year, month };
}

/** Bir sonraki / önceki ay. @param {string} period @param {number} delta */
export function edefterShiftPeriod(period, delta) {
  const [year, month] = period.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Dosya adı: [VKN]-[YYYYAA]-[Y|K|YB|KB|DR]-[parça 6 hane].xml (GİB onaylı berat "GIB-" önekiyle). */
export function edefterFileName({ taxNumber, period, kind, part, gib = false, extension = 'xml' }) {
  return `${gib ? 'GIB-' : ''}${taxNumber}-${edefterMonthBounds(period).compact}-${kind}-${part}.${extension}`;
}

/** Parça numarası: tek parça "000000", bölünmüşte 1'den. @param {number} index 0'dan @param {number} count */
export const edefterPartNumber = (index, count) => (count === 1 ? '000000' : String(index + 1).padStart(6, '0'));

/** Türkçe ay adı ("Nisan 2026"). @param {string} period */
export function edefterPeriodLabel(period) {
  const names = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const { year, month } = edefterMonthBounds(period);
  return `${names[month - 1]} ${year}`;
}

/** VKN (10 hane) ya da TCKN (11 hane). @param {string | null | undefined} value */
export const isEdefterTaxNumber = (value) => typeof value === 'string' && /^[0-9]{10,11}$/.test(value);

/* ─────────────── Şemalar ─────────────── */

const optionalText = (label, max) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter`)
    .nullish()
    .transform((value) => value || null);

const phoneField = (label) =>
  z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s()-]/g, ''))
    .refine((value) => value === '' || /^\+?[0-9]{10,13}$/.test(value), { message: `${label}: alan koduyla 10 hane (ör. 02421234567)` })
    .nullish()
    .transform((value) => value || null);

const emailField = z
  .string()
  .trim()
  .max(160)
  .refine((value) => value === '' || EMAIL_PATTERN.test(value), { message: 'Geçerli bir e-posta yazın' })
  .nullish()
  .transform((value) => value || null);

const counterField = (label) => z.coerce.number({ error: `${label} sayı olmalı` }).int(`${label} tam sayı olmalı`).min(0, `${label} 0 ya da büyük olmalı`).max(99_999_999, `${label} çok büyük`).default(0);

/** SM / SMMM / YMM bilgisi (en az bir tane zorunlu; defterde `accountantInformation`). */
export const edefterAccountantSchema = z.object({
  name: z.string({ error: 'Adı soyadı ve unvanı yazın' }).trim().min(3, 'Adı soyadı ve unvanı yazın (ör. SMMM Ali Can)').max(120),
  engagement: z
    .string({ error: 'Sözleşme bilgisini yazın' })
    .trim()
    .min(3, 'Sözleşme türü, tarihi ve numarası: "SMMM sözleşmesi, 2026-01-01, M10120"')
    .max(160),
  buildingNumber: optionalText('Bina no', 20),
  street: optionalText('Cadde', 120),
  street2: optionalText('Sokak / ek adres', 120),
  city: optionalText('Şehir', 60),
  postalCode: optionalText('Posta kodu', 10),
  country: optionalText('Ülke', 60),
  phone: phoneField('Telefon'),
  fax: phoneField('Faks'),
  email: emailField,
});

/**
 * Ayar. Kimlik bilgileri yalnız yazılır (`password` / `apiKey` gönderilmezse kayıtlı olan kalır, `clearCredentials` siler).
 * Defter sahibi alanları boşsa fatura ayarındaki satıcı bilgisi kullanılır; eksikler kontrol raporunda çıkar.
 */
export const edefterSettingsSchema = z
  .object({
    expectedUpdatedAt: expectedUpdatedAt.nullable(),
    provider: z.enum(EDEFTER_PROVIDERS, { error: 'Sağlayıcı seçin' }),
    environment: z.enum(EDEFTER_ENVIRONMENTS).default('TEST'),
    username: optionalText('Kullanıcı adı', 120),
    password: z.string().max(200, 'Parola çok uzun').nullish(),
    apiKey: z.string().max(400, 'API anahtarı çok uzun').nullish(),
    clearCredentials: z.boolean().default(false),
    taxNumber: z
      .string()
      .trim()
      .refine((value) => value === '' || isEdefterTaxNumber(value), { message: 'VKN 10, TCKN 11 hane olmalı' })
      .nullish()
      .transform((value) => value || null),
    title: optionalText('Unvan / ad soyad', 250),
    buildingNumber: optionalText('Bina / kapı no', 20),
    street: optionalText('Cadde', 120),
    street2: optionalText('Sokak / ek adres', 120),
    city: optionalText('Şehir', 60),
    postalCode: z
      .string()
      .trim()
      .refine((value) => value === '' || /^[0-9]{5}$/.test(value), { message: 'Posta kodu 5 hane' })
      .nullish()
      .transform((value) => value || null),
    country: optionalText('Ülke', 60),
    phone: phoneField('Telefon'),
    fax: phoneField('Faks'),
    email: emailField,
    website: optionalText('Web sitesi', 160),
    naceCode: z
      .string()
      .trim()
      .refine((value) => value === '' || /^[0-9]{2}(\.[0-9]{1,2}){1,4}$/.test(value), { message: 'NACE kodu: ör. 55.10.02' })
      .nullish()
      .transform((value) => value || null),
    creatorName: optionalText('Oluşturan', 120),
    sourceApplication: optionalText('Kaynak uygulama', 200),
    startPeriod: z
      .string()
      .regex(EDEFTER_PERIOD_PATTERN, 'Başlangıç ayı YYYY-AA')
      .nullish()
      .transform((value) => value || null),
    carryEntryCounter: counterField('Devreden madde no'),
    carryLineCounter: counterField('Devreden satır no'),
    carryDocumentSequence: counterField('Devreden belge sıra no'),
    accountants: z.array(edefterAccountantSchema).max(EDEFTER_MAX_ACCOUNTANTS, `En fazla ${EDEFTER_MAX_ACCOUNTANTS} meslek mensubu`).default([]),
  })
  .superRefine((value, ctx) => {
    if (EDEFTER_PROVIDER_STATUS[value.provider] === 'DOCS_PENDING' && value.environment === 'LIVE') {
      ctx.addIssue({ code: 'custom', path: ['environment'], message: `${EDEFTER_PROVIDER_LABELS[value.provider]} için servis dokümanı bekleniyor; canlı ortam seçilemez` });
    }
    if (value.provider === 'TEST' && value.environment === 'LIVE') ctx.addIssue({ code: 'custom', path: ['environment'], message: 'Test sağlayıcısı canlı ortamda kullanılamaz' });
    if (value.carryEntryCounter > value.carryLineCounter) ctx.addIssue({ code: 'custom', path: ['carryLineCounter'], message: 'Her maddede en az bir satır olur; satır no madde nodan küçük olamaz' });
  });

export const edefterPeriodParamSchema = z.object({ period: z.string().regex(EDEFTER_PERIOD_PATTERN, 'Dönem YYYY-AA biçiminde olmalı') });
export const edefterFileParamSchema = edefterPeriodParamSchema.extend({
  fileName: z.string().regex(/^(GIB-)?[0-9]{10,11}-[0-9]{6}-(Y|K|YB|KB|DR)-[0-9]{6}\.xml$/, 'Geçersiz dosya adı'),
});

export const edefterGenerateSchema = z.object({
  expectedUpdatedAt: expectedUpdatedAt.nullish(),
  /** Bölme sınırı (MB); boşsa 199 MB. İsteğe bağlı bölme (GİB izin verir) için küçük değer. */
  maxPartMegabytes: z.coerce.number().int().min(1, 'En az 1 MB').max(199, 'En fazla 199 MB').nullish(),
});

export const edefterSendSchema = z.object({ expectedUpdatedAt: expectedUpdatedAt });

/** GİB onaylı berat geri yükleme (Elle yükleme akışı): dosya adı ve XML metni. */
export const edefterBeratUploadSchema = z.object({
  fileName: z.string({ error: 'Dosya seçin' }).trim().regex(/^GIB-[0-9]{10,11}-[0-9]{6}-(YB|KB)-[0-9]{6}\.xml$/i, 'GİB onaylı berat dosyası adı "GIB-VKN-YYYYAA-YB-000000.xml" biçiminde olmalı'),
  content: z.string({ error: 'Dosya boş' }).min(200, 'Dosya boş ya da çok kısa').max(EDEFTER_BERAT_MAX_BYTES, 'Berat dosyası en fazla 2 MB olabilir'),
});

/** Dosya indirme: aynı resmi adı taşıyan imzasız taslak ya da imzalı kopya. */
export const edefterFileQuerySchema = z.object({ variant: z.enum(['draft', 'signed']).default('draft') });
