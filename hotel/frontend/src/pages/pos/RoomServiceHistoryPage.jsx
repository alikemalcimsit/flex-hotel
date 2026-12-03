import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ROOM_SERVICE_LIST_STATES, ROOM_SERVICE_SOURCES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { useDebounced } from '../../lib/pos.js';
import { RS_SOURCE_TONES, RS_STATUS_TONES, dayClockText, orderPath, rsKeys } from '../../lib/roomService.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { RoomServiceTabs } from './RoomServiceTabs.jsx';

const PAGE_SIZE = 25;
const OFFLINE_REFRESH_MS = 30_000;

/**
 * Oda servisi geçmişi (modül 41): en yeni önce, sayfalı ve canlı; durum grubu, kaynak ve sipariş günü aralığıyla
 * süzülür; sipariş no parçası, oda numarası ya da misafir adıyla aranır. Süreler (toplam, zamanında mı) satırda.
 */
export function RoomServiceHistoryPage() {
  const t = useT();
  const stateOptions = [{ value: '', label: t('kitchen.common.any') }, ...ROOM_SERVICE_LIST_STATES.map((value) => ({ value, label: t(`pos.rsListState.${value}`) }))];
  const sourceOptions = [{ value: '', label: t('purchasing.requests.allSources') }, ...ROOM_SERVICE_SOURCES.map((value) => ({ value, label: t(`pos.rsSource.${value}`) }))];
  const { isLive = true } = useOutletContext() ?? {};
  const { timeZone } = useHotelToday();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [filters, setFilters] = useState({ state: '', source: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const rangeError = filters.from && filters.to && filters.to < filters.from ? t('banquet.events.rangeError') : null;
  const params = { ...filters, search, page };
  const list = useQuery({
    queryKey: rsKeys.orders(params),
    queryFn: () =>
      api(
        withQuery('/pos/room-service/orders', {
          state: filters.state || undefined,
          source: filters.source || undefined,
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
      key: 'order',
      header: t('purchasing.common.order'),
      render: (row) => (
        <Link to={orderPath(row.id)} className="block">
          <span className="block font-semibold text-ink hover:underline">{t('pos.check.room', { room: row.roomNumber })}</span>
          <span className="block text-xs text-ink-muted">
            <span className="font-mono">{row.number}</span> · {row.guestName}
          </span>
        </Link>
      ),
    },
    { key: 'source', header: t('kitchen.editor.colSource'), render: (row) => <Badge tone={RS_SOURCE_TONES[row.source]} dot={false}>{t(`pos.rsSource.${row.source}`)}</Badge> },
    {
      key: 'time',
      header: t('pos.deliveryHistory.colTime'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block">{dayClockText(row.createdAt, timeZone)}</span>
          <span className="block text-ink-muted">{row.deliveredAt ? dayClockText(row.deliveredAt, timeZone) : row.deliverAt ? t('pos.rsHistory.planned', { time: dayClockText(row.deliverAt, timeZone) }) : '—'}</span>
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
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={RS_STATUS_TONES[row.status]}>{t(`pos.rsStatus.${row.status}`)}</Badge> },
    { key: 'total', header: t('stock.movements.total'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => <span className="text-sm font-bold">{formatMoney(row.itemsTotal, currency)}</span> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <RoomServiceTabs />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Input
          label={t('kitchen.common.search')}
          name="rs-history-search"
          value={searchText}
          onChange={(event) => {
            setSearchText(event.target.value);
            setPage(1);
          }}
          placeholder={t('pos.rsHistory.searchPlaceholder')}
        />
        <Select label={t('kitchen.common.status')} value={filters.state} onChange={set('state')} options={stateOptions} />
        <Select label={t('kitchen.editor.colSource')} value={filters.source} onChange={set('source')} options={sourceOptions} />
        <Input label={t('pos.deliveryHistory.from')} name="rs-history-from" type="date" value={filters.from} onChange={set('from')} />
        <Input label={t('pos.deliveryHistory.to')} name="rs-history-to" type="date" value={filters.to} onChange={set('to')} error={rangeError ?? undefined} />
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
        emptyTitle={filtered ? t('pos.deliveryHistory.emptyFiltered') : t('pos.rsHistory.empty')}
        emptyHint={filtered ? t('banquet.events.emptyFilteredHint') : t('pos.rsHistory.emptyHint')}
      />
    </div>
  );
}
