import { useQuery } from '@tanstack/react-query';
import { MAX_DOOR_KEYS } from '@hotelos/hotel-contracts';
import { Select } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { deviceKeys } from '../../lib/devices.js';

/**
 * Girişte kapı kartı (modül 62): otelde açık bir kilit sistemi varsa kart sayısı (0 = kart verilmeyecek) ve kodlayıcı.
 * Kilit yoksa hiçbir şey çizmez; seçim girişle birlikte gider (`doorKeys`), kart kuyruğu girişi beklemeden çalışır.
 *
 * @param {{ value: { count: number, encoderCode: string | null } | null, onChange: (next: { count: number, encoderCode: string | null }) => void, disabled?: boolean }} props
 */
export function DoorKeyFields({ value, onChange, disabled = false }) {
  const t = useT();
  const options = useQuery({ queryKey: deviceKeys.checkInOptions, queryFn: () => api('/devices/check-in-options'), staleTime: 60_000 });
  const lock = options.data?.lock ?? null;
  if (!lock || !lock.autoOnStay) return null;
  const current = value ?? { count: lock.defaultKeyCount, encoderCode: lock.encoders[0]?.code ?? null };
  const countOptions = Array.from({ length: MAX_DOOR_KEYS + 1 }, (_, count) => ({ value: String(count), label: count === 0 ? t('frontDesk.checkIn.doorKeyNone') : String(count) }));
  return (
    <section className="flex flex-col gap-2" aria-label={t('frontDesk.checkIn.doorKeys')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label={t('frontDesk.checkIn.doorKeyCount')} name="door-key-count" options={countOptions} value={String(current.count)} onChange={(event) => onChange({ ...current, count: Number(event.target.value) })} disabled={disabled} />
        {lock.encoders.length > 0 && (
          <Select
            label={t('frontDesk.checkIn.doorKeyEncoder')}
            name="door-key-encoder"
            options={lock.encoders.map((encoder) => ({ value: encoder.code, label: encoder.label }))}
            value={current.encoderCode ?? lock.encoders[0].code}
            onChange={(event) => onChange({ ...current, encoderCode: event.target.value })}
            disabled={disabled || current.count === 0}
          />
        )}
      </div>
      <p className="text-xs text-ink-muted">{t('frontDesk.checkIn.doorKeyHint', { lock: lock.name })}</p>
    </section>
  );
}
