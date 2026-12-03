import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WEBHOOK_DELIVERY_STATUSES, WEBHOOK_EVENTS, WEBHOOK_MAX_ATTEMPTS, WEBHOOK_TEST_EVENT } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Select, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { DELIVERY_STATUS_TONES, durationText, integrationKeys, useIntegrationTime } from '../../lib/integrations.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const PAGE_SIZE = 50;
const LIVE_REFRESH_MS = 15_000;
/** @param {(key: string, fallbackOrVars?: any, vars?: any) => string} t @param {string} type */
const eventLabel = (t, type) => (type === WEBHOOK_TEST_EVENT ? t('integrations.deliveries.testEvent') : t(`integrations.event.${type}`, type));

/**
 * Webhook teslimat logu (modül 61): en yeni önce, imleçle "daha fazla". Süzgeç: uygulama, abonelik (adresten
 * gelinirse), durum, olay. Satıra basınca gövde, denemeler ve alıcının cevabının başı; bitmiş teslimat yeniden
 * gönderilebilir. 30 gün saklanır. Sırada / yeniden denenecek kayıt varken liste kendini tazeler.
 */
export function DeliveriesTab() {
  const t = useT();
  const statusOptions = [{ value: '', label: t('integrations.deliveries.allStatuses') }, ...WEBHOOK_DELIVERY_STATUSES.map((value) => ({ value, label: t(`integrations.deliveryStatus.${value}`) }))];
  const eventOptions = [{ value: '', label: t('integrations.deliveries.allEvents') }, ...[...WEBHOOK_EVENTS, WEBHOOK_TEST_EVENT].map((value) => ({ value, label: eventLabel(t, value) }))];
  const [params, setParams] = useSearchParams();
  const formatTime = useIntegrationTime();
  const [openId, setOpenId] = useState(null);
  const filters = {
    clientId: params.get('clientId') ?? '',
    subscriptionId: params.get('subscriptionId') ?? '',
    status: params.get('status') ?? '',
    eventType: params.get('eventType') ?? '',
  };
  const setFilter = (key) => (event) => {
    const next = new URLSearchParams(params);
    if (event.target.value) next.set(key, event.target.value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const clients = useQuery({ queryKey: integrationKeys.clients(), queryFn: () => api('/integrations/clients') });

  const list = useInfiniteQuery({
    queryKey: integrationKeys.deliveries(filters),
    queryFn: ({ pageParam }) =>
      api(
        withQuery('/integrations/deliveries', {
          clientId: filters.clientId || undefined,
          subscriptionId: filters.subscriptionId || undefined,
          status: filters.status || undefined,
          eventType: filters.eventType || undefined,
          cursor: pageParam || undefined,
          limit: PAGE_SIZE,
        }),
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (query) => {
      const items = query.state.data?.pages.flatMap((page) => page.items) ?? [];
      return items.some((item) => ['PENDING', 'SENDING', 'RETRYING'].includes(item.status)) ? LIVE_REFRESH_MS : false;
    },
  });

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const clientOptions = [{ value: '', label: t('integrations.deliveries.allClients') }, ...(clients.data ?? []).map((client) => ({ value: client.id, label: client.name }))];
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2 sm:grid-cols-3">
        <Select label={t('integrations.deliveries.client')} name="delivery-client" value={filters.clientId} onChange={setFilter('clientId')} options={clientOptions} />
        <Select label={t('integrations.deliveries.status')} name="delivery-status" value={filters.status} onChange={setFilter('status')} options={statusOptions} />
        <Select label={t('integrations.deliveries.event')} name="delivery-event" value={filters.eventType} onChange={setFilter('eventType')} options={eventOptions} />
      </div>
      {filters.subscriptionId && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <Badge tone="info">{t('integrations.deliveries.singleSubscription')}</Badge>
          <Button variant="ghost" size="sm" icon="close" onClick={() => setFilter('subscriptionId')({ target: { value: '' } })}>{t('integrations.deliveries.clearFilter')}</Button>
        </div>
      )}

      {list.isPending || list.isError ? (
        <QueryFallback query={list} errorTitle={t('integrations.deliveries.loadFailed')} />
      ) : items.length === 0 ? (
        <div className="rounded-card bg-surface p-8 text-center shadow-card">
          <p className="font-semibold text-ink">{filtered ? t('integrations.deliveries.emptyFilteredTitle') : t('integrations.deliveries.emptyTitle')}</p>
          <p className="mt-1 text-sm text-ink-muted">{filtered ? t('integrations.deliveries.emptyFilteredHint') : t('integrations.deliveries.emptyHint')}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-card bg-surface shadow-card">
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => setOpenId(item.id)} className="flex w-full flex-col gap-1 px-5 py-3 text-left hover:bg-black/[0.02] sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs text-ink-muted">{formatTime(item.createdAt)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">{eventLabel(t, item.eventType)}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {item.clientName} · {item.url}
                    </span>
                    {item.error && <span className="block text-xs text-danger-ink [overflow-wrap:anywhere]">{item.error}</span>}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                    {t('integrations.deliveries.attempts', { attempts: item.attempts, max: WEBHOOK_MAX_ATTEMPTS })}{item.responseStatus ? ` · ${item.responseStatus}` : ''} · {durationText(item.durationMs)}
                  </span>
                  <Badge tone={DELIVERY_STATUS_TONES[item.status]}>{t(`integrations.deliveryStatus.${item.status}`, item.status)}</Badge>
                </button>
              </li>
            ))}
          </ul>
          {list.hasNextPage && (
            <div className="border-t border-line p-3 text-center">
              <Button variant="outline" size="sm" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                {list.isFetchingNextPage ? t('common.loading') : t('common.loadMore')}
              </Button>
            </div>
          )}
        </div>
      )}
      {openId && <DeliveryDialog deliveryId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

/**
 * Teslimat ayrıntısı: giden gövde (imzalı JSON), deneme dökümü, alıcının son cevabının başı; yeniden gönder.
 * @param {{ deliveryId: string, onClose: () => void }} props
 */
function DeliveryDialog({ deliveryId, onClose }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const formatTime = useIntegrationTime();
  const query = useQuery({ queryKey: integrationKeys.delivery(deliveryId), queryFn: () => api(`/integrations/deliveries/${deliveryId}`) });
  const redeliver = useMutation({
    mutationFn: () => apiPost(`/integrations/deliveries/${deliveryId}/redeliver`, {}),
    onSuccess: (delivery) => {
      queryClient.setQueryData(integrationKeys.delivery(deliveryId), delivery);
      queryClient.invalidateQueries({ queryKey: ['integrations', 'deliveries'] });
      toastSuccess(t('integrations.deliveries.requeued'));
    },
    onError: (error) => toastError(error.message),
  });
  const delivery = query.data;
  const finished = delivery && ['SUCCEEDED', 'FAILED'].includes(delivery.status);
  return (
    <Modal
      open
      size="lg"
      title={t('integrations.deliveries.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
          {can(PERMISSIONS.INTEGRATIONS_MANAGE) && (
            <Button icon="send" onClick={() => redeliver.mutate()} disabled={!finished || redeliver.isPending}>
              {redeliver.isPending ? t('integrations.deliveries.requeuing') : t('integrations.deliveries.redeliver')}
            </Button>
          )}
        </>
      }
    >
      {query.isPending ? (
        <div className="flex justify-center py-8"><Spinner /></div>
      ) : query.isError ? (
        <Alert tone="danger" title={t('integrations.common.loadFailed')}>{query.error.message}</Alert>
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={DELIVERY_STATUS_TONES[delivery.status]}>{t(`integrations.deliveryStatus.${delivery.status}`, delivery.status)}</Badge>
            <span className="font-semibold text-ink">{eventLabel(t, delivery.eventType)}</span>
            <span className="text-ink-muted">{delivery.clientName}</span>
          </div>
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-ink-muted">{t('integrations.deliveries.url')}</dt>
            <dd className="text-ink [overflow-wrap:anywhere]">{delivery.url}</dd>
            <dt className="text-ink-muted">{t('integrations.deliveries.eventId')}</dt>
            <dd className="font-mono text-ink [overflow-wrap:anywhere]">{delivery.eventId}</dd>
            <dt className="text-ink-muted">{t('integrations.deliveries.deliveryId')}</dt>
            <dd className="font-mono text-ink [overflow-wrap:anywhere]">{delivery.id}</dd>
            <dt className="text-ink-muted">{t('integrations.deliveries.created')}</dt>
            <dd className="text-ink">{formatTime(delivery.createdAt)}</dd>
            {delivery.deliveredAt && (
              <>
                <dt className="text-ink-muted">{t('integrations.deliveries.delivered')}</dt>
                <dd className="text-ink">{formatTime(delivery.deliveredAt)}</dd>
              </>
            )}
            {delivery.nextAttemptAt && (
              <>
                <dt className="text-ink-muted">{t('integrations.deliveries.nextAttempt')}</dt>
                <dd className="text-ink">{formatTime(delivery.nextAttemptAt)}</dd>
              </>
            )}
          </dl>
          {delivery.attemptLog.length > 0 && (
            <div>
              <h3 className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('integrations.deliveries.attemptLog')}</h3>
              <ol className="flex flex-col gap-1 text-xs">
                {delivery.attemptLog.map((entry, index) => (
                  <li key={`${entry.at}-${index}`} className="flex flex-wrap gap-2">
                    <span className="text-ink-muted">{formatTime(entry.at)}</span>
                    <span className="text-ink">{entry.note ?? (entry.status ? `HTTP ${entry.status}` : t('integrations.deliveries.noConnection'))}</span>
                    {entry.durationMs !== null && entry.durationMs !== undefined && <span className="text-ink-muted">{durationText(entry.durationMs)}</span>}
                    {entry.error && <span className="text-danger-ink [overflow-wrap:anywhere]">{entry.error}</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div>
            <h3 className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('integrations.deliveries.payload')}</h3>
            <pre className="max-h-64 overflow-auto rounded-control bg-surface-muted p-3 font-mono text-xs text-ink">{JSON.stringify(delivery.payload, null, 2)}</pre>
          </div>
          {delivery.responseBody && (
            <div>
              <h3 className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('integrations.deliveries.response')}</h3>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-control bg-surface-muted p-3 font-mono text-xs text-ink [overflow-wrap:anywhere]">{delivery.responseBody}</pre>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
