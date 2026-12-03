import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { POS_CHECK_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { CHECK_STATUS_TONES, checkPath, dateTimeText, posKeys, useDebounced, usePosOutlets } from '../../lib/pos.js';

const PAGE_SIZE = 25;
const OFFLINE_REFRESH_MS = 30_000;

/**
 * Adisyonlar (modül 39): en yeni açılan önce, sayfalı ve canlı. Durum, satış noktası, garson
 * ve kapanış iş günü aralığıyla süzülür; numara ("123") ya da masa adıyla aranır. Kapanmış
 * adisyonu bulup yeniden yazdırmak, ödemesini görmek için.
 */
export function ChecksPage() {
  const t = useT();
  const statusOptions = [{ value: '', label: t('pos.checks.allStatuses') }, ...POS_CHECK_STATUSES.map((value) => ({ value, label: t(`pos.checkStatus.${value}`) }))];
  const { isLive = true } = useOutletContext() ?? {};
  const outlets = usePosOutlets();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [filters, setFilters] = useState({ status: '', outletId: '', waiterEmail: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const rangeError = filters.from && filters.to && filters.to < filters.from ? t('banquet.events.rangeError') : null;
  const params = { ...filters, search, page };
  const list = useQuery({
    queryKey: posKeys.checks(params),
    queryFn: () =>
      api(
        withQuery('/pos/checks', {
          status: filters.status || undefined,
          outletId: filters.outletId || undefined,
          waiterEmail: filters.waiterEmail.trim() || undefined,
          from: filters.from || undefined,
          to: filters.to || undefined,
          search: search || undefined,
          page,
          pageSize: PAGE_SIZE,
        }),
      ),
    enabled: !rangeError,
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
    placeholderData: keepPreviousData,
  });
  const currency = list.data?.meta?.currency ?? '';
  const set = (key) => (event) => {
    setFilters((current) => ({ ...current, [key]: event.target.value }));
    setPage(1);
  };
  const filtered = Boolean(search || Object.values(filters).some(Boolean));

  const columns = [
    {
      key: 'number',
      header: t('pos.checks.colCheck'),
      render: (row) => (
        <Link to={checkPath(row.id)} className="block">
          <span className="block font-mono font-semibold text-ink hover:underline">{row.number}</span>
          <span className="block text-xs text-ink-muted">
            {row.outletName} · {row.tableName ? t('pos.common.table', { name: row.tableName }) : t('pos.common.noTable')} · {t('pos.print.covers', { count: row.covers })}
          </span>
        </Link>
      ),
    },
    { key: 'waiter', header: t('pos.checks.colWaiter'), render: (row) => <span className="text-xs">{row.waiterEmail}</span> },
    {
      key: 'time',
      header: t('stock.counts.colTime'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block">{dateTimeText(row.openedAt)}</span>
          <span className="block text-ink-muted">{row.closedAt ? dateTimeText(row.closedAt) : '—'}</span>
        </span>
      ),
    },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={CHECK_STATUS_TONES[row.status]}>{t(`pos.checkStatus.${row.status}`)}</Badge> },
    {
      key: 'total',
      header: t('stock.movements.total'),
      className: 'whitespace-nowrap text-right tabular-nums',
      render: (row) => (
        <span className="block text-xs">
          <span className="block text-sm font-bold text-ink">{formatMoney(row.grandTotal, currency)}</span>
          {Number(row.balance) > 0 && row.status === 'OPEN' && <span className="block text-warning-ink">{t('pos.checks.balance', { amount: formatMoney(row.balance, currency) })}</span>}
          {Number(row.roomChargeTotal) > 0 && <span className="block text-ink-muted">{t('pos.checks.toRoom', { amount: formatMoney(row.roomChargeTotal, currency) })}</span>}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <Input label={t('kitchen.common.search')} name="pos-checks-search" value={searchText} onChange={(event) => { setSearchText(event.target.value); setPage(1); }} placeholder={t('pos.checks.searchPlaceholder')} />
        <Select label={t('kitchen.common.status')} value={filters.status} onChange={set('status')} options={statusOptions} />
        <Select
          label={t('pos.common.outlet')}
          value={filters.outletId}
          onChange={set('outletId')}
          options={[{ value: '', label: t('kitchen.common.any') }, ...(outlets.data?.items ?? []).map((outlet) => ({ value: outlet.id, label: outlet.name }))]}
        />
        <Input label={t('pos.checks.waiterEmail')} name="pos-checks-waiter" value={filters.waiterEmail} onChange={set('waiterEmail')} />
        <Input label={t('pos.checks.from')} name="pos-checks-from" type="date" value={filters.from} onChange={set('from')} />
        <Input label={t('pos.checks.to')} name="pos-checks-to" type="date" value={filters.to} onChange={set('to')} error={rangeError ?? undefined} />
      </div>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending && !rangeError}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={filtered ? t('pos.checks.emptyFiltered') : t('pos.checks.empty')}
        emptyHint={filtered ? t('pos.checks.emptyFilteredHint') : t('pos.checks.emptyHint')}
      />
    </div>
  );
}
