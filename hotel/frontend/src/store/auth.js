import { create } from 'zustand';
import { apiPost } from '../lib/api.js';
import { dropDevicePush } from '../lib/devicePush.js';
import { setLicensedModules } from '../lib/licensedModules.js';
import { offlineSnapshots } from '../lib/offlineSnapshot.js';
import { cacheStore } from '../lib/offline/stores.js';
import { clearSupportSession, readSupportSession, supportReturnPath, writeSupportSession } from '../lib/supportSession.js';

const STORAGE_KEY = 'hotelos.auth';

/**
 * Oturumun alanları; eksikse boş değerleri (eski kayıtlı oturum da okunabilsin).
 * `modules`: otelin açık modül anahtarları (modül 72; `null` = bilinmiyor → hepsi görünür: eski kayıtlı oturum ya da sunucu
 * henüz göndermiyor). `license`: kısa özet (paket adı, durum, kalan gün). `security` (modül 71): bu cihazın oturumu ve iki
 * adımlı giriş durumu; `null` = eski kayıtlı oturum, ilk yenilemede dolar. `support` (modül 71): dolu ise bu sekme FlexAI
 * ekibinin destek oturumudur — yalnız görür, yenilenmez, kaydı `sessionStorage`'dadır.
 */
const sessionFields = (source) => ({
  user: source?.user ?? null,
  permissions: source?.permissions ?? [],
  hotel: source?.hotel ?? null,
  hotelCount: source?.hotelCount ?? 1,
  modules: Array.isArray(source?.modules) ? source.modules : null,
  license: source?.license ?? null,
  security: source?.security ?? null,
  accessToken: source?.accessToken ?? null,
  refreshToken: source?.refreshToken ?? null,
  support: source?.support ?? null,
});

/** Sekmeye özel depo; tarayıcı dışında (test) ya da kapalıysa `null`. */
const tabStorage = () => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

function readStored() {
  try {
    return sessionFields(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    return sessionFields(null);
  }
}

function persist(session) {
  // Destek oturumu bu tarayıcıdaki otel oturumunun üstüne yazılmaz.
  if (session.support) {
    writeSupportSession(tabStorage(), session);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

// Menü fonksiyonları oturumdaki lisansı buradan okur (modül 72); açılışta kayıtlı oturumdan, her yazımda yenilenir.
const supportSession = readSupportSession(tabStorage());
const initialSession = supportSession ? sessionFields(supportSession) : readStored();
setLicensedModules(initialSession.modules);

/**
 * Oturum durumu (modül 2 — gerçek giriş).
 *
 * Backend `/auth/login` yanıtı `{ user, permissions, hotel, hotelCount, accessToken, refreshToken }`
 * saklanır. `hotel`: oturumun açık olduğu otel (zincirde otel seçiciyle değişir, modül 63);
 * `hotelCount`: kişinin erişebildiği otel sayısı (1'den fazlaysa üst barda seçici çıkar).
 * `modules` / `license` (modül 72): otelin lisansı — menü ve `useModule` buna bakar.
 * `permissions` sunucudan gelir ve açık otelin rol matrisindendir — arayüzdeki
 * menü/buton gizleme buna bakar (asıl kontrol yine sunucuda). Token yenileme
 * `lib/api.js`'te.
 */
export const useAuthStore = create((set, get) => ({
  ...initialSession,
  /** Oturum kullanıcının "Çıkış yap"ıyla mı kapandı (süresi dolunca false): giriş sayfası önceki sayfaya dönmesin. */
  signedOutByUser: false,
  /** Giriş ekranının açıklaması: oturum süresi doldu ya da başka yerden kapatıldı (`EXPIRED` | null). */
  signOutNotice: null,
  /** Son değişiklik bu tarayıcının başka sekmesinden mi geldi (otel geçişi orada yapıldıysa ekran bunu söyler). */
  fromOtherTab: false,

  /** Giriş/yenileme sonrası tam oturumu yazar. */
  setSession: (session) => {
    const next = sessionFields(session);
    // Bu sekmede otel girişi yapıldıysa eski destek oturumu sayfa yenilenince geri gelmesin.
    if (!next.support) clearSupportSession(tabStorage());
    persist(next);
    setLicensedModules(next.modules);
    set({ ...next, signedOutByUser: false, signOutNotice: null, fromOtherTab: false });
  },

  /**
   * Oturumu tarayıcının deposundan yeniden okur. Sekmeler aynı oturumu paylaşır: yenileme anahtarı her kullanımda döner,
   * eski anahtarla kalan sekme bir süre sonra bütün oturumu kapattırırdı (modül 71). Başka sekmede çıkılmışsa burada da
   * çıkılır.
   */
  syncFromStorage: () => {
    const current = get();
    // Destek oturumu öteki sekmelerin otel oturumunu izlemez.
    if (current.support) return;
    const stored = readStored();
    if (stored.accessToken === current.accessToken && stored.refreshToken === current.refreshToken) return;
    setLicensedModules(stored.modules);
    set({ ...stored, fromOtherTab: true, signedOutByUser: !stored.user, signOutNotice: null });
  },

  /**
   * Oturumdaki kullanıcıyı yeni bir kopyayla günceller (ör. dil / gösterim para birimi tercihi — modül 60);
   * token'lar ve izinler aynı kalır. Oturum yoksa bir şey yapmaz.
   * @param {Record<string, unknown>} patch
   */
  updateUser: (patch) => {
    const current = get();
    if (!current.user) return;
    // Bütün alanlar saklanır (modül 63): oteli eksik kayıt, sayfa yenilenince üst barı ve otel seçiciyi boş bırakırdı.
    const next = { ...sessionFields(current), user: { ...current.user, ...patch } };
    persist(next);
    set(next);
  },

  /**
   * Bu cihazın güvenlik bilgisini günceller (yüz / parmak izi, uygulama kilidi — modül 73). Önce depodaki oturum okunur: öteki
   * sekmenin yenilediği anahtarın üstüne eskisi yazılmasın.
   * @param {{ passkey?: { id: string, credentialId: string } | null, lockMinutes?: number | null }} patch
   */
  updateSecurity: (patch) => {
    get().syncFromStorage();
    const current = get();
    if (!current.user) return;
    const next = { ...sessionFields(current), security: { ...current.security, ...patch } };
    persist(next);
    set(next);
  },

  /**
   * Oturumu kapatır. `expired`: oturum süresi doldu (api) — giriş sonrası kalınan sayfaya dönülür; kullanıcının kendi
   * çıkışında dönülmez (bir sonraki kullanıcı önceki kişinin sayfasına düşmesin). Destek oturumunda platform sayfasına dönülür:
   * sayfa baştan yüklenir, otelin verisi bellekte kalmaz.
   *
   * Gönderilmeyi bekleyen işler (modül 73) silinmez: kişi bu cihazdan yeniden girince gider. Çıkış düğmesi bunu önce söyler
   * (`components/work/useLogout.jsx`).
   * @param {{ expired?: boolean }} [options]
   */
  logout: ({ expired = false } = {}) => {
    const { refreshToken, support } = get();
    if (support) {
      clearSupportSession(tabStorage());
      globalThis.location.assign(supportReturnPath(support.hotelId));
      return;
    }
    // Sunucuda oturumu kapat (best-effort — ağ hatası buradaki oturumu yine kapatır). Süresi dolan zaten kapalıdır.
    if (refreshToken && !expired) apiPost('/auth/logout', { refreshToken }).catch(() => {});
    localStorage.removeItem(STORAGE_KEY);
    // Çevrimdışı ön büronun (modül 70) ve telefonun son verileri bu tarayıcıda kalmasın.
    Promise.all([offlineSnapshots?.clear(), cacheStore?.clear()]).catch(() => {});
    // Telefon bildirimi (modül 73): çıkan kişinin uyarısı bu cihaza düşmesin.
    dropDevicePush();
    setLicensedModules(null);
    set({ ...sessionFields(null), signedOutByUser: !expired, signOutNotice: expired ? 'EXPIRED' : null, fromOtherTab: false });
  },
}));

// Başka sekme girdi, çıktı, otel değiştirdi ya da anahtarı yeniledi: bu sekme de aynı oturumda kalsın (`key: null` = depo silindi).
globalThis.addEventListener?.('storage', (event) => {
  if (event.key === STORAGE_KEY || event.key === null) useAuthStore.getState().syncFromStorage();
});
