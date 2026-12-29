/**
 * Google / Microsoft sayfasına giden girişin tarayıcıdaki izi (modül 71). Dönüş yalnız girişi başlatan sekmede tamamlanır; kayıt
 * bir kez okunur.
 */

const STORAGE_KEY = 'flexhotel.sso';

/** @returns {Storage | null} gizli pencerede ya da engelliyse null */
function storage() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {{ state: string, flowToken: string, from?: string, isLocalePicked: boolean }} flow
 * @returns {boolean} false: tarayıcı saklamaya izin vermiyor, giriş tamamlanamaz
 */
export function saveSsoFlow(flow) {
  try {
    storage().setItem(STORAGE_KEY, JSON.stringify(flow));
    return true;
  } catch {
    return false;
  }
}

/**
 * Bu dönüşe ait kayıt; okununca silinir. Başka bir girişin kaydı silinmez.
 * @param {string | null} state adresteki `state`
 * @returns {{ state: string, flowToken: string, from?: string, isLocalePicked: boolean } | null}
 */
export function takeSsoFlow(state) {
  const store = storage();
  if (!store || !state) return null;
  try {
    const flow = JSON.parse(store.getItem(STORAGE_KEY) ?? 'null');
    if (flow?.state !== state) return null;
    store.removeItem(STORAGE_KEY);
    return flow;
  } catch {
    return null;
  }
}

/** Kişi sağlayıcının sayfasında vazgeçti. */
const DENIED = 'access_denied';

/**
 * Sağlayıcının adrese yazdığı yanıt.
 * @param {string} search `?code=…&state=…` ya da `?error=…&state=…`
 * @param {boolean} [hasSession] oturum açık mı
 * @returns {{ state: string | null, code: string | null, isDone: boolean, failure: 'CANCELLED' | 'UNAUTHORIZED' | 'EXPIRED' | null }}
 *   `isDone`: giriş az önce bitti. Kişinin kayıtlı dili ekranınkinden farklıysa sayfa o anda yeniden kurulur ve adreste yanıt kalmamıştır.
 */
export function ssoAnswerOf(search, hasSession = false) {
  const query = new URLSearchParams(search);
  const [state, code, error] = ['state', 'code', 'error'].map((key) => query.get(key));
  if (hasSession && !code && !error) return { state, code, isDone: true, failure: null };
  return { state, code, isDone: false, failure: error ? (error === DENIED ? 'CANCELLED' : 'UNAUTHORIZED') : code ? null : 'EXPIRED' };
}

const TEXT_BY_CODE = Object.freeze({
  CANCELLED: 'auth.sso.error.cancelled',
  EXPIRED: 'auth.sso.error.expired',
  SSO_NOT_ALLOWED: 'auth.sso.error.notAllowed',
  SSO_ACCOUNT_MISMATCH: 'auth.sso.error.mismatch',
  SSO_UNAVAILABLE: 'auth.sso.error.unavailable',
  SSO_NOT_CONFIGURED: 'auth.sso.error.unavailable',
  UNAUTHORIZED: 'auth.sso.error.failed',
});

/**
 * Hatanın kişiye gösterilecek metni; bilinmeyen kodda sunucunun iletisi.
 * @param {(key: string, vars?: object) => string} t
 * @param {{ code?: string, message?: string, details?: { provider?: string, email?: string | null } }} error
 * @param {Record<string, string>} providerLabels
 */
export function ssoErrorText(t, error, providerLabels) {
  const key = TEXT_BY_CODE[error.code];
  if (!key) return error.message ?? t('auth.sso.error.failed');
  return t(key, { provider: providerLabels[error.details?.provider] ?? 'Google / Microsoft', email: error.details?.email ?? t('auth.sso.thisAccount') });
}
