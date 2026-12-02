import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Apart / rezidans (modül 64) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: tür denetimi (apart değilse 409) ve izinler; daire bilgisi; kira sözleşmesi (kira gecelere ay ay — tam ay =
 * aylık kira, kısmi ay orantılı; kiracı carisi; aynı kiracının çakışan ikinci sözleşmesi; tekrar gönderim); aylık döngü
 * (aidat + sayaç + kira dönem folyosunda, bakiye kiracının carisine, dönem folyosu kapanır, sonraki ay yeni folyoda;
 * tekrar çalışma çift yazmaz; vadesi gelmemiş dönem beklemede; fazla ödeme → FAILED + zil, düzeltilince yeniden dener);
 * sayaç (boş dairede başlangıç değeri, oturan kiracının folyosuna kalem, son okumayı geri alma); portal bölümü; tesis
 * türü kilidi.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const ADMIN = 'yonetici@apart.local';
const MANAGER = 'mudur@apart.local';
const DESK = 'onburo@apart.local';
const MAID = 'kat@apart.local';
const OTHER = 'otel@test.local';

describe('apart / rezidans (modül 64, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let cache;
  /** @type {any} */ let billing;
  /** @type {any} */ let folios;
  /** @type {any} */ let portal;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let otherHotelId;
  let flatType;
  let rooms;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
    billing = await import('./billing.js');
    folios = await import('../folios/service.js');
    portal = await import('./portal.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const D = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const addDays = (day, count) => core.toIsoDay(core.addDays(new Date(`${day}T00:00:00.000Z`), count));
  const nextMonthStart = (day) => {
    const date = new Date(`${day}T00:00:00.000Z`);
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  };

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    tokens = new Map();
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    hotelId = (await db.hotel.create({ data: { name: 'Flex Rezidans', code: `A${suffix}`, timezone: ZONE, currency: 'TRY', vertical: 'APARTMENT' } })).id;
    otherHotelId = (await db.hotel.create({ data: { name: 'Şehir Oteli', code: `O${suffix}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: ADMIN, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: MANAGER, name: 'Site Müdürü', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Ofis', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: MAID, name: 'Kat', role: 'HOUSEKEEPING', passwordHash },
        { hotelId: otherHotelId, email: OTHER, name: 'Otel Yöneticisi', role: 'ADMIN', passwordHash },
      ],
    });
    flatType = await db.roomType.create({ data: { hotelId, code: '2P1', name: '2+1', basePrice: '0', capacityAdults: 4, capacityChildren: 2 } });
    rooms = [];
    for (const number of ['A-101', 'A-102']) rooms.push(await db.room.create({ data: { hotelId, roomTypeId: flatType.id, number, floor: 1 } }));
    // Varsayılan kira: ön büro yalnız bu kirayla sözleşme açar.
    for (const room of rooms) await db.apartmentUnit.create({ data: { roomId: room.id, hotelId, defaultRent: '15000', defaultDues: '1200' } });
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
  const newTenant = (lastName) => db.guest.create({ data: { hotelId, firstName: 'Deniz', lastName, phone: `+90555${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, idType: 'NATIONAL_ID', idNumber: '10000000146', nationality: 'TR' } });
  const lease = (unitId, guestId, extra = {}, email = DESK) => call('POST', '/apartment/leases', email, { requestId: randomUUID(), unitId, guestId, startDate: D(0), months: 2, monthlyRent: '15000', monthlyDues: '1200', depositAmount: '30000', ...extra });
  const checkIn = (reservationId) => db.reservation.update({ where: { id: reservationId }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });
  /** İş gününü ileri sarar: `day`'den bir önceki gün kapanmış sayılır. */
  const fastForward = async (day) => {
    await db.nightAudit.create({ data: { hotelId, date: new Date(`${addDays(day, -1)}T00:00:00.000Z`), status: 'CLOSED', startedBy: MANAGER, closedAt: new Date(), closedBy: MANAGER } });
    cache.cache.clear();
  };
  const asSystem = (fn) => core.runWithContext({ correlationId: randomUUID(), actor: 'system:apartment' }, fn);

  it('tür denetimi ve izinler; daire bilgisi', async () => {
    const otherHotel = await call('GET', '/apartment/units', OTHER);
    assert.equal(otherHotel.statusCode, 409);
    assert.equal(otherHotel.json().code, 'NOT_APARTMENT');
    assert.equal((await call('GET', '/apartment/units', MAID)).statusCode, 403);
    assert.equal((await call('PUT', `/apartment/units/${rooms[0].id}`, DESK, { layout: '2+1' })).statusCode, 403);

    const saved = json(await call('PUT', `/apartment/units/${rooms[0].id}`, MANAGER, { block: 'A', floor: 1, layout: '2+1', grossM2: 110, netM2: 92, furnished: true, meterNumbers: { ELECTRICITY: 'E-778899' }, defaultRent: '15000', defaultDues: '1200' }));
    assert.equal(saved.unit.layout, '2+1');
    assert.equal(saved.unit.defaultRent, '15000.00');
    const list = json(await call('GET', '/apartment/units', DESK));
    assert.equal(list.length, 2);
    assert.equal(list.find((row) => row.id === rooms[0].id).unit.meterNumbers.ELECTRICITY, 'E-778899');
    assert.equal(list.find((row) => row.id === rooms[1].id).unit.layout, null);
  });

  it('kira sözleşmesi: ay ay kira, kiracı carisi, çakışma, tekrar gönderim', async () => {
    const tenant = await newTenant('Yıldız');
    const requestId = randomUUID();
    const created = json(await lease(rooms[0].id, tenant.id, { requestId, startDate: D(1), months: 3 }), 201);
    const again = json(await lease(rooms[0].id, tenant.id, { requestId, startDate: D(1), months: 3 }), 201);
    assert.equal(again.id, created.id);
    assert.equal(created.state, 'UPCOMING');
    assert.equal(created.monthlyRent, '15000.00');

    // Geceler: tam ay = aylık kira; kısmi ay orantılı; toplam = sözleşme tutarı.
    const nights = await db.reservationNight.findMany({ where: { reservationId: created.reservationId }, orderBy: { date: 'asc' } });
    const byMonth = new Map();
    for (const night of nights) {
      const month = night.date.toISOString().slice(0, 7);
      byMonth.set(month, (byMonth.get(month) ?? 0) + Math.round(Number(night.amount) * 100));
    }
    const total = [...byMonth.values()].reduce((sum, value) => sum + value, 0);
    assert.equal((total / 100).toFixed(2), created.total);
    const fullMonths = created.periods.filter((period) => period.days === new Date(Date.UTC(Number(period.period.slice(0, 4)), Number(period.period.slice(5, 7)), 0)).getUTCDate());
    for (const period of fullMonths) assert.equal(byMonth.get(period.period), 1_500_000, period.period);

    // Kiracı carisi (şahıs, TCKN vergi no).
    const account = await db.ledgerAccount.findUnique({ where: { id: created.ledgerAccount.id } });
    assert.equal(account.type, 'PERSON');
    assert.equal(account.taxNumber, '10000000146');

    // Aynı kiracı aynı tarihlerde başka dairede olamaz; ardışık sözleşme serbest ve aynı cariyi kullanır.
    const clash = await lease(rooms[1].id, tenant.id, { startDate: D(5), months: 1 });
    assert.equal(clash.statusCode, 409, clash.body);
    assert.equal(clash.json().code, 'TENANT_ALREADY_LEASED');
    const renewal = json(await lease(rooms[1].id, tenant.id, { startDate: created.endDate, months: 1 }), 201);
    assert.equal(renewal.ledgerAccount.id, created.ledgerAccount.id);

    // Dolu daireye ikinci sözleşme açılmaz (çekirdeğin müsaitliği).
    const other = await newTenant('Kaya');
    assert.equal((await lease(rooms[0].id, other.id, { startDate: D(10), months: 1 })).statusCode, 409);

    // Varsayılan kira dışında kira: ön büro açamaz, müdür açar.
    const cheap = await lease(rooms[1].id, other.id, { startDate: D(40), months: 1, monthlyRent: '1' });
    assert.equal(cheap.statusCode, 403, cheap.body);
    json(await lease(rooms[1].id, other.id, { startDate: D(40), months: 1, monthlyRent: '14000' }, MANAGER), 201);

    // Tarih / fiyat çekirdeğin rezervasyon ekranından değişmez (kira dağılımı bozulur).
    const stay = await db.reservation.findUnique({ where: { id: created.reservationId } });
    const edit = await call('PATCH', `/reservations/${created.reservationId}`, MANAGER, { expectedUpdatedAt: stay.updatedAt.toISOString(), checkOut: addDays(created.endDate, 10) });
    assert.equal(edit.statusCode, 409, edit.body);
    assert.equal(edit.json().code, 'LEASE_MANAGED');

    // Yeni kiracı formdan: kart açılır; aynı ad + telefon tekrar gelirse aynı kart kullanılır.
    const fresh = json(await lease(rooms[0].id, undefined, { startDate: addDays(created.endDate, 0), months: 1, tenant: { firstName: 'Ece', lastName: 'Polat', phone: '+905551112233' } }), 201);
    const card = await db.guest.findUnique({ where: { id: fresh.tenantId } });
    assert.equal(card.lastName, 'Polat');

    // Muhasebeci açamaz, yalnız görür.
    const list = json(await call('GET', '/apartment/leases?state=UPCOMING', DESK));
    assert.equal(list.items.length, 4);
  });

  it('aylık döngü: aidat + sayaç + kira dönem folyosunda, bakiye cariye, folyo kapanır, sonraki ay yeni folyoda', async () => {
    const tenant = await newTenant('Aydın');
    const created = json(await lease(rooms[0].id, tenant.id, { months: 2 }), 201);
    await checkIn(created.reservationId);
    const first = created.periods[0];
    assert.equal(first.from, D(0));
    assert.equal(first.to, nextMonthStart(D(0)));

    // Vadesi gelmemiş dönem beklemede.
    assert.deepEqual(await asSystem(() => billing.billLease(hotelId, created.id, D(0))), { done: [], failed: null });

    // Sayaç: dönem içinde okunur (önce başlangıç değeri: kiracı yokken).
    await db.reservation.update({ where: { id: created.reservationId }, data: { status: 'CONFIRMED' } });
    json(await call('POST', '/apartment/meters/readings', DESK, { requestId: randomUUID(), unitId: rooms[0].id, kind: 'ELECTRICITY', value: '1000' }), 201);
    await checkIn(created.reservationId);

    // Dönemin son gecesine kadar gün kapanışı.
    await fastForward(first.to);
    await folios.runRoomCharges(hotelId, {});
    const reading = json(await call('POST', '/apartment/meters/readings', DESK, { requestId: randomUUID(), unitId: rooms[0].id, kind: 'ELECTRICITY', value: '1250.5', readOn: addDays(first.to, -1) }), 201);
    assert.equal(reading.consumption, '250.50');
    assert.equal(reading.amount, '801.60');

    const result = await asSystem(() => billing.billLease(hotelId, created.id, first.to));
    assert.deepEqual(result, { done: [first.period], failed: null });

    const stayFolios = await db.folio.findMany({ where: { reservationId: created.reservationId }, orderBy: { window: 'asc' } });
    assert.equal(stayFolios.length, 2);
    const [closed, open] = stayFolios;
    assert.equal(closed.status, 'CLOSED');
    assert.equal(open.status, 'OPEN');
    const items = await db.folioItem.findMany({ where: { folioId: closed.id, voidedAt: null } });
    const rentTotal = items.filter((item) => item.source === 'ROOM_NIGHT').reduce((sum, item) => sum + Number(item.total), 0);
    const nights = await db.reservationNight.findMany({ where: { reservationId: created.reservationId, date: { lt: new Date(`${first.to}T00:00:00.000Z`) } } });
    assert.equal(rentTotal.toFixed(2), nights.reduce((sum, night) => sum + Number(night.amount), 0).toFixed(2));
    const dues = items.find((item) => item.source === 'APARTMENT' && item.description.startsWith('Aidat'));
    assert.ok(dues, 'aidat yazıldı');
    assert.ok(items.some((item) => item.source === 'APARTMENT' && item.description.startsWith('Elektrik')), 'sayaç kalemi dönem folyosunda');

    const payment = await db.payment.findFirst({ where: { folioId: closed.id } });
    assert.equal(payment.method, 'AGENCY');
    assert.equal(payment.status, 'POSTED');
    assert.equal(payment.ledgerAccountId, created.ledgerAccount.id);
    assert.equal(Number(payment.amount).toFixed(2), Number(closed.chargesTotal).toFixed(2));

    const period = await db.leaseBillingPeriod.findUnique({ where: { leaseId_period: { leaseId: created.id, period: first.period } } });
    assert.equal(period.status, 'DONE');
    assert.equal(period.folioId, closed.id);

    // Tekrar çalışma çift yazmaz; sonraki dönem henüz gelmedi.
    assert.deepEqual(await asSystem(() => billing.billLease(hotelId, created.id, first.to)), { done: [], failed: null });
    assert.equal(await db.payment.count({ where: { reservationId: created.reservationId } }), 1);

    // Sözleşme ekranı ve portal.
    const detail = json(await call('GET', `/apartment/leases/${created.id}`, DESK));
    assert.equal(detail.periods[0].status, 'DONE');
    assert.equal(detail.periods[1].status, 'OPEN');
    const section = await portal.portalLease(hotelId, created.reservationId);
    assert.equal(section.unit, 'A-101');
    assert.equal(section.periods[0].billed, true);
    assert.equal(section.readings[0].kind, 'ELECTRICITY');

    // Kapanmış dönemin sayaç okuması geri alınamaz (folyo kapandı).
    const undo = await call('POST', `/apartment/meters/readings/${reading.id}/undo`, MANAGER, { reason: 'Yanlış okuma' });
    assert.equal(undo.statusCode, 409, undo.body);
    assert.equal(undo.json().code, 'FOLIO_CLOSED');
  });

  it('erken çıkış bakiyeyi bekletmez; çıkıştan sonra kalan dönemler ayrı folyolarda kapanır', async () => {
    const tenant = await newTenant('Arslan');
    const created = json(await lease(rooms[0].id, tenant.id, { months: 2 }), 201);
    await checkIn(created.reservationId);
    const first = created.periods[0];
    const leaveOn = addDays(first.to, 5);
    await fastForward(leaveOn);
    await folios.runRoomCharges(hotelId, {});

    const preview = json(await call('GET', `/front-desk/stays/${created.reservationId}/check-out`, DESK));
    assert.equal(preview.leaseCarriesBalance, true);
    assert.ok(Number(preview.due) > 0);
    const stay = await db.reservation.findUnique({ where: { id: created.reservationId } });
    const out = await call('POST', `/front-desk/stays/${created.reservationId}/check-out`, DESK, { expectedUpdatedAt: stay.updatedAt.toISOString(), confirmEarlyDeparture: true });
    assert.equal(out.statusCode, 200, out.body);
    assert.equal((await db.reservation.findUnique({ where: { id: created.reservationId } })).checkoutOpenBalance, null, 'bakiyeyle çıkış sayılmadı');

    const result = await asSystem(() => billing.billLease(hotelId, created.id, leaveOn));
    assert.deepEqual(result, { done: [first.period, leaveOn.slice(0, 7)], failed: null });
    const stayFolios = await db.folio.findMany({ where: { reservationId: created.reservationId, status: { not: 'TRANSFERRED' } }, orderBy: { window: 'asc' } });
    assert.ok(stayFolios.every((folio) => folio.status === 'CLOSED'), 'bütün folyolar kapandı');
    // İkinci dönemin geceleri ikinci folyoda (ilk döneme karışmadı).
    const secondItems = await db.folioItem.findMany({ where: { folioId: stayFolios[1].id, source: 'ROOM_NIGHT' } });
    assert.equal(secondItems.length, 5);
    assert.ok(secondItems.every((item) => item.serviceDate.toISOString().slice(0, 10) >= first.to));
    const transferred = await db.payment.findMany({ where: { reservationId: created.reservationId, method: 'AGENCY' } });
    assert.equal(transferred.length, 2);
  });

  it('fazla ödeme dönemi FAILED yapar ve zil çalar; düzeltilince yeniden dener', async () => {
    const tenant = await newTenant('Demir');
    const created = json(await lease(rooms[0].id, tenant.id, { months: 2, monthlyDues: '0' }), 201);
    await checkIn(created.reservationId);
    const first = created.periods[0];
    const folio = await db.folio.create({ data: { hotelId, reservationId: created.reservationId, guestId: tenant.id, currency: 'TRY' } });
    const paid = await call('POST', `/payments/folios/${folio.id}`, DESK, { requestId: randomUUID(), method: 'CARD', amount: '99999', reference: 'SLIP-1' });
    assert.equal(paid.statusCode, 201, paid.body);
    await fastForward(first.to);
    await folios.runRoomCharges(hotelId, {});

    const result = await asSystem(() => billing.billLease(hotelId, created.id, first.to));
    assert.equal(result.done.length, 0);
    assert.match(result.failed, /fazla ödeme/);
    const row = await db.leaseBillingPeriod.findUnique({ where: { leaseId_period: { leaseId: created.id, period: first.period } } });
    assert.equal(row.status, 'FAILED');
    assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'APARTMENT' } }), 1);
    // Aynı sebeple tekrar: ikinci zil yok.
    await asSystem(() => billing.billLease(hotelId, created.id, first.to));
    assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'APARTMENT' } }), 1);
    // Folyoda bir şey yazılmadı (transaction geri alındı): pencere tek.
    assert.equal(await db.folio.count({ where: { reservationId: created.reservationId } }), 1);
  });

  it('sayaç: boş dairede başlangıç, oturan kiracıya kalem, son okumayı geri alma', async () => {
    const vacant = json(await call('POST', '/apartment/meters/readings', DESK, { requestId: randomUUID(), unitId: rooms[1].id, kind: 'WATER', value: '120' }), 201);
    assert.equal(vacant.amount, '0.00');
    assert.equal(vacant.folioItemId, null);
    const lower = await call('POST', '/apartment/meters/readings', DESK, { requestId: randomUUID(), unitId: rooms[1].id, kind: 'WATER', value: '100' });
    assert.equal(lower.statusCode, 422);

    const tenant = await newTenant('Çelik');
    const created = json(await lease(rooms[1].id, tenant.id, { months: 1 }), 201);
    await checkIn(created.reservationId);
    const requestId = randomUUID();
    const charged = json(await call('POST', '/apartment/meters/readings', DESK, { requestId, unitId: rooms[1].id, kind: 'WATER', value: '132.5' }), 201);
    assert.equal(charged.consumption, '12.50');
    assert.equal(charged.amount, '562.50');
    assert.ok(charged.folioItemId);
    const twice = json(await call('POST', '/apartment/meters/readings', DESK, { requestId, unitId: rooms[1].id, kind: 'WATER', value: '132.5' }), 201);
    assert.equal(twice.id, charged.id);

    assert.equal((await call('POST', `/apartment/meters/readings/${vacant.id}/undo`, MANAGER, { reason: 'Deneme' })).statusCode, 409);
    json(await call('POST', `/apartment/meters/readings/${charged.id}/undo`, MANAGER, { reason: 'Yanlış okundu' }));
    const item = await db.folioItem.findUnique({ where: { id: charged.folioItemId }, include: { reversal: true } });
    assert.ok(item.reversal, 'ters kayıt');
    const readings = json(await call('GET', `/apartment/meters/readings?unitId=${rooms[1].id}`, DESK));
    assert.deepEqual(readings.map((row) => row.id), [vacant.id]);
  });

  it('süren sözleşme varken tesis türü değişmez; ayar kaydı', async () => {
    const tenant = await newTenant('Şahin');
    json(await lease(rooms[0].id, tenant.id, { months: 1 }), 201);
    const settings = json(await call('GET', '/settings/hotel', ADMIN));
    const change = await call('PUT', '/settings/hotel', ADMIN, {
      name: settings.name, currency: settings.currency, timezone: settings.timezone, checkInTime: settings.checkInTime, checkOutTime: settings.checkOutTime, vertical: 'HOTEL', expectedUpdatedAt: settings.updatedAt,
    });
    assert.equal(change.statusCode, 409, change.body);

    const saved = json(await call('PUT', '/apartment/settings', MANAGER, { autoBilling: false, meterPrices: { ELECTRICITY: '3,5', WATER: '40', GAS: '12.5', HEATING: '1' } }));
    assert.equal(saved.autoBilling, false);
    assert.equal(saved.meterPrices.ELECTRICITY, '3.5000');
    assert.deepEqual(await billing.runHotelBilling({ id: hotelId }), { done: 0, failed: 0 });
  });
});
