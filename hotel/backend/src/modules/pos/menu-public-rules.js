import { MENU_IMAGE_MAX_BYTES, MENU_IMAGE_THUMB_MAX_BYTES, publicMenuImagePath } from '@hotelos/hotel-contracts';
import { IMAGE_EXTENSIONS, decodeImages } from '../lost-items/rules.js';

/**
 * Menü görseli ve QR menünün saf kuralları (modül 38'in kalanı): yüklenen görselin doğrulanması, disk anahtarları ve
 * herkese açık menünün biçimi (ne gider, ne gitmez).
 */

/**
 * Yüklenen görseli ve önizlemesini çözüp doğrular (imza, boyut, bildirilen tür).
 * @param {{ contentType: string, image: string, thumbnail: string }} input
 * @returns {{ error: string } | { image: Buffer, thumbnail: Buffer, contentType: 'image/jpeg' | 'image/webp' }}
 */
export function decodeMenuImage(input) {
  const decoded = decodeImages(input, [
    ['image', 'Görsel', MENU_IMAGE_MAX_BYTES],
    ['thumbnail', 'Önizleme', MENU_IMAGE_THUMB_MAX_BYTES],
  ]);
  if ('error' in decoded) return decoded;
  return { image: decoded.buffers.image, thumbnail: decoded.buffers.thumbnail, contentType: decoded.contentType };
}

/**
 * Görselin disk anahtarları (otel başına klasör; dosya adı görselin kimliği — değişince yeni dosya).
 * @param {{ imageId: string, hotelId: string, imageContentType: string }} item
 */
export function menuImageKeys(item) {
  const extension = IMAGE_EXTENSIONS[item.imageContentType];
  if (!extension) throw new Error(`Bilinmeyen görsel türü: ${item.imageContentType}`);
  const base = `menu-items/${item.hotelId}/${item.imageId}`;
  return { full: `${base}.${extension}`, thumb: `${base}.thumb.${extension}` };
}

/**
 * Görselin herkese açık adresleri (API kökünden; yoksa boş).
 * @param {{ imageId: string | null }} item
 */
export const publicImage = (item) => (item.imageId ? { full: publicMenuImagePath(item.imageId), thumb: publicMenuImagePath(item.imageId, 'thumb') } : null);

/**
 * Grup satış noktasında satılıyor mu (boş liste = her yerde).
 * @param {{ outletIds: string[] }} category @param {string | null} outletId
 */
export const soldAt = (category, outletId) => !outletId || category.outletIds.length === 0 || category.outletIds.includes(outletId);

/**
 * Herkese açık menü: otel adı, para birimi, satış noktaları, seçili noktanın (yoksa bütün) grupları ve ürünleri.
 * Boş grup gösterilmez. Ürün kodu, maliyet, istasyon, vergi kategorisi gitmez. Alerjenler reçeteden: reçetesi olmayan
 * üründe `null` ("bilgi yok" — "alerjen yok" değil).
 *
 * @param {{
 *   hotel: { name: string, currency: string },
 *   outlets: Array<{ id: string, code: string, name: string }>,
 *   outlet: { id: string, code: string, name: string } | null,
 *   categories: Array<{ id: string, name: string, outletIds: string[] }>,
 *   items: Array<{ id: string, categoryId: string, name: string, description: string | null, price: string, soldOut: boolean, imageId: string | null }>,
 *   allergens: Map<string, string[]>,
 *   money: (value: unknown) => string,
 * }} input sıralı satırlar
 */
export function buildPublicMenu({ hotel, outlets, outlet, categories, items, allergens, money }) {
  const byCategory = new Map();
  for (const item of items) {
    const list = byCategory.get(item.categoryId) ?? [];
    byCategory.set(item.categoryId, [...list, item]);
  }
  return {
    hotelName: hotel.name,
    currency: hotel.currency,
    outlets: outlets.map(({ code, name }) => ({ code, name })),
    outlet: outlet ? { code: outlet.code, name: outlet.name } : null,
    categories: categories
      .filter((category) => soldAt(category, outlet?.id ?? null))
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: (byCategory.get(category.id) ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description,
          price: money(item.price),
          soldOut: item.soldOut,
          image: publicImage(item),
          allergens: allergens.get(item.id) ?? null,
        })),
      }))
      .filter((category) => category.items.length > 0),
  };
}
