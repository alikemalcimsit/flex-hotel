import { tNow } from '../i18n/translate.js';
import { checkAppLock, lockApp } from '../store/appLock.js';
import { useAuthStore } from '../store/auth.js';
import { askExportApproval } from '../store/exportApproval.js';
import { requestReauth } from '../store/reauth.js';
import { API_URL, ApiError } from './apiCore.js';
import { reportAnswer, reportNoAnswer } from './connection.js';

export { API_URL, ApiError };

/**
 * Giriş yapmış kullanıcının erişim token'ı. Sunucu kimliği ve otel bağlamını
 * buradan okur (modül 2 — RBAC); artık `x-actor` başlığı gönderilmez.
 */
function authHeader() {
  const token = useAuthStore.getState().accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Yanıt vermeyen istek için üst sınır. Sunucu takılırsa kullanıcı sonsuza kadar
 * spinner'a bakmasın — anlaşılır bir hata görsün.
 */
const REQUEST_TIMEOUT_MS = 20_000;

/** 401'i gerçek hata olan uçlar (yenileme döngüsüne girmez). */
const NO_REFRESH_PATHS = new Set([
  '/auth/login', '/auth/login/two-factor', '/auth/refresh', '/auth/logout', '/auth/password-reset', '/auth/password-reset/check', '/auth/password-reset/complete',
  '/auth/sso/providers', '/auth/sso/start', '/auth/sso/callback', '/auth/passkeys/challenge', '/auth/login/passkey', '/auth/unlock',
]);

/**
 * Yenilemenin sonucu. `ENDED`: sunucu oturumu artık tanımıyor → çıkılır. `UNAVAILABLE`: sunucuya ulaşılamadı ya da
 * sunucu yoğun → oturum durur, kişi atılmaz. `LOCKED`: uygulama kilitli (modül 73) → kilit ekranı açar, oturum durur.
 */
export const REFRESH = Object.freeze({ RENEWED: 'RENEWED', ENDED: 'ENDED', UNAVAILABLE: 'UNAVAILABLE', LOCKED: 'LOCKED' });

/**
 * Erişim token'ı 401 aldığında tek seferlik yenileme. Eşzamanlı 401'ler tek
 * yenileme isteğini paylaşır (token storm olmasın).
 * @type {Promise<string> | null}
 */
let refreshPromise = null;

/** Oturum anahtarını değiştiren işler bu tarayıcının bütün sekmelerinde sıraya girer. */
const SESSION_LOCK = 'hotelos.session';

/**
 * Yenileme anahtarı her kullanımda döner (modül 71): iki sekme aynı anahtarı aynı anda kullanmasın. Kilidi alan, önce öteki
 * sekmenin yazdığı oturumu okur. İç içe çağrılmaz (kilit kendini bekler). `navigator.locks` yalnız güvenli bağlantıda var;
 * yoksa sunucunun kısa toleransı yeter.
 *
 * @template T
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export function withSessionLock(work) {
  const run = () => {
    useAuthStore.getState().syncFromStorage();
    return work();
  };
  return globalThis.navigator?.locks ? navigator.locks.request(SESSION_LOCK, run) : run();
}

/** Süresi bu kadardan az kalmış token yenilenir (soket bağlanırken yolda dolmasın). */
const TOKEN_REFRESH_MARGIN_MS = 60_000;

/**
 * Token'ın bitiş anı (ms); okunamazsa `null`. İmza doğrulanmaz — yalnızca
 * "yenilemeli miyim" kararı için (asıl kontrol sunucuda).
 * @param {string | null} token
 */
export function tokenExpiresAt(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Geçerli bir erişim token'ı döner; süresi dolmak üzereyse önce yeniler. Soket
 * el sıkışması için: soket 401 alıp yenileme yapamaz, token'ı taze götürmeli.
 * @returns {Promise<string | null>}
 */
export async function ensureFreshAccessToken() {
  const { accessToken } = useAuthStore.getState();
  if (!accessToken) return null;
  const expiresAt = tokenExpiresAt(accessToken);
  if (expiresAt !== null && expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) return accessToken;
  await refreshSession(accessToken);
  return useAuthStore.getState().accessToken;
}

/** Bu durumlar oturumun bittiği anlamına gelmez: sunucu yeniden başlıyor, yoğun ya da istek sınırı doldu. */
const isTemporary = (status) => status >= 500 || status === 429 || status === 408;

/** @param {string | null} staleToken reddedilen ya da süresi dolan erişim token'ı; verilmezse her durumda yenilenir */
async function renewSession(staleToken) {
  const { accessToken, refreshToken } = useAuthStore.getState();
  if (!refreshToken) return REFRESH.ENDED;
  if (checkAppLock()) return REFRESH.LOCKED;
  // Beklerken başka sekme yenilemiş: onun aldığı token kullanılır.
  if (staleToken && accessToken !== staleToken) return REFRESH.RENEWED;
  let response;
  try {
    response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    reportNoAnswer();
    return REFRESH.UNAVAILABLE;
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body?.success) {
    // Yanıt gelene kadar bu sekmede çıkış yapıldıysa oturum geri açılmasın.
    const current = useAuthStore.getState().refreshToken;
    if (current !== refreshToken) return current ? REFRESH.RENEWED : REFRESH.ENDED;
    useAuthStore.getState().setSession(body.data);
    return REFRESH.RENEWED;
  }
  if (body?.code === 'SESSION_LOCKED') {
    lockApp();
    return REFRESH.LOCKED;
  }
  return response.ok || isTemporary(response.status) ? REFRESH.UNAVAILABLE : REFRESH.ENDED;
}

/**
 * Oturumu yeniler: yeni token, güncel rol ve izinler, iki adımlı giriş durumu.
 * @param {string | null} [staleToken] bkz. `renewSession`
 * @returns {Promise<string>} `REFRESH`
 */
export function refreshSession(staleToken = null) {
  refreshPromise ??= withSessionLock(() => renewSession(staleToken)).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

/** Reddedilen token için yenileme; oturum bittiyse kapatır ve hata fırlatır. @param {string | null} staleToken */
async function renewOrThrow(staleToken) {
  const result = await refreshSession(staleToken);
  if (result === REFRESH.RENEWED) return;
  if (result === REFRESH.LOCKED) throw new ApiError(tNow('auth.lockScreen.needed'), { code: 'SESSION_LOCKED', status: 423 });
  if (result === REFRESH.UNAVAILABLE) throw new ApiError('Sunucuya ulaşılamıyor. Biraz sonra tekrar deneyin.', { code: 'NETWORK' });
  // Başka sekmede çıkıldıysa oturum zaten kapandı; giriş ekranı "süre doldu" demesin.
  if (useAuthStore.getState().user) useAuthStore.getState().logout({ expired: true });
  throw new ApiError('Oturumunuz sona erdi, lütfen tekrar giriş yapın.', { code: 'UNAUTHORIZED', status: 401 });
}

/**
 * Backend'e istek atar, `{ success, data, error }` zarfını açar.
 *
 * 401 alınırsa (erişim token'ı süresi doldu) bir kez `/auth/refresh` denenir ve
 * istek tekrarlanır; sunucu oturumu artık tanımıyorsa oturum kapatılır — `RequireAuth`
 * kullanıcıyı giriş ekranına düşürür.
 *
 * Hassas işlemde sunucu şifreyi yeniden isteyebilir (403 `REAUTH_REQUIRED`, modül 71): şifre penceresi burada açılır,
 * doğrulanınca aynı istek bir kez tekrarlanır. Ekranların ayrıca bir şey yapması gerekmez.
 *
 * @param {string} path
 * @param {RequestInit & { _noAuthRetry?: boolean, _noReauth?: boolean }} [options]
 */
export async function api(path, options = {}) {
  let response;
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const { headers: extraHeaders, _noAuthRetry, _noReauth, ...rest } = options;
  const sentToken = useAuthStore.getState().accessToken;

  try {
    response = await fetch(`${API_URL}${path}`, {
      signal: timeout,
      ...rest,
      // Başlıklar en son birleştirilir: `options.headers` verilseydi eskiden
      // bütün başlıkları (Authorization dahil) sessizce eziyordu. İçerik tipi
      // yalnızca gövde varken gönderilir.
      headers: {
        ...(rest.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...authHeader(),
        ...(extraHeaders ?? {}),
      },
    });
    reportAnswer();
  } catch (error) {
    if (error?.name !== 'AbortError') reportNoAnswer();
    if (error?.name === 'TimeoutError') {
      throw new ApiError('Sunucu zamanında yanıt vermedi. Lütfen tekrar deneyin.', { code: 'TIMEOUT' });
    }
    // Ağ hatası: sunucu kapalı, DNS yok, CORS engeli.
    throw new ApiError('Sunucuya ulaşılamıyor. İnternet bağlantınızı kontrol edip yeniden deneyin.', { code: 'NETWORK' });
  }

  // Token süresi dolmuş: bir kez yenile ve isteği tekrarla. Giriş / yenileme /
  // çıkış bu döngünün dışında — 401'leri gerçek hatadır. (Otel listesi ve otel
  // geçişi oturum ister: onlar da yenilenip tekrarlanır.)
  if (response.status === 401 && !_noAuthRetry && !NO_REFRESH_PATHS.has(path)) {
    await renewOrThrow(sentToken);
    return api(path, { ...options, _noAuthRetry: true });
  }

  const body = await response.json().catch(() => null);

  if (response.status === 403 && body?.code === 'REAUTH_REQUIRED' && !_noReauth) {
    if (await requestReauth()) return api(path, { ...options, _noReauth: true });
    throw new ApiError(tNow('auth.reauth.cancelled'), { code: 'REAUTH_CANCELLED', status: 403 });
  }

  if (response.status === 403 && body?.code === 'EXPORT_APPROVAL_REQUIRED') throw exportApprovalError(body);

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

/** İkinci yetkilinin onayını bekleyen dosya (modül 71): onay penceresini açar, indirme düşer. @param {any} body */
function exportApprovalError(body) {
  askExportApproval(body.details);
  return new ApiError(tNow('components.exportApproval.blocked'), { code: body.code, details: body.details, status: 403 });
}

/**
 * Yetki isteyen dosya (ör. kayıp eşya fotoğrafı). `<img src>` oturum başlığı
 * gönderemez; dosya oturumla çekilip `Blob` olarak döner (token süresi
 * dolmuşsa bir kez yenilenir). Sunucunun önbellek başlığı geçerlidir: aynı
 * fotoğraf ikinci kez ağdan inmez.
 *
 * @param {string} path
 * @param {{ signal?: AbortSignal, onPrompt?: () => void }} [options] `onPrompt`: bu sekmede şifre ya da onay penceresi açılıyor
 * @returns {Promise<Blob>}
 */
export async function apiBlob(path, { signal, onPrompt } = {}) {
  const send = async () => {
    try {
      return await fetch(`${API_URL}${path}`, { signal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: authHeader() });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new ApiError('Dosya indirilemedi. Bağlantıyı kontrol edin.', { code: 'NETWORK' });
    }
  };
  const sentToken = useAuthStore.getState().accessToken;
  let response = await send();
  if (response.status === 401) {
    await renewOrThrow(sentToken);
    response = await send();
  }
  if (!response.ok) {
    let body = await response.json().catch(() => null);
    // Kişisel veri içeren dosya şifreyi yeniden isteyebilir (`api` ile aynı kural).
    if (response.status === 403 && body?.code === 'REAUTH_REQUIRED') {
      onPrompt?.();
      if (!(await requestReauth())) throw new ApiError(tNow('auth.reauth.cancelled'), { code: 'REAUTH_CANCELLED', status: 403 });
      response = await send();
      if (response.ok) return response.blob();
      body = await response.json().catch(() => null);
    }
    if (response.status === 403 && body?.code === 'EXPORT_APPROVAL_REQUIRED') {
      onPrompt?.();
      throw exportApprovalError(body);
    }
    throw new ApiError(body?.error ?? `Dosya açılamadı (HTTP ${response.status})`, { code: body?.code, status: response.status });
  }
  return response.blob();
}

/**
 * Sorgu parametrelerini yolun sonuna ekler; boş/undefined olanları atar.
 * @param {string} path
 * @param {Record<string, unknown>} [params]
 */
export function withQuery(path, params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

/** @param {string} path @param {unknown} body */
export const apiPost = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });

/** @param {string} path @param {unknown} body */
export const apiPut = (path, body) => api(path, { method: 'PUT', body: JSON.stringify(body) });

/** @param {string} path @param {unknown} body */
export const apiPatch = (path, body) => api(path, { method: 'PATCH', body: JSON.stringify(body) });

/** @param {string} path */
export const apiDelete = (path) => api(path, { method: 'DELETE' });
