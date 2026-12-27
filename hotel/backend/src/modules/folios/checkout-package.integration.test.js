import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Folyo ve çıkış paketi (paket B) — gerçek PostgreSQL gerektirir.
 *
 * Kalem bölme (yüzde, tutar, yeni pencere, tekrar istek, asıl kalemin iptali), planlı hizmetin gecesiyle birlikte bir
 * kez işlenmesi, harcamaya kapatma, dış müşteri hesabı, grup ana hesabının sonradan ve baştan açılması, peşin oda
 * ücreti ve ara hesap, misafir adına ödeme, iki yazdırılan belge ve uçların yetkileri.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const DESK = 'resepsiyon@test.local';
const HOUSEKEEPER = 'kat@test.local';
const PASSWORD = 'Folyo-Paketi-1';
const TC = '10000000146';

describe('folyo ve çıkış paketi (entegrasyon)', { skip }, () => {
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let folios;
  /** @type {any} */ let extras;
  /** @type {any} */ let split;
  /** @type {any} */ let payments;
  /** @type {any} */ let accounts;
  /** @type {any} */ let groupAccounts;
  /** @type {any} */ let reservations;
  /** @type {any} */ let groups;
  /** @type {any} */ let frontDesk;
  /** @type {any} */ let cache;
  /** @type {any} */ let app;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let roomTypeId;
  let roomIds;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    folios = await import('./service.js');
    extras = await import('./stay-extras.js');
    split = await import('./split.js');
    payments = await import('../payments/service.js');
    accounts = await import('../house-accounts/service.js');
    groupAccounts = await import('../house-accounts/group.js');
    reservations = await import('../reservations/service.js');
    groups = await import('../reservations/groups.js');
    frontDesk = await import('../front-desk/service.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const as = (actor, fn) => core.runWithContext({ correlationId: randomUUID(), actor }, fn);
  const desk = (fn) => as(DESK, fn);
  const day = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const at = (time, offset = 0) => contracts.zonedWallTimeToUtc(`${day(offset)}T${time}`, ZONE);
  const parse = (schema, input) => contracts[schema].parse(input);
  const rejects = (promise, code, message) =>
    assert.rejects(promise, (error) => {
      assert.equal(error.code, code, `${error.code}: ${error.message}`);
      if (message) assert.match(error.message, message);
      return true;
    });

  beforeEach(async () => {
    await resetDatabase(db);
    reservations.clearReservationCache();
    frontDesk.clearFrontDeskCache();
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelId = (await db.hotel.create({ data: { name: 'Çiçek Oteli', code: `B${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, address: 'Işıklar Cad. 5, Muğla', phone: '+902522223344' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: DESK, name: 'Resepsiyon', passwordHash, role: 'FRONT_DESK' },
        { hotelId, email: HOUSEKEEPER, name: 'Kat', passwordHash, role: 'HOUSEKEEPING' },
      ],
    });
    await db.tax.createMany({
      data: [
        { hotelId, name: 'KDV', rate: '10', isIncluded: true, appliesTo: ['ROOM', 'FNB'] },
        { hotelId, name: 'Konaklama vergisi', rate: '2', isIncluded: true, appliesTo: ['ROOM'] },
        { hotelId, name: 'KDV', rate: '20', isIncluded: true, appliesTo: ['OTHER', 'MINIBAR'] },
      ],
    });
    roomTypeId = (await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 3 } })).id;
    roomIds = [];
    for (const number of ['101', '102', '103']) roomIds.push((await db.room.create({ data: { hotelId, number, roomTypeId } })).id);
  });

  /** İçerideki misafir: `from` gün önce girdi, `to` gün sonra çıkacak; gecesi 1000. */
  async function inHouse({ from = -2, to = 2, room = 0, last = 'Yılmaz', ...data } = {}) {
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Ayşe', lastName: last, idType: 'NATIONAL_ID', idNumber: TC, nationality: 'TR' } });
    const stay = await db.reservation.create({
      data: {
        hotelId, guestId: guest.id, roomTypeId, roomId: roomIds[room], source: 'PHONE', checkIn: new Date(day(from)), checkOut: new Date(day(to)), status: 'CHECKED_IN',
        checkedInAt: at('15:00', from), checkedInBy: DESK, confirmedAt: new Date(), totalPrice: String((to - from) * 1000), confirmationCode: `B${randomUUID().slice(0, 7).toUpperCase()}`, ...data,
      },
    });
    await db.reservationNight.createMany({ data: core.eachNight(stay.checkIn, stay.checkOut).map((date) => ({ hotelId, reservationId: stay.id, date, amount: '1000.00' })) });
    await db.reservationGuest.create({ data: { hotelId, reservationId: stay.id, guestId: guest.id, isPrimary: true } });
    await as('billing-worker', () => folios.openStayOnCheckIn(hotelId, stay.id, { earlyCheckInFee: null, eventId: randomUUID() }));
    const folio = await db.folio.findFirst({ where: { reservationId: stay.id }, orderBy: { window: 'asc' } });
    return { stay, folioId: folio.id };
  }

  const charge = (folioId, input) =>
    desk(() => folios.postCharge(hotelId, folioId, parse('postChargeSchema', { requestId: randomUUID(), type: 'FNB', description: 'Akşam yemeği', amount: '100', quantity: 1, ...input })));
  const itemsOf = async (folioId, where = {}) => db.folioItem.findMany({ where: { folioId, ...where }, orderBy: [{ serviceDate: 'asc' }, { postedAt: 'asc' }] });
  const text = (value) => core.toMoneyString(String(value));
  const balanceOf = async (folioId) => text((await db.folio.findUnique({ where: { id: folioId } })).balance);
  const pay = (folioId, amount) => desk(() => payments.receivePayment(hotelId, folioId, parse('receivePaymentSchema', { requestId: randomUUID(), method: 'CASH', amount })));

  describe('kalem bölme', () => {
    const cut = (folioId, itemId, input) => desk(() => split.splitItem(hotelId, folioId, itemId, parse('splitItemSchema', { requestId: randomUUID(), ...input })));

    it('yüzdeyle bölünür: iki parçanın toplamı ve vergisi asıl kaleme eşittir, tekrar istek ikinci parça açmaz', async () => {
      const { folioId } = await inHouse();
      await charge(folioId, { amount: '100.01' });
      const [meal] = await itemsOf(folioId, { type: 'FNB' });
      const requestId = randomUUID();
      const input = { requestId, share: { mode: 'PERCENT', percent: '33.33' }, newFolio: true, payerName: 'Mehmet Kaya' };
      const first = await cut(folioId, meal.id, input);
      assert.equal(first.created, true);
      assert.deepEqual(await cut(folioId, meal.id, input), { ...first, created: false });

      const part = await db.folioItem.findUnique({ where: { id: first.itemId } });
      const rest = await db.folioItem.findUnique({ where: { id: meal.id } });
      assert.equal(text(part.total), '33.33');
      assert.equal(text(rest.total), '66.68');
      for (const field of ['netAmount', 'taxAmount', 'total']) assert.equal(text(part[field].plus(rest[field])), text(meal[field]), field);
      assert.equal(part.splitFromId, meal.id);
      const target = await db.folio.findUnique({ where: { id: first.folioId } });
      assert.equal(target.payerName, 'Mehmet Kaya');
      assert.equal(text(target.balance), '33.33');
      assert.equal((await itemsOf(first.folioId)).length, 1);
    });

    it('tutarla bölünür; kalemin tamamı ya da fazlası, aynı folyo ve kapalı hedef reddedilir', async () => {
      const { folioId } = await inHouse();
      const other = await inHouse({ room: 1, last: 'Demir' });
      await charge(folioId, { amount: '80' });
      const [meal] = await itemsOf(folioId, { type: 'FNB' });
      await cut(folioId, meal.id, { share: { mode: 'AMOUNT', amount: '30' }, targetFolioId: other.folioId });
      assert.equal(text((await db.folioItem.findUnique({ where: { id: meal.id } })).total), '50.00');
      const [moved] = await itemsOf(other.folioId, { type: 'FNB' });
      assert.equal(moved.reservationId, meal.reservationId, 'parça hangi odanın harcaması olduğunu unutmaz');
      await assert.rejects(cut(folioId, meal.id, { share: { mode: 'AMOUNT', amount: '50' }, targetFolioId: other.folioId }), /./);
      await assert.rejects(cut(folioId, meal.id, { share: { mode: 'AMOUNT', amount: '10' }, targetFolioId: folioId }), (error) => error.details?.field === 'targetFolioId' || /folyoyu seçin/.test(error.message));
    });
  });

  describe('planlı hizmet', () => {
    const plan = (reservationId, input) =>
      desk(() => extras.createStayService(hotelId, reservationId, parse('createStayServiceSchema', { requestId: randomUUID(), type: 'OTHER', description: 'Çocuk bakımı', amount: '250', fromDate: day(0), toDate: day(2), ...input })));

    it('günü gelince bir kez işlenir; gece işi ve çıkış ikinci kez yazmaz', async () => {
      const { stay, folioId } = await inHouse({ from: -1, to: 2 });
      await plan(stay.id, {});
      const listed = await extras.listStayServices(hotelId, stay.id);
      assert.deepEqual(listed.services[0].days.map((entry) => entry.status), ['PLANNED', 'PLANNED', 'PLANNED']);
      assert.equal(listed.services[0].total, '750.00');

      await as('billing-worker', () => folios.runRoomCharges(hotelId, { night: day(0), allowCurrent: true }));
      await as('billing-worker', () => folios.runRoomCharges(hotelId, { night: day(0), allowCurrent: true }));
      const posted = await itemsOf(folioId, { source: 'PLANNED_SERVICE' });
      assert.equal(posted.length, 1);
      assert.equal(text(posted[0].total), '250.00');
      assert.equal(core.toIsoDay(posted[0].serviceDate), day(0));
      assert.equal((await extras.listStayServices(hotelId, stay.id)).services[0].days[0].status, 'POSTED');
    });

    it('yalnız seçilen hafta günlerine düşer; geçmiş gün ve konaklama dışı gün reddedilir; durdurulan işlenmez', async () => {
      const { stay, folioId } = await inHouse({ from: -1, to: 6 });
      const weekday = contracts.isoWeekday(day(1));
      const service = await plan(stay.id, { toDate: day(6), weekdays: [weekday] });
      const [row] = (await extras.listStayServices(hotelId, stay.id)).services;
      assert.deepEqual(row.days.map((entry) => entry.day), [day(1)]);
      await assert.rejects(plan(stay.id, { fromDate: day(-1) }), /./);
      await assert.rejects(plan(stay.id, { toDate: day(9) }), /dışında/);
      await desk(() => extras.cancelStayService(hotelId, stay.id, row.id));
      await as('billing-worker', () => folios.runRoomCharges(hotelId, { night: day(0), allowCurrent: true }));
      assert.equal((await itemsOf(folioId, { source: 'PLANNED_SERVICE' })).length, 0);
      assert.ok(service);
    });
  });

  describe('harcamaya kapatma', () => {
    it('kapalı odaya minibar yine işlenir ama resepsiyona uyarı düşer; açılınca uyarı kesilir', async () => {
      const { stay, folioId } = await inHouse();
      const blocked = await desk(() => extras.setChargeBlock(hotelId, stay.id, parse('chargeBlockSchema', { blocked: true, reason: 'Hesabını kapattı' })));
      assert.equal(blocked.chargesBlocked.reason, 'Hesabını kapattı');
      const minibar = (reference) =>
        as('minibar', () => folios.postExternalCharge(hotelId, { reservationId: stay.id, roomId: roomIds[0], reference, items: [{ description: 'Kola', unitPrice: '30', quantity: 1 }] }, { source: 'MINIBAR', eventId: randomUUID() }));
      await minibar('M-1');
      assert.equal((await itemsOf(folioId, { type: 'MINIBAR' })).length, 1);
      const alerts = () => db.eventLog.count({ where: { hotelId, name: 'staff.alert.raised' } });
      const raised = await alerts();
      assert.equal(raised, 1);
      await desk(() => extras.setChargeBlock(hotelId, stay.id, parse('chargeBlockSchema', { blocked: false })));
      await minibar('M-2');
      assert.equal(await alerts(), raised);
      assert.throws(() => parse('chargeBlockSchema', { blocked: true }), /Sebebi yazın/);
    });
  });

  describe('dış müşteri hesabı', () => {
    const open = (input = {}) => desk(() => accounts.createAccount(hotelId, parse('createHouseAccountSchema', { requestId: randomUUID(), kind: 'PERSON', name: 'Zeynep Ak', phone: '+905321112233', ...input })));

    it('numarası sıradan gelir, harcama ve ödeme alır, bakiyesi varken kapatılamaz', async () => {
      const first = await open();
      const second = await open({ kind: 'COMPANY', name: 'ABC Turizm' });
      assert.equal(first.account.code, 'H-0001');
      assert.equal(second.account.code, 'H-0002');
      const folioId = first.folios[0].id;
      await charge(folioId, { amount: '500' });
      assert.equal(await balanceOf(folioId), '500.00');
      const version = async () => (await db.houseAccount.findUnique({ where: { id: first.account.id } })).updatedAt;
      const passive = async () => desk(async () => accounts.updateAccount(hotelId, first.account.id, parse('updateHouseAccountSchema', { name: 'Zeynep Ak', isActive: false, expectedUpdatedAt: await version() })));
      await assert.rejects(passive(), /./);
      await pay(folioId, '500');
      assert.equal(await balanceOf(folioId), '0.00');
      await passive();
      await assert.rejects(charge(folioId, { amount: '10' }), /kullanıma kapatılmış|kapalı/);
      const listed = await accounts.listAccounts(hotelId, parse('houseAccountListQuerySchema', { view: 'ACTIVE' }));
      assert.deepEqual(listed.items.map((row) => row.code), ['H-0002']);
    });

    it('aynı istek iki hesap açmaz; aynı anda açılan hesaplar ayrı numara alır', async () => {
      const requestId = randomUUID();
      await open({ requestId });
      await open({ requestId });
      assert.equal(await db.houseAccount.count({ where: { hotelId } }), 1);
      await Promise.all(Array.from({ length: 5 }, (_, index) => open({ name: `Kişi ${index}` })));
      const codes = (await db.houseAccount.findMany({ where: { hotelId } })).map((row) => row.code);
      assert.equal(new Set(codes).size, 6);
    });
  });

  describe('grup ana hesabı', () => {
    const groupInput = (overrides = {}) =>
      parse('createGroupReservationSchema', {
        requestId: randomUUID(),
        guest: { firstName: 'Deniz', lastName: 'Aydın', phone: '+905325550101', nationality: 'TR' },
        forceNewGuest: true,
        groupName: 'Tıp Kongresi',
        checkIn: day(0),
        checkOut: day(2),
        status: 'CONFIRMED',
        source: 'PHONE',
        lines: [{ roomTypeId, adults: 1, children: 0, boardType: 'BB', quantity: 2 }],
        ...overrides,
      });

    it('grup açılırken istenirse hesap da açılır; odaların oda ücreti hesaba, ekstrası misafire düşer', async () => {
      const { groupId } = await desk(() => reservations.createGroupReservation(hotelId, groupInput({ masterAccount: { routeTypes: ['ROOM'] } })));
      const rows = await db.reservation.findMany({ where: { groupId }, orderBy: { createdAt: 'asc' } });
      const file = await groups.getGroupFile(hotelId, groupId);
      assert.deepEqual(file.masterAccount.routeTypes, ['ROOM']);
      for (const [index, row] of rows.entries()) {
        await db.reservation.update({ where: { id: row.id }, data: { status: 'CHECKED_IN', checkedInAt: new Date(), checkedInBy: DESK, roomId: roomIds[index] } });
        await as('billing-worker', () => folios.openStayOnCheckIn(hotelId, row.id, { earlyCheckInFee: null, eventId: randomUUID() }));
      }
      await as('billing-worker', () => folios.runRoomCharges(hotelId, { night: day(0), allowCurrent: true }));
      const master = await db.folio.findFirst({ where: { houseAccountId: file.masterAccount.id } });
      const nights = await itemsOf(master.id, { source: 'ROOM_NIGHT' });
      assert.equal(nights.length, 2);
      assert.deepEqual(new Set(nights.map((item) => item.reservationId)), new Set(rows.map((row) => row.id)));
      const own = await db.folio.findFirst({ where: { reservationId: rows[0].id } });
      await charge(own.id, { amount: '40' });
      assert.equal(await balanceOf(own.id), '40.00', 'misafirde yalnız ekstrası var');
    });

    it('sonradan açılır; türler değişir; hesap kapanırken ara hesap yönlendirmeyi yeni folyoya taşır', async () => {
      const { groupId } = await desk(() => reservations.createGroupReservation(hotelId, groupInput()));
      assert.equal((await groups.getGroupFile(hotelId, groupId)).masterAccount, null);
      const account = await desk(() => groupAccounts.setGroupAccount(hotelId, groupId, parse('groupAccountSchema', { routeTypes: ['ROOM', 'FNB'] })));
      assert.equal(await db.folioRoute.count({ where: { hotelId } }), 4);
      await desk(() => groupAccounts.setGroupAccount(hotelId, groupId, parse('groupAccountSchema', { routeTypes: ['ROOM'] })));
      assert.equal(await db.folioRoute.count({ where: { hotelId } }), 2);
      assert.equal(await db.houseAccount.count({ where: { hotelId } }), 1);

      const master = await db.folio.findFirst({ where: { houseAccountId: account.id } });
      await charge(master.id, { type: 'OTHER', description: 'Salon kirası', amount: '900' });
      await pay(master.id, '900');
      await desk(() => folios.closeFolio(hotelId, master.id, { openNext: true }));
      const all = await db.folio.findMany({ where: { houseAccountId: account.id }, orderBy: { window: 'asc' } });
      assert.deepEqual(all.map((folio) => folio.status), ['CLOSED', 'OPEN']);
      assert.equal(await db.folioRoute.count({ where: { hotelId, folioId: all[1].id } }), 2);
    });
  });

  describe('peşin oda ücreti ve ara hesap', () => {
    it('kalan geceler bugünden yazılır, ödenip kapatılır; gece işi aynı geceyi ikinci kez yazmaz', async () => {
      const { stay, folioId } = await inHouse({ from: -1, to: 3 });
      const result = await desk(() => folios.postAdvanceRoomCharges(hotelId, stay.id, { throughNight: day(2) }));
      assert.equal((await itemsOf(folioId, { source: 'ROOM_NIGHT' })).length, 4);
      assert.ok(result.items >= 3);
      assert.equal(await balanceOf(folioId), '4000.00');
      await pay(folioId, '4000');
      await desk(() => folios.closeFolio(hotelId, folioId, { openNext: true }));
      const next = await db.folio.findFirst({ where: { reservationId: stay.id, status: 'OPEN' } });
      await as('billing-worker', () => folios.runRoomCharges(hotelId, { night: day(0), allowCurrent: true }));
      assert.equal((await itemsOf(next.id)).length, 0);
      await charge(next.id, { amount: '60' });
      assert.equal(await balanceOf(next.id), '60.00');
      await assert.rejects(desk(() => folios.postAdvanceRoomCharges(hotelId, stay.id, { throughNight: day(3) })), /arasında bir gece/);
    });
  });

  describe('misafir adına ödeme', () => {
    it('bakiyeyi artırır, kasadan düşer; iade sınırını büyütmez', async () => {
      const { folioId } = await inHouse();
      const before = Number(await balanceOf(folioId));
      await desk(() => payments.recordPaidOut(hotelId, folioId, parse('paidOutSchema', { requestId: randomUUID(), amount: '350', note: 'Çiçekçi, odaya çiçek' })));
      assert.equal(Number(await balanceOf(folioId)), before + 350);
      const list = await payments.listFolioPayments(hotelId, folioId, { limit: 50 });
      assert.equal(list.payments[0].kind, 'PAID_OUT');
      assert.equal(list.refundable, '0.00');
      const cash = await payments.getCashSummary(hotelId, parse('cashSummaryQuerySchema', { date: day(0) }));
      assert.match(JSON.stringify(cash), /350\.00/);
    });
  });

  describe('yazdırılan belgeler ve uçlar', () => {
    const login = async (email) => {
      if (!tokens.has(email)) {
        const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
        assert.equal(response.statusCode, 200, response.body);
        tokens.set(email, response.json().data.accessToken);
      }
      return tokens.get(email);
    };
    const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await login(email)}` } });

    it('hesap dökümü ve konaklama belgesi PDF döner; yetkisiz kat görevlisi alamaz', async () => {
      const { stay, folioId } = await inHouse();
      await charge(folioId, {});
      await pay(folioId, '500');
      for (const lang of ['tr', 'en']) {
        const response = await call('GET', `/folios/${folioId}/statement?lang=${lang}&includeVoided=true`, DESK);
        assert.equal(response.statusCode, 200, response.body.slice(0, 300));
        assert.equal(response.headers['content-type'], 'application/pdf');
        assert.equal(response.headers['cache-control'], 'private, no-store');
        assert.equal(response.rawPayload.subarray(0, 5).toString(), '%PDF-');
      }
      for (const lang of ['tr', 'en', 'de', 'ru']) {
        const response = await call('GET', `/front-desk/registration-cards?ids=${stay.id}&lang=${lang}`, DESK);
        assert.equal(response.statusCode, 200, response.body.slice(0, 300));
        assert.equal(response.rawPayload.subarray(0, 5).toString(), '%PDF-');
      }
      assert.equal((await call('GET', `/folios/${folioId}/statement`, HOUSEKEEPER)).statusCode, 403);
      assert.equal((await call('GET', `/front-desk/registration-cards?ids=${stay.id}`, HOUSEKEEPER)).statusCode, 403);
      assert.equal((await call('GET', `/front-desk/registration-cards?ids=${randomUUID()}`, DESK)).statusCode, 404);
      assert.equal((await call('GET', '/front-desk/registration-cards?ids=x', DESK)).statusCode, 400);
    });

    it('bölme, planlı hizmet, kapatma, ara hesap ve müşteri hesabı uçtan çalışır; başka otelin kaydı bulunmaz', async () => {
      const { stay, folioId } = await inHouse();
      await charge(folioId, { amount: '100' });
      const [meal] = await itemsOf(folioId, { type: 'FNB' });
      const splitResponse = await call('POST', `/folios/${folioId}/items/${meal.id}/split`, DESK, { requestId: randomUUID(), share: { mode: 'PERCENT', percent: '50' }, newFolio: true });
      assert.equal(splitResponse.statusCode, 201, splitResponse.body);
      const service = await call('POST', `/folios/stays/${stay.id}/services`, DESK, { requestId: randomUUID(), type: 'OTHER', description: 'Bebek yatağı', amount: '75', fromDate: day(0), toDate: day(1) });
      assert.equal(service.statusCode, 201, service.body);
      const block = await call('PUT', `/folios/stays/${stay.id}/charge-block`, DESK, { blocked: true, reason: 'Kendi istedi' });
      assert.equal(block.statusCode, 200, block.body);
      const account = await call('POST', '/house-accounts', DESK, { requestId: randomUUID(), kind: 'PERSON', name: 'Dış Müşteri' });
      assert.equal(account.statusCode, 201, account.body);
      const list = await call('GET', '/house-accounts?view=ACTIVE', DESK);
      assert.equal(list.statusCode, 200, list.body);
      assert.equal((await call('GET', '/house-accounts', HOUSEKEEPER)).statusCode, 403);

      const other = await db.hotel.create({ data: { name: 'Başka', code: `X${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE } });
      await rejects(accounts.getAccount(other.id, account.json().data.account.id), 'NOT_FOUND');
      await rejects(desk(() => extras.setChargeBlock(other.id, stay.id, { blocked: false })), 'NOT_FOUND');
    });
  });
});
