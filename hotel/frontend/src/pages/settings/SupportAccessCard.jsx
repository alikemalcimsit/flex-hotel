import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { SUPPORT_ACCESS_HOURS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { supportKeys, useIsSupportSession } from '../../lib/supportAccess.js';
import { SUPPORT_STATE_TONES } from '../../lib/supportSession.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { SupportAccessLog } from './SupportAccessLog.jsx';

const DONE_MESSAGES = Object.freeze({ approve: 'settings.support.approved', deny: 'settings.support.denied', end: 'settings.support.ended' });

/**
 * Ayarlar › Güvenlik › Destek erişimi (modül 71): FlexAI ekibinin istekleri, onay / ret / kesme ve geçmiş. Onayda şifre
 * yeniden sorulur (`lib/api.js` kendisi açar).
 */
export function SupportAccessCard() {
  const t = useT();
  const queryClient = useQueryClient();
  const isSupport = useIsSupportSession();
  const canDecide = useCan()(PERMISSIONS.USERS_MANAGE) && !isSupport;
  const [approving, setApproving] = useState(null);
  const [logOf, setLogOf] = useState(null);

  const query = useInfiniteQuery({
    queryKey: supportKeys.history,
    queryFn: ({ pageParam }) => api(withQuery('/security/support-access', { cursor: pageParam })),
    initialPageParam: undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const decide = useMutation({
    mutationFn: ({ id, action }) => apiPost(`/security/support-access/${id}/${action}`, {}),
    onSuccess: (_access, { action }) => {
      toastSuccess(t(DONE_MESSAGES[action]));
      setApproving(null);
    },
    onError: (error) => {
      setApproving(null);
      toastError(error.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: supportKeys.all }),
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Card title={t('settings.support.title')} description={t('settings.support.description', { hours: SUPPORT_ACCESS_HOURS })}>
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
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('settings.support.empty')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((access) => (
            <li key={access.id} className="flex flex-wrap items-start gap-x-5 gap-y-3 py-4 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                  {access.supportName}
                  <Badge tone={SUPPORT_STATE_TONES[access.state]}>{t(`settings.support.state.${access.state}`)}</Badge>
                </p>
                <p className="mt-1 break-words text-sm text-ink-soft">{access.reason}</p>
                <p className="mt-1.5 text-xs text-ink-muted">{timesText(t, access)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canDecide && access.state === 'PENDING' && (
                  <>
                    <Button size="sm" icon="check" disabled={decide.isPending} onClick={() => setApproving(access)}>
                      {t('settings.support.approve')}
                    </Button>
                    <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: access.id, action: 'deny' })}>
                      {t('settings.support.deny')}
                    </Button>
                  </>
                )}
                {canDecide && access.state === 'ACTIVE' && (
                  <Button size="sm" variant="dangerSoft" icon="close" disabled={decide.isPending} onClick={() => decide.mutate({ id: access.id, action: 'end' })}>
                    {t('settings.support.end')}
                  </Button>
                )}
                {access.views > 0 && (
                  <Button size="sm" variant="outline" icon="list" onClick={() => setLogOf(access)}>
                    {t('settings.support.showLog')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button variant="outline" size="sm" className="mt-4" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          {query.isFetchingNextPage ? t('common.loading') : t('settings.support.more')}
        </Button>
      )}
      <ConfirmDialog
        open={approving !== null}
        title={t('settings.support.approveTitle')}
        message={t('settings.support.approveText', { name: approving?.supportName ?? '', hours: SUPPORT_ACCESS_HOURS })}
        confirmLabel={t('settings.support.approve')}
        confirmVariant="primary"
        confirmIcon="check"
        isPending={decide.isPending}
        onConfirm={() => decide.mutate({ id: approving.id, action: 'approve' })}
        onClose={() => setApproving(null)}
      />
      {logOf && <SupportAccessLog access={logOf} onClose={() => setLogOf(null)} />}
    </Card>
  );
}

/** Kaydın zaman satırı: ne zaman istendi, kim ne zaman karar verdi, ne zaman bitti. */
function timesText(t, access) {
  const parts = [t('settings.support.requestedAt', { date: formatDateTime(access.requestedAt) })];
  if (access.decidedAt) parts.push(t(access.state === 'DENIED' ? 'settings.support.deniedBy' : 'settings.support.approvedBy', { name: access.decidedBy, date: formatDateTime(access.decidedAt) }));
  if (access.state === 'ACTIVE') parts.push(t('settings.support.until', { date: formatDateTime(access.expiresAt) }));
  if (access.state === 'EXPIRED') parts.push(t('settings.support.expiredAt', { date: formatDateTime(access.expiresAt) }));
  if (access.state === 'ENDED') parts.push(t('settings.support.endedBy', { name: access.endedBy, date: formatDateTime(access.closedAt) }));
  return parts.join(' · ');
}
