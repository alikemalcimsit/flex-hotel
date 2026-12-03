import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost, api } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { SWAP_TONES, formatDay, swapKindLabel, swapStatusLabel, timeshareKeys, weekText } from '../../lib/timeshare.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerLink, Tag, TimeshareGuard } from './TimeshareShared.jsx';

const STATUS_LABEL_KEYS = Object.freeze({ OPEN: 'timeshare.swaps.open', APPROVED: 'timeshare.swaps.approved', REJECTED: 'timeshare.swaps.rejected', ALL: 'timeshare.common.all' });

/** @param {any} side */
const sideText = (side) => (side ? `${weekText(side.unit, side.weekNumber)}${side.checkIn ? ` (${formatDay(side.checkIn)})` : ''}` : '—');

/**
 * Takas talepleri (modül 66, tesis içi): malikle (karşı malik kabul eder → yönetim onaylar) ya da otelin boş haftasıyla
 * (yönetim onaylar). Onayda rezervasyonlar tek seferde değişir. Talep malik kartındaki haftadan açılır.
 */
export function SwapsPage() {
  const t = useT();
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
  const statusOptions = Object.entries(STATUS_LABEL_KEYS).map(([value, key]) => ({ value, label: t(key) }));
  const columns = [
    { key: 'year', header: t('timeshare.common.year'), render: (row) => row.year },
    { key: 'kind', header: t('timeshare.common.kind'), render: (row) => swapKindLabel(row.kind) },
    {
      key: 'requester',
      header: t('timeshare.swaps.requester'),
      render: (row) => (row.requester ? <span><OwnerLink id={row.requester.ownerId}>{row.requester.owner}</OwnerLink><span className="block text-xs text-ink-muted">{sideText(row.requester)}</span></span> : '—'),
    },
    {
      key: 'other',
      header: t('timeshare.swaps.other'),
      render: (row) =>
        row.kind === 'OWNER' && row.counterpart ? (
          <span><OwnerLink id={row.counterpart.ownerId}>{row.counterpart.owner}</OwnerLink><span className="block text-xs text-ink-muted">{sideText(row.counterpart)}</span></span>
        ) : (
          <span>{t('timeshare.swaps.hotel', { week: row.target ? `${weekText(row.target.unit, row.target.weekNumber)}${row.target.checkIn ? ` (${formatDay(row.target.checkIn)})` : ''}` : '—' })}</span>
        ),
    },
    { key: 'status', header: t('timeshare.common.status'), render: (row) => <span><Tag tone={SWAP_TONES[row.status]}>{swapStatusLabel(row.status)}</Tag>{row.reason && <span className="block text-xs text-ink-muted">{row.reason}</span>}</span> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) => (
        <div className="flex flex-wrap justify-end gap-2">
          {row.status === 'PENDING_OWNER' && can(PERMISSIONS.TIMESHARE_OPERATE) && (
            <>
              <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'accept' })}>{t('timeshare.swaps.accepted')}</Button>
              <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'decline' })}>{t('timeshare.swaps.declined')}</Button>
            </>
          )}
          {row.status === 'PENDING_APPROVAL' && can(PERMISSIONS.TIMESHARE_MANAGE) && <Button size="sm" icon="check" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'approve' })}>{t('timeshare.swaps.approve')}</Button>}
          {row.open && can(PERMISSIONS.TIMESHARE_MANAGE) && <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'reject' })}>{t('timeshare.swaps.reject')}</Button>}
          {row.open && can(PERMISSIONS.TIMESHARE_OPERATE) && <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: row.id, verb: 'cancel' })}>{t('timeshare.common.cancel')}</Button>}
        </div>
      ),
    },
  ];
  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={t('timeshare.swaps.title')} description={t('timeshare.swaps.description')} />
        <div className="rounded-card bg-surface p-5 shadow-card">
          <ChoiceChips label={t('timeshare.common.show')} options={statusOptions} value={status} onChange={setStatus} />
        </div>
        <DataTable columns={columns} rows={list.data ?? []} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle={t('timeshare.swaps.empty')} />
      </div>
    </TimeshareGuard>
  );
}
