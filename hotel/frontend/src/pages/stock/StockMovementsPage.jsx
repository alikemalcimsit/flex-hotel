import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { STOCK_MOVEMENT_KINDS } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { recipeKeys, stockKeys, useWarehouses } from '../../lib/kitchen.js';
import { quantityText, unitText } from '../../lib/kitchenFormat.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { ManualMovementDialog } from './ManualMovementDialog.jsx';

const PAGE_SIZE = 50;
/** Tür rozeti: giriş yeşil, transfer / sayım nötr-bilgi, çıkış / fire / satış uyarı. */
const KIND_TONES = Object.freeze({ RECEIPT: 'success', TRANSFER_IN: 'info', TRANSFER_OUT: 'info', COUNT_ADJUST: 'violet', SALE: 'sky', ISSUE: 'warning', WASTE: 'danger' });

/**
 * Stok hareketleri (modül 45 + 44): değişmez kayıtlar, en yeni önce — tür, malzeme, depo, miktar, birim
 * maliyet, hareket sonrası mevcut ve ortalama maliyet, kaynak belge (mal kabul, sayım, adisyon; elle harekette
 * not). Filtre: malzeme, depo, tür, gün aralığı (otelin günü). "Hareket gir": çıkış / fire / transfer (`stock.manage`).
 */
export function StockMovementsPage() {
  const t = useT();
  const kindOptions = [{ value: '', label: t('stock.movements.allKinds') }, ...STOCK_MOVEMENT_KINDS.map((value) => ({ value, label: t(`stock.movementKind.${value}`) }))];
  const can = useCan();
  const canManage = can(PERMISSIONS.STOCK_MANAGE);
  const { data: hotel } = useHotelContext();
  const warehouses = useWarehouses({ includeInactive: true });
  const [item, setItem] = useState(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [entering, setEntering] = useState(false);
  useEffect(() => setPage(1), [item, warehouseId, kind, from, to]);

  const invalidRange = from && to && to < from;
  const filters = { stockItemId: item?.id, warehouseId: warehouseId || undefined, kind: kind || undefined, from: from || undefined, to: to || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: stockKeys.movements(filters), queryFn: () => api(withQuery('/stock/movements', filters)), placeholderData: keepPreviousData, enabled: !invalidRange });
  const currency = hotel?.currency;

  const columns = [
    { key: 'at', header: t('stock.movements.at'), className: 'whitespace-nowrap', render: (row) => formatDateTime(row.occurredAt) },
    { key: 'kind', header: t('kitchen.recipes.kind'), render: (row) => <Badge tone={KIND_TONES[row.kind] ?? 'neutral'}>{t(`stock.movementKind.${row.kind}`, row.kind)}</Badge> },
    {
      key: 'item',
      header: t('kitchen.stockItems.colItem'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.stockItem.name}</span>
          <span className="block text-xs text-ink-muted">{[row.warehouse.name, row.menuItem?.name].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    { key: 'quantity', header: t('kitchen.print.colQuantity'), className: 'text-right tabular-nums font-semibold', render: (row) => `${Number(row.quantity) > 0 ? '+' : ''}${quantityText(row.quantity, row.stockItem.unit)}` },
    {
      key: 'cost',
      header: t('kitchen.stockItems.colUnitCost'),
      className: 'text-right tabular-nums',
      render: (row) => `${formatMoney(row.unitCost, currency)}/${unitText(row.stockItem.unit)}`,
    },
    { key: 'total', header: t('stock.movements.total'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.totalCost, currency) },
    {
      key: 'after',
      header: t('stock.movements.after'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block">{quantityText(row.onHandAfter, row.stockItem.unit)}</span>
          <span className="block text-xs text-ink-muted">{formatMoney(row.avgCostAfter, currency)}</span>
        </span>
      ),
    },
    {
      key: 'source',
      header: t('kitchen.editor.colSource'),
      render: (row) => {
        const link = row.source.type === 'GoodsReceipt' ? `/satin-alma/mal-kabul/${row.source.id}` : row.source.type === 'StockCount' ? `/stok/sayim/${row.source.id}` : row.source.type === 'PosCheck' ? `/pos/adisyon/${row.source.id}` : null;
        return link && row.source.number ? (
          <span className="block">
            <Link to={link} className="font-mono text-xs font-semibold text-ink hover:underline">
              {row.source.number}
            </Link>
            {row.source.type !== 'PosCheck' && row.note && <span className="block text-xs text-ink-muted">{row.note}</span>}
          </span>
        ) : (
          <span className="text-xs text-ink-muted">{row.note ?? '—'}</span>
        );
      },
    },
  ];
  const filtered = item || warehouseId || kind || from || to;

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setEntering(true)}>
              {t('stock.movements.enter')}
            </Button>
          )
        }
      >
        <div className="w-full sm:w-72">
          {item ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-ink-soft">{t('kitchen.stockItems.colItem')}</span>
              <div className="flex items-center justify-between gap-2 rounded-item border border-line-strong bg-surface px-3 py-2 text-sm">
                <span className="truncate font-semibold">{item.name}</span>
                <button type="button" className="text-xs text-ink-muted underline hover:text-ink" onClick={() => setItem(null)}>
                  {t('stock.movements.clear')}
                </button>
              </div>
            </div>
          ) : (
            <SearchPicker
              label={t('kitchen.stockItems.colItem')}
              placeholder={t('stock.count.search')}
              queryOf={(search) => ({ queryKey: recipeKeys.stock({ search, picker: true }), queryFn: () => api(withQuery('/recipes/stock-items', { search: search || undefined, page: 1, pageSize: 30 })) })}
              itemsOf={(data) => data?.items ?? []}
              renderItem={(entry) => <span className="font-semibold">{entry.name}</span>}
              onPick={(entry) => setItem({ id: entry.id, name: entry.name })}
              emptyText={t('stock.manual.noItems')}
            />
          )}
        </div>
        <Select
          label={t('stock.manual.warehouse')}
          name="movement-warehouse"
          options={[{ value: '', label: t('stock.common.allWarehouses') }, ...(warehouses.data ?? []).map((entry) => ({ value: entry.id, label: entry.name }))]}
          value={warehouseId}
          onChange={(event) => setWarehouseId(event.target.value)}
          className="w-full sm:w-48"
        />
        <Select label={t('kitchen.recipes.kind')} name="movement-kind" options={kindOptions} value={kind} onChange={(event) => setKind(event.target.value)} className="w-full sm:w-48" />
        <Input label={t('stock.cost.from')} name="movement-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} error={invalidRange ? t('stock.cost.endBeforeStart') : undefined} className="w-full sm:w-40" />
        <Input label={t('stock.cost.to')} name="movement-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending && !invalidRange}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={filtered ? t('stock.movements.emptyFiltered') : t('stock.movements.empty')}
        emptyHint={filtered ? undefined : t('stock.movements.emptyHint')}
      />
      {entering && <ManualMovementDialog onClose={() => setEntering(false)} />}
    </div>
  );
}
