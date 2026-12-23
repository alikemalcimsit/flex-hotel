import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PASSWORD_RESET_TTL_MINUTES, passwordResetRequestSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { AuthLayout } from '../../layout/AuthLayout.jsx';
import { apiPost } from '../../lib/api.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Şifremi unuttum (`/sifremi-unuttum`, modül 71): e-posta yazılır, bağlantı gönderilir. Ekran adresin kayıtlı olup olmadığını
 * söylemez; sunucu da söylemez. Giriş ekranından ve Hesabım'dan açılır (şifresini hatırlamayan kişi içeride de olabilir).
 */
export function ForgotPasswordPage() {
  const t = useT();
  const { state } = useLocation();
  const isSignedIn = useAuthStore((s) => Boolean(s.user));
  const [email, setEmail] = useState(typeof state?.email === 'string' ? state.email : '');
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;
    const result = validateWith(passwordResetRequestSchema, { email });
    if (!result.ok) {
      setError(t(email.trim() ? 'auth.forgot.emailInvalid' : 'auth.forgot.emailRequired'));
      return;
    }
    setError('');
    setNotice('');
    setIsSubmitting(true);
    try {
      await apiPost('/auth/password-reset', result.data);
      setSentTo(result.data.email);
    } catch (submitError) {
      setNotice(submitError.code === 'MAIL_NOT_CONFIGURED' ? t('auth.forgot.unavailable') : submitError.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const back = (
    <Link to={isSignedIn ? '/hesabim' : '/login'} state={isSignedIn ? null : { from: state?.from }} className="text-ink-soft underline underline-offset-4 hover:text-ink">
      {t(isSignedIn ? 'auth.forgot.backToAccount' : 'auth.forgot.backToLogin')}
    </Link>
  );

  if (sentTo) {
    return (
      <AuthLayout>
        <div role="status">
          <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.forgot.sentTitle')}</h2>
          <p className="mt-3 break-words text-sm leading-relaxed text-ink-soft">{t('auth.forgot.sentText', { email: sentTo, minutes: PASSWORD_RESET_TTL_MINUTES })}</p>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-ink-muted">{t('auth.forgot.sentHelp')}</p>
        <div className="mt-7 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm font-semibold">
          {back}
          <button type="button" className="text-ink-muted underline underline-offset-4 hover:text-ink" onClick={() => setSentTo('')}>
            {t('auth.forgot.again')}
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.forgot.title')}</h2>
      <p className="mt-1.5 text-sm text-ink-muted">{t('auth.forgot.subtitle')}</p>
      {notice && (
        <Alert tone="danger" className="mt-6">
          {notice}
        </Alert>
      )}
      <form onSubmit={handleSubmit} noValidate className="mt-8 flex flex-col gap-5">
        <Input
          label={t('auth.login.email')}
          name="email"
          type="email"
          autoComplete="username"
          placeholder={t('auth.login.emailPlaceholder')}
          autoFocus
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError('');
          }}
          error={error}
        />
        <Button type="submit" icon="arrowRight" disabled={isSubmitting} className="mt-2 w-full flex-row-reverse">
          {isSubmitting ? t('auth.forgot.submitting') : t('auth.forgot.submit')}
        </Button>
      </form>
      <p className="mt-5 text-sm font-semibold">{back}</p>
    </AuthLayout>
  );
}
