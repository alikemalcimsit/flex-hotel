import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Öğrenci yurdu (modül 65) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: tür denetimi (yurt değilse 409) ve izinler; oda + yataklar (yatak = çekirdek oda, numara tekil, ekle /
 * kaldır, dolu yatak kaldırılmaz, cinsiyet çelişkisi); öğrenci kartı (misafir kartına cinsiyet, kart numarası tekil,
 * veli kuralları); kayıt (yatağa rezervasyon, tutar = ücret − indirim, taksit toplamı, indirim yetkisi, cinsiyet, aynı
 * dönemde ikinci kayıt, dolu yatak, tekrar gönderim, kapalı dönem); taksit durumu folyodaki ödemelerden, yeniden plan,
 * gecikme zili günde bir kez; kapı (yerleşik değilse red, giriş / çıkış, çift okutma, tanımsız kart, geç giriş, izinli
 * dönüş); yoklama ve zil; izin çakışması; yemek listesi (yaz / sil / kopyala, sürüm); açık API turnikesi; tesis türü
 * kilidi; yurtta konaklama temizliği görevi açılmaz.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const ADMIN = 'yonetici@yurt.local';
const MANAGER = 'mudur@yurt.local';
const DESK = 'onburo@yurt.local';
const COOK = 'mutfak@yurt.local';
const OTHER = 'otel@test.local';

describe('öğrenci yurdu (modül 65, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let cache;
  /** @type {any} */ let jobs;
  /** @type {any} */ let access;
  /** @type {any} */ let housekeeping;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let otherHotelId;
  let bedType;
  let suiteType;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
    jobs = await import('./jobs.js');
    access = await import('./access.js');
    housekeeping = await import('../housekeeping/service.js');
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
    hotelId = (await db.hotel.create({ data: { name: 'Flex Öğrenci Yurdu', code: `Y${suffix}`, timezone: ZONE, currency: 'TRY', vertical: 'DORMITORY' } })).id;
    otherHotelId = (await db.hotel.create({ data: { name: 'Şehir Oteli', code: `O${suffix}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: ADMIN, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: MANAGER, name: 'Yurt Müdürü', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Ön Büro', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: COOK, name: 'Aşçıbaşı', role: 'FNB', passwordHash },
        { hotelId: otherHotelId, email: OTHER, name: 'Otel Yöneticisi', role: 'ADMIN', passwordHash },
      ],
    });
    bedType = await db.roomType.create({ data: { hotelId, code: 'Y4', name: '4 kişilik oda yatağı', basePrice: '0', capacityAdults: 1, capacityChildren: 0 } });
    suiteType = await db.roomType.create({ data: { hotelId, code: 'Y1', name: 'Tek kişilik oda', basePrice: '0', capacityAdults: 1, capacityChildren: 0 } });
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

  const newRoom = (number, extra = {}) => call('POST', '/dormitory/rooms', MANAGER, { number, floor: 1, gender: 'FEMALE', roomTypeId: bedType.id, bedCount: 2, ...extra });
  const guardian = { name: 'Ayşe Demir', relation: 'MOTHER', phone: '+90 532 111 22 33' };
  const newStudent = (firstName, extra = {}) =>
    call('POST', '/dormitory/students', DESK, {
      guest: { firstName, lastName: 'Demir', phone: `+90 555 ${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}` },
      gender: 'FEMALE',
      school: 'Ankara Üniversitesi',
      guardians: [guardian],
      ...extra,
    });
  const newTerm = (extra = {}) =>
    call('POST', '/dormitory/terms', MANAGER, {
      name: '2026-2027 Güz',
      startDate: D(10),
      endDate: D(160),
      firstDueDate: D(10),
      installmentCount: 4,
      intervalMonths: 1,
      fees: [{ roomTypeId: bedType.id, amount: '40000' }],
      ...extra,
    });
  const enroll = (studentId, termId, bedId, extra = {}, email = DESK) =>
    call('POST', '/dormitory/enrollments', email, { requestId: randomUUID(), studentId, termId, bedId, ...extra });

  /** Kuruş toplamı. */
  const sum = (rows) => rows.reduce((total, row) => total + Math.round(Number(row.amount) * 100), 0);

  it('tesis yurt değilse 409; ön büro oda açamaz; mutfak yalnız yemek listesini görür', async () => {
    const notDorm = await call('GET', '/dormitory/rooms', OTHER);
    assert.equal(notDorm.statusCode, 409);
    assert.equal(notDorm.json().code, 'NOT_DORMITORY');
    assert.equal((await newRoom('101').then(() => call('POST', '/dormitory/rooms', DESK, { number: '102', gender: 'MALE', roomTypeId: bedType.id, bedCount: 2 }))).statusCode, 403);
    assert.equal((await call('GET', '/dormitory/students', COOK)).statusCode, 403);
    assert.equal((await call('GET', `/dormitory/meals?weekStart=${D(0)}`, COOK)).statusCode, 200);
  });

  it('oda ve yataklar: yatak çekirdekte oda; numara tekil; ekle / kaldır; dolu yatak kaldırılmaz; cinsiyet çelişkisi', async () => {
    const room = json(await newRoom('101', { bedCount: 3, block: 'A Blok' }), 201);
    assert.deepEqual(room.beds.map((bed) => bed.number), ['101-A', '101-B', '101-C']);
    const coreRooms = await db.room.findMany({ where: { hotelId, dormRoomId: room.id }, orderBy: { number: 'asc' } });
    assert.deepEqual(coreRooms.map((row) => [row.number, row.bedLabel, row.roomTypeId]), [['101-A', 'A', bedType.id], ['101-B', 'B', bedType.id], ['101-C', 'C', bedType.id]]);
    assert.equal((await newRoom('101')).statusCode, 409, 'aynı numara');

    const removed = json(await call('DELETE', `/dormitory/rooms/${room.id}/beds/${room.beds[1].id}`, MANAGER));
    assert.deepEqual(removed.beds.map((bed) => bed.label), ['A', 'C']);
    const added = json(await call('POST', `/dormitory/rooms/${room.id}/beds`, MANAGER, { count: 2, expectedUpdatedAt: removed.updatedAt }));
    assert.deepEqual(added.beds.map((bed) => bed.label), ['A', 'B', 'C', 'D'], 'boş harf (B) önce doldurulur');
    assert.equal((await call('POST', `/dormitory/rooms/${room.id}/beds`, MANAGER, { count: 1, expectedUpdatedAt: removed.updatedAt })).statusCode, 409, 'bayat sürüm');
    assert.equal((await call('POST', `/dormitory/rooms/${room.id}/beds`, MANAGER, { count: 9, expectedUpdatedAt: added.updatedAt })).statusCode, 422, 'en fazla 12 yatak');

    // Numara değişince yataklar da yeniden adlanır.
    const renamed = json(await call('PATCH', `/dormitory/rooms/${room.id}`, MANAGER, { number: '201', floor: 2, expectedUpdatedAt: added.updatedAt }));
    assert.deepEqual(renamed.beds.map((bed) => bed.number), ['201-A', '201-B', '201-C', '201-D']);
    assert.equal((await db.room.findFirst({ where: { id: room.beds[0].id } })).floor, 2);

    // Yatakta kayıt varken: yatak / oda silinmez, oda cinsiyeti öğrenciyle çelişemez.
    const term = json(await newTerm(), 201);
    const student = json(await newStudent('Elif'), 201);
    json(await enroll(student.id, term.id, renamed.beds[0].id), 201);
    const busyBed = await call('DELETE', `/dormitory/rooms/${room.id}/beds/${renamed.beds[0].id}`, MANAGER);
    assert.equal(busyBed.statusCode, 409);
    assert.equal(busyBed.json().code, 'IN_USE', 'çekirdeğin oda silme kuralı');
    assert.equal((await call('DELETE', `/dormitory/rooms/${room.id}`, MANAGER)).statusCode, 409);
    const current = json(await call('GET', `/dormitory/rooms/${room.id}`, DESK));
    const clash = await call('PATCH', `/dormitory/rooms/${room.id}`, MANAGER, { gender: 'MALE', expectedUpdatedAt: current.updatedAt });
    assert.equal(clash.statusCode, 409);
    assert.equal(clash.json().code, 'GENDER_CONFLICT');
    assert.equal(json(await call('PATCH', `/dormitory/rooms/${room.id}`, MANAGER, { gender: 'MIXED', expectedUpdatedAt: current.updatedAt })).gender, 'MIXED');
  });

  it('öğrenci kartı: cinsiyet misafir kartına; kart numarası tekil; veli kuralları', async () => {
    const created = json(await newStudent('Zeynep', { cardUid: '04:a2:3b:1c', studentNo: '2026001', classYear: 'Y1' }), 201);
    assert.equal(created.cardUid, '04A23B1C');
    assert.equal(created.guardians.length, 1);
    assert.equal(created.guardians[0].isPrimary, true);
    assert.equal((await db.guest.findFirst({ where: { id: created.guestId } })).gender, 'FEMALE');

    const sameCard = await newStudent('Merve', { cardUid: '04A23B1C' });
    assert.equal(sameCard.statusCode, 409, sameCard.body);
    assert.equal((await call('POST', '/dormitory/students', DESK, { guestId: created.guestId, gender: 'FEMALE', school: 'ODTÜ', guardians: [guardian] })).statusCode, 409, 'aynı misafire ikinci kart');

    const withSecond = json(await call('POST', `/dormitory/students/${created.id}/guardians`, DESK, { name: 'Ali Demir', relation: 'FATHER', phone: '+90 533 444 55 66', isPrimary: true }), 201);
    assert.deepEqual(withSecond.guardians.map((row) => [row.name, row.isPrimary]), [['Ali Demir', true], ['Ayşe Demir', false]]);
    const father = withSecond.guardians[0];
    const afterDelete = json(await call('DELETE', `/dormitory/students/${created.id}/guardians/${father.id}`, DESK));
    assert.deepEqual(afterDelete.guardians.map((row) => [row.name, row.isPrimary]), [['Ayşe Demir', true]], 'ilk aranacak silinince kalan ilk aranacak olur');
    const last = await call('DELETE', `/dormitory/students/${created.id}/guardians/${afterDelete.guardians[0].id}`, DESK);
    assert.equal(last.statusCode, 409);
    assert.equal(last.json().code, 'LAST_GUARDIAN');
  });

  it('kayıt: yatağa rezervasyon, tutar = ücret − indirim, taksit toplamı; indirim yetkisi; cinsiyet; ikinci kayıt; dolu yatak; tekrar; kapalı dönem', async () => {
    const room = json(await newRoom('101'), 201);
    const male = json(await call('POST', '/dormitory/rooms', MANAGER, { number: '301', gender: 'MALE', roomTypeId: bedType.id, bedCount: 1 }), 201);
    const term = json(await newTerm(), 201);
    const elif = json(await newStudent('Elif'), 201);
    const zeynep = json(await newStudent('Zeynep'), 201);

    // Yatak seçenekleri: kız öğrenciye erkek odası gelmez.
    const options = json(await call('GET', `/dormitory/bed-options?termId=${term.id}&studentId=${elif.id}`, DESK));
    assert.deepEqual(options.items.map((row) => row.number), ['101-A', '101-B']);
    assert.equal(options.items[0].fee, '40000.00');

    assert.equal((await enroll(elif.id, term.id, room.beds[0].id, { discountAmount: '4000', discountReason: 'Kardeş indirimi' })).statusCode, 403, 'ön büro indirim yapamaz');
    const wrongGender = await enroll(elif.id, term.id, male.beds[0].id);
    assert.equal(wrongGender.statusCode, 422);

    const requestId = randomUUID();
    const enrollment = json(await enroll(elif.id, term.id, room.beds[0].id, { requestId, discountAmount: '4000', discountReason: 'Kardeş indirimi' }, MANAGER), 201);
    assert.equal(enrollment.total, '36000.00');
    assert.equal(enrollment.fee, '40000.00');
    assert.equal(enrollment.installments.length, 4);
    assert.equal(sum(enrollment.installments), 3_600_000);
    assert.equal(enrollment.state, 'UPCOMING');
    const reservation = await db.reservation.findFirst({ where: { id: enrollment.reservationId } });
    assert.equal(reservation.roomId, room.beds[0].id);
    assert.equal(reservation.totalPrice.toFixed(2), '36000.00');
    assert.equal(reservation.priceMode, 'MANUAL');
    assert.equal(core.toIsoDay(reservation.checkIn), D(10));
    assert.equal(core.toIsoDay(reservation.checkOut), D(160));
    assert.equal(reservation.boardType, 'HB');

    const again = json(await enroll(elif.id, term.id, room.beds[0].id, { requestId, discountAmount: '4000', discountReason: 'Kardeş indirimi' }, MANAGER), 201);
    assert.equal(again.id, enrollment.id, 'aynı istek kimliği ikinci kayıt açmaz');
    assert.equal(await db.dormEnrollment.count(), 1);

    const second = await enroll(elif.id, term.id, room.beds[1].id);
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().code, 'ALREADY_ENROLLED');
    assert.equal(await db.reservation.count({ where: { hotelId } }), 1, 'reddedilen kaydın rezervasyonu da geri alınır');

    const taken = await enroll(zeynep.id, term.id, room.beds[0].id);
    assert.equal(taken.statusCode, 409, taken.body);

    const closed = json(await call('POST', `/dormitory/terms/${term.id}/status`, MANAGER, { status: 'CLOSED', expectedUpdatedAt: term.updatedAt }));
    const onClosed = await enroll(zeynep.id, term.id, room.beds[1].id);
    assert.equal(onClosed.statusCode, 409);
    assert.equal(onClosed.json().code, 'TERM_CLOSED');
    // Kaydı olan dönemin tarihi değişmez.
    const reopened = json(await call('POST', `/dormitory/terms/${term.id}/status`, MANAGER, { status: 'OPEN', expectedUpdatedAt: closed.updatedAt }));
    const moveDates = await call('PUT', `/dormitory/terms/${term.id}`, MANAGER, {
      name: 'Güz', startDate: D(11), endDate: D(160), firstDueDate: D(11), installmentCount: 4, intervalMonths: 1, fees: [{ roomTypeId: bedType.id, amount: '40000' }], expectedUpdatedAt: reopened.updatedAt,
    });
    assert.equal(moveDates.statusCode, 409);
    assert.equal(moveDates.json().code, 'TERM_IN_USE');

    const list = json(await call('GET', `/dormitory/enrollments?termId=${term.id}`, DESK));
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].bed, '101-A');
  });

  it('taksit durumu folyodaki ödemelerden; plan yeniden kurulur; gecikme zili günde bir kez', async () => {
    const room = json(await newRoom('101'), 201);
    const term = json(await newTerm({ fees: [{ roomTypeId: bedType.id, amount: '30000' }], installmentCount: 3 }), 201);
    const student = json(await newStudent('Elif'), 201);
    const enrollment = json(await enroll(student.id, term.id, room.beds[0].id), 201);
    const reservation = await db.reservation.findFirst({ where: { id: enrollment.reservationId } });

    // İlk iki vadeyi geçmişe al, 15.000 ödeme: ilk taksit kapanır, ikincinin 5.000'i ödenir.
    await db.dormInstallment.update({ where: { enrollmentId_seq: { enrollmentId: enrollment.id, seq: 1 } }, data: { dueDate: new Date(`${D(-40)}T00:00:00Z`) } });
    await db.dormInstallment.update({ where: { enrollmentId_seq: { enrollmentId: enrollment.id, seq: 2 } }, data: { dueDate: new Date(`${D(-10)}T00:00:00Z`) } });
    await db.folio.create({ data: { hotelId, reservationId: reservation.id, guestId: reservation.guestId, paymentsTotal: '15000', balance: '-15000', currency: 'TRY' } });

    const detail = json(await call('GET', `/dormitory/enrollments/${enrollment.id}`, DESK));
    assert.deepEqual(detail.installments.map((row) => [row.status, row.paid]), [['PAID', '10000.00'], ['OVERDUE', '5000.00'], ['UPCOMING', '0.00']]);
    assert.equal(detail.overdue, '5000.00');
    assert.equal(detail.headline, 'OVERDUE');

    const overdueList = json(await call('GET', `/dormitory/installments?termId=${term.id}&filter=OVERDUE`, DESK));
    assert.equal(overdueList.items.length, 1);
    assert.equal(overdueList.summary.overdue, '5000.00');
    assert.equal(overdueList.summary.paid, '15000.00');

    const hotel = { id: hotelId, timezone: ZONE };
    assert.equal(await jobs.runOverdueCheck(hotel), 1);
    assert.equal(await jobs.runOverdueCheck(hotel), 0, 'aynı gün ikinci zil yok');
    const alert = await db.staffAlert.findFirst({ where: { hotelId, kind: 'DORMITORY' } });
    assert.match(alert.title, /Gecikmiş taksit: 1 öğrenci, toplam 5000\.00/);

    // Yeniden plan: kalan tutar 2 taksit (geçmiş vade bugüne birleşir), ödeme korunur.
    const replanned = json(await call('PUT', `/dormitory/enrollments/${enrollment.id}/plan`, DESK, { installmentCount: 2, firstDueDate: D(-5), intervalMonths: 1, expectedUpdatedAt: detail.updatedAt }));
    assert.equal(replanned.installments.length, 2);
    assert.equal(replanned.installments[0].dueDate, D(0));
    assert.equal(sum(replanned.installments), 3_000_000);
    assert.equal(replanned.paid, '15000.00');
    assert.equal((await call('PUT', `/dormitory/enrollments/${enrollment.id}/plan`, DESK, { installmentCount: 2, firstDueDate: D(1), intervalMonths: 1, expectedUpdatedAt: detail.updatedAt })).statusCode, 409, 'bayat sürüm');
  });

  it('kapı: yerleşik değilse red; kartla giriş / çıkış, çift okutma; tanımsız kart; geç giriş, izinli dönüş geç değil', async () => {
    const room = json(await newRoom('101'), 201);
    const term = json(await newTerm({ startDate: D(0), firstDueDate: D(0) }), 201);
    const student = json(await newStudent('Elif', { cardUid: 'AA11BB22' }), 201);
    const enrollment = json(await enroll(student.id, term.id, room.beds[0].id), 201);

    const before = json(await call('POST', '/dormitory/access/scan', DESK, { cardUid: 'aa11bb22' }));
    assert.equal(before.result, 'DENIED');
    assert.equal(before.reason, 'NO_ACTIVE_STAY');

    await db.reservation.update({ where: { id: enrollment.reservationId }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });
    const entry = json(await call('POST', '/dormitory/access/scan', DESK, { cardUid: 'AA11BB22', gate: 'Ana kapı' }));
    assert.equal(entry.result, 'ALLOWED');
    assert.equal(entry.direction, 'IN');
    assert.equal(entry.student.bed, '101-A');
    const doubleTap = json(await call('POST', '/dormitory/access/scan', DESK, { cardUid: 'AA11BB22' }));
    assert.equal(doubleTap.duplicate, true);
    assert.equal(doubleTap.id, entry.id);

    const later = new Date(Date.now() + 60_000);
    const exit = await core.runWithContext({ actor: DESK, correlationId: randomUUID() }, () => access.scanAccess(hotelId, { cardUid: 'AA11BB22' }, { method: 'CARD', now: later }));
    assert.equal(exit.direction, 'OUT');
    assert.equal((await db.dormStudent.findFirst({ where: { id: student.id } })).presence, 'OUT');

    const unknown = json(await call('POST', '/dormitory/access/scan', DESK, { cardUid: 'FFFF0000' }));
    assert.deepEqual([unknown.result, unknown.reason, unknown.student], ['DENIED', 'UNKNOWN_CARD', null]);

    // Geç giriş: sınır 23:00, giriş 23:30 (İstanbul); izinli dönüşte geç sayılmaz.
    const night = core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), 1));
    const at2330 = new Date(`${night}T20:30:00Z`);
    const late = await core.runWithContext({ actor: DESK, correlationId: randomUUID() }, () => access.scanAccess(hotelId, { cardUid: 'AA11BB22', direction: 'IN' }, { method: 'CARD', now: at2330 }));
    assert.equal(late.late, true);
    await core.runWithContext({ actor: DESK, correlationId: randomUUID() }, () => access.scanAccess(hotelId, { cardUid: 'AA11BB22', direction: 'OUT' }, { method: 'CARD', now: new Date(at2330.getTime() + 60_000) }));
    json(await call('POST', '/dormitory/leaves', DESK, { studentId: student.id, startsAt: `${night}T22:00`, endsAt: `${night}T23:59`, reason: 'Aile yemeği' }), 201);
    const excused = await core.runWithContext({ actor: DESK, correlationId: randomUUID() }, () => access.scanAccess(hotelId, { cardUid: 'AA11BB22', direction: 'IN' }, { method: 'CARD', now: new Date(at2330.getTime() + 120_000) }));
    assert.equal(excused.late, false);

    // Yalnız testin kurduğu gece: üstteki gerçek saatli okutma 23:00–06:00 arasında koşulursa o da geç sayılır.
    const lateList = json(await call('GET', `/dormitory/access?lateOnly=true&from=${night}&to=${night}`, DESK));
    assert.equal(lateList.items.length, 1);
    assert.equal(lateList.items[0].student.name, 'Elif Demir');
  });

  it('yoklama ve zil: izinsiz dışarıdaki eksik, izinli sayılmaz; zil bir kez; izin çakışması 409', async () => {
    const room = json(await newRoom('101'), 201);
    const term = json(await newTerm({ startDate: D(0), firstDueDate: D(0) }), 201);
    const elif = json(await newStudent('Elif'), 201);
    const zeynep = json(await newStudent('Zeynep'), 201);
    for (const [student, bed] of [[elif, room.beds[0]], [zeynep, room.beds[1]]]) {
      const enrollment = json(await enroll(student.id, term.id, bed.id), 201);
      await db.reservation.update({ where: { id: enrollment.reservationId }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });
    }
    await db.dormStudent.update({ where: { id: elif.id }, data: { presence: 'OUT' } });
    await db.dormStudent.update({ where: { id: zeynep.id }, data: { presence: 'OUT' } });
    const now = new Date();
    // İstanbul'un duvar saati (UTC+3, yaz saati yok).
    const wall = (ms) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 16);
    json(await call('POST', '/dormitory/leaves', DESK, { studentId: zeynep.id, startsAt: wall(now.getTime() - 3_600_000), endsAt: wall(now.getTime() + 86_400_000), reason: 'Hafta sonu', guardianInformed: true }), 201);
    const overlap = await call('POST', '/dormitory/leaves', DESK, { studentId: zeynep.id, startsAt: wall(now.getTime()), endsAt: wall(now.getTime() + 7_200_000), reason: 'Tekrar' });
    assert.equal(overlap.statusCode, 409);

    const roll = json(await call('GET', '/dormitory/roll-call', DESK));
    assert.deepEqual(roll.summary, { total: 2, in: 0, onLeave: 1, missing: 1 });
    assert.equal(roll.items[0].name, 'Elif Demir');
    assert.equal(roll.items[0].status, 'MISSING');
    assert.equal(roll.items[0].guardian.phone, guardian.phone);

    // Sınırı şimdiden 10 dk önceye kur: zil bir kez çalar.
    const curfew = new Date(now.getTime() - 10 * 60_000 + 3 * 3_600_000).toISOString().slice(11, 16);
    json(await call('PUT', '/dormitory/settings', MANAGER, { curfewTime: curfew, lateGraceMinutes: 0, curfewAlert: true, overdueAlert: false }));
    const hotel = { id: hotelId, timezone: ZONE };
    assert.equal(await jobs.runCurfewCheck(hotel, { now }), 1);
    assert.equal(await jobs.runCurfewCheck(hotel, { now: new Date(now.getTime() + 60_000) }), 0);
    const alert = await db.staffAlert.findFirst({ where: { hotelId, kind: 'DORMITORY' } });
    assert.match(alert.title, /Yoklama: 1 öğrenci/);
    assert.match(alert.body, /Elif Demir \(101-A\)/);
  });

  it('yemek listesi: yaz, sil, kopyala (boşları doldur / üzerine yaz), sürüm çakışması', async () => {
    const monday = (await import('@hotelos/hotel-contracts')).mondayOf(D(0));
    const shift = (days) => core.toIsoDay(core.addDays(new Date(`${monday}T00:00:00Z`), days));
    let week = json(await call('PUT', '/dormitory/meals', COOK, { date: monday, meal: 'DINNER', items: ['Mercimek çorbası', 'Tavuk sote', 'Pilav'], calories: 950, expectedUpdatedAt: null }));
    const dinner = week.days[0].meals.DINNER;
    assert.deepEqual(dinner.items, ['Mercimek çorbası', 'Tavuk sote', 'Pilav']);
    assert.equal((await call('PUT', '/dormitory/meals', COOK, { date: monday, meal: 'DINNER', items: ['Kuru fasulye'], expectedUpdatedAt: null })).statusCode, 409, 'boş sanılan dolu öğün');
    json(await call('PUT', '/dormitory/meals', COOK, { date: shift(1), meal: 'BREAKFAST', items: ['Peynir', 'Zeytin'] }));
    assert.equal((await call('PUT', '/dormitory/meals', DESK, { date: monday, meal: 'LUNCH', items: ['Makarna'] })).statusCode, 403);

    // Gelecek haftaya kopya: hedefte dolu öğün korunur, sonra üzerine yazılır.
    const next = shift(7);
    json(await call('PUT', '/dormitory/meals', COOK, { date: next, meal: 'DINNER', items: ['Izgara köfte'] }));
    const copy = json(await call('POST', '/dormitory/meals/copy-week', COOK, { fromWeekStart: monday, toWeekStart: next, overwrite: false }));
    assert.deepEqual([copy.copied, copy.skipped], [1, 1]);
    assert.deepEqual(copy.week.days[0].meals.DINNER.items, ['Izgara köfte']);
    const overwrite = json(await call('POST', '/dormitory/meals/copy-week', COOK, { fromWeekStart: monday, toWeekStart: next, overwrite: true }));
    assert.deepEqual(overwrite.week.days[0].meals.DINNER.items, ['Mercimek çorbası', 'Tavuk sote', 'Pilav']);

    week = json(await call('PUT', '/dormitory/meals', COOK, { date: monday, meal: 'DINNER', items: [], expectedUpdatedAt: dinner.updatedAt }));
    assert.equal(week.days[0].meals.DINNER, null, 'boş liste öğünü siler');
  });

  it('açık API turnikesi: kapsamla geçer ve yalnız adı döner; kapsamsız 403; tesis yurt değilse 409', async () => {
    const room = json(await newRoom('101'), 201);
    const term = json(await newTerm({ startDate: D(0), firstDueDate: D(0) }), 201);
    const student = json(await newStudent('Elif', { cardUid: 'CAFE1234' }), 201);
    const enrollment = json(await enroll(student.id, term.id, room.beds[0].id), 201);
    await db.reservation.update({ where: { id: enrollment.reservationId }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });

    const client = json(await call('POST', '/integrations/clients', ADMIN, { name: 'Turnike' }), 201);
    const gateKey = json(await call('POST', `/integrations/clients/${client.id}/keys`, ADMIN, { name: 'Ana kapı', scopes: ['dorm-access:write'] }), 201);
    const readKey = json(await call('POST', `/integrations/clients/${client.id}/keys`, ADMIN, { name: 'Okuma', scopes: ['guests:read'] }), 201);
    const scan = (key, payload) => app.inject({ method: 'POST', url: '/v1/dorm/access', payload, headers: { authorization: `Bearer ${key}` } });

    const passed = await scan(gateKey.token, { cardUid: 'ca fe 12 34', gate: 'Turnike 1' });
    assert.equal(passed.statusCode, 200, passed.body);
    const body = passed.json();
    assert.deepEqual([body.result, body.direction, body.studentName], ['ALLOWED', 'IN', 'Elif Demir']);
    assert.equal(Object.keys(body).sort().join(','), 'at,direction,late,reason,result,studentName');
    const log = await db.dormAccessLog.findFirst({ where: { hotelId, result: 'ALLOWED' } });
    assert.equal(log.method, 'API');
    assert.match(log.recordedBy, /^api:Turnike/);
    assert.equal((await scan(readKey.token, { cardUid: 'CAFE1234' })).statusCode, 403);

    await db.hotel.update({ where: { id: hotelId }, data: { vertical: 'HOTEL' } });
    cache.cache.clear();
    assert.equal((await scan(gateKey.token, { cardUid: 'CAFE1234' })).statusCode, 409);
  });

  it('tesis türü: süren kayıt varken yurttan çıkılmaz; yurtta konaklama temizliği görevi açılmaz', async () => {
    const room = json(await newRoom('101'), 201);
    const term = json(await newTerm({ startDate: D(0), firstDueDate: D(0) }), 201);
    const student = json(await newStudent('Elif'), 201);
    const enrollment = json(await enroll(student.id, term.id, room.beds[0].id), 201);
    await db.reservation.update({ where: { id: enrollment.reservationId }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });

    const hotel = json(await call('GET', '/settings/hotel', ADMIN));
    const leave = await call('PUT', '/settings/hotel', ADMIN, {
      name: hotel.name, currency: hotel.currency, timezone: hotel.timezone, checkInTime: hotel.checkInTime, checkOutTime: hotel.checkOutTime, vertical: 'HOTEL', expectedUpdatedAt: hotel.updatedAt,
    });
    assert.equal(leave.statusCode, 409, leave.body);
    assert.equal(leave.json().code, 'VERTICAL_IN_USE');
    const context = json(await call('GET', '/settings/hotel/context', DESK));
    assert.equal(context.vertical, 'DORMITORY');

    await housekeeping.generateStayoverTasks();
    assert.equal(await db.housekeepingTask.count({ where: { hotelId, type: 'STAYOVER' } }), 0);
  });
});
