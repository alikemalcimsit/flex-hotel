import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPratikSmsProvider, interpretPratikPackage, interpretPratikSendResponse, pratikDate, pratikNumber } from './pratiksms.js';
import { ProviderError } from './provider-error.js';

/**
 * Pratik SMS adaptörü — ağa çıkmadan. Kalıcı hatayı (kimlik, kredi, başlık) geçici saymak her turda yeniden
 * denetir ve personel uyarılmaz; geçiciyi kalıcı saymak misafiri bildirimsiz bırakır.
 */

const settings = { username: 'otelkullanici', sender: 'DEMOOTEL' };

/** İstekleri kaydeden sahte fetch. */
function fakeFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { status: next.status, json: async () => next.body };
  };
  return { fetchImpl, calls };
}

const failure = (status, code, message = code) => ({ status, body: { data: null, err: { status, code, message } } });

describe('Pratik SMS numara ve tarih biçimi', () => {
  it('Türkiye numarası ulusal, yurt dışı 00 + ülke koduyla', () => {
    assert.equal(pratikNumber('905321110001'), '5321110001');
    assert.equal(pratikNumber('+90 532 111 00 01'), '5321110001');
    assert.equal(pratikNumber('447911123456'), '00447911123456');
    assert.equal(pratikNumber('9012345678'), '009012345678', '90 ile başlayan ama Türkiye uzunluğunda olmayan yabancıdır');
  });

  it('rapor tarihi "yyyy-MM-dd HH:mm"', () => {
    assert.equal(pratikDate(new Date('2026-12-15T09:05:30Z')), '2026-12-15 09:05');
  });
});

describe('Pratik SMS gönderim cevabı', () => {
  it('başarıda paket kimliği', () => {
    assert.deepEqual(interpretPratikSendResponse(200, { data: { pkgID: 123456 }, err: null }), { jobId: '123456' });
  });

  it('kimlik, kredi ve başlık hataları kalıcı ve ayar sorunu', () => {
    for (const code of ['ERR_UNAUTHORIZED_REQUEST', 'ERR_USER_CREDIT_REQUIRED', 'ERR_INVALID_SMS_SENDER']) {
      const { status, body } = failure(code === 'ERR_UNAUTHORIZED_REQUEST' ? 403 : 417, code);
      assert.throws(
        () => interpretPratikSendResponse(status, body),
        (error) => error instanceof ProviderError && !error.retryable && error.configIssue && error.code === `PRATIKSMS_${code.slice(4)}`,
      );
    }
  });

  it('geçersiz numara kalıcı ama ayar sorunu değil; parametre hatası mesajı taşır', () => {
    const empty = failure(417, 'ERR_EMPTY_SMS_PACKAGE');
    assert.throws(() => interpretPratikSendResponse(empty.status, empty.body), (error) => !error.retryable && !error.configIssue);
    const param = failure(417, 'ERR_INVALID_PARAM', 'content alanı boş');
    assert.throws(() => interpretPratikSendResponse(param.status, param.body), (error) => /content alanı boş/.test(error.message) && !error.retryable);
  });

  it('bakım, eşzamanlı sınır, tanımsız kod ve 5xx geçici', () => {
    for (const [status, code] of [[503, 'ERR_SYSTEM_MAINTENANCE'], [400, 'ERR_CONCURRENT_REQUEST_LIMIT'], [418, 'ERR_SOMETHING_NEW']]) {
      const { body } = failure(status, code);
      assert.throws(() => interpretPratikSendResponse(status, body), (error) => error.retryable);
    }
    assert.throws(() => interpretPratikSendResponse(502, null), (error) => error.retryable && error.code === 'PRATIKSMS_HTTP_502');
  });

  it('kodsuz 401 / 403 ayar sorunu', () => {
    assert.throws(() => interpretPratikSendResponse(403, null), (error) => error.configIssue && !error.retryable);
  });

  it('2xx ama paket kimliği yoksa başarı sayılmaz', () => {
    assert.throws(() => interpretPratikSendResponse(200, { data: {}, err: null }), (error) => error.retryable);
  });
});

describe('Pratik SMS paket durumu', () => {
  it('iletildi / iletilemedi / reddedildi / bekliyor', () => {
    assert.deepEqual(interpretPratikPackage({ state: 6, statistics: { delivered: 1, undelivered: 0 } }), { state: 'DELIVERED' });
    assert.equal(interpretPratikPackage({ state: 6, statistics: { delivered: 0, undelivered: 1 } }).state, 'FAILED');
    assert.equal(interpretPratikPackage({ state: -1, statistics: {} }).code, 'PRATIKSMS_PACKAGE_-1');
    assert.equal(interpretPratikPackage({ state: 3, statistics: { delivered: 0, undelivered: 0 } }).state, 'PENDING');
    assert.equal(interpretPratikPackage({}).state, 'PENDING');
  });
});

describe('Pratik SMS gönderimi ve raporu', () => {
  it('HTTPS kapısına, Basic auth ile, Türkçe kodlamayla tek alıcılı paket', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: { data: { pkgID: 77 }, err: null } }]);
    const result = await createPratikSmsProvider({ fetchImpl }).send({ settings, secret: 'gizli', to: '905321110001', text: 'Odanız 101' });

    assert.equal(result.providerMessageId, '77');
    assert.equal(calls[0].url, 'https://panel.pratiksms.com.tr:9588/sms/create');
    assert.equal(calls[0].init.headers.Authorization, `Basic ${Buffer.from('otelkullanici:gizli').toString('base64')}`);
    const body = calls[0].body;
    assert.equal(body.type, 1);
    assert.equal(body.sendingType, 0);
    assert.equal(body.number, '5321110001');
    assert.equal(body.sender, 'DEMOOTEL');
    assert.equal(body.content, 'Odanız 101');
    assert.equal(body.encoding, 1);
    assert.equal(body.commercial, false, 'bilgilendirme iletisi');
    assert.ok(body.title.length >= 5 && body.title.length <= 50);
  });

  it('Türkçe harf yoksa standart kodlama', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: { data: { pkgID: 1 }, err: null } }]);
    await createPratikSmsProvider({ fetchImpl }).send({ settings, secret: 'x', to: '905321110001', text: 'Room 101' });
    assert.equal(calls[0].body.encoding, 0);
  });

  it('ağ hatası ve zaman aşımı geçici', async () => {
    const timeout = Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    const { fetchImpl } = fakeFetch([new TypeError('fetch failed'), timeout]);
    const provider = createPratikSmsProvider({ fetchImpl });
    await assert.rejects(() => provider.send({ settings, secret: 'x', to: '905321110001', text: 'a' }), (error) => error.code === 'PRATIKSMS_NETWORK' && error.retryable);
    await assert.rejects(() => provider.send({ settings, secret: 'x', to: '905321110001', text: 'a' }), (error) => error.code === 'PRATIKSMS_TIMEOUT' && error.retryable);
  });

  it('rapor paket kimlikleriyle sorulur, tarih aralığı dispatcher penceresini kapsar, sonuçlar eşlenir', async () => {
    const { fetchImpl, calls } = fakeFetch([
      {
        status: 200,
        body: {
          data: {
            stats: { totalRecord: 2 },
            list: [
              { id: 11, state: 6, statistics: { delivered: 1, undelivered: 0 } },
              { id: 12, state: 6, statistics: { delivered: 0, undelivered: 1 } },
            ],
          },
          err: null,
        },
      },
    ]);
    const now = new Date('2026-12-15T12:00:00Z');
    const provider = createPratikSmsProvider({ fetchImpl, now: () => now });
    const report = await provider.report({ settings, secret: 'x', jobIds: ['11', '12', 'bozuk'] });

    assert.equal(calls[0].url, 'https://panel.pratiksms.com.tr:9588/sms/list');
    assert.deepEqual(calls[0].body.ids, [11, 12], 'sayı olmayan kimlik sorulmaz');
    assert.ok(calls[0].body.startDate <= '2026-12-13 12:00', '48 saatlik pencere kapsanır');
    assert.ok(calls[0].body.finishDate > '2026-12-15 12:00');
    assert.equal(report.get('11').state, 'DELIVERED');
    assert.equal(report.get('12').state, 'FAILED');
    assert.equal(report.size, 2);
    assert.equal(provider.reportBatch, 100);
  });

  it('kimliksiz rapor sorusu ağa çıkmaz; rapor hatası ayar sorununu taşır', async () => {
    const { fetchImpl, calls } = fakeFetch([failure(403, 'ERR_UNAUTHORIZED_REQUEST')]);
    const provider = createPratikSmsProvider({ fetchImpl });
    assert.equal((await provider.report({ settings, secret: 'x', jobIds: ['x'] })).size, 0);
    assert.equal(calls.length, 0);
    await assert.rejects(() => provider.report({ settings, secret: 'x', jobIds: ['5'] }), (error) => error.configIssue);
  });
});
