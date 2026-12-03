import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_GATEWAY_INSTALLMENT,
  MAX_PAYMENT_LINK_TTL_HOURS,
  PAYMENT_GATEWAY_ENVIRONMENTS,
  PAYMENT_GATEWAY_TEST_BEHAVIORS,
  WIDGET_PREPAYMENTS,
  paymentGatewaySettingsSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { gatewayKeys } from '../../lib/paymentGateway.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { GatewayConnectionTest } from './GatewayConnectionTest.jsx';
import { GatewayCredentials } from './GatewayCredentials.jsx';

/** @param {(key: string, vars?: object) => string} t @param {readonly string[]} values @param {string} table */
const options = (t, values, table) => values.map((value) => ({ value, label: t(`paymentGateway.${table}.${value}`) }));
/** @param {(key: string, vars?: object) => string} t */
const installmentOptions = (t) =>
  Array.from({ length: MAX_GATEWAY_INSTALLMENT }, (_, index) => ({ value: String(index + 1), label: index === 0 ? t('paymentGateway.settings.singleShot') : t('paymentGateway.settings.upToInstallments', { count: index + 1 }) }));

/**
 * Sanal POS ayarları (modül 50; kaydetmek ve bağlantı denemesi `payment_gateway.setup`, diğerleri salt okunur): açık / kapalı,
 * sağlayıcı, ortam, anahtarlar (yalnız yazılır), sunucunun dış adresi, link süresi, taksit, portal ve widget ön ödemesi,
 * test davranışı. Eşzamanlı yazımda bayat kayıt reddedilir.
 */
export function GatewaySettingsPage() {
  const t = useT();
  const can = useCan();
  const query = useQuery({ queryKey: gatewayKeys.settings, queryFn: () => api('/payment-gateway/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('paymentGateway.settings.loadFailed')} />;
  return <SettingsForm key={query.data.settings.updatedAt ?? 'default'} data={query.data} canSetup={can(PERMISSIONS.PAYMENT_GATEWAY_SETUP)} />;
}

/** @param {any} settings */
const formValues = (settings) => ({
  isEnabled: Boolean(settings.isEnabled),
  provider: settings.provider,
  environment: settings.environment,
  apiPublicUrl: settings.apiPublicUrl ?? '',
  linkTtlHours: String(settings.linkTtlHours),
  maxInstallment: String(settings.maxInstallment),
  allowPortalPayment: Boolean(settings.allowPortalPayment),
  widgetPrepayment: settings.widgetPrepayment,
  testBehavior: settings.testBehavior,
  apiKey: '',
  secretKey: '',
  clearCredentials: false,
});

/** Form → istek gövdesi (sayılar sayıya, boş anahtar null = kayıtlı kalsın). @param {ReturnType<typeof formValues>} values @param {string | null} updatedAt */
const toBody = (values, updatedAt) => ({
  ...values,
  expectedUpdatedAt: updatedAt,
  apiPublicUrl: values.apiPublicUrl.trim() || null,
  linkTtlHours: Number(values.linkTtlHours),
  maxInstallment: Number(values.maxInstallment),
  apiKey: values.clearCredentials ? null : values.apiKey.trim() || null,
  secretKey: values.clearCredentials ? null : values.secretKey.trim() || null,
});

/** @param {{ data: { settings: any, providers: Array<{ code: string, label: string }>, secretKeyConfigured: boolean, portalBaseUrl: string | null }, canSetup: boolean }} props */
function SettingsForm({ data, canSetup }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { settings, providers, secretKeyConfigured, portalBaseUrl } = data;
  const [initial] = useState(() => formValues(settings));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const disabled = !canSetup;
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  const save = useMutation({
    mutationFn: (body) => apiPut('/payment-gateway/settings', body),
    onSuccess: (result) => {
      queryClient.setQueryData(gatewayKeys.settings, result);
      queryClient.invalidateQueries({ queryKey: gatewayKeys.all });
      toastSuccess(t('paymentGateway.settings.saved'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: gatewayKeys.settings });
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = toBody(values, settings.updatedAt ?? null);
    if (Boolean(body.apiKey) !== Boolean(body.secretKey)) return setErrors({ [body.apiKey ? 'secretKey' : 'apiKey']: t('paymentGateway.settings.keysTogether') });
    const checked = validateWith(paymentGatewaySettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }

  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const providerOptions = providers.map((row) => ({ value: row.code, label: t(`paymentGateway.provider.${row.code}`, row.label) }));
  const isIyzico = values.provider === 'IYZICO';

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {save.isError && (
        <Alert tone="danger" title={save.error.code === 'STALE_WRITE' ? t('paymentGateway.settings.staleTitle') : t('common.notSaved')}>
          {save.error.message}
        </Alert>
      )}
      {!secretKeyConfigured && (
        <Alert tone="warning" title={t('paymentGateway.settings.noSecretTitle')}>
          {t('paymentGateway.settings.noSecretText')}
        </Alert>
      )}
      {!portalBaseUrl && (
        <Alert tone="warning" title={t('paymentGateway.settings.noPortalTitle')}>
          {t('paymentGateway.settings.noPortalText')}
        </Alert>
      )}
      {settings.isDefault && (
        <Alert tone="info" title={t('paymentGateway.settings.defaultTitle')}>
          {t('paymentGateway.settings.defaultText')}
        </Alert>
      )}
      <Card title={t('paymentGateway.settings.provider')} description={t('paymentGateway.settings.providerDescription')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Checkbox label={t('paymentGateway.settings.enabled')} name="pg-enabled" checked={values.isEnabled} onChange={set('isEnabled')} disabled={disabled} className="sm:col-span-2" />
          <Select label={t('paymentGateway.settings.provider')} name="pg-provider" options={providerOptions} value={values.provider} onChange={set('provider')} error={errors.provider} disabled={disabled} />
          {isIyzico ? (
            <Select label={t('paymentGateway.settings.environment')} name="pg-environment" options={options(t, PAYMENT_GATEWAY_ENVIRONMENTS, 'environment')} value={values.environment} onChange={set('environment')} error={errors.environment} disabled={disabled} />
          ) : (
            <Select label={t('paymentGateway.settings.testBehavior')} name="pg-test-behavior" options={options(t, PAYMENT_GATEWAY_TEST_BEHAVIORS, 'testBehavior')} value={values.testBehavior} onChange={set('testBehavior')} error={errors.testBehavior} disabled={disabled} />
          )}
          {isIyzico && values.environment === 'LIVE' && (
            <Alert tone="warning" title={t('paymentGateway.settings.liveTitle')} className="sm:col-span-2">
              {t('paymentGateway.settings.liveText')}
            </Alert>
          )}
          {isIyzico && <GatewayCredentials values={values} errors={errors} settings={settings} canSetup={canSetup} onChange={set} />}
          <div className="sm:col-span-2">
            <Input
              label={t('paymentGateway.settings.apiPublicUrl')}
              name="pg-api-public-url"
              placeholder="https://hotel.flexai.tr/api"
              value={values.apiPublicUrl}
              onChange={set('apiPublicUrl')}
              error={errors.apiPublicUrl}
              maxLength={300}
              autoComplete="off"
              disabled={disabled}
            />
            <p className="mt-1.5 text-xs text-ink-muted">{t('paymentGateway.settings.apiPublicUrlHint')}</p>
          </div>
        </div>
      </Card>
      <Card title={t('paymentGateway.settings.linkCard')} description={t('paymentGateway.settings.linkCardDescription')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('paymentGateway.settings.linkTtl', { max: MAX_PAYMENT_LINK_TTL_HOURS })} name="pg-ttl" inputMode="numeric" value={values.linkTtlHours} onChange={set('linkTtlHours')} error={errors.linkTtlHours} disabled={disabled} />
          <Select label={t('paymentGateway.settings.installment')} name="pg-installment" options={installmentOptions(t)} value={values.maxInstallment} onChange={set('maxInstallment')} error={errors.maxInstallment} disabled={disabled} />
          <Checkbox label={t('paymentGateway.settings.portalPayment')} hint={t('paymentGateway.settings.portalPaymentHint')} name="pg-portal" checked={values.allowPortalPayment} onChange={set('allowPortalPayment')} disabled={disabled} />
          <Select label={t('paymentGateway.settings.widgetPrepaymentLabel')} name="pg-widget" options={options(t, WIDGET_PREPAYMENTS, 'widgetPrepayment')} value={values.widgetPrepayment} onChange={set('widgetPrepayment')} error={errors.widgetPrepayment} disabled={disabled} />
        </div>
      </Card>
      {canSetup && (
        <Card title={t('paymentGateway.settings.testCard')}>
          <GatewayConnectionTest isDirty={dirty} />
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{settings.updatedAt
            ? settings.updatedBy
              ? t('paymentGateway.settings.lastSavedBy', { date: formatDateTime(settings.updatedAt), user: settings.updatedBy })
              : t('paymentGateway.settings.lastSaved', { date: formatDateTime(settings.updatedAt) })
            : t('paymentGateway.settings.notSavedYet')}</p>
        {canSetup && (
          <Button type="submit" icon="check" disabled={save.isPending || !dirty}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        )}
      </div>
    </form>
  );
}
