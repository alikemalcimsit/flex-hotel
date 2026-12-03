import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { MARINA_BOAT_FILTERS } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { CONTRACT_STATE_TONES, INSURANCE_TONES, boatTypeLabel, contractStateLabel, formatBoatSize, formatDay, insuranceLabel, marinaKeys } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { BoatFormDialog } from './BoatFormDialog.jsx';
import { BoatLink, MarinaGuard, MoreButton, Tag } from './MarinaShared.jsx';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;

/**
 * Tekneler (modül 67): bağlı / sözleşmesi süren / sözleşmesiz / sigortası sorunlu süzgeci, arama (ad, ruhsat, sahip),
 * ölçüler, şu anki yeri ve sigorta durumu. Süzgeç adres satırında (zil bağlantısı "sigorta" süzgeciyle açar).
 */
export function BoatsPage() {
  const t = useT();
  const can = useCan();
  const filterOptions = MARINA_BOAT_FILTERS.map((value) => ({ value, label: t(`marina.boatFilter.${value}`) }));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = MARINA_BOAT_FILTERS.includes(params.get('filter')) ? params.get('filter') : 'ALL';
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useInfiniteQuery({
    queryKey: marinaKeys.boats({ search, filter }),
    queryFn: ({ pageParam }) => api(withQuery('/marina/boats', { search: search || undefined, filter, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  const columns = [
    {
      key: 'name',
      header: t('marina.boats.colBoat'),
      render: (row) => (
        <div className="min-w-0">
          <BoatLink id={row.id} name={row.name} />
          <span className="block truncate text-xs text-ink-muted">{boatTypeLabel(row.type)} · {row.flag}{row.registrationNo ? ` · ${row.registrationNo}` : ''}</span>
        </div>
      ),
    },
    { key: 'size', header: t('marina.boats.colSize'), render: (row) => <span className="tabular-nums">{formatBoatSize(row)}</span> },
    {
      key: 'owner',
      header: t('marina.boats.colOwner'),
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate">{row.ownerName}</span>
          <span className="block truncate text-xs text-ink-muted">{row.ownerPhone ?? t('marina.boats.noPhone')}</span>
        </div>
      ),
    },
    {
      key: 'current',
      header: t('marina.boats.colPlace'),
      render: (row) =>
        row.current ? (
          <div>
            <span className="whitespace-nowrap font-semibold">{row.current.berth ?? t('marina.common.noBerth')}</span>
            <span className="block text-xs text-ink-muted">{formatDay(row.current.startDate)} – {formatDay(row.current.endDate)}</span>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">{t('marina.boats.noContract')}</span>
        ),
    },
    {
      key: 'state',
      header: t('marina.common.status'),
      render: (row) => (
        <div className="flex flex-wrap gap-1.5">
          {row.current && <Tag tone={CONTRACT_STATE_TONES[row.current.state]}>{contractStateLabel(row.current.state)}</Tag>}
          {row.insurance !== 'VALID' && <Tag tone={INSURANCE_TONES[row.insurance]}>{insuranceLabel(row.insurance)}</Tag>}
        </div>
      ),
    },
  ];

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('marina.boats.title')}
          description={t('marina.boats.description')}
          actions={can(PERMISSIONS.MARINA_CONTRACT) ? <Button icon="plus" onClick={() => setCreating(true)}>{t('marina.boats.newBoat')}</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label={t('marina.common.show')} options={filterOptions} value={filter} onChange={(value) => setParams(value === 'ALL' ? {} : { filter: value }, { replace: true })} />
          <Input label={t('marina.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('marina.boatPicker.placeholder')} className="lg:w-80" />
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? t('marina.boats.emptySearch') : t('marina.boats.emptyFilter')}
          emptyHint={can(PERMISSIONS.MARINA_CONTRACT) ? t('marina.boats.emptyHint') : undefined}
        />
        <MoreButton query={list} />
      </div>
      {creating && <BoatFormDialog onClose={() => setCreating(false)} onSaved={(boat) => navigate(`/marina/tekneler/${boat.id}`)} />}
    </MarinaGuard>
  );
}
