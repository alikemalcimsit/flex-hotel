import { Button, Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * Adım 4: sezonlar ("AA-GG" aralığı + çarpan). Boş bırakılabilir.
 *
 * @param {{ value: { year: number | string, seasons: any[] }, errors: Record<string, string>, disabled: boolean, onChange: (next: { year: number | string, seasons: any[] }) => void }} props
 */
export function SetupSeasonsStep({ value, errors, disabled, onChange }) {
  const t = useT();
  const { seasons } = value;
  const setSeason = (index, key, next) => onChange({ ...value, seasons: seasons.map((season, at) => (at === index ? { ...season, [key]: next } : season)) });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-soft">{t('setup.seasons.hint')}</p>
      <div className="max-w-40">
        <Input label={t('setup.seasons.year')} type="number" min={2020} max={2100} value={value.year} onChange={(event) => onChange({ ...value, year: event.target.value })} error={errors.year} disabled={disabled} />
      </div>
      {seasons.length === 0 && <p className="text-sm text-ink-muted">{t('setup.seasons.empty')}</p>}
      {seasons.map((season, index) => (
        <div key={index} className="grid items-end gap-3 rounded-card border border-black/10 p-3 sm:grid-cols-[1.5fr_1fr_1fr_6rem_auto]">
          <Input label={t('setup.seasons.name')} value={season.name} onChange={(event) => setSeason(index, 'name', event.target.value)} error={errors[`seasons.${index}.name`]} maxLength={100} disabled={disabled} />
          <Input label={t('setup.seasons.from')} value={season.from} placeholder="06-15" onChange={(event) => setSeason(index, 'from', event.target.value)} error={errors[`seasons.${index}.from`]} maxLength={5} disabled={disabled} />
          <Input label={t('setup.seasons.to')} value={season.to} placeholder="09-15" onChange={(event) => setSeason(index, 'to', event.target.value)} error={errors[`seasons.${index}.to`]} maxLength={5} disabled={disabled} />
          <Input label={t('setup.seasons.multiplier')} inputMode="decimal" value={season.multiplier} onChange={(event) => setSeason(index, 'multiplier', event.target.value)} error={errors[`seasons.${index}.multiplier`]} disabled={disabled} />
          <Button variant="outline" size="sm" icon="trash" aria-label={t('setup.seasons.remove')} disabled={disabled} onClick={() => onChange({ ...value, seasons: seasons.filter((_, at) => at !== index) })} />
        </div>
      ))}
      {errors.seasons && <p className="text-sm text-danger-ink">{errors.seasons}</p>}
      <div><Button variant="outline" size="sm" icon="plus" disabled={disabled || seasons.length >= 20} onClick={() => onChange({ ...value, seasons: [...seasons, { name: '', from: '', to: '', multiplier: '1' }] })}>{t('setup.seasons.add')}</Button></div>
    </div>
  );
}
