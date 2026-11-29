import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { MARINA_BOAT_FILTERS, MARINA_BOAT_FILTER_LABELS } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, withQuery } from '../../lib/api.js';
import { CONTRACT_STATE_TONES, INSURANCE_LABELS, INSURANCE_TONES, boatTypeLabel, contractStateLabel, formatBoatSize, formatDay, marinaKeys } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { BoatFormDialog } from './BoatFormDialog.jsx';
import { BoatLink, MarinaGuard, MoreButton, Tag } from './MarinaShared.jsx';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;
const FILTER_OPTIONS = MARINA_BOAT_FILTERS.map((value) => ({ value, label: MARINA_BOAT_FILTER_LABELS[value] }));

/**
 * Tekneler (modül 67): bağlı / sözleşmesi süren / sözleşmesiz / sigortası sorunlu süzgeci, arama (ad, ruhsat, sahip),
 * ölçüler, şu anki yeri ve sigorta durumu. Süzgeç adres satırında (zil bağlantısı "sigorta" süzgeciyle açar).
 */
export function BoatsPage() {
  const can = useCan();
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
      header: 'Tekne',
      render: (row) => (
        <div className="min-w-0">
          <BoatLink id={row.id} name={row.name} />
          <span className="block truncate text-xs text-ink-muted">{boatTypeLabel(row.type)} · {row.flag}{row.registrationNo ? ` · ${row.registrationNo}` : ''}</span>
        </div>
      ),
    },
    { key: 'size', header: 'Boy × en', render: (row) => <span className="tabular-nums">{formatBoatSize(row)}</span> },
    {
      key: 'owner',
      header: 'Sahibi',
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate">{row.ownerName}</span>
          <span className="block truncate text-xs text-ink-muted">{row.ownerPhone ?? 'Telefon yok'}</span>
        </div>
      ),
    },
    {
      key: 'current',
      header: 'Yer',
      render: (row) =>
        row.current ? (
          <div>
            <span className="whitespace-nowrap font-semibold">{row.current.berth ?? 'Yer atanmamış'}</span>
            <span className="block text-xs text-ink-muted">{formatDay(row.current.startDate)} – {formatDay(row.current.endDate)}</span>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">Sözleşmesi yok</span>
        ),
    },
    {
      key: 'state',
      header: 'Durum',
      render: (row) => (
        <div className="flex flex-wrap gap-1.5">
          {row.current && <Tag tone={CONTRACT_STATE_TONES[row.current.state]}>{contractStateLabel(row.current.state)}</Tag>}
          {row.insurance !== 'VALID' && <Tag tone={INSURANCE_TONES[row.insurance]}>{INSURANCE_LABELS[row.insurance]}</Tag>}
        </div>
      ),
    },
  ];

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Tekneler"
          description="Tekne kartı: ölçüler (boy, en, su çekimi), bayrak, ruhsat, kaptan ve sigorta. Sahibi misafir kartıdır; sözleşme ve folyo onun adına."
          actions={can(PERMISSIONS.MARINA_CONTRACT) ? <Button icon="plus" onClick={() => setCreating(true)}>Yeni tekne</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label="Göster" options={FILTER_OPTIONS} value={filter} onChange={(value) => setParams(value === 'ALL' ? {} : { filter: value }, { replace: true })} />
          <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Tekne adı, ruhsat no ya da sahibi" className="lg:w-80" />
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? 'Aramaya uyan tekne yok' : 'Bu süzgeçte tekne yok'}
          emptyHint={can(PERMISSIONS.MARINA_CONTRACT) ? 'Yeni tekne kartı açıp bağlama sözleşmesi yapabilirsiniz.' : undefined}
        />
        <MoreButton query={list} />
      </div>
      {creating && <BoatFormDialog onClose={() => setCreating(false)} onSaved={(boat) => navigate(`/marina/tekneler/${boat.id}`)} />}
    </MarinaGuard>
  );
}
