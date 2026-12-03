import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALLERGENS,
  STOCK_ITEM_GROUPS,
  STOCK_UNITS,
  createStockItemSchema,
  updateStockItemSchema,
} from '@hotelos/hotel-contracts';
import { Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { recipeKeys } from '../../lib/kitchen.js';
import { allergenText, unitText } from '../../lib/kitchenFormat.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const PAGE_SIZE = 25;
/** @param {(key: string) => string} t */
const groupOptions = (t) => [{ value: '', label: t('kitchen.stockItems.allGroups') }, ...STOCK_ITEM_GROUPS.map((group) => ({ value: group, label: t(`kitchen.stockGroup.${group}`) }))];
/** @param {(key: string) => string} t */
const activeOptions = (t) => [
  { value: 'true', label: t('kitchen.common.active') },
  { value: 'false', label: t('kitchen.common.passive') },
  { value: '', label: t('kitchen.common.any') },
];

/**
 * Malzeme kartları (modül 43; 44'ün stok kartının yalın hâli): kod, ad, grup, stok birimi,
 * güncel birim maliyet (KDV hariç), alerjenler, kullanıldığı reçete satırı. Düzenlemek
 * `recipes.manage`. Depo, hareket ve hareketli ortalama maliyet stok modülünde gelir.
 */
export function StockItemsPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.RECIPES_MANAGE);
  const { data: hotel } = useHotelContext();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [group, setGroup] = useState('');
  const [active, setActive] = useState('true');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  useEffect(() => setPage(1), [search, group, active]);

  const filters = { search: search || undefined, group: group || undefined, active: active || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: recipeKeys.stock(filters), queryFn: () => api(withQuery('/recipes/stock-items', filters)), placeholderData: keepPreviousData });

  const columns = [
    {
      key: 'name',
      header: t('kitchen.stockItems.colItem'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.name}</span>
          {row.code && <span className="block font-mono text-xs text-ink-muted">{row.code}</span>}
        </span>
      ),
    },
    { key: 'group', header: t('kitchen.stockItems.colGroup'), render: (row) => t(`kitchen.stockGroup.${row.group}`) },
    {
      key: 'cost',
      header: t('kitchen.stockItems.colUnitCost'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block">
            {formatMoney(row.unitCost, hotel?.currency)} / {unitText(row.unit)}
          </span>
          {Number(row.unitCost) === 0 ? <span className="block text-xs font-semibold text-warning-ink">{t('kitchen.stockItems.noCost')}</span> : <span className="block text-xs text-ink-muted">{formatDate(row.costUpdatedAt)}</span>}
        </span>
      ),
    },
    { key: 'allergens', header: t('kitchen.stockItems.colAllergens'), render: (row) => <span className="text-xs text-ink-soft">{allergenText(row.allergens)}</span> },
    { key: 'used', header: t('kitchen.stockItems.colUsed'), className: 'text-right tabular-nums', render: (row) => row.usedInRecipes },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? t('kitchen.common.active') : t('kitchen.common.passive')}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setEditing('new')}>
              {t('kitchen.stockItems.add')}
            </Button>
          )
        }
      >
        <Input label={t('kitchen.common.search')} name="stock-search" placeholder={t('kitchen.stockItems.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-64" />
        <Select label={t('kitchen.stockItems.group')} name="stock-group" options={groupOptions(t)} value={group} onChange={(event) => setGroup(event.target.value)} className="w-full sm:w-56" />
        <Select label={t('kitchen.common.status')} name="stock-active" options={activeOptions(t)} value={active} onChange={(event) => setActive(event.target.value)} className="w-full sm:w-40" />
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
        emptyTitle={search || group ? t('kitchen.stockItems.emptyFiltered') : t('kitchen.stockItems.empty')}
        emptyHint={canManage && !search && !group ? t('kitchen.stockItems.emptyHint') : undefined}
        rowActions={
          canManage
            ? (row) => (
                <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)}>
                  {t('kitchen.common.edit')}
                </Button>
              )
            : undefined
        }
      />
      {editing && <StockItemDialog item={editing === 'new' ? null : editing} currency={hotel?.currency} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** @param {{ item: any | null, currency?: string, onClose: () => void }} props */
function StockItemDialog({ item, currency, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() =>
    item
      ? { code: item.code ?? '', name: item.name, group: item.group, unit: item.unit, unitCost: item.unitCost, allergens: item.allergens, isActive: item.isActive }
      : { code: '', name: '', group: 'DRY_GOODS', unit: 'KG', unitCost: '', allergens: [], isActive: true },
  );
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const save = useMutation({
    mutationFn: (body) => (item ? api(`/recipes/stock-items/${item.id}`, { method: 'PUT', body: JSON.stringify(body) }) : apiPost('/recipes/stock-items', body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: recipeKeys.all });
      toastSuccess(item ? t('kitchen.stockItems.updated') : t('kitchen.stockItems.added'));
      onClose();
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: recipeKeys.all });
      toastError(error.code === 'STALE_WRITE' ? t('kitchen.stockItems.stale') : error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = item ? { ...values, code: values.code || null, expectedUpdatedAt: item.updatedAt } : { ...values, code: values.code || null };
    const checked = validateWith(item ? updateStockItemSchema : createStockItemSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }

  const busy = save.isPending;
  const usedHint = item?.usedInRecipes ? t('kitchen.stockItems.usedHint', { count: item.usedInRecipes }) : t('kitchen.stockItems.unitHint');
  // Elde stok varken maliyet hareketli ortalamadır (modül 45): sunucu da elle değişikliği reddeder.
  const stocked = Boolean(item && Number(item.onHand) > 0);
  return (
    <Modal
      open
      size="md"
      title={item ? item.name : t('kitchen.stockItems.newTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="stock-item-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="stock-item-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input label={t('kitchen.stockItems.name')} name="stock-name" value={values.name} onChange={set('name')} error={errors.name} required disabled={busy} className="sm:col-span-2" />
        <Input label={t('kitchen.stockItems.code')} name="stock-code" value={values.code} onChange={set('code')} error={errors.code} disabled={busy} />
        <Select label={t('kitchen.stockItems.group')} name="stock-group-field" options={STOCK_ITEM_GROUPS.map((value) => ({ value, label: t(`kitchen.stockGroup.${value}`) }))} value={values.group} onChange={set('group')} error={errors.group} disabled={busy} />
        <div className="flex flex-col gap-1">
          <Select label={t('kitchen.stockItems.unit')} name="stock-unit" options={STOCK_UNITS.map((value) => ({ value, label: unitText(value) }))} value={values.unit} onChange={set('unit')} error={errors.unit} disabled={busy} />
          <p className="text-xs text-ink-muted">{usedHint}</p>
        </div>
        <div className="flex flex-col gap-1">
          <Input
            label={t('kitchen.stockItems.unitCostLabel', { currency: currency ?? '', unit: unitText(values.unit) })}
            name="stock-cost"
            inputMode="decimal"
            value={values.unitCost}
            onChange={set('unitCost')}
            error={errors.unitCost}
            required
            disabled={busy || stocked}
          />
          <p className="text-xs text-ink-muted">
            {stocked
              ? t('kitchen.stockItems.stockedHint', { onHand: item.onHand, unit: unitText(item.unit) })
              : t('kitchen.stockItems.costHint')}
          </p>
        </div>
        <div className="sm:col-span-2">
          <MultiChips
            label={t('kitchen.stockItems.allergens')}
            options={ALLERGENS.map((value) => ({ value, label: t(`kitchen.allergen.${value}`) }))}
            values={values.allergens}
            onChange={(allergens) => setValues((current) => ({ ...current, allergens }))}
            disabled={busy}
            error={errors.allergens}
          />
        </div>
        {item && (
          <Checkbox
            label={t('kitchen.common.active')}
            hint={t('kitchen.stockItems.activeHint')}
            checked={values.isActive}
            onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))}
            disabled={busy}
            className="sm:col-span-2"
          />
        )}
      </form>
    </Modal>
  );
}
