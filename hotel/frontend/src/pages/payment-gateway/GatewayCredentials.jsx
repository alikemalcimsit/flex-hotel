import { Badge, Checkbox, Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * iyzico anahtarları (modül 50): yalnız yazılır. Boş bırakılırsa kayıtlı olan kalır; "Anahtarları sil" siler. Yetkisi
 * olmayan yalnız kayıtlı olup olmadığını görür.
 * @param {{
 *   values: { apiKey: string, secretKey: string, clearCredentials: boolean }, errors: Record<string, string>,
 *   settings: { hasCredentials: boolean }, canSetup: boolean, onChange: (key: string) => (event: any) => void,
 * }} props
 */
export function GatewayCredentials({ values, errors, settings, canSetup, onChange }) {
  const t = useT();
  if (!canSetup) return <p className="text-sm text-ink-soft sm:col-span-2">{settings.hasCredentials ? t('paymentGateway.credentials.savedReadonly') : t('paymentGateway.credentials.missingReadonly')}</p>;
  const placeholder = settings.hasCredentials ? t('paymentGateway.credentials.placeholderChange') : t('paymentGateway.credentials.placeholderEnter');
  return (
    <>
      <Input label={t('paymentGateway.credentials.apiKey')} name="pg-api-key" type="password" autoComplete="new-password" placeholder={placeholder} value={values.apiKey} onChange={onChange('apiKey')} error={errors.apiKey} disabled={values.clearCredentials} />
      <Input label={t('paymentGateway.credentials.secretKey')} name="pg-secret-key" type="password" autoComplete="new-password" placeholder={placeholder} value={values.secretKey} onChange={onChange('secretKey')} error={errors.secretKey} disabled={values.clearCredentials} />
      {settings.hasCredentials && (
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Badge tone="success">{t('paymentGateway.credentials.saved')}</Badge>
          <Checkbox label={t('paymentGateway.credentials.clear')} name="pg-clear-credentials" checked={values.clearCredentials} onChange={onChange('clearCredentials')} />
        </div>
      )}
    </>
  );
}
