import { useId } from 'react';
import { Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/** Tarayıcının bildiği saat dilimleri (öneri listesi; değer sunucuda doğrulanır). */
const TIME_ZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Europe/Istanbul'];

/**
 * Adım 2: tesis bilgileri.
 *
 * @param {{ values: Record<string, string>, errors: Record<string, string>, disabled: boolean, onChange: (key: string, value: string) => void }} props
 */
export function SetupHotelStep({ values, errors, disabled, onChange }) {
  const t = useT();
  const zoneListId = useId();
  const field = (key, extra = {}) => ({ name: `setup-${key}`, value: values[key], onChange: (event) => onChange(key, event.target.value), error: errors[key], disabled, ...extra });
  return (
    <div className="flex flex-col gap-4">
      <Input label={t('setup.hotel.name')} maxLength={200} required {...field('name')} />
      <Input label={t('setup.hotel.address')} maxLength={500} {...field('address')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('setup.hotel.phone')} maxLength={40} {...field('phone')} />
        <Input label={t('setup.hotel.email')} type="email" maxLength={200} {...field('email')} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('setup.hotel.timezone')} list={zoneListId} required {...field('timezone')} />
        <Input label={t('setup.hotel.currency')} maxLength={3} required {...field('currency', { onChange: (event) => onChange('currency', event.target.value.toUpperCase()) })} />
      </div>
      <datalist id={zoneListId}>{TIME_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('setup.hotel.checkIn')} type="time" required {...field('checkInTime')} />
        <Input label={t('setup.hotel.checkOut')} type="time" required {...field('checkOutTime')} />
      </div>
      <p className="text-xs text-ink-muted">{t('setup.hotel.hint')}</p>
    </div>
  );
}
