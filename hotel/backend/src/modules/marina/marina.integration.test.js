import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Marina (modül 67) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: tür denetimi (marina değilse 409) ve izinler; iskele + bağlama yerleri (yer = çekirdek oda, doğal sıra ve
 * sayfa, iskele kodu değişince numaralar, dolu iskele silinmez); tekne kartı; sözleşme (yer önerisi en küçük uygun yer
 * önce, tutar = metre fiyatı × yuvarlanmış boy × birim, indirim yetkisi ve gerekçesi, aynı teknenin çakışan ikinci
 * sözleşmesi, ARDIŞIK sözleşme serbest, dolu yer, sığmayan tekne, tekrar gönderim); çekirdeğin oda atamasında
 * yerleştirme kuralı (tekne sığmayan yere taşınamaz); yer / tekne ölçü değişikliği; sayaç (boş yerde başlangıç
 * değeri, bağlı teknenin folyosuna kalem, tekrar gönderim, küçük değer, sayaç değişimi, son okumayı geri alma);
 * kara hizmeti (metre başına tutar, folyo, yapılmışın iptali yetkili ve ters kayıtlı, sözleşmesiz tekne); iskele planı;
 * günlük zil (günde bir kez, bitecek sözleşme ve sigortasız bağlı tekne); tesis türü kilidi; konaklama temizliği yok.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const ADMIN = 'yonetici@marina.local';
const MANAGER = 'mudur@marina.local';
const DESK = 'onburo@marina.local';
const CREW = 'marinero@marina.local';
const OTHER = 'otel@test.local';

describe('marina (modül 67, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let cache;
  /** @type {any} */ let jobs;
  /** @type {any} */ let housekeeping;
  /** @type {any} */ let posting;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let otherHotelId;
  let smallClass;
  let largeClass;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
    jobs = await import('./jobs.js');
    housekeeping = await import('../housekeeping/service.js');
    posting = await import('../folios/posting.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const D = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    tokens = new Map();
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    hotelId = (await db.hotel.create({ data: { name: 'Flex Marina', code: `M${suffix}`, timezone: ZONE, currency: 'EUR', vertical: 'MARINA' } })).id;
    otherHotelId = (await db.hotel.create({ data: { name: 'Şehir Oteli', code: `O${suffix}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: ADMIN, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: MANAGER, name: 'Marina Müdürü', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Ofis', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: CREW, name: 'Marinero', role: 'HOUSEKEEPING', passwordHash },
        { hotelId: otherHotelId, email: OTHER, name: 'Otel Yöneticisi', role: 'ADMIN', passwordHash },
      ],
    });
    smallClass = await db.roomType.create({ data: { hotelId, code: 'B12', name: '12 m\'ye kadar', basePrice: '0', capacityAdults: 1, capacityChildren: 0 } });
    largeClass = await db.roomType.create({ data: { hotelId, code: 'B20', name: '20 m\'ye kadar', basePrice: '0', capacityAdults: 1, capacityChildren: 0 } });
  });

  const tokenOf = async (email) => {
    if (tokens.has(email)) return tokens.get(email);
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    tokens.set(email, response.json().data.accessToken);
    return tokens.get(email);
  };
  const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });
  const json = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };

  const newPier = (code = 'A') => call('POST', '/marina/piers', MANAGER, { code, name: `${code} iskelesi` });
  const newBerths = (pierId, extra = {}) =>
    call('POST', '/marina/berths/bulk', MANAGER, { pierId, from: 1, count: 3, roomTypeId: smallClass.id, maxLength: '12', maxBeam: '4.2', maxDraft: '2.5', powerAmps: 32, hasWater: true, ...extra });
  const phone = () => `+90 555 ${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`;
  const newBoat = (name, extra = {}) =>
    call('POST', '/marina/boats', DESK, {
      owner: { firstName: 'Kerem', lastName: name, phone: phone() },
      name,
      type: 'SAILBOAT',
      length: '11.2',
      beam: '3.9',
      draft: '1.9',
      flag: 'TR',
      insuranceExpiresOn: D(200),
      ...extra,
    });
  const newTariff = (extra = {}) => call('POST', '/marina/tariffs', MANAGER, { name: 'Aylık bağlama', kind: 'MONTHLY', ratePerMeter: '400', ...extra });
  const contract = (boatId, berthId, tariffId, extra = {}, email = DESK) =>
    call('POST', '/marina/contracts', email, { requestId: randomUUID(), boatId, berthId, tariffId, startDate: D(0), months: 1, ...extra });
  const berthsOf = async (pierId) => json(await call('GET', `/marina/berths?pierId=${pierId}&limit=200`, DESK)).items;
  const checkIn = (reservationId) => db.reservation.update({ where: { id: reservationId }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });

  it('tür denetimi ve izinler', async () => {
    assert.equal((await call('GET', '/marina/piers', OTHER)).json().code, 'NOT_MARINA');
    assert.equal((await call('POST', '/marina/piers', DESK, { code: 'A', name: 'A iskelesi' })).statusCode, 403);
    const pier = json(await newPier(), 201);
    json(await newBerths(pier.id), 201);
    const boat = json(await newBoat('Poyraz'), 201);
    const tariff = json(await newTariff(), 201);
    const [berth] = await berthsOf(pier.id);
    // Marinero (kat hizmetleri rolü): okuma yapar, sözleşme açamaz.
    assert.equal((await contract(boat.id, berth.id, tariff.id, {}, CREW)).statusCode, 403);
    json(await call('POST', '/marina/meters/readings', CREW, { berthId: berth.id, kind: 'ELECTRICITY', value: '100', requestId: randomUUID() }), 201);
    assert.equal((await call('PUT', '/marina/settings', DESK, { electricityPrice: '0.45', waterPrice: '4', lengthRounding: 'WHOLE_METER', expiryAlertDays: 7 })).statusCode, 403);
  });

  it('bağlama yerleri: çekirdek oda, doğal sıra ve sayfa, iskele kodu değişince numaralar, dolu iskele silinmez', async () => {
    const pier = json(await newPier('A'), 201);
    assert.equal((await newPier('a')).statusCode, 409, 'kod büyük harfe çevrilir, tekrar olmaz');
    json(await newBerths(pier.id, { from: 1, count: 12 }), 201);
    assert.equal(await db.room.count({ where: { hotelId, number: { startsWith: 'A-' } } }), 12);
    const seen = [];
    let cursor = '';
    for (let page = 0; page < 5; page += 1) {
      const result = json(await call('GET', `/marina/berths?pierId=${pier.id}&limit=5${cursor ? `&cursor=${cursor}` : ''}`, DESK));
      seen.push(...result.items.map((item) => item.number));
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    assert.deepEqual(seen, Array.from({ length: 12 }, (_, index) => `A-${index + 1}`), 'A-2, A-10\'dan önce; tekrar / eksik yok');
    assert.equal((await newBerths(pier.id, { from: 5, count: 1 })).statusCode, 409, 'aynı numara iki kez açılmaz');

    const piers = json(await call('GET', '/marina/piers', DESK));
    const renamed = json(await call('PUT', `/marina/piers/${pier.id}`, MANAGER, { code: 'P', name: 'Ponton', expectedUpdatedAt: piers[0].updatedAt }));
    assert.equal(renamed.code, 'P');
    assert.deepEqual((await berthsOf(pier.id)).slice(0, 3).map((item) => item.number), ['P-1', 'P-2', 'P-3']);
    assert.equal((await call('DELETE', `/marina/piers/${pier.id}`, MANAGER)).json().code, 'PIER_IN_USE');
  });

  it('sözleşme: yer önerisi, tutar, indirim, çakışma, ardışık sözleşme, dolu yer, sığmayan tekne, tekrar gönderim', async () => {
    const pier = json(await newPier(), 201);
    json(await newBerths(pier.id, { count: 2, maxLength: '15', maxBeam: '5' }), 201);
    json(await call('POST', '/marina/berths', MANAGER, { pierId: pier.id, number: '9', roomTypeId: smallClass.id, maxLength: '12', maxBeam: '4.2', hasWater: true }), 201);
    json(await call('POST', '/marina/berths', MANAGER, { pierId: pier.id, number: '10', roomTypeId: smallClass.id, maxLength: '10', maxBeam: '4.2', hasWater: true }), 201);
    const boat = json(await newBoat('Poyraz'), 201);
    const tariff = json(await newTariff(), 201);

    const options = json(await call('GET', `/marina/berth-options?boatId=${boat.id}&tariffId=${tariff.id}&startDate=${D(0)}&months=2`, DESK));
    assert.deepEqual(options.items.map((item) => item.number), ['A-9', 'A-1', 'A-2'], 'en küçük uygun yer önce; 10 m yer elenir');
    assert.equal(options.billedLength, '12.00', '11,2 m → bir üst metre');
    assert.equal(options.total, '9600.00', '400 × 12 m × 2 ay');

    const berth = options.items[0];
    assert.equal((await contract(boat.id, berth.berthId, tariff.id, { discountAmount: '100', discountReason: 'Sadık müşteri' })).statusCode, 403, 'indirim yetkisi');
    assert.equal((await contract(boat.id, berth.berthId, tariff.id, { discountAmount: '100' }, MANAGER)).statusCode, 400, 'gerekçesiz indirim');
    const requestId = randomUUID();
    const first = json(await contract(boat.id, berth.berthId, tariff.id, { requestId, months: 2, discountAmount: '600', discountReason: 'Sadık müşteri' }, MANAGER), 201);
    assert.equal(first.total, '9000.00');
    assert.equal(first.listTotal, '9600.00');
    assert.equal(first.berth, 'A-9');
    const reservation = await db.reservation.findFirst({ where: { id: first.reservationId } });
    assert.equal(reservation.roomId, berth.berthId);
    assert.equal(reservation.totalPrice.toFixed(2), '9000.00');
    const again = json(await contract(boat.id, berth.berthId, tariff.id, { requestId, months: 2, discountAmount: '600', discountReason: 'Sadık müşteri' }, MANAGER), 201);
    assert.equal(again.id, first.id, 'aynı istek ikinci sözleşme açmaz');
    assert.equal(await db.marinaContract.count({ where: { hotelId } }), 1);

    assert.equal((await contract(boat.id, options.items[1].berthId, tariff.id, { startDate: D(10) })).json().code, 'BOAT_ALREADY_CONTRACTED');
    // Ardışık sözleşme: öncekinin bittiği gün başlar (saatli giriş / çıkış gün sınırını bozmaz).
    const next = json(await contract(boat.id, berth.berthId, tariff.id, { startDate: first.endDate }), 201);
    assert.equal(next.startDate, first.endDate);

    const other = json(await newBoat('Meltem'), 201);
    assert.equal((await contract(other.id, berth.berthId, tariff.id)).json().code, 'ROOM_NOT_FREE', 'dolu yer (çekirdeğin kuralı)');
    const big = json(await newBoat('Lodos', { length: '14.5', beam: '4.6' }), 201);
    assert.equal((await contract(big.id, berth.berthId, tariff.id)).statusCode, 422, 'sığmayan tekne');

    const daily = json(await newTariff({ name: 'Günlük', kind: 'DAILY', ratePerMeter: '6' }), 201);
    const visit = json(await contract(other.id, options.items[1].berthId, daily.id, { startDate: D(3), endDate: D(8), months: undefined }), 201);
    assert.equal(visit.total, '360.00', '6 × 12 m × 5 gece');
  });

  it('yerleştirme kuralı: tekne çekirdeğin oda atamasıyla sığmadığı yere taşınamaz; ölçü değişiklikleri denetlenir', async () => {
    const pier = json(await newPier(), 201);
    json(await newBerths(pier.id, { count: 2 }), 201);
    json(await call('POST', '/marina/berths', MANAGER, { pierId: pier.id, number: '3', roomTypeId: smallClass.id, maxLength: '10', maxBeam: '4.2', hasWater: true }), 201);
    const [a1, a2, a3] = await berthsOf(pier.id);
    const boat = json(await newBoat('Poyraz'), 201);
    const tariff = json(await newTariff(), 201);
    const signed = json(await contract(boat.id, a1.id, tariff.id, { startDate: D(5) }), 201);

    const moved = await call('PUT', `/rooms/assignments/${signed.reservationId}`, DESK, { roomId: a3.id });
    assert.equal(moved.statusCode, 409, moved.body);
    assert.equal(moved.json().code, 'BOAT_DOES_NOT_FIT');
    json(await call('PUT', `/rooms/assignments/${signed.reservationId}`, DESK, { roomId: a2.id }));

    const current = json(await call('GET', `/marina/berths/${a2.id}`, DESK));
    const shrink = await call('PUT', `/marina/berths/${a2.id}`, MANAGER, { roomTypeId: smallClass.id, maxLength: '11', maxBeam: '4.2', hasWater: true, expectedUpdatedAt: current.updatedAt });
    assert.equal(shrink.json().code, 'BOAT_DOES_NOT_FIT');
    const reclass = await call('PUT', `/marina/berths/${a2.id}`, MANAGER, { roomTypeId: largeClass.id, maxLength: '12', maxBeam: '4.2', hasWater: true, expectedUpdatedAt: current.updatedAt });
    assert.equal(reclass.json().code, 'IN_USE', 'sözleşmeli yerin sınıfı değişmez (çekirdeğin kuralı)');
    const card = json(await call('GET', `/marina/boats/${boat.id}`, DESK));
    const grow = await call('PUT', `/marina/boats/${boat.id}`, DESK, { name: card.name, type: card.type, length: '12.6', beam: card.beam, draft: card.draft, flag: card.flag, expectedUpdatedAt: card.updatedAt });
    assert.equal(grow.json().code, 'BOAT_DOES_NOT_FIT');
  });

  it('sayaç: boş yerde başlangıç, bağlı teknenin folyosuna kalem, tekrar gönderim, küçük değer, sayaç değişimi, son okumayı geri alma', async () => {
    json(await call('PUT', '/marina/settings', MANAGER, { electricityPrice: '0,4550', waterPrice: '4.80', lengthRounding: 'WHOLE_METER', expiryAlertDays: 7 }));
    const pier = json(await newPier(), 201);
    json(await newBerths(pier.id, { count: 1 }), 201);
    const [berth] = await berthsOf(pier.id);
    const reading = (value, extra = {}, email = CREW) => call('POST', '/marina/meters/readings', email, { berthId: berth.id, kind: 'ELECTRICITY', value, requestId: randomUUID(), ...extra });

    const baseline = json(await reading('1000'), 201);
    assert.deepEqual([baseline.amount, baseline.charged, baseline.contractId], ['0.00', false, null]);

    const boat = json(await newBoat('Poyraz'), 201);
    const tariff = json(await newTariff(), 201);
    const signed = json(await contract(boat.id, berth.id, tariff.id), 201);
    await checkIn(signed.reservationId);
    // Gün kapanışının gecelik kalemi marinada "Bağlama ücreti" adıyla.
    const [night] = await posting.planStayRoomSpecs(db, hotelId, [signed.reservationId], { throughNight: D(0) });
    assert.match(night.description, /^Bağlama ücreti · /);
    const requestId = randomUUID();
    const charged = json(await reading('1165,5', { requestId }), 201);
    assert.deepEqual([charged.consumption, charged.amount, charged.charged, charged.boatName], ['165.50', '75.30', true, 'Poyraz'], '165,5 kWh × 0,4550');
    const resend = json(await reading('1165,5', { requestId }), 201);
    assert.equal(resend.id, charged.id);
    const items = await db.folioItem.findMany({ where: { hotelId, source: 'MARINA', reversalOfId: null } });
    assert.equal(items.length, 1, 'tek kalem');
    assert.equal(items[0].amount.toFixed(2), '75.30');
    assert.equal(items[0].reservationId, signed.reservationId);

    assert.equal((await reading('900')).statusCode, 422, 'önceki okumadan küçük');
    const replaced = json(await reading('12', { meterReplaced: true }), 201);
    assert.equal(replaced.consumption, '12.00', 'yeni sayaç sıfırdan');

    assert.equal((await call('POST', `/marina/meters/readings/${charged.id}/void`, MANAGER, { reason: 'Yanlış okuma' })).json().code, 'NOT_LATEST_READING');
    assert.equal((await call('POST', `/marina/meters/readings/${replaced.id}/void`, CREW, { reason: 'Yanlış okuma' })).statusCode, 403);
    json(await call('POST', `/marina/meters/readings/${replaced.id}/void`, MANAGER, { reason: 'Yanlış okuma' }));
    assert.equal(await db.folioItem.count({ where: { hotelId, source: 'REVERSAL' } }), 1, 'kalem ters kayıtla düştü');
    const round = json(await call('GET', `/marina/meters/round?pierId=${pier.id}&kind=ELECTRICITY`, CREW));
    assert.equal(round.items[0].lastValue, '1165.50', 'geri alınan okuma zincirden çıktı');
    assert.equal(round.items[0].boatName, 'Poyraz');
  });

  it('kara hizmeti: metre başına tutar folyoya; yapılmışın iptali yetkili ve ters kayıtlı; sözleşmesiz tekne', async () => {
    const pier = json(await newPier(), 201);
    json(await newBerths(pier.id, { count: 1 }), 201);
    const [berth] = await berthsOf(pier.id);
    const boat = json(await newBoat('Poyraz'), 201);
    const tariff = json(await newTariff(), 201);
    const signed = json(await contract(boat.id, berth.id, tariff.id), 201);
    await checkIn(signed.reservationId);
    const lift = json(await call('POST', '/marina/services', MANAGER, { name: 'Karaya alma', unit: 'PER_METER', price: '18.50' }), 201);

    const order = json(await call('POST', '/marina/orders', DESK, { requestId: randomUUID(), boatId: boat.id, serviceId: lift.id, plannedFor: D(0) }), 201);
    assert.equal(order.status, 'PLANNED');
    const done = json(await call('POST', `/marina/orders/${order.id}/action`, CREW, { action: 'COMPLETE', expectedUpdatedAt: order.updatedAt }));
    assert.deepEqual([done.status, done.amount, done.billedLength, done.charged], ['DONE', '222.00', '12.00', true], '18,50 × 12 m');
    assert.equal((await call('POST', `/marina/orders/${order.id}/action`, CREW, { action: 'COMPLETE', expectedUpdatedAt: order.updatedAt })).statusCode, 409);
    assert.equal((await call('POST', `/marina/orders/${order.id}/action`, CREW, { action: 'CANCEL', reason: 'Yanlış tekne', expectedUpdatedAt: done.updatedAt })).statusCode, 403);
    const cancelled = json(await call('POST', `/marina/orders/${order.id}/action`, MANAGER, { action: 'CANCEL', reason: 'Yanlış tekne', expectedUpdatedAt: done.updatedAt }));
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(await db.folioItem.count({ where: { hotelId, source: 'REVERSAL' } }), 1);

    const stranger = json(await newBoat('Meltem'), 201);
    const orphan = json(await call('POST', '/marina/orders', DESK, { requestId: randomUUID(), boatId: stranger.id, serviceId: lift.id, plannedFor: D(0) }), 201);
    assert.equal((await call('POST', `/marina/orders/${orphan.id}/action`, CREW, { action: 'COMPLETE', expectedUpdatedAt: orphan.updatedAt })).json().code, 'NO_CONTRACT');
  });

  it('iskele planı, günlük zil (günde bir kez), tesis türü kilidi, konaklama temizliği yok', async () => {
    const pier = json(await newPier(), 201);
    json(await newBerths(pier.id, { count: 2 }), 201);
    const [a1] = await berthsOf(pier.id);
    const boat = json(await newBoat('Poyraz', { insuranceExpiresOn: D(-3) }), 201);
    const daily = json(await newTariff({ name: 'Günlük', kind: 'DAILY', ratePerMeter: '6' }), 201);
    const signed = json(await contract(boat.id, a1.id, daily.id, { startDate: D(0), endDate: D(4), months: undefined }), 201);
    await checkIn(signed.reservationId);

    const plan = json(await call('GET', `/marina/plan?from=${D(0)}&days=14`, DESK));
    assert.deepEqual(plan.berths.map((berth) => berth.number), ['A-1', 'A-2']);
    assert.equal(plan.berths[0].segments[0].boatName, 'Poyraz');
    assert.deepEqual([plan.summary.berths, plan.summary.berthed, plan.summary.free], [2, 1, 1]);

    const hotel = { id: hotelId, timezone: ZONE };
    assert.equal(await jobs.runMarinaDailyCheck(hotel), 2, 'bitecek sözleşme + sigortasız bağlı tekne');
    assert.equal(await jobs.runMarinaDailyCheck(hotel), 0, 'günde bir kez');
    const alerts = await db.staffAlert.findMany({ where: { hotelId, kind: 'MARINA' } });
    assert.equal(alerts.length, 2);

    const settings = json(await call('GET', '/settings/hotel', ADMIN));
    const leave = await call('PUT', '/settings/hotel', ADMIN, {
      name: settings.name, currency: settings.currency, timezone: settings.timezone, checkInTime: settings.checkInTime, checkOutTime: settings.checkOutTime, vertical: 'HOTEL', expectedUpdatedAt: settings.updatedAt,
    });
    assert.equal(leave.json().code, 'VERTICAL_IN_USE');

    await housekeeping.generateStayoverTasks();
    assert.equal(await db.housekeepingTask.count({ where: { hotelId, type: 'STAYOVER' } }), 0);
  });
});
