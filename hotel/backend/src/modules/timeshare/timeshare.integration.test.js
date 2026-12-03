import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Devremülk (modül 66) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: tür denetimi (devremülk değilse 409) ve izinler; malik + hisse kaydı, aynı daire + haftada yılları çakışan ikinci
 * hissenin reddi; yıllık dağıtım (malik adına 0 TL rezervasyon, tekrar çalışma çift açmaz, 52 haftalık yılda 53. hafta
 * SKIPPED; çekirdekten iptal / tarih değişikliği 409 TIMESHARE_MANAGED); kiralama havuzu (rezervasyon iptal, otel satar, hafta
 * bitince gelir payı malikin carisine alacak); takas (malikle: karşı malik kabulü + yönetim onayı, rezervasyonların malikleri
 * yer değiştirir; otelin boş haftasıyla: yeni rezervasyon + eskisi iptal; hissesi olan hafta otel takasına çıkmaz); puan
 * (yıllık puan, puanla konaklama, yetmeyen puan rezervasyon açmaz, iptalde gün kuralına göre iade); aidat (tahakkuk → cari
 * borç, tekrar tahakkuk etmez, vadesi geçince zil + kullanım / puan engeli, tahsilat fişiyle ödenince engel kalkar); portal
 * kartı; süren hisse varken tesis türü değişmez.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const ADMIN = 'yonetici@devre.local';
const MANAGER = 'mudur@devre.local';
const DESK = 'onburo@devre.local';
const MAID = 'kat@devre.local';
const OTHER = 'otel@test.local';

describe('devremülk (modül 66, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let cache;
  /** @type {any} */ let contracts;
  /** @type {any} */ let dues;
  /** @type {any} */ let portal;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let otherHotelId;
  let flatType;
  let rooms;
  let year;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
    contracts = await import('@hotelos/hotel-contracts');
    dues = await import('./dues.js');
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
  const week = (number, target = year) => contracts.timeshareWeekDates(target, number, 6);

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    tokens = new Map();
    year = Number(D(0).slice(0, 4)) + 1;
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    hotelId = (await db.hotel.create({ data: { name: 'Flex Devremülk', code: `T${suffix}`, timezone: ZONE, currency: 'TRY', vertical: 'TIMESHARE' } })).id;
    otherHotelId = (await db.hotel.create({ data: { name: 'Şehir Oteli', code: `O${suffix}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: ADMIN, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: MANAGER, name: 'Tesis Müdürü', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Malik ilişkileri', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: MAID, name: 'Kat', role: 'HOUSEKEEPING', passwordHash },
        { hotelId: otherHotelId, email: OTHER, name: 'Otel Yöneticisi', role: 'ADMIN', passwordHash },
      ],
    });
    flatType = await db.roomType.create({ data: { hotelId, code: '1P1', name: '1+1', basePrice: '3000', capacityAdults: 4, capacityChildren: 2 } });
    rooms = [];
    for (const number of ['A-12', 'A-14', 'B-03']) rooms.push(await db.room.create({ data: { hotelId, roomTypeId: flatType.id, number, floor: 1 } }));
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
  const code = (response, status, expected) => {
    assert.equal(response.statusCode, status, response.body);
    assert.equal(response.json().code, expected, response.body);
  };
  let phoneSeq = 1_000_000;
  const newOwner = (lastName, extra = {}) =>
    call('POST', '/timeshare/owners', DESK, { requestId: randomUUID(), guest: { firstName: 'Deniz', lastName, phone: `+90555${phoneSeq++}` }, ...extra });
  const newShare = (ownerId, roomId, weekNumber, extra = {}) =>
    call('POST', '/timeshare/shares', DESK, { requestId: randomUUID(), ownerId, roomId, weekNumber, season: 'RED', startYear: year - 1, ...extra });
  const settingsBody = async (patch) => {
    const current = json(await call('GET', '/timeshare/settings', MANAGER));
    const { isDefault, updatedAt, updatedBy, roomTypes, ...rest } = current;
    return { ...rest, expectedUpdatedAt: updatedAt, ...patch };
  };
  const saveSettings = async (patch) => json(await call('PUT', '/timeshare/settings', MANAGER, await settingsBody(patch)));
  const allocate = (target = year, email = MANAGER) => call('POST', '/timeshare/allocations', email, { year: target });
  const usageOf = (shareId, target = year) => db.timeshareUsage.findUnique({ where: { shareId_year: { shareId, year: target } } });
  /** İş gününü ileri sarar: `day`'den bir önceki gün kapanmış sayılır. */
  const fastForward = async (day) => {
    await db.nightAudit.create({ data: { hotelId, date: new Date(`${addDays(day, -1)}T00:00:00.000Z`), status: 'CLOSED', startedBy: MANAGER, closedAt: new Date(), closedBy: MANAGER } });
    cache.cache.clear();
  };

  it('tür denetimi ve izinler', async () => {
    code(await call('GET', '/timeshare/owners', OTHER), 409, 'NOT_TIMESHARE');
    assert.equal((await call('GET', '/timeshare/owners', MAID)).statusCode, 403);
    assert.equal((await allocate(year, DESK)).statusCode, 403);
    assert.equal((await call('POST', '/timeshare/dues/generate', DESK, { period: String(year), dueDate: `${year}-03-31` })).statusCode, 403);
    assert.equal((await call('PUT', '/timeshare/settings', DESK, await settingsBody({}))).statusCode, 403);
    const owner = json(await newOwner('Yılmaz'), 201);
    assert.match(owner.ownerNo, /^M-\d{4}$/);
    assert.equal(owner.ledgerAccount.balance, '0.00');
    const again = await newOwner('Yılmaz', { guestId: owner.guestId, guest: undefined });
    code(again, 409, 'OWNER_EXISTS');
  });

  it('hisse: aynı daire + haftada yılları çakışan ikinci hisse reddedilir; devir', async () => {
    const first = json(await newOwner('Aksoy'), 201);
    const second = json(await newOwner('Bulut'), 201);
    const share = json(await newShare(first.id, rooms[0].id, 27, { deedNumber: 'TAPU-27', endYear: year + 4 }), 201);
    assert.equal(share.unit, 'A-12');
    code(await newShare(second.id, rooms[0].id, 27, { startYear: year + 2 }), 409, 'WEEK_TAKEN');
    // Tapu süresi bittikten sonra aynı hafta yeni malike.
    json(await newShare(second.id, rooms[0].id, 27, { startYear: year + 5 }), 201);
    // Başka hafta / başka daire serbest.
    json(await newShare(second.id, rooms[0].id, 28), 201);
    json(await newShare(second.id, rooms[1].id, 27), 201);
    // Şema: hafta 1–53.
    assert.equal((await newShare(second.id, rooms[2].id, 54)).statusCode, 400);
    // Devir.
    const moved = json(await call('PUT', `/timeshare/shares/${share.id}`, DESK, { expectedUpdatedAt: share.updatedAt, ownerId: second.id, season: 'WHITE', deedNumber: 'TAPU-27', endYear: year + 4 }));
    assert.equal(moved.ownerId, second.id);
    assert.equal(moved.season, 'WHITE');
  });

  it('yıllık dağıtım: malik adına 0 TL rezervasyon, tekrar çalışma çift açmaz, 53. hafta, çekirdekten iptal edilmez', async () => {
    const owner = json(await newOwner('Kaya'), 201);
    const share = json(await newShare(owner.id, rooms[0].id, 27), 201);
    const extra = json(await newShare(owner.id, rooms[1].id, 53), 201);
    const summary = json(await allocate());
    const has53 = contracts.timeshareWeeksInYear(year, 6) === 53;
    assert.equal(summary.RESERVED, has53 ? 2 : 1);
    assert.equal(summary.SKIPPED, has53 ? 0 : 1);
    const usage = await usageOf(share.id);
    assert.equal(usage.status, 'RESERVED');
    const stay = await db.reservation.findUnique({ where: { id: usage.reservationId } });
    assert.equal(stay.guestId, owner.guestId);
    assert.equal(stay.roomId, rooms[0].id);
    assert.equal(Number(stay.totalPrice), 0);
    assert.equal(stay.checkIn.toISOString().slice(0, 10), week(27).checkIn);
    assert.equal(stay.checkOut.toISOString().slice(0, 10), week(27).checkOut);
    if (!has53) assert.match((await usageOf(extra.id)).message, /53/);

    // Tekrar: yeni rezervasyon yok.
    const before = await db.reservation.count({ where: { hotelId } });
    const again = json(await allocate());
    assert.equal(again.RESERVED, has53 ? 2 : 1);
    assert.equal(await db.reservation.count({ where: { hotelId } }), before);

    // Çekirdeğin iptali / tarih değişikliği: devremülk ekranından.
    code(await call('POST', `/reservations/${stay.id}/cancel`, MANAGER, { expectedUpdatedAt: stay.updatedAt.toISOString(), reason: 'Deneme', waiveFee: true }), 409, 'TIMESHARE_MANAGED');
    code(await call('PATCH', `/reservations/${stay.id}`, MANAGER, { expectedUpdatedAt: stay.updatedAt.toISOString(), checkOut: addDays(week(27).checkOut, 2) }), 409, 'TIMESHARE_MANAGED');

    // Takvim: hücre malikin.
    const calendar = json(await call('GET', `/timeshare/calendar?year=${year}`, DESK));
    assert.equal(calendar.weeks.length, contracts.timeshareWeeksInYear(year, 6));
    const cell = calendar.rows.find((row) => row.roomId === rooms[0].id).cells[26];
    assert.equal(cell.kind, 'OWNER');
    assert.equal(cell.ownerId, owner.id);
    assert.equal(calendar.rows.find((row) => row.roomId === rooms[2].id).cells[26].kind, 'FREE');
  });

  it('kiralama havuzu: rezervasyon iptal, otel satar, hafta bitince payı malikin carisine', async () => {
    const owner = json(await newOwner('Arslan'), 201);
    const share = json(await newShare(owner.id, rooms[0].id, 2), 201);
    await saveSettings({ rentalSharePercent: '40' });
    json(await allocate());
    const usage = await usageOf(share.id);
    const released = json(await call('POST', `/timeshare/usages/${usage.id}/release`, DESK));
    assert.equal(released.status, 'RENTAL');
    assert.equal((await db.reservation.findUnique({ where: { id: usage.reservationId } })).status, 'CANCELLED');
    // Otel haftayı satar (4 gece, 3.500 / gece).
    const dates = week(2);
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Ece', lastName: 'Turist', phone: '+905551230000' } });
    const requestId = randomUUID();
    const sale = await call('POST', '/reservations', MANAGER, { guestId: guest.id, roomTypeId: flatType.id, adults: 2, children: 0, boardType: 'RO', checkIn: dates.checkIn, checkOut: addDays(dates.checkIn, 4), status: 'CONFIRMED', source: 'UI', requestId, roomId: rooms[0].id, manualTotal: '14000', priceNote: 'Kiralama haftası' });
    assert.equal(sale.statusCode, 201, sale.body);
    const sold = await db.reservation.findFirst({ where: { hotelId, requestId } });
    // Hafta bitmeden hesap olmaz.
    code(await call('POST', `/timeshare/usages/${usage.id}/settle`, MANAGER), 409, 'RENTAL_NOT_DUE');
    await db.reservation.update({ where: { id: sold.id }, data: { status: 'CHECKED_OUT', checkedInAt: new Date(), checkedOutAt: new Date() } });
    await fastForward(dates.checkOut);
    const settled = json(await call('POST', `/timeshare/usages/${usage.id}/settle`, MANAGER));
    assert.equal(settled.rentalRevenue, '14000.00');
    assert.equal(settled.ownerShare, '5600.00');
    const account = await db.ledgerAccount.findUnique({ where: { id: owner.ledgerAccount.id } });
    assert.equal(Number(account.balance).toFixed(2), '-5600.00');
    const entry = await db.ledgerEntry.findFirst({ where: { hotelId, sourceKey: `TIMESHARE_RENTAL:${usage.id}` } });
    assert.equal(entry.sourceType, 'TIMESHARE');
    // İkinci hesap yok (aynı sonuç döner).
    assert.equal(json(await call('POST', `/timeshare/usages/${usage.id}/settle`, MANAGER)).ownerShare, '5600.00');
    assert.equal(await db.ledgerEntry.count({ where: { hotelId, accountId: owner.ledgerAccount.id } }), 1);
  });

  it('kiraya verilen hafta geri alınır (hâlâ boşsa)', async () => {
    const owner = json(await newOwner('Öztürk'), 201);
    const share = json(await newShare(owner.id, rooms[1].id, 20), 201);
    json(await allocate());
    const usage = await usageOf(share.id);
    json(await call('POST', `/timeshare/usages/${usage.id}/release`, DESK));
    const back = json(await call('POST', `/timeshare/usages/${usage.id}/reclaim`, DESK));
    assert.equal(back.status, 'RESERVED');
    assert.ok(back.reservation.id);
    assert.notEqual(back.reservation.id, usage.reservationId);
  });

  it('takas: malikle (karşı malik kabulü + yönetim onayı) ve otelin boş haftasıyla', async () => {
    const ali = json(await newOwner('Ali'), 201);
    const ayse = json(await newOwner('Ayşe'), 201);
    const aliShare = json(await newShare(ali.id, rooms[0].id, 27), 201);
    const ayseShare = json(await newShare(ayse.id, rooms[1].id, 31, { season: 'WHITE' }), 201);
    json(await allocate());
    const aliUsage = await usageOf(aliShare.id);
    const ayseUsage = await usageOf(ayseShare.id);

    const swap = json(await call('POST', '/timeshare/swaps', DESK, { requestId: randomUUID(), usageId: aliUsage.id, kind: 'OWNER', counterpartUsageId: ayseUsage.id, note: 'Okul tatili' }), 201);
    assert.equal(swap.status, 'PENDING_OWNER');
    code(await call('POST', `/timeshare/swaps/${swap.id}/approve`, MANAGER), 409, 'SWAP_STATE');
    // Aynı haftaya ikinci açık talep olmaz; açık takastaki hafta kiraya verilmez.
    code(await call('POST', '/timeshare/swaps', DESK, { requestId: randomUUID(), usageId: aliUsage.id, kind: 'HOTEL', targetRoomId: rooms[2].id, targetWeek: 40 }), 409, 'SWAP_PENDING');
    code(await call('POST', `/timeshare/usages/${aliUsage.id}/release`, DESK), 409, 'SWAP_PENDING');

    const accepted = json(await call('POST', `/timeshare/swaps/${swap.id}/accept`, DESK));
    assert.equal(accepted.status, 'PENDING_APPROVAL');
    assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'TIMESHARE' } }), 1);
    assert.equal((await call('POST', `/timeshare/swaps/${swap.id}/approve`, DESK)).statusCode, 403);
    const approved = json(await call('POST', `/timeshare/swaps/${swap.id}/approve`, MANAGER));
    assert.equal(approved.status, 'APPROVED');

    // Rezervasyonlar yerinde, malikleri yer değiştirdi; kullanım satırları da.
    const aliStay = await db.reservation.findUnique({ where: { id: aliUsage.reservationId } });
    const ayseStay = await db.reservation.findUnique({ where: { id: ayseUsage.reservationId } });
    assert.equal(aliStay.guestId, ayse.guestId);
    assert.equal(ayseStay.guestId, ali.guestId);
    const aliAfter = await usageOf(aliShare.id);
    assert.equal(aliAfter.reservationId, ayseUsage.reservationId);
    assert.equal(aliAfter.roomId, rooms[1].id);
    assert.equal(aliAfter.weekNumber, 31);
    assert.equal(aliAfter.swapId, swap.id);
    assert.equal((await usageOf(ayseShare.id)).weekNumber, 27);

    // Otelin boş haftası: hissesi olan hafta seçilemez; boş haftada yeni rezervasyon, eskisi iptal.
    code(await call('POST', '/timeshare/swaps', DESK, { requestId: randomUUID(), usageId: aliAfter.id, kind: 'HOTEL', targetRoomId: rooms[0].id, targetWeek: 27 }), 409, 'TARGET_NOT_FREE');
    const toHotel = json(await call('POST', '/timeshare/swaps', DESK, { requestId: randomUUID(), usageId: aliAfter.id, kind: 'HOTEL', targetRoomId: rooms[2].id, targetWeek: 40 }), 201);
    assert.equal(toHotel.status, 'PENDING_APPROVAL');
    json(await call('POST', `/timeshare/swaps/${toHotel.id}/approve`, MANAGER));
    const moved = await usageOf(aliShare.id);
    assert.equal(moved.roomId, rooms[2].id);
    assert.equal(moved.weekNumber, 40);
    const newStay = await db.reservation.findUnique({ where: { id: moved.reservationId } });
    assert.equal(newStay.guestId, ali.guestId);
    assert.equal(newStay.checkIn.toISOString().slice(0, 10), week(40).checkIn);
    assert.equal((await db.reservation.findUnique({ where: { id: ayseUsage.reservationId } })).status, 'CANCELLED');

    // Ret ve vazgeçme.
    const third = json(await call('POST', '/timeshare/swaps', DESK, { requestId: randomUUID(), usageId: (await usageOf(ayseShare.id)).id, kind: 'HOTEL', targetRoomId: rooms[2].id, targetWeek: 45 }), 201);
    const rejected = json(await call('POST', `/timeshare/swaps/${third.id}/reject`, MANAGER, { reason: 'Yüksek sezon dışı' }));
    assert.equal(rejected.status, 'REJECTED');
    const list = json(await call('GET', '/timeshare/swaps?status=ALL', DESK));
    assert.equal(list.length, 3);
  });

  it('puan: yıllık puan, puanla konaklama, yetmeyen puan, iptalde iade kuralı', async () => {
    const today = D(0);
    const thisYear = Number(today.slice(0, 4));
    await saveSettings({ mode: 'FIXED_POINTS', pointsChart: { [flatType.id]: { RED: 300, WHITE: 200, BLUE: 100 } }, pointsValidityYears: 2, pointsRefundMinDays: 14 });
    const owner = json(await newOwner('Puanlı', { annualPoints: 1000 }), 201);
    const allocated = json(await call('POST', '/timeshare/points/allocate', MANAGER, { year: thisYear }));
    assert.equal(allocated.allocated, 1);
    assert.equal(json(await call('POST', '/timeshare/points/allocate', MANAGER, { year: thisYear })).allocated, 0);

    // Uzak tarih (iade alır): 3 gece Mavi = 300 puan.
    const far = week(3).checkIn;
    const quote = json(await call('GET', `/timeshare/points/quote?roomId=${rooms[2].id}&checkIn=${far}&checkOut=${addDays(far, 3)}`, DESK));
    assert.equal(quote.total, 300);
    const booking = json(await call('POST', '/timeshare/points/bookings', DESK, { requestId: randomUUID(), ownerId: owner.id, roomId: rooms[2].id, checkIn: far, checkOut: addDays(far, 3) }), 201);
    assert.equal(booking.points, 300);
    const stay = await db.reservation.findUnique({ where: { id: booking.reservationId } });
    assert.equal(Number(stay.totalPrice), 0);
    let card = json(await call('GET', `/timeshare/owners/${owner.id}`, DESK));
    assert.equal(card.points.available, 700);

    // Yetmeyen puan: rezervasyon da açılmaz.
    const countBefore = await db.reservation.count({ where: { hotelId } });
    code(await call('POST', '/timeshare/points/bookings', DESK, { requestId: randomUUID(), ownerId: owner.id, roomId: rooms[1].id, checkIn: far, checkOut: addDays(far, 8) }), 409, 'POINTS_INSUFFICIENT');
    assert.equal(await db.reservation.count({ where: { hotelId } }), countBefore);

    // Çekirdekten iptal edilmez; devremülk iptali iade eder (girişe ≥ 14 gün).
    code(await call('POST', `/reservations/${stay.id}/cancel`, MANAGER, { expectedUpdatedAt: stay.updatedAt.toISOString(), reason: 'Deneme', waiveFee: true }), 409, 'TIMESHARE_MANAGED');
    const cancelled = json(await call('POST', `/timeshare/points/bookings/${booking.id}/cancel`, DESK, { reason: 'Malik vazgeçti' }));
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.refundedPoints, 300);
    card = json(await call('GET', `/timeshare/owners/${owner.id}`, DESK));
    assert.equal(card.points.available, 1000);

    // Yakın tarih (14 günden az): iptalde puan yanar.
    const near = json(await call('POST', '/timeshare/points/bookings', DESK, { requestId: randomUUID(), ownerId: owner.id, roomId: rooms[2].id, checkIn: D(3), checkOut: D(5) }), 201);
    const lost = json(await call('POST', `/timeshare/points/bookings/${near.id}/cancel`, DESK, { reason: 'Gelemiyor' }));
    assert.equal(lost.refundedPoints, 0);
    card = json(await call('GET', `/timeshare/owners/${owner.id}`, DESK));
    assert.equal(card.points.available, 1000 - near.points);

    // Elle düzeltme yalnız yönetim; eksiye düşürmez.
    assert.equal((await call('POST', `/timeshare/owners/${owner.id}/points/adjust`, DESK, { requestId: randomUUID(), pointYear: thisYear, points: 50, note: 'Jest' })).statusCode, 403);
    assert.equal((await call('POST', `/timeshare/owners/${owner.id}/points/adjust`, MANAGER, { requestId: randomUUID(), pointYear: thisYear, points: -5000, note: 'Hata' })).statusCode, 422);
    assert.equal(json(await call('POST', `/timeshare/owners/${owner.id}/points/adjust`, MANAGER, { requestId: randomUUID(), pointYear: thisYear, points: 50, note: 'Jest' })).available, 1050 - near.points);
  });

  it('aidat: tahakkuk → cari, vadesi geçince zil ve kullanım engeli, tahsilatla kalkar', async () => {
    const thisYear = Number(D(0).slice(0, 4));
    await saveSettings({ mode: 'FIXED_POINTS', duesRates: { RED: '18000', WHITE: '12000', BLUE: '8000' }, pointsChart: { [flatType.id]: { RED: 300, WHITE: 200, BLUE: 100 } } });
    const owner = json(await newOwner('Borçlu', { annualPoints: 1000 }), 201);
    const share = json(await newShare(owner.id, rooms[0].id, 27, { startYear: thisYear }), 201);
    json(await newShare(owner.id, rooms[1].id, 5, { startYear: thisYear, season: 'BLUE', annualDues: '6500' }), 201);
    const other = json(await newOwner('Düzenli'), 201);
    json(await newShare(other.id, rooms[2].id, 27, { startYear: thisYear, season: 'WHITE' }), 201);

    // Sıklık ayara uymalı.
    code(await call('POST', '/timeshare/dues/generate', MANAGER, { period: `${thisYear}-H1`, dueDate: D(-5) }), 409, 'DUES_FREQUENCY');
    const generated = json(await call('POST', '/timeshare/dues/generate', MANAGER, { period: String(thisYear), dueDate: D(-5) }));
    assert.equal(generated.created, 3);
    assert.equal(generated.total, (18000 + 6500 + 12000).toFixed(2));
    assert.equal(json(await call('POST', '/timeshare/dues/generate', MANAGER, { period: String(thisYear), dueDate: D(-5) })).created, 0);
    const account = await db.ledgerAccount.findUnique({ where: { id: owner.ledgerAccount.id } });
    assert.equal(Number(account.balance).toFixed(2), '24500.00');
    const entry = await db.ledgerEntry.findFirst({ where: { hotelId, accountId: owner.ledgerAccount.id } });
    assert.equal(entry.sourceType, 'TIMESHARE');
    assert.equal(entry.dueDate.toISOString().slice(0, 10), D(-5));

    // Vadesi geçti: zil (bir kez), liste, kullanım / puan / takas engeli.
    assert.equal(await dues.raiseOverdueDuesAlerts({ id: hotelId }), 3);
    assert.equal(await dues.raiseOverdueDuesAlerts({ id: hotelId }), 0);
    assert.equal(await db.staffAlert.count({ where: { hotelId, kind: 'TIMESHARE' } }), 3);
    const overdue = json(await call('GET', '/timeshare/dues?state=OVERDUE', DESK));
    assert.equal(overdue.items.length, 3);
    assert.equal(overdue.totals.overdue, '36500.00');
    json(await allocate());
    assert.equal((await usageOf(share.id)).status, 'BLOCKED');
    json(await call('POST', '/timeshare/points/allocate', MANAGER, { year: thisYear }));
    code(await call('POST', '/timeshare/points/bookings', DESK, { requestId: randomUUID(), ownerId: owner.id, roomId: rooms[2].id, checkIn: week(3).checkIn, checkOut: addDays(week(3).checkIn, 2) }), 409, 'DUES_OVERDUE');
    const blockedCard = json(await call('GET', `/timeshare/owners/${owner.id}`, DESK));
    assert.equal(blockedCard.dues.blocked, true);
    assert.equal(blockedCard.dues.overdue, '24500.00');

    // Kısmi tahsilat: en eski / ilk aidat önce kapanır; borç sürdükçe engel kalır.
    const treasury = json(await call('POST', '/accounting/treasury', ADMIN, { kind: 'CASH', name: 'Aidat kasası', currency: 'TRY' }), 201);
    const treasuryId = treasury.account?.id ?? treasury.id;
    const collect = (amount) => call('POST', '/accounting/vouchers', ADMIN, { requestId: randomUUID(), type: 'COLLECTION', date: D(0), description: 'Aidat tahsilatı', ledgerAccountId: owner.ledgerAccount.id, lines: [{ kind: 'TREASURY', amount, treasuryAccountId: treasuryId }] });
    assert.equal((await collect('10000')).statusCode, 201);
    let card = json(await call('GET', `/timeshare/owners/${owner.id}`, DESK));
    assert.equal(card.dues.overdue, '14500.00');
    assert.equal(card.dues.blocked, true);
    assert.equal((await collect('14500')).statusCode, 201);
    card = json(await call('GET', `/timeshare/owners/${owner.id}`, DESK));
    assert.equal(card.dues.overdue, '0.00');
    assert.equal(card.dues.blocked, false);
    assert.ok(card.dues.items.every((item) => item.unpaid === '0.00'));
    json(await allocate());
    assert.equal((await usageOf(share.id)).status, 'RESERVED');

    // Portal kartı.
    const section = await portal.portalTimeshare(hotelId, owner.guestId);
    assert.equal(section.ownerNo, owner.ownerNo);
    assert.equal(section.shares.length, 2);
    assert.equal(section.dues.overdue, '0.00');
    assert.equal(section.points.available, 1000);
    assert.ok(section.shares.find((row) => row.weekNumber === 27).usages.some((usage) => usage.year === year && usage.status === 'RESERVED'));
    assert.equal(await portal.portalTimeshare(hotelId, (await db.guest.create({ data: { hotelId, firstName: 'Misafir', lastName: 'Değil' } })).id), null);
  });

  it('süren hisse varken tesis türü değişmez', async () => {
    const owner = json(await newOwner('Şahin'), 201);
    json(await newShare(owner.id, rooms[0].id, 27), 201);
    const settings = json(await call('GET', '/settings/hotel', ADMIN));
    const change = await call('PUT', '/settings/hotel', ADMIN, {
      name: settings.name, currency: settings.currency, timezone: settings.timezone, checkInTime: settings.checkInTime, checkOutTime: settings.checkOutTime, vertical: 'HOTEL', expectedUpdatedAt: settings.updatedAt,
    });
    assert.equal(change.statusCode, 409, change.body);
  });
});
