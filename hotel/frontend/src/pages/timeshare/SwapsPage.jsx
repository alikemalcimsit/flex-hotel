import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { apiPost, api } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { SWAP_TONES, formatDay, swapKindLabel, swapStatusLabel, timeshareKeys, weekText } from '../../lib/timeshare.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerLink, Tag, TimeshareGuard } from './TimeshareShared.jsx';

const STATUS_OPTIONS = [
  { value: 'OPEN', label: 'Açık' },
  { value: 'APPROVED', label: 'Onaylanan' },
  { value: 'REJECTED', label: 'Reddedilen' },
  { value: 'ALL', label: 'Tümü' },
];

/** @param {any} side */
const sideText = (side) => (side ? `${weekText(side.unit, side.weekNumber)}${side.checkIn ? ` (${formatDay(side.checkIn)})` : ''}` : '—');

/**
 * Takas talepleri (modül 66, tesis içi): malikle (karşı malik kabul eder → yönetim onaylar) ya da otelin boş haftasıyla
 * (yönetim onaylar). Onayda rezervasyonlar tek seferde değişir. Talep malik kartındaki haftadan açılır.
 */
export function SwapsPage() {
  const can = useCan();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('OPEN');
  const list = useQuery({ queryKey: timeshareKeys.swaps(status), queryFn: () => api(`/timeshare/swaps?status=${status}`) });
  const act = useMutation({
    mutationFn: ({ id, verb }) => apiPost(`/timeshare/swaps/${id}/${verb}`, verb === 'accept' || verb === 'approve' ? {} : { reason: null }),
    onSuccess: (swap) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(swapStatusLabel(swap.status));
    },
    onError: (error) => toastError(error.message),
  });
  const columns = [
    { key: 'year', header: 'Yıl', render: (row) => row.year },
    { key: 'kind', header: 'Tür', render: (row) => swapKindLabel(row.kind) },
    {
      key: 'requester',
      header: 'İsteyen',
      render: (row) => (row.requester ? <span><OwnerLink id={row.requester.ownerId}>{row.requester.owner}</OwnerLink><span className="block text-xs text-ink-muted">{sideText(row.requester)}</span></span> : '—'),
    },
    {
      key: 'other',
      header: 'Karşılığı',
      render: (row) =>
        row.kind === 'OWNER' && row.counterpart ? (
          <span><OwnerLink id={row.counterpart.ownerId}>{row.counterpart.owner}</OwnerLink><span className="block text-xs text-ink-muted">{sideText(row.counterpart)}</span></span>
        ) : (
          <span>Otel: {row.target ? `${weekText(row.target.unit, row.target.weekNumber)}${row.target.checkIn ? ` (${formatDay(row.target.checkIn)})` : ''}` : '—'}</span>
        ),
    },
    { key: 'status', header: 'Durum', render: (row) => <span><Tag tone={SWAP_TONES[row.status]}>{swapStatusLabel(row.status)}</Tag>{row.reason && <span className="block text-xs text-ink-muted">{row.reason}</span>}</span> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) => (
        <div className="flex flex-wrap justify-end gap-2">
          {row.status === 'PENDING_OWNER' && can(PERMISSIONS.TIMESHARE_OPERATE) && (
            <>
              <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'accept' })}>Karşı malik kabul etti</Button>
              <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'decline' })}>Kabul etmedi</Button>
            </>
          )}
          {row.status === 'PENDING_APPROVAL' && can(PERMISSIONS.TIMESHARE_MANAGE) && <Button size="sm" icon="check" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'approve' })}>Onayla</Button>}
          {row.open && can(PERMISSIONS.TIMESHARE_MANAGE) && <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'reject' })}>Reddet</Button>}
          {row.open && can(PERMISSIONS.TIMESHARE_OPERATE) && <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'cancel' })}>Vazgeç</Button>}
        </div>
      ),
    },
  ];
  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title="Takas talepleri" description="Yalnız tesis içi takas. Malikle takasta önce karşı malikin kabulü, sonra yönetim onayı; otelin boş haftasıyla takasta yalnız yönetim onayı. Yeni talep: Malikler → malik kartı → Haftalar → Takas iste." />
        <div className="rounded-card bg-surface p-5 shadow-card">
          <ChoiceChips label="Göster" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
        </div>
        <DataTable columns={columns} rows={list.data ?? []} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle="Bu süzgeçte takas talebi yok" />
      </div>
    </TimeshareGuard>
  );
}
