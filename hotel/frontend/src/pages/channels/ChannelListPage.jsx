import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CHANNEL_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { syncSummary } from '../../lib/channelForm.js';
import { CHANNEL_STATUS_TONES, channelKeys, useChannelLive, useChannelTime } from '../../lib/channelManager.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { NewChannelDialog } from './NewChannelDialog.jsx';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;
const OFFLINE_REFRESH_MS = 60_000;
const SUMMARY_TONE_CLASSES = Object.freeze({
  success: 'text-success-ink',
  warning: 'text-warning-ink',
  danger: 'text-danger-ink',
  info: 'text-info-ink',
  neutral: 'text-ink-muted',
});

/**
 * Kanal listesi (modül 33): kanalın türü, durumu, senkron durumu (son iş,
 * hata, bekleme), eşleşen oda tipi ve dikkat isteyen kanal rezervasyonları.
 * Canlı: gönderim / rezervasyon olunca satır tazelenir.
 */
export function ChannelListPage() {
  const t = useT();
  const statusOptions = CHANNEL_STATUSES.map((value) => ({ value, label: t(`channels.status.${value}`) }));
  const can = useCan();
  const formatDateTime = useChannelTime();
  const [creating, setCreating] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  const { isLive } = useChannelLive();
  const filters = { search, status, page };
  const list = useQuery({
    queryKey: channelKeys.list(filters),
    queryFn: () => api(withQuery('/channel-manager', { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE })),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
    placeholderData: keepPreviousData,
  });

  const columns = [
    {
      key: 'name',
      header: t('channels.list.colChannel'),
      render: (row) => (
        <Link to={`/kanallar/${row.id}`} className="block min-w-0">
          <span className="block truncate font-semibold text-ink hover:underline">{row.name}</span>
          <span className="block text-xs text-ink-muted">
            {row.type === 'CHANNEX' ? `${t('channels.type.CHANNEX')}${row.externalName ? ` · ${row.externalName}` : ''}` : `iCal · ${row.provider ? t(`channels.provider.${row.provider}`) : ''}`}
          </span>
        </Link>
      ),
    },
    {
      key: 'sync',
      header: t('channels.list.colSync'),
      render: (row) => {
        const summary = syncSummary(row, formatDateTime);
        return <span className={`block max-w-md text-xs font-semibold ${SUMMARY_TONE_CLASSES[summary.tone]}`}>{summary.text}</span>;
      },
    },
    { key: 'mapped', header: t('channels.list.colMapped'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => row.mappedRoomTypes },
    {
      key: 'bookings',
      header: t('channels.list.colAttention'),
      className: 'whitespace-nowrap',
      render: (row) =>
        row.bookings.attention + row.bookings.review === 0 ? (
          <span className="text-xs text-ink-muted">—</span>
        ) : (
          <Link to={`/kanallar/${row.id}/rezervasyonlar`} className="flex flex-wrap gap-1">
            {row.bookings.attention > 0 && <Badge tone="danger">{t('channels.list.attention', { count: row.bookings.attention })}</Badge>}
            {row.bookings.review > 0 && <Badge tone="warning">{t('channels.list.review', { count: row.bookings.review })}</Badge>}
          </Link>
        ),
    },
    { key: 'status', header: t('channels.list.colStatus'), render: (row) => <Badge tone={CHANNEL_STATUS_TONES[row.status]}>{t(`channels.status.${row.status}`)}</Badge> },
  ];

  const filtered = Boolean(search || status);
  const canManage = can(PERMISSIONS.CHANNEL_MANAGER_MANAGE);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('channels.list.title')}
        description={t('channels.list.description')}
        actions={canManage && <Button icon="plus" onClick={() => setCreating(true)}>{t('channels.list.new')}</Button>}
      />
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <ChoiceChips label={t('channels.list.status')} options={statusOptions} value={status} onChange={(value) => { setStatus(value); setPage(1); }} />
          <Badge tone={isLive ? 'success' : 'warning'} className="ml-auto">{isLive ? t('common.live') : t('common.notLive')}</Badge>
        </div>
        <Input label={t('channels.list.search')} name="channel-search" placeholder={t('channels.list.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="sm:max-w-md" />
      </div>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={filtered ? t('channels.list.emptyFiltered') : t('channels.list.empty')}
        emptyHint={filtered ? t('channels.list.emptyFilteredHint') : canManage ? t('channels.list.emptyHint') : undefined}
      />
      {creating && <NewChannelDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
