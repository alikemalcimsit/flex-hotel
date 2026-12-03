import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { formatDay, timeshareKeys } from '../../lib/timeshare.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { PointsBookingDialog } from './PointsBookingDialog.jsx';
import { OwnerLink, Tag, TimeshareGuard } from './TimeshareShared.jsx';

const STATUS_OPTIONS = [{ value: 'ACTIVE', label: 'Geçerli' }, { value: 'CANCELLED', label: 'İptal' }, { value: 'ALL', label: 'Tümü' }];

/**
 * Puanlı konaklamalar (modül 66, puan / kulüp modu): malik, daire, tarih, harcanan / iade edilen puan, rezervasyon. Yeni
 * konaklama ve iptal (ayardaki gün kuralına göre iade) buradan ya da malik kartından.
 */
export function PointsPage() {
  const can = useCan();
  const [status, setStatus] = useState('ACTIVE');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: timeshareKeys.bookings(status), queryFn: () => api(withQuery('/timeshare/points/bookings', { status: status === 'ALL' ? undefined : status })) });
  const columns = [
    { key: 'owner', header: 'Malik', render: (row) => <OwnerLink id={row.ownerId}>{row.owner} ({row.ownerNo})</OwnerLink> },
    { key: 'unit', header: 'Daire', render: (row) => row.unit ?? '—' },
    { key: 'dates', header: 'Tarih', render: (row) => <span className="whitespace-nowrap">{formatDay(row.checkIn)} – {formatDay(row.checkOut)}</span> },
    { key: 'points', header: 'Puan', className: 'text-right', render: (row) => <span>{row.points}{row.status === 'CANCELLED' && <span className="block text-xs text-ink-muted">iade {row.refundedPoints}</span>}</span> },
    { key: 'status', header: 'Durum', render: (row) => <Tag tone={row.status === 'ACTIVE' ? 'success' : 'neutral'}>{row.status === 'ACTIVE' ? row.confirmationCode : 'İptal'}</Tag> },
    { key: 'actions', header: '', className: 'text-right', render: (row) => (row.status === 'ACTIVE' && can(PERMISSIONS.TIMESHARE_OPERATE) ? <CancelBookingButton id={row.id} /> : null) },
  ];
  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Puanlı konaklamalar"
          description="Puan / kulüp modunda malik boş bir daireyi puanla ayırır: bedel gece gece sezon × daire tipi puanıdır (Devremülk ayarı → Puan tablosu). İptalde girişe ayardaki günden fazla varsa puan iade edilir."
          actions={can(PERMISSIONS.TIMESHARE_OPERATE) ? <Button icon="plus" onClick={() => setCreating(true)}>Puanla konaklama</Button> : null}
        />
        <div className="rounded-card bg-surface p-5 shadow-card">
          <ChoiceChips label="Göster" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
        </div>
        <DataTable columns={columns} rows={list.data ?? []} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle="Bu süzgeçte puanlı konaklama yok" />
      </div>
      {creating && <PointsBookingDialog onClose={() => setCreating(false)} />}
    </TimeshareGuard>
  );
}

/** Puanlı konaklamayı iptal et (gerekçeli onay). @param {{ id: string }} props */
export function CancelBookingButton({ id }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: () => apiPost(`/timeshare/points/bookings/${id}/cancel`, { reason: 'Malik vazgeçti' }),
    onSuccess: (booking) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(booking.refundedPoints ? `İptal edildi, ${booking.refundedPoints} puan iade` : 'İptal edildi; girişe az kaldığı için puan iade edilmedi');
      setOpen(false);
    },
    onError: (error) => toastError(error.message),
  });
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>İptal et</Button>
      <ConfirmDialog
        open={open}
        title="Puanlı konaklama iptal edilsin mi?"
        message="Rezervasyon iptal edilir. Girişe ayardaki günden fazla varsa harcanan puan aynı yıllara iade edilir; yoksa puan yanar."
        confirmLabel="İptal et"
        confirmIcon="close"
        isPending={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
