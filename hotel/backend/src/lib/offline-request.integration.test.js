import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';

/**
 * İnternetsiz yapılmış işler uçtan uca (modül 73) — gerçek PostgreSQL gerektirir. Kat görevlisinin üç işi üzerinden: aynı iş iki
 * kez gelince, geç gelince, sırayla gelince ve arada başkası değiştirince.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('internetsiz yapılmış işler (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let offline, hotelId, cleaner, other, tokens, room, task;

  before(async () => {
    Object.assign(process.env, { DATABASE_URL: TEST_DB, AUTH_RATE_LIMIT_MAX: '10000', SETTINGS_SECRET_KEY: randomBytes(32).toString('base64') });
    db = (await import('../db.js')).prismaUnfiltered;
    offline = await import('./offline-request.js');
    app = await (await import('../app.js')).buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await (await import('../test-support/reset-database.js')).resetDatabase(db);
    (await import('./sessions.js')).clearSessionCache();
    const hotel = await db.hotel.create({ data: { name: 'Fener Otel', code: `F-${randomUUID().slice(0, 8)}` } });
    hotelId = hotel.id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const add = (key) => db.user.create({ data: { hotelId, email: `${key}-${randomUUID().slice(0, 6)}@fener.test`, name: key, role: 'HOUSEKEEPING', passwordHash } });
    [cleaner, other] = [await add('ayse'), await add('fatma')];
    tokens = {};
    for (const user of [cleaner, other]) {
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: user.email, password: PASSWORD } });
      tokens[user.id] = response.json().data.accessToken;
    }
    const type = await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 2, capacityChildren: 1 } });
    room = await db.room.create({ data: { hotelId, number: '101', floor: 1, roomTypeId: type.id, housekeepingStatus: 'DIRTY' } });
    task = await db.housekeepingTask.create({ data: { hotelId, roomId: room.id, type: 'CHECKOUT_CLEAN', assignedToId: cleaner.id } });
  });

  /** @param {string} action @param {{ requestId?: string, ageMs?: number, version?: Date | string, by?: any, extra?: object }} [options] */
  const send = (action, { requestId = randomUUID(), ageMs = 0, version = task.updatedAt, by = cleaner, extra = {} } = {}) =>
    app.inject({
      method: 'PATCH',
      url: `/housekeeping/tasks/${task.id}/${action}`,
      headers: { authorization: `Bearer ${tokens[by.id]}`, 'x-offline-request': requestId, 'x-offline-age': String(ageMs) },
      payload: { expectedUpdatedAt: version, ...extra },
    });
  const ok = (response) => {
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const refused = (response, status, code) => {
    assert.deepEqual([response.statusCode, response.json().code], [status, code], response.body);
    return response.json();
  };
  const near = (actual, expected) => assert.ok(Math.abs(actual.getTime() - expected) < 5_000, `${actual.toISOString()} ≠ ${new Date(expected).toISOString()}`);
  const stored = () => db.housekeepingTask.findUniqueOrThrow({ where: { id: task.id } });
  const startedEvents = () => db.eventLog.count({ where: { name: 'housekeeping.task.started' } });

  it('cevabı yolda kaybolan iş yeniden gelince bir kez yapılır; dönen sürümle sıradaki iş gider', async () => {
    const requestId = randomUUID();
    const first = ok(await send('start', { requestId }));
    const again = ok(await send('start', { requestId }));
    assert.deepEqual(again, { id: task.id, updatedAt: first.updatedAt, isReplay: true });
    assert.equal(await startedEvents(), 1);
    assert.equal(await db.auditLog.count({ where: { entity: 'HousekeepingTask', entityId: task.id } }), 1);
    ok(await send('complete', { version: again.updatedAt }));
    assert.equal((await stored()).status, 'DONE');
  });

  it('aynı iş aynı anda iki kez gelirse yine bir kez yapılır', async () => {
    const requestId = randomUUID();
    const responses = await Promise.all(Array.from({ length: 4 }, () => send('start', { requestId })));
    for (const response of responses.filter((entry) => entry.statusCode !== 200)) refused(response, 409, 'REQUEST_IN_PROGRESS');
    assert.ok(responses.some((entry) => entry.statusCode === 200));
    assert.equal(await startedEvents(), 1);
    assert.equal(ok(await send('start', { requestId })).isReplay, true);
  });

  it('kayda telefonda yapıldığı saat yazılır: temizlik süresi doğru kalır', async () => {
    const now = Date.now();
    const started = ok(await send('start', { ageMs: 50 * MINUTE }));
    ok(await send('complete', { ageMs: 20 * MINUTE, version: started.updatedAt }));
    const row = await stored();
    near(row.startedAt, now - 50 * MINUTE);
    near(row.completedAt, now - 20 * MINUTE);
  });

  it('iş çok eskiyse en çok üç gün geriye yazılır; bitiş başlangıçtan önceye düşmez', async () => {
    const now = Date.now();
    const started = ok(await send('start', { ageMs: 500 * HOUR }));
    near((await stored()).startedAt, now - 72 * HOUR);
    ok(await send('complete', { ageMs: 400 * HOUR, version: started.updatedAt }));
    const row = await stored();
    assert.ok(row.completedAt >= row.startedAt);
  });

  it('arada başkası değiştirdiyse yazılmaz; kişi "yine de yap" derse aynı numara yeni sürümle geçer', async () => {
    const requestId = randomUUID();
    await db.housekeepingTask.update({ where: { id: task.id }, data: { priority: 1 } });
    const { details } = refused(await send('complete', { requestId }), 409, 'STALE_WRITE');
    assert.equal(details.currentUpdatedAt, (await stored()).updatedAt.toISOString());
    assert.equal(await db.offlineRequest.count(), 0);
    ok(await send('complete', { requestId, version: details.currentUpdatedAt }));
    assert.equal((await stored()).status, 'DONE');
  });

  it('oda temizlikten sonra kirlendiyse geç gelen "Bitti" kabul edilmez: kirli oda satışa temiz çıkmaz', async () => {
    const rooms = await import('../modules/rooms/service.js');
    const leave = () => rooms.applySystemRoomState(hotelId, room.id, { occupancy: 'VACANT', housekeepingStatus: 'DIRTY' }, 'Misafir çıkış yaptı');
    // Oda zaten "Kirli" görünüyordu (görevli "Başladım" demeden temizledi); misafir sonra çıktı.
    await db.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED' } });
    task = await db.housekeepingTask.update({ where: { id: task.id }, data: { type: 'STAYOVER' } });
    await leave();
    const late = refused(await send('complete', { ageMs: 2 * HOUR }), 409, 'ROOM_SOILED_SINCE');
    assert.equal(late.details?.currentUpdatedAt, undefined, 'kişiye "yine de gönder" önerilmez');
    assert.deepEqual([(await stored()).status, await db.offlineRequest.count()], ['PENDING', 0]);

    // Oda temizken elle "Kirli" yapılırsa da aynı; başka işlerin (havlu) odanın temizliğiyle ilgisi yoktur.
    await db.auditLog.deleteMany({ where: { entity: 'Room' } });
    await db.room.update({ where: { id: room.id }, data: { housekeepingStatus: 'CLEAN' } });
    const { updatedAt } = await db.room.findUniqueOrThrow({ where: { id: room.id } });
    await rooms.setHousekeepingStatus(hotelId, room.id, { status: 'DIRTY', expectedUpdatedAt: updatedAt });
    refused(await send('complete', { ageMs: 2 * HOUR }), 409, 'ROOM_SOILED_SINCE');
    task = await db.housekeepingTask.update({ where: { id: task.id }, data: { type: 'GUEST_REQUEST' } });
    ok(await send('complete', { ageMs: 2 * HOUR }));
  });

  it('oda temizlikten önce kirlenmişse ya da arada misafir girdiyse geç gelen "Bitti" yazılır; hemen gelen iş hiç takılmaz', async () => {
    const rooms = await import('../modules/rooms/service.js');
    await db.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED' } });
    await rooms.applySystemRoomState(hotelId, room.id, { occupancy: 'VACANT', housekeepingStatus: 'DIRTY' }, 'Misafir çıkış yaptı');
    await db.auditLog.updateMany({ where: { entity: 'Room' }, data: { createdAt: new Date(Date.now() - 3 * HOUR) } });
    await rooms.applySystemRoomState(hotelId, room.id, { occupancy: 'OCCUPIED' }, 'Misafir girdi');
    ok(await send('complete', { ageMs: 2 * HOUR }));
    assert.equal((await db.room.findUniqueOrThrow({ where: { id: room.id } })).housekeepingStatus, 'CLEAN');

    task = await db.housekeepingTask.create({ data: { hotelId, roomId: room.id, type: 'CHECKOUT_CLEAN', assignedToId: cleaner.id } });
    await rooms.applySystemRoomState(hotelId, room.id, { occupancy: 'VACANT', housekeepingStatus: 'DIRTY' }, 'Misafir çıkış yaptı');
    ok(await send('complete', { ageMs: 3_000 }));
  });

  it('bitmiş görev, başkasına verilmiş görev ve silinmiş görev kendi sebebiyle döner', async () => {
    refused(await send('start', { by: other }), 409, 'ASSIGNED_ELSEWHERE');
    ok(await send('complete'));
    refused(await send('complete', { version: (await stored()).updatedAt }), 409, 'INVALID_TRANSITION');
    refused(await send('issue', { extra: { note: 'Musluk damlatıyor' } }), 409, 'TASK_CLOSED');
    await db.housekeepingTask.update({ where: { id: task.id }, data: { deletedAt: new Date() } });
    refused(await send('start'), 404, 'NOT_FOUND');
  });

  it('sorun bildirimi bir kez gider: teknik servise tek kayıt düşer', async () => {
    const requestId = randomUUID();
    const extra = { note: 'Klima su akıtıyor' };
    ok(await send('issue', { requestId, ageMs: 30 * MINUTE, extra }));
    ok(await send('issue', { requestId, ageMs: 31 * MINUTE, extra }));
    near((await stored()).issueReportedAt, Date.now() - 30 * MINUTE);
    assert.equal(await db.eventLog.count({ where: { name: 'housekeeping.issue.reported' } }), 1);
  });

  it('başkasının numarası, bozuk numara ve listede olmayan uç geri çevrilir', async () => {
    const requestId = randomUUID();
    ok(await send('start', { requestId }));
    refused(await send('start', { requestId, by: other }), 409, 'OFFLINE_REQUEST_REUSED');
    refused(await send('complete', { requestId, version: (await stored()).updatedAt }), 409, 'OFFLINE_REQUEST_REUSED');
    refused(await send('complete', { requestId: 'uydurma' }), 422, 'VALIDATION');
    const headers = { authorization: `Bearer ${tokens[cleaner.id]}`, 'x-offline-request': randomUUID() };
    refused(await app.inject({ method: 'GET', url: '/housekeeping/tasks', headers }), 409, 'OFFLINE_NOT_ALLOWED');
    assert.equal((await app.inject({ method: 'PATCH', url: `/housekeeping/tasks/${task.id}/start`, headers: { 'x-offline-request': requestId }, payload: { expectedUpdatedAt: task.updatedAt } })).statusCode, 401);
  });

  it('numarasız istek eskisi gibi çalışır, numara yazılmaz; eski numaralar silinir', async () => {
    const headers = { authorization: `Bearer ${tokens[cleaner.id]}` };
    ok(await app.inject({ method: 'PATCH', url: `/housekeeping/tasks/${task.id}/start`, headers, payload: { expectedUpdatedAt: task.updatedAt } }));
    assert.equal(await db.offlineRequest.count(), 0);
    ok(await send('complete', { version: (await stored()).updatedAt }));
    assert.equal(await offline.purgeOfflineRequests(), 0);
    assert.equal(await offline.purgeOfflineRequests(new Date(Date.now() + 31 * 24 * HOUR)), 1);
  });
});
