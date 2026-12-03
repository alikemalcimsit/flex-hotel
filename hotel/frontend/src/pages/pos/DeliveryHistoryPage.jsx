import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { DELIVERY_LIST_STATES, displayPhone } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { DELIVERY_SOURCE_TONES, DELIVERY_STATUS_TONES, deliveryOrderPath } from '../../lib/delivery.js';
import { useDeliveryOrders } from '../../lib/deliveryQueries.js';
import { formatMoney } from '../../lib/format.js';
import { useDebounced } from '../../lib/pos.js';
import { dayClockText } from '../../lib/roomService.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { DeliveryTabs } from './DeliveryTabs.jsx';

const PAGE_SIZE = 25;
const OFFLINE_REFRESH_MS = 30_000;

/**
 * Paket servis geçmişi (modül 42): en yeni önce, sayfalı ve canlı; durum grubu ve sipariş günü aralığıyla süzülür;
 * sipariş no parçası, müşteri adı ya da telefonla aranır. Süreler (toplam, zamanında mı) satırda.
 */
export function DeliveryHistoryPage() {
  const t = useT();
  const stateOptions = [{ value: '', label: t('kitchen.common.any') }, ...DELIVERY_LIST_STATES.map((value) => ({ value, label: t(`pos.deliveryListState.${value}`) }))];
  const { isLive = true } = useOutletContext() ?? {};
  const { timeZone } = useHotelToday();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [filters, setFilters] = useState({ state: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const rangeError = filters.from && filters.to && filters.to < filters.from ? t('banquet.events.rangeError') : null;
  const list = useDeliveryOrders({ ...filters, search, page, pageSize: PAGE_SIZE }, { enabled: !rangeError, refetchInterval: isLive ? false : OFFLINE_REFRESH_MS });
  const currency = list.data?.meta?.currency ?? '';
  const set = (key) => (event) => {
    setFilters((current) => ({ ...current, [key]: event.target.value }));
    setPage(1);
  };
  const filtered = Boolean(search || Object.values(filters).some(Boolean));

  const columns = [
    {
      key: 'order',
      header: t('purchasing.common.order'),
      render: (row) => (
        <Link to={deliveryOrderPath(row.id)} className="block">
          <span className="block font-semibold text-ink hover:underline">{row.customerName}</span>
          <span className="block text-xs text-ink-muted">
            <span className="font-mono">{row.number}</span> · {displayPhone(row.phone)}
          </span>
        </Link>
      ),
    },
    { key: 'source', header: t('kitchen.editor.colSource'), render: (row) => <Badge tone={DELIVERY_SOURCE_TONES[row.source]} dot={false}>{t(`pos.deliverySource.${row.source}`)}</Badge> },
    {
      key: 'time',
      header: t('pos.deliveryHistory.colTime'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block">{dayClockText(row.createdAt, timeZone)}</span>
          <span className="block text-ink-muted">{row.deliveredAt ? dayClockText(row.deliveredAt, timeZone) : '—'}</span>
        </span>
      ),
    },
    {
      key: 'duration',
      header: t('pos.deliveryHistory.colDuration'),
      className: 'whitespace-nowrap',
      render: (row) =>
        row.durations.total === null ? (
          <span className="text-xs text-ink-muted">—</span>
        ) : (
          <span className={`text-xs ${row.durations.onTime ? 'text-success-ink' : 'font-semibold text-danger-ink'}`}>
            {t('pos.duration.minutes', { minutes: row.durations.total })} · {row.durations.onTime ? t('pos.deliveryHistory.onTime') : t('purchasing.common.late')}
          </span>
        ),
    },
    { key: 'courier', header: t('pos.deliveryDialogs.courier'), render: (row) => <span className="text-xs">{row.courierEmail ?? '—'}</span> },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={DELIVERY_STATUS_TONES[row.status]}>{t(`pos.deliveryStatus.${row.status}`)}</Badge> },
    { key: 'total', header: t('stock.movements.total'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => <span className="text-sm font-bold">{formatMoney(row.total, currency)}</span> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <DeliveryTabs />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Input
          label={t('kitchen.common.search')}
          name="delivery-history-search"
          value={searchText}
          onChange={(event) => {
            setSearchText(event.target.value);
            setPage(1);
          }}
          placeholder={t('pos.deliveryHistory.searchPlaceholder')}
        />
        <Select label={t('kitchen.common.status')} value={filters.state} onChange={set('state')} options={stateOptions} />
        <Input label={t('pos.deliveryHistory.from')} name="delivery-history-from" type="date" value={filters.from} onChange={set('from')} />
        <Input label={t('pos.deliveryHistory.to')} name="delivery-history-to" type="date" value={filters.to} onChange={set('to')} error={rangeError ?? undefined} />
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
        emptyTitle={filtered ? t('pos.deliveryHistory.emptyFiltered') : t('pos.deliveryHistory.empty')}
        emptyHint={filtered ? t('banquet.events.emptyFilteredHint') : t('pos.deliveryHistory.emptyHint')}
      />
    </div>
  );
}
