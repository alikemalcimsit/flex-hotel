import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_COMMAND_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Button, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { DEVICE_PAGE_SIZE, commandRoomText, commandTone, deviceKeys } from '../../lib/devices.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';
import { CommandDetailDialog, CommandNoteDialog } from './CommandDialogs.jsx';


/**
 * Komutlar (modül 62): kart kodla / iptal, hat aç / kapat, uyandırma… kuyruğu. Açık olanlar (sırada, cihazda, yapılamadı)
 * varsayılan; satır ayrıntısında durum geçmişi. `devices.operate`: tekrar dene (yapılamadı), elle yapıldı, iptal.
 * Zildeki "elle yapılmalı" uyarısı `?komut=` ile ayrıntıyı açar.
 */
export function CommandsPage() {
  const t = useT();
  const viewOptions = [
    { value: 'open', label: t('devices.commands.viewOpen') },
    { value: 'all', label: t('devices.common.all') },
  ];
  const statusOptions = [{ value: '', label: t('devices.common.all') }, ...DEVICE_COMMAND_STATUSES.map((value) => ({ value, label: t(`devices.commandStatus.${value}`) }))];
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
      toastSuccess(t('devices.commands.requeued'));
    },
  });

  const columns = [
    { key: 'createdAt', header: t('devices.common.time'), className: 'whitespace-nowrap text-xs', render: (row) => <button type="button" className="font-semibold text-ink hover:underline" onClick={() => setParams({ komut: row.id })}>{formatDateTime(row.createdAt)}</button> },
    { key: 'action', header: t('devices.commands.action'), render: (row) => <span className="block"><span className="block font-semibold text-ink">{t(`devices.action.${row.action}`, row.action)}{row.keyCount ? t('devices.common.keyCountSuffix', { count: row.keyCount }) : ''}</span><span className="block text-xs text-ink-muted">{row.deviceName}</span></span> },
    { key: 'room', header: t('devices.common.room'), className: 'whitespace-nowrap tabular-nums', render: commandRoomText },
    {
      key: 'reservation',
      header: t('devices.common.reservation'),
      className: 'whitespace-nowrap',
      render: (row) => (row.confirmationCode ? <Link to={`/rezervasyonlar/${row.reservationId}`} className="font-mono text-xs font-semibold text-ink hover:underline">{row.confirmationCode}</Link> : '—'),
    },
    { key: 'status', header: t('devices.common.status'), render: (row) => <Badge tone={commandTone(row.status)}>{t(`devices.commandStatus.${row.status}`, row.status)}</Badge> },
    { key: 'attempts', header: t('devices.common.attempts'), className: 'text-right tabular-nums', render: (row) => row.attempts },
    { key: 'message', header: t('devices.common.result'), className: 'max-w-xs text-xs text-ink-soft', render: (row) => row.errorMessage ?? row.result?.message ?? row.resolvedNote ?? '—' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Select label={t('devices.commands.view')} name="device-view" options={viewOptions} value={view} onChange={(event) => setView(event.target.value)} disabled={Boolean(status)} className="w-full sm:w-40" />
        <Select label={t('devices.common.status')} name="device-status" options={statusOptions} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-44" />
        <Select
          label={t('devices.commands.device')}
          name="device-filter"
          options={[{ value: '', label: t('devices.common.all') }, ...(devices.data?.items ?? []).map((device) => ({ value: device.id, label: device.name }))]}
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
        emptyTitle={view === 'open' && !status ? t('devices.commands.emptyOpenTitle') : t('devices.commands.emptyTitle')}
        emptyHint={view === 'open' && !status ? t('devices.commands.emptyOpenHint') : t('devices.commands.emptyHint')}
        rowActions={(row) => (
          <div className="flex justify-end gap-1">
            {canOperate && row.status === 'FAILED' && (
              <Button size="sm" variant="ghost" icon="refresh" onClick={() => retry.mutate(row)} disabled={retry.isPending}>
                {t('common.retry')}
              </Button>
            )}
            {canOperate && ['PENDING', 'FAILED'].includes(row.status) && (
              <>
                <Button size="sm" variant="ghost" icon="check" onClick={() => setNote({ kind: 'manual', command: row })}>
                  {t('devices.commands.manual')}
                </Button>
                <Button size="sm" variant="ghost" icon="close" onClick={() => setNote({ kind: 'cancel', command: row })}>
                  {t('devices.commands.cancel')}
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
