import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { isConnected } from '../lib/connection.js';
import { forgetOnDevice, isPromptClosed, passkeyErrorText, proveOnDevice, unlockApp, usePasskeySignature, usePasskeySupport } from '../lib/passkeys.js';
import { formatCountdown, lockSecondsOf, useLockCountdown } from '../lib/security.js';
import { openApp } from '../store/appLock.js';
import { useAuthStore } from '../store/auth.js';
import { Logo } from './Logo.jsx';
import { PASSKEY_ICON, PasskeyIcon } from './PasskeyIcon.jsx';
import { PasswordInput } from './PasswordInput.jsx';
import { useLogout } from './work/useLogout.jsx';

const isNoAnswer = (error) => error?.code === 'NETWORK' || error?.code === 'TIMEOUT';

/**
 * Kilit ekranı (modül 73): yüz / parmak izi ya da şifre. Açılınca telefon bir kez kendiliğinden sorar; sormazsa (iPhone dokunuş
 * isteyebilir) düğme oradadır. Şifre yolu hep açıktır; bağlantı yokken yalnız yüz / parmak izi açar.
 */
export function LockScreen() {
  const t = useT();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const credentialId = useAuthStore((s) => s.security?.passkey?.credentialId ?? null);
  const logout = useAuthStore((s) => s.logout);
  const { requestLogout, logoutDialog } = useLogout();
  const isSupported = usePasskeySupport();
  const [isForgotten, setIsForgotten] = useState(false);
  // Destek öğrenilene kadar düğme gösterilir: şifre alanı görünüp kaybolmasın.
  const canSign = Boolean(credentialId && isSupported !== false && !isForgotten);
  const isReady = canSign && isSupported === true;
  const sign = usePasskeySignature(isReady);
  const [wantsPassword, setWantsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(/** @type {'PASSKEY' | 'PASSWORD' | null} */ (null));
  const { secondsLeft, lock } = useLockCountdown();
  const screenRef = useRef(null);
  const askedRef = useRef(false);
  const showsPassword = wantsPassword || !canSign;

  /** @param {object} proof @param {(error: any) => void} onError */
  const unlock = useCallback(
    async (proof, onError) => {
      try {
        await unlockApp(proof);
        // Kilitliyken düşen istekler yenilensin.
        queryClient.invalidateQueries();
      } catch (unlockError) {
        setBusy(null);
        // Oturum başka yerden kapatılmış: giriş ekranı nedenini söyler.
        if (unlockError.status === 401) logout({ expired: true });
        else onError(unlockError);
      }
    },
    [logout, queryClient],
  );

  const openWithPasskey = useCallback(
    async ({ isAuto = false } = {}) => {
      setBusy('PASSKEY');
      setError('');
      let proof = null;
      try {
        if (isConnected()) {
          proof = await sign(credentialId).catch((signError) => {
            if (!isNoAnswer(signError)) throw signError;
            return null;
          });
        }
        if (!proof) {
          await proveOnDevice(credentialId);
          openApp();
          return;
        }
      } catch (signError) {
        setBusy(null);
        if (!(isAuto && isPromptClosed(signError)) && signError?.name !== 'AbortError') setError(passkeyErrorText(t, signError));
        return;
      }
      await unlock(proof, (unlockError) => {
        // Telefon kişiyi tanıdı, bağlantı tam o anda koptu.
        if (isNoAnswer(unlockError)) {
          openApp();
          return;
        }
        if (unlockError.code === 'PASSKEY_UNKNOWN') {
          forgetOnDevice(credentialId);
          setIsForgotten(true);
        }
        setError(passkeyErrorText(t, unlockError));
      });
    },
    [credentialId, sign, t, unlock],
  );

  // Uygulamaya dönüldüğü anda bir kez sorulur.
  useEffect(() => {
    if (!isReady) return undefined;
    const ask = () => {
      if (askedRef.current || document.visibilityState !== 'visible') return;
      askedRef.current = true;
      openWithPasskey({ isAuto: true });
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, [isReady, openWithPasskey]);

  // Odak örtülen sayfada kalmasın; kilit açılınca kişi kaldığı alana döner.
  useEffect(() => {
    const previous = document.activeElement;
    screenRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) setTimeout(() => previous.focus({ preventScroll: true }));
    };
  }, []);

  function submitPassword(event) {
    event.preventDefault();
    if (busy === 'PASSWORD' || secondsLeft > 0) return;
    if (!password) {
      setPasswordError(t('auth.reauth.required'));
      return;
    }
    setBusy('PASSWORD');
    unlock({ password }, (unlockError) => {
      setPassword('');
      const seconds = lockSecondsOf(unlockError);
      if (canSign && isNoAnswer(unlockError)) setPasswordError(t('auth.lockScreen.passwordOffline'));
      else if (seconds === null) setPasswordError(unlockError.fields?.password ? t('auth.reauth.wrong') : unlockError.message);
      else lock(seconds);
    });
  }

  return (
    <div
      ref={screenRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-title"
      tabIndex={-1}
      className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-canvas outline-none"
    >
      <div className="mx-auto flex min-h-full w-full max-w-sm flex-col items-center justify-center px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(2.5rem+env(safe-area-inset-top))] text-center">
        <Logo className="text-[1.7rem]" />
        <span className="mt-10 grid size-20 place-items-center rounded-full bg-ink text-sec">
          <PasskeyIcon className="size-10" />
        </span>
        <h1 id="lock-title" className="mt-6 text-[1.6rem] font-bold leading-tight text-ink">
          {t('auth.lockScreen.title', { name: user?.name ?? '' })}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t(canSign ? 'auth.lockScreen.text' : 'auth.lockScreen.textPassword')}</p>

        <div className="mt-8 flex w-full flex-col gap-3 text-left">
          {error && <Alert tone="warning">{error}</Alert>}
          {canSign && (
            <Button icon={PASSKEY_ICON} className="min-h-14 w-full" disabled={busy === 'PASSWORD'} onClick={() => openWithPasskey()}>
              {t('auth.lockScreen.open')}
            </Button>
          )}
          {showsPassword ? (
            <form onSubmit={submitPassword} className="flex flex-col gap-3">
              <input type="text" name="username" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
              <PasswordInput
                label={t('auth.login.password')}
                name="password"
                autoComplete="current-password"
                autoFocus={wantsPassword}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setPasswordError('');
                }}
                error={secondsLeft > 0 ? t('auth.lock.wait', { time: formatCountdown(secondsLeft) }) : passwordError}
              />
              <Link to="/sifremi-unuttum" state={{ email: user?.email }} className="self-end py-1 text-sm font-semibold text-ink-soft underline underline-offset-4 hover:text-ink">
                {t('auth.login.forgot')}
              </Link>
              <Button type="submit" variant={canSign ? 'outline' : 'primary'} icon="lock" className="min-h-12 w-full" disabled={busy === 'PASSWORD' || secondsLeft > 0}>
                {t(busy === 'PASSWORD' ? 'auth.lockScreen.opening' : 'auth.lockScreen.openPassword')}
              </Button>
            </form>
          ) : (
            <Button variant="outline" icon="lock" className="min-h-12 w-full" onClick={() => setWantsPassword(true)}>
              {t('auth.lockScreen.openPassword')}
            </Button>
          )}
        </div>
        <button type="button" onClick={requestLogout} className="mt-6 min-h-11 px-4 text-sm font-semibold text-ink-muted underline underline-offset-4 hover:text-ink">
          {t('auth.logout')}
        </button>
      </div>
      {logoutDialog}
    </div>
  );
}
