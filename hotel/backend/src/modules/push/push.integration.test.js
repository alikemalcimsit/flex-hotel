import assert from 'node:assert/strict';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import bcrypt from 'bcryptjs';

/**
 * Telefona anlık bildirim uçtan uca (modül 73) — gerçek PostgreSQL gerektirir; bildirim servisine istek gitmez. Sınanan: uyarı
 * yalnız görmeye yetkili ve oturumu açık kişinin telefonuna gider; oturum kapanınca, telefon el değiştirince ve cihaz kaydı
 * düşünce gitmez; başarısız gönderim yeniden denenir.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const MINUTE = 60_000;

/** Tarayıcının ürettiği türden cihaz kaydı. */
function device(name) {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: pair.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } };
}

describe('anlık bildirim (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let sessions, push, keys, write, raiseStaffAlert;
  let hotelId, people;
  /** @type {Array<{ endpoint: string, headers: any }>} */ let sent;
  /** @type {(endpoint: string) => { status: number, headers?: any }} */ let answer;

  before(async () => {
    Object.assign(process.env, { DATABASE_URL: TEST_DB, AUTH_RATE_LIMIT_MAX: '10000', SETTINGS_SECRET_KEY: randomBytes(32).toString('base64'), PANEL_URL: 'https://panel.ornek.test' });
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    sessions = await import('../../lib/sessions.js');
    push = await import('./dispatcher.js');
    keys = await import('./keys.js');
    write = (await import('../../lib/write.js')).writeWithEvents;
    ({ raiseStaffAlert } = await import('../notifications/staff-alerts.js'));
    const { buildApp } = await import('../../app.js');
    app = await buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
    await resetDatabase(db);
  });

  after(async () => {
    mock.restoreAll();
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await db.$transaction([
      db.eventLog.deleteMany(), db.staffAlert.deleteMany(), db.staffAlertState.deleteMany(), db.userSession.deleteMany(), db.refreshToken.deleteMany(),
      db.userHotel.deleteMany(), db.user.deleteMany(), db.serverKey.deleteMany(),
    ]);
    sessions.clearSessionCache();
    keys.clearPushSigner();
    sent = [];
    answer = () => ({ status: 201 });
    mock.restoreAll();
    mock.method(globalThis, 'fetch', async (endpoint, { headers }) => {
      sent.push({ endpoint: String(endpoint).split('/').at(-1), headers });
      const { status, headers: extra } = answer(String(endpoint));
      return new Response(null, { status, headers: extra });
    });
    const hotel = await db.hotel.create({ data: { name: 'Liman Otel', code: `P-${randomUUID().slice(0, 8)}` } });
    hotelId = hotel.id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const add = (key, role) => db.user.create({ data: { hotelId, email: `${key}@otel.test`, name: key, role, passwordHash } });
    people = { admin: await add('admin', 'ADMIN'), desk: await add('desk', 'FRONT_DESK'), clean: await add('clean', 'HOUSEKEEPING') };
  });

  const call = (method, url, { token, body } = {}) => app.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const data = (response) => {
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const login = async (key) => data(await call('POST', '/auth/login', { body: { email: `${key}@otel.test`, password: PASSWORD } }));
  /** Kişi telefonundan girer ve bildirimi açar. */
  async function phone(key, name = key, preferences = null) {
    const session = await login(key);
    const token = session.accessToken;
    data(await call('PUT', '/push/subscription', { token, body: device(name) }));
    if (preferences) data(await call('PUT', '/push/preferences', { token, body: { level: 'IMPORTANT', quietFrom: null, quietTo: null, urgentInQuiet: true, hideDetails: false, ...preferences } }));
    return { ...session, token };
  }
  const raise = (extra = {}) =>
    write((tx, stage) => raiseStaffAlert(tx, stage, { hotelId, kind: 'URGENT_REQUEST', severity: 'CRITICAL', title: 'Acil istek: şofben', permission: 'requests.manage', ...extra }));
  /** Uyarı açılır, gönderici bir tur döner; bildirimin gittiği telefonlar. */
  async function pushed(extra) {
    sent = [];
    await raise(extra);
    await push.dispatchDuePushes();
    return sent.map((item) => item.endpoint).sort();
  }

  describe('kime gider', () => {
    it('yalnız uyarıyı görmeye yetkili ve bildirimi açmış kişinin telefonuna; kişiye özel uyarı yalnız ona', async () => {
      await phone('admin');
      await phone('desk');
      await phone('clean');
      assert.deepEqual(await pushed({ permission: 'users.manage' }), ['admin']);
      assert.deepEqual(await pushed({ permission: null, userId: people.clean.id }), ['clean']);
    });

    it('aynı kişinin iki telefonu da alır; başka otelin uyarısı gelmez', async () => {
      await phone('admin', 'telefon');
      await phone('admin', 'tablet');
      assert.deepEqual(await pushed({ permission: 'users.manage' }), ['tablet', 'telefon']);
      const other = await db.hotel.create({ data: { name: 'Öteki', code: `O-${randomUUID().slice(0, 8)}` } });
      assert.deepEqual(await pushed({ hotelId: other.id, permission: 'users.manage' }), []);
    });

    it('zincirde öteki otelin uyarısı o oteldeki role göre gelir', async () => {
      const other = await db.hotel.create({ data: { name: 'Öteki', code: `O-${randomUUID().slice(0, 8)}` } });
      await db.userHotel.create({ data: { userId: people.desk.id, hotelId: other.id, role: 'ADMIN', createdBy: 'x' } });
      await phone('desk');
      assert.deepEqual(await pushed({ hotelId: other.id, permission: 'users.manage' }), ['desk']);
      assert.deepEqual(await pushed({ permission: 'users.manage' }), [], 'kendi otelinde resepsiyonist');
    });

    it('tercihler: genel bilgi uyarısı varsayılanda gelmez, "hepsi" deyince gelir; zilde kapatılan tür gelmez', async () => {
      const { token } = await phone('admin');
      const info = { kind: 'GUEST_MESSAGE', severity: 'INFO', permission: 'messages.view' };
      assert.deepEqual(await pushed(info), []);
      data(await call('PUT', '/push/preferences', { token, body: { level: 'ALL', quietFrom: null, quietTo: null, urgentInQuiet: true, hideDetails: true } }));
      assert.deepEqual(await pushed(info), ['admin']);
      data(await call('PUT', '/staff-alerts/preferences', { token, body: { mutedKinds: ['GUEST_MESSAGE'] } }));
      assert.deepEqual(await pushed(info), []);
      assert.equal(data(await call('GET', '/push', { token })).preferences.hideDetails, true, 'zil tercihi telefon tercihini silmez');
    });
  });

  describe('telefon kimin', () => {
    it('çıkış yapan, oturumu kapatılan ve pasife alınan kişinin telefonuna gitmez', async () => {
      const first = await phone('admin');
      data(await call('POST', '/auth/logout', { body: { refreshToken: first.refreshToken } }));
      assert.equal(await db.pushSubscription.count(), 0);
      const second = await phone('admin');
      const other = await login('admin');
      const list = data(await call('GET', '/auth/sessions', { token: other.accessToken })).items;
      assert.deepEqual(list.map(({ isCurrent, hasPush }) => [isCurrent, hasPush]), [[true, false], [false, true]]);
      data(await call('DELETE', `/auth/sessions/${list[1].id}`, { token: other.accessToken }));
      assert.deepEqual(await pushed({ permission: 'users.manage' }), []);
      assert.equal((await call('GET', '/push', { token: second.token })).statusCode, 401);
      await phone('desk');
      await db.user.update({ where: { id: people.desk.id }, data: { isActive: false } });
      assert.deepEqual(await pushed({ permission: null, userId: people.desk.id }), []);
    });

    it('aynı telefonda başka biri girince öncekinin uyarıları gelmez', async () => {
      const shared = device('ortak');
      const [admin, desk] = [await login('admin'), await login('desk')];
      data(await call('PUT', '/push/subscription', { token: admin.accessToken, body: shared }));
      data(await call('PUT', '/push/subscription', { token: desk.accessToken, body: shared }));
      assert.deepEqual((await db.pushSubscription.findMany()).map((row) => row.userId), [people.desk.id]);
      assert.deepEqual(await pushed({ permission: 'users.manage' }), []);
    });

    it('uygulama her açılışta kaydını tazeler: aynı kayıt değişmez, yenilenen adres eskisinin yerine geçer', async () => {
      const { accessToken: token } = await login('admin');
      const first = device('bir');
      data(await call('PUT', '/push/subscription', { token, body: first }));
      const { id } = await db.pushSubscription.findFirst();
      data(await call('PUT', '/push/subscription', { token, body: first }));
      assert.equal((await db.pushSubscription.findFirst()).id, id);
      data(await call('PUT', '/push/subscription', { token, body: device('iki') }));
      assert.deepEqual((await db.pushSubscription.findMany()).map((row) => row.endpoint.split('/').at(-1)), ['iki']);
      const parallel = await Promise.all([device('uc'), device('dort')].map((body) => call('PUT', '/push/subscription', { token, body })));
      assert.deepEqual(parallel.map((response) => response.statusCode), [200, 200]);
      assert.equal(await db.pushSubscription.count(), 1);
    });

    it('bilinmeyen bildirim servisi ve bozuk istek kabul edilmez', async () => {
      const { accessToken: token } = await login('admin');
      const refused = { 'https://127.0.0.1/x': 422, 'https://saldirgan.test/x': 422, 'http://fcm.googleapis.com/x': 400 };
      for (const [endpoint, status] of Object.entries(refused)) {
        assert.equal((await call('PUT', '/push/subscription', { token, body: { ...device('x'), endpoint } })).statusCode, status, endpoint);
      }
      assert.equal((await call('PUT', '/push/subscription', { body: device('x') })).statusCode, 401);
      assert.equal(sent.length, 0);
    });
  });

  describe('gönderim', () => {
    it('aynı uyarı yeniden tetiklenince yeniden, aynı tetiklenme iki kez işlenirse bir kez gider', async () => {
      await phone('admin');
      const repeated = { permission: 'users.manage', dedupeKey: 'ayni-konu' };
      assert.equal((await pushed(repeated)).length, 1);
      assert.equal((await pushed(repeated)).length, 1);
      sent = [];
      const { id } = await db.staffAlert.findFirst();
      assert.equal(await push.enqueueAlertPushes(id), 0);
      await push.dispatchDuePushes();
      assert.equal(sent.length, 0);
    });

    it('servis yoğunsa beklenip yeniden denenir, hak bitince durur', async () => {
      await phone('admin');
      answer = () => ({ status: 503 });
      await pushed({ permission: 'users.manage' });
      const start = Date.now();
      assert.deepEqual(await push.dispatchDuePushes(new Date(start + 10_000)), {}, 'beklemeden denenmez');
      answer = () => ({ status: 201 });
      assert.deepEqual(await push.dispatchDuePushes(new Date(start + MINUTE)), { SENT: 1 });
      answer = () => ({ status: 500 });
      await pushed({ permission: 'users.manage' });
      let last;
      for (const minutes of [1, 5, 20]) last = await push.dispatchDuePushes(new Date(Date.now() + minutes * MINUTE));
      assert.deepEqual(last, { FAILED: 1 });
      assert.deepEqual(await push.dispatchDuePushes(new Date(Date.now() + 60 * MINUTE)), {});
    });

    it('bildirimi kapatan telefonun kaydı silinir, ötekiler etkilenmez', async () => {
      await phone('admin', 'kapali');
      await phone('admin', 'acik');
      answer = (endpoint) => ({ status: endpoint.endsWith('kapali') ? 410 : 201 });
      assert.equal((await pushed({ permission: 'users.manage' })).length, 2);
      const start = Date.now();
      assert.deepEqual(await push.dispatchDuePushes(new Date(start + 3 * MINUTE)), { RETRY: 1 });
      assert.equal(await db.pushSubscription.count(), 2, 'iki "yok" cevabı yetmez');
      assert.deepEqual(await push.dispatchDuePushes(new Date(start + 20 * MINUTE)), { GONE: 1 });
      assert.deepEqual(await pushed({ permission: 'users.manage' }), ['acik']);
    });

    it('kapatılıp hemen açılan bildirim: geçici "yok" cevabı kaydı silmez, uyarı sonra ulaşır', async () => {
      const { token } = await phone('admin');
      answer = () => ({ status: 410 });
      await pushed({ permission: 'users.manage' });
      answer = () => ({ status: 201 });
      assert.deepEqual(await push.dispatchDuePushes(new Date(Date.now() + 3 * MINUTE)), { SENT: 1 });
      let calls = 0;
      answer = () => ({ status: (calls += 1) === 1 ? 410 : 201 });
      assert.deepEqual(data(await call('POST', '/push/test', { token })), { sent: true });
      assert.equal(calls, 2);
    });

    it('iki gönderici aynı bildirimi iki kez göndermez; yarıda kalan gönderim sonra tamamlanır', async () => {
      for (const name of ['a', 'b', 'c', 'd']) await phone('admin', name);
      await raise({ permission: 'users.manage' });
      await Promise.all([push.dispatchDuePushes(), push.dispatchDuePushes(), push.dispatchDuePushes()]);
      assert.deepEqual(sent.map((item) => item.endpoint).sort(), ['a', 'b', 'c', 'd']);
      await raise({ permission: 'users.manage' });
      await db.pushDelivery.updateMany({ where: { status: 'PENDING' }, data: { status: 'SENDING', lockedAt: new Date() } });
      assert.deepEqual(await push.dispatchDuePushes(), {});
      assert.deepEqual(await push.dispatchDuePushes(new Date(Date.now() + 3 * MINUTE)), { SENT: 4 });
    });

    it('saatler önceki uyarı telefona düşmez; eski gönderim kayıtları silinir', async () => {
      await phone('admin');
      await pushed({ permission: 'users.manage' });
      const { id } = await db.staffAlert.findFirst();
      await db.pushDelivery.deleteMany();
      await db.staffAlert.update({ where: { id }, data: { occurredAt: new Date(Date.now() - 5 * 60 * MINUTE) } });
      assert.equal(await push.enqueueAlertPushes(id), 0);
      await pushed({ permission: 'users.manage' });
      assert.equal(await push.purgePushDeliveries(), 0);
      assert.equal(await push.purgePushDeliveries(new Date(Date.now() + 8 * 24 * 60 * MINUTE)), 1);
    });
  });

  describe('anahtar ve deneme bildirimi', () => {
    it('sunucu anahtarını kendisi üretir, şifreli saklar; şifreleme anahtarı değişince yenisini üretir', async () => {
      const { token } = await phone('admin');
      const { publicKey, available } = data(await call('GET', '/push', { token }));
      assert.ok(available);
      const row = await db.serverKey.findFirst();
      assert.equal(row.publicKey, publicKey);
      assert.match(row.sealedPrivateKey, /^v1:/);
      keys.clearPushSigner();
      assert.equal((await keys.pushSigner()).publicKey, publicKey, 'yeniden başlayan sunucu aynı anahtarı okur');
      const before = process.env.SETTINGS_SECRET_KEY;
      process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
      keys.clearPushSigner();
      const [one, two] = await Promise.all([keys.pushSigner(), keys.pushSigner()]);
      assert.notEqual(one.publicKey, publicKey);
      assert.equal(one.publicKey, two.publicKey);
      process.env.SETTINGS_SECRET_KEY = before;
    });

    it('şifreleme anahtarı olmayan sunucuda ekran "kurulu değil" der, uyarı yine zile düşer', async () => {
      const { accessToken: token } = await login('admin');
      const before = process.env.SETTINGS_SECRET_KEY;
      delete process.env.SETTINGS_SECRET_KEY;
      try {
        const state = data(await call('GET', '/push', { token }));
        assert.deepEqual([state.available, state.publicKey], [false, null]);
        assert.equal((await call('PUT', '/push/subscription', { token, body: device('x') })).json().code, 'PUSH_UNAVAILABLE');
        await raise({ permission: 'users.manage' });
        assert.deepEqual(await push.dispatchDuePushes(), {});
      } finally {
        process.env.SETTINGS_SECRET_KEY = before;
      }
      assert.equal(await db.staffAlert.count(), 1);
    });

    it('deneme bildirimi bu telefona gider; izin düşmüşse kayıt silinir ve söylenir', async () => {
      const { token } = await phone('admin');
      sent = [];
      assert.deepEqual(data(await call('POST', '/push/test', { token })), { sent: true });
      assert.equal(sent.length, 1);
      answer = () => ({ status: 503 });
      assert.equal((await call('POST', '/push/test', { token })).json().code, 'PUSH_FAILED');
      answer = () => ({ status: 410 });
      assert.equal((await call('POST', '/push/test', { token })).json().code, 'PUSH_GONE');
      assert.equal((await call('POST', '/push/test', { token })).statusCode, 404);
    });
  });

  it('bildirimden açılan uyarı: yetkisi olan görür, olmayan "bulunamadı" alır', async () => {
    const [admin, clean] = [await login('admin'), await login('clean')];
    const id = await raise({ permission: 'users.manage', link: '/istekler' });
    const alert = data(await call('GET', `/staff-alerts/${id}`, { token: admin.accessToken }));
    assert.deepEqual([alert.title, alert.link, alert.personal, 'userId' in alert], ['Acil istek: şofben', '/istekler', false, false]);
    assert.equal((await call('GET', `/staff-alerts/${id}`, { token: clean.accessToken })).statusCode, 404);
  });
});
