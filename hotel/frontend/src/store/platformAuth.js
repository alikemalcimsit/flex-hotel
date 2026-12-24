import { create } from 'zustand';
import {
  buildPlatformSession,
  clearPlatformSession,
  isPlatformSessionExpired,
  readPlatformSession,
  writePlatformSession,
} from '../lib/platformSession.js';

/**
 * Platform (FlexAI ekibi) oturumu — modül 72. Otel oturumundan (`store/auth.js`) tamamen ayrı: ayrı depo anahtarı,
 * `sessionStorage`, yenileme yok. Platform istemcisi (`lib/platformApi.js`) yalnız bunu okur; otel istemcisi (`lib/api.js`)
 * bunu hiç görmez.
 */

/** Tarayıcıda `sessionStorage`; yoksa (test, gizli kip hatası) `null` — oturum bellekte kalır. */
const getStorage = () => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

const EMPTY = { accessToken: null, expiresAt: null, user: null };

const initial = readPlatformSession(getStorage());

export const usePlatformAuthStore = create((set, get) => ({
  ...(initial ?? EMPTY),

  /** Giriş yanıtını (`{ accessToken, expiresInSeconds, user }`) oturuma çevirip saklar. @returns {boolean} yanıt geçerliydi */
  setSession: (login, now = Date.now()) => {
    const session = buildPlatformSession(login, now);
    if (!session) return false;
    writePlatformSession(getStorage(), session);
    set(session);
    return true;
  },

  /** Oturum açık ve süresi dolmamış mı? Süresi dolmuşsa oturumu da temizler. */
  isActive: (now = Date.now()) => {
    const { accessToken, expiresAt } = get();
    if (!accessToken) return false;
    if (!isPlatformSessionExpired({ expiresAt }, now)) return true;
    get().logout();
    return false;
  },

  /** Sunucu "önce iki adımlı girişi kurun" dedi (modül 71): `PlatformGuard` kurulum ekranını açar. */
  requireTwoFactorSetup: () => {
    const { accessToken, expiresAt, user } = get();
    if (!accessToken) return;
    const next = { accessToken, expiresAt, user: { ...user, twoFactor: { enabled: false, setupRequired: true } } };
    writePlatformSession(getStorage(), next);
    set(next);
  },

  logout: () => {
    clearPlatformSession(getStorage());
    set({ ...EMPTY });
  },
}));
