/**
 * Platform oturumunun saf tarafı (modül 72; React / Vite yok, testte de yüklenir).
 *
 * Platform (FlexAI ekibi) oturumu otel oturumundan AYRIDIR: kendi anahtarı, `sessionStorage` (sekme kapanınca biter,
 * `localStorage` değil), yenileme yok — token 4 saat yaşar, bitince yeniden giriş gerekir. Bitiş anı girişte
 * `expiresInSeconds`'tan, yoksa token'ın `exp` alanından hesaplanır; sunucu yine de her istekte doğrular.
 */

export const PLATFORM_STORAGE_KEY = 'hotelos.platform.auth';

/** Süresi bu kadardan az kalmış oturum "bitti" sayılır (istek yolda dolmasın). */
export const PLATFORM_EXPIRY_MARGIN_MS = 15_000;

/** @param {string | null | undefined} token @returns {number | null} bitiş anı (ms) */
export function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(atob(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Giriş yanıtından saklanacak oturum.
 * @param {{ accessToken?: string, expiresInSeconds?: number, user?: object }} login
 * @param {number} [now]
 * @returns {{ accessToken: string, expiresAt: number, user: object | null } | null} geçersiz yanıtta `null`
 */
export function buildPlatformSession(login, now = Date.now()) {
  if (!login || typeof login.accessToken !== 'string' || !login.accessToken) return null;
  const fromSeconds = Number.isFinite(login.expiresInSeconds) && login.expiresInSeconds > 0 ? now + login.expiresInSeconds * 1000 : null;
  const expiresAt = fromSeconds ?? tokenExpiryMs(login.accessToken);
  if (expiresAt === null) return null;
  return { accessToken: login.accessToken, expiresAt, user: login.user ?? null };
}

/**
 * @param {{ expiresAt?: number } | null | undefined} session
 * @param {number} [now]
 */
export function isPlatformSessionExpired(session, now = Date.now()) {
  if (!session || typeof session.expiresAt !== 'number') return true;
  return session.expiresAt - PLATFORM_EXPIRY_MARGIN_MS <= now;
}

/** Oturumun bitmesine kalan süre (ms, en az 0); oturum yoksa 0. @param {{ expiresAt?: number } | null} session @param {number} [now] */
export function platformSessionRemainingMs(session, now = Date.now()) {
  if (!session || typeof session.expiresAt !== 'number') return 0;
  return Math.max(0, session.expiresAt - PLATFORM_EXPIRY_MARGIN_MS - now);
}

/**
 * Depodan oturumu okur; bozuk, eksik ya da süresi dolmuşsa `null` döner ve kaydı siler.
 * @param {Pick<Storage, 'getItem' | 'removeItem'> | null | undefined} storage
 * @param {number} [now]
 */
export function readPlatformSession(storage, now = Date.now()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLATFORM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const session = typeof parsed?.accessToken === 'string' ? { accessToken: parsed.accessToken, expiresAt: parsed.expiresAt, user: parsed.user ?? null } : null;
    if (session && !isPlatformSessionExpired(session, now)) return session;
    storage.removeItem(PLATFORM_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

/** @param {Pick<Storage, 'setItem'> | null | undefined} storage @param {object} session */
export function writePlatformSession(storage, session) {
  try {
    storage?.setItem(PLATFORM_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Depo kapalı (gizli sekme): oturum yalnız bellekte kalır.
  }
}

/** @param {Pick<Storage, 'removeItem'> | null | undefined} storage */
export function clearPlatformSession(storage) {
  try {
    storage?.removeItem(PLATFORM_STORAGE_KEY);
  } catch {
    // Yok say.
  }
}
