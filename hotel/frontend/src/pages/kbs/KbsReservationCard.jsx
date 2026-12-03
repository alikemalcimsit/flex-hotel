import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { kbsKeys, kbsRoomText, kbsStateTone, useKbsLive } from '../../lib/kbs.js';

/** Kartta gösterilen en çok bildirim. */
const CARD_LIMIT = 50;

/**
 * Rezervasyon ayrıntısındaki KBS kartı (modül 58, `kbs.view`; KBS kapalıysa çizilmez): bu konaklamanın bildirimleri,
 * durum rozetleri ve ayrıntıya bağlantı.
 * @param {{ reservationId: string }} props
 */
export function KbsReservationCard({ reservationId }) {
  const t = useT();
  useKbsLive();
  const settings = useQuery({ queryKey: kbsKeys.settings, queryFn: () => api('/kbs/settings') });
  const isEnabled = Boolean(settings.data?.settings.isEnabled);
  const list = useQuery({
    queryKey: kbsKeys.reservation(reservationId),
    queryFn: () => api(withQuery('/kbs/notifications', { reservationId, pageSize: CARD_LIMIT })),
    enabled: isEnabled,
  });
  if (!isEnabled) return null;
  if (list.isPending) return <Card title={t('kbs.card.title')}><Spinner label={t('common.loading')} className="py-4" /></Card>;
  if (list.isError) {
    return (
      <Card title={t('kbs.card.title')}>
        <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => list.refetch()}>{t('common.retry')}</Button>}>
          {list.error.message}
        </Alert>
      </Card>
    );
  }
  const items = list.data.items;
  const isTest = settings.data.settings.provider === 'TEST';

  return (
    <Card title={t('kbs.card.title')} description={isTest ? t('kbs.card.testDescription') : t('kbs.card.description')} actions={isTest ? <Badge tone="warning">{t('kbs.card.testBadge')}</Badge> : undefined}>
      {items.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('kbs.card.empty')}</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {items.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <Link to={`/kbs/bildirimler/${row.id}`} className="font-semibold text-ink hover:underline">
                  {t(`kbs.kind.${row.kind}`, row.kind)} · {row.guestName}
                </Link>
                <span className="block text-xs text-ink-muted">
                  {t('kbs.card.roomLine', { room: kbsRoomText(row), time: formatDateTime(row.createdAt) })}
                  {row.state === 'FAILED' && row.lastMessage ? ` · ${row.lastMessage}` : ''}
                </span>
              </span>
              <Badge tone={kbsStateTone(row.state)}>{t(`kbs.state.${row.state}`, row.state)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
