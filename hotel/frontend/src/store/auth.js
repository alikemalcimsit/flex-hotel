import { create } from 'zustand';
import { apiPost } from '../lib/api.js';
import { setLicensedModules } from '../lib/licensedModules.js';
import { offlineSnapshots } from '../lib/offlineSnapshot.js';

const STORAGE_KEY = 'hotelos.auth';

/** Boş oturum. */
/**
 * `modules`: otelin açık modül anahtarları (modül 72; `null` = bilinmiyor → hepsi görünür: eski kayıtlı oturum ya da sunucu
 * henüz göndermiyor). `license`: kısa özet (paket adı, durum, kalan gün).
 */
const EMPTY = { user: null, permissions: [], hotel: null, hotelCount: 1, modules: null, license: null, accessToken: null, refreshToken: null };

function readStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw);
    return {
      user: parsed.user ?? null,
      permissions: parsed.permissions ?? [],
      hotel: parsed.hotel ?? null,
      hotelCount: parsed.hotelCount ?? 1,
      modules: Array.isArray(parsed.modules) ? parsed.modules : null,
      license: parsed.license ?? null,
      accessToken: parsed.accessToken ?? null,
      refreshToken: parsed.refreshToken ?? null,
    };
  } catch {
    return { ...EMPTY };
  }
}

function persist(session) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

// Menü fonksiyonları oturumdaki lisansı buradan okur (modül 72); açılışta kayıtlı oturumdan, her yazımda yenilenir.
const initialSession = readStored();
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

  /** Giriş/yenileme sonrası tam oturumu yazar. */
  setSession: (session) => {
    const next = {
      user: session.user ?? null,
      permissions: session.permissions ?? [],
      hotel: session.hotel ?? null,
      hotelCount: session.hotelCount ?? 1,
      modules: Array.isArray(session.modules) ? session.modules : null,
      license: session.license ?? null,
      accessToken: session.accessToken ?? null,
      refreshToken: session.refreshToken ?? null,
    };
    persist(next);
    setLicensedModules(next.modules);
    set({ ...next, signedOutByUser: false });
  },

  /**
   * Oturumdaki kullanıcıyı yeni bir kopyayla günceller (ör. dil / gösterim para birimi tercihi — modül 60);
   * token'lar ve izinler aynı kalır. Oturum yoksa bir şey yapmaz.
   * @param {Record<string, unknown>} patch
   */
  updateUser: (patch) => {
    const { user, permissions, hotel, hotelCount, modules, license, accessToken, refreshToken } = get();
    if (!user) return;
    // Oturumun oteli de saklanır (modül 63): yoksa sayfa yenilenince üst bar ve otel seçici oteli kaybeder.
    const next = { user: { ...user, ...patch }, permissions, hotel, hotelCount, modules, license, accessToken, refreshToken };
    persist(next);
    set(next);
  },

  /**
   * Oturumu kapatır. `expired`: oturum süresi doldu (api) — giriş sonrası kalınan sayfaya dönülür; kullanıcının kendi
   * çıkışında dönülmez (bir sonraki kullanıcı önceki kişinin sayfasına düşmesin).
   * @param {{ expired?: boolean }} [options]
   */
  logout: ({ expired = false } = {}) => {
    const { refreshToken } = get();
    // Sunucuda refresh token'ı iptal et (best-effort — ağ hatası oturumu yine kapatır).
    if (refreshToken) apiPost('/auth/logout', { refreshToken }).catch(() => {});
    localStorage.removeItem(STORAGE_KEY);
    // Çevrimdışı ön büro (modül 70): şifre anahtarı ve misafir listeleri bu tarayıcıda kalmasın.
    offlineSnapshots?.clear().catch(() => {});
    setLicensedModules(null);
    set({ ...EMPTY, signedOutByUser: !expired });
  },
}));
