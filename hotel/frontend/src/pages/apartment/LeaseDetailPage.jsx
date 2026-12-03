import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card } from '@hotelos/ui';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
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

const FOLIO_STATUS_KEYS = Object.freeze({ OPEN: 'apartment.lease.folioOpen', CLOSED: 'apartment.lease.folioClosed' });

/** Döngü sonucunun bildirimi. @param {{ done: string[], failed: string | null }} result */
function announceBilling(result) {
  if (result.failed) {
    toastError(tNow('apartment.lease.billingFailed', { message: result.failed }));
    return;
  }
  if (result.done.length === 0) {
    toastSuccess(tNow('apartment.lease.billingNothingDue'));
    return;
  }
  toastSuccess(tNow('apartment.lease.billingDone', { periods: result.done.map(formatPeriod).join(', ') }));
}

/**
 * Kira sözleşmesi (modül 64): özet, kiracı ve carisi, aylık dönemler (durum, aidat, cariye aktarılan, fatura), folyolar ve
 * sayaç okumaları. Apart yönetimi döngüyü elle çalıştırabilir (otomatik döngü kapalıyken de). Giriş / çıkış (erken çıkış
 * dahil), iptal ve ödeme ön büroda (rezervasyon ekranı); tarih / tip / fiyat orada değişmez (`LEASE_MANAGED`), uzatma yeni sözleşmeyle.
 */
export function LeaseDetailPage() {
  const t = useT();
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

  const pending = QueryState({ query: lease, label: t('apartment.lease.loading'), errorTitle: t('apartment.lease.loadFailed') });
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
          title={`${data.unit ?? t('apartment.lease.noUnit')} · ${data.tenant}`}
          description={`${t('apartment.lease.subtitle', { from: formatDay(data.startDate), to: formatDay(data.endDate) })}${data.confirmationCode ? ` · ${data.confirmationCode}` : ''}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/apart/sozlesmeler')}>{t('apartment.lease.back')}</Button>
              {can(PERMISSIONS.RESERVATIONS_VIEW) && <Button variant="outline" icon="calendar" onClick={() => navigate(`/rezervasyonlar/${data.reservationId}`)}>{t('apartment.lease.openFrontDesk')}</Button>}
              {can(PERMISSIONS.APARTMENT_MANAGE) && (
                <Button icon="refresh" disabled={billing.isPending} onClick={() => billing.mutate()}>{billing.isPending ? t('apartment.lease.running') : t('apartment.lease.runBilling')}</Button>
              )}
            </div>
          }
        />

        {failed && (
          <Alert tone="danger" title={t('apartment.lease.failedTitle', { period: formatPeriod(failed.period) })}>
            {failed.message} {t('apartment.lease.failedBody')}
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryTile label={t('apartment.lease.state')} value={leaseStateLabel(data.state)} hint={data.state === 'UPCOMING' ? t('apartment.lease.upcomingHint') : data.state === 'ACTIVE' ? t('apartment.lease.checkOutHint', { date: formatDay(data.endDate) }) : ' '} icon="building" />
          <SummaryTile label={t('apartment.lease.monthlyRentTile', { currency: currency ?? '' })} value={<MoneyText value={data.monthlyRent} />} hint={t('apartment.lease.rentHint', { dues: Number(data.monthlyDues) > 0 ? data.monthlyDues : '—', deposit: Number(data.depositAmount) > 0 ? data.depositAmount : '—', total: data.total })} icon="wallet" />
          <SummaryTile label={t('apartment.lease.balanceTile', { currency: currency ?? '' })} value={<MoneyText value={data.ledgerAccount.balance} />} hint={balance > 0 ? t('apartment.lease.balanceDebt') : balance < 0 ? t('apartment.lease.balanceCredit') : t('apartment.lease.balanceZero')} icon="coins" tone={balance > 0 ? 'warning' : 'neutral'} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <TenantCard data={data} />
          <Card title={t('apartment.lease.contract')}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t('apartment.lease.unit')}</dt><dd className="font-semibold">{data.unit ?? '—'}</dd>
              <dt className="text-ink-muted">{t('apartment.lease.dates')}</dt><dd>{formatDay(data.startDate)} – {formatDay(data.endDate)}</dd>
              <dt className="text-ink-muted">{t('apartment.lease.monthlyRent')}</dt><dd><MoneyText value={data.monthlyRent} currency={currency} /></dd>
              <dt className="text-ink-muted">{t('apartment.lease.monthlyDues')}</dt><dd><MoneyText value={data.monthlyDues} currency={currency} /></dd>
              <dt className="text-ink-muted">{t('apartment.lease.deposit')}</dt><dd><MoneyText value={data.depositAmount} currency={currency} /> <span className="text-xs text-ink-muted">{t('apartment.lease.depositNote')}</span></dd>
              <dt className="text-ink-muted">{t('apartment.lease.totalRent')}</dt><dd><MoneyText value={data.total} currency={currency} /></dd>
              <dt className="text-ink-muted">{t('apartment.lease.period')}</dt><dd>{t('apartment.lease.periodsClosed', { billed, count: data.periods.length })}</dd>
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
  const t = useT();
  const can = useCan();
  return (
    <Card title={t('apartment.lease.tenant')}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-muted">{t('apartment.lease.name')}</dt><dd className="font-semibold">{data.tenant}</dd>
        <dt className="text-ink-muted">{t('apartment.lease.phone')}</dt><dd>{data.phone ? <a href={`tel:${data.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{data.phone}</a> : '—'}</dd>
        <dt className="text-ink-muted">{t('apartment.lease.email')}</dt><dd className="truncate">{data.email ?? '—'}</dd>
        <dt className="text-ink-muted">{t('apartment.lease.ledgerCode')}</dt>
        <dd>{can(PERMISSIONS.ACCOUNTING_VIEW) ? <Link to={`/muhasebe/cariler/${data.ledgerAccount.id}`} className="font-semibold hover:underline">{data.ledgerAccount.code}</Link> : data.ledgerAccount.code}</dd>
      </dl>
      {can(PERMISSIONS.GUESTS_VIEW) && <Link to={`/misafirler/${data.tenantId}`} className="mt-4 inline-block text-sm font-semibold hover:underline">{t('apartment.lease.guestCard')}</Link>}
    </Card>
  );
}

/** @param {{ data: any, currency?: string }} props */
function FoliosCard({ data, currency }) {
  const t = useT();
  const can = useCan();
  return (
    <Card title={t('apartment.lease.folios')} description={t('apartment.lease.foliosDescription')}>
      {data.folios.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('apartment.lease.noFolios')}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {data.folios.map((folio) => (
            <li key={folio.id} className="flex items-center justify-between rounded-control border border-line px-3 py-2">
              <span>{t('apartment.lease.folio', { window: folio.window })} <span className="text-xs text-ink-muted">· {FOLIO_STATUS_KEYS[folio.status] ? t(FOLIO_STATUS_KEYS[folio.status]) : folio.status}</span></span>
              <span className="text-right">
                <MoneyText value={folio.balance} currency={currency} />
                <span className="block text-xs text-ink-muted">{t('apartment.lease.folioCharges')} <MoneyText value={folio.chargesTotal} /> · {t('apartment.lease.folioPaid')} <MoneyText value={folio.paymentsTotal} /></span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {can(PERMISSIONS.FOLIO_VIEW) && <Link to={`/folyolar/${data.reservationId}`} className="mt-4 inline-block text-sm font-semibold hover:underline">{t('apartment.lease.openFolio')}</Link>}
    </Card>
  );
}

/** @param {{ periods: any[], currency?: string }} props */
function PeriodsCard({ periods, currency }) {
  const t = useT();
  const can = useCan();
  const canInvoices = can(PERMISSIONS.INVOICES_VIEW);
  return (
    <Card title={t('apartment.lease.periods')} description={t('apartment.lease.periodsDescription')}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
            <tr>
              <th className="py-2 pr-4">{t('apartment.lease.colPeriod')}</th><th className="py-2 pr-4">{t('apartment.lease.colDates')}</th><th className="py-2 pr-4">{t('apartment.lease.colState')}</th>
              <th className="py-2 pr-4 text-right">{t('apartment.lease.colDues')}</th><th className="py-2 pr-4 text-right">{t('apartment.lease.colTotal')}</th><th className="py-2 pr-4 text-right">{t('apartment.lease.colTransferred')}</th><th className="py-2">{t('apartment.lease.colInvoice')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {periods.map((period) => (
              <tr key={period.period} className="align-top">
                <td className="py-2.5 pr-4 font-semibold">{formatPeriod(period.period)}</td>
                <td className="whitespace-nowrap py-2.5 pr-4 text-ink-muted">{formatDay(period.from)} – {formatDay(period.to)} <span className="text-xs">{t('apartment.lease.days', { days: period.days })}</span></td>
                <td className="py-2.5 pr-4">
                  <Tag tone={PERIOD_STATUS_TONES[period.status]}>{periodStatusLabel(period.status)}</Tag>
                  {period.message && <span className={`mt-1 block max-w-xs text-xs ${period.status === 'FAILED' ? 'text-danger-ink' : 'text-ink-muted'}`}>{period.message}</span>}
                </td>
                <td className="py-2.5 pr-4 text-right">{period.duesAmount ? <MoneyText value={period.duesAmount} currency={currency} /> : '—'}</td>
                <td className="py-2.5 pr-4 text-right">{period.total ? <MoneyText value={period.total} currency={currency} /> : '—'}</td>
                <td className="py-2.5 pr-4 text-right">{period.transferred ? <MoneyText value={period.transferred} currency={currency} /> : '—'}</td>
                <td className="py-2.5">
                  {period.invoice ? (
                    canInvoices ? <Link to={`/faturalar/${period.invoice.id}`} className="font-semibold hover:underline">{period.invoice.number ?? t('apartment.lease.draft')}</Link> : (period.invoice.number ?? t('apartment.lease.draft'))
                  ) : (
                    <span className="text-xs text-ink-muted">{period.status === 'DONE' ? t('apartment.lease.draftPending') : '—'}</span>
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
  const t = useT();
  return (
    <Card title={t('apartment.lease.readings')} description={t('apartment.lease.readingsDescription')}>
      {readings.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('apartment.lease.noReadings')}</p>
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
