import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, EmptyState, Input } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { LAUNDRY_STATUS_TONES, extrasKeys } from '../../lib/extras.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { EXTRAS_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';

const dueText = (value) => new Intl.DateTimeFormat(getIntlLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
const LIVE_MIN_INTERVAL_MS = 5000;

/**
 * Günlük minibar / çamaşırhane raporu (modül 19): minibar — folyoya yazılan
 * (odadaki + geç kalem), kayıp, ürün ve personel kırılımı; çamaşırhane — o gün
 * alınan, teslim edilen (gelir, hizmet kırılımı), şu an açık ve geciken.
 * Tutarlar liste fiyatıdır; vergili toplam folyoda.
 */
export function ExtrasReportTab() {
  const t = useT();
  const [date, setDate] = useState('');
  useLiveChannel(EXTRAS_CHANNEL, { queryKeys: [['extras', 'report']], enabled: !date, minIntervalMs: LIVE_MIN_INTERVAL_MS });
  const query = useQuery({ queryKey: extrasKeys.report({ date }), queryFn: () => api(withQuery('/extras/report', { date: date || undefined })) });

  if (!query.data) return <QueryFallback query={query} errorTitle={t('extras.report.loadFailed')} />;
  const { minibar, laundry, currency } = query.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <Input label={t('extras.businessDay')} type="date" value={date || query.data.date} max={query.data.businessDate} onChange={(event) => setDate(event.target.value === query.data.businessDate ? '' : event.target.value)} className="w-44" />
        {date && <Button variant="outline" icon="calendar" onClick={() => setDate('')}>{t('common.today')}</Button>}
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="report-minibar">
        <h2 id="report-minibar" className="text-base font-bold text-ink">{t('extras.report.minibarTitle', { date: formatDate(query.data.date) })}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <SummaryTile label={t('extras.report.charged')} value={formatMoney(minibar.chargedAmount, currency)} hint={t('extras.report.chargedHint', { slips: minibar.byTarget.IN_HOUSE.slips + minibar.byTarget.LATE.slips, late: minibar.byTarget.LATE.slips })} icon="check" />
          <SummaryTile label={t('extras.report.loss')} value={formatMoney(minibar.lossAmount, currency)} hint={t('extras.report.lossHint', { slips: minibar.byTarget.NONE.slips, items: minibar.byTarget.NONE.items })} icon="alertTriangle" tone={Number(minibar.lossAmount) > 0 ? 'warning' : 'neutral'} />
          <SummaryTile label={t('extras.report.countedRooms')} value={minibar.byTarget.IN_HOUSE.rooms + minibar.byTarget.LATE.rooms + minibar.byTarget.NONE.rooms} hint={t('extras.report.countedRoomsHint')} icon="bed" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('extras.report.items')}>
            {minibar.items.length === 0 ? (
              <EmptyState icon="utensils" title={t('extras.report.noConsumption')} />
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                  <tr>
                    <th scope="col" className="py-2">{t('extras.report.colItem')}</th>
                    <th scope="col" className="py-2 text-right">{t('extras.report.colQuantity')}</th>
                    <th scope="col" className="py-2 text-right">{t('extras.report.colCharged')}</th>
                    <th scope="col" className="py-2 text-right">{t('extras.report.loss')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {minibar.items.map((row) => (
                    <tr key={row.itemId}>
                      <td className="py-2 font-semibold">{row.name}</td>
                      <td className="py-2 text-right tabular-nums">{row.quantity}</td>
                      <td className="whitespace-nowrap py-2 text-right tabular-nums">{formatMoney(row.charged)}</td>
                      <td className="whitespace-nowrap py-2 text-right tabular-nums text-warning-ink">{row.lossQuantity ? `${row.lossQuantity} · ${formatMoney(row.loss)}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title={t('extras.report.staff')}>
            {minibar.staff.length === 0 ? (
              <EmptyState icon="user" title={t('extras.report.noCounts')} />
            ) : (
              <ul className="flex flex-col divide-y divide-line text-sm">
                {minibar.staff.map((row) => (
                  <li key={row.staff} className="flex justify-between gap-2 py-2">
                    <span className="min-w-0 truncate">{row.staff}</span>
                    <span className="whitespace-nowrap tabular-nums text-ink-soft">
                      {t('extras.report.staffRow', { slips: row.slips, rooms: row.rooms, amount: formatMoney(row.amount) })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="report-laundry">
        <h2 id="report-laundry" className="text-base font-bold text-ink">{t('extras.report.laundryTitle', { date: formatDate(query.data.date) })}</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <SummaryTile label={t('extras.report.received')} value={laundry.received.orders} hint={t('extras.report.receivedHint', { items: laundry.received.items, express: laundry.received.express, cancelled: laundry.received.cancelled })} icon="plus" />
          <SummaryTile label={t('extras.report.delivered')} value={formatMoney(laundry.delivered.amount, currency)} hint={t('extras.report.deliveredHint', { orders: laundry.delivered.orders, surcharge: formatMoney(laundry.delivered.surcharge) })} icon="checkCheck" />
          <SummaryTile label={t('extras.report.openNow')} value={laundry.openNow} hint={t('extras.report.openNowHint')} icon="clock" />
          <SummaryTile label={t('extras.report.overdue')} value={laundry.overdueCount} hint={t('extras.report.overdueHint')} icon="alertTriangle" tone={laundry.overdueCount > 0 ? 'danger' : 'neutral'} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('extras.report.services')}>
            {laundry.delivered.byService.length === 0 ? (
              <EmptyState icon="layers" title={t('extras.report.noDeliveries')} />
            ) : (
              <ul className="flex flex-col divide-y divide-line text-sm">
                {laundry.delivered.byService.map((row) => (
                  <li key={row.service} className="flex justify-between py-2">
                    <span>{t(`extras.laundryService.${row.service}`)}</span>
                    <span className="tabular-nums text-ink-soft">{t('extras.report.serviceRow', { quantity: row.quantity, amount: formatMoney(row.amount) })}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('extras.report.overdueNow')}>
            {laundry.overdue.length === 0 ? (
              <EmptyState icon="checkCircle" title={t('extras.report.noOverdue')} />
            ) : (
              <ul className="flex flex-col divide-y divide-line text-sm">
                {laundry.overdue.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold">{t('extras.room', { number: row.roomNumber })}</span> · {row.guestName} <span className="font-mono text-xs text-ink-muted">{row.reference}</span>
                    </span>
                    <span className="flex items-center gap-2 text-xs">
                      <Badge tone={LAUNDRY_STATUS_TONES[row.status]}>{t(`extras.laundryStatus.${row.status}`)}</Badge>
                      <span className="text-sec-strong">{dueText(row.dueAt)}</span>
                    </span>
                  </li>
                ))}
                {laundry.overdueCount > laundry.overdue.length && (
                  <li className="py-2 text-xs text-ink-muted">{t('extras.report.moreOverdue', { count: laundry.overdueCount - laundry.overdue.length })}</li>
                )}
              </ul>
            )}
          </Card>
        </div>
      </section>
    </div>
  );
}
