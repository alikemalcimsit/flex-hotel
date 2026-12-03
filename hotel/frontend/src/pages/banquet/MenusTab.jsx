import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TAX_APPLIES_TO, createBanquetMenuSchema, updateBanquetMenuSchema } from '@hotelos/hotel-contracts';
import { Badge, Button, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { banquetKeys } from '../../lib/banquet.js';
import { formatMoney } from '../../lib/format.js';
import { useFnbLive } from '../../lib/kitchen.js';
import { allergenText, foodCostTone, pctText } from '../../lib/kitchenFormat.js';
import { catalogFormOf, catalogPayloadOf } from '../../lib/menuForm.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { CoursesEditor } from './CoursesEditor.jsx';

const PAGE_SIZE = 25;

/**
 * Set menü kataloğu (modül 43): kurslar, yemekler, kişi başı fiyat (vergi dahil), en az kişi.
 * Reçete görme izni olana kişi başı maliyet ve gıda maliyeti yüzdesi (seçmeli kursta en pahalı
 * seçenekle). Yazmak `banquet.setup`. Etkinliğe seçilince kopyası alınır.
 */
export function MenusTab() {
  const t = useT();
  const activeOptions = [
    { value: 'true', label: t('banquet.venueStatus.ACTIVE') },
    { value: 'false', label: t('kitchen.common.passive') },
    { value: '', label: t('kitchen.common.any') },
  ];
  const can = useCan();
  const canSetup = can(PERMISSIONS.BANQUET_SETUP);
  const showCost = can(PERMISSIONS.RECIPES_VIEW);
  const { data: hotel } = useHotelContext();
  useFnbLive();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [active, setActive] = useState('true');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  useEffect(() => setPage(1), [search, active]);

  const filters = { search: search || undefined, active: active || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: banquetKeys.menus(filters), queryFn: () => api(withQuery('/banquet/menus', filters)), placeholderData: keepPreviousData });

  const columns = [
    {
      key: 'name',
      header: t('banquet.menus.colMenu'),
      render: (row) => (
        <span className="block max-w-sm">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{[row.code, t('banquet.menus.counts', { courses: row.courseCount, dishes: row.dishCount }), row.minGuests ? t('banquet.menus.minGuests', { count: row.minGuests }) : null].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    {
      key: 'price',
      header: t('banquet.items.perPerson'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block font-semibold">{formatMoney(row.pricePerPerson, hotel?.currency)}</span>
          <span className="block text-xs text-ink-muted">{t('banquet.menus.net', { amount: formatMoney(row.netPricePerPerson) })}</span>
        </span>
      ),
    },
    ...(showCost
      ? [
          {
            key: 'cost',
            header: t('banquet.menus.colCost'),
            className: 'text-right tabular-nums',
            render: (row) => (
              <span className="flex flex-col items-end gap-1">
                <span>{formatMoney(row.cost.perGuest, hotel?.currency)}</span>
                <Badge tone={foodCostTone(row.cost.foodCostPct)}>{pctText(row.cost.foodCostPct)}</Badge>
                {row.cost.missing > 0 && <span className="text-xs font-semibold text-warning-ink">{t('banquet.menus.missingCost')}</span>}
              </span>
            ),
          },
        ]
      : []),
    { key: 'allergens', header: t('kitchen.stockItems.colAllergens'), render: (row) => <span className="text-xs text-ink-soft">{allergenText(row.allergens)}</span> },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? t('banquet.venueStatus.ACTIVE') : t('kitchen.common.passive')}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canSetup && (
            <Button type="button" icon="plus" onClick={() => setEditing({ id: null })}>
              {t('banquet.menus.new')}
            </Button>
          )
        }
      >
        <Input label={t('kitchen.common.search')} name="menu-search" placeholder={t('banquet.menus.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-64" />
        <Select label={t('kitchen.common.status')} name="menu-active" options={activeOptions} value={active} onChange={(event) => setActive(event.target.value)} className="w-full sm:w-40" />
      </Toolbar>
      {showCost && <p className="text-xs text-ink-muted">{t('banquet.menus.costNote')}</p>}
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search ? t('banquet.menus.emptyFiltered') : t('banquet.menus.empty')}
        emptyHint={canSetup && !search ? t('banquet.menus.emptyHint') : undefined}
        rowActions={(row) => (
          <Button type="button" size="sm" variant="ghost" icon={canSetup ? 'pencil' : 'eye'} onClick={() => setEditing({ id: row.id })}>
            {canSetup ? t('kitchen.common.edit') : t('banquet.menus.show')}
          </Button>
        )}
      />
      {editing && <CatalogMenuDialog menuId={editing.id} readOnly={!canSetup} currency={hotel?.currency} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** @param {{ menuId: string | null, readOnly: boolean, currency?: string, onClose: () => void }} props */
function CatalogMenuDialog({ menuId, readOnly, currency, onClose }) {
  const t = useT();
  const detail = useQuery({ queryKey: banquetKeys.menu(menuId), queryFn: () => api(`/banquet/menus/${menuId}`), enabled: Boolean(menuId) });
  if (menuId && (detail.isPending || detail.isError)) {
    return (
      <Modal open size="sm" title={t('banquet.menus.colMenu')} onClose={onClose}>
        {detail.isPending ? <Spinner /> : <QueryFallback query={detail} errorTitle={t('banquet.menus.loadFailed')} />}
      </Modal>
    );
  }
  return <CatalogMenuForm menu={menuId ? detail.data : null} readOnly={readOnly} currency={currency} onClose={onClose} />;
}

/** @param {{ menu: any | null, readOnly: boolean, currency?: string, onClose: () => void }} props */
function CatalogMenuForm({ menu, readOnly, currency, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => catalogFormOf(menu));
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const save = useMutation({
    mutationFn: (body) => (menu ? api(`/banquet/menus/${menu.id}`, { method: 'PUT', body: JSON.stringify(body) }) : apiPost('/banquet/menus', body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastSuccess(menu ? t('banquet.menus.saved') : t('banquet.menus.added'));
      onClose();
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastError(error.code === 'STALE_WRITE' ? t('banquet.menus.stale') : error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = catalogPayloadOf(form, menu?.updatedAt ?? null);
    const checked = validateWith(menu ? updateBanquetMenuSchema : createBanquetMenuSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      toastError(t('banquet.menu.formErrors'));
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const busy = save.isPending;
  const disabled = readOnly || busy;
  return (
    <Modal
      open
      size="xl"
      title={menu ? menu.name : t('banquet.menus.new')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {readOnly ? t('common.close') : t('common.cancel')}
          </Button>
          {!readOnly && (
            <Button type="submit" form="catalog-menu-form" icon="check" disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          )}
        </>
      }
    >
      <form id="catalog-menu-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <Input label={t('banquet.menu.name')} name="catalog-name" value={form.name} onChange={set('name')} error={errors.name} required disabled={disabled} className="md:col-span-2" />
          <Input label={t('stock.warehouses.code')} name="catalog-code" value={form.code} onChange={set('code')} error={errors.code} disabled={disabled} />
          <Input label={t('banquet.menus.minLabel')} name="catalog-min" type="number" min={1} value={form.minGuests} onChange={set('minGuests')} error={errors.minGuests} disabled={disabled} />
          <Input label={t('banquet.menu.priceLabel', { currency: currency ?? '' })} name="catalog-price" inputMode="decimal" value={form.pricePerPerson} onChange={set('pricePerPerson')} error={errors.pricePerPerson} required disabled={disabled} />
          <Select label={t('banquet.menu.taxCategory')} name="catalog-tax" options={TAX_APPLIES_TO.map((value) => ({ value, label: t(`pos.taxAppliesTo.${value}`) }))} value={form.taxCategory} onChange={set('taxCategory')} error={errors.taxCategory} disabled={disabled} />
          <Textarea label={t('banquet.menus.description')} name="catalog-description" rows={2} value={form.description} onChange={set('description')} error={errors.description} disabled={disabled} className="md:col-span-2" />
          {menu && !readOnly && (
            <Checkbox label={t('banquet.venueStatus.ACTIVE')} hint={t('banquet.menus.activeHint')} checked={form.isActive} onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))} disabled={busy} className="md:col-span-4" />
          )}
        </div>
        <CoursesEditor courses={form.courses} onChange={(courses) => setForm((current) => ({ ...current, courses }))} withCounts={false} errors={errors} disabled={disabled} currency={currency} />
      </form>
    </Modal>
  );
}
