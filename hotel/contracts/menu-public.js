import { HOTEL_CODE_PATTERN } from './chain.js';
import { z } from './locale.js';

/**
 * Menü görseli ve QR menü (modül 38'in kalanı; misafir sayfası modül 53'ün uygulamasında).
 *
 * - **Ürün görseli:** ürün başına tek görsel. Tarayıcı küçültür (EXIF / konum bilgisi bu sırada düşer) ve liste
 *   önizlemesini üretir; sunucu türü dosyanın imzasından doğrular (kayıp eşya fotoğrafının kalıbı, modül 21).
 *   Görselin kimliği her değişimde yenilenir; herkese açık adres kimliği taşıdığından tarayıcı önbelleği uzun tutulur,
 *   görsel değişince adres de değişir.
 * - **QR menü (herkese açık JSON):** otel kodu (ve isteğe bağlı satış noktası kodu) ile oturumsuz okunur; POS
 *   politikasında açılmadıkça yoktur. Yalnızca menüde görünen bilgi: ad, açıklama, vergi dahil fiyat, tükendi,
 *   görsel adresi, alerjenler (reçeteden). Ürün kodu, maliyet, istasyon, vergi kategorisi gitmez.
 */

/* ─────────────── Görsel ─────────────── */

/** Tarayıcının küçülttüğü görselin uzun kenarı (piksel) ve en büyük boyutu (bayt). */
export const MENU_IMAGE_MAX_EDGE = 1280;
export const MENU_IMAGE_MAX_BYTES = 800_000;
/** Liste / menü önizlemesinin uzun kenarı ve en büyük boyutu. */
export const MENU_IMAGE_THUMB_MAX_EDGE = 480;
export const MENU_IMAGE_THUMB_MAX_BYTES = 120_000;
/** Kabul edilen türler (tarayıcı JPEG'e çevirir; WebP de kabul). */
export const MENU_IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/webp']);
/** Görsel isteğinin gövde sınırı (route `bodyLimit`): iki base64 + JSON payı. */
export const MENU_IMAGE_BODY_LIMIT = Math.ceil(((MENU_IMAGE_MAX_BYTES + MENU_IMAGE_THUMB_MAX_BYTES) * 4) / 3) + 16_384;

/** Base64 metnin üst sınırı: 4/3 büyüme + biraz pay. */
const base64Field = (label, maxBytes) =>
  z
    .string({ error: `${label} zorunlu` })
    .min(1, `${label} zorunlu`)
    .max(Math.ceil((maxBytes * 4) / 3) + 4, `${label} çok büyük`);

export const menuItemImageSchema = z.object({
  contentType: z.enum(MENU_IMAGE_TYPES, { error: 'Görsel JPEG ya da WebP olmalı' }),
  image: base64Field('Görsel', MENU_IMAGE_MAX_BYTES),
  thumbnail: base64Field('Önizleme', MENU_IMAGE_THUMB_MAX_BYTES),
});

export const MENU_IMAGE_SIZES = Object.freeze(['full', 'thumb']);
export const menuImageQuerySchema = z.object({
  size: z.enum(MENU_IMAGE_SIZES, { error: 'Geçersiz boyut' }).default('full'),
});

/* ─────────────── Herkese açık QR menü ─────────────── */

/** Misafir uygulamasındaki menü sayfasının yolu (`/misafir/menu/<otel kodu>`; `?nokta=<satış noktası kodu>`). */
export const PUBLIC_MENU_GUEST_PATH = '/misafir/menu';
/** Herkese açık API yolları. */
export const PUBLIC_MENU_API_PATH = '/public/menu';

/** Satış noktası kodu (POS tanımındaki biçim; büyük harfe çevrilir). */
const OUTLET_CODE = /^[A-Z0-9][A-Z0-9._-]{0,19}$/;

export const publicMenuParamSchema = z.object({
  hotelCode: z
    .string({ error: 'Otel kodu zorunlu' })
    .trim()
    .toUpperCase()
    .regex(HOTEL_CODE_PATTERN, 'Geçersiz otel kodu'),
});

export const publicMenuQuerySchema = z.object({
  outlet: z
    .string()
    .trim()
    .toUpperCase()
    .max(20, 'Geçersiz satış noktası')
    .regex(OUTLET_CODE, 'Geçersiz satış noktası')
    .optional(),
});

export const publicMenuImageParamSchema = z.object({ imageId: z.string().uuid({ message: 'Geçersiz görsel' }) });

/**
 * Görselin herkese açık adresi (API kökünden). Kimlik her değişimde yenilendiği için adres sürümü de taşır.
 * @param {string} imageId @param {'full' | 'thumb'} [size]
 */
export const publicMenuImagePath = (imageId, size = 'full') => `${PUBLIC_MENU_API_PATH}/images/${imageId}${size === 'thumb' ? '?size=thumb' : ''}`;

/**
 * Misafirin menü sayfasının adresi (kökten; önüne sitenin adresi eklenir).
 * @param {string} hotelCode @param {string | null} [outletCode]
 */
export const publicMenuGuestPath = (hotelCode, outletCode = null) =>
  `${PUBLIC_MENU_GUEST_PATH}/${encodeURIComponent(hotelCode)}${outletCode ? `?nokta=${encodeURIComponent(outletCode)}` : ''}`;
