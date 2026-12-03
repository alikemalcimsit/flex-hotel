import { Badge, Checkbox, Input, Select } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * Sistemin bağlantı alanları (modül 62): alan tanımı sözleşmedeki sağlayıcı kataloğundan (`fields`). Sır alanı (şifre)
 * yalnız yazılır: kayıtlıysa "kayıtlı" rozeti, boş bırakılırsa kayıtlı olan kalır; "Kayıtlı sırları sil" hepsini siler.
 *
 * @param {{ provider: any, config: Record<string, any>, onConfig: (next: Record<string, any>) => void, secrets: Record<string, string>,
 *   onSecrets: (next: Record<string, string>) => void, savedSecrets: string[], clearSecrets: boolean, onClearSecrets: (value: boolean) => void,
 *   errors: Record<string, string>, disabled?: boolean }} props
 */
export function ProviderFields({ provider, config, onConfig, secrets, onSecrets, savedSecrets, clearSecrets, onClearSecrets, errors, disabled = false }) {
  const t = useT();
  if (provider.fields.length === 0) return null;
  const setConfig = (key, value) => onConfig({ ...config, [key]: value });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-semibold text-ink">{t('devices.fields.title')}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {provider.fields.map((field) => {
          const name = `device-field-${field.key}`;
          if (field.secret) {
            const saved = savedSecrets.includes(field.key) && !clearSecrets;
            return (
              <div key={field.key} className="flex flex-col gap-1.5">
                <Input
                  label={`${field.label}${field.required ? ' *' : ''}`}
                  name={name}
                  type="password"
                  autoComplete="new-password"
                  placeholder={saved ? t('devices.fields.secretChange') : t('devices.fields.secretEnter')}
                  value={secrets[field.key] ?? ''}
                  onChange={(event) => onSecrets({ ...secrets, [field.key]: event.target.value })}
                  error={errors[`secrets.${field.key}`]}
                  disabled={disabled || clearSecrets}
                />
                {saved && <Badge tone="success">{t('devices.fields.saved')}</Badge>}
              </div>
            );
          }
          if (field.type === 'select') {
            return <Select key={field.key} label={field.label} name={name} options={field.options} value={config[field.key] ?? ''} onChange={(event) => setConfig(field.key, event.target.value)} error={errors[`config.${field.key}`]} disabled={disabled} />;
          }
          if (field.type === 'boolean') {
            return <Checkbox key={field.key} label={field.label} name={name} checked={Boolean(config[field.key])} onChange={(event) => setConfig(field.key, event.target.checked)} disabled={disabled} className="sm:col-span-2" />;
          }
          return (
            <div key={field.key} className="flex flex-col gap-1">
              <Input
                label={`${field.label}${field.required ? ' *' : ''}`}
                name={name}
                type={field.type === 'number' ? 'number' : 'text'}
                inputMode={field.type === 'number' ? 'numeric' : undefined}
                placeholder={field.placeholder ?? (field.default !== undefined ? String(field.default) : '')}
                value={config[field.key] ?? ''}
                onChange={(event) => setConfig(field.key, event.target.value)}
                error={errors[`config.${field.key}`]}
                disabled={disabled}
              />
              {field.hint && <p className="text-xs text-ink-muted">{field.hint}</p>}
            </div>
          );
        })}
      </div>
      {savedSecrets.length > 0 && <Checkbox label={t('devices.fields.clearSecrets')} name="device-clear-secrets" checked={clearSecrets} onChange={(event) => onClearSecrets(event.target.checked)} disabled={disabled} />}
    </fieldset>
  );
}
