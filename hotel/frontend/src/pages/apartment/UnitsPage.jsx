import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, withQuery } from '../../lib/api.js';
import { apartmentKeys, formatDay } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { ApartmentGuard, LeaseLink, Tag } from './ApartmentShared.jsx';
import { UnitFormDialog } from './UnitFormDialog.jsx';

const SEARCH_DELAY_MS = 300;

/** "2+1 · B blok · 3. kat · 95 m² · eşyalı" (boş alanlar atlanır). */
function unitSummary(unit) {
  if (!unit) return 'Daire bilgisi girilmemiş';
  const parts = [
    unit.layout,
    unit.block ? `${unit.block} blok` : null,
    unit.floor !== null && unit.floor !== undefined ? `${unit.floor}. kat` : null,
    unit.netM2 ? `${Number(unit.netM2).toLocaleString('tr-TR')} m² net` : unit.grossM2 ? `${Number(unit.grossM2).toLocaleString('tr-TR')} m² brüt` : null,
    unit.furnished ? 'eşyalı' : 'eşyasız',
  ];
  return parts.filter(Boolean).join(' · ');
}

/** @param {{ lease: any, currency?: string, label: string }} props */
function LeaseCell({ lease, currency, label }) {
  if (!lease) return null;
  return (
    <div className="min-w-0">
      <span className="text-xs text-ink-muted">{label} </span>
      <LeaseLink id={lease.leaseId}>{lease.tenant}</LeaseLink>
      <span className="block text-xs text-ink-muted">
        {formatDay(lease.startDate)} – {formatDay(lease.endDate)} · <MoneyText value={lease.monthlyRent} currency={currency} /> / ay
      </span>
    </div>
  );
}

/**
 * Daireler (modül 64): çekirdeğin odaları + daire bilgileri (blok, kat, tip, m², eşya, sayaç numaraları, varsayılan kira /
 * aidat) ve dairedeki güncel / sıradaki kiracı. Odanın numarası, tipi ve arıza / kapatma ön büronun "Daireler" ekranında.
 */
export function UnitsPage() {
  const can = useCan();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const units = useQuery({
    queryKey: apartmentKeys.units({ search }),
    queryFn: () => api(withQuery('/apartment/units', { search: search || undefined })),
    placeholderData: (previous) => previous,
  });
  const rows = units.data ?? [];

  const columns = [
    {
      key: 'number',
      header: 'Daire',
      render: (row) => (
        <div className="min-w-0">
          <span className="font-bold text-ink">{row.number}</span>
          <span className="block truncate text-xs text-ink-muted">{row.roomType?.name ?? '—'}</span>
        </div>
      ),
    },
    { key: 'info', header: 'Bilgi', render: (row) => <span className={row.unit ? '' : 'text-xs text-warning-ink'}>{unitSummary(row.unit)}</span> },
    {
      key: 'defaults',
      header: 'Varsayılan kira / aidat',
      className: 'text-right',
      render: (row) =>
        row.unit?.defaultRent ? (
          <span className="whitespace-nowrap">
            <MoneyText value={row.unit.defaultRent} currency={currency} />
            <span className="block text-xs text-ink-muted">aidat {row.unit.defaultDues ? <MoneyText value={row.unit.defaultDues} /> : '—'}</span>
          </span>
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        ),
    },
    {
      key: 'tenant',
      header: 'Kiracı',
      render: (row) =>
        row.current || row.next ? (
          <div className="flex flex-col gap-1.5">
            <LeaseCell lease={row.current} currency={currency} label="Oturuyor:" />
            <LeaseCell lease={row.next} currency={currency} label="Sıradaki:" />
          </div>
        ) : (
          <Tag tone="neutral">Boş</Tag>
        ),
    },
  ];

  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Daireler"
          description="Daire = ön büronun odası. Burada daire bilgileri (blok, kat, tip, m², eşya, sayaç numaraları, varsayılan kira ve aidat) ve dairede oturan / sıradaki kiracı görünür. Yeni daire, numara ve tip ön büronun Daireler ekranından açılır."
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-end">
          <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Daire numarası" className="lg:w-72" />
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={units.isPending}
          isFetching={units.isFetching}
          error={units.error}
          onRetry={() => units.refetch()}
          emptyTitle={search ? 'Aramaya uyan daire yok' : 'Henüz daire yok'}
          emptyHint={search ? undefined : 'Daireler ön büronun Daireler (oda) ekranından açılır; sonra burada bilgileri girilir.'}
          rowActions={can(PERMISSIONS.APARTMENT_MANAGE) ? (row) => <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)} aria-label={`${row.number} bilgilerini düzenle`}>Düzenle</Button> : undefined}
        />
      </div>
      {editing && <UnitFormDialog unit={editing} onClose={() => setEditing(null)} />}
    </ApartmentGuard>
  );
}
