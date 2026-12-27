import { Link } from 'react-router-dom';
import { Badge, Card, Icon } from '@hotelos/ui';
import { VipBadge } from '../../components/StandingBadges.jsx';
import { useT } from '../../i18n/index.jsx';
import { longDay } from '../../lib/dashboard.js';
import { segmentLabel } from '../../lib/stayProfile.js';

/** Yarından itibaren VIP rezervasyonlar ("Gelecek" görünümü, VIP süzgeci); bugünküler zaten kartta. */
const VIP_LIST_PATH = '/rezervasyonlar/liste?gorunum=UPCOMING&vip=1';

/**
 * Yaklaşan VIP misafirler ve ücretsiz odalar (paket A): müdür sabah kimin geleceğini, hangi odanın parasız verildiğini
 * tek yerde görür. Sayılar ve liste sunucudan; bağlantılar yalnız rezervasyonları görebilene.
 *
 * @param {{ data: { from: string, to: string, upcoming: { vip: number, free: number }, inHouse: { vip: number, free: number }, items: any[] }, canOpen: boolean }} props
 */
export function SpecialStaysCard({ data, canOpen }) {
  const t = useT();
  return (
    <Card
      title={t('dashboard.special.title')}
      description={t('dashboard.special.description', { to: longDay(data.to) })}
      actions={
        canOpen ? (
          <Link to={VIP_LIST_PATH} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink hover:underline">
            {t('dashboard.special.all')} <Icon name="arrowRight" className="size-4" />
          </Link>
        ) : null
      }
    >
      <p className="mb-3 text-sm text-ink-soft">
        <span className="font-semibold text-ink">{t('dashboard.special.upcoming', data.upcoming)}</span>
        <span className="text-ink-muted"> · {t('dashboard.special.inHouse', data.inHouse)}</span>
      </p>
      {data.items.length === 0 ? (
        <p className="py-4 text-center text-sm text-ink-muted">{t('dashboard.special.empty')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {data.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
              <span className="w-12 shrink-0 text-base font-bold tabular-nums text-ink">{item.roomNumber ?? '—'}</span>
              <span className="min-w-0 flex-1 basis-40">
                {canOpen ? (
                  <Link to={`/rezervasyonlar/${item.id}`} className="block truncate font-semibold text-ink underline-offset-2 hover:underline">{item.guestName}</Link>
                ) : (
                  <span className="block truncate font-semibold text-ink">{item.guestName}</span>
                )}
                <span className="block text-xs text-ink-muted">
                  {longDay(item.checkIn)}
                  {item.expectedArrivalTime ? ` · ~${item.expectedArrivalTime}` : ''} · {item.roomTypeName}
                </span>
              </span>
              {item.vipLevel && <VipBadge level={item.vipLevel} />}
              {item.freeSegment && <Badge tone="info" dot={false}>{segmentLabel(item.freeSegment)}</Badge>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
