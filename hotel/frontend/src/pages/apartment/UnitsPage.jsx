import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { api, withQuery } from '../../lib/api.js';
import { apartmentKeys, formatDay } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { ApartmentGuard, LeaseLink, Tag } from './ApartmentShared.jsx';
import { UnitFormDialog } from './UnitFormDialog.jsx';

const SEARCH_DELAY_MS = 300;

/** "2+1 · B blok · 3. kat · 95 m² · eşyalı" (boş alanlar atlanır). */
function unitSummary(unit) {
  if (!unit) return tNow('apartment.units.noInfo');
  const parts = [
    unit.layout,
    unit.block ? tNow('apartment.units.block', { block: unit.block }) : null,
    unit.floor !== null && unit.floor !== undefined ? tNow('apartment.units.floor', { floor: unit.floor }) : null,
    unit.netM2 ? tNow('apartment.units.netM2', { value: Number(unit.netM2).toLocaleString(getIntlLocale()) }) : unit.grossM2 ? tNow('apartment.units.grossM2', { value: Number(unit.grossM2).toLocaleString(getIntlLocale()) }) : null,
    unit.furnished ? tNow('apartment.units.furnished') : tNow('apartment.units.unfurnished'),
  ];
  return parts.filter(Boolean).join(' · ');
}

/** @param {{ lease: any, currency?: string, label: string }} props */
function LeaseCell({ lease, currency, label }) {
  const t = useT();
  if (!lease) return null;
  return (
    <div className="min-w-0">
      <span className="text-xs text-ink-muted">{label} </span>
      <LeaseLink id={lease.leaseId}>{lease.tenant}</LeaseLink>
      <span className="block text-xs text-ink-muted">
        {formatDay(lease.startDate)} – {formatDay(lease.endDate)} · <MoneyText value={lease.monthlyRent} currency={currency} /> {t('apartment.units.perMonth')}
      </span>
    </div>
  );
}

/**
 * Daireler (modül 64): çekirdeğin odaları + daire bilgileri (blok, kat, tip, m², eşya, sayaç numaraları, varsayılan kira /
 * aidat) ve dairedeki güncel / sıradaki kiracı. Odanın numarası, tipi ve arıza / kapatma ön büronun "Daireler" ekranında.
 */
export function UnitsPage() {
  const t = useT();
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
      header: t('apartment.units.colUnit'),
      render: (row) => (
        <div className="min-w-0">
          <span className="font-bold text-ink">{row.number}</span>
          <span className="block truncate text-xs text-ink-muted">{row.roomType?.name ?? '—'}</span>
        </div>
      ),
    },
    { key: 'info', header: t('apartment.units.colInfo'), render: (row) => <span className={row.unit ? '' : 'text-xs text-warning-ink'}>{unitSummary(row.unit)}</span> },
    {
      key: 'defaults',
      header: t('apartment.units.colDefaults'),
      className: 'text-right',
      render: (row) =>
        row.unit?.defaultRent ? (
          <span className="whitespace-nowrap">
            <MoneyText value={row.unit.defaultRent} currency={currency} />
            <span className="block text-xs text-ink-muted">{t('apartment.units.dues')} {row.unit.defaultDues ? <MoneyText value={row.unit.defaultDues} /> : '—'}</span>
          </span>
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        ),
    },
    {
      key: 'tenant',
      header: t('apartment.units.colTenant'),
      render: (row) =>
        row.current || row.next ? (
          <div className="flex flex-col gap-1.5">
            <LeaseCell lease={row.current} currency={currency} label={t('apartment.units.living')} />
            <LeaseCell lease={row.next} currency={currency} label={t('apartment.units.next')} />
          </div>
        ) : (
          <Tag tone="neutral">{t('apartment.units.vacant')}</Tag>
        ),
    },
  ];

  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('apartment.units.title')}
          description={t('apartment.units.description')}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-end">
          <Input label={t('apartment.units.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('apartment.units.searchPlaceholder')} className="lg:w-72" />
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={units.isPending}
          isFetching={units.isFetching}
          error={units.error}
          onRetry={() => units.refetch()}
          emptyTitle={search ? t('apartment.units.emptySearch') : t('apartment.units.empty')}
          emptyHint={search ? undefined : t('apartment.units.emptyHint')}
          rowActions={can(PERMISSIONS.APARTMENT_MANAGE) ? (row) => <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)} aria-label={t('apartment.units.editAria', { number: row.number })}>{t('apartment.units.edit')}</Button> : undefined}
        />
      </div>
      {editing && <UnitFormDialog unit={editing} onClose={() => setEditing(null)} />}
    </ApartmentGuard>
  );
}
