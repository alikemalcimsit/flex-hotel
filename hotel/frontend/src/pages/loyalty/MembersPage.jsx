import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LOYALTY_ACCOUNT_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { LOYALTY_PAGE_SIZE, loyaltyKeys, pointsNumber, pointsText, tierTone } from '../../lib/loyalty.js';
import { useDebounced } from '../../lib/pos.js';


/**
 * Sadakat üyeleri (modül 56): özet (üye, dolaşımdaki puan ve karşılığı), arama / seviye / durum / sıralama süzgeçli
 * liste. Numara hesap sayfasına, misafir adı misafir kartına gider.
 */
export function MembersPage() {
  const t = useT();
  const statusOptions = [{ value: '', label: t('loyalty.members.any') }, ...LOYALTY_ACCOUNT_STATUSES.map((value) => ({ value, label: t(`loyalty.accountStatus.${value}`) }))];
  const sortOptions = [
    { value: 'recent', label: t('loyalty.members.sortRecent') },
    { value: 'balance', label: t('loyalty.members.sortBalance') },
    { value: 'name', label: t('loyalty.members.sortName') },
  ];
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [tier, setTier] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, tier, status, sort]);

  const filters = { search: search || undefined, tier: tier || undefined, status: status || undefined, sort, page, pageSize: LOYALTY_PAGE_SIZE };
  const list = useQuery({ queryKey: loyaltyKeys.accounts(filters), queryFn: () => api(withQuery('/loyalty/accounts', filters)), placeholderData: keepPreviousData });
  const settings = useQuery({ queryKey: loyaltyKeys.settings, queryFn: () => api('/loyalty/settings') });
  const currency = settings.data?.currency ?? '';
  const tiers = list.data?.tiers ?? [];
  const summary = list.data?.summary;
  const tierOptions = [{ value: '', label: t('loyalty.members.any') }, ...tiers.map((row) => ({ value: row.code, label: row.name }))];

  const columns = [
    {
      key: 'number',
      header: t('loyalty.members.colNumber'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <Link to={`/sadakat/uyeler/${row.id}`} className="font-mono font-semibold text-ink hover:underline">
          {row.number}
        </Link>
      ),
    },
    {
      key: 'guest',
      header: t('loyalty.members.colGuest'),
      render: (row) => (
        <span className="block">
          <Link to={`/misafirler/${row.guestId}`} className="font-semibold text-ink hover:underline">
            {row.guestName ?? '—'}
          </Link>
          {row.status !== 'ACTIVE' && <span className="block text-xs text-ink-muted">{t(`loyalty.accountStatus.${row.status}`)}</span>}
        </span>
      ),
    },
    { key: 'tier', header: t('loyalty.members.colTier'), render: (row) => <Badge tone={tierTone(row.tier.code, tiers)}>{row.tier.name}</Badge> },
    {
      key: 'balance',
      header: t('loyalty.members.colBalance'),
      className: 'text-right tabular-nums whitespace-nowrap',
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{pointsText(row.balance)}</span>
          <span className="block text-xs text-ink-muted">{formatMoney(row.balanceValue, currency)}</span>
        </span>
      ),
    },
    { key: 'qualifying', header: t('loyalty.members.colQualifying'), className: 'text-right tabular-nums', render: (row) => pointsNumber(row.qualifyingPoints) },
    { key: 'last', header: t('loyalty.members.colLast'), className: 'whitespace-nowrap text-xs text-ink-soft', render: (row) => formatDateTime(row.lastActivityAt) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label={t('loyalty.members.tileMembers')} value={summary ? pointsNumber(summary.members) : undefined} hint={t('loyalty.members.tileMembersHint')} icon="users" />
        <SummaryTile label={t('loyalty.members.tileOutstanding')} value={summary ? pointsNumber(summary.outstandingPoints) : undefined} hint={t('loyalty.members.tileOutstandingHint')} icon="star" />
        <SummaryTile label={t('loyalty.members.tileValue')} value={summary ? formatMoney(summary.outstandingValue, currency) : undefined} hint={t('loyalty.members.tileValueHint')} icon="coins" />
      </div>
      <Toolbar>
        <Input label={t('loyalty.members.search')} name="loyalty-search" placeholder={t('loyalty.members.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-56" />
        <Select label={t('loyalty.members.tier')} name="loyalty-tier" options={tierOptions} value={tier} onChange={(event) => setTier(event.target.value)} className="w-full sm:w-40" />
        <Select label={t('loyalty.members.status')} name="loyalty-status" options={statusOptions} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-36" />
        <Select label={t('loyalty.members.sort')} name="loyalty-sort" options={sortOptions} value={sort} onChange={(event) => setSort(event.target.value)} className="w-full sm:w-40" />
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
        emptyTitle={t('loyalty.members.empty')}
        emptyHint={t('loyalty.members.emptyHint')}
        rowActions={(row) => (
          <Link to={`/sadakat/uyeler/${row.id}`} className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-black/[0.04] hover:text-ink">
            {t('loyalty.account')}
          </Link>
        )}
      />
    </div>
  );
}
