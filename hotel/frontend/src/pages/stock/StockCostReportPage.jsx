import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MAX_STOCK_REPORT_DAYS } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { stockKeys, useWarehouses } from '../../lib/kitchen.js';
import { foodCostTone, pctText, quantityText, unitText } from '../../lib/kitchenFormat.js';
import { useHotelContext } from '../../lib/useHotel.js';

const DAY_MS = 86_400_000;
const isoDay = (date) => date.toISOString().slice(0, 10);
const daysBetween = (from, to) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS + 1;
const FOOD_COST_TONES = Object.freeze({ good: 'success', warning: 'warning', danger: 'danger' });

/**
 * Maliyet raporu (modül 44), değişmez hareket kayıtlarından (her hareket o anki ortalama maliyetle):
 * - **Malzeme bazlı:** dönemde giriş, satış düşümü, çıkış, fire, sayım farkı, transfer (depo süzgecinde net) ve
 *   bugünkü mevcut / değer. Tüketim = satış + çıkış + fire.
 * - **Ürün bazlı:** menü ürünü başına satılan adet, ciro, reçeteden düşen maliyet, brüt kâr, yemek maliyeti %.
 */
export function StockCostReportPage() {
  const t = useT();
  const viewOptions = [
    { value: 'items', label: t('stock.cost.byItem') },
    { value: 'products', label: t('stock.cost.byProduct') },
  ];
  const { data: hotel } = useHotelContext();
  const currency = hotel?.currency;
  const warehouses = useWarehouses({ includeInactive: true });
  const [view, setView] = useState('items');
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 29 * DAY_MS)));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [warehouseId, setWarehouseId] = useState('');
  const [onlyMoved, setOnlyMoved] = useState(true);

  const rangeError = from && to && to < from ? t('stock.cost.endBeforeStart') : from && to && daysBetween(from, to) > MAX_STOCK_REPORT_DAYS ? t('stock.cost.maxDays', { max: MAX_STOCK_REPORT_DAYS }) : null;
  const filters = { from, to, warehouseId: warehouseId || undefined };
  const enabled = Boolean(from && to && !rangeError);
  const items = useQuery({ queryKey: stockKeys.costReport(filters), queryFn: () => api(withQuery('/stock/reports/cost', filters)), enabled: enabled && view === 'items' });
  const products = useQuery({ queryKey: stockKeys.productReport(filters), queryFn: () => api(withQuery('/stock/reports/products', filters)), enabled: enabled && view === 'products' });
  const report = view === 'items' ? items : products;

  const itemRows = useMemo(() => {
    const rows = items.data?.items ?? [];
    if (!onlyMoved) return rows;
    return rows.filter((row) => ['receiptQty', 'saleQty', 'issueQty', 'wasteQty', 'countQty', 'transferQty'].some((key) => Number(row[key]) !== 0));
  }, [items.data, onlyMoved]);

  const signed = (value, unit) => {
    const number = Number(value);
    if (number === 0) return <span className="text-ink-muted">—</span>;
    return `${number > 0 ? '+' : ''}${quantityText(value, unit)}`;
  };
  const qtyCost = (qty, cost, unit, negative = false) =>
    Number(qty) === 0 ? <span className="text-ink-muted">—</span> : (
      <span className="block">
        <span className="block">{quantityText(qty, unit)}</span>
        <span className={`block text-xs ${negative ? 'text-sec-strong' : 'text-ink-muted'}`}>{formatMoney(cost, currency)}</span>
      </span>
    );

  const itemColumns = [
    {
      key: 'name',
      header: t('kitchen.stockItems.colItem'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{[row.code, t(`kitchen.stockGroup.${row.group}`)].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    { key: 'receipt', header: t('stock.cost.receipt'), className: 'text-right tabular-nums', render: (row) => qtyCost(row.receiptQty, row.receiptCost, row.unit) },
    { key: 'sale', header: t('stock.cost.sale'), className: 'text-right tabular-nums', render: (row) => qtyCost(row.saleQty, row.saleCost, row.unit) },
    { key: 'issue', header: t('stock.cost.issue'), className: 'text-right tabular-nums', render: (row) => qtyCost(row.issueQty, row.issueCost, row.unit) },
    { key: 'waste', header: t('stock.cost.waste'), className: 'text-right tabular-nums', render: (row) => qtyCost(row.wasteQty, row.wasteCost, row.unit, true) },
    {
      key: 'count',
      header: t('stock.cost.countDiff'),
      className: 'text-right tabular-nums',
      render: (row) => (Number(row.countQty) === 0 ? <span className="text-ink-muted">—</span> : (
        <span className="block">
          <span className={`block ${Number(row.countQty) < 0 ? 'text-sec-strong' : 'text-success-ink'}`}>{signed(row.countQty, row.unit)}</span>
          <span className="block text-xs text-ink-muted">{formatMoney(row.countCost, currency)}</span>
        </span>
      )),
    },
    ...(warehouseId ? [{ key: 'transfer', header: t('stock.cost.transferNet'), className: 'text-right tabular-nums', render: (row) => signed(row.transferQty, row.unit) }] : []),
    {
      key: 'value',
      header: t('stock.cost.todayValue'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block font-semibold">{quantityText(row.onHand, row.unit)}</span>
          <span className="block text-xs text-ink-muted">
            {formatMoney(row.value, currency)} · {formatMoney(row.unitCost, currency)}/{unitText(row.unit)}
          </span>
        </span>
      ),
    },
  ];
  const productColumns = [
    {
      key: 'name',
      header: t('stock.cost.product'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{[row.code, row.category, row.hasRecipe ? null : t('stock.cost.noRecipeShort')].filter(Boolean).join(' · ')}</span>
        </span>
      ),
    },
    { key: 'sold', header: t('stock.cost.sold'), className: 'text-right tabular-nums', render: (row) => (row.comped ? t('stock.cost.soldComped', { sold: row.sold, comped: row.comped }) : row.sold) },
    { key: 'revenue', header: t('stock.cost.revenue'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.revenue, currency) },
    { key: 'cost', header: t('stock.cost.itemCost'), className: 'text-right tabular-nums', render: (row) => (row.hasRecipe ? formatMoney(row.cost, currency) : <span className="text-ink-muted">{t('stock.cost.noRecipe')}</span>) },
    { key: 'margin', header: t('kitchen.editor.grossProfit'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.margin, currency) },
    {
      key: 'pct',
      header: t('stock.cost.foodCost'),
      className: 'text-right tabular-nums',
      render: (row) => (row.foodCostPct === null ? <span className="text-ink-muted">—</span> : <Badge tone={FOOD_COST_TONES[foodCostTone(Number(row.foodCostPct))] ?? 'neutral'}>{pctText(row.foodCostPct)}</Badge>),
    },
  ];

  const totals = report.data?.totals;
  return (
    <div className="flex flex-col gap-4">
      <Toolbar actions={<ChoiceChips label={t('stock.cost.view')} options={viewOptions} value={view} onChange={setView} />}>
        <Input label={t('stock.cost.from')} name="report-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} error={rangeError ?? undefined} className="w-full sm:w-40" />
        <Input label={t('stock.cost.to')} name="report-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
        <Select
          label={t('stock.manual.warehouse')}
          name="report-warehouse"
          options={[{ value: '', label: t('stock.common.allWarehouses') }, ...(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))]}
          value={warehouseId}
          onChange={(event) => setWarehouseId(event.target.value)}
          className="w-full sm:w-48"
        />
        {view === 'items' && (
          <Select label={t('stock.cost.rows')} name="report-rows" options={[{ value: 'moved', label: t('stock.cost.rowsMoved') }, { value: 'all', label: t('stock.cost.rowsAll') }]} value={onlyMoved ? 'moved' : 'all'} onChange={(event) => setOnlyMoved(event.target.value === 'moved')} className="w-full sm:w-56" />
        )}
      </Toolbar>
      {view === 'items' ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <SummaryTile label={t('stock.cost.receipt')} value={totals ? formatMoney(totals.receiptCost, currency) : undefined} hint={t('stock.cost.receiptHint')} icon="download" />
          <SummaryTile label={t('stock.cost.consumption')} value={totals ? formatMoney(totals.consumptionCost, currency) : undefined} hint={totals ? t('stock.cost.consumptionHint', { sale: formatMoney(totals.saleCost, currency), issue: formatMoney(totals.issueCost, currency) }) : t('stock.cost.consumptionFormula')} icon="utensils" />
          <SummaryTile label={t('stock.cost.waste')} value={totals ? formatMoney(totals.wasteCost, currency) : undefined} hint={t('stock.cost.wasteHint')} icon="trash" tone={totals && Number(totals.wasteCost) > 0 ? 'warning' : 'neutral'} />
          <SummaryTile label={t('stock.cost.countDiff')} value={totals ? formatMoney(totals.countCost, currency) : undefined} hint={t('stock.cost.countHint')} icon="clipboard" tone={totals && Number(totals.countCost) < 0 ? 'danger' : 'neutral'} />
          <SummaryTile label={t('stock.cost.todayValueTile')} value={totals ? formatMoney(totals.value, currency) : undefined} hint={warehouseId ? t('stock.cost.selectedWarehouse') : t('stock.cost.allWarehousesHint')} icon="wallet" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile label={t('stock.cost.revenue')} value={totals ? formatMoney(totals.revenue, currency) : undefined} hint={t('stock.cost.revenueHint')} icon="banknote" />
          <SummaryTile label={t('stock.cost.itemCost')} value={totals ? formatMoney(totals.cost, currency) : undefined} hint={t('stock.cost.itemCostHint')} icon="utensils" />
          <SummaryTile label={t('kitchen.editor.grossProfit')} value={totals ? formatMoney(totals.margin, currency) : undefined} hint={t('stock.cost.marginHint')} icon="wallet" />
          <SummaryTile label={t('stock.cost.foodCost')} value={totals?.foodCostPct ? pctText(totals.foodCostPct) : '—'} hint={t('stock.cost.foodCostHint')} icon="percent" tone={totals?.foodCostPct ? FOOD_COST_TONES[foodCostTone(Number(totals.foodCostPct))] ?? 'neutral' : 'neutral'} />
        </div>
      )}
      <DataTable
        columns={view === 'items' ? itemColumns : productColumns}
        rows={view === 'items' ? itemRows : products.data?.items}
        isLoading={enabled && report.isPending}
        isFetching={report.isFetching}
        error={report.isError ? report.error : null}
        onRetry={() => report.refetch()}
        emptyTitle={rangeError ? t('stock.cost.fixRange') : view === 'items' ? t('stock.cost.noMovements') : t('stock.cost.noSales')}
        emptyHint={view === 'items' ? t('stock.cost.itemsHint') : t('stock.cost.productsHint')}
      />
    </div>
  );
}
