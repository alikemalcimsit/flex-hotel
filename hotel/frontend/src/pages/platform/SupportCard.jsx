import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { SUPPORT_ACCESS_HOURS, SUPPORT_REASON_MAX_LENGTH, SUPPORT_REQUEST_TTL_HOURS, supportAccessRequestSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Textarea } from '@hotelos/ui';
import { useI18n } from '../../i18n/index.jsx';
import { withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { platformApi, platformPost } from '../../lib/platformApi.js';
import { SUPPORT_STATE_TONES, writeSupportSession } from '../../lib/supportSession.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Otelin kararı beklenirken ya da erişim sürerken durum bu aralıkla yoklanır (platformun canlı kanalı yok). */
const OPEN_REFRESH_MS = 10_000;
const isOpen = (access) => access.state === 'PENDING' || access.state === 'ACTIVE';

/** Kapanan erişimi kim kapattı: otel kestiyse ya da reddettiyse destek kişisi nedenini burada görür. */
function closedByText(t, access) {
  if (access.state === 'DENIED') return t('settings.support.deniedBy', { name: access.decidedBy, date: formatDateTime(access.decidedAt) });
  if (access.state === 'ENDED') return t('settings.support.endedBy', { name: access.endedBy, date: formatDateTime(access.closedAt) });
  return null;
}

/**
 * Platform › otel › Destek erişimi (modül 71): sebep yazıp istek açma, otelin kararını bekleme, onaylanınca paneli açma. Panel
 * aynı sekmede destek oturumuyla açılır; bitince bu sayfaya dönülür.
 * @param {{ hotelId: string }} props
 */
export function SupportCard({ hotelId }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const queryKey = ['platform', 'support-access', hotelId];
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => platformApi(withQuery(`/platform/hotels/${hotelId}/support-access`, { cursor: pageParam })),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: ({ state }) => (state.data?.pages[0].items.some(isOpen) ? OPEN_REFRESH_MS : false),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const request = useMutation({
    mutationFn: (values) => platformPost(`/platform/hotels/${hotelId}/support-access`, values),
    onSuccess: () => {
      setReason('');
      toastSuccess(t('platform.support.requested'));
    },
    onError: (failure) => setError(failure.fields?.reason ?? failure.message),
    onSettled: refresh,
  });
  const close = useMutation({
    mutationFn: (access) => platformPost(`/platform/support-access/${access.id}/close`, {}),
    onSuccess: (access) => toastSuccess(t(access.state === 'CANCELLED' ? 'platform.support.cancelled' : 'platform.support.closed')),
    onError: (failure) => toastError(failure.message),
    onSettled: refresh,
  });
  const open = useMutation({
    mutationFn: (access) => platformPost(`/platform/support-access/${access.id}/open`, {}),
    onSuccess: (session) => {
      writeSupportSession(sessionStorage, { ...session, user: { ...session.user, locale } });
      // Tam sayfa açılış: platformun belleği ile otelin verisi karışmaz.
      window.location.assign('/');
    },
    onError: (failure) => {
      toastError(failure.message);
      refresh();
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(supportAccessRequestSchema, { reason });
    if (result.ok) request.mutate(result.data);
    else setError(result.errors.reason);
  }

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const mine = items.find((access) => access.mine && isOpen(access));
  const past = items.filter((access) => access !== mine);

  return (
    <Card title={t('platform.support.title')} description={t('platform.support.description', { hours: SUPPORT_ACCESS_HOURS })}>
      {query.isError ? (
        <Alert
          tone="danger"
          title={t('settings.support.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      ) : query.isPending ? (
        <p className="text-sm text-ink-muted">{t('common.loading')}</p>
      ) : (
        <div className="flex flex-col gap-7">
          {mine ? (
            <Alert
              tone={mine.state === 'ACTIVE' ? 'success' : 'info'}
              title={mine.state === 'ACTIVE' ? t('platform.support.activeTitle', { date: formatDateTime(mine.expiresAt) }) : t('platform.support.pendingTitle')}
            >
              <p>{mine.state === 'ACTIVE' ? t('platform.support.activeText') : t('platform.support.pendingText', { hours: SUPPORT_REQUEST_TTL_HOURS })}</p>
              <p className="mt-2 break-words font-semibold">{mine.reason}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                {mine.state === 'ACTIVE' && (
                  <Button size="sm" icon="eye" disabled={open.isPending || open.isSuccess} onClick={() => open.mutate(mine)}>
                    {open.isPending || open.isSuccess ? t('platform.support.opening') : t('platform.support.open')}
                  </Button>
                )}
                <Button size="sm" variant="outline" disabled={close.isPending} onClick={() => close.mutate(mine)}>
                  {t(mine.state === 'ACTIVE' ? 'platform.support.close' : 'platform.support.cancel')}
                </Button>
              </div>
            </Alert>
          ) : (
            <form onSubmit={handleSubmit} className="flex max-w-2xl flex-col gap-4">
              <Textarea
                label={t('platform.support.reason')}
                name="support-reason"
                rows={3}
                maxLength={SUPPORT_REASON_MAX_LENGTH}
                placeholder={t('platform.support.reasonPlaceholder')}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError('');
                }}
                error={error}
              />
              <Button type="submit" icon="send" className="self-start" disabled={request.isPending}>
                {request.isPending ? t('platform.support.requesting') : t('platform.support.request')}
              </Button>
            </form>
          )}
          {past.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-ink">{t('platform.support.history')}</h3>
              <ul className="mt-2 divide-y divide-line">
                {past.map((access) => (
                  <li key={access.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
                    <span className="tabular-nums text-ink-muted">{formatDateTime(access.requestedAt)}</span>
                    <span className="font-semibold text-ink">{access.supportName}</span>
                    <span className="min-w-0 flex-1 basis-52 break-words text-ink-soft">
                      {access.reason}
                      {closedByText(t, access) && <span className="mt-0.5 block text-xs text-ink-muted">{closedByText(t, access)}</span>}
                    </span>
                    <Badge tone={SUPPORT_STATE_TONES[access.state]}>{t(`settings.support.state.${access.state}`)}</Badge>
                  </li>
                ))}
              </ul>
              {query.hasNextPage && (
                <Button variant="outline" size="sm" className="mt-3" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
                  {query.isFetchingNextPage ? t('common.loading') : t('settings.support.more')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
