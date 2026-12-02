import { randomUUID } from 'node:crypto';
import { currentActor } from '@hotelos/core';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { openFile, removeFiles, saveFile } from '../../lib/file-storage.js';
import { menuImageKeys, decodeMenuImage } from './menu-public-rules.js';
import { ITEM_SELECT, itemDto, writeSetup } from './setup.js';
import { prisma } from './shared.js';

/**
 * Ürün görseli (modül 38'in kalanı; kayıp eşya fotoğrafının kalıbı, modül 21).
 *
 * Tarayıcı görseli küçültür (EXIF / konum bilgisi bu sırada düşer) ve önizlemeyi üretir; sunucu türü dosyanın
 * imzasından, boyutu sınırdan doğrular. Ürün başına tek görsel: yeni yükleme eskisinin yerini alır.
 *
 * Sıra: önce yeni dosyalar yazılır (yeni kimlikle), sonra (ürün kilitliyken) kayıt. Kayıt yazılamazsa yeni dosyalar
 * silinir; kayıt yazıldıysa eski dosyalar commit'ten sonra silinir (silinemezse yetim dosya kalır, log'a düşer —
 * görünmeyen bir dosya, görünen ama açılmayan bir görselden iyidir). Kimlik her değişimde yenilendiği için herkese
 * açık adres de değişir: tarayıcı / ara önbellek eski görseli göstermez.
 */

const IMAGE_FILE_SELECT = Object.freeze({ id: true, hotelId: true, imageId: true, imageContentType: true });

/**
 * Ürünü kilitler ve okur (sistem ürünü değil). @param {any} tx @param {string} hotelId @param {string} itemId
 */
async function lockedItem(tx, hotelId, itemId) {
  await tx.$executeRaw`SELECT 1 FROM "MenuItem" WHERE "id" = ${itemId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  const row = await tx.menuItem.findFirst({ where: { id: itemId, hotelId, system: null }, select: { ...ITEM_SELECT, hotelId: true } });
  if (!row) throw new NotFoundError('Ürün bulunamadı');
  return row;
}

/** Eski görselin dosyalarını siler (commit'ten sonra). @param {any} previous @param {{ warn: Function }} logger */
async function dropFiles(previous, logger) {
  if (!previous?.imageId) return;
  const keys = menuImageKeys(previous);
  const failed = await removeFiles([keys.full, keys.thumb]);
  if (failed.length) logger.warn({ failed }, 'Menü görseli diskten silinemedi');
}

/**
 * Görsel yükler ya da değiştirir. Sürüm istemez (görsel tek alandır; iki kişi aynı anda yüklerse sonuncusu kalır).
 * @param {string} hotelId @param {string} itemId
 * @param {{ contentType: string, image: string, thumbnail: string }} input `menuItemImageSchema`
 * @param {{ warn: Function }} logger
 */
export async function setItemImage(hotelId, itemId, input, logger) {
  const decoded = decodeMenuImage(input);
  if ('error' in decoded) throw new ValidationError(decoded.error, { field: 'image' });

  const next = { hotelId, imageId: randomUUID(), imageContentType: decoded.contentType };
  const keys = menuImageKeys(next);
  await saveFile(keys.full, decoded.image);
  await saveFile(keys.thumb, decoded.thumbnail);
  const actor = currentActor();
  let previous = null;
  let result;
  try {
    result = await writeSetup(hotelId, 'ITEM', async (tx) => {
      const before = await lockedItem(tx, hotelId, itemId);
      previous = before.imageId ? { hotelId, imageId: before.imageId, imageContentType: before.imageContentType } : null;
      const row = await tx.menuItem.update({
        where: { id: itemId },
        data: {
          imageId: next.imageId,
          imageContentType: decoded.contentType,
          imageBytes: decoded.image.length,
          imageThumbBytes: decoded.thumbnail.length,
          imageUpdatedAt: new Date(),
          imageUpdatedBy: actor,
        },
        select: ITEM_SELECT,
      });
      return {
        id: itemId,
        audit: { entity: 'MenuItem', action: 'UPDATE', before: { image: before.imageId }, after: { image: next.imageId, sizeBytes: decoded.image.length } },
        result: itemDto(row),
      };
    });
  } catch (error) {
    await removeFiles([keys.full, keys.thumb]);
    throw error;
  }
  await dropFiles(previous, logger);
  return result;
}

/**
 * Görseli kaldırır. @param {string} hotelId @param {string} itemId @param {{ warn: Function }} logger
 */
export async function removeItemImage(hotelId, itemId, logger) {
  let previous = null;
  const result = await writeSetup(hotelId, 'ITEM', async (tx) => {
    const before = await lockedItem(tx, hotelId, itemId);
    if (!before.imageId) throw new NotFoundError('Ürünün görseli yok');
    previous = { hotelId, imageId: before.imageId, imageContentType: before.imageContentType };
    const row = await tx.menuItem.update({
      where: { id: itemId },
      data: { imageId: null, imageContentType: null, imageBytes: null, imageThumbBytes: null, imageUpdatedAt: null, imageUpdatedBy: null },
      select: ITEM_SELECT,
    });
    return { id: itemId, audit: { entity: 'MenuItem', action: 'UPDATE', before: { image: before.imageId }, after: { image: null } }, result: itemDto(row) };
  });
  await dropFiles(previous, logger);
  return result;
}

/** @param {any} row @param {'full' | 'thumb'} size */
async function openImageFile(row, size) {
  if (!row?.imageId) throw new NotFoundError('Görsel bulunamadı');
  const file = await openFile(menuImageKeys(row)[size]);
  if (!file) throw new NotFoundError('Görsel dosyası bulunamadı');
  return { ...file, contentType: row.imageContentType, imageId: row.imageId };
}

/**
 * Personelin okuması (yetki route'ta): pasif ürünün görseli de açılır.
 * @param {string} hotelId @param {string} itemId @param {'full' | 'thumb'} size
 */
export async function openItemImage(hotelId, itemId, size) {
  const row = await prisma.menuItem.findFirst({ where: { id: itemId, hotelId, system: null }, select: IMAGE_FILE_SELECT });
  if (!row) throw new NotFoundError('Ürün bulunamadı');
  return openImageFile(row, size);
}

/**
 * Herkese açık okuma (QR menü ve oda servisi sayfası): yalnızca satıştaki (aktif, aktif grupta) ürünün **güncel**
 * görseli. Kimlik tahmin edilemez (UUID) ve yalnızca menüde yayımlanır; eski kimlik değişimden sonra 404 olur.
 * @param {string} imageId @param {'full' | 'thumb'} size
 */
export async function openPublicImage(imageId, size) {
  const row = await prisma.menuItem.findFirst({
    where: { imageId, isActive: true, system: null, category: { isActive: true } },
    select: IMAGE_FILE_SELECT,
  });
  return openImageFile(row, size);
}
