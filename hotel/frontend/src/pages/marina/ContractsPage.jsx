import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { MARINA_CONTRACT_FILTERS, MARINA_CONTRACT_KINDS } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import {
  CONTRACT_STATE_TONES,
  ORDER_STATUS_TONES,
  boatTypeLabel,
  contractKindLabel,
  contractStateLabel,
  formatDay,
  formatMeters,
  formatMoney,
  formatReading,
  formatStamp,
  marinaKeys,
  meterKindLabel,
  orderStatusLabel,
} from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { ContractDialog } from './ContractDialog.jsx';
import { BoatLink, ContractLink, MarinaGuard, MoreButton, Tag } from './MarinaShared.jsx';

const PAGE_SIZE = 50;
const FILTER_VALUES = [...Object.keys(MARINA_CONTRACT_FILTERS), 'ALL'];

/**
 * Bağlama sözleşmeleri (modül 67): süren / başlayacak / bağlı / ayrılmış / iptal süzgeci, tür ve iskele, arama
 * (tekne, sahip, yer). Bakiye folyolardan (ödeme ön büroda / kasada alınır).
 */
export function ContractsPage() {
  const t = useT();
  const can = useCan();
  const filterOptions = FILTER_VALUES.map((value) => ({ value, label: t(`marina.contractFilter.${value}`) }));
  const kindOptions = [{ value: '', label: t('marina.contracts.allKinds') }, ...MARINA_CONTRACT_KINDS.map((value) => ({ value, label: t(`marina.contractKind.${value}`) }))];
  const navigate = useNavigate();
  const [filter, setFilter] = useState('ACTIVE');
  const [kind, setKind] = useState('');
  const [pierId, setPierId] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const piers = useQuery({ queryKey: marinaKeys.piers(), queryFn: () => api('/marina/piers') });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useInfiniteQuery({
    queryKey: marinaKeys.contracts({ filter, kind, pierId, search }),
    queryFn: ({ pageParam }) =>
      api(withQuery('/marina/contracts', { filter, kind: kind || undefined, pierId: pierId || undefined, search: search || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;

  const columns = [
    {
      key: 'boat',
      header: t('marina.boats.colBoat'),
      render: (row) => (
        <div className="min-w-0">
          <BoatLink id={row.boatId} name={row.boatName} />
          <span className="block truncate text-xs text-ink-muted">{formatMeters(row.boatLength)} · {row.ownerName}</span>
        </div>
      ),
    },
    { key: 'berth', header: t('marina.boats.colPlace'), className: 'whitespace-nowrap', render: (row) => <ContractLink id={row.id}>{row.berth ?? t('marina.common.noBerth')}</ContractLink> },
    {
      key: 'kind',
      header: t('marina.common.type'),
      render: (row) => (
        <div>
          {contractKindLabel(row.kind)}
          <span className="block truncate text-xs text-ink-muted">{row.tariffName}</span>
        </div>
      ),
    },
    { key: 'dates', header: t('marina.common.date'), render: (row) => <span className="whitespace-nowrap">{formatDay(row.startDate)} – {formatDay(row.endDate)}</span> },
    { key: 'state', header: t('marina.common.status'), render: (row) => <Tag tone={CONTRACT_STATE_TONES[row.state]}>{contractStateLabel(row.state)}</Tag> },
    { key: 'total', header: t('marina.common.amount'), className: 'text-right', render: (row) => <MoneyText value={row.total} currency={currency} /> },
    {
      key: 'balance',
      header: t('marina.contracts.balance'),
      className: 'text-right',
      render: (row) => <span className={Number(row.balance) > 0 ? 'font-semibold text-danger-ink' : ''}><MoneyText value={row.balance} currency={currency} /></span>,
    },
  ];

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('marina.boat.contracts')}
          description={t('marina.contracts.description')}
          actions={can(PERMISSIONS.MARINA_CONTRACT) ? <Button icon="plus" onClick={() => setCreating(true)}>{t('marina.contracts.newContract')}</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card xl:flex-row xl:items-end xl:justify-between">
          <ChoiceChips label={t('marina.common.show')} options={filterOptions} value={filter} onChange={setFilter} />
          <div className="flex flex-wrap items-end gap-3">
            <Select label={t('marina.common.type')} value={kind} onChange={(event) => setKind(event.target.value)} options={kindOptions} className="w-40" />
            <Select
              label={t('marina.contractDialog.pier')}
              value={pierId}
              onChange={(event) => setPierId(event.target.value)}
              options={[{ value: '', label: t('marina.contracts.allPiers') }, ...(piers.data ?? []).map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))]}
              className="w-48"
            />
            <Input label={t('marina.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('marina.contracts.searchPlaceholder')} className="w-64" />
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? t('marina.contracts.emptySearch') : t('marina.contracts.emptyFilter')}
          emptyHint={can(PERMISSIONS.MARINA_CONTRACT) ? t('marina.contracts.emptyHint') : undefined}
        />
        <MoreButton query={list} />
      </div>
      {creating && <ContractDialog onClose={() => setCreating(false)} onCreated={(contract) => navigate(`/marina/sozlesmeler/${contract.id}`)} />}
    </MarinaGuard>
  );
}

/**
 * Sözleşme ayrıntısı: tekne, yer, fiyat dökümü (metre fiyatı × boy × birim − indirim), folyolar, son sayaç okumaları ve
 * kara hizmetleri. Bağlandı / ayrıldı / iptal ve ödeme ön büroda (rezervasyon ekranı).
 */
export function ContractDetailPage() {
  const t = useT();
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const contract = useQuery({ queryKey: marinaKeys.contract(id), queryFn: () => api(`/marina/contracts/${id}`) });

  if (contract.isPending) return <MarinaGuard><Spinner label={t('marina.contract.loading')} className="py-16" /></MarinaGuard>;
  if (contract.isError) {
    return (
      <MarinaGuard>
        <Alert tone="danger" title={t('marina.contract.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => contract.refetch()}>{t('common.retry')}</Button>}>
          {contract.error.message}
        </Alert>
      </MarinaGuard>
    );
  }
  const data = contract.data;
  const tz = hotel.data?.timezone;
  const unitLabel = t(`marina.periodUnit.${data.kind}`);
  const balance = data.folios.reduce((sum, folio) => sum + Number(folio.balance), 0);

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={`${data.boat.name} · ${data.berth ?? t('marina.boat.noBerthLower')}`}
          description={`${t('marina.contract.subtitle', { kind: contractKindLabel(data.kind), start: formatDay(data.startDate), end: formatDay(data.endDate) })}${data.confirmationCode ? ` · ${data.confirmationCode}` : ''}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/marina/sozlesmeler')}>{t('marina.contract.contracts')}</Button>
              {can(PERMISSIONS.RESERVATIONS_VIEW) && <Button variant="outline" icon="calendar" onClick={() => navigate(`/rezervasyonlar/${data.reservationId}`)}>{t('marina.contract.openFrontDesk')}</Button>}
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryTile label={t('marina.common.status')} value={contractStateLabel(data.state)} hint={data.state === 'UPCOMING' ? t('marina.contract.upcomingHint') : data.state === 'BERTHED' ? t('marina.contract.departs', { date: formatDay(data.endDate) }) : ' '} icon="anchor" />
          <SummaryTile label={t('marina.contract.totalTile', { currency: data.currency })} value={<MoneyText value={data.total} />} hint={Number(data.discount) > 0 ? t('marina.contract.discountHint', { list: formatMoney(data.listTotal), discount: formatMoney(data.discount) }) : t('marina.contract.noDiscount')} icon="wallet" />
          <SummaryTile label={t('marina.contract.balanceTile', { currency: data.currency })} value={<MoneyText value={balance.toFixed(2)} />} hint={t('marina.contract.balanceHint')} icon="coins" tone={balance > 0 ? 'warning' : 'neutral'} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <Card title={t('marina.contract.boatAndOwner')}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t('marina.boatPicker.label')}</dt><dd><BoatLink id={data.boat.id} name={data.boat.name} /> <span className="text-xs text-ink-muted">{boatTypeLabel(data.boat.type)} · {data.boat.flag}</span></dd>
              <dt className="text-ink-muted">{t('marina.contract.dimensions')}</dt><dd className="tabular-nums">{formatMeters(data.boat.length)} × {formatMeters(data.boat.beam)}{data.boat.draft ? ` · ${formatMeters(data.boat.draft)}` : ''}</dd>
              <dt className="text-ink-muted">{t('marina.boat.owner')}</dt><dd className="font-semibold">{data.owner.name}</dd>
              <dt className="text-ink-muted">{t('marina.boat.phone')}</dt><dd>{data.owner.phone ?? '—'}</dd>
            </dl>
          </Card>
          <Card title={t('marina.contract.priceBreakdown')}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t('marina.contractDialog.tariff')}</dt><dd>{data.tariff.name}</dd>
              <dt className="text-ink-muted">{t('marina.contract.ratePerMeter')}</dt><dd><MoneyText value={data.ratePerMeter} currency={data.currency} /> / {unitLabel}</dd>
              <dt className="text-ink-muted">{t('marina.contract.billedLength')}</dt><dd className="tabular-nums">{formatMeters(data.billedLength)}</dd>
              <dt className="text-ink-muted">{t('marina.contract.units')}</dt><dd>{data.units} {unitLabel}</dd>
              <dt className="text-ink-muted">{t('marina.contract.listTotal')}</dt><dd><MoneyText value={data.listTotal} currency={data.currency} /></dd>
              <dt className="text-ink-muted">{t('marina.contractDialog.discount')}</dt><dd>{Number(data.discount) > 0 ? <><MoneyText value={data.discount} currency={data.currency} /> · {data.discountReason}</> : '—'}</dd>
            </dl>
            {data.notes && <p className="mt-4 whitespace-pre-line text-sm text-ink-muted">{data.notes}</p>}
          </Card>
          <Card title={t('marina.contract.folios')} description={t('marina.contract.foliosHint')}>
            {data.folios.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('marina.contract.noFolios')}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {data.folios.map((folio) => (
                  <li key={folio.id} className="flex items-center justify-between rounded-control border border-line px-3 py-2">
                    <span>{t('marina.contract.folio', { window: folio.window })} <span className="text-xs text-ink-muted">· {folio.status === 'OPEN' ? t('marina.contract.folioOpen') : t('marina.contract.folioClosed')}</span></span>
                    <span className="text-right">
                      <MoneyText value={folio.balance} currency={data.currency} />
                      <span className="block text-xs text-ink-muted">{t('marina.contract.charges')} <MoneyText value={folio.charges} /> · {t('marina.contract.paid')} <MoneyText value={folio.payments} /></span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Card title={t('marina.contract.readings')} description={t('marina.contract.readingsHint')}>
            {data.readings.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('marina.contract.noReadings')}</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {data.readings.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold">{meterKindLabel(row.kind)}</span>
                      <span className="ml-2 text-ink-muted">{formatStamp(row.readAt, tz)} · {formatReading(row.value)} (+{formatReading(row.consumption)})</span>
                    </span>
                    <MoneyText value={row.amount} currency={data.currency} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('marina.boat.landServices')} description={t('marina.contract.ordersHint')}>
            {data.orders.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('marina.boat.noLandServices')}</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {data.orders.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold">{row.serviceName}</span>
                      <span className="ml-2 text-ink-muted">{formatDay(row.plannedFor)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      {row.amount && <MoneyText value={row.amount} currency={data.currency} />}
                      <Tag tone={ORDER_STATUS_TONES[row.status]}>{orderStatusLabel(row.status)}</Tag>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </MarinaGuard>
  );
}
