import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState, Icon } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { apiPost } from '../../lib/api.js';
import { deliveryOrderPath } from '../../lib/delivery.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { useAdvanceKitchenOrder } from '../../lib/kdsQueries.js';
import { PAYMENT_METHOD_ICONS, kindLabel, methodLabel, paymentStatusLabel } from '../../lib/payments.js';
import {
  ADJUSTMENT_STATUS_TONES,
  CHECK_STATUS_TONES,
  KITCHEN_STATUS_TONES,
  POSTING_TONES,
  checkPath,
  dateTimeText,
  elapsedText,
  posKeys,
  postingLabel,
  timeText,
  usePosCheck,
  usePosLive,
  usePosTerminal,
} from '../../lib/pos.js';
import { groupByOrder } from '../../lib/posCart.js';
import { billSlipHtml, kitchenSlipHtml, printHtml } from '../../lib/posPrint.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { orderPath } from '../../lib/roomService.js';
import { useNow } from '../../lib/useNow.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AdjustmentDialog, EditCheckDialog, PaymentDialog, PaymentVoidDialog, ReopenDialog, RoomChargeDialog } from './CheckDialogs.jsx';
import { MergeDialog, MoveDialog, SplitDialog, TransferDialog } from './CheckMoveDialogs.jsx';
import { MenuPanel } from './MenuPanel.jsx';

const CLOCK_TICK_MS = 60_000;

/** Yazdırma penceresi açılamadıysa. @param {string} html */
function print(html) {
  if (!printHtml(html)) toastError(tNow('purchasing.common.printBlocked'));
}

/**
 * Adisyon ekranı (modül 39): sipariş (menü + sepet + gönder), turlar ve kalemler, ikram /
 * iptal / indirim (şef garson; eşik üstü dört göz), toplam ve vergi dökümü, ödeme (nakit /
 * kart, para üstü), odaya yaz, hatalı ödemenin iptali, bölme / taşıma / birleştirme / devir,
 * hesap ve mutfak fişi, kapanmış adisyonu yeniden açma. Kanal açıkken başka garsonun
 * işlemi de ekrana anında düşer.
 */
export function CheckPage() {
  const t = useT();
  const { checkId } = useParams();
  usePosLive();
  const query = usePosCheck(checkId);
  const canOperate = useCan()(PERMISSIONS.POS_OPERATE);
  const terminal = usePosTerminal({ enabled: canOperate });
  if (query.isPending || query.isError) return <QueryFallback query={query} errorTitle={t('pos.check.loadFailed')} />;
  return <CheckScreen check={query.data} terminal={terminal.data ?? null} />;
}

/** @param {{ check: any, terminal: any }} props */
function CheckScreen({ check, terminal }) {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useNow(CLOCK_TICK_MS);
  const [dialog, setDialog] = useState(null);
  const operate = can(PERMISSIONS.POS_OPERATE);
  const supervise = can(PERMISSIONS.POS_SUPERVISE);
  const open = check.status === 'OPEN';
  const balance = Number(check.balance);
  const hasLines = check.lines.length > 0;
  const waiting = check.pending.adjustments + check.pending.payments + check.pending.voids;
  const handoff = handoffOf(t, check);
  const settleHere = !handoff || handoff.delivered;
  const floorPath = handoff ? handoff.path : `/pos/masalar?nokta=${check.outletId}`;

  const replace = (updated) => {
    queryClient.setQueryData(posKeys.check(updated.id), updated);
    queryClient.invalidateQueries({ queryKey: posKeys.all });
  };
  const finish = (updated, message) => {
    setDialog(null);
    replace(updated);
    if (message) toastSuccess(message);
    if (updated.status === 'CLOSED' && check.status === 'OPEN') {
      toastSuccess(t('pos.check.closed', { number: updated.number }));
      navigate(floorPath);
    }
  };
  const action = useMutation({
    mutationFn: ({ path, body }) => apiPost(`/pos/checks/${check.id}/${path}`, body),
    onSuccess: (updated, { message }) => finish(updated, message),
    onError: (error) => {
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: posKeys.check(check.id) });
      toastError(error.message);
    },
  });
  const run = (path, body, message) => action.mutate({ path, body, message });
  const busy = action.isPending;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={floorPath} className="flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink">
          <Icon name="arrowLeft" className="size-4" /> {handoff ? handoff.back : t('pos.layout.tables')}
        </Link>
        <h1 className="text-2xl font-bold text-ink">{handoff ? handoff.title : check.table ? t('pos.check.table', { name: check.table.name }) : t('pos.checkMove.noTable')}</h1>
        <span className="font-mono text-sm text-ink-soft">{check.number}</span>
        <Badge tone={CHECK_STATUS_TONES[check.status]}>{t(`pos.checkStatus.${check.status}`)}</Badge>
        {check.billRequestedAt && open && <Badge tone="warning">{t('pos.tableState.BILL')}</Badge>}
        <span className="text-sm text-ink-soft">
          {check.outlet.name} · {t('pos.print.covers', { count: check.covers })} · {check.waiterEmail} · {open ? elapsedText(check.openedAt, now) : dateTimeText(check.openedAt)}
        </span>
        {open && operate && (
          <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setDialog({ kind: 'edit' })}>
            {t('pos.check.guestsNote')}
          </Button>
        )}
      </div>
      {check.note && <p className="text-sm italic text-ink-soft">{t('kitchen.print.note', { note: check.note })}</p>}
      {handoff && !settleHere && (
        <Alert tone="info" title={handoff.alertTitle}>
          {handoff.alert}
        </Alert>
      )}
      {check.splitFrom && (
        <p className="text-sm text-ink-soft">
          <Link to={checkPath(check.splitFrom.id)} className="text-info-ink underline-offset-2 hover:underline">
            {check.splitFrom.number}
          </Link>{' '}
          {t('pos.check.splitFrom')}
        </p>
      )}
      {waiting > 0 && (
        <Alert tone="warning" title={t('pos.check.pendingTitle')}>
          {[
            check.pending.adjustments && t('pos.check.pendingAdjustments', { count: check.pending.adjustments }),
            check.pending.payments && t('pos.check.pendingPayments', { count: check.pending.payments }),
            check.pending.voids && t('pos.check.pendingVoids', { count: check.pending.voids }),
          ]
            .filter(Boolean)
            .join(', ')}{' '}
          {check.pending.adjustments ? t('pos.check.pendingHintNoPay') : t('pos.check.pendingHint')}
        </Alert>
      )}
      {check.status === 'CLOSED' && (
        <Alert tone="success" title={t('pos.check.closedTitle', { at: dateTimeText(check.closedAt) })}>
          {t('pos.check.closedBy', { by: check.closedBy, date: check.businessDate })}{check.reopenReason ? t('pos.check.reopenedBefore', { reason: check.reopenReason }) : ''}
        </Alert>
      )}
      {check.status === 'VOID' && <Alert tone="info" title={t('pos.check.voidedTitle')}>{check.note ?? t('pos.check.emptyVoided')}</Alert>}

      <div className={`grid grid-cols-1 gap-4 ${open && operate && terminal ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : ''}`}>
        {open && operate && terminal && <MenuPanel check={check} terminal={terminal} />}
        <div className="flex flex-col gap-4">
          <LinesCard check={check} canSupervise={supervise && open} canServe={operate && open && !handoff} onAdjust={(kind, line) => setDialog({ kind: 'adjust', adjustKind: kind, line })} />
          <TotalsCard check={check} />
          {operate && (
            <Card title={t('banquet.docs.colActions')}>
              <div className="flex flex-wrap gap-2">
                {open && settleHere && balance > 0 && (
                  <Button type="button" icon="banknote" onClick={() => setDialog({ kind: 'pay' })} disabled={busy || check.pending.adjustments > 0}>
                    {t('pos.check.takePayment')}
                  </Button>
                )}
                {open && settleHere && balance > 0 && check.outlet.allowRoomCharge && (
                  <Button type="button" variant="outline" icon="bed" onClick={() => setDialog({ kind: 'room' })} disabled={busy || waiting > 0}>
                    {t('pos.checkDialogs.roomCharge')}
                  </Button>
                )}
                {open && !handoff && balance > 0 && (
                  <Button type="button" variant="outline" icon="bell" onClick={() => run('bill', { requested: !check.billRequestedAt }, check.billRequestedAt ? t('pos.check.billCancelled') : t('pos.check.billRequested'))} disabled={busy}>
                    {check.billRequestedAt ? t('pos.check.undoBill') : t('pos.check.bill')}
                  </Button>
                )}
                {hasLines && (
                  <Button type="button" variant="outline" icon="fileText" onClick={() => print(billSlipHtml(check))}>
                    {t('pos.check.billSlip')}
                  </Button>
                )}
                {open && !handoff && hasLines && (
                  <Button type="button" variant="outline" icon="layers" onClick={() => setDialog({ kind: 'split' })} disabled={busy}>
                    {t('pos.check.split')}
                  </Button>
                )}
                {open && !handoff && terminal && (
                  <Button type="button" variant="outline" icon="arrowRight" onClick={() => setDialog({ kind: 'move' })} disabled={busy}>
                    {t('pos.check.changeTable')}
                  </Button>
                )}
                {open && !handoff && (
                  <Button type="button" variant="outline" icon="link" onClick={() => setDialog({ kind: 'merge' })} disabled={busy}>
                    {t('pos.checkMove.merge')}
                  </Button>
                )}
                {open && (
                  <Button type="button" variant="outline" icon="users" onClick={() => setDialog({ kind: 'transfer' })} disabled={busy}>
                    {t('pos.checkMove.transfer')}
                  </Button>
                )}
                {open && supervise && Number(check.totals.subtotal) > 0 && (
                  <Button type="button" variant="outline" icon="percent" onClick={() => setDialog({ kind: 'adjust', adjustKind: 'DISCOUNT', line: null })} disabled={busy}>
                    {t('pos.print.discount')}
                  </Button>
                )}
                {open && settleHere && hasLines && balance === 0 && waiting === 0 && (
                  <Button type="button" icon="checkCheck" onClick={() => run('close', { expectedUpdatedAt: check.updatedAt }, null)} disabled={busy}>
                    {t('common.close')}
                  </Button>
                )}
                {open && !hasLines && check.payments.length === 0 && (
                  <Button type="button" variant="dangerSoft" icon="trash" onClick={() => run('void', { expectedUpdatedAt: check.updatedAt }, t('pos.check.emptyVoided'))} disabled={busy}>
                    {t('pos.check.voidEmpty')}
                  </Button>
                )}
                {check.status === 'CLOSED' && supervise && (
                  <Button type="button" variant="outline" icon="rotateCcw" onClick={() => setDialog({ kind: 'reopen' })} disabled={busy}>
                    {t('banquet.menu.reopen')}
                  </Button>
                )}
              </div>
            </Card>
          )}
          <PaymentsCard check={check} canVoid={operate && open} onVoid={(payment) => setDialog({ kind: 'void', payment })} />
          {check.adjustments.length > 0 && <AdjustmentsCard check={check} />}
        </div>
      </div>

      {dialog?.kind === 'pay' && (
        <PaymentDialog
          check={check}
          onClose={() => setDialog(null)}
          onDone={(result, change) => {
            const message = !result.created
              ? t('pos.check.paymentDuplicate')
              : result.payment.status === 'PENDING'
                ? t('pos.check.paymentPending')
                : `${t('pos.check.paymentTaken')}${change && Number(change) > 0 ? t('pos.check.changeGiven', { amount: formatMoney(change, check.currency) }) : ''}`;
            finish(result.check, message);
          }}
        />
      )}
      {dialog?.kind === 'room' && <RoomChargeDialog check={check} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('pos.check.roomCharged'))} />}
      {dialog?.kind === 'void' && <PaymentVoidDialog check={check} payment={dialog.payment} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('banquet.payments.voidSent'))} />}
      {dialog?.kind === 'adjust' && (
        <AdjustmentDialog
          check={check}
          kind={dialog.adjustKind}
          line={dialog.line}
          threshold={terminal?.settings.adjustmentApprovalAmount ?? '0'}
          onClose={() => setDialog(null)}
          onDone={(updated) => finish(updated, updated.pending.adjustments > check.pending.adjustments ? t('pos.check.sentApproval') : t('pos.check.applied'))}
        />
      )}
      {dialog?.kind === 'reopen' && <ReopenDialog check={check} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('pos.check.reopened'))} />}
      {dialog?.kind === 'edit' && <EditCheckDialog check={check} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('pos.check.saved'))} />}
      {dialog?.kind === 'split' && (
        <SplitDialog
          check={check}
          onClose={() => setDialog(null)}
          onDone={({ source, target }) => {
            setDialog(null);
            replace(source);
            queryClient.setQueryData(posKeys.check(target.id), target);
            toastSuccess(t('purchasing.common.opened', { number: target.number }));
            navigate(checkPath(target.id));
          }}
        />
      )}
      {dialog?.kind === 'move' && terminal && <MoveDialog check={check} tables={terminal.tables} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('pos.check.tableChanged'))} />}
      {dialog?.kind === 'merge' && <MergeDialog check={check} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('pos.check.merged'))} />}
      {dialog?.kind === 'transfer' && <TransferDialog check={check} onClose={() => setDialog(null)} onDone={(updated) => finish(updated, t('pos.check.transferred', { waiter: updated.waiterEmail }))} />}
    </div>
  );
}

/**
 * Teslimli adisyon — oda servisi (modül 41) ya da paket servis (modül 42): siparişle bire bir; bölünmez / taşınmaz /
 * birleşmez, hesabı teslimde kapanır (ödeme ve kapanış siparişin ekranından). Masa adisyonunda boş.
 * @param {(key: string, vars?: object) => string} t @param {any} check
 * @returns {{ delivered: boolean, path: string, back: string, title: string, alertTitle: string, alert: string } | null}
 */
function handoffOf(t, check) {
  const { roomService, delivery } = check;
  if (roomService) {
    return {
      delivered: roomService.status === 'DELIVERED',
      path: orderPath(roomService.id),
      back: t('pos.check.rsBack', { number: roomService.number }),
      title: t('pos.check.room', { room: roomService.roomNumber }),
      alertTitle: t('pos.check.rsAlertTitle', { guest: roomService.guestName }),
      alert: t('pos.check.rsAlert'),
    };
  }
  if (delivery) {
    return {
      delivered: delivery.status === 'DELIVERED',
      path: deliveryOrderPath(delivery.id),
      back: t('pos.check.delivery', { number: delivery.number }),
      title: t('pos.check.delivery', { number: delivery.number }),
      alertTitle: t('pos.check.deliveryAlertTitle', { customer: delivery.customerName }),
      alert: t('pos.check.deliveryAlert'),
    };
  }
  return null;
}

/**
 * Turlar ve kalemler: adet (ikram / iptal / onay bekleyen ayrı), birim fiyat, tutar, not;
 * şef garsona kalem başına ikram / iptal; her tura mutfak fişi ve mutfak durumu (modül 40) —
 * mutfak "hazır" dediyse garson servis edince işaretler (tur mutfak ekranından düşer). Oda
 * servisinde teslim oda servisi ekranından.
 * @param {{ check: any, canSupervise: boolean, canServe: boolean, onAdjust: (kind: 'COMP' | 'VOID', line: any) => void }} props
 */
function LinesCard({ check, canSupervise, canServe, onAdjust }) {
  const t = useT();
  const rounds = groupByOrder(check.lines, check.orders);
  const advance = useAdvanceKitchenOrder({ onDone: () => toastSuccess(t('pos.check.roundServed')) });
  return (
    <Card title={t('pos.checks.colCheck')} description={rounds.length ? t('pos.check.roundsLines', { rounds: rounds.length, lines: check.lines.length }) : undefined}>
      {rounds.length === 0 ? (
        <EmptyState icon="utensils" title={t('pos.check.noOrders')} description={t('pos.check.noOrdersHint')} />
      ) : (
        <div className="flex flex-col gap-4">
          {rounds.map((round) => (
            <section key={round.orderId} aria-label={t('pos.print.round', { seq: round.seq })}>
              <div className="mb-1 flex items-center justify-between gap-2 border-b border-line pb-1">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.08em] text-ink-muted">
                  {t('pos.print.round', { seq: round.seq })} · {timeText(round.sentAt)}
                  {round.status && <Badge tone={KITCHEN_STATUS_TONES[round.status]}>{t(`pos.kitchenOrderStatus.${round.status}`)}</Badge>}
                </h3>
                <span className="flex gap-1">
                  {canServe && round.status === 'READY' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      icon="checkCheck"
                      disabled={advance.isPending}
                      onClick={() => advance.mutate({ orderId: round.orderId, status: 'SERVED', expectedUpdatedAt: round.updatedAt })}
                    >
                      {t('pos.kdsAction.served')}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" icon="fileText" onClick={() => print(kitchenSlipHtml(check, round.orderId))}>
                    {t('pos.check.kitchenSlip')}
                  </Button>
                </span>
              </div>
              <ul className="divide-y divide-line">
                {round.lines.map((line) => (
                  <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="w-8 text-right font-bold tabular-nums">{line.quantity}×</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-ink">{line.name}</span>
                      <span className="ml-2 text-xs text-ink-muted">{t(`pos.station.${line.station}`)}</span>
                      {line.note && <span className="block text-xs italic text-ink-soft">“{line.note}”</span>}
                      {(line.compedQuantity > 0 || line.voidedQuantity > 0 || line.pendingQuantity > 0) && (
                        <span className="block text-xs">
                          {line.compedQuantity > 0 && <span className="mr-2 text-success-ink">{t('pos.print.comped', { count: line.compedQuantity })}</span>}
                          {line.voidedQuantity > 0 && <span className="mr-2 text-sec-strong">{t('pos.print.voided', { count: line.voidedQuantity })}</span>}
                          {line.pendingQuantity > 0 && <span className="text-warning-ink">{t('pos.check.pendingQty', { count: line.pendingQuantity })}</span>}
                        </span>
                      )}
                    </span>
                    <span className="text-xs tabular-nums text-ink-muted">{formatMoney(line.unitPrice)}</span>
                    <span className="w-24 text-right font-bold tabular-nums">{formatMoney(line.total)}</span>
                    {canSupervise && line.freeQuantity > 0 && (
                      <span className="flex gap-1">
                        <Button type="button" size="sm" variant="ghost" onClick={() => onAdjust('COMP', line)}>
                          {t('pos.adjustmentKind.COMP')}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => onAdjust('VOID', line)}>
                          {t('pos.adjustmentKind.VOID')}
                        </Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Toplam, vergi dökümü, alınan / odaya yazılan ve kalan. @param {{ check: any }} props */
function TotalsCard({ check }) {
  const t = useT();
  const { totals, currency } = check;
  const row = (label, value, tone = '') => (
    <div key={label} className={`flex justify-between gap-3 ${tone}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <Card>
      <dl className="flex flex-col gap-1 text-sm">
        {row(t('pos.print.subtotal'), formatMoney(totals.subtotal, currency))}
        {Number(totals.compTotal) > 0 && row(t('pos.check.compDeducted'), formatMoney(totals.compTotal, currency), 'text-success-ink')}
        {Number(totals.voidTotal) > 0 && row(t('pos.check.voidDeducted'), formatMoney(totals.voidTotal, currency), 'text-ink-muted')}
        {Number(totals.discountTotal) > 0 && row(`${t('pos.print.discount')}${totals.discountPct ? ` ${formatPercent(totals.discountPct)}` : ''}`, `−${formatMoney(totals.discountTotal, currency)}`, 'text-success-ink')}
        {totals.taxes.map((tax) => row(t(tax.included ? 'pos.print.taxIncluded' : 'pos.print.tax', { name: tax.name, rate: tax.rate }), formatMoney(tax.amount, currency), 'text-ink-muted'))}
        <div className="mt-1 flex justify-between gap-3 border-t border-line pt-2 text-lg font-bold">
          <dt>{t('purchasing.openLines.total')}</dt>
          <dd className="tabular-nums">{formatMoney(totals.grandTotal, currency)}</dd>
        </div>
        {Number(check.paidTotal) > 0 && row(t('purchasing.order.colReceived'), `−${formatMoney(check.paidTotal, currency)}`)}
        {Number(check.roomChargeTotal) > 0 && row(t('pos.print.roomCharged'), `−${formatMoney(check.roomChargeTotal, currency)}`)}
        <div className={`flex justify-between gap-3 text-base font-bold ${Number(check.balance) > 0 ? 'text-warning-ink' : 'text-success-ink'}`}>
          <dt>{t('purchasing.order.colRemaining')}</dt>
          <dd className="tabular-nums">{formatMoney(check.balance, currency)}</dd>
        </div>
      </dl>
    </Card>
  );
}

/** Ödemeler ve odaya yazılanlar. @param {{ check: any, canVoid: boolean, onVoid: (payment: any) => void }} props */
function PaymentsCard({ check, canVoid, onVoid }) {
  const t = useT();
  if (check.payments.length === 0 && check.roomCharges.length === 0) return null;
  return (
    <Card title={t('banquet.event.tab.odemeler')}>
      <ul className="divide-y divide-line text-sm">
        {check.payments.map((payment) => {
          const voidable = canVoid && payment.kind === 'PAYMENT' && payment.status === 'POSTED' && !payment.voided && !payment.voidPending;
          return (
            <li key={payment.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 ${payment.voided || payment.status === 'DECLINED' ? 'text-ink-muted' : ''}`}>
              <Icon name={PAYMENT_METHOD_ICONS[payment.method]} className="size-4 text-ink-muted" />
              <span className="font-semibold">
                {kindLabel(payment.kind)} · {methodLabel(payment.method)}
              </span>
              <span className={`tabular-nums font-bold ${payment.voided ? 'line-through' : ''}`}>{formatMoney(payment.amount, check.currency)}</span>
              <Badge tone={payment.status === 'POSTED' ? 'success' : payment.status === 'PENDING' ? 'violet' : 'neutral'}>{paymentStatusLabel(payment.status)}</Badge>
              {payment.voidPending && <span className="text-xs text-warning-ink">{t('banquet.payments.voidPending')}</span>}
              {payment.voided && <span className="text-xs">{t('pos.check.voidReason', { reason: payment.voidReason })}</span>}
              <span className="text-xs text-ink-muted">
                {timeText(payment.receivedAt)} · {payment.receivedBy}
                {payment.reference ? ` · ${payment.reference}` : ''}
              </span>
              {voidable && (
                <Button type="button" size="sm" variant="ghost" icon="close" className="ml-auto" onClick={() => onVoid(payment)}>
                  {t('banquet.payments.wrongEntry')}
                </Button>
              )}
            </li>
          );
        })}
        {check.roomCharges.map((charge) => (
          <li key={charge.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <Icon name={charge.houseAccountId ? 'clipboard' : 'bed'} className="size-4 text-ink-muted" />
            <span className="font-semibold">
              {charge.houseAccountId ? charge.roomNumber : t('pos.check.room', { room: charge.roomNumber })} · {charge.guestName}
            </span>
            <span className="font-bold tabular-nums">{formatMoney(charge.amount, check.currency)}</span>
            <Badge tone={POSTING_TONES[charge.posting.status]}>{postingLabel(charge.posting.status)}</Badge>
            <span className="text-xs text-ink-muted">
              {timeText(charge.chargedAt)} · {charge.chargedBy}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** İkram / iptal / indirim geçmişi. @param {{ check: any }} props */
function AdjustmentsCard({ check }) {
  const t = useT();
  const names = new Map(check.lines.map((line) => [line.id, line.name]));
  return (
    <Card title={t('pos.check.adjustments')} description={t('pos.check.adjustmentsHint')}>
      <ul className="divide-y divide-line text-sm">
        {check.adjustments.map((entry) => (
          <li key={entry.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 ${entry.superseded || entry.status === 'DECLINED' ? 'text-ink-muted' : ''}`}>
            <span className="font-semibold">
              {t(`pos.adjustmentKind.${entry.kind}`, entry.kindLabel)}
              {entry.lineId ? ` · ${entry.quantity} × ${names.get(entry.lineId) ?? t('pos.check.movedLine')}` : entry.discountPct ? ` ${formatPercent(entry.discountPct)}` : ''}
              {entry.waste ? t('pos.check.waste') : ''}
            </span>
            <span className="tabular-nums">{formatMoney(entry.value, check.currency)}</span>
            <Badge tone={ADJUSTMENT_STATUS_TONES[entry.status]}>{t(`pos.adjustmentStatus.${entry.status}`)}</Badge>
            {entry.superseded && <span className="text-xs">{t('pos.check.superseded')}</span>}
            <span className="block w-full text-xs text-ink-muted">
              {entry.reason} · {entry.requestedBy} · {timeText(entry.requestedAt)}
              {entry.decidedBy ? t('pos.check.decidedBy', { by: entry.decidedBy }) : ''}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
