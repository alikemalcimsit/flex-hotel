import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Donanım (modül 62) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: cihaz tanımı (izinler, doküman bekleyen sistem açılamaz, sır dönmez, kategori başına tek açık cihaz); girişte kart
 * (seçilen sayı / kodlayıcı) ve hat komutu → bulut çalıştırıcısı (Test) → tamam; oda değişikliği → taşı; çıkış → iptal / kapat;
 * köprü: anahtar, sahte köprü döngüsü (köprü paketinin kendisi, HTTP yerine app.inject) → komut çalışır, köprü çevrim içi,
 * iptal edilen köprü 401; geçici hata → yeniden deneme → hak bitince yapılamadı + manuel görev + zil → tekrar dene → tamam
 * (görev kapanır); kalıcı hata → elle yapıldı; giriş geri alma (gitmemiş kart iptal), çıkış geri alma (yeniden kart);
 * içerideki misafire kopya kart; bağlantı denemesi.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const MANAGER = 'mudur@test.local';
const DESK = 'onburo@test.local';
const HK = 'kat@test.local';
const FOREIGN = { idType: 'PASSPORT', idNumber: 'C01X00T47', nationality: 'DE' };

describe('Donanım (entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let reservations;
  /** @type {any} */ let rooms;
  /** @type {any} */ let frontDesk;
  /** @type {any} */ let dispatcher;
  /** @type {any} */ let bridgeKit;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  /** @type {Map<string, string>} */ let tokens;
  /** @type {any} */ let roomType;
  /** @type {Record<string, any>} */ let room;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY ??= Buffer.alloc(32, 7).toString('base64');
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    reservations = await import('../reservations/service.js');
    rooms = await import('../rooms/service.js');
    frontDesk = await import('../front-desk/service.js');
    dispatcher = await import('./dispatcher.js');
    bridgeKit = await import('@hotelos/device-bridge');
    cache = await import('../../lib/cache.js');
    dispatcher.setDeviceAutoKick(false);
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const as = (email, fn) => core.runWithContext({ correlationId: randomUUID(), actor: email }, fn);
  const day = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const at = (time, offset = 0) => contracts.zonedWallTimeToUtc(`${day(offset)}T${time}`, ZONE);

  beforeEach(async () => {
    await resetDatabase(db);
    reservations.clearReservationCache();
    frontDesk.clearFrontDeskCache();
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelId = (await db.hotel.create({ data: { name: 'Deniz Otel', code: `D${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, phoneCountryCode: '90', checkInTime: '14:00', checkOutTime: '12:00' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: MANAGER, name: 'Müdür', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Ön Büro', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: HK, name: 'Kat', role: 'HOUSEKEEPING', passwordHash },
      ],
    });
    roomType = await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 3, capacityChildren: 1 } });
    room = {
      101: await db.room.create({ data: { hotelId, number: '101', roomTypeId: roomType.id, housekeepingStatus: 'CLEAN' } }),
      102: await db.room.create({ data: { hotelId, number: '102', roomTypeId: roomType.id, housekeepingStatus: 'CLEAN' } }),
      103: await db.room.create({ data: { hotelId, number: '103', roomTypeId: roomType.id, housekeepingStatus: 'CLEAN' } }),
    };
  });

  const tokenOf = async (email) => {
    if (tokens.has(email)) return tokens.get(email);
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    tokens.set(email, response.json().data.accessToken);
    return tokens.get(email);
  };
  const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });

  /** Bugün başlayan iki gecelik konaklama, verilen odada. */
  async function book({ roomId = room[101].id, guest = {} } = {}) {
    const result = await as(DESK, () =>
      reservations.createReservation(hotelId, {
        guestId: null,
        guest: { firstName: 'Anna', lastName: 'Schmidt', phone: `+90532${String(Math.random()).slice(2, 9)}`, email: null, nationality: 'DE', ...guest },
        forceNewGuest: true,
        roomTypeId: roomType.id,
        adults: 1,
        children: 0,
        boardType: 'BB',
        checkIn: new Date(day(0)),
        checkOut: new Date(day(2)),
        status: 'CONFIRMED',
        source: 'PHONE',
        notes: null,
        requestId: randomUUID(),
        waitlistId: null,
        roomId,
        manualTotal: null,
        priceNote: null,
      }),
    );
    return result.reservation;
  }
  const version = async (id) => (await db.reservation.findUnique({ where: { id } })).updatedAt;
  const checkIn = async (reservationId, body = {}, time = '15:00') =>
    as(DESK, async () => frontDesk.checkIn(hotelId, reservationId, contracts.checkInSchema.parse({ expectedUpdatedAt: await version(reservationId), guest: FOREIGN, waiveEarlyFee: true, ...body }), { now: at(time) }));
  const checkOut = async (reservationId) =>
    as(DESK, async () => frontDesk.checkOut(hotelId, reservationId, contracts.checkOutSchema.parse({ expectedUpdatedAt: await version(reservationId), confirmEarlyDeparture: true, allowOpenBalance: true, openBalanceReason: 'Şirket ödeyecek' }), { now: at('17:00'), canAllowOpenBalance: true }));
  const commands = (where = {}) => db.deviceCommand.findMany({ where: { hotelId, ...where }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

  const deviceBody = (patch = {}) => ({ name: 'Kilit sistemi', category: 'LOCK', provider: 'TEST_LOCK', isEnabled: true, config: { behavior: 'ACCEPT' }, defaultKeyCount: 2, encoders: [{ code: '1', label: 'Resepsiyon' }, { code: '2', label: 'Arka ofis' }], ...patch });
  async function addDevice(patch = {}) {
    const response = await call('POST', '/devices', MANAGER, deviceBody(patch));
    assert.equal(response.statusCode, 201, response.body);
    return response.json().data.device;
  }
  async function updateDevice(device, patch) {
    const current = (await db.device.findUnique({ where: { id: device.id } }));
    const response = await call('PUT', `/devices/items/${device.id}`, MANAGER, { ...deviceBody({ name: current.name, category: current.category, provider: current.provider }), expectedUpdatedAt: current.updatedAt.toISOString(), ...patch });
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data.device;
  }

  it('giriş → kart (seçilen sayı / kodlayıcı) + hat; oda değişikliği → taşı; çıkış → iptal / kapat; günlük ve rezervasyon kartı', async () => {
    const lock = await addDevice();
    const pbx = await addDevice({ name: 'Santral', category: 'PBX', provider: 'TEST_PBX', encoders: [], extensionPattern: '2{room}' });
    const options = await call('GET', '/devices/check-in-options', DESK);
    assert.equal(options.statusCode, 200, options.body);
    assert.deepEqual([options.json().data.lock.defaultKeyCount, options.json().data.lock.encoders.length], [2, 2]);

    const stay = await book();
    await checkIn(stay.id, { doorKeys: { count: 3, encoderCode: '2' } });
    let rows = await commands({ reservationId: stay.id });
    assert.deepEqual(rows.map((row) => [row.action, row.status, row.roomNumber]).sort(), [['ENCODE_KEY', 'PENDING', '101'], ['OPEN_LINE', 'PENDING', '101']]);
    const encode = rows.find((row) => row.action === 'ENCODE_KEY');
    assert.deepEqual([encode.payload.keyCount, encode.payload.encoderCode, encode.payload.guestName, encode.payload.validTo], [3, '2', 'Anna Schmidt', `${day(2)}T12:00`]);
    assert.equal(rows.find((row) => row.action === 'OPEN_LINE').payload.extension, '2101');
    assert.equal(await dispatcher.dispatchCloudCommands(), 2);
    rows = await commands({ reservationId: stay.id });
    assert.ok(rows.every((row) => row.status === 'DONE' && row.completedAt));
    assert.match(rows.find((row) => row.action === 'ENCODE_KEY').result.message, /3 yeni kart/);

    // Aynı giriş olayı yeniden işlenirse ikinci komut açılmaz; giriş sırasında oda verilmesi (room.assigned) bir şey yapmaz.
    const { onCheckedIn } = await import('./queue.js');
    const envelope = await db.eventLog.findFirst({ where: { hotelId, name: 'guest.checked_in' } });
    await onCheckedIn(envelope.payload, envelope);
    assert.equal((await commands({ reservationId: stay.id })).length, 2);

    const card = await call('GET', `/devices/reservations/${stay.id}`, DESK);
    assert.equal(card.statusCode, 200, card.body);
    assert.deepEqual([card.json().data.lock.activeRoom, card.json().data.pbx.activeRoom], ['101', '101']);

    // Oda değişikliği: Test kilidi / santrali taşımayı bilir.
    await as(DESK, () => rooms.changeRoom(hotelId, stay.id, room[103].id, { reason: 'Klima arızası' }));
    rows = await commands({ reservationId: stay.id, action: { in: ['MOVE_KEY', 'MOVE_LINE'] } });
    assert.deepEqual(rows.map((row) => [row.action, row.previousRoomNumber, row.roomNumber]).sort(), [['MOVE_KEY', '101', '103'], ['MOVE_LINE', '101', '103']]);
    assert.equal(rows.find((row) => row.action === 'MOVE_LINE').payload.previousExtension, '2101');
    assert.equal(await dispatcher.dispatchCloudCommands(), 2);

    // Kopya kart (ön büro).
    const copy = await call('POST', `/devices/reservations/${stay.id}/keys`, DESK, { action: 'DUPLICATE_KEY', keyCount: 1, encoderCode: '1' });
    assert.equal(copy.statusCode, 201, copy.body);
    assert.deepEqual([copy.json().data.command.action, copy.json().data.command.roomNumber], ['DUPLICATE_KEY', '103']);
    assert.equal((await call('POST', `/devices/reservations/${stay.id}/keys`, DESK, { action: 'DUPLICATE_KEY', keyCount: 1, encoderCode: '9' })).statusCode, 422, 'tanımsız kodlayıcı');
    assert.equal(await dispatcher.dispatchCloudCommands(), 1);

    await checkOut(stay.id);
    rows = await commands({ reservationId: stay.id, action: { in: ['REVOKE_KEY', 'CLOSE_LINE'] } });
    assert.deepEqual(rows.map((row) => [row.action, row.roomNumber]).sort(), [['CLOSE_LINE', '103'], ['REVOKE_KEY', '103']]);
    assert.equal(await dispatcher.dispatchCloudCommands(), 2);
    const after = await call('GET', `/devices/reservations/${stay.id}`, DESK);
    assert.deepEqual([after.json().data.lock.activeRoom, after.json().data.pbx.activeRoom], [null, null]);
    const logs = await db.deviceLog.findMany({ where: { hotelId, deviceId: lock.id, kind: 'COMMAND' } });
    assert.ok(logs.some((log) => log.toState === 'DONE') && logs.some((log) => log.toState === 'PENDING'));
    assert.ok(pbx.id);
    // Kart 0 seçilirse kilide komut gitmez (hat yine açılır).
    const second = await book({ roomId: room[102].id, guest: { firstName: 'Lena', lastName: 'Weber' } });
    await checkIn(second.id, { doorKeys: { count: 0 } });
    assert.deepEqual((await commands({ reservationId: second.id })).map((row) => row.action), ['OPEN_LINE']);
  });

  it('oda paylaşımı: ikinci misafire kopya kart, hat bir kez; biri çıkınca arkadaşının kartı ve hattı kalır, odayı son çıkan kapatır', async () => {
    const share = await import('../reservations/share.js');
    await addDevice();
    await addDevice({ name: 'Santral', category: 'PBX', provider: 'TEST_PBX', encoders: [], extensionPattern: '2{room}' });
    const pair = async (roomId, names) => {
      const host = await book({ roomId, guest: { firstName: names[0], lastName: 'Ortak' } });
      const body = contracts.createSharerSchema.parse({ guest: { firstName: names[1], lastName: 'Ortak' }, checkIn: day(0), checkOut: day(2), requestId: randomUUID(), expectedUpdatedAt: await version(host.id) });
      const { reservation } = await as(DESK, () => share.addSharer(hotelId, host.id, body));
      await checkIn(host.id, { doorKeys: { count: 1 }, acceptRoomNotReady: true });
      await checkIn(reservation.id, { doorKeys: { count: 1 }, guest: { ...FOREIGN, idNumber: 'C02X00T48' } });
      return [host.id, reservation.id];
    };
    const list = async (reservationId) => (await commands({ reservationId })).map((row) => `${row.action} ${row.previousRoomNumber ? `${row.previousRoomNumber}→` : ''}${row.roomNumber} ${row.status}`).sort();
    const lines = async (reservationId) => {
      const { lock, pbx } = (await call('GET', `/devices/reservations/${reservationId}`, DESK)).json().data;
      return [lock.activeRoom, pbx.activeRoom];
    };

    const [anna, berta] = await pair(room[101].id, ['Anna', 'Berta']);
    assert.deepEqual(await list(anna), ['ENCODE_KEY 101 PENDING', 'OPEN_LINE 101 PENDING']);
    assert.deepEqual(await list(berta), ['DUPLICATE_KEY 101 PENDING'], 'yeni kart Anna\'nınkini geçersiz kılardı');
    await dispatcher.dispatchCloudCommands();
    assert.deepEqual(await lines(berta), ['101', '101']);

    await checkOut(anna);
    assert.equal((await list(anna)).length, 2, 'Berta içeride: iptal ve kapatma gitmez');
    assert.deepEqual(await lines(anna), [null, null]);
    assert.deepEqual(await lines(berta), ['101', '101']);
    await checkOut(berta);
    assert.deepEqual(await list(berta), ['CLOSE_LINE 101 PENDING', 'DUPLICATE_KEY 101 DONE', 'REVOKE_KEY 101 PENDING']);
    await dispatcher.dispatchCloudCommands();

    // Yalnız biri taşınır: kalanın kartı ve hattı durur, taşınana yeni odada kart ve hat açılır.
    const [clara, doris] = await pair(room[102].id, ['Clara', 'Doris']);
    await dispatcher.dispatchCloudCommands();
    await as(DESK, () => rooms.changeRoom(hotelId, clara, room[103].id, { reason: 'Ayrı oda istedi', shareMode: 'SEPARATE' }));
    assert.deepEqual(await list(clara), ['ENCODE_KEY 102 DONE', 'ENCODE_KEY 103 PENDING', 'OPEN_LINE 102 DONE', 'OPEN_LINE 103 PENDING']);
    assert.deepEqual(await list(doris), ['DUPLICATE_KEY 102 DONE']);
    await dispatcher.dispatchCloudCommands();
    await checkOut(doris);
    assert.deepEqual(await list(doris), ['CLOSE_LINE 102 PENDING', 'DUPLICATE_KEY 102 DONE', 'REVOKE_KEY 102 PENDING']);
    await dispatcher.dispatchCloudCommands();

    // Birlikte taşınırlar: eski oda bir kez kapanır, yeni odada biri yeni kart, öbürü kopya alır.
    const [emma, frida] = await pair(room[102].id, ['Emma', 'Frida']);
    await dispatcher.dispatchCloudCommands();
    await as(DESK, () => rooms.changeRoom(hotelId, emma, room[101].id, { reason: 'Klima', shareMode: 'TOGETHER' }));
    const moved = (await commands({ reservationId: { in: [emma, frida] }, status: 'PENDING' })).map((row) => `${row.action} ${row.roomNumber}`).sort();
    assert.deepEqual(moved, ['CLOSE_LINE 102', 'DUPLICATE_KEY 101', 'ENCODE_KEY 101', 'OPEN_LINE 101', 'REVOKE_KEY 102']);
  });

  it('köprü: anahtar bir kez, sahte köprü döngüsü komutu çalıştırır, köprü çevrim içi; iptal edilen köprü 401', async () => {
    const created = await call('POST', '/devices/bridges', MANAGER, { name: 'Resepsiyon PC' });
    assert.equal(created.statusCode, 201, created.body);
    const { bridge, token } = created.json().data;
    assert.match(token, /^fdb_[a-z0-9]{8}_/);
    assert.equal(bridge.status, 'NEW');
    const listed = await call('GET', '/devices/bridges', DESK);
    assert.ok(!listed.body.includes(token) && !listed.body.includes('tokenHash'));
    // Köprü isteyen sistem köprüsüz açılamaz.
    assert.equal((await call('POST', '/devices', MANAGER, deviceBody({ provider: 'SALTO', config: { host: '10.0.0.9', port: 8090, defaultEncoder: '1' } }))).statusCode, 400);
    const lock = await addDevice({ bridgeId: bridge.id });

    const transport = async (method, path, body) => {
      const response = await app.inject({ method, url: path, payload: body, headers: { authorization: `Bearer ${token}` } });
      const json = response.json();
      if (!json.success) throw Object.assign(new Error(json.error), { status: response.statusCode });
      return json.data;
    };
    const kit = bridgeKit.createBridge({ transport, hostname: 'resepsiyon-pc' });
    assert.deepEqual(await kit.runOnce({ wait: 0 }), []);
    assert.equal((await db.deviceBridge.findUnique({ where: { id: bridge.id } })).status, 'ONLINE');

    const stay = await book();
    await checkIn(stay.id);
    assert.equal(await dispatcher.dispatchCloudCommands(), 0, 'köprülü cihaz bulutta çalışmaz');
    const [result] = await kit.runOnce({ wait: 0 });
    assert.equal(result.ok, true);
    const [encode] = await commands({ reservationId: stay.id });
    assert.deepEqual([encode.status, encode.sentToBridgeId, encode.payload.keyCount], ['DONE', bridge.id, 2]);

    // Bağlantı denemesi köprüden: sonuç beklenirken köprü turu çalışır.
    const testing = call('POST', `/devices/items/${lock.id}/test`, MANAGER);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await kit.runOnce({ wait: 0 });
    const tested = await testing;
    assert.equal(tested.statusCode, 200, tested.body);
    assert.deepEqual([tested.json().data.finished, tested.json().data.command.status, tested.json().data.device.status], [true, 'DONE', 'ONLINE']);

    const rotated = await call('POST', `/devices/bridges/${bridge.id}/rotate`, MANAGER);
    assert.equal(rotated.statusCode, 200);
    await assert.rejects(kit.runOnce({ wait: 0 }), (error) => error.status === 401, 'eski anahtar geçersiz');
    await call('POST', `/devices/bridges/${bridge.id}/revoke`, MANAGER);
    const fresh = rotated.json().data.token;
    const denied = await app.inject({ method: 'GET', url: '/device-bridge/config', headers: { authorization: `Bearer ${fresh}` } });
    assert.equal(denied.statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/device-bridge/config' })).statusCode, 401);
    await kit.stop();
  });

  it('santral konuşma kaydı: ücret açıksa olay yayınlanır, folyoya bir kez yazılır; kapalıysa / boş odada ücret yok', async () => {
    const created = await call('POST', '/devices/bridges', MANAGER, { name: 'Santral PC' });
    const { bridge, token } = created.json().data;
    const pbx = await addDevice({ name: 'Santral', category: 'PBX', provider: 'TEST_PBX', encoders: [], bridgeId: bridge.id, extensionPattern: '2{room}', callCharging: true, callRatePerMinute: '4', callMarkupPercent: 25 });
    assert.deepEqual([pbx.options.callCharging, pbx.options.callRatePerMinute, pbx.options.callMarkupPercent], [true, '4.00', 25]);
    const poll = (events) => app.inject({ method: 'POST', url: '/device-bridge/poll', payload: { wait: 0, events }, headers: { authorization: `Bearer ${token}` } });
    const record = (patch = {}) => ({ deviceId: pbx.id, type: 'CALL_RECORD', roomNumber: '2101', dialed: '02125550000', duration: '000130', amountMinor: null, at: `${day(0)}T10:15:30`, ...patch });

    const stay = await book();
    await checkIn(stay.id);
    // İki ücretli kayıt (biri yeniden gönderilmiş), biri cevapsız, biri boş odadan.
    const polled = await poll([record(), record(), record({ duration: '000000', at: `${day(0)}T11:00:00` }), record({ roomNumber: '2102', at: `${day(0)}T12:00:00` })]);
    assert.equal(polled.statusCode, 200, polled.body);
    const charged = await db.eventLog.findMany({ where: { hotelId, name: 'phone.call.charged' }, orderBy: { occurredAt: 'asc' } });
    assert.deepEqual(charged.map((row) => [row.payload.reference, row.payload.items[0].unitPrice]), [
      [`TEL-101-${day(0).replaceAll('-', '')}101530`, '10.00'],
      [`TEL-101-${day(0).replaceAll('-', '')}101530`, '10.00'],
      [`TEL-102-${day(0).replaceAll('-', '')}120000`, '10.00'],
    ]);
    assert.equal(await db.deviceLog.count({ where: { hotelId, kind: 'DEVICE_EVENT', toState: 'CALL_RECORD' } }), 4, 'her kayıt günlükte');

    // billing-worker'ın yaptığı: aynı arama iki kez gelse de folyoda tek kalem; boş oda iş kuralı hatası (görev olur).
    const folios = await import('../folios/service.js');
    const post = (payload) => as('billing-worker', () => folios.postExternalCharge(hotelId, payload, { source: 'PHONE', eventId: `phone:${payload.reference}` }));
    await post(charged[0].payload);
    await post(charged[1].payload);
    await assert.rejects(post(charged[2].payload), { code: 'NO_STAY' });
    const items = await db.folioItem.findMany({ where: { hotelId, source: 'PHONE' } });
    assert.equal(items.length, 1);
    assert.deepEqual([items[0].type, items[0].reservationId, items[0].description], ['OTHER', stay.id, `Telefon 02125550000 · 1 dk 30 sn (TEL-101-${day(0).replaceAll('-', '')}101530)`]);

    // Ücretlendirme kapalı: kayıt günlüğe düşer, olay yok.
    await updateDevice(pbx, { category: 'PBX', provider: 'TEST_PBX', encoders: [], bridgeId: bridge.id, extensionPattern: '2{room}', callCharging: false });
    await poll([record({ at: `${day(0)}T13:00:00` })]);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'phone.call.charged' } }), 3);
  });

  it('geçici hata yeniden denenir, hak bitince yapılamadı + görev + zil; tekrar dene → tamam, görev kapanır; kalıcı hata → elle yapıldı', async () => {
    const lock = await addDevice({ config: { behavior: 'UNAVAILABLE' } });
    const stay = await book();
    await checkIn(stay.id);
    await dispatcher.dispatchCloudCommands();
    let [row] = await commands();
    assert.deepEqual([row.status, row.attempts, row.errorCode], ['PENDING', 1, 'T-UNAVAILABLE']);
    assert.ok(row.nextAttemptAt > new Date());
    assert.equal(await dispatcher.dispatchCloudCommands(), 0, 'zamanı gelmeden denenmez');
    await db.deviceCommand.update({ where: { id: row.id }, data: { attempts: contracts.DEVICE_RETRY_DELAYS_MS.length, nextAttemptAt: new Date(Date.now() - 1000) } });
    await dispatcher.dispatchCloudCommands();
    [row] = await commands();
    assert.equal(row.status, 'FAILED');
    const task = await db.manualTask.findUnique({ where: { id: row.manualTaskId } });
    assert.equal(task.module, 'Donanım');
    assert.match(task.title, /Kapı kartı kodlanamadı \(oda 101\).*elle yapılmalı/);
    assert.ok((await db.staffAlert.findMany({ where: { hotelId, kind: 'DEVICE' } })).some((alert) => alert.entityId === row.id));
    const deskTasks = await call('GET', '/manual-tasks?view=OPEN', DESK);
    assert.ok(deskTasks.json().data.items.some((item) => item.id === task.id), 'görev resepsiyonun önünde');

    await updateDevice(lock, { config: { behavior: 'ACCEPT' } });
    const retried = await call('POST', `/devices/commands/${row.id}/retry`, DESK);
    assert.equal(retried.statusCode, 200, retried.body);
    assert.equal(await dispatcher.dispatchCloudCommands(), 1);
    assert.equal((await db.deviceCommand.findUnique({ where: { id: row.id } })).status, 'DONE');
    assert.equal((await db.manualTask.findUnique({ where: { id: task.id } })).status, 'DONE', 'görev kendiliğinden kapandı');
    assert.equal((await call('POST', `/devices/commands/${row.id}/retry`, DESK)).statusCode, 409, 'tamamlanan tekrar denenmez');

    await updateDevice(lock, { config: { behavior: 'REJECT' } });
    const second = await book({ roomId: room[102].id, guest: { firstName: 'Lena', lastName: 'Weber' } });
    await checkIn(second.id);
    await dispatcher.dispatchCloudCommands();
    const [failed] = await commands({ reservationId: second.id });
    assert.deepEqual([failed.status, failed.errorCode, failed.attempts], ['FAILED', 'T-REJECTED', 1], 'kalıcı hata yeniden denenmez');
    assert.equal((await call('POST', `/devices/commands/${failed.id}/manual`, DESK, { note: 'x' })).statusCode, 400);
    const manual = await call('POST', `/devices/commands/${failed.id}/manual`, DESK, { note: 'Kart Salto programından elle kodlandı' });
    assert.equal(manual.statusCode, 200, manual.body);
    assert.equal(manual.json().data.command.status, 'MANUAL');
    assert.equal((await db.manualTask.findUnique({ where: { id: failed.manualTaskId } })).status, 'DONE');
    // Elle yapılan kart çıkışta yine iptal edilir.
    await checkOut(second.id);
    assert.deepEqual((await commands({ reservationId: second.id })).map((row) => row.action), ['ENCODE_KEY', 'REVOKE_KEY']);
  });

  it('giriş geri alma gitmemiş kartı iptal eder; çıkış geri alma yeniden kart açar; görev ekranından tamamlanan görev komutu kapatır', async () => {
    await addDevice({ name: 'Santral', category: 'PBX', provider: 'TEST_PBX', encoders: [] });
    await addDevice();
    const stay = await book();
    await checkIn(stay.id);
    await as(DESK, async () => frontDesk.revertCheckIn(hotelId, stay.id, { expectedUpdatedAt: await version(stay.id), reason: 'Yanlış misafir' }, { now: at('15:30') }));
    let rows = await commands({ reservationId: stay.id });
    assert.deepEqual(rows.map((row) => row.status), ['CANCELLED', 'CANCELLED'], 'cihaza gitmeden iptal; kapatma komutu yok');

    await checkIn(stay.id, {}, '16:00');
    await dispatcher.dispatchCloudCommands();
    await checkOut(stay.id);
    await dispatcher.dispatchCloudCommands();
    await as(DESK, async () => frontDesk.revertCheckOut(hotelId, stay.id, { expectedUpdatedAt: await version(stay.id), reason: 'Yanlış çıkış' }, { now: at('17:30') }));
    rows = await commands({ reservationId: stay.id, status: { not: 'CANCELLED' } });
    assert.deepEqual(rows.filter((row) => row.status === 'DONE').map((row) => row.action).sort(), ['CLOSE_LINE', 'ENCODE_KEY', 'OPEN_LINE', 'REVOKE_KEY']);
    assert.deepEqual(rows.filter((row) => row.status === 'PENDING').map((row) => row.action).sort(), ['ENCODE_KEY', 'OPEN_LINE'], 'çıkış geri alındı: yeniden kart ve hat');

    // Görev ekranından tamamlanan donanım görevi.
    const lock = await db.device.findFirst({ where: { hotelId, category: 'LOCK' } });
    await updateDevice(lock, { config: { behavior: 'REJECT' } });
    await dispatcher.dispatchCloudCommands();
    const failed = await db.deviceCommand.findFirst({ where: { hotelId, status: 'FAILED' } });
    const done = await call('POST', `/manual-tasks/${failed.manualTaskId}/complete`, DESK, { note: 'Elle kodlandı' });
    assert.equal(done.statusCode, 200, done.body);
    assert.equal((await db.deviceCommand.findUnique({ where: { id: failed.id } })).status, 'MANUAL');
  });

  it('tanımlar: izinler, doküman bekleyen açılamaz, sır dönmez, kategori başına tek açık cihaz, bağlantı denemesi', async () => {
    assert.equal((await call('GET', '/devices', HK)).statusCode, 403);
    assert.equal((await call('GET', '/devices', DESK)).statusCode, 200);
    assert.equal((await call('POST', '/devices', DESK, deviceBody())).statusCode, 403);
    assert.equal((await call('POST', '/devices/bridges', DESK, { name: 'PC' })).statusCode, 403);
    const pending = await call('POST', '/devices', MANAGER, deviceBody({ provider: 'ONITY', bridgeId: randomUUID() }));
    assert.equal(pending.statusCode, 400);
    assert.match(pending.body, /doküman bekleniyor/);
    assert.equal((await call('POST', '/devices', MANAGER, deviceBody({ provider: 'ONITY', isEnabled: false }))).statusCode, 201, 'kapalı kaydedilebilir');

    const bridge = (await call('POST', '/devices/bridges', MANAGER, { name: 'Santral odası PC' })).json().data.bridge;
    const ami = await call('POST', '/devices', MANAGER, deviceBody({ name: 'FreePBX', category: 'PBX', provider: 'ASTERISK_AMI', bridgeId: bridge.id, encoders: [], config: { host: '192.168.1.10', port: 5038, username: 'flexhotel' }, secrets: {} }));
    assert.equal(ami.statusCode, 422, 'şifre gerekli');
    const saved = await call('POST', '/devices', MANAGER, deviceBody({ name: 'FreePBX', category: 'PBX', provider: 'ASTERISK_AMI', bridgeId: bridge.id, encoders: [], config: { host: '192.168.1.10', port: 5038, username: 'flexhotel' }, secrets: { secret: 'gizli-ami' } }));
    assert.equal(saved.statusCode, 201, saved.body);
    assert.ok(!saved.body.includes('gizli-ami') && !saved.body.includes('secretsSealed'));
    assert.deepEqual(saved.json().data.device.secretKeys, ['secret']);
    // Şifre yeniden yazılmadan güncellenir (kayıtlı kalır); köprü ayarında açılmış hâli gider.
    const device = saved.json().data.device;
    const updated = await call('PUT', `/devices/items/${device.id}`, MANAGER, { ...deviceBody({ name: 'FreePBX 2', category: 'PBX', provider: 'ASTERISK_AMI', bridgeId: bridge.id, encoders: [], config: { host: '192.168.1.11', port: 5038, username: 'flexhotel' } }), expectedUpdatedAt: device.updatedAt });
    assert.equal(updated.statusCode, 200, updated.body);
    const token = (await call('POST', `/devices/bridges/${bridge.id}/rotate`, MANAGER)).json().data.token;
    const config = await app.inject({ method: 'GET', url: '/device-bridge/config', headers: { authorization: `Bearer ${token}` } });
    assert.equal(config.statusCode, 200, config.body);
    assert.deepEqual(config.json().data.devices.map((row) => [row.adapter, row.config.host, row.secrets.secret]), [['ASTERISK_AMI', '192.168.1.11', 'gizli-ami']]);

    await addDevice();
    const twice = await call('POST', '/devices', MANAGER, deviceBody({ name: 'İkinci kilit' }));
    assert.equal(twice.statusCode, 409);
    const tested = await call('POST', `/devices/items/${(await db.device.findFirst({ where: { hotelId, provider: 'TEST_LOCK' } })).id}/test`, MANAGER);
    // Bulut çalıştırıcısı otomatik tetiklenmiyor (testte kapalı); deneme sırada kalır ve sonuç "bitmedi" döner.
    assert.equal(tested.statusCode, 200, tested.body);
    await dispatcher.dispatchCloudCommands();
    const testCommand = await db.deviceCommand.findFirst({ where: { hotelId, action: 'TEST_CONNECTION' } });
    assert.equal(testCommand.status, 'DONE');
    assert.equal((await db.device.findUnique({ where: { id: testCommand.deviceId } })).status, 'ONLINE');
    const list = await call('GET', '/devices/commands?open=true', DESK);
    assert.equal(list.statusCode, 200);
  });
});
