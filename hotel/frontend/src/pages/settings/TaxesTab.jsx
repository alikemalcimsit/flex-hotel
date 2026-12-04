import { useState } from 'react';
import { TAX_APPLIES_TO, taxInputSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, ERROR_CLASS, Input, LABEL_CLASS } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatPercent } from '../../lib/format.js';
import { untaxedCategories } from '../../lib/taxCoverage.js';
import { validateWith } from '../../lib/validate.js';
import { useSettingsResource } from './useSettingsResource.js';

const EMPTY = { name: '', rate: '', isIncluded: true, appliesTo: ['ROOM'] };

export function TaxesTab() {
  const t = useT();
  const resource = useSettingsResource({ resource: 'taxes', labels: { singular: 'Vergi' } });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  // Arama ya da sayfalama listeyi kırpmışsa kapsam eksik hesaplanır; yalnız bütün vergiler görünürken uyar.
  const isFullList = !resource.search && resource.rows.length === (resource.meta?.total ?? resource.rows.length);
  const untaxed = isFullList ? untaxedCategories(resource.rows) : [];

  const columns = [
    { key: 'name', header: t('settings.common.name'), className: 'font-semibold' },
    { key: 'rate', header: t('settings.taxes.rate'), className: 'tabular-nums', render: (row) => formatPercent(row.rate) },
    {
      key: 'isIncluded',
      header: t('settings.taxes.included'),
      render: (row) => (row.isIncluded ? <Badge tone="success">{t('settings.taxes.includedBadge')}</Badge> : <Badge>{t('settings.taxes.excludedBadge')}</Badge>),
    },
    {
      key: 'appliesTo',
      header: t('settings.taxes.appliesTo'),
      render: (row) =>
        row.appliesTo.length === 0 ? (
          <span className="text-ink-muted">—</span>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {row.appliesTo.map((key) => (
              <span key={key} className="rounded-item border border-line px-2 py-0.5 text-xs font-semibold text-ink-soft">
                {t(`settings.taxAppliesTo.${key}`, key)}
              </span>
            ))}
          </div>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Toolbar
        actions={
          <Button icon="plus" onClick={() => setEditing(EMPTY)}>
            {t('settings.taxes.new')}
          </Button>
        }
      >
        <Input
          name="search"
          label={t('settings.common.search')}
          type="search"
          placeholder={t('settings.taxes.searchPlaceholder')}
          value={resource.search}
          onChange={(event) => resource.setSearch(event.target.value)}
          className="w-full sm:w-80"
        />
      </Toolbar>

      {untaxed.length > 0 && (
        <Alert tone="warning" title={t('settings.taxes.untaxedTitle')}>
          {t('settings.taxes.untaxedBody', { items: untaxed.map((key) => t(`settings.taxAppliesTo.${key}`, key)).join(', ') })}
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
        emptyTitle={resource.search ? t('settings.taxes.emptySearch') : t('settings.taxes.empty')}
        emptyHint={resource.search ? undefined : t('settings.taxes.emptyHint')}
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
        <TaxFormModal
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
        title={t('settings.taxes.deleteTitle')}
        message={t('settings.taxes.deleteMessage', { name: deleting?.name ?? '' })}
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

function TaxFormModal({ initial, onSubmit, onClose, isPending }) {
  const t = useT();
  const [form, setForm] = useState({
    name: initial.name ?? '',
    rate: initial.rate ?? '',
    isIncluded: initial.isIncluded ?? true,
    appliesTo: initial.appliesTo ?? ['ROOM'],
  });
  const [errors, setErrors] = useState({});

  const setField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const toggleAppliesTo = (key) => {
    setForm((current) => ({
      ...current,
      appliesTo: current.appliesTo.includes(key)
        ? current.appliesTo.filter((item) => item !== key)
        : [...current.appliesTo, key],
    }));
    setErrors((current) => ({ ...current, appliesTo: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(taxInputSchema, form);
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
      title={initial.id ? t('settings.taxes.editTitle') : t('settings.taxes.new')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="tax-form" icon="check" disabled={isPending}>
            {isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="tax-form" onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('settings.taxes.name')}
            name="name"
            value={form.name}
            onChange={(event) => setField('name', event.target.value)}
            error={errors.name}
          />
          <Input
            label={t('settings.taxes.ratePct')}
            name="rate"
            inputMode="decimal"
            value={form.rate}
            onChange={(event) => setField('rate', event.target.value)}
            error={errors.rate}
            placeholder="10"
          />
        </div>

        <Checkbox
          label={t('settings.taxes.included')}
          name="isIncluded"
          hint={t('settings.taxes.includedHint')}
          checked={form.isIncluded}
          onChange={(event) => setField('isIncluded', event.target.checked)}
        />

        <fieldset className="rounded-panel border border-line p-4">
          <legend className={`px-1.5 ${LABEL_CLASS}`}>{t('settings.taxes.appliesToLegend')}</legend>
          <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {TAX_APPLIES_TO.map((key) => (
              <Checkbox
                key={key}
                name={`appliesTo-${key}`}
                label={t(`settings.taxAppliesTo.${key}`, key)}
                checked={form.appliesTo.includes(key)}
                onChange={() => toggleAppliesTo(key)}
              />
            ))}
          </div>
          {errors.appliesTo && <p className={`mt-2 ${ERROR_CLASS}`}>{errors.appliesTo}</p>}
        </fieldset>
      </form>
    </Modal>
  );
}
