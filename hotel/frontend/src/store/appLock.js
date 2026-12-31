import { create } from 'zustand';
import { useAuthStore } from './auth.js';

/**
 * Uygulama kilidi (modül 73, 2. parça): telefondaki uygulama arka planda seçilen süre kadar kalınca yüz / parmak izi ya da şifre
 * istenir. Süre bu cihazda, son görülme anından ölçülür; sunucu da kilitli oturumu yenilemez, yani depoyu kurcalayan yalnız
 * dakikalar kazanır. Oturum kapanmaz, yarım kalan form durur.
 *
 * Panel ve telefon uygulaması aynı cihazda aynı kaydı kullanır: birinden öbürüne geçmek kilitlemez.
 */

const SEEN_KEY = 'hotelos.lock.seenAt';
const TICK_MS = 15_000;
const MINUTE_MS = 60_000;

export const useAppLock = create(() => ({ isLocked: false }));
export const useIsLocked = () => useAppLock((state) => state.isLocked);

/** Oturumun kilit süresi; kilidi olmayan oturumda null. */
const lockMinutesOf = ({ user, support, security }) => (user && !support && security?.passkey ? (security.lockMinutes ?? null) : null);

const readSeen = () => {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || null;
  } catch {
    return null;
  }
};
const writeSeen = (now) => {
  try {
    localStorage.setItem(SEEN_KEY, String(now));
  } catch {
    // Depo kapalıysa kayıt yoktur: bir sonraki açılış kilitli başlar.
  }
};

/**
 * Süre doldu mu? Kayıt yoksa ya da telefonun saati geri alınmışsa da kilitlenir.
 * @param {{ lockMinutes: number | null, seenAt: number | null, now: number }} input
 */
export function isLockDue({ lockMinutes, seenAt, now }) {
  if (!lockMinutes) return false;
  if (!seenAt) return true;
  const away = now - seenAt;
  return away >= lockMinutes * MINUTE_MS || away < -MINUTE_MS;
}

/**
 * Kilitli mi? Süre dolduysa kilitler. Son görülme anı yalnız kilitli değilken ve denetimden sonra yazılır.
 * @param {{ isSeen?: boolean }} [options] kişi şu an ekranda mı
 */
export function checkAppLock({ isSeen = false } = {}) {
  if (useAppLock.getState().isLocked) return true;
  const lockMinutes = lockMinutesOf(useAuthStore.getState());
  if (!lockMinutes) return false;
  const now = Date.now();
  if (isLockDue({ lockMinutes, seenAt: readSeen(), now })) {
    useAppLock.setState({ isLocked: true });
    return true;
  }
  if (isSeen) writeSeen(now);
  return false;
}

/** Sunucu oturumu kilitli saydı: sayfa yenilense de kilit durur. */
export function lockApp() {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    // Kayıt zaten okunamıyor.
  }
  useAppLock.setState({ isLocked: true });
}

/** Kişi kendini doğruladı ya da yeni girdi. */
export function openApp() {
  writeSeen(Date.now());
  useAppLock.setState({ isLocked: false });
}

/** Ekran çizilmeden önce bir kez çağrılır: kilitli açılışta içerik bir an bile görünmesin. */
export function startAppLock() {
  const isVisible = () => document.visibilityState === 'visible';
  checkAppLock({ isSeen: isVisible() });
  // Ekrandan ayrılırken de yazılır: süre o andan sayılır.
  document.addEventListener('visibilitychange', () => checkAppLock({ isSeen: true }));
  setInterval(() => checkAppLock({ isSeen: isVisible() }), TICK_MS);
  // Kilit öteki sekmede açıldı.
  window.addEventListener('storage', ({ key }) => {
    if (key !== SEEN_KEY || !useAppLock.getState().isLocked) return;
    const lockMinutes = lockMinutesOf(useAuthStore.getState());
    if (!isLockDue({ lockMinutes, seenAt: readSeen(), now: Date.now() })) useAppLock.setState({ isLocked: false });
  });
  // Yeni giriş, çıkış ya da kilit ayarı: kişi az önce doğrulandı.
  const keyOf = (state) => `${state.security?.sessionId ?? ''}|${lockMinutesOf(state) ?? ''}`;
  let last = keyOf(useAuthStore.getState());
  useAuthStore.subscribe((state) => {
    const next = keyOf(state);
    if (next === last) return;
    last = next;
    openApp();
  });
}
