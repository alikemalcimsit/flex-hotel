import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RECOVERY_CODE_LOW, platformPasswordSchema, platformReauthSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { PasswordInput } from '../../components/PasswordInput.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { platformApi, platformPost } from '../../lib/platformApi.js';
import { countText } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { usePlatformAuthStore } from '../../store/platformAuth.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { RecoveryCodes } from '../account/RecoveryCodes.jsx';
import { TwoFactorSetup } from '../account/TwoFactorSetup.jsx';

const ACCOUNT_KEY = ['platform', 'account'];

/** Platform › Hesabım (modül 71): FlexAI ekibindeki kişinin iki adımlı girişi, yedek kodları ve şifresi. */
export function AccountPage() {
  const t = useT();
  const query = useQuery({ queryKey: ACCOUNT_KEY, queryFn: () => platformApi('/platform/account') });
  return (
    <div className="flex flex-col gap-7">
      <PageHeader title={t('platform.account.title')} description={query.data?.user.email} />
      {query.data ? (
        <div className="flex max-w-4xl flex-col gap-6">
          <TwoFactorCard account={query.data} />
          <PasswordCard account={query.data} />
        </div>
      ) : (
        <QueryFallback query={query} errorTitle={t('auth.account.loadFailed')} />
      )}
    </div>
  );
}

/** @param {{ account: { twoFactor: { enabledAt: string | null, recoveryCodesLeft: number }, twoFactorUnavailable: boolean } }} props */
function TwoFactorCard({ account }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { enabledAt, recoveryCodesLeft } = account.twoFactor;
  const [isReplacing, setIsReplacing] = useState(false);
  const [isRenewing, setIsRenewing] = useState(false);
  const [password, setPassword] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ACCOUNT_KEY });
  const close = () => {
    setIsReplacing(false);
    setPassword('');
  };

  return (
    <Card
      title={t('auth.twoFactor.title')}
      description={t('platform.account.twoFactorText')}
      actions={enabledAt ? <Badge tone="success">{t('auth.twoFactor.on')}</Badge> : <Badge tone="warning">{t('auth.twoFactor.off')}</Badge>}
    >
      {account.twoFactorUnavailable ? (
        <Alert tone="warning" title={t('settings.security.exempt.NO_SECRET_KEY.title')}>
          {t('platform.account.noSecretKey')}
        </Alert>
      ) : isReplacing || !enabledAt ? (
        <TwoFactorSetup
          intro={
            enabledAt && (
              <PasswordInput label={t('platform.account.passwordToContinue')} name="setup-password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="sm:max-w-80" />
            )
          }
          startSetup={() => platformPost('/platform/account/two-factor/setup', enabledAt ? { password } : {})}
          confirmSetup={async (code) => {
            const result = await platformPost('/platform/account/two-factor/confirm', { code });
            // Eski token düştü; ekran açık kaldığı için yenisi hemen yazılır.
            usePlatformAuthStore.getState().setSession(result.session);
            return result;
          }}
          onCancel={enabledAt ? close : undefined}
          onDone={() => {
            close();
            toastSuccess(t('auth.twoFactor.enabled'));
            refresh();
          }}
        />
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-ink-soft">{countText(t, 'auth.twoFactor.since', recoveryCodesLeft, { date: formatDate(enabledAt) })}</p>
          {recoveryCodesLeft < RECOVERY_CODE_LOW && <Alert tone="warning">{countText(t, 'auth.twoFactor.codesLow', recoveryCodesLeft)}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" size="sm" icon="phone" onClick={() => setIsReplacing(true)}>
              {t('auth.twoFactor.replace')}
            </Button>
            <Button variant="outline" size="sm" icon="refresh" onClick={() => setIsRenewing(true)}>
              {t('auth.twoFactor.newCodes')}
            </Button>
          </div>
        </div>
      )}
      {isRenewing && (
        <NewCodesModal
          onClose={() => {
            setIsRenewing(false);
            refresh();
          }}
        />
      )}
    </Card>
  );
}

/** Yeni yedek kodlar: önce şifre, sonra bir kez gösterilen kodlar. */
function NewCodesModal({ onClose }) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const renew = useMutation({
    mutationFn: (values) => platformPost('/platform/account/two-factor/recovery-codes', values),
    onError: (failure) => setError(failure.fields?.password ?? failure.message),
  });

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(platformReauthSchema, { password });
    if (result.ok) renew.mutate(result.data);
    else setError(result.errors.password);
  }

  // Kodlar bir daha gösterilmez: açıkken Esc ve kapatma düğmesi bilerek etkisiz.
  if (renew.data) {
    return (
      <Modal open title={t('auth.recovery.newTitle')} onClose={() => toastError(t('auth.recovery.confirmFirst'))}>
        <RecoveryCodes codes={renew.data.recoveryCodes} onDone={onClose} />
      </Modal>
    );
  }
  return (
    <Modal open size="sm" title={t('auth.twoFactor.newCodes')} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <p className="text-sm text-ink-muted">{t('auth.twoFactor.newCodesConfirm')}</p>
        <PasswordInput
          label={t('platform.account.passwordToContinue')}
          name="codes-password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setError('');
          }}
          error={error}
        />
        <Button type="submit" icon="refresh" className="self-start" disabled={renew.isPending}>
          {renew.isPending ? t('common.loading') : t('auth.twoFactor.newCodesSubmit')}
        </Button>
      </form>
    </Modal>
  );
}

const EMPTY_PASSWORDS = Object.freeze({ currentPassword: '', newPassword: '', repeat: '' });

/** @param {{ account: { user: { email: string }, lastLoginAt: string | null } }} props */
function PasswordCard({ account }) {
  const t = useT();
  const [form, setForm] = useState(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState({});
  const change = useMutation({
    mutationFn: (values) => platformPost('/platform/account/password', values),
    onSuccess: (session) => {
      usePlatformAuthStore.getState().setSession(session);
      setForm(EMPTY_PASSWORDS);
      toastSuccess(t('platform.account.passwordChanged'));
    },
    onError: (error) => (error.fields ? setErrors(error.fields) : setErrors({ currentPassword: error.message })),
  });

  const setField = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const { repeat, ...values } = form;
    const result = validateWith(platformPasswordSchema, values);
    const next = result.ok ? {} : { ...result.errors };
    if (!next.newPassword && repeat !== values.newPassword) next.repeat = t('auth.password.mismatch');
    setErrors(next);
    if (Object.keys(next).length === 0) change.mutate(result.data);
  }

  return (
    <Card title={t('auth.password.title')} description={account.lastLoginAt ? t('platform.account.lastLogin', { date: formatDateTime(account.lastLoginAt) }) : undefined}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <input type="text" name="username" autoComplete="username" value={account.user.email} readOnly hidden />
        <PasswordInput label={t('auth.password.current')} name="currentPassword" autoComplete="current-password" value={form.currentPassword} onChange={setField('currentPassword')} error={errors.currentPassword} className="sm:max-w-[calc(50%-0.625rem)]" />
        <div className="grid gap-5 sm:grid-cols-2">
          <PasswordInput label={t('platform.account.newPassword')} name="newPassword" autoComplete="new-password" value={form.newPassword} onChange={setField('newPassword')} error={errors.newPassword} />
          <PasswordInput label={t('auth.password.repeat')} name="repeat" autoComplete="new-password" value={form.repeat} onChange={setField('repeat')} error={errors.repeat} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" icon="check" disabled={change.isPending}>
            {change.isPending ? t('common.saving') : t('auth.password.submit')}
          </Button>
          <p className="text-xs text-ink-muted">{t('platform.account.passwordNote')}</p>
        </div>
      </form>
    </Card>
  );
}
