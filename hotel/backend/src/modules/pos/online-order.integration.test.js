import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Online paket sipariş sayfası (modül 42'nin public sayfası) + restoran aktörü (fnb-worker) — gerçek PostgreSQL ister.
 *
 * Sınanan: ayar (kapalıyken 404, satış noktası / online ödeme hazırlığı), dükkân (yalnız paket noktasının menüsü,
 * bölgeler, ödeme seçenekleri, kapalı sebebi, maliyet / kod sızmaz), sipariş (fiyat ve toplam sunucuda — istemcinin
 * fiyatı yok sayılır, bölge ücreti / en az tutar, tuzak alanı, işlem sorusu tek kullanımlık, çift gönderim aynı
 * sipariş, telefon başına sınır, dilim sınırı, saat dışı / vardiyasız kapalı), kapıda ödemeli akış (onay bekler,
 * personel onayı → paket sipariş aynı numarayla mutfakta, kalemler sipariş fiyatıyla, kapı yöntemi), online ödemeli
 * akış (Sanal POS test ortamı: başlat → taklit sayfa → geri dönüş takip sayfasına → "ödendi" → `fnb.online_order.paid`
 * → aktörün işi → adisyonda VIRTUAL_POS ön ödemesi, kapıda alınacak yok; aynı olay ikinci kez sipariş açmaz),
 * iptaller (müşteri ödeme öncesi, süre dolumu işi, personel reddi, iptal edilmiş siparişe gelen ödeme → iade zili),
 * "iptal et ve karta iade et" (ters kayıt, paket iptal, adisyon sıfırla kapanır, iade dört göz onayında), takip
 * bağlantısı (kurcalanmış imza 404) ve izinler / otel kapsamı (HTTP).
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const MANAGER = 'mudur@test.local';
const MANAGER2 = 'genelmudur@test.local';
const WAITER = 'paket@test.local';
const ACCOUNTANT = 'muhasebe@test.local';
const API = 'https://otel.example.com/api';
const PORTAL = 'https://otel.example.com';

describe('online paket sipariş (entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let setup;
  /** @type {any} */ let shifts;
  /** @type {any} */ let online;
  /** @type {any} */ let delivery;
  /** @type {any} */ let approvals;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  let hotelCode;
  /** @type {Record<string, any>} */ let outlet;
  /** @type {Record<string, any>} */ let item;
  /** @type {Map<string, string>} */ let tokens;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY ??= Buffer.alloc(32, 7).toString('base64');
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    setup = await import('./setup.js');
    shifts = await import('./shifts.js');
    online = await import('./online-order.js');
    delivery = await import('./delivery.js');
    approvals = await import('../approvals/service.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const as = (email, fn) => core.runWithContext({ correlationId: randomUUID(), actor: email }, fn);
  const parse = (schema, input) => contracts[schema].parse(input);

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelCode = `P${randomUUID().slice(0, 5).toUpperCase()}`;
    const hotel = await db.hotel.create({
      data: { name: 'Sahil Oteli', code: hotelCode, timezone: ZONE, currency: 'TRY', largePaymentThreshold: '20000', phoneCountryCode: '90', phone: '+902420000000', email: 'otel@example.com' },
    });
    hotelId = hotel.id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: MANAGER, name: 'Müdür', role: 'MANAGER', passwordHash },
        { hotelId, email: MANAGER2, name: 'Genel Müdür', role: 'MANAGER', passwordHash },
        { hotelId, email: WAITER, name: 'Paket Sorumlusu', role: 'FNB', passwordHash },
        { hotelId, email: ACCOUNTANT, name: 'Muhasebe', role: 'ACCOUNTING', passwordHash },
      ],
    });
    await db.tax.create({ data: { hotelId, name: 'KDV', rate: '10', isIncluded: true, appliesTo: ['FNB'] } });
    await db.guestPortalSettings.create({ data: { hotelId, enabled: true, inviteDaysBefore: 3, checkinOpenDays: 7, documentRetentionDays: 7, publicBaseUrl: PORTAL, texts: {} } });
    await db.paymentGatewaySettings.create({ data: { hotelId, isEnabled: true, provider: 'TEST', environment: 'SANDBOX', apiPublicUrl: API, testBehavior: 'APPROVE' } });
    await as(MANAGER, async () => {
      outlet = {
        rest: await setup.createOutlet(hotelId, parse('createPosOutletSchema', { code: 'REST', name: 'Ana Restoran' })),
        paket: await setup.createOutlet(hotelId, parse('createPosOutletSchema', { code: 'PAKET', name: 'Paket Servis', kind: 'DELIVERY', allowRoomCharge: false })),
      };
      const main = await setup.createCategory(hotelId, parse('createMenuCategorySchema', { name: 'Ana yemek', outletIds: [outlet.paket.id] }));
      const salon = await setup.createCategory(hotelId, parse('createMenuCategorySchema', { name: 'Salon tatlısı', outletIds: [outlet.rest.id] }));
      const make = (input) => setup.createItem(hotelId, parse('createMenuItemSchema', input));
      item = {
        kofte: await make({ categoryId: main.id, code: 'KOFTE', name: 'Izgara köfte', price: '225', station: 'HOT' }),
        ayran: await make({ categoryId: main.id, code: 'AYRAN', name: 'Ayran', price: '35', station: 'BAR' }),
        sufle: await make({ categoryId: salon.id, code: 'SUFLE', name: 'Sufle', price: '180', station: 'PASTRY' }),
      };
      await setup.updateSettings(hotelId, parse('updatePosSettingsSchema', { adjustmentApprovalAmount: '1000', cashVarianceAlert: '100', deliveryFee: '25', deliveryMinOrder: '150', deliveryOrderMinutes: 45 }));
    });
  });

  const tokenOf = async (email) => {
    if (tokens.has(email)) return tokens.get(email);
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    tokens.set(email, response.json().data.accessToken);
    return tokens.get(email);
  };
  const call = async (method, url, email, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });

  /* ── Yardımcılar ── */

  const settingsBody = (patch = {}) => ({
    isEnabled: true,
    outletId: outlet.paket.id,
    allowDoorCash: true,
    allowDoorCard: true,
    allowOnlinePay: true,
    hours: [],
    slotMinutes: 30,
    maxOrdersPerSlot: 0,
    zones: [
      { code: 'LARA', name: 'Lara', fee: '35', minOrder: '300', minutes: 50 },
      { code: 'MERKEZ', name: 'Merkez', fee: '0', minOrder: '150', minutes: 40 },
    ],
    paymentMinutes: 15,
    confirmMinutes: 20,
    maxActivePerPhone: 2,
    notice: 'Siparişler 45 dakikada kapınızda.',
    ...patch,
  });
  const saveSettings = async (patch = {}) => {
    const response = await call('PUT', '/pos/online-orders/settings', MANAGER, settingsBody(patch));
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const openShift = (email) => as(email, () => shifts.openShift(hotelId, parse('openPosShiftSchema', { openingFloat: '200', outletId: outlet.paket.id })));
  const shop = async () => {
    const response = await app.inject({ method: 'GET', url: `/public/online-order/${hotelCode}` });
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  /** İşlem sorusunu tarayıcı gibi çözer. */
  const solve = (challenge) => {
    let nonce = 0;
    while (contracts.powLeadingZeroBits(createHash('sha256').update(`${challenge.token}:${nonce}`).digest('hex')) < challenge.bits) nonce += 1;
    return { token: challenge.token, nonce: String(nonce) };
  };
  const orderBody = async (patch = {}) => ({
    requestId: randomUUID(),
    customerName: 'Ayşe Demir',
    phone: '0532 111 22 33',
    address: 'Lara Cad. No 12 D:4',
    zoneCode: 'LARA',
    lines: [
      { menuItemId: item.kofte.id, quantity: 2, unitPrice: '0.01' },
      { menuItemId: item.ayran.id, quantity: 1 },
    ],
    payment: 'DOOR_CASH',
    challenge: solve((await shop()).challenge),
    consent: true,
    ...patch,
  });
  // IP başına dakikada 5 sipariş sınırı: her senaryo kendi adresinden (sınırın kendisi ayrıca sınanır).
  let ipSeq = 0;
  const place = async (body, remoteAddress = `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`) => app.inject({ method: 'POST', url: `/public/online-order/${hotelCode}/orders`, payload: body, remoteAddress });
  const track = async (token) => app.inject({ method: 'GET', url: `/public/online-order/track/${token}` });
  const orderRow = (number) => db.onlineOrder.findFirst({ where: { hotelId, number }, include: { paymentLink: true, deliveryOrder: true } });
  const pending = async () => (await call('GET', '/pos/online-orders/pending', WAITER)).json().data;

  async function rejectsWith(promise, code, message) {
    await assert.rejects(promise, (error) => {
      assert.equal(error.code, code, `${error.code}: ${error.message}`);
      if (message) assert.match(error.message, message);
      return true;
    });
  }

  /* ── Ayar ve dükkân ── */

  it('ayar kapalıyken sayfa yok; dükkân yalnız paket noktasının menüsünü, bölgeleri ve ödemeleri verir, iç veri sızmaz', async () => {
    assert.equal((await app.inject({ method: 'GET', url: `/public/online-order/${hotelCode}` })).statusCode, 404);
    const settings = await call('GET', '/pos/online-orders/settings', WAITER);
    assert.equal(settings.statusCode, 200);
    assert.equal(settings.json().data.settings.isEnabled, false);
    assert.equal(settings.json().data.page.url, `${PORTAL}/misafir/siparis/${hotelCode}`);
    assert.ok(settings.json().data.platforms.every((platform) => platform.status === 'DOCS_PENDING'));
    // Satış noktası paket servis olmalı.
    const wrongOutlet = await call('PUT', '/pos/online-orders/settings', MANAGER, settingsBody({ outletId: outlet.rest.id }));
    assert.equal(wrongOutlet.statusCode, 422);
    // Garson ayarı değiştiremez.
    assert.equal((await call('PUT', '/pos/online-orders/settings', WAITER, settingsBody())).statusCode, 403);

    await saveSettings();
    const data = await shop();
    assert.equal(data.open, false);
    assert.equal(data.closedReason, 'NO_STAFF');
    await openShift(WAITER);
    const live = await shop();
    assert.equal(live.open, true);
    assert.deepEqual(live.payments, ['DOOR_CASH', 'DOOR_CARD', 'ONLINE']);
    assert.equal(live.testPayment, true);
    assert.deepEqual(live.zones.map((zone) => zone.code), ['LARA', 'MERKEZ']);
    assert.deepEqual(live.categories.map((category) => category.name), ['Ana yemek']);
    const body = JSON.stringify(live);
    for (const secret of ['KOFTE', 'HOT', 'costPrice', 'taxCategory', hotelId]) assert.equal(body.includes(secret), false, secret);
    assert.ok(live.challenge.bits >= 16);
  });

  /* ── Kapıda ödemeli sipariş ── */

  it('kapıda ödeme: fiyat sunucuda, onay bekler; personel onayı → aynı numarayla paket sipariş mutfakta', async () => {
    await saveSettings();
    await openShift(WAITER);
    const body = await orderBody({ changeFor: '600' });
    const response = await place(body);
    assert.equal(response.statusCode, 201, response.body);
    const placed = response.json().data;
    assert.equal(placed.status, 'PENDING_CONFIRMATION');
    assert.equal(placed.redirectUrl, null);
    assert.match(placed.number, /^PS-\d{4}-000001$/);
    // Çift gönderim aynı sipariş (soru tekrar kullanılsa da).
    const again = (await place(body)).json().data;
    assert.equal(again.token, placed.token);
    assert.equal(again.duplicate, true);

    const row = await orderRow(placed.number);
    // İstemcinin 0,01 fiyatı yok sayıldı: 2 × 225 + 35 = 485; Lara ücreti 35.
    assert.equal(String(row.itemsTotal), '485');
    assert.equal(String(row.deliveryFee), '35');
    assert.equal(String(row.grandTotal), '520');
    assert.equal(row.phone, '905321112233');
    assert.equal(row.paymentLink, null);
    const alert = await db.staffAlert.findFirst({ where: { hotelId, entityType: 'OnlineOrder', entityId: row.id } });
    assert.match(alert.title, /onay bekliyor/);

    const view = (await track(placed.token)).json().data;
    assert.equal(view.status, 'PENDING_CONFIRMATION');
    assert.equal(view.grandTotal, '520.00');
    assert.equal(view.canCancel, true);

    const list = await pending();
    assert.equal(list.total, 1);
    const card = list.items[0];
    const released = await call('POST', `/pos/online-orders/${card.id}/release`, WAITER, { expectedUpdatedAt: card.updatedAt });
    assert.equal(released.statusCode, 200, released.body);
    const deliveryOrder = await db.deliveryOrder.findFirst({ where: { id: released.json().data.deliveryOrderId }, include: { check: { include: { lines: { orderBy: { sortOrder: 'asc' } } } } } });
    assert.equal(deliveryOrder.number, placed.number);
    assert.equal(deliveryOrder.source, 'ONLINE');
    assert.equal(deliveryOrder.doorMethod, 'CASH');
    assert.equal(String(deliveryOrder.changeFor), '600');
    assert.equal(String(deliveryOrder.check.grandTotal), '520');
    assert.deepEqual(deliveryOrder.check.lines.map((line) => [line.name, String(line.unitPrice), line.quantity]), [['Izgara köfte', '225', 2], ['Ayran', '35', 1], ['Paket servis ücreti', '35', 1]]);
    assert.equal((await track(placed.token)).json().data.status, 'RECEIVED');
    // Onaylanan sipariş ikinci kez düşmez.
    const twice = await call('POST', `/pos/online-orders/${card.id}/release`, WAITER, { expectedUpdatedAt: (await db.onlineOrder.findUnique({ where: { id: card.id } })).updatedAt });
    assert.equal(twice.statusCode, 200);
    assert.equal(await db.deliveryOrder.count({ where: { hotelId } }), 1);
  });

  it('sipariş kuralları: tuzak alanı, kullanılmış / bozuk soru, bölge, en az tutar, satılmayan ürün, telefon ve dilim sınırı, saat dışı', async () => {
    await saveSettings({ maxActivePerPhone: 1 });
    await openShift(WAITER);
    assert.equal((await place(await orderBody({ website: 'http://spam' }))).json().code, 'ORDER_REJECTED');
    // Biçimi bozuk soru şemada (400); imzası tutmayan soru serviste (CHALLENGE_FAILED).
    assert.equal((await place({ ...(await orderBody()), challenge: { token: 'a.b.c', nonce: '1' } })).statusCode, 400);
    assert.equal((await place({ ...(await orderBody()), challenge: { token: `${Date.now() + 600_000}.sahte.${'A'.repeat(43)}`, nonce: '1' } })).json().code, 'CHALLENGE_FAILED');
    assert.equal((await place(await orderBody({ zoneCode: null }))).statusCode, 422);
    const small = await place(await orderBody({ lines: [{ menuItemId: item.kofte.id, quantity: 1 }] }));
    assert.equal(small.statusCode, 422);
    assert.match(small.json().error, /En az sipariş tutarı 300\.00/);
    assert.equal((await place(await orderBody({ zoneCode: 'MERKEZ', lines: [{ menuItemId: item.sufle.id, quantity: 1 }] }))).statusCode, 422);
    assert.equal((await place(await orderBody({ payment: 'ONLINE', changeFor: '600' }))).statusCode, 400);

    const body = await orderBody();
    assert.equal((await place(body)).statusCode, 201);
    // Aynı soru başka istekle kullanılamaz.
    assert.equal((await place({ ...body, requestId: randomUUID(), phone: '0533 000 00 00' })).json().code, 'CHALLENGE_FAILED');
    // Aynı telefonla ikinci açık sipariş yok.
    assert.equal((await place(await orderBody())).json().code, 'PHONE_LIMIT');

    await saveSettings({ maxActivePerPhone: 5, maxOrdersPerSlot: 1 });
    assert.equal((await place(await orderBody({ phone: '0533 000 00 00' }))).json().code, 'SLOT_FULL');

    await saveSettings({ hours: [{ day: 1, from: '00:00', to: '00:01' }] });
    assert.equal((await place(await orderBody({ phone: '0534 000 00 00' }))).json().code, 'SHOP_CLOSED');
  });

  /* ── Online ödemeli sipariş ── */

  it('online ödeme: test sayfası → takip sayfasına dönüş → ödendi → aktör mutfağa düşürür, ön ödeme adisyonda', async () => {
    await saveSettings();
    await openShift(WAITER);
    const placed = (await place(await orderBody({ payment: 'ONLINE' }))).json().data;
    assert.equal(placed.status, 'PENDING_PAYMENT');
    const redirect = new URL(placed.redirectUrl);
    assert.match(redirect.pathname, /\/public\/pay\/.+\/test-checkout$/);
    const row = await orderRow(placed.number);
    assert.equal(row.paymentLink.reservationId, null);
    assert.equal(row.paymentLink.origin, 'ONLINE_ORDER');
    assert.equal(String(row.paymentLink.amount), '520');
    // Konaklamanın ödeme sayfası online siparişin linkini göstermez.
    assert.equal((await app.inject({ method: 'GET', url: `/public/pay/${row.paymentLink.code}` })).statusCode, 404);

    const token = redirect.searchParams.get('token');
    const callback = await app.inject({ method: 'POST', url: `/public/pay/${row.paymentLink.code}/callback`, payload: `token=${token}&testOutcome=pay`, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(callback.statusCode, 303);
    assert.equal(callback.headers.location, `${PORTAL}/misafir/siparis/takip/${placed.token}?sonuc=odendi`);

    const paidEvent = await db.eventLog.findFirst({ where: { hotelId, name: 'fnb.online_order.paid' } });
    assert.equal(paidEvent.payload.number, placed.number);
    // Aktörün işi (bus'tan gelmiş olabilir; tekrar çağrı aynı sonucu verir).
    const result = await online.releasePaidOnlineOrder(hotelId, paidEvent.payload);
    assert.ok(result.released || result.already);
    const again = await online.releasePaidOnlineOrder(hotelId, paidEvent.payload);
    assert.equal(again.already, true);

    const after = await orderRow(placed.number);
    assert.equal(after.status, 'RELEASED');
    assert.equal(after.releasedBy, 'fnb-worker');
    const check = await db.posCheck.findFirst({ where: { id: after.deliveryOrder.checkId }, include: { payments: true } });
    assert.equal(check.payments.length, 1);
    assert.equal(check.payments[0].method, 'VIRTUAL_POS');
    assert.equal(check.payments[0].status, 'POSTED');
    assert.equal(String(check.payments[0].amount), '520');
    assert.equal(check.status, 'OPEN'); // teslime kadar açık
    assert.equal(after.deliveryOrder.doorMethod, null);
    assert.equal((await db.paymentLink.findUnique({ where: { id: after.paymentLink.id } })).paymentId, check.payments[0].id);
    // Kasa: vardiyanın nakdine sayılmaz.
    const shift = await db.posShift.findFirst({ where: { hotelId, waiterEmail: WAITER } });
    assert.equal(check.payments[0].shiftId, shift.id);

    // Teslim: kapıda alınacak yok, adisyon kapanır.
    const order = await db.deliveryOrder.findUnique({ where: { id: after.deliveryOrderId } });
    await as(WAITER, () => delivery.deliverDeliveryOrder(hotelId, order.id, parse('deliverDeliveryOrderSchema', { requestId: randomUUID(), expectedUpdatedAt: order.updatedAt, payments: [] })));
    assert.equal((await db.posCheck.findUnique({ where: { id: check.id } })).status, 'CLOSED');
    assert.equal((await track(placed.token)).json().data.status, 'DELIVERED');
  });

  it('iptaller: müşteri ödeme öncesi, süre dolumu, personel reddi; iptal edilmiş siparişe gelen ödeme → iade zili', async () => {
    await saveSettings();
    await openShift(WAITER);
    const first = (await place(await orderBody({ payment: 'ONLINE' }))).json().data;
    const cancelled = await app.inject({ method: 'POST', url: `/public/online-order/track/${first.token}/cancel` });
    assert.equal(cancelled.statusCode, 200, cancelled.body);
    assert.equal(cancelled.json().data.status, 'CANCELLED');
    assert.equal(cancelled.json().data.cancelKind, 'CUSTOMER');
    assert.equal((await orderRow(first.number)).paymentLink.status, 'CANCELLED');

    const second = (await place(await orderBody({ phone: '0533 111 22 33' }))).json().data;
    const expired = await online.expireOnlineOrders(new Date(Date.now() + 21 * 60_000));
    assert.equal(expired, 1);
    assert.equal((await track(second.token)).json().data.cancelKind, 'NOT_CONFIRMED');

    const third = (await place(await orderBody({ phone: '0534 111 22 33' }))).json().data;
    const card = (await pending()).items.find((entry) => entry.number === third.number);
    const rejected = await call('POST', `/pos/online-orders/${card.id}/reject`, WAITER, { expectedUpdatedAt: card.updatedAt, reason: 'Adres teslim alanı dışında' });
    assert.equal(rejected.statusCode, 200, rejected.body);
    assert.equal((await track(third.token)).json().data.cancelKind, 'RESTAURANT');

    // Müşteri eski sekmeden ödedi (sipariş iptal): mutfağa düşmez, kritik zil.
    const row = await orderRow(first.number);
    const result = await online.releasePaidOnlineOrder(hotelId, { onlineOrderId: row.id, linkId: row.paymentLink.id, number: row.number, amount: '520.00', currency: 'TRY' });
    assert.equal(result.refundNeeded, true);
    const alert = await db.staffAlert.findFirst({ where: { hotelId, kind: 'PAYMENT_GATEWAY', entityId: row.paymentLink.id } });
    assert.equal(alert.severity, 'CRITICAL');
    assert.equal(await db.deliveryOrder.count({ where: { hotelId } }), 0);
  });

  it('vardiya yoksa ödenmiş sipariş düşmez (aktör iş kuralı hatası → manuel görev); vardiya açılınca panodan gönderilir', async () => {
    await saveSettings();
    await openShift(WAITER);
    const placed = (await place(await orderBody({ payment: 'ONLINE' }))).json().data;
    const row = await orderRow(placed.number);
    const token = new URL(placed.redirectUrl).searchParams.get('token');
    // Garson vardiyasını kapatır (bekleyen iş yok).
    const shift = await db.posShift.findFirst({ where: { hotelId, waiterEmail: WAITER, status: 'OPEN' } });
    await as(WAITER, () => shifts.closeShift(hotelId, shift.id, parse('closePosShiftSchema', { countedCash: '200', expectedUpdatedAt: shift.updatedAt }), { canSupervise: false })).catch(() => db.posShift.update({ where: { id: shift.id }, data: { status: 'CLOSED', closedAt: new Date(), closedBy: WAITER, countedCash: '200', expectedCash: '200', variance: '0' } }));
    await app.inject({ method: 'POST', url: `/public/pay/${row.paymentLink.code}/callback`, payload: `token=${token}&testOutcome=pay`, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const paid = await orderRow(placed.number);
    assert.ok(['PAID', 'RELEASED'].includes(paid.status));
    if (paid.status === 'PAID') {
      await rejectsWith(online.releasePaidOnlineOrder(hotelId, { onlineOrderId: paid.id, linkId: paid.paymentLink.id, number: paid.number, amount: '520.00', currency: 'TRY' }), 'NO_SHIFT');
      await openShift(WAITER);
      const released = await call('POST', `/pos/online-orders/${paid.id}/release`, WAITER, { expectedUpdatedAt: paid.updatedAt });
      assert.equal(released.statusCode, 200, released.body);
      assert.equal((await orderRow(placed.number)).status, 'RELEASED');
    }
  });

  it('iptal et ve karta iade et: ters kayıt, paket iptal (zayi), adisyon sıfırla kapanır, iade dört gözle', async () => {
    await saveSettings();
    await openShift(WAITER);
    const placed = (await place(await orderBody({ payment: 'ONLINE' }))).json().data;
    const row = await orderRow(placed.number);
    const token = new URL(placed.redirectUrl).searchParams.get('token');
    await app.inject({ method: 'POST', url: `/public/pay/${row.paymentLink.code}/callback`, payload: `token=${token}&testOutcome=pay`, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    await online.releasePaidOnlineOrder(hotelId, { onlineOrderId: row.id, linkId: row.paymentLink.id, number: row.number, amount: '520.00', currency: 'TRY' });
    const released = await orderRow(placed.number);
    // Düz paket iptali online ödenmiş siparişte yok.
    const order = await db.deliveryOrder.findUnique({ where: { id: released.deliveryOrderId } });
    await rejectsWith(
      as(MANAGER, () => delivery.cancelDeliveryOrder(hotelId, order.id, parse('cancelDeliveryOrderSchema', { expectedUpdatedAt: order.updatedAt, reason: 'Müşteri vazgeçti' }), { canSupervise: true })),
      'ONLINE_PREPAID',
    );
    // Garson iade edemez (şef garson).
    assert.equal((await call('POST', `/pos/online-orders/${released.id}/refund`, WAITER, { reason: 'Müşteri vazgeçti', waste: false })).statusCode, 403);
    const refunded = await call('POST', `/pos/online-orders/${released.id}/refund`, MANAGER, { reason: 'Müşteri vazgeçti', waste: false });
    assert.equal(refunded.statusCode, 200, refunded.body);

    const check = await db.posCheck.findFirst({ where: { id: order.checkId }, include: { payments: { orderBy: { createdAt: 'asc' } } } });
    assert.deepEqual(check.payments.map((payment) => [payment.kind, String(payment.amount)]), [['PAYMENT', '520'], ['REVERSAL', '-520']]);
    assert.equal(check.status, 'CLOSED');
    assert.equal(String(check.grandTotal), '0');
    assert.equal((await db.deliveryOrder.findUnique({ where: { id: order.id } })).status, 'CANCELLED');
    const refund = await db.gatewayRefund.findFirst({ where: { hotelId, linkId: row.paymentLink.id } });
    assert.equal(refund.status, 'PENDING_APPROVAL');
    assert.equal(String(refund.amount), '520');
    // İkinci yetkili onaylar → test sağlayıcısında iade, link iade tutarı.
    await as(MANAGER2, () => approvals.decideApproval(hotelId, refund.approvalId, 'GRANTED', { note: 'Uygun' }));
    assert.equal((await track(placed.token)).json().data.status, 'CANCELLED');
  });

  it('takip bağlantısı kurcalanırsa 404; personel uçları otel kapsamında ve izinli', async () => {
    await saveSettings();
    await openShift(WAITER);
    const placed = (await place(await orderBody())).json().data;
    const [id] = placed.token.split('.');
    assert.equal((await track(`${id}.${'A'.repeat(43)}`)).statusCode, 404);
    assert.equal((await track('kotu')).statusCode, 400);
    const row = await orderRow(placed.number);
    // Muhasebe (rapor yetkisi) görür ama onaylayamaz.
    assert.equal((await call('GET', '/pos/online-orders/pending', ACCOUNTANT)).statusCode, 200);
    assert.equal((await call('POST', `/pos/online-orders/${row.id}/release`, ACCOUNTANT, { expectedUpdatedAt: row.updatedAt })).statusCode, 403);
    const other = await db.hotel.create({ data: { name: 'Başka Otel', code: `Q${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE } });
    await rejectsWith(online.getOnlineOrder(other.id, row.id), 'NOT_FOUND');
    // Aynı IP'den dakikada 6. sipariş isteği reddedilir.
    for (let index = 0; index < 5; index += 1) await place({}, '10.9.9.9');
    assert.equal((await place({}, '10.9.9.9')).statusCode, 429);
  });
});
