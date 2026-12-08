import { useState } from 'react';
import { BOARD_TYPES, MAX_PACKAGE_COMPONENTS, packageInputSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatMoney } from '../../lib/format.js';
import { validateWith } from '../../lib/validate.js';
import { useCrudResource } from '../../lib/useCrudResource.js';
import { formatAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';


const EMPTY = { code: '', name: '', description: '', boardType: 'HB', nightlyPrice: '', components: [], isActive: true };

/**
 * Paketler (modül 28): oda + ek hizmet (SPA, transfer, ...) demeti. Rezervasyona
 * seçildiğinde pansiyon paketten gelir ve oda gece fiyatı paketin gecelik
 * fiyatından hesaplanır (sezon / plan / promosyon uygulanmaz).
 */
export function PackagesTab() {
  const t = useT();
  const resource = useCrudResource({ basePath: '/pricing/packages', queryKey: ['pricing', 'packages'], labels: { singular: 'Paket' } });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const columns = [
    { key: 'code', header: t('settings.common.code'), className: 'font-semibold' },
    { key: 'name', header: t('settings.common.name') },
    { key: 'boardType', header: t('settings.common.board'), render: (row) => <Badge tone="neutral" dot={false}>{t(`settings.board.${row.boardType}`, row.boardType)}</Badge> },
    { key: 'nightlyPrice', header: t('settings.common.nightly'), className: 'tabular-nums', render: (row) => formatMoney(row.nightlyPrice) },
    { key: 'components', header: t('settings.packages.components'), render: (row) => t('settings.packages.componentCount', { count: row.components?.length ?? 0 }) },
    { key: 'isActive', header: t('settings.common.status'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'} dot={false}>{row.isActive ? t('settings.common.active') : t('settings.common.inactive')}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Toolbar
        actions={
          <Button icon="plus" onClick={() => setEditing(EMPTY)}>
            {t('settings.packages.new')}
          </Button>
        }
      >
        <Input
          name="search"
          label={t('settings.common.search')}
          type="search"
          placeholder={t('settings.packages.searchPlaceholder')}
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
        emptyTitle={resource.search ? t('settings.packages.emptySearch') : t('settings.packages.empty')}
        emptyHint={resource.search ? undefined : t('settings.packages.emptyHint')}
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
        <PackageFormModal
          key={editing.id ?? 'new'}
          initial={editing}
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
        title={t('settings.packages.deleteTitle')}
        message={t('settings.packages.deleteMessage', { name: deleting?.name ?? '' })}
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

function PackageFormModal({ initial, onSubmit, onClose, isPending }) {
  const t = useT();
  const boardOptions = BOARD_TYPES.map((value) => ({ value, label: t(`settings.board.${value}`) }));
  const [form, setForm] = useState({
    code: initial.code ?? '',
    name: initial.name ?? '',
    description: initial.description ?? '',
    boardType: initial.boardType ?? 'HB',
    nightlyPrice: formatAmountInput(initial.nightlyPrice, getCurrentLocale()),
    components: (initial.components ?? []).map((component) => ({ label: component.label ?? '', note: component.note ?? '' })),
    isActive: initial.isActive ?? true,
  });
  const [errors, setErrors] = useState({});

  const setField = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const addComponent = () => setForm((current) => ({ ...current, components: [...current.components, { label: '', note: '' }] }));
  const removeComponent = (index) => setForm((current) => ({ ...current, components: current.components.filter((_, i) => i !== index) }));
  const setComponent = (index, key, value) =>
    setForm((current) => ({ ...current, components: current.components.map((component, i) => (i === index ? { ...component, [key]: value } : component)) }));

  function handleSubmit(event) {
    event.preventDefault();
    // Boş bileşen satırları gönderilmez; not boşsa alan dışarı düşer.
    const components = form.components
      .filter((component) => component.label.trim())
      .map((component) => (component.note.trim() ? { label: component.label, note: component.note } : { label: component.label }));
    const result = validateWith(packageInputSchema, { ...form, description: form.description || null, components });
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
      title={initial.id ? t('settings.packages.editTitle') : t('settings.packages.new')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="package-form" icon="check" disabled={isPending}>
            {isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="package-form" onSubmit={handleSubmit} className="grid gap-5 sm:grid-cols-2">
        <Input label={t('settings.common.code')} name="code" value={form.code} onChange={setField('code')} error={errors.code} placeholder={t('settings.packages.codePlaceholder')} />
        <Select label={t('settings.common.board')} name="boardType" value={form.boardType} onChange={setField('boardType')} options={boardOptions} error={errors.boardType} />
        <Input label={t('settings.packages.name')} name="name" value={form.name} onChange={setField('name')} error={errors.name} placeholder={t('settings.packages.namePlaceholder')} className="sm:col-span-2" />
        <Input label={t('settings.packages.nightlyPrice')} name="nightlyPrice" inputMode="decimal" value={form.nightlyPrice} onChange={setField('nightlyPrice')} error={errors.nightlyPrice} placeholder="5000" />
        <div className="flex items-center">
          <Checkbox label={t('settings.packages.activeLabel')} name="isActive" checked={form.isActive} onChange={setField('isActive')} />
        </div>
        <Textarea label={t('settings.packages.descriptionOptional')} name="description" value={form.description} onChange={setField('description')} error={errors.description} className="sm:col-span-2" />

        <div className="sm:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-ink">{t('settings.packages.componentsLegend')}</span>
            <Button type="button" size="sm" variant="outline" icon="plus" onClick={addComponent} disabled={form.components.length >= MAX_PACKAGE_COMPONENTS}>
              {t('settings.packages.addComponent')}
            </Button>
          </div>
          {form.components.length === 0 && <p className="text-xs text-ink-muted">{t('settings.packages.componentsHint')}</p>}
          <div className="flex flex-col gap-2">
            {form.components.map((component, index) => (
              <div key={index} className="flex flex-wrap items-end gap-2 rounded-item border border-line p-2">
                <Input label={t('settings.packages.component')} value={component.label} onChange={(event) => setComponent(index, 'label', event.target.value)} className="flex-1" placeholder={t('settings.packages.componentPlaceholder')} />
                <Input label={t('settings.packages.noteOptional')} value={component.note} onChange={(event) => setComponent(index, 'note', event.target.value)} className="flex-1" placeholder={t('settings.packages.notePlaceholder')} />
                <Button type="button" size="sm" variant="dangerSoft" icon="trash" onClick={() => removeComponent(index)}>
                  {t('settings.common.delete')}
                </Button>
              </div>
            ))}
          </div>
        </div>
      </form>
      <Alert tone="info" className="mt-5">
        {t('settings.packages.info')}
      </Alert>
    </Modal>
  );
}
