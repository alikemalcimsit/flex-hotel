import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import bcrypt from 'bcryptjs';
import { totpCode, totpStep } from '../../lib/totp.js';
import { createFakeIdentityProvider, identityClaims, signIdToken } from '../../test-support/fake-identity-provider.js';

/**
 * Kurumsal hesapla giriş uçtan uca (modül 71) — gerçek PostgreSQL gerektirir. Google ve Microsoft'a istek gitmez. Sınanan: kişi
 * e-postayla eşleşir, rolü panelden gelir; başka kurumun yöneticisi, el değiştiren e-posta ve başka tarayıcı giremez; ikinci adım
 * otelin kuralına uyar.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const TENANT = '11111111-2222-4333-8444-555555555555';
const OTHER_TENANT = '99999999-2222-4333-8444-555555555555';
const CLIENT = Object.freeze({ GOOGLE: 'flexhotel-google', MICROSOFT: 'flexhotel-ms' });

describe('kurumsal hesapla giriş (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let sessions;
  let idp;
  let hotelId;
  let admin;
  let user;

  before(async () => {
    Object.assign(process.env, {
      DATABASE_URL: TEST_DB, AUTH_RATE_LIMIT_MAX: '10000', SETTINGS_SECRET_KEY: randomBytes(32).toString('base64'), PANEL_URL: 'https://panel.ornek.test',
      SSO_GOOGLE_CLIENT_ID: CLIENT.GOOGLE, SSO_GOOGLE_CLIENT_SECRET: 'g', SSO_MICROSOFT_CLIENT_ID: CLIENT.MICROSOFT, SSO_MICROSOFT_CLIENT_SECRET: 'm',
    });
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    sessions = await import('../../lib/sessions.js');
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
      db.eventLog.deleteMany(),
      db.auditLog.deleteMany(),
      db.loginThrottle.deleteMany(),
      db.userSsoIdentity.deleteMany(),
      db.hotelSso.deleteMany(),
      db.userRecoveryCode.deleteMany(),
      db.userTwoFactor.deleteMany(),
      db.userSession.deleteMany(),
      db.refreshToken.deleteMany(),
      db.userHotel.deleteMany(),
      db.user.deleteMany(),
    ]);
    sessions.clearSessionCache();
    mock.restoreAll();
    idp = createFakeIdentityProvider({ tenants: { 'otelim.com': TENANT } });
    mock.method(globalThis, 'fetch', idp.fetch);
    const hotel = await db.hotel.create({ data: { name: 'Kurumsal Otel', code: `K-${randomUUID().slice(0, 8)}` } });
    hotelId = hotel.id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    admin = await db.user.create({ data: { hotelId, email: 'yonetici@otelim.com', name: 'Yönetici', role: 'ADMIN', passwordHash } });
    user = await db.user.create({ data: { hotelId, email: 'elif@otelim.com', name: 'Elif', role: 'FRONT_DESK', passwordHash } });
  });

  const call = (method, url, { token, body } = {}) => app.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const data = (response) => {
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const enable = (settings = {}, id = hotelId) => {
    const row = { googleEnabled: true, updatedBy: 'x', ...settings };
    return db.hotelSso.upsert({ where: { hotelId: id }, create: { hotelId: id, ...row }, update: row });
  };
  const microsoft = (extra = {}) => enable({ googleEnabled: false, microsoftDomain: 'otelim.com', microsoftTenantId: TENANT, ...extra });
  /** Kişi sağlayıcıda giriş yapıp panele döner. */
  async function signIn(provider, claims, tamper = (body) => body) {
    const started = data(await call('POST', '/auth/sso/start', { body: { provider } }));
    const query = new URL(started.url).searchParams;
    const idToken = signIdToken(identityClaims(provider, CLIENT[provider], { nonce: query.get('nonce'), ...claims }));
    const code = idp.grant({ challenge: query.get('code_challenge'), idToken });
    return call('POST', '/auth/sso/callback', { body: tamper({ flowToken: started.flowToken, state: query.get('state'), code }) });
  }
  const loginToken = async (email) => data(await call('POST', '/auth/login', { body: { email, password: PASSWORD } })).accessToken;
  async function enableTwoFactor(userId) {
    const token = await loginToken((await db.user.findUnique({ where: { id: userId } })).email);
    const { secret } = data(await call('POST', '/auth/two-factor/setup', { token, body: {} }));
    data(await call('POST', '/auth/two-factor/confirm', { token, body: { code: totpCode(secret, totpStep(new Date())) } }));
    return secret;
  }

  describe('Google', () => {
    it('e-postası eşleşen kişi panelin rolüyle girer; hesabı bağlanır, oturumda ve olayda yöntem yazar', async () => {
      await enable();
      assert.deepEqual(data(await call('GET', '/auth/sso/providers')), { providers: ['GOOGLE', 'MICROSOFT'] });
      const session = data(await signIn('GOOGLE', { sub: 'g-1', email: 'Elif@Otelim.com', name: 'Başka Ad' }));
      assert.deepEqual([session.user.id, session.user.role, session.user.name], [user.id, 'FRONT_DESK', 'Elif']);
      assert.equal(data(await call('GET', '/auth/me', { token: session.accessToken })).user.email, user.email);
      const own = data(await call('GET', '/auth/security', { token: session.accessToken }));
      assert.deepEqual(own.ssoIdentities.map(({ provider, email }) => [provider, email]), [['GOOGLE', user.email]]);
      assert.equal(data(await call('GET', '/auth/sessions', { token: session.accessToken })).items[0].ssoProvider, 'GOOGLE');
      const event = await db.eventLog.findFirst({ where: { name: 'security.login.succeeded' } });
      assert.equal(event.payload.method, 'GOOGLE');
      data(await signIn('GOOGLE', { sub: 'g-1', email: user.email }));
      assert.equal(await db.userSsoIdentity.count(), 1);
    });

    it('otelde kapalıysa, kullanıcı yoksa ya da pasifse aynı yanıt; hiçbir şey bağlanmaz', async () => {
      const refused = async (claims) => {
        const response = await signIn('GOOGLE', claims);
        assert.equal(response.statusCode, 403, response.body);
        return [response.json().code, response.json().error.replace(claims.email, '')];
      };
      const off = await refused({ email: user.email });
      await enable();
      const unknown = await refused({ email: 'yok@otelim.com' });
      await db.user.update({ where: { id: user.id }, data: { isActive: false } });
      const passive = await refused({ email: user.email });
      assert.equal(off[0], 'SSO_NOT_ALLOWED');
      assert.deepEqual(unknown, off);
      assert.deepEqual(passive, off);
      assert.equal(await db.userSsoIdentity.count(), 0);
    });

    it('sahibi kesin olmayan adres kabul edilmez (doğrulanmamış ya da Google\'ın yönetmediği alan)', async () => {
      await enable();
      for (const claims of [{ email_verified: false }, { hd: undefined }]) assert.equal((await signIn('GOOGLE', { email: user.email, ...claims })).json().code, 'SSO_NOT_ALLOWED');
      await db.user.update({ where: { id: user.id }, data: { email: 'elif@gmail.com' } });
      data(await signIn('GOOGLE', { email: 'elif@gmail.com', hd: undefined }));
    });

    it('adres sonradan başkasına verildiyse yeni hesap giremez; yönetici eşleşmeyi kaldırınca girer', async () => {
      await enable();
      data(await signIn('GOOGLE', { sub: 'eski', email: user.email }));
      const refused = await signIn('GOOGLE', { sub: 'yeni', email: user.email });
      assert.deepEqual([refused.statusCode, refused.json().code], [403, 'SSO_ACCOUNT_MISMATCH']);
      assert.equal((await db.eventLog.findFirst({ where: { name: 'security.login.failed' } })).payload.step, 'SSO');

      const token = await loginToken(admin.email);
      const listed = data(await call('GET', '/users?page=1&pageSize=25', { token })).items.find((row) => row.id === user.id);
      assert.equal(listed.ssoIdentities[0].email, user.email);
      data(await call('POST', `/users/${user.id}/unlink-sso`, { token, body: {} }));
      assert.equal((await call('POST', `/users/${user.id}/unlink-sso`, { token, body: {} })).statusCode, 409);
      data(await signIn('GOOGLE', { sub: 'yeni', email: user.email }));
    });

    it('e-posta değişince ya da kişi pasife alınınca eşleşme düşer; bir hesap iki kişiye bağlanmaz', async () => {
      await enable();
      data(await signIn('GOOGLE', { sub: 'g-1', email: user.email }));
      const token = await loginToken(admin.email);
      const row = await db.user.findUnique({ where: { id: user.id } });
      data(await call('PUT', `/users/${user.id}`, { token, body: { email: 'elif.yeni@otelim.com', name: row.name, role: row.role, isActive: true, expectedUpdatedAt: row.updatedAt.toISOString() } }));
      assert.equal(await db.userSsoIdentity.count(), 0);
      data(await signIn('GOOGLE', { sub: 'g-1', email: 'elif.yeni@otelim.com' }));
      assert.equal((await signIn('GOOGLE', { sub: 'g-1', email: admin.email })).json().code, 'SSO_ACCOUNT_MISMATCH');
      const linked = await db.user.findUnique({ where: { id: user.id } });
      data(await call('PUT', `/users/${user.id}`, { token, body: { email: linked.email, name: linked.name, role: linked.role, isActive: false, expectedUpdatedAt: linked.updatedAt.toISOString() } }));
      assert.equal(await db.userSsoIdentity.count({ where: { userId: user.id } }), 0, 'pasife alınanın eşleşmesi kalmaz');
    });

    it('dönüş başka tarayıcıdan, bozuk ya da ikinci kez gelirse giriş olmaz', async () => {
      await enable();
      const claims = { sub: 'g-1', email: user.email };
      const other = data(await call('POST', '/auth/sso/start', { body: { provider: 'GOOGLE' } }));
      assert.equal((await signIn('GOOGLE', claims, (body) => ({ ...body, state: 'baska' }))).statusCode, 401);
      assert.equal((await signIn('GOOGLE', claims, (body) => ({ ...body, flowToken: other.flowToken }))).statusCode, 401);
      assert.equal((await signIn('GOOGLE', claims, (body) => ({ ...body, flowToken: other.flowToken, state: other.state }))).statusCode, 401, 'kod, onu isteyen tarayıcıya aittir');
      let used;
      data(await signIn('GOOGLE', claims, (body) => (used = body)));
      assert.equal((await call('POST', '/auth/sso/callback', { body: used })).statusCode, 401);
      // Ara belirteçler birbirinin yerine geçmez.
      assert.equal((await call('POST', '/auth/login/two-factor', { body: { challengeToken: other.flowToken, code: '123456' } })).statusCode, 401);
      assert.equal((await call('GET', '/auth/me', { token: other.flowToken })).statusCode, 401);
    });

    it('Google yanıt vermezse şifreyle giriş önerilir', async () => {
      await enable();
      (await import('./sso-providers.js')).clearSsoKeyCache();
      idp.failWith(503);
      const response = await call('POST', '/auth/sso/callback', { body: { ...data(await call('POST', '/auth/sso/start', { body: { provider: 'GOOGLE' } })), code: 'x' } });
      assert.deepEqual([response.statusCode, response.json().code], [409, 'SSO_UNAVAILABLE']);
    });
  });

  describe('Microsoft', () => {
    it('yalnız otelin kurumundan gelen hesap girer: başka kurumda aynı e-postayı yazan giremez', async () => {
      await microsoft();
      assert.equal((await signIn('MICROSOFT', { tid: OTHER_TENANT, preferred_username: user.email, email: user.email })).json().code, 'SSO_NOT_ALLOWED');
      const session = data(await signIn('MICROSOFT', { tid: TENANT, oid: 'o-1', preferred_username: user.email }));
      assert.equal(session.user.id, user.id);
      assert.equal((await db.userSsoIdentity.findFirst()).subject, `${TENANT}:o-1`);
      assert.equal((await signIn('GOOGLE', { email: user.email })).json().code, 'SSO_NOT_ALLOWED', 'açık olmayan yöntem');
    });

    it('oturum adı e-postadan farklıysa e-postayla eşleşir', async () => {
      await microsoft();
      assert.equal(data(await signIn('MICROSOFT', { tid: TENANT, preferred_username: 'e.kaya@otelim.onmicrosoft.com', email: user.email })).user.id, user.id);
    });

    it('başka otelde de yetkisi olan kişiye tek otelin ayarı yetmez', async () => {
      const second = await db.hotel.create({ data: { name: 'İkinci', code: `I-${randomUUID().slice(0, 8)}` } });
      await db.userHotel.create({ data: { userId: user.id, hotelId: second.id, role: 'ADMIN', createdBy: 'x' } });
      await microsoft();
      const claims = { tid: TENANT, oid: 'o-1', preferred_username: user.email };
      assert.equal((await signIn('MICROSOFT', claims)).json().code, 'SSO_NOT_ALLOWED');
      await enable({ googleEnabled: false, microsoftDomain: 'baska.com', microsoftTenantId: OTHER_TENANT }, second.id);
      assert.equal((await signIn('MICROSOFT', claims)).json().code, 'SSO_NOT_ALLOWED', 'iki otelin kurumu farklı');
      await enable({ googleEnabled: false, microsoftDomain: 'otelim.com', microsoftTenantId: TENANT }, second.id);
      data(await signIn('MICROSOFT', claims));
    });
  });

  describe('ikinci adım', () => {
    it('kod yine sorulur; otel kurumsal hesaba güveniyorsa sorulmaz, ayar kapanınca yeniden istenir', async () => {
      await enable();
      const secret = await enableTwoFactor(user.id);
      const claims = { sub: 'g-1', email: user.email };
      const waiting = data(await signIn('GOOGLE', claims));
      assert.deepEqual([waiting.twoFactorRequired, waiting.accessToken], [true, undefined]);
      const session = data(await call('POST', '/auth/login/two-factor', { body: { challengeToken: waiting.challengeToken, code: totpCode(secret, totpStep(new Date()) + 1) } }));
      assert.equal((await db.userSession.findUnique({ where: { id: session.security.sessionId } })).ssoProvider, 'GOOGLE');

      await enable({ trusted: true });
      await db.hotelSecurityPolicy.upsert({ where: { hotelId }, create: { hotelId, twoFactorRoles: ['FRONT_DESK'], updatedBy: 'x' }, update: { twoFactorRoles: ['FRONT_DESK'] } });
      const trusted = data(await signIn('GOOGLE', claims));
      assert.ok(trusted.accessToken);
      assert.equal(data(await call('GET', '/auth/security', { token: trusted.accessToken })).twoFactor.required, true, 'kurulu olan kapatılamaz; ekran düğmeyi göstermesin');
      assert.equal(data(await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } })).twoFactorRequired, true, 'şifreyle girişte kod kalır');
    });

    it('zorunlu rolde güvenilen hesap kurulum istemez; şifreyle dönüp kurulum süresini uzatamaz', async () => {
      await enable({ trusted: true });
      const claims = { sub: 'g-1', email: admin.email };
      await loginToken(admin.email);
      const started = (await db.user.findUnique({ where: { id: admin.id } })).twoFactorGraceUntil;
      assert.ok(started, 'süre şifreli girişte başladı');
      const session = data(await signIn('GOOGLE', claims));
      assert.deepEqual([session.security.twoFactor.required, session.security.twoFactor.setupRequired], [false, false]);
      assert.equal((await db.user.findUnique({ where: { id: admin.id } })).twoFactorGraceUntil.getTime(), started.getTime(), 'süre silinmedi');

      await db.user.update({ where: { id: admin.id }, data: { twoFactorGraceUntil: new Date(Date.now() - 1000) } });
      assert.equal(data(await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).security.twoFactor.setupRequired, false);
      const byPassword = data(await call('POST', '/auth/login', { body: { email: admin.email, password: PASSWORD } }));
      assert.equal(byPassword.security.twoFactor.setupRequired, true);
      // Otel yöntemi kapatınca açık kurumsal oturum da ilk yenilemede kurulum ister.
      const again = data(await signIn('GOOGLE', claims));
      await db.hotelSso.update({ where: { hotelId }, data: { trusted: false, googleEnabled: false } });
      assert.equal(data(await call('POST', '/auth/refresh', { body: { refreshToken: again.refreshToken } })).security.twoFactor.setupRequired, true);
    });
  });

  describe('otelin ayarı', () => {
    const settings = (extra = {}) => ({ googleEnabled: false, microsoftEnabled: true, microsoftDomain: 'https://www.Otelim.com/', trusted: true, expectedUpdatedAt: null, ...extra });

    it('alan adından kurum bulunur; değişmeyen alan adı yeniden sorulmaz; eski sürüm reddedilir; iz kalır', async () => {
      const token = await loginToken(admin.email);
      assert.deepEqual(data(await call('GET', '/security/sso', { token })).settings, { googleEnabled: false, microsoftDomain: null, trusted: false, updatedAt: null, updatedBy: null });
      const saved = data(await call('PUT', '/security/sso', { token, body: settings() }));
      assert.deepEqual([saved.settings.microsoftDomain, saved.settings.trusted, saved.settings.updatedBy], ['otelim.com', true, admin.email]);
      assert.equal((await db.hotelSso.findUnique({ where: { hotelId } })).microsoftTenantId, TENANT);
      assert.equal((await call('PUT', '/security/sso', { token, body: settings() })).json().code, 'STALE_WRITE');
      const asked = idp.requests.length;
      data(await call('PUT', '/security/sso', { token, body: settings({ googleEnabled: true, expectedUpdatedAt: saved.settings.updatedAt }) }));
      assert.equal(idp.requests.length, asked);
      assert.equal(await db.auditLog.count({ where: { entity: 'HotelSso' } }), 2);
      assert.deepEqual((await db.eventLog.findFirst({ where: { name: 'security.sso.updated' }, orderBy: { occurredAt: 'desc' } })).payload.providers, ['GOOGLE', 'MICROSOFT']);
    });

    it('kurumu olmayan alan adı alana yazılır; hiçbir yöntem açık değilse güven kuralı da kapanır', async () => {
      const token = await loginToken(admin.email);
      const wrong = await call('PUT', '/security/sso', { token, body: settings({ microsoftDomain: 'yok.example' }) });
      assert.ok(wrong.json().fields.microsoftDomain, wrong.body);
      assert.ok((await call('PUT', '/security/sso', { token, body: settings({ microsoftDomain: 'otelim' }) })).json().fields.microsoftDomain);
      const off = data(await call('PUT', '/security/sso', { token, body: settings({ microsoftEnabled: false }) }));
      assert.deepEqual([off.settings.microsoftDomain, off.settings.trusted], [null, false]);
    });

    it('kullanıcı yönetme izni verilmiş müdür bile değiştiremez: kendi kurumunu yazıp yönetici olarak giremesin', async () => {
      await db.rolePermission.createMany({ data: ['users.view', 'users.manage'].map((permission) => ({ hotelId, role: 'MANAGER', permission })), skipDuplicates: true });
      const manager = await db.user.create({ data: { hotelId, email: 'mudur@otelim.com', name: 'Müdür', role: 'MANAGER', passwordHash: await bcrypt.hash(PASSWORD, 4) } });
      const token = await loginToken(manager.email);
      const refused = await call('PUT', '/security/sso', { token, body: settings() });
      assert.equal(refused.statusCode, 403, refused.body);
      assert.equal(await db.hotelSso.count(), 0);
    });
  });
});
