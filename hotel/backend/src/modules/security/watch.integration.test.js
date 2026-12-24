import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';

/** Güvenlik olayları ve şüpheli hareket uyarıları (modül 71) — gerçek PostgreSQL gerektirir. */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
/** İstanbul'da 14:00 ve 23:30. */
const DAYTIME = new Date('2026-12-24T11:00:00Z');
const NIGHT = new Date('2026-12-24T20:30:00Z');

describe('güvenlik olayları ve uyarılar (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let contracts;
  let watch;
  let hotelId;
  let users;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    contracts = await import('@hotelos/hotel-contracts');
    watch = await import('./data-watch.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
    await resetDatabase(db);
  });
  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await db.$transaction([db.loginThrottle.deleteMany(), db.staffAlert.deleteMany(), db.eventLog.deleteMany()]);
    watch.clearDataWatch();
    hotelId = (await db.hotel.create({ data: { name: 'Olay Otel', code: `O-${randomUUID().slice(0, 8)}`, timezone: 'Europe/Istanbul' } })).id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const suffix = randomUUID().slice(0, 6);
    users = {};
    for (const [key, role] of [['admin', 'ADMIN'], ['manager', 'MANAGER'], ['desk', 'FRONT_DESK'], ['desk2', 'FRONT_DESK'], ['desk3', 'FRONT_DESK'], ['cash', 'ACCOUNTANT']]) {
      const known = contracts.ROLES.includes(role) ? role : 'FRONT_DESK';
      users[key] = await db.user.create({ data: { hotelId, email: `${key}-${suffix}@olay.local`, name: key, role: known, passwordHash } });
    }
  });

  const call = (method, url, { token, body } = {}) => app.inject({ method, url, payload: body, headers: { 'user-agent': 'Mozilla/5.0 Chrome/143.0.0.0', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const ok = async (pending, status = 200) => {
    const response = await pending;
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };
  const tokenOf = async (user) => (await ok(call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } }))).accessToken;
  const fail = (user) => call('POST', '/auth/login', { body: { email: user.email, password: 'yanlis-bir-sifre' } });
  const eventually = async (read, message) => {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const value = await read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return assert.fail(message);
  };
  const alerts = (where = {}) => db.staffAlert.findMany({ where: { hotelId, kind: 'SECURITY', ...where } });
  const authOf = (user) => ({ hotelId, userId: user.id, email: user.email });
  const ids = (count, prefix = 'g') => Array.from({ length: count }, (_, index) => `${prefix}-${index}`);

  it('giriş, yetki ve anahtar değişiklikleri kişi adı ve cihazla listelenir; süzgeç ve sayfalama çalışır', async () => {
    const token = await tokenOf(users.admin);
    const { email, name, updatedAt } = users.desk;
    await ok(call('PUT', `/users/${users.desk.id}`, { token, body: { email, name, role: 'MANAGER', isActive: true, expectedUpdatedAt: updatedAt.toISOString() } }));
    await fail(users.desk2);
    await eventually(() => db.eventLog.findFirst({ where: { hotelId, name: 'security.login.failed' } }), 'hatalı giriş olayı yazılmadı');

    const all = await ok(call('GET', '/security/events', { token }));
    assert.deepEqual(new Set(all.items.map((item) => item.name)), new Set(['security.login.failed', 'security.permission.changed', 'security.login.succeeded']));
    const change = all.items.find((item) => item.name === 'security.permission.changed');
    assert.deepEqual([change.person.name, change.actorName, change.detail.change, change.detail.previousRole, change.detail.role], ['desk', 'admin', 'ROLE_CHANGED', 'FRONT_DESK', 'MANAGER']);
    const entry = all.items.find((item) => item.name === 'security.login.succeeded');
    assert.match(entry.device.name, /Chrome/);
    assert.ok(!JSON.stringify(all).includes(hotelId), 'gövdede ham kimlik taşınmaz');

    const logins = await ok(call('GET', '/security/events?group=LOGIN&limit=1', { token }));
    assert.equal(logins.items.length, 1);
    const next = await ok(call('GET', `/security/events?group=LOGIN&limit=5&cursor=${encodeURIComponent(logins.nextCursor)}`, { token }));
    assert.equal(next.items.length, 1);
    assert.notEqual(next.items[0].id, logins.items[0].id);
    assert.equal(next.nextCursor, null);
  });

  it('denetim izni olmayan listeyi göremez; başka otelin olayı karışmaz', async () => {
    assert.equal((await call('GET', '/security/events', { token: await tokenOf(users.desk) })).statusCode, 403);
    const other = await db.hotel.create({ data: { name: 'Öteki', code: `X-${randomUUID().slice(0, 8)}` } });
    await db.eventLog.create({ data: { id: randomUUID(), hotelId: other.id, name: 'security.login.failed', payload: { hotelId: other.id, userId: users.desk.id, step: 'PASSWORD', failures: 1, locked: false }, actor: 'system', correlationId: randomUUID(), occurredAt: new Date() } });
    const { items } = await ok(call('GET', '/security/events?group=LOGIN', { token: await tokenOf(users.admin) }));
    assert.ok(items.every((item) => item.name !== 'security.login.failed'));
  });

  it('hesap kilitlenince yöneticinin ziline tek uyarı düşer', async () => {
    for (let attempt = 0; attempt < contracts.LOGIN_LOCK_AFTER_FAILURES + 2; attempt += 1) await fail(users.desk);
    const [alert] = await eventually(async () => {
      const rows = await alerts();
      return rows.length > 0 && rows;
    }, 'kilit uyarısı düşmedi');
    assert.equal(alert.severity, 'WARNING');
    assert.equal(alert.entityId, users.desk.id);
    assert.equal(alert.permission, 'users.manage');
    assert.match(alert.title, /^desk: art arda \d+ hatalı giriş/);
    assert.equal((await alerts()).length, 1);
  });

  it('kısa sürede çok sayıda farklı hesapta hata: tek kritik uyarı', async () => {
    const targets = [users.manager, users.desk, users.desk2, users.desk3, users.cash];
    assert.equal(targets.length, contracts.LOGIN_SPRAY_ACCOUNTS);
    for (const user of targets.slice(0, -1)) await fail(user);
    await eventually(async () => (await db.eventLog.count({ where: { hotelId, name: 'security.login.failed' } })) === targets.length - 1, 'olaylar yazılmadı');
    assert.equal((await alerts()).length, 0, 'eşikten önce uyarı yok');
    await fail(targets.at(-1));
    await eventually(async () => (await alerts({ severity: 'CRITICAL' })).length === 1, 'deneme uyarısı düşmedi');
  });

  it('dosya indirme olay yazar; mesai dışındaysa zile de düşer', async () => {
    await watch.recordExport(authOf(users.cash), 'PAYROLL', DAYTIME);
    assert.equal((await alerts()).length, 0);
    await watch.recordExport(authOf(users.cash), 'PAYROLL', NIGHT);
    const [alert] = await alerts();
    assert.equal(alert.title, 'cash mesai dışında dosya indirdi (bordro)');
    const events = await db.eventLog.findMany({ where: { hotelId, name: 'security.data.exported' }, orderBy: { occurredAt: 'asc' } });
    assert.deepEqual(events.map((event) => [event.payload.kind, event.payload.offHours]), [['PAYROLL', false], ['PAYROLL', true]]);
  });

  it('gerçek indirme ucu olayı yazar; olmayan dosya yazmaz', async () => {
    const token = await tokenOf(users.admin);
    const promotion = await db.promotion.create({ data: { hotelId, name: 'Erken', discountType: 'PERCENT', discountValue: 10, createdBy: 'test' } });
    const batchId = randomUUID();
    const url = `/promotions/${promotion.id}/coupons/export?batchId=${batchId}`;
    assert.equal((await call('GET', url, { token })).statusCode, 404);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'security.data.exported' } }), 0);
    await db.coupon.create({ data: { hotelId, promotionId: promotion.id, code: `K${randomUUID().slice(0, 6).toUpperCase()}`, batchId, createdBy: 'test' } });
    await ok(call('GET', url, { token }));
    const [event] = await db.eventLog.findMany({ where: { hotelId, name: 'security.data.exported' } });
    assert.deepEqual([event.payload.kind, event.payload.userId, event.actor], ['COUPONS', users.admin.id, users.admin.email]);
  });

  it('toplu misafir okuma: farklı kart sayılır, yinelenen sayılmaz; gece eşiği düşük; pencere başına tek uyarı', async () => {
    const auth = authOf(users.desk);
    const { BULK_READ_GUESTS, BULK_READ_GUESTS_OFF_HOURS } = contracts;
    for (let repeat = 0; repeat < 10; repeat += 1) await watch.countGuestReads(auth, ids(100), NIGHT);
    assert.equal((await alerts()).length, 0, 'aynı liste yenilenince sayı artmaz');
    await watch.countGuestReads(auth, ids(BULK_READ_GUESTS_OFF_HOURS), NIGHT);
    await watch.countGuestReads(auth, ids(BULK_READ_GUESTS_OFF_HOURS, 'h'), NIGHT);
    assert.equal((await alerts()).length, 1);
    assert.equal((await alerts())[0].severity, 'CRITICAL');
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'security.data.bulk_read' } }), 1);

    const day = authOf(users.manager);
    await watch.countGuestReads(day, ids(BULK_READ_GUESTS - 1), DAYTIME);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'security.data.bulk_read' } }), 1);
    await watch.countGuestReads(day, ids(1, 'son'), DAYTIME);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'security.data.bulk_read' } }), 2);
  });

  it('misafir listesi ve kartı sayaca gerçekten girer', async () => {
    const token = await tokenOf(users.desk);
    await db.guest.createMany({ data: ids(3).map((lastName) => ({ hotelId, firstName: 'Misafir', lastName })) });
    const { items } = await ok(call('GET', '/guests', { token }));
    await ok(call('GET', `/guests/${items[0].id}`, { token }));
    // İstekler 3 farklı kart saydırdı (tek kart zaten listedeydi): eşiğe bir eksik kala uyarı yok, bir kart daha gelince var.
    const now = new Date();
    const limit = contracts.isOffHours(now, 'Europe/Istanbul') ? contracts.BULK_READ_GUESTS_OFF_HOURS : contracts.BULK_READ_GUESTS;
    await watch.countGuestReads(authOf(users.desk), ids(limit - 4), now);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'security.data.bulk_read' } }), 0);
    await watch.countGuestReads(authOf(users.desk), ids(1, 'son'), now);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'security.data.bulk_read' } }), 1);
  });
});
