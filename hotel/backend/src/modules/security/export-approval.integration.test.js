import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';

/** Kişisel veri dosyası indirme kapısı (modül 71) — gerçek PostgreSQL gerektirir. */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const HOUR_MS = 3_600_000;

describe('dosya indirme onayı (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let hotelId;
  let users;
  let run;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
    await resetDatabase(db);
  });
  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    hotelId = (await db.hotel.create({ data: { name: 'Dosya Otel', code: `D-${randomUUID().slice(0, 8)}`, timezone: 'Europe/Istanbul' } })).id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    users = {};
    for (const [key, role] of [['admin', 'ADMIN'], ['manager', 'MANAGER'], ['cash', 'ACCOUNTING'], ['desk', 'FRONT_DESK']]) {
      const user = await db.user.create({ data: { hotelId, email: `${key}-${hotelId.slice(0, 6)}@dosya.local`, name: key, role, passwordHash } });
      users[key] = { ...user, token: (await good('POST', '/auth/login', null, { email: user.email, password: PASSWORD })).accessToken };
    }
    run = await db.payrollRun.create({ data: { hotelId, year: 2026, month: 11, kind: 'MONTHLY', sequence: 1, number: 'BRD-2026-11', status: 'APPROVED', createdBy: 'test' } });
  });

  const call = (method, url, user, body) => app.inject({ method, url, payload: body, headers: user ? { authorization: `Bearer ${user.token}` } : {} });
  async function good(method, url, user, body) {
    const response = await call(method, url, user, body);
    assert.ok(response.statusCode < 300, `${method} ${url} → ${response.statusCode} ${response.body}`);
    return response.json().data;
  }
  const download = (user) => call('GET', `/payroll/runs/${run.id}/export?kind=ACCOUNTANT`, user);
  const ask = (user, reason = 'Muhasebeciye gidecek') => call('POST', '/security/export-approvals', user, { kind: 'PAYROLL', resourceId: run.id, reason });
  const decide = (user, approvalId) => call('POST', `/approvals/${approvalId}/grant`, user, {});
  async function turnOn() {
    const { policy } = await good('GET', '/security/policy', users.admin);
    const { twoFactorRoles, twoFactorGraceDays, minPasswordLength, updatedAt } = policy;
    return call('PUT', '/security/policy', users.admin, { twoFactorRoles, twoFactorGraceDays, minPasswordLength, exportApproval: true, expectedUpdatedAt: updatedAt });
  }
  const eventually = async (read, message) => {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const value = await read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return assert.fail(message);
  };

  it('kural kapalıyken yalnız şifre sorulur; yetkisiz kişiye şifre bile sorulmaz', async () => {
    assert.equal((await download(users.cash)).statusCode, 200);
    assert.equal((await ask(users.cash)).json().code, 'EXPORT_APPROVAL_OFF');
    await db.userSession.updateMany({ where: { userId: { in: [users.cash.id, users.desk.id] } }, data: { reauthAt: new Date(Date.now() - 11 * 60_000) } });
    assert.equal((await download(users.cash)).json().code, 'REAUTH_REQUIRED');
    assert.equal((await download(users.desk)).json().code, 'FORBIDDEN');
    await good('POST', '/auth/reauthenticate', users.cash, { password: PASSWORD });
    assert.equal((await download(users.cash)).statusCode, 200);
  });

  it('kural açıkken: istek → kendi onaylayamaz → başkası onaylar → 24 saat iner; onay yalnız o kişiye ve o dosyaya', async () => {
    await good('PUT', '/security/policy', users.admin, { twoFactorRoles: [], twoFactorGraceDays: 14, minPasswordLength: 8, exportApproval: false, expectedUpdatedAt: null });
    assert.equal((await turnOn()).statusCode, 200);

    const blocked = (await download(users.cash)).json();
    assert.equal(blocked.code, 'EXPORT_APPROVAL_REQUIRED');
    assert.deepEqual(blocked.details, { kind: 'PAYROLL', resourceId: run.id, label: 'Bordro BRD-2026-11', requestedAt: null });
    assert.equal((await ask(users.desk)).statusCode, 403, 'bordroyu göremeyen onay da isteyemez');
    assert.equal((await ask(users.cash, 'yok')).statusCode, 400);

    // Çift tıklama tek istek açar.
    const [first, second] = (await Promise.all([ask(users.cash), ask(users.cash)])).map((response) => response.json().data);
    assert.equal(first.approvalId, second.approvalId);
    assert.ok((await download(users.cash)).json().details.requestedAt, 'bekleyen istek pencerede görünür');
    const { approvalId } = first;
    // Onay yetkisi olan kişi de kendi isteğini onaylayamaz.
    const own = (await ask(users.admin)).json().data.approvalId;
    assert.notEqual((await decide(users.admin, own)).statusCode, 200);
    assert.equal((await decide(users.manager, approvalId)).statusCode, 200);
    assert.equal((await download(users.cash)).statusCode, 200);
    assert.equal((await download(users.admin)).json().code, 'EXPORT_APPROVAL_REQUIRED', 'onay başkasına geçmez');

    const alert = await eventually(() => db.staffAlert.findFirst({ where: { hotelId, kind: 'APPROVAL_DECIDED', userId: users.cash.id } }), 'isteyene haber gitmedi');
    assert.deepEqual([alert.title, alert.link], ['Dosya indirme onaylandı: Bordro BRD-2026-11', `/bordro/${run.id}`]);

    await db.approval.update({ where: { id: approvalId }, data: { decidedAt: new Date(Date.now() - 25 * HOUR_MS) } });
    assert.equal((await download(users.cash)).json().code, 'EXPORT_APPROVAL_REQUIRED', '24 saat sonra düşer');
  });

  it('ret isteyene gerekçesiyle yazılır; yeniden istenebilir; başka otelin kaydı 404', async () => {
    assert.equal((await turnOn()).statusCode, 200);
    const { approvalId } = (await ask(users.cash)).json().data;
    await good('POST', `/approvals/${approvalId}/deny`, users.admin, { note: 'Bu ay gönderildi' });
    const alert = await eventually(() => db.staffAlert.findFirst({ where: { hotelId, kind: 'APPROVAL_DECIDED', userId: users.cash.id } }), 'ret haberi gitmedi');
    assert.match(alert.body, /Bu ay gönderildi/);
    assert.notEqual((await ask(users.cash)).json().data.approvalId, approvalId);

    const other = await db.hotel.create({ data: { name: 'Öteki', code: `X-${randomUUID().slice(0, 8)}` } });
    const foreign = await db.payrollRun.create({ data: { hotelId: other.id, year: 2026, month: 11, kind: 'MONTHLY', sequence: 1, number: 'GIZLI-1', createdBy: 'test' } });
    const response = await call('GET', `/payroll/runs/${foreign.id}/export?kind=ACCOUNTANT`, users.cash);
    assert.equal(response.statusCode, 404);
    assert.ok(!response.body.includes('GIZLI'));
    assert.equal((await call('POST', '/security/export-approvals', users.cash, { kind: 'PAYROLL', resourceId: foreign.id, reason: 'deneme' })).statusCode, 404);
  });

  it('tek yetkilisi olan otel kuralı açamaz', async () => {
    await db.user.updateMany({ where: { hotelId, id: { not: users.admin.id } }, data: { isActive: false } });
    const response = await turnOn();
    assert.equal(response.statusCode, 422);
    assert.ok(response.json().fields.exportApproval);
  });
});
