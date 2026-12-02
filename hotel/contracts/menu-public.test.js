import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import * as contracts from './index.js';
import * as menuPublic from './menu-public.js';
import {
  MENU_IMAGE_BODY_LIMIT,
  MENU_IMAGE_MAX_BYTES,
  MENU_IMAGE_THUMB_MAX_BYTES,
  menuImageQuerySchema,
  menuItemImageSchema,
  publicMenuGuestPath,
  publicMenuImagePath,
  publicMenuParamSchema,
  publicMenuQuerySchema,
} from './menu-public.js';
import { updatePosSettingsSchema } from './pos.js';

/** Menü görseli ve QR menü sözleşmesi (modül 38'in kalanı). */

describe('dışa aktarım', () => {
  it('her ad paket kökünden erişilebilir (ad çakışması yok)', () => {
    assert.deepEqual(Object.keys(menuPublic).filter((name) => contracts[name] !== menuPublic[name]), []);
  });
});

describe('görsel', () => {
  it('JPEG / WebP; görsel ve önizleme zorunlu; base64 boyu sınırlı', () => {
    assert.equal(menuItemImageSchema.safeParse({ contentType: 'image/jpeg', image: 'AAAA', thumbnail: 'AAAA' }).success, true);
    assert.equal(menuItemImageSchema.safeParse({ contentType: 'image/png', image: 'AAAA', thumbnail: 'AAAA' }).success, false);
    assert.equal(menuItemImageSchema.safeParse({ contentType: 'image/jpeg', image: '', thumbnail: 'AAAA' }).success, false);
    const tooBig = 'A'.repeat(Math.ceil((MENU_IMAGE_MAX_BYTES * 4) / 3) + 8);
    assert.equal(menuItemImageSchema.safeParse({ contentType: 'image/jpeg', image: tooBig, thumbnail: 'AAAA' }).success, false);
  });

  it('gövde sınırı iki base64 metni taşır', () => {
    assert.ok(MENU_IMAGE_BODY_LIMIT > ((MENU_IMAGE_MAX_BYTES + MENU_IMAGE_THUMB_MAX_BYTES) * 4) / 3);
  });

  it('boyut: varsayılan tam boy, yalnızca full / thumb', () => {
    assert.equal(menuImageQuerySchema.parse({}).size, 'full');
    assert.equal(menuImageQuerySchema.parse({ size: 'thumb' }).size, 'thumb');
    assert.equal(menuImageQuerySchema.safeParse({ size: 'xl' }).success, false);
  });
});

describe('herkese açık menü', () => {
  it('otel kodu büyük harfe çevrilir; biçim dışı kod reddedilir', () => {
    assert.equal(publicMenuParamSchema.parse({ hotelCode: 'ank-01' }).hotelCode, 'ANK-01');
    assert.equal(publicMenuParamSchema.safeParse({ hotelCode: '../x' }).success, false);
    assert.equal(publicMenuParamSchema.safeParse({ hotelCode: 'A' }).success, false);
  });

  it('satış noktası kodu isteğe bağlı, büyük harfe çevrilir', () => {
    assert.equal(publicMenuQuerySchema.parse({}).outlet, undefined);
    assert.equal(publicMenuQuerySchema.parse({ outlet: 'rest' }).outlet, 'REST');
    assert.equal(publicMenuQuerySchema.safeParse({ outlet: 'a b' }).success, false);
  });

  it('adresler: görsel kimliği adreste (sürüm), misafir sayfası nokta koduyla', () => {
    const id = randomUUID();
    assert.equal(publicMenuImagePath(id), `/public/menu/images/${id}`);
    assert.equal(publicMenuImagePath(id, 'thumb'), `/public/menu/images/${id}?size=thumb`);
    assert.equal(publicMenuGuestPath('ANK-01'), '/misafir/menu/ANK-01');
    assert.equal(publicMenuGuestPath('ANK-01', 'REST'), '/misafir/menu/ANK-01?nokta=REST');
  });

  it('politika: QR menü anahtarı isteğe bağlı boolean', () => {
    const base = { adjustmentApprovalAmount: '1000', cashVarianceAlert: '100' };
    assert.equal(updatePosSettingsSchema.parse({ ...base, publicMenuEnabled: true }).publicMenuEnabled, true);
    assert.equal(updatePosSettingsSchema.parse(base).publicMenuEnabled, undefined);
  });
});
