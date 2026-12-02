import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Ürün görseli ve herkese açık QR menü (modül 38'in kalanı) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: görsel yükleme / değiştirme / kaldırma (dosya önce, kayıt sonra; eski dosya silinir, kayıt yazılamazsa
 * yeni dosya kalmaz), imza ve tür denetimi, izinler (tanımcı yükler, garson okur, muhasebe okuyamaz), herkese açık
 * görsel (yalnızca satıştaki ürünün güncel görseli, uzun önbellek, ETag), QR menü (politikada kapalıyken 404, otel
 * kodu büyük / küçük harf, satış noktası süzgeci, pasif / sistem ürünü yok, iç bilgi yok, alerjen reçeteden, ETag 304,
 * CORS herkese açık) ve oda servisi menüsünde görsel adresi.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const PASSWORD = 'parola-12345';
const MANAGER = 'mudur@test.local';
const WAITER = 'garson@test.local';
const ACCOUNTANT = 'muhasebe@test.local';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('menu-gorseli')]);
const JPEG_2 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), Buffer.from('yeni-gorsel')]);
const THUMB = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb]), Buffer.from('onizleme')]);
const imageBody = (image = JPEG, thumbnail = THUMB) => ({ contentType: 'image/jpeg', image: image.toString('base64'), thumbnail: thumbnail.toString('base64') });

describe('menü görseli ve QR menü (entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let setup;
  /** @type {any} */ let recipes;
  /** @type {any} */ let stockItems;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  let hotelCode;
  let storageDir;
  let previousStorage;
  /** @type {Record<string, any>} */ let outlet;
  /** @type {Record<string, any>} */ let category;
  /** @type {Record<string, any>} */ let item;
  /** @type {Map<string, string>} */ let tokens;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    storageDir = await mkdtemp(path.join(os.tmpdir(), 'hotelos-menu-'));
    previousStorage = process.env.FILE_STORAGE_DIR;
    process.env.FILE_STORAGE_DIR = storageDir;
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    setup = await import('./setup.js');
    recipes = await import('../recipes/recipes.js');
    stockItems = await import('../recipes/stock-items.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
    if (previousStorage === undefined) delete process.env.FILE_STORAGE_DIR;
    else process.env.FILE_STORAGE_DIR = previousStorage;
    await rm(storageDir, { recursive: true, force: true });
  });

  const as = (email, fn) => core.runWithContext({ correlationId: randomUUID(), actor: email }, fn);
  const parse = (schema, input) => contracts[schema].parse(input);
  /** Otelin görsel klasöründeki dosyalar. */
  const storedFiles = async () => (await readdir(path.join(storageDir, 'menu-items', hotelId)).catch(() => [])).sort();

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.invalidatePrefix('settings:');
    await rm(path.join(storageDir, 'menu-items'), { recursive: true, force: true });
    tokens = new Map();
    hotelCode = `M${randomUUID().slice(0, 5).toUpperCase()}`;
    const hotel = await db.hotel.create({ data: { name: 'Sahil Oteli', code: hotelCode, timezone: 'Europe/Istanbul', currency: 'TRY', phoneCountryCode: '90' } });
    hotelId = hotel.id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: MANAGER, name: 'Yiyecek İçecek Müdürü', role: 'MANAGER', passwordHash },
        { hotelId, email: WAITER, name: 'Garson', role: 'FNB', passwordHash },
        { hotelId, email: ACCOUNTANT, name: 'Muhasebe', role: 'ACCOUNTING', passwordHash },
      ],
    });
    await db.tax.create({ data: { hotelId, name: 'KDV', rate: '10', isIncluded: true, appliesTo: ['FNB'] } });
    await as(MANAGER, async () => {
      outlet = {
        rest: await setup.createOutlet(hotelId, parse('createPosOutletSchema', { code: 'REST', name: 'Ana Restoran' })),
        bar: await setup.createOutlet(hotelId, parse('createPosOutletSchema', { code: 'BAR', name: 'Havuz Bar', sortOrder: 2 })),
        oda: await setup.createOutlet(hotelId, parse('createPosOutletSchema', { code: 'ODA', name: 'Oda Servisi', kind: 'ROOM_SERVICE' })),
      };
      category = {
        main: await setup.createCategory(hotelId, parse('createMenuCategorySchema', { name: 'Ana yemek', outletIds: [outlet.rest.id] })),
        drink: await setup.createCategory(hotelId, parse('createMenuCategorySchema', { name: 'İçecek', sortOrder: 2 })),
      };
      const make = (input) => setup.createItem(hotelId, parse('createMenuItemSchema', input));
      item = {
        kofte: await make({ categoryId: category.main.id, code: 'KOFTE', name: 'Izgara köfte', description: 'Közlenmiş biber ile', price: '450', station: 'HOT' }),
        cay: await make({ categoryId: category.drink.id, code: 'CAY', name: 'Çay', price: '40', station: 'BAR' }),
        eski: await make({ categoryId: category.drink.id, code: 'ESKI', name: 'Eski kokteyl', price: '300', station: 'BAR', isActive: false }),
      };
      // Tepsi ücreti gizli sistem ürünü açar: menüde görünmemeli.
      await setup.updateSettings(hotelId, parse('updatePosSettingsSchema', { adjustmentApprovalAmount: '1000', cashVarianceAlert: '100', trayCharge: '50' }));
    });
  });

  const tokenOf = async (email) => {
    if (tokens.has(email)) return tokens.get(email);
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    tokens.set(email, response.json().data.accessToken);
    return tokens.get(email);
  };
  const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });
  const upload = (menuItem, body = imageBody(), email = MANAGER) => call('POST', `/pos/menu/items/${menuItem.id}/image`, email, body);
  const enableMenu = async (enabled = true) => {
    const current = await as(MANAGER, () => setup.getSettings(hotelId));
    await as(MANAGER, () =>
      setup.updateSettings(hotelId, parse('updatePosSettingsSchema', { expectedUpdatedAt: current.updatedAt, adjustmentApprovalAmount: '1000', cashVarianceAlert: '100', publicMenuEnabled: enabled })),
    );
  };
  const publicMenu = (suffix = '', headers = {}) => app.inject({ method: 'GET', url: `/public/menu/${hotelCode}${suffix}`, headers });

  /* ── Görsel ── */

  it('görsel: yükle → oku → değiştir (eski dosya ve eski adres gider) → kaldır', async () => {
    const first = await upload(item.kofte);
    assert.equal(first.statusCode, 200, first.body);
    const image = first.json().data.image;
    assert.equal(image.contentType, 'image/jpeg');
    assert.equal(image.sizeBytes, JPEG.length);
    assert.deepEqual(await storedFiles(), [`${image.id}.jpg`, `${image.id}.thumb.jpg`]);

    const full = await call('GET', `/pos/menu/items/${item.kofte.id}/image`, WAITER);
    assert.equal(full.statusCode, 200);
    assert.equal(full.headers['content-type'], 'image/jpeg');
    assert.deepEqual(full.rawPayload, JPEG);
    const thumb = await call('GET', `/pos/menu/items/${item.kofte.id}/image?size=thumb`, MANAGER);
    assert.deepEqual(thumb.rawPayload, THUMB);
    assert.equal((await call('GET', `/pos/menu/items/${item.kofte.id}/image`, ACCOUNTANT)).statusCode, 403);

    const list = await call('GET', '/pos/menu/items?pageSize=50', MANAGER);
    assert.equal(list.json().data.items.find((row) => row.id === item.kofte.id).image.id, image.id);

    const replaced = await upload(item.kofte, imageBody(JPEG_2));
    assert.equal(replaced.statusCode, 200, replaced.body);
    const next = replaced.json().data.image;
    assert.notEqual(next.id, image.id, 'yeni kimlik = yeni adres');
    assert.deepEqual(await storedFiles(), [`${next.id}.jpg`, `${next.id}.thumb.jpg`]);
    assert.equal((await app.inject({ method: 'GET', url: `/public/menu/images/${image.id}` })).statusCode, 404);
    const publicFull = await app.inject({ method: 'GET', url: `/public/menu/images/${next.id}` });
    assert.equal(publicFull.statusCode, 200);
    assert.deepEqual(publicFull.rawPayload, JPEG_2);

    const audit = await db.auditLog.findFirst({ where: { hotelId, entity: 'MenuItem', entityId: item.kofte.id }, orderBy: { createdAt: 'desc' } });
    assert.equal(audit.after.image, next.id);

    const removed = await call('DELETE', `/pos/menu/items/${item.kofte.id}/image`, MANAGER);
    assert.equal(removed.statusCode, 200, removed.body);
    assert.equal(removed.json().data.image, null);
    assert.deepEqual(await storedFiles(), []);
    assert.equal((await call('GET', `/pos/menu/items/${item.kofte.id}/image`, MANAGER)).statusCode, 404);
    assert.equal((await call('DELETE', `/pos/menu/items/${item.kofte.id}/image`, MANAGER)).statusCode, 404);
  });

  it('görsel: imza / tür denetimi, izin, olmayan ürün (yazılan dosya geri silinir)', async () => {
    const fake = await upload(item.kofte, imageBody(Buffer.from('<svg onload=alert(1)>')));
    assert.equal(fake.statusCode, 422);
    assert.match(fake.json().error, /JPEG ya da WebP değil/);
    const mismatch = await upload(item.kofte, { ...imageBody(), contentType: 'image/webp' });
    assert.equal(mismatch.statusCode, 422);
    assert.equal((await upload(item.kofte, imageBody(), WAITER)).statusCode, 403);

    const missing = await call('POST', `/pos/menu/items/${randomUUID()}/image`, MANAGER, imageBody());
    assert.equal(missing.statusCode, 404);
    assert.deepEqual(await storedFiles(), [], 'kayıt yazılamadı: dosya kalmaz');

    // Sürümlü güncelleme görsel sonrası yeni sürümle çalışır (görsel ürünün sürümünü ilerletir).
    const uploaded = (await upload(item.kofte)).json().data;
    const stale = await call('PUT', `/pos/menu/items/${item.kofte.id}`, MANAGER, { categoryId: category.main.id, name: 'Izgara köfte', price: '460', expectedUpdatedAt: item.kofte.updatedAt });
    assert.equal(stale.statusCode, 409);
    const fresh = await call('PUT', `/pos/menu/items/${item.kofte.id}`, MANAGER, { categoryId: category.main.id, name: 'Izgara köfte', price: '460', expectedUpdatedAt: uploaded.updatedAt });
    assert.equal(fresh.statusCode, 200, fresh.body);
    assert.equal(fresh.json().data.image.id, uploaded.image.id, 'ürün güncellemesi görsele dokunmaz');
  });

  it('herkese açık görsel: yalnızca satıştaki ürünün; uzun önbellek, ETag ile 304', async () => {
    const image = (await upload(item.kofte)).json().data.image;
    const url = `/public/menu/images/${image.id}?size=thumb`;
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.rawPayload, THUMB);
    assert.match(response.headers['cache-control'], /max-age=31536000, immutable/);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    const again = await app.inject({ method: 'GET', url, headers: { 'if-none-match': response.headers.etag } });
    assert.equal(again.statusCode, 304);

    await db.menuItem.update({ where: { id: item.kofte.id }, data: { isActive: false } });
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 404, 'pasif ürünün görseli yayımlanmaz');
    assert.equal((await app.inject({ method: 'GET', url: `/public/menu/images/${randomUUID()}` })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: '/public/menu/images/../../etc' })).statusCode, 404);
  });

  /* ── QR menü ── */

  it('QR menü: politikada kapalıyken yok; açılınca gruplar, ürünler, görsel ve alerjen; iç bilgi yok', async () => {
    assert.equal((await publicMenu()).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: '/public/menu/YOKBOYLEOTEL' })).statusCode, 404);

    const image = (await upload(item.kofte)).json().data.image;
    await as(MANAGER, async () => {
      const [un, sut] = await Promise.all([
        stockItems.createStockItem(hotelId, parse('createStockItemSchema', { name: 'Un', group: 'DRY_GOODS', unit: 'KG', unitCost: '20', allergens: ['GLUTEN'] })),
        stockItems.createStockItem(hotelId, parse('createStockItemSchema', { name: 'Süt', group: 'DAIRY', unit: 'L', unitCost: '30', allergens: ['MILK'] })),
      ]);
      const sos = await recipes.createRecipe(hotelId, parse('createRecipeSchema', { name: 'Beşamel', kind: 'PREP', yieldQuantity: '1', yieldUnit: 'L', lines: [{ stockItemId: sut.id, quantity: '1', unit: 'L' }] }));
      await recipes.createRecipe(
        hotelId,
        parse('createRecipeSchema', {
          name: 'Köfte',
          kind: 'DISH',
          menuItemId: item.kofte.id,
          yieldQuantity: '1',
          yieldUnit: 'PORTION',
          lines: [
            { stockItemId: un.id, quantity: '0.05', unit: 'KG' },
            { subRecipeId: sos.id, quantity: '0.1', unit: 'L' },
          ],
        }),
      );
    });
    await as(MANAGER, () => setup.setSoldOut(hotelId, item.cay.id, { soldOut: true }));
    await enableMenu();

    const response = await app.inject({ method: 'GET', url: `/public/menu/${hotelCode.toLowerCase()}` });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['access-control-allow-origin'], '*');
    assert.match(response.headers['cache-control'], /public, max-age=60/);
    const menu = response.json().data;
    assert.equal(menu.hotelName, 'Sahil Oteli');
    assert.equal(menu.currency, 'TRY');
    assert.deepEqual(menu.outlets, [{ code: 'REST', name: 'Ana Restoran' }, { code: 'BAR', name: 'Havuz Bar' }], 'oda servisi noktası listelenmez');
    assert.equal(menu.outlet, null);
    assert.deepEqual(menu.categories.map((row) => row.name), ['Ana yemek', 'İçecek']);
    const names = menu.categories.flatMap((row) => row.items.map((entry) => entry.name));
    assert.deepEqual(names, ['Izgara köfte', 'Çay'], 'pasif ürün ve sistem ürünü (tepsi ücreti) yok');
    const [kofte] = menu.categories[0].items;
    assert.deepEqual(kofte, {
      id: item.kofte.id,
      name: 'Izgara köfte',
      description: 'Közlenmiş biber ile',
      price: '450.00',
      soldOut: false,
      image: { full: `/public/menu/images/${image.id}`, thumb: `/public/menu/images/${image.id}?size=thumb` },
      allergens: ['GLUTEN', 'MILK'],
    });
    const [cay] = menu.categories[1].items;
    assert.equal(cay.soldOut, true);
    assert.equal(cay.allergens, null);
    assert.doesNotMatch(response.body, /KOFTE|HOT|FNB|unitCost|station|taxCategory/, 'kod / istasyon / vergi / maliyet sızmaz');

    const cached = await publicMenu('', { 'if-none-match': response.headers.etag });
    assert.equal(cached.statusCode, 304);
  });

  it('QR menü: satış noktası süzgeci; bilinmeyen / oda servisi noktası 404; kapatılınca 404', async () => {
    await enableMenu();
    const bar = (await publicMenu('?outlet=bar')).json().data;
    assert.deepEqual(bar.outlet, { code: 'BAR', name: 'Havuz Bar' });
    assert.deepEqual(bar.categories.map((row) => row.name), ['İçecek'], 'yalnız restorana kısıtlı grup barda yok');
    const rest = (await publicMenu('?outlet=REST')).json().data;
    assert.deepEqual(rest.categories.map((row) => row.name), ['Ana yemek', 'İçecek']);
    assert.equal((await publicMenu('?outlet=YOK')).statusCode, 404);
    assert.equal((await publicMenu('?outlet=ODA')).statusCode, 404);
    assert.equal((await publicMenu('?outlet=a%20b')).statusCode, 400);

    await enableMenu(false);
    assert.equal((await publicMenu()).statusCode, 404);
  });

  it('politika: QR menü anahtarı okunur ve denetim izine yazılır; oda servisi menüsünde görsel adresi', async () => {
    assert.equal((await as(MANAGER, () => setup.getSettings(hotelId))).publicMenuEnabled, false);
    await enableMenu();
    assert.equal((await as(MANAGER, () => setup.getSettings(hotelId))).publicMenuEnabled, true);
    const audit = await db.auditLog.findFirst({ where: { hotelId, entity: 'PosSettings' }, orderBy: { createdAt: 'desc' } });
    assert.equal(audit.after.publicMenuEnabled, true);

    const image = (await upload(item.cay)).json().data.image;
    const terminal = await call('GET', '/pos/terminal', WAITER);
    assert.equal(terminal.json().data.items.find((row) => row.id === item.cay.id).image.id, image.id);
    assert.equal(outlet.oda.kind, 'ROOM_SERVICE');
  });
});
