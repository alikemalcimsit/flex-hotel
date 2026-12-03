import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { formatDay, timeshareKeys } from '../../lib/timeshare.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { PointsBookingDialog } from './PointsBookingDialog.jsx';
import { OwnerLink, Tag, TimeshareGuard } from './TimeshareShared.jsx';

const STATUS_LABEL_KEYS = Object.freeze({ ACTIVE: 'timeshare.points.active', CANCELLED: 'timeshare.points.cancelled', ALL: 'timeshare.common.all' });

/**
 * Puanlı konaklamalar (modül 66, puan / kulüp modu): malik, daire, tarih, harcanan / iade edilen puan, rezervasyon. Yeni
 * konaklama ve iptal (ayardaki gün kuralına göre iade) buradan ya da malik kartından.
 */
export function PointsPage() {
  const t = useT();
  const can = useCan();
  const [status, setStatus] = useState('ACTIVE');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: timeshareKeys.bookings(status), queryFn: () => api(withQuery('/timeshare/points/bookings', { status: status === 'ALL' ? undefined : status })) });
  const statusOptions = Object.entries(STATUS_LABEL_KEYS).map(([value, key]) => ({ value, label: t(key) }));
  const columns = [
    { key: 'owner', header: t('timeshare.common.owner'), render: (row) => <OwnerLink id={row.ownerId}>{row.owner} ({row.ownerNo})</OwnerLink> },
    { key: 'unit', header: t('timeshare.common.unit'), render: (row) => row.unit ?? '—' },
    { key: 'dates', header: t('timeshare.common.date'), render: (row) => <span className="whitespace-nowrap">{formatDay(row.checkIn)} – {formatDay(row.checkOut)}</span> },
    { key: 'points', header: t('timeshare.common.points'), className: 'text-right', render: (row) => <span>{row.points}{row.status === 'CANCELLED' && <span className="block text-xs text-ink-muted">{t('timeshare.points.refund', { points: row.refundedPoints })}</span>}</span> },
    { key: 'status', header: t('timeshare.common.status'), render: (row) => <Tag tone={row.status === 'ACTIVE' ? 'success' : 'neutral'}>{row.status === 'ACTIVE' ? row.confirmationCode : t('timeshare.points.cancelled')}</Tag> },
    { key: 'actions', header: '', className: 'text-right', render: (row) => (row.status === 'ACTIVE' && can(PERMISSIONS.TIMESHARE_OPERATE) ? <CancelBookingButton id={row.id} /> : null) },
  ];
  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('timeshare.points.title')}
          description={t('timeshare.points.description')}
          actions={can(PERMISSIONS.TIMESHARE_OPERATE) ? <Button icon="plus" onClick={() => setCreating(true)}>{t('timeshare.common.pointsBooking')}</Button> : null}
        />
        <div className="rounded-card bg-surface p-5 shadow-card">
          <ChoiceChips label={t('timeshare.common.show')} options={statusOptions} value={status} onChange={setStatus} />
        </div>
        <DataTable columns={columns} rows={list.data ?? []} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle={t('timeshare.points.empty')} />
      </div>
      {creating && <PointsBookingDialog onClose={() => setCreating(false)} />}
    </TimeshareGuard>
  );
}

/** Puanlı konaklamayı iptal et (gerekçeli onay). @param {{ id: string }} props */
export function CancelBookingButton({ id }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: () => apiPost(`/timeshare/points/bookings/${id}/cancel`, { reason: 'Malik vazgeçti' }),
    onSuccess: (booking) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(booking.refundedPoints ? t('timeshare.points.cancelledRefunded', { points: booking.refundedPoints }) : t('timeshare.points.cancelledNoRefund'));
      setOpen(false);
    },
    onError: (error) => toastError(error.message),
  });
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{t('timeshare.points.cancel')}</Button>
      <ConfirmDialog
        open={open}
        title={t('timeshare.points.confirmTitle')}
        message={t('timeshare.points.confirmMessage')}
        confirmLabel={t('timeshare.points.cancel')}
        confirmIcon="close"
        isPending={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
