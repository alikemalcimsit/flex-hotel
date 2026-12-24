import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button, Input } from '@hotelos/ui';
import { PasswordInput } from '../../components/PasswordInput.jsx';
import { SecondFactorForm } from '../../components/SecondFactorForm.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { platformLogin, platformLoginCode } from '../../lib/platformApi.js';
import { isPlatformSessionExpired } from '../../lib/platformSession.js';
import { usePlatformAuthStore } from '../../store/platformAuth.js';
import { PlatformLanguageSwitch } from './PlatformLayout.jsx';

/** Platform girişi (`/platform/giris`): ayrı kullanıcı tablosu ve token; otel girişiyle ilgisi yok. */
export function PlatformLoginPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState(null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const accessToken = usePlatformAuthStore((state) => state.accessToken);
  const expiresAt = usePlatformAuthStore((state) => state.expiresAt);
  const isActive = Boolean(accessToken) && !isPlatformSessionExpired({ expiresAt });

  if (isActive) return <Navigate to="/platform/oteller" replace />;

  function openPlatform() {
    const from = location.state?.from;
    navigate(typeof from === 'string' && from.startsWith('/platform/') && from !== '/platform/giris' ? from : '/platform/oteller', { replace: true });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;
    setError('');
    setIsSubmitting(true);
    try {
      const challenge = await platformLogin(email.trim().toLowerCase(), password);
      setPassword('');
      if (challenge) setChallengeToken(challenge);
      else openPlatform();
    } catch (submitError) {
      setError(submitError.message ?? t('platform.login.failed'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-12">
      <div className="w-full max-w-[26rem]">
        <div className="mb-4 flex justify-end">
          <PlatformLanguageSwitch />
        </div>
        <div className="rounded-card bg-surface p-7 shadow-card sm:p-9">
          <p className="font-brand text-lg font-bold text-ink">
            <span className="text-sec">Flex</span>AI {t('platform.brand')}
          </p>
          {challengeToken ? (
            <div className="mt-3">
              <SecondFactorForm
                onSubmit={async (code) => {
                  await platformLoginCode(challengeToken, code);
                  openPlatform();
                }}
                onRestart={(message = '') => {
                  setError(message);
                  setChallengeToken(null);
                }}
              />
            </div>
          ) : (
            <>
              <h1 className="mt-3 text-[1.5rem] font-bold leading-tight text-ink">{t('platform.login.title')}</h1>
              <p className="mt-1.5 text-sm text-ink-muted">{t('platform.login.subtitle')}</p>
              {location.state?.from && <p className="mt-3 text-xs text-ink-muted">{t('platform.login.sessionEnded')}</p>}
              <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-5">
                <Input
                  label={t('platform.login.email')}
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError('');
                  }}
                  required
                />
                <PasswordInput
                  label={t('platform.login.password')}
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setError('');
                  }}
                  error={error}
                  required
                />
                <Button type="submit" icon="arrowRight" disabled={isSubmitting} className="mt-2 w-full flex-row-reverse">
                  {isSubmitting ? t('platform.login.submitting') : t('platform.login.submit')}
                </Button>
              </form>
              <p className="mt-6 text-xs leading-relaxed text-ink-muted">{t('platform.login.forgot')}</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
