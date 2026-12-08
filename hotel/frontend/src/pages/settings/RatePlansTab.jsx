import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BOARD_TYPES, ratePlanInputSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { validateWith } from '../../lib/validate.js';
import { useCrudResource } from '../../lib/useCrudResource.js';
import { formatAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';


const EMPTY = {
  roomTypeId: '',
  name: '',
  boardType: 'BB',
  startDate: '',
  endDate: '',
  price: '',
  baseOccupancy: '2',
  extraAdultRate: '0',
  childRate: '0',
  minStay: '',
  isActive: true,
};

/**
 * Fiyat planları (modül 28): oda tipi × pansiyon × tarih aralığında sabit
 * gecelik fiyat. Sezon çarpanının yerine geçer; plan olan gecede taban fiyat ×
 * çarpan değil, planın fiyatı (kişi başı ek dahil) uygulanır.
 */
export function RatePlansTab() {
  const t = useT();
  const resource = useCrudResource({ basePath: '/pricing/rate-plans', queryKey: ['pricing', 'rate-plans'], labels: { singular: 'Fiyat planı' } });
  const roomTypes = useQuery({ queryKey: ['settings', 'room-types', 'all'], queryFn: () => api('/settings/room-types?pageSize=200') });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const columns = [
    { key: 'roomTypeName', header: t('settings.ratePlans.roomType'), className: 'font-semibold' },
    { key: 'name', header: t('settings.common.name') },
    { key: 'boardType', header: t('settings.common.board'), render: (row) => <Badge tone="neutral" dot={false}>{t(`settings.board.${row.boardType}`, row.boardType)}</Badge> },
    { key: 'period', header: t('settings.ratePlans.period'), render: (row) => `${formatDate(row.startDate)} – ${formatDate(row.endDate)}` },
    { key: 'price', header: t('settings.common.nightly'), className: 'tabular-nums', render: (row) => formatMoney(row.price) },
    {
      key: 'extras',
      header: t('settings.ratePlans.extras'),
      className: 'tabular-nums',
      render: (row) =>
        Number(row.extraAdultRate) || Number(row.childRate)
          ? t('settings.ratePlans.extrasValue', { adult: formatMoney(row.extraAdultRate), child: formatMoney(row.childRate) })
          : '—',
    },
    { key: 'isActive', header: t('settings.common.status'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'} dot={false}>{row.isActive ? t('settings.common.active') : t('settings.common.inactive')}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Toolbar
        actions={
          <Button icon="plus" onClick={() => setEditing(EMPTY)} disabled={!roomTypes.data?.items?.length}>
            {t('settings.ratePlans.new')}
          </Button>
        }
      >
        <Input
          name="search"
          label={t('settings.common.search')}
          type="search"
          placeholder={t('settings.ratePlans.searchPlaceholder')}
          value={resource.search}
          onChange={(event) => resource.setSearch(event.target.value)}
          className="w-full sm:w-80"
        />
      </Toolbar>

      {roomTypes.data && !roomTypes.data.items.length && (
        <Alert tone="info" title={t('settings.ratePlans.noRoomTypesTitle')}>
          {t('settings.ratePlans.noRoomTypesBody')}
        </Alert>
      )}

      <DataTable
        columns={columns}
        rows={resource.rows}
        meta={resource.meta}
        isLoading={resource.isLoading}
        isFetching={resource.isFetching}
        error={resource.error}
        onRetry={resource.refetch}
        onPageChange={resource.setPage}
        emptyTitle={resource.search ? t('settings.ratePlans.emptySearch') : t('settings.ratePlans.empty')}
        emptyHint={resource.search ? undefined : t('settings.ratePlans.emptyHint')}
        rowActions={(row) => (
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" icon="pencil" onClick={() => setEditing(row)}>
              {t('settings.common.edit')}
            </Button>
            <Button variant="dangerSoft" size="sm" icon="trash" onClick={() => setDeleting(row)}>
              {t('settings.common.delete')}
            </Button>
          </div>
        )}
      />

      {editing && (
        <RatePlanFormModal
          key={editing.id ?? 'new'}
          initial={editing}
          roomTypes={roomTypes.data?.items ?? []}
          isPending={resource.createMutation.isPending || resource.updateMutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(values) => {
            const mutation = editing.id ? resource.updateMutation : resource.createMutation;
            const payload = editing.id ? { id: editing.id, values: { ...values, expectedUpdatedAt: editing.updatedAt } } : values;
            mutation.mutate(payload, { onSuccess: () => setEditing(null) });
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('settings.ratePlans.deleteTitle')}
        message={t('settings.ratePlans.deleteMessage', { name: deleting?.name ?? '' })}
        isPending={resource.deleteMutation.isPending}
        error={resource.deleteMutation.error}
        onClose={() => {
          setDeleting(null);
          resource.deleteMutation.reset();
        }}
        onConfirm={() => resource.deleteMutation.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
    </div>
  );
}

function RatePlanFormModal({ initial, roomTypes, onSubmit, onClose, isPending }) {
  const t = useT();
  const boardOptions = BOARD_TYPES.map((value) => ({ value, label: t(`settings.board.${value}`) }));
  const [form, setForm] = useState({
    roomTypeId: initial.roomTypeId ?? '',
    name: initial.name ?? '',
    boardType: initial.boardType ?? 'BB',
    startDate: initial.startDate ?? '',
    endDate: initial.endDate ?? '',
    price: formatAmountInput(initial.price, getCurrentLocale()),
    baseOccupancy: String(initial.baseOccupancy ?? '2'),
    extraAdultRate: formatAmountInput(initial.extraAdultRate ?? '0', getCurrentLocale()),
    childRate: formatAmountInput(initial.childRate ?? '0', getCurrentLocale()),
    minStay: initial.minStay == null ? '' : String(initial.minStay),
    isActive: initial.isActive ?? true,
  });
  const [errors, setErrors] = useState({});

  const setField = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(ratePlanInputSchema, { ...form, minStay: form.minStay === '' ? null : form.minStay });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  const roomTypeOptions = [{ value: '', label: t('settings.ratePlans.pickRoomType'), disabled: true }, ...roomTypes.map((type) => ({ value: type.id, label: `${type.code} — ${type.name}` }))];

  return (
    <Modal
      open
      title={initial.id ? t('settings.ratePlans.editTitle') : t('settings.ratePlans.newTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="rate-plan-form" icon="check" disabled={isPending}>
            {isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="rate-plan-form" onSubmit={handleSubmit} className="grid gap-5 sm:grid-cols-2">
        <Select label={t('settings.ratePlans.roomType')} name="roomTypeId" value={form.roomTypeId} onChange={setField('roomTypeId')} options={roomTypeOptions} error={errors.roomTypeId} />
        <Select label={t('settings.common.board')} name="boardType" value={form.boardType} onChange={setField('boardType')} options={boardOptions} error={errors.boardType} />
        <Input label={t('settings.ratePlans.name')} name="name" value={form.name} onChange={setField('name')} error={errors.name} placeholder={t('settings.ratePlans.namePlaceholder')} className="sm:col-span-2" />
        <Input label={t('settings.common.from')} name="startDate" type="date" value={form.startDate} onChange={setField('startDate')} error={errors.startDate} />
        <Input label={t('settings.common.to')} name="endDate" type="date" value={form.endDate} onChange={setField('endDate')} error={errors.endDate} />
        <Input label={t('settings.ratePlans.price')} name="price" inputMode="decimal" value={form.price} onChange={setField('price')} error={errors.price} placeholder="3000" />
        <Input label={t('settings.ratePlans.baseOccupancy')} name="baseOccupancy" type="number" min={1} max={20} value={form.baseOccupancy} onChange={setField('baseOccupancy')} error={errors.baseOccupancy} />
        <Input label={t('settings.ratePlans.extraAdult')} name="extraAdultRate" inputMode="decimal" value={form.extraAdultRate} onChange={setField('extraAdultRate')} error={errors.extraAdultRate} placeholder="0" />
        <Input label={t('settings.ratePlans.childRate')} name="childRate" inputMode="decimal" value={form.childRate} onChange={setField('childRate')} error={errors.childRate} placeholder="0" />
        <Input label={t('settings.ratePlans.minStay')} name="minStay" type="number" min={1} max={365} value={form.minStay} onChange={setField('minStay')} error={errors.minStay} placeholder="—" />
        <div className="flex items-center sm:col-span-2">
          <Checkbox label={t('settings.ratePlans.activeLabel')} name="isActive" checked={form.isActive} onChange={setField('isActive')} />
        </div>
      </form>
      <Alert tone="warning" className="mt-5">
        {t('settings.ratePlans.warning')}
      </Alert>
    </Modal>
  );
}
