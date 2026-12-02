import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card } from '@hotelos/ui';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { api, apiPost } from '../../lib/api.js';
import {
  LEASE_STATE_TONES,
  PERIOD_STATUS_TONES,
  apartmentKeys,
  formatDay,
  formatPeriod,
  formatReading,
  formatUnitPrice,
  leaseStateLabel,
  meterKindLabel,
  meterUnit,
  periodStatusLabel,
} from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ApartmentGuard, QueryState, Tag } from './ApartmentShared.jsx';

const FOLIO_STATUS_LABELS = Object.freeze({ OPEN: 'açık', CLOSED: 'kapalı' });

/** Döngü sonucunun bildirimi. @param {{ done: string[], failed: string | null }} result */
function announceBilling(result) {
  if (result.failed) {
    toastError(`Dönem kapanamadı: ${result.failed}`);
    return;
  }
  if (result.done.length === 0) {
    toastSuccess('Vadesi gelmiş dönem yok (dönem, son gecesinin gün kapanışından sonra kapanır)');
    return;
  }
  toastSuccess(`${result.done.map(formatPeriod).join(', ')} dönemi kapandı; bakiye kiracının carisine aktarıldı`);
}

/**
 * Kira sözleşmesi (modül 64): özet, kiracı ve carisi, aylık dönemler (durum, aidat, cariye aktarılan, fatura), folyolar ve
 * sayaç okumaları. Apart yönetimi döngüyü elle çalıştırabilir (otomatik döngü kapalıyken de). Giriş / çıkış (erken çıkış
 * dahil), iptal ve ödeme ön büroda (rezervasyon ekranı); tarih / tip / fiyat orada değişmez (`LEASE_MANAGED`), uzatma yeni sözleşmeyle.
 */
export function LeaseDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const lease = useQuery({ queryKey: apartmentKeys.lease(id), queryFn: () => api(`/apartment/leases/${id}`) });
  const billing = useMutation({
    mutationFn: () => apiPost(`/apartment/leases/${id}/billing`, {}),
    onSuccess: (result) => {
      queryClient.setQueryData(apartmentKeys.lease(id), result.lease);
      queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      announceBilling(result);
    },
    onError: (error) => toastError(error.message),
  });

  const pending = QueryState({ query: lease, label: 'Sözleşme yükleniyor…', errorTitle: 'Sözleşme açılamadı' });
  if (pending) return <ApartmentGuard>{pending}</ApartmentGuard>;

  const data = lease.data;
  const currency = hotel.data?.currency;
  const balance = Number(data.ledgerAccount.balance);
  const failed = data.periods.find((period) => period.status === 'FAILED');
  const billed = data.periods.filter((period) => period.status === 'DONE').length;

  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={`${data.unit ?? 'Daire yok'} · ${data.tenant}`}
          description={`Kira sözleşmesi · ${formatDay(data.startDate)} – ${formatDay(data.endDate)}${data.confirmationCode ? ` · ${data.confirmationCode}` : ''}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/apart/sozlesmeler')}>Sözleşmeler</Button>
              {can(PERMISSIONS.RESERVATIONS_VIEW) && <Button variant="outline" icon="calendar" onClick={() => navigate(`/rezervasyonlar/${data.reservationId}`)}>Ön büroda aç</Button>}
              {can(PERMISSIONS.APARTMENT_MANAGE) && (
                <Button icon="refresh" disabled={billing.isPending} onClick={() => billing.mutate()}>{billing.isPending ? 'Çalışıyor…' : 'Döngüyü şimdi çalıştır'}</Button>
              )}
            </div>
          }
        />

        {failed && (
          <Alert tone="danger" title={`${formatPeriod(failed.period)} dönemi kapanamadı — elle bakılmalı`}>
            {failed.message} Folyoyu düzelttikten sonra döngü bir sonraki çalışmada (30 dakikada bir) ya da "Döngüyü şimdi çalıştır" ile yeniden dener; sonraki dönemler bu dönemi bekler.
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryTile label="Durum" value={leaseStateLabel(data.state)} hint={data.state === 'UPCOMING' ? 'Kiracı gelince ön büroda giriş yapılır' : data.state === 'ACTIVE' ? `${formatDay(data.endDate)} çıkış` : ' '} icon="building" />
          <SummaryTile label={`Aylık kira (${currency ?? ''})`} value={<MoneyText value={data.monthlyRent} />} hint={`Aidat ${Number(data.monthlyDues) > 0 ? data.monthlyDues : '—'} · depozito ${Number(data.depositAmount) > 0 ? data.depositAmount : '—'} · toplam kira ${data.total}`} icon="wallet" />
          <SummaryTile label={`Cari bakiye (${currency ?? ''})`} value={<MoneyText value={data.ledgerAccount.balance} />} hint={balance > 0 ? 'Kiracının borcu (kapanmış dönemler)' : balance < 0 ? 'Kiracının alacağı (fazla / ön ödeme)' : 'Borç yok'} icon="coins" tone={balance > 0 ? 'warning' : 'neutral'} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <TenantCard data={data} />
          <Card title="Sözleşme">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Daire</dt><dd className="font-semibold">{data.unit ?? '—'}</dd>
              <dt className="text-ink-muted">Tarih</dt><dd>{formatDay(data.startDate)} – {formatDay(data.endDate)}</dd>
              <dt className="text-ink-muted">Aylık kira</dt><dd><MoneyText value={data.monthlyRent} currency={currency} /></dd>
              <dt className="text-ink-muted">Aylık aidat</dt><dd><MoneyText value={data.monthlyDues} currency={currency} /></dd>
              <dt className="text-ink-muted">Depozito</dt><dd><MoneyText value={data.depositAmount} currency={currency} /> <span className="text-xs text-ink-muted">(folyoya alınmaz)</span></dd>
              <dt className="text-ink-muted">Toplam kira</dt><dd><MoneyText value={data.total} currency={currency} /></dd>
              <dt className="text-ink-muted">Dönem</dt><dd>{billed} / {data.periods.length} kapandı</dd>
            </dl>
            {data.notes && <p className="mt-4 whitespace-pre-line text-sm text-ink-muted">{data.notes}</p>}
          </Card>
          <FoliosCard data={data} currency={currency} />
        </div>

        <PeriodsCard periods={data.periods} currency={currency} />
        <ReadingsCard readings={data.readings} currency={currency} />
      </div>
    </ApartmentGuard>
  );
}

/** @param {{ data: any }} props */
function TenantCard({ data }) {
  const can = useCan();
  return (
    <Card title="Kiracı">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-muted">Ad</dt><dd className="font-semibold">{data.tenant}</dd>
        <dt className="text-ink-muted">Telefon</dt><dd>{data.phone ? <a href={`tel:${data.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{data.phone}</a> : '—'}</dd>
        <dt className="text-ink-muted">E-posta</dt><dd className="truncate">{data.email ?? '—'}</dd>
        <dt className="text-ink-muted">Cari kodu</dt>
        <dd>{can(PERMISSIONS.ACCOUNTING_VIEW) ? <Link to={`/muhasebe/cariler/${data.ledgerAccount.id}`} className="font-semibold hover:underline">{data.ledgerAccount.code}</Link> : data.ledgerAccount.code}</dd>
      </dl>
      {can(PERMISSIONS.GUESTS_VIEW) && <Link to={`/misafirler/${data.tenantId}`} className="mt-4 inline-block text-sm font-semibold hover:underline">Misafir kartında iletişim ve kimlik →</Link>}
    </Card>
  );
}

/** @param {{ data: any, currency?: string }} props */
function FoliosCard({ data, currency }) {
  const can = useCan();
  return (
    <Card title="Folyolar" description="Her ay bir folyo: dönem kapanınca bakiye cariye aktarılır ve folyo kapanır.">
      {data.folios.length === 0 ? (
        <p className="text-sm text-ink-muted">Henüz folyo yok (ilk kalemde açılır).</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {data.folios.map((folio) => (
            <li key={folio.id} className="flex items-center justify-between rounded-control border border-line px-3 py-2">
              <span>Folyo {folio.window} <span className="text-xs text-ink-muted">· {FOLIO_STATUS_LABELS[folio.status] ?? folio.status}</span></span>
              <span className="text-right">
                <MoneyText value={folio.balance} currency={currency} />
                <span className="block text-xs text-ink-muted">borç <MoneyText value={folio.chargesTotal} /> · ödenen <MoneyText value={folio.paymentsTotal} /></span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {can(PERMISSIONS.FOLIO_VIEW) && <Link to={`/folyolar/${data.reservationId}`} className="mt-4 inline-block text-sm font-semibold hover:underline">Folyo ekranında aç →</Link>}
    </Card>
  );
}

/** @param {{ periods: any[], currency?: string }} props */
function PeriodsCard({ periods, currency }) {
  const can = useCan();
  const canInvoices = can(PERMISSIONS.INVOICES_VIEW);
  return (
    <Card title="Aylık dönemler" description="Dönem = takvim ayı ∩ sözleşme. Dönemin son gecesinin gün kapanışından sonra aidat yazılır, bakiye kiracının carisine aktarılır, folyo kapanır ve fatura taslağı açılır.">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
            <tr>
              <th className="py-2 pr-4">Dönem</th><th className="py-2 pr-4">Tarih</th><th className="py-2 pr-4">Durum</th>
              <th className="py-2 pr-4 text-right">Aidat</th><th className="py-2 pr-4 text-right">Dönem toplamı</th><th className="py-2 pr-4 text-right">Cariye aktarılan</th><th className="py-2">Fatura</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {periods.map((period) => (
              <tr key={period.period} className="align-top">
                <td className="py-2.5 pr-4 font-semibold">{formatPeriod(period.period)}</td>
                <td className="whitespace-nowrap py-2.5 pr-4 text-ink-muted">{formatDay(period.from)} – {formatDay(period.to)} <span className="text-xs">({period.days} gün)</span></td>
                <td className="py-2.5 pr-4">
                  <Tag tone={PERIOD_STATUS_TONES[period.status]}>{periodStatusLabel(period.status)}</Tag>
                  {period.message && <span className={`mt-1 block max-w-xs text-xs ${period.status === 'FAILED' ? 'text-danger-ink' : 'text-ink-muted'}`}>{period.message}</span>}
                </td>
                <td className="py-2.5 pr-4 text-right">{period.duesAmount ? <MoneyText value={period.duesAmount} currency={currency} /> : '—'}</td>
                <td className="py-2.5 pr-4 text-right">{period.total ? <MoneyText value={period.total} currency={currency} /> : '—'}</td>
                <td className="py-2.5 pr-4 text-right">{period.transferred ? <MoneyText value={period.transferred} currency={currency} /> : '—'}</td>
                <td className="py-2.5">
                  {period.invoice ? (
                    canInvoices ? <Link to={`/faturalar/${period.invoice.id}`} className="font-semibold hover:underline">{period.invoice.number ?? 'Taslak'}</Link> : (period.invoice.number ?? 'Taslak')
                  ) : (
                    <span className="text-xs text-ink-muted">{period.status === 'DONE' ? 'Taslak bekleniyor' : '—'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** @param {{ readings: any[], currency?: string }} props */
function ReadingsCard({ readings, currency }) {
  return (
    <Card title="Sayaç okumaları" description="Bu sözleşmenin folyosuna yazılan okumalar (son 24).">
      {readings.length === 0 ? (
        <p className="text-sm text-ink-muted">Okuma yok.</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {readings.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-semibold">{meterKindLabel(row.kind)}</span>
                <span className="ml-2 text-ink-muted">
                  {formatDay(row.readOn)} · {formatReading(row.value)} (+{formatReading(row.consumption)} {meterUnit(row.kind)} × {formatUnitPrice(row.unitPrice)})
                </span>
              </span>
              <MoneyText value={row.amount} currency={currency} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
