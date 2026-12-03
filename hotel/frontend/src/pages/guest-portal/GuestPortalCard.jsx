import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ONLINE_CHECKIN_STATUS_TONES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { guestPortalKeys, useGuestPortalLive } from '../../lib/guestPortal.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { qrSvg } from '../../lib/qr.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OnlineCheckinDialog } from './OnlineCheckinDialog.jsx';

/**
 * Rezervasyonun misafir portalı (modül 53): bağlantı (kopyala, QR, yenile, iptal), davet ve online check-in'in
 * durumu. Rezervasyon ayrıntısında görünür (`guest_portal.view`).
 *
 * @param {{ reservationId: string }} props
 */
export function GuestPortalCard({ reservationId }) {
  const t = useT();
  useGuestPortalLive();
  const queryClient = useQueryClient();
  const can = useCan();
  const canManage = can(PERMISSIONS.GUEST_PORTAL_MANAGE);
  const [showQr, setShowQr] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const link = useQuery({ queryKey: guestPortalKeys.link(reservationId), queryFn: () => api(`/guest-portal/links/${reservationId}`) });
  const online = useQuery({ queryKey: guestPortalKeys.byReservation(reservationId), queryFn: () => api(`/guest-portal/online-checkins/by-reservation/${reservationId}`) });
  const data = link.data;
  const url = data?.link ? (data.link.url ?? `${window.location.origin}${data.link.path}`) : null;
  const qr = useMemo(() => (url && showQr ? qrSvg(url, { title: t('guestPortal.card.qrTitle') }) : ''), [url, showQr, t]);
  const refresh = (next) => {
    queryClient.setQueryData(guestPortalKeys.link(reservationId), next);
    queryClient.invalidateQueries({ queryKey: guestPortalKeys.link(reservationId) });
  };
  const action = useMutation({
    mutationFn: (kind) =>
      kind === 'revoke' ? apiDelete(`/guest-portal/links/${reservationId}`) : apiPost(kind === 'invite' ? `/guest-portal/links/${reservationId}/invite` : `/guest-portal/links/${reservationId}`, {}),
    onSuccess: (next, kind) => {
      refresh(next);
      setConfirm(null);
      if (kind === 'invite') {
        const { queued, skipped } = next.result;
        if (queued > 0) {
          toastSuccess(skipped ? t('guestPortal.card.inviteQueuedSkipped', { count: queued, skipped }) : t('guestPortal.card.inviteQueued', { count: queued }));
        } else toastError(t('guestPortal.card.inviteFailed', { reason: skipped ?? t('guestPortal.card.noOpenChannel') }));
      } else toastSuccess(kind === 'revoke' ? t('guestPortal.card.revoked') : t('guestPortal.card.issued'));
    },
    onError: (error) => toastError(error.message),
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess(t('guestPortal.card.copied'));
    } catch {
      toastError(t('guestPortal.card.copyFailed'));
    }
  };

  if (link.isPending) return <Card title={t('guestPortal.card.title')}><Spinner label={t('common.loading')} className="py-6" /></Card>;
  if (link.isError) {
    return (
      <Card title={t('guestPortal.card.title')}>
        <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => link.refetch()}>{t('common.retry')}</Button>}>
          {link.error.message}
        </Alert>
      </Card>
    );
  }
  const checkin = online.data?.onlineCheckin ?? null;

  return (
    <Card
      title={t('guestPortal.card.title')}
      description={t('guestPortal.card.description')}
      actions={checkin ? <Badge tone={ONLINE_CHECKIN_STATUS_TONES[checkin.status]}>{t(`guestPortal.status.${checkin.status}`)}</Badge> : null}
    >
      <div className="flex flex-col gap-3 text-sm">
        {!data.enabled && <Alert tone="info">{t('guestPortal.card.disabled')}</Alert>}
        {data.enabled && !data.open && <p className="text-ink-muted">{data.closedReason}.</p>}
        {data.enabled && data.open && (
          <>
            {data.link ? (
              <div className="flex flex-col gap-2">
                <code className="break-all rounded-item bg-surface-muted px-3 py-2 text-xs">{url}</code>
                <p className="text-xs text-ink-muted">
                  {t('guestPortal.card.issuedMeta', { date: formatDateTime(data.link.createdAt), user: data.link.createdBy })}
                  {data.link.invitedAt ? t('guestPortal.card.invitedAt', { date: formatDateTime(data.link.invitedAt) }) : t('guestPortal.card.notInvited')}
                  {data.link.lastUsedAt ? t('guestPortal.card.lastUsed', { date: formatDateTime(data.link.lastUsedAt) }) : ''}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" icon="clipboard" onClick={copy}>
                    {t('guestPortal.card.copy')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" icon="maximize" onClick={() => setShowQr((value) => !value)}>
                    {showQr ? t('guestPortal.card.hideQr') : t('guestPortal.card.showQr')}
                  </Button>
                  {canManage && (
                    <>
                      <Button type="button" size="sm" icon="send" onClick={() => action.mutate('invite')} disabled={action.isPending || !data.hasContact}>
                        {t('guestPortal.card.sendInvite')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" icon="refresh" onClick={() => setConfirm('renew')} disabled={action.isPending}>
                        {t('guestPortal.card.renew')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" icon="close" onClick={() => setConfirm('revoke')} disabled={action.isPending}>
                        {t('guestPortal.card.revoke')}
                      </Button>
                    </>
                  )}
                </div>
                {!data.hasContact && canManage && <p className="text-xs text-warning-ink">{t('guestPortal.card.noContact')}</p>}
                {showQr && <div className="size-48 rounded-item border border-line bg-white p-1" dangerouslySetInnerHTML={{ __html: qr }} />}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink-muted">{t('guestPortal.card.noLink')}</span>
                {canManage && (
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" icon="link" onClick={() => action.mutate('issue')} disabled={action.isPending}>
                      {t('guestPortal.card.issue')}
                    </Button>
                    <Button type="button" size="sm" icon="send" onClick={() => action.mutate('invite')} disabled={action.isPending || !data.hasContact}>
                      {t('guestPortal.card.sendInvite')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        {checkin && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <span>
              {t('guestPortal.card.checkinSummary', { people: checkin.people, photos: checkin.photoCount, date: formatDateTime(checkin.submittedAt) })}
            </span>
            <Button type="button" size="sm" variant={checkin.status === 'SUBMITTED' ? 'primary' : 'outline'} icon="eye" onClick={() => setReviewing(true)}>
              {checkin.status === 'SUBMITTED' ? t('guestPortal.card.review') : t('guestPortal.card.view')}
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === 'revoke' ? t('guestPortal.card.revokeTitle') : t('guestPortal.card.renewTitle')}
        message={confirm === 'revoke' ? t('guestPortal.card.revokeMessage') : t('guestPortal.card.renewMessage')}
        confirmLabel={confirm === 'revoke' ? t('guestPortal.card.revoke') : t('guestPortal.card.renew')}
        isPending={action.isPending}
        onConfirm={() => action.mutate(confirm === 'revoke' ? 'revoke' : 'issue')}
        onClose={() => setConfirm(null)}
      />
      {reviewing && checkin && <OnlineCheckinDialog onlineCheckinId={checkin.id} onClose={() => setReviewing(false)} />}
    </Card>
  );
}
