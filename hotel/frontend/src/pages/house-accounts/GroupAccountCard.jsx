import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_GROUP_ROUTE_TYPES, FOLIO_ROUTABLE_TYPES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiDelete, apiPut } from '../../lib/api.js';
import { balanceTone, folioKeys } from '../../lib/folios.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { reservationKeys } from '../../lib/reservations.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { itemTypeText } from '../folios/labels.js';

/** Grup hesabına düşecek harcama türleri. @param {{ values: string[], onChange: (types: string[]) => void, disabled?: boolean, error?: string }} props */
export function GroupRouteTypes({ values, onChange, disabled, error }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <MultiChips label={t('houseAccount.group.types')} options={FOLIO_ROUTABLE_TYPES.map((type) => ({ value: type, label: itemTypeText(type) }))} values={values} onChange={onChange} disabled={disabled} error={error} />
      <p className="text-xs text-ink-muted">{t('houseAccount.group.typesHint')}</p>
    </div>
  );
}

/**
 * Grubun ana hesabı (paket B): seçilen harcamalar (ör. oda ücreti) bütün odalardan tek hesaba düşer; misafir çıkışta
 * yalnız kendi harcamasını öder, grubun faturası tek kesilir.
 *
 * @param {{ groupId: string, account: any | null, currency: string }} props
 */
export function GroupAccountCard({ groupId, account, currency }) {
  const t = useT();
  const can = useCan();
  const canPost = can(PERMISSIONS.FOLIO_POST);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [detaching, setDetaching] = useState(false);
  const [types, setTypes] = useState([]);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: reservationKeys.groups });
    queryClient.invalidateQueries({ queryKey: folioKeys.all });
  };
  const save = useMutation({
    mutationFn: () => apiPut(`/house-accounts/groups/${groupId}`, { routeTypes: types }),
    onSuccess: () => {
      toastSuccess(t('houseAccount.group.saved'));
      setEditing(false);
      refresh();
    },
  });
  const detach = useMutation({
    mutationFn: () => apiDelete(`/house-accounts/groups/${groupId}/routes`),
    onSuccess: () => {
      toastSuccess(t('houseAccount.group.detached'));
      setDetaching(false);
      refresh();
    },
    onError: (error) => {
      setDetaching(false);
      toastError(error.message);
    },
  });
  const routed = account?.routeTypes ?? [];
  const edit = () => {
    save.reset();
    setTypes(routed.length ? routed : [...DEFAULT_GROUP_ROUTE_TYPES]);
    setEditing(true);
  };

  return (
    <Card
      title={t('houseAccount.group.title')}
      description={t('houseAccount.group.description')}
      actions={
        canPost && (
          <span className="flex flex-wrap gap-2">
            {routed.length > 0 && <Button size="sm" variant="ghost" icon="close" onClick={() => setDetaching(true)}>{t('houseAccount.group.detach')}</Button>}
            <Button size="sm" variant={account ? 'outline' : 'primary'} icon={account ? 'pencil' : 'plus'} onClick={edit}>{account ? t('houseAccount.group.edit') : t('houseAccount.group.open')}</Button>
          </span>
        )
      }
    >
      {!account ? (
        <p className="text-sm text-ink-muted">{t('houseAccount.group.none')}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link to={`/musteri-hesaplari/${account.id}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">{account.code} · {account.name}</Link>
          <Badge tone={balanceTone(account.balance)}><span className="tabular-nums">{formatMoney(account.balance, currency)}</span></Badge>
          <span className="flex flex-wrap items-center gap-1.5">
            {routed.length ? routed.map((type) => <Badge key={type} tone="neutral" dot={false}>{itemTypeText(type)}</Badge>) : <span className="text-ink-muted">{t('houseAccount.group.noRoutes')}</span>}
          </span>
        </div>
      )}
      {editing && (
        <Modal
          open
          size="md"
          title={account ? t('houseAccount.group.edit') : t('houseAccount.group.open')}
          onClose={save.isPending ? () => {} : () => setEditing(false)}
          footer={
            <>
              <Button variant="outline" onClick={() => setEditing(false)} disabled={save.isPending}>{t('common.cancel')}</Button>
              <Button icon="check" onClick={() => save.mutate()} disabled={save.isPending || types.length === 0}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {save.isError && <Alert tone="danger" title={t('common.notSaved')}>{save.error.message}</Alert>}
            <GroupRouteTypes values={types} onChange={setTypes} disabled={save.isPending} />
            <Alert tone="info" title={t('houseAccount.group.effectTitle')}>{t('houseAccount.group.effectBody')}</Alert>
          </div>
        </Modal>
      )}
      <ConfirmDialog
        open={detaching}
        title={t('houseAccount.group.detachTitle')}
        message={t('houseAccount.group.detachMessage')}
        confirmLabel={t('houseAccount.group.detach')}
        confirmIcon="close"
        isPending={detach.isPending}
        onConfirm={() => detach.mutate()}
        onClose={() => setDetaching(false)}
      />
    </Card>
  );
}
