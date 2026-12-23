import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

/**
 * HTTP katmanı testleri — veritabanı gerekmez.
 *
 * `app.inject()` gerçek port açmadan istek gönderiyor. Buradaki iddialar
 * veritabanına dokunmayan yollar: doğrulama, hata zarfı, correlation başlığı,
 * hız sınırı. Veritabanına inen akışlar `service.integration.test.js`'te.
 */

/** @type {import('fastify').FastifyInstance} */
let app;
/** Doğrulama testleri için oturum: ADMIN izinleri DB'ye gitmeden çözülür. */
let asAdmin;

before(async () => {
  // db.js import anında PrismaClient kuruyor; bağlanmayacak ama adres şart.
  process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:5432/yok';

  const { buildApp } = await import('./app.js');
  // Diğer testler kotayı tüketmesin diye bu örnekte sınır yüksek; hız sınırı
  // kendi testinde ayrı bir örnekle sınanıyor. Açılış, her route kaydında
  // guard'ın preHandler'da kalmadığını da denetler (`assertGuardsBeforeValidation`).
  app = await buildApp({ logger: false, rateLimitMax: 10_000 });
  await app.ready();

  const token = app.jwt.sign({
    userId: '00000000-0000-4000-8000-0000000000aa',
    email: 'admin@test.local',
    hotelId: '00000000-0000-4000-8000-0000000000bb',
    role: 'ADMIN',
  });
  asAdmin = { authorization: `Bearer ${token}` };
});

after(async () => {
  await app?.close();
});

describe('sağlık ve hata zarfı', () => {
  it('/health standart zarfla döner', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.status, 'ok');
    // Veritabanı yok; sağlık ucu bunu çökmeden bildirmeli.
    assert.equal(body.data.db, 'error');
    assert.ok(body.data.cache, 'cache istatistikleri raporlanmalı');
  });

  it('bilinmeyen yol Türkçe 404 zarfı döner', async () => {
    const response = await app.inject({ method: 'GET', url: '/olmayan-yol' });
    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), { success: false, error: 'Bulunamadı', code: 'NOT_FOUND' });
  });
});

describe('correlation kimliği', () => {
  it('istemcinin gönderdiği kimliği korur', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-correlation-id': 'dis-sistemden-gelen-id' },
    });
    assert.equal(response.headers['x-correlation-id'], 'dis-sistemden-gelen-id');
  });

  it('kimlik gönderilmezse üretir', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    assert.match(response.headers['x-correlation-id'], /^[0-9a-f-]{36}$/);
  });

  it('güvensiz biçimdeki kimliği log/denetim izine taşımaz, yenisini üretir', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-correlation-id': `sahte kimlik; ${'x'.repeat(300)}` },
    });
    assert.match(response.headers['x-correlation-id'], /^[0-9a-f-]{36}$/);
  });
});

describe('CORS', () => {
  it('izinli kaynağa (panel) izin verir', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'http://localhost:5173' },
    });
    assert.equal(response.headers['access-control-allow-origin'], 'http://localhost:5173');
  });

  it('panelin PATCH/PUT/DELETE ön kontrolüne izin verir (eskiden yalnız GET/POST geçiyordu)', async () => {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/rooms/00000000-0000-4000-8000-000000000000/housekeeping',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'content-type,x-actor',
      },
    });
    assert.equal(response.statusCode, 204);
    const methods = response.headers['access-control-allow-methods'];
    for (const method of ['PATCH', 'PUT', 'DELETE']) assert.match(methods, new RegExp(method));
    assert.match(response.headers['access-control-allow-headers'], /x-actor/);
  });

  it('başka bir sitenin tarayıcıdan API cevabını okumasına izin vermez', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://kotu-niyetli.example' },
    });
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });
});

describe('girdi doğrulama (oturumlu istek — anonim istek doğrulamaya varmaz)', () => {
  it('eksik gövdeyi alan bazlı Türkçe mesajlarla reddeder', async () => {
    const response = await app.inject({ method: 'POST', url: '/settings/room-types', headers: asAdmin, payload: {} });
    const body = response.json();

    assert.equal(response.statusCode, 400);
    assert.equal(body.code, 'VALIDATION');
    assert.equal(body.fields.code, 'Kod zorunlu');
    assert.equal(body.fields.name, 'Ad zorunlu');
    assert.equal(body.fields.basePrice, 'Taban fiyat zorunlu');
  });

  it('hiçbir doğrulama mesajı İngilizce sızdırmaz', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/settings/seasons',
      headers: asAdmin,
      payload: { name: '', multiplier: 'çok' },
    });
    const body = response.json();

    assert.equal(response.statusCode, 400);
    for (const message of Object.values(body.fields)) {
      assert.doesNotMatch(message, /Invalid input|expected \w+, received|Required/, `İngilizce sızdı: ${message}`);
    }
  });

  it('sayfa boyutu üst sınırını reddeder', async () => {
    const response = await app.inject({ method: 'GET', url: '/settings/room-types?pageSize=999', headers: asAdmin });
    assert.equal(response.statusCode, 400);
    assert.match(response.json().fields.pageSize, /en fazla 200/);
  });

  it('geçersiz uuid parametresini reddeder', async () => {
    const response = await app.inject({ method: 'DELETE', url: '/settings/taxes/uuid-degil', headers: asAdmin });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().fields.id, 'Geçersiz kayıt kimliği');
  });
});

describe('kimlik denetimi şema doğrulamasından önce', () => {
  /**
   * Korumalı uca anonim istek, girdi ne kadar bozuk olursa olsun 401 alır:
   * 400 + alan listesi dönseydi korumalı ucun şeması herkese görünürdü
   * (canlıda 2026-11-10'da POST /lost-items {} → 400 böyle yakalandı).
   * @param {import('light-my-request').Response} response
   */
  const assertUnauthorized = (response) => {
    assert.equal(response.statusCode, 401);
    const body = response.json();
    assert.equal(body.code, 'UNAUTHORIZED');
    assert.equal(body.fields, undefined, 'anonim isteğe doğrulama alanları sızmamalı');
  };

  it('bozuk gövdeli anonim POST 401 döner, 400 değil', async () => {
    assertUnauthorized(await app.inject({ method: 'POST', url: '/lost-items', payload: {} }));
    assertUnauthorized(await app.inject({ method: 'POST', url: '/settings/room-types', payload: {} }));
  });

  it('zorunlu sorgu parametresi eksik anonim GET 401 döner', async () => {
    assertUnauthorized(await app.inject({ method: 'GET', url: '/reports/revenue' }));
    assertUnauthorized(await app.inject({ method: 'GET', url: '/settings/room-types?pageSize=999' }));
  });

  it('bozuk yol parametreli anonim istek 401 döner', async () => {
    assertUnauthorized(await app.inject({ method: 'DELETE', url: '/settings/taxes/uuid-degil' }));
  });

  it('geçersiz token anonim sayılır: bozuk gövdeyle de 401', async () => {
    assertUnauthorized(
      await app.inject({ method: 'POST', url: '/lost-items', headers: { authorization: 'Bearer sahte.token.degeri' }, payload: {} }),
    );
  });

  it('yalnız oturum isteyen uç (requireAuth) da doğrulamadan önce 401 verir', async () => {
    assertUnauthorized(await app.inject({ method: 'POST', url: '/auth/reauthenticate', payload: {} }));
    assertUnauthorized(await app.inject({ method: 'POST', url: '/auth/password', payload: {} }));
  });

  it('herkese açık uçlar anonim istekte doğrulamayı sürdürür', async () => {
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: {} });
    assert.equal(login.statusCode, 400);
    assert.equal(login.json().code, 'VALIDATION');

    // Çıkış (modül 71): erişim token'ının süresi dolmuşken de çıkılabilmeli.
    const logout = await app.inject({ method: 'POST', url: '/auth/logout', payload: {} });
    assert.equal(logout.statusCode, 400);

    const survey = await app.inject({ method: 'GET', url: '/public/survey/gecersiz-baglanti' });
    assert.equal(survey.statusCode, 400);
    assert.equal(survey.json().code, 'VALIDATION');
  });
});

describe('iç hata sızıntısı', () => {
  it('veritabanı hatasında iç detay dönmez', async () => {
    // Veritabanı yok; bu istek servis katmanında patlayacak. Giriş ucu herkese
    // açık (auth öncesi), o yüzden 401'e değil gerçek DB hatasına düşer.
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'kimse@hotel.local', password: 'gecersiz' },
    });
    const body = response.json();

    assert.equal(response.statusCode, 500);
    assert.equal(body.error, 'Sunucuda beklenmeyen bir hata oluştu');
    assert.equal(body.code, 'INTERNAL');
    // Bağlantı adresi, SQL veya yığın izi istemciye gitmemeli.
    const serialized = JSON.stringify(body);
    assert.doesNotMatch(serialized, /postgresql:|prisma|at .*\.js:/i);
  });
});

describe('hız sınırı', () => {
  it('sınır aşılınca Türkçe 429 döner', async () => {
    const { buildApp } = await import('./app.js');
    const limitedApp = await buildApp({ logger: false, rateLimitMax: 3 });
    await limitedApp.ready();

    try {
      // Kimlik denetiminde (401) takılan bir uç seçildi: hız sınırı `onRequest`'te
      // çalıştığı için sayılır, ama istek veritabanına inmediğinden test hızlı biter.
      const responses = [];
      for (let i = 0; i < 5; i += 1) {
        responses.push(await limitedApp.inject({ method: 'GET', url: '/settings/room-types?pageSize=999' }));
      }

      const allowed = responses.filter((response) => response.statusCode !== 429);
      const limited = responses.filter((response) => response.statusCode === 429);

      assert.equal(allowed.length, 3, 'sınıra kadar geçmeli');
      assert.equal(limited.length, 2, 'sınır üstü reddedilmeli');
      assert.equal(limited[0].json().code, 'RATE_LIMITED');
      assert.match(limited[0].json().error, /Çok fazla istek/);
    } finally {
      await limitedApp.close();
    }
  });
});

describe('kayıp eşya fotoğrafı gövde sınırı (modül 21)', () => {
  const url = '/lost-items/6f1c1d3e-8b7a-4a52-9a4e-1c2b3d4e5f60/photos';
  /** @param {number} bytes base64 metnin uzunluğu */
  const payload = (bytes) => JSON.stringify({ contentType: 'image/jpeg', image: 'A'.repeat(bytes), thumbnail: 'AAAA' });

  it('varsayılan 1 MB sınırının üstündeki fotoğraf gövdesini kabul eder (oturum denetimine kadar gelir)', async () => {
    const response = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: payload(1_900_000) });
    assert.notEqual(response.statusCode, 413);
    assert.equal(response.statusCode, 401);
  });

  it('sınırı aşan gövdeyi okumadan reddeder', async () => {
    const response = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: payload(3_000_000) });
    assert.equal(response.statusCode, 413);
  });

  it('başka uçların sınırı değişmez', async () => {
    const response = await app.inject({ method: 'POST', url: '/lost-items', headers: { 'content-type': 'application/json' }, payload: payload(1_900_000) });
    assert.equal(response.statusCode, 413);
  });
});
