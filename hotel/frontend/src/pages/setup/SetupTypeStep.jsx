import { SETUP_TEMPLATES } from '@hotelos/hotel-contracts';
import { Alert } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * Adım 1: tesis türü. Şablon kartları; seçim oda tipi, sezon, vergi ve önerilen modülleri hazır doldurur.
 *
 * @param {{ value: string | null, savedKey: string | null, error?: string, disabled: boolean, onChange: (key: string) => void }} props
 */
export function SetupTypeStep({ value, savedKey, error, disabled, onChange }) {
  const t = useT();
  return (
    <fieldset className="flex flex-col gap-4" disabled={disabled}>
      <legend className="text-sm font-semibold text-ink">{t('setup.type.legend')}</legend>
      <p className="text-sm text-ink-soft">{t('setup.type.hint')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {SETUP_TEMPLATES.map((template) => {
          const selected = value === template.key;
          return (
            <label
              key={template.key}
              className={`flex cursor-pointer flex-col gap-1 rounded-card border p-4 transition ${selected ? 'border-ink bg-surface-muted' : 'border-black/10 hover:border-black/30'}`}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                <input type="radio" name="setup-template" value={template.key} checked={selected} onChange={() => onChange(template.key)} className="size-4 accent-black" />
                {t(`setup.template.${template.key}.label`)}
              </span>
              <span className="pl-6 text-xs text-ink-soft">{t(`setup.template.${template.key}.description`)}</span>
            </label>
          );
        })}
      </div>
      {error && <p className="text-sm text-danger-ink">{error}</p>}
      {savedKey && value && value !== savedKey && <Alert tone="warning">{t('setup.type.changeWarning')}</Alert>}
    </fieldset>
  );
}
