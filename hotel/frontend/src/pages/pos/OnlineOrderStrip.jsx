import { useState } from 'react';
import { displayPhone, rejectOnlineOrderSchema } from '@hotelos/hotel-contracts';
import { Badge, Button, Card, Icon, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatMoney } from '../../lib/format.js';
import { ONLINE_ORDER_STATUS_TONES, minutesLeft, onlineOrderActions } from '../../lib/onlineOrder.js';
import { useOnlineOrderAction, usePendingOnlineOrders } from '../../lib/onlineOrderQueries.js';
import { validateWith } from '../../lib/validate.js';
import { FormDialog } from './CheckDialogs.jsx';

/** Hazır sebepler sözlükte: `pos.onlineOrder.rejectReason.<anahtar>` (seçilen metin sebep alanına yazılır). */
const REJECT_REASONS = Object.freeze(['unreachable', 'outOfArea', 'soldOut', 'fake']);

/**
 * Paket panosunun üstündeki online sipariş şeridi (modül 42'nin public sayfası): müşterinin sayfasından gelen,
 * mutfağa düşmemiş siparişler — en eski önde. Kapıda ödemeli sipariş **onay bekler** (müşteriyi arayıp doğrulayın,
 * "Onayla" mutfağa düşürür); online ödemeli sipariş ödeme bekler, ödenince restoran aktörü düşürür (aktör kapalıysa
 * "Mutfağa gönder" burada). Yoksa şerit görünmez.
 *
 * @param {{ outletId: string, currency: string, canOperate: boolean, refetchInterval: number | false, now: number }} props
 */
export function OnlineOrderStrip({ outletId, currency, canOperate, refetchInterval, now }) {
  const t = useT();
  const pending = usePendingOnlineOrders({ outletId }, { refetchInterval });
  const [rejecting, setRejecting] = useState(null);
  const action = useOnlineOrderAction();
  const items = pending.data?.items ?? [];
  if (!items.length) return null;

  const run = (order, kind) => {
    if (kind === 'reject') return setRejecting(order);
    action.mutate({ id: order.id, path: 'release', body: { expectedUpdatedAt: order.updatedAt }, message: t('pos.deliveryForm.sent', { number: order.number }) });
  };

  return (
    <Card
      title={t('pos.onlineOrder.stripTitle', { count: pending.data.total })}
      description={t('pos.onlineOrder.stripHint')}
    >
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {items.map((order) => {
          const left = minutesLeft(order.expiresAt, now);
          const actions = onlineOrderActions(order, { canOperate });
          return (
            <li key={order.id} className={`rounded-item border p-3 ${order.status === 'PENDING_CONFIRMATION' ? 'border-warning-line bg-warning-soft/40' : 'border-line bg-surface'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-lg font-bold leading-tight text-ink">{order.customerName}</span>
                  <span className="block truncate text-xs text-ink-soft">
                    <span className="font-mono">{order.number}</span> · {order.paymentLabel}
                    {order.zoneName && ` · ${order.zoneName}`}
                  </span>
                </span>
                <Badge tone={ONLINE_ORDER_STATUS_TONES[order.status]}>{t(`pos.onlineOrderStatus.${order.status}`)}</Badge>
              </div>
              <address className="mt-2 text-sm not-italic text-ink">
                {order.address}
                {order.addressNote && <span className="block text-xs text-ink-soft">{order.addressNote}</span>}
              </address>
              <a href={`tel:${displayPhone(order.phone)}`} className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-info-ink hover:underline">
                <Icon name="phone" className="size-4" /> {displayPhone(order.phone)}
              </a>
              <ul className="mt-2 flex flex-col gap-0.5 text-sm">
                {order.items.map((item, index) => (
                  <li key={`${item.name}:${index}`}>
                    <strong className="tabular-nums">{item.quantity}×</strong> {item.name}
                    {item.note && <span className="ml-1 text-xs italic text-ink-soft">“{item.note}”</span>}
                  </li>
                ))}
              </ul>
              {order.note && <p className="mt-1 text-xs italic text-ink-soft">{t('kitchen.print.note', { note: order.note })}</p>}
              <p className="mt-1 text-xs text-ink-muted">
                {t('purchasing.openLines.total')} <strong className="text-ink">{formatMoney(order.grandTotal, currency)}</strong>
                {order.changeFor && t('pos.door.change', { amount: formatMoney(order.changeFor, currency) })}
                {order.card && ` · ${order.card.brand ?? t('pos.onlineOrder.card')} •••• ${order.card.last4}`}
                {left !== null && order.status !== 'PAID' && <span className={left <= 5 ? 'font-bold text-danger-ink' : ''}> · {t(order.status === 'PENDING_PAYMENT' ? 'pos.onlineOrder.expiresUnpaid' : 'pos.onlineOrder.expiresUnconfirmed', { minutes: left })}</span>}
                {order.linkStatus === 'PROCESSING' && t('pos.onlineOrder.paying')}
              </p>
              {actions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {actions.includes('confirm') && (
                    <Button type="button" size="sm" icon="check" disabled={action.isPending} onClick={() => run(order, 'confirm')}>
                      {t('pos.onlineOrder.confirmSend')}
                    </Button>
                  )}
                  {actions.includes('send') && (
                    <Button type="button" size="sm" icon="utensils" disabled={action.isPending} onClick={() => run(order, 'send')}>
                      {t('pos.deliveryForm.send')}
                    </Button>
                  )}
                  {actions.includes('reject') && (
                    <Button type="button" size="sm" variant="dangerSoft" icon="close" disabled={action.isPending} onClick={() => run(order, 'reject')}>
                      {order.status === 'PENDING_CONFIRMATION' ? t('pos.onlineOrder.reject') : t('stock.count.cancel')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rejecting && <RejectDialog order={rejecting} onClose={() => setRejecting(null)} />}
    </Card>
  );
}

/** Reddet / ödenmemiş siparişi iptal et (gerekçeli; müşteri takip sayfasında "restoran iptal etti" görür). @param {{ order: any, onClose: () => void }} props */
function RejectDialog({ order, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const action = useOnlineOrderAction({ onDone: onClose });
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(rejectOnlineOrderSchema, { expectedUpdatedAt: order.updatedAt, reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ id: order.id, path: 'reject', body: checked.data, message: t('stock.count.cancelled', { number: order.number }) }, { onError: (error) => setErrors(error.fields ?? {}) });
  };
  const busy = action.isPending;
  return (
    <FormDialog id="online-reject" title={t(order.status === 'PENDING_CONFIRMATION' ? 'pos.onlineOrder.rejectTitle' : 'pos.onlineOrder.cancelTitle', { number: order.number })} busy={busy} onClose={onClose} submitLabel={t('stock.count.cancel')} icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">{t('pos.onlineOrder.rejectHint')}</p>
      <ChoiceChips label={t('pos.onlineOrder.presetReasons')} options={REJECT_REASONS.map((key) => t(`pos.onlineOrder.rejectReason.${key}`)).map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label={t('stock.count.reason')} name="online-reject-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
    </FormDialog>
  );
}
