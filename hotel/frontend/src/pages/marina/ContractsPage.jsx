import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { MARINA_CONTRACT_FILTER_LABELS, MARINA_CONTRACT_FILTERS, MARINA_CONTRACT_KINDS, MARINA_CONTRACT_KIND_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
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
const FILTER_OPTIONS = [...Object.keys(MARINA_CONTRACT_FILTERS), 'ALL'].map((value) => ({ value, label: MARINA_CONTRACT_FILTER_LABELS[value] }));
const KIND_OPTIONS = [{ value: '', label: 'Tüm türler' }, ...MARINA_CONTRACT_KINDS.map((value) => ({ value, label: MARINA_CONTRACT_KIND_LABELS[value] }))];

/**
 * Bağlama sözleşmeleri (modül 67): süren / başlayacak / bağlı / ayrılmış / iptal süzgeci, tür ve iskele, arama
 * (tekne, sahip, yer). Bakiye folyolardan (ödeme ön büroda / kasada alınır).
 */
export function ContractsPage() {
  const can = useCan();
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
      header: 'Tekne',
      render: (row) => (
        <div className="min-w-0">
          <BoatLink id={row.boatId} name={row.boatName} />
          <span className="block truncate text-xs text-ink-muted">{formatMeters(row.boatLength)} · {row.ownerName}</span>
        </div>
      ),
    },
    { key: 'berth', header: 'Yer', className: 'whitespace-nowrap', render: (row) => <ContractLink id={row.id}>{row.berth ?? 'Yer atanmamış'}</ContractLink> },
    {
      key: 'kind',
      header: 'Tür',
      render: (row) => (
        <div>
          {contractKindLabel(row.kind)}
          <span className="block truncate text-xs text-ink-muted">{row.tariffName}</span>
        </div>
      ),
    },
    { key: 'dates', header: 'Tarih', render: (row) => <span className="whitespace-nowrap">{formatDay(row.startDate)} – {formatDay(row.endDate)}</span> },
    { key: 'state', header: 'Durum', render: (row) => <Tag tone={CONTRACT_STATE_TONES[row.state]}>{contractStateLabel(row.state)}</Tag> },
    { key: 'total', header: 'Tutar', className: 'text-right', render: (row) => <MoneyText value={row.total} currency={currency} /> },
    {
      key: 'balance',
      header: 'Bakiye',
      className: 'text-right',
      render: (row) => <span className={Number(row.balance) > 0 ? 'font-semibold text-danger-ink' : ''}><MoneyText value={row.balance} currency={currency} /></span>,
    },
  ];

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Bağlama sözleşmeleri"
          description="Sözleşme = rezervasyon: bağlandı / ayrıldı / iptal, ödeme ve folyo ön büroda. Sayaç ve kara hizmetleri sözleşmenin folyosuna yazılır."
          actions={can(PERMISSIONS.MARINA_CONTRACT) ? <Button icon="plus" onClick={() => setCreating(true)}>Yeni sözleşme</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card xl:flex-row xl:items-end xl:justify-between">
          <ChoiceChips label="Göster" options={FILTER_OPTIONS} value={filter} onChange={setFilter} />
          <div className="flex flex-wrap items-end gap-3">
            <Select label="Tür" value={kind} onChange={(event) => setKind(event.target.value)} options={KIND_OPTIONS} className="w-40" />
            <Select
              label="İskele"
              value={pierId}
              onChange={(event) => setPierId(event.target.value)}
              options={[{ value: '', label: 'Tüm iskeleler' }, ...(piers.data ?? []).map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))]}
              className="w-48"
            />
            <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Tekne, sahip ya da yer" className="w-64" />
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? 'Aramaya uyan sözleşme yok' : 'Bu süzgeçte sözleşme yok'}
          emptyHint={can(PERMISSIONS.MARINA_CONTRACT) ? 'Yeni sözleşme tekneye uygun boş yerleri önerir.' : undefined}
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
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const contract = useQuery({ queryKey: marinaKeys.contract(id), queryFn: () => api(`/marina/contracts/${id}`) });

  if (contract.isPending) return <MarinaGuard><Spinner label="Sözleşme yükleniyor…" className="py-16" /></MarinaGuard>;
  if (contract.isError) {
    return (
      <MarinaGuard>
        <Alert tone="danger" title="Sözleşme açılamadı" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => contract.refetch()}>Tekrar dene</Button>}>
          {contract.error.message}
        </Alert>
      </MarinaGuard>
    );
  }
  const data = contract.data;
  const tz = hotel.data?.timezone;
  const unitLabel = data.kind === 'DAILY' ? 'gün' : data.kind === 'MONTHLY' ? 'ay' : 'sezon';
  const balance = data.folios.reduce((sum, folio) => sum + Number(folio.balance), 0);

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={`${data.boat.name} · ${data.berth ?? 'yer atanmamış'}`}
          description={`${contractKindLabel(data.kind)} bağlama · ${formatDay(data.startDate)} – ${formatDay(data.endDate)}${data.confirmationCode ? ` · ${data.confirmationCode}` : ''}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/marina/sozlesmeler')}>Sözleşmeler</Button>
              {can(PERMISSIONS.RESERVATIONS_VIEW) && <Button variant="outline" icon="calendar" onClick={() => navigate(`/rezervasyonlar/${data.reservationId}`)}>Ön büroda aç</Button>}
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryTile label="Durum" value={contractStateLabel(data.state)} hint={data.state === 'UPCOMING' ? 'Bağlanınca ön büroda giriş yapılır' : data.state === 'BERTHED' ? `${formatDay(data.endDate)} ayrılış` : ' '} icon="anchor" />
          <SummaryTile label={`Sözleşme tutarı (${data.currency})`} value={<MoneyText value={data.total} />} hint={Number(data.discount) > 0 ? `Liste ${formatMoney(data.listTotal)} − indirim ${formatMoney(data.discount)}` : 'İndirimsiz'} icon="wallet" />
          <SummaryTile label={`Folyo bakiyesi (${data.currency})`} value={<MoneyText value={balance.toFixed(2)} />} hint="Sayaç ve kara hizmetleri dahil" icon="coins" tone={balance > 0 ? 'warning' : 'neutral'} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <Card title="Tekne ve sahip">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Tekne</dt><dd><BoatLink id={data.boat.id} name={data.boat.name} /> <span className="text-xs text-ink-muted">{boatTypeLabel(data.boat.type)} · {data.boat.flag}</span></dd>
              <dt className="text-ink-muted">Ölçüler</dt><dd className="tabular-nums">{formatMeters(data.boat.length)} × {formatMeters(data.boat.beam)}{data.boat.draft ? ` · ${formatMeters(data.boat.draft)}` : ''}</dd>
              <dt className="text-ink-muted">Sahip</dt><dd className="font-semibold">{data.owner.name}</dd>
              <dt className="text-ink-muted">Telefon</dt><dd>{data.owner.phone ?? '—'}</dd>
            </dl>
          </Card>
          <Card title="Fiyat dökümü">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Tarife</dt><dd>{data.tariff.name}</dd>
              <dt className="text-ink-muted">Metre fiyatı</dt><dd><MoneyText value={data.ratePerMeter} currency={data.currency} /> / {unitLabel}</dd>
              <dt className="text-ink-muted">Faturalanan boy</dt><dd className="tabular-nums">{formatMeters(data.billedLength)}</dd>
              <dt className="text-ink-muted">Birim</dt><dd>{data.units} {unitLabel}</dd>
              <dt className="text-ink-muted">Liste tutarı</dt><dd><MoneyText value={data.listTotal} currency={data.currency} /></dd>
              <dt className="text-ink-muted">İndirim</dt><dd>{Number(data.discount) > 0 ? <><MoneyText value={data.discount} currency={data.currency} /> · {data.discountReason}</> : '—'}</dd>
            </dl>
            {data.notes && <p className="mt-4 whitespace-pre-line text-sm text-ink-muted">{data.notes}</p>}
          </Card>
          <Card title="Folyolar" description="Ödeme ve fatura ön büroda / kasada.">
            {data.folios.length === 0 ? (
              <p className="text-sm text-ink-muted">Henüz folyo yok (ilk kalemde açılır).</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {data.folios.map((folio) => (
                  <li key={folio.id} className="flex items-center justify-between rounded-control border border-line px-3 py-2">
                    <span>Folyo {folio.window} <span className="text-xs text-ink-muted">· {folio.status === 'OPEN' ? 'açık' : 'kapalı'}</span></span>
                    <span className="text-right">
                      <MoneyText value={folio.balance} currency={data.currency} />
                      <span className="block text-xs text-ink-muted">borç <MoneyText value={folio.charges} /> · ödenen <MoneyText value={folio.payments} /></span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Card title="Sayaç okumaları" description="Son 12 okuma (bu sözleşmenin folyosuna yazılanlar).">
            {data.readings.length === 0 ? (
              <p className="text-sm text-ink-muted">Okuma yok.</p>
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
          <Card title="Kara hizmetleri" description="Bu sözleşmenin folyosuna yazılan siparişler.">
            {data.orders.length === 0 ? (
              <p className="text-sm text-ink-muted">Kara hizmeti yok.</p>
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
