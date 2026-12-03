import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PURCHASE_REQUEST_SOURCES, PURCHASE_REQUEST_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { dayText } from '../../lib/banquet.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { purchasingKeys } from '../../lib/kitchen.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { REQUEST_STATUS_TONES } from '../../lib/purchasingFormat.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { NewRequestDialog } from './NewRequestDialog.jsx';

const PAGE_SIZE = 25;

/**
 * Satın alma talepleri (modül 43 / 45): numara, kaynak (banket ihtiyacı, elle, minimum stok),
 * ihtiyaç günü, malzeme / etkinlik sayısı, tahmini tutar, durum (açık → teklif / siparişte →
 * siparişe döndü). Arama: numara ya da malzeme adı. Elle talep `purchasing.request`.
 */
export function PurchaseRequestsPage() {
  const t = useT();
  const statusOptions = [{ value: '', label: t('kitchen.common.any') }, ...PURCHASE_REQUEST_STATUSES.map((value) => ({ value, label: t(`purchasing.requestStatus.${value}`) }))];
  const sourceOptions = [{ value: '', label: t('purchasing.requests.allSources') }, ...PURCHASE_REQUEST_SOURCES.map((value) => ({ value, label: t(`purchasing.requestSource.${value}`) }))];
  const { data: hotel } = useHotelContext();
  const can = useCan();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  useEffect(() => setPage(1), [search, status, source, from, to]);

  const invalidRange = from && to && to < from;
  const filters = { search: search || undefined, status: status || undefined, source: source || undefined, from: from || undefined, to: to || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: purchasingKeys.list(filters), queryFn: () => api(withQuery('/purchasing/requests', filters)), placeholderData: keepPreviousData, enabled: !invalidRange });

  const columns = [
    {
      key: 'number',
      header: t('purchasing.requests.colRequest'),
      render: (row) => (
        <Link to={`/satin-alma/talepler/${row.id}`} className="block hover:underline">
          <span className="block font-mono font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">
            {t(`purchasing.requestSource.${row.source}`)} · {row.requestedBy}
          </span>
        </Link>
      ),
    },
    { key: 'neededBy', header: t('kitchen.print.colNeed'), render: (row) => dayText(row.neededBy) },
    { key: 'scope', header: t('purchasing.requests.colScope'), render: (row) => (row.events ? t('purchasing.common.itemsEvents', { items: row.items, events: row.events }) : t('purchasing.common.items', { count: row.items })) },
    { key: 'total', header: t('kitchen.print.colEstAmount'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.estimatedTotal, hotel?.currency) },
    { key: 'created', header: t('purchasing.common.created'), render: (row) => formatDate(row.createdAt) },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={REQUEST_STATUS_TONES[row.status]}>{t(`purchasing.requestStatus.${row.status}`)}</Badge> },
  ];
  const filtered = search || status || source || from || to;

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          can(PERMISSIONS.PURCHASING_REQUEST) && (
            <Button type="button" icon="plus" onClick={() => setCreating(true)}>
              {t('purchasing.requests.new')}
            </Button>
          )
        }
      >
        <Input label={t('kitchen.common.search')} name="request-search" placeholder={t('purchasing.requests.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-56" />
        <Select label={t('kitchen.common.status')} name="request-status" options={statusOptions} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-44" />
        <Select label={t('kitchen.editor.colSource')} name="request-source" options={sourceOptions} value={source} onChange={(event) => setSource(event.target.value)} className="w-full sm:w-44" />
        <Input label={t('purchasing.openLines.from')} name="request-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} error={invalidRange ? t('stock.cost.endBeforeStart') : undefined} className="w-full sm:w-40" />
        <Input label={t('purchasing.openLines.to')} name="request-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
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
        emptyTitle={filtered ? t('purchasing.requests.emptyFiltered') : t('purchasing.requests.empty')}
        emptyHint={filtered ? undefined : t('purchasing.requests.emptyHint')}
      />
      {creating && <NewRequestDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
