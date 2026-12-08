import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';
import {
  DELIVERY_POLICY_LIMITS,
  POS_OUTLET_KINDS,
  POS_STATIONS,
  ROOM_SERVICE_POLICY_LIMITS,
  TAX_APPLIES_TO,
  bulkPosTablesSchema,
  createMenuCategorySchema,
  createMenuItemSchema,
  createPosOutletSchema,
  createPosTableSchema,
  updatePosSettingsSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { posKeys, useDebounced, usePosOutlets } from '../../lib/pos.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { MenuImageField, MenuThumb, PublicMenuCard } from './MenuMedia.jsx';
import { toastError, toastSuccess } from '../../store/toast.js';

const PAGE_SIZE = 25;
/** Bölüm adı sözlükte: `pos.setup.section.<value>`. */
const SECTION_VALUES = Object.freeze(['menu', 'gruplar', 'masalar', 'noktalar', 'politika']);

/**
 * Restoran tanımları (modül 39 ve 38'in menü kısmı): ürünler (fiyat vergi dahil, vergi
 * kategorisi, mutfak istasyonu, tükendi), menü grupları (satış noktasına göre kısıt),
 * masalar (toplu ekleme), satış noktaları (odaya yaz açık / kapalı) ve politika (dört göz
 * eşiği, kasa farkı uyarısı). Silme yok: satılan kayıt pasife alınır.
 */
export function SetupPage() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const section = SECTION_VALUES.includes(params.get('bolum')) ? params.get('bolum') : 'menu';
  const sections = SECTION_VALUES.map((value) => ({ value, label: t(`pos.setup.section.${value}`) }));
  return (
    <div className="flex flex-col gap-4">
      <ChoiceChips label={t('banquet.setup.sections')} required options={sections} value={section} onChange={(value) => setParams(value === 'menu' ? {} : { bolum: value }, { replace: true })} />
      {section === 'menu' && <ItemsSection />}
      {section === 'gruplar' && <CategoriesSection />}
      {section === 'masalar' && <TablesSection />}
      {section === 'noktalar' && <OutletsSection />}
      {section === 'politika' && <SettingsSection />}
    </div>
  );
}

/** Kaydet / güncelle kalıbı: başarıda tazele + bildir; hatada alanlar. */
function useSave(onDone, setErrors) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }) => (method === 'PUT' ? apiPut(path, body) : apiPost(path, body)),
    onSuccess: (result, { message }) => {
      queryClient.invalidateQueries({ queryKey: posKeys.all });
      toastSuccess(message);
      onDone(result);
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: posKeys.all });
      toastError(error.message);
    },
  });
}

/** @param {{ id: string, title: string, busy: boolean, onClose: () => void, onSubmit: (event: any) => void, children: React.ReactNode }} props */
function EditDialog({ id, title, busy, onClose, onSubmit, children }) {
  const t = useT();
  return (
    <Modal
      open
      title={title}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={id} icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {children}
      </form>
    </Modal>
  );
}

/* ══════════════════ Ürünler ══════════════════ */

function ItemsSection() {
  const t = useT();
  const can = useCan();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [categoryId, setCategoryId] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  useEffect(() => setPage(1), [search, categoryId, active]);
  const categories = useQuery({ queryKey: posKeys.categories, queryFn: () => api('/pos/menu/categories') });
  const filters = { search, categoryId, active, page };
  const list = useQuery({
    queryKey: posKeys.items(filters),
    queryFn: () => api(withQuery('/pos/menu/items', { search: search || undefined, categoryId: categoryId || undefined, active: active || undefined, page, pageSize: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });
  const queryClient = useQueryClient();
  const soldOut = useMutation({
    mutationFn: ({ id, value }) => apiPut(`/pos/menu/items/${id}/sold-out`, { soldOut: value }),
    onSuccess: (item) => {
      queryClient.invalidateQueries({ queryKey: posKeys.all });
      toastSuccess(item.soldOut ? t('pos.setup.soldOutOn', { name: item.name }) : t('pos.setup.soldOutOff', { name: item.name }));
    },
    onError: (error) => toastError(error.message),
  });
  const categoryOptions = (categories.data?.items ?? []).map((entry) => ({ value: entry.id, label: entry.name }));
  const canToggle = can(PERMISSIONS.POS_SUPERVISE);

  const columns = [
    {
      key: 'name',
      header: t('pos.sales.product'),
      render: (row) => (
        <span className="flex items-center gap-3">
          <MenuThumb item={row} />
          <span className="block min-w-0">
            <span className="block font-semibold text-ink">{row.name}</span>
            <span className="block text-xs text-ink-muted">
              {row.code ? <span className="font-mono">{row.code}</span> : t('pos.setup.noCode')} · {row.categoryName}
            </span>
          </span>
        </span>
      ),
    },
    { key: 'price', header: t('pos.setup.price'), className: 'text-right tabular-nums', render: (row) => <span className="font-semibold">{formatMoney(row.price)}</span> },
    {
      key: 'tax',
      header: t('pos.setup.taxStation'),
      render: (row) => (
        <span className="text-xs">
          {t(`pos.taxAppliesTo.${row.taxCategory}`)} · {t(`pos.station.${row.station}`)}
        </span>
      ),
    },
    {
      key: 'state',
      header: t('kitchen.common.status'),
      render: (row) => (
        <span className="flex items-center gap-2">
          {!row.isActive && <Badge tone="neutral">{t('kitchen.common.passive')}</Badge>}
          {canToggle ? (
            <Switch checked={row.soldOut} onChange={(value) => soldOut.mutate({ id: row.id, value })} label={t('pos.setup.soldOutLabel', { name: row.name })} showLabel busy={soldOut.isPending && soldOut.variables?.id === row.id} />
          ) : (
            row.soldOut && <Badge tone="danger">{t('pos.menuPicker.soldOut')}</Badge>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Input label={t('kitchen.common.search')} name="pos-items-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={t('kitchen.stockItems.searchPlaceholder')} />
        <Select label={t('kitchen.stockItems.group')} value={categoryId} onChange={(event) => setCategoryId(event.target.value)} options={[{ value: '', label: t('kitchen.stockItems.allGroups') }, ...categoryOptions]} />
        <Select
          label={t('kitchen.common.status')}
          value={active}
          onChange={(event) => setActive(event.target.value)}
          options={[
            { value: '', label: t('kitchen.common.any') },
            { value: 'true', label: t('pos.setup.active') },
            { value: 'false', label: t('kitchen.common.passive') },
          ]}
        />
        <Button type="button" icon="plus" onClick={() => setEditing({})} disabled={categoryOptions.length === 0}>
          {t('pos.setup.addItem')}
        </Button>
      </div>
      {categories.isSuccess && categoryOptions.length === 0 && <Alert tone="info" title={t('pos.setup.addCategoryFirst')}>{t('pos.setup.addCategoryFirstHint')}</Alert>}
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search || categoryId || active ? t('pos.setup.itemsEmptyFiltered') : t('pos.setup.itemsEmpty')}
        emptyHint={t('pos.setup.itemsEmptyHint')}
        rowActions={(row) => (
          <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)}>
            {t('kitchen.common.edit')}
          </Button>
        )}
      />
      {editing && <ItemDialog item={editing} categories={categoryOptions} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** @param {{ item: any, categories: Array<{ value: string, label: string }>, onClose: () => void }} props */
function ItemDialog({ item: initial, categories, onClose }) {
  const t = useT();
  // Görsel yüklenince ürünün sürümü ilerler: form güncel sürümle kaydeder.
  const [item, setItem] = useState(initial);
  const isNew = !item.id;
  const [values, setValues] = useState({
    categoryId: item.categoryId ?? categories[0]?.value ?? '',
    code: item.code ?? '',
    name: item.name ?? '',
    description: item.description ?? '',
    price: formatAmountInput(item.price, getCurrentLocale()),
    taxCategory: item.taxCategory ?? 'FNB',
    station: item.station ?? 'HOT',
    isActive: item.isActive ?? true,
    sortOrder: String(item.sortOrder ?? 0),
  });
  const [errors, setErrors] = useState({});
  const save = useSave(onClose, setErrors);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(createMenuItemSchema, values);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(
      isNew
        ? { path: '/pos/menu/items', method: 'POST', body: values, message: t('pos.setup.itemAdded') }
        : { path: `/pos/menu/items/${item.id}`, method: 'PUT', body: { ...values, expectedUpdatedAt: item.updatedAt }, message: t('pos.setup.itemUpdated') },
    );
  }

  const busy = save.isPending;
  return (
    <EditDialog id="pos-item-form" title={isNew ? t('pos.setup.addItem') : t('pos.setup.itemTitle', { name: item.name })} busy={busy} onClose={onClose} onSubmit={submit}>
      <Select label={t('pos.menuPicker.group')} value={values.categoryId} onChange={set('categoryId')} options={categories} error={errors.categoryId} disabled={busy} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Input label={t('kitchen.stockItems.name')} name="pos-item-name" value={values.name} onChange={set('name')} error={errors.name} required disabled={busy} />
        <Input label={t('kitchen.stockItems.code')} name="pos-item-code" value={values.code} onChange={set('code')} error={errors.code} disabled={busy} />
      </div>
      <Textarea label={t('stock.manual.note')} name="pos-item-description" rows={2} value={values.description} onChange={set('description')} error={errors.description} disabled={busy} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input label={t('pos.setup.priceInclTax')} name="pos-item-price" inputMode="decimal" value={values.price} onChange={set('price')} error={errors.price} required disabled={busy} />
        <Select label={t('banquet.menu.taxCategory')} value={values.taxCategory} onChange={set('taxCategory')} options={TAX_APPLIES_TO.map((value) => ({ value, label: t(`pos.taxAppliesTo.${value}`) }))} error={errors.taxCategory} disabled={busy} />
        <Select label={t('pos.setup.station')} value={values.station} onChange={set('station')} options={POS_STATIONS.map((value) => ({ value, label: t(`pos.station.${value}`) }))} error={errors.station} disabled={busy} />
      </div>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <Input label={t('pos.setup.sort')} name="pos-item-sort" type="number" min={0} value={values.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} disabled={busy} />
        <Checkbox label={t('pos.setup.onSale')} checked={values.isActive} onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))} disabled={busy} />
      </div>
      {isNew ? <p className="text-xs text-ink-muted">{t('pos.setup.imageAfterSave')}</p> : <MenuImageField item={item} disabled={busy} onChanged={setItem} />}
    </EditDialog>
  );
}

/* ══════════════════ Menü grupları ══════════════════ */

function CategoriesSection() {
  const t = useT();
  const categories = useQuery({ queryKey: posKeys.categories, queryFn: () => api('/pos/menu/categories') });
  const outlets = usePosOutlets();
  const [editing, setEditing] = useState(null);
  const outletNames = new Map((outlets.data?.items ?? []).map((outlet) => [outlet.id, outlet.name]));
  return (
    <Card
      title={t('pos.setup.section.gruplar')}
      description={t('pos.setup.categoriesHint')}
      actions={
        <Button type="button" size="sm" icon="plus" onClick={() => setEditing({})}>
          {t('pos.setup.addCategory')}
        </Button>
      }
    >
      {categories.isPending && <Spinner className="py-6" />}
      {categories.isError && <Alert tone="danger" title={t('pos.setup.categoriesFailed')}>{categories.error.message}</Alert>}
      {categories.isSuccess && categories.data.items.length === 0 && <EmptyState icon="list" title={t('pos.setup.categoriesEmpty')} description={t('pos.setup.categoriesEmptyHint')} />}
      {categories.data?.items.length > 0 && (
        <ul className="divide-y divide-line">
          {categories.data.items.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
              <span className="font-semibold text-ink">{entry.name}</span>
              {!entry.isActive && <Badge tone="neutral">{t('kitchen.common.passive')}</Badge>}
              <span className="text-xs text-ink-muted">
                {t('pos.setup.itemCount', { count: entry.itemCount })} · {entry.outletIds.length ? entry.outletIds.map((id) => outletNames.get(id) ?? '?').join(', ') : t('pos.setup.everyOutlet')}
              </span>
              <Button type="button" size="sm" variant="ghost" icon="pencil" className="ml-auto" onClick={() => setEditing(entry)}>
                {t('kitchen.common.edit')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <CategoryDialog category={editing} outlets={outlets.data?.items ?? []} onClose={() => setEditing(null)} />}
    </Card>
  );
}

/** @param {{ category: any, outlets: any[], onClose: () => void }} props */
function CategoryDialog({ category, outlets, onClose }) {
  const t = useT();
  const isNew = !category.id;
  const [values, setValues] = useState({ name: category.name ?? '', sortOrder: String(category.sortOrder ?? 0), isActive: category.isActive ?? true, outletIds: category.outletIds ?? [] });
  const [errors, setErrors] = useState({});
  const save = useSave(onClose, setErrors);

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(createMenuCategorySchema, values);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(
      isNew
        ? { path: '/pos/menu/categories', method: 'POST', body: values, message: t('pos.setup.categoryAdded') }
        : { path: `/pos/menu/categories/${category.id}`, method: 'PUT', body: { ...values, expectedUpdatedAt: category.updatedAt }, message: t('pos.setup.categoryUpdated') },
    );
  }

  const busy = save.isPending;
  return (
    <EditDialog id="pos-category-form" title={isNew ? t('pos.setup.addCategoryTitle') : t('pos.setup.categoryTitle', { name: category.name })} busy={busy} onClose={onClose} onSubmit={submit}>
      <Input label={t('kitchen.stockItems.name')} name="pos-category-name" value={values.name} onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))} error={errors.name} required disabled={busy} />
      <MultiChips
        label={t('pos.setup.soldAt')}
        allLabel={t('pos.setup.everyOutlet')}
        options={outlets.map((outlet) => ({ value: outlet.id, label: outlet.name }))}
        values={values.outletIds}
        onChange={(outletIds) => setValues((current) => ({ ...current, outletIds }))}
        error={errors.outletIds}
        disabled={busy}
      />
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <Input label={t('pos.setup.sort')} name="pos-category-sort" type="number" min={0} value={values.sortOrder} onChange={(event) => setValues((current) => ({ ...current, sortOrder: event.target.value }))} error={errors.sortOrder} disabled={busy} />
        <Checkbox label={t('pos.setup.active')} checked={values.isActive} onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))} disabled={busy} />
      </div>
    </EditDialog>
  );
}

/* ══════════════════ Masalar ══════════════════ */

function TablesSection() {
  const t = useT();
  const outlets = usePosOutlets();
  const [outletId, setOutletId] = useState('');
  const [editing, setEditing] = useState(null);
  const [bulk, setBulk] = useState(false);
  const selected = outletId || outlets.data?.items[0]?.id || '';
  const tables = useQuery({ queryKey: posKeys.tables(selected), queryFn: () => api(`/pos/outlets/${selected}/tables`), enabled: Boolean(selected) });
  if (outlets.isPending) return <Spinner className="py-6" />;
  if (!outlets.data?.items.length) return <Alert tone="info" title={t('pos.setup.addOutletFirst')}>{t('pos.setup.addOutletFirstHint')}</Alert>;
  return (
    <Card
      title={t('pos.setup.section.masalar')}
      description={t('pos.setup.tablesHint')}
      actions={
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" icon="layers" onClick={() => setBulk(true)}>
            {t('pos.setup.bulkAdd')}
          </Button>
          <Button type="button" size="sm" icon="plus" onClick={() => setEditing({ outletId: selected })}>
            {t('pos.setup.addTable')}
          </Button>
        </div>
      }
    >
      <ChoiceChips label={t('pos.common.outlet')} required options={outlets.data.items.map((outlet) => ({ value: outlet.id, label: outlet.name }))} value={selected} onChange={setOutletId} className="mb-3" />
      {tables.isPending && <Spinner className="py-6" />}
      {tables.isError && <Alert tone="danger" title={t('pos.setup.tablesFailed')}>{tables.error.message}</Alert>}
      {tables.isSuccess && tables.data.items.length === 0 && <EmptyState icon="layers" title={t('pos.setup.tablesEmpty')} description={t('pos.setup.tablesEmptyHint')} />}
      {tables.data?.items.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
          {tables.data.items.map((table) => (
            <li key={table.id}>
              <button
                type="button"
                onClick={() => setEditing(table)}
                className={`flex w-full flex-col rounded-item border px-3 py-2 text-left text-sm hover:border-ink ${table.isActive ? 'border-line' : 'border-dashed border-line-strong text-ink-muted'}`}
              >
                <span className="font-bold">{table.name}</span>
                <span className="text-xs text-ink-muted">
                  {t('pos.print.covers', { count: table.seats })}{table.zone ? ` · ${table.zone}` : ''}
                  {table.isActive ? '' : t('banquet.program.passive')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <TableDialog table={editing} outlets={outlets.data.items} onClose={() => setEditing(null)} />}
      {bulk && <BulkTablesDialog outletId={selected} onClose={() => setBulk(false)} />}
    </Card>
  );
}

/** @param {{ table: any, outlets: any[], onClose: () => void }} props */
function TableDialog({ table, outlets, onClose }) {
  const t = useT();
  const isNew = !table.id;
  const [values, setValues] = useState({ outletId: table.outletId, name: table.name ?? '', seats: String(table.seats ?? 4), zone: table.zone ?? '', isActive: table.isActive ?? true, sortOrder: String(table.sortOrder ?? 0) });
  const [errors, setErrors] = useState({});
  const save = useSave(onClose, setErrors);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(createPosTableSchema, values);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(
      isNew
        ? { path: '/pos/tables', method: 'POST', body: values, message: t('pos.setup.tableAdded') }
        : { path: `/pos/tables/${table.id}`, method: 'PUT', body: { ...values, expectedUpdatedAt: table.updatedAt }, message: t('pos.setup.tableUpdated') },
    );
  }

  const busy = save.isPending;
  return (
    <EditDialog id="pos-table-form" title={isNew ? t('pos.setup.addTable') : t('pos.check.table', { name: table.name })} busy={busy} onClose={onClose} onSubmit={submit}>
      <Select label={t('pos.common.outlet')} value={values.outletId} onChange={set('outletId')} options={outlets.map((outlet) => ({ value: outlet.id, label: outlet.name }))} error={errors.outletId} disabled={busy} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input label={t('pos.setup.tableName')} name="pos-table-name" value={values.name} onChange={set('name')} error={errors.name} required disabled={busy} />
        <Input label={t('banquet.courses.guests')} name="pos-table-seats" type="number" min={1} value={values.seats} onChange={set('seats')} error={errors.seats} disabled={busy} />
        <Input label={t('pos.setup.zone')} name="pos-table-zone" value={values.zone} onChange={set('zone')} error={errors.zone} disabled={busy} placeholder={t('pos.setup.zonePlaceholder')} />
      </div>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <Input label={t('pos.setup.sort')} name="pos-table-sort" type="number" min={0} value={values.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} disabled={busy} />
        <Checkbox label={t('pos.setup.active')} checked={values.isActive} onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))} disabled={busy} />
      </div>
    </EditDialog>
  );
}

/** Toplu masa: önek + aralık (var olan adlar atlanır). @param {{ outletId: string, onClose: () => void }} props */
function BulkTablesDialog({ outletId, onClose }) {
  const t = useT();
  const [values, setValues] = useState({ outletId, prefix: '', from: '1', to: '20', seats: '4', zone: '' });
  const [errors, setErrors] = useState({});
  const save = useSave(onClose, setErrors);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(bulkPosTablesSchema, values);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate({ path: '/pos/tables/bulk', method: 'POST', body: values, message: t('pos.setup.bulkAdded') });
  }

  const busy = save.isPending;
  return (
    <EditDialog id="pos-bulk-tables" title={t('pos.setup.bulkTitle')} busy={busy} onClose={onClose} onSubmit={submit}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input label={t('pos.setup.prefix')} name="pos-bulk-prefix" value={values.prefix} onChange={set('prefix')} error={errors.prefix} disabled={busy} placeholder={t('pos.setup.prefixPlaceholder')} />
        <Input label={t('banquet.calendar.start')} name="pos-bulk-from" type="number" min={1} value={values.from} onChange={set('from')} error={errors.from} disabled={busy} />
        <Input label={t('banquet.events.end')} name="pos-bulk-to" type="number" min={1} value={values.to} onChange={set('to')} error={errors.to} disabled={busy} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label={t('banquet.courses.guests')} name="pos-bulk-seats" type="number" min={1} value={values.seats} onChange={set('seats')} error={errors.seats} disabled={busy} />
        <Input label={t('pos.setup.zone')} name="pos-bulk-zone" value={values.zone} onChange={set('zone')} error={errors.zone} disabled={busy} />
      </div>
      <p className="text-xs text-ink-muted">
        {t('pos.setup.bulkHint')}
      </p>
    </EditDialog>
  );
}

/* ══════════════════ Satış noktaları ══════════════════ */

function OutletsSection() {
  const t = useT();
  const outlets = usePosOutlets();
  const [editing, setEditing] = useState(null);
  return (
    <Card
      title={t('pos.setup.section.noktalar')}
      description={t('pos.setup.outletsHint')}
      actions={
        <Button type="button" size="sm" icon="plus" onClick={() => setEditing({})}>
          {t('pos.setup.addOutlet')}
        </Button>
      }
    >
      {outlets.isPending && <Spinner className="py-6" />}
      {outlets.isError && <Alert tone="danger" title={t('pos.setup.outletsFailed')}>{outlets.error.message}</Alert>}
      {outlets.isSuccess && outlets.data.items.length === 0 && <EmptyState icon="utensils" title={t('pos.terminal.noOutlets')} description={t('pos.setup.outletsEmptyHint')} />}
      {outlets.data?.items.length > 0 && (
        <ul className="divide-y divide-line">
          {outlets.data.items.map((outlet) => (
            <li key={outlet.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
              <span className="font-mono text-xs text-ink-muted">{outlet.code}</span>
              <span className="font-semibold text-ink">{outlet.name}</span>
              {!outlet.isActive && <Badge tone="neutral">{t('kitchen.common.passive')}</Badge>}
              {outlet.kind !== 'DINING' && <Badge tone={OUTLET_KIND_TONES[outlet.kind]} dot={false}>{t(`pos.outletKind.${outlet.kind}`)}</Badge>}
              <Badge tone={outlet.allowRoomCharge ? 'info' : 'neutral'} dot={false}>
                {outlet.allowRoomCharge ? t('pos.setup.roomChargeOn') : t('pos.setup.roomChargeOff')}
              </Badge>
              <Button type="button" size="sm" variant="ghost" icon="pencil" className="ml-auto" onClick={() => setEditing(outlet)}>
                {t('kitchen.common.edit')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <OutletDialog outlet={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

const OUTLET_KIND_TONES = Object.freeze({ ROOM_SERVICE: 'violet', DELIVERY: 'sky' });

/**
 * Türe göre "odaya yaz": oda servisinde zorunlu (teslimde kalan folyoya), paket serviste yok (müşteri otelde değil).
 * @param {string} kind @param {boolean} current
 */
const roomChargeFor = (kind, current) => (kind === 'ROOM_SERVICE' ? true : kind === 'DELIVERY' ? false : current);

/** @param {{ outlet: any, onClose: () => void }} props */
function OutletDialog({ outlet, onClose }) {
  const t = useT();
  const isNew = !outlet.id;
  const [values, setValues] = useState({ code: outlet.code ?? '', name: outlet.name ?? '', kind: outlet.kind ?? 'DINING', allowRoomCharge: outlet.allowRoomCharge ?? true, isActive: outlet.isActive ?? true, sortOrder: String(outlet.sortOrder ?? 0) });
  const [errors, setErrors] = useState({});
  const save = useSave(onClose, setErrors);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(createPosOutletSchema, values);
    if (!checked.ok) return setErrors(checked.errors);
    if (values.kind === 'ROOM_SERVICE' && !values.allowRoomCharge) return setErrors({ allowRoomCharge: t('pos.setup.rsMustCharge') });
    setErrors({});
    save.mutate(
      isNew
        ? { path: '/pos/outlets', method: 'POST', body: values, message: t('pos.setup.outletAdded') }
        : { path: `/pos/outlets/${outlet.id}`, method: 'PUT', body: { ...values, expectedUpdatedAt: outlet.updatedAt }, message: t('pos.setup.outletUpdated') },
    );
  }

  const busy = save.isPending;
  return (
    <EditDialog id="pos-outlet-form" title={isNew ? t('pos.setup.addOutlet') : outlet.name} busy={busy} onClose={onClose} onSubmit={submit}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <Input label={t('stock.warehouses.code')} name="pos-outlet-code" value={values.code} onChange={set('code')} error={errors.code} required disabled={busy} />
        <Input label={t('kitchen.stockItems.name')} name="pos-outlet-name" value={values.name} onChange={set('name')} error={errors.name} required disabled={busy} />
      </div>
      <ChoiceChips
        label={t('kitchen.recipes.kind')}
        required
        options={POS_OUTLET_KINDS.map((value) => ({ value, label: t(`pos.outletKind.${value}`) }))}
        value={values.kind}
        onChange={(kind) => setValues((current) => ({ ...current, kind, allowRoomCharge: roomChargeFor(kind, current.allowRoomCharge) }))}
        disabled={busy}
      />
      {values.kind === 'ROOM_SERVICE' && <p className="text-xs text-ink-muted">{t('pos.setup.rsKindHint')}</p>}
      {values.kind === 'DELIVERY' && <p className="text-xs text-ink-muted">{t('pos.setup.deliveryKindHint')}</p>}
      <Checkbox
        label={t('pos.setup.roomChargeOn')}
        hint={values.kind === 'ROOM_SERVICE' ? t('pos.setup.rsChargeHint') : values.kind === 'DELIVERY' ? t('pos.setup.deliveryChargeHint') : t('pos.setup.diningChargeHint')}
        checked={values.allowRoomCharge}
        onChange={(event) => setValues((current) => ({ ...current, allowRoomCharge: event.target.checked }))}
        disabled={busy || values.kind !== 'DINING'}
      />
      {errors.allowRoomCharge && <p className="text-xs font-semibold text-danger-ink">{errors.allowRoomCharge}</p>}
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <Input label={t('pos.setup.sort')} name="pos-outlet-sort" type="number" min={0} value={values.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} disabled={busy} />
        <Checkbox label={t('pos.setup.active')} checked={values.isActive} onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))} disabled={busy} />
      </div>
    </EditDialog>
  );
}

/* ══════════════════ Politika ══════════════════ */

function SettingsSection() {
  const t = useT();
  const settings = useQuery({ queryKey: posKeys.settings, queryFn: () => api('/pos/settings') });
  const [values, setValues] = useState(null);
  const [errors, setErrors] = useState({});
  const save = useSave(() => {}, setErrors);
  useEffect(() => {
    if (settings.data) {
      const { adjustmentApprovalAmount, cashVarianceAlert, trayCharge, deliveryTargetMinutes, prepLeadMinutes, trayAlertMinutes, guestOrderingEnabled, deliveryFee, deliveryMinOrder, deliveryOrderMinutes, publicMenuEnabled } = settings.data;
      setValues({
        adjustmentApprovalAmount,
        cashVarianceAlert,
        trayCharge,
        deliveryTargetMinutes: String(deliveryTargetMinutes),
        prepLeadMinutes: String(prepLeadMinutes),
        trayAlertMinutes: String(trayAlertMinutes),
        guestOrderingEnabled,
        publicMenuEnabled: Boolean(publicMenuEnabled),
        deliveryFee: deliveryFee ?? '0.00',
        deliveryMinOrder: deliveryMinOrder ?? '0.00',
        deliveryOrderMinutes: String(deliveryOrderMinutes ?? DELIVERY_POLICY_LIMITS.deliveryOrderMinutes.min),
      });
    }
  }, [settings.data]);
  if (settings.isPending || !values) return <Spinner className="py-6" />;
  if (settings.isError) return <Alert tone="danger" title={t('banquet.setup.policyFailed')}>{settings.error.message}</Alert>;

  function submit(event) {
    event.preventDefault();
    const body = { ...values, expectedUpdatedAt: settings.data.updatedAt };
    const checked = validateWith(updatePosSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate({ path: '/pos/settings', method: 'PUT', body, message: t('pos.setup.policySaved') });
  }

  const busy = save.isPending;
  return (
    <div className="flex flex-col gap-4">
      <Card title={t('pos.setup.policyTitle')} description={t('pos.setup.policyHint')}>
        <form onSubmit={submit} noValidate className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('pos.setup.approvalAmount')}
            name="pos-approval-amount"
            inputMode="decimal"
            value={values.adjustmentApprovalAmount}
            onChange={(event) => setValues((current) => ({ ...current, adjustmentApprovalAmount: event.target.value }))}
            error={errors.adjustmentApprovalAmount}
            disabled={busy}
          />
          <Input
            label={t('pos.setup.varianceAlert')}
            name="pos-variance-alert"
            inputMode="decimal"
            value={values.cashVarianceAlert}
            onChange={(event) => setValues((current) => ({ ...current, cashVarianceAlert: event.target.value }))}
            error={errors.cashVarianceAlert}
            disabled={busy}
          />
          <p className="text-xs text-ink-muted sm:col-span-2">
            {t('pos.setup.approvalHint')}
          </p>
          <h3 className="mt-2 text-sm font-bold text-ink sm:col-span-2">{t('pos.outletKind.ROOM_SERVICE')}</h3>
          <Input
            label={t('pos.setup.trayCharge')}
            name="pos-tray-charge"
            inputMode="decimal"
            value={values.trayCharge}
            onChange={(event) => setValues((current) => ({ ...current, trayCharge: event.target.value }))}
            error={errors.trayCharge}
            disabled={busy}
          />
          <Input
            label={t('pos.setup.deliveryTarget')}
            name="pos-delivery-target"
            type="number"
            inputMode="numeric"
            min={ROOM_SERVICE_POLICY_LIMITS.deliveryTargetMinutes.min}
            max={ROOM_SERVICE_POLICY_LIMITS.deliveryTargetMinutes.max}
            value={values.deliveryTargetMinutes}
            onChange={(event) => setValues((current) => ({ ...current, deliveryTargetMinutes: event.target.value }))}
            error={errors.deliveryTargetMinutes}
            disabled={busy}
          />
          <Input
            label={t('pos.setup.prepLead')}
            name="pos-prep-lead"
            type="number"
            inputMode="numeric"
            min={ROOM_SERVICE_POLICY_LIMITS.prepLeadMinutes.min}
            max={ROOM_SERVICE_POLICY_LIMITS.prepLeadMinutes.max}
            value={values.prepLeadMinutes}
            onChange={(event) => setValues((current) => ({ ...current, prepLeadMinutes: event.target.value }))}
            error={errors.prepLeadMinutes}
            disabled={busy}
          />
          <Input
            label={t('pos.setup.trayAlert')}
            name="pos-tray-alert"
            type="number"
            inputMode="numeric"
            min={ROOM_SERVICE_POLICY_LIMITS.trayAlertMinutes.min}
            max={ROOM_SERVICE_POLICY_LIMITS.trayAlertMinutes.max}
            value={values.trayAlertMinutes}
            onChange={(event) => setValues((current) => ({ ...current, trayAlertMinutes: event.target.value }))}
            error={errors.trayAlertMinutes}
            disabled={busy}
          />
          <div className="sm:col-span-2">
            <Switch label={t('pos.setup.guestOrdering')} showLabel checked={values.guestOrderingEnabled} onChange={(guestOrderingEnabled) => setValues((current) => ({ ...current, guestOrderingEnabled }))} disabled={busy} />
            <p className="mt-1 text-xs text-ink-muted">{t('pos.setup.guestOrderingHint')}</p>
          </div>
          <DeliveryPolicyFields values={values} setValues={setValues} errors={errors} busy={busy} />
          <h3 className="mt-2 text-sm font-bold text-ink sm:col-span-2">{t('pos.menuMedia.title')}</h3>
          <div className="sm:col-span-2">
            <Switch label={t('pos.setup.publicMenu')} showLabel checked={values.publicMenuEnabled} onChange={(publicMenuEnabled) => setValues((current) => ({ ...current, publicMenuEnabled }))} disabled={busy} />
            <p className="mt-1 text-xs text-ink-muted">{t('pos.setup.publicMenuHint')}</p>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" icon="check" disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </Card>
      <PublicMenuCard enabled={Boolean(settings.data.publicMenuEnabled)} />
    </div>
  );
}

/**
 * Paket servis (modül 42) politikası: sipariş başına ücret (adisyonda ayrı kalem), en az sipariş tutarı (ücret hariç
 * ürün toplamı) ve siparişten kapıya teslim hedefi.
 * @param {{ values: any, setValues: (update: (current: any) => any) => void, errors: Record<string, string>, busy: boolean }} props
 */
function DeliveryPolicyFields({ values, setValues, errors, busy }) {
  const t = useT();
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  return (
    <>
      <h3 className="mt-2 text-sm font-bold text-ink sm:col-span-2">{t('pos.outletKind.DELIVERY')}</h3>
      <Input label={t('pos.setup.deliveryFee')} name="pos-delivery-fee" inputMode="decimal" value={values.deliveryFee} onChange={set('deliveryFee')} error={errors.deliveryFee} disabled={busy} />
      <Input label={t('pos.setup.deliveryMin')} name="pos-delivery-min" inputMode="decimal" value={values.deliveryMinOrder} onChange={set('deliveryMinOrder')} error={errors.deliveryMinOrder} disabled={busy} />
      <Input
        label={t('pos.setup.deliveryOrderMinutes')}
        name="pos-delivery-order-minutes"
        type="number"
        inputMode="numeric"
        min={DELIVERY_POLICY_LIMITS.deliveryOrderMinutes.min}
        max={DELIVERY_POLICY_LIMITS.deliveryOrderMinutes.max}
        value={values.deliveryOrderMinutes}
        onChange={set('deliveryOrderMinutes')}
        error={errors.deliveryOrderMinutes}
        disabled={busy}
      />
      <p className="self-end text-xs text-ink-muted">{t('pos.setup.deliveryPolicyHint')}</p>
    </>
  );
}
