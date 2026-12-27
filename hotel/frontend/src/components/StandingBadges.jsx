import { Badge, Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { hasStanding, vipLabel } from '../lib/stayProfile.js';

/**
 * Misafirin işaretleri (paket A): VIP altın, sorunlu kırmızı, sadık mor. Renk tek başına anlam taşımaz; her rozetin
 * metni var. Bütün ekranlar aynı bileşeni kullanır (liste, ön büro, oda planı ayrıntısı, folyo, misafir kartı, panel).
 */

/** @param {{ level: number, className?: string }} props */
export function VipBadge({ level, className = '' }) {
  const t = useT();
  return (
    <span
      title={vipLabel(level)}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 ${className}`}
    >
      <Icon name="star" className="size-3 fill-amber-400 text-amber-600" />
      {t('stay.badge.vip', { level })}
    </span>
  );
}

/**
 * @param {{ standing?: { vipLevel: number | null, isProblem: boolean, isLoyal: boolean } | null, className?: string }} props
 */
export function StandingBadges({ standing, className = '' }) {
  const t = useT();
  if (!hasStanding({ standing })) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {standing.vipLevel && <VipBadge level={standing.vipLevel} />}
      {standing.isProblem && <Badge tone="danger">{t('stay.standing.PROBLEM')}</Badge>}
      {standing.isLoyal && <Badge tone="violet">{t('stay.standing.LOYAL')}</Badge>}
    </span>
  );
}

/** Rezervasyonda açık uyarı var. @param {{ count?: number }} props */
export function AlertCountBadge({ count = 0 }) {
  const t = useT();
  if (!count) return null;
  return (
    <span title={t('stay.badge.alertsHint')} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning-ink">
      <Icon name="bell" className="size-3" />
      {t('stay.badge.alerts', { count })}
    </span>
  );
}
