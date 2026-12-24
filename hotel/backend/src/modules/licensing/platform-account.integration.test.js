import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { totpCode, totpStep } from '../../lib/totp.js';

/** Platform hesabının iki adımlı girişi ve şifresi (modül 71) — gerçek PostgreSQL gerektirir. */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Platform-Feneri-42';
const NEW_PASSWORD = 'Platform-Kabugu-77';
const EMAIL = 'ekip@flexai.test';

describe('platform hesabının güvenliği (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let resetDatabase;
  let userId;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.PLATFORM_LOGIN_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
  });
  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetDatabase(db);
    userId = (await db.platformUser.create({ data: { email: EMAIL, name: 'Ekip', passwordHash: await bcrypt.hash(PASSWORD, 4) } })).id;
  });

  const call = (method, url, { token, body } = {}) => app.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const data = async (pending, status = 200) => {
    const response = await pending;
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };
  const refused = async (pending, status, code) => {
    const response = await pending;
    assert.equal(response.statusCode, status, response.body);
    if (code) assert.equal(response.json().code, code, response.body);
  };
  const login = (password = PASSWORD) => call('POST', '/platform/auth/login', { body: { email: EMAIL, password } });
  const codeOf = async (secret) => {
    await db.platformTwoFactor.updateMany({ data: { lastUsedStep: null } });
    return totpCode(secret, totpStep(new Date()));
  };
  const enrol = async (token, body = {}) => {
    const { secret } = await data(call('POST', '/platform/account/two-factor/setup', { token, body }));
    const { recoveryCodes, session } = await data(call('POST', '/platform/account/two-factor/confirm', { token, body: { code: totpCode(secret, totpStep(new Date())) } }));
    return { secret, recoveryCodes, token: session.accessToken };
  };
  const secondStep = (challengeToken, code) => call('POST', '/platform/auth/login/two-factor', { body: { challengeToken, code } });

  it('kurmadan otellere giremez; kurunca girer; sonraki girişte kod sorulur', async () => {
    const first = await data(login());
    assert.deepEqual(first.user.twoFactor, { enabled: false, setupRequired: true });
    await refused(call('GET', '/platform/hotels', { token: first.accessToken }), 403, 'TWO_FACTOR_SETUP_REQUIRED');
    assert.equal((await data(call('GET', '/platform/me', { token: first.accessToken }))).user.email, EMAIL);

    const { secret, recoveryCodes, token } = await enrol(first.accessToken);
    assert.equal(recoveryCodes.length, 10);
    await data(call('GET', '/platform/hotels', { token }));
    // Kurulumdan önceki token artık geçmez.
    await refused(call('GET', '/platform/me', { token: first.accessToken }), 401);

    const challenge = await data(login());
    assert.equal(challenge.twoFactorRequired, true);
    assert.equal(challenge.accessToken, undefined);
    await refused(call('GET', '/platform/me', { token: challenge.challengeToken }), 401);
    await refused(secondStep(challenge.challengeToken, '000000'), 422);
    const code = await codeOf(secret);
    const session = await data(secondStep(challenge.challengeToken, code));
    assert.deepEqual(session.user.twoFactor, { enabled: true, setupRequired: false });
    await refused(secondStep(challenge.challengeToken, code), 422);

    const used = await data(secondStep((await data(login())).challengeToken, recoveryCodes[0]));
    assert.ok(used.accessToken);
    assert.equal((await data(call('GET', '/platform/account', { token: used.accessToken }))).twoFactor.recoveryCodesLeft, 9);
    await refused(secondStep((await data(login())).challengeToken, recoveryCodes[0]), 422);
  });

  it('art arda hatalı kod bekletir', async () => {
    await enrol((await data(login())).accessToken);
    const { challengeToken } = await data(login());
    const statuses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) statuses.push((await secondStep(challengeToken, '000000')).statusCode);
    assert.equal(statuses[0], 422);
    assert.equal(statuses.at(-1), 429);
  });

  it('aynı anda gelen hatalı şifreler tek tek sayılır ve hesabı bekletir', async () => {
    await Promise.all(Array.from({ length: 5 }, () => refused(login('yanlis-sifre'), 401)));
    const user = await db.platformUser.findFirst({ where: { email: EMAIL } });
    assert.equal(user.failedLogins, 5);
    assert.ok(user.lockedUntil > new Date());
    await refused(login(), 401);
  });

  it('telefon değiştirmek ve kod yenilemek şifre ister; yenisi onaylanana kadar eskisi geçerli', async () => {
    const { token, secret } = await enrol((await data(login())).accessToken);
    await refused(call('POST', '/platform/account/two-factor/setup', { token, body: {} }), 422);
    await refused(call('POST', '/platform/account/two-factor/recovery-codes', { token, body: { password: 'yanlis-sifre' } }), 422);
    await data(call('POST', '/platform/account/two-factor/setup', { token, body: { password: PASSWORD } }));
    await data(secondStep((await data(login())).challengeToken, await codeOf(secret)));
    assert.equal((await data(call('POST', '/platform/account/two-factor/recovery-codes', { token, body: { password: PASSWORD } }))).recoveryCodes.length, 10);
  });

  it('şifre değişince eski token ve yarım kalan giriş düşer; bu ekran yeni token ile sürer', async () => {
    const { token, secret } = await enrol((await data(login())).accessToken);
    const { challengeToken } = await data(login());
    await refused(call('POST', '/platform/account/password', { token, body: { currentPassword: 'yanlis-sifre', newPassword: NEW_PASSWORD } }), 422);
    const renewed = await data(call('POST', '/platform/account/password', { token, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } }));
    await refused(call('GET', '/platform/me', { token }), 401);
    await data(call('GET', '/platform/me', { token: renewed.accessToken }));
    await refused(secondStep(challengeToken, await codeOf(secret)), 401);
    await refused(login(PASSWORD), 401);
    assert.equal((await data(login(NEW_PASSWORD))).twoFactorRequired, true);
    const actions = (await db.platformAudit.findMany({ where: { who: EMAIL }, orderBy: { at: 'asc' } })).map((row) => row.action);
    assert.ok(actions.includes('two_factor.enabled') && actions.includes('password.changed') && actions.includes('login.succeeded'), actions.join(', '));
  });

  it('şifreleme anahtarı yoksa kurulum istenmez ama otele de girilemez', async () => {
    const key = process.env.SETTINGS_SECRET_KEY;
    delete process.env.SETTINGS_SECRET_KEY;
    try {
      const { accessToken, user } = await data(login());
      assert.deepEqual(user.twoFactor, { enabled: false, setupRequired: false });
      await data(call('GET', '/platform/hotels', { token: accessToken }));
      assert.equal((await data(call('GET', '/platform/account', { token: accessToken }))).twoFactorUnavailable, true);
      await refused(call('POST', '/platform/support-access/7d2b7f4e-1c55-4b0c-9a51-2f2f3a5b1c11/open', { token: accessToken }), 403);
    } finally {
      process.env.SETTINGS_SECRET_KEY = key;
    }
    assert.ok(userId);
  });
});
