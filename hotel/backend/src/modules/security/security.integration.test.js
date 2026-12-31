import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { totpCode, totpStep } from '../../lib/totp.js';

/**
 * Giriş güvenliği uçtan uca (modül 71) — gerçek PostgreSQL gerektirir. İddialar HTTP katmanında: iki adımlı giriş, kurulum
 * zorunluluğu, oturum kapatma, anahtar kopyalanması, hesap kilidi, hassas işlemde şifre sorusu, otelin kuralı.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const NEW_PASSWORD = 'Deniz-Kabugu-77';
const DAY_MS = 24 * 60 * 60 * 1000;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

describe('giriş güvenliği (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let sessions;
  let maintenance;
  let hotelId;
  let users;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.AUTH_REFRESH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    sessions = await import('../../lib/sessions.js');
    maintenance = sessions.purgeLoginRecords;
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
    // Bütün şemayı her testte boşaltmak dakikalar sürer; yalnız bu testin baktığı tablolar silinir (oteller birikir, zararsız).
    await db.$transaction([
      db.eventLog.deleteMany(),
      db.auditLog.deleteMany(),
      db.loginThrottle.deleteMany(),
      db.userRecoveryCode.deleteMany(),
      db.userTwoFactor.deleteMany(),
      db.userSession.deleteMany(),
      db.refreshToken.deleteMany(),
      db.userHotel.deleteMany(),
      db.user.deleteMany(),
    ]);
    sessions.clearSessionCache();
    const hotel = await db.hotel.create({ data: { name: 'Güvenlik Otel', code: `G-${randomUUID().slice(0, 8)}` } });
    hotelId = hotel.id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const create = (email, role) => db.user.create({ data: { hotelId, email, name: email.split('@')[0], role, passwordHash } });
    users = {
      admin: await create('admin@guvenlik.local', 'ADMIN'),
      second: await create('ikinci@guvenlik.local', 'ADMIN'),
      manager: await create('mudur@guvenlik.local', 'MANAGER'),
      desk: await create('resepsiyon@guvenlik.local', 'FRONT_DESK'),
    };
  });

  const call = (method, url, { token, body, agent = CHROME } = {}) =>
    app.inject({ method, url, payload: body, headers: { 'user-agent': agent, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const login = (user, password = PASSWORD) => call('POST', '/auth/login', { body: { email: user.email, password } });
  const signIn = async (user, password) => {
    const response = await login(user, password);
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const refresh = (refreshToken) => call('POST', '/auth/refresh', { body: { refreshToken } });
  /** Kodun bir kez kullanılması testleri beklemeye zorlamasın: sayaç geri alınır. */
  const codeFor = async (userId, secret) => {
    await db.userTwoFactor.updateMany({ where: { userId }, data: { lastUsedStep: null } });
    return totpCode(secret, totpStep(new Date()));
  };
  const enrol = async (user, session) => {
    const setup = await call('POST', '/auth/two-factor/setup', { token: session.accessToken });
    assert.equal(setup.statusCode, 200, setup.body);
    const { secret } = setup.json().data;
    const confirm = await call('POST', '/auth/two-factor/confirm', { token: session.accessToken, body: { code: totpCode(secret, totpStep(new Date())) } });
    assert.equal(confirm.statusCode, 200, confirm.body);
    return { secret, recoveryCodes: confirm.json().data.recoveryCodes };
  };
  const eventually = async (read, message) => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const value = await read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return assert.fail(message);
  };
  const expireGrace = (user) => db.user.update({ where: { id: user.id }, data: { twoFactorGraceUntil: new Date(Date.now() - DAY_MS) } });
  const staleReauth = () => db.userSession.updateMany({ data: { reauthAt: new Date(Date.now() - 11 * 60_000) } });

  describe('iki adımlı giriş', () => {
    it('kurulumdan sonra şifre tek başına yetmez; kod oturumu açar, aynı kod ikinci kez geçmez', async () => {
      const { secret, recoveryCodes } = await enrol(users.desk, await signIn(users.desk));
      assert.equal(recoveryCodes.length, 10);
      const stored = await db.userTwoFactor.findUnique({ where: { userId: users.desk.id } });
      assert.ok(!stored.secret.includes(secret), 'sır şifreli saklanmalı');
      assert.ok(!(await db.userRecoveryCode.findMany()).some((row) => recoveryCodes.some((code) => row.codeHash.includes(code.replace('-', '')))));

      const { twoFactorRequired, challengeToken, ...rest } = await signIn(users.desk);
      assert.equal(twoFactorRequired, true);
      assert.deepEqual(rest, {}, 'ikinci adımdan önce oturum bilgisi verilmez');
      assert.equal((await call('GET', '/auth/me', { token: challengeToken })).statusCode, 401, 'ara token erişim token değildir');

      const code = await codeFor(users.desk.id, secret);
      const done = await call('POST', '/auth/login/two-factor', { body: { challengeToken, code } });
      assert.equal(done.statusCode, 200, done.body);
      assert.equal(done.json().data.user.email, users.desk.email);
      const replay = await call('POST', '/auth/login/two-factor', { body: { challengeToken, code } });
      assert.equal(replay.statusCode, 422, 'aynı kod yeniden kullanılamaz');
    });

    it('yedek kod bir kez geçer ve iz bırakır; yenilenince eskiler geçersiz', async () => {
      const { recoveryCodes } = await enrol(users.desk, await signIn(users.desk));
      const useCode = async (code) => call('POST', '/auth/login/two-factor', { body: { challengeToken: (await signIn(users.desk)).challengeToken, code } });
      const first = await useCode(recoveryCodes[0].toLowerCase());
      assert.equal(first.statusCode, 200, first.body);
      assert.equal((await useCode(recoveryCodes[0])).statusCode, 422);
      const token = first.json().data.accessToken;
      assert.equal((await call('GET', '/auth/security', { token })).json().data.twoFactor.recoveryCodesLeft, 9);
      assert.ok(await db.eventLog.findFirst({ where: { name: 'security.two_factor.changed', payload: { path: ['change'], equals: 'RECOVERY_CODE_USED' } } }));
      const renewed = await call('POST', '/auth/two-factor/recovery-codes', { token });
      assert.equal(renewed.json().data.recoveryCodes.length, 10);
      assert.equal((await useCode(recoveryCodes[1])).statusCode, 422);
      assert.equal((await useCode(renewed.json().data.recoveryCodes[1])).statusCode, 200);
    });

    it('aynı yedek kod aynı anda iki kez gönderilirse yalnız biri geçer', async () => {
      const { recoveryCodes } = await enrol(users.desk, await signIn(users.desk));
      const { challengeToken } = await signIn(users.desk);
      const results = await Promise.all([1, 2, 3].map(() => call('POST', '/auth/login/two-factor', { body: { challengeToken, code: recoveryCodes[0] } })));
      assert.deepEqual(results.map((response) => response.statusCode).sort(), [200, 422, 422]);
    });

    it('şifre değişirse başlamış ikinci adım geçersiz olur', async () => {
      const { secret } = await enrol(users.desk, await signIn(users.desk));
      const { challengeToken } = await signIn(users.desk);
      await db.user.update({ where: { id: users.desk.id }, data: { passwordHash: await bcrypt.hash(NEW_PASSWORD, 4) } });
      assert.equal((await call('POST', '/auth/login/two-factor', { body: { challengeToken, code: await codeFor(users.desk.id, secret) } })).statusCode, 401);
    });

    it('hatalı kodlar hesabı bekletir; sayaç şifreninkinden ayrıdır', async () => {
      const { secret } = await enrol(users.desk, await signIn(users.desk));
      const { challengeToken } = await signIn(users.desk);
      const statuses = [];
      for (let attempt = 0; attempt < 6; attempt += 1) statuses.push((await call('POST', '/auth/login/two-factor', { body: { challengeToken, code: '000000' } })).statusCode);
      assert.deepEqual(statuses, [422, 422, 422, 422, 429, 429]);
      assert.equal((await call('POST', '/auth/login/two-factor', { body: { challengeToken, code: await codeFor(users.desk.id, secret) } })).statusCode, 429, 'beklerken doğru kod da geçmez');
      assert.equal((await login(users.desk)).statusCode, 200, 'şifre adımı kilitli değil');
    });

    it('telefon değiştirme: yeni kurulum onaylanana kadar eskisi geçerli', async () => {
      const session = await signIn(users.desk);
      const { secret } = await enrol(users.desk, session);
      await call('POST', '/auth/two-factor/setup', { token: session.accessToken });
      const { challengeToken } = await signIn(users.desk);
      assert.equal((await call('POST', '/auth/login/two-factor', { body: { challengeToken, code: await codeFor(users.desk.id, secret) } })).statusCode, 200);
    });
  });

  describe('zorunluluk ve kurulum süresi', () => {
    it('zorunlu rolde ilk girişte 14 gün başlar, sonraki girişte uzamaz; resepsiyonda yok', async () => {
      const first = (await signIn(users.manager)).security.twoFactor;
      assert.equal(first.required, true);
      assert.equal(first.setupRequired, false);
      const days = (new Date(first.graceUntil).getTime() - Date.now()) / DAY_MS;
      assert.ok(days > 13.99 && days <= 14, String(days));
      assert.equal((await signIn(users.manager)).security.twoFactor.graceUntil, first.graceUntil);
      assert.deepEqual((await signIn(users.desk)).security.twoFactor, { enabled: false, required: false, graceUntil: null, setupRequired: false });
    });

    it('süre dolunca panel kapalı, yalnız kurulum açık; kurunca yenilenen token sınırsız', async () => {
      await expireGrace(users.manager);
      const session = await signIn(users.manager);
      assert.equal(session.security.twoFactor.setupRequired, true);
      assert.deepEqual(session.permissions, []);
      for (const url of ['/rooms', '/users', '/license/me']) {
        const blocked = await call('GET', url, { token: session.accessToken });
        assert.equal(blocked.statusCode, 403, url);
        assert.equal(blocked.json().code, 'TWO_FACTOR_SETUP_REQUIRED', url);
      }
      await enrol(users.manager, session);
      const renewed = (await refresh(session.refreshToken)).json().data;
      assert.equal(renewed.security.twoFactor.setupRequired, false);
      assert.equal((await call('GET', '/rooms', { token: renewed.accessToken })).statusCode, 200);
    });

    it('zorunlu rol kapatamaz, isteğe bağlı rol kapatabilir', async () => {
      const manager = await signIn(users.manager);
      await enrol(users.manager, manager);
      const refused = await call('POST', '/auth/two-factor/disable', { token: manager.accessToken });
      assert.equal(refused.json().code, 'TWO_FACTOR_REQUIRED');
      const desk = await signIn(users.desk);
      await enrol(users.desk, desk);
      assert.equal((await call('POST', '/auth/two-factor/disable', { token: desk.accessToken })).statusCode, 200);
      assert.equal((await signIn(users.desk)).twoFactorRequired, undefined);
    });

    it('demo oteli muaf; zincirde en sıkı otelin kuralı geçerli', async () => {
      await db.hotel.update({ where: { id: hotelId }, data: { isDemo: true } });
      assert.equal((await signIn(users.manager)).security.twoFactor.required, false);
      const strict = await db.hotel.create({ data: { name: 'Sıkı', code: `S-${randomUUID().slice(0, 8)}`, securityPolicy: { create: { twoFactorRoles: ['FRONT_DESK'], twoFactorGraceDays: 3, minPasswordLength: 16 } } } });
      await db.userHotel.create({ data: { userId: users.desk.id, hotelId: strict.id, role: 'FRONT_DESK', createdBy: 'test' } });
      const session = await signIn(users.desk);
      assert.equal(session.security.twoFactor.required, true);
      assert.ok(new Date(session.security.twoFactor.graceUntil).getTime() - Date.now() <= 3 * DAY_MS);
      const short = await call('POST', '/auth/password', { token: session.accessToken, body: { currentPassword: PASSWORD, newPassword: 'Kisa-Sifre-1' } });
      assert.equal(short.statusCode, 422);
      assert.match(short.json().error, /16/);
    });
  });

  describe('oturumlar', () => {
    it('listede cihaz ve bu oturum işaretli; uzaktan kapatılan hemen 401 alır ve yenileyemez', async () => {
      const here = await signIn(users.desk);
      const there = await signIn(users.desk);
      assert.equal((await call('GET', '/rooms', { token: there.accessToken })).statusCode, 200);
      const list = (await call('GET', '/auth/sessions', { token: here.accessToken })).json().data;
      assert.equal(list.total, 2);
      assert.equal(list.items[0].isCurrent, true);
      assert.equal(list.items[0].device, 'Chrome · Windows');
      const closed = [];
      const stop = sessions.onSessionsClosed((ids) => closed.push(...ids));
      assert.equal((await call('DELETE', `/auth/sessions/${there.security.sessionId}`, { token: here.accessToken })).statusCode, 200);
      stop();
      assert.deepEqual(closed, [there.security.sessionId], 'soket kesilsin diye haber verilir');
      assert.equal((await call('GET', '/rooms', { token: there.accessToken })).statusCode, 401);
      assert.equal((await refresh(there.refreshToken)).statusCode, 401);
      assert.equal((await call('GET', '/rooms', { token: here.accessToken })).statusCode, 200);
      assert.equal((await call('DELETE', `/auth/sessions/${there.security.sessionId}`, { token: here.accessToken })).statusCode, 404);
    });

    it('başkasının oturumu kapatılamaz', async () => {
      const desk = await signIn(users.desk);
      const manager = await signIn(users.manager);
      assert.equal((await call('DELETE', `/auth/sessions/${manager.security.sessionId}`, { token: desk.accessToken })).statusCode, 404);
      assert.equal((await call('GET', '/rooms', { token: manager.accessToken })).statusCode, 200);
    });

    it('bu cihaz dışındakileri kapat', async () => {
      const here = await signIn(users.desk);
      const others = [await signIn(users.desk), await signIn(users.desk)];
      assert.equal((await call('POST', '/auth/sessions/close-others', { token: here.accessToken })).json().data.closed, 2);
      for (const other of others) assert.equal((await refresh(other.refreshToken)).statusCode, 401);
      assert.equal((await refresh(here.refreshToken)).statusCode, 200);
    });

    it('yenileme anahtarı düz metin saklanmaz; aynı anda iki yenileme ikisi de geçer', async () => {
      const session = await signIn(users.desk);
      assert.equal(await db.refreshToken.count({ where: { token: session.refreshToken } }), 0);
      const both = await Promise.all([refresh(session.refreshToken), refresh(session.refreshToken)]);
      assert.deepEqual(both.map((response) => response.statusCode), [200, 200]);
      for (const response of both) assert.equal((await call('GET', '/auth/me', { token: response.json().data.accessToken })).statusCode, 200);
      assert.equal(await db.userSession.count(), 1, 'yenileme yeni oturum açmaz');
    });

    it('çoktan dönmüş anahtar yeniden gelirse oturum kapanır ve olay yazılır', async () => {
      const session = await signIn(users.desk);
      const next = (await refresh(session.refreshToken)).json().data;
      await db.refreshToken.updateMany({ where: { deletedAt: { not: null } }, data: { deletedAt: new Date(Date.now() - 2 * 60_000) } });
      assert.equal((await refresh(session.refreshToken)).statusCode, 401);
      assert.equal((await refresh(next.refreshToken)).statusCode, 401, 'yeni anahtar da geçersiz');
      assert.equal((await call('GET', '/auth/me', { token: next.accessToken })).statusCode, 401);
      assert.ok(await db.eventLog.findFirst({ where: { name: 'security.session.revoked', payload: { path: ['reason'], equals: 'TOKEN_REUSE' } } }));
    });

    it('çıkış erişim token istemez ve oturumu kapatır', async () => {
      const session = await signIn(users.desk);
      assert.equal((await call('POST', '/auth/logout', { body: { refreshToken: session.refreshToken } })).statusCode, 200);
      assert.equal((await call('GET', '/auth/me', { token: session.accessToken })).statusCode, 401);
      assert.equal((await call('POST', '/auth/logout', { body: { refreshToken: 'yok' } })).statusCode, 200, 'tekrar çağrı sessiz');
    });

    it('pasife alma ve rol değişikliği token süresini beklemez', async () => {
      const admin = await signIn(users.admin);
      const manager = await signIn(users.manager);
      assert.equal((await call('GET', '/reports/catalog', { token: manager.accessToken })).statusCode === 401, false);
      const put = (user, change) => call('PUT', `/users/${user.id}`, { token: admin.accessToken, body: { email: user.email, name: user.name, role: user.role, isActive: true, expectedUpdatedAt: user.updatedAt, ...change } });
      const current = async (user) => db.user.findUnique({ where: { id: user.id } });
      const demoted = await put(await current(users.manager), { role: 'HOUSEKEEPING' });
      assert.equal(demoted.statusCode, 200, demoted.body);
      const me = (await call('GET', '/auth/me', { token: manager.accessToken })).json().data;
      assert.equal(me.user.role, 'HOUSEKEEPING');
      assert.ok(!me.permissions.includes('folios.manage'));
      assert.equal((await put(await current(users.manager), { role: 'HOUSEKEEPING', isActive: false })).statusCode, 200);
      assert.equal((await call('GET', '/auth/me', { token: manager.accessToken })).statusCode, 401);
    });

    it('bakım: dönmüş anahtarlar ve eski oturumlar silinir, açık oturum yaşamaya devam eder', async () => {
      const old = await signIn(users.manager);
      await call('POST', '/auth/logout', { body: { refreshToken: old.refreshToken } });
      const session = await signIn(users.desk);
      const next = (await refresh(session.refreshToken)).json().data;
      await db.refreshToken.updateMany({ where: { deletedAt: { not: null } }, data: { deletedAt: new Date(Date.now() - 3 * DAY_MS) } });
      await db.userSession.updateMany({ where: { revokedAt: { not: null } }, data: { revokedAt: new Date(Date.now() - 91 * DAY_MS) } });
      await db.loginThrottle.create({ data: { key: 'login:eski', failures: 3, lastFailureAt: new Date(Date.now() - 3 * DAY_MS) } });
      const purged = await maintenance();
      assert.deepEqual(purged, { tokens: 1, sessions: 1, throttles: 1, resets: 0, challenges: 0, setups: 0 });
      assert.equal((await refresh(next.refreshToken)).statusCode, 200);
    });
  });

  describe('hesap kilidi', () => {
    it('beş hatadan sonra bekletir; kayıtlı olmayan e-posta da aynı yanıtı alır', async () => {
      const attempts = async (email) => {
        const seen = [];
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const response = await call('POST', '/auth/login', { body: { email, password: 'yanlis-sifre' } });
          seen.push([response.statusCode, response.json().code, response.json().error]);
        }
        return seen;
      };
      const known = await attempts(users.desk.email);
      assert.deepEqual(known.map(([status]) => status), [401, 401, 401, 401, 429, 429]);
      assert.deepEqual(await attempts('yok@guvenlik.local'), known, 'hesabın var olup olmadığı anlaşılmaz');
      assert.equal((await login(users.desk)).statusCode, 429, 'beklerken doğru şifre de geçmez');
      assert.equal((await login(users.manager)).statusCode, 200, 'başkası etkilenmez');
      const events = await eventually(async () => {
        const rows = await db.eventLog.findMany({ where: { name: 'security.login.failed' } });
        return rows.length === 5 && rows;
      }, 'beş hatalı giriş olayı bekleniyordu');
      assert.ok(events.every((row) => row.payload.userId === users.desk.id), 'kayıtsız e-posta olay üretmez');
      assert.equal(events.filter((row) => row.payload.locked).length, 1);
    });

    it('aynı anda yüz deneme de tek tek sayılır: en çok beşi şifreye bakabilir', async () => {
      const responses = await Promise.all(Array.from({ length: 40 }, () => login(users.desk, 'yanlis-sifre')));
      assert.equal(responses.filter((response) => response.statusCode === 401).length, 4);
      assert.equal(responses.filter((response) => response.statusCode === 429).length, 36);
    });

    it('süre dolunca tek deneme hakkı doğar; doğru şifre sayacı siler', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await login(users.desk, 'yanlis-sifre');
      await db.loginThrottle.updateMany({ data: { lockedUntil: new Date(Date.now() - 1000) } });
      const wrong = await login(users.desk, 'yanlis-sifre');
      assert.equal(wrong.statusCode, 429);
      assert.ok(wrong.json().details.retryAfterSeconds > 60 && wrong.json().details.retryAfterSeconds <= 120, 'ikinci bekleme iki dakika');
      await db.loginThrottle.updateMany({ data: { lockedUntil: new Date(Date.now() - 1000) } });
      assert.equal((await login(users.desk)).statusCode, 200);
      assert.equal(await db.loginThrottle.count(), 0);
    });

    it('yönetici kilidi görür ve açar', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await login(users.desk, 'yanlis-sifre');
      const { accessToken: token } = await signIn(users.admin);
      const row = async () => (await call('GET', '/users?page=1&pageSize=50', { token })).json().data.items.find((user) => user.id === users.desk.id);
      assert.ok((await row()).lockedUntil);
      assert.equal((await call('POST', `/users/${users.desk.id}/unlock`, { token })).statusCode, 200);
      assert.equal((await row()).lockedUntil, null);
      assert.equal((await login(users.desk)).statusCode, 200);
      assert.equal((await call('POST', `/users/${users.desk.id}/unlock`, { token })).statusCode, 409);
    });
  });

  describe('hassas işlem', () => {
    it('şifre on dakikadan eskiyse sorulur; yanlış şifre oturumu düşürmez, doğrusu açar', async () => {
      const { accessToken: token } = await signIn(users.admin);
      await staleReauth();
      const body = { email: 'yeni@guvenlik.local', name: 'Yeni Kişi', role: 'FRONT_DESK', password: NEW_PASSWORD };
      const asked = await call('POST', '/users', { token, body });
      assert.equal(asked.statusCode, 403);
      assert.equal(asked.json().code, 'REAUTH_REQUIRED');
      assert.equal((await call('POST', '/auth/reauthenticate', { token, body: { password: 'yanlis' } })).statusCode, 422);
      assert.equal((await call('POST', '/auth/reauthenticate', { token, body: { password: PASSWORD } })).statusCode, 200);
      assert.equal((await call('POST', '/users', { token, body })).statusCode, 201);
    });

    it('yetkisi olmayana şifre sorulmaz; oturumsuz eski token hassas işlem yapamaz', async () => {
      const desk = await signIn(users.desk);
      await staleReauth();
      assert.equal((await call('POST', '/users', { token: desk.accessToken, body: {} })).json().code, 'FORBIDDEN');
      const legacy = app.jwt.sign({ userId: users.admin.id, email: users.admin.email, hotelId, role: 'ADMIN' }, { expiresIn: '5m' });
      assert.equal((await call('GET', '/users?page=1&pageSize=10', { token: legacy })).statusCode, 200);
      assert.equal((await call('POST', '/users', { token: legacy, body: {} })).json().code, 'REAUTH_REQUIRED');
      assert.equal((await call('POST', '/auth/reauthenticate', { token: legacy, body: { password: PASSWORD } })).statusCode, 401, 'panel anahtarını yenileyip oturumlu token alır');
    });

    it('rol matrisi, API anahtarı ve güvenlik kuralı da şifre ister', async () => {
      const { accessToken: token } = await signIn(users.admin);
      await staleReauth();
      const id = randomUUID();
      const guarded = [
        ['PUT', '/roles/permissions'],
        ['PUT', '/security/policy'],
        ['POST', `/integrations/clients/${id}/keys`],
        ['POST', `/integrations/clients/${id}/webhooks`],
        ['POST', `/users/${id}/reset-password`],
        ['POST', `/users/${id}/reset-two-factor`],
        ['POST', '/chain/users'],
        ['PUT', `/chain/users/${id}/hotels/${id}`],
      ];
      for (const [method, url] of guarded) assert.equal((await call(method, url, { token, body: {} })).json().code, 'REAUTH_REQUIRED', `${method} ${url}`);
    });
  });

  describe('şifre', () => {
    it('kişi kendi şifresini değiştirir; öteki oturumları kapanır, bu oturum sürer', async () => {
      const here = await signIn(users.desk);
      const there = await signIn(users.desk);
      const change = (body) => call('POST', '/auth/password', { token: here.accessToken, body });
      const wrong = await change({ currentPassword: 'yanlis', newPassword: NEW_PASSWORD });
      assert.equal(wrong.statusCode, 422);
      assert.deepEqual(wrong.json().details, { field: 'currentPassword' });
      const done = await change({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
      assert.equal(done.statusCode, 200, done.body);
      assert.equal(done.json().data.closedSessions, 1);
      assert.equal((await refresh(there.refreshToken)).statusCode, 401);
      assert.equal((await refresh(here.refreshToken)).statusCode, 200);
      assert.equal((await login(users.desk)).statusCode, 401);
      await signIn(users.desk, NEW_PASSWORD);
      const audit = await db.auditLog.findMany({ where: { entityId: users.desk.id } });
      assert.ok(audit.length > 0 && audit.every((row) => !JSON.stringify(row).includes('$2')), 'denetim izinde şifre özeti yok');
    });

    it('otelin şifre kuralı yeni kullanıcıda ve sıfırlamada uygulanır', async () => {
      const { accessToken: token } = await signIn(users.admin);
      const saved = await call('PUT', '/security/policy', { token, body: { twoFactorRoles: ['ADMIN'], twoFactorGraceDays: 7, minPasswordLength: 20, exportApproval: false, expectedUpdatedAt: null } });
      assert.equal(saved.statusCode, 200, saved.body);
      const created = await call('POST', '/users', { token, body: { email: 'yeni@guvenlik.local', name: 'Yeni', role: 'FNB', password: NEW_PASSWORD } });
      assert.equal(created.statusCode, 422);
      assert.equal((await call('POST', `/users/${users.desk.id}/reset-password`, { token, body: { password: NEW_PASSWORD } })).statusCode, 422);
      assert.equal((await call('POST', `/users/${users.desk.id}/reset-password`, { token, body: { password: `${NEW_PASSWORD}-uzun-cumle` } })).statusCode, 200);
    });
  });

  describe('yönetici', () => {
    it('iki adımlı girişi sıfırlar: kişi çıkar, sonraki girişte kurulum ekranı gelir', async () => {
      const manager = await signIn(users.manager);
      await enrol(users.manager, manager);
      const { accessToken: token } = await signIn(users.admin);
      assert.equal((await call('POST', `/users/${users.manager.id}/reset-two-factor`, { token })).statusCode, 200);
      assert.equal((await call('GET', '/auth/me', { token: manager.accessToken })).statusCode, 401);
      const again = await signIn(users.manager);
      assert.equal(again.security.twoFactor.setupRequired, true, 'süre baştan verilmez');
      assert.equal(await db.userRecoveryCode.count(), 0);
      assert.equal((await call('POST', `/users/${users.admin.id}/reset-two-factor`, { token })).statusCode, 422, 'kendini sıfırlayamaz');
    });

    it('sunucudan sıfırlama: tek yönetici kapıda kalınca şifresiyle girip yeniden kurar', async () => {
      const { resetTwoFactorByEmail } = await import('../users/security.js');
      const admin = await signIn(users.admin);
      await assert.rejects(resetTwoFactorByEmail(users.admin.email, 'test'), { code: 'TWO_FACTOR_OFF' });
      await assert.rejects(resetTwoFactorByEmail('yok@guvenlik.local', 'test'), { statusCode: 404 });
      await enrol(users.admin, admin);
      assert.deepEqual(await resetTwoFactorByEmail(users.admin.email, 'test'), { name: users.admin.name, closed: 1 });
      assert.equal((await call('GET', '/auth/me', { token: admin.accessToken })).statusCode, 401);
      assert.equal((await signIn(users.admin)).security.twoFactor.setupRequired, true);
    });

    it('kullanıcı yönetme izni verilen müdür personeli yönetir, yönetici hesabına dokunamaz', async () => {
      const { accessToken: adminToken } = await signIn(users.admin);
      const granted = await call('PUT', '/roles/permissions', { token: adminToken, body: { grants: [{ role: 'MANAGER', permissions: ['users.view', 'users.manage'] }] } });
      assert.equal(granted.statusCode, 200, granted.body);
      const { accessToken: token } = await signIn(users.manager);
      const person = (role) => ({ email: `${role.toLowerCase()}@guvenlik.local`, name: 'Yeni', role, password: NEW_PASSWORD });
      assert.equal((await call('POST', '/users', { token, body: person('FNB') })).statusCode, 201);
      assert.equal((await call('POST', `/users/${users.desk.id}/reset-password`, { token, body: { password: NEW_PASSWORD } })).statusCode, 200);
      const admin = await db.user.findUnique({ where: { id: users.admin.id } });
      const refused = [
        ['POST', '/users', person('ADMIN')],
        ['POST', `/users/${admin.id}/reset-password`, { password: NEW_PASSWORD }],
        ['PUT', `/users/${admin.id}`, { email: admin.email, name: admin.name, role: 'FNB', isActive: true, expectedUpdatedAt: admin.updatedAt }],
        ['PUT', `/users/${users.desk.id}`, { email: users.desk.email, name: 'X', role: 'ADMIN', isActive: true, expectedUpdatedAt: users.desk.updatedAt }],
        ['POST', `/users/${admin.id}/reset-two-factor`],
        ['POST', `/users/${admin.id}/unlock`],
        ['DELETE', `/users/${admin.id}/sessions`],
      ];
      for (const [method, url, body] of refused) {
        const response = await call(method, url, { token, body });
        assert.equal(response.statusCode, 403, `${method} ${url} ${response.body}`);
        assert.match(response.json().error, /Yönetici hesaplarını/, `${method} ${url}`);
      }

      // Burada ön büro, zincirin öteki otelinde yönetici: hesabı ele geçirilip öteki otele girilemez.
      const other = await db.hotel.create({ data: { name: 'Öteki', code: `O-${randomUUID().slice(0, 8)}` } });
      await db.userHotel.create({ data: { userId: users.desk.id, hotelId: other.id, role: 'ADMIN', createdBy: 'test' } });
      const desk = await db.user.findUnique({ where: { id: users.desk.id } });
      for (const [method, url, body] of [
        ['POST', `/users/${desk.id}/reset-password`, { password: `${NEW_PASSWORD}-2` }],
        ['PUT', `/users/${desk.id}`, { email: 'baskasi@guvenlik.local', name: desk.name, role: desk.role, isActive: true, expectedUpdatedAt: desk.updatedAt }],
        ['POST', `/users/${desk.id}/reset-two-factor`],
      ]) {
        assert.equal((await call(method, url, { token, body })).statusCode, 403, `öteki otelin yöneticisi: ${method} ${url}`);
      }
      assert.equal((await call('POST', `/users/${desk.id}/reset-password`, { token: adminToken, body: { password: `${NEW_PASSWORD}-2` } })).statusCode, 200, 'yönetici yapar');
    });

    it('başka otelin kişisine erişemez', async () => {
      const other = await db.hotel.create({ data: { name: 'Öteki', code: `O-${randomUUID().slice(0, 8)}` } });
      const stranger = await db.user.create({ data: { hotelId: other.id, email: 'yabanci@oteki.local', name: 'Yabancı', role: 'FNB', passwordHash: 'x' } });
      const { accessToken: token } = await signIn(users.admin);
      for (const [method, path] of [['GET', 'sessions'], ['DELETE', 'sessions'], ['POST', 'reset-two-factor'], ['POST', 'unlock']]) {
        assert.equal((await call(method, `/users/${stranger.id}/${path}`, { token })).statusCode, 404, path);
      }
    });

    it('güvenlik özeti kurmayanları sayar; aynı anda kaydeden ikinci kişi uyarılır', async () => {
      const { accessToken: token } = await signIn(users.admin);
      const overview = (await call('GET', '/security/policy', { token })).json().data;
      assert.deepEqual(overview.policy.twoFactorRoles, ['ADMIN', 'MANAGER', 'ACCOUNTING']);
      assert.deepEqual([overview.people, overview.enabled, overview.pendingTotal, overview.exempt], [4, 0, 3, null]);
      const body = { twoFactorRoles: [], twoFactorGraceDays: 14, minPasswordLength: 8, exportApproval: false, expectedUpdatedAt: null };
      const first = await call('PUT', '/security/policy', { token, body });
      assert.equal(first.statusCode, 200);
      assert.equal(first.json().data.pendingTotal, 0);
      assert.equal((await call('PUT', '/security/policy', { token, body })).statusCode, 409);
      assert.equal((await signIn(users.manager)).security.twoFactor.required, false, 'kural kalkınca zorunluluk ve süre kalkar');
    });
  });
});
