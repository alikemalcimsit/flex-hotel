import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_ACTION_LABELS, DEVICE_COMMAND_STATUSES, DEVICE_COMMAND_STATUS_LABELS } from '@hotelos/hotel-contracts';
import { Badge, Button, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { DEVICE_PAGE_SIZE, commandRoomText, commandTone, deviceKeys } from '../../lib/devices.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';
import { CommandDetailDialog, CommandNoteDialog } from './CommandDialogs.jsx';

const VIEW_OPTIONS = [
  { value: 'open', label: 'Açık olanlar' },
  { value: 'all', label: 'Hepsi' },
];
const STATUS_OPTIONS = [{ value: '', label: 'Hepsi' }, ...DEVICE_COMMAND_STATUSES.map((value) => ({ value, label: DEVICE_COMMAND_STATUS_LABELS[value] }))];

/**
 * Komutlar (modül 62): kart kodla / iptal, hat aç / kapat, uyandırma… kuyruğu. Açık olanlar (sırada, cihazda, yapılamadı)
 * varsayılan; satır ayrıntısında durum geçmişi. `devices.operate`: tekrar dene (yapılamadı), elle yapıldı, iptal.
 * Zildeki "elle yapılmalı" uyarısı `?komut=` ile ayrıntıyı açar.
 */
export function CommandsPage() {
  const can = useCan();
  const canOperate = can(PERMISSIONS.DEVICES_OPERATE);
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState('open');
  const [status, setStatus] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [page, setPage] = useState(1);
  const [note, setNote] = useState(/** @type {{ kind: 'manual' | 'cancel', command: any } | null} */ (null));
  useEffect(() => setPage(1), [view, status, deviceId]);
  const detailId = params.get('komut');

  const filters = { open: view === 'open' && !status ? 'true' : undefined, status: status || undefined, deviceId: deviceId || undefined, page, pageSize: DEVICE_PAGE_SIZE };
  const list = useQuery({ queryKey: deviceKeys.commands(filters), queryFn: () => api(withQuery('/devices/commands', filters)), placeholderData: keepPreviousData });
  const devices = useQuery({ queryKey: deviceKeys.list, queryFn: () => api('/devices') });
  const retry = useMutation({
    mutationFn: (command) => apiPost(`/devices/commands/${command.id}/retry`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess('Komut yeniden sıraya alındı');
    },
  });

  const columns = [
    { key: 'createdAt', header: 'Zaman', className: 'whitespace-nowrap text-xs', render: (row) => <button type="button" className="font-semibold text-ink hover:underline" onClick={() => setParams({ komut: row.id })}>{formatDateTime(row.createdAt)}</button> },
    { key: 'action', header: 'İşlem', render: (row) => <span className="block"><span className="block font-semibold text-ink">{DEVICE_ACTION_LABELS[row.action] ?? row.action}{row.keyCount ? ` · ${row.keyCount} kart` : ''}</span><span className="block text-xs text-ink-muted">{row.deviceName}</span></span> },
    { key: 'room', header: 'Oda', className: 'whitespace-nowrap tabular-nums', render: commandRoomText },
    {
      key: 'reservation',
      header: 'Rezervasyon',
      className: 'whitespace-nowrap',
      render: (row) => (row.confirmationCode ? <Link to={`/rezervasyonlar/${row.reservationId}`} className="font-mono text-xs font-semibold text-ink hover:underline">{row.confirmationCode}</Link> : '—'),
    },
    { key: 'status', header: 'Durum', render: (row) => <Badge tone={commandTone(row.status)}>{DEVICE_COMMAND_STATUS_LABELS[row.status] ?? row.status}</Badge> },
    { key: 'attempts', header: 'Deneme', className: 'text-right tabular-nums', render: (row) => row.attempts },
    { key: 'message', header: 'Sonuç', className: 'max-w-xs text-xs text-ink-soft', render: (row) => row.errorMessage ?? row.result?.message ?? row.resolvedNote ?? '—' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Select label="Görünüm" name="device-view" options={VIEW_OPTIONS} value={view} onChange={(event) => setView(event.target.value)} disabled={Boolean(status)} className="w-full sm:w-40" />
        <Select label="Durum" name="device-status" options={STATUS_OPTIONS} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-44" />
        <Select
          label="Cihaz"
          name="device-filter"
          options={[{ value: '', label: 'Hepsi' }, ...(devices.data?.items ?? []).map((device) => ({ value: device.id, label: device.name }))]}
          value={deviceId}
          onChange={(event) => setDeviceId(event.target.value)}
          className="w-full sm:w-52"
        />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={view === 'open' && !status ? 'Açık komut yok' : 'Komut yok'}
        emptyHint={view === 'open' && !status ? 'Sırada ya da yapılamayan kart / hat işi kalmadı.' : 'Süzgeçlere uyan komut bulunamadı.'}
        rowActions={(row) => (
          <div className="flex justify-end gap-1">
            {canOperate && row.status === 'FAILED' && (
              <Button size="sm" variant="ghost" icon="refresh" onClick={() => retry.mutate(row)} disabled={retry.isPending}>
                Tekrar dene
              </Button>
            )}
            {canOperate && ['PENDING', 'FAILED'].includes(row.status) && (
              <>
                <Button size="sm" variant="ghost" icon="check" onClick={() => setNote({ kind: 'manual', command: row })}>
                  Elle yapıldı
                </Button>
                <Button size="sm" variant="ghost" icon="close" onClick={() => setNote({ kind: 'cancel', command: row })}>
                  İptal
                </Button>
              </>
            )}
          </div>
        )}
      />
      {retry.isError && <p className="text-sm font-semibold text-danger-ink">{retry.error.message}</p>}
      {note && <CommandNoteDialog kind={note.kind} command={note.command} onClose={() => setNote(null)} />}
      {detailId && <CommandDetailDialog commandId={detailId} onClose={() => setParams({})} />}
    </div>
  );
}
