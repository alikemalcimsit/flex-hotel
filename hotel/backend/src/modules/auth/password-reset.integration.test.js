import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { totpCode, totpStep } from '../../lib/totp.js';

/**
 * "Şifremi unuttum" uçtan uca (modül 71) — gerçek PostgreSQL gerektirir. Posta gerçekten gitmez, yakalanır. Sınanan: yanıt hesabı
 * ele vermez; bağlantı tek kullanımlık, kısa ömürlü ve başka koşullarda ölür; iki adımlı giriş atlanamaz; sınırlar.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const NEW_PASSWORD = 'Deniz-Kabugu-77';
const MINUTE_MS = 60_000;

describe('şifremi unuttum (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let mailer;
  let sessions;
  let hotelId;
  let user;
  /** @type {Array<{ to: string, subject: string, text: string }>} */ let mails;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    process.env.PANEL_URL = 'https://panel.ornek.test/';
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    sessions = await import('../../lib/sessions.js');
    mailer = await import('../demo/mailer.js');
    const { buildApp } = await import('../../app.js');
    app = await buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
    await resetDatabase(db);
  });

  after(async () => {
    mailer?.setPlatformMailer(null);
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await db.$transaction([
      db.eventLog.deleteMany(),
      db.auditLog.deleteMany(),
      db.loginThrottle.deleteMany(),
      db.passwordReset.deleteMany(),
      db.userRecoveryCode.deleteMany(),
      db.userTwoFactor.deleteMany(),
      db.userSession.deleteMany(),
      db.refreshToken.deleteMany(),
      db.user.deleteMany(),
    ]);
    sessions.clearSessionCache();
    mails = [];
    mailer.setPlatformMailer(async (message) => {
      mails.push(message);
      return 'SENT';
    });
    const hotel = await db.hotel.create({ data: { name: 'Şifre Otel', code: `S-${randomUUID().slice(0, 8)}` } });
    hotelId = hotel.id;
    user = await db.user.create({ data: { hotelId, email: 'elif@sifre.local', name: 'Elif', role: 'FRONT_DESK', passwordHash: await bcrypt.hash(PASSWORD, 4) } });
  });

  const call = (method, url, { token, body, headers = {} } = {}) =>
    app.inject({ method, url, payload: body, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const login = (password, email = user.email) => call('POST', '/auth/login', { body: { email, password } });
  const ask = (email = user.email) => call('POST', '/auth/password-reset', { body: { email } });
  const check = (token) => call('POST', '/auth/password-reset/check', { body: { token } });
  const complete = (token, password = NEW_PASSWORD, headers) => call('POST', '/auth/password-reset/complete', { body: { token, password }, headers });
  const eventually = async (read, message) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const value = await read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    return assert.fail(message);
  };
  const tokenIn = (mail) => /#token=([\w-]+)/.exec(mail.text)[1];
  /** Bağlantı ister, postadaki belirteci döner. */
  const linkToken = async (email = user.email) => {
    const count = mails.length;
    assert.equal((await ask(email)).statusCode, 200);
    await eventually(() => mails.length > count, 'posta gelmedi');
    return tokenIn(mails.at(-1));
  };
  /** Yanıttan sonra yürüyen iş bitsin: kayıtlı olmayan adresin işi, ardından istenen kayıtlı adresinkinden önce biter. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  it('kayıtlı ve kayıtlı olmayan adres aynı yanıtı alır; posta yalnız hesabın sahibine gider, belirteç düz saklanmaz', async () => {
    const [known, unknown] = [await ask('  ELIF@sifre.local '), await ask('yok@sifre.local')];
    assert.equal(known.statusCode, 200, known.body);
    assert.equal(known.body, unknown.body);
    await eventually(() => mails.length > 0, 'posta gelmedi');
    await settle();
    assert.deepEqual(mails.map((mail) => mail.to), [user.email]);
    assert.match(mails[0].text, /https:\/\/panel\.ornek\.test\/sifre-yenile#token=[\w-]{43}\n/);
    const [row] = await db.passwordReset.findMany();
    assert.ok(!JSON.stringify(row).includes(tokenIn(mails[0])));
    assert.equal(await db.eventLog.count({ where: { name: 'security.password.reset' } }), 1);
  });

  it('yavaş posta sunucusu yanıtı bekletmez', async () => {
    let release;
    mailer.setPlatformMailer(() => new Promise((resolve) => { release = () => resolve('SENT'); }));
    assert.equal((await ask()).statusCode, 200);
    await eventually(() => release, 'posta denenmedi');
    release();
  });

  it('yeni şifre geçer, eskisi geçmez; oturumlar kapanır, kilit açılır, bağlantı bir kez çalışır, kişiye haber gider', async () => {
    const session = (await login(PASSWORD)).json().data;
    for (let attempt = 0; attempt < 5; attempt += 1) await login('yanlis-sifre');
    assert.equal((await login(PASSWORD)).statusCode, 429, 'hesap kilitli');

    const token = await linkToken();
    const seen = await check(token);
    assert.deepEqual(seen.json().data, { email: user.email, minPasswordLength: 8 });
    assert.equal((await check(token)).statusCode, 200, 'bakmak bağlantıyı tüketmez');

    const done = await complete(token, NEW_PASSWORD, { 'x-actor': 'baskasi@kotu.site' });
    assert.equal(done.statusCode, 200, done.body);
    assert.equal(done.json().data.accessToken, undefined, 'bağlantı oturum açmaz');
    assert.equal((await call('GET', '/auth/me', { token: session.accessToken })).statusCode, 401);
    assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).statusCode, 401);
    assert.equal((await login(NEW_PASSWORD)).statusCode, 200);
    assert.equal((await login(PASSWORD)).statusCode, 401);

    const again = await complete(token, 'Baska-Sifre-88');
    assert.deepEqual([again.statusCode, again.json().code], [410, 'RESET_LINK_INVALID']);
    await eventually(() => mails.length === 2, 'haber postası gelmedi');
    assert.match(mails[1].subject, /yenilendi/);
    assert.ok(!mails[1].text.includes(NEW_PASSWORD));
    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id } });
    assert.deepEqual([audit.actor, audit.changedFields], [user.email, ['passwordReset']], 'denetim izinde bağlantının sahibi yazar');
    assert.deepEqual((await db.eventLog.findMany({ where: { name: 'security.password.reset' }, orderBy: { createdAt: 'asc' } })).map((row) => row.payload.step), ['REQUESTED', 'COMPLETED']);
  });

  it('iki adımlı giriş yerinde kalır; kod sayacı sıfırlanmaz', async () => {
    const session = (await login(PASSWORD)).json().data;
    const { secret } = (await call('POST', '/auth/two-factor/setup', { token: session.accessToken })).json().data;
    assert.equal((await call('POST', '/auth/two-factor/confirm', { token: session.accessToken, body: { code: totpCode(secret, totpStep(new Date())) } })).statusCode, 200);
    await db.loginThrottle.create({ data: { key: `code:${user.id}`, failures: 5, lockedUntil: new Date(Date.now() + 10 * MINUTE_MS) } });

    assert.equal((await complete(await linkToken())).statusCode, 200);
    const next = (await login(NEW_PASSWORD)).json().data;
    assert.equal(next.twoFactorRequired, true);
    assert.equal(next.accessToken, undefined);
    const guess = await call('POST', '/auth/login/two-factor', { body: { challengeToken: next.challengeToken, code: '000000' } });
    assert.equal(guess.json().code, 'LOGIN_LOCKED', 'e-postayı ele geçiren, kod denemeye baştan başlayamaz');
  });

  it('süresi dolan, e-postası / şifresi değişen, pasif hesabın bağlantısı ve uydurma belirteç aynı yanıtı alır', async () => {
    const cases = {
      'süresi dolmuş': () => db.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } }),
      'e-posta değişti': () => db.user.update({ where: { id: user.id }, data: { email: 'elif.yeni@sifre.local' } }),
      'şifre sonradan değişti': () => db.user.update({ where: { id: user.id }, data: { passwordChangedAt: new Date() } }),
      'hesap pasif': () => db.user.update({ where: { id: user.id }, data: { isActive: false } }),
      'hesap silindi': () => db.user.update({ where: { id: user.id }, data: { deletedAt: new Date() } }),
    };
    for (const [name, change] of Object.entries(cases)) {
      const token = await linkToken();
      await change();
      for (const response of [await check(token), await complete(token)]) assert.deepEqual([response.statusCode, response.json().code], [410, 'RESET_LINK_INVALID'], name);
      await db.passwordReset.deleteMany();
      await db.user.update({ where: { id: user.id }, data: { email: 'elif@sifre.local', passwordChangedAt: null, isActive: true, deletedAt: null } });
    }
    assert.equal((await complete('uydurma')).json().code, 'RESET_LINK_INVALID');
    assert.equal((await login(PASSWORD)).statusCode, 200, 'şifre hiç değişmedi');
  });

  it('pasif hesaba bağlantı gitmez', async () => {
    await db.user.update({ where: { id: user.id }, data: { isActive: false } });
    assert.equal((await ask()).statusCode, 200);
    await settle();
    assert.deepEqual(mails, []);
  });

  it('aynı bağlantı aynı anda iki kez kullanılırsa yalnız biri geçer; kullanılınca öteki bağlantılar da ölür', async () => {
    const [first, second] = [await linkToken(), await linkToken()];
    const results = await Promise.all([complete(second, NEW_PASSWORD), complete(second, 'Baska-Sifre-88')]);
    assert.deepEqual(results.map((response) => response.statusCode).sort(), [200, 410]);
    assert.equal((await complete(first)).statusCode, 410);
  });

  it('saatte en çok üç posta gider, aynı anda istense de; bir saat sonra hak yenilenir', async () => {
    await Promise.all(Array.from({ length: 8 }, () => ask()));
    await eventually(() => mails.length === 3, 'üç posta beklendi');
    await settle();
    assert.equal(mails.length, 3);
    for (const mail of mails) assert.equal((await check(tokenIn(mail))).statusCode, 200, 'gönderilen her bağlantı çalışır');
    await db.passwordReset.updateMany({ data: { createdAt: new Date(Date.now() - 61 * MINUTE_MS) } });
    await linkToken();
  });

  it('zayıf, kısa ya da e-postayla aynı şifre reddedilir; bağlantı elde kalır', async () => {
    await db.hotelSecurityPolicy.create({ data: { hotelId, twoFactorRoles: [], twoFactorGraceDays: 14, minPasswordLength: 16 } });
    const token = await linkToken();
    assert.equal((await check(token)).json().data.minPasswordLength, 16);
    assert.equal((await complete(token, '12345678')).statusCode, 400);
    for (const password of [NEW_PASSWORD, 'elif@sifre.local']) {
      const response = await complete(token, password);
      assert.equal(response.statusCode, 422, response.body);
      assert.ok(response.json().fields.password);
    }
    assert.equal((await complete(token, 'Uzun-Bir-Deniz-Kabugu-77')).statusCode, 200);
  });

  it('posta ayarı yoksa "gönderdik" denmez; gitmeyen posta saatlik hakkı yemez', async () => {
    mailer.setPlatformMailer(null);
    delete process.env.PLATFORM_SMTP_URL;
    for (const email of [user.email, 'yok@sifre.local']) assert.deepEqual([(await ask(email)).statusCode, (await ask(email)).json().code], [409, 'MAIL_NOT_CONFIGURED']);

    let attempts = 0;
    mailer.setPlatformMailer(async () => {
      attempts += 1;
      return 'FAILED';
    });
    for (let round = 1; round <= 4; round += 1) {
      await ask();
      await eventually(async () => attempts === round && (await db.passwordReset.count()) === 0, `${round}. deneme`);
    }
  });

  it('posta kişinin panel dilinde', async () => {
    await db.user.update({ where: { id: user.id }, data: { locale: 'en' } });
    await linkToken();
    assert.equal(mails[0].subject, 'Reset your FlexHotel password');
  });

  it('bakım: süresi iki gün önce dolmuş kayıtlar silinir', async () => {
    await linkToken();
    await linkToken();
    const [old] = await db.passwordReset.findMany({ take: 1 });
    await db.passwordReset.update({ where: { id: old.id }, data: { expiresAt: new Date(Date.now() - 3 * 24 * 60 * MINUTE_MS) } });
    assert.equal((await sessions.purgeLoginRecords()).resets, 1);
    assert.equal(await db.passwordReset.count(), 1);
  });
});
