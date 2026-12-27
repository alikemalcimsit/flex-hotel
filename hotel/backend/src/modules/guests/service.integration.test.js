import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * CRM & misafir kartı (modül 22) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: kart özeti (konaklama sayısı, toplam harcama, son konaklama),
 * tercih ve not ekleme, etiket düzenleme, ve en kritiği `mergeGuests`:
 * kaynağın bütün bağlı kayıtlarını hedefe taşıyıp kartları birleştirmesi.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const DESK = 'resepsiyon@test.local';

describe('CRM / misafir kartı (entegrasyon)', { skip }, () => {
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let crm;
  /** @type {any} */ let cache;
  /** @type {any} */ let contacts;
  /** @type {any} */ let lookup;
  /** @type {any} */ let sales;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {any} */ let contracts;
  let hotelId;
  let roomTypeId;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    crm = await import('./service.js');
    contacts = await import('./contacts.js');
    lookup = await import('../reservations/guests.js');
    sales = await import('../sales/contact-persons.js');
    cache = await import('../../lib/cache.js');
  });

  after(async () => {
    await db?.$disconnect();
  });

  const as = (actor, fn) => core.runWithContext({ correlationId: randomUUID(), actor }, fn);
  const day = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.invalidatePrefix('settings:');
    const hotel = await db.hotel.create({ data: { name: 'CRM Otel', code: `C${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, phoneCountryCode: '90' } });
    hotelId = hotel.id;
    await db.user.create({ data: { hotelId, email: DESK, name: 'Resepsiyon', passwordHash: 'x', role: 'FRONT_DESK' } });
    roomTypeId = (await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '1000', capacityAdults: 2 } })).id;
  });

  async function seedGuest({ firstName = 'Mehmet', lastName = 'Kaya', phone = null, email = null, tags = [], ...rest } = {}) {
    return db.guest.create({ data: { hotelId, firstName, lastName, phone, email, idType: 'NATIONAL_ID', idNumber: `${Math.floor(Math.random() * 1e10)}`, nationality: 'TR', tags, ...rest } });
  }

  /** Tamamlanmış konaklama + folyo (borç). */
  async function seedStay(guestId, { nightly = '1000.00', nights = 2, status = 'CHECKED_OUT', offset = -5 } = {}) {
    const stay = await db.reservation.create({
      data: {
        hotelId, guestId, roomTypeId, checkIn: new Date(day(offset)), checkOut: new Date(day(offset + nights)), status,
        // CHECKED_OUT kaydı giriş ve çıkış zamanı ister (Reservation_stay_times_valid).
        checkedInAt: new Date(`${day(offset)}T15:00:00.000Z`), checkedInBy: DESK,
        checkedOutAt: new Date(`${day(offset + nights)}T11:00:00.000Z`), checkedOutBy: DESK,
        confirmedAt: new Date(`${day(offset)}T10:00:00.000Z`),
        totalPrice: core.toMoneyString(core.toDecimal(nightly).times(nights)), confirmationCode: `H${randomUUID().slice(0, 7).toUpperCase()}`,
      },
    });
    const charges = core.toMoneyString(core.toDecimal(nightly).times(nights));
    // OPEN folyo (CLOSED closedAt ister); summarize TRANSFERRED dışını sayar.
    // Folio_balance_consistent: balance = chargesTotal − paymentsTotal.
    await db.folio.create({ data: { hotelId, reservationId: stay.id, guestId, chargesTotal: charges, balance: charges } });
    return stay;
  }

  it('kart özeti: konaklama sayısı, toplam harcama, son konaklama', async () => {
    const guest = await seedGuest();
    await seedStay(guest.id, { nightly: '1000.00', nights: 2, offset: -10 });
    await seedStay(guest.id, { nightly: '1500.00', nights: 1, offset: -3 });

    const card = await crm.getGuestCard(hotelId, guest.id);
    assert.equal(card.summary.stayCount, 2);
    assert.equal(card.summary.totalSpend, '3500.00');
    assert.equal(card.summary.lastStay.checkIn, `${day(-3)}T00:00:00.000Z`);
  });

  it('tercih ve not eklenir; etiket düzenlenir', async () => {
    const guest = await seedGuest();
    await as(DESK, () => crm.addPreference(hotelId, guest.id, { category: 'ALLERGY', value: 'GLUTEN', source: 'GUEST', confidence: 'HIGH' }));
    await as(DESK, () => crm.addPreference(hotelId, guest.id, { category: 'FLOOR', value: 'Üst kat, sessiz' }));
    await as(DESK, () => crm.addNote(hotelId, guest.id, { body: 'Köşe oda sever', pinned: true }));
    await as(DESK, () => crm.updateGuestCard(hotelId, guest.id, { tags: ['Balayı', 'Sadık'] }));

    const card = await crm.getGuestCard(hotelId, guest.id);
    assert.equal(card.preferences.length, 2);
    assert.ok(card.preferences.some((p) => p.category === 'ALLERGY' && p.value === 'GLUTEN'));
    assert.equal(card.notes.length, 1);
    assert.equal(card.notes[0].pinned, true);
    assert.deepEqual(card.tags, ['Balayı', 'Sadık']);
    assert.deepEqual(card.standing, { vipLevel: null, isProblem: false, isLoyal: true });
  });

  it('tanıma alanları: VIP, sorunlu işareti sebebiyle, ülke, dil, üyelik; süzgeç ve arama işaretleri gösterir', async () => {
    const parse = (body) => contracts.guestCardUpdateSchema.parse(body);
    const guest = await seedGuest({ firstName: 'Olga', lastName: 'Petrova' });
    await seedGuest({ firstName: 'Sıradan', lastName: 'Misafir' });
    await as(DESK, () =>
      crm.updateGuestCard(hotelId, guest.id, parse({
        vipLevel: 1,
        residenceCountry: 'ae',
        language: 'ru',
        memberships: [{ program: 'Hilton Honors', number: 'HH 123' }],
        problem: { reason: 'Odada sigara içti' },
      })),
    );
    let card = await crm.getGuestCard(hotelId, guest.id);
    assert.deepEqual([card.vipLevel, card.residenceCountry, card.language, card.memberships], [1, 'AE', 'ru', [{ program: 'Hilton Honors', number: 'HH 123' }]]);
    assert.deepEqual([card.problem.reason, card.problem.by], ['Odada sigara içti', DESK]);
    assert.deepEqual(card.standing, { vipLevel: 1, isProblem: true, isLoyal: false });

    // Sebep düzeltilince işareti koyan ve tarihi değişmez.
    const markedAt = card.problem.at;
    await as('mudur@test.local', () => crm.updateGuestCard(hotelId, guest.id, parse({ problem: { reason: 'Odada sigara içti, 2 kez' } })));
    card = await crm.getGuestCard(hotelId, guest.id);
    assert.deepEqual([card.problem.reason, card.problem.by, card.problem.at], ['Odada sigara içti, 2 kez', DESK, markedAt]);

    const names = async (query) => (await crm.listGuests(hotelId, { page: 1, pageSize: 20, ...query })).items.map((row) => row.firstName);
    assert.deepEqual(await names({ standing: 'VIP' }), ['Olga']);
    assert.deepEqual(await names({ standing: 'PROBLEM' }), ['Olga']);
    assert.deepEqual(await names({ standing: 'LOYAL' }), []);
    const [found] = await crm.searchGuestCards(hotelId, 'Petrova');
    assert.deepEqual([found.standing.vipLevel, found.standing.isProblem, found.problemReason, found.language], [1, true, 'Odada sigara içti, 2 kez', 'ru']);

    // İşaret kalkınca sebep de silinir; izde kalır.
    await as(DESK, () => crm.updateGuestCard(hotelId, guest.id, parse({ problem: null, vipLevel: null })));
    card = await crm.getGuestCard(hotelId, guest.id);
    assert.deepEqual([card.problem, card.standing], [null, { vipLevel: null, isProblem: false, isLoyal: false }]);
    // VIP ve sorunlu artık etiket değildir.
    assert.throws(() => parse({ tags: ['vip'] }), /VIP etiketle değil/);
  });

  it('belgesi olmayan kartta yalnız uyruk değişir; belgesi olanda uyruk numarayla çelişemez', async () => {
    const parse = (body) => contracts.guestCardUpdateSchema.parse(body);
    const guest = await seedGuest({ firstName: 'Jan', lastName: 'Visser' });
    await as(DESK, () => crm.updateGuestCard(hotelId, guest.id, parse({ idType: null, idNumber: null, nationality: 'NL', birthDate: null })));
    let card = await crm.getGuestCard(hotelId, guest.id);
    assert.deepEqual([card.nationality, card.idType, card.idNumber], ['NL', null, null]);

    // Kimlik kartı numarası Türk vatandaşında sağlamalıdır: uyruk tek başına TR yapılırsa kart geçersiz kalırdı.
    await as(DESK, () => crm.updateGuestCard(hotelId, guest.id, parse({ idType: 'NATIONAL_ID', idNumber: 'NLD123456', nationality: 'NL' })));
    await assert.rejects(() => as(DESK, () => crm.updateGuestCard(hotelId, guest.id, parse({ nationality: 'TR' }))), /TC kimlik numarası geçersiz/);
    await assert.rejects(() => as(DESK, () => crm.updateGuestCard(hotelId, guest.id, parse({ nationality: null }))), /uyruk boş bırakılamaz/);
    await as(DESK, () => crm.updateGuestCard(hotelId, guest.id, parse({ nationality: 'BE' })));
    card = await crm.getGuestCard(hotelId, guest.id);
    assert.deepEqual([card.nationality, card.idType], ['BE', 'NATIONAL_ID']);
  });

  it('birleştirme: üst VIP seviyesi, sorunlu işareti ve üyelikler kaybolmaz; boş alan kaynaktan dolar', async () => {
    const target = await seedGuest({ firstName: 'Ada', lastName: 'Öz', vipLevel: 3, language: 'tr', memberships: [{ program: 'Honors', number: 'HH-1' }] });
    const source = await seedGuest({
      firstName: 'Ada', lastName: 'Öz', vipLevel: 1, language: 'en', residenceCountry: 'DE',
      memberships: [{ program: 'honors', number: 'HH 1' }, { program: 'Miles&Smiles', number: 'TK9' }],
      problemAt: new Date(), problemBy: DESK, problemReason: 'Ödeme yapmadan ayrıldı',
    });
    const merged = await as(DESK, () => crm.mergeGuests(hotelId, { sourceId: source.id, targetId: target.id, keep: { firstName: 'Ada', lastName: 'Öz' } }));
    assert.deepEqual([merged.vipLevel, merged.language, merged.residenceCountry], [1, 'tr', 'DE']);
    assert.deepEqual(merged.memberships, [{ program: 'Honors', number: 'HH-1' }, { program: 'Miles&Smiles', number: 'TK9' }]);
    assert.equal(merged.problem.reason, 'Ödeme yapmadan ayrıldı');
  });

  it('mergeGuests: kaynağın kayıtları hedefe taşınır, etiketler birleşir, kaynak silinir', async () => {
    const target = await seedGuest({ firstName: 'Mehmet', lastName: 'Kaya', phone: '+905551112233', tags: ['Balayı'] });
    const source = await seedGuest({ firstName: 'Mehmet', lastName: 'Kaya', email: 'mehmet@example.com', tags: ['Sadık'] });
    const tStay = await seedStay(target.id, { offset: -10 });
    const sStay = await seedStay(source.id, { offset: -4 });
    await as(DESK, () => crm.addPreference(hotelId, source.id, { category: 'PILLOW', value: 'Sert yastık' }));
    await as(DESK, () => crm.addNote(hotelId, source.id, { body: 'Erken giriş istedi' }));
    // Satış adayı (modül 36) da kaynağa bağlı: birleştirmede taşınmalı (eskiden silinen kartta kalıyordu).
    const lead = await db.lead.create({ data: { hotelId, name: 'Mehmet Kaya', phone: '+905551112244', guestId: source.id, createdBy: DESK } });
    // "Kimlikten okundu" (modül 59): kaynağın okunmuş kimliği seçilirse işareti de gelir.
    await db.guest.update({ where: { id: source.id }, data: { idType: 'PASSPORT', idNumber: 'U1234567', nationality: 'DE', idReadAt: new Date(), idReadBy: DESK, idReadVia: 'STAFF_SCAN' } });

    const merged = await as(DESK, () =>
      crm.mergeGuests(hotelId, {
        sourceId: source.id,
        targetId: target.id,
        keep: { firstName: 'Mehmet', lastName: 'Kaya', phone: '+905551112233', email: 'mehmet@example.com', idType: 'PASSPORT', idNumber: 'U1234567', nationality: 'DE' },
      }),
    );

    // Hedef: iki konaklama, birleşmiş etiket, kaynaktan taşınan tercih+not.
    assert.equal(merged.summary.stayCount, 2);
    assert.deepEqual(merged.tags.sort(), ['Balayı', 'Sadık']);
    assert.equal(merged.email, 'mehmet@example.com');
    assert.ok(merged.preferences.some((p) => p.value === 'Sert yastık'));
    assert.ok(merged.notes.some((n) => n.body === 'Erken giriş istedi'));

    // Kaynağın rezervasyonu ve folyosu hedefe taşındı.
    assert.equal((await db.reservation.findUnique({ where: { id: sStay.id } })).guestId, target.id);
    assert.equal((await db.folio.findFirst({ where: { reservationId: sStay.id } })).guestId, target.id);
    assert.equal((await db.lead.findUnique({ where: { id: lead.id } })).guestId, target.id);
    const kept = await db.guest.findUnique({ where: { id: target.id } });
    assert.deepEqual([kept.idNumber, kept.idReadVia], ['U1234567', 'STAFF_SCAN']);
    // Kaynak kart silindi.
    assert.ok((await db.guest.findUnique({ where: { id: source.id } })).deletedAt);
    // Hedefin kendi kaydı duruyor.
    assert.equal((await db.reservation.findUnique({ where: { id: tStay.id } })).guestId, target.id);
  });

  it('bir kaydı kendisiyle birleştiremez', async () => {
    const guest = await seedGuest();
    await assert.rejects(as(DESK, () => crm.mergeGuests(hotelId, { sourceId: guest.id, targetId: guest.id })), (e) => e.code === 'VALIDATION');
  });

  /* ── İletişim, adresler, kontak kişi (107, paket C) ── */

  const ADDRESS = { kind: 'HOME', street: 'Gül Sokak 4', district: 'Çankaya', city: 'Ankara', country: 'TR' };
  /** Kartın iletişim bölümünü ekrandaki gibi kaydeder. @param {string} guestId @param {object} patch @param {string} [version] */
  async function saveContacts(guestId, patch, version) {
    const current = await crm.getGuestCard(hotelId, guestId);
    const body = contracts.guestContactsUpdateSchema.parse({
      expectedUpdatedAt: version ?? current.updatedAt, phone: current.phone, email: current.email, phones: current.phones, emails: current.emails, addresses: current.addresses,
      isContactPerson: current.isContactPerson, company: current.company, jobTitle: current.jobTitle, ...patch,
    });
    await as(DESK, () => contacts.updateGuestContacts(hotelId, guestId, body));
    return crm.getGuestCard(hotelId, guestId);
  }

  it('adresler sırasıyla saklanır, sıra değişince kimlikleri korunur; ek telefon ve e-posta aramada kartı bulur', async () => {
    const guest = await seedGuest({ phone: '+905551112233', email: 'mehmet@ornek.com' });
    const first = await saveContacts(guest.id, {
      phones: [{ value: '0532 444 55 66', label: 'Eşi' }],
      emails: [{ value: 'Muhasebe@Firma.com', label: null }],
      addresses: [ADDRESS, { ...ADDRESS, kind: 'BILLING', companyName: 'Demir A.Ş.', taxOffice: 'Osmangazi', taxNumber: '1234567890', city: 'Bursa' }],
    });
    assert.deepEqual(first.addresses.map((row) => row.kind), ['HOME', 'BILLING']);
    assert.deepEqual(first.emails, [{ value: 'muhasebe@firma.com', label: null }]);
    assert.equal(first.phones[0].label, 'Eşi');

    const swapped = await saveContacts(guest.id, { addresses: [...first.addresses].reverse() });
    assert.deepEqual(swapped.addresses.map((row) => row.id), [...first.addresses].reverse().map((row) => row.id));

    // Uluslararası yazılışla da, ek e-postayla da aynı kart; kart iki kez dönmez.
    const byPhone = await lookup.findGuestsByContact(db, hotelId, { phone: '+90 532 444 55 66' }, '90');
    assert.deepEqual(byPhone.map((row) => row.id), [guest.id]);
    assert.equal(byPhone[0].phone, '+905551112233');
    assert.deepEqual((await lookup.findGuestsByContact(db, hotelId, { email: 'MUHASEBE@firma.com' }, '90')).map((row) => row.id), [guest.id]);
  });

  it('tekrar eden numara ve eski sürüm reddedilir, listeye dokunulmaz; başka misafirin adresi kopyalanamaz', async () => {
    const guest = await seedGuest({ phone: '+905551112233' });
    const saved = await saveContacts(guest.id, { addresses: [ADDRESS] });
    await assert.rejects(saveContacts(guest.id, { phones: [{ value: '0555 111 22 33' }] }), (error) => error.details?.field === 'phones.0.value' || error.fields?.['phones.0.value'] !== undefined || /zaten var/.test(error.message));
    await assert.rejects(saveContacts(guest.id, { addresses: [] }, guest.updatedAt.toISOString()), (error) => error.code === 'STALE_WRITE');
    assert.equal((await crm.getGuestCard(hotelId, guest.id)).addresses.length, 1);

    const other = await seedGuest({ firstName: 'Başka' });
    const copied = await saveContacts(other.id, { addresses: [{ ...ADDRESS, id: saved.addresses[0].id, street: 'Değişik 9' }] });
    assert.notEqual(copied.addresses[0].id, saved.addresses[0].id);
    assert.equal((await crm.getGuestCard(hotelId, guest.id)).addresses[0].street, 'Gül Sokak 4');
  });

  it('birleştirme: adresler hedefinkilerin ardına geçer; seçilmeyen telefon ek numara olarak kalır; kontak kişi işareti kaybolmaz', async () => {
    const target = await seedGuest({ phone: '+905551112233' });
    const source = await seedGuest({ phone: '+905551119999' });
    await saveContacts(target.id, { addresses: [ADDRESS] });
    await saveContacts(source.id, { addresses: [{ ...ADDRESS, kind: 'WORK', city: 'Bursa' }], phones: [{ value: '+905551112233', label: 'Eski' }], isContactPerson: true, company: 'Demir A.Ş.', jobTitle: 'Satın alma müdürü' });
    const merged = await as(DESK, () => crm.mergeGuests(hotelId, { sourceId: source.id, targetId: target.id, keep: { firstName: 'Mehmet', lastName: 'Kaya', phone: '+905551112233' } }));
    assert.deepEqual(merged.addresses.map((row) => row.city), ['Ankara', 'Bursa']);
    assert.deepEqual(merged.phones.map((row) => row.value), ['+905551119999']);
    assert.deepEqual([merged.isContactPerson, merged.company, merged.jobTitle], [true, 'Demir A.Ş.', 'Satın alma müdürü']);
  });

  it('kontak kişiler: misafir listesinde süzülür; satış listesinde konaklama sayısı ve açık fırsatıyla görünür', async () => {
    const guest = await seedGuest({ firstName: 'Selin', lastName: 'Ak' });
    await seedGuest({ firstName: 'Selin', lastName: 'Sıradan' });
    await seedStay(guest.id, { nights: 1 });
    await saveContacts(guest.id, { isContactPerson: true, company: 'Koç Holding', jobTitle: 'Etkinlik sorumlusu' });
    const lead = await db.lead.create({ data: { hotelId, name: 'Selin Ak', phone: '+905551112244', guestId: guest.id, createdBy: DESK } });
    const listed = await crm.listGuests(hotelId, contracts.guestListQuerySchema.parse({ standing: 'CONTACT_PERSON' }));
    assert.deepEqual(listed.items.map((row) => [row.id, row.company]), [[guest.id, 'Koç Holding']]);
    const page = await sales.listContactPersons(hotelId, contracts.contactPersonListQuerySchema.parse({ q: 'koç' }));
    assert.deepEqual(page.items.map((row) => [row.name, row.jobTitle, row.stayCount, row.openLead?.id]), [['Selin Ak', 'Etkinlik sorumlusu', 1, lead.id]]);
    assert.equal((await sales.listContactPersons(hotelId, contracts.contactPersonListQuerySchema.parse({ q: 'sıradan' }))).items.length, 0);
  });

  it('liste araması ada göre kartı özetiyle döndürür', async () => {
    const guest = await seedGuest({ firstName: 'Ayşe', lastName: 'Yılmaz' });
    await seedStay(guest.id, { nightly: '2000.00', nights: 1 });
    const result = await crm.listGuests(hotelId, { q: 'Ayşe Yılmaz' });
    assert.ok(result.items.some((g) => g.id === guest.id && g.totalSpend === '2000.00'));
  });
});
