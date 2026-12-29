import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SSO_PROVIDER_LABELS, ssoSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input } from '@hotelos/ui';
import { FormActions } from '../../components/FormActions.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { securityKeys } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const ADMIN_ROLE = 'ADMIN';

const formOf = (settings) => ({
  googleEnabled: settings.googleEnabled,
  microsoftEnabled: settings.microsoftDomain !== null,
  microsoftDomain: settings.microsoftDomain ?? '',
  trusted: settings.trusted,
});

/**
 * Ayarlar › Güvenlik: personel Google Workspace ya da Microsoft 365 hesabıyla girebilsin mi. Yalnız yönetici değiştirir. Sunucuda
 * kurulu yöntem yoksa kart görünmez.
 */
export function SsoCard() {
  const t = useT();
  const queryClient = useQueryClient();
  const canManage = useCan()(PERMISSIONS.USERS_MANAGE);
  const isAdmin = useAuthStore((s) => s.user?.role) === ADMIN_ROLE;
  const isEditable = canManage && isAdmin;
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const query = useQuery({ queryKey: securityKeys.sso, queryFn: () => api('/security/sso') });
  const settings = query.data?.settings;

  useEffect(() => {
    if (!settings) return;
    setForm(formOf(settings));
    setErrors({});
  }, [settings]);

  const save = useMutation({
    mutationFn: (values) => apiPut('/security/sso', values),
    onSuccess: (updated) => {
      queryClient.setQueryData(securityKeys.sso, updated);
      toastSuccess(t('settings.sso.saved'));
    },
    onError: (error) => {
      if (Object.keys(error.fields ?? {}).length > 0) setErrors(error.fields);
      else toastError(error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: securityKeys.sso });
    },
  });

  if (query.isError) {
    return (
      <Alert
        tone="danger"
        title={t('settings.sso.loadFailed')}
        action={
          <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
            {t('common.retry')}
          </Button>
        }
      >
        {query.error.message}
      </Alert>
    );
  }
  if (!form) return null;
  const { available } = query.data;
  const isShown = { GOOGLE: available.includes('GOOGLE') || settings.googleEnabled, MICROSOFT: available.includes('MICROSOFT') || settings.microsoftDomain !== null };
  if (!isShown.GOOGLE && !isShown.MICROSOFT) return null;
  const isAnyOn = form.googleEnabled || form.microsoftEnabled;

  const setField = (key) => (event) => {
    const { type, value, checked } = event.target;
    setForm((current) => ({ ...current, [key]: type === 'checkbox' ? checked : value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(ssoSettingsSchema, { ...form, expectedUpdatedAt: settings.updatedAt });
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) save.mutate(result.data);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <Card title={t('settings.sso.title')} description={t('settings.sso.description')}>
        <fieldset disabled={!isEditable} className="flex flex-col gap-5">
          {isShown.GOOGLE && (
            <Checkbox
              name="googleEnabled"
              label={t('settings.sso.enable', { provider: SSO_PROVIDER_LABELS.GOOGLE })}
              hint={errors.googleEnabled ?? t('settings.sso.googleHint')}
              checked={form.googleEnabled}
              onChange={setField('googleEnabled')}
            />
          )}
          {isShown.MICROSOFT && (
            <div>
              <Checkbox
                name="microsoftEnabled"
                label={t('settings.sso.enable', { provider: SSO_PROVIDER_LABELS.MICROSOFT })}
                hint={t('settings.sso.microsoftHint')}
                checked={form.microsoftEnabled}
                onChange={setField('microsoftEnabled')}
              />
              {form.microsoftEnabled && (
                <Input
                  label={t('settings.sso.domain')}
                  name="microsoftDomain"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="otelim.com"
                  value={form.microsoftDomain}
                  onChange={setField('microsoftDomain')}
                  error={errors.microsoftDomain}
                  className="ml-7 mt-4 max-w-sm"
                />
              )}
            </div>
          )}
          {isAnyOn && <Checkbox name="trusted" label={t('settings.sso.trusted')} hint={t('settings.sso.trustedHint')} checked={form.trusted} onChange={setField('trusted')} />}
        </fieldset>
        <Alert tone="info" className="mt-5">
          {t(isEditable ? 'settings.sso.note' : 'settings.sso.adminOnly')}
        </Alert>
      </Card>
      {isEditable && <FormActions isPending={save.isPending} updatedAt={settings.updatedAt ?? undefined} />}
    </form>
  );
}
