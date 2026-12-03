import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PURCHASE_ORDER_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { dayText } from '../../lib/banquet.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { purchasingKeys } from '../../lib/kitchen.js';
import { useDebounced } from '../../lib/pos.js';
import { ORDER_STATUS_TONES } from '../../lib/purchasingFormat.js';

const PAGE_SIZE = 25;
/** "Teslim bekleyen" sanal filtresi: onaylı + kısmen teslim. */
const OPEN_FILTER = 'OPEN';

/**
 * Satın alma siparişleri (modül 45): numara, tedarikçi, tur, beklenen teslim (gecikme uyarısı),
 * tutar ve teslim alınan, durum. Arama: sipariş no, tedarikçi ya da malzeme.
 */
export function OrdersPage() {
  const t = useT();
  const statusOptions = [
    { value: '', label: t('kitchen.common.any') },
    { value: OPEN_FILTER, label: t('purchasing.orders.awaiting') },
    ...PURCHASE_ORDER_STATUSES.map((value) => ({ value, label: t(`purchasing.orderStatus.${value}`) })),
  ];
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [status, setStatus] = useState(OPEN_FILTER);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, status, from, to]);

  const invalidRange = from && to && to < from;
  const filters = {
    search: search || undefined,
    status: status && status !== OPEN_FILTER ? status : undefined,
    open: status === OPEN_FILTER ? 'true' : undefined,
    from: from || undefined,
    to: to || undefined,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useQuery({ queryKey: purchasingKeys.orders(filters), queryFn: () => api(withQuery('/purchasing/orders', filters)), placeholderData: keepPreviousData, enabled: !invalidRange });

  const columns = [
    {
      key: 'number',
      header: t('purchasing.common.order'),
      render: (row) => (
        <Link to={`/satin-alma/siparisler/${row.id}`} className="block hover:underline">
          <span className="block font-mono font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">{row.round ? t('purchasing.common.roundNo', { number: row.round.number }) : '—'}</span>
        </Link>
      ),
    },
    { key: 'supplier', header: t('purchasing.common.supplier'), render: (row) => <span className="font-semibold text-ink">{row.supplierName}</span> },
    {
      key: 'expected',
      header: t('purchasing.common.expectedOn'),
      render: (row) => (
        <span className="flex items-center gap-1.5">
          {dayText(row.expectedOn)}
          {row.late && <Badge tone="danger">{t('purchasing.common.late')}</Badge>}
        </span>
      ),
    },
    { key: 'lines', header: t('purchasing.common.lines'), className: 'text-right tabular-nums', render: (row) => row.lines },
    { key: 'total', header: t('purchasing.common.totalInclVat'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.grandTotal, row.currency) },
    { key: 'received', header: t('purchasing.common.received'), className: 'text-right tabular-nums', render: (row) => (Number(row.receivedTotal) > 0 ? formatMoney(row.receivedTotal, row.currency) : '—') },
    { key: 'created', header: t('purchasing.common.created'), render: (row) => formatDate(row.createdAt) },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={ORDER_STATUS_TONES[row.status]}>{t(`purchasing.orderStatus.${row.status}`)}</Badge> },
  ];
  const filtered = search || (status && status !== OPEN_FILTER) || from || to;

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Input label={t('kitchen.common.search')} name="order-search" placeholder={t('purchasing.orders.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-64" />
        <Select label={t('kitchen.common.status')} name="order-status" options={statusOptions} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-48" />
        <Input label={t('purchasing.orders.from')} name="order-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} error={invalidRange ? t('stock.cost.endBeforeStart') : undefined} className="w-full sm:w-40" />
        <Input label={t('purchasing.orders.to')} name="order-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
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
        emptyTitle={filtered ? t('purchasing.orders.emptyFiltered') : status === OPEN_FILTER ? t('purchasing.orders.emptyOpen') : t('purchasing.orders.empty')}
        emptyHint={filtered ? undefined : t('purchasing.orders.emptyHint')}
      />
    </div>
  );
}
