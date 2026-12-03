import { useState } from 'react';
import { Link } from 'react-router-dom';
import { refundOnlineOrderSchema } from '@hotelos/hotel-contracts';
import { Button, Card, Checkbox, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { deliveryStarted } from '../../lib/delivery.js';
import { useOnlineOrderAction, useOnlineOrderOfDelivery } from '../../lib/onlineOrderQueries.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { FormDialog } from './CheckDialogs.jsx';

/** Hazır sebepler sözlükte: `pos.onlineOrder.reason.<anahtar>` (seçilen metin sebep alanına yazılır). */
const REFUND_REASONS = Object.freeze(['changedMind', 'notPrepared', 'unreachable', 'tooLate']);

/**
 * Paket sipariş ekranında online kaynağı (modül 42'nin public sayfası): müşterinin sayfasından geldiği, ödeme türü,
 * Sanal POS kartı ve iade durumu. Online ödenmiş, teslim edilmemiş siparişte şef garson **"İptal et ve karta iade et"**
 * der (düz iptal reddedilir: para karta dönmeli). Kaynağı online değilse hiçbir şey göstermez.
 *
 * @param {{ order: { id: string, source: string, status: string, currency: string }, money: (value: string) => string }} props
 */
export function OnlineOrderPanel({ order, money }) {
  const t = useT();
  const online = useOnlineOrderOfDelivery(order.id, { enabled: order.source === 'ONLINE' });
  const canSupervise = useCan()(PERMISSIONS.POS_SUPERVISE);
  const [open, setOpen] = useState(false);
  const data = online.data;
  if (!data) return null;
  const refundable = data.payment === 'ONLINE' && ['RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY'].includes(order.status);
  return (
    <Card title={t('pos.onlineOrder.fromPage')} description={`${data.paymentLabel}${data.zoneName ? t('pos.onlineOrder.zone', { zone: data.zoneName }) : ''}`}>
      <div className="flex flex-col gap-2 text-sm">
        {data.payment === 'ONLINE' && (
          <p>
            {t('pos.onlineOrder.paidOnline')} <strong>{money(data.grandTotal)}</strong>
            {data.card && ` · ${data.card.brand ?? t('pos.onlineOrder.card')} •••• ${data.card.last4}`}
            {data.paymentLinkId && (
              <Link to={`/sanal-pos/linkler/${data.paymentLinkId}`} className="ml-2 font-semibold text-info-ink hover:underline">
                {t('pos.onlineOrder.paymentRecord')}
              </Link>
            )}
          </p>
        )}
        {Number(data.refundedAmount ?? 0) > 0 && <p className="text-success-ink">{t('pos.onlineOrder.refunded', { amount: money(data.refundedAmount) })}</p>}
        {data.cancelledAt && order.status === 'CANCELLED' && data.payment === 'ONLINE' && Number(data.refundedAmount ?? 0) === 0 && (
          <p className="text-warning-ink">{t('pos.onlineOrder.refundPending')}</p>
        )}
        {refundable && canSupervise && (
          <div>
            <Button type="button" variant="dangerSoft" icon="rotateCcw" onClick={() => setOpen(true)}>
              {t('pos.onlineOrder.cancelRefund')}
            </Button>
          </div>
        )}
      </div>
      {open && <RefundDialog online={data} order={order} money={money} onClose={() => setOpen(false)} />}
    </Card>
  );
}

/** @param {{ online: any, order: any, money: (value: string) => string, onClose: () => void }} props */
function RefundDialog({ online, order, money, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [waste, setWaste] = useState(true);
  const [errors, setErrors] = useState({});
  const action = useOnlineOrderAction({ onDone: onClose });
  const started = deliveryStarted(order.status);
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(refundOnlineOrderSchema, { reason, waste: started && waste });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ id: online.id, path: 'refund', body: checked.data, message: t('pos.onlineOrder.refundSent', { number: online.number }) }, { onError: (error) => setErrors(error.fields ?? {}) });
  };
  const busy = action.isPending;
  return (
    <FormDialog id="online-refund" title={`${t('pos.onlineOrder.cancelRefund')} · ${online.number}`} busy={busy} onClose={onClose} submitLabel={t('pos.onlineOrder.refundSubmit')} icon="rotateCcw" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        {t('pos.onlineOrder.refundHint', { amount: money(online.grandTotal) })}
      </p>
      <ChoiceChips label={t('pos.onlineOrder.presetReasons')} options={REFUND_REASONS.map((key) => t(`pos.onlineOrder.reason.${key}`)).map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label={t('stock.count.reason')} name="online-refund-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
      {started && <Checkbox label={t('pos.onlineOrder.waste')} checked={waste} onChange={(event) => setWaste(event.target.checked)} disabled={busy} />}
    </FormDialog>
  );
}
