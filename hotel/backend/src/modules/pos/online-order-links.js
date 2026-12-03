import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ONLINE_ORDER_CHALLENGE_TTL_MS, ONLINE_ORDER_POW_BITS, onlineOrderTrackPath, powLeadingZeroBits } from '@hotelos/hotel-contracts';
import { resolveJwtSecret } from '../../lib/http-security.js';

/**
 * Online paket siparişin imzaları (modül 42'nin public sayfası): müşterinin takip bağlantısı ve işlem sorusu.
 *
 * - **Takip bağlantısı** `/misafir/siparis/takip/<sipariş kimliği>.<imza>`: imza, JWT sırrından türetilen anahtarla
 *   sipariş kimliği + siparişin rastgele değerinin HMAC'i (oda servisi bağlantısının kalıbı) — veritabanı okunsa da
 *   bağlantı üretilemez. Doğrulama sabit sürede.
 * - **İşlem sorusu** (captcha yerine): `<bitiş anı>.<rastgele>.<imza>`; tarayıcı `sha256("<soru>:<sayı>")` özeti
 *   `ONLINE_ORDER_POW_BITS` sıfır bitle başlayan sayıyı bulur (ortalama 65 bin deneme, telefonda ~1 sn). Soru tek
 *   kullanımlıktır (siparişte tekil anahtar), süresi `ONLINE_ORDER_CHALLENGE_TTL_MS`.
 *
 * Bu dosya Prisma bilmez: Sanal POS (geri dönüş sayfası) da buradan adres üretir, döngüsel bağımlılık yok.
 */

const NONCE_BYTES = 24;

let trackKey = null;
let challengeKey = null;
const derive = (label) => createHmac('sha256', resolveJwtSecret({ warn: () => {} })).update(label).digest();
const keys = () => {
  trackKey ??= derive('hotelos:online-order-track:v1');
  challengeKey ??= derive('hotelos:online-order-challenge:v1');
  return { trackKey, challengeKey };
};

/** Siparişin takip değerinin rastgele kısmı. */
export const newTrackingNonce = () => randomBytes(NONCE_BYTES).toString('base64url');

/** @param {string} orderId @param {string} nonce */
const trackSignature = (orderId, nonce) => createHmac('sha256', keys().trackKey).update(`${orderId}.${nonce}`).digest('base64url');

/** @param {{ id: string, trackingNonce: string }} order */
export const trackingToken = (order) => `${order.id}.${trackSignature(order.id, order.trackingNonce)}`;

/**
 * Belirtecin sipariş kimliği (imza ayrıca `verifyTrackingToken` ile).
 * @param {string} token
 */
export const trackingOrderId = (token) => token.split('.')[0];

/**
 * @param {string} token @param {{ id: string, trackingNonce: string }} order
 * @returns {boolean}
 */
export function verifyTrackingToken(token, order) {
  const given = Buffer.from(token.split('.')[1] ?? '');
  const expected = Buffer.from(trackSignature(order.id, order.trackingNonce));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Takip sayfasının tam adresi (misafir portalının dış adresiyle; yoksa göreli).
 * @param {string | null} publicBaseUrl @param {{ id: string, trackingNonce: string }} order
 */
export const trackingUrl = (publicBaseUrl, order) => `${(publicBaseUrl ?? '').replace(/\/+$/, '')}${onlineOrderTrackPath(trackingToken(order))}`;

/* ══════════════════ İşlem sorusu ══════════════════ */

/** @param {string} body */
const challengeSignature = (body) => createHmac('sha256', keys().challengeKey).update(body).digest('base64url');

/**
 * Yeni soru (otel koduna bağlı: başka otelin sayfasında çözülen soru burada geçmez).
 * @param {string} hotelCode @param {Date} [now]
 * @returns {{ token: string, bits: number, expiresAt: string }}
 */
export function issueChallenge(hotelCode, now = new Date()) {
  const expires = now.getTime() + ONLINE_ORDER_CHALLENGE_TTL_MS;
  const body = `${expires}.${randomBytes(12).toString('base64url')}`;
  return { token: `${body}.${challengeSignature(`${hotelCode}|${body}`)}`, bits: ONLINE_ORDER_POW_BITS, expiresAt: new Date(expires).toISOString() };
}

/**
 * Çözümü doğrular. Hata metni bilinçli olarak tek (neyin tutmadığı söylenmez).
 * @param {string} hotelCode @param {{ token: string, nonce: string }} answer @param {Date} [now]
 * @returns {{ ok: true, key: string } | { ok: false }}
 */
export function verifyChallenge(hotelCode, answer, now = new Date()) {
  const parts = answer.token.split('.');
  if (parts.length !== 3) return { ok: false };
  const [expires, random, signature] = parts;
  const body = `${expires}.${random}`;
  const expected = Buffer.from(challengeSignature(`${hotelCode}|${body}`));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false };
  if (!(Number(expires) > now.getTime())) return { ok: false };
  const digest = createHash('sha256').update(`${answer.token}:${answer.nonce}`).digest('hex');
  if (powLeadingZeroBits(digest) < ONLINE_ORDER_POW_BITS) return { ok: false };
  // Tekil anahtar: aynı soru ikinci siparişte kullanılamaz.
  return { ok: true, key: createHash('sha256').update(body).digest('base64url').slice(0, 32) };
}
