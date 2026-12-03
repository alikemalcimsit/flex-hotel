import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { closePosShiftSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Icon, Input, Spinner, Textarea } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { methodLabel } from '../../lib/payments.js';
import { SHIFT_STATUS_TONES, dateTimeText, posKeys, usePosLive } from '../../lib/pos.js';
import { shiftSlipHtml, printHtml } from '../../lib/posPrint.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Garson vardiyası ve raporu (modül 39): kasa (avans, nakit net, beklenen; kapanmışsa sayılan
 * ve fark), kapanışı engelleyenler, kapanış formu (sayılan nakit → fark önizlemesi), satış
 * özeti, yöntem bazında tahsilat, odaya yazılan, indirim / ikram / iptal / zayi ve en çok
 * satanlar; yazdırılabilir vardiya fişi.
 */
export function ShiftPage() {
  const t = useT();
  const { shiftId } = useParams();
  usePosLive();
  const report = useQuery({ queryKey: posKeys.shiftReport(shiftId), queryFn: () => api(`/pos/shifts/${shiftId}/report`) });
  if (report.isPending || report.isError) return <QueryFallback query={report} errorTitle={t('pos.shift.loadFailed')} />;
  return <ShiftScreen report={report.data} />;
}

/** @param {{ report: any }} props */
function ShiftScreen({ report }) {
  const t = useT();
  const can = useCan();
  const me = useAuthStore((state) => state.user?.email);
  const { shift, sales, currency } = report;
  const open = shift.status === 'OPEN';
  const canClose = open && (shift.waiterEmail === me || can(PERMISSIONS.POS_SUPERVISE));
  const variance = shift.variance === null ? null : Number(shift.variance);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/pos/vardiyalar" className="flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink">
          <Icon name="arrowLeft" className="size-4" /> {t('pos.layout.shifts')}
        </Link>
        <h2 className="text-xl font-bold text-ink">{shift.waiterEmail}</h2>
        <Badge tone={SHIFT_STATUS_TONES[shift.status]}>{t(`pos.shiftStatus.${shift.status}`)}</Badge>
        <span className="text-sm text-ink-soft">
          {dateTimeText(shift.openedAt)} – {shift.closedAt ? dateTimeText(shift.closedAt) : t('pos.print.open')} · {t('pos.shifts.businessDay', { date: shift.businessDate })}
          {shift.outletName ? ` · ${shift.outletName}` : ''}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          icon="fileText"
          className="ml-auto"
          onClick={() => {
            if (!printHtml(shiftSlipHtml(report, Object.fromEntries(['CASH', 'CARD', 'TRANSFER', 'VIRTUAL_POS', 'AGENCY', 'VOUCHER', 'ROOM_CHARGE', 'OTHER'].map((code) => [code, methodLabel(code)]))))) toastError(t('purchasing.common.printBlocked'));
          }}
        >
          {t('pos.shift.slip')}
        </Button>
      </div>

      <section aria-label={t('pos.print.cash')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile label={t('pos.shiftBar.float')} value={formatMoney(shift.cash.openingFloat, currency)} hint={t('pos.shift.floatHint')} icon="coins" />
        <SummaryTile label={t('pos.shift.cashNet')} value={formatMoney(shift.cash.cashNet, currency)} hint={t('pos.shift.cashNetHint')} icon="banknote" />
        <SummaryTile label={t('pos.shiftBar.expected')} value={formatMoney(shift.cash.expectedCash, currency)} hint={open ? t('pos.shift.live') : t('pos.shift.atClose')} icon="wallet" />
        <SummaryTile
          label={t('pos.shifts.colVariance')}
          value={variance === null ? '—' : formatMoney(shift.variance, currency)}
          hint={variance === null ? t('pos.shift.countedAtClose') : t('pos.shift.counted', { amount: formatMoney(shift.countedCash, currency) })}
          icon="alertTriangle"
          tone={variance === null || variance === 0 ? 'neutral' : variance < 0 ? 'danger' : 'warning'}
        />
      </section>
      {shift.note && <p className="text-sm italic text-ink-soft">{t('pos.shift.closeNote', { note: shift.note })}</p>}

      {canClose && <CloseShiftCard shift={shift} currency={currency} />}

      <Card title={t('pos.print.sales')} description={t('pos.shift.salesHint')}>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Figure label={t('pos.print.checksCovers')} value={`${sales.checks} / ${sales.covers}`} />
          <Figure label={t('pos.shift.salesInclTax')} value={formatMoney(sales.grandTotal, currency)} />
          <Figure label={t('pos.shift.avgCheck')} value={formatMoney(sales.averageCheck, currency)} />
          <Figure label={t('banquet.items.perPerson')} value={formatMoney(sales.averageCover, currency)} />
          <Figure label={t('pos.print.discount')} value={formatMoney(sales.discountTotal, currency)} />
          <Figure label={t('pos.print.comp')} value={formatMoney(sales.compTotal, currency)} />
          <Figure label={t('pos.print.void')} value={formatMoney(sales.voidTotal, currency)} />
          <Figure label={t('pos.print.waste', { count: sales.wasteCount })} value={formatMoney(sales.wasteTotal, currency)} tone={Number(sales.wasteTotal) > 0 ? 'text-sec-strong' : ''} />
          <Figure label={t('pos.print.roomCharged')} value={`${formatMoney(report.roomCharges.amount, currency)} (${report.roomCharges.count})`} />
          <Figure label={t('banquet.event.tax')} value={formatMoney(sales.taxTotal, currency)} />
          <Figure label={t('pos.shift.voidedChecks')} value={String(sales.voidedChecks)} />
        </dl>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title={t('pos.print.collections')} description={t('pos.shift.collectionsHint')}>
          {shift.payments.length === 0 ? (
            <EmptyState icon="wallet" title={t('pos.shift.noCollections')} />
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th scope="col" className="py-2 font-bold">{t('banquet.payments.method')}</th>
                  <th scope="col" className="py-2 text-right font-bold">{t('purchasing.order.colReceived')}</th>
                  <th scope="col" className="py-2 text-right font-bold">{t('pos.print.void')}</th>
                  <th scope="col" className="py-2 text-right font-bold">{t('pos.shift.net')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shift.payments.map((row) => (
                  <tr key={row.method}>
                    <td className="py-2 font-semibold">{methodLabel(row.method)} <span className="text-xs text-ink-muted">({row.count})</span></td>
                    <td className="py-2 text-right tabular-nums">{formatMoney(row.received)}</td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">{Number(row.reversed) ? formatMoney(row.reversed) : '—'}</td>
                    <td className="py-2 text-right font-bold tabular-nums">{formatMoney(row.net, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title={t('pos.print.topItems')} description={t('pos.shift.topHint')}>
          {report.topItems.length === 0 ? (
            <EmptyState icon="utensils" title={t('pos.shift.noSales')} />
          ) : (
            <ol className="divide-y divide-line text-sm">
              {report.topItems.map((item, index) => (
                <li key={item.menuItemId} className="flex items-center gap-3 py-2">
                  <span className="w-5 text-right text-xs text-ink-muted">{index + 1}</span>
                  <span className="flex-1 font-semibold">{item.name}</span>
                  <span className="tabular-nums text-ink-soft">{t('pos.checkMove.pcs', { count: item.quantity })}</span>
                  <span className="w-28 text-right font-bold tabular-nums">{formatMoney(item.amount, currency)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

/** @param {{ label: string, value: string, tone?: string }} props */
function Figure({ label, value, tone = '' }) {
  return (
    <div className="rounded-item bg-surface-muted px-3 py-2">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={`font-bold tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}

/**
 * Kapanış: açık adisyon ya da onay bekleyen ödeme varsa kapanmaz (sunucu da reddeder).
 * Sayılan nakit girilince fark önizlenir; eşiği aşan fark yöneticiye uyarı düşürür.
 * @param {{ shift: any, currency: string }} props
 */
function CloseShiftCard({ shift, currency }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ countedCash: '', note: '' });
  const [errors, setErrors] = useState({});
  const close = useMutation({
    mutationFn: (body) => apiPost(`/pos/shifts/${shift.id}/close`, body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: posKeys.all });
      toastSuccess(result.varianceAlert ? t('pos.shift.closedAlert') : t('pos.shift.closed'));
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      queryClient.invalidateQueries({ queryKey: posKeys.shiftReport(shift.id) });
      toastError(error.message);
    },
  });
  const counted = Number(values.countedCash.replace(',', '.'));
  const preview = values.countedCash && Number.isFinite(counted) ? counted - Number(shift.cash.expectedCash) : null;
  const blocked = shift.blockers.openChecks > 0 || shift.blockers.pendingPayments > 0 || shift.blockers.pendingVoids > 0;

  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: shift.updatedAt, countedCash: values.countedCash, note: values.note };
    const checked = validateWith(closePosShiftSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    close.mutate(body);
  }

  const busy = close.isPending;
  return (
    <Card title={t('pos.shift.closeTitle')} description={t('pos.shift.closeHint')}>
      {blocked ? (
        <Alert tone="warning" title={t('pos.shift.beforeClose')}>
          {shift.blockers.openChecks > 0 && (
            <span className="block">
              {t('pos.shift.openChecksBlock', { count: shift.blockers.openChecks })}{' '}
              <Link to="/pos/adisyonlar" className="font-semibold underline">{t('pos.layout.checks')}</Link>
            </span>
          )}
          {shift.blockers.pendingPayments + shift.blockers.pendingVoids > 0 && <span className="block">{t('pos.shift.pendingBlock')}</span>}
        </Alert>
      ) : (
        <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-[14rem_minmax(0,1fr)_auto] sm:items-end">
          <Input label={t('pos.shift.countedLabel', { currency })} name="pos-counted-cash" inputMode="decimal" value={values.countedCash} onChange={(event) => setValues((current) => ({ ...current, countedCash: event.target.value }))} error={errors.countedCash} required disabled={busy} />
          <Textarea label={t('pos.shift.noteLabel')} name="pos-close-note" rows={1} value={values.note} onChange={(event) => setValues((current) => ({ ...current, note: event.target.value }))} error={errors.note} disabled={busy} />
          <Button type="submit" icon="lock" disabled={busy}>
            {busy ? t('pos.shift.closing') : t('pos.shift.closeCash')}
          </Button>
          {preview !== null && (
            <p className={`text-sm font-semibold sm:col-span-3 ${preview < 0 ? 'text-sec-strong' : preview > 0 ? 'text-warning-ink' : 'text-success-ink'}`}>
              {t('pos.shift.preview', { expected: formatMoney(shift.cash.expectedCash, currency), diff: formatMoney(preview.toFixed(2), currency) })}
              {preview === 0 ? t('pos.shift.balanced') : preview < 0 ? t('pos.shift.short') : t('pos.shift.over')}
            </p>
          )}
        </form>
      )}
      {busy && <Spinner className="py-2" />}
    </Card>
  );
}
