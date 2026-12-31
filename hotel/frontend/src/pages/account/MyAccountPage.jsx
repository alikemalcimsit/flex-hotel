import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { changePasswordSchema, passwordMatchesEmail } from '@hotelos/hotel-contracts';
import { Button, Card } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { PasswordInput } from '../../components/PasswordInput.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SsoIdentityList } from '../../components/SsoIdentityList.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { isAppWindow } from '../../lib/appWindow.js';
import { formatDateTime } from '../../lib/format.js';
import { countText, fieldErrorOf, lockSecondsOf, securityKeys } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { PasskeyCard } from './PasskeyCard.jsx';
import { PhoneAppCard } from './PhoneAppCard.jsx';
import { SessionsCard } from './SessionsCard.jsx';
import { TwoFactorCard } from './TwoFactorCard.jsx';

/** Hesabım (modül 71): kişinin kendi şifresi, iki adımlı girişi ve açık oturumları. Her rol görür. */
export function MyAccountPage() {
  const t = useT();
  const query = useQuery({ queryKey: securityKeys.own, queryFn: () => api('/auth/security') });
  return (
    <div className="flex flex-col gap-7">
      <PageHeader title={t('auth.account.title')} description={t('auth.account.description')} />
      {query.data ? (
        <div className="flex max-w-4xl flex-col gap-6">
          <TwoFactorCard twoFactor={query.data.twoFactor} />
          <PasskeyCard withLock={isAppWindow()} />
          <PhoneAppCard />
          <SessionsCard />
          <PasswordCard security={query.data} />
          {query.data.ssoIdentities.length > 0 && (
            <Card title={t('auth.sso.title')} description={t('auth.sso.accountDescription')}>
              <SsoIdentityList items={query.data.ssoIdentities} />
            </Card>
          )}
        </div>
      ) : (
        <QueryFallback query={query} errorTitle={t('auth.account.loadFailed')} />
      )}
    </div>
  );
}

const EMPTY_PASSWORDS = Object.freeze({ currentPassword: '', newPassword: '', repeat: '' });

/** @param {{ security: { email: string, passwordChangedAt: string | null, minPasswordLength: number } }} props */
function PasswordCard({ security }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState({});

  const change = useMutation({
    mutationFn: (values) => apiPost('/auth/password', values),
    onSuccess: ({ closedSessions }) => {
      setForm(EMPTY_PASSWORDS);
      toastSuccess(closedSessions > 0 ? countText(t, 'auth.password.changedClosed', closedSessions) : t('auth.password.changed'));
      queryClient.invalidateQueries({ queryKey: securityKeys.own });
      queryClient.invalidateQueries({ queryKey: securityKeys.ownSessions });
    },
    onError: (error) => {
      if (error.fields?.newPassword) setErrors({ newPassword: error.fields.newPassword });
      else if (error.fields?.currentPassword || lockSecondsOf(error) !== null) setErrors({ currentPassword: fieldErrorOf(error, 'currentPassword') });
      else toastError(error.message);
    },
  });

  const setField = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const { repeat, ...values } = form;
    const result = validateWith(changePasswordSchema, values);
    const next = result.ok ? {} : { ...result.errors };
    if (!next.newPassword && values.newPassword.length < security.minPasswordLength) next.newPassword = t('auth.password.tooShort', { min: security.minPasswordLength });
    if (!next.newPassword && passwordMatchesEmail(values.newPassword, security.email)) next.newPassword = t('auth.password.isEmail');
    if (!next.newPassword && repeat !== values.newPassword) next.repeat = t('auth.password.mismatch');
    setErrors(next);
    if (Object.keys(next).length === 0) change.mutate(result.data);
  }

  return (
    <Card
      title={t('auth.password.title')}
      description={security.passwordChangedAt ? t('auth.password.lastChanged', { date: formatDateTime(security.passwordChangedAt) }) : t('auth.password.description')}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <input type="text" name="username" autoComplete="username" value={security.email} readOnly hidden />
        <PasswordInput
          label={t('auth.password.current')}
          name="currentPassword"
          autoComplete="current-password"
          value={form.currentPassword}
          onChange={setField('currentPassword')}
          error={errors.currentPassword}
          className="sm:max-w-[calc(50%-0.625rem)]"
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <PasswordInput
            label={t('auth.password.new', { min: security.minPasswordLength })}
            name="newPassword"
            autoComplete="new-password"
            value={form.newPassword}
            onChange={setField('newPassword')}
            error={errors.newPassword}
          />
          <PasswordInput label={t('auth.password.repeat')} name="repeat" autoComplete="new-password" value={form.repeat} onChange={setField('repeat')} error={errors.repeat} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" icon="check" disabled={change.isPending}>
            {change.isPending ? t('common.saving') : t('auth.password.submit')}
          </Button>
          <p className="text-xs text-ink-muted">{t('auth.password.closesOthers')}</p>
          <Link to="/sifremi-unuttum" state={{ email: security.email }} className="text-sm font-semibold text-ink-soft underline underline-offset-4 hover:text-ink sm:ml-auto">
            {t('auth.password.forgotCurrent')}
          </Link>
        </div>
      </form>
    </Card>
  );
}
