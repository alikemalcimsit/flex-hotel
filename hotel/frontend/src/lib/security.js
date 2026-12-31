import { useEffect, useState } from 'react';
import { tNow } from '../i18n/translate.js';

/** Giriş güvenliğinin ortak ekran parçaları (modül 71): sorgu anahtarları, kilit geri sayımı, kod yazımı. */

export const securityKeys = Object.freeze({
  own: ['auth', 'security'],
  ownSessions: ['auth', 'sessions'],
  passkeys: ['auth', 'passkeys'],
  policy: ['security', 'policy'],
  sso: ['security', 'sso'],
  events: ['security', 'events'],
  userSessions: (id) => ['users', 'sessions', id],
});

/**
 * Sayılı cümle: 1 için `<anahtar>One` ("1 day left"), ötekiler için anahtarın kendisi.
 * @param {(key: string, vars?: object) => string} t @param {string} key @param {number} count @param {object} [vars]
 */
export const countText = (t, key, count, vars = {}) => t(count === 1 ? `${key}One` : key, { count, ...vars });

/** E-postadaki bağlantının belirteci (`#token=…`); yoksa boş. @param {string} hash */
export const resetTokenOf = (hash) => new URLSearchParams(hash.replace(/^#/, '')).get('token') ?? '';

const SECOND_MS = 1000;
/** Elle yazılacak anahtar dörtlü gruplarla gösterilir. */
const SECRET_GROUP = 4;

/** Kalan süre: 125 → "2:05". @param {number} seconds */
export function formatCountdown(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** @param {string} secret */
export const groupSecret = (secret) => secret.match(new RegExp(`.{1,${SECRET_GROUP}}`, 'g'))?.join(' ') ?? '';

/**
 * Hata "hesap bekliyor" ise kalan saniye, değilse null.
 * @param {{ code?: string, details?: { retryAfterSeconds?: number } }} error
 */
export const lockSecondsOf = (error) => (error?.code === 'LOGIN_LOCKED' ? Math.max(1, Math.ceil(Number(error.details?.retryAfterSeconds) || 1)) : null);

/**
 * Hatanın alana yazılacak metni: varsa alanın kendi hatası, yoksa genel ileti.
 * @param {import('./apiCore.js').ApiError} error @param {string} field
 */
export function fieldErrorOf(error, field) {
  const seconds = lockSecondsOf(error);
  return seconds === null ? (error.fields?.[field] ?? error.message) : tNow('auth.lock.wait', { time: formatCountdown(seconds) });
}

/**
 * Kilitli hesabın geri sayımı; bitince 0.
 * @returns {{ secondsLeft: number, lock: (seconds: number) => void, clear: () => void }}
 */
export function useLockCountdown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const secondsLeft = Math.max(0, Math.ceil((until - now) / SECOND_MS));
  const isRunning = secondsLeft > 0;

  useEffect(() => {
    if (!isRunning) return undefined;
    const timer = setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => clearInterval(timer);
  }, [isRunning]);

  return {
    secondsLeft,
    lock: (seconds) => {
      const current = Date.now();
      setNow(current);
      setUntil(current + seconds * SECOND_MS);
    },
    clear: () => setUntil(0),
  };
}
