import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Rezervasyon kartının tanıma alanları ve uyarıları (paket A) — gerçek PostgreSQL gerektirir.
 *
 * Kartta yazılanın ulaştığı yerler: rezervasyon listesi ve süzgeçleri, oda planı, geliş listesi, panel, kat
 * hizmetleri, gelir raporu. Uyarıların yaşam döngüsü ve kimin neyi gördüğü HTTP üzerinden.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'Test-Sifre-123';
const MANAGER = 'mudur@test.local';
const DESK = 'resepsiyon@test.local';
const ACCOUNTING = 'muhasebe@test.local';
const HOUSEKEEPER = 'kat@test.local';

describe('rezervasyon kartı alanları (entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  let roomTypeId;
  /** @type {Record<string, string>} */ let rooms;
  /** @type {Map<string, string>} */ let tokens;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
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
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelId = (await db.hotel.create({ data: { name: 'Deniz Otel', code: `P${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: MANAGER, name: 'Müdür', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Resepsiyon', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: ACCOUNTING, name: 'Muhasebe', role: 'ACCOUNTING', passwordHash },
        { hotelId, email: HOUSEKEEPER, name: 'Kat', role: 'HOUSEKEEPING', passwordHash },
      ],
    });
    roomTypeId = (await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 2 } })).id;
    rooms = {};
    for (const number of ['101', '102', '103']) rooms[number] = (await db.room.create({ data: { hotelId, number, floor: 1, roomTypeId } })).id;
  });

  const tokenOf = async (email) => {
    if (!tokens.has(email)) {
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
      assert.equal(response.statusCode, 200, response.body);
      tokens.set(email, response.json().data.accessToken);
    }
    return tokens.get(email);
  };
  const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });
  const ok = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };
  const refused = (response, status, code) => {
    assert.equal(response.statusCode, status, response.body);
    assert.equal(response.json().code, code, response.body);
    return response.json();
  };

  const body = (overrides = {}) => ({
    requestId: randomUUID(),
    guest: { firstName: 'Selin', lastName: 'Aksoy', phone: `+90532${String(Math.random()).slice(2, 9)}`, nationality: 'TR' },
    forceNewGuest: true,
    roomTypeId,
    adults: 1,
    children: 0,
    boardType: 'BB',
    checkIn: D(0),
    checkOut: D(2),
    status: 'CONFIRMED',
    source: 'PHONE',
    ...overrides,
  });
  const book = async (overrides, email = MANAGER) => ok(await call('POST', '/reservations', email, body(overrides)), 201).reservation;

  it('kartta yazılan alanlar listeye, süzgeçlere, oda planına, geliş listesine, panele ve kat hizmetlerine ulaşır', async () => {
    const vip = await book({
      guest: { firstName: 'Olga', lastName: 'Petrova', phone: '+905321110001', nationality: 'RU', residenceCountry: 'AE', language: 'ru', memberships: [{ program: 'Honors', number: 'HH1' }] },
      vipLevel: 2,
      roomId: rooms['101'],
      expectedArrivalTime: '16:30',
      expectedDepartureTime: '09:00',
      plannedPayment: 'CARD',
    });
    const free = await book({ manualTotal: '0', priceNote: 'Yönetim misafiri', roomId: rooms['102'], checkIn: D(3), checkOut: D(4) });
    await book({ source: 'WALK_IN', roomId: rooms['103'] });
    assert.deepEqual([vip.marketSegment, free.marketSegment, vip.standing.vipLevel, vip.vipLevel], ['INDIVIDUAL', 'COMPLIMENTARY', 2, 2]);
    const guest = await db.guest.findFirst({ where: { hotelId, lastName: 'Petrova' } });
    assert.deepEqual([guest.vipLevel, guest.residenceCountry, guest.language], [null, 'AE', 'ru'], 'konaklamaya özel VIP karta yazılmaz');

    const codes = async (query) => ok(await call('GET', `/reservations?page=1&pageSize=20&${query}`, DESK)).items.map((row) => row.confirmationCode);
    assert.deepEqual(await codes('vip=true'), [vip.confirmationCode]);
    assert.deepEqual(await codes('segment=COMPLIMENTARY'), [free.confirmationCode]);
    assert.equal((await codes('segment=WALK_IN')).length, 1, 'walk-in kendi pazar bölümünde');

    const plan = ok(await call('GET', `/plan?from=${D(0)}&days=7`, DESK));
    const bar = JSON.stringify(plan).includes('"expectedArrivalTime":"16:30"');
    assert.ok(bar, 'plan çubuğunda geliş saati var');

    const arrivals = ok(await call('GET', '/front-desk/arrivals?view=EXPECTED&page=1&pageSize=20', DESK)).items;
    const row = arrivals.find((item) => item.confirmationCode === vip.confirmationCode);
    assert.deepEqual([row.standing.vipLevel, row.expectedArrivalTime, row.plannedPayment, row.alertCount], [2, '16:30', 'CARD', 0]);

    const { specialStays } = ok(await call('GET', '/dashboard/today', MANAGER));
    assert.deepEqual(specialStays.upcoming, { vip: 1, free: 1 });
    assert.deepEqual(specialStays.items.map((item) => [item.guestName, item.vipLevel, item.freeSegment, item.roomNumber, item.expectedArrivalTime]), [
      ['Olga Petrova', 2, null, '101', '16:30'],
      ['Selin Aksoy', null, 'COMPLIMENTARY', '102', null],
    ]);

    const floorMap = ok(await call('GET', '/housekeeping/floor-map', HOUSEKEEPER));
    const text = JSON.stringify(floorMap);
    assert.match(text, /"arrivalTime":"16:30"/);
    assert.ok(!text.includes('Petrova') && !text.includes('isProblem'), 'kat görevlisine misafirin adı ve işareti gitmez');
  });

  it('walk-in yalnız bugün; ücretsiz bölüm fiyat 0 ister; sorunlu misafirin rezervasyonu işaretli gelir', async () => {
    refused(await call('POST', '/reservations', DESK, body({ source: 'WALK_IN', checkIn: D(1), checkOut: D(2) })), 422, 'VALIDATION');
    refused(await call('POST', '/reservations', DESK, body({ marketSegment: 'COMPLIMENTARY' })), 400, 'VALIDATION');
    const stay = await book({}, DESK);
    await db.guest.updateMany({ where: { hotelId }, data: { problemAt: new Date(), problemBy: MANAGER, problemReason: 'Hesabı ödemeden ayrıldı' } });
    // Sebep yalnız misafir kartını görebilene; muhasebe işareti görür, sebebi görmez.
    const desk = ok(await call('GET', `/reservations/${stay.id}/attention`, DESK));
    assert.deepEqual([desk.guest.standing.isProblem, desk.guest.problem.reason, desk.guest.problem.reasonHidden], [true, 'Hesabı ödemeden ayrıldı', false]);
    const permissions = ok(await call('GET', '/auth/me', ACCOUNTING)).permissions ?? [];
    const accounting = await call('GET', `/reservations/${stay.id}/attention`, ACCOUNTING);
    if (permissions.includes('reservations.view') && !permissions.includes('guests.view')) {
      assert.deepEqual([ok(accounting).guest.problem.reason, ok(accounting).guest.problem.reasonHidden], [null, true]);
    }
    assert.equal((await call('GET', `/reservations/${stay.id}/attention`, HOUSEKEEPER)).statusCode, 403);
  });

  it('uyarı: yazılır, düzenlenir, kapatılır; geçmişe düşer; açık uyarı sayısı sınırlı; başka otelin rezervasyonuna yazılmaz', async () => {
    const stay = await book({}, DESK);
    const url = `/reservations/${stay.id}/alerts`;
    refused(await call('POST', url, DESK, { message: 'Boş', stages: [] }), 400, 'VALIDATION');
    const alert = ok(await call('POST', url, DESK, { message: 'Odada çiçek var mı bakın', stages: ['CHECK_IN'] }), 201);
    ok(await call('PATCH', `${url}/${alert.id}`, DESK, { message: 'Oda çiçeği hazır mı?', stages: ['CHECK_IN', 'IN_HOUSE'] }));
    const attention = ok(await call('GET', `/reservations/${stay.id}/attention`, DESK));
    assert.deepEqual(attention.alerts.map((row) => [row.message, row.stages, row.createdBy]), [['Oda çiçeği hazır mı?', ['CHECK_IN', 'IN_HOUSE'], DESK]]);
    assert.equal(ok(await call('GET', '/front-desk/arrivals?view=EXPECTED&page=1&pageSize=20', DESK)).items[0].alertCount, 1);

    ok(await call('POST', `${url}/${alert.id}/close`, DESK));
    refused(await call('POST', `${url}/${alert.id}/close`, DESK), 409, 'ALERT_CLOSED');
    assert.deepEqual(ok(await call('GET', `/reservations/${stay.id}/attention`, DESK)).alerts, []);
    const trail = await db.auditLog.findMany({ where: { hotelId, entity: 'Reservation', entityId: stay.id, action: 'UPDATE' }, orderBy: { createdAt: 'asc' } });
    const alertTrail = trail.filter((row) => 'alert' in (row.after ?? {}));
    assert.deepEqual(alertTrail.map((row) => [row.before.alert?.message ?? null, row.after.alert?.message ?? null]), [
      [null, 'Odada çiçek var mı bakın'],
      ['Odada çiçek var mı bakın', 'Oda çiçeği hazır mı?'],
      ['Oda çiçeği hazır mı?', null],
    ]);

    // Aynı anda gelen isteklerde de sınır aşılmaz.
    const results = await Promise.all(Array.from({ length: 12 }, (_, index) => call('POST', url, DESK, { message: `Uyarı ${index}`, stages: ['CHECK_OUT'] })));
    assert.deepEqual([results.filter((r) => r.statusCode === 201).length, results.filter((r) => r.json().code === 'ALERT_LIMIT').length], [10, 2]);

    const other = await db.hotel.create({ data: { name: 'Başka', code: `B${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE } });
    const type = await db.roomType.create({ data: { hotelId: other.id, code: 'STD', name: 'S', basePrice: '1' } });
    const guest = await db.guest.create({ data: { hotelId: other.id, firstName: 'A', lastName: 'B' } });
    const foreign = await db.reservation.create({ data: { hotelId: other.id, guestId: guest.id, roomTypeId: type.id, checkIn: new Date(D(0)), checkOut: new Date(D(1)), totalPrice: '1', confirmationCode: 'YABANCI1' } });
    assert.equal((await call('GET', `/reservations/${foreign.id}/attention`, DESK)).statusCode, 404);
    assert.equal((await call('POST', `/reservations/${foreign.id}/alerts`, DESK, { message: 'x1', stages: ['CHECK_IN'] })).statusCode, 404);
  });

  it('toplu girişte okunacak uyarısı olan ve sorunlu misafir atlanır, tek tek alınır', async () => {
    const plain = await book({ roomId: rooms['101'] }, MANAGER);
    const alerted = await book({ roomId: rooms['102'] }, MANAGER);
    const marked = await book({ roomId: rooms['103'] }, MANAGER);
    ok(await call('POST', `/reservations/${alerted.id}/alerts`, DESK, { message: 'Bavulu kayıp, haber verin', stages: ['CHECK_IN'] }), 201);
    // Başka aşamanın uyarısı girişi durdurmaz.
    ok(await call('POST', `/reservations/${plain.id}/alerts`, DESK, { message: 'Minibarı sorun', stages: ['CHECK_OUT'] }), 201);
    await db.guest.update({ where: { id: marked.guest.id }, data: { problemAt: new Date(), problemBy: MANAGER, problemReason: 'Gürültü şikâyeti' } });

    const preview = ok(await call('GET', `/front-desk/stays/${alerted.id}/check-in`, MANAGER));
    assert.deepEqual(preview.attention.alerts.map((row) => row.message), ['Bavulu kayıp, haber verin']);

    await db.hotel.update({ where: { id: hotelId }, data: { checkInTime: '00:00' } });
    await db.guest.update({ where: { id: plain.guest.id }, data: { idType: 'PASSPORT', idNumber: 'C01X00T47', nationality: 'DE' } });
    cache.cache.invalidatePrefix('settings:');
    const items = await Promise.all([plain, alerted, marked].map(async ({ id }) => ({ id, expectedUpdatedAt: ok(await call('GET', `/reservations/${id}`, MANAGER)).updatedAt })));
    const { results } = ok(await call('POST', '/front-desk/stays/check-in-batch', MANAGER, { items }));
    assert.deepEqual(results.map((row) => [row.ok, row.code ?? null]), [[true, null], [false, 'ALERT_TO_READ'], [false, 'ALERT_TO_READ']], JSON.stringify(results));
    assert.match(results[1].message, /Bavulu kayıp/);
    assert.doesNotMatch(results[2].message, /Gürültü/);
    const [row] = await db.reservation.findMany({ where: { id: plain.id }, select: { updatedAt: true } });
    const out = ok(await call('POST', '/front-desk/stays/check-out-batch', MANAGER, { items: [{ id: plain.id, expectedUpdatedAt: row.updatedAt }] }));
    assert.equal(out.results[0].code, 'ALERT_TO_READ');
  });

  it('aynı acente voucher\'ı ikinci rezervasyonda sorulur, onayla yazılır', async () => {
    const agency = await db.agency.create({ data: { hotelId, code: 'ATL', name: 'Atlas Tur', createdBy: MANAGER } });
    const withVoucher = (overrides = {}) => body({ source: 'AGENCY', agencyId: agency.id, manualTotal: '1500', priceNote: 'Anlaşma', voucherNo: 'ATL 2026/145', agencyReservationNo: 'R-77', ...overrides });
    const first = ok(await call('POST', '/reservations', MANAGER, withVoucher()), 201).reservation;
    assert.deepEqual([first.voucherNo, first.agencyReservationNo, first.marketSegment], ['ATL 2026/145', 'R-77', 'TOUR']);
    const error = refused(await call('POST', '/reservations', MANAGER, withVoucher({ voucherNo: 'atl-2026-145' })), 409, 'VOUCHER_IN_USE');
    assert.match(error.error, new RegExp(first.confirmationCode));
    ok(await call('POST', '/reservations', MANAGER, withVoucher({ voucherNo: 'atl-2026-145', acceptDuplicateVoucher: true })), 201);
    // Misafir elindeki voucher'la gelir: numara nasıl yazılırsa yazılsın rezervasyon bulunur.
    const search = async (term) => ok(await call('GET', `/reservations?page=1&pageSize=20&search=${encodeURIComponent(term)}`, DESK)).items.length;
    assert.deepEqual([await search('ATL 2026/145'), await search('atl2026145'), await search('ATL 2026/146')], [2, 2, 0]);
  });

  it('gelir raporu pazar bölümüne göre kırılır; özetten okunan gün canlı hesapla aynıdır', async () => {
    const stats = await import('../reports/stats.js');
    const reports = await import('../reports/service.js');
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Geçen', lastName: 'Ay' } });
    const seed = async (marketSegment, source, amount) => {
      const stay = await db.reservation.create({
        data: {
          hotelId, guestId: guest.id, roomTypeId, checkIn: new Date(D(-40)), checkOut: new Date(D(-39)), status: 'CHECKED_OUT', source, marketSegment,
          checkedInAt: new Date(`${D(-40)}T12:00:00Z`), checkedInBy: DESK, checkedOutAt: new Date(`${D(-39)}T09:00:00Z`), checkedOutBy: DESK, confirmedAt: new Date(),
          totalPrice: amount, confirmationCode: `S${randomUUID().slice(0, 7).toUpperCase()}`,
        },
      });
      await db.reservationNight.create({ data: { hotelId, reservationId: stay.id, date: new Date(D(-40)), amount } });
    };
    await seed('WALK_IN', 'WALK_IN', '1500');
    await seed('INDIVIDUAL', 'WALK_IN', '1000');
    await seed('INDIVIDUAL', 'PHONE', '500');
    const query = { from: D(-41), to: D(-39), groupBy: 'DAY' };
    const rowsOf = (report) => report.breakdowns.marketSegment.filter((row) => row.sold > 0).map((row) => [row.key, row.label, row.sold]).sort();
    const live = await reports.getRevenueReport(hotelId, query);
    assert.deepEqual(rowsOf(live), [['INDIVIDUAL', 'Münferit', 2], ['WALK_IN', 'Walk-in', 1]]);
    await stats.rebuildStats(hotelId, D(-45), D(-30), { businessDate: D(0) });
    reports.clearReportCache();
    assert.ok((await db.revenueDayStat.count({ where: { hotelId } })) >= 3, 'özet pazar bölümünü ayrı satırda tutar');
    assert.deepEqual((await reports.getRevenueReport(hotelId, query)).breakdowns, live.breakdowns);
  });
});
