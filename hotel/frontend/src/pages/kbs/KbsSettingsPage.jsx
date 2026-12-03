import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KBS_TEST_BEHAVIORS, kbsSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { kbsKeys } from '../../lib/kbs.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { KbsConnectionTest } from './KbsConnectionTest.jsx';

const BOOLEAN_FIELDS = ['isEnabled', 'sendCheckOut', 'sendRoomChange', 'requireGender', 'requireBirthDate', 'requireParentNames', 'requireBirthPlace', 'citizenIdOnly'];

/**
 * KBS ayarları (modül 58; kaydetmek ve bağlantı denemesi `kbs.manage`, diğerleri salt okunur): açık / kapalı, sağlayıcı
 * (hazır olmayan pasif), tesis kodu, kullanıcı, parola (yalnız yazılır), çıkış / oda değişikliği bildirimi, zorunlu alanlar,
 * test davranışı. Eşzamanlı yazımda bayat kayıt reddedilir.
 */
export function KbsSettingsPage() {
  const t = useT();
  const can = useCan();
  const query = useQuery({ queryKey: kbsKeys.settings, queryFn: () => api('/kbs/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('kbs.settings.loadFailed')} />;
  return <SettingsForm key={query.data.settings.updatedAt ?? 'default'} data={query.data} canManage={can(PERMISSIONS.KBS_MANAGE)} />;
}

/** @param {any} settings */
const formValues = (settings) => ({
  ...Object.fromEntries(BOOLEAN_FIELDS.map((key) => [key, Boolean(settings[key])])),
  provider: settings.provider,
  facilityCode: settings.facilityCode ?? '',
  username: settings.username ?? '',
  testBehavior: settings.testBehavior,
  password: '',
  clearPassword: false,
});

/** @param {{ data: { settings: any, providers: Array<{ code: string, label: string, ready: boolean }>, secretKeyConfigured: boolean }, canManage: boolean }} props */
function SettingsForm({ data, canManage }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { settings, providers, secretKeyConfigured } = data;
  const [initial] = useState(() => formValues(settings));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const disabled = !canManage;
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  const save = useMutation({
    mutationFn: (body) => apiPut('/kbs/settings', body),
    onSuccess: (result) => {
      queryClient.setQueryData(kbsKeys.settings, result);
      queryClient.invalidateQueries({ queryKey: kbsKeys.all });
      toastSuccess(t('kbs.settings.saved'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: kbsKeys.settings });
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = { ...values, expectedUpdatedAt: settings.updatedAt ?? null, password: values.clearPassword ? null : values.password || null };
    const checked = validateWith(kbsSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }

  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const notReadyHint = t('kbs.settings.notReadyHint');
  const providerLabel = (row) => t(`kbs.provider.${row.code}`, row.label);
  const providerOptions = providers.map((row) => ({
    value: row.code,
    label: row.ready ? providerLabel(row) : t('kbs.settings.providerNotReady', { provider: providerLabel(row), hint: notReadyHint }),
    disabled: !row.ready && row.code !== settings.provider,
  }));
  const testBehaviorOptions = KBS_TEST_BEHAVIORS.map((value) => ({ value, label: t(`kbs.testBehavior.${value}`) }));
  const chosen = providers.find((row) => row.code === values.provider);

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {save.isError && (
        <Alert tone="danger" title={save.error.code === 'STALE_WRITE' ? t('kbs.settings.staleTitle') : t('common.notSaved')}>
          {save.error.message}
        </Alert>
      )}
      {!secretKeyConfigured && (
        <Alert tone="warning" title={t('kbs.settings.noSecretTitle')}>
          {t('kbs.settings.noSecretBody')}
        </Alert>
      )}
      {settings.isDefault && (
        <Alert tone="info" title={t('kbs.settings.defaultTitle')}>
          {t('kbs.settings.defaultBody')}
        </Alert>
      )}
      <Card title={t('kbs.settings.connectionTitle')} description={t('kbs.settings.connectionDescription')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Checkbox label={t('kbs.settings.enabled')} name="kbs-enabled" checked={values.isEnabled} onChange={set('isEnabled')} disabled={disabled} className="sm:col-span-2" />
          <div>
            <Select label={t('kbs.settings.provider')} name="kbs-provider" options={providerOptions} value={values.provider} onChange={set('provider')} error={errors.provider} disabled={disabled} />
            {chosen && !chosen.ready && <p className="mt-1.5 text-xs text-warning-ink">{t('kbs.settings.providerNotReadyNote', { hint: notReadyHint })}</p>}
          </div>
          {values.provider === 'TEST' && (
            <Select label={t('kbs.settings.testBehavior')} name="kbs-test-behavior" options={testBehaviorOptions} value={values.testBehavior} onChange={set('testBehavior')} error={errors.testBehavior} disabled={disabled} />
          )}
          <Input label={t('kbs.settings.facilityCode')} name="kbs-facility" value={values.facilityCode} onChange={set('facilityCode')} error={errors.facilityCode} maxLength={40} autoComplete="off" disabled={disabled} />
          <Input label={t('kbs.settings.username')} name="kbs-username" value={values.username} onChange={set('username')} error={errors.username} maxLength={80} autoComplete="off" disabled={disabled} />
          {canManage && (
            <div>
              <Input
                label={t('kbs.settings.password')}
                name="kbs-password"
                type="password"
                autoComplete="new-password"
                placeholder={settings.hasPassword ? t('kbs.settings.passwordChange') : t('kbs.settings.passwordEnter')}
                value={values.password}
                onChange={set('password')}
                error={errors.password}
                disabled={values.clearPassword}
              />
              {settings.hasPassword && (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Badge tone="success">{t('kbs.settings.passwordSaved')}</Badge>
                  <Checkbox label={t('kbs.settings.clearPassword')} name="kbs-clear-password" checked={values.clearPassword} onChange={set('clearPassword')} />
                </div>
              )}
            </div>
          )}
          {!canManage && <p className="text-sm text-ink-soft">{settings.hasPassword ? t('kbs.settings.passwordStateSaved') : t('kbs.settings.passwordStateEmpty')}</p>}
        </div>
      </Card>
      <Card title={t('kbs.settings.whatTitle')} description={t('kbs.settings.whatDescription')}>
        <div className="flex flex-col gap-2">
          <Checkbox label={t('kbs.settings.sendCheckOut')} name="kbs-checkout" checked={values.sendCheckOut} onChange={set('sendCheckOut')} disabled={disabled} />
          <Checkbox label={t('kbs.settings.sendRoomChange')} name="kbs-room-change" checked={values.sendRoomChange} onChange={set('sendRoomChange')} disabled={disabled} />
        </div>
      </Card>
      <Card title={t('kbs.settings.requiredTitle')} description={t('kbs.settings.requiredDescription')}>
        <div className="flex flex-col gap-2">
          <Checkbox label={t('kbs.settings.gender')} name="kbs-req-gender" checked={values.requireGender} onChange={set('requireGender')} disabled={disabled} />
          <Checkbox label={t('kbs.settings.birthDate')} name="kbs-req-birth-date" checked={values.requireBirthDate} onChange={set('requireBirthDate')} disabled={disabled} />
          <Checkbox label={t('kbs.settings.parentNames')} name="kbs-req-parents" checked={values.requireParentNames} onChange={set('requireParentNames')} disabled={disabled} />
          <Checkbox label={t('kbs.settings.birthPlace')} name="kbs-req-birth-place" checked={values.requireBirthPlace} onChange={set('requireBirthPlace')} disabled={disabled} />
          <Checkbox
            label={t('kbs.settings.citizenOnly')}
            hint={t('kbs.settings.citizenOnlyHint')}
            name="kbs-citizen-only"
            checked={values.citizenIdOnly}
            onChange={set('citizenIdOnly')}
            disabled={disabled}
          />
        </div>
      </Card>
      {canManage && (
        <Card title={t('kbs.settings.testTitle')}>
          <KbsConnectionTest isDirty={dirty} />
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{settings.updatedAt
            ? settings.updatedBy
              ? t('kbs.settings.lastSavedBy', { time: formatDateTime(settings.updatedAt), user: settings.updatedBy })
              : t('kbs.settings.lastSaved', { time: formatDateTime(settings.updatedAt) })
            : t('kbs.settings.neverSaved')}</p>
        {canManage && (
          <Button type="submit" icon="check" disabled={save.isPending || !dirty}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        )}
      </div>
    </form>
  );
}
