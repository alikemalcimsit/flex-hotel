import { useState } from 'react';
import { ONLINE_ORDER_STATUS_LABELS, displayPhone, rejectOnlineOrderSchema } from '@hotelos/hotel-contracts';
import { Badge, Button, Card, Icon, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { formatMoney } from '../../lib/format.js';
import { ONLINE_ORDER_STATUS_TONES, minutesLeft, onlineOrderActions } from '../../lib/onlineOrder.js';
import { useOnlineOrderAction, usePendingOnlineOrders } from '../../lib/onlineOrderQueries.js';
import { validateWith } from '../../lib/validate.js';
import { FormDialog } from './CheckDialogs.jsx';

const REJECT_REASONS = Object.freeze(['Müşteriye ulaşılamadı', 'Adres teslim alanı dışında', 'Ürün tükendi', 'Sahte sipariş']);

/**
 * Paket panosunun üstündeki online sipariş şeridi (modül 42'nin public sayfası): müşterinin sayfasından gelen,
 * mutfağa düşmemiş siparişler — en eski önde. Kapıda ödemeli sipariş **onay bekler** (müşteriyi arayıp doğrulayın,
 * "Onayla" mutfağa düşürür); online ödemeli sipariş ödeme bekler, ödenince restoran aktörü düşürür (aktör kapalıysa
 * "Mutfağa gönder" burada). Yoksa şerit görünmez.
 *
 * @param {{ outletId: string, currency: string, canOperate: boolean, refetchInterval: number | false, now: number }} props
 */
export function OnlineOrderStrip({ outletId, currency, canOperate, refetchInterval, now }) {
  const pending = usePendingOnlineOrders({ outletId }, { refetchInterval });
  const [rejecting, setRejecting] = useState(null);
  const action = useOnlineOrderAction();
  const items = pending.data?.items ?? [];
  if (!items.length) return null;

  const run = (order, kind) => {
    if (kind === 'reject') return setRejecting(order);
    action.mutate({ id: order.id, path: 'release', body: { expectedUpdatedAt: order.updatedAt }, message: `${order.number} mutfağa düştü` });
  };

  return (
    <Card
      title={`Online siparişler (${pending.data.total})`}
      description="Müşterinin sipariş sayfasından gelen, mutfağa düşmemiş siparişler. Kapıda ödemelide müşteriyi arayıp onaylayın."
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
                <Badge tone={ONLINE_ORDER_STATUS_TONES[order.status]}>{ONLINE_ORDER_STATUS_LABELS[order.status]}</Badge>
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
              {order.note && <p className="mt-1 text-xs italic text-ink-soft">Not: {order.note}</p>}
              <p className="mt-1 text-xs text-ink-muted">
                Toplam <strong className="text-ink">{formatMoney(order.grandTotal, currency)}</strong>
                {order.changeFor && ` · ${formatMoney(order.changeFor, currency)} bozuk`}
                {order.card && ` · ${order.card.brand ?? 'kart'} •••• ${order.card.last4}`}
                {left !== null && order.status !== 'PAID' && <span className={left <= 5 ? 'font-bold text-danger-ink' : ''}> · {left} dk içinde {order.status === 'PENDING_PAYMENT' ? 'ödenmezse' : 'onaylanmazsa'} iptal</span>}
                {order.linkStatus === 'PROCESSING' && ' · müşteri şu an ödüyor'}
              </p>
              {actions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {actions.includes('confirm') && (
                    <Button type="button" size="sm" icon="check" disabled={action.isPending} onClick={() => run(order, 'confirm')}>
                      Onayla — mutfağa gönder
                    </Button>
                  )}
                  {actions.includes('send') && (
                    <Button type="button" size="sm" icon="utensils" disabled={action.isPending} onClick={() => run(order, 'send')}>
                      Mutfağa gönder
                    </Button>
                  )}
                  {actions.includes('reject') && (
                    <Button type="button" size="sm" variant="dangerSoft" icon="close" disabled={action.isPending} onClick={() => run(order, 'reject')}>
                      {order.status === 'PENDING_CONFIRMATION' ? 'Reddet' : 'İptal et'}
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
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const action = useOnlineOrderAction({ onDone: onClose });
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(rejectOnlineOrderSchema, { expectedUpdatedAt: order.updatedAt, reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ id: order.id, path: 'reject', body: checked.data, message: `${order.number} iptal edildi` }, { onError: (error) => setErrors(error.fields ?? {}) });
  };
  const busy = action.isPending;
  return (
    <FormDialog id="online-reject" title={`Online siparişi ${order.status === 'PENDING_CONFIRMATION' ? 'reddet' : 'iptal et'} · ${order.number}`} busy={busy} onClose={onClose} submitLabel="İptal et" icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">Sipariş mutfağa düşmez; müşteri takip sayfasında “restoran iptal etti” görür (gerekçe gösterilmez).</p>
      <ChoiceChips label="Hazır sebepler" options={REJECT_REASONS.map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label="Sebep" name="online-reject-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
    </FormDialog>
  );
}
