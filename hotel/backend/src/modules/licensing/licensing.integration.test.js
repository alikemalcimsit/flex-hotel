import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Paket, lisans ve lisans kapısı (modül 72) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: aboneliği olmayan otel her şeyi görür (legacy); tam paket; paketinde olmayan modülün personel ve herkese açık
 * ucu 403 `MODULE_NOT_LICENSED` (çekirdek etkilenmez); çekirdek çıkarılamaz, bağımlılık hataları; deneme bitince çekirdeğe
 * düşme + zil (idempotent, 7 / 3 / 1 gün); platform ve otel token'ı birbirinin alanında geçersiz; abonelik değişince
 * `license.changed` olayı ve anında etki (önbellek); aktör / dinleyici ve zamanlanmış iş atlaması; göçün veri adımı;
 * kullanım ölçümü; platform girişi kilidi; zincir sihirbazının paketi kopyalaması.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const PASSWORD = 'parola-12345';
const PLATFORM_PASSWORD = 'platform-parola-12345';
const PLATFORM_EMAIL = 'ekip@flexai.test';
const DAY = 24 * 60 * 60 * 1000;
const ZONE = 'Europe/Istanbul';

describe('paket ve lisans (modül 72, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let contracts;
  /** @type {any} */ let service;
  /** @type {any} */ let jobs;
  /** @type {any} */ let usage;
  /** @type {any} */ let events;
  /** @type {any} */ let guard;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let hotelCode;
  let hotelEmail;
  let miniPackage;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.PLATFORM_LOGIN_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    contracts = await import('@hotelos/hotel-contracts');
    service = await import('./service.js');
    jobs = await import('./jobs.js');
    usage = await import('./usage.js');
    events = await import('../../lib/events.js');
    guard = await import('./delivery-guard.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    tokens = new Map();
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    hotelCode = `L${suffix}`;
    hotelEmail = `admin-${suffix.toLowerCase()}@test.local`;
    hotelId = (await db.hotel.create({ data: { name: 'Lisans Oteli', code: hotelCode, timezone: ZONE } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: hotelEmail, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: `desk-${suffix.toLowerCase()}@test.local`, name: 'Resepsiyon', role: 'FRONT_DESK', passwordHash },
      ],
    });
    await db.platformUser.create({
      data: { email: PLATFORM_EMAIL, name: 'Ekip', passwordHash: await (await import('bcryptjs')).default.hash(PLATFORM_PASSWORD, 4) },
    });
    miniPackage = await db.licensePackage.create({
      data: {
        key: 'MINI',
        name: 'Mini',
        modules: ['spa', 'housekeeping'],
      },
    });
  });

  const login = async (email, password = PASSWORD) => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password } });
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const hotelToken = async (email = hotelEmail) => {
    if (!tokens.has(email)) tokens.set(email, (await login(email)).accessToken);
    return tokens.get(email);
  };
  const hotelCall = async (method, url, payload, email) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${await hotelToken(email)}` } });

  const platformLogin = (password = PLATFORM_PASSWORD, email = PLATFORM_EMAIL) =>
    app.inject({ method: 'POST', url: '/platform/auth/login', payload: { email, password } });
  const platformToken = async () => {
    if (!tokens.has('platform')) {
      const response = await platformLogin();
      assert.equal(response.statusCode, 200, response.body);
      tokens.set('platform', response.json().data.accessToken);
    }
    return tokens.get('platform');
  };
  const platformCall = async (method, url, payload) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${await platformToken()}` } });
  const body = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };

  const subscribe = (data = {}) =>
    db.hotelSubscription.create({ data: { hotelId, packageId: miniPackage.id, status: 'ACTIVE', updatedBy: 'test', ...data } });
  const putSubscription = (payload, id = hotelId) => platformCall('PUT', `/platform/hotels/${id}/subscription`, { status: 'ACTIVE', ...payload });

  describe('legacy ve tam paket', () => {
    it('aboneliği olmayan otel her modülü görür, kapı açık', async () => {
      const license = body(await hotelCall('GET', '/license/me'));
      assert.equal(license.legacy, true);
      assert.deepEqual(license.modules, contracts.MODULE_KEYS);
      assert.notEqual((await hotelCall('GET', '/pos/outlets')).statusCode, 403);
      assert.equal(await service.hasModule(hotelId, 'pos'), true);
    });

    it('tam paket ileride eklenen modülleri de içerir (katalogun tamamı)', async () => {
      const full = await service.ensureFullPackage(db);
      await subscribe({ packageId: full.id });
      const license = body(await hotelCall('GET', '/license/me'));
      assert.equal(license.legacy, false);
      assert.equal(license.package.key, 'FULL');
      assert.deepEqual(license.modules, contracts.MODULE_KEYS);
      assert.equal(await service.hasModule(hotelId, 'pos'), true);
    });

    it('bilinmeyen modül anahtarı lisanslı sayılmaz', async () => {
      assert.equal(await service.hasModule(hotelId, 'yok-boyle-modul'), false);
    });

    it('oturum yanıtı açık modülleri taşır (menü bununla çizilir)', async () => {
      await subscribe();
      const session = await login(hotelEmail);
      assert.ok(session.modules.includes('spa'));
      assert.ok(!session.modules.includes('pos'));
      assert.ok(session.modules.includes('reservations'));
      assert.equal(session.license.packageName, 'Mini');
      const me = body(await hotelCall('GET', '/auth/me'));
      assert.deepEqual(me.modules, session.modules);
    });
  });

  describe('lisans kapısı', () => {
    beforeEach(() => subscribe());

    it('paketinde olmayan modülün personel ucu 403 MODULE_NOT_LICENSED döner', async () => {
      const response = await hotelCall('GET', '/pos/outlets');
      assert.equal(response.statusCode, 403);
      const error = response.json();
      assert.equal(error.success, false);
      assert.equal(error.code, 'MODULE_NOT_LICENSED');
      assert.equal(error.details.module, 'pos');
      assert.match(error.error, /^Bu özellik paketinizde yok: /);
    });

    it('paketindeki modül ve çekirdek modüller çalışır', async () => {
      assert.notEqual((await hotelCall('GET', '/spa/settings')).statusCode, 403);
      assert.equal((await hotelCall('GET', '/reservations')).statusCode, 200);
      assert.equal((await hotelCall('GET', '/front-desk/summary')).statusCode, 200);
      assert.equal((await hotelCall('GET', '/license/me')).statusCode, 200);
    });

    it('en uzun önek: /pricing/rate-plans çekirdek, /pricing/suggestions dinamik fiyat modülü', async () => {
      assert.notEqual((await hotelCall('GET', '/pricing/rate-plans')).statusCode, 403);
      const response = await hotelCall('GET', '/pricing/suggestions');
      assert.equal(response.statusCode, 403);
      assert.equal(response.json().details.module, 'dynamic-pricing');
    });

    it('herkese açık uç: otel koduyla gelen QR menü lisanssızsa 403, lisanslıysa kapıdan geçer', async () => {
      const denied = await app.inject({ method: 'GET', url: `/public/menu/${hotelCode}` });
      assert.equal(denied.statusCode, 403);
      assert.equal(denied.json().code, 'MODULE_NOT_LICENSED');
      assert.equal(denied.json().details.module, 'recipes');

      await db.hotelSubscription.update({ where: { hotelId }, data: { extraModules: ['recipes'] } });
      service.clearLicenseCache();
      const allowed = await app.inject({ method: 'GET', url: `/public/menu/${hotelCode}` });
      assert.notEqual(allowed.statusCode, 403);
    });

    it('çözülemeyen herkese açık istek kapıdan geçer (ucun kendi hatası: 404)', async () => {
      const response = await app.inject({ method: 'GET', url: '/public/menu/YOKBOYLE' });
      assert.notEqual(response.statusCode, 403);
    });

    it('anonim istek kapıya takılmaz (kimlik guard\'ı 401 verir)', async () => {
      assert.equal((await app.inject({ method: 'GET', url: '/pos/outlets' })).statusCode, 401);
    });

    it('lisanssız modül diğer otelleri etkilemez', async () => {
      const otherId = (await db.hotel.create({ data: { name: 'Başka', code: `X${randomUUID().slice(0, 5).toUpperCase()}` } })).id;
      assert.equal(await service.hasModule(otherId, 'pos'), true);
      assert.equal(await service.hasModule(hotelId, 'pos'), false);
    });

    it('katalog ucu yönetici içindir ve hangi modülün açık olduğunu söyler', async () => {
      const catalog = body(await hotelCall('GET', '/license/catalog'));
      assert.equal(catalog.modules.find((module) => module.key === 'spa').licensed, true);
      assert.equal(catalog.modules.find((module) => module.key === 'pos').licensed, false);
      assert.equal(catalog.modules.find((module) => module.key === 'rooms').licensed, true);
      assert.equal((await app.inject({ method: 'GET', url: '/license/catalog' })).statusCode, 401);
    });
  });

  describe('süre ve durum', () => {
    it('deneme bitince yalnız çekirdek kalır; zil bir kez açılır', async () => {
      await subscribe({ status: 'TRIAL', trialEndsAt: new Date(Date.now() - DAY), packageId: miniPackage.id });
      const license = body(await hotelCall('GET', '/license/me'));
      assert.equal(license.state, 'EXPIRED');
      assert.deepEqual(license.modules, contracts.CORE_MODULE_KEYS);
      assert.equal((await hotelCall('GET', '/spa/settings')).statusCode, 403);
      assert.equal((await hotelCall('GET', '/reservations')).statusCode, 200);

      const logger = { info() {}, error: (...args) => assert.fail(JSON.stringify(args)) };
      await jobs.sweepLicenseAlerts(logger);
      await jobs.sweepLicenseAlerts(logger);
      const alerts = await db.staffAlert.findMany({ where: { hotelId, kind: 'LICENSE' } });
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].severity, 'CRITICAL');
      assert.equal(alerts[0].permission, 'settings.manage');
    });

    it('dönem bitişine 7 / 3 / 1 gün kala ayrı zil (tekrar çalışınca yenisi açılmaz)', async () => {
      await subscribe({ validTo: new Date(Date.now() + 10 * DAY) });
      const logger = { info() {}, error: (...args) => assert.fail(JSON.stringify(args)) };
      const run = (daysFromNow) => jobs.sweepLicenseAlerts(logger, { now: new Date(Date.now() + daysFromNow * DAY) });
      await run(0);
      assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'LICENSE' } }), 0, '10 gün kala zil yok');
      await run(3.5); // 6.5 gün kala → 7 gün eşiği
      await run(3.5);
      assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'LICENSE' } }), 1);
      await run(7.5); // 2.5 gün kala → 3 gün eşiği
      assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'LICENSE' } }), 2);
      await run(9.5); // 0.5 gün kala → 1 gün eşiği
      assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'LICENSE' } }), 3);
      await run(11);
      assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'LICENSE' } }), 4, 'bitince zil');
    });

    it('askıdaki ve iptal edilen otel çekirdeğe düşer; süresiz etkin abonelik düşmez', async () => {
      await subscribe({ status: 'SUSPENDED' });
      assert.deepEqual(body(await hotelCall('GET', '/license/me')).modules, contracts.CORE_MODULE_KEYS);
      await db.hotelSubscription.update({ where: { hotelId }, data: { status: 'ACTIVE' } });
      service.clearLicenseCache();
      assert.ok(body(await hotelCall('GET', '/license/me')).modules.includes('spa'));
    });
  });

  describe('platform: kimlik ve izolasyon', () => {
    it('platform girişi: yanlış şifre 401; doğru şifre token verir', async () => {
      assert.equal((await platformLogin('yanlis-parola-123')).statusCode, 401);
      const ok = body(await platformLogin());
      assert.ok(ok.accessToken);
      assert.equal(ok.user.email, PLATFORM_EMAIL);
    });

    it('art arda hatalı girişten sonra hesap kilitlenir (doğru şifre de reddedilir)', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await platformLogin('yanlis-parola-123')).statusCode, 401);
      assert.equal((await platformLogin()).statusCode, 401);
      const user = await db.platformUser.findFirst({ where: { email: PLATFORM_EMAIL } });
      assert.ok(user.lockedUntil > new Date());
    });

    it('platform token\'ı otel uçlarında, otel token\'ı platform uçlarında geçersizdir', async () => {
      const platform = await platformToken();
      const hotel = await hotelToken();
      const onHotel = await app.inject({ method: 'GET', url: '/reservations', headers: { authorization: `Bearer ${platform}` } });
      assert.equal(onHotel.statusCode, 401);
      assert.equal((await app.inject({ method: 'GET', url: '/license/me', headers: { authorization: `Bearer ${platform}` } })).statusCode, 401);
      const onPlatform = await app.inject({ method: 'GET', url: '/platform/packages', headers: { authorization: `Bearer ${hotel}` } });
      assert.equal(onPlatform.statusCode, 401);
      assert.equal((await app.inject({ method: 'GET', url: '/platform/packages' })).statusCode, 401);
      assert.equal((await platformCall('GET', '/platform/packages')).statusCode, 200);
    });

    it('pasife alınan platform kullanıcısının token\'ı çalışmaz', async () => {
      await platformToken();
      await db.platformUser.updateMany({ data: { isActive: false } });
      assert.equal((await platformCall('GET', '/platform/me')).statusCode, 401);
    });
  });

  describe('platform: paket ve abonelik yazımı', () => {
    it('çekirdek modül çıkarılamaz (422)', async () => {
      const response = await putSubscription({ packageId: miniPackage.id, removedModules: ['rooms'] });
      assert.equal(response.statusCode, 422);
      assert.equal(response.json().details.problems[0].code, 'CORE_REMOVAL');
    });

    it('bağımlılığı eksik modül lisanslanamaz; başkasının bağımlılığı çıkarılamaz', async () => {
      const missing = await putSubscription({ packageId: miniPackage.id, extraModules: ['ledger'] });
      assert.equal(missing.statusCode, 422);
      assert.deepEqual(missing.json().details.problems[0].missing, ['accounting']);

      const ok = await putSubscription({ packageId: miniPackage.id, extraModules: ['messaging', 'conversational-booking'] });
      assert.equal(ok.statusCode, 200, ok.body);
      const removal = await putSubscription({ packageId: miniPackage.id, extraModules: ['messaging', 'conversational-booking'], removedModules: ['messaging'] });
      assert.equal(removal.statusCode, 422);
      assert.equal(removal.json().details.problems[0].module, 'conversational-booking');
    });

    it('abonelik yazımı license.changed yayınlar, denetim izi bırakır ve etkisi önbelleğe takılmaz', async () => {
      const full = await service.ensureFullPackage(db);
      body(await putSubscription({ packageId: full.id }));
      assert.equal((await hotelCall('GET', '/pos/outlets')).statusCode, 200); // önbelleğe tam liste girdi

      body(await putSubscription({ packageId: full.id, removedModules: ['pos'] }));
      const denied = await hotelCall('GET', '/pos/outlets');
      assert.equal(denied.statusCode, 403);
      assert.equal(denied.json().code, 'MODULE_NOT_LICENSED');

      const emitted = await db.eventLog.findMany({ where: { hotelId, name: 'license.changed' } });
      assert.equal(emitted.length, 2);
      assert.equal(emitted[0].payload.reason, 'SUBSCRIPTION_CHANGED');
      const audits = await db.platformAudit.findMany({ where: { hotelId, action: 'subscription.saved' } });
      assert.equal(audits.length, 2);
      assert.equal(audits[0].who, PLATFORM_EMAIL);
    });

    it('askıya alma çekirdeğe düşürür ve ayar yöneticisine zil açar', async () => {
      await subscribe();
      body(await putSubscription({ packageId: miniPackage.id, status: 'SUSPENDED' }));
      assert.equal((await hotelCall('GET', '/spa/settings')).statusCode, 403);
      const alerts = await db.staffAlert.findMany({ where: { hotelId, kind: 'LICENSE' } });
      assert.equal(alerts.length, 1);
      assert.equal((await db.eventLog.findFirst({ where: { hotelId, name: 'license.changed' } })).payload.reason, 'SUSPENDED');
    });

    it('deneme için bitiş tarihi zorunlu (400); gün verilirse gün sonuna kadar geçerli', async () => {
      assert.equal((await putSubscription({ packageId: miniPackage.id, status: 'TRIAL' })).statusCode, 400);
      const view = body(await putSubscription({ packageId: miniPackage.id, status: 'TRIAL', trialEndsAt: '2099-01-31' }));
      assert.equal(view.subscription.trialEndsAt, '2099-01-31T23:59:59.999Z');
      assert.equal(view.license.state, 'TRIAL');
    });

    it('paket oluşturma, çakışma ve doğrulama; FULL anahtarı ayrılmış', async () => {
      const input = { key: 'orta', name: 'Orta', modules: ['spa', 'pos'] };
      const created = body(await platformCall('POST', '/platform/packages', input), 201);
      assert.equal(created.key, 'ORTA');
      assert.equal((await platformCall('POST', '/platform/packages', input)).statusCode, 409);
      assert.equal((await platformCall('POST', '/platform/packages', { ...input, key: 'full' })).statusCode, 409);
      assert.equal((await platformCall('POST', '/platform/packages', { ...input, key: 'bozuk', modules: ['ledger'] })).statusCode, 422);
      assert.equal((await platformCall('POST', '/platform/packages', { ...input, key: 'yok', modules: ['yok-boyle'] })).statusCode, 400);
    });

    it('paketin modülü değişince paketli oteller etkilenir (olay + etki); oteli bozan değişiklik reddedilir', async () => {
      await subscribe({ extraModules: ['stock'] });
      await db.hotelSubscription.update({ where: { hotelId }, data: { extraModules: ['stock', 'purchasing'] } });
      // purchasing stock'a bağlı: paketten stock çıkarılsa da ek modül olarak duruyor → geçerli
      const update = (modules) =>
        platformCall('PUT', `/platform/packages/${miniPackage.id}`, { name: 'Mini', modules });
      const changed = body(await update(['housekeeping']));
      assert.equal(changed.affectedHotels, 1);
      assert.equal((await hotelCall('GET', '/spa/settings')).statusCode, 403);
      assert.equal((await db.eventLog.findFirst({ where: { hotelId, name: 'license.changed' } })).payload.reason, 'PACKAGE_CHANGED');

      // paketten stock'ı çıkarırken purchasing paketin modülüyse bozulur
      await db.licensePackage.update({ where: { id: miniPackage.id }, data: { modules: ['stock', 'purchasing'] } });
      await db.hotelSubscription.update({ where: { hotelId }, data: { extraModules: [] } });
      const broken = await update(['purchasing']);
      assert.equal(broken.statusCode, 422);
    });

    it('FULL paketin modülleri değiştirilemez (her zaman katalogun tamamı)', async () => {
      const full = await service.ensureFullPackage(db);
      const updated = body(
        await platformCall('PUT', `/platform/packages/${full.id}`, { name: 'Tam paket', modules: ['spa'], isActive: false }),
      );
      assert.equal(updated.isActive, true);
      assert.equal(updated.allModules, true);
      assert.ok(updated.modules.includes('pos'));
    });
  });

  describe('platform: otel listesi ve kullanım', () => {
    it('otel listesi abonelik, durum ve etkin modülleri taşır; arama ve durum süzgeci', async () => {
      await subscribe({ packageId: miniPackage.id });
      const otherId = (await db.hotel.create({ data: { name: 'Eski Otel', code: `E${randomUUID().slice(0, 5).toUpperCase()}` } })).id;
      const list = body(await platformCall('GET', '/platform/hotels?limit=10'));
      assert.equal(list.items.length, 2);
      const mine = list.items.find((item) => item.hotel.id === hotelId);
      assert.equal(mine.subscription.package.key, 'MINI');
      assert.ok(mine.effectiveModules.includes('spa'));
      const legacy = list.items.find((item) => item.hotel.id === otherId);
      assert.equal(legacy.license.legacy, true);
      assert.equal(legacy.subscription, null);

      assert.equal(body(await platformCall('GET', '/platform/hotels?status=LEGACY')).items.length, 1);
      assert.equal(body(await platformCall('GET', '/platform/hotels?status=ACTIVE')).items.length, 1);
      assert.equal(body(await platformCall('GET', '/platform/hotels?search=lisans')).items.length, 1);
    });

    it('imleçli sayfalama', async () => {
      for (let index = 0; index < 3; index += 1) await db.hotel.create({ data: { name: `Otel ${index}`, code: `P${index}${randomUUID().slice(0, 4).toUpperCase()}` } });
      const first = body(await platformCall('GET', '/platform/hotels?limit=2'));
      assert.equal(first.items.length, 2);
      assert.ok(first.nextCursor);
      const second = body(await platformCall('GET', `/platform/hotels?limit=2&cursor=${first.nextCursor}`));
      assert.equal(second.items.length, 2);
      const ids = new Set([...first.items, ...second.items].map((item) => item.hotel.id));
      assert.equal(ids.size, 4);
      assert.equal((await platformCall('GET', '/platform/hotels?cursor=bozuk')).statusCode, 422);
    });

    it('kullanım yeniden hesaplama oda, kullanıcı ve harcamayı yazar', async () => {
      await subscribe();
      const type = await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '100', capacityAdults: 2, capacityChildren: 0 } });
      await db.room.createMany({ data: [{ hotelId, number: '101', roomTypeId: type.id }, { hotelId, number: '102', roomTypeId: type.id }] });
      const user = await db.user.findFirst({ where: { hotelId, role: 'ADMIN' } });
      await db.refreshToken.create({ data: { hotelId, userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + DAY) } });
      await db.llmUsageDaily.create({ data: { hotelId, date: new Date(`${new Date().toISOString().slice(0, 7)}-01`), actorName: 'concierge-agent', model: 'm', costUsd: '1.25' } });
      await db.notification.createMany({
        data: [
          { hotelId, channel: 'SMS', source: 'CHANNEL_TEST', recipient: '905550000001', body: 'x', status: 'SENT', sentAt: new Date() },
          { hotelId, channel: 'WHATSAPP', source: 'CHANNEL_TEST', recipient: '905550000001', body: 'x', status: 'DELIVERED', sentAt: new Date(), deliveredAt: new Date() },
          { hotelId, channel: 'SMS', source: 'CHANNEL_TEST', recipient: '905550000001', body: 'x', status: 'FAILED', failedAt: new Date() },
        ],
      });
      const result = body(await platformCall('POST', `/platform/hotels/${hotelId}/usage/recompute`));
      const row = result.items[0];
      assert.equal(row.month, new Date().toISOString().slice(0, 7));
      assert.equal(row.rooms, 2);
      assert.equal(row.activeUsers, 1);
      assert.equal(row.llmCostUsd, 1.25);
      assert.equal(row.smsCount, 1);
      assert.equal(row.whatsappCount, 1);
      // idempotent: ikinci hesap aynı satırı günceller
      await usage.recordUsage(hotelId);
      assert.equal(await db.hotelUsage.count({ where: { hotelId } }), 1);
      assert.equal(await db.platformAudit.count({ where: { hotelId, action: 'usage.recomputed' } }), 1);
    });
  });

  describe('aktör, dinleyici ve iş atlaması', () => {
    const probe = (name, calls) => events.eventBus.subscribe('settings.roomType.created', name, (payload) => calls.push(payload.hotelId));
    const publishRoomType = (id) =>
      events.eventBus.publish('settings.roomType.created', { hotelId: id, id: randomUUID(), label: 'STD — Standart' });

    it('sahibi lisanssız modül olan dinleyici / aktör o otelin olayını almaz; lisanslı otelinkini alır', async () => {
      await subscribe(); // Mini: pos yok, devices yok
      const licensedId = (await db.hotel.create({ data: { name: 'Tam', code: `T${randomUUID().slice(0, 5).toUpperCase()}` } })).id;
      const calls = [];
      const off = [probe('devices:probe', calls), probe('settings-probe', calls)];
      try {
        await publishRoomType(hotelId);
        await publishRoomType(licensedId);
      } finally {
        off.forEach((fn) => fn());
      }
      // devices:probe yalnız lisanslı otelinkini aldı; settings-probe (modülsüz) ikisini de
      assert.equal(calls.filter((id) => id === hotelId).length, 1);
      assert.equal(calls.filter((id) => id === licensedId).length, 2);
    });

    it('aktör kapısı: fnb-worker lisanssız otelde atlanır, çekirdek aktör (room-worker) çalışır; manuel görev açılmaz', async () => {
      await subscribe();
      assert.equal(await guard.licenseDeliveryGuard('fnb-worker', { hotelId }), false);
      assert.equal(await guard.licenseDeliveryGuard('kbs-worker', { hotelId }), false);
      assert.equal(await guard.licenseDeliveryGuard('room-worker', { hotelId }), true);
      assert.equal(await guard.licenseDeliveryGuard('housekeeping-worker', { hotelId }), true); // Mini'de housekeeping var
      assert.equal(await guard.licenseDeliveryGuard('bilinmeyen-dinleyici', { hotelId }), true);
      assert.equal(await db.manualTask.count({ where: { hotelId } }), 0);
    });

    it('zamanlanmış işler lisanssız oteli atlar', async () => {
      await subscribe();
      const licensedId = (await db.hotel.create({ data: { name: 'Tam', code: `T${randomUUID().slice(0, 5).toUpperCase()}` } })).id;
      const rows = [{ id: hotelId }, { id: licensedId }];
      assert.deepEqual((await service.licensedHotels(rows, 'assets')).map((row) => row.id), [licensedId]);
      assert.deepEqual((await service.licensedHotels(rows, 'housekeeping')).map((row) => row.id), [hotelId, licensedId]);
      assert.equal(await service.skipUnlicensed(hotelId, 'kbs'), true);
      assert.equal(await service.skipUnlicensed(hotelId, 'rooms'), false);
      assert.equal(await service.skipUnlicensed(null, 'kbs'), false);
    });

    it('gerçek iş: demirbaş garanti süpürmesi lisanssız otelde çalışmaz', async () => {
      const assetsJobs = await import('../assets/jobs.js');
      await subscribe();
      const stop = assetsJobs.startAssetJobs({ info() {}, warn() {}, error: (...args) => assert.fail(JSON.stringify(args)) });
      stop(); // zamanlayıcıyı başlatıp hemen durdurur: iş tanımının yüklenebildiğini doğrular
      assert.equal(await service.skipUnlicensed(hotelId, 'assets'), true);
    });
  });

  describe('göç ve yeni otel', () => {
    it('göçün veri adımı: her mevcut otele süresiz etkin TAM PAKET aboneliği', async () => {
      const sql = await readFile(new URL('../../../prisma/migrations/20261203090000_licensing/migration.sql', import.meta.url), 'utf8');
      // Sonraki göç fiyat sütunlarını kaldırdı; veri adımı bugünkü şemaya uyarlanarak çalıştırılır.
      const dataStep = sql
        .slice(sql.indexOf('-- Veri adımı'))
        .replace('"modules", "pricing", "currency",', '"modules",')
        .replace(/'\{"model":[^\n]*?::jsonb, 'TRY', /, '');
      await db.hotelSubscription.deleteMany({});
      await db.licensePackage.deleteMany({});
      const second = (await db.hotel.create({ data: { name: 'İkinci', code: `S${randomUUID().slice(0, 5).toUpperCase()}` } })).id;
      for (const statement of dataStep.split(/;\s*\n/).map((part) => part.replace(/^--.*$/gm, '').trim()).filter(Boolean)) {
        await db.$executeRawUnsafe(statement);
      }
      const subscriptions = await db.hotelSubscription.findMany({ include: { package: true } });
      assert.equal(subscriptions.length, await db.hotel.count());
      for (const subscription of subscriptions) {
        assert.equal(subscription.status, 'ACTIVE');
        assert.equal(subscription.validTo, null);
        assert.equal(subscription.package.key, 'FULL');
        assert.equal(subscription.updatedBy, 'migration');
      }
      assert.ok(subscriptions.some((subscription) => subscription.hotelId === second));
      // göçten sonra hiçbir otel modül kaybetmez
      service.clearLicenseCache();
      assert.deepEqual(await service.getEffectiveModules(hotelId), contracts.MODULE_KEYS);
      // göçteki modül listesi bugünkü kataloğun çekirdek olmayan tamamıdır (yeni modül eklenince bu test hatırlatır):
      // sonradan eklenen modül kendi göçünde TAM PAKET'e eklenir ve buraya yazılır.
      const ADDED_LATER = ['accounting-export']; // 20261214090000_accounting_export
      const stored = subscriptions[0].package.modules.slice().sort();
      assert.deepEqual(stored, contracts.MODULE_KEYS.filter((key) => !contracts.CORE_MODULE_KEYS.includes(key) && !ADDED_LATER.includes(key)).sort());
    });

    it('zincir sihirbazı yeni otele kaynak otelin paketini verir (deneme / dönem kopyalanmaz)', async () => {
      const chain = await import('../chain/hotels.js');
      await subscribe({ extraModules: ['stock'], status: 'ACTIVE', validTo: new Date(Date.now() + 30 * DAY) });
      const source = await db.hotel.findFirst({ where: { id: hotelId } });
      const created = await db.$transaction((tx) =>
        chain.createHotelFromTemplate(tx, {
          identity: { name: 'Yeni Şube', code: `N${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, currency: 'TRY' },
          source,
          copy: [],
          groupId: null,
        }),
      );
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId: created.hotel.id } });
      assert.equal(subscription.packageId, miniPackage.id);
      assert.deepEqual(subscription.extraModules, ['stock']);
      assert.equal(subscription.validTo, null);
      assert.equal(subscription.trialEndsAt, null);
      assert.equal(subscription.status, 'ACTIVE');
    });

    it('kaynağın aboneliği yoksa yeni otel tam paketle açılır', async () => {
      const chain = await import('../chain/hotels.js');
      const source = await db.hotel.findFirst({ where: { id: hotelId } });
      const created = await db.$transaction((tx) =>
        chain.createHotelFromTemplate(tx, {
          identity: { name: 'Yeni Şube', code: `N${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, currency: 'TRY' },
          source,
          copy: [],
          groupId: null,
        }),
      );
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId: created.hotel.id }, include: { package: true } });
      assert.equal(subscription.package.key, 'FULL');
      assert.deepEqual(await service.getEffectiveModules(created.hotel.id), contracts.MODULE_KEYS);
    });
  });
});
