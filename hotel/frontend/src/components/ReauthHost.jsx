import { useEffect, useState } from 'react';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { api, apiPost } from '../lib/api.js';
import { passkeyErrorText, usePasskeySignature, usePasskeySupport } from '../lib/passkeys.js';
import { fieldErrorOf } from '../lib/security.js';
import { useAuthStore } from '../store/auth.js';
import { finishReauth, useReauthStore } from '../store/reauth.js';
import { Modal } from './Modal.jsx';
import { PASSKEY_ICON } from './PasskeyIcon.jsx';
import { PasswordInput } from './PasswordInput.jsx';

/**
 * Hassas işlem öncesi doğrulama penceresi: şifre ya da bu cihazda kuruluysa yüz / parmak izi (modül 73). Uygulamanın kökünde bir kez
 * durur. Doğrulanınca bekleyen istek kendiliğinden tekrarlanır, vazgeçilirse istek hata verir ve ekrandaki form olduğu gibi kalır.
 */
export function ReauthHost() {
  const isOpen = useReauthStore((s) => s.isOpen);
  const isSignedIn = useAuthStore((s) => Boolean(s.user));

  // Pencere açıkken oturum bittiyse (başka sekmede çıkıldı) bekleyen istek de bitsin.
  useEffect(() => {
    if (isOpen && !isSignedIn) finishReauth(false);
  }, [isOpen, isSignedIn]);

  return isOpen && isSignedIn ? <ReauthDialog /> : null;
}

function ReauthDialog() {
  const t = useT();
  const email = useAuthStore((s) => s.user?.email ?? '');
  const credentialId = useAuthStore((s) => s.security?.passkey?.credentialId ?? null);
  const isSupported = usePasskeySupport();
  const [wantsPassword, setWantsPassword] = useState(false);
  const usesPasskey = Boolean(credentialId && isSupported !== false && !wantsPassword);
  const sign = usePasskeySignature(usesPasskey && isSupported === true);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (isPending) return;
    if (!password) {
      setError(t('auth.reauth.required'));
      return;
    }
    setIsPending(true);
    try {
      await api('/auth/reauthenticate', { method: 'POST', body: JSON.stringify({ password }) });
      finishReauth(true);
    } catch (submitError) {
      setPassword('');
      setError(submitError.fields?.password ? t('auth.reauth.wrong') : fieldErrorOf(submitError, 'password'));
      setIsPending(false);
    }
  }

  async function handlePasskey() {
    setIsPending(true);
    setError('');
    try {
      await apiPost('/auth/reauthenticate/passkey', await sign(credentialId));
      finishReauth(true);
    } catch (passkeyError) {
      setError(passkeyErrorText(t, passkeyError));
      // Kaydı kaldırılmış cihaz: aynı düğme bir daha işe yaramaz.
      if (passkeyError.code === 'PASSKEY_UNKNOWN') setWantsPassword(true);
      setIsPending(false);
    }
  }

  return (
    <Modal
      open
      size="sm"
      title={t('auth.reauth.title')}
      onClose={() => {
        if (!isPending) finishReauth(false);
      }}
      footer={
        <>
          <Button variant="outline" onClick={() => finishReauth(false)} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          {usesPasskey ? (
            <Button data-autofocus icon={PASSKEY_ICON} onClick={handlePasskey} disabled={isPending}>
              {isPending ? t('auth.reauth.checking') : t('auth.reauth.withPasskey')}
            </Button>
          ) : (
            <Button type="submit" form="reauth-form" icon="lock" disabled={isPending}>
              {isPending ? t('auth.reauth.checking') : t('auth.reauth.submit')}
            </Button>
          )}
        </>
      }
    >
      {usesPasskey ? (
        <div className="flex flex-col items-start gap-4">
          <p className="text-sm leading-relaxed text-ink-soft">{t('auth.reauth.hintPasskey')}</p>
          {error && (
            <Alert tone="warning" className="w-full">
              {error}
            </Alert>
          )}
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setError('');
              setWantsPassword(true);
            }}
            className="min-h-11 text-sm font-semibold text-ink-soft underline underline-offset-4 hover:text-ink"
          >
            {t('auth.reauth.withPassword')}
          </button>
        </div>
      ) : (
        <form id="reauth-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-ink-soft">{t('auth.reauth.hint')}</p>
          {/* Şifre yöneticisi hangi hesabın şifresini dolduracağını buradan bilir. */}
          <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
          <PasswordInput
            id="reauth-password"
            name="password"
            label={t('auth.login.password')}
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError('');
            }}
            error={error}
          />
        </form>
      )}
    </Modal>
  );
}
