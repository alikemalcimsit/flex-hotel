import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { APP_LOCALES, APP_LOCALE_LABELS, TWO_FACTOR_CODE_LENGTH, parseSecondFactor } from '@hotelos/hotel-contracts';
import { Alert, Button, Icon, Input } from '@hotelos/ui';
import { Logo } from '../components/Logo.jsx';
import { PasswordInput } from '../components/PasswordInput.jsx';
import { useI18n, useT } from '../i18n/index.jsx';
import { savePreferences } from '../i18n/preferences.js';
import { apiPost } from '../lib/api.js';
import { safeReturnTo } from '../lib/returnTo.js';
import { formatCountdown, lockSecondsOf, useLockCountdown } from '../lib/security.js';
import { useAuthStore } from '../store/auth.js';

/** Tanıtım panelinde sayılan başlıklar — yalnızca bugün panelde gerçekten olan bölümler. */
const HIGHLIGHTS = [
  { icon: 'bed', key: 'rooms' },
  { icon: 'calendar', key: 'availability' },
  { icon: 'key', key: 'assignment' },
];

/**
 * Dil değişince uygulama ağacı yeniden kurulur (bileşen durumu sıfırlanır); "bu ekranda dil seçildi" bilgisi bu
 * yüzden modül düzeyinde tutulur.
 */
const localePick = { isPicked: false, mark() { this.isPicked = true; } };

/**
 * Giriş ekranında dil seçimi. Seçilirse girişte kullanıcının tercihine de yazılır; seçilmezse kullanıcının kayıtlı dili
 * geçerli olur.
 * @param {{ onPick: () => void }} props
 */
function LanguageSwitch({ onPick }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="group" aria-label={t('layout.prefs.language')} className="flex justify-end gap-1 text-xs font-bold">
      {APP_LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={locale === code}
          onClick={() => {
            onPick();
            setLocale(code);
          }}
          className={`rounded-item px-2.5 py-1 transition-colors duration-150 ${locale === code ? 'bg-ink text-white' : 'text-ink-muted hover:bg-black/[0.05] hover:text-ink'}`}
        >
          {APP_LOCALE_LABELS[code]}
        </button>
      ))}
    </div>
  );
}

/**
 * İlk adım: e-posta ve şifre.
 * @param {{ onSession: (session: object) => void, onChallenge: (challengeToken: string) => void, initialError: string }} props
 */
function PasswordStep({ onSession, onChallenge, initialError }) {
  const t = useT();
  const signOutNotice = useAuthStore((s) => s.signOutNotice);
  const [email, setEmail] = useState('');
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
      {signOutNotice && !error && (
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
        <Button type="submit" icon="arrowRight" disabled={isSubmitting || secondsLeft > 0} className="mt-2 w-full flex-row-reverse">
          {isSubmitting ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
      </form>
    </>
  );
}

/**
 * İkinci adım: telefondaki 6 hane ya da yedek kod. Altıncı hane yazılınca kendiliğinden gönderilir.
 * @param {{ challengeToken: string, onSession: (session: object) => void, onRestart: (error?: string) => void }} props
 */
function CodeStep({ challengeToken, onSession, onRestart }) {
  const t = useT();
  const [isRecovery, setIsRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { secondsLeft, lock } = useLockCountdown();

  async function submit(value) {
    if (isSubmitting || secondsLeft > 0) return;
    if (!parseSecondFactor(value)) {
      setError(t(isRecovery ? 'auth.code.invalidRecovery' : 'auth.code.invalid'));
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      onSession(await apiPost('/auth/login/two-factor', { challengeToken, code: value }));
    } catch (submitError) {
      // Şifre adımının süresi doldu (ya da şifre bu arada değişti): baştan.
      if (submitError.status === 401) {
        onRestart(submitError.message);
        return;
      }
      const seconds = lockSecondsOf(submitError);
      if (seconds !== null) lock(seconds);
      else setError(submitError.fields?.code ?? submitError.message);
      setCode('');
      setIsSubmitting(false);
    }
  }

  function handleChange(event) {
    const { value } = event.target;
    setCode(value);
    setError('');
    if (!isRecovery && parseSecondFactor(value)?.kind === 'totp') submit(value);
  }

  return (
    <>
      <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.code.title')}</h2>
      <p className="mt-1.5 text-sm text-ink-muted">{t(isRecovery ? 'auth.code.recoveryHint' : 'auth.code.hint')}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(code);
        }}
        className="mt-8 flex flex-col gap-5"
      >
        <Input
          key={isRecovery ? 'recovery' : 'app'}
          label={t(isRecovery ? 'auth.code.recoveryLabel' : 'auth.code.label')}
          name="code"
          inputMode={isRecovery ? 'text' : 'numeric'}
          autoComplete={isRecovery ? 'off' : 'one-time-code'}
          // "123 456" ve "ABCDE-FGHJK" yazımı da sığar.
          maxLength={isRecovery ? 20 : TWO_FACTOR_CODE_LENGTH + 1}
          placeholder={isRecovery ? 'ABCDE-FGHJK' : '123456'}
          autoFocus
          value={code}
          onChange={handleChange}
          readOnly={isSubmitting}
          error={secondsLeft > 0 ? t('auth.lock.wait', { time: formatCountdown(secondsLeft) }) : error}
        />
        <Button type="submit" icon="arrowRight" disabled={isSubmitting || secondsLeft > 0} className="mt-2 w-full flex-row-reverse">
          {isSubmitting ? t('auth.login.submitting') : t('auth.code.submit')}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm font-semibold">
        <button
          type="button"
          className="text-ink-soft underline underline-offset-4 hover:text-ink"
          onClick={() => {
            setIsRecovery((current) => !current);
            setCode('');
            setError('');
          }}
        >
          {t(isRecovery ? 'auth.code.useApp' : 'auth.code.useRecovery')}
        </button>
        <button type="button" className="text-ink-muted underline underline-offset-4 hover:text-ink" onClick={() => onRestart()}>
          {t('auth.code.otherAccount')}
        </button>
      </div>
    </>
  );
}

export function LoginPage() {
  const [challengeToken, setChallengeToken] = useState(null);
  const [restartError, setRestartError] = useState('');
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const { locale, t } = useI18n();

  function finish(session) {
    setSession(session);
    // Best-effort: kaydedilemezse kullanıcının kayıtlı dili geçerli kalır (savePreferences geri alır).
    if (localePick.isPicked && session.user && session.user.locale !== locale) savePreferences({ locale }).catch(() => {});
    navigate(safeReturnTo(location.state?.from), { replace: true });
  }

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-ink lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-sec/20 blur-3xl"
        />
        <Logo className="relative text-[2rem]" />

        <div className="relative max-w-md">
          <h1 className="text-[2.4rem] font-bold leading-[1.1] tracking-tight">
            {t('auth.login.headline')} <span className="text-sec">{t('auth.login.headlineAccent')}</span>
          </h1>
          <ul className="mt-10 flex flex-col gap-6">
            {HIGHLIGHTS.map((item) => (
              <li key={item.key} className="flex items-start gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-control border border-sidebar-line bg-white/[0.05] text-sec">
                  <Icon name={item.icon} className="size-5" />
                </span>
                <span>
                  <span className="block font-bold">{t(`auth.login.highlight.${item.key}.title`)}</span>
                  <span className="mt-0.5 block text-sm text-sidebar-muted">{t(`auth.login.highlight.${item.key}.text`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-sidebar-muted">{t('auth.login.footer')}</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-[26rem]">
          <LanguageSwitch onPick={() => localePick.mark()} />
          <Logo className="mb-10 mt-4 block text-[1.9rem] lg:hidden" />

          <div className="rounded-card bg-surface p-7 shadow-card sm:p-9">
            {challengeToken ? (
              <CodeStep
                challengeToken={challengeToken}
                onSession={finish}
                onRestart={(message = '') => {
                  setRestartError(message);
                  setChallengeToken(null);
                }}
              />
            ) : (
              <PasswordStep initialError={restartError} onSession={finish} onChallenge={setChallengeToken} />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
