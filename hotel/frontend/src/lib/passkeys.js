import { useCallback, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { openApp } from '../store/appLock.js';
import { useAuthStore } from '../store/auth.js';
import { finishReauth } from '../store/reauth.js';
import { ApiError, apiPost, withSessionLock } from './api.js';

/**
 * Yüz / parmak iziyle giriş (WebAuthn, modül 73, 2. parça). Yüz ve parmak izi bu cihazdan çıkmaz: cihaz sunucunun sorusunu
 * imzalar, sunucuya imza gider.
 */

const PROMPT_TIMEOUT_MS = 120_000;
/** Soru beş dakika geçerlidir; bu yaşa gelince yenisi istenir. */
const CHALLENGE_FRESH_MS = 4 * 60_000;

const toBytes = (encoded) => Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
const toText = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const descriptor = (id) => ({ type: 'public-key', id: toBytes(id), transports: ['internal'] });

/* ─────────────── Bu cihaz ─────────────── */

async function readSupport() {
  const { PublicKeyCredential: Credential, AuthenticatorAttestationResponse: Attestation } = window;
  if (!Credential || typeof Attestation?.prototype.getPublicKey !== 'function') return false;
  return Credential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
}

/** Cihazda yüz / parmak izi (ya da ekran kilidi) kurulu mu? Bilinene kadar undefined. */
export const usePasskeySupport = () => useQuery({ queryKey: ['passkeys', 'support'], queryFn: readSupport, staleTime: Infinity, networkMode: 'always' }).data;

const MEMORY_KEY = 'hotelos.passkey';

/**
 * Bu cihazda kurulu olan kayıt; çıkıştan sonra da durur ki giriş ekranı düğmeyi göstersin. Gizli değildir: anahtar cihazın
 * kasasında, burada yalnız adı var.
 */
export const passkeyMemory = {
  /** @returns {{ credentialId: string, lockMinutes: number | null } | null} */
  read: () => {
    try {
      const stored = JSON.parse(localStorage.getItem(MEMORY_KEY));
      return typeof stored?.credentialId === 'string' ? { credentialId: stored.credentialId, lockMinutes: stored.lockMinutes ?? null } : null;
    } catch {
      return null;
    }
  },
  /** @param {{ passkey: { credentialId: string } | null, lockMinutes: number | null } | null} security oturumun güvenlik bilgisi */
  write: (security) => {
    if (!security?.passkey) return;
    try {
      localStorage.setItem(MEMORY_KEY, JSON.stringify({ credentialId: security.passkey.credentialId, lockMinutes: security.lockMinutes }));
    } catch {
      // Depo kapalı: bir sonraki giriş şifreyle olur.
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(MEMORY_KEY);
    } catch {
      // Zaten okunamıyor.
    }
  },
};

/** Hesaptan kaldırılan kayıt telefonun şifre listesinde kalmasın; desteklemeyen tarayıcıda kalır, işe yaramaz. @param {string} credentialId */
export function forgetOnDevice(credentialId) {
  passkeyMemory.clear();
  window.PublicKeyCredential?.signalUnknownCredential?.({ rpId: window.location.hostname, credentialId }).catch(() => {});
}

/* ─────────────── Telefonun penceresi ─────────────── */

/** @type {AbortController | null} aynı anda tek pencere: yeni istek öncekini kapatır */
let openPrompt = null;

/** @template T @param {(signal: AbortSignal) => Promise<T>} run @returns {Promise<T>} */
async function prompt(run) {
  openPrompt?.abort();
  const controller = new AbortController();
  openPrompt = controller;
  try {
    return await run(controller.signal);
  } finally {
    if (openPrompt === controller) openPrompt = null;
  }
}

/** @param {any} options sunucunun kayıt ayarları */
export async function createPasskey(options) {
  const publicKey = {
    ...options,
    challenge: toBytes(options.challenge),
    user: { ...options.user, id: toBytes(options.user.id) },
    excludeCredentials: options.excludeCredentials.map(({ id }) => descriptor(id)),
  };
  const { rawId, response } = await prompt((signal) => navigator.credentials.create({ publicKey, signal }));
  return {
    id: toText(rawId),
    clientDataJSON: toText(response.clientDataJSON),
    authenticatorData: toText(response.getAuthenticatorData()),
    publicKey: toText(response.getPublicKey()),
  };
}

/** @param {{ challenge: string, rpId: string }} question @param {string[]} credentialIds */
export async function signWithPasskey({ challenge, rpId }, credentialIds) {
  const publicKey = { challenge: toBytes(challenge), rpId, allowCredentials: credentialIds.map(descriptor), userVerification: 'required', timeout: PROMPT_TIMEOUT_MS };
  const { rawId, response } = await prompt((signal) => navigator.credentials.get({ publicKey, signal }));
  return {
    id: toText(rawId),
    clientDataJSON: toText(response.clientDataJSON),
    authenticatorData: toText(response.authenticatorData),
    signature: toText(response.signature),
  };
}

const RANDOM_BYTES = 32;
/** İmzalı bilginin bayrak baytı ve "kişi doğrulandı" biti (WebAuthn §6.1). */
const FLAGS_BYTE = 32;
const USER_VERIFIED = 0x04;

/**
 * Bağlantı yokken: telefon kişiyi yüzünden ya da parmak izinden tanıdı mı? İmzayı denetleyecek sunucu yoktur, yalnız bu cihazdaki
 * kilit açılır; bağlantı gelince sunucu kendi kilidini ayrıca uygular.
 * @param {string} credentialId
 */
export async function proveOnDevice(credentialId) {
  const challenge = toText(crypto.getRandomValues(new Uint8Array(RANDOM_BYTES)));
  const { authenticatorData } = await signWithPasskey({ challenge, rpId: window.location.hostname }, [credentialId]);
  if (!(toBytes(authenticatorData)[FLAGS_BYTE] & USER_VERIFIED)) throw new DOMException('Kişi doğrulanmadı', 'NotAllowedError');
}

export const askChallenge = () => apiPost('/auth/passkeys/challenge', {});

/**
 * Soruyu dokunuştan önce hazır tutar: iPhone, pencerenin dokunuştan hemen sonra açılmasını ister, araya ağ isteği girmesin.
 * @param {boolean} isEnabled
 * @returns {(credentialId: string) => Promise<{ challengeToken: string, credential: object }>}
 */
export function usePasskeySignature(isEnabled) {
  const ready = useRef(/** @type {{ at: number, challenge: string, rpId: string, challengeToken: string } | null} */ (null));
  const prepare = useCallback(async () => {
    ready.current = { ...(await askChallenge()), at: Date.now() };
    return ready.current;
  }, []);

  useEffect(() => {
    if (!isEnabled) return undefined;
    const refresh = () => {
      if (document.visibilityState === 'visible' && !(Date.now() - (ready.current?.at ?? 0) < CHALLENGE_FRESH_MS)) prepare().catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, CHALLENGE_FRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isEnabled, prepare]);

  return useCallback(async (credentialId) => {
    const question = ready.current && Date.now() - ready.current.at < CHALLENGE_FRESH_MS ? ready.current : await prepare();
    // Soru bir kez kullanılır; ikinci dokunuş için yenisi şimdiden istenir.
    ready.current = null;
    prepare().catch(() => {});
    return { challengeToken: question.challengeToken, credential: await signWithPasskey(question, [credentialId]) };
  }, [prepare]);
}

/* ─────────────── Kilidi açma ─────────────── */

/**
 * Kilitli oturumu açar. Kişi az önce doğrulandı: açık kalmış şifre penceresi de geçer.
 * @param {{ challengeToken: string, credential: object } | { password: string }} proof
 */
export async function unlockApp(proof) {
  await withSessionLock(async () => {
    const session = await apiPost('/auth/unlock', { refreshToken: useAuthStore.getState().refreshToken, ...proof });
    useAuthStore.getState().setSession(session);
    passkeyMemory.write(session.security);
  });
  openApp();
  finishReauth(true);
}

/* ─────────────── Hatalar ─────────────── */

const ERROR_KEYS = Object.freeze({
  PASSKEY_REJECTED: 'rejected',
  PASSKEY_UNKNOWN: 'unknown',
  PASSKEY_EXISTS: 'exists',
  PASSKEY_LIMIT: 'limit',
  PASSKEY_NOT_CONFIGURED: 'notConfigured',
});

/** Kişi pencereyi kapattı ya da cihaz pencereyi dokunuşsuz açmadı. */
export const isPromptClosed = (error) => error?.name === 'NotAllowedError' || error?.name === 'AbortError';
/** Cihazda bu hesabın kaydı zaten var. */
export const isAlreadyOnDevice = (error) => error?.name === 'InvalidStateError';

/** Tarayıcının iletileri İngilizce ve tekniktir; bizim cümlemiz yazılır. @param {(key: string) => string} t @param {any} error */
export function passkeyErrorText(t, error) {
  if (error instanceof ApiError) return ERROR_KEYS[error.code] ? t(`auth.passkey.error.${ERROR_KEYS[error.code]}`) : error.message;
  return t(isPromptClosed(error) ? 'auth.passkey.error.closed' : 'auth.passkey.error.device');
}
