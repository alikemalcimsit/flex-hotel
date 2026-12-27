import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Paylaşımlı oda (107, paket C) — gerçek PostgreSQL gerektirir.
 *
 * İkinci misafirin eklenmesi (ücret bölme, tamamı bir kişide, kendi fiyatı, tekrar istek, aynı anda iki istek), dolu otelde
 * paylaşım, iki rezervasyonu birleştirme ve ayırma, birlikte / tek başına oda değişikliği, aynı odaya iki giriş, birinin
 * çıkışı (oda dolu kalır), iptal, doluluk ve gelir sayımı, uçların yetkileri.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const DESK = 'resepsiyon@test.local';
const HOUSEKEEPER = 'kat@test.local';
const PASSWORD = 'Paylasimli-Oda-1';
const FOREIGN = { idType: 'PASSPORT', idNumber: 'C01X00T47', nationality: 'DE' };

describe('paylaşımlı oda (entegrasyon)', { skip }, () => {
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let reservations;
  /** @type {any} */ let share;
  /** @type {any} */ let rooms;
  /** @type {any} */ let plan;
  /** @type {any} */ let reports;
  /** @type {any} */ let frontDesk;
  /** @type {any} */ let cache;
  /** @type {any} */ let app;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let std;
  let suite;
  /** @type {Record<string, string>} */ let room;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    reservations = await import('./service.js');
    share = await import('./share.js');
    rooms = await import('../rooms/service.js');
    plan = await import('../plan/service.js');
    reports = await import('../reports/queries.js');
    frontDesk = await import('../front-desk/service.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await reports?.disconnectReporting();
    await app?.close();
    await db?.$disconnect();
  });

  const desk = (fn) => core.runWithContext({ correlationId: randomUUID(), actor: DESK }, fn);
  const day = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const at = (time, offset = 0) => contracts.zonedWallTimeToUtc(`${day(offset)}T${time}`, ZONE);
  const text = (value) => core.toMoneyString(String(value));
  const rejects = (promise, code) =>
    assert.rejects(promise, (error) => {
      assert.equal(error.code, code, `${error.code}: ${error.message}`);
      return true;
    });

  beforeEach(async () => {
    await resetDatabase(db);
    reservations.clearReservationCache();
    frontDesk.clearFrontDeskCache();
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelId = (await db.hotel.create({ data: { name: 'Kongre Oteli', code: `P${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, phoneCountryCode: '90', checkInTime: '14:00', checkOutTime: '12:00' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: DESK, name: 'Resepsiyon', passwordHash, role: 'FRONT_DESK' },
        { hotelId, email: HOUSEKEEPER, name: 'Kat', passwordHash, role: 'HOUSEKEEPING' },
      ],
    });
    std = (await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 2, capacityChildren: 1 } })).id;
    suite = (await db.roomType.create({ data: { hotelId, code: 'SUI', name: 'Süit', basePrice: '3000', capacityAdults: 4, capacityChildren: 2 } })).id;
    room = {};
    for (const [number, roomTypeId] of [['101', std], ['102', std], ['201', suite]]) {
      room[number] = (await db.room.create({ data: { hotelId, number, roomTypeId, housekeepingStatus: 'CLEAN' } })).id;
    }
  });

  let phone = 0;
  const person = (firstName) => ({ firstName, lastName: 'Katılımcı', phone: `+90532${String(1_000_000 + (phone += 1))}`, email: null, nationality: 'DE' });

  /** @param {{ name?: string, from?: number, to?: number, roomId?: string | null, roomTypeId?: string }} [options] */
  async function book({ name = 'Anna', from = 0, to = 2, roomId = room['101'], roomTypeId = std, ...rest } = {}) {
    const { reservation } = await desk(() =>
      reservations.createReservation(hotelId, {
        guestId: null, guest: person(name), forceNewGuest: true, roomTypeId, adults: 1, children: 0, boardType: 'BB', checkIn: new Date(day(from)), checkOut: new Date(day(to)),
        status: 'CONFIRMED', source: 'PHONE', notes: null, requestId: randomUUID(), waitlistId: null, roomId, manualTotal: null, priceNote: null, ...rest,
      }),
    );
    return reservation;
  }
  const read = (id) => db.reservation.findUnique({ where: { id }, include: { nights: { orderBy: { date: 'asc' } }, room: true } });
  const version = async (id) => (await read(id)).updatedAt;
  const add = async (hostId, { name = 'Berta', from = 0, to = 2, ...input } = {}, options) => {
    const body = contracts.createSharerSchema.parse({ guest: person(name), forceNewGuest: true, checkIn: day(from), checkOut: day(to), requestId: randomUUID(), expectedUpdatedAt: await version(hostId), ...input });
    return desk(() => share.addSharer(hotelId, hostId, body, options));
  };
  const link = async (id, otherId) => {
    const expectedUpdatedAt = await version(id);
    return desk(() => share.linkSharer(hotelId, id, { otherReservationId: otherId, expectedUpdatedAt }));
  };
  const leave = async (id) => {
    const expectedUpdatedAt = await version(id);
    return desk(() => share.leaveShare(hotelId, id, { expectedUpdatedAt }));
  };
  const checkIn = async (id, body = {}) => {
    const input = contracts.checkInSchema.parse({ expectedUpdatedAt: await version(id), guest: FOREIGN, waiveEarlyFee: true, ...body });
    return desk(() => frontDesk.checkIn(hotelId, id, input, { now: at('15:00') }));
  };
  const checkOut = async (id) => {
    const input = contracts.checkOutSchema.parse({ expectedUpdatedAt: await version(id), confirmEarlyDeparture: true, allowOpenBalance: true, openBalanceReason: 'Kongre firması ödeyecek' });
    return desk(() => frontDesk.checkOut(hotelId, id, input, { now: at('17:00'), canAllowOpenBalance: true }));
  };
  const freeRooms = (from = 0, to = 2) => rooms.checkAvailability(hotelId, { checkIn: new Date(day(from)), checkOut: new Date(day(to)), roomTypeId: std });
  /** Gecede satılan oda ve brüt gelir (gelir raporunun okuduğu sorgu). */
  const soldOn = async (offset) => {
    const rows = await reports.readOnly((tx) => reports.loadNights(tx, hotelId, day(offset), day(offset), day(0)));
    return { sold: rows.reduce((sum, row) => sum + row.sold, 0), gross: text(rows.reduce((sum, row) => sum + Number(row.gross), 0)) };
  };
  const occupiedOn = async () => (await plan.getRoomPlan(hotelId, { from: new Date(day(0)), days: 7, page: 1, pageSize: 25 })).summary;

  describe('odaya ikinci misafir', () => {
    it('ücret eşit bölünür, aynı odaya yerleşir; oda bir kez satılmış sayılır, gelir değişmez', async () => {
      const host = await book();
      assert.equal(await freeRooms(), 1);
      const { outcome, reservation: mate } = await add(host.id);
      assert.equal(outcome, 'CREATED');
      const [first, second] = [await read(host.id), await read(mate.id)];
      assert.deepEqual([text(first.totalPrice), text(second.totalPrice)], ['1000.00', '1000.00']);
      assert.equal(second.roomId, room['101']);
      assert.ok(first.shareId && first.shareId === second.shareId);
      assert.deepEqual([first.nights.map((night) => night.shared), second.nights.map((night) => night.shared)], [[false, false], [true, true]]);
      assert.equal(await freeRooms(), 1, 'ikinci oda hâlâ satılabilir');
      assert.deepEqual(await soldOn(0), { sold: 1, gross: '1000.00' });
      assert.equal((await occupiedOn())[0].occupied, 1);

      const list = await reservations.listReservations(hotelId, contracts.reservationListQuerySchema.parse({ view: 'ALL' }));
      assert.deepEqual(list.items.find((row) => row.id === host.id).sharers, ['Berta Katılımcı']);
      const arrivals = await frontDesk.listArrivals(hotelId, { view: 'EXPECTED', page: 1, pageSize: 25 });
      assert.deepEqual(arrivals.items.find((row) => row.id === mate.id).sharers, ['Anna Katılımcı']);
    });

    it('önizleme yazmaz ve kayıtla aynı tutarı verir; tekrar istek ikinci rezervasyon açmaz', async () => {
      const host = await book();
      const preview = await share.previewSharer(hotelId, host.id, contracts.sharerPreviewSchema.parse({ checkIn: day(0), checkOut: day(3) }));
      assert.equal(await db.reservation.count({ where: { hotelId } }), 1);
      // İki ortak gece bölünür (500 + 500), tek kaldığı üçüncü gece kendi fiyatı.
      assert.equal(preview.total, '2000.00');
      assert.deepEqual(preview.members.map((row) => [row.before, row.after]), [['2000.00', '1000.00']]);
      const requestId = randomUUID();
      const { reservation: mate } = await add(host.id, { to: 3, requestId });
      assert.equal(text((await read(mate.id)).totalPrice), preview.total);
      const again = await add(host.id, { to: 3, requestId });
      assert.deepEqual([again.outcome, again.reservation.id], ['EXISTING', mate.id]);
      assert.equal(await db.reservation.count({ where: { hotelId } }), 2);
      assert.deepEqual((await read(mate.id)).nights.map((night) => night.shared), [true, true, false], 'tek kaldığı gecede odayı o sayar');
    });

    it('ücretin tamamı diğer misafirde kalabilir ya da ikinci misafir kendi fiyatını öder', async () => {
      const host = await book();
      const { reservation: free } = await add(host.id, { priceMode: 'NONE' });
      assert.deepEqual([text((await read(host.id)).totalPrice), text((await read(free.id)).totalPrice)], ['2000.00', '0.00']);
      const other = await book({ name: 'Clara', roomId: room['102'] });
      const { reservation: own } = await add(other.id, { name: 'Doris', priceMode: 'OWN', manualTotal: '700', priceNote: 'Kongre anlaşması' }, { canOverridePrice: true });
      assert.deepEqual([text((await read(other.id)).totalPrice), text((await read(own.id)).totalPrice)], ['2000.00', '700.00']);
    });

    it('otel doluyken de paylaşım yapılır; odanın dışında kalan geceye yer yoksa yapılmaz', async () => {
      const host = await book();
      await book({ name: 'Clara', roomId: room['102'], to: 3 });
      await book({ name: 'Doris', roomId: room['101'], from: 2, to: 3 });
      assert.equal(await freeRooms(), 0);
      await rejects(add(host.id, { to: 3 }), 'ROOM_NOT_FREE');
      assert.equal((await read(host.id)).shareId, null, 'yarım paylaşım kalmaz');
      assert.equal((await add(host.id)).outcome, 'CREATED');
    });

    it('oda numarası verilmemiş rezervasyon da paylaşılır; oda verilince, değişince ve kaldırılınca ikisi birlikte gider', async () => {
      // Otomatik atama onaylanan rezervasyona oda verir; burada odasız hâl deneniyor.
      const host = await book({ roomId: null, from: 3, to: 5 });
      await book({ name: 'Clara', roomId: null, from: 3, to: 6 });
      await book({ name: 'Doris', roomId: null, from: 5, to: 6 });
      await db.reservation.updateMany({ where: { hotelId }, data: { roomId: null } });
      await rejects(add(host.id, { from: 3, to: 6 }), 'NO_AVAILABILITY');
      const { reservation: mate } = await add(host.id, { from: 3, to: 5 });
      assert.equal((await read(mate.id)).roomId, null);
      const placed = async () => [(await read(host.id)).room?.number ?? null, (await read(mate.id)).room?.number ?? null];
      await desk(() => rooms.changeRoom(hotelId, mate.id, room['102']));
      assert.deepEqual(await placed(), ['102', '102']);

      const grid = await plan.getRoomPlan(hotelId, { from: new Date(day(0)), days: 7, page: 1, pageSize: 25 });
      const bars = grid.items.find((row) => row.number === '102').reservations;
      assert.deepEqual(bars.map((bar) => bar.lane).sort(), [0, 1]);
      assert.equal(new Set(bars.map((bar) => bar.shareId)).size, 1);
      assert.deepEqual((await plan.getReservationDetail(hotelId, host.id)).sharers, ['Berta Katılımcı']);

      await desk(() => rooms.unassignRoom(hotelId, host.id));
      assert.deepEqual(await placed(), [null, null]);
    });

    it('biri tarihini uzatınca yalnız tek kaldığı geceyi sayar; odası da fiyatı da korunur', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      const input = contracts.updateReservationSchema.parse({ checkOut: day(3), expectedUpdatedAt: await version(mate.id) });
      await desk(() => reservations.updateReservation(hotelId, mate.id, input));
      const longer = await read(mate.id);
      assert.deepEqual(longer.nights.map((night) => night.shared), [true, true, false]);
      assert.deepEqual(longer.nights.map((night) => text(night.amount)), ['500.00', '500.00', '1000.00']);
      assert.deepEqual([longer.roomId, longer.priceMode, text(longer.totalPrice)], [room['101'], 'MANUAL', '2000.00']);
      assert.equal(await freeRooms(2, 3), 1);
      assert.equal(await freeRooms(0, 2), 1);

      // Arkadaşı da o geceye uzarsa geceyi kimin ödeyeceği belli değildir: personel karar verir.
      const stretch = async (extra = {}) => contracts.updateReservationSchema.parse({ checkOut: day(3), expectedUpdatedAt: await version(host.id), ...extra });
      await rejects(desk(async () => reservations.updateReservation(hotelId, host.id, await stretch())), 'PRICE_DECISION_REQUIRED');
      await desk(async () => reservations.updateReservation(hotelId, host.id, await stretch({ price: { mode: 'MANUAL', total: '1000', note: 'Üçüncü gece arkadaşında' } }), { canOverridePrice: true }));
      assert.equal(text((await read(host.id)).totalPrice), '1000.00');
      assert.deepEqual(await soldOn(2), { sold: 1, gross: '1333.34' });
    });

    it('aynı misafir, sığmayan kişi, çakışmayan tarih ve eski sürüm reddedilir', async () => {
      const host = await book();
      await rejects(add(host.id, { guest: null, guestId: host.guest.id }), 'SAME_GUEST');
      await rejects(add(host.id, { adults: 2 }), 'CAPACITY_EXCEEDED');
      await rejects(add(host.id, { from: 2, to: 4 }), 'VALIDATION');
      await rejects(add(host.id, { expectedUpdatedAt: new Date(0) }), 'STALE_WRITE');
      assert.equal(await db.reservation.count({ where: { hotelId } }), 1);
    });

    it('aynı anda iki kişi son yere eklenirse biri girer', async () => {
      const host = await book();
      const results = await Promise.allSettled([add(host.id, { name: 'Berta' }), add(host.id, { name: 'Clara' })]);
      assert.equal(results.filter((row) => row.status === 'fulfilled').length, 1);
      assert.equal(await db.reservation.count({ where: { hotelId } }), 2);
      assert.equal(text((await read(host.id)).totalPrice), '1000.00');
    });
  });

  describe('birleştirme ve ayırma', () => {
    it('iki rezervasyon tek odada birleşir, boşalan oda satışa döner; ayrılan misafir yeniden oda ister', async () => {
      const [anna, berta] = [await book(), await book({ name: 'Berta', roomId: room['102'], to: 3 })];
      assert.equal(await freeRooms(), 0);
      await link(anna.id, berta.id);
      const joined = await read(berta.id);
      assert.equal(joined.roomId, room['101']);
      assert.equal(text(joined.totalPrice), '3000.00', 'birleştirme fiyata dokunmaz');
      assert.equal(await freeRooms(), 1);
      assert.deepEqual((await share.getRoomShare(hotelId, anna.id)).members.map((row) => row.guestName), ['Berta Katılımcı']);

      await leave(berta.id);
      const [alone, left] = [await read(anna.id), await read(berta.id)];
      assert.deepEqual([alone.shareId, left.shareId, alone.roomId, left.roomId], [null, null, room['101'], null]);
      assert.ok(left.nights.every((night) => !night.shared));
      assert.equal(await freeRooms(), 0);
    });

    it('otelde yer yoksa ayrılamaz; farklı oda tipi birleşmez; aday listesi yalnız uygunları gösterir', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      const other = await book({ name: 'Clara', roomId: room['102'] });
      const vip = await book({ name: 'Doris', roomId: room['201'], roomTypeId: suite });
      await rejects(leave(mate.id), 'NO_AVAILABILITY');
      await rejects(link(other.id, vip.id), 'ROOM_TYPE_MISMATCH');
      await rejects(link(other.id, mate.id), 'ALREADY_SHARING');
      assert.deepEqual((await share.listShareCandidates(hotelId, other.id)).items, [], 'paylaşan ve farklı tipteki misafir listelenmez');
    });
  });

  describe('oda değişikliği', () => {
    it('karar sorulur; birlikte taşınınca ikisi de, yalnız biri taşınınca paylaşım biter', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      await rejects(desk(() => rooms.changeRoom(hotelId, host.id, room['102'])), 'SHARE_DECISION_REQUIRED');
      await desk(() => rooms.changeRoom(hotelId, host.id, room['102'], { shareMode: 'TOGETHER' }));
      assert.deepEqual([(await read(host.id)).roomId, (await read(mate.id)).roomId], [room['102'], room['102']]);
      await desk(() => rooms.changeRoom(hotelId, mate.id, room['101'], { shareMode: 'SEPARATE' }));
      const [first, second] = [await read(host.id), await read(mate.id)];
      assert.deepEqual([first.roomId, second.roomId, first.shareId, second.shareId], [room['102'], room['101'], null, null]);
      assert.equal(await freeRooms(), 0);
      assert.deepEqual(await soldOn(0), { sold: 2, gross: '1000.00' });
    });

    it('içerideki iki misafir, otelin son boş odasına birlikte taşınabilir: bıraktıkları oda sırayı bekleyene kalır', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      await checkIn(host.id);
      await checkIn(mate.id, { guest: { ...FOREIGN, idNumber: 'C02X00T48' }, acceptRoomNotReady: true });
      const waiting = await book({ name: 'Clara', roomId: null, from: 0, to: 2 });
      await db.reservation.update({ where: { id: waiting.id }, data: { roomId: null } });
      await desk(() => rooms.changeRoom(hotelId, host.id, room['102'], { shareMode: 'TOGETHER', reason: 'Klima arızası' }));
      assert.deepEqual([(await read(host.id)).roomId, (await read(mate.id)).roomId], [room['102'], room['102']]);
      const states = await db.room.findMany({ where: { hotelId, roomTypeId: std }, orderBy: { number: 'asc' }, select: { occupancy: true } });
      assert.deepEqual(states.map((row) => row.occupancy), ['VACANT', 'OCCUPIED']);
    });

    it('otelde başka oda kalmadıysa misafir tek başına taşınamaz', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      await book({ name: 'Clara', roomId: room['102'] });
      await rejects(desk(() => rooms.changeRoom(hotelId, mate.id, room['102'], { shareMode: 'SEPARATE' })), 'ROOM_NOT_FREE');
    });
  });

  describe('giriş ve çıkış', () => {
    const roomState = async () => {
      const row = await db.room.findUnique({ where: { id: room['101'] } });
      return [row.occupancy, row.housekeepingStatus];
    };
    const cleanings = () => db.housekeepingTask.count({ where: { hotelId, roomId: room['101'], type: 'CHECKOUT_CLEAN' } });

    it('iki misafir aynı odaya girer; ilk çıkanda oda dolu kalır, son çıkanda kirliye düşer ve temizlik açılır', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      await checkIn(host.id);
      await db.room.update({ where: { id: room['101'] }, data: { housekeepingStatus: 'DIRTY' } });
      const preview = await frontDesk.getCheckInPreview(hotelId, mate.id, { now: at('15:00') });
      assert.deepEqual(preview.roommates.map((row) => [row.name, row.inHouse]), [['Anna Katılımcı', true]]);
      await checkIn(mate.id, { guest: { ...FOREIGN, idNumber: 'C02X00T48' } });
      assert.equal((await roomState())[0], 'OCCUPIED');

      await checkOut(host.id);
      assert.equal((await roomState())[0], 'OCCUPIED', 'arkadaşı hâlâ içeride');
      assert.equal(await cleanings(), 0);
      assert.equal((await read(mate.id)).status, 'CHECKED_IN');
      const left = await read(mate.id);
      assert.ok(left.nights.some((night) => !night.shared), 'erken çıkan arkadaşın bıraktığı geceyi kalan sayar');

      await checkOut(mate.id);
      assert.deepEqual(await roomState(), ['VACANT', 'DIRTY']);
      assert.equal(await cleanings(), 1);
    });

    it('odada yabancı varken giriş yine olmaz', async () => {
      const stranger = await book({ from: 0, to: 1 });
      await checkIn(stranger.id);
      const next = await book({ name: 'Berta', roomId: null, from: 0, to: 1 });
      await assert.rejects(checkIn(next.id, { roomId: room['101'] }));
    });

    it('biri iptal edince geceleri kalan misafir sayar; ekrana "arkadaşı gelmedi" bilgisi düşer', async () => {
      const host = await book();
      const { reservation: mate } = await add(host.id);
      const input = contracts.cancelReservationSchema.parse({ expectedUpdatedAt: await version(host.id), reason: 'GUEST_REQUEST', note: 'Gelemiyor' });
      await desk(() => reservations.cancelReservation(hotelId, host.id, input));
      const left = await read(mate.id);
      assert.ok(left.nights.every((night) => !night.shared));
      assert.equal(left.roomId, room['101']);
      assert.equal((await share.getRoomShare(hotelId, mate.id)).lostRoommate, true);
      assert.deepEqual(await soldOn(0), { sold: 1, gross: '500.00' });
    });
  });

  describe('uçlar', () => {
    const tokenOf = async (email) => {
      if (tokens.has(email)) return tokens.get(email);
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
      tokens.set(email, response.json().data.accessToken);
      return tokens.get(email);
    };
    const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });

    it('resepsiyon ekler, taşımada soru döner; kat görevlisi ekleyemez, elle fiyat ayrı yetki ister', async () => {
      const host = await book();
      const body = async (extra = {}) => ({ guest: person('Berta'), checkIn: day(0), checkOut: day(2), requestId: randomUUID(), expectedUpdatedAt: (await version(host.id)).toISOString(), ...extra });
      assert.equal((await call('POST', `/reservations/${host.id}/share`, HOUSEKEEPER, await body())).statusCode, 403);
      assert.equal((await call('POST', `/reservations/${host.id}/share`, DESK, await body({ checkOut: day(0) }))).statusCode, 400);
      const manual = await call('POST', `/reservations/${host.id}/share`, DESK, await body({ priceMode: 'OWN', manualTotal: '1', priceNote: 'Deneme' }));
      assert.equal(manual.statusCode, 403, manual.body);

      const preview = await call('POST', `/reservations/${host.id}/share/preview`, DESK, { checkIn: day(0), checkOut: day(2) });
      assert.equal(preview.statusCode, 200, preview.body);
      const added = await call('POST', `/reservations/${host.id}/share`, DESK, await body());
      assert.equal(added.statusCode, 201, added.body);
      const shared = await call('GET', `/reservations/${host.id}/share`, DESK);
      assert.equal(shared.json().data.members.length, 1);

      const moved = await call('PUT', `/plan/reservations/${host.id}/room`, DESK, { roomId: room['102'] });
      assert.equal(moved.statusCode, 409);
      assert.deepEqual([moved.json().code, moved.json().details.sharers], ['SHARE_DECISION_REQUIRED', ['Berta Katılımcı']]);
      const together = await call('PUT', `/plan/reservations/${host.id}/room`, DESK, { roomId: room['102'], shareMode: 'TOGETHER' });
      assert.equal(together.statusCode, 200, together.body);
      const left = await call('POST', `/reservations/${host.id}/share/leave`, DESK, { expectedUpdatedAt: (await version(host.id)).toISOString() });
      assert.equal(left.statusCode, 200, left.body);
    });
  });
});
