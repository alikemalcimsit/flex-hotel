import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Gün kapanış (night audit, modül 18) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: kapanışın gelmeyenleri düşmesi, o gecenin oda ücretini basması,
 * günlük özeti (doluluk / ADR / RevPAR / tahsilat) yazması, kasa farkını
 * raporlaması, iş gününü ilerletmesi (getBusinessDate), olay yayınlaması ve
 * aynı günün iki kez kapatılamaması.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const DESK = 'resepsiyon@test.local';

describe('gün kapanış (entegrasyon)', { skip }, () => {
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let nightAudit;
  /** @type {any} */ let businessDate;
  /** @type {any} */ let reservations;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  /** @type {any} */ let std;
  /** @type {Record<string, any>} */ let room;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    nightAudit = await import('./service.js');
    businessDate = await import('../../lib/business-date.js');
    reservations = await import('../reservations/service.js');
    cache = await import('../../lib/cache.js');
  });

  after(async () => {
    await db?.$disconnect();
  });

  const as = (actor, fn) => core.runWithContext({ correlationId: randomUUID(), actor }, fn);
  const today = () => core.calendarDateInTimeZone(ZONE);
  const day = (offset) => core.toIsoDay(core.addDays(today(), offset));
  const at = (time, offset = 0) => new Date(`${day(offset)}T${time}:00.000Z`);
  const eventsNamed = (name) => db.eventLog.findMany({ where: { hotelId, name }, orderBy: { occurredAt: 'asc' }, select: { payload: true } });

  beforeEach(async () => {
    await resetDatabase(db);
    reservations.clearReservationCache();
    cache.cache.invalidatePrefix('settings:');
    cache.cache.invalidatePrefix('business-date:');
    const hotel = await db.hotel.create({
      data: { name: 'Gece Otel', code: `N${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, checkInTime: '14:00', checkOutTime: '12:00' },
    });
    hotelId = hotel.id;
    await db.user.create({ data: { hotelId, email: DESK, name: 'Resepsiyon', passwordHash: 'x', role: 'FRONT_DESK' } });
    std = await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 3, capacityChildren: 1 } });
    room = {};
    for (const number of ['101', '102', '103']) {
      room[number] = await db.room.create({ data: { hotelId, number, roomTypeId: std.id } });
    }
  });

  /** İçerideki konaklama (giriş `checkIn` gün önce, geceleri `nightly`). */
  async function seedInHouse({ checkIn = -1, checkOut = 1, roomNumber = '101', nightly = '1000.00' } = {}) {
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Mehmet', lastName: 'Kaya', idType: 'NATIONAL_ID', idNumber: '10000000146', nationality: 'TR' } });
    const stay = await db.reservation.create({
      data: {
        hotelId, guestId: guest.id, roomTypeId: std.id, roomId: room[roomNumber].id,
        checkIn: new Date(day(checkIn)), checkOut: new Date(day(checkOut)), status: 'CHECKED_IN',
        checkedInAt: at('15:00', checkIn), checkedInBy: DESK, confirmedAt: new Date(),
        totalPrice: core.toMoneyString(core.toDecimal(nightly).times(checkOut - checkIn)),
        confirmationCode: `H${randomUUID().slice(0, 7).toUpperCase()}`,
      },
    });
    await db.reservationNight.createMany({ data: core.eachNight(stay.checkIn, stay.checkOut).map((date) => ({ hotelId, reservationId: stay.id, date, amount: nightly })) });
    return stay;
  }

  /** Gelmeyen adayı: girişi bugün, onaylı, giriş yapılmamış. */
  async function seedNoShow({ roomNumber = '102', nightly = '1000.00' } = {}) {
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Ayşe', lastName: 'Demir', idType: 'NATIONAL_ID', idNumber: '10000000278', nationality: 'TR' } });
    const stay = await db.reservation.create({
      data: {
        hotelId, guestId: guest.id, roomTypeId: std.id, roomId: room[roomNumber].id,
        checkIn: new Date(day(0)), checkOut: new Date(day(2)), status: 'CONFIRMED', confirmedAt: new Date(),
        totalPrice: core.toMoneyString(core.toDecimal(nightly).times(2)),
        confirmationCode: `H${randomUUID().slice(0, 7).toUpperCase()}`,
      },
    });
    await db.reservationNight.createMany({ data: core.eachNight(stay.checkIn, stay.checkOut).map((date) => ({ hotelId, reservationId: stay.id, date, amount: nightly })) });
    return stay;
  }

  it('iş günü başta takvim günü (hiç kapanış yok)', async () => {
    assert.equal(core.toIsoDay(await businessDate.getBusinessDate(hotelId)), day(0));
  });

  it('kapanış: gelmeyeni düşer, oda ücretini basar, özeti yazar, günü ilerletir, olay yayınlar', async () => {
    const inHouse = await seedInHouse({ checkIn: -1, checkOut: 1, roomNumber: '101' });
    const noShow = await seedNoShow({ roomNumber: '102' });

    const status = await nightAudit.getAuditStatus(hotelId);
    assert.equal(status.businessDay, day(0));
    assert.equal(status.status, 'OPEN');
    assert.equal(status.noShows.length, 1);
    assert.equal(status.inHouse, 1);

    const result = await as(DESK, () => nightAudit.closeDay(hotelId, { counts: [{ method: 'CASH', counted: '0.00' }], note: 'Devir tamam' }));

    // Gelmeyen düştü.
    const nsRow = await db.reservation.findUnique({ where: { id: noShow.id } });
    assert.equal(nsRow.status, 'NO_SHOW');

    // O gecenin (day0) oda ücreti içerideki konaklamaya işlendi.
    const items = await db.folioItem.findMany({ where: { reservationId: inHouse.id, source: 'ROOM_NIGHT' } });
    assert.ok(items.some((i) => core.toIsoDay(i.serviceDate) === day(0)), 'bu gecenin oda ücreti işlenmeli');

    // Günlük özet.
    assert.equal(result.stats.roomsSellable, 3);
    assert.equal(result.stats.roomsSold, 1);
    assert.equal(result.stats.occupancyPct, '33.33');
    assert.equal(result.stats.roomRevenue, '1000.00');
    assert.equal(result.stats.adr, '1000.00');
    assert.equal(result.stats.revpar, '333.33');
    assert.equal(result.noShowCount, 1);

    // Kasa: beklenen 0, sayılan 0, fark 0.
    assert.equal(result.shift.variance, '0.00');

    // İş günü ilerledi.
    assert.equal(core.toIsoDay(await businessDate.getBusinessDate(hotelId)), day(1));

    // Olay yayınlandı.
    const closed = await eventsNamed('night.audit.closed');
    assert.equal(closed.length, 1);
    assert.equal(closed[0].payload.businessDay, day(0));
    assert.equal(closed[0].payload.noShows, 1);
  });

  it('kapandıktan sonra tekrar kapatılamaz (gün gelmeden ileriye gidilemez)', async () => {
    await seedInHouse({ roomNumber: '101' });
    await as(DESK, () => nightAudit.closeDay(hotelId, { counts: [] }));
    // İlk kapanıştan sonra iş günü = yarın; takvim bugünde olduğu için kapatılamaz.
    await assert.rejects(
      as(DESK, () => nightAudit.closeDay(hotelId, { counts: [] })),
      (error) => error.code === 'DAY_NOT_ARRIVED' || error.code === 'ALREADY_CLOSED',
    );
  });

  it('kasa farkı: sayılan beklenenden fazlaysa artı', async () => {
    await seedInHouse({ roomNumber: '101' });
    const result = await as(DESK, () => nightAudit.closeDay(hotelId, { counts: [{ method: 'CASH', counted: '250.00' }] }));
    const cash = result.shift.counts.find((row) => row.method === 'CASH');
    assert.equal(cash.variance, '250.00');
    assert.equal(result.shift.countedTotal, '250.00');
  });

  it('beklenen kasa: aynı gün iptal edilen tahsilat sıfırlanır, misafir adına ödeme düşer', async () => {
    const stay = await seedInHouse({ roomNumber: '101' });
    const folio = await db.folio.create({ data: { hotelId, reservationId: stay.id, guestId: stay.guestId, window: 1, currency: 'TRY' } });
    const payment = (data) =>
      db.payment.create({
        data: {
          hotelId, folioId: folio.id, reservationId: stay.id, method: 'CASH', status: 'POSTED', source: 'DESK', currency: 'TRY',
          businessDate: new Date(day(0)), postedAt: new Date(), receivedAt: new Date(), receivedBy: DESK, folioAmount: data.amount, ...data,
        },
        select: { id: true },
      });
    const wrong = await payment({ kind: 'PAYMENT', amount: '100.00', voidedAt: new Date(), voidedBy: DESK });
    await payment({ kind: 'REVERSAL', amount: '-100.00', reversalOfId: wrong.id });
    await payment({ kind: 'PAYMENT', amount: '700.00' });
    await payment({ kind: 'PAID_OUT', amount: '-250.00' });

    const status = await nightAudit.getAuditStatus(hotelId);
    assert.deepEqual(status.expectedCash, [{ method: 'CASH', expected: '450.00' }]);
  });

  it('çıkış günü gelmiş ama çıkışı yapılmamış konaklama varsa gün kapanmaz; durum listeler', async () => {
    const overdue = await seedInHouse({ checkIn: -2, checkOut: 0, roomNumber: '101' });
    await seedInHouse({ checkIn: -1, checkOut: 2, roomNumber: '102' });

    const status = await nightAudit.getAuditStatus(hotelId);
    assert.deepEqual(status.overdueDepartures.map((row) => [row.id, row.roomNumber, row.checkOut]), [[overdue.id, '101', day(0)]]);
    assert.equal(status.overdueDepartures[0].guestName, 'Mehmet Kaya');

    await assert.rejects(as(DESK, () => nightAudit.closeDay(hotelId, { counts: [] })), { code: 'OVERDUE_DEPARTURES' });
    assert.equal(core.toIsoDay(await businessDate.getBusinessDate(hotelId)), day(0), 'gün ilerlemedi');
    assert.equal(await db.nightAudit.count({ where: { hotelId, status: 'CLOSED' } }), 0);
  });

  it('kapanış arka plan işi: istek iş açar (IN_PROGRESS), iş partiler hâlinde gelmeyenleri düşer ve günü kapatır', async () => {
    const { registerNightAuditJobs } = await import('./jobs.js');
    const runner = await import('../jobs/runner.js');
    registerNightAuditJobs();
    await seedInHouse({ roomNumber: '101' });
    await seedNoShow({ roomNumber: '102' });

    const { jobId, day: closing } = await as(DESK, () => nightAudit.requestCloseDay(hotelId, { counts: [{ method: 'CASH', counted: '0.00' }], waiveNoShowFees: true }));
    assert.equal(closing, day(0));
    const running = await nightAudit.getAuditStatus(hotelId);
    assert.deepEqual([running.status, running.closeJobId], ['IN_PROGRESS', jobId]);
    const again = await as(DESK, () => nightAudit.requestCloseDay(hotelId, { counts: [] }));
    assert.equal(again.jobId, jobId, 'aynı gün için ikinci istek açık işi döndürür');

    await runner.drainJobs({ budgetMs: 60_000 });
    const job = await db.backgroundJob.findUnique({ where: { id: jobId } });
    assert.equal(job.status, 'SUCCEEDED', job.lastError ?? '');
    const audit = await db.nightAudit.findFirst({ where: { hotelId, status: 'CLOSED' } });
    assert.deepEqual([audit.closedBy, audit.noShowCount, audit.roomChargeStays], [DESK, 1, 1]);
    assert.equal(core.toIsoDay(await businessDate.getBusinessDate(hotelId)), day(1));
  });

  it('saatli kayıtlar (giriş 14:00, çıkış 12:00) gün bazında sayılır: bugün gelmeyen gelmedi olur, bugün giren içeride sayılır', async () => {
    const guest = await db.guest.create({ data: { hotelId, firstName: 'Saat', lastName: 'Li' } });
    const stamped = (offset, time) => new Date(`${day(offset)}T${time}:00.000Z`);
    const noShow = await db.reservation.create({
      data: { hotelId, guestId: guest.id, roomTypeId: std.id, roomId: room['102'].id, checkIn: stamped(0, '11:00'), checkOut: stamped(2, '09:00'), status: 'CONFIRMED', confirmedAt: new Date(), totalPrice: '2000', confirmationCode: `T${randomUUID().slice(0, 7)}` },
    });
    await db.reservationNight.createMany({ data: [0, 1].map((offset) => ({ hotelId, reservationId: noShow.id, date: new Date(day(offset)), amount: '1000' })) });
    await db.reservation.create({
      data: { hotelId, guestId: guest.id, roomTypeId: std.id, roomId: room['103'].id, checkIn: stamped(0, '11:00'), checkOut: stamped(2, '09:00'), status: 'CHECKED_IN', checkedInAt: new Date(), checkedInBy: DESK, confirmedAt: new Date(), totalPrice: '2000', confirmationCode: `T${randomUUID().slice(0, 7)}` },
    });

    const status = await nightAudit.getAuditStatus(hotelId);
    assert.deepEqual([status.noShows.map((row) => row.id), status.inHouse], [[noShow.id], 1]);
    await as(DESK, () => nightAudit.closeDay(hotelId, { counts: [], waiveNoShowFees: true }));
    assert.equal((await db.reservation.findUnique({ where: { id: noShow.id } })).status, 'NO_SHOW');
  });

  it('startNightAudit IN_PROGRESS işaretler ve night.audit.started yayınlar', async () => {
    await seedInHouse({ roomNumber: '101' });
    const status = await as(DESK, () => nightAudit.startNightAudit(hotelId));
    assert.equal(status.status, 'IN_PROGRESS');
    assert.equal((await eventsNamed('night.audit.started')).length, 1);
    // Başlatmak günü ilerletmez.
    assert.equal(core.toIsoDay(await businessDate.getBusinessDate(hotelId)), day(0));
  });
});
