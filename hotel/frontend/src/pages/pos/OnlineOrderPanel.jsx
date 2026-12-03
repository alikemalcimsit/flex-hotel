import { useState } from 'react';
import { Link } from 'react-router-dom';
import { refundOnlineOrderSchema } from '@hotelos/hotel-contracts';
import { Button, Card, Checkbox, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { deliveryStarted } from '../../lib/delivery.js';
import { useOnlineOrderAction, useOnlineOrderOfDelivery } from '../../lib/onlineOrderQueries.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { FormDialog } from './CheckDialogs.jsx';

const REFUND_REASONS = Object.freeze(['Müşteri vazgeçti', 'Ürün hazırlanamadı', 'Adrese ulaşılamadı', 'Teslim süresi aşıldı']);

/**
 * Paket sipariş ekranında online kaynağı (modül 42'nin public sayfası): müşterinin sayfasından geldiği, ödeme türü,
 * Sanal POS kartı ve iade durumu. Online ödenmiş, teslim edilmemiş siparişte şef garson **"İptal et ve karta iade et"**
 * der (düz iptal reddedilir: para karta dönmeli). Kaynağı online değilse hiçbir şey göstermez.
 *
 * @param {{ order: { id: string, source: string, status: string, currency: string }, money: (value: string) => string }} props
 */
export function OnlineOrderPanel({ order, money }) {
  const online = useOnlineOrderOfDelivery(order.id, { enabled: order.source === 'ONLINE' });
  const canSupervise = useCan()(PERMISSIONS.POS_SUPERVISE);
  const [open, setOpen] = useState(false);
  const data = online.data;
  if (!data) return null;
  const refundable = data.payment === 'ONLINE' && ['RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY'].includes(order.status);
  return (
    <Card title="Online sipariş sayfasından" description={`${data.paymentLabel}${data.zoneName ? ` · bölge ${data.zoneName}` : ''}`}>
      <div className="flex flex-col gap-2 text-sm">
        {data.payment === 'ONLINE' && (
          <p>
            Sanal POS ile ödendi: <strong>{money(data.grandTotal)}</strong>
            {data.card && ` · ${data.card.brand ?? 'kart'} •••• ${data.card.last4}`}
            {data.paymentLinkId && (
              <Link to={`/sanal-pos/linkler/${data.paymentLinkId}`} className="ml-2 font-semibold text-info-ink hover:underline">
                Ödeme kaydı
              </Link>
            )}
          </p>
        )}
        {Number(data.refundedAmount ?? 0) > 0 && <p className="text-success-ink">Karta iade edildi: {money(data.refundedAmount)}</p>}
        {data.cancelledAt && order.status === 'CANCELLED' && data.payment === 'ONLINE' && Number(data.refundedAmount ?? 0) === 0 && (
          <p className="text-warning-ink">İptal edildi; karta iade onay bekliyor (Onaylar ekranı).</p>
        )}
        {refundable && canSupervise && (
          <div>
            <Button type="button" variant="dangerSoft" icon="rotateCcw" onClick={() => setOpen(true)}>
              İptal et ve karta iade et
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
    action.mutate({ id: online.id, path: 'refund', body: checked.data, message: `${online.number} iptal edildi; karta iade onaya gitti` }, { onError: (error) => setErrors(error.fields ?? {}) });
  };
  const busy = action.isPending;
  return (
    <FormDialog id="online-refund" title={`İptal et ve karta iade et · ${online.number}`} busy={busy} onClose={onClose} submitLabel="İptal et ve iade iste" icon="rotateCcw" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        Sipariş iptal edilir, kalemler düşer, adisyon sıfırla kapanır. {money(online.grandTotal)} karta iade isteği ikinci bir yetkilinin onayına gider; onaylanınca para karta döner.
      </p>
      <ChoiceChips label="Hazır sebepler" options={REFUND_REASONS.map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label="Sebep" name="online-refund-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
      {started && <Checkbox label="Hazırlanan ürünler zayi (stoktan düşülür)" checked={waste} onChange={(event) => setWaste(event.target.checked)} disabled={busy} />}
    </FormDialog>
  );
}
