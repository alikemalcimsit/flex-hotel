import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge, Card, Icon, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { dayText } from '../../lib/banquet.js';
import { formatDate, formatMoney, formatPercent } from '../../lib/format.js';
import { purchasingKeys, usePurchasingLive, useWarehouses } from '../../lib/kitchen.js';
import { quantityText, unitText } from '../../lib/kitchenFormat.js';
import { useDebounced } from '../../lib/pos.js';

const PAGE_SIZE = 25;

/**
 * Mal kabuller / irsaliyeler (modül 45): numara, irsaliye, kabul günü, tedarikçi, sipariş, depo,
 * tutar (KDV dahil) ve vade. Arama: mal kabul / irsaliye / sipariş no, tedarikçi.
 */
export function ReceiptsPage() {
  const t = useT();
  const warehouses = useWarehouses({ includeInactive: true });
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [warehouseId, setWarehouseId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, warehouseId, from, to]);

  const invalidRange = from && to && to < from;
  const filters = { search: search || undefined, warehouseId: warehouseId || undefined, from: from || undefined, to: to || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: purchasingKeys.receipts(filters), queryFn: () => api(withQuery('/purchasing/receipts', filters)), placeholderData: keepPreviousData, enabled: !invalidRange });

  const columns = [
    {
      key: 'number',
      header: t('purchasing.page.receipts'),
      render: (row) => (
        <Link to={`/satin-alma/mal-kabul/${row.id}`} className="block hover:underline">
          <span className="block font-mono font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">{t('purchasing.receipts.waybill', { number: row.waybillNumber })}</span>
        </Link>
      ),
    },
    { key: 'on', header: t('purchasing.receipts.receivedOn'), render: (row) => dayText(row.receivedOn) },
    { key: 'supplier', header: t('purchasing.common.supplier'), render: (row) => <span className="font-semibold text-ink">{row.supplier.name}</span> },
    {
      key: 'order',
      header: t('purchasing.common.order'),
      render: (row) => (
        <Link to={`/satin-alma/siparisler/${row.order.id}`} className="font-mono hover:underline">
          {row.order.number}
        </Link>
      ),
    },
    { key: 'warehouse', header: t('stock.manual.warehouse'), render: (row) => row.warehouse.name },
    { key: 'total', header: t('purchasing.common.totalInclVat'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.grandTotal, row.currency) },
    {
      key: 'due',
      header: t('purchasing.receipts.due'),
      render: (row) => (
        <span className="flex items-center gap-1.5">
          {dayText(row.dueDate)}
          {row.closedShort && <Badge tone="neutral">{t('purchasing.order.closedShortBadge')}</Badge>}
        </span>
      ),
    },
  ];
  const filtered = search || warehouseId || from || to;

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Input label={t('kitchen.common.search')} name="receipt-search" placeholder={t('purchasing.receipts.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-72" />
        <Select
          label={t('stock.manual.warehouse')}
          name="receipt-warehouse"
          options={[{ value: '', label: t('stock.common.allWarehouses') }, ...(warehouses.data ?? []).map((entry) => ({ value: entry.id, label: entry.name }))]}
          value={warehouseId}
          onChange={(event) => setWarehouseId(event.target.value)}
          className="w-full sm:w-48"
        />
        <Input label={t('purchasing.receipts.from')} name="receipt-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} error={invalidRange ? t('stock.cost.endBeforeStart') : undefined} className="w-full sm:w-40" />
        <Input label={t('purchasing.receipts.to')} name="receipt-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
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
        emptyTitle={filtered ? t('purchasing.receipts.emptyFiltered') : t('purchasing.receipts.empty')}
        emptyHint={filtered ? undefined : t('purchasing.receipts.emptyHint')}
      />
    </div>
  );
}

/**
 * Mal kabul belgesi: satırlar (gelen, sipariş, toplam alınan, fiyat, tutar), vade ve depo.
 */
export function ReceiptPage() {
  const t = useT();
  const { receiptId } = useParams();
  usePurchasingLive();
  const query = useQuery({ queryKey: purchasingKeys.receipt(receiptId), queryFn: () => api(`/purchasing/receipts/${receiptId}`) });
  const back = (
    <Link to="/satin-alma/mal-kabul" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
      <Icon name="arrowLeft" className="size-4" /> {t('purchasing.order.receipts')}
    </Link>
  );
  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <QueryFallback query={query} errorTitle={t('purchasing.receipts.loadFailed')} />
      </div>
    );
  }
  const receipt = query.data;
  return (
    <div className="flex flex-col gap-6">
      {back}
      <PageHeader
        title={`${receipt.number} · ${receipt.supplier.name}`}
        description={t('purchasing.receipts.meta', { waybill: receipt.waybillNumber, date: dayText(receipt.receivedOn), warehouse: receipt.warehouse.name, by: receipt.receivedBy, created: formatDate(receipt.createdAt) })}
        actions={
          <Link to={`/satin-alma/siparisler/${receipt.order.id}`} className="font-mono text-sm font-semibold text-ink hover:underline">
            {t('purchasing.receipts.orderLink', { number: receipt.order.number })}
          </Link>
        }
      />
      {receipt.note && <p className="text-sm text-ink-soft">{t('kitchen.print.note', { note: receipt.note })}</p>}
      <Card title={t('purchasing.common.lineCount', { count: receipt.lines.length })} description={`${t('purchasing.receipts.payable', { amount: formatMoney(receipt.grandTotal, receipt.currency), date: dayText(receipt.dueDate) })}${receipt.closedShort ? t('purchasing.receipts.closedShortNote') : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2 pr-2">{t('kitchen.stockItems.colItem')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.receive.incoming')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.order')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.unitPrice')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.exclVat')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.vat')}</th>
                <th className="py-2 text-right">{t('purchasing.openLines.total')}</th>
              </tr>
            </thead>
            <tbody>
              {receipt.lines.map((line) => (
                <tr key={line.id} className="border-b border-line last:border-0">
                  <td className="py-2 pr-2 font-semibold text-ink">{line.name}</td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{quantityText(line.quantity, line.unit)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums text-ink-muted">{quantityText(line.ordered, line.unit)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {formatMoney(line.unitPrice, receipt.currency)}/{unitText(line.unit)}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatMoney(line.netAmount, receipt.currency)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {formatMoney(line.taxAmount, receipt.currency)} <span className="text-xs text-ink-muted">{formatPercent(line.taxRatePct)}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(line.total, receipt.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="mt-3 flex flex-wrap justify-end gap-6 text-sm">
          <div>
            <dt className="text-ink-muted">{t('purchasing.common.exclVat')}</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(receipt.netTotal, receipt.currency)}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t('purchasing.common.vat')}</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(receipt.taxTotal, receipt.currency)}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t('purchasing.common.grandTotal')}</dt>
            <dd className="text-lg font-semibold tabular-nums">{formatMoney(receipt.grandTotal, receipt.currency)}</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
