import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MENU_IMAGE_MAX_BYTES, MENU_IMAGE_THUMB_MAX_BYTES } from '@hotelos/hotel-contracts';
import { buildPublicMenu, decodeMenuImage, menuImageKeys, publicImage, soldAt } from './menu-public-rules.js';

/** Menü görseli ve QR menünün saf kuralları (modül 38'in kalanı). */

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]);
const b64 = (buffer) => buffer.toString('base64');

describe('görselin çözülmesi', () => {
  it('JPEG görsel + önizleme kabul edilir', () => {
    const result = decodeMenuImage({ contentType: 'image/jpeg', image: b64(JPEG), thumbnail: b64(JPEG) });
    assert.equal(result.contentType, 'image/jpeg');
    assert.deepEqual(result.image, JPEG);
    assert.deepEqual(result.thumbnail, JPEG);
  });

  it('imza bildirilen türle uyuşmazsa ya da görsel değilse reddedilir', () => {
    assert.match(decodeMenuImage({ contentType: 'image/jpeg', image: b64(WEBP), thumbnail: b64(JPEG) }).error, /Görsel türü bildirilenle uyuşmuyor/);
    assert.match(decodeMenuImage({ contentType: 'image/jpeg', image: b64(Buffer.from('<svg/>')), thumbnail: b64(JPEG) }).error, /Görsel JPEG ya da WebP değil/);
    assert.match(decodeMenuImage({ contentType: 'image/jpeg', image: b64(JPEG), thumbnail: b64(Buffer.from('GIF89a')) }).error, /Önizleme JPEG ya da WebP değil/);
  });

  it('bozuk base64 ve sınır aşımı reddedilir', () => {
    assert.match(decodeMenuImage({ contentType: 'image/jpeg', image: 'not base64!', thumbnail: b64(JPEG) }).error, /okunamadı/);
    const big = Buffer.concat([JPEG, Buffer.alloc(MENU_IMAGE_MAX_BYTES)]);
    assert.match(decodeMenuImage({ contentType: 'image/jpeg', image: b64(big), thumbnail: b64(JPEG) }).error, /Görsel çok büyük/);
    const bigThumb = Buffer.concat([JPEG, Buffer.alloc(MENU_IMAGE_THUMB_MAX_BYTES)]);
    assert.match(decodeMenuImage({ contentType: 'image/jpeg', image: b64(JPEG), thumbnail: b64(bigThumb) }).error, /Önizleme çok büyük/);
  });
});

describe('disk anahtarları ve adresler', () => {
  it('otel klasöründe, görselin kimliğiyle; bilinmeyen tür hata', () => {
    const keys = menuImageKeys({ hotelId: 'h1', imageId: 'abc-1', imageContentType: 'image/webp' });
    assert.deepEqual(keys, { full: 'menu-items/h1/abc-1.webp', thumb: 'menu-items/h1/abc-1.thumb.webp' });
    assert.throws(() => menuImageKeys({ hotelId: 'h1', imageId: 'abc', imageContentType: 'image/png' }));
  });

  it('herkese açık adres kimliği taşır; görsel yoksa boş', () => {
    assert.deepEqual(publicImage({ imageId: 'abc' }), { full: '/public/menu/images/abc', thumb: '/public/menu/images/abc?size=thumb' });
    assert.equal(publicImage({ imageId: null }), null);
  });
});

describe('herkese açık menü', () => {
  const hotel = { name: 'Sahil Oteli', currency: 'TRY' };
  const outlets = [
    { id: 'o1', code: 'REST', name: 'Ana Restoran' },
    { id: 'o2', code: 'BAR', name: 'Havuz Bar' },
  ];
  const categories = [
    { id: 'c1', name: 'Ana yemek', outletIds: ['o1'] },
    { id: 'c2', name: 'İçecek', outletIds: [] },
    { id: 'c3', name: 'Boş grup', outletIds: [] },
  ];
  const items = [
    { id: 'i1', categoryId: 'c1', name: 'Köfte', description: 'Izgara', price: '450', soldOut: false, imageId: 'img1', code: 'KOFTE', station: 'HOT' },
    { id: 'i2', categoryId: 'c2', name: 'Çay', description: null, price: '40', soldOut: true, imageId: null },
  ];
  const money = (value) => Number(value).toFixed(2);
  const allergens = new Map([['i1', ['GLUTEN', 'MILK']]]);

  it('satış noktası verilmezse bütün gruplar; boş grup gösterilmez; iç bilgi gitmez', () => {
    const menu = buildPublicMenu({ hotel, outlets, outlet: null, categories, items, allergens, money });
    assert.equal(menu.hotelName, 'Sahil Oteli');
    assert.deepEqual(menu.outlets, [{ code: 'REST', name: 'Ana Restoran' }, { code: 'BAR', name: 'Havuz Bar' }]);
    assert.deepEqual(menu.categories.map((category) => category.name), ['Ana yemek', 'İçecek']);
    const [kofte] = menu.categories[0].items;
    assert.deepEqual(Object.keys(kofte).sort(), ['allergens', 'description', 'id', 'image', 'name', 'price', 'soldOut']);
    assert.equal(kofte.price, '450.00');
    assert.deepEqual(kofte.allergens, ['GLUTEN', 'MILK']);
    assert.equal(kofte.image.thumb, '/public/menu/images/img1?size=thumb');
    const [cay] = menu.categories[1].items;
    assert.equal(cay.soldOut, true);
    assert.equal(cay.allergens, null, 'reçetesi yok: bilgi yok');
    assert.equal(cay.image, null);
  });

  it('satış noktası verilince grup kısıtı POS gibi', () => {
    const menu = buildPublicMenu({ hotel, outlets, outlet: outlets[1], categories, items, allergens, money });
    assert.deepEqual(menu.outlet, { code: 'BAR', name: 'Havuz Bar' });
    assert.deepEqual(menu.categories.map((category) => category.name), ['İçecek']);
    assert.equal(soldAt(categories[0], 'o1'), true);
    assert.equal(soldAt(categories[0], 'o2'), false);
    assert.equal(soldAt(categories[1], 'o2'), true);
  });
});
