import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MAX_DELIVERY_DOOR_PAYMENTS, POS_PAYMENT_METHODS, assignDeliveryCourierSchema, cancelDeliveryOrderSchema, deliverDeliveryOrderSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { defaultDoorPayments, deliveryStarted, doorPreview } from '../../lib/delivery.js';
import { useDeliveryAction, useDeliveryOrder } from '../../lib/deliveryQueries.js';
import { formatMoney } from '../../lib/format.js';
import { methodLabel } from '../../lib/payments.js';
import { posKeys } from '../../lib/pos.js';
import { changeDue } from '../../lib/posCart.js';
import { validateWith } from '../../lib/validate.js';
import { FormDialog } from './CheckDialogs.jsx';

/**
 * Paket siparişin diyalogları (modül 42): kurye atama, yola çıkarma, teslim (kapıda nakit / kart; kalan tam
 * kapanır) ve iptal. Kurye açık vardiyalı personeldir: kapıda alınan para onun kasasına girer. Girdiler sunucunun
 * şemasıyla önceden doğrulanır; sunucu hatası alanın altına ve bildirime düşer.
 */

/** Hazır sebepler sözlükte: `pos.deliveryDialogs.reason.<anahtar>` (seçilen metin sebep alanına yazılır). */
const CANCEL_REASONS = Object.freeze(['changedMind', 'addressNotFound', 'unreachable', 'notPrepared']);

/** @param {(errors: Record<string, string>) => void} setErrors */
const fieldErrors = (setErrors) => (error) => setErrors(error.fields ?? {});

/**
 * Açık vardiyalı personel (kurye adayları) seçimi.
 * @param {{ value: string, onChange: (value: string) => void, firstOption: { value: string, label: string } | null, error?: string, busy: boolean }} props
 */
function CourierSelect({ value, onChange, firstOption, error, busy }) {
  const t = useT();
  const waiters = useQuery({ queryKey: posKeys.openWaiters, queryFn: () => api('/pos/shifts/open-waiters') });
  if (waiters.isPending) return <Spinner className="py-3" />;
  if (waiters.isError) return <Alert tone="danger" title={t('pos.deliveryDialogs.staffFailed')}>{waiters.error.message}</Alert>;
  const options = waiters.data.waiters.map((waiter) => ({ value: waiter.waiterEmail, label: `${waiter.name}${waiter.outletName ? ` · ${waiter.outletName}` : ''}` }));
  return (
    <>
      <Select label={t('pos.deliveryDialogs.courier')} value={value} onChange={(event) => onChange(event.target.value)} options={firstOption ? [firstOption, ...options] : options} error={error} disabled={busy} />
      {options.length === 0 && <p className="text-xs text-warning-ink">{t('pos.deliveryDialogs.noStaff')}</p>}
    </>
  );
}

/* ══════════════════ Kurye ══════════════════ */

/**
 * Kurye ata / değiştir: kuryenin ziline düşer. Yoldaki siparişin kuryesi değişmez (önce geri alınır).
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function AssignCourierDialog({ order, onClose, onDone }) {
  const t = useT();
  const [courierEmail, setCourierEmail] = useState(order.courierEmail ?? '');
  const [errors, setErrors] = useState({});
  const action = useDeliveryAction({ onDone });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(assignDeliveryCourierSchema, { expectedUpdatedAt: order.updatedAt, courierEmail });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ orderId: order.id, path: 'assign', body: checked.data, message: t('pos.deliveryDialogs.assigned', { number: order.number, email: checked.data.courierEmail }) }, { onError: fieldErrors(setErrors) });
  }

  const busy = action.isPending;
  return (
    <FormDialog id="delivery-assign" title={t('pos.deliveryDialogs.assignTitle', { number: order.number })} busy={busy} onClose={onClose} submitLabel={t('pos.deliveryDialogs.assign')} icon="user" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        {order.customerName} · {order.address}
      </p>
      <CourierSelect value={courierEmail} onChange={setCourierEmail} firstOption={order.courierEmail ? null : { value: '', label: t('pos.deliveryDialogs.pickCourier') }} error={errors.courierEmail} busy={busy} />
      <p className="text-xs text-ink-muted">{t('pos.deliveryDialogs.assignHint')}</p>
    </FormDialog>
  );
}

/**
 * Yola çıkar: atanmış kurye (ya da şimdi seçilen) götürür.
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function DeliveryDispatchDialog({ order, onClose, onDone }) {
  const t = useT();
  const [courierEmail, setCourierEmail] = useState('');
  const [error, setError] = useState(null);
  const action = useDeliveryAction({ onDone });

  function submit(event) {
    event.preventDefault();
    if (!order.courierEmail && !courierEmail) return setError(t('pos.deliveryDialogs.pickCourier'));
    setError(null);
    action.mutate(
      { orderId: order.id, path: 'advance', body: { expectedUpdatedAt: order.updatedAt, status: 'ON_THE_WAY', courierEmail: courierEmail || null }, message: t('pos.deliveryDialogs.onTheWay', { number: order.number }) },
      { onError: (failure) => setError(failure.fields?.courierEmail ?? null) },
    );
  }

  const busy = action.isPending;
  return (
    <FormDialog id="delivery-dispatch" title={t('pos.deliveryDialogs.dispatchTitle', { number: order.number })} busy={busy} onClose={onClose} submitLabel={t('pos.deliveryDialogs.dispatched')} icon="truck" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        {order.customerName} · {order.address}
      </p>
      <CourierSelect
        value={courierEmail}
        onChange={setCourierEmail}
        firstOption={{ value: '', label: order.courierEmail ? t('pos.deliveryDialogs.assignedCourier', { email: order.courierEmail }) : t('pos.deliveryDialogs.pickCourier') }}
        error={error ?? undefined}
        busy={busy}
      />
      <p className="text-xs text-ink-muted">{t('pos.deliveryDialogs.dispatchHint')}</p>
    </FormDialog>
  );
}

/* ══════════════════ Teslim ══════════════════ */

/**
 * Teslim: kapıda alınan nakit / kart (bölünebilir, en fazla dört) kalanı tam kapatır; ödemeler kuryenin vardiyasına.
 * Varsayılan satır: kalanın tamamı siparişte beklenen yöntemle. Nakitte verilen paradan para üstü hesaplanır.
 *
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function DeliveryDeliverDialog({ order: card, onClose, onDone }) {
  const t = useT();
  const query = useDeliveryOrder(card.id);
  const order = query.data;
  if (!order) {
    return (
      <FormDialog id="delivery-deliver" title={t('pos.deliveryDialogs.deliverTitle', { number: card.number })} busy={false} onClose={onClose} submitLabel={t('pos.deliveryStatus.DELIVERED')} icon="checkCheck" onSubmit={(event) => event.preventDefault()}>
        {query.isPending && <Spinner className="py-6" label={t('pos.deliveryDialogs.loadingBill')} />}
        {query.isError && <Alert tone="danger" title={t('pos.deliveryDialogs.orderFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>{query.error.message}</Alert>}
      </FormDialog>
    );
  }
  return <DeliverForm order={order} onClose={onClose} onDone={onDone} />;
}

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
function DeliverForm({ order, onClose, onDone }) {
  const t = useT();
  const methodOptions = POS_PAYMENT_METHODS.map((value) => ({ value, label: methodLabel(value) }));
  const [requestId] = useState(() => crypto.randomUUID());
  const balance = order.check?.balance ?? order.balance;
  const [payments, setPayments] = useState(() => defaultDoorPayments({ balance, doorMethod: order.doorMethod }));
  const [tendered, setTendered] = useState(order.changeFor ?? '');
  const [errors, setErrors] = useState({});
  const action = useDeliveryAction({ onDone });
  const busy = action.isPending;
  const preview = doorPreview({ balance, payments });
  const cash = payments.find((payment) => payment.method === 'CASH');
  const change = cash && tendered ? changeDue(tendered, cash.amount || '0') : null;
  const update = (index, patch) => setPayments((current) => current.map((payment, at) => (at === index ? { ...payment, ...patch } : payment)));

  function submit(event) {
    event.preventDefault();
    const body = { requestId, expectedUpdatedAt: order.updatedAt, payments: payments.map((payment) => ({ method: payment.method, amount: payment.amount, reference: payment.method === 'CARD' ? payment.reference : null })) };
    const checked = validateWith(deliverDeliveryOrderSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (preview.error) return setErrors({ payments: preview.error });
    if (cash && tendered && change === null) return setErrors({ tendered: t('pos.deliveryDialogs.tenderedShort') });
    setErrors({});
    const message = `${t('pos.deliveryDialogs.delivered', { number: order.number })}${change && Number(change) > 0 ? t('pos.check.changeGiven', { amount: formatMoney(change, order.currency) }) : ''}`;
    action.mutate({ orderId: order.id, path: 'deliver', body: checked.data, message }, { onError: fieldErrors(setErrors) });
  }

  return (
    <FormDialog id="delivery-deliver" title={t('pos.deliveryDialogs.deliverTitleFull', { customer: order.customerName, number: order.number })} busy={busy} onClose={onClose} submitLabel={t('pos.deliveryStatus.DELIVERED')} icon="checkCheck" onSubmit={submit} size="md">
      <p className="text-sm text-ink-soft">
        {t('pos.print.bill')} <strong className="tabular-nums text-ink">{formatMoney(order.check?.grandTotal ?? order.total, order.currency)}</strong>
        {Number(order.check?.paidTotal ?? 0) > 0 && <> · {t('pos.deliveryDialogs.prepaid', { amount: formatMoney(order.check.paidTotal, order.currency) })}</>} · {t('pos.deliveryDialogs.dueAtDoor')}{' '}
        <strong className="tabular-nums text-ink">{formatMoney(balance, order.currency)}</strong>
        {order.courierEmail && <> · {t('pos.deliveryBoard.courier', { email: order.courierEmail })}</>}
      </p>
      {Number(balance) <= 0 && <p className="text-sm font-semibold text-success-ink">{t('pos.deliveryDialogs.fullyPrepaid')}</p>}
      {payments.map((payment, index) => (
        <div key={payment.key} className="grid grid-cols-1 gap-2 rounded-item border border-line p-3 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end">
          <ChoiceChips label={t('pos.deliveryDialogs.paymentNo', { number: index + 1 })} required options={methodOptions} value={payment.method} onChange={(method) => update(index, { method })} disabled={busy} />
          <Input label={t('banquet.payments.amountLabel', { currency: order.currency })} name={`delivery-pay-amount-${index}`} inputMode="decimal" value={payment.amount} onChange={(event) => update(index, { amount: event.target.value })} error={errors[`payments.${index}.amount`]} required disabled={busy} />
          {payment.method === 'CARD' ? (
            <Input label={t('folio.paymentReference.CARD')} name={`delivery-pay-ref-${index}`} value={payment.reference} onChange={(event) => update(index, { reference: event.target.value })} error={errors[`payments.${index}.reference`]} required disabled={busy} placeholder={t('pos.deliveryDialogs.slip')} />
          ) : (
            <span />
          )}
          <Button type="button" variant="ghost" size="sm" icon="trash" aria-label={t('pos.deliveryDialogs.removePayment', { number: index + 1 })} onClick={() => setPayments((current) => current.filter((_, at) => at !== index))} disabled={busy} />
        </div>
      ))}
      {payments.length < MAX_DELIVERY_DOOR_PAYMENTS && Number(preview.remainder) > 0 && (
        <Button type="button" variant="outline" size="sm" icon="plus" onClick={() => setPayments((current) => [...current, { key: crypto.randomUUID(), method: 'CASH', amount: preview.remainder, reference: '' }])} disabled={busy}>
          {t('pos.deliveryDialogs.addPayment')}
        </Button>
      )}
      {cash && <Input label={t('pos.checkDialogs.tendered')} name="delivery-pay-tendered" inputMode="decimal" value={tendered} onChange={(event) => setTendered(event.target.value)} error={errors.tendered} disabled={busy} />}
      {change !== null && <p className="rounded-item bg-success-soft px-3 py-2 text-sm font-semibold text-success-ink">{t('pos.checkDialogs.change')} {formatMoney(change, order.currency)}</p>}
      <div className="rounded-item bg-surface-muted p-3 text-sm">
        {t('pos.door.atDoor')} <strong className="tabular-nums">{formatMoney(preview.paid, order.currency)}</strong> · {t('pos.deliveryDialogs.remaining')} <strong className="tabular-nums">{formatMoney(preview.remainder, order.currency)}</strong>
      </div>
      {(preview.error || errors.payments) && <Alert tone="danger" title={t('pos.deliveryDialogs.cannotDeliver')}>{errors.payments ?? preview.error}</Alert>}
    </FormDialog>
  );
}

/* ══════════════════ İptal ══════════════════ */

/**
 * İptal: kalemler iptal edilir, adisyon sıfır tutarla kapanır; mutfak başladıysa zayi (şef garson). Ön ödeme
 * alınmışsa önce ödeme iptal edilir (sunucu söyler).
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function DeliveryCancelDialog({ order, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [waste, setWaste] = useState(true);
  const [errors, setErrors] = useState({});
  const action = useDeliveryAction({ onDone });
  const started = deliveryStarted(order.status);

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(cancelDeliveryOrderSchema, { expectedUpdatedAt: order.updatedAt, reason, waste: started && waste });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ orderId: order.id, path: 'cancel', body: checked.data, message: t('stock.count.cancelled', { number: order.number }) }, { onError: fieldErrors(setErrors) });
  }

  const busy = action.isPending;
  return (
    <FormDialog id="delivery-cancel" title={t('pos.deliveryDialogs.cancelTitle', { number: order.number })} busy={busy} onClose={onClose} submitLabel={t('stock.count.cancel')} icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">{t('pos.deliveryDialogs.cancelHint')}</p>
      <ChoiceChips label={t('pos.onlineOrder.presetReasons')} options={CANCEL_REASONS.map((key) => t(`pos.deliveryDialogs.reason.${key}`)).map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label={t('stock.count.reason')} name="delivery-cancel-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
      {started && <Checkbox label={t('pos.onlineOrder.waste')} checked={waste} onChange={(event) => setWaste(event.target.checked)} disabled={busy} />}
    </FormDialog>
  );
}
