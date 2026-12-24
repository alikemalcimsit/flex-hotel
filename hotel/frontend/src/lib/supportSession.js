/**
 * Destek oturumunun saf tarafı (modül 71; React / Vite yok, testte de yüklenir).
 *
 * FlexAI ekibi, otelin onayladığı süre boyunca otelin panelini bu oturumla açar. Kayıt `sessionStorage`'dadır: yalnız bu sekmeyi
 * etkiler, sekme kapanınca biter ve aynı tarayıcıda açık olan bir otel oturumuna (`localStorage`) dokunmaz.
 */

export const SUPPORT_STORAGE_KEY = 'hotelos.support';

const endsAt = (session) => new Date(session?.support?.expiresAt ?? 0).getTime();

/** Erişimin bitmesine kalan süre (ms, en az 0). @param {{ support?: { expiresAt: string } | null } | null} session */
export const supportRemainingMs = (session, now = Date.now()) => Math.max(0, endsAt(session) - now);

/**
 * Depodaki destek oturumu; yoksa, bozuksa ya da süresi dolduysa `null` (kayıt da silinir).
 * @param {Pick<Storage, 'getItem' | 'removeItem'> | null | undefined} storage
 */
export function readSupportSession(storage, now = Date.now()) {
  try {
    const raw = storage?.getItem(SUPPORT_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (typeof session?.accessToken === 'string' && supportRemainingMs(session, now) > 0) return session;
    storage.removeItem(SUPPORT_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

/** @param {Pick<Storage, 'setItem'>} storage @param {object} session `POST /platform/support-access/:id/open` yanıtı */
export function writeSupportSession(storage, session) {
  storage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify(session));
}

/** @param {Pick<Storage, 'removeItem'> | null | undefined} storage */
export function clearSupportSession(storage) {
  try {
    storage?.removeItem(SUPPORT_STORAGE_KEY);
  } catch {
    // Depo kapalı: kayıt zaten yoktur.
  }
}

/** Erişim durumunun rozet rengi (otel ve platform ekranı aynı). */
export const SUPPORT_STATE_TONES = Object.freeze({
  PENDING: 'warning',
  ACTIVE: 'danger',
  DENIED: 'neutral',
  CANCELLED: 'neutral',
  ENDED: 'neutral',
  EXPIRED: 'neutral',
  TIMED_OUT: 'neutral',
});

/** Destek bittiğinde dönülen platform sayfası. @param {string} hotelId */
export const supportReturnPath = (hotelId) => `/platform/oteller/${hotelId}`;
