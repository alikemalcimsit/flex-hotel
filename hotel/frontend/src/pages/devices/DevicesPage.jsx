import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost } from '../../lib/api.js';
import { deviceKeys, connectionTone, providerTone } from '../../lib/devices.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';
import { DeviceDialog } from './DeviceDialog.jsx';

/**
 * Cihazlar (modül 62): otelin kilit sistemi, santrali, POS cihazı. Kart başına sistem ve durumu ("doküman bekliyor" dahil),
 * bağlantı durumu, köprü, sıradaki / yapılamayan komut sayısı. `devices.manage`: ekle, düzenle, sil, bağlantıyı test et.
 */
export function DevicesPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.DEVICES_MANAGE);
  const [editing, setEditing] = useState(/** @type {any} */ (null));
  const [removing, setRemoving] = useState(/** @type {any} */ (null));
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: deviceKeys.list, queryFn: () => api('/devices') });
  const bridges = useQuery({ queryKey: deviceKeys.bridges, queryFn: () => api('/devices/bridges') });
  const remove = useMutation({
    mutationFn: (device) => apiDelete(`/devices/items/${device.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(t('devices.list.deleted'));
      setRemoving(null);
    },
  });
  if (!list.data) return <QueryFallback query={list} errorTitle={t('devices.list.loadFailed')} />;
  const { items, providers, secretKeyConfigured } = list.data;

  return (
    <div className="flex flex-col gap-4">
      {!secretKeyConfigured && (
        <Alert tone="warning" title={t('devices.common.noSecretTitle')}>
          {t('devices.list.noSecretBody')}
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">{t('devices.list.intro')}</p>
        {canManage && (
          <Button icon="plus" onClick={() => setEditing({})}>
            {t('devices.list.new')}
          </Button>
        )}
      </div>
      {items.length === 0 ? (
        <EmptyState icon="key" title={t('devices.list.emptyTitle')} description={t('devices.list.emptyDescription')} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((device) => (
            <DeviceCard key={device.id} device={device} canManage={canManage} onEdit={() => setEditing(device)} onRemove={() => setRemoving(device)} />
          ))}
        </div>
      )}
      {editing && <DeviceDialog device={editing.id ? editing : null} providers={providers} bridges={bridges.data?.items ?? []} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        title={t('devices.list.deleteTitle')}
        message={removing ? t('devices.list.deleteMessage', { name: removing.name }) : ''}
        onConfirm={() => remove.mutate(removing)}
        onClose={() => setRemoving(null)}
        isPending={remove.isPending}
        error={remove.error}
      />
    </div>
  );
}

/** @param {{ device: any, canManage: boolean, onEdit: () => void, onRemove: () => void }} props */
function DeviceCard({ device, canManage, onEdit, onRemove }) {
  const t = useT();
  const queryClient = useQueryClient();
  const test = useMutation({
    mutationFn: () => apiPost(`/devices/items/${device.id}/test`, {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: deviceKeys.all }),
  });
  const result = test.data;
  return (
    <Card
      title={device.name}
      description={`${t(`devices.category.${device.category}`, device.category)} · ${device.providerLabel}`}
      actions={<Badge tone={device.isEnabled ? 'success' : 'neutral'}>{device.isEnabled ? t('devices.list.on') : t('devices.list.off')}</Badge>}
    >
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge tone={providerTone(device.providerStatus)}>{t(`devices.providerStatus.${device.providerStatus}`, device.providerStatus)}</Badge>
          <Badge tone={connectionTone(device.status)}>{t(`devices.status.${device.status}`, device.status)}</Badge>
          <Badge tone="neutral">{device.bridgeName ? t('devices.list.bridge', { name: device.bridgeName }) : device.runsInCloud ? t('devices.list.cloud') : t('devices.list.noBridge')}</Badge>
        </div>
        {device.statusMessage && (
          <p className="text-xs text-ink-soft">
            {device.statusMessage}
            {device.statusAt ? ` · ${formatDateTime(device.statusAt)}` : ''}
          </p>
        )}
        <p className="text-xs text-ink-muted">
          {device.failedCommands
            ? t('devices.list.queuedFailed', { count: device.openCommands, failed: device.failedCommands })
            : t('devices.list.queued', { count: device.openCommands })}
        </p>
        {test.isSuccess && (
          <Alert tone={result.finished ? (result.command.status === 'DONE' ? 'success' : 'danger') : 'info'} title={result.finished ? (result.command.status === 'DONE' ? t('devices.list.testOk') : t('devices.list.testFail')) : t('devices.list.testWaiting')}>
            {result.finished ? (result.command.result?.message ?? result.command.errorMessage) : t('devices.list.testSent')}
          </Alert>
        )}
        {test.isError && <Alert tone="danger" title={t('devices.common.testFailed')}>{test.error.message}</Alert>}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon="zap" onClick={() => test.mutate()} disabled={test.isPending || device.providerStatus === 'DOCS_PENDING'}>
              {test.isPending ? t('devices.list.testing') : t('devices.list.test')}
            </Button>
            <Button size="sm" variant="outline" icon="pencil" onClick={onEdit}>
              {t('devices.list.edit')}
            </Button>
            <Button size="sm" variant="dangerSoft" icon="trash" onClick={onRemove}>
              {t('devices.list.delete')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
