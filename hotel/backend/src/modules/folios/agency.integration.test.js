import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Oda ücretini acentenin ödediği konaklama (paket A) — gerçek PostgreSQL gerektirir.
 *
 * Girişte iki pencere, gecelerin acenteye, ekstraların ve geç çıkışın misafire düşmesi; çıkışta misafirden yalnız kendi
 * borcunun istenmesi, acentenin payının carisine geçip penceresinin kapanması; tekrar işlemede çift aktarım olmaması;
 * cari kullanım dışıysa misafirin folyosunun yine kapanması ve uyarı; geri alınan girişten kalan boş pencere; voucher
 * karşılaştırması; ödeme linkinin yalnız misafirin borcunu önermesi.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const DESK = 'resepsiyon@test.local';
const TC = '10000000146';

describe('acentenin ödediği konaklama (entegrasyon)', { skip }, () => {
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let folios;
  /** @type {any} */ let payments;
  /** @type {any} */ let reservations;
  /** @type {any} */ let frontDesk;
  /** @type {any} */ let balances;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  let agencyId;
  let roomTypeId;
  let roomId;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    folios = await import('./service.js');
    payments = await import('../payments/service.js');
    reservations = await import('../reservations/service.js');
    frontDesk = await import('../front-desk/service.js');
    balances = await import('../front-desk/folio.js');
    cache = await import('../../lib/cache.js');
  });

  after(async () => {
    await db?.$disconnect();
  });

  const as = (actor, fn) => core.runWithContext({ correlationId: randomUUID(), actor }, fn);
  const desk = (fn) => as(DESK, fn);
  const worker = (fn) => as('billing-worker', fn);
  const day = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const at = (time, offset = 0) => contracts.zonedWallTimeToUtc(`${day(offset)}T${time}`, ZONE);
  const version = async (id) => (await db.reservation.findUnique({ where: { id } })).updatedAt;
  const windows = async (reservationId) =>
    (await db.folio.findMany({ where: { reservationId }, orderBy: { window: 'asc' } })).map((folio) => ({
      id: folio.id, window: folio.window, payer: folio.payerName, agency: folio.payerAgencyId, status: folio.status, balance: core.toMoneyString(String(folio.balance)),
    }));
  const sourcesOf = async (folioId) => (await db.folioItem.findMany({ where: { folioId }, orderBy: { serviceDate: 'asc' } })).map((item) => item.source);

  beforeEach(async () => {
    await resetDatabase(db);
    reservations.clearReservationCache();
    frontDesk.clearFrontDeskCache();
    cache.cache.invalidatePrefix('settings:');
    hotelId = (await db.hotel.create({
      data: { name: 'Deniz Otel', code: `A${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, checkInTime: '14:00', checkOutTime: '12:00', lateCheckOutFeeMode: 'FIXED', lateCheckOutFeeValue: '400' },
    })).id;
    await db.user.create({ data: { hotelId, email: DESK, name: 'Resepsiyon', passwordHash: 'x', role: 'FRONT_DESK' } });
    agencyId = (await db.agency.create({ data: { hotelId, code: 'ATL', name: 'Atlas Tur', paysRoomOnAccount: true, createdBy: DESK } })).id;
    roomTypeId = (await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 3 } })).id;
    roomId = (await db.room.create({ data: { hotelId, number: '101', roomTypeId } })).id;
  });

  /** Acente rezervasyonu (servisle). */
  async function book(overrides = {}) {
    const { reservation } = await desk(() =>
      reservations.createReservation(hotelId, contracts.createReservationSchema.parse({
        requestId: randomUUID(),
        guest: { firstName: 'Hans', lastName: 'Müller', phone: `+90532${String(Math.random()).slice(2, 9)}`, nationality: 'DE' },
        forceNewGuest: true,
        roomTypeId,
        roomId,
        adults: 1,
        children: 0,
        checkIn: day(0),
        checkOut: day(2),
        boardType: 'BB',
        status: 'CONFIRMED',
        source: 'AGENCY',
        manualTotal: '2000',
        priceNote: 'Anlaşmalı fiyat',
        agencyId,
        ...overrides,
      }), { canOverridePrice: true }),
    );
    return reservation;
  }

  const checkIn = async (id) =>
    desk(async () =>
      frontDesk.checkIn(hotelId, id, contracts.checkInSchema.parse({ expectedUpdatedAt: await version(id), guest: { idType: 'NATIONAL_ID', idNumber: TC, nationality: 'TR' } }), { now: at('15:00') }),
    );
  const opened = (id) => worker(() => folios.openStayOnCheckIn(hotelId, id, { earlyCheckInFee: null, eventId: randomUUID() }));

  /** İki gün önce girmiş, bugün çıkacak acente misafiri. */
  async function inHouse({ plannedPayment = 'AGENCY' } = {}) {
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Hans', lastName: 'Müller', idType: 'NATIONAL_ID', idNumber: TC, nationality: 'TR' } });
    const stay = await db.reservation.create({
      data: {
        hotelId, guestId: guest.id, roomTypeId, roomId, agencyId, agencyCommissionPct: '0', source: 'AGENCY', marketSegment: 'TOUR', plannedPayment,
        checkIn: new Date(day(-2)), checkOut: new Date(day(0)), status: 'CHECKED_IN', checkedInAt: at('15:00', -2), checkedInBy: DESK, confirmedAt: new Date(),
        totalPrice: '2000', confirmationCode: `A${randomUUID().slice(0, 7).toUpperCase()}`,
      },
    });
    await db.reservationNight.createMany({ data: core.eachNight(stay.checkIn, stay.checkOut).map((date) => ({ hotelId, reservationId: stay.id, date, amount: '1000.00' })) });
    return stay;
  }

  const minibar = (folioId) =>
    desk(() => folios.postCharge(hotelId, folioId, contracts.postChargeSchema.parse({ requestId: randomUUID(), type: 'MINIBAR', description: 'Su', amount: '50', quantity: 1 })));
  const minibarCharge = (reservationId) => ({ reservationId, roomId, reference: 'M-1', items: [{ description: 'Kola', unitPrice: '30', quantity: 1 }] });
  const pay = (folioId, input) =>
    desk(() => payments.receivePayment(hotelId, folioId, contracts.receivePaymentSchema.parse({ requestId: randomUUID(), method: 'CASH', ...input })));
  const checkOut = async (id, input = {}) =>
    desk(async () => frontDesk.checkOut(hotelId, id, contracts.checkOutSchema.parse({ expectedUpdatedAt: await version(id), ...input }), { now: at('11:00') }));
  const settle = (id, eventId = randomUUID()) => worker(() => folios.settleStayOnCheckOut(hotelId, id, { lateCheckOutFee: null, openBalance: null, eventId }));

  it('girişte iki pencere açılır; tekrar işlemede üçüncü pencere açılmaz', async () => {
    const reservation = await book();
    assert.equal(reservation.plannedPayment, 'AGENCY', 'acentenin kartındaki ayar rezervasyona gelir');
    await checkIn(reservation.id);
    await opened(reservation.id);
    await opened(reservation.id);
    const list = await windows(reservation.id);
    assert.deepEqual(list.map((folio) => [folio.window, folio.payer, folio.agency, folio.status]), [[1, null, null, 'OPEN'], [2, 'Atlas Tur', agencyId, 'OPEN']]);
    const routes = await db.folioRoute.findMany({ where: { reservationId: reservation.id } });
    assert.deepEqual(routes.map((route) => [route.type, route.folioId]), [['ROOM', list[1].id]]);
  });

  it('geceler acenteye, ekstralar misafire; çıkışta misafirden yalnız ekstrası istenir, acentenin payı carisine geçer', async () => {
    const stay = await inHouse();
    await folios.runRoomCharges(hotelId, { night: day(-2) });
    const [guest, agency] = await windows(stay.id);
    assert.deepEqual([guest.balance, agency.balance, agency.agency], ['0.00', '1000.00', agencyId], 'giriş işi gecikse de gece acenteye');
    await minibar(guest.id);

    const preview = await frontDesk.getCheckOutPreview(hotelId, stay.id, { now: at('11:00') });
    assert.deepEqual([preview.due, preview.agencyTransfer], ['50.00', { agencyName: 'Atlas Tur', amount: '2000.00' }]);
    assert.deepEqual([preview.folio.folios, preview.folio.balance], [1, '50.00']);
    const [row] = (await frontDesk.listDepartures(hotelId, { view: 'EXPECTED', page: 1, pageSize: 10 })).items;
    assert.equal(row.balance, '50.00', 'ön büro listesinde misafirin borcu');

    await assert.rejects(checkOut(stay.id), (error) => error.code === 'BALANCE_DUE' && error.details.due === '50.00');
    await pay(guest.id, { amount: '50' });
    await checkOut(stay.id);
    const eventId = randomUUID();
    const settled = await settle(stay.id, eventId);
    assert.deepEqual(settled, { roomItems: 1, feePosted: null, closed: 2, open: 0, agencyTransfer: '2000.00' });
    const again = await settle(stay.id, eventId);
    assert.deepEqual([again.roomItems, again.closed, again.open], [0, 0, 0], 'aynı çıkış ikinci kez işlenince bir şey değişmez');

    const transfers = await db.payment.findMany({ where: { reservationId: stay.id, method: 'AGENCY' }, include: { ledgerAccount: true } });
    assert.equal(transfers.length, 1);
    assert.deepEqual([String(transfers[0].amount), transfers[0].folioId, transfers[0].ledgerAccount.agencyId, transfers[0].status], ['2000', agency.id, agencyId, 'POSTED']);
    assert.deepEqual((await windows(stay.id)).map((folio) => [folio.status, folio.balance]), [['CLOSED', '0.00'], ['CLOSED', '0.00']]);
  });

  it('geç çıkış ücreti misafirindir', async () => {
    const stay = await inHouse();
    await folios.runRoomCharges(hotelId, { night: day(-1) });
    const preview = await frontDesk.getCheckOutPreview(hotelId, stay.id, { now: at('13:00') });
    assert.deepEqual([preview.due, preview.pendingCharges.own.map((line) => line.source), preview.agencyTransfer.amount], ['400.00', ['LATE_CHECK_OUT'], '2000.00']);
    const [guest, agency] = await windows(stay.id);
    await worker(() => folios.settleStayOnCheckOut(hotelId, stay.id, { lateCheckOutFee: '400', openBalance: null, eventId: randomUUID() })); // içeride: atlanır
    await pay(guest.id, { amount: '400' });
    await desk(async () => frontDesk.checkOut(hotelId, stay.id, contracts.checkOutSchema.parse({ expectedUpdatedAt: await version(stay.id), expectedLateFee: '400' }), { now: at('13:00') }));
    await worker(() => folios.settleStayOnCheckOut(hotelId, stay.id, { lateCheckOutFee: '400', openBalance: null, eventId: randomUUID() }));
    assert.deepEqual([await sourcesOf(guest.id), await sourcesOf(agency.id)], [['LATE_CHECK_OUT'], ['ROOM_NIGHT', 'ROOM_NIGHT']]);
  });

  it('acentenin carisi kullanım dışıysa misafirin folyosu yine kapanır, acente penceresi uyarıyla açık kalır', async () => {
    const stay = await inHouse();
    await db.ledgerAccount.create({ data: { hotelId, code: '120.001', name: 'Atlas Tur', type: 'AGENCY', agencyId, isActive: false, createdBy: DESK } });
    await checkOut(stay.id);
    const settled = await settle(stay.id);
    assert.deepEqual([settled.closed, settled.open, settled.agencyTransfer], [1, 1, null]);
    assert.deepEqual((await windows(stay.id)).map((folio) => [folio.status, folio.balance]), [['CLOSED', '0.00'], ['OPEN', '2000.00']]);
    const alert = await db.staffAlert.findFirst({ where: { hotelId, kind: 'FOLIO_ATTENTION' } });
    assert.match(alert.title, /acentenin carisine geçmedi/);
    assert.match(alert.body, /Atlas Tur · bakiye 2000\.00/);
    // Açık kalan acente penceresi yüzünden çıkmış misafire yeni folyo açılmaz.
    await assert.rejects(worker(() => folios.postExternalCharge(hotelId, minibarCharge(stay.id), { source: 'MINIBAR', eventId: randomUUID() })), (error) => error.code === 'FOLIO_CLOSED');
  });

  it('misafirin folyosu kapandıktan sonraki ekstra acenteye yazılmaz, misafire yeni pencere açılır', async () => {
    const stay = await inHouse();
    await folios.runRoomCharges(hotelId, { night: day(-2) });
    const [guest] = await windows(stay.id);
    await desk(() => folios.closeFolio(hotelId, guest.id));
    await worker(() => folios.postExternalCharge(hotelId, minibarCharge(stay.id), { source: 'MINIBAR', eventId: randomUUID() }));
    const list = await windows(stay.id);
    assert.deepEqual(list.map((folio) => [folio.window, folio.agency !== null, folio.status, folio.balance]), [[1, false, 'CLOSED', '0.00'], [2, true, 'OPEN', '1000.00'], [3, false, 'OPEN', '30.00']]);
  });

  it('giriş geri alınıp ödeme misafire dönerse boş acente penceresi kapanır, oda ücreti misafire düşer', async () => {
    const reservation = await book();
    await checkIn(reservation.id);
    await opened(reservation.id);
    await desk(async () => frontDesk.revertCheckIn(hotelId, reservation.id, { expectedUpdatedAt: await version(reservation.id), reason: 'Yanlış misafir' }, { now: at('16:00') }));
    await desk(async () => reservations.updateReservation(hotelId, reservation.id, contracts.updateReservationSchema.parse({ expectedUpdatedAt: await version(reservation.id), plannedPayment: 'CASH' })));
    await checkIn(reservation.id);
    await opened(reservation.id);
    assert.deepEqual((await windows(reservation.id)).map((folio) => [folio.window, folio.agency, folio.status]), [[1, null, 'OPEN'], [2, null, 'CLOSED']]);
    assert.equal(await db.folioRoute.count({ where: { reservationId: reservation.id } }), 0);
  });

  it('çıkış geri alınıp konaklama uzarsa yeni gece misafire değil, acentenin yeni penceresine düşer', async () => {
    const stay = await inHouse();
    await checkOut(stay.id);
    await settle(stay.id);
    await desk(async () => frontDesk.revertCheckOut(hotelId, stay.id, { expectedUpdatedAt: await version(stay.id), reason: 'Bir gece daha kalıyor' }, { now: at('11:30') }));
    await db.reservation.update({ where: { id: stay.id }, data: { checkOut: new Date(day(1)), totalPrice: '3000' } });
    await db.reservationNight.create({ data: { hotelId, reservationId: stay.id, date: new Date(day(0)), amount: '1000.00' } });
    const preview = await frontDesk.getCheckOutPreview(hotelId, stay.id, { now: at('11:00', 1) });
    assert.deepEqual([preview.due, preview.agencyTransfer.amount], ['0.00', '1000.00'], 'misafirden oda ücreti istenmez');
    // İlk iki gecenin aktarımı yerinde durur; ikinci çıkışta yalnız yeni gece cariye geçer.
    await db.reservation.update({ where: { id: stay.id }, data: { status: 'CHECKED_OUT', checkedOutAt: new Date() } });
    await settle(stay.id);
    const transfers = await db.payment.findMany({ where: { reservationId: stay.id, method: 'AGENCY', status: 'POSTED' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(transfers.map((payment) => String(payment.amount)), ['2000', '1000']);
    assert.ok((await windows(stay.id)).every((folio) => folio.status === 'CLOSED' && folio.balance === '0.00'));
  });

  it('personelin oda ücretini başka yere yönlendirmesine dokunulmaz', async () => {
    const stay = await inHouse();
    const own = await db.folio.create({ data: { hotelId, reservationId: stay.id, guestId: stay.guestId, openedBy: DESK } });
    await db.folioRoute.create({ data: { hotelId, reservationId: stay.id, type: 'ROOM', folioId: own.id, createdBy: DESK } });
    await folios.runRoomCharges(hotelId, { night: day(-1) });
    assert.deepEqual((await windows(stay.id)).map((folio) => [folio.agency, folio.balance]), [[null, '2000.00']]);
  });

  it('ödeme önerisi yalnız misafirin borcudur; ödeme misafirin penceresine düşer', async () => {
    const stay = await inHouse();
    assert.equal(balances.suggestedGuestAmount(null, { totalPrice: '2000', plannedPayment: 'AGENCY' }), null, 'folyo yokken acentenin ödeyeceği tutar misafirden istenmez');
    assert.equal(balances.suggestedGuestAmount(null, { totalPrice: '2000', plannedPayment: 'CARD' }), '2000.00');
    await folios.runRoomCharges(hotelId, { night: day(-1) });
    const [guest] = await windows(stay.id);
    await minibar(guest.id);
    const balance = (await balances.stayBalances(db, hotelId, [stay.id])).get(stay.id);
    assert.deepEqual([balance.balance, balance.guestBalance, balance.agencyBalance], ['50.00', '50.00', '2000.00']);
    assert.equal(balances.suggestedGuestAmount(balance, { totalPrice: '2000', plannedPayment: 'AGENCY' }), '50.00');
    // Folyo seçmeden alınan ödeme "hangi folyo" diye sormaz: acentenin penceresi seçenek değildir.
    const paid = await desk(() => payments.receiveStayPayment(hotelId, stay.id, contracts.stayPaymentSchema.parse({ requestId: randomUUID(), method: 'CASH', amount: '50' })));
    assert.equal(paid.payment.folioId, guest.id);
  });

  it('voucher ödemesi rezervasyondaki numarayla karşılaştırılır; yazım farkı sayılmaz', async () => {
    const reservation = await book({ plannedPayment: 'VOUCHER', voucherNo: 'ATL 2026/145' });
    const voucher = (reference) =>
      desk(() => payments.receiveStayPayment(hotelId, reservation.id, contracts.stayPaymentSchema.parse({ requestId: randomUUID(), method: 'VOUCHER', amount: '1000', reference })));
    await assert.rejects(voucher('ATL-2026-154'), (error) => error.code === 'VOUCHER_MISMATCH' && /ATL 2026\/145/.test(error.message));
    assert.equal(await db.payment.count({ where: { hotelId } }), 0);
    const { payment } = await voucher('atl-2026-145');
    assert.equal(payment.reference, 'atl-2026-145');
  });
});
