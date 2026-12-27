import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Spinner } from '@hotelos/ui';
import { MAX_ROOM_SHARERS } from '@hotelos/hotel-contracts';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { reservationKeys } from '../../lib/reservations.js';
import { toastSuccess } from '../../store/toast.js';
import { RESERVATION_STATUS_TONES, statusLabel } from './reservationTheme.js';
import { ShareRoomDialog } from './ShareRoomDialog.jsx';

const OPEN_STATUSES = new Set(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

/**
 * Oda paylaşımı (paket C): odadaki diğer misafirler, yeni oda arkadaşı ekleme ve paylaşımdan ayırma.
 *
 * Herkesin rezervasyonu, tarihi ve hesabı ayrıdır; burada yalnız aynı odada kaldıkları görülür.
 *
 * @param {{ reservation: any, canManage: boolean, onChanged: () => void }} props
 */
export function RoomShareCard({ reservation, canManage, onChanged }) {
  const t = useT();
  const [dialog, setDialog] = useState(null);
  const isOpen = OPEN_STATUSES.has(reservation.status);
  const query = useQuery({ queryKey: reservationKeys.share(reservation.id), queryFn: () => api(`/reservations/${reservation.id}/share`) });

  const leave = useMutation({
    mutationFn: () => apiPost(`/reservations/${reservation.id}/share/leave`, { expectedUpdatedAt: reservation.updatedAt }),
    onSuccess: () => {
      setDialog(null);
      toastSuccess(t('stay.share.left', { name: reservation.guest.name }));
      onChanged();
    },
  });

  const members = query.data?.members ?? [];
  const openMembers = members.filter((member) => OPEN_STATUSES.has(member.status));
  // Kapanmış ve hiç paylaşılmamış rezervasyonda kartın söyleyeceği bir şey yok.
  if (query.data && members.length === 0 && !(isOpen && canManage)) return null;

  const canAdd = isOpen && canManage && openMembers.length + 1 < MAX_ROOM_SHARERS;
  const inHouse = reservation.status === 'CHECKED_IN';
  return (
    <Card
      title={t('stay.share.title')}
      description={members.length === 0 ? t('stay.share.empty') : undefined}
      actions={
        query.data && canAdd ? (
          <Button size="sm" variant="outline" icon="plus" onClick={() => setDialog('add')}>
            {t(openMembers.length ? 'stay.share.addAnother' : 'stay.share.add')}
          </Button>
        ) : undefined
      }
    >
      {query.isPending && <Spinner className="py-4" />}
      {query.isError && (
        <Alert tone="danger" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {query.data?.lostRoommate && isOpen && (
        <Alert tone="warning" title={t('stay.share.lostTitle')} className="mb-3">
          {t('stay.share.lostBody', { total: formatMoney(reservation.totalPrice, reservation.currency) })}
        </Alert>
      )}
      {members.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
              <span className="flex min-w-0 flex-col">
                <Link to={`/rezervasyonlar/${member.id}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">
                  {member.guestName}
                </Link>
                <span className="text-xs text-ink-muted">
                  <span className="font-mono">{member.confirmationCode}</span> · {formatDate(member.checkIn)} – {formatDate(member.checkOut)}
                </span>
              </span>
              <Badge tone={RESERVATION_STATUS_TONES[member.status]}>{statusLabel(member.status)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {openMembers.length > 0 && isOpen && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <span className="text-xs text-ink-muted">{t('stay.share.separateAccounts')}</span>
          {canManage &&
            (inHouse ? (
              <span className="text-xs text-ink-muted">{t('stay.share.leaveInHouse')}</span>
            ) : (
              <Button size="sm" variant="outline" icon="logout" onClick={() => setDialog('leave')}>
                {t('stay.share.leave')}
              </Button>
            ))}
        </div>
      )}

      {dialog === 'add' && (
        <ShareRoomDialog
          reservation={reservation}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setDialog(null);
            toastSuccess(message);
            onChanged();
          }}
          onStale={onChanged}
        />
      )}
      <ConfirmDialog
        open={dialog === 'leave'}
        title={t('stay.share.leaveTitle')}
        message={t('stay.share.leaveMessage', { name: reservation.guest.name })}
        confirmLabel={t('stay.share.leave')}
        confirmVariant="primary"
        confirmIcon="logout"
        isPending={leave.isPending}
        error={leave.error}
        onConfirm={() => leave.mutate()}
        onClose={() => {
          setDialog(null);
          leave.reset();
        }}
      />
    </Card>
  );
}
