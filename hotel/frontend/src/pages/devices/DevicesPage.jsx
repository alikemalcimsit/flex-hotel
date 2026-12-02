import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_CATEGORY_LABELS, DEVICE_PROVIDER_STATUS_LABELS, DEVICE_STATUS_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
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
      toastSuccess('Cihaz silindi');
      setRemoving(null);
    },
  });
  if (!list.data) return <QueryFallback query={list} errorTitle="Cihazlar yüklenemedi" />;
  const { items, providers, secretKeyConfigured } = list.data;

  return (
    <div className="flex flex-col gap-4">
      {!secretKeyConfigured && (
        <Alert tone="warning" title="Sunucuda şifreleme anahtarı yok">
          Santral şifresi gibi sırlar saklanamaz; sistem yöneticisi sunucuya şifreleme anahtarını tanımlamalı.
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">Her türden (kilit, santral, POS) tek açık cihaz olur. Test cihazları donanım olmadan bütün akışı dener.</p>
        {canManage && (
          <Button icon="plus" onClick={() => setEditing({})}>
            Yeni cihaz
          </Button>
        )}
      </div>
      {items.length === 0 ? (
        <EmptyState icon="key" title="Henüz cihaz yok" description="Kilit sistemini ve santrali ekleyin; otelin ağındaki sistemler için önce Köprüler sekmesinden bir köprü tanımlayın." />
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
        title="Cihazı sil"
        message={removing ? `${removing.name} silinsin mi? Sıradaki komutları iptal olur; geçmiş komutlar kalır.` : ''}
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
  const queryClient = useQueryClient();
  const test = useMutation({
    mutationFn: () => apiPost(`/devices/items/${device.id}/test`, {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: deviceKeys.all }),
  });
  const result = test.data;
  return (
    <Card
      title={device.name}
      description={`${DEVICE_CATEGORY_LABELS[device.category]} · ${device.providerLabel}`}
      actions={<Badge tone={device.isEnabled ? 'success' : 'neutral'}>{device.isEnabled ? 'Açık' : 'Kapalı'}</Badge>}
    >
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge tone={providerTone(device.providerStatus)}>{DEVICE_PROVIDER_STATUS_LABELS[device.providerStatus]}</Badge>
          <Badge tone={connectionTone(device.status)}>{DEVICE_STATUS_LABELS[device.status] ?? device.status}</Badge>
          <Badge tone="neutral">{device.bridgeName ? `Köprü: ${device.bridgeName}` : device.runsInCloud ? 'Köprüsüz (sunucuda)' : 'Köprü seçilmedi'}</Badge>
        </div>
        {device.statusMessage && (
          <p className="text-xs text-ink-soft">
            {device.statusMessage}
            {device.statusAt ? ` · ${formatDateTime(device.statusAt)}` : ''}
          </p>
        )}
        <p className="text-xs text-ink-muted">
          Sırada {device.openCommands} komut{device.failedCommands ? ` · ${device.failedCommands} yapılamadı (Komutlar sekmesi)` : ''}
        </p>
        {test.isSuccess && (
          <Alert tone={result.finished ? (result.command.status === 'DONE' ? 'success' : 'danger') : 'info'} title={result.finished ? (result.command.status === 'DONE' ? 'Bağlantı başarılı' : 'Bağlanılamadı') : 'Sonuç bekleniyor'}>
            {result.finished ? (result.command.result?.message ?? result.command.errorMessage) : 'Deneme köprüye gönderildi; köprü bağlıysa birkaç saniye içinde sonuç burada ve Komutlar sekmesinde görünür.'}
          </Alert>
        )}
        {test.isError && <Alert tone="danger" title="Denenemedi">{test.error.message}</Alert>}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon="zap" onClick={() => test.mutate()} disabled={test.isPending || device.providerStatus === 'DOCS_PENDING'}>
              {test.isPending ? 'Deneniyor…' : 'Bağlantıyı test et'}
            </Button>
            <Button size="sm" variant="outline" icon="pencil" onClick={onEdit}>
              Düzenle
            </Button>
            <Button size="sm" variant="dangerSoft" icon="trash" onClick={onRemove}>
              Sil
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
