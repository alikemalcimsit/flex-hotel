import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { passwordMatchesEmail, passwordResetCompleteSchema, weakPasswordReason } from '@hotelos/hotel-contracts';
import { Alert, Button, Spinner } from '@hotelos/ui';
import { PasswordInput } from '../../components/PasswordInput.jsx';
import { useT } from '../../i18n/index.jsx';
import { AuthLayout } from '../../layout/AuthLayout.jsx';
import { apiPost } from '../../lib/api.js';
import { resetTokenOf } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';

const LINK_INVALID = 'RESET_LINK_INVALID';

/**
 * Yeni şifre (`/sifre-yenile#token=…`, modül 71): e-postadaki bağlantı buraya gelir. Sayfanın açılması bağlantıyı tüketmez
 * (posta sunucuları bağlantıları önceden dener); şifre kaydedilince tükenir.
 */
export function ResetPasswordPage() {
  const token = resetTokenOf(useLocation().hash);
  return (
    <AuthLayout>
      {/* Aynı sekmede başka bir bağlantı açılırsa form baştan başlar. */}
      {token ? <LinkCheck key={token} token={token} /> : <InvalidLink />}
    </AuthLayout>
  );
}

function InvalidLink() {
  const t = useT();
  return (
    <>
      <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.reset.invalidTitle')}</h2>
      <p className="mt-3 text-sm leading-relaxed text-ink-soft">{t('auth.reset.invalidText')}</p>
      <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
        <Link to="/sifremi-unuttum" replace className="text-ink underline underline-offset-4">
          {t('auth.reset.newLink')}
        </Link>
        <Link to="/login" replace className="text-ink-muted underline underline-offset-4 hover:text-ink">
          {t('auth.forgot.backToLogin')}
        </Link>
      </div>
    </>
  );
}

/** @param {{ token: string }} props */
function LinkCheck({ token }) {
  const t = useT();
  // Şifre kaydedilince çıkış önbelleği boşaltır; tükenen bağlantı bir daha sorulup "artık çalışmıyor" ekranı görünmesin.
  const isSaved = useRef(false);
  const query = useQuery({
    queryKey: ['auth', 'password-reset', token],
    queryFn: () => apiPost('/auth/password-reset/check', { token }),
    enabled: () => !isSaved.current,
    retry: false,
    gcTime: 0,
    // Form açıkken yeniden sorulmaz: yazılan şifre kaybolmasın. Süre dolduysa kaydederken söylenir.
    staleTime: Infinity,
  });
  if (query.data) return <NewPasswordForm token={token} account={query.data} onSaved={() => { isSaved.current = true; }} />;
  if (query.error?.code === LINK_INVALID) return <InvalidLink />;
  if (query.isError) {
    return (
      <Alert
        tone="danger"
        title={t('auth.reset.checkFailed')}
        action={
          <Button type="button" variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
            {t('common.retry')}
          </Button>
        }
      >
        {query.error.message}
      </Alert>
    );
  }
  return <Spinner label={t('auth.reset.checking')} className="py-10" />;
}

/** @param {{ token: string, account: { email: string, minPasswordLength: number }, onSaved: () => void }} props */
function NewPasswordForm({ token, account, onSaved }) {
  const t = useT();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState({});

  const save = useMutation({
    mutationFn: (value) => apiPost('/auth/password-reset/complete', { token, password: value }),
    onSuccess: ({ email }) => {
      onSaved();
      // Aynı kişi bu tarayıcıda açıksa sunucu o oturumu kapattı; panel "oturumunuz sona erdi" demeden temizlensin.
      const { user, logout } = useAuthStore.getState();
      if (user?.email === email) logout();
      navigate('/login', { replace: true, state: { passwordReset: true, email } });
    },
    onError: (error) => setErrors({ password: error.fields?.password, form: error.fields?.password ? undefined : error.message }),
  });

  if (save.error?.code === LINK_INVALID) return <InvalidLink />;

  function handleSubmit(event) {
    event.preventDefault();
    if (save.isPending) return;
    const result = validateWith(passwordResetCompleteSchema, { token, password });
    const next = {};
    if (password.length < account.minPasswordLength) next.password = t('auth.password.tooShort', { min: account.minPasswordLength });
    else if (weakPasswordReason(password)) next.password = t('auth.password.weak');
    else if (!result.ok) next.password = result.errors.password;
    else if (passwordMatchesEmail(password, account.email)) next.password = t('auth.password.isEmail');
    else if (repeat !== password) next.repeat = t('auth.password.mismatch');
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate(password);
  }

  return (
    <>
      <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.reset.title')}</h2>
      <p className="mt-1.5 break-words text-sm text-ink-muted">{t('auth.reset.subtitle', { email: account.email })}</p>
      {errors.form && (
        <Alert tone="danger" className="mt-6">
          {errors.form}
        </Alert>
      )}
      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-5">
        {/* Tarayıcının şifre yöneticisi yeni şifreyi doğru hesaba yazsın. */}
        <input type="text" name="username" autoComplete="username" value={account.email} readOnly hidden />
        <PasswordInput
          label={t('auth.password.new', { min: account.minPasswordLength })}
          name="newPassword"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setErrors({});
          }}
          error={errors.password}
        />
        <PasswordInput
          label={t('auth.password.repeat')}
          name="repeat"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => {
            setRepeat(event.target.value);
            setErrors({});
          }}
          error={errors.repeat}
        />
        <Button type="submit" icon="check" disabled={save.isPending} className="mt-2 w-full">
          {save.isPending ? t('common.saving') : t('auth.reset.submit')}
        </Button>
      </form>
      <p className="mt-5 text-xs leading-relaxed text-ink-muted">{t('auth.reset.closesSessions')}</p>
    </>
  );
}
