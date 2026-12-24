import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Self-servis demo (modül 105) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: işlem sorusu + tuzak alan + IP sınırı + aynı e-posta; doğrulama bağlantısı tek kullanımlık; demo otelinin kurulumu
 * (şablon, oda sayısı, modüller, yönetici, örnek rezervasyon, olay); dış bağlantı ayarlarının kilidi ve lisanssız modül;
 * süre bitince giriş / istek kapanır; hatırlatma / süre sonu / temizlik (idempotent); satış ekibi: uzat, kapat, kalıcıya
 * çevir, satış kaydı, bağlantıyı yeniden üret.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const DAY = 24 * 60 * 60 * 1000;
const PLATFORM = { email: 'ekip@flexai.test', password: 'platform-parola-12345' };

describe('self-servis demo (modül 105, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let contracts;
  /** @type {any} */ let service;
  /** @type {any} */ let lifecycle;
  /** @type {any} */ let mailer;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Array<{ to: string, subject: string, text: string }>} */ let mails;
  let ipCounter;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.DEMO_RATE_LIMIT_MAX = '10000';
    process.env.PLATFORM_LOGIN_RATE_LIMIT_MAX = '10000';
    process.env.PUBLIC_WEB_URL = 'https://site.test';
    process.env.PANEL_URL = 'https://panel.test';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    contracts = await import('@hotelos/hotel-contracts');
    service = await import('./service.js');
    lifecycle = await import('./lifecycle.js');
    mailer = await import('./mailer.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    mailer?.setPlatformMailer(null);
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    mails = [];
    ipCounter = 0;
    mailer.setPlatformMailer(async (message) => {
      mails.push(message);
      return 'SENT';
    });
    await db.platformUser.create({ data: { email: PLATFORM.email, name: 'Ekip', passwordHash: await (await import('bcryptjs')).default.hash(PLATFORM.password, 4) } });
  });

  const body = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };
  const freshIp = () => `10.20.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

  /** İşlem sorusunu çözer (tarayıcıdaki iş kanıtının aynısı). */
  async function solve() {
    const challenge = body(await app.inject({ method: 'GET', url: '/demo/challenge' }));
    for (let nonce = 0; ; nonce += 1) {
      const digest = createHash('sha256').update(`${challenge.token}:${nonce}`).digest('hex');
      if (contracts.powLeadingZeroBits(digest) >= challenge.bits) return { token: challenge.token, nonce: String(nonce) };
    }
  }
  const payload = async (patch = {}) => ({
    name: 'Ali Veli', email: `ali-${randomUUID().slice(0, 6)}@otel.test`, phone: '+90 532 000 00 00', hotelName: 'Deniz Butik Otel',
    templateKey: 'BOUTIQUE', roomsBand: '11-30', challenge: await solve(), kvkk: true, ...patch,
  });
  const requestDemo = async (patch = {}, ip = freshIp()) => app.inject({ method: 'POST', url: '/demo/requests', payload: await payload(patch), remoteAddress: ip });
  /** Posta arka planda gönderilir: durum satırı `PENDING`ten çıkana kadar bekler. */
  async function settledRequest(email) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const row = await db.demoRequest.findFirst({ where: { email } });
      if (row && row.mailStatus !== 'PENDING') return row;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return db.demoRequest.findFirst({ where: { email } });
  }
  const tokenFrom = (mail) => /token=([A-Za-z0-9_-]+)/.exec(mail.text)[1];
  const verify = (token) => app.inject({ method: 'POST', url: '/demo/verify', payload: { token } });

  /** Talep + doğrulama; sonuç yanıtı ve talep satırı. */
  async function provision(patch = {}) {
    const input = await payload(patch);
    body(await app.inject({ method: 'POST', url: '/demo/requests', payload: input, remoteAddress: freshIp() }), 202);
    const mail = mails.at(-1);
    const result = body(await verify(tokenFrom(mail)));
    const request = await db.demoRequest.findFirst({ where: { email: input.email } });
    return { input, result, request };
  }

  const platformToken = async () => {
    const response = await app.inject({ method: 'POST', url: '/platform/auth/login', payload: PLATFORM });
    return body(response).accessToken;
  };
  const platformCall = async (method, url, data) =>
    app.inject({ method, url, payload: data, headers: { authorization: `Bearer ${await platformToken()}` } });
  const login = (email, password) => app.inject({ method: 'POST', url: '/auth/login', payload: { email, password } });

  describe('talep', () => {
    it('geçerli talep kayıt açar, doğrulama e-postası gönderir, belirteç yalnız özet olarak saklanır', async () => {
      const input = await payload();
      body(await app.inject({ method: 'POST', url: '/demo/requests', payload: input, remoteAddress: freshIp() }), 202);
      const row = await settledRequest(input.email);
      assert.equal(row.status, 'PENDING_VERIFICATION');
      assert.equal(row.mailStatus, 'SENT');
      assert.equal(mails.length, 1);
      assert.match(mails[0].text, /^.*https:\/\/site\.test\/demo\/dogrula#token=/ms);
      assert.equal(row.verifyTokenHash, createHash('sha256').update(tokenFrom(mails[0])).digest('hex'));
      assert.equal(await db.hotel.count({ where: { isDemo: true } }), 0, 'doğrulanmadan otel açılmaz');
    });

    it('KVKK onayı olmayan ya da bozuk istek 400 (şema)', async () => {
      assert.equal((await requestDemo({ kvkk: false })).statusCode, 400);
      assert.equal((await requestDemo({ email: 'yanlis' })).statusCode, 400);
      assert.equal(await db.demoRequest.count(), 0);
    });

    it('tuzak alan dolu istek kabul edilmiş gibi görünür ama kayıt ve posta olmaz', async () => {
      body(await requestDemo({ website: 'http://spam.test' }), 202);
      assert.equal(await db.demoRequest.count(), 0);
      assert.equal(mails.length, 0);
    });

    it('yanlış ya da tekrar kullanılan işlem sorusu reddedilir', async () => {
      const bad = await requestDemo({ challenge: { token: 'x'.repeat(30), nonce: '1' } });
      assert.equal(bad.statusCode, 422);
      assert.equal(bad.json().code, 'CHALLENGE_FAILED');
      const challenge = await solve();
      const first = await app.inject({ method: 'POST', url: '/demo/requests', payload: await payload({ challenge }), remoteAddress: freshIp() });
      assert.equal(first.statusCode, 202);
      const replay = await app.inject({ method: 'POST', url: '/demo/requests', payload: await payload({ challenge }), remoteAddress: freshIp() });
      assert.equal(replay.statusCode, 422, 'aynı soru ikinci kez geçmez');
    });

    it('aynı IP aynı anda en çok 2 açık / bekleyen demo tutar (429)', async () => {
      const ip = freshIp();
      for (let index = 0; index < 2; index += 1) body(await requestDemo({}, ip), 202);
      const third = await requestDemo({}, ip);
      assert.equal(third.statusCode, 429);
      assert.equal(await db.demoRequest.count({ where: { ip } }), 2);
    });

    it('x-actor başlığını değiştirmek hız sınırını sıfırlamaz', async () => {
      const previous = process.env.DEMO_RATE_LIMIT_MAX;
      process.env.DEMO_RATE_LIMIT_MAX = '5';
      try {
        let blocked = 0;
        for (let index = 0; index < 14; index += 1) {
          const response = await app.inject({ method: 'GET', url: '/demo/challenge', headers: { 'x-actor': `bot-${index}` }, remoteAddress: '10.99.0.1' });
          if (response.statusCode === 429) blocked += 1;
        }
        assert.ok(blocked >= 8, `her istekte farklı x-actor gönderen istemci sınırlanır (engellenen: ${blocked})`);
      } finally {
        process.env.DEMO_RATE_LIMIT_MAX = previous;
      }
    });

    it('ad alanına satır sonu konan talep reddedilir (e-posta gövdesine metin sokulamaz)', async () => {
      assert.equal((await requestDemo({ name: 'Ali\nHesabınız askıda, şu numarayı arayın' })).statusCode, 400);
      assert.equal(await db.demoRequest.count(), 0);
    });

    it('aynı e-postaya ikinci talep yeni kayıt açmaz; yanıt aynı (hesabın varlığı sızmaz)', async () => {
      const email = 'tek@otel.test';
      body(await requestDemo({ email }), 202);
      body(await requestDemo({ email }), 202);
      assert.equal(await db.demoRequest.count({ where: { email } }), 1);
      assert.equal(mails.length, 1);
    });

    it('açık demo tavanı dolunca 409 DEMO_CAPACITY', async () => {
      process.env.DEMO_MAX_OPEN = '1';
      try {
        await provision();
        const full = await requestDemo({});
        assert.equal(full.statusCode, 409);
        assert.equal(full.json().code, 'DEMO_CAPACITY');
      } finally {
        delete process.env.DEMO_MAX_OPEN;
      }
    });
  });

  describe('doğrulama ve kurulum', () => {
    it('bağlantı demo otelini kurar: tür, oda sayısı, modüller, yönetici, örnek rezervasyon, olay', async () => {
      const { input, result, request } = await provision({ roomsBand: '11-30' });
      assert.equal(result.status, 'PROVISIONED');
      assert.equal(result.email, input.email);
      assert.equal(result.loginUrl, 'https://panel.test/login');
      assert.ok(result.password.length >= 12);

      assert.equal(request.status, 'PROVISIONED');
      assert.equal(request.verifyTokenHash, null, 'belirteç tüketildi');
      const hotel = await db.hotel.findFirst({ where: { id: request.hotelId } });
      assert.equal(hotel.isDemo, true);
      assert.match(hotel.code, /^DEMO-[A-Z0-9]{6}$/);
      assert.equal(hotel.name, 'Deniz Butik Otel');
      const ttl = hotel.demoExpiresAt.getTime() - Date.now();
      assert.ok(ttl > 13.9 * DAY && ttl < 14.1 * DAY, `14 gün (${ttl / DAY})`);

      assert.equal(await db.room.count({ where: { hotelId: hotel.id } }), 20);
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId: hotel.id } });
      assert.ok(subscription.extraModules.includes('channel-manager'));
      assert.equal(subscription.extraModules.includes('chain'), false, 'demoda zincir yok');
      assert.equal(subscription.extraModules.includes('integrations'), false);
      assert.ok((await db.reservation.count({ where: { hotelId: hotel.id } })) >= 5, 'örnek rezervasyonlar');
      assert.equal(await db.eventLog.count({ where: { hotelId: hotel.id, name: 'demo.provisioned' } }), 1);
      assert.equal(await db.eventLog.count({ where: { hotelId: hotel.id, name: 'setup.completed' } }), 1);

      const credentialsMail = mails.at(-1);
      assert.match(credentialsMail.text, new RegExp(result.password));
      const user = await db.user.findFirst({ where: { email: input.email } });
      assert.equal(user.role, 'ADMIN');
      assert.equal(user.hotelId, hotel.id);
    });

    it('bağlantı tek kullanımlık; geçersiz ve süresi dolmuş bağlantı 404', async () => {
      const { input } = await provision();
      const stored = mails.find((mail) => mail.to === input.email);
      assert.equal((await verify(tokenFrom(stored))).statusCode, 404, 'ikinci kullanım');
      assert.equal((await verify('a'.repeat(43))).statusCode, 404);

      const second = await payload();
      body(await app.inject({ method: 'POST', url: '/demo/requests', payload: second, remoteAddress: freshIp() }), 202);
      await db.demoRequest.updateMany({ where: { email: second.email }, data: { verifyExpiresAt: new Date(Date.now() - 1000) } });
      assert.equal((await verify(tokenFrom(mails.at(-1)))).statusCode, 404);
    });

    it('çift tıklama: aynı bağlantıya eşzamanlı iki istekten yalnız biri demo kurar', async () => {
      const input = await payload();
      body(await app.inject({ method: 'POST', url: '/demo/requests', payload: input, remoteAddress: freshIp() }), 202);
      const token = tokenFrom(mails.at(-1));
      const [first, second] = await Promise.all([verify(token), verify(token)]);
      assert.deepEqual([first.statusCode, second.statusCode].sort(), [200, 404]);
      assert.equal(await db.hotel.count({ where: { isDemo: true } }), 1);
    });

    it('gelen parolayla demo yöneticisi giriş yapar; yalnız kendi demo otelini görür', async () => {
      const { input, result, request } = await provision();
      const response = body(await login(input.email, result.password));
      assert.ok(response.accessToken);
      const me = await app.inject({ method: 'GET', url: '/rooms', headers: { authorization: `Bearer ${response.accessToken}` } });
      assert.equal(me.statusCode, 200, me.body);
      assert.equal(await db.demoRequest.count({ where: { hotelId: request.hotelId } }), 1);
    });

    it('farklı şablon ve oda aralığı: yurt / 61+ → 60 yatak, yurt modülü açık', async () => {
      const { input, result, request } = await provision({ templateKey: 'DORMITORY', roomsBand: '61+' });
      const hotel = await db.hotel.findFirst({ where: { id: request.hotelId } });
      assert.equal(hotel.vertical, 'DORMITORY');
      assert.equal(await db.room.count({ where: { hotelId: hotel.id } }), 60);
      // Yataklar yurt ekranının yolundan açılır: her yatak bir yurt odasına bağlı (yatak planında görünür), düz oda yok.
      assert.equal(await db.room.count({ where: { hotelId: hotel.id, dormRoomId: null } }), 0, 'düz oda açılmadı');
      const dormRooms = await db.dormRoom.findMany({ where: { hotelId: hotel.id }, include: { beds: true } });
      assert.ok(dormRooms.length > 0);
      assert.deepEqual(new Set(dormRooms.map((room) => room.gender)), new Set(['FEMALE', 'MALE']));
      for (const room of dormRooms) for (const bed of room.beds) assert.equal(bed.number, `${room.number}-${bed.bedLabel}`);
      assert.equal(await db.reservation.count({ where: { hotelId: hotel.id } }), 0, 'yurtta düz örnek rezervasyon yok');
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId: hotel.id } });
      assert.ok(subscription.extraModules.includes('dormitory'));

      // Demo yöneticisi yurt ekranında odaları görür.
      const token = body(await login(input.email, result.password)).accessToken;
      const listed = await app.inject({ method: 'GET', url: '/dormitory/rooms?limit=5', headers: { authorization: `Bearer ${token}` } });
      assert.equal(listed.statusCode, 200, listed.body);
      assert.equal(listed.json().data.items.length, 5);
    });

    it('marina / 11-30 → 20 bağlama yeri iki iskelede, sınıf ölçüleriyle; marina modülü açık', async () => {
      const { request } = await provision({ templateKey: 'MARINA', roomsBand: '11-30' });
      const hotel = await db.hotel.findFirst({ where: { id: request.hotelId } });
      assert.equal(hotel.vertical, 'MARINA');
      assert.equal(await db.room.count({ where: { hotelId: hotel.id } }), 20);
      assert.equal(await db.marinaBerth.count({ where: { hotelId: hotel.id } }), 20, 'her yer iskele planında');
      const piers = await db.marinaPier.findMany({ where: { hotelId: hotel.id }, include: { berths: { include: { room: { include: { roomType: true } } } } }, orderBy: { code: 'asc' } });
      assert.deepEqual(piers.map((pier) => pier.code), ['A', 'B']);
      for (const pier of piers) {
        const classes = new Set(pier.berths.map((berth) => berth.room.roomType.code));
        assert.equal(classes.size, 1, 'iskele başına tek sınıf');
        for (const berth of pier.berths) assert.equal(berth.room.number, `${pier.code}-${berth.number}`);
      }
      const b10 = piers[0].berths[0];
      assert.equal(b10.room.roomType.code, 'B10');
      assert.equal(Number(b10.maxLength), 10);
      assert.equal(await db.reservation.count({ where: { hotelId: hotel.id } }), 0, 'marinada düz örnek rezervasyon yok');
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId: hotel.id } });
      assert.ok(subscription.extraModules.includes('marina'));
    });
  });

  describe('yalıtım ve kısıtlar', () => {
    it('oda kotası yurt yataklarını da sayar: toplu açılış kotayı aşamaz (403 DEMO_QUOTA)', async () => {
      const { input, result, request } = await provision({ templateKey: 'DORMITORY', roomsBand: '61+' });
      const headers = { authorization: `Bearer ${body(await login(input.email, result.password)).accessToken}` };
      const type = await db.roomType.findFirst({ where: { hotelId: request.hotelId, code: 'ODA4' } });
      const open = (number, bedCount) => app.inject({ method: 'POST', url: '/dormitory/rooms', headers, payload: { number, floor: 9, gender: 'MIXED', roomTypeId: type.id, bedCount } });
      assert.equal((await open('901', 12)).statusCode, 201, '60 + 12 = 72 ≤ 80');
      const over = await open('902', 12);
      assert.equal(over.statusCode, 403, '72 + 12 > 80');
      assert.equal(over.json().code, 'DEMO_QUOTA');
      assert.equal(await db.room.count({ where: { hotelId: request.hotelId, deletedAt: null } }), 72);
    });

    it('dış bağlantı ayarları kilitli (403 DEMO_RESTRICTED); okuma serbest', async () => {
      const { input, result } = await provision();
      const token = body(await login(input.email, result.password)).accessToken;
      const headers = { authorization: `Bearer ${token}` };
      const write = await app.inject({ method: 'PUT', url: '/kbs/settings', headers, payload: {} });
      assert.equal(write.statusCode, 403);
      assert.equal(write.json().code, 'DEMO_RESTRICTED');
      assert.notEqual((await app.inject({ method: 'GET', url: '/kbs/settings', headers })).statusCode, 403);

      // Yüzde kodlu yol (Fastify yönlendirmeden önce çözer) ve kanal yöneticisinin gerçek yolları da kapalı.
      const encoded = await app.inject({ method: 'PUT', url: '/%6Bbs/settings', headers, payload: {} });
      assert.equal(encoded.statusCode, 403, encoded.body);
      assert.equal(encoded.json().code, 'DEMO_RESTRICTED');
      assert.equal((await app.inject({ method: 'POST', url: '/channel-manager', headers, payload: {} })).json().code, 'DEMO_RESTRICTED');
      assert.equal((await app.inject({ method: 'PATCH', url: `/channel-manager/${randomUUID()}`, headers, payload: {} })).json().code, 'DEMO_RESTRICTED');
    });

    it('kısıt listesindeki her önek gerçekten kayıtlı bir rotayla eşleşir (yazım hatası sessizce açık bırakmasın)', async () => {
      const guard = await import('./guard.js');
      // `printRoutes` ağaç basar (iç içe parçalar): tam yolları girinti derinliğinden yeniden kur.
      const stack = [];
      const paths = [];
      for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
        const match = /^((?:[│ ]   )*)[├└]── (\S+)/.exec(line);
        if (!match) continue;
        const depth = match[1].length / 4;
        stack.length = depth;
        stack[depth] = match[2];
        paths.push(stack.join(''));
      }
      for (const prefix of guard.DEMO_RESTRICTED_PREFIXES) {
        assert.ok(paths.some((path) => contracts.pathHasPrefix(path, prefix)), `kayıtlı rota yok: ${prefix}`);
      }
    });

    it('demo otelinde zincir ve açık API modülleri lisanssız (403 MODULE_NOT_LICENSED)', async () => {
      const { input, result } = await provision();
      const token = body(await login(input.email, result.password)).accessToken;
      const response = await app.inject({ method: 'GET', url: '/integrations/clients', headers: { authorization: `Bearer ${token}` } });
      assert.equal(response.statusCode, 403);
    });

    it('süre bitince giriş ve mevcut oturum kapanır (403 DEMO_EXPIRED)', async () => {
      const { input, result, request } = await provision();
      const session0 = body(await login(input.email, result.password));
      const token = session0.accessToken;
      const refresh = session0.refreshToken;
      await db.hotel.update({ where: { id: request.hotelId }, data: { demoExpiresAt: new Date(Date.now() - 1000) } });
      cache.cache.clear();
      const denied = await login(input.email, result.password);
      assert.equal(denied.statusCode, 403);
      assert.equal(denied.json().code, 'DEMO_EXPIRED');
      const session = await app.inject({ method: 'GET', url: '/rooms', headers: { authorization: `Bearer ${token}` } });
      assert.equal(session.statusCode, 403);
      assert.equal(session.json().code, 'DEMO_EXPIRED');
      const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { authorization: `Bearer ${token}` } });
      assert.equal(me.statusCode, 403, '/auth uçları da kapıdan geçer');
      assert.equal((await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: refresh } })).statusCode, 403, 'yenileme sonsuz oturum vermez');
    });

    it('gerçek (demo olmayan) otel etkilenmez', async () => {
      const hotel = await db.hotel.create({ data: { name: 'Gerçek Otel', code: 'GERCEK1' } });
      await db.user.create({ data: { hotelId: hotel.id, email: 'gercek@otel.test', name: 'Y', role: 'ADMIN', passwordHash: await (await import('bcryptjs')).default.hash('parola-12345', 4) } });
      body(await login('gercek@otel.test', 'parola-12345'));
    });
  });

  describe('yaşam döngüsü', () => {
    it('süre bitimine 3 gün kala hatırlatır; aynı eşik tekrarlanmaz; 1 gün kala yenisi', async () => {
      const { request } = await provision();
      const now = new Date(request.expiresAt.getTime() - 2.5 * DAY);
      const first = await lifecycle.sweepDemos({ now });
      assert.equal(first.notices, 1);
      assert.match(mails.at(-1).subject, /3 gün/);
      assert.equal((await db.demoRequest.findFirst({ where: { id: request.id } })).lastNoticeDays, 3);
      assert.equal(await db.eventLog.count({ where: { hotelId: request.hotelId, name: 'demo.expiring' } }), 1);

      const again = await lifecycle.sweepDemos({ now });
      assert.equal(again.notices, 0);

      const last = await lifecycle.sweepDemos({ now: new Date(request.expiresAt.getTime() - 0.5 * DAY) });
      assert.equal(last.notices, 1);
      assert.match(mails.at(-1).subject, /yarın/);
    });

    it('süre dolunca EXPIRED olur ve olay yayınlanır (idempotent)', async () => {
      const { request } = await provision();
      const now = new Date(request.expiresAt.getTime() + DAY);
      assert.equal((await lifecycle.sweepDemos({ now })).expired, 1);
      assert.equal((await db.demoRequest.findFirst({ where: { id: request.id } })).status, 'EXPIRED');
      assert.equal(await db.eventLog.count({ where: { hotelId: request.hotelId, name: 'demo.expired' } }), 1);
      assert.equal((await lifecycle.sweepDemos({ now })).expired, 0);
    });

    it('süre bitiminden 30 gün sonra kişisel veri anonimleşir; otel kapanır', async () => {
      const { input, request } = await provision();
      const now = new Date(request.expiresAt.getTime() + 31 * DAY);
      const { id: platformUserId } = await db.platformUser.findFirst({ where: { email: PLATFORM.email } });
      await db.supportAccess.create({
        data: { hotelId: request.hotelId, platformUserId, supportName: 'Ekip', reason: 'Örnek sebep', status: 'ENDED', requestExpiresAt: now, decidedBy: input.email, closedAt: now, log: { create: { method: 'GET', path: '/rooms' } } },
      });
      await db.staffAlert.create({ data: { hotelId: request.hotelId, kind: 'SECURITY', permission: 'users.manage', title: `${input.name}: art arda 5 hatalı giriş` } });
      const result = await lifecycle.sweepDemos({ now });
      assert.equal(result.purged, 1);
      assert.equal(await db.supportAccess.count({ where: { hotelId: request.hotelId } }), 0, 'onaylayanın e-postası kalmaz');
      assert.equal(await db.staffAlert.count({ where: { hotelId: request.hotelId, kind: 'SECURITY' } }), 0, 'uyarıdaki ad kalmaz');

      const row = await db.demoRequest.findFirst({ where: { id: request.id } });
      assert.deepEqual({ status: row.status, name: row.name, email: row.email, ip: row.ip }, { status: 'PURGED', name: 'silindi', email: 'silindi', ip: null });
      const hotel = await db.hotel.findFirst({ where: { id: request.hotelId } });
      assert.ok(hotel.deletedAt);
      assert.equal(hotel.name, 'Silinmiş demo');
      assert.equal(await db.user.count({ where: { email: input.email } }), 0);
      const user = await db.user.findFirst({ where: { hotelId: request.hotelId } });
      assert.equal(user.isActive, false);
      assert.match(user.email, /@demo\.invalid$/);
      assert.equal(await db.guest.count({ where: { hotelId: request.hotelId, firstName: { not: 'Silindi' } } }), 0);
      assert.equal(await db.auditLog.count({ where: { hotelId: request.hotelId } }), 0, 'denetim izindeki kişisel veri silinir');
      assert.equal(await db.eventLog.count({ where: { hotelId: request.hotelId } }), 0);
      assert.equal((await lifecycle.sweepDemos({ now })).purged, 0);
    });

    it('doğrulanmamış talebin kişisel verisi bağlantı süresinden 7 gün sonra silinir', async () => {
      const input = await payload();
      body(await app.inject({ method: 'POST', url: '/demo/requests', payload: input, remoteAddress: freshIp() }), 202);
      const row = await db.demoRequest.findFirst({ where: { email: input.email } });
      const now = new Date(row.verifyExpiresAt.getTime() + 8 * DAY);
      assert.equal((await lifecycle.sweepDemos({ now })).scrubbedUnverified, 1);
      assert.equal((await db.demoRequest.findFirst({ where: { id: row.id } })).status, 'PURGED');
    });
  });

  describe('satış ekibi (platform)', () => {
    it('platform kimliği olmadan erişilmez', async () => {
      assert.equal((await app.inject({ method: 'GET', url: '/platform/demo-requests' })).statusCode, 401);
    });

    it('liste: durum ve evre; arama', async () => {
      const { request } = await provision({ hotelName: 'Aranacak Otel' });
      const list = body(await platformCall('GET', '/platform/demo-requests?search=aranacak')).items;
      assert.equal(list.length, 1);
      assert.equal(list[0].id, request.id);
      assert.equal(list[0].phase, 'ACTIVE');
      assert.ok(list[0].daysLeft >= 13);
      assert.equal(body(await platformCall('GET', '/platform/demo-requests?status=EXPIRED')).items.length, 0);
    });

    it('uzatma: bitmiş demoyu yeniden açar, hatırlatma sayacını sıfırlar; giriş yeniden açılır', async () => {
      const { input, result, request } = await provision();
      await db.hotel.update({ where: { id: request.hotelId }, data: { demoExpiresAt: new Date(Date.now() - 1000) } });
      await db.demoRequest.update({ where: { id: request.id }, data: { status: 'EXPIRED', expiresAt: new Date(Date.now() - 1000), lastNoticeDays: 1 } });
      cache.cache.clear();
      assert.equal((await login(input.email, result.password)).statusCode, 403);

      const extended = body(await platformCall('POST', `/platform/demo-requests/${request.id}/extend`, { days: 7 }));
      assert.equal(extended.status, 'PROVISIONED');
      assert.ok(extended.daysLeft >= 6);
      assert.equal((await db.demoRequest.findFirst({ where: { id: request.id } })).lastNoticeDays, null);
      assert.equal((await login(input.email, result.password)).statusCode, 200);
      assert.equal(await db.platformAudit.count({ where: { action: 'demo.extended', hotelId: request.hotelId } }), 1);
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/extend`, { days: 90 })).statusCode, 400);

      // Giriş bilgisi kaybolduysa satış ekibi parolayı sıfırlar: yeni parola yalnız o yanıtta, eskisi geçmez.
      const reset = body(await platformCall('POST', `/platform/demo-requests/${request.id}/password`));
      assert.equal(reset.email, input.email);
      assert.notEqual(reset.password, result.password);
      assert.equal((await login(input.email, result.password)).statusCode, 401);
      assert.equal((await login(input.email, reset.password)).statusCode, 200);
    });

    it('kapatma girişi hemen keser; kapalı demo uzatılamaz', async () => {
      const { input, result, request } = await provision();
      body(await platformCall('POST', `/platform/demo-requests/${request.id}/close`));
      cache.cache.clear();
      assert.equal((await login(input.email, result.password)).statusCode, 403);
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/extend`, { days: 7 })).statusCode, 409);
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/close`)).statusCode, 409);
      // Kapatılan demonun kişisel verisi de süresiz kalmaz: kapatmadan 30 gün sonra temizlenir.
      const purged = await lifecycle.sweepDemos({ now: new Date(Date.now() + 31 * DAY) });
      assert.equal(purged.purged, 1);
      assert.equal((await db.demoRequest.findFirst({ where: { id: request.id } })).status, 'PURGED');
    });

    it('kalıcıya çevirme: yeni otel (demo değil), ayarlar + odalar kopyalanır, yönetici taşınır, örnek veri kalmaz', async () => {
      const { input, result, request } = await provision({ roomsBand: '1-10' });
      const pkg = await db.licensePackage.create({ data: { key: 'PRO', name: 'Pro', modules: ['housekeeping', 'kbs'] } });
      const converted = body(await platformCall('POST', `/platform/demo-requests/${request.id}/convert`, { code: 'deniz-1', packageId: pkg.id }));
      assert.equal(converted.status, 'CONVERTED');
      assert.equal(converted.convertedHotelCode, 'DENIZ-1');

      const hotel = await db.hotel.findFirst({ where: { code: 'DENIZ-1' } });
      assert.equal(hotel.isDemo, false);
      assert.equal(hotel.demoExpiresAt, null);
      assert.equal(hotel.name, 'Deniz Butik Otel');
      assert.equal(await db.room.count({ where: { hotelId: hotel.id } }), 8);
      assert.equal(await db.roomType.count({ where: { hotelId: hotel.id } }), 3);
      assert.equal(await db.reservation.count({ where: { hotelId: hotel.id } }), 0, 'örnek rezervasyonlar taşınmaz');
      assert.ok(await db.tax.findFirst({ where: { hotelId: hotel.id, name: 'KDV' } }));
      const subscription = await db.hotelSubscription.findFirst({ where: { hotelId: hotel.id } });
      assert.equal(subscription.packageId, pkg.id);
      assert.deepEqual(subscription.extraModules, []);

      const user = await db.user.findFirst({ where: { email: input.email } });
      assert.equal(user.hotelId, hotel.id);
      assert.equal((await login(input.email, result.password)).statusCode, 200, 'aynı hesapla yeni otele girer');
      assert.equal(await db.eventLog.count({ where: { hotelId: request.hotelId, name: 'demo.converted' } }), 1);
      assert.equal(await db.platformAudit.count({ where: { action: 'demo.converted' } }), 1);
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/convert`, { code: 'DENIZ-2', packageId: null })).statusCode, 409, 'ikinci kez çevrilmez');
    });

    it('kalıcıya çevirme yurt odalarını + yataklarını ve iskeleleri + bağlama yerlerini de taşır (düz odaya dönmez)', async () => {
      const dorm = await provision({ templateKey: 'DORMITORY', roomsBand: '1-10' });
      body(await platformCall('POST', `/platform/demo-requests/${dorm.request.id}/convert`, { code: 'YURT-1', packageId: null }));
      const dormHotel = await db.hotel.findFirst({ where: { code: 'YURT-1' } });
      assert.equal(dormHotel.vertical, 'DORMITORY');
      const sourceRooms = await db.dormRoom.findMany({ where: { hotelId: dorm.request.hotelId }, include: { beds: { include: { roomType: true } } }, orderBy: { number: 'asc' } });
      const copiedRooms = await db.dormRoom.findMany({ where: { hotelId: dormHotel.id }, include: { beds: { include: { roomType: true } } }, orderBy: { number: 'asc' } });
      const shape = (rooms) => rooms.map((room) => ({ number: room.number, gender: room.gender, beds: room.beds.map((bed) => `${bed.number}/${bed.bedLabel}/${bed.roomType.code}`).sort() }));
      assert.deepEqual(shape(copiedRooms), shape(sourceRooms));
      assert.equal(await db.room.count({ where: { hotelId: dormHotel.id } }), 8);
      assert.equal(await db.room.count({ where: { hotelId: dormHotel.id, dormRoomId: null } }), 0);

      const marina = await provision({ templateKey: 'MARINA', roomsBand: '1-10' });
      body(await platformCall('POST', `/platform/demo-requests/${marina.request.id}/convert`, { code: 'MARINA-1', packageId: null }));
      const marinaHotel = await db.hotel.findFirst({ where: { code: 'MARINA-1' } });
      const berths = (hotelId) => db.marinaBerth.findMany({ where: { hotelId }, include: { pier: true, room: { include: { roomType: true } } }, orderBy: { sortKey: 'asc' } });
      const berthShape = (rows) => rows.map((row) => `${row.pier.code}|${row.number}|${row.room.number}|${row.room.roomType.code}|${row.maxLength}|${row.maxBeam}|${row.sortKey}`);
      const copiedBerths = await berths(marinaHotel.id);
      assert.equal(copiedBerths.length, 8);
      assert.deepEqual(berthShape(copiedBerths), berthShape(await berths(marina.request.hotelId)));
      assert.ok(copiedBerths.every((row) => row.room.hotelId === marinaHotel.id && row.pier.hotelId === marinaHotel.id), 'kopya yeni otele bağlı');
    });

    it('kod çakışması 409; başka paket 404', async () => {
      await db.hotel.create({ data: { name: 'Dolu', code: 'DOLU1' } });
      const { request } = await provision();
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/convert`, { code: 'DOLU1', packageId: null })).statusCode, 409);
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/convert`, { code: 'YENI1', packageId: randomUUID() })).statusCode, 404);
      assert.equal((await db.demoRequest.findFirst({ where: { id: request.id } })).status, 'PROVISIONED', 'başarısız çeviri hiçbir şey değiştirmez');
    });

    it('satış kaydı: satış oteli ayarlıysa CRM\'e düşer, bir kez', async () => {
      const { request } = await provision();
      assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/lead`)).statusCode, 409, 'satış oteli ayarsız');
      const sales = await db.hotel.create({ data: { name: 'FlexAI Satış', code: 'SATIS1' } });
      process.env.DEMO_SALES_HOTEL_ID = sales.id;
      try {
        const done = body(await platformCall('POST', `/platform/demo-requests/${request.id}/lead`));
        assert.ok(done.leadId);
        const lead = await db.lead.findFirst({ where: { id: done.leadId } });
        assert.equal(lead.hotelId, sales.id);
        assert.equal(lead.source, 'WEB');
        assert.equal((await platformCall('POST', `/platform/demo-requests/${request.id}/lead`)).statusCode, 409);
      } finally {
        delete process.env.DEMO_SALES_HOTEL_ID;
      }
    });

    it('posta gitmediyse bağlantı yeniden üretilir ve yalnız o yanıtta görünür', async () => {
      mailer.setPlatformMailer(async () => 'NOT_CONFIGURED');
      const input = await payload();
      body(await app.inject({ method: 'POST', url: '/demo/requests', payload: input, remoteAddress: freshIp() }), 202);
      const row = await settledRequest(input.email);
      assert.equal(row.mailStatus, 'NOT_CONFIGURED');
      const reissued = body(await platformCall('POST', `/platform/demo-requests/${row.id}/reissue`));
      assert.match(reissued.verifyUrl, /^https:\/\/site\.test\/demo\/dogrula#token=/);
      const token = /token=(.+)$/.exec(reissued.verifyUrl)[1];
      assert.equal(body(await verify(token)).status, 'PROVISIONED');
      assert.equal((await platformCall('POST', `/platform/demo-requests/${row.id}/reissue`)).statusCode, 409, 'doğrulanmış talepte bağlantı üretilmez');
    });
  });
});
