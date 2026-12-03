import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EDEFTER_ENVIRONMENTS, EDEFTER_MAX_ACCOUNTANTS, EDEFTER_PROVIDER_HINTS, edefterSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { EDEFTER_PROVIDER_STATUS_TONES, edefterKeys } from '../../lib/edefter.js';
import { formatDateTime } from '../../lib/format.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/**
 * e-Defter ayarları (modül 49; kaydetmek ve bağlantı denemesi `ledger.setup`): sağlayıcı kartları (hazır / doküman bekliyor),
 * kimlik bilgileri (yalnız yazılır), defter sahibi (boş alan fatura ayarından), SM / SMMM / YMM, başlangıç ayı ve
 * yıl ortasında geçişte devreden numaralar.
 */
export function EDefterSettingsPage() {
  const t = useT();
  const can = useCan();
  const query = useQuery({ queryKey: edefterKeys.settings, queryFn: () => api('/edefter/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('ledger.edefterSettings.loadFailed')} />;
  return <SettingsForm key={query.data.settings.updatedAt ?? 'default'} data={query.data} canSetup={can(PERMISSIONS.LEDGER_SETUP)} />;
}

const TEXT_FIELDS = ['username', 'taxNumber', 'title', 'buildingNumber', 'street', 'street2', 'city', 'postalCode', 'country', 'phone', 'fax', 'email', 'website', 'naceCode', 'creatorName', 'sourceApplication', 'startPeriod'];
const EMPTY_ACCOUNTANT = Object.freeze({ name: '', engagement: '', buildingNumber: '', street: '', street2: '', city: '', postalCode: '', country: 'Türkiye', phone: '', fax: '', email: '' });

/** @param {any} settings */
const formValues = (settings) => ({
  provider: settings.provider,
  environment: settings.environment,
  ...Object.fromEntries(TEXT_FIELDS.map((key) => [key, settings[key] ?? ''])),
  carryEntryCounter: String(settings.carryEntryCounter ?? 0),
  carryLineCounter: String(settings.carryLineCounter ?? 0),
  carryDocumentSequence: String(settings.carryDocumentSequence ?? 0),
  accountants: settings.accountants.length ? settings.accountants.map((row) => ({ ...EMPTY_ACCOUNTANT, ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ''])) })) : [{ ...EMPTY_ACCOUNTANT }],
  password: '',
  apiKey: '',
  clearCredentials: false,
});

/** @param {{ data: any, canSetup: boolean }} props */
function SettingsForm({ data, canSetup }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { settings, providers, effective } = data;
  const [initial] = useState(() => formValues(settings));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const disabled = !canSetup;
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const setAccountant = (index, key) => (event) =>
    setValues((current) => ({ ...current, accountants: current.accountants.map((row, position) => (position === index ? { ...row, [key]: event.target.value } : row)) }));

  const save = useMutation({
    mutationFn: (body) => apiPut('/edefter/settings', body),
    onSuccess: (result) => {
      queryClient.setQueryData(edefterKeys.settings, result);
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(t('ledger.edefterSettings.saved'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: edefterKeys.settings });
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      ...values,
      expectedUpdatedAt: settings.updatedAt ?? null,
      password: values.clearCredentials ? null : values.password || null,
      apiKey: values.clearCredentials ? null : values.apiKey || null,
      accountants: values.accountants.filter((row) => row.name.trim() || row.engagement.trim()),
    };
    const checked = validateWith(edefterSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }

  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const chosen = providers.find((row) => row.code === values.provider);
  const environmentOptions = EDEFTER_ENVIRONMENTS.map((value) => ({
    value,
    label: t(`ledger.edefterEnvironment.${value}`),
    disabled: value === 'LIVE' && (values.provider === 'TEST' || chosen?.status !== 'READY'),
  }));
  const field = (key, label, extra = {}) => (
    <Input label={label} name={`edefter-${key}`} value={values[key]} onChange={set(key)} error={errors[key]} placeholder={effective[key] && !values[key] ? t('ledger.edefterSettings.fromInvoice', { value: effective[key] }) : undefined} disabled={disabled} {...extra} />
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div>
        <Link to="/genel-muhasebe/e-defter" className="text-sm font-semibold text-ink-soft hover:underline">
          ← {t('ledger.edefterSettings.back')}
        </Link>
      </div>
      {save.isError && (
        <Alert tone="danger" title={save.error.code === 'STALE_WRITE' ? t('ledger.edefterSettings.stale') : t('common.notSaved')}>
          {save.error.message}
        </Alert>
      )}
      {!data.secretKeyConfigured && (
        <Alert tone="warning" title={t('ledger.edefterSettings.noSecretTitle')}>
          {t('ledger.edefterSettings.noSecretBody')}
        </Alert>
      )}
      <Card title={t('ledger.edefter.provider')} description={t('ledger.edefterSettings.providerDescription')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {providers.map((row) => {
            const active = row.code === values.provider;
            return (
              <button
                key={row.code}
                type="button"
                disabled={disabled}
                onClick={() => setValues((current) => ({ ...current, provider: row.code, environment: row.status === 'READY' && row.code !== 'TEST' ? current.environment : 'TEST' }))}
                className={`flex flex-col gap-2 rounded-lg border p-4 text-left transition-colors ${active ? 'border-sec bg-sec-soft' : 'border-line hover:bg-surface-muted'}`}
                aria-pressed={active}
              >
                <span className="font-semibold">{t(`ledger.edefterProvider.${row.code}`, row.label)}</span>
                <Badge tone={EDEFTER_PROVIDER_STATUS_TONES[row.status]}>{t(`ledger.edefterProviderStatus.${row.status}`)}</Badge>
                <span className="text-xs text-ink-muted">{t(`ledger.edefterProviderHint.${EDEFTER_PROVIDER_HINTS[row.code] ? row.code : 'INTEGRATOR'}`, row.hint)}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Select label={t('ledger.edefterSettings.environment')} name="edefter-environment" options={environmentOptions} value={values.environment} onChange={set('environment')} error={errors.environment} disabled={disabled} />
          {chosen?.status === 'DOCS_PENDING' && (
            <Alert tone="warning" title={t('ledger.edefterProviderStatus.DOCS_PENDING')}>
              {t('ledger.edefterSettings.docsPendingBody')}
            </Alert>
          )}
        </div>
        {chosen?.needsCredentials && (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {field('username', t('ledger.edefterSettings.username'), { autoComplete: 'off', maxLength: 120 })}
            {canSetup && (
              <Input label={t('ledger.edefterSettings.password')} name="edefter-password" type="password" autoComplete="new-password" placeholder={settings.hasCredentials ? t('ledger.edefterSettings.passwordChange') : t('ledger.edefterSettings.passwordEnter')} value={values.password} onChange={set('password')} error={errors.password} disabled={values.clearCredentials} />
            )}
            {canSetup && <Input label={t('ledger.edefterSettings.apiKey')} name="edefter-api-key" type="password" autoComplete="new-password" value={values.apiKey} onChange={set('apiKey')} error={errors.apiKey} disabled={values.clearCredentials} />}
            {settings.hasCredentials && (
              <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
                <Badge tone="success">{t('ledger.edefterSettings.credentialsSaved')}</Badge>
                {canSetup && <Checkbox label={t('ledger.edefterSettings.clearCredentials')} name="edefter-clear" checked={values.clearCredentials} onChange={set('clearCredentials')} />}
              </div>
            )}
          </div>
        )}
        {canSetup && <ConnectionTest isDirty={dirty} />}
      </Card>
      <Card title={t('ledger.edefterSettings.ownerTitle')} description={t('ledger.edefterSettings.ownerDescription')}>
        <div className="grid gap-3 sm:grid-cols-3">
          {field('taxNumber', t('ledger.edefterSettings.taxNumber'), { inputMode: 'numeric', maxLength: 11 })}
          <div className="sm:col-span-2">{field('title', t('ledger.edefterSettings.ownerName'), { maxLength: 250 })}</div>
          {field('buildingNumber', t('ledger.edefterSettings.buildingNumber'), { maxLength: 20 })}
          {field('street', t('ledger.edefterSettings.street'), { maxLength: 120 })}
          {field('street2', t('ledger.edefterSettings.street2'), { maxLength: 120 })}
          {field('city', t('ledger.edefterSettings.city'), { maxLength: 60 })}
          {field('postalCode', t('ledger.edefterSettings.postalCode'), { inputMode: 'numeric', maxLength: 5 })}
          {field('country', t('ledger.edefterSettings.country'), { maxLength: 60 })}
          {field('phone', t('ledger.edefterSettings.phone'), { inputMode: 'tel' })}
          {field('fax', t('ledger.edefterSettings.fax'), { inputMode: 'tel' })}
          {field('email', t('ledger.edefterSettings.email'), { type: 'email' })}
          {field('website', t('ledger.edefterSettings.website'))}
          {field('naceCode', t('ledger.edefterSettings.naceCode'), { maxLength: 15 })}
          {field('creatorName', t('ledger.edefterSettings.creatorName'), { maxLength: 120 })}
          <div className="sm:col-span-3">{field('sourceApplication', t('ledger.edefterSettings.sourceApplication', { name: data.defaultSourceApplication }), { maxLength: 200 })}</div>
        </div>
      </Card>
      <Card title="SM / SMMM / YMM" description={t('ledger.edefterSettings.accountantsDescription', { max: EDEFTER_MAX_ACCOUNTANTS })}>
        <div className="flex flex-col gap-4">
          {values.accountants.map((row, index) => (
            <div key={index} className="grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-3">
              <Input label={t('ledger.edefterSettings.accountantName')} value={row.name} onChange={setAccountant(index, 'name')} error={errors[`accountants.${index}.name`]} disabled={disabled} placeholder={t('ledger.edefterSettings.accountantNamePlaceholder')} />
              <div className="sm:col-span-2">
                <Input label={t('ledger.edefterSettings.engagement')} value={row.engagement} onChange={setAccountant(index, 'engagement')} error={errors[`accountants.${index}.engagement`]} disabled={disabled} placeholder={t('ledger.edefterSettings.engagementPlaceholder')} />
              </div>
              <Input label={t('ledger.edefterSettings.accountantBuilding')} value={row.buildingNumber} onChange={setAccountant(index, 'buildingNumber')} disabled={disabled} />
              <Input label={t('ledger.edefterSettings.street')} value={row.street} onChange={setAccountant(index, 'street')} disabled={disabled} />
              <Input label={t('ledger.edefterSettings.city')} value={row.city} onChange={setAccountant(index, 'city')} disabled={disabled} />
              <Input label={t('ledger.edefterSettings.phone')} value={row.phone} onChange={setAccountant(index, 'phone')} error={errors[`accountants.${index}.phone`]} disabled={disabled} />
              <Input label={t('ledger.edefterSettings.email')} value={row.email} onChange={setAccountant(index, 'email')} error={errors[`accountants.${index}.email`]} disabled={disabled} />
              {canSetup && values.accountants.length > 1 && (
                <div className="flex items-end">
                  <Button type="button" variant="ghost" icon="trash" onClick={() => setValues((current) => ({ ...current, accountants: current.accountants.filter((_, position) => position !== index) }))}>
                    {t('ledger.common.remove')}
                  </Button>
                </div>
              )}
            </div>
          ))}
          {canSetup && values.accountants.length < EDEFTER_MAX_ACCOUNTANTS && (
            <div>
              <Button type="button" variant="outline" icon="plus" onClick={() => setValues((current) => ({ ...current, accountants: [...current.accountants, { ...EMPTY_ACCOUNTANT }] }))}>
                {t('ledger.edefterSettings.addAccountant')}
              </Button>
            </div>
          )}
        </div>
      </Card>
      <Card
        title={t('ledger.edefterSettings.numberingTitle')}
        description={t('ledger.edefterSettings.numberingDescription')}
      >
        {data.numberingLocked && (
          <Alert tone="info" title={t('ledger.edefterSettings.numberingLockedTitle')} className="mb-4">
            {t('ledger.edefterSettings.numberingLockedBody')}
          </Alert>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Input label={t('ledger.edefter.startPeriod')} type="month" name="edefter-start" value={values.startPeriod} onChange={set('startPeriod')} error={errors.startPeriod} disabled={disabled || data.numberingLocked} />
          <Input label={t('ledger.edefterSettings.carryEntry')} type="number" min={0} value={values.carryEntryCounter} onChange={set('carryEntryCounter')} error={errors.carryEntryCounter} disabled={disabled || data.numberingLocked} />
          <Input label={t('ledger.edefterSettings.carryLine')} type="number" min={0} value={values.carryLineCounter} onChange={set('carryLineCounter')} error={errors.carryLineCounter} disabled={disabled || data.numberingLocked} />
          <Input label={t('ledger.edefterSettings.carryDocument')} type="number" min={0} value={values.carryDocumentSequence} onChange={set('carryDocumentSequence')} error={errors.carryDocumentSequence} disabled={disabled || data.numberingLocked} />
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{settings.updatedAt ? `${t('ledger.edefterSettings.lastSaved', { date: formatDateTime(settings.updatedAt) })}${settings.updatedBy ? ` · ${settings.updatedBy}` : ''}` : t('ledger.edefterSettings.neverSaved')}</p>
        {canSetup && (
          <Button type="submit" icon="check" disabled={save.isPending || !dirty}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        )}
      </div>
    </form>
  );
}

/** "Bağlantıyı test et": kayıtlı ayarla sağlayıcıya bağlanır, defter göndermez. @param {{ isDirty: boolean }} props */
function ConnectionTest({ isDirty }) {
  const t = useT();
  const test = useMutation({ mutationFn: () => apiPost('/edefter/settings/test', {}) });
  return (
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" icon="zap" onClick={() => test.mutate()} disabled={test.isPending}>
          {test.isPending ? t('ledger.edefterSettings.testing') : t('ledger.edefterSettings.test')}
        </Button>
        <p className="text-xs text-ink-muted">{isDirty ? t('ledger.edefterSettings.testDirty') : t('ledger.edefterSettings.testClean')}</p>
      </div>
      {test.isSuccess && (
        <Alert tone={test.data.ok ? 'success' : 'danger'} title={test.data.ok ? t('ledger.edefterSettings.testOk') : t('ledger.edefterSettings.testFailed')}>
          {test.data.message}
        </Alert>
      )}
      {test.isError && (
        <Alert tone="danger" title={t('ledger.edefterSettings.testError')}>
          {test.error.message}
        </Alert>
      )}
    </div>
  );
}
