import { useState } from 'react';
import { Alert, Button } from '@hotelos/ui';
import { PASSKEY_ICON } from '../../components/PasskeyIcon.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { forgetOnDevice, passkeyErrorText, passkeyMemory, usePasskeySignature, usePasskeySupport } from '../../lib/passkeys.js';

/**
 * Giriş ekranındaki yüz / parmak izi düğmesi (modül 73). Yalnız bu cihazda kurulduysa görünür: kurulmamış cihazda tarayıcı kişiyi
 * çıkmaza sokan bir kare kod penceresi açardı.
 * @param {{ onSession: (session: object) => void }} props
 */
export function PasskeyLogin({ onSession }) {
  const t = useT();
  const [memory, setMemory] = useState(passkeyMemory.read);
  const isSupported = usePasskeySupport();
  const isShown = Boolean(memory && isSupported);
  const sign = usePasskeySignature(isShown);
  const [error, setError] = useState('');
  const [isPending, setIsPending] = useState(false);

  async function handleClick() {
    setError('');
    setIsPending(true);
    try {
      const session = await apiPost('/auth/login/passkey', { ...(await sign(memory.credentialId)), lockMinutes: memory.lockMinutes });
      passkeyMemory.write(session.security);
      onSession(session);
    } catch (loginError) {
      setIsPending(false);
      setError(passkeyErrorText(t, loginError));
      if (loginError.code !== 'PASSKEY_UNKNOWN') return;
      forgetOnDevice(memory.credentialId);
      setMemory(null);
    }
  }

  if (!isShown && !error) return null;
  return (
    <div className="mt-8 flex flex-col gap-4">
      {error && <Alert tone="warning">{error}</Alert>}
      {isShown && (
        <>
          <Button icon={PASSKEY_ICON} className="min-h-12 w-full" disabled={isPending} onClick={handleClick}>
            {t(isPending ? 'auth.login.submitting' : 'auth.passkey.login')}
          </Button>
          <p className="flex items-center gap-3 text-xs font-semibold text-ink-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t('auth.passkey.orPassword')}</p>
        </>
      )}
    </div>
  );
}
