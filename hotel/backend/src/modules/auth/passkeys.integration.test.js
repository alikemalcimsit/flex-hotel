import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { createAuthenticator } from '../../test-support/authenticator.js';

/**
 * Yüz / parmak iziyle giriş ve uygulama kilidi uçtan uca (modül 73) — gerçek PostgreSQL gerektirir. Telefonun yerine yazılım cihazı
 * geçer; iddialar HTTP katmanındadır.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const PANEL = 'https://panel.ornek.test';
const SITE = { origin: PANEL, rpId: 'panel.ornek.test' };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';

describe('yüz / parmak iziyle giriş (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let sessions;
  let hotelId, people;

  before(async () => {
    Object.assign(process.env, { DATABASE_URL: TEST_DB, AUTH_RATE_LIMIT_MAX: '10000', AUTH_REFRESH_RATE_LIMIT_MAX: '10000', SETTINGS_SECRET_KEY: randomBytes(32).toString('base64'), PANEL_URL: PANEL });
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    sessions = await import('../../lib/sessions.js');
    const { buildApp } = await import('../../app.js');
    app = await buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
    await resetDatabase(db);
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    process.env.PANEL_URL = PANEL;
    await db.$transaction([
      db.eventLog.deleteMany(), db.auditLog.deleteMany(), db.staffAlert.deleteMany(), db.loginThrottle.deleteMany(), db.passkeyChallengeUse.deleteMany(), db.userSession.deleteMany(),
      db.refreshToken.deleteMany(), db.userTwoFactor.deleteMany(), db.userHotel.deleteMany(), db.user.deleteMany(),
    ]);
    sessions.clearSessionCache();
    const hotel = await db.hotel.create({ data: { name: 'Fener Otel', code: `F-${randomUUID().slice(0, 8)}` } });
    hotelId = hotel.id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const add = (key, role) => db.user.create({ data: { hotelId, email: `${key}@fener.test`, name: key, role, passwordHash } });
    people = { admin: await add('admin', 'ADMIN'), desk: await add('desk', 'FRONT_DESK'), clean: await add('clean', 'HOUSEKEEPING') };
  });

  const call = (method, url, { token, body } = {}) => app.inject({ method, url, payload: body, headers: { 'user-agent': IPHONE, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const ok = (response) => {
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const refused = (response, status, code) => assert.deepEqual([response.statusCode, response.json().code], [status, code], response.body);
  const signIn = async (user, password = PASSWORD) => ok(await call('POST', '/auth/login', { body: { email: user.email, password } }));
  const refresh = (session) => call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } });
  const ask = async () => ok(await call('POST', '/auth/passkeys/challenge'));
  const signed = async (device, overrides) => {
    const { challenge, challengeToken } = await ask();
    return { challengeToken, credential: device.get(challenge, overrides) };
  };
  const enrol = async (session, { device = createAuthenticator(SITE), lockMinutes = null } = {}) => {
    const { options, challengeToken } = ok(await call('POST', '/auth/passkeys/options', { token: session.accessToken }));
    const result = ok(await call('POST', '/auth/passkeys', { token: session.accessToken, body: { challengeToken, credential: device.create(options.challenge), lockMinutes } }));
    return { device, passkey: result.passkey, options };
  };
  const loginWith = async (device, body = {}) => call('POST', '/auth/login/passkey', { body: { ...(await signed(device)), ...body } });
  const passkeysOf = (user) => db.userPasskey.count({ where: { userId: user.id } });
  const lastSeen = (session, minutesAgo) => db.userSession.update({ where: { id: session.security.sessionId }, data: { lastSeenAt: new Date(Date.now() - minutesAgo * MINUTE) } });

  describe('cihaz ekleme', () => {
    it('eklenen cihaz şifresiz girer; oturuma bağlanır, iz ve haber bırakır', async () => {
      const session = await signIn(people.desk);
      assert.equal(session.security.passkey, null);
      const { device, passkey, options } = await enrol(session);
      assert.equal(options.rp.id, SITE.rpId);
      assert.equal(options.authenticatorSelection.userVerification, 'required');
      assert.deepEqual(options.excludeCredentials, []);

      const next = ok(await loginWith(device));
      assert.equal(next.user.id, people.desk.id);
      assert.deepEqual(next.security.passkey, { id: passkey.id, credentialId: device.id });
      assert.equal(ok(await call('GET', '/auth/me', { token: next.accessToken })).user.email, people.desk.email);

      const login = await db.eventLog.findFirst({ where: { name: 'security.login.succeeded', payload: { path: ['method'], equals: 'PASSKEY' } } });
      assert.equal(login.payload.userId, people.desk.id);
      assert.ok(await db.eventLog.findFirst({ where: { name: 'security.passkey.changed', payload: { path: ['change'], equals: 'ADDED' } } }));
      assert.ok(await db.auditLog.findFirst({ where: { entityId: people.desk.id, entity: 'User' } }));
      const alert = await db.staffAlert.findFirst({ where: { userId: people.desk.id } });
      assert.match(alert.title, /yeni bir cihaz/);

      const { items, isAvailable } = ok(await call('GET', '/auth/passkeys', { token: session.accessToken }));
      assert.equal(isAvailable, true);
      assert.deepEqual(items.map(({ device: name, isCurrent, isSynced }) => ({ name, isCurrent, isSynced })), [{ name: 'Safari · iPhone', isCurrent: true, isSynced: true }]);
      assert.ok(ok(await call('GET', '/auth/sessions', { token: session.accessToken })).items.every((row) => row.hasPasskey));
    });

    it('şifre az önce yazılmadıysa sorulur; kurulum süresi bitmiş kişi önce iki adımlı girişi kurar', async () => {
      const session = await signIn(people.desk);
      await db.userSession.updateMany({ data: { reauthAt: new Date(Date.now() - 11 * MINUTE) } });
      refused(await call('POST', '/auth/passkeys/options', { token: session.accessToken }), 403, 'REAUTH_REQUIRED');

      await db.user.update({ where: { id: people.admin.id }, data: { twoFactorGraceUntil: new Date(Date.now() - DAY) } });
      const limited = await signIn(people.admin);
      assert.equal(limited.security.twoFactor.setupRequired, true);
      assert.equal((await call('POST', '/auth/passkeys/options', { token: limited.accessToken })).statusCode, 403);
    });

    it('başkasının sorusu, giriş sorusu ve ikinci kullanım kabul edilmez; aynı cihaz iki kez eklenmez', async () => {
      const [desk, clean] = [await signIn(people.desk), await signIn(people.clean)];
      const device = createAuthenticator(SITE);
      const { options, challengeToken } = ok(await call('POST', '/auth/passkeys/options', { token: desk.accessToken }));
      const body = { challengeToken, credential: device.create(options.challenge) };
      refused(await call('POST', '/auth/passkeys', { token: clean.accessToken, body }), 422, 'PASSKEY_REJECTED');
      const loginQuestion = await ask();
      refused(await call('POST', '/auth/passkeys', { token: desk.accessToken, body: { challengeToken: loginQuestion.challengeToken, credential: device.create(loginQuestion.challenge) } }), 422, 'PASSKEY_REJECTED');
      ok(await call('POST', '/auth/passkeys', { token: desk.accessToken, body }));
      refused(await call('POST', '/auth/passkeys', { token: desk.accessToken, body }), 422, 'PASSKEY_REJECTED');
      const again = ok(await call('POST', '/auth/passkeys/options', { token: clean.accessToken }));
      refused(await call('POST', '/auth/passkeys', { token: clean.accessToken, body: { challengeToken: again.challengeToken, credential: device.create(again.options.challenge) } }), 409, 'PASSKEY_EXISTS');
      assert.equal(await passkeysOf(people.clean), 0);
    });

    it('sınır aynı anda gelen iki istekte de aşılmaz', async () => {
      const session = await signIn(people.desk);
      await db.userPasskey.createMany({ data: Array.from({ length: 19 }, (_, index) => ({ userId: people.desk.id, credentialId: `eski-${index}`, publicKey: Buffer.from('x') })) });
      const ready = await Promise.all([1, 2].map(async () => {
        const { options, challengeToken } = ok(await call('POST', '/auth/passkeys/options', { token: session.accessToken }));
        return { challengeToken, credential: createAuthenticator(SITE).create(options.challenge) };
      }));
      const statuses = (await Promise.all(ready.map((body) => call('POST', '/auth/passkeys', { token: session.accessToken, body })))).map((response) => response.statusCode);
      assert.deepEqual(statuses.sort(), [200, 409]);
      assert.equal(await passkeysOf(people.desk), 20);
      refused(await call('POST', '/auth/passkeys/options', { token: session.accessToken }), 409, 'PASSKEY_LIMIT');
    });

    it('panelin adresi tanımsız canlı sunucuda kapalıdır', async () => {
      const session = await signIn(people.desk);
      const mode = process.env.NODE_ENV;
      delete process.env.PANEL_URL;
      process.env.NODE_ENV = 'production';
      try {
        refused(await call('POST', '/auth/passkeys/challenge'), 409, 'PASSKEY_NOT_CONFIGURED');
        assert.equal(ok(await call('GET', '/auth/passkeys', { token: session.accessToken })).isAvailable, false);
      } finally {
        if (mode === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = mode;
      }
    });
  });

  describe('giriş', () => {
    it('aynı imza ikinci kez, aynı anda da geçmez', async () => {
      const { device } = await enrol(await signIn(people.desk));
      const body = await signed(device);
      const statuses = (await Promise.all([1, 2, 3].map(() => call('POST', '/auth/login/passkey', { body })))).map((response) => response.statusCode);
      assert.deepEqual(statuses.sort(), [200, 422, 422]);
      refused(await call('POST', '/auth/login/passkey', { body }), 422, 'PASSKEY_REJECTED');
    });

    it('sahte sayfadan, kişiyi doğrulamadan ya da tanınmayan cihazdan gelen imza geçmez', async () => {
      const { device } = await enrol(await signIn(people.desk));
      refused(await call('POST', '/auth/login/passkey', { body: await signed(device, { clientData: { origin: 'https://panel-ornek.test' } }) }), 422, 'PASSKEY_REJECTED');
      refused(await call('POST', '/auth/login/passkey', { body: await signed(device, { flags: 0x01 }) }), 422, 'PASSKEY_REJECTED');
      refused(await loginWith(createAuthenticator(SITE)), 422, 'PASSKEY_UNKNOWN');
      const { challenge } = await ask();
      refused(await call('POST', '/auth/login/passkey', { body: { challengeToken: 'uydurma', credential: device.get(challenge) } }), 422, 'PASSKEY_REJECTED');
    });

    it('sayaç tutan cihazda sayaç geri giderse geçmez', async () => {
      const device = createAuthenticator({ ...SITE, type: 'RS256', counts: true });
      await enrol(await signIn(people.desk), { device });
      ok(await loginWith(device));
      ok(await loginWith(device));
      device.rewind();
      refused(await loginWith(device), 422, 'PASSKEY_REJECTED');
    });

    it('iki adımlı girişin yerini tutar: kod sorulmaz, kurulum süresi bitse de panel açılır; şifreyle girişte kural sürer', async () => {
      const { device } = await enrol(await signIn(people.admin));
      await db.user.update({ where: { id: people.admin.id }, data: { twoFactorGraceUntil: new Date(Date.now() - DAY) } });
      const session = ok(await loginWith(device));
      assert.equal(session.security.twoFactor.setupRequired, false);
      assert.ok(session.permissions.length > 0);
      assert.equal(ok(await refresh(session)).security.twoFactor.setupRequired, false);
      assert.equal((await signIn(people.admin)).security.twoFactor.setupRequired, true);
      await db.userTwoFactor.create({ data: { userId: people.admin.id, secret: 'x', enabledAt: new Date() } });
      assert.equal(ok(await loginWith(device)).twoFactorRequired, undefined);
      assert.equal((await signIn(people.admin)).twoFactorRequired, true);
    });

    it('pasif kişi giremez; süresi dolmuş demo otelinde kapalıdır', async () => {
      const { device } = await enrol(await signIn(people.desk));
      await db.user.update({ where: { id: people.desk.id }, data: { isActive: false } });
      refused(await loginWith(device), 422, 'PASSKEY_UNKNOWN');
      await db.user.update({ where: { id: people.desk.id }, data: { isActive: true } });
      await db.hotel.update({ where: { id: hotelId }, data: { isDemo: true, demoExpiresAt: new Date(Date.now() - DAY) } });
      (await import('../demo/guard.js')).invalidateDemoState(hotelId);
      refused(await loginWith(device), 403, 'DEMO_EXPIRED');
    });
  });

  describe('uygulama kilidi', () => {
    it('süre geçince oturum yenilenmez; yüzle ya da şifreyle açılır, oturum aynı kalır', async () => {
      const session = await signIn(people.desk);
      const { device } = await enrol(session, { lockMinutes: 5 });
      await lastSeen(session, 20);
      const active = ok(await refresh(session));
      assert.equal(active.security.lockMinutes, 5);

      await lastSeen(active, 22);
      refused(await refresh(active), 423, 'SESSION_LOCKED');
      const opened = ok(await call('POST', '/auth/unlock', { body: { refreshToken: active.refreshToken, ...(await signed(device)) } }));
      assert.equal(opened.security.sessionId, session.security.sessionId);
      assert.equal(opened.security.lockMinutes, 5);

      await lastSeen(opened, 60);
      refused(await refresh(opened), 423, 'SESSION_LOCKED');
      const wrong = await call('POST', '/auth/unlock', { body: { refreshToken: opened.refreshToken, password: 'yanlis' } });
      assert.equal(wrong.statusCode, 422);
      assert.ok(wrong.json().fields.password);
      const byPassword = ok(await call('POST', '/auth/unlock', { body: { refreshToken: opened.refreshToken, password: PASSWORD } }));
      assert.equal(byPassword.security.passkey.credentialId, device.id);
      ok(await refresh(byPassword));
    });

    it('başka kişinin cihazı açamaz; şifre denemesi kilitlenir', async () => {
      const [desk, clean] = [await signIn(people.desk), await signIn(people.clean)];
      await enrol(desk, { lockMinutes: 1 });
      const { device: other } = await enrol(clean);
      refused(await call('POST', '/auth/unlock', { body: { refreshToken: desk.refreshToken, ...(await signed(other)) } }), 422, 'PASSKEY_UNKNOWN');
      let last;
      for (let attempt = 0; attempt < 6; attempt += 1) last = await call('POST', '/auth/unlock', { body: { refreshToken: desk.refreshToken, password: 'yanlis' } });
      refused(last, 429, 'LOGIN_LOCKED');
    });

    it('kapatılmış oturum kilit ekranından açılamaz', async () => {
      const session = await signIn(people.desk);
      const { device } = await enrol(session, { lockMinutes: 5 });
      ok(await call('POST', '/auth/logout', { body: { refreshToken: session.refreshToken } }));
      assert.equal((await call('POST', '/auth/unlock', { body: { refreshToken: session.refreshToken, ...(await signed(device)) } })).statusCode, 401);
    });

    it('kilidi değiştirmek yeni doğrulama ister; cihaz bağlı değilse kurulamaz, listede olmayan süre reddedilir', async () => {
      const session = await signIn(people.desk);
      const set = (minutes) => call('PATCH', '/auth/app-lock', { token: session.accessToken, body: { minutes } });
      refused(await set(5), 409, 'PASSKEY_MISSING');
      const { device } = await enrol(session);
      assert.deepEqual(ok(await set(15)), { lockMinutes: 15 });
      assert.equal((await set(7)).statusCode, 400);
      await db.userSession.updateMany({ data: { reauthAt: new Date(Date.now() - 11 * MINUTE) } });
      refused(await set(null), 403, 'REAUTH_REQUIRED');
      ok(await call('POST', '/auth/reauthenticate/passkey', { token: session.accessToken, body: await signed(device) }));
      assert.equal((await db.userSession.findUnique({ where: { id: session.security.sessionId } })).lockMinutes, 15);
      assert.deepEqual(ok(await set(null)), { lockMinutes: null });
    });

    it('iCloud ile gelen anahtar öteki cihazda doğrulanınca o oturuma bağlanır', async () => {
      const { device } = await enrol(await signIn(people.desk));
      const tablet = await signIn(people.desk);
      const linked = ok(await call('POST', '/auth/reauthenticate/passkey', { token: tablet.accessToken, body: { ...(await signed(device)), lockMinutes: 15 } }));
      assert.deepEqual([linked.passkey.credentialId, linked.lockMinutes], [device.id, 15]);
      const next = ok(await refresh(tablet));
      assert.equal(next.security.passkey.credentialId, device.id);
      assert.equal(next.security.lockMinutes, 15);
    });
  });

  describe('kaydın silinmesi', () => {
    it('kendi çıkışında kayıt durur, uzaktan kapatılınca silinir', async () => {
      const phone = await signIn(people.desk);
      const { device } = await enrol(phone, { lockMinutes: 5 });
      ok(await call('POST', '/auth/logout', { body: { refreshToken: phone.refreshToken } }));
      const back = ok(await loginWith(device, { lockMinutes: 5 }));
      assert.equal(back.security.lockMinutes, 5);

      const computer = await signIn(people.desk);
      const { device: laptop } = await enrol(computer);
      ok(await call('DELETE', `/auth/sessions/${back.security.sessionId}`, { token: computer.accessToken }));
      refused(await loginWith(device), 422, 'PASSKEY_UNKNOWN');
      ok(await loginWith(laptop));
    });

    it('şifre değişince yalnız bu cihazınki kalır; yönetici kapatınca, iki adımlı giriş sıfırlanınca hepsi gider', async () => {
      const [phone, computer] = [await signIn(people.desk), await signIn(people.desk)];
      const { device } = await enrol(phone);
      const { device: laptop } = await enrol(computer);
      // Çıkış yapılmış (oturumu olmayan) cihaz da sayılır.
      ok(await call('POST', '/auth/logout', { body: { refreshToken: phone.refreshToken } }));
      ok(await call('POST', '/auth/password', { token: computer.accessToken, body: { currentPassword: PASSWORD, newPassword: 'Deniz-Kabugu-77' } }));
      refused(await loginWith(device), 422, 'PASSKEY_UNKNOWN');
      ok(await loginWith(laptop));

      const admin = await signIn(people.admin);
      ok(await call('DELETE', `/users/${people.desk.id}/sessions`, { token: admin.accessToken }));
      assert.equal(await passkeysOf(people.desk), 0);

      await enrol(await signIn(people.clean));
      await db.userTwoFactor.create({ data: { userId: people.clean.id, secret: 'x', enabledAt: new Date() } });
      ok(await call('POST', `/users/${people.clean.id}/reset-two-factor`, { token: admin.accessToken }));
      assert.equal(await passkeysOf(people.clean), 0);
    });

    it('kişi cihazını kaldırır: yeni doğrulama ister, kilit kalkar; başkasının cihazına dokunamaz', async () => {
      const session = await signIn(people.desk);
      const { device, passkey } = await enrol(session, { lockMinutes: 1 });
      const { passkey: other } = await enrol(await signIn(people.clean));
      assert.equal((await call('DELETE', `/auth/passkeys/${other.id}`, { token: session.accessToken })).statusCode, 404);
      await db.userSession.updateMany({ data: { reauthAt: new Date(Date.now() - 11 * MINUTE) } });
      refused(await call('DELETE', `/auth/passkeys/${passkey.id}`, { token: session.accessToken }), 403, 'REAUTH_REQUIRED');
      ok(await call('POST', '/auth/reauthenticate', { token: session.accessToken, body: { password: PASSWORD } }));
      ok(await call('DELETE', `/auth/passkeys/${passkey.id}`, { token: session.accessToken }));
      refused(await loginWith(device), 422, 'PASSKEY_UNKNOWN');
      await lastSeen(session, 60);
      const next = ok(await refresh(session));
      assert.deepEqual([next.security.passkey, next.security.lockMinutes], [null, null]);
    });

    it('başka cihaz kaldırılınca oradaki oturum da kapanır; kaldıran cihaz açık kalır', async () => {
      const phone = await signIn(people.desk);
      const { device, passkey } = await enrol(phone, { lockMinutes: 5 });
      const tablet = await signIn(people.desk);
      ok(await call('POST', '/auth/reauthenticate/passkey', { token: tablet.accessToken, body: await signed(device) }));
      const computer = await signIn(people.desk);
      ok(await call('DELETE', `/auth/passkeys/${passkey.id}`, { token: computer.accessToken }));
      for (const lost of [phone, tablet]) {
        assert.equal((await refresh(lost)).statusCode, 401);
        assert.equal((await call('GET', '/auth/passkeys', { token: lost.accessToken })).statusCode, 401);
      }
      assert.deepEqual(ok(await call('GET', '/auth/passkeys', { token: computer.accessToken })).items, []);
      refused(await loginWith(device), 422, 'PASSKEY_UNKNOWN');
    });

    it('bakım kullanılmış soruları süresi dolunca siler', async () => {
      const { device } = await enrol(await signIn(people.desk));
      ok(await loginWith(device));
      assert.equal(await db.passkeyChallengeUse.count(), 2);
      await sessions.purgeLoginRecords();
      assert.equal(await db.passkeyChallengeUse.count(), 2);
      assert.equal((await sessions.purgeLoginRecords(new Date(Date.now() + 6 * MINUTE))).challenges, 2);
    });
  });
});
