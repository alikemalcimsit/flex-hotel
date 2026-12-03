/**
 * Misafir uçlarının istemcisi. Oturum yok: kimlik adresteki imzalı bağlantıdır. Sunucu hatası `code` ile gelir;
 * ekran misafirin dilinde yazar (`errorText`).
 */
const API_URL = String(import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export class GuestError extends Error {
  /** @param {string} message @param {string} code @param {number} status @param {Record<string, string> | null} [fields] alan (soru) → ileti */
  constructor(message, code, status, fields = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

/**
 * @param {string} path `/public/...`
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal }} [options]
 */
export async function guestApi(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new GuestError('Bağlantı kurulamadı', 'NETWORK', 0);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    const code = response.status === 429 ? 'RATE_LIMIT' : response.status === 413 ? 'TOO_LARGE' : (payload?.code ?? (response.status === 404 ? 'NOT_FOUND' : 'UNKNOWN'));
    throw new GuestError(payload?.error ?? 'İstek başarısız', code, response.status, payload?.fields ?? null);
  }
  return payload?.data;
}

/** Misafir portalı uçları. @param {string} token */
export const portalPath = (token, rest = '') => `/public/portal/${encodeURIComponent(token)}${rest}`;
/** Oda servisi (41) uçları. @param {string} token */
export const roomServicePath = (token, rest = '') => `/public/room-service/${encodeURIComponent(token)}${rest}`;
/** Anket (55) uçları. @param {string} token */
export const surveyPath = (token) => `/public/survey/${encodeURIComponent(token)}`;

/** Sanal POS (50) misafir ödeme sayfası uçları. @param {string} code */
export const payPath = (code) => `/public/pay/${encodeURIComponent(code)}`;

/** QR menü (38): otel koduyla herkese açık menü. @param {string} hotelCode @param {string | null} [outletCode] */
export const publicMenuPath = (hotelCode, outletCode = null) =>
  `/public/menu/${encodeURIComponent(hotelCode)}${outletCode ? `?outlet=${encodeURIComponent(outletCode)}` : ''}`;

/** Sunucunun verdiği göreli adres (menü görseli) → tam adres. @param {string} path `/public/...` */
export const assetUrl = (path) => `${API_URL}${path}`;

/** Web sohbeti balonunun betiği (8) — aynı API sunucusundan. */
export const webchatScriptUrl = () => `${API_URL}/webchat/widget.js`;

/** Online paket sipariş (42'nin public sayfası): otel koduyla dükkân / sipariş. @param {string} hotelCode */
export const onlineShopPath = (hotelCode, rest = '') => `/public/online-order/${encodeURIComponent(hotelCode)}${rest}`;
/** Online siparişin takibi (imzalı bağlantı). @param {string} token */
export const onlineTrackPath = (token, rest = '') => `/public/online-order/track/${encodeURIComponent(token)}${rest}`;
