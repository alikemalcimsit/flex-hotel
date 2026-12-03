import { HOTEL_CODE_PATTERN } from './chain.js';
import { MAX_DELIVERY_ADDRESS_LENGTH, MAX_DELIVERY_ADDRESS_NOTE_LENGTH, MAX_DELIVERY_LINES, MAX_DELIVERY_NOTE_LENGTH } from './delivery.js';
import { expectedUpdatedAt } from './fields.js';
import { looksLikeCardNumber } from './front-desk.js';
import { z } from './locale.js';
import { moneyInputField } from './reservations.js';
import { menuOrderLinesField, posOptionalText, posReasonField } from './room-service.js';
import { utcToZonedWallTime } from './zoned-time.js';

/**
 * Online paket sipariş sayfası (modül 42'nin public sayfası; misafir uygulamasında `/misafir/siparis/<otel kodu>`).
 *
 * - **Ayar** varsayılan kapalı; açıkken bir **paket servis noktası** seçilir (menü o noktada satılan gruplardır),
 *   ödeme seçenekleri (kapıda nakit / kart, online ön ödeme — Sanal POS), açık saatler, dilim başına sipariş sınırı,
 *   teslim bölgeleri (ücret, en az tutar, teslim süresi), ödeme / onay süreleri, telefon başına açık sipariş sınırı.
 * - **Sipariş:** fiyat ve toplam her zaman sunucuda hesaplanır (POS'un vergi motoruyla). Kapıda ödemeli sipariş
 *   **personel onayı** bekler (müşteriyi arayıp doğrular); online ödemeli sipariş ödeme bekler, ödenince stok / mutfak
 *   aktörü (fnb-worker) mutfağa düşürür. Mutfağa düşünce aynı numarayla paket sipariş açılır (kaynak "Web / platform").
 * - **Kötüye kullanıma karşı:** IP başına hız sınırı, tek kullanımlık **işlem sorusu** (tarayıcı birkaç yüz bin SHA-256
 *   denemesiyle çözer — üçüncü taraf captcha yok, iz sürülmez), görünmez tuzak alanı, telefon başına açık sipariş
 *   sınırı, dilim sınırı ve kapıda ödemede personel onayı. SMS doğrulama kodu yok (bildirim kanalı konaklamaya bağlı).
 * - **Takip:** imzalı bağlantı (`/misafir/siparis/takip/<kimlik>.<imza>`), müşteri durumu görür; ödemeden / onaydan
 *   önce iptal edebilir.
 */

/* ─────────────── Sabitler ─────────────── */

/** Prisma `OnlineOrderStatus` ile birebir. */
export const ONLINE_ORDER_STATUSES = Object.freeze(['PENDING_PAYMENT', 'PAID', 'PENDING_CONFIRMATION', 'RELEASED', 'CANCELLED']);
export const ONLINE_ORDER_STATUS_LABELS = Object.freeze({
  PENDING_PAYMENT: 'Ödeme bekleniyor',
  PAID: 'Ödendi — mutfağa gönderilecek',
  PENDING_CONFIRMATION: 'Onay bekliyor',
  RELEASED: 'Mutfağa düştü',
  CANCELLED: 'İptal',
});
/** Mutfağa düşmemiş, iptal edilmemiş (personelin önündeki) durumlar. */
export const ONLINE_ORDER_PENDING_STATUSES = Object.freeze(['PENDING_PAYMENT', 'PAID', 'PENDING_CONFIRMATION']);

/** Prisma `OnlineOrderPayment` ile birebir. */
export const ONLINE_ORDER_PAYMENTS = Object.freeze(['DOOR_CASH', 'DOOR_CARD', 'ONLINE']);
export const ONLINE_ORDER_PAYMENT_LABELS = Object.freeze({ DOOR_CASH: 'Kapıda nakit', DOOR_CARD: 'Kapıda kart', ONLINE: 'Online ödeme (kart)' });
/** Kapıda ödemenin paket siparişteki karşılığı. */
export const ONLINE_ORDER_DOOR_METHOD = Object.freeze({ DOOR_CASH: 'CASH', DOOR_CARD: 'CARD', ONLINE: null });

/** Misafir uygulamasındaki yollar ve herkese açık API. */
export const ONLINE_ORDER_GUEST_PATH = '/misafir/siparis';
export const ONLINE_ORDER_TRACK_PATH = '/misafir/siparis/takip';
export const ONLINE_ORDER_API_PATH = '/public/online-order';

export const ONLINE_ORDER_SLOT_MINUTES = Object.freeze([15, 30, 60]);
export const MAX_ONLINE_ORDER_ZONES = 30;
export const MAX_ONLINE_ORDER_HOURS = 21;
export const MAX_ONLINE_ORDER_LINES = MAX_DELIVERY_LINES;
export const MAX_ONLINE_ORDER_NOTICE_LENGTH = 300;
/** Personelin panoda gördüğü bekleyen online sipariş üst sınırı (sayısı ayrıca). */
export const MAX_ONLINE_ORDER_BOARD = 100;

/** İşlem sorusunun zorluğu (SHA-256 özetinin baştaki sıfır bit sayısı; ortalama 2^bit deneme) ve geçerlilik süresi. */
export const ONLINE_ORDER_POW_BITS = 16;
export const ONLINE_ORDER_CHALLENGE_TTL_MS = 15 * 60_000;

/** Takip belirteci: sipariş kimliği + HMAC-SHA256 imzası (base64url, 43 karakter). */
export const ONLINE_ORDER_TOKEN_PATTERN = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/;

/**
 * Yemek platformları (çoklu sağlayıcı kuralı): her biri kendi adaptörüyle eklenecek. Resmî entegrasyon dokümanı ve
 * üye iş yeri anahtarı gelmeden API yazılmaz (uydurma uç yok) — durumları "doküman bekleniyor".
 */
export const FOOD_PLATFORM_STATUSES = Object.freeze(['DOCS_PENDING', 'AVAILABLE']);
export const FOOD_PLATFORM_STATUS_LABELS = Object.freeze({ DOCS_PENDING: 'Doküman bekleniyor', AVAILABLE: 'Kullanılabilir' });
export const FOOD_PLATFORMS = Object.freeze([
  Object.freeze({ code: 'YEMEKSEPETI', name: 'Yemeksepeti', status: 'DOCS_PENDING' }),
  Object.freeze({ code: 'GETIR_YEMEK', name: 'Getir Yemek', status: 'DOCS_PENDING' }),
  Object.freeze({ code: 'TRENDYOL_YEMEK', name: 'Trendyol Yemek', status: 'DOCS_PENDING' }),
  Object.freeze({ code: 'MIGROS_YEMEK', name: 'Migros Yemek', status: 'DOCS_PENDING' }),
]);

const MINUTE_MS = 60_000;

/* ─────────────── Saf kurallar (sunucu ve ekran aynı kuralı kullanır) ─────────────── */

/** "HH:MM" → gün içindeki dakika. @param {string} text */
export const onlineMinuteOfDay = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));

/**
 * Anın otel saatindeki haftanın günü (Pazartesi = 1 … Pazar = 7) ve gün içindeki dakikası.
 * @param {Date | string | number} at @param {string} timeZone
 * @returns {{ day: number, minute: number, wall: string }}
 */
export function onlineWeekMinute(at, timeZone) {
  const wall = utcToZonedWallTime(at, timeZone);
  const weekday = new Date(`${wall.slice(0, 10)}T00:00:00Z`).getUTCDay();
  return { day: weekday === 0 ? 7 : weekday, minute: onlineMinuteOfDay(wall.slice(11, 16)), wall };
}

/**
 * Sipariş saatleri içinde mi? Liste boşsa her zaman (açık vardiya şartı ayrıca aranır). Aralığın başı dahil, sonu
 * hariç ("11:00–22:30": 22:30'da kapalı).
 * @param {Array<{ day: number, from: string, to: string }>} hours @param {Date | string | number} at @param {string} timeZone
 */
export function isWithinOnlineHours(hours, at, timeZone) {
  if (!hours?.length) return true;
  const { day, minute } = onlineWeekMinute(at, timeZone);
  return hours.some((range) => range.day === day && minute >= onlineMinuteOfDay(range.from) && minute < onlineMinuteOfDay(range.to));
}

/**
 * Siparişin zaman dilimi (dilim başına sınır için): anın dilim uzunluğuna aşağı yuvarlanmışı. Dilimler saat başına
 * hizalıdır (15 / 30 / 60 dk saati tam böler; otelin saat dilimi tam saat ya da yarım saat farkında da aynı sınır).
 * @param {Date} at @param {number} slotMinutes
 */
export const onlineSlotStart = (at, slotMinutes) => new Date(Math.floor(at.getTime() / (slotMinutes * MINUTE_MS)) * slotMinutes * MINUTE_MS);

/**
 * Teslim bölgesi: bölge listesi boşsa tek bölge (paket politikasının ücreti, en az tutarı, süresi); doluysa müşterinin
 * seçtiği bölge (yoksa hata).
 *
 * @param {Array<{ code: string, name: string, fee: string, minOrder: string, minutes: number }>} zones
 * @param {string | null | undefined} code
 * @param {{ fee: string, minOrder: string, minutes: number }} fallback
 * @returns {{ zone: { code: string | null, name: string | null, fee: string, minOrder: string, minutes: number } | null, error: string | null }}
 */
export function resolveOnlineZone(zones, code, fallback) {
  if (!zones?.length) return { zone: { code: null, name: null, ...fallback }, error: null };
  if (!code) return { zone: null, error: 'Teslim bölgesini seçin' };
  const zone = zones.find((entry) => entry.code === code);
  return zone ? { zone, error: null } : { zone: null, error: 'Bu bölgeye teslimat yapılmıyor' };
}

/** Kuruş. @param {string | number} value */
const cents = (value) => Math.round(Number(value) * 100);

/**
 * En az sipariş tutarı (paket ücreti hariç ürün toplamı). @param {string} itemsTotal @param {string} minOrder
 * @returns {string | null}
 */
export function onlineMinimumError(itemsTotal, minOrder) {
  if (cents(minOrder) <= 0 || cents(itemsTotal) >= cents(minOrder)) return null;
  return `En az sipariş tutarı ${(cents(minOrder) / 100).toFixed(2)} (paket ücreti hariç); sepetiniz ${(cents(itemsTotal) / 100).toFixed(2)}.`;
}

/**
 * Sepetin ekrandaki önizlemesi (sunucu ayrıca hesaplar; hariç vergi — servis ücreti — varsa sunucunun toplamı büyüktür).
 * @param {Array<{ unitPrice: string, quantity: number }>} items
 * @param {string} fee
 */
export function onlineCartPreview(items, fee) {
  const itemsCents = items.reduce((sum, item) => sum + cents(item.unitPrice) * item.quantity, 0);
  const feeCents = items.length ? cents(fee) : 0;
  return { itemsTotal: (itemsCents / 100).toFixed(2), fee: (feeCents / 100).toFixed(2), total: ((itemsCents + feeCents) / 100).toFixed(2) };
}

/**
 * Özetin (onaltılık) baştaki sıfır bit sayısı. @param {string} hex
 */
export function powLeadingZeroBits(hex) {
  let bits = 0;
  for (const char of hex) {
    const nibble = Number.parseInt(char, 16);
    if (Number.isNaN(nibble)) return bits;
    if (nibble === 0) {
      bits += 4;
      continue;
    }
    return bits + (Math.clz32(nibble) - 28);
  }
  return bits;
}

/**
 * Müşterinin gördüğü durum: mutfağa düşmeden önce online siparişin, düştükten sonra paket siparişin durumu.
 * @param {string} status online sipariş @param {string | null} deliveryStatus paket sipariş
 */
export function onlineCustomerStatus(status, deliveryStatus) {
  if (status === 'RELEASED' && deliveryStatus) return deliveryStatus;
  return status;
}

/** Müşterinin göreceği durum adımları (takip sayfasındaki çizgi). */
export const ONLINE_ORDER_TRACK_STEPS = Object.freeze(['PLACED', 'RECEIVED', 'PREPARING', 'ON_THE_WAY', 'DELIVERED']);

/**
 * Durumun takip çizgisindeki sırası (0: sipariş verildi … 4: teslim; iptalde -1).
 * @param {string} status `onlineCustomerStatus` sonucu
 */
export function onlineTrackStepIndex(status) {
  if (status === 'CANCELLED') return -1;
  if (['PENDING_PAYMENT', 'PAID', 'PENDING_CONFIRMATION'].includes(status)) return 0;
  if (status === 'RECEIVED') return 1;
  if (status === 'PREPARING' || status === 'READY') return 2;
  if (status === 'ON_THE_WAY') return 3;
  return status === 'DELIVERED' ? 4 : 0;
}

/** Misafir sayfası (otel kodu). @param {string} hotelCode */
export const onlineOrderGuestPath = (hotelCode) => `${ONLINE_ORDER_GUEST_PATH}/${encodeURIComponent(hotelCode)}`;
/** Takip sayfası. @param {string} token */
export const onlineOrderTrackPath = (token) => `${ONLINE_ORDER_TRACK_PATH}/${token}`;

/* ─────────────── Şema parçaları ─────────────── */

const HOUR_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ZONE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,11}$/;

const intField = (label, min, max) =>
  z.coerce
    .number({ error: `${label} sayı olmalı` })
    .int(`${label} tam sayı olmalı`)
    .min(min, `${label} en az ${min}`)
    .max(max, `${label} en fazla ${max}`);

const freeText = (label, min, max) =>
  z
    .string({ error: `${label} yazın` })
    .trim()
    .min(min, min === 1 ? `${label} yazın` : `${label} en az ${min} karakter`)
    .max(max, `${label} en fazla ${max} karakter`)
    .refine((value) => !looksLikeCardNumber(value), { message: 'Kart numarası yazılamaz' });

const phoneField = z
  .string({ error: 'Telefon yazın' })
  .trim()
  .max(30, 'Telefon en fazla 30 karakter')
  .refine((value) => /^[+\d\s().-]+$/.test(value) && value.replace(/\D/g, '').length >= 7, { message: 'Telefon geçersiz' });

const nonNegativeMoney = moneyInputField;

export const onlineOrderZoneSchema = z.object({
  code: z.string({ error: 'Bölge kodu yazın' }).trim().toUpperCase().regex(ZONE_CODE_PATTERN, 'Bölge kodu harf / rakam (en fazla 12)'),
  name: freeText('Bölge adı', 1, 60),
  fee: nonNegativeMoney,
  minOrder: nonNegativeMoney,
  minutes: intField('Teslim süresi (dk)', 10, 240),
});

export const onlineOrderHoursSchema = z
  .array(
    z
      .object({
        day: intField('Gün', 1, 7),
        from: z.string().regex(HOUR_PATTERN, 'Saat SS:DD olmalı'),
        to: z.string().regex(HOUR_PATTERN, 'Saat SS:DD olmalı'),
      })
      .refine((value) => onlineMinuteOfDay(value.to) > onlineMinuteOfDay(value.from), { message: 'Bitiş başlangıçtan sonra olmalı (gece yarısını geçen saat iki aralık yazılır)', path: ['to'] }),
    { error: 'Saatler geçersiz' },
  )
  .max(MAX_ONLINE_ORDER_HOURS, `En fazla ${MAX_ONLINE_ORDER_HOURS} aralık`);

/** Personelin ayarı (pos.setup). Açıkken satış noktası ve en az bir ödeme seçeneği şart. */
export const onlineOrderSettingsSchema = z
  .object({
    isEnabled: z.boolean(),
    outletId: z.string().uuid({ message: 'Paket servis noktasını seçin' }).nullish().transform((value) => value ?? null),
    allowDoorCash: z.boolean(),
    allowDoorCard: z.boolean(),
    allowOnlinePay: z.boolean(),
    hours: onlineOrderHoursSchema.default([]),
    slotMinutes: z.coerce.number().refine((value) => ONLINE_ORDER_SLOT_MINUTES.includes(value), { message: 'Dilim 15, 30 ya da 60 dakika' }),
    maxOrdersPerSlot: intField('Dilim başına sipariş', 0, 500),
    zones: z
      .array(onlineOrderZoneSchema, { error: 'Bölgeler geçersiz' })
      .max(MAX_ONLINE_ORDER_ZONES, `En fazla ${MAX_ONLINE_ORDER_ZONES} bölge`)
      .default([])
      .superRefine((value, ctx) => {
        const seen = new Set();
        value.forEach((zone, index) => {
          if (seen.has(zone.code)) ctx.addIssue({ code: 'custom', path: [index, 'code'], message: 'Bölge kodu tekrar ediyor' });
          seen.add(zone.code);
        });
      }),
    paymentMinutes: intField('Ödeme süresi (dk)', 5, 60),
    confirmMinutes: intField('Onay süresi (dk)', 5, 120),
    maxActivePerPhone: intField('Telefon başına açık sipariş', 1, 10),
    notice: z
      .string()
      .trim()
      .max(MAX_ONLINE_ORDER_NOTICE_LENGTH, `Not en fazla ${MAX_ONLINE_ORDER_NOTICE_LENGTH} karakter`)
      .transform((value) => value || null)
      .nullish()
      .transform((value) => value ?? null),
  })
  .superRefine((value, ctx) => {
    if (!value.isEnabled) return;
    if (!value.outletId) ctx.addIssue({ code: 'custom', path: ['outletId'], message: 'Online sipariş açıkken paket servis noktası seçilmeli' });
    if (!value.allowDoorCash && !value.allowDoorCard && !value.allowOnlinePay) ctx.addIssue({ code: 'custom', path: ['allowDoorCash'], message: 'En az bir ödeme seçeneği açık olmalı' });
  });

/* ─────────────── Herkese açık uçlar ─────────────── */

export const onlineOrderShopParamSchema = z.object({
  hotelCode: z.string({ error: 'Otel kodu zorunlu' }).trim().toUpperCase().regex(HOTEL_CODE_PATTERN, 'Geçersiz otel kodu'),
});

export const onlineOrderTrackParamSchema = z.object({
  token: z.string({ error: 'Bağlantı geçersiz' }).max(100, 'Bağlantı geçersiz').regex(ONLINE_ORDER_TOKEN_PATTERN, 'Bağlantı geçersiz'),
});

/**
 * Müşterinin siparişi. Fiyat / toplam gönderilmez (sunucu hesaplar). `website` görünmez tuzak alanıdır (insan
 * doldurmaz); `challenge` işlem sorusunun çözümü; `consent` aydınlatma metni okundu.
 */
export const publicOnlineOrderSchema = z
  .object({
    requestId: z.string().uuid({ message: 'Geçersiz istek' }),
    customerName: freeText('Ad soyad', 2, 120),
    phone: phoneField,
    address: freeText('Adres', 5, MAX_DELIVERY_ADDRESS_LENGTH),
    addressNote: posOptionalText(MAX_DELIVERY_ADDRESS_NOTE_LENGTH, 'Adres tarifi').transform((value) => value ?? null),
    note: posOptionalText(MAX_DELIVERY_NOTE_LENGTH, 'Not').transform((value) => value ?? null),
    zoneCode: z.string().trim().toUpperCase().max(12, 'Bölge geçersiz').nullish().transform((value) => value || null),
    lines: menuOrderLinesField(MAX_ONLINE_ORDER_LINES),
    payment: z.enum(ONLINE_ORDER_PAYMENTS, { error: 'Ödeme yöntemini seçin' }),
    changeFor: moneyInputField.refine((value) => Number(value) > 0, { message: "Bozuk para tutarı 0'dan büyük olmalı" }).nullish().transform((value) => value ?? null),
    challenge: z.object({
      token: z.string({ error: 'Doğrulama eksik' }).min(10).max(200),
      nonce: z.string({ error: 'Doğrulama eksik' }).regex(/^\d{1,12}$/, 'Doğrulama geçersiz'),
    }),
    website: z.string().max(200).optional(),
    consent: z.literal(true, { error: 'Aydınlatma metnini onaylayın' }),
  })
  .superRefine((value, ctx) => {
    if (value.changeFor && value.payment !== 'DOOR_CASH') ctx.addIssue({ code: 'custom', path: ['changeFor'], message: 'Bozuk para yalnızca kapıda nakitte yazılır' });
  });

/* ─────────────── Personel uçları ─────────────── */

export const onlineOrderParamSchema = z.object({ onlineOrderId: z.string().uuid({ message: 'Geçersiz sipariş' }) });

/** Onayla / mutfağa gönder (kapıda ödemeli siparişte müşteri arandı; ödenmiş siparişte aktör kapalıyken elle). */
export const releaseOnlineOrderSchema = z.object({ expectedUpdatedAt });

/** Reddet (kapıda ödemeli, onay bekleyen) ya da ödenmemiş siparişi iptal et. */
export const rejectOnlineOrderSchema = z.object({ expectedUpdatedAt, reason: posReasonField('Sebep') });

/** Ödenmiş ve mutfağa düşmüş siparişi iptal et + karta iade iste (iade dört gözle). */
export const refundOnlineOrderSchema = z.object({ reason: posReasonField('İptal sebebi'), waste: z.boolean().default(true) });

/** Paket siparişin online kaynağı (sipariş ekranı). */
export const onlineOrderDeliveryParamSchema = z.object({ deliveryOrderId: z.string().uuid({ message: 'Geçersiz sipariş' }) });
