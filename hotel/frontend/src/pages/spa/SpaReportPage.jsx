import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, EmptyState, Select, Spinner } from '@hotelos/ui';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { dottedDay, rangeOf, spaKeys } from '../../lib/spa.js';

const PERIODS = Object.freeze(['past7', 'past30', 'past365', 'month']);
/** @param {(key: string) => string} t */
const bucketLabel = (t, bucket, kind) => (kind === 'DAY' ? `${bucket.slice(8, 10)}.${bucket.slice(5, 7)}` : `${t(`spa.report.month${Number(bucket.slice(5, 7))}`)} ${bucket.slice(2, 4)}`);
/** @param {(key: string, vars?: object) => string} t */
const hours = (t, minutes) => t('spa.report.hours', { hours: (Math.round(minutes / 6) / 10).toLocaleString(getIntlLocale()) });

/**
 * Spa raporu (modül 57): dönemin (randevu gününe göre) cirosu, tamamlanan / iptal / gelmedi sayıları, hizmet ve
 * kategori dökümü, terapist performansı (randevu, saat, ciro, doluluk) ve eğilim. Ciro misafirin ödediği toplamdır
 * (vergi dahil); geç iptal ve gelmedi bedelleri ayrı gösterilir.
 */
export function SpaReportPage() {
  const t = useT();
  const [period, setPeriod] = useState('past30');
  const range = rangeOf(period);
  const query = useQuery({ queryKey: spaKeys.report(range), queryFn: () => api(withQuery('/spa/report', range)), placeholderData: keepPreviousData });
  const data = query.data;
  const money = (value) => formatMoney(value, data?.currency ?? '');

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Select label={t('spa.common.period')} compact options={PERIODS.map((value) => ({ value, label: t(`spa.range.${value}`) }))} value={period} onChange={(event) => setPeriod(event.target.value)} className="w-52" />
        <p className="pb-1 text-sm text-ink-muted">
          {t('spa.report.rangeNote', { from: dottedDay(range.from), to: dottedDay(range.to) })}
        </p>
      </Toolbar>
      {query.isPending && <Spinner className="py-10" label={t('spa.report.loading')} />}
      {query.isError && (
        <Alert tone="danger" title={t('spa.report.loadFailed')} action={<Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {data && data.totals.appointments === 0 && <EmptyState icon="chart" title={t('spa.report.emptyTitle')} description={t('spa.report.emptyDescription')} />}
      {data && data.totals.appointments > 0 && (
        <div className={`flex flex-col gap-4 ${query.isFetching ? 'opacity-80' : ''}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryTile label={t('spa.common.completed')} value={data.totals.completed} hint={t('spa.report.completedHint', { guests: data.totals.guests, booked: data.totals.booked })} icon="checkCircle" />
            <SummaryTile label={t('spa.common.cancelled')} value={data.totals.cancelled} hint={t('spa.report.ofClosed', { pct: formatPercent(data.totals.cancellationPct) })} icon="close" />
            <SummaryTile label={t('spa.common.noShow')} value={data.totals.noShow} hint={t('spa.report.ofClosed', { pct: formatPercent(data.totals.noShowPct) })} icon="alertCircle" tone={data.totals.noShow ? 'warning' : 'neutral'} />
            <SummaryTile label={t('spa.common.fromPortal')} value={data.totals.portal} hint={t('spa.report.ofAppointments', { pct: formatPercent(data.totals.portalPct) })} icon="globe" />
          </div>
          <Card title={t('spa.report.revenueTitle')} description={t('spa.report.revenueDescription')}>
            <dl className="grid gap-4 sm:grid-cols-4">
              <Figure label={t('spa.report.serviceRevenue')} value={money(data.totals.revenue)} />
              <Figure label={t('spa.report.feeRevenue')} value={money(data.totals.feeRevenue)} />
              <Figure label={t('spa.report.total')} value={money(data.totals.totalRevenue)} strong />
              <Figure label={t('spa.report.uncollected')} value={money(data.totals.openBalance)} tone={Number(data.totals.openBalance) > 0 ? 'text-warning-ink' : ''} />
            </dl>
          </Card>

          {data.trend.points.length > 1 && <TrendCard trend={data.trend} money={money} />}

          <Card title={t('spa.report.therapistsTitle')} description={t('spa.report.therapistsDescription')}>
            <ReportTable
              head={[t('spa.common.therapist'), t('spa.report.colAppointments'), t('spa.report.colSessions'), t('spa.report.colDuration'), t('spa.report.colOccupancy'), t('spa.report.colRevenue')]}
              rows={data.therapists.map((row) => [
                <span key="name" className="font-semibold text-ink">
                  {row.name}
                  {row.title && <span className="block text-xs font-normal text-ink-muted">{row.title}</span>}
                </span>,
                row.appointments,
                row.sessions,
                hours(t, row.minutes),
                row.workMinutes ? <Occupancy key="occ" pct={row.occupancyPct} /> : '—',
                money(row.revenue),
              ])}
              empty={t('spa.report.therapistsEmpty')}
            />
          </Card>

          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card title={t('spa.report.servicesTitle')} description={t('spa.report.servicesDescription')}>
              <ReportTable
                head={[t('spa.common.service'), t('spa.common.completed'), t('spa.common.cancelled'), t('spa.common.noShow'), t('spa.report.colRevenue'), t('spa.report.colFee')]}
                rows={data.services.map((row) => [
                  <span key="name" className="font-semibold text-ink">
                    {row.name}
                    <span className="block text-xs font-normal text-ink-muted">
                      {t(`spa.category.${row.category}`, row.category)}
                      {row.kind === 'GROUP' ? ` · ${t('spa.serviceKind.GROUP')}` : ''}
                    </span>
                  </span>,
                  row.completed,
                  row.cancelled,
                  row.noShow,
                  money(row.revenue),
                  Number(row.fees) ? money(row.fees) : '—',
                ])}
                empty={t('spa.report.servicesEmpty')}
              />
            </Card>
            <Card title={t('spa.report.categoriesTitle')}>
              <ReportTable head={[t('spa.report.colCategory'), t('spa.shared.guest'), t('spa.report.colRevenue')]} rows={data.categories.map((row) => [t(`spa.category.${row.category}`, row.category), row.guests, money(row.revenue)])} empty={t('spa.report.categoriesEmpty')} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Figure({ label, value, strong = false, tone = '' }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</dt>
      <dd className={`mt-1 tabular-nums ${strong ? 'text-2xl font-bold' : 'text-lg font-semibold'} ${tone || 'text-ink'}`}>{value}</dd>
    </div>
  );
}

function Occupancy({ pct }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-black/[0.07]">
        <span className={`block h-full rounded-full ${pct >= 85 ? 'bg-warning' : 'bg-info'}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className="tabular-nums">{formatPercent(pct)}</span>
    </span>
  );
}

/** İlk sütun metin, diğerleri sağa dayalı sayı. */
function ReportTable({ head, rows, empty }) {
  if (rows.length === 0) return <p className="text-sm text-ink-muted">{empty}</p>;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
          <tr>
            {head.map((title, index) => (
              <th key={title} scope="col" className={`px-3 py-2 font-bold ${index ? 'text-right' : ''}`}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, rowIndex) => (
            // Satırların kimliği yok (toplam satırları); sıra sabittir.
            // eslint-disable-next-line react/no-array-index-key
            <tr key={rowIndex}>
              {row.map((cell, index) => (
                // eslint-disable-next-line react/no-array-index-key
                <td key={index} className={`px-3 py-2 ${index ? 'text-right tabular-nums' : ''}`}>
                  {index && typeof cell === 'object' ? <span className="flex justify-end">{cell}</span> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Eğilim: dönem başına ciro çubuğu; altında tamamlanan ve kaybedilen sayıları. */
function TrendCard({ trend, money }) {
  const t = useT();
  const max = Math.max(...trend.points.map((point) => Number(point.revenue)), 1);
  return (
    <Card title={t('spa.report.trendTitle')} description={trend.bucket === 'DAY' ? t('spa.report.trendDaily') : t('spa.report.trendMonthly')}>
      <div className="overflow-x-auto">
        <ol className="flex min-w-max items-end gap-1.5" aria-label={t('spa.report.trendLabel')}>
          {trend.points.map((point) => (
            <li key={point.bucket} className="flex w-9 flex-col items-center gap-1" title={t('spa.report.trendPoint', { label: bucketLabel(t, point.bucket, trend.bucket), amount: money(point.revenue), completed: point.completed, lost: point.lost })}>
              <span className="flex h-28 w-full items-end">
                <span className="block w-full rounded-t-[4px] bg-info" style={{ height: `${Math.max(2, (Number(point.revenue) / max) * 100)}%` }} />
              </span>
              <span className="text-[0.65rem] tabular-nums text-ink-muted">{bucketLabel(t, point.bucket, trend.bucket)}</span>
              <span className="text-[0.65rem] font-semibold tabular-nums text-ink-soft">{point.completed}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-2 text-xs text-ink-muted">{t('spa.report.trendHint')}</p>
    </Card>
  );
}
