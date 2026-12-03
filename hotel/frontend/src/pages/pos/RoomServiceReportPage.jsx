import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MAX_POS_REPORT_DAYS, roomServiceReportQuerySchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { tNow } from '../../i18n/translate.js';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { usePosOutlets } from '../../lib/pos.js';
import { rsKeys } from '../../lib/roomService.js';
import { RoomServiceTabs } from './RoomServiceTabs.jsx';
import { ReportTable } from './SalesReportPage.jsx';

/** @param {number | null} value */
const minutes = (value) => (value === null || value === undefined ? '—' : tNow('pos.duration.minutes', { minutes: value }));
/** @param {number | null} value */
const percent = (value) => (value === null || value === undefined ? '—' : formatPercent(value));

/**
 * Oda servisi raporu (modül 41): sipariş günü aralığında (en fazla 31 gün; açılışta otelin bugünü) sipariş sayıları,
 * zamanında teslim oranı, süreler (mutfak / yol / toplam — ortalama, medyan, %90; hemen ve planlı ayrı), misafir
 * siparişinin kabul süresi, ciro (kapanış iş gününe göre; kapıda / odaya, oda servisi ücreti), kaynak, götüren, saat ve gün kırılımı,
 * toplanmamış tepsiler.
 */
export function RoomServiceReportPage() {
  const t = useT();
  const outlets = usePosOutlets();
  const [range, setRange] = useState({ from: '', to: '', outletId: '' });
  const checked = roomServiceReportQuerySchema.safeParse({ from: range.from || undefined, to: range.to || undefined, outletId: range.outletId || undefined });
  const rangeError = checked.success ? null : checked.error.issues[0]?.message;
  const report = useQuery({
    queryKey: rsKeys.report(range),
    queryFn: () => api(withQuery('/pos/room-service/report', { from: range.from || undefined, to: range.to || undefined, outletId: range.outletId || undefined })),
    enabled: checked.success,
    placeholderData: keepPreviousData,
  });
  const data = report.data;
  const currency = data?.currency ?? '';
  const set = (key) => (event) => setRange((current) => ({ ...current, from: current.from || data?.from || '', to: current.to || data?.to || '', [key]: event.target.value }));
  const rsOutlets = (outlets.data?.items ?? []).filter((outlet) => outlet.kind === 'ROOM_SERVICE');
  const peak = data ? Math.max(1, ...data.byHour.map((row) => row.orders)) : 1;

  return (
    <div className="flex flex-col gap-4">
      <RoomServiceTabs />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input label={t('pos.deliveryHistory.from')} name="rs-report-from" type="date" value={range.from || data?.from || ''} onChange={set('from')} />
        <Input label={t('pos.deliveryHistory.to')} name="rs-report-to" type="date" value={range.to || data?.to || ''} onChange={set('to')} error={rangeError ?? undefined} />
        {rsOutlets.length > 1 && <Select label={t('pos.rsBoard.outlet')} value={range.outletId} onChange={set('outletId')} options={[{ value: '', label: t('kitchen.common.any') }, ...rsOutlets.map((outlet) => ({ value: outlet.id, label: outlet.name }))]} />}
      </div>
      <p className="text-xs text-ink-muted">
        {t('pos.rsReport.hint', { max: MAX_POS_REPORT_DAYS })}
      </p>
      {report.isPending && checked.success && <Spinner className="py-10" />}
      {report.isError && (
        <Alert tone="danger" title={t('pos.rsReport.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => report.refetch()}>{t('common.retry')}</Button>}>
          {report.error.message}
        </Alert>
      )}
      {data && (
        <div className={`flex flex-col gap-4 transition-opacity ${report.isFetching ? 'opacity-60' : ''}`}>
          <section aria-label={t('banquet.page.summary')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryTile label={t('purchasing.common.order')} value={data.summary.orders} hint={t('pos.rsReport.ordersHint', { delivered: data.summary.delivered, cancelled: data.summary.cancelled, rejected: data.summary.rejected, open: data.summary.open })} icon="utensils" />
            <SummaryTile
              label={t('pos.rsReport.onTime')}
              value={data.summary.onTimePct === null ? undefined : formatPercent(data.summary.onTimePct)}
              hint={t('pos.rsReport.onTimeHint', { avg: minutes(data.timing.asap?.total.avg ?? null) })}
              icon="clock"
              tone={data.summary.onTimePct !== null && data.summary.onTimePct < 80 ? 'warning' : 'neutral'}
            />
            <SummaryTile label={t('pos.rsReport.revenue')} value={formatMoney(data.revenue.grandTotal, currency)} hint={t('pos.rsReport.revenueHint', { tray: formatMoney(data.revenue.trayCharges, currency), avg: data.revenue.average ? formatMoney(data.revenue.average, currency) : '—' })} icon="chart" />
            <SummaryTile
              label={t('pos.rsReport.uncollected')}
              value={data.trays.uncollected}
              hint={t('pos.rsReport.uncollectedHint', { collect: minutes(data.trays.collectAvg), accept: minutes(data.summary.guestAcceptMinutes) })}
              icon="checkCheck"
              tone={data.trays.uncollected ? 'warning' : 'neutral'}
            />
          </section>
          {data.summary.orders === 0 ? (
            <Card>
              <EmptyState icon="chart" title={t('pos.rsReport.empty')} description={t('pos.rsReport.emptyHint')} />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <ReportTable
                  title={t('pos.rsReport.timings')}
                  head={['', t('pos.rsReport.colDelivered'), t('pos.rsReport.colOnTime'), t('pos.rsReport.colKitchen'), t('pos.rsReport.colTransit'), t('pos.rsReport.colTotal')]}
                  rows={[
                    [t('pos.rsForm.now'), data.timing.asap],
                    [t('pos.rsStatus.SCHEDULED'), data.timing.scheduled],
                  ]
                    .filter(([, row]) => row)
                    .map(([label, row]) => [label, row.delivered, percent(row.onTimePct), `${minutes(row.kitchen.avg)} / ${minutes(row.kitchen.p90)}`, minutes(row.transitAvg), `${minutes(row.total.avg)} / ${minutes(row.total.p90)}`])}
                />
                <ReportTable
                  title={t('pos.rsReport.collections')}
                  head={['', t('stock.movements.total')]}
                  rows={[
                    [t('pos.print.roomCharged'), formatMoney(data.revenue.roomCharged, currency)],
                    [t('pos.rsOrder.paidAtDoor'), formatMoney(data.revenue.doorPaid, currency)],
                    [t('pos.rsReport.givenAway'), formatMoney(data.revenue.givenAway, currency)],
                    [t('pos.rsReport.trayCharge'), formatMoney(data.revenue.trayCharges, currency)],
                  ]}
                />
                <ReportTable
                  title={t('kitchen.editor.colSource')}
                  head={[t('kitchen.editor.colSource'), t('purchasing.common.order'), t('pos.rsReport.colDelivered'), t('pos.rsListState.CANCELLED')]}
                  rows={data.bySource.map((row) => [t(`pos.rsSource.${row.source}`), row.orders, row.delivered, row.lost])}
                />
                <ReportTable title={t('pos.rsDialogs.runner')} head={[t('pos.rsReport.colStaff'), t('pos.rsReport.colDelivered'), t('pos.rsReport.colOnTime'), t('pos.rsReport.colTransit')]} rows={data.byRunner.map((row) => [row.runnerEmail, row.delivered, percent(row.onTimePct), minutes(row.transitAvg)])} />
              </div>
              <Card title={t('pos.rsReport.byHour')} description={t('pos.rsReport.byHourHint')}>
                <ul className="flex h-36 items-end gap-1" aria-label={t('pos.rsReport.byHourAria')}>
                  {Array.from({ length: 24 }, (_, hour) => {
                    const count = data.byHour.find((row) => row.hour === hour)?.orders ?? 0;
                    return (
                      <li key={hour} className="flex flex-1 flex-col items-center gap-1" title={`${String(hour).padStart(2, '0')}:00 — ${t('pos.print.orders', { count })}`}>
                        <span className="w-full rounded-t bg-info-line" style={{ height: `${Math.round((count / peak) * 100)}%`, minHeight: count ? 4 : 0 }} />
                        <span className="text-[0.6rem] text-ink-muted">{hour % 3 === 0 ? String(hour).padStart(2, '0') : ''}</span>
                      </li>
                    );
                  })}
                </ul>
              </Card>
              <ReportTable title={t('pos.rsReport.daily')} head={[t('banquet.docs.day'), t('purchasing.common.order'), t('pos.rsReport.colDelivered'), t('pos.rsReport.colOnTime'), t('pos.rsReport.colTotalAvg')]} rows={data.byDay.map((row) => [row.date, row.orders, row.delivered, percent(row.onTimePct), minutes(row.totalAvg)])} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
