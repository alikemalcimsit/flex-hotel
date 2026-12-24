import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Input } from '@hotelos/ui';
import { PasswordInput } from '../components/PasswordInput.jsx';
import { SecondFactorForm } from '../components/SecondFactorForm.jsx';
import { useI18n, useT } from '../i18n/index.jsx';
import { savePreferences } from '../i18n/preferences.js';
import { AuthLayout, localePick } from '../layout/AuthLayout.jsx';
import { apiPost } from '../lib/api.js';
import { safeReturnTo } from '../lib/returnTo.js';
import { formatCountdown, lockSecondsOf, useLockCountdown } from '../lib/security.js';
import { useAuthStore } from '../store/auth.js';

/**
 * İlk adım: e-posta ve şifre.
 * @param {{ onSession: (session: object) => void, onChallenge: (challengeToken: string) => void, initialError: string }} props
 */
function PasswordStep({ onSession, onChallenge, initialError }) {
  const t = useT();
  const { state } = useLocation();
  const signOutNotice = useAuthStore((s) => s.signOutNotice);
  const [email, setEmail] = useState(typeof state?.email === 'string' ? state.email : '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { secondsLeft, lock, clear } = useLockCountdown();

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting || secondsLeft > 0) return;
    setError('');
    setIsSubmitting(true);
    try {
      const data = await apiPost('/auth/login', { email: email.trim().toLowerCase(), password });
      if (data.twoFactorRequired) onChallenge(data.challengeToken);
      else onSession(data);
    } catch (submitError) {
      const seconds = lockSecondsOf(submitError);
      if (seconds !== null) lock(seconds);
      else setError(submitError.message ?? t('auth.login.failed'));
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.login.title')}</h2>
      <p className="mt-1.5 text-sm text-ink-muted">{t('auth.login.subtitle')}</p>
      {state?.passwordReset && !error && (
        <Alert tone="success" className="mt-6">
          {t('auth.login.passwordReset')}
        </Alert>
      )}
      {signOutNotice && !state?.passwordReset && !error && (
        <Alert tone="info" className="mt-6">
          {t('auth.login.sessionEnded')}
        </Alert>
      )}
      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-5">
        <Input
          label={t('auth.login.email')}
          name="email"
          type="email"
          autoComplete="username"
          placeholder={t('auth.login.emailPlaceholder')}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError('');
            // Bekleme hesaba bağlıdır: başka hesapla hemen denenebilir.
            clear();
          }}
          required
        />
        <PasswordInput
          label={t('auth.login.password')}
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError('');
          }}
          error={secondsLeft > 0 ? t('auth.lock.wait', { time: formatCountdown(secondsLeft) }) : error}
          required
        />
        <Link
          to="/sifremi-unuttum"
          state={{ email: email.trim(), from: state?.from }}
          className="-mt-2 self-end text-sm font-semibold text-ink-soft underline underline-offset-4 hover:text-ink"
        >
          {t('auth.login.forgot')}
        </Link>
        <Button type="submit" icon="arrowRight" disabled={isSubmitting || secondsLeft > 0} className="mt-2 w-full flex-row-reverse">
          {isSubmitting ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
      </form>
    </>
  );
}

export function LoginPage() {
  const [challengeToken, setChallengeToken] = useState(null);
  const [restartError, setRestartError] = useState('');
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const { locale } = useI18n();

  function finish(session) {
    setSession(session);
    // Best-effort: kaydedilemezse kullanıcının kayıtlı dili geçerli kalır (savePreferences geri alır).
    if (localePick.isPicked && session.user && session.user.locale !== locale) savePreferences({ locale }).catch(() => {});
    navigate(safeReturnTo(location.state?.from), { replace: true });
  }

  return (
    <AuthLayout>
      {challengeToken ? (
        <SecondFactorForm
          onSubmit={async (code) => finish(await apiPost('/auth/login/two-factor', { challengeToken, code }))}
          onRestart={(message = '') => {
            setRestartError(message);
            setChallengeToken(null);
          }}
        />
      ) : (
        <PasswordStep initialError={restartError} onSession={finish} onChallenge={setChallengeToken} />
      )}
    </AuthLayout>
  );
}
