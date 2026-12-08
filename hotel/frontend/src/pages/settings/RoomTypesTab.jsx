import { useState } from 'react';
import { roomTypeInputSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatMoney } from '../../lib/format.js';
import { validateWith } from '../../lib/validate.js';
import { useSettingsResource } from './useSettingsResource.js';
import { formatAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';

const EMPTY = { code: '', name: '', capacityAdults: '2', capacityChildren: '0', basePrice: '', description: '' };

export function RoomTypesTab() {
  const t = useT();
  const resource = useSettingsResource({ resource: 'room-types', labels: { singular: 'Oda tipi' } });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const columns = [
    {
      key: 'code',
      header: t('settings.common.code'),
      render: (row) => <span className="font-mono text-xs font-bold uppercase">{row.code}</span>,
    },
    { key: 'name', header: t('settings.common.name'), className: 'font-semibold' },
    {
      key: 'capacity',
      header: t('settings.roomTypes.capacity'),
      render: (row) =>
        row.capacityChildren > 0
          ? t('settings.roomTypes.adultsChildren', { adults: row.capacityAdults, children: row.capacityChildren })
          : t('settings.roomTypes.adults', { count: row.capacityAdults }),
    },
    {
      key: 'basePrice',
      header: t('settings.roomTypes.basePrice'),
      className: 'tabular-nums',
      render: (row) => formatMoney(row.basePrice),
    },
    {
      key: 'roomCount',
      header: t('settings.roomTypes.roomCount'),
      render: (row) => (row.roomCount === 0 ? <span className="text-ink-muted">{t('settings.roomTypes.noRooms')}</span> : row.roomCount),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Toolbar
        actions={
          <Button icon="plus" onClick={() => setEditing(EMPTY)}>
            {t('settings.roomTypes.new')}
          </Button>
        }
      >
        <Input
          name="search"
          label={t('settings.common.search')}
          type="search"
          placeholder={t('settings.roomTypes.searchPlaceholder')}
          value={resource.search}
          onChange={(event) => resource.setSearch(event.target.value)}
          className="w-full sm:w-80"
        />
      </Toolbar>

      <DataTable
        columns={columns}
        rows={resource.rows}
        meta={resource.meta}
        isLoading={resource.isLoading}
        isFetching={resource.isFetching}
        error={resource.error}
        onRetry={resource.refetch}
        onPageChange={resource.setPage}
        emptyTitle={resource.search ? t('settings.roomTypes.emptySearch') : t('settings.roomTypes.empty')}
        emptyHint={resource.search ? t('settings.roomTypes.emptySearchHint') : t('settings.roomTypes.emptyHint')}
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
        <RoomTypeFormModal
          key={editing.id ?? 'new'}
          initial={editing}
          isPending={resource.createMutation.isPending || resource.updateMutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(values) => {
            const mutation = editing.id ? resource.updateMutation : resource.createMutation;
            const payload = editing.id
              ? { id: editing.id, values: { ...values, expectedUpdatedAt: editing.updatedAt } }
              : values;
            mutation.mutate(payload, { onSuccess: () => setEditing(null) });
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('settings.roomTypes.deleteTitle')}
        message={t('settings.roomTypes.deleteMessage', { name: deleting?.name ?? '' })}
        isPending={resource.deleteMutation.isPending}
        error={resource.deleteMutation.error}
        onClose={() => {
          setDeleting(null);
          resource.deleteMutation.reset();
        }}
        onConfirm={() =>
          resource.deleteMutation.mutate(deleting.id, {
            onSuccess: () => setDeleting(null),
          })
        }
      />
    </div>
  );
}

function RoomTypeFormModal({ initial, onSubmit, onClose, isPending }) {
  const t = useT();
  const [form, setForm] = useState({
    code: initial.code ?? '',
    name: initial.name ?? '',
    capacityAdults: String(initial.capacityAdults ?? '2'),
    capacityChildren: String(initial.capacityChildren ?? '0'),
    basePrice: formatAmountInput(initial.basePrice, getCurrentLocale()),
    description: initial.description ?? '',
  });
  const [errors, setErrors] = useState({});

  const setField = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    // Sunucunun kullandığı şemanın aynısı; kırpma/büyük harfe çevirme gibi
    // dönüşümleri de şema yapıyor, o yüzden sonucu doğrudan gönderiyoruz.
    const result = validateWith(roomTypeInputSchema, form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  return (
    <Modal
      open
      title={initial.id ? t('settings.roomTypes.editTitle') : t('settings.roomTypes.new')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="room-type-form" icon="check" disabled={isPending}>
            {isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="room-type-form" onSubmit={handleSubmit} className="grid gap-5 sm:grid-cols-2">
        <Input label={t('settings.common.code')} name="code" value={form.code} onChange={setField('code')} error={errors.code} />
        <Input label={t('settings.common.name')} name="name" value={form.name} onChange={setField('name')} error={errors.name} />
        <Input
          label={t('settings.roomTypes.adultCapacity')}
          name="capacityAdults"
          type="number"
          min="1"
          value={form.capacityAdults}
          onChange={setField('capacityAdults')}
          error={errors.capacityAdults}
        />
        <Input
          label={t('settings.roomTypes.childCapacity')}
          name="capacityChildren"
          type="number"
          min="0"
          value={form.capacityChildren}
          onChange={setField('capacityChildren')}
          error={errors.capacityChildren}
        />
        <Input
          label={t('settings.roomTypes.basePrice')}
          name="basePrice"
          inputMode="decimal"
          value={form.basePrice}
          onChange={setField('basePrice')}
          error={errors.basePrice}
          placeholder="2500.00"
          className="sm:col-span-2"
        />
        <Textarea
          label={t('settings.common.description')}
          name="description"
          value={form.description}
          onChange={setField('description')}
          error={errors.description}
          className="sm:col-span-2"
        />
      </form>
      <Alert tone="info" className="mt-5">
        {t('settings.roomTypes.priceHint')}
      </Alert>
    </Modal>
  );
}
