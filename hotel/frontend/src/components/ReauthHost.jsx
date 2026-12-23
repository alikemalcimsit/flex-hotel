import { useEffect, useState } from 'react';
import { Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { api } from '../lib/api.js';
import { fieldErrorOf } from '../lib/security.js';
import { useAuthStore } from '../store/auth.js';
import { finishReauth, useReauthStore } from '../store/reauth.js';
import { Modal } from './Modal.jsx';
import { PasswordInput } from './PasswordInput.jsx';

/**
 * Hassas işlem öncesi şifre penceresi; uygulamanın kökünde bir kez durur. Doğrulanınca bekleyen istek kendiliğinden
 * tekrarlanır, vazgeçilirse istek hata verir ve ekrandaki form olduğu gibi kalır.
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
      setError(fieldErrorOf(submitError, 'password'));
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
          <Button type="submit" form="reauth-form" icon="lock" disabled={isPending}>
            {isPending ? t('auth.reauth.checking') : t('auth.reauth.submit')}
          </Button>
        </>
      }
    >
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
    </Modal>
  );
}
