import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { STOCK_ITEM_GROUPS, updateMinLevelSchema } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { purchasingKeys, stockKeys } from '../../lib/kitchen.js';
import { quantityText, unitText } from '../../lib/kitchenFormat.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { quantityStep } from '../../lib/purchasingFormat.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const PAGE_SIZE = 25;

/**
 * Stok mevcudu (modül 45): özet (stok değeri, eldeki malzeme, minimum altı, depo), malzeme başına
 * toplam ve depo dağılımı, yoldaki (açık sipariş kalanı), minimum seviye, hareketli ortalama maliyet
 * ve değer. Minimum seviye `stock.manage`; altına düşen satın alma önerisine girer.
 */
export function StockLevelsPage() {
  const t = useT();
  const groupOptions = [{ value: '', label: t('kitchen.stockItems.allGroups') }, ...STOCK_ITEM_GROUPS.map((value) => ({ value, label: t(`kitchen.stockGroup.${value}`) }))];
  const viewOptions = [
    { value: '', label: t('kitchen.common.any') },
    { value: 'inStock', label: t('stock.levels.inStock') },
    { value: 'belowMin', label: t('stock.levels.belowMin') },
  ];
  const can = useCan();
  const canManage = can(PERMISSIONS.STOCK_MANAGE);
  const { data: hotel } = useHotelContext();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [group, setGroup] = useState('');
  const [view, setView] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  useEffect(() => setPage(1), [search, group, view]);

  const summary = useQuery({ queryKey: stockKeys.summary, queryFn: () => api('/stock/summary') });
  const filters = { search: search || undefined, group: group || undefined, inStock: view === 'inStock' ? 'true' : undefined, belowMin: view === 'belowMin' ? 'true' : undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: stockKeys.levels(filters), queryFn: () => api(withQuery('/stock/levels', filters)), placeholderData: keepPreviousData });
  const currency = hotel?.currency;

  const columns = [
    {
      key: 'name',
      header: t('kitchen.stockItems.colItem'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{[row.code, t(`kitchen.stockGroup.${row.group}`), row.isActive ? null : t('stock.levels.inactive')].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    {
      key: 'onHand',
      header: t('stock.page.levels'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className={`block font-semibold ${row.belowMin ? 'text-warning-ink' : 'text-ink'}`}>{quantityText(row.onHand, row.unit)}</span>
          {row.warehouses.length > 1 && <span className="block text-xs text-ink-muted">{row.warehouses.map((entry) => `${entry.warehouseName} ${quantityText(entry.quantity, row.unit)}`).join(' · ')}</span>}
          {row.warehouses.length === 1 && <span className="block text-xs text-ink-muted">{row.warehouses[0].warehouseName}</span>}
        </span>
      ),
    },
    { key: 'onOrder', header: t('stock.levels.onOrder'), className: 'text-right tabular-nums', render: (row) => (Number(row.onOrder) > 0 ? quantityText(row.onOrder, row.unit) : '—') },
    {
      key: 'min',
      header: t('stock.levels.min'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="flex items-center justify-end gap-1.5">
          {row.minLevel === null ? <span className="text-ink-muted">{t('stock.levels.notTracked')}</span> : quantityText(row.minLevel, row.unit)}
          {row.belowMin && <Badge tone="warning">{t('stock.levels.below')}</Badge>}
        </span>
      ),
    },
    {
      key: 'cost',
      header: t('stock.levels.avgCost'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block">
            {formatMoney(row.unitCost, currency)}/{unitText(row.unit)}
          </span>
          {row.costUpdatedAt && <span className="block text-xs text-ink-muted">{formatDate(row.costUpdatedAt)}</span>}
        </span>
      ),
    },
    { key: 'value', header: t('stock.levels.value'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.value, currency) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label={t('stock.levels.stockValue')} value={summary.data ? formatMoney(summary.data.value, currency) : undefined} hint={t('stock.levels.stockValueHint')} icon="wallet" />
        <SummaryTile label={t('stock.levels.inStockTile')} value={summary.data?.inStock} hint={t('stock.levels.inStockHint')} icon="package" selected={view === 'inStock'} onClick={() => setView(view === 'inStock' ? '' : 'inStock')} />
        <SummaryTile
          label={t('stock.levels.belowMin')}
          value={summary.data?.belowMin}
          hint={summary.data ? t('stock.levels.tracked', { count: summary.data.tracked }) : '…'}
          icon="alertTriangle"
          tone={summary.data?.belowMin ? 'warning' : 'neutral'}
          selected={view === 'belowMin'}
          onClick={() => setView(view === 'belowMin' ? '' : 'belowMin')}
        />
        <SummaryTile label={t('stock.levels.activeWarehouses')} value={summary.data?.warehouses} hint={summary.data?.lastReceiptAt ? t('stock.levels.lastReceipt', { date: formatDate(summary.data.lastReceiptAt) }) : t('stock.levels.noReceipt')} icon="building" />
      </div>
      <Toolbar
        actions={
          summary.data?.belowMin > 0 &&
          can(PERMISSIONS.PURCHASING_REQUEST) && (
            <Link to="/satin-alma/oneriler" className="text-sm font-semibold text-ink underline">
              {t('stock.levels.suggestions')}
            </Link>
          )
        }
      >
        <Input label={t('kitchen.common.search')} name="level-search" placeholder={t('stock.manual.itemSearch')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-60" />
        <Select label={t('kitchen.stockItems.group')} name="level-group" options={groupOptions} value={group} onChange={(event) => setGroup(event.target.value)} className="w-full sm:w-52" />
        <Select label={t('stock.cost.view')} name="level-view" options={viewOptions} value={view} onChange={(event) => setView(event.target.value)} className="w-full sm:w-40" />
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
        emptyTitle={search || group || view ? t('kitchen.stockItems.emptyFiltered') : t('kitchen.stockItems.empty')}
        emptyHint={search || group || view ? undefined : t('stock.levels.emptyHint')}
        rowActions={
          canManage
            ? (row) => (
                <Button type="button" size="sm" variant="ghost" icon="sliders" onClick={() => setEditing(row)}>
                  {t('stock.levels.min')}
                </Button>
              )
            : undefined
        }
      />
      {editing && <MinLevelDialog item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** @param {{ item: any, onClose: () => void }} props */
function MinLevelDialog({ item, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [minLevel, setMinLevel] = useState(item.minLevel ?? '');
  const [error, setError] = useState(null);
  const save = useMutation({
    mutationFn: (body) => apiPut(`/stock/items/${item.stockItemId}/min-level`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      toastSuccess(t('stock.levels.minSaved', { name: item.name }));
      onClose();
    },
    onError: (failure) => {
      if (failure.fields?.minLevel) setError(failure.fields.minLevel);
      if (failure.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toastError(failure.code === 'STALE_WRITE' ? t('stock.levels.stale') : failure.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: item.updatedAt, minLevel: String(minLevel).trim() || null };
    const checked = validateWith(updateMinLevelSchema, body);
    if (!checked.ok) return setError(checked.errors.minLevel ?? t('stock.levels.invalid'));
    setError(null);
    save.mutate(body);
  }
  const busy = save.isPending;
  return (
    <Modal
      open
      size="sm"
      title={t('stock.levels.minTitle', { name: item.name })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="min-level-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="min-level-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-ink-soft">
          {t('stock.levels.minHint', { onHand: quantityText(item.onHand, item.unit) })}
        </p>
        <Input label={t('stock.levels.minLabel', { unit: unitText(item.unit) })} name="min-level" inputMode="decimal" step={quantityStep(item.unit)} value={minLevel} onChange={(event) => setMinLevel(event.target.value)} error={error ?? undefined} disabled={busy} />
      </form>
    </Modal>
  );
}
