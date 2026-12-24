import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { totpCode, totpStep } from '../../lib/totp.js';

/**
 * Süreli destek erişimi uçtan uca (modül 71) — gerçek PostgreSQL gerektirir: istek → otelin onayı → yalnız okuyan oturum →
 * bitiş. İddialar HTTP katmanında; platform hesabının iki adımlı girişi `platform-account.integration.test.js`'te.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const REASON = 'Fatura toplamı ekranda yanlış görünüyor, bakmamız gerekiyor';
const MINUTE_MS = 60_000;

describe('süreli destek erişimi (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let clearSessionCache;
  let clearSupportCache;
  let hotelId;
  let otherHotelId;
  let tokens;
  let supportToken;
  let colleagueToken;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.PLATFORM_LOGIN_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    ({ clearSessionCache } = await import('../../lib/sessions.js'));
    ({ clearSupportCache } = await import('../../lib/support-session.js'));
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
    await resetDatabase(db);
    // Platform kullanıcıları bir kez kurulur: iki adımlı giriş her testte yeniden kurulmasın.
    supportToken = await platformUser('Deniz Destek', 'deniz@flexai.test');
    colleagueToken = await platformUser('Can Destek', 'can@flexai.test');
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await db.supportAccess.deleteMany();
    await db.staffAlert.deleteMany();
    clearSessionCache();
    clearSupportCache();
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const suffix = randomUUID().slice(0, 8);
    const create = async (name) => (await db.hotel.create({ data: { name, code: `D-${randomUUID().slice(0, 8)}` } })).id;
    hotelId = await create('Destek Otel');
    otherHotelId = await create('Komşu Otel');
    tokens = {};
    for (const [key, role, hotel] of [
      ['admin', 'ADMIN', hotelId],
      ['manager', 'MANAGER', hotelId],
      ['desk', 'FRONT_DESK', hotelId],
      ['stranger', 'ADMIN', otherHotelId],
    ]) {
      const email = `${key}-${suffix}@destek.local`;
      await db.user.create({ data: { hotelId: hotel, email, name: key, role, passwordHash } });
      tokens[key] = (await ok(call('POST', '/auth/login', { body: { email, password: PASSWORD } }))).accessToken;
    }
  });

  const call = (method, url, { token, body } = {}) => app.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const ok = async (pending, status = 200) => {
    const response = await pending;
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };
  const refused = async (pending, status, code) => {
    const response = await pending;
    assert.equal(response.statusCode, status, response.body);
    if (code) assert.equal(response.json().code, code, response.body);
    return response.json();
  };

  async function platformUser(name, email) {
    await db.platformUser.create({ data: { email, name, passwordHash: await bcrypt.hash(PASSWORD, 4) } });
    const session = await ok(call('POST', '/platform/auth/login', { body: { email, password: PASSWORD } }));
    const { secret } = await ok(call('POST', '/platform/account/two-factor/setup', { token: session.accessToken, body: {} }));
    const confirmed = await ok(call('POST', '/platform/account/two-factor/confirm', { token: session.accessToken, body: { code: totpCode(secret, totpStep(new Date())) } }));
    return confirmed.session.accessToken;
  }

  const requestAccess = (token = supportToken, reason = REASON) => call('POST', `/platform/hotels/${hotelId}/support-access`, { token, body: { reason } });
  const decide = (accessId, action, token = tokens.admin) => call('POST', `/security/support-access/${accessId}/${action}`, { token });
  const open = (accessId, token = supportToken) => call('POST', `/platform/support-access/${accessId}/open`, { token });
  const approved = async () => {
    const { id } = await ok(requestAccess(), 201);
    await ok(decide(id, 'approve'));
    return id;
  };

  describe('istek ve karar', () => {
    it('istek otelin ziline düşer; yönetici onaylayınca 2 saat o anda başlar', async () => {
      const access = await ok(requestAccess(), 201);
      assert.equal(access.state, 'PENDING');
      assert.equal(access.supportName, 'Deniz Destek');
      const alert = await db.staffAlert.findFirst({ where: { hotelId, kind: 'SECURITY' } });
      assert.equal(alert.permission, 'users.manage');
      assert.equal(alert.body, REASON);
      await refused(open(access.id), 409, 'SUPPORT_ACCESS_CLOSED');

      const granted = await ok(decide(access.id, 'approve'));
      assert.equal(granted.state, 'ACTIVE');
      assert.ok(Math.abs(new Date(granted.expiresAt).getTime() - Date.now() - 120 * MINUTE_MS) < MINUTE_MS);
      assert.equal(await db.auditLog.count({ where: { hotelId, entity: 'SupportAccess', entityId: access.id } }), 1);
      const names = (await db.eventLog.findMany({ where: { hotelId, name: { startsWith: 'security.access.' } }, orderBy: { occurredAt: 'asc' } })).map((event) => event.name);
      assert.deepEqual(names, ['security.access.requested', 'security.access.granted']);
    });

    it('onay yalnız yöneticinindir ve şifre ister; müdür reddedebilir, resepsiyon isteği göremez', async () => {
      const { id } = await ok(requestAccess(), 201);
      await refused(decide(id, 'approve', tokens.manager), 403);
      await refused(call('GET', '/security/support-access/open', { token: tokens.desk }), 403);
      await db.userSession.updateMany({ data: { reauthAt: new Date(Date.now() - 11 * MINUTE_MS) } });
      clearSessionCache();
      await refused(decide(id, 'approve'), 403, 'REAUTH_REQUIRED');
      assert.equal((await db.supportAccess.findUnique({ where: { id } })).status, 'REQUESTED');
      const denied = await ok(decide(id, 'deny'));
      assert.equal(denied.state, 'DENIED');
      await refused(open(id), 409, 'SUPPORT_ACCESS_CLOSED');
    });

    it('başka otelin yöneticisi isteği görmez ve karar veremez', async () => {
      const { id } = await ok(requestAccess(), 201);
      assert.deepEqual((await ok(call('GET', '/security/support-access/open', { token: tokens.stranger }))).items, []);
      for (const action of ['approve', 'deny', 'end']) await refused(decide(id, action, tokens.stranger), 404);
      await refused(call('GET', `/security/support-access/${id}/log`, { token: tokens.stranger }), 404);
    });

    it('aynı anda iki istek açılırsa biri kalır; iki yönetici aynı anda karar verirse biri geçer', async () => {
      const responses = await Promise.all([requestAccess(), requestAccess(), requestAccess()]);
      assert.deepEqual(responses.map((response) => response.statusCode).sort(), [201, 409, 409]);
      assert.equal(responses.find((response) => response.statusCode === 409).json().code, 'SUPPORT_ACCESS_OPEN');
      // Başka destek kişisi kendi isteğini açabilir.
      await ok(requestAccess(colleagueToken), 201);

      const { id } = responses.find((response) => response.statusCode === 201).json().data;
      const decisions = await Promise.all([decide(id, 'approve'), decide(id, 'deny'), decide(id, 'approve')]);
      assert.deepEqual(decisions.map((response) => response.statusCode).sort(), [200, 409, 409]);
    });

    it('süresi geçen istek onaylanamaz; yenisi açılabilir', async () => {
      const { id } = await ok(requestAccess(), 201);
      await db.supportAccess.update({ where: { id }, data: { requestExpiresAt: new Date(Date.now() - 1000) } });
      await refused(decide(id, 'approve'), 409, 'SUPPORT_ACCESS_CHANGED');
      const next = await ok(requestAccess(), 201);
      assert.notEqual(next.id, id);
      const history = await ok(call('GET', '/security/support-access', { token: tokens.admin }));
      assert.deepEqual(history.items.map((item) => item.state), ['PENDING', 'TIMED_OUT']);
    });

    it('ekip isteğini geri çeker; bir başkasınınkine dokunamaz', async () => {
      const { id } = await ok(requestAccess(), 201);
      await refused(call('POST', `/platform/support-access/${id}/close`, { token: colleagueToken }), 404);
      const closed = await ok(call('POST', `/platform/support-access/${id}/close`, { token: supportToken }));
      assert.equal(closed.state, 'CANCELLED');
      await refused(decide(id, 'approve'), 409, 'SUPPORT_ACCESS_CHANGED');
    });
  });

  describe('destek oturumu', () => {
    it('görür ama değiştiremez; gizli alanlara, dosyalara ve kişisel uçlara giremez', async () => {
      await db.guest.create({ data: { hotelId, firstName: 'Ada', lastName: 'Kimlikli', idType: 'NATIONAL_ID', idNumber: '10000000146', birthDate: new Date('1990-05-05') } });
      const session = await ok(open(await approved()));
      const { accessToken: token } = session;
      assert.equal(session.refreshToken, null);
      assert.equal(session.hotel.id, hotelId);

      const guestId = (await ok(call('GET', '/guests', { token }))).items[0].id;
      const card = await ok(call('GET', `/guests/${guestId}`, { token }));
      assert.equal(card.lastName, 'Kimlikli');
      assert.equal(card.idNumber, '•••');
      assert.equal(card.birthDate, null);
      assert.ok(!JSON.stringify(card).includes('10000000146'));

      await refused(call('PATCH', `/guests/${guestId}`, { token, body: { firstName: 'Değişti' } }), 403, 'SUPPORT_READ_ONLY');
      await refused(call('POST', '/users', { token, body: {} }), 403, 'SUPPORT_READ_ONLY');
      await refused(call('POST', '/guests/merge', { token, body: {} }), 403, 'SUPPORT_READ_ONLY');
      for (const url of ['/payroll/runs', '/hr/documents', '/audit']) {
        const response = await call('GET', url, { token });
        assert.ok([403, 404].includes(response.statusCode), `${url} → ${response.statusCode}`);
      }
      for (const url of ['/auth/me', '/staff-alerts', '/jobs', `/invoices/${randomUUID()}/pdf`, `/accounting-export/batches/${randomUUID()}/file`]) {
        await refused(call('GET', url, { token }), 403, 'SUPPORT_READ_ONLY');
      }
      assert.equal((await db.guest.findUnique({ where: { id: guestId } })).firstName, 'Ada');
      // Otelin kendi kullanıcısı aynı kaydı maskesiz görür.
      assert.equal((await ok(call('GET', `/guests/${guestId}`, { token: tokens.admin }))).idNumber, '10000000146');
    });

    it('kendi isteğini onaylayamaz, platform uçlarına ve otelin yenilemesine geçemez', async () => {
      const id = await approved();
      const { accessToken: token } = await ok(open(id));
      const { id: second } = await ok(requestAccess(colleagueToken), 201);
      await refused(decide(second, 'approve', token), 403, 'SUPPORT_READ_ONLY');
      await refused(call('GET', '/platform/hotels', { token }), 401);
      await refused(call('GET', '/security/support-access', { token: supportToken }), 401);
    });

    it('otel her bakışı görür; arama metni kayda geçmez; engellenen istek işaretlidir', async () => {
      const id = await approved();
      const { accessToken: token } = await ok(open(id));
      await ok(call('GET', '/guests?search=Kimlikli', { token }));
      await ok(call('GET', '/rooms', { token }));
      await refused(call('POST', '/guests/merge', { token, body: {} }), 403, 'SUPPORT_READ_ONLY');

      const log = await ok(call('GET', `/security/support-access/${id}/log?limit=2`, { token: tokens.admin }));
      assert.deepEqual(log.items.map((item) => [item.method, item.path, item.blocked]), [['POST', '/guests/merge', true], ['GET', '/rooms', false]]);
      const rest = await ok(call('GET', `/security/support-access/${id}/log?limit=2&cursor=${encodeURIComponent(log.nextCursor)}`, { token: tokens.admin }));
      assert.deepEqual(rest.items.map((item) => item.path), ['/guests']);
      assert.equal(rest.nextCursor, null);
      assert.ok(log.modules.every((entry) => entry.moduleName));
      assert.equal(log.modules.at(-1).blocked, true);
      assert.equal((await ok(call('GET', '/security/support-access', { token: tokens.admin }))).items[0].views, 3);
    });

    it('otel kesince destek hemen dışarıda kalır; onay düşünce pasif destek kullanıcısı da', async () => {
      const id = await approved();
      const { accessToken: token } = await ok(open(id));
      await ok(call('GET', '/rooms', { token }));
      assert.equal((await ok(decide(id, 'end'))).state, 'ENDED');
      await refused(call('GET', '/rooms', { token }), 401);
      await refused(open(id), 409, 'SUPPORT_ACCESS_CLOSED');
      await refused(decide(id, 'end'), 409, 'SUPPORT_ACCESS_CHANGED');
      const closed = await db.eventLog.findFirst({ where: { hotelId, name: 'security.access.closed' } });
      assert.equal(closed.payload.by, 'HOTEL');
    });

    it('destek kişisinin şifresi değişince otele açtığı oturum da düşer; yeni şifreyle yeniden açılır', async () => {
      const platformToken = await platformUser('Ece Destek', `ece-${randomUUID().slice(0, 8)}@flexai.test`);
      const { id } = await ok(requestAccess(platformToken), 201);
      await ok(decide(id, 'approve'));
      const { accessToken: token } = await ok(open(id, platformToken));
      await ok(call('GET', '/rooms', { token }));
      const renewed = await ok(call('POST', '/platform/account/password', { token: platformToken, body: { currentPassword: PASSWORD, newPassword: 'Deniz-Kabugu-77' } }));
      await refused(call('GET', '/rooms', { token }), 401);
      const again = await ok(open(id, renewed.accessToken));
      await ok(call('GET', '/rooms', { token: again.accessToken }));
    });

    it('süre dolunca token geçse bile erişim kapanır', async () => {
      const id = await approved();
      const { accessToken: token } = await ok(open(id));
      await db.supportAccess.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      clearSupportCache();
      await refused(call('GET', '/rooms', { token }), 401);
      const [row] = (await ok(call('GET', `/platform/hotels/${hotelId}/support-access`, { token: supportToken }))).items;
      assert.equal(row.state, 'EXPIRED');
      assert.equal(row.mine, true);
    });
  });
});
