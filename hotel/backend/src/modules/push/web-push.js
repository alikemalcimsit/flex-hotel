import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from 'node:crypto';

/**
 * Web Push gönderimi (modül 73): RFC 8030 (istek), RFC 8291 (içerik şifreleme), RFC 8292 (sunucu imzası, VAPID).
 *
 * Bildirimin içeriği telefonun kendi anahtarıyla şifrelenir: aradaki Google / Apple sunucusu metni göremez, yalnız iletir.
 * Node'un kendi şifreleme işlevleri yeter; ek paket kullanılmaz. Şifreleme standardın örnek verisiyle sınanır (`web-push.test.js`).
 */

const CURVE = 'prime256v1';
/** İçerik tek kayıtta gider; 4096 bütün bildirim servislerinin kabul ettiği kayıt boyutudur. */
const RECORD_SIZE = 4096;
const TOKEN_TTL_SECONDS = 12 * 60 * 60;
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Bildirim servisleri. Adresi tarayıcı söyler ama isteği sunucumuz atar: liste dışı adrese istek atmak, iç ağdaki bir adresi
 * yoklatmak olurdu.
 */
const PUSH_HOSTS = Object.freeze([
  /^fcm\.googleapis\.com$/, // Chrome, Edge (Android), Samsung Internet, Opera
  /^jmt17\.google\.com$/, // Chrome'un yeni adresi
  /^([a-z0-9-]+\.)*push\.apple\.com$/, // iPhone, iPad, Mac
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, // Firefox
  /^([a-z0-9-]+\.)*notify\.windows\.com$/, // Edge (Windows)
]);

/** @param {string} endpoint */
export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && url.port === '' && !url.username && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const hmac = (key, ...parts) => {
  const mac = createHmac('sha256', key);
  for (const part of parts) mac.update(part);
  return mac.digest();
};
const ONE = Buffer.from([1]);

/**
 * İçeriği alıcının anahtarıyla şifreler (`aes128gcm`).
 * @param {string} text
 * @param {{ p256dh: string, auth: string }} keys
 * @param {{ salt?: Buffer, privateKey?: Buffer }} [fixed] yalnız standardın örneğini sınamak için
 * @returns {Buffer}
 */
export function encryptPayload(text, { p256dh, auth }, { salt = randomBytes(16), privateKey } = {}) {
  const receiver = Buffer.from(p256dh, 'base64url');
  const sender = createECDH(CURVE);
  if (privateKey) sender.setPrivateKey(privateKey);
  else sender.generateKeys();
  const senderPublic = sender.getPublicKey();

  const shared = hmac(Buffer.from(auth, 'base64url'), sender.computeSecret(receiver));
  const material = hmac(shared, 'WebPush: info\0', receiver, senderPublic, ONE);
  const seed = hmac(salt, material);
  const key = hmac(seed, 'Content-Encoding: aes128gcm\0', ONE).subarray(0, 16);
  const nonce = hmac(seed, 'Content-Encoding: nonce\0', ONE).subarray(0, 12);

  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // 0x02: son (tek) kayıt.
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(5);
  header.writeUInt32BE(RECORD_SIZE, 0);
  header.writeUInt8(senderPublic.length, 4);
  return Buffer.concat([salt, header, senderPublic, body]);
}

/** Yeni imza anahtarı çifti. @returns {{ publicKey: string, privateKey: string }} base64url */
export function createSigningKeys() {
  const pair = createECDH(CURVE);
  pair.generateKeys();
  // Özel anahtarın baştaki sıfırları düşebilir; JWK 32 bayt ister.
  const secret = pair.getPrivateKey();
  const padded = Buffer.concat([Buffer.alloc(32 - secret.length), secret]);
  return { publicKey: pair.getPublicKey('base64url'), privateKey: padded.toString('base64url') };
}

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * Bildirim servisine kendimizi tanıtan imzalı başlık (VAPID).
 * @param {string} endpoint
 * @param {{ publicKey: string, privateKey: string, subject: string }} signer
 * @param {Date} [now]
 */
export function signingHeader(endpoint, { publicKey, privateKey, subject }, now = new Date()) {
  const point = Buffer.from(publicKey, 'base64url');
  const key = createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33, 65).toString('base64url') },
  });
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + TOKEN_TTL_SECONDS, sub: subject };
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode(claims)}`;
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${unsigned}.${signature}, k=${publicKey}`;
}

/**
 * Gönderimin sonucu. `GONE`: anahtarımız değişmiş ya da adres geçersiz, kayıt silinir. `MISSING`: servis bu cihazı tanımıyor;
 * bildirimi yeni kapatıp açan telefonda bir süre kendiliğinden geçtiği için tek cevapla kayıt silinmez (`isDeviceGone`).
 * `RETRY`: servis yoğun ya da ulaşılamıyor. `REJECTED`: tekrar denemek sonucu değiştirmez.
 * @typedef {{ outcome: 'SENT' | 'GONE' | 'MISSING' | 'RETRY' | 'REJECTED', status: number | null, retryAfterMs?: number | null }} PushResult
 */

/** @param {string | null} header @returns {number | null} */
function retryAfterMs(header) {
  const seconds = Number(header);
  return header && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

/**
 * Tek cihaza gönderir; hata fırlatmaz.
 *
 * @param {{ endpoint: string, p256dh: string, auth: string }} device
 * @param {object} payload
 * @param {{ publicKey: string, privateKey: string, subject: string }} signer
 * @param {{ ttlSeconds: number, urgent: boolean, topic?: string }} options `topic`: telefon kapalıyken biriken aynı uyarıdan
 *   yalnız sonuncusu kalır
 * @returns {Promise<PushResult>}
 */
export async function sendPush(device, payload, signer, { ttlSeconds, urgent, topic }) {
  if (!isPushEndpoint(device.endpoint)) return { outcome: 'GONE', status: null };
  let response;
  try {
    response = await fetch(device.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Authorization: signingHeader(device.endpoint, signer),
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        TTL: String(ttlSeconds),
        Urgency: urgent ? 'high' : 'normal',
        ...(topic ? { Topic: topic } : {}),
      },
      body: encryptPayload(JSON.stringify(payload), device),
    });
  } catch {
    return { outcome: 'RETRY', status: null };
  }
  // Gövde okunmazsa bağlantı açık kalır.
  await response.arrayBuffer().catch(() => {});
  const { status } = response;
  if (response.ok) return { outcome: 'SENT', status };
  // 401 / 403: cihaz başka bir anahtara kayıtlı (anahtarımız yenilendi). Uygulama açılınca yeni anahtarla yeniden kaydolur.
  if (status === 401 || status === 403) return { outcome: 'GONE', status };
  if (status === 404 || status === 410) return { outcome: 'MISSING', status };
  if (status === 429 || status >= 500) return { outcome: 'RETRY', status, retryAfterMs: retryAfterMs(response.headers.get('retry-after')) };
  return { outcome: 'REJECTED', status };
}
