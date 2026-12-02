import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_BRIDGE_STATUS_LABELS, deviceBridgeCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { api, apiPost } from '../../lib/api.js';
import { connectionTone, deviceKeys } from '../../lib/devices.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { BridgeTokenDialog } from './BridgeTokenDialog.jsx';

/**
 * Köprüler (modül 62): otelin yerel ağındaki bilgisayarda çalışan donanım köprüsü. Durum (çevrim içi: son 90 sn'de haber
 * verdi), son görülme, bilgisayar adı, sürüm, cihaz sayısı. `devices.manage`: yeni köprü (anahtar bir kez gösterilir),
 * anahtarı yenile, iptal et.
 */
export function BridgesPage() {
  const can = useCan();
  const canManage = can(PERMISSIONS.DEVICES_MANAGE);
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState(/** @type {{ name: string, token: string } | null} */ (null));
  const [confirm, setConfirm] = useState(/** @type {{ kind: 'rotate' | 'revoke', bridge: any } | null} */ (null));
  const list = useQuery({ queryKey: deviceKeys.bridges, queryFn: () => api('/devices/bridges') });
  const act = useMutation({
    mutationFn: ({ kind, bridge }) => apiPost(`/devices/bridges/${bridge.id}/${kind}`, {}),
    onSuccess: (result, { kind }) => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      setConfirm(null);
      if (kind === 'rotate') setRevealed({ name: result.bridge.name, token: result.token });
    },
  });

  const columns = [
    { key: 'name', header: 'Köprü', render: (row) => <span className="font-semibold text-ink">{row.name}</span> },
    { key: 'status', header: 'Durum', render: (row) => <Badge tone={connectionTone(row.status)}>{DEVICE_BRIDGE_STATUS_LABELS[row.status] ?? row.status}</Badge> },
    { key: 'lastSeenAt', header: 'Son görülme', className: 'whitespace-nowrap text-xs', render: (row) => (row.lastSeenAt ? formatDateTime(row.lastSeenAt) : '—') },
    { key: 'host', header: 'Bilgisayar', className: 'text-xs', render: (row) => [row.hostname, row.lastIp].filter(Boolean).join(' · ') || '—' },
    { key: 'version', header: 'Sürüm', className: 'text-xs tabular-nums', render: (row) => row.version ?? '—' },
    { key: 'devices', header: 'Cihaz', className: 'text-right tabular-nums', render: (row) => row.devices ?? 0 },
    { key: 'prefix', header: 'Anahtar', className: 'font-mono text-xs', render: (row) => `fdb_${row.tokenPrefix}_…` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info" title="Köprü nedir?">
        Kilit sunucusu ve santral otelin kendi ağındadır; internetten erişilemez. Resepsiyondaki (ya da sistem odasındaki) bir bilgisayarda çalışan köprü
        buluta dışarı doğru bağlanır, kart / hat komutlarını alır ve otelin ağındaki sisteme iletir. Güvenlik duvarında kapı açmak gerekmez. Kurulum adımları
        Kılavuz → Donanım bölümünde.
      </Alert>
      {canManage && (
        <div>
          <Button icon="plus" onClick={() => setCreating(true)}>
            Yeni köprü
          </Button>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={list.data?.items}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        emptyTitle="Köprü yok"
        emptyHint="Otelin ağındaki kilit / santral için bir köprü tanımlayın. Yalnız Test cihazları köprüsüz çalışır."
        rowActions={
          canManage
            ? (row) =>
                row.status === 'REVOKED' ? null : (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon="refresh" onClick={() => setConfirm({ kind: 'rotate', bridge: row })}>
                      Anahtarı yenile
                    </Button>
                    <Button size="sm" variant="ghost" icon="lock" onClick={() => setConfirm({ kind: 'revoke', bridge: row })}>
                      İptal et
                    </Button>
                  </div>
                )
            : undefined
        }
      />
      {creating && <CreateBridgeDialog onClose={() => setCreating(false)} onCreated={(result) => { setCreating(false); setRevealed({ name: result.bridge.name, token: result.token }); }} />}
      {revealed && <BridgeTokenDialog name={revealed.name} token={revealed.token} onClose={() => setRevealed(null)} />}
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.kind === 'rotate' ? 'Anahtarı yenile' : 'Köprüyü iptal et'}
        message={
          confirm?.kind === 'rotate'
            ? `${confirm.bridge.name} için yeni anahtar üretilir; eski anahtar hemen geçersiz olur. Köprünün bilgisayarında anahtarı değiştirmeniz gerekir.`
            : `${confirm?.bridge.name ?? ''} iptal edilsin mi? Anahtarı geçersiz olur, komut alamaz. Cihazlarını başka köprüye atayın.`
        }
        confirmLabel={confirm?.kind === 'rotate' ? 'Yenile' : 'İptal et'}
        confirmVariant={confirm?.kind === 'rotate' ? 'primary' : 'danger'}
        confirmIcon={confirm?.kind === 'rotate' ? 'refresh' : 'lock'}
        onConfirm={() => act.mutate(confirm)}
        onClose={() => setConfirm(null)}
        isPending={act.isPending}
        error={act.error}
      />
    </div>
  );
}

/** @param {{ onClose: () => void, onCreated: (result: { bridge: any, token: string }) => void }} props */
function CreateBridgeDialog({ onClose, onCreated }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const create = useMutation({
    mutationFn: (body) => apiPost('/devices/bridges', body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      onCreated(result);
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(deviceBridgeCreateSchema, { name });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    create.mutate(checked.data);
  }
  return (
    <Modal
      open
      title="Yeni köprü"
      onClose={create.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={create.isPending}>
            Vazgeç
          </Button>
          <Button type="submit" form="bridge-form" icon="check" disabled={create.isPending}>
            {create.isPending ? 'Oluşturuluyor…' : 'Oluştur'}
          </Button>
        </>
      }
    >
      <form id="bridge-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        {create.isError && <Alert tone="danger" title="Oluşturulmadı">{create.error.message}</Alert>}
        <Input label="Köprü adı" name="bridge-name" value={name} onChange={(event) => setName(event.target.value)} error={errors.name} placeholder="ör. Resepsiyon PC" maxLength={80} />
        <p className="text-xs text-ink-muted">Oluşunca anahtar bir kez gösterilir; köprünün çalışacağı bilgisayara girilir.</p>
      </form>
    </Modal>
  );
}
