import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';

/**
 * Kişisel veriler uçtan uca (KVKK, modül 71) — gerçek PostgreSQL gerektirir.
 *
 * En önemli iddia bütün şemaya bakar: tam silmeden sonra kişinin adı, telefonu, e-postası ve belge numarası hiçbir tablonun
 * hiçbir sütununda bulunmaz. Yeni bir tablo ad kopyalarsa bu test kırılır.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Liman-Feneri-42';
const ZONE = 'Europe/Istanbul';
const DAY_MS = 86_400_000;
const PERSON = Object.freeze({ firstName: 'Zübeyde', lastName: 'Karagözlü', phone: '+90 532 987 65 43', email: 'zubeyde.karagozlu@example.com', idNumber: '10000000146' });
/** Karttaki ikinci numara ve e-posta (modül 107). */
const EXTRA = Object.freeze({ phone: '+90 544 111 22 33', email: 'z.kara@is.example' });
const EXTRA_TRACES = Object.freeze(['544 111 22 33', '5441112233', EXTRA.email, 'Papatya', 'TK-778899', 'Minibar tart', 'Kartı reddedildi', 'Eşi aramasın', 'Salı geliyor']);

describe('kişisel veriler (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  let resetDatabase;
  let core;
  let erase;
  let retention;
  let requests;
  let links;
  let guests;
  let cache;
  let hotelId;
  let roomTypeId;
  let tokens;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY = randomBytes(32).toString('base64');
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    cache = await import('../../lib/cache.js');
    erase = await import('./erase-guest.js');
    retention = await import('./retention.js');
    requests = await import('./requests.js');
    links = await import('../guest-portal/links.js');
    guests = await import('../guests/service.js');
    const { buildApp } = await import('../../app.js');
    app = await buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.invalidatePrefix('settings:');
    const hotel = await db.hotel.create({ data: { name: 'Gizlilik Otel', code: `K-${randomUUID().slice(0, 6)}`, timezone: ZONE, phoneCountryCode: '90', email: 'bilgi@otel.example' } });
    hotelId = hotel.id;
    roomTypeId = (await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 2 } })).id;
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    tokens = {};
    for (const [key, role] of [['admin', 'ADMIN'], ['manager', 'MANAGER'], ['desk', 'FRONT_DESK']]) {
      await db.user.create({ data: { hotelId, email: `${key}@kvkk.local`, name: key, role, passwordHash } });
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: `${key}@kvkk.local`, password: PASSWORD } });
      tokens[key] = response.json().data.accessToken;
    }
  });

  const as = (fn) => core.runWithContext({ correlationId: randomUUID(), actor: 'mudur@kvkk.local' }, fn);
  const today = () => core.toIsoDay(core.calendarDateInTimeZone(ZONE));
  const at = (offset, hour = 9) => new Date(Date.parse(`${today()}T00:00:00.000Z`) + offset * DAY_MS + hour * 3_600_000);
  const context = () => ({ today: today(), timezone: ZONE });
  const call = async (method, url, who, body) => {
    const response = await app.inject({ method, url, payload: body, headers: who ? { authorization: `Bearer ${tokens[who]}` } : {} });
    return { status: response.statusCode, body: response.headers['content-type']?.includes('json') ? response.json() : response.rawPayload, headers: response.headers };
  };
  const good = async (method, url, who, body) => {
    const result = await call(method, url, who, body);
    assert.ok(result.status < 300, `${method} ${url} → ${result.status} ${JSON.stringify(result.body)}`);
    return result.body.data;
  };
  const eraseNow = (guestId, options = {}) => db.$transaction((tx) => erase.eraseGuest(tx, hotelId, guestId, { ...context(), deep: true, ...options }), { timeout: 60_000 });

  const seedGuest = (data = {}) => db.guest.create({ data: { hotelId, ...PERSON, idType: 'NATIONAL_ID', nationality: 'TR', birthDate: new Date('1980-05-05'), fatherName: 'Nurettin', notes: 'Fıstık alerjisi', tags: ['VIP'], ...data } });

  /** `ago` gün önce çıkmış, iki gecelik konaklama. */
  const seedStay = (guestId, ago, data = {}) =>
    db.reservation.create({
      data: {
        hotelId, guestId, roomTypeId, checkIn: at(-ago - 2, 11), checkOut: at(-ago, 9), status: 'CHECKED_OUT', checkedInAt: at(-ago - 2, 11), checkedInBy: 'x', checkedOutAt: at(-ago, 8), checkedOutBy: 'x', confirmedAt: at(-ago - 3),
        totalPrice: '2000.00', confirmationCode: `H${randomUUID().slice(0, 7).toUpperCase()}`, notes: 'Geç gelecek', vehiclePlate: '34 KVK 06', ...data,
      },
    });

  /** Kişinin adını, telefonunu, e-postasını kopyalayan kayıtlar. */
  async function seedTraces(guest, stay) {
    const name = `${guest.firstName} ${guest.lastName}`;
    const mine = { hotelId, guestId: guest.id };
    const conversation = await db.conversation.create({ data: { ...mine, reservationId: stay.id, channel: 'WHATSAPP', externalId: '905329876543', displayName: name, summary: `${name} havlu istedi`, lastMessagePreview: 'Merhaba' } });
    const message = await db.message.create({ data: { hotelId, conversationId: conversation.id, direction: 'IN', text: `Ben ${name}, numaram ${guest.phone}` } });
    await db.conversationAiState.create({ data: { hotelId, conversationId: conversation.id } });
    await db.guestRequest.create({ data: { ...mine, reservationId: stay.id, conversationId: conversation.id, messageId: message.id, title: `${name} için havlu`, category: 'OTHER', status: 'DONE', completedAt: at(-1), completedBy: 'x', dueAt: at(-1), createdBy: 'x' } });
    await db.notification.create({ data: { ...mine, reservationId: stay.id, channel: 'EMAIL', source: 'CHECKED_IN', recipient: guest.email, recipientName: name, body: `Sayın ${name}`, params: { guestName: name }, status: 'SENT', sentAt: at(-1) } });
    await db.notification.create({ data: { ...mine, reservationId: stay.id, channel: 'SMS', source: 'CHECKED_IN', recipient: guest.phone, recipientName: name, body: `Sayın ${name}` } });
    await db.guestNote.create({ data: { ...mine, body: `${name} sessiz oda ister`, createdBy: 'x' } });
    await db.guestPreference.create({ data: { ...mine, category: 'PILLOW', value: `Kuş tüyü (${name})`, createdBy: 'x' } });
    await db.lead.create({ data: { hotelId, name, phone: '0532 987 65 43', createdBy: 'x', notes: 'Düğün sordu' } });
    await db.waitlistEntry.create({ data: { hotelId, firstName: guest.firstName, lastName: guest.lastName, email: guest.email.toUpperCase(), roomTypeId, checkIn: at(-30), checkOut: at(-28), status: 'CANCELLED', closedAt: at(-28), closedBy: 'x', createdBy: 'x' } });
    await db.kbsNotification.create({ data: { ...mine, reservationId: stay.id, kind: 'CHECK_IN', sourceKey: randomUUID(), roomNumber: '101', guestName: name, documentMasked: '1000*****46', state: 'SENT', sentAt: at(-1) } });
    await db.onlineCheckin.create({
      data: { hotelId, reservationId: stay.id, status: 'COMPLETED', arrivalDate: at(-400, 0), searchText: name.toLowerCase(), guest: { firstName: guest.firstName, idNumber: guest.idNumber }, paymentPreference: 'CARD_AT_DESK', language: 'tr', consents: {}, signatureKey: 'x/imza.png', submittedAt: at(-1), completedAt: at(-1), reviewedAt: at(-1), reviewedBy: 'x' },
    });
    await db.folio.create({ data: { hotelId, reservationId: stay.id, guestId: guest.id, chargesTotal: '0', balance: '0', payerName: name } });
    await db.loyaltyAccount.create({ data: { ...mine, number: 'S-1', balance: 250, lifetimePoints: 900, enrolledBy: 'x' } });
    await db.guestPortalLink.create({ data: { hotelId, reservationId: stay.id, nonce: 'n', createdBy: 'x' } });
    await db.staffAlert.create({ data: { hotelId, kind: 'GUEST_MESSAGE', severity: 'INFO', title: `${name} yazdı`, body: 'Havlu istiyor', permission: 'messages.view' } });
    await db.manualTask.create({ data: { hotelId, module: 'ai', title: 'Misafiri ara', description: `${name.toLocaleUpperCase('tr-TR')} (${guest.phone}) aranacak` } });
    await db.auditLog.createMany({
      data: [
        { hotelId, entity: 'Guest', entityId: guest.id, action: 'UPDATE', actor: 'x', correlationId: 'c', before: { phone: null }, after: { phone: guest.phone, lastName: guest.lastName } },
        { hotelId, entity: 'Reservation', entityId: stay.id, action: 'UPDATE', actor: 'x', correlationId: 'c', after: { note: `${name} aradı: ${guest.email}`, nights: 2 } },
      ],
    });
    // Otelci paketleri (modül 107): adres, ek iletişim, işaret, uyarı, müşteri hesabı.
    await db.guest.update({ where: { id: guest.id }, data: { residenceCountry: 'DE', language: 'de', vipLevel: 1, memberships: [{ program: 'Miles', number: 'TK-778899' }], problemAt: at(-5), problemBy: 'x', problemReason: 'Minibar tartışması', company: 'Deniz Holding', jobTitle: 'Müdür' } });
    await db.guestAddress.create({ data: { ...mine, kind: 'HOME', position: 0, street: 'Papatya Sokak 7', city: 'İzmir', country: 'TR', taxNumber: guest.idNumber, createdBy: 'x' } });
    await db.guestContact.create({ data: { ...mine, kind: 'PHONE', position: 0, value: EXTRA.phone, matchKey: '5441112233', createdBy: 'x' } });
    await db.guestContact.create({ data: { ...mine, kind: 'EMAIL', position: 0, value: EXTRA.email, matchKey: EXTRA.email, createdBy: 'x' } });
    await db.reservation.update({ where: { id: stay.id }, data: { vipLevel: 2, chargesBlockedAt: at(-5), chargesBlockedBy: 'x', chargesBlockedReason: 'Kartı reddedildi' } });
    await db.reservationAlert.create({ data: { hotelId, reservationId: stay.id, message: 'Eşi aramasın', stages: ['CHECK_IN'], createdBy: 'x' } });
    // Kartına bağlanmamış, ek numarasıyla açılıp kapatılmış hesap; ve şirketin hesabında görüşülen kişi.
    const own = await db.houseAccount.create({ data: { hotelId, code: 'H-0001', number: 1, kind: 'PERSON', name: `${name} (spor)`, phone: '0544 111 22 33', note: 'Salı geliyor', isActive: false, createdBy: 'x' } });
    const firm = await db.houseAccount.create({ data: { ...mine, code: 'H-0002', number: 2, kind: 'COMPANY', name: 'Deniz Holding', phone: guest.phone, email: 'muhasebe@deniz.example', note: `Yetkili: ${name}`, createdBy: 'x' } });
    const lead = await db.lead.findFirst({ where: { hotelId, name } });
    const call = await db.callLog.create({ data: { hotelId, leadId: lead.id, channel: 'STAFF', direction: 'INBOUND', phone: '0532 987 65 43', outcome: 'FOLLOW_UP', summary: `${name} aradı`, createdBy: 'x' } });
    const trail = (entity, entityId, after) => ({ hotelId, entity, entityId, action: 'UPDATE', actor: 'x', correlationId: 'c', after });
    await db.auditLog.createMany({
      data: [
        trail('Reservation', stay.id, { notes: 'Geç gelecek', alert: { message: 'Eşi aramasın' }, rooms: 1 }),
        trail('Reservation', stay.id, { chargesBlocked: true, reason: 'Kartı reddedildi' }),
        trail('HouseAccount', own.id, { code: 'H-0001', name: 'Zübeyde Hanım', phone: '0544 111 22 33' }),
        trail('HouseAccount', firm.id, { name: 'Deniz Holding', phone: guest.phone }),
        trail('CallLog', call.id, { phone: '0532 987 65 43', summary: `${name} aradı` }),
      ],
    });
    await db.eventLog.create({ data: { name: 'guest.message.reply', payload: { hotelId, text: `Sayın ${name}` }, hotelId, correlationId: 'c', actor: 'x', occurredAt: at(-1), publishedAt: at(-1) } });
  }

  /** Metnin geçtiği tablo.sütun listesi (bütün şema). */
  async function findEverywhere(needles) {
    const found = [];
    for (const model of Prisma.dmmf.datamodel.models) {
      const table = Prisma.raw(`"${model.dbName ?? model.name}"`);
      const like = Prisma.join(needles.map((needle) => Prisma.sql`t.*::text ILIKE ${`%${needle}%`}`), ' OR ');
      const rows = await db.$queryRaw`SELECT left(t.*::text, 400) AS "row" FROM ${table} t WHERE ${like} LIMIT 2`;
      for (const { row } of rows) found.push(`${model.name}: ${row}`);
    }
    return found;
  }

  describe('misafirin silinmesi', () => {
    it('tam silmede kişi hiçbir tabloda kalmaz; konaklama ve tutarlar durur', async () => {
      const guest = await seedGuest();
      const stay = await seedStay(guest.id, 6 * 366);
      await seedTraces(guest, stay);
      const preview = await erase.previewGuestErasure(db, hotelId, guest.id, context());
      assert.equal(preview.level, 'FULL');
      assert.deepEqual(preview.blockers, []);
      assert.equal(preview.loyaltyPoints, 250);
      assert.deepEqual(preview.sharedWith, [], 'polise bildirim geri çekilmez; bildirilecek yer değildir');

      const result = await eraseNow(guest.id);
      assert.equal(result.level, 'FULL');
      assert.ok(result.files.includes('x/imza.png'));
      assert.deepEqual(await findEverywhere(['Karagözlü', '987 65 43', '9876543', PERSON.email, PERSON.idNumber, 'Nurettin', 'Zübeyde', ...EXTRA_TRACES]), []);
      const firm = await db.houseAccount.findFirst({ where: { hotelId, kind: 'COMPANY' } });
      assert.deepEqual([firm.name, firm.email, firm.phone, firm.guestId, firm.note], ['Deniz Holding', 'muhasebe@deniz.example', null, null, 'Yetkili: Silindi'], 'şirketin hesabı durur, yalnız kişinin izi gider');
      assert.equal((await db.auditLog.findFirst({ where: { entity: 'HouseAccount', entityId: firm.id } })).after.name, 'Deniz Holding');

      const after = await db.reservation.findUnique({ where: { id: stay.id } });
      assert.equal(after.totalPrice.toFixed(2), '2000.00');
      assert.equal(after.guestId, guest.id);
      assert.equal(after.vehiclePlate, null);
      const audits = await db.auditLog.findMany({ where: { entity: 'Reservation', entityId: stay.id } });
      assert.ok(audits.some((row) => row.after.nights === 2), 'işin kendisi izde kalır');
      assert.deepEqual(audits.find((row) => row.after.rooms).after, { rooms: 1 }, 'not ve uyarı metni izden gider');
      assert.equal((await db.manualTask.findFirst()).description, 'Silindi (Silindi) aranacak');
      assert.equal(await db.notification.count({ where: { status: 'PENDING' } }), 0);
      await assert.rejects(eraseNow(guest.id), { code: 'ALREADY_ERASED' });
    });

    it('konaklama kaydının yasal süresi sürerken yalnız iletişim ve içerik silinir', async () => {
      const guest = await seedGuest();
      const stay = await seedStay(guest.id, 40);
      await seedTraces(guest, stay);
      const preview = await erase.previewGuestErasure(db, hotelId, guest.id, context());
      assert.equal(preview.level, 'LIMITED');
      assert.equal(preview.kept[0].key, 'STAY_RECORD');
      assert.match(preview.kept[0].until, /-12-31$/);
      await assert.rejects(eraseNow(guest.id, { expectedLevel: 'FULL' }), { code: 'ERASE_SCOPE_CHANGED' });

      const result = await eraseNow(guest.id, { expectedLevel: 'LIMITED' });
      assert.equal(result.level, 'LIMITED');
      assert.deepEqual(await findEverywhere(['987 65 43', '9876543', PERSON.email, ...EXTRA_TRACES]), []);
      const kept = await db.guest.findUnique({ where: { id: guest.id } });
      assert.equal(kept.lastName, PERSON.lastName);
      assert.equal(kept.idNumber, PERSON.idNumber);
      assert.equal(kept.phone, null);
      assert.deepEqual(kept.tags, []);
      assert.deepEqual([kept.vipLevel, kept.company, kept.residenceCountry, kept.problemAt, kept.memberships], [null, null, null, null, []]);
      assert.equal((await db.houseAccount.findFirst({ where: { hotelId, kind: 'PERSON' } })).name, `${PERSON.firstName} ${PERSON.lastName} (spor)`, 'ad ve hesap yasal süre boyunca durur');
      assert.equal(kept.deletedAt, null);
      assert.equal(kept.privacyState, 'LIMITED');
      assert.equal((await db.kbsNotification.findFirst()).guestName, `${PERSON.firstName} ${PERSON.lastName}`);
      assert.equal(await db.onlineCheckin.count(), 1);
    });

    it('refakatçi olarak konaklayan da konaklamış sayılır', async () => {
      const guest = await seedGuest();
      const host = await seedGuest({ firstName: 'Ali', lastName: 'Veli', phone: null, email: null, idNumber: '1' });
      const stay = await seedStay(host.id, 40);
      await db.reservationGuest.create({ data: { hotelId, reservationId: stay.id, guestId: guest.id } });
      assert.equal((await erase.previewGuestErasure(db, hotelId, guest.id, context())).level, 'LIMITED');
    });

    it('birleştirilmiş kartta kalan ad da silinir', async () => {
      const target = await seedGuest();
      const source = await seedGuest({ firstName: 'Zubeyde', lastName: 'Karagozlu', email: 'eski@example.com' });
      await seedStay(source.id, 6 * 366);
      await as(() => guests.mergeGuests(hotelId, { sourceId: source.id, targetId: target.id }));
      await eraseNow(target.id);
      assert.deepEqual(await findEverywhere(['Karagozlu', 'Karagözlü', 'eski@example.com']), []);
    });

    it('bitmemiş işi olan misafir silinmez, engel söylenir', async () => {
      const guest = await seedGuest();
      const old = await seedStay(guest.id, 6 * 366);
      await db.folio.create({ data: { hotelId, reservationId: old.id, guestId: guest.id, chargesTotal: '100', balance: '100' } });
      await seedStay(guest.id, -5, { status: 'CONFIRMED', checkedInAt: null, checkedOutAt: null });
      await db.kbsNotification.create({ data: { hotelId, guestId: guest.id, reservationId: old.id, kind: 'CHECK_IN', sourceKey: 'k', roomNumber: '1', guestName: 'x' } });
      const preview = await erase.previewGuestErasure(db, hotelId, guest.id, context());
      assert.deepEqual(preview.blockers, ['STAY', 'BALANCE', 'KBS']);
      assert.deepEqual(Object.keys(preview.blockerRefs), ['STAY', 'BALANCE', 'KBS'], 'her engelin kaydına bağlantı verilir');
      await assert.rejects(eraseNow(guest.id), (error) => error.code === 'ERASE_BLOCKED' && error.details.blockers.length === 3);
      assert.equal((await db.guest.findUnique({ where: { id: guest.id } })).phone, PERSON.phone);
    });

    it('açık müşteri hesabı kapatılmadan silinmez; şirket hesabı engel değildir', async () => {
      const guest = await seedGuest();
      await seedStay(guest.id, 6 * 366);
      const account = await db.houseAccount.create({ data: { hotelId, guestId: guest.id, code: 'H-0001', number: 1, name: 'Zübeyde Karagözlü', createdBy: 'x' } });
      await db.houseAccount.create({ data: { hotelId, guestId: guest.id, code: 'H-0002', number: 2, kind: 'COMPANY', name: 'Deniz Holding', createdBy: 'x' } });
      const preview = await erase.previewGuestErasure(db, hotelId, guest.id, context());
      assert.deepEqual([preview.blockers, preview.blockerRefs], [['HOUSE_ACCOUNT'], { HOUSE_ACCOUNT: account.id }]);
      await db.houseAccount.update({ where: { id: account.id }, data: { isActive: false } });
      await eraseNow(guest.id);
      assert.deepEqual(await findEverywhere(['Karagözlü']), []);
    });

    it('müşteri hesabındaki kapanmamış borç da engeldir', async () => {
      const guest = await seedGuest();
      const account = await db.houseAccount.create({ data: { hotelId, guestId: guest.id, code: 'H-0001', number: 1, name: 'x', isActive: false, createdBy: 'x' } });
      await db.folio.create({ data: { hotelId, houseAccountId: account.id, guestId: guest.id, chargesTotal: '100', balance: '100' } });
      assert.deepEqual((await erase.previewGuestErasure(db, hotelId, guest.id, context())).blockers, ['BALANCE']);
    });

    it('ek numarası aynı olan başka kart personele gösterilir', async () => {
      const guest = await seedGuest();
      await db.guestContact.create({ data: { hotelId, guestId: guest.id, kind: 'PHONE', position: 0, value: EXTRA.phone, createdBy: 'x' } });
      const twin = await seedGuest({ firstName: 'Zuhal', lastName: 'Kara', phone: '0544 111 22 33', email: null, idNumber: '9' });
      assert.deepEqual((await erase.previewGuestErasure(db, hotelId, guest.id, context())).similar, [{ id: twin.id, name: 'Zuhal Kara' }]);
    });

    it('başka otelin misafiri silinemez', async () => {
      const other = await db.hotel.create({ data: { name: 'Öteki', code: 'OTK' } });
      const guest = await seedGuest({ hotelId: other.id });
      await assert.rejects(eraseNow(guest.id), { statusCode: 404 });
    });
  });

  describe('gecelik silme', () => {
    const policy = (data = {}) => db.hotelPrivacyPolicy.create({ data: { hotelId, autoErase: true, retention: {}, updatedBy: 'x', ...data } });
    const run = (options = {}) => as(() => retention.runRetention(hotelId, { now: new Date(), logger: { warn() {} }, ...options }));

    it('kapalıyken dokunmaz, açıkken yalnız süresi dolanı siler, önizleme ile aynı sayıyı verir', async () => {
      const old = await seedGuest();
      await seedTraces(old, await seedStay(old.id, 7 * 366));
      const recent = await seedGuest({ firstName: 'Can', lastName: 'Taze', phone: '+905551112233', email: 'can@example.com', idNumber: '2' });
      await seedStay(recent.id, 200);
      const owing = await seedGuest({ firstName: 'Borçlu', lastName: 'Kişi', phone: null, email: null, idNumber: '3' });
      const owed = await seedStay(owing.id, 7 * 366);
      await db.folio.create({ data: { hotelId, reservationId: owed.id, guestId: owing.id, chargesTotal: '50', balance: '50' } });

      await policy({ autoErase: false });
      assert.equal(await run(), null);
      await db.hotelPrivacyPolicy.update({ where: { hotelId }, data: { autoErase: true } });

      const { due } = await good('GET', '/privacy/policy', 'manager');
      assert.equal(due.GUEST_CARD.records, 1);
      const stamp = (await db.hotelPrivacyPolicy.findUnique({ where: { hotelId } })).updatedAt.getTime();
      const result = await run();
      assert.equal(result.finished, true);
      assert.equal((await db.guest.findUnique({ where: { id: old.id } })).privacyState, 'ERASED');
      assert.equal((await db.guest.findUnique({ where: { id: recent.id } })).lastName, 'Taze');
      assert.equal((await db.guest.findUnique({ where: { id: owing.id } })).lastName, 'Kişi');

      const record = await db.dataErasureRecord.findFirst({ where: { category: 'GUEST_CARD' } });
      assert.equal(record.records, 1);
      assert.equal(record.trigger, 'SCHEDULE');
      assert.equal(record.performedBy, 'sistem · KVKK');
      const saved = await db.hotelPrivacyPolicy.findUnique({ where: { hotelId } });
      assert.equal(saved.updatedAt.getTime(), stamp, 'gecelik iş kural formunu bayatlatmamalı');
      assert.equal(saved.lastRunOn.toISOString().slice(0, 10), today());
      assert.equal(await run(), null, 'aynı gün ikinci kez çalışmaz');
    });

    it('ikinci gün silinecek bir şey kalmaz', async () => {
      const guest = await seedGuest();
      await seedTraces(guest, await seedStay(guest.id, 7 * 366));
      await db.$executeRaw`UPDATE "Lead" SET "updatedAt" = ${at(-1000)}`;
      await policy();
      await run();
      await db.hotelPrivacyPolicy.update({ where: { hotelId }, data: { lastRunOn: null } });
      const before = await db.dataErasureRecord.count();
      assert.deepEqual(await run(), { records: 0, finished: true });
      assert.equal(await db.dataErasureRecord.count(), before);
    });

    it('eski mesaj, talep, sipariş ve bekleme kayıtları kendi süresiyle silinir', async () => {
      const guest = await seedGuest();
      await seedStay(guest.id, 30);
      const conversation = await db.conversation.create({ data: { hotelId, guestId: guest.id, channel: 'WHATSAPP', externalId: '1', lastMessageAt: at(-800) } });
      await db.message.create({ data: { hotelId, conversationId: conversation.id, direction: 'IN', text: 'eski' } });
      const fresh = await db.conversation.create({ data: { hotelId, guestId: guest.id, channel: 'WHATSAPP', externalId: '2', lastMessageAt: at(-100) } });
      const lead = await db.lead.create({ data: { hotelId, name: 'Eski Talep', phone: '05001112233', createdBy: 'x' } });
      await db.$executeRaw`UPDATE "Lead" SET "updatedAt" = ${at(-800)}`;
      await policy();
      await run();
      assert.deepEqual((await db.conversation.findMany()).map((row) => row.id), [fresh.id]);
      assert.equal((await db.lead.findUnique({ where: { id: lead.id } })).name, 'Silinmiş Misafir');
      assert.equal((await db.guest.findUnique({ where: { id: guest.id } })).phone, PERSON.phone);
    });

    it('kontak kişi kalır; kapatılmış eski hesap ve talep, denetim izindeki adıyla birlikte silinir', async () => {
      const contact = await seedGuest({ firstName: 'Kontak', lastName: 'Kişi', isContactPerson: true });
      const lead = await db.lead.create({ data: { hotelId, name: 'Eski Talepçi', phone: '05001112233', createdBy: 'x' } });
      const call = await db.callLog.create({ data: { hotelId, leadId: lead.id, channel: 'STAFF', direction: 'INBOUND', phone: '05001112233', outcome: 'FOLLOW_UP', summary: 'Bilgi istedi', createdBy: 'x' } });
      const account = (code, number, data = {}) => db.houseAccount.create({ data: { hotelId, code, number, name: 'Eski Sporcu', phone: '0500 999 88 77', createdBy: 'x', ...data } });
      const closed = await account('H-0001', 1, { isActive: false });
      const active = await account('H-0002', 2, { name: 'Süren Sporcu', phone: null });
      const firm = await account('H-0003', 3, { name: 'Eski Firma', phone: null, kind: 'COMPANY', isActive: false });
      const trail = (entity, entityId, after) => ({ hotelId, entity, entityId, action: 'CREATE', actor: 'x', correlationId: 'c', after });
      await db.auditLog.createMany({ data: [trail('Lead', lead.id, { name: 'Eski Talepçi' }), trail('CallLog', call.id, { phone: '05001112233' }), trail('HouseAccount', closed.id, { code: 'H-0001', name: 'Eski Sporcu', phone: '0500 999 88 77' })] });
      await db.$executeRaw`UPDATE "Lead" SET "updatedAt" = ${at(-800)}`;
      await db.$executeRaw`UPDATE "HouseAccount" SET "updatedAt" = ${at(-800)}`;
      await db.$executeRaw`UPDATE "Guest" SET "updatedAt" = ${at(-800)}`;
      await policy();
      await run();
      assert.deepEqual(await findEverywhere(['Eski Talep', 'Eski Sporcu', '05001112233', '999 88 77']), []);
      assert.equal((await db.guest.findUnique({ where: { id: contact.id } })).firstName, 'Kontak');
      assert.equal((await db.houseAccount.findUnique({ where: { id: active.id } })).name, 'Süren Sporcu');
      assert.equal((await db.houseAccount.findUnique({ where: { id: firm.id } })).name, 'Eski Firma');
      assert.deepEqual((await db.auditLog.findFirst({ where: { entityId: closed.id } })).after, { code: 'H-0001' }, 'işin kendisi izde kalır');
    });

    it('başka süreç üstlenmişken çalışmaz; açık başvurusu olan misafir beklenir', async () => {
      const guest = await seedGuest();
      await seedStay(guest.id, 7 * 366);
      await policy({ runLeaseUntil: new Date(Date.now() + 60_000) });
      assert.equal(await run(), null);
      await db.hotelPrivacyPolicy.update({ where: { hotelId }, data: { runLeaseUntil: null } });
      await as(() => requests.createRequest(hotelId, { kind: 'ACCESS', channel: 'EMAIL', name: 'Zübeyde Karagözlü', contact: 'z@example.com', message: 'Neler var?', guestId: guest.id, receivedOn: today() }));
      await run();
      assert.equal((await db.guest.findUnique({ where: { id: guest.id } })).privacyState, null);
    });

    it('zamanlanmış iş otelin saatiyle 04:00\'ten önce başlamaz', async () => {
      const guest = await seedGuest();
      await seedStay(guest.id, 7 * 366);
      await policy();
      const early = new Date(`${today()}T00:30:00.000Z`); // İstanbul 03:30
      assert.equal(await retention.runDueHotels({ warn() {}, error: assert.fail }, early), 0);
      const late = new Date(`${today()}T01:30:00.000Z`); // İstanbul 04:30
      assert.ok((await retention.runDueHotels({ warn() {}, error: assert.fail }, late)) > 0);
    });

    it('ayrılan personelin özlük kaydı 10 yıl sonra anonimleşir', async () => {
      const department = await db.department.create({ data: { hotelId, code: 'ONB', name: 'Ön Büro' } });
      const person = (code, terminationDate) => db.employee.create({ data: { hotelId, code, firstName: 'Hasan', lastName: `Usta${code}`, nationalId: '10000000146', departmentId: department.id, position: 'Kat', hireDate: new Date('2005-01-01'), terminationDate, status: 'TERMINATED', iban: 'TR00', createdBy: 'x' } });
      const old = await person('P1', new Date('2008-01-01'));
      const recent = await person('P2', at(-400));
      await policy();
      await run();
      const after = await db.employee.findUnique({ where: { id: old.id } });
      assert.deepEqual([after.lastName, after.nationalId, after.iban], ['Personel', '', null]);
      assert.equal((await db.employee.findUnique({ where: { id: recent.id } })).lastName, 'UstaP2');
    });
  });

  describe('başvuru', () => {
    const input = (data = {}) => ({ kind: 'ERASE', channel: 'EMAIL', name: 'Zübeyde Karagözlü', contact: PERSON.email, message: 'Bütün bilgilerimi silin lütfen.', receivedOn: today(), ...data });

    it('kayıttan cevaba: kimlik doğrulanmadan silinmez, silinmeden "yapıldı" denmez, kapanan değişmez', async () => {
      const guest = await seedGuest();
      await seedTraces(guest, await seedStay(guest.id, 6 * 366));
      const folio = await db.folio.findFirstOrThrow({ where: { guestId: guest.id } });
      await db.invoice.create({ data: { hotelId, guestId: guest.id, folioId: folio.id, source: 'FOLIO', status: 'ISSUED', currency: 'TRY', createdBy: 'x', number: 'KVK2026000000001', documentType: 'E_ARSIV', issueDate: at(-6 * 366, 0), issuedAt: at(-6 * 366), buyerType: 'PERSON', edocState: 'DELIVERED' } });
      const { request } = await good('POST', '/privacy/requests', 'manager', input());
      assert.match(request.reference, /^KV/);
      assert.equal(request.daysLeft, 30);
      const url = `/privacy/requests/${request.id}`;

      assert.equal((await call('POST', `${url}/erase`, 'manager', { level: 'FULL', confirm: true })).body.code, 'GUEST_REQUIRED');
      const found = await good('GET', `/privacy/guests?q=${encodeURIComponent('Karagözlü')}`, 'manager');
      assert.equal(found[0].id, guest.id);
      const linked = await good('PUT', `${url}/guest`, 'manager', { guestId: guest.id });
      assert.equal(linked.erasure.level, 'FULL');
      assert.equal((await call('POST', `${url}/erase`, 'manager', { level: 'FULL', confirm: true })).body.code, 'VERIFY_REQUIRED');
      await good('POST', `${url}/verify`, 'manager', { note: 'Karttaki e-posta adresinden yazdı' });
      assert.equal((await call('POST', `${url}/answer`, 'manager', { outcome: 'ANSWERED', answer: 'Sildik.' })).body.code, 'NOT_ERASED');
      assert.equal((await call('POST', `${url}/erase`, 'manager', { level: 'LIMITED', confirm: true })).body.code, 'ERASE_SCOPE_CHANGED');

      const erased = await good('POST', `${url}/erase`, 'manager', { level: 'FULL', confirm: true });
      assert.equal(erased.request.eraseLevel, 'FULL');
      assert.equal(erased.request.guest, null, 'başvurudaki ad anonim konaklamaya bağlı kalmamalı');
      assert.match(erased.draft, /sildik/);
      assert.match(erased.draft, /Kişisel Verileri Koruma Kurulu/);
      assert.deepEqual(erased.erasure.kept.map((item) => item.key), ['INVOICES'], 'kart bağı kopsa da ne kaldığı bilinmeli');
      assert.match(erased.draft, /faturalar .* 10 yıl/);
      assert.equal((await call('POST', `${url}/answer`, 'manager', { outcome: 'REJECTED', answer: 'Reddettik.' })).body.code, 'ALREADY_ERASED');
      assert.equal((await call('POST', `${url}/withdraw`, 'manager', { note: 'vazgeçti' })).body.code, 'ALREADY_ERASED');
      const done = await good('POST', `${url}/answer`, 'manager', { outcome: 'ANSWERED', answer: erased.draft });
      assert.equal(done.request.status, 'ANSWERED');
      assert.equal((await call('POST', `${url}/withdraw`, 'manager', { note: 'vazgeçti' })).body.code, 'REQUEST_CLOSED');

      const record = (await good('GET', '/privacy/records', 'manager')).items[0];
      assert.equal(record.request.reference, request.reference);
      assert.ok(record.records > 5);
      const list = await good('GET', '/privacy/requests?view=CLOSED', 'manager');
      assert.equal(list.items.length, 1);
      // Denetim izi başvurunun kendisini kopyalamaz.
      const audit = await db.auditLog.findMany({ where: { entity: 'PrivacyRequest' } });
      assert.ok(audit.length >= 5);
      assert.ok(!JSON.stringify(audit).includes('Karagözlü'));
    });

    it('bilgi başvurusunda döküm PDF iner; kimlik doğrulanmadan inmez, izi kalır', async () => {
      const guest = await seedGuest({ nationality: 'DE' });
      await seedTraces(guest, await seedStay(guest.id, 40));
      const { request } = await good('POST', '/privacy/requests', 'manager', input({ kind: 'ACCESS', guestId: guest.id }));
      assert.equal(request.language, 'de');
      const url = `/privacy/requests/${request.id}`;
      assert.equal((await call('GET', `${url}/report.pdf`, 'manager')).body.code, 'VERIFY_REQUIRED');
      const verified = await good('POST', `${url}/verify`, 'manager', { note: 'Kimliği görüldü' });
      assert.match(verified.draft, /Dear Zübeyde Karagözlü/);
      const pdf = await call('GET', `${url}/report.pdf`, 'manager');
      assert.equal(pdf.status, 200);
      assert.equal(pdf.headers['cache-control'], 'private, no-store');
      assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
      assert.ok(await db.auditLog.findFirst({ where: { entity: 'PrivacyRequest', after: { path: ['reportBy'], equals: 'manager@kvkk.local' } } }));
      await good('PUT', `${url}/guest`, 'manager', { guestId: (await seedGuest({ idNumber: '9' })).id });
      assert.equal((await call('GET', `${url}/report.pdf`, 'manager')).body.code, 'VERIFY_REQUIRED', 'kart değişince kimlik yeniden doğrulanır');
    });

    it('yetki: ön büro göremez; geçersiz girdi ve ileri tarih reddedilir', async () => {
      assert.equal((await call('GET', '/privacy/requests', 'desk')).status, 403);
      assert.equal((await call('GET', '/privacy/policy', 'desk')).status, 403);
      assert.equal((await call('POST', '/privacy/requests', 'desk', input())).status, 403);
      assert.equal((await call('GET', '/privacy/requests')).status, 401);
      const tomorrow = at(1, 0).toISOString().slice(0, 10);
      const future = await call('POST', '/privacy/requests', 'manager', input({ receivedOn: tomorrow }));
      assert.ok([400, 422].includes(future.status));
      assert.ok([400, 422].includes((await call('POST', '/privacy/requests', 'manager', input({ message: ' ' }))).status));
      assert.equal((await call('GET', `/privacy/requests/${randomUUID()}`, 'manager')).status, 404);
    });

    it('saklama kuralı: yasal sınır, sürüm çakışması, önizleme', async () => {
      const { policy } = await good('GET', '/privacy/policy', 'admin');
      assert.equal(policy.autoErase, false);
      assert.equal(policy.updatedAt, null);
      const saved = await good('PUT', '/privacy/policy', 'admin', { autoErase: true, retention: { ...policy.retention, MESSAGES: 12 }, expectedUpdatedAt: null });
      assert.equal(saved.policy.retention.MESSAGES, 12);
      assert.equal((await call('PUT', '/privacy/policy', 'admin', { autoErase: false, retention: policy.retention, expectedUpdatedAt: null })).status, 409);
      assert.ok([400, 422].includes((await call('PUT', '/privacy/policy', 'admin', { autoErase: true, retention: { ...policy.retention, GUEST_CARD: 12 }, expectedUpdatedAt: saved.policy.updatedAt })).status));
      await db.conversation.create({ data: { hotelId, channel: 'WHATSAPP', externalId: '9', lastMessageAt: at(-200) } });
      const preview = await good('POST', '/privacy/policy/preview', 'admin', { retention: { ...policy.retention, MESSAGES: 3 } });
      assert.equal(preview.MESSAGES.records, 1);
    });

    it('süresi yaklaşan ve geçen başvuru zile birer kez düşer', async () => {
      const { request } = await good('POST', '/privacy/requests', 'manager', input());
      const alerts = () => db.staffAlert.findMany({ where: { kind: 'PRIVACY' }, orderBy: { createdAt: 'asc' } });
      const later = (days) => new Date(Date.now() + days * DAY_MS);
      await requests.warnDueRequests(later(10));
      assert.equal((await alerts()).length, 0);
      await requests.warnDueRequests(later(25));
      await requests.warnDueRequests(later(26));
      assert.equal((await alerts()).length, 1);
      await requests.warnDueRequests(later(31));
      await requests.warnDueRequests(later(32));
      const all = await alerts();
      assert.ok(all.some((row) => row.severity === 'CRITICAL' && row.title.includes(request.reference)));
      assert.equal((await db.privacyRequest.findUnique({ where: { id: request.id } })).warned, 2);
    });

    it('misafir portaldan başvurur; ikinci aynı başvuru açılmaz, yönetici zilde görür', async () => {
      const guest = await seedGuest();
      const stay = await seedStay(guest.id, -3, { checkIn: at(1, 11), checkOut: at(3, 9), status: 'CONFIRMED', checkedInAt: null, checkedOutAt: null });
      const { link } = await as(() => links.issuePortalLink(hotelId, stay.id));
      const url = `/public/portal/${link.path.split('/').filter(Boolean).at(-1)}/privacy-requests`;
      assert.deepEqual((await good('GET', url)).items, []);
      assert.equal((await call('POST', url, null, { kind: 'ERASE', contact: 'eposta değil' })).status, 400);
      assert.equal((await call('POST', url, null, { kind: 'CORRECT', contact: PERSON.email })).status, 400, 'neyin yanlış olduğu yazılmadan düzeltme istenemez');
      const created = await good('POST', url, null, { kind: 'ERASE', contact: PERSON.email });
      assert.equal(created.items.length, 1);
      assert.equal(created.items[0].status, 'OPEN');
      assert.equal((await call('POST', url, null, { kind: 'ERASE', contact: PERSON.email })).body.code, 'PRIVACY_REQUEST_OPEN');
      const list = await good('GET', '/privacy/requests?view=OPEN', 'manager');
      assert.equal(list.items[0].channel, 'PORTAL');
      assert.equal(list.items[0].guest.id, guest.id);
      assert.equal(await db.staffAlert.count({ where: { kind: 'PRIVACY' } }), 1);
      const detail = await good('GET', `/privacy/requests/${list.items[0].id}`, 'manager');
      assert.deepEqual(detail.erasure.blockers, ['STAY']);
    });
  });
});
