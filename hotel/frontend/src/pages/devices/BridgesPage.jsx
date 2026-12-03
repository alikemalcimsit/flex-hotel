import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { deviceBridgeCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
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
  const t = useT();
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
    { key: 'name', header: t('devices.bridges.device'), render: (row) => <span className="font-semibold text-ink">{row.name}</span> },
    { key: 'status', header: t('devices.common.status'), render: (row) => <Badge tone={connectionTone(row.status)}>{t(`devices.bridgeStatus.${row.status}`, row.status)}</Badge> },
    { key: 'lastSeenAt', header: t('devices.bridges.lastSeen'), className: 'whitespace-nowrap text-xs', render: (row) => (row.lastSeenAt ? formatDateTime(row.lastSeenAt) : '—') },
    { key: 'host', header: t('devices.bridges.host'), className: 'text-xs', render: (row) => [row.hostname, row.lastIp].filter(Boolean).join(' · ') || '—' },
    { key: 'version', header: t('devices.bridges.version'), className: 'text-xs tabular-nums', render: (row) => row.version ?? '—' },
    { key: 'devices', header: t('devices.bridges.devices'), className: 'text-right tabular-nums', render: (row) => row.devices ?? 0 },
    { key: 'prefix', header: t('devices.bridges.key'), className: 'font-mono text-xs', render: (row) => `fdb_${row.tokenPrefix}_…` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info" title={t('devices.bridges.whatTitle')}>
        {t('devices.bridges.whatBody')}
      </Alert>
      {canManage && (
        <div>
          <Button icon="plus" onClick={() => setCreating(true)}>
            {t('devices.bridges.new')}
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
        emptyTitle={t('devices.bridges.emptyTitle')}
        emptyHint={t('devices.bridges.emptyHint')}
        rowActions={
          canManage
            ? (row) =>
                row.status === 'REVOKED' ? null : (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon="refresh" onClick={() => setConfirm({ kind: 'rotate', bridge: row })}>
                      {t('devices.bridges.rotate')}
                    </Button>
                    <Button size="sm" variant="ghost" icon="lock" onClick={() => setConfirm({ kind: 'revoke', bridge: row })}>
                      {t('devices.common.revoke')}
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
        title={confirm?.kind === 'rotate' ? t('devices.bridges.rotate') : t('devices.bridges.revokeTitle')}
        message={
          confirm?.kind === 'rotate'
            ? t('devices.bridges.rotateMessage', { name: confirm.bridge.name })
            : t('devices.bridges.revokeMessage', { name: confirm?.bridge.name ?? '' })
        }
        confirmLabel={confirm?.kind === 'rotate' ? t('devices.bridges.rotateConfirm') : t('devices.common.revoke')}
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
  const t = useT();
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
      title={t('devices.bridges.new')}
      onClose={create.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="bridge-form" icon="check" disabled={create.isPending}>
            {create.isPending ? t('devices.bridges.creating') : t('devices.bridges.create')}
          </Button>
        </>
      }
    >
      <form id="bridge-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        {create.isError && <Alert tone="danger" title={t('devices.bridges.createFailed')}>{create.error.message}</Alert>}
        <Input label={t('devices.bridges.name')} name="bridge-name" value={name} onChange={(event) => setName(event.target.value)} error={errors.name} placeholder={t('devices.bridges.namePlaceholder')} maxLength={80} />
        <p className="text-xs text-ink-muted">{t('devices.bridges.createHint')}</p>
      </form>
    </Modal>
  );
}
