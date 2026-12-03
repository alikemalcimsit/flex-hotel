import { API_URL, ApiError } from './apiCore.js';
import { usePlatformAuthStore } from '../store/platformAuth.js';

/**
 * Platform (FlexAI ekibi) API istemcisi — modül 72. YALNIZ platform token'ını gönderir; otel token'ı bu dosyada yok
 * (ve `lib/api.js` de platform token'ını bilmez). Yenileme yok: 401 → oturum kapanır, `PlatformGuard` giriş ekranına döner.
 */

const REQUEST_TIMEOUT_MS = 20_000;

/**
 * @param {string} path `/platform/...` ile başlayan yol
 * @param {RequestInit} [options]
 */
export async function platformApi(path, options = {}) {
  const store = usePlatformAuthStore.getState();
  if (!store.isActive()) throw new ApiError('Platform oturumu sona erdi, lütfen tekrar giriş yapın.', { code: 'UNAUTHORIZED', status: 401 });

  const { headers: extraHeaders, ...rest } = options;
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...rest,
      headers: {
        ...(rest.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(extraHeaders ?? {}),
        Authorization: `Bearer ${usePlatformAuthStore.getState().accessToken}`,
      },
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new ApiError('Sunucu zamanında yanıt vermedi. Lütfen tekrar deneyin.', { code: 'TIMEOUT' });
    throw new ApiError('Sunucuya ulaşılamıyor. Backend çalışıyor mu?', { code: 'NETWORK' });
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    usePlatformAuthStore.getState().logout();
    throw new ApiError(body?.error ?? 'Platform oturumu sona erdi, lütfen tekrar giriş yapın.', { code: 'UNAUTHORIZED', status: 401 });
  }
  if (!response.ok || !body?.success) {
    throw new ApiError(body?.error ?? `Beklenmeyen cevap (HTTP ${response.status})`, {
      code: body?.code,
      fields: body?.fields,
      details: body?.details,
      status: response.status,
    });
  }
  return body.data;
}

/**
 * Platform girişi: token henüz yok, bu yüzden `platformApi`'den ayrı. Başarıda oturumu yazar.
 * @param {string} email @param {string} password
 */
export async function platformLogin(email, password) {
  let response;
  try {
    response = await fetch(`${API_URL}/platform/auth/login`, {
      method: 'POST',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new ApiError('Sunucuya ulaşılamıyor. Backend çalışıyor mu?', { code: 'NETWORK' });
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    throw new ApiError(body?.error ?? `Giriş başarısız (HTTP ${response.status})`, { code: body?.code, fields: body?.fields, status: response.status });
  }
  if (!usePlatformAuthStore.getState().setSession(body.data)) throw new ApiError('Giriş yanıtı geçersiz.', { code: 'BAD_RESPONSE' });
  return body.data.user;
}

/** @param {string} path @param {unknown} body */
export const platformPost = (path, body) => platformApi(path, { method: 'POST', body: JSON.stringify(body) });

/** @param {string} path @param {unknown} body */
export const platformPut = (path, body) => platformApi(path, { method: 'PUT', body: JSON.stringify(body) });
