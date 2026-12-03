import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LEASE_STATES } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { LEASE_STATE_TONES, apartmentKeys, formatDay, leaseStateLabel } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { ApartmentGuard, LeaseLink, Tag } from './ApartmentShared.jsx';
import { LeaseDialog } from './LeaseDialog.jsx';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;
/** Süzgeç sırası: oturanlar önce. */
const STATE_ORDER = Object.freeze(['ACTIVE', 'UPCOMING', 'ENDED', 'CANCELLED']);
/** @param {(key: string) => string} t */
const stateOptions = (t) => [...STATE_ORDER.filter((state) => LEASE_STATES.includes(state)).map((value) => ({ value, label: leaseStateLabel(value) })), { value: 'ALL', label: t('apartment.leases.all') }];

/**
 * Kira sözleşmeleri (modül 64): oturuyor / başlamadı / bitti / iptal süzgeci, arama (kiracının adı, daire numarası),
 * tarih, aylık kira ve aidat, kiracının cari bakiyesi. Sözleşme = daireye açılan rezervasyon.
 */
export function LeasesPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const [state, setState] = useState('ACTIVE');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useQuery({
    queryKey: apartmentKeys.leases({ state, search, page }),
    queryFn: () => api(withQuery('/apartment/leases', { state, search: search || undefined, page, pageSize: PAGE_SIZE })),
    placeholderData: (previous) => previous,
  });

  const columns = [
    {
      key: 'unit',
      header: t('apartment.leases.colUnit'),
      className: 'whitespace-nowrap',
      render: (row) => <LeaseLink id={row.id}>{row.unit ?? t('apartment.leases.noUnit')}</LeaseLink>,
    },
    {
      key: 'tenant',
      header: t('apartment.leases.colTenant'),
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate font-semibold">{row.tenant}</span>
          <span className="block truncate text-xs text-ink-muted">{row.phone ?? row.email ?? t('apartment.leases.noContact')}</span>
        </div>
      ),
    },
    { key: 'dates', header: t('apartment.leases.colDates'), render: (row) => <span className="whitespace-nowrap">{formatDay(row.startDate)} – {formatDay(row.endDate)}</span> },
    { key: 'state', header: t('apartment.leases.colState'), render: (row) => <Tag tone={LEASE_STATE_TONES[row.state]}>{leaseStateLabel(row.state)}</Tag> },
    {
      key: 'rent',
      header: t('apartment.leases.colRent'),
      className: 'text-right',
      render: (row) => (
        <span className="whitespace-nowrap">
          <MoneyText value={row.monthlyRent} currency={currency} />
          <span className="block text-xs text-ink-muted">{t('apartment.leases.dues')} <MoneyText value={row.monthlyDues} /></span>
        </span>
      ),
    },
    {
      key: 'balance',
      header: t('apartment.leases.colBalance'),
      className: 'text-right',
      render: (row) => (
        <span className={Number(row.ledgerAccount.balance) > 0 ? 'font-semibold text-danger-ink' : ''}>
          <MoneyText value={row.ledgerAccount.balance} currency={currency} />
          <span className="block text-xs font-normal text-ink-muted">{row.ledgerAccount.code}</span>
        </span>
      ),
    },
  ];

  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('apartment.leases.title')}
          description={t('apartment.leases.description')}
          actions={can(PERMISSIONS.APARTMENT_LEASE) ? <Button icon="plus" onClick={() => setCreating(true)}>{t('apartment.leases.new')}</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label={t('apartment.leases.show')} options={stateOptions(t)} value={state} onChange={(value) => { setState(value); setPage(1); }} />
          <Input label={t('apartment.leases.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('apartment.leases.searchPlaceholder')} className="lg:w-72" />
        </div>
        <DataTable
          columns={columns}
          rows={list.data?.items ?? []}
          meta={list.data?.meta}
          onPageChange={setPage}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? t('apartment.leases.emptySearch') : t('apartment.leases.empty')}
          emptyHint={can(PERMISSIONS.APARTMENT_LEASE) ? t('apartment.leases.emptyHint') : undefined}
        />
      </div>
      {creating && <LeaseDialog onClose={() => setCreating(false)} onCreated={(lease) => navigate(`/apart/sozlesmeler/${lease.id}`)} />}
    </ApartmentGuard>
  );
}
