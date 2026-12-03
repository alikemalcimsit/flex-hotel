import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Icon } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { formatMoney } from '../../lib/format.js';
import { CHECK_STATUS_TONES, checkPath, usePosLive, usePosTerminal } from '../../lib/pos.js';
import { printHtml, roomServiceSlipHtml } from '../../lib/posPrint.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { ROOM_SERVICE_PATH, RS_SOURCE_TONES, RS_STATUS_TONES, TRAYS_PATH, dayClockText, dueState, orderActions } from '../../lib/roomService.js';
import { useRoomServiceAction, useRoomServiceOrder } from '../../lib/roomServiceQueries.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { useNow } from '../../lib/useNow.js';
import { toastError } from '../../store/toast.js';
import { CancelDialog, DeliverDialog, DispatchDialog, LinesConfirmDialog, RejectDialog } from './RoomServiceDialogs.jsx';
import { RoomServiceLinkDialog } from './RoomServiceLinkDialog.jsx';

/** Düğme adı sözlükte: `pos.rsOrder.action.<kind>`; [ikon, görünüm]. */
const ACTION_LABELS = Object.freeze({
  accept: ['check', 'primary'],
  reject: ['close', 'dangerSoft'],
  release: ['send', 'primary'],
  preparing: ['utensils', 'outline'],
  ready: ['checkCircle', 'outline'],
  dispatch: ['arrowRight', 'outline'],
  back: ['rotateCcw', 'outline'],
  deliver: ['checkCheck', 'primary'],
  cancel: ['close', 'dangerSoft'],
});

/**
 * Oda servisi siparişi (modül 41): durum ve zaman izi (sipariş, kabul, mutfağa düşüş, hazırlanıyor, hazır, yola
 * çıkış ve götüren, teslim, tepsi; iptal / ret sebebi), kalemler, adisyonun hesabı (adisyon ekranına geçiş — kalem
 * ekleme, ikram oradan), bağlı misafir isteği, işlemler, teslim fişi ve konaklamanın QR bağlantısı.
 */
export function RoomServiceOrderPage() {
  const t = useT();
  const { orderId } = useParams();
  usePosLive();
  const query = useRoomServiceOrder(orderId);
  if (query.isPending || query.isError) return <QueryFallback query={query} errorTitle={t('pos.rsOrder.loadFailed')} />;
  return <OrderScreen order={query.data} />;
}

/** @param {{ order: any }} props */
function OrderScreen({ order }) {
  const t = useT();
  const can = useCan();
  const operate = can(PERMISSIONS.POS_OPERATE);
  const supervise = can(PERMISSIONS.POS_SUPERVISE);
  const terminal = usePosTerminal({ enabled: operate });
  const { timeZone } = useHotelToday();
  const now = useNow(30_000);
  const [dialog, setDialog] = useState(null);
  const action = useRoomServiceAction();
  const close = () => setDialog(null);
  const actions = orderActions(order, { canOperate: operate, canSupervise: supervise });
  const active = !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(order.status);
  const due = active && order.status !== 'REQUESTED' && order.status !== 'SCHEDULED' ? dueState(order.dueAt, now) : null;

  const run = (kind) => {
    if (kind === 'preparing' || kind === 'ready' || kind === 'back') {
      const status = kind === 'preparing' ? 'PREPARING' : 'READY';
      action.mutate({ orderId: order.id, path: 'advance', body: { expectedUpdatedAt: order.updatedAt, status }, message: `${order.number}: ${t(`pos.rsStatus.${status}`).toLocaleLowerCase(getIntlLocale())}` });
      return;
    }
    setDialog(kind);
  };
  const print = () => {
    if (!printHtml(roomServiceSlipHtml(order, timeZone))) toastError(t('purchasing.common.printBlocked'));
  };

  const trail = [
    [t('purchasing.common.order'), order.createdAt, `${t(`pos.rsSource.${order.source}`)} · ${order.createdBy}`],
    [t('pos.rsOrder.accepted'), order.acceptedAt, order.acceptedBy],
    [t('pos.rsOrder.received'), order.receivedAt, order.check ? t('pos.rsOrder.checkBy', { number: order.check.number, waiter: order.check.waiterEmail }) : null],
    [t('pos.rsStatus.PREPARING'), order.preparingAt, null],
    [t('pos.rsStatus.READY'), order.readyAt, null],
    [t('pos.deliveryDialogs.dispatched'), order.dispatchedAt, order.runnerEmail],
    [t('pos.rsStatus.DELIVERED'), order.deliveredAt, order.deliveredBy],
    [t('pos.rsOrder.trayCollected'), order.trayCollectedAt, order.trayCollectedBy],
    [t('pos.rsStatus.REJECTED'), order.rejectedAt, order.rejectReason ? `${order.rejectedBy} · ${order.rejectReason}` : order.rejectedBy],
    [t('pos.check.voidedTitle'), order.cancelledAt, order.cancelReason ? `${order.cancelledBy} · ${order.cancelReason}` : order.cancelledBy],
  ].filter(([, at]) => at);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={ROOM_SERVICE_PATH} className="flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink">
          <Icon name="arrowLeft" className="size-4" /> {t('pos.rsForm.back')}
        </Link>
        <h1 className="text-2xl font-bold text-ink">{t('pos.check.room', { room: order.movedTo ?? order.roomNumber })}</h1>
        <span className="font-mono text-sm text-ink-soft">{order.number}</span>
        <Badge tone={RS_STATUS_TONES[order.status]}>{t(`pos.rsStatus.${order.status}`)}</Badge>
        <Badge tone={RS_SOURCE_TONES[order.source]} dot={false}>{t(`pos.rsSource.${order.source}`)}</Badge>
        <span className="text-sm text-ink-soft">
          {order.guestName} · {order.outletName} · {t('pos.print.covers', { count: order.covers })}
        </span>
      </div>
      {order.movedTo && <Alert tone="warning" title={t('pos.rsOrder.moved')}>{t('pos.rsOrder.movedHint', { from: order.roomNumber, to: order.movedTo })}</Alert>}
      {!order.stayActive && active && <Alert tone="danger" title={t('pos.rsDialogs.stayEnded')}>{t('pos.rsOrder.stayEndedHint')}</Alert>}
      {order.status === 'SCHEDULED' && (
        <Alert tone="info" title={t('pos.rsOrder.scheduledTitle', { time: dayClockText(order.deliverAt, timeZone) })}>
          {t('pos.rsOrder.scheduledHint', { time: dayClockText(order.releaseAt, timeZone) })}
        </Alert>
      )}
      {order.trayOverdue && (
        <Alert tone="warning" title={t('pos.rsOrder.trayNotCollected')} action={<Link to={TRAYS_PATH}><Button size="sm" variant="outline">{t('pos.rsTabs.trays')}</Button></Link>}>
          {t('pos.rsOrder.trayOverdue')}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Card
            title={t('pos.deliveryForm.items')}
            description={due ? `${order.deliverAt ? t('pos.print.deliverAt', { time: dayClockText(order.deliverAt, timeZone) }) : t('pos.deliveryBoard.due', { time: dayClockText(order.dueAt, timeZone) })} · ${due.text}` : undefined}
            actions={
              <Button type="button" size="sm" variant="ghost" icon="fileText" onClick={print}>
                {t('pos.rsOrder.slip')}
              </Button>
            }
          >
            <ul className="divide-y divide-line">
              {order.items.map((item, index) => (
                <li key={`${item.menuItemId}:${index}`} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-8 text-right font-bold tabular-nums">{item.quantity}×</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-ink">{item.name}</span>
                    {item.note && <span className="block text-xs italic text-ink-soft">“{item.note}”</span>}
                  </span>
                  <span className="tabular-nums">{formatMoney((Number(item.unitPrice) * item.quantity).toFixed(2), order.currency)}</span>
                </li>
              ))}
            </ul>
            {order.note && <p className="mt-2 text-sm italic text-ink-soft">{t('kitchen.print.note', { note: order.note })}</p>}
            <p className="mt-2 text-xs text-ink-muted">{order.trayExpected ? t('pos.rsOrder.trayExpected') : t('pos.print.noTray')}</p>
          </Card>
          {actions.length > 0 && (
            <Card title={t('banquet.docs.colActions')}>
              <div className="flex flex-wrap gap-2">
                {actions.map((kind) => (
                  <Button key={kind} type="button" variant={ACTION_LABELS[kind][1]} icon={ACTION_LABELS[kind][0]} onClick={() => run(kind)} disabled={action.isPending}>
                    {t(`pos.rsOrder.action.${kind}`)}
                  </Button>
                ))}
                {operate && order.stayActive && (
                  <Button type="button" variant="ghost" icon="link" onClick={() => setDialog('link')}>
                    {t('pos.rsOrder.guestQr')}
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <Card title={t('pos.deliveryOrder.trail')}>
            <ol className="flex flex-col gap-2 text-sm">
              {trail.map(([label, at, who]) => (
                <li key={label} className="flex flex-wrap justify-between gap-x-3">
                  <span className="font-semibold text-ink">{label}</span>
                  <span className="text-ink-soft">
                    {dayClockText(at, timeZone)}
                    {who && <span className="ml-2 text-xs text-ink-muted">{who}</span>}
                  </span>
                </li>
              ))}
            </ol>
            {order.durations.total !== null && (
              <p className="mt-3 text-xs text-ink-muted">
                {t('pos.rsOrder.durations', { kitchen: order.durations.kitchen ?? '—', transit: order.durations.transit ?? '—', total: order.durations.total })} · {order.durations.onTime ? t('pos.deliveryHistory.onTime') : t('pos.deliveryOrder.delayed')}
              </p>
            )}
          </Card>
          {order.check ? (
            <Card
              title={t('pos.print.bill')}
              actions={
                <Link to={checkPath(order.check.id)}>
                  <Button type="button" size="sm" variant="outline" icon="fileText">
                    {t('pos.deliveryOrder.checkLink', { number: order.check.number })}
                  </Button>
                </Link>
              }
            >
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                <dt className="text-ink-soft">{t('pos.rsOrder.totalInclTray')}</dt>
                <dd className="text-right font-bold tabular-nums">{formatMoney(order.check.grandTotal, order.currency)}</dd>
                {Number(order.check.givenAway) > 0 && (
                  <>
                    <dt className="text-ink-soft">{t('pos.deliveryOrder.givenAway')}</dt>
                    <dd className="text-right tabular-nums">{formatMoney(order.check.givenAway, order.currency)}</dd>
                  </>
                )}
                <dt className="text-ink-soft">{t('pos.rsOrder.paidAtDoor')}</dt>
                <dd className="text-right tabular-nums">{formatMoney(order.check.paidTotal, order.currency)}</dd>
                <dt className="text-ink-soft">{t('pos.print.roomCharged')}</dt>
                <dd className="text-right tabular-nums">{formatMoney(order.check.roomChargeTotal, order.currency)}</dd>
                <dt className="text-ink-soft">{t('purchasing.order.colRemaining')}</dt>
                <dd className="text-right font-bold tabular-nums">{formatMoney(order.check.balance, order.currency)}</dd>
              </dl>
              <p className="mt-2 flex items-center gap-2 text-xs text-ink-muted">
                <Badge tone={CHECK_STATUS_TONES[order.check.status]}>{t(`pos.checkStatus.${order.check.status}`)}</Badge>
                {active ? t('pos.rsOrder.activeHint') : null}
              </p>
            </Card>
          ) : (
            <Card title={t('pos.print.bill')}>
              <p className="text-sm text-ink-soft">{order.status === 'REQUESTED' ? t('pos.rsOrder.checkOnAccept') : order.status === 'SCHEDULED' ? t('pos.rsOrder.checkOnKitchen') : t('pos.rsOrder.noCheck')} {t('pos.rsOrder.estimate', { amount: formatMoney(order.itemsTotal, order.currency) })}</p>
            </Card>
          )}
          {order.guestRequest && (
            <Card title={t('pos.rsSource.REQUEST')}>
              <p className="text-sm">
                <strong>{order.guestRequest.title}</strong> · {t(`pos.guestRequestStatus.${order.guestRequest.status}`)}
              </p>
              <p className="mt-1 text-xs text-ink-muted">{t('pos.rsOrder.requestHint')}</p>
            </Card>
          )}
        </div>
      </div>

      {(dialog === 'accept' || dialog === 'release') && <LinesConfirmDialog order={order} terminal={terminal.data ?? null} mode={dialog} onClose={close} onDone={close} />}
      {dialog === 'reject' && <RejectDialog order={order} onClose={close} onDone={close} />}
      {dialog === 'dispatch' && <DispatchDialog order={order} onClose={close} onDone={close} />}
      {dialog === 'deliver' && <DeliverDialog order={order} onClose={close} onDone={close} />}
      {dialog === 'cancel' && <CancelDialog order={order} onClose={close} onDone={close} />}
      {dialog === 'link' && <RoomServiceLinkDialog reservationId={order.reservationId} onClose={close} />}
    </div>
  );
}
