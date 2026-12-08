import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Klinik (modül 68) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: tür denetimi (klinik değilse 409) ve izinler (idari / klinik ayrımı: ön büro klinik veriyi göremez; muhasebe
 * yalnız görür); KVKK onayı olmadan klinik veri yazılmaz; klinik veri ve muayene notu veritabanında düz metin değil;
 * her klinik okuma erişim izinde; randevu çakışması (hekim / oda / cihaz), çalışma saati ve izin; durum geçişleri, gelmedi
 * (kendiliğinden, bedelle); plansız randevunun bedeli hastanın genel hesabına; tedavi planı teklif → kabul → depozito
 * (çekirdeğin ödeme ucu) → seanslar → folyo kalemleri teklifle aynı → plan tamamlanır → folyo kapanır → fatura taslağı
 * (çekirdek); sağlık turizmi paketi (konaklama rezervasyonu + transfer bedeli); hesap rezervasyonu ön büroda / gün
 * kapanışında konaklama sayılmaz; portal kartında klinik bilgi yok; tesis türü kilidi.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const ADMIN = 'yonetici@klinik.local';
const MANAGER = 'mudur@klinik.local';
const DESK = 'sekreter@klinik.local';
const ACCOUNTING = 'muhasebe@klinik.local';
const MAID = 'temizlik@klinik.local';
const OTHER = 'otel@test.local';

describe('klinik (modül 68, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let cache;
  /** @type {any} */ let contracts;
  /** @type {any} */ let appointments;
  /** @type {any} */ let portal;
  /** @type {any} */ let folios;
  /** @type {any} */ let invoices;
  /** @type {any} */ let invoiceSettings;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Map<string, string>} */ let tokens;
  let hotelId;
  let otherHotelId;
  let rooms;
  let kdv;
  let setup;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY ??= Buffer.alloc(32, 7).toString('base64');
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
    contracts = await import('@hotelos/hotel-contracts');
    appointments = await import('./appointments.js');
    portal = await import('./portal.js');
    folios = await import('../folios/service.js');
    invoices = await import('../invoicing/invoices.js');
    invoiceSettings = await import('../invoicing/settings.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const D = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const asManager = (fn) => core.runWithContext({ correlationId: randomUUID(), actor: MANAGER }, fn);

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    tokens = new Map();
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    hotelId = (await db.hotel.create({ data: { name: 'Flex Diş ve Estetik', code: `K${suffix}`, timezone: ZONE, currency: 'TRY', vertical: 'CLINIC' } })).id;
    otherHotelId = (await db.hotel.create({ data: { name: 'Şehir Oteli', code: `O${suffix}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: ADMIN, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: MANAGER, name: 'Başhekim', role: 'MANAGER', passwordHash },
        { hotelId, email: DESK, name: 'Sekreter', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: ACCOUNTING, name: 'Muhasebe', role: 'ACCOUNTING', passwordHash },
        { hotelId, email: MAID, name: 'Temizlik', role: 'HOUSEKEEPING', passwordHash },
        { hotelId: otherHotelId, email: OTHER, name: 'Otel Yöneticisi', role: 'ADMIN', passwordHash },
      ],
    });
    // Sağlık hizmeti: KDV %10 hariç (vergi kategorisi "Diğer").
    kdv = await db.tax.create({ data: { hotelId, name: 'KDV %10', rate: '10', isIncluded: false, appliesTo: ['OTHER'] } });
    const examType = await db.roomType.create({ data: { hotelId, code: 'MUAYENE', name: 'Muayene odası', basePrice: '0', capacityAdults: 1, capacityChildren: 0 } });
    rooms = [];
    for (const number of ['M1', 'M2']) rooms.push(await db.room.create({ data: { hotelId, roomTypeId: examType.id, number, floor: 1 } }));
    setup = await buildSetup();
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
    if (expected) assert.equal(response.json().code, expected, response.body);
  };
  const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7].flatMap((weekday) => [
    { weekday, start: '09:00', end: '12:30' },
    { weekday, start: '13:30', end: '18:00' },
  ]);

  async function buildSetup() {
    const specialty = json(await call('POST', '/clinic/specialties', MANAGER, { name: 'Ağız ve diş sağlığı' }), 201);
    const laser = json(await call('POST', '/clinic/devices', MANAGER, { name: 'Diş lazeri' }), 201);
    const ayse = json(await call('POST', '/clinic/doctors', MANAGER, { name: 'Ayşe Demir', title: 'Dt.', specialtyId: specialty.id, defaultRoomId: rooms[0].id, hours: EVERY_DAY }), 201);
    const mert = json(await call('POST', '/clinic/doctors', MANAGER, { name: 'Mert Kaya', title: 'Uzm. Dr.', defaultRoomId: rooms[1].id, hours: EVERY_DAY }), 201);
    const exam = json(await call('POST', '/clinic/services', MANAGER, { name: 'Muayene', durationMinutes: 30, price: '1000', taxCategory: 'OTHER' }), 201);
    const implant = json(await call('POST', '/clinic/services', MANAGER, { name: 'İmplant seansı', specialtyId: specialty.id, durationMinutes: 60, price: '15000', taxCategory: 'OTHER' }), 201);
    const whitening = json(await call('POST', '/clinic/services', MANAGER, { name: 'Lazer beyazlatma', durationMinutes: 45, price: '4000', deviceId: laser.id }), 201);
    return { specialty, laser, ayse, mert, exam, implant, whitening };
  }

  const newPatient = async (lastName, extra = {}) =>
    json(await call('POST', '/clinic/patients', DESK, { guest: { firstName: 'Deniz', lastName, phone: `+90555${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`, nationality: 'TR' }, birthDate: '1985-04-12', gender: 'F', ...extra }), 201);
  const book = (patientId, doctorId, start, extra = {}, email = DESK) => call('POST', '/clinic/appointments', email, { requestId: randomUUID(), patientId, doctorId, start, ...extra });
  const setStatus = async (appointment, status, extra = {}) => {
    const current = json(await call('GET', `/clinic/appointments/${appointment.id}`, DESK));
    return call('POST', `/clinic/appointments/${appointment.id}/status`, DESK, { expectedUpdatedAt: current.updatedAt, status, ...extra });
  };
  const walk = async (appointment, statuses) => {
    let last;
    for (const status of statuses) last = json(await setStatus(appointment, status));
    return last;
  };
  const consent = (patientId, email = DESK) => call('POST', `/clinic/patients/${patientId}/consents`, email, { kinds: ['KVKK_NOTICE', 'KVKK_EXPLICIT'], method: 'WET_SIGNATURE' });
  const accountItems = (reservationId) => db.folioItem.findMany({ where: { reservationId, voidedAt: null }, orderBy: { createdAt: 'asc' } });

  it('tür denetimi ve izinler: idari / klinik ayrımı', async () => {
    code(await call('GET', '/clinic/calendar?day=' + D(1), OTHER), 409, 'NOT_CLINIC');
    code(await call('GET', '/clinic/patients', MAID), 403);
    code(await call('POST', '/clinic/services', DESK, { name: 'X', durationMinutes: 30, price: '1' }), 403);
    const patient = await newPatient('Yılmaz');
    // Ön büro idari kartı görür, klinik veriyi göremez; muhasebe randevu açamaz.
    const card = json(await call('GET', `/clinic/patients/${patient.id}`, DESK));
    assert.equal(card.fileNo.startsWith('H-'), true);
    assert.equal('allergies' in card, false);
    code(await call('GET', `/clinic/patients/${patient.id}/clinical`, DESK), 403);
    code(await call('GET', `/clinic/patients/${patient.id}/clinical`, ACCOUNTING), 403);
    json(await call('GET', `/clinic/patients/${patient.id}`, ACCOUNTING));
    code(await book(patient.id, setup.ayse.id, `${D(1)}T10:00`, { serviceId: setup.exam.id }, ACCOUNTING), 403);
    // Tedavi planını hekim (klinik yetkisi) hazırlar; sekreter hazırlayamaz.
    code(await call('POST', '/clinic/plans', DESK, { patientId: patient.id, title: 'Plan', items: [{ description: 'Dolgu', sessions: 1, unitPrice: '1000' }] }), 403);
    // Aynı misafir kartıyla ikinci hasta kartı açılmaz.
    const again = await call('POST', '/clinic/patients', DESK, { guestId: card.guestId });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().data.id, patient.id);
  });

  it('KVKK: onaysız klinik veri yazılmaz; veri şifreli; her okuma erişim izinde; geri çekilen rıza yazmayı durdurur', async () => {
    const patient = await newPatient('Kara');
    const clinical = { allergies: 'Penisilin alerjisi', medications: 'Metformin 1000 mg', chronicConditions: 'Tip 2 diyabet', bloodType: 'A+' };
    code(await call('PUT', `/clinic/patients/${patient.id}/clinical`, MANAGER, clinical), 409, 'CONSENT_REQUIRED');
    code(await call('POST', `/clinic/patients/${patient.id}/notes`, MANAGER, { complaint: 'Diş ağrısı' }), 409, 'CONSENT_REQUIRED');

    const withConsent = json(await consent(patient.id));
    assert.equal(withConsent.consent.valid, true);
    const saved = json(await call('PUT', `/clinic/patients/${patient.id}/clinical`, MANAGER, clinical));
    assert.equal(saved.allergies, 'Penisilin alerjisi');
    const noted = json(await call('POST', `/clinic/patients/${patient.id}/notes`, MANAGER, { complaint: 'Sağ alt azı ağrısı', diagnosis: 'K04.0 pulpitis', treatment: 'Kanal tedavisi planlandı', doctorId: setup.ayse.id }), 201);
    assert.equal(noted.notes[0].diagnosis, 'K04.0 pulpitis');

    // Veritabanında düz metin yok.
    const row = await db.clinicPatient.findUnique({ where: { id: patient.id } });
    assert.ok(row.clinicalSealed.startsWith('v1:'));
    assert.ok(!row.clinicalSealed.includes('Penisilin') && !row.clinicalSealed.includes('diyabet'));
    const note = await db.clinicNote.findFirst({ where: { patientId: patient.id } });
    assert.ok(!note.sealed.includes('pulpitis'));
    const audit = await db.auditLog.findMany({ where: { hotelId, entityId: patient.id } });
    assert.ok(!JSON.stringify(audit).includes('Penisilin'), 'denetim izine klinik içerik yazılmaz');

    // Her okuma erişim izine (kim, ne).
    json(await call('GET', `/clinic/patients/${patient.id}/clinical`, MANAGER));
    const log = json(await call('GET', `/clinic/patients/${patient.id}/access-log`, MANAGER));
    assert.deepEqual(log.map((entry) => entry.action).sort(), ['ADD_NOTE', 'UPDATE_CLINICAL', 'VIEW_CLINICAL', 'VIEW_CLINICAL', 'VIEW_CLINICAL'].sort());
    assert.ok(log.every((entry) => entry.actor === MANAGER));
    code(await call('GET', `/clinic/patients/${patient.id}/access-log`, DESK), 403);

    // Metin değişince sürüm artar: eski onay yetmez.
    const settings = json(await call('GET', '/clinic/settings', MANAGER));
    const body = { ...settings, expectedUpdatedAt: settings.updatedAt, consentExplicitText: `${settings.consentExplicitText} (güncellendi)` };
    const next = json(await call('PUT', '/clinic/settings', MANAGER, body));
    assert.equal(next.consentVersion, settings.consentVersion + 1);
    code(await call('PUT', `/clinic/patients/${patient.id}/clinical`, MANAGER, clinical), 409, 'CONSENT_REQUIRED');
    json(await consent(patient.id));
    json(await call('PUT', `/clinic/patients/${patient.id}/clinical`, MANAGER, { ...clinical, notes: 'Kontrol 6 ay sonra' }));

    // Rıza geri çekilince yazılamaz; var olan veri okunur (yasal saklama) ve okuma yine izde.
    json(await call('POST', `/clinic/patients/${patient.id}/consents/withdraw`, DESK, { reason: 'Hasta yazılı başvurdu' }));
    code(await call('POST', `/clinic/patients/${patient.id}/notes`, MANAGER, { complaint: 'x' }), 409, 'CONSENT_REQUIRED');
    assert.equal(json(await call('GET', `/clinic/patients/${patient.id}/clinical`, MANAGER)).notes.length, 1);
  });

  it('randevu: çakışma (hekim / oda / cihaz), çalışma saati ve izin, boş saatler, durumlar, plansız randevunun bedeli', async () => {
    const a = await newPatient('Aksoy');
    const b = await newPatient('Bulut');
    const day = D(1);
    const first = json(await book(a.id, setup.ayse.id, `${day}T10:00`, { serviceId: setup.exam.id }), 201);
    assert.equal(first.status, 'PLANNED');
    assert.equal(first.roomNumber, 'M1', 'hekimin varsayılan odası');
    assert.equal(first.price, '1000.00');
    // Tekrar gönderim ikinci randevu açmaz.
    const requestId = randomUUID();
    const once = json(await call('POST', '/clinic/appointments', DESK, { requestId, patientId: b.id, doctorId: setup.mert.id, start: `${day}T15:00`, durationMinutes: 30 }), 201);
    const twice = json(await call('POST', '/clinic/appointments', DESK, { requestId, patientId: b.id, doctorId: setup.mert.id, start: `${day}T15:00`, durationMinutes: 30 }));
    assert.equal(twice.id, once.id);

    code(await book(b.id, setup.ayse.id, `${day}T10:15`, { durationMinutes: 30 }), 409, 'CLINIC_SLOT_TAKEN');
    code(await book(b.id, setup.mert.id, `${day}T10:15`, { durationMinutes: 30, roomId: rooms[0].id }), 409, 'CLINIC_SLOT_TAKEN');
    json(await book(b.id, setup.ayse.id, `${day}T10:30`, { serviceId: setup.exam.id }), 201);
    const lasered = json(await book(b.id, setup.ayse.id, `${day}T14:00`, { serviceId: setup.whitening.id }), 201);
    assert.equal(lasered.deviceName, 'Diş lazeri');
    code(await book(a.id, setup.mert.id, `${day}T14:30`, { serviceId: setup.whitening.id }), 409, 'CLINIC_SLOT_TAKEN');

    // Öğle arası ve mesai dışı: yalnız onayla.
    code(await book(a.id, setup.mert.id, `${day}T12:30`, { durationMinutes: 30 }), 409, 'OUTSIDE_HOURS');
    json(await book(a.id, setup.mert.id, `${day}T18:30`, { durationMinutes: 30, allowOutsideHours: true }), 201);
    // Hekim izni: o saatte açık randevu varken verilemez; boş güne verilir ve randevu almaz.
    code(await call('POST', `/clinic/doctors/${setup.ayse.id}/exceptions`, DESK, { day, kind: 'OFF', start: '09:00', end: '12:00' }), 409, 'DOCTOR_HAS_APPOINTMENTS');
    json(await call('POST', `/clinic/doctors/${setup.ayse.id}/exceptions`, DESK, { day: D(2), kind: 'OFF', allDay: true }), 201);
    code(await book(a.id, setup.ayse.id, `${D(2)}T10:00`, { durationMinutes: 30 }), 409, 'OUTSIDE_HOURS');

    const free = json(await call('GET', `/clinic/availability?doctorId=${setup.ayse.id}&day=${day}&durationMinutes=30`, DESK));
    assert.ok(!free.slots.includes('10:00') && !free.slots.includes('10:30') && !free.slots.includes('14:00'));
    assert.ok(free.slots.includes('11:00') && !free.slots.includes('12:15'));
    const calendar = json(await call('GET', `/clinic/calendar?day=${day}`, ACCOUNTING));
    assert.equal(calendar.doctors.length, 2);
    assert.deepEqual(calendar.doctors[0].windows, [{ start: '09:00', end: '12:30' }, { start: '13:30', end: '18:00' }]);

    // Taşıma: çakışmasız saate; durumlar: planlandı → tamamlandı doğrudan olmaz.
    const moved = json(await call('PUT', `/clinic/appointments/${first.id}`, DESK, { expectedUpdatedAt: first.updatedAt, doctorId: setup.ayse.id, roomId: rooms[0].id, start: `${day}T11:00`, durationMinutes: 30 }));
    assert.equal(moved.start, '11:00');
    code(await setStatus(first, 'DONE'), 409, 'INVALID_TRANSITION');
    code(await setStatus(first, 'CANCELLED'), 400);
    const done = await walk(first, ['CONFIRMED', 'ARRIVED', 'IN_PROGRESS', 'DONE']);
    assert.equal(done.status, 'DONE');
    assert.equal(done.charged, true);
    // Bedel hastanın genel hesabına (odasız, opsiyonlu rezervasyon; konaklama değil).
    const account = await db.clinicAccount.findFirst({ where: { hotelId, patientId: a.id, planId: null }, include: { reservation: true } });
    assert.equal(account.reservation.status, 'PENDING');
    assert.equal(account.reservation.roomId, null);
    const items = await accountItems(account.reservationId);
    assert.equal(items.length, 1);
    assert.equal(items[0].source, 'CLINIC');
    assert.equal(Number(items[0].total).toFixed(2), '1100.00', 'KDV %10 hariç fiyata eklenir');
    code(await setStatus(first, 'CANCELLED', { reason: 'x' }), 409, 'INVALID_TRANSITION');

    // Hesap rezervasyonu ön büronun gelecekler listesinde yok.
    const arrivals = json(await call('GET', '/front-desk/arrivals?view=EXPECTED', MANAGER));
    assert.ok(!arrivals.items.some((row) => row.id === account.reservationId));
  });

  it('geçmiş güne randevu açılmaz ve taşınmaz (gelmedi işi hemen bedel yazardı); bugünün geçmiş saatine açılır (gelen hasta sonradan)', async () => {
    const patient = await newPatient('Dünkü');
    const past = await book(patient.id, setup.mert.id, `${D(-1)}T15:00`, { durationMinutes: 30, allowOutsideHours: true });
    assert.equal(past.statusCode, 422, past.body);
    assert.match(past.json().error, /Geçmiş güne randevu açılmaz/);
    const walkIn = json(await book(patient.id, setup.mert.id, `${D(0)}T00:05`, { durationMinutes: 30, allowOutsideHours: true }), 201);
    const moved = await call('PUT', `/clinic/appointments/${walkIn.id}`, DESK, { expectedUpdatedAt: walkIn.updatedAt, doctorId: setup.mert.id, start: `${D(-1)}T15:00`, durationMinutes: 30, allowOutsideHours: true });
    assert.equal(moved.statusCode, 422, moved.body);
  });

  it('gelmedi: bekleme süresi dolunca kendiliğinden, ayardaki bedelle; zil düşer', async () => {
    const settings = json(await call('GET', '/clinic/settings', MANAGER));
    json(await call('PUT', '/clinic/settings', MANAGER, { ...settings, expectedUpdatedAt: settings.updatedAt, noShowFee: '500', noShowGraceMinutes: 30 }));
    const patient = await newPatient('Gelmez');
    const appointment = json(await book(patient.id, setup.mert.id, `${D(1)}T09:00`, { durationMinutes: 30 }), 201);
    const endsAt = new Date(appointment.endsAt);
    assert.deepEqual(await asManager(() => appointments.markNoShows({ id: hotelId }, { now: new Date(endsAt.getTime() + 29 * 60_000) })), { marked: 0, failed: 0 });
    assert.deepEqual(await asManager(() => appointments.markNoShows({ id: hotelId }, { now: new Date(endsAt.getTime() + 31 * 60_000) })), { marked: 1, failed: 0 });
    const after = json(await call('GET', `/clinic/appointments/${appointment.id}`, DESK));
    assert.equal(after.status, 'NO_SHOW');
    assert.equal(after.charged, true);
    const account = await db.clinicAccount.findFirst({ where: { hotelId, patientId: patient.id } });
    const [fee] = await accountItems(account.reservationId);
    assert.ok(fee.description.startsWith('Gelmedi bedeli'));
    // Gelmedi yer tutmaz: aynı saate yeni randevu verilir; elle gelmedide bedel silinebilir.
    const again = json(await book(patient.id, setup.mert.id, `${D(1)}T09:00`, { durationMinutes: 30 }), 201);
    const waived = json(await setStatus(again, 'NO_SHOW', { waiveFee: true }));
    assert.equal(waived.charged, false);
  });

  it('tedavi planı: teklif → kabul → depozito → seanslar → folyo = teklif → tamamlanır → fatura taslağı', async () => {
    const patient = await newPatient('İmplant');
    const plan = json(
      await call('POST', '/clinic/plans', MANAGER, {
        patientId: patient.id,
        doctorId: setup.ayse.id,
        title: 'Alt çene implant',
        items: [
          { serviceId: setup.implant.id, description: 'İmplant seansı', sessions: 3, unitPrice: '15000', taxCategory: 'OTHER' },
          { serviceId: setup.exam.id, description: 'Kontrol muayenesi', sessions: 1, unitPrice: '1000', taxCategory: 'OTHER' },
        ],
        discountPct: '10',
        depositPct: '30',
      }),
      201,
    );
    assert.equal(plan.status, 'DRAFT');
    assert.equal(plan.subtotal, '41400.00');
    assert.equal(plan.total, '45540.00');
    assert.equal(plan.depositAmount, '13662.00');
    code(await call('POST', `/clinic/plans/${plan.id}/accept`, DESK, { expectedUpdatedAt: plan.updatedAt }), 409, 'PLAN_NOT_QUOTED');
    const quoted = json(await call('POST', `/clinic/plans/${plan.id}/quote`, MANAGER, { expectedUpdatedAt: plan.updatedAt }));
    assert.equal(quoted.status, 'QUOTED');
    assert.equal(quoted.validUntil, contracts.addClinicDays(D(0), 30));
    const accepted = json(await call('POST', `/clinic/plans/${plan.id}/accept`, DESK, { expectedUpdatedAt: quoted.updatedAt }));
    assert.equal(accepted.status, 'ACCEPTED');
    assert.equal(accepted.sessions.length, 4);
    assert.deepEqual(accepted.sessions.map((session) => session.amount), ['13500.00', '13500.00', '13500.00', '900.00']);
    assert.ok(accepted.accountReservationId, 'planın hesabı açıldı');
    assert.equal(accepted.deposit.satisfied, false);
    // Kabul edilmiş plan değişmez.
    code(await call('PUT', `/clinic/plans/${plan.id}`, MANAGER, { patientId: patient.id, title: 'x', items: [{ description: 'x', sessions: 1, unitPrice: '1' }], expectedUpdatedAt: accepted.updatedAt }), 409, 'PLAN_LOCKED');

    // Seans randevusu depozitodan önce açılır ama depozitosuz "tamamlandı" olmaz.
    const firstSession = accepted.sessions[0];
    const sessionVisit = json(await book(patient.id, setup.ayse.id, `${D(1)}T09:00`, { sessionId: firstSession.id }), 201);
    assert.equal(sessionVisit.durationMinutes, 60);
    assert.equal(sessionVisit.price, null, 'seansın fiyatı planda');
    code(await book(patient.id, setup.ayse.id, `${D(1)}T15:00`, { sessionId: firstSession.id }), 409, 'SESSION_BOOKED');
    await walk(sessionVisit, ['ARRIVED', 'IN_PROGRESS']);
    code(await setStatus(sessionVisit, 'DONE'), 409, 'DEPOSIT_REQUIRED');

    // Depozito çekirdeğin ödeme ucuyla (modül 17, değişmeden).
    json(await call('POST', `/payments/stays/${accepted.accountReservationId}`, DESK, { requestId: randomUUID(), method: 'CARD', amount: '13662.00', reference: 'POS-778812' }), 201);
    assert.equal(json(await call('GET', `/clinic/plans/${plan.id}`, DESK)).deposit.satisfied, true);
    json(await setStatus(sessionVisit, 'DONE'));
    for (const session of accepted.sessions.slice(1)) json(await call('POST', `/clinic/sessions/${session.id}/done`, DESK));
    const finished = json(await call('GET', `/clinic/plans/${plan.id}`, ACCOUNTING));
    assert.equal(finished.status, 'COMPLETED');
    assert.deepEqual(finished.progress, { done: 4, total: 4 });
    // Folyo kalemleri teklifle kuruşu kuruşuna aynı; tekrar "yapıldı" çift yazmaz.
    code(await call('POST', `/clinic/sessions/${accepted.sessions[1].id}/done`, DESK), 409);
    const items = await accountItems(accepted.accountReservationId);
    assert.equal(items.length, 4);
    assert.equal(items.reduce((sum, item) => sum + Math.round(Number(item.total) * 100), 0) / 100, 45540);
    assert.equal(finished.account.balance, '31878.00');

    // Kalan ödenir, folyo kapanır (çekirdek), fatura taslağı çekirdekten (16).
    json(await call('POST', `/payments/stays/${accepted.accountReservationId}`, DESK, { requestId: randomUUID(), method: 'CASH', amount: '31878.00' }), 201);
    const [folio] = await db.folio.findMany({ where: { reservationId: accepted.accountReservationId } });
    const closed = await asManager(() => folios.closeFolio(hotelId, folio.id));
    assert.equal(closed.folio.status, 'CLOSED');
    const current = await invoiceSettings.getInvoiceSettings(hotelId);
    await asManager(() =>
      invoiceSettings.saveInvoiceSettings(
        hotelId,
        contracts.invoiceSettingsSchema.parse({
          expectedUpdatedAt: current.settings?.updatedAt ?? null,
          legalName: 'Flex Diş Sağlığı Hizmetleri A.Ş.',
          taxNumber: '9876543217',
          taxOffice: 'Kadıköy',
          street: 'Bağdat Cd. 1',
          district: 'Kadıköy',
          city: 'İstanbul',
          eFaturaPrefix: 'FTR',
          eArsivPrefix: 'EAR',
          provider: 'TEST',
          environment: 'TEST',
          startDate: D(-30),
          taxCodes: [{ taxId: kdv.id, code: '0015' }],
        }),
      ),
    );
    const draft = await asManager(() => invoices.createDraft(hotelId, { source: 'FOLIO', folioId: folio.id }));
    const invoice = await db.invoice.findUnique({ where: { id: draft.invoiceId } });
    assert.equal(invoice.status, 'DRAFT');
    assert.equal(Number(invoice.total).toFixed(2), '45540.00');
  });

  it('sağlık turizmi: plana konaklama rezervasyonu, transfer bedeli; portalda klinik bilgi yok; plan iptali', async () => {
    const hotelType = await db.roomType.create({ data: { hotelId, code: 'OTEL', name: 'Anlaşmalı otel — standart', basePrice: '3000', capacityAdults: 2, capacityChildren: 0 } });
    await db.room.create({ data: { hotelId, roomTypeId: hotelType.id, number: 'H-201', floor: 2 } });
    const patient = await newPatient('Müller', { isTourist: false });
    json(await consent(patient.id));
    json(await call('PUT', `/clinic/patients/${patient.id}/clinical`, MANAGER, { allergies: 'Lateks' }));
    const plan = json(await call('POST', '/clinic/plans', MANAGER, { patientId: patient.id, title: 'Rinoplasti paketi', items: [{ description: 'Operasyon', sessions: 1, unitPrice: '100000' }], depositPct: '0' }), 201);
    const quoted = json(await call('POST', `/clinic/plans/${plan.id}/quote`, MANAGER, { expectedUpdatedAt: plan.updatedAt }));
    const accepted = json(await call('POST', `/clinic/plans/${plan.id}/accept`, DESK, { expectedUpdatedAt: quoted.updatedAt }));

    const bundle = json(
      await call('POST', `/clinic/plans/${plan.id}/tourism`, DESK, {
        requestId: randomUUID(),
        stay: { roomTypeId: hotelType.id, checkIn: D(2), checkOut: D(6), adults: 1, manualTotal: '12000', priceNote: 'Anlaşmalı otel paketi' },
        transfers: [{ direction: 'ARRIVAL', at: `${D(2)}T14:30`, fromPlace: 'İstanbul Havalimanı', toPlace: 'Otel', flightNo: 'LH1300', price: '1500' }],
        interpreterLanguage: 'Almanca',
      }),
    );
    assert.ok(bundle.stay, 'konaklama bağlandı');
    const stay = await db.reservation.findUnique({ where: { id: bundle.stay.id } });
    assert.equal(stay.guestId, patient.guestId);
    assert.equal(stay.status, 'CONFIRMED');
    assert.equal(Number(stay.totalPrice).toFixed(2), '12000.00');
    assert.equal(bundle.interpreterLanguage, 'Almanca');
    assert.equal((await db.clinicPatient.findUnique({ where: { id: patient.id } })).isTourist, true);
    code(await call('POST', `/clinic/plans/${plan.id}/tourism`, DESK, { requestId: randomUUID(), stay: { roomTypeId: hotelType.id, checkIn: D(10), checkOut: D(12) } }), 409, 'STAY_EXISTS');

    const transfer = bundle.transfers[0];
    const done = json(await call('POST', `/clinic/transfers/${transfer.id}/status`, DESK, { status: 'DONE' }));
    assert.equal(done.transfers[0].charged, true);
    const items = await accountItems(accepted.accountReservationId);
    assert.ok(items.some((item) => item.description.startsWith('Transfer') && Number(item.total) === 1650));

    // Portal: randevu ve plan var, klinik bilgi yok.
    json(await book(patient.id, setup.mert.id, `${D(3)}T10:00`, { sessionId: accepted.sessions[0].id, durationMinutes: 60 }), 201);
    const section = await portal.portalClinic(hotelId, patient.guestId);
    assert.equal(section.appointments.length, 1);
    assert.equal(section.plans[0].code, plan.code);
    assert.ok(!JSON.stringify(section).includes('Lateks'));

    // Tesis türü kilidi: açık randevu / plan varken tür değişmez.
    const hotel = json(await call('GET', '/settings/hotel', ADMIN));
    const change = await call('PUT', '/settings/hotel', ADMIN, {
      name: hotel.name, currency: hotel.currency, timezone: hotel.timezone, checkInTime: hotel.checkInTime, checkOutTime: hotel.checkOutTime, vertical: 'HOTEL', expectedUpdatedAt: hotel.updatedAt,
    });
    assert.equal(change.statusCode, 409, change.body);

    // İptal: gelmemiş seans randevusu da iptal olur.
    const latest = json(await call('GET', `/clinic/plans/${plan.id}`, DESK));
    const cancelled = json(await call('POST', `/clinic/plans/${plan.id}/cancel`, DESK, { expectedUpdatedAt: latest.updatedAt, reason: 'Hasta vazgeçti' }));
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(await db.clinicAppointment.count({ where: { hotelId, patientId: patient.id, status: 'CANCELLED' } }), 1);
  });
});
