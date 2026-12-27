import { Badge } from '@hotelos/ui';
import { VipBadge } from '../../components/StandingBadges.jsx';
import { useT } from '../../i18n/index.jsx';

/**
 * Odanın bugünü (paket A): giriş / çıkış ve tahmini saati, VIP. Görevli temizlik sırasını buna göre kurar. Misafirin adı
 * ve sorunlu işareti kat hizmetlerine gösterilmez.
 *
 * @param {{ day: { arrivalToday?: boolean, arrivalTime?: string | null, departureToday?: boolean, departureTime?: string | null, vipLevel?: number | null }, arrivalLabel?: string }} props
 */
export function RoomDayBadges({ day, arrivalLabel }) {
  const t = useT();
  const withTime = (label, time) => (time ? `${label} · ~${time}` : label);
  return (
    <>
      {day.vipLevel && <VipBadge level={day.vipLevel} />}
      {day.arrivalToday && <Badge tone="info" dot>{withTime(arrivalLabel ?? t('housekeeping.tasks.arrivalToday'), day.arrivalTime)}</Badge>}
      {day.departureToday && <Badge tone="warning">{withTime(t('housekeeping.map.departureToday'), day.departureTime)}</Badge>}
    </>
  );
}
