import { useInfiniteQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { SECURITY_EVENT_GROUP_KEYS } from '@hotelos/hotel-contracts';
import { Button, Card, EmptyState, Icon, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { securityKeys } from '../../lib/security.js';
import { describeSecurityEvent } from '../../lib/securityEvents.js';
import { SECURITY_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';

const TONES = Object.freeze({
  neutral: 'bg-surface-muted text-ink-soft',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-sec-strong',
});
const GROUP_PARAM = 'tur';

/** Ayarlar › Güvenlik olayları (modül 71): kim girdi, kimin yetkisi değişti, ne indirildi, destek ne yaptı. */
export function SecurityEventsTab() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const requested = params.get(GROUP_PARAM) ?? '';
  const group = SECURITY_EVENT_GROUP_KEYS.includes(requested) ? requested : '';
  useLiveChannel(SECURITY_CHANNEL, { queryKeys: [securityKeys.events] });

  const query = useInfiniteQuery({
    queryKey: [...securityKeys.events, group],
    queryFn: ({ pageParam }) => api(withQuery('/security/events', { group: group || undefined, cursor: pageParam })),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Card title={t('settings.events.title')} description={t('settings.events.description')}>
      <Select
        label={t('settings.events.filter')}
        name="security-event-group"
        value={group}
        className="sm:max-w-72"
        options={[{ value: '', label: t('settings.events.group.ALL') }, ...SECURITY_EVENT_GROUP_KEYS.map((key) => ({ value: key, label: t(`settings.events.group.${key}`) }))]}
        onChange={(event) => setParams(event.target.value ? { [GROUP_PARAM]: event.target.value } : {}, { replace: true })}
      />
      <div className="mt-6">
        {!query.data ? (
          <QueryFallback query={query} errorTitle={t('settings.events.loadFailed')} />
        ) : items.length === 0 ? (
          <EmptyState icon="lock" title={t('settings.events.empty')} />
        ) : (
          <ol className="divide-y divide-line">
            {items.map((event) => {
              const { title, icon, tone } = describeSecurityEvent(t, event);
              const device = event.device && [event.device.name ?? t('auth.sessions.unknownDevice'), event.device.ip].filter(Boolean).join(' · ');
              return (
                <li key={event.id} className="flex items-start gap-3.5 py-3.5 first:pt-0 last:pb-0">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-control ${TONES[tone]}`}>
                    <Icon name={icon} className="size-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{title}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">{[formatDateTime(event.at), device].filter(Boolean).join(' · ')}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {query.hasNextPage && (
        <Button variant="outline" size="sm" className="mt-5" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          {query.isFetchingNextPage ? t('common.loading') : t('settings.events.more')}
        </Button>
      )}
    </Card>
  );
}
