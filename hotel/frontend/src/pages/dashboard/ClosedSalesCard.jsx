import { Link } from 'react-router-dom';
import { Alert, Badge, Card, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { longDay, useClosedSales } from '../../lib/dashboard.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { QueryError } from '../activity/shared.jsx';

/**
 * Satışa kapalı günler (107, paket C): acente ve kanal stop-sale'i, satışın tek kanala kaldığı ya da bütün kanalların
 * kapandığı günler. Hatırlatmadır; açma / kapama kanalın ve kontratın kendi ekranında.
 */
export function ClosedSalesCard() {
  const t = useT();
  const can = useCan();
  const query = useClosedSales();
  const data = query.data;
  const range = (from, to) => (from === to ? longDay(from) : t('dashboard.closedSales.range', { from: longDay(from), to: longDay(to) }));
  const linkOf = (item) => {
    if (item.kind === 'CHANNEL') return can(PERMISSIONS.CHANNEL_MANAGER_VIEW) ? `/kanallar/${item.targetId}` : null;
    return can(PERMISSIONS.AGENCIES_VIEW) ? `/acenteler/kontrat/${item.targetId}` : null;
  };
  return (
    <Card title={t('dashboard.closedSales.title')} description={t('dashboard.closedSales.description')}>
      {query.isPending && <Spinner label={t('common.loading')} className="py-6" />}
      {query.isError && <QueryError query={query} title={t('dashboard.closedSales.loadFailed')} />}
      {data && (
        <div className="flex flex-col gap-3">
          {data.notices.map((notice) => (
            <Alert key={`${notice.kind}-${notice.from}`} tone={notice.kind === 'ALL_CLOSED' ? 'danger' : 'warning'} title={range(notice.from, notice.to)}>
              {notice.kind === 'ALL_CLOSED' ? t('dashboard.closedSales.allClosed') : t('dashboard.closedSales.singleChannel', { channel: notice.channelName })}
            </Alert>
          ))}
          {data.items.length === 0 ? (
            <p className="py-4 text-center text-sm text-ink-muted">{t('dashboard.closedSales.empty')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.items.map((item) => {
                const to = linkOf(item);
                return (
                  <li key={item.id} className="py-2.5 text-sm">
                    <span className="flex flex-wrap items-center gap-2">
                      {to ? (
                        <Link to={to} className="font-semibold text-ink underline-offset-2 hover:underline">{item.name}</Link>
                      ) : (
                        <span className="font-semibold text-ink">{item.name}</span>
                      )}
                      <Badge tone="info" dot={false}>{t(`dashboard.closedSales.kind.${item.kind}`)}</Badge>
                    </span>
                    <span className="block text-xs text-ink-soft">
                      {range(item.startDate, item.endDate)} · {item.allRoomTypes ? t('dashboard.closedSales.allTypes') : item.roomTypes.join(', ')}
                    </span>
                    {item.reason && <span className="block text-xs text-ink-muted">{item.reason}</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {data.total > data.items.length && <p className="text-xs text-ink-muted">{t('dashboard.closedSales.more', { count: data.total - data.items.length })}</p>}
        </div>
      )}
    </Card>
  );
}
