import { MAX_MENU_CATEGORIES, MAX_MENU_ITEMS, MAX_POS_OUTLETS } from '@hotelos/hotel-contracts';
import { NotFoundError } from '../../lib/errors.js';
import { loadRecipeGraph } from '../recipes/graph.js';
import { allergenCalculator } from '../recipes/rules.js';
import { getHotelSettings } from '../settings/service.js';
import { buildPublicMenu } from './menu-public-rules.js';
import { loadPosSettings, money, prisma } from './shared.js';

/**
 * Herkese açık QR menü (modül 38'in kalanı): masadaki QR, web sitesi. Oturumsuz, salt okunur; otel koduyla açılır.
 *
 * - POS politikasında **QR menü** açık değilse menü yoktur (otelin varlığı da söylenmez: ikisi de 404).
 * - Satış noktası kodu verilirse (masadaki QR o noktanınki) gruplar POS'taki gibi süzülür; bilinmeyen / pasif nokta
 *   404. Verilmezse bütün aktif gruplar.
 * - Ürün: aktif, aktif grupta, sistem ürünü değil; fiyat vergi dahil, tükendi işaretli, görsel adresi. Alerjenler
 *   ürüne bağlı **aktif** reçeteden (ara reçeteler dahil); reçetesi olmayan üründe bilgi yoktur (`null`).
 * - Oda servisi / paket servis noktaları listelenmez (onların menüsü kendi akışında).
 */

/** QR menüde listelenen satış noktası türleri. */
const PUBLIC_OUTLET_KINDS = Object.freeze(['DINING']);

/** Otel koduyla açık menüsü olan oteli bulur; yoksa 404. @param {string} hotelCode büyük harf */
async function resolveHotel(hotelCode) {
  const hotel = await prisma.hotel.findFirst({ where: { code: hotelCode }, select: { id: true } });
  if (!hotel) throw new NotFoundError('Menü bulunamadı');
  const settings = await loadPosSettings(prisma, hotel.id);
  if (!settings.publicMenuEnabled) throw new NotFoundError('Menü bulunamadı');
  return hotel.id;
}

/**
 * Ürünlerin alerjenleri (bağlı aktif reçeteden). @param {string} hotelId @param {string[]} itemIds
 * @returns {Promise<Map<string, string[]>>}
 */
async function allergensOf(hotelId, itemIds) {
  if (!itemIds.length) return new Map();
  const recipes = await prisma.recipe.findMany({ where: { hotelId, isActive: true, menuItemId: { in: itemIds } }, select: { id: true, menuItemId: true } });
  if (!recipes.length) return new Map();
  const calculate = allergenCalculator(await loadRecipeGraph(prisma, hotelId, recipes.map((recipe) => recipe.id)));
  return new Map(recipes.map((recipe) => [recipe.menuItemId, calculate(recipe.id)]));
}

/**
 * @param {string} hotelCode `publicMenuParamSchema` (büyük harf)
 * @param {{ outlet?: string }} query `publicMenuQuerySchema`
 */
export async function getPublicMenu(hotelCode, query) {
  const hotelId = await resolveHotel(hotelCode);
  const [hotel, outlets, { categories, items }] = await Promise.all([
    getHotelSettings(hotelId),
    prisma.posOutlet.findMany({
      where: { hotelId, isActive: true, kind: { in: [...PUBLIC_OUTLET_KINDS] } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      take: MAX_POS_OUTLETS,
      select: { id: true, code: true, name: true },
    }),
    menuRows(hotelId),
  ]);
  const outlet = query.outlet ? (outlets.find((row) => row.code === query.outlet) ?? null) : null;
  if (query.outlet && !outlet) throw new NotFoundError('Satış noktası bulunamadı');
  const allergens = await allergensOf(hotelId, items.map((item) => item.id));
  return buildPublicMenu({ hotel, outlets, outlet, categories, items, allergens, money });
}

/** Satıştaki gruplar ve ürünler (sistem ürünü / pasif hariç; sıralı, sınırlı). @param {string} hotelId */
async function menuRows(hotelId) {
  const [categories, items] = await Promise.all([
    prisma.menuCategory.findMany({ where: { hotelId, isActive: true, system: false }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: MAX_MENU_CATEGORIES, select: { id: true, name: true, outletIds: true } }),
    prisma.menuItem.findMany({
      where: { hotelId, isActive: true, system: null, category: { isActive: true } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      take: MAX_MENU_ITEMS,
      select: { id: true, categoryId: true, name: true, description: true, price: true, soldOut: true, imageId: true },
    }),
  ]);
  return { categories, items };
}

/**
 * Bir satış noktasının herkese açık menüsü (online paket sipariş sayfası, modül 42): QR menüyle aynı biçim ve süzgeç
 * (POS'taki gibi grup → satış noktası); QR menü anahtarından bağımsızdır (online siparişin kendi ayarı var).
 * @param {string} hotelId @param {{ name: string, currency: string }} hotel @param {{ id: string, code: string, name: string }} outlet
 */
export async function outletPublicMenu(hotelId, hotel, outlet) {
  const { categories, items } = await menuRows(hotelId);
  const allergens = await allergensOf(hotelId, items.map((item) => item.id));
  return buildPublicMenu({ hotel, outlets: [], outlet, categories, items, allergens, money });
}
