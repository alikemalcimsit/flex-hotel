import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from 'node:crypto';
import { describe, it, mock } from 'node:test';
import { createSigningKeys, encryptPayload, isPushEndpoint, sendPush, signingHeader } from './web-push.js';

const bytes = (text) => Buffer.from(text, 'base64url');
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';

/** RFC 8291 bölüm 5 ve ek A. */
const RFC = Object.freeze({
  text: 'When I grow up, I want to be a watermelon',
  senderPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
});

/** Telefonun yaptığı: başlıktaki anahtarla içeriği açar. */
function decrypt(message, receiver, auth) {
  const mac = (key, ...parts) => parts.reduce((hash, part) => hash.update(part), createHmac('sha256', key)).digest();
  const one = Buffer.from([1]);
  const salt = message.subarray(0, 16);
  const senderPublic = message.subarray(21, 21 + message[20]);
  const body = message.subarray(21 + message[20]);
  const material = mac(mac(auth, receiver.computeSecret(senderPublic)), 'WebPush: info\0', receiver.getPublicKey(), senderPublic, one);
  const seed = mac(salt, material);
  const decipher = createDecipheriv('aes-128-gcm', mac(seed, 'Content-Encoding: aes128gcm\0', one).subarray(0, 16), mac(seed, 'Content-Encoding: nonce\0', one).subarray(0, 12));
  decipher.setAuthTag(body.subarray(-16));
  const plain = Buffer.concat([decipher.update(body.subarray(0, -16)), decipher.final()]);
  assert.equal(plain.at(-1), 2);
  return plain.subarray(0, -1).toString('utf8');
}

describe('anlık bildirim şifrelemesi', () => {
  it('standardın örnek verisiyle birebir aynı sonucu verir', () => {
    const message = encryptPayload(RFC.text, RFC, { salt: bytes(RFC.salt), privateKey: bytes(RFC.senderPrivate) });
    assert.equal(message.toString('base64url'), RFC.message);
  });

  it('her gönderimde yeni anahtar ve tuz kullanır; telefon Türkçe metni aynen okur', () => {
    const phone = createECDH('prime256v1');
    phone.generateKeys();
    const auth = Buffer.alloc(16, 7);
    const keys = { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') };
    const [first, second] = [encryptPayload('Acil istek: şofben çalışmıyor', keys), encryptPayload('Acil istek: şofben çalışmıyor', keys)];
    assert.notDeepEqual(first, second);
    assert.equal(decrypt(first, phone, auth), 'Acil istek: şofben çalışmıyor');
  });
});

describe('sunucu imzası', () => {
  it('adresin kökü için, en çok 24 saat geçerli ve kendi açık anahtarıyla doğrulanan imza', () => {
    const keys = createSigningKeys();
    const now = new Date('2027-01-05T10:00:00Z');
    const header = signingHeader(ENDPOINT, { ...keys, subject: 'https://panel.ornek.test' }, now);
    const [, token, key] = header.match(/^vapid t=(\S+), k=(\S+)$/);
    assert.equal(key, keys.publicKey);
    const [head, claims, signature] = token.split('.');
    const point = bytes(key);
    const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
    assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, bytes(signature)));
    const payload = JSON.parse(bytes(claims).toString());
    assert.deepEqual([payload.aud, payload.sub], ['https://fcm.googleapis.com', 'https://panel.ornek.test']);
    const lifetime = payload.exp - now.getTime() / 1000;
    assert.ok(lifetime > 0 && lifetime <= 24 * 60 * 60);
  });

  it('özel anahtar hep 32 bayttır', () => {
    for (let index = 0; index < 600; index += 1) assert.equal(bytes(createSigningKeys().privateKey).length, 32);
  });
});

describe('bildirim adresi', () => {
  it('yalnız bilinen bildirim servisleri', () => {
    for (const url of [ENDPOINT, 'https://web.push.apple.com/QN', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-db5p.notify.windows.com/w/?token=x']) {
      assert.ok(isPushEndpoint(url), url);
    }
    const bad = [
      'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.saldirgan.com/x', 'https://127.0.0.1/x',
      'https://saldirgan.com/fcm.googleapis.com', 'https://a@fcm.googleapis.com/x', 'https://xpush.apple.com/x', 'bozuk',
    ];
    for (const url of bad) assert.ok(!isPushEndpoint(url), url);
  });
});

describe('gönderim sonucu', () => {
  const device = { endpoint: ENDPOINT, p256dh: RFC.p256dh, auth: RFC.auth };
  const signer = { ...createSigningKeys(), subject: 'https://panel.ornek.test' };
  const options = { ttlSeconds: 60, urgent: true, topic: 'konu' };
  const send = async (answer) => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      if (answer instanceof Error) throw answer;
      return new Response(null, answer);
    });
    try {
      return { result: await sendPush(device, { title: 'x' }, signer, options), calls: fetchMock.mock.calls };
    } finally {
      fetchMock.mock.restore();
    }
  };

  it('kabul edilen gönderim; başlıklar standarda uygun', async () => {
    const { result, calls } = await send({ status: 201 });
    assert.deepEqual(result, { outcome: 'SENT', status: 201 });
    const { headers, redirect } = calls[0].arguments[1];
    assert.deepEqual([headers.TTL, headers.Urgency, headers.Topic, headers['Content-Encoding'], redirect], ['60', 'high', 'konu', 'aes128gcm', 'error']);
  });

  it('kapanan cihaz, yoğun servis, ağ hatası ve reddedilen içerik ayrılır', async () => {
    for (const status of [401, 403]) assert.equal((await send({ status })).result.outcome, 'GONE');
    for (const status of [404, 410]) assert.equal((await send({ status })).result.outcome, 'MISSING');
    assert.deepEqual((await send({ status: 429, headers: { 'retry-after': '120' } })).result, { outcome: 'RETRY', status: 429, retryAfterMs: 120_000 });
    assert.equal((await send({ status: 503 })).result.outcome, 'RETRY');
    assert.equal((await send(new TypeError('ağ'))).result.outcome, 'RETRY');
    assert.equal((await send({ status: 413 })).result.outcome, 'REJECTED');
  });

  it('liste dışı adrese hiç istek atılmaz', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
    const result = await sendPush({ ...device, endpoint: 'https://10.0.0.5/x' }, {}, signer, options);
    assert.equal(result.outcome, 'GONE');
    assert.equal(fetchMock.mock.callCount(), 0);
    fetchMock.mock.restore();
  });
});
