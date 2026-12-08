import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * İlk kurulum sihirbazı (modül 105) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: boş otelde oturum başlatma (idempotent, tek açık oturum), adım adım kaydetme ve yarıda kalanın sürmesi, adım
 * doğrulamaları (tesis türü olmadan modül, yanlış oda tipi, geçersiz saat dilimi), eski sürümle yazma çatışması, kurulumun
 * tek transaction'da uygulanması (otel, oda tipi, oda, sezon, vergi, olay), dolu otelde reddedilme, kiracının lisansının
 * dışına çıkamaması ve platform kurulumunda modüllerin lisansa eklenmesi, iptal ve yeniden başlatma, yetki.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'parola-12345';

const HOTEL_STEP = { name: 'Deniz Butik Otel', address: 'Kaş / Antalya', phone: '+902420000000', email: 'info@deniz.test', timezone: 'Europe/Istanbul', currency: 'TRY', checkInTime: '14:00', checkOutTime: '11:00' };
const ROOMS_STEP = {
  roomTypes: [
    { code: 'STD', name: 'Standart', capacityAdults: 2, capacityChildren: 1, basePrice: 2200 },
    { code: 'DLX', name: 'Deluxe', capacityAdults: 2, capacityChildren: 1, basePrice: 3000 },
  ],
  groups: [
    { roomTypeCode: 'STD', range: '101-105' },
    { roomTypeCode: 'DLX', range: '201-203' },
  ],
};
const SEASONS_STEP = {
  year: 2027,
  seasons: [
    { name: 'Yaz', from: '06-15', to: '09-15', multiplier: 1.4 },
    { name: 'Yılbaşı', from: '12-20', to: '01-05', multiplier: 1.6 },
  ],
};

describe('kurulum sihirbazı (modül 105, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let service;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let adminEmail;
  let deskEmail;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    service = await import('./service.js');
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
    adminEmail = `admin-${suffix.toLowerCase()}@test.local`;
    deskEmail = `desk-${suffix.toLowerCase()}@test.local`;
    hotelId = (await db.hotel.create({ data: { name: 'Boş Otel', code: `S${suffix}` } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: adminEmail, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: deskEmail, name: 'Resepsiyon', role: 'FRONT_DESK', passwordHash },
      ],
    });
  });

  const token = async (email) => {
    if (!tokens.has(email)) {
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
      assert.equal(response.statusCode, 200, response.body);
      tokens.set(email, response.json().data.accessToken);
    }
    return tokens.get(email);
  };
  const call = async (method, url, payload, email = adminEmail) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${await token(email)}` } });
  const body = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };
  const start = async () => body(await call('POST', '/setup/sessions'), 201);
  const save = (sessionId, step, data, expectedUpdatedAt) =>
    call('PUT', `/setup/sessions/${sessionId}/steps/${step}`, { data, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) });
  const saveAll = async (sessionId, { modules = ['housekeeping', 'kbs'] } = {}) => {
    body(await save(sessionId, 'TYPE', { templateKey: 'BOUTIQUE' }));
    body(await save(sessionId, 'HOTEL', HOTEL_STEP));
    body(await save(sessionId, 'ROOMS', ROOMS_STEP));
    body(await save(sessionId, 'SEASONS', SEASONS_STEP));
    body(await save(sessionId, 'MODULES', { modules }));
  };

  describe('oturum', () => {
    it('boş otel kuruluma ihtiyaç duyar; başlatma idempotent ve tek açık oturum olur', async () => {
      const before = body(await call('GET', '/setup'));
      assert.deepEqual({ isEmpty: before.isEmpty, needsSetup: before.needsSetup, session: before.session }, { isEmpty: true, needsSetup: true, session: null });
      assert.deepEqual(before.hotel, { name: 'Boş Otel', address: null, phone: null, email: null, timezone: 'Europe/Istanbul', currency: 'TRY' }, 'sihirbaz mevcut bilgilerle başlar');

      const first = await start();
      assert.equal(first.status, 'IN_PROGRESS');
      assert.equal(first.step, 'TYPE');
      const again = body(await call('POST', '/setup/sessions'), 201);
      assert.equal(again.id, first.id);
      assert.equal(await db.setupSession.count({ where: { hotelId, status: 'IN_PROGRESS' } }), 1);
    });

    it('aynı anda iki kişi başlatırsa tek oturum doğar', async () => {
      const results = await Promise.all([call('POST', '/setup/sessions'), call('POST', '/setup/sessions')]);
      const ids = results.map((response) => body(response, 201).id);
      assert.equal(ids[0], ids[1]);
      assert.equal(await db.setupSession.count({ where: { hotelId } }), 1);
    });

    it('dolu otelde sihirbaz başlamaz (409 HOTEL_NOT_EMPTY)', async () => {
      await db.roomType.create({ data: { hotelId, code: 'X', name: 'X', basePrice: 100 } });
      const response = await call('POST', '/setup/sessions');
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().code, 'HOTEL_NOT_EMPTY');
      assert.equal(body(await call('GET', '/setup')).needsSetup, false);
    });

    it('yarıda kalan oturum kaldığı yerden sürer', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'RESORT' }));
      body(await save(session.id, 'HOTEL', HOTEL_STEP));
      const state = body(await call('GET', '/setup'));
      assert.equal(state.session.id, session.id);
      assert.equal(state.session.step, 'HOTEL');
      assert.equal(state.session.draft.TYPE.templateKey, 'RESORT');
      assert.equal(state.session.draft.HOTEL.name, 'Deniz Butik Otel');
      // Geriye dönüp bir adımı değiştirmek ilerlemeyi geri almaz.
      body(await save(session.id, 'TYPE', { templateKey: 'CITY' }));
      assert.equal(body(await call('GET', '/setup')).session.step, 'HOTEL');
    });

    it('iptal edilen oturum kapanır; yenisi başlatılabilir', async () => {
      const session = await start();
      body(await call('POST', `/setup/sessions/${session.id}/cancel`));
      assert.equal((await db.setupSession.findFirst({ where: { id: session.id } })).status, 'CANCELLED');
      assert.equal((await save(session.id, 'TYPE', { templateKey: 'CITY' })).statusCode, 409);
      const next = await start();
      assert.notEqual(next.id, session.id);
    });
  });

  describe('adım doğrulamaları', () => {
    it('geçersiz girdi 422 ve alan yoluyla döner', async () => {
      const session = await start();
      const bad = await save(session.id, 'HOTEL', { ...HOTEL_STEP, currency: 'TL', checkInTime: '25:00' });
      assert.equal(bad.statusCode, 422, bad.body);
      assert.ok(bad.json().details.issues.some((issue) => issue.path[0] === 'currency'));
    });

    it('oda grubu tanımsız oda tipine bağlanamaz', async () => {
      const session = await start();
      const bad = await save(session.id, 'ROOMS', { roomTypes: ROOMS_STEP.roomTypes, groups: [{ roomTypeCode: 'YOK', range: '101-102' }] });
      assert.equal(bad.statusCode, 422, bad.body);
    });

    it('tesis türü seçilmeden modül kaydedilemez; yanlış türün modülü reddedilir', async () => {
      const session = await start();
      assert.equal((await save(session.id, 'MODULES', { modules: ['kbs'] })).statusCode, 422);
      body(await save(session.id, 'TYPE', { templateKey: 'BOUTIQUE' }));
      assert.equal((await save(session.id, 'MODULES', { modules: ['dormitory'] })).statusCode, 422);
      assert.equal((await save(session.id, 'MODULES', { modules: ['booking-engine'] })).statusCode, 422, 'bağımlılığı eksik');
    });

    it('tesis türü değişince tür bağımlı modül seçimi silinir', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'BOUTIQUE' }));
      body(await save(session.id, 'MODULES', { modules: ['kbs'] }));
      const switched = body(await save(session.id, 'TYPE', { templateKey: 'DORMITORY' }));
      assert.equal(switched.draft.MODULES, undefined);
    });

    it('eski sürümle yazma 409 verir', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'CITY' }));
      const stale = await save(session.id, 'HOTEL', HOTEL_STEP, session.updatedAt);
      assert.equal(stale.statusCode, 409, stale.body);
    });
  });

  describe('kurulumu uygulama', () => {
    it('marinada oda numarası istenmez: yalnız bağlama sınıfları kurulur; numara girilirse reddedilir', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'MARINA' }));
      body(await save(session.id, 'HOTEL', HOTEL_STEP));
      const withRooms = await save(session.id, 'ROOMS', { roomTypes: [{ code: 'B10', name: 'Bağlama 10 m', capacityAdults: 4, capacityChildren: 0, basePrice: 1800 }], groups: [{ roomTypeCode: 'B10', range: '101-102' }] });
      assert.equal(withRooms.statusCode, 422);
      assert.match(withRooms.json().error, /Marina › İskeleler/);
      body(await save(session.id, 'ROOMS', { roomTypes: [{ code: 'B10', name: 'Bağlama 10 m', capacityAdults: 4, capacityChildren: 0, basePrice: 1800 }], groups: [] }));
      body(await save(session.id, 'MODULES', { modules: ['marina'] }));
      const done = body(await call('POST', `/setup/sessions/${session.id}/complete`));
      assert.deepEqual([done.roomTypes, done.rooms], [1, 0]);
      assert.equal(await db.room.count({ where: { hotelId } }), 0);
    });

    it('otelde oda grubu zorunlu', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'BOUTIQUE' }));
      const empty = await save(session.id, 'ROOMS', { roomTypes: ROOMS_STEP.roomTypes, groups: [] });
      assert.equal(empty.statusCode, 422);
      assert.match(empty.json().error, /En az bir oda grubu/);
    });

    it('otel, oda tipi, oda, sezon ve vergi tek seferde kurulur; olay yayınlanır', async () => {
      const session = await start();
      await saveAll(session.id);
      const done = body(await call('POST', `/setup/sessions/${session.id}/complete`));
      assert.deepEqual({ roomTypes: done.roomTypes, rooms: done.rooms, seasons: done.seasons }, { roomTypes: 2, rooms: 8, seasons: 3 });

      const hotel = await db.hotel.findFirst({ where: { id: hotelId } });
      assert.equal(hotel.name, 'Deniz Butik Otel');
      assert.equal(hotel.vertical, 'HOTEL');
      assert.equal(hotel.checkOutTime, '11:00');
      assert.equal(hotel.settings.setup.templateKey, 'BOUTIQUE');

      const rooms = await db.room.findMany({ where: { hotelId }, orderBy: { number: 'asc' } });
      assert.deepEqual(rooms.map((room) => [room.number, room.floor]), [['101', 1], ['102', 1], ['103', 1], ['104', 1], ['105', 1], ['201', 2], ['202', 2], ['203', 2]]);
      assert.equal((await db.roomType.findMany({ where: { hotelId } })).length, 2);
      assert.equal((await db.tax.findFirst({ where: { hotelId } })).name, 'KDV');
      const seasons = await db.season.findMany({ where: { hotelId }, orderBy: { startDate: 'asc' } });
      assert.deepEqual(seasons.map((season) => [season.name, season.startDate.toISOString().slice(0, 10), season.endDate.toISOString().slice(0, 10)]), [
        ['Yılbaşı', '2027-01-01', '2027-01-05'],
        ['Yaz', '2027-06-15', '2027-09-15'],
        ['Yılbaşı', '2027-12-20', '2027-12-31'],
      ]);

      assert.equal((await db.setupSession.findFirst({ where: { id: session.id } })).status, 'COMPLETED');
      const completed = await db.eventLog.findFirst({ where: { hotelId, name: 'setup.completed' } });
      assert.equal(completed.payload.rooms, 8);
      assert.equal(completed.payload.modulesGranted, false);
      assert.equal(await db.auditLog.count({ where: { hotelId, entity: 'SetupSession' } }), 1);

      // Kurulan otel API'den görünür (ayar önbellekleri tazelendi).
      const listed = body(await call('GET', '/settings/room-types'));
      assert.equal(listed.items.length, 2);
      assert.equal(body(await call('GET', '/setup')).needsSetup, false);
    });

    it('zorunlu adımlar eksikse uygulanmaz ve hiçbir şey yazılmaz', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'BOUTIQUE' }));
      const response = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.equal(response.statusCode, 422, response.body);
      assert.equal(await db.roomType.count({ where: { hotelId } }), 0);
      assert.equal((await db.setupSession.findFirst({ where: { id: session.id } })).status, 'IN_PROGRESS');
    });

    it('geçersiz saat dilimi uygulamada yakalanır, yarım kurulum kalmaz', async () => {
      const session = await start();
      await saveAll(session.id);
      await db.setupSession.update({ where: { id: session.id }, data: { draft: { ...(await db.setupSession.findFirst({ where: { id: session.id } })).draft, HOTEL: { ...HOTEL_STEP, timezone: 'Mars/Olympus' } } } });
      const response = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.equal(response.statusCode, 422, response.body);
      assert.equal(await db.room.count({ where: { hotelId } }), 0);
      assert.equal((await db.hotel.findFirst({ where: { id: hotelId } })).name, 'Boş Otel');
    });

    it('oturum açıkken otele oda eklenirse kurulum reddedilir', async () => {
      const session = await start();
      await saveAll(session.id);
      await db.roomType.create({ data: { hotelId, code: 'ARADA', name: 'Arada', basePrice: 1 } });
      const response = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().code, 'HOTEL_NOT_EMPTY');
    });

    it('tamamlanmış oturum tekrar uygulanamaz', async () => {
      const session = await start();
      await saveAll(session.id);
      body(await call('POST', `/setup/sessions/${session.id}/complete`));
      const again = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.equal(again.statusCode, 409);
      assert.equal(again.json().code, 'SESSION_CLOSED');
    });
  });

  describe('kullanıcılar', () => {
    const USERS_STEP = { users: [{ name: 'Ayşe Yılmaz', email: 'ayse@deniz.test', role: 'FRONT_DESK' }, { name: 'Ali Veli', email: 'ali@deniz.test', role: 'MANAGER' }] };

    it('kullanıcılar açılır, parolalar yalnız yanıtta döner; denetim izi, olay ve taslakta parola yok; hesapla giriş olur', async () => {
      const session = await start();
      await saveAll(session.id);
      body(await save(session.id, 'USERS', USERS_STEP));
      const response = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.match(response.headers['cache-control'], /no-store/);
      const done = response.json().data;
      assert.equal(done.users, 2);
      assert.equal(done.credentials.length, 2);
      for (const credential of done.credentials) {
        assert.ok(credential.password.length >= 12);
        const user = await db.user.findFirst({ where: { email: credential.email } });
        assert.equal(user.hotelId, hotelId);
        assert.equal(user.role, credential.role);
        assert.notEqual(user.passwordHash, credential.password);
        assert.equal((await app.inject({ method: 'POST', url: '/auth/login', payload: { email: credential.email, password: credential.password } })).statusCode, 200);
      }

      const secrets = done.credentials.map((credential) => credential.password);
      const dump = JSON.stringify([
        await db.auditLog.findMany({ where: { hotelId } }),
        await db.eventLog.findMany({ where: { hotelId } }),
        await db.setupSession.findMany({ where: { hotelId } }),
      ]);
      for (const secret of secrets) assert.equal(dump.includes(secret), false, 'parola hiçbir kayda yazılmaz');
      assert.equal((await db.setupSession.findFirst({ where: { id: session.id } })).draft.USERS, undefined, 'tamamlanan taslaktan kullanıcı listesi silinir');
    });

    it('e-posta zaten kayıtlıysa 409 ve hiçbir şey yazılmaz', async () => {
      const session = await start();
      await saveAll(session.id);
      body(await save(session.id, 'USERS', { users: [{ name: 'Yönetici Kopya', email: adminEmail, role: 'ADMIN' }] }));
      const response = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.equal(response.statusCode, 409, response.body);
      assert.equal(response.json().code, 'EMAIL_IN_USE');
      assert.equal(await db.room.count({ where: { hotelId } }), 0);
    });

    it('kullanıcı yönetme izni olmayan çağrı kullanıcılı taslağı uygulayamaz (403)', async () => {
      const session = await start();
      await saveAll(session.id);
      body(await save(session.id, 'USERS', USERS_STEP));
      await assert.rejects(() => service.completeSession({ email: adminEmail }, hotelId, session.id, { canManageUsers: false }), (error) => error.statusCode === 403);
      assert.equal(await db.user.count({ where: { email: 'ayse@deniz.test' } }), 0);
      assert.equal(await db.room.count({ where: { hotelId } }), 0);
    });

    it('kullanıcı adımı atlanırsa kimse açılmaz', async () => {
      const session = await start();
      await saveAll(session.id);
      const done = body(await call('POST', `/setup/sessions/${session.id}/complete`));
      assert.deepEqual({ users: done.users, credentials: done.credentials }, { users: 0, credentials: [] });
    });
  });

  describe('modüller ve lisans', () => {
    it('kiracı lisansının dışındaki modülü seçemez; lisans değişmez', async () => {
      const mini = await db.licensePackage.create({ data: { key: 'MINI', name: 'Mini', modules: ['housekeeping'] } });
      await db.hotelSubscription.create({ data: { hotelId, packageId: mini.id, status: 'ACTIVE', updatedBy: 'test' } });
      const session = await start();
      await saveAll(session.id, { modules: ['housekeeping', 'kbs'] });
      const denied = await call('POST', `/setup/sessions/${session.id}/complete`);
      assert.equal(denied.statusCode, 403, denied.body);
      assert.equal(await db.room.count({ where: { hotelId } }), 0);

      body(await save(session.id, 'MODULES', { modules: ['housekeeping'] }));
      body(await call('POST', `/setup/sessions/${session.id}/complete`));
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId } });
      assert.deepEqual(subscription.extraModules, []);
      assert.equal(await db.eventLog.count({ where: { hotelId, name: 'license.changed' } }), 0);
    });

    it('platform kurulumu (grantModules) seçilen modülleri lisansa ekler ve olay yayınlar', async () => {
      const session = await start();
      await saveAll(session.id, { modules: ['housekeeping', 'kbs'] });
      const done = await service.completeSession({ email: 'platform@test.local' }, hotelId, session.id, { grantModules: true });
      assert.deepEqual(done.modules, ['housekeeping', 'kbs']);
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId } });
      assert.equal(subscription.packageId, null);
      assert.deepEqual([...subscription.extraModules].sort(), ['housekeeping', 'kbs']);
      assert.equal(subscription.updatedBy, 'platform@test.local');
      assert.equal((await db.eventLog.findFirst({ where: { hotelId, name: 'license.changed' } })).payload.reason, 'SUBSCRIPTION_CHANGED');
      assert.equal((await db.eventLog.findFirst({ where: { hotelId, name: 'setup.completed' } })).payload.modulesGranted, true);
    });

    it('modül adımı atlanırsa platform kurulumu şablonun önerdiği modülleri verir', async () => {
      const session = await start();
      body(await save(session.id, 'TYPE', { templateKey: 'BOUTIQUE' }));
      body(await save(session.id, 'HOTEL', HOTEL_STEP));
      body(await save(session.id, 'ROOMS', ROOMS_STEP));
      const done = await service.completeSession({ email: 'platform@test.local' }, hotelId, session.id, { grantModules: true });
      assert.ok(done.modules.includes('channel-manager'));
      assert.equal(done.seasons, 0);
    });
  });

  describe('yetki', () => {
    it('ayar yönetme izni olmayan kullanıcı oturum başlatamaz; kimliksiz istek 401', async () => {
      assert.equal((await call('POST', '/setup/sessions', undefined, deskEmail)).statusCode, 403);
      assert.equal((await app.inject({ method: 'GET', url: '/setup' })).statusCode, 401);
    });

    it('başka otelin oturumuna dokunulamaz', async () => {
      const session = await start();
      const otherId = (await db.hotel.create({ data: { name: 'Öteki', code: `O${randomUUID().slice(0, 5).toUpperCase()}` } })).id;
      const otherEmail = `other-${randomUUID().slice(0, 5)}@test.local`;
      await db.user.create({ data: { hotelId: otherId, email: otherEmail, name: 'Öteki Yönetici', role: 'ADMIN', passwordHash: await (await import('bcryptjs')).default.hash(PASSWORD, 4) } });
      const response = await call('PUT', `/setup/sessions/${session.id}/steps/TYPE`, { data: { templateKey: 'CITY' } }, otherEmail);
      assert.equal(response.statusCode, 404);
    });
  });
});
