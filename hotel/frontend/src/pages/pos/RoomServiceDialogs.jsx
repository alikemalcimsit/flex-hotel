import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  MAX_DOOR_PAYMENTS,
  MAX_ROOM_SERVICE_LINES,
  POS_PAYMENT_METHODS,
  acceptRoomServiceOrderSchema,
  cancelRoomServiceOrderSchema,
  deliverRoomServiceOrderSchema,
  kitchenStarted,
  rejectRoomServiceOrderSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { methodLabel } from '../../lib/payments.js';
import { posKeys } from '../../lib/pos.js';
import { cartPayload, changeDue } from '../../lib/posCart.js';
import { cartFromItems, deliveryPreview } from '../../lib/roomService.js';
import { useRoomServiceAction, useRoomServiceOrder } from '../../lib/roomServiceQueries.js';
import { useAuthStore } from '../../store/auth.js';
import { validateWith } from '../../lib/validate.js';
import { FormDialog } from './CheckDialogs.jsx';
import { MenuPicker } from './MenuPicker.jsx';

/**
 * Oda servisi siparişinin diyalogları (modül 41): misafir siparişini kabul (kalemler değiştirilebilir) / ret, planlıyı
 * mutfağa gönderme, yola çıkarma (götüren), teslim (kapıda nakit / kart + kalan odaya) ve iptal. Girdiler sunucunun
 * şemasıyla önceden doğrulanır; sunucu hatası alanın altına ve bildirime düşer.
 */

/** Hazır sebepler sözlükte: `pos.rsDialogs.rejectReason.<anahtar>` / `pos.rsDialogs.cancelReason.<anahtar>` (seçilen metin sebep alanına yazılır). */
const REJECT_REASONS = Object.freeze(['kitchenClosed', 'soldOut', 'unreachable', 'wrongOrder']);
const CANCEL_REASONS = Object.freeze(['changedMind', 'wrongRoom', 'notInRoom', 'notPrepared']);

/** @param {(errors: Record<string, string>) => void} setErrors */
const fieldErrors = (setErrors) => (error) => setErrors(error.fields ?? {});

/* ══════════════════ Kabul / mutfağa gönderme ══════════════════ */

/**
 * Misafir siparişini kabul ya da planlı siparişi şimdi mutfağa gönderme. Kalemler olduğu gibi gider; ürün tükendiyse
 * (ya da misafirle konuşulup değiştiyse) "Kalemleri değiştir" ile menüden düzenlenir.
 *
 * @param {{ order: any, terminal: any | null, mode: 'accept' | 'release', onClose: () => void, onDone: (order: any) => void }} props
 */
export function LinesConfirmDialog({ order, terminal, mode, onClose, onDone }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [cart, setCart] = useState(() => cartFromItems(order.items));
  const [error, setError] = useState(null);
  const action = useRoomServiceAction({ onDone });
  const accept = mode === 'accept';
  const scheduled = accept && order.deliverAt;

  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: order.updatedAt, ...(editing ? { lines: cartPayload(cart, '').lines } : {}) };
    const checked = validateWith(acceptRoomServiceOrderSchema, body);
    if (!checked.ok) return setError(Object.values(checked.errors)[0]);
    setError(null);
    action.mutate(
      { orderId: order.id, path: accept ? 'accept' : 'release', body: checked.data, message: (updated) => (updated.status === 'SCHEDULED' ? t('pos.rsDialogs.acceptedScheduled', { number: updated.number }) : t('pos.deliveryForm.sent', { number: updated.number })) },
      { onError: (failure) => setError(failure.message) },
    );
  }

  const busy = action.isPending;
  return (
    <FormDialog
      id={`rs-${mode}`}
      title={accept ? t('pos.rsDialogs.guestOrderTitle', { room: order.roomNumber }) : t('pos.rsDialogs.releaseTitle', { room: order.roomNumber })}
      busy={busy}
      onClose={onClose}
      submitLabel={accept ? (scheduled ? t('pos.rsDialogs.acceptSchedule') : t('pos.rsDialogs.acceptSend')) : t('pos.deliveryForm.send')}
      icon={accept ? 'check' : 'send'}
      onSubmit={submit}
      size={editing ? 'md' : 'sm'}
    >
      {!editing && (
        <ul className="flex flex-col gap-1 rounded-item bg-surface-muted p-3 text-sm">
          {order.items.map((item, index) => (
            <li key={`${item.menuItemId}:${index}`}>
              <strong className="tabular-nums">{item.quantity}×</strong> {item.name}
              {item.note && <span className="ml-1 italic text-ink-soft">“{item.note}”</span>}
            </li>
          ))}
        </ul>
      )}
      {order.note && <p className="text-sm italic text-ink-soft">{t('pos.rsDialogs.guestNote', { note: order.note })}</p>}
      {accept && <p className="text-sm text-ink-soft">{scheduled ? t('pos.rsDialogs.scheduledHint') : t('pos.rsDialogs.acceptHint')}</p>}
      {terminal &&
        (editing ? (
          <MenuPicker terminal={terminal} outletId={order.outletId} cart={cart} onCart={setCart} maxLines={MAX_ROOM_SERVICE_LINES} busy={busy} />
        ) : (
          <Button type="button" variant="outline" size="sm" icon="pencil" onClick={() => setEditing(true)} disabled={busy}>
            {t('pos.rsDialogs.editLines')}
          </Button>
        ))}
      {error && <Alert tone="danger" title={t('pos.rsDialogs.sendFailed')}>{error}</Alert>}
    </FormDialog>
  );
}

/* ══════════════════ Ret ══════════════════ */

/** Misafir siparişini ret: sebep misafirin sayfasında görünür. @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
export function RejectDialog({ order, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const action = useRoomServiceAction({ onDone });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(rejectRoomServiceOrderSchema, { expectedUpdatedAt: order.updatedAt, reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ orderId: order.id, path: 'reject', body: checked.data, message: t('pos.rsDialogs.rejected', { number: order.number }) }, { onError: fieldErrors(setErrors) });
  }

  const busy = action.isPending;
  return (
    <FormDialog id="rs-reject" title={t('pos.rsDialogs.rejectTitle', { room: order.roomNumber })} busy={busy} onClose={onClose} submitLabel={t('pos.onlineOrder.reject')} icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">{t('pos.rsDialogs.rejectHint')}</p>
      <ChoiceChips label={t('pos.onlineOrder.presetReasons')} options={REJECT_REASONS.map((key) => t(`pos.rsDialogs.rejectReason.${key}`)).map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label={t('stock.count.reason')} name="rs-reject-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
    </FormDialog>
  );
}

/* ══════════════════ Yola çıkarma ══════════════════ */

/**
 * Yola çıkar: götüren seçilir (açık vardiyalı personel; boşsa işlemi yapan).
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function DispatchDialog({ order, onClose, onDone }) {
  const t = useT();
  const me = useAuthStore((state) => state.user?.email ?? '');
  const waiters = useQuery({ queryKey: posKeys.openWaiters, queryFn: () => api('/pos/shifts/open-waiters') });
  const [runner, setRunner] = useState('');
  const action = useRoomServiceAction({ onDone });
  const options = waiters.data?.waiters ?? [];

  function submit(event) {
    event.preventDefault();
    action.mutate({ orderId: order.id, path: 'advance', body: { expectedUpdatedAt: order.updatedAt, status: 'ON_THE_WAY', runnerEmail: runner || null }, message: t('pos.deliveryDialogs.onTheWay', { number: order.number }) });
  }

  const busy = action.isPending;
  return (
    <FormDialog id="rs-dispatch" title={t('pos.rsDialogs.dispatchTitle', { room: order.roomNumber })} busy={busy} onClose={onClose} submitLabel={t('pos.deliveryDialogs.dispatched')} icon="arrowRight" onSubmit={submit}>
      {waiters.isPending && <Spinner className="py-3" />}
      {waiters.isError && <Alert tone="danger" title={t('pos.deliveryDialogs.staffFailed')}>{waiters.error.message}</Alert>}
      {waiters.isSuccess && (
        <Select
          label={t('pos.rsDialogs.runner')}
          value={runner}
          onChange={(event) => setRunner(event.target.value)}
          options={[{ value: '', label: t('pos.rsDialogs.me', { email: me }) }, ...options.filter((waiter) => waiter.waiterEmail !== me).map((waiter) => ({ value: waiter.waiterEmail, label: `${waiter.name}${waiter.outletName ? ` · ${waiter.outletName}` : ''}` }))]}
          disabled={busy}
        />
      )}
      <p className="text-xs text-ink-muted">{t('pos.rsDialogs.dispatchHint')}</p>
    </FormDialog>
  );
}

/* ══════════════════ Teslim ══════════════════ */

/**
 * Teslim: kapıda alınan nakit / kart (bölünebilir, en fazla dört) ve kalanın odaya yazılması. Önizleme sunucunun
 * kuralıyla aynı; nakitte verilen paradan para üstü hesaplanır. Konaklama bittiyse kalan kapıda alınmalı.
 *
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function DeliverDialog({ order: card, onClose, onDone }) {
  const t = useT();
  const methodOptions = POS_PAYMENT_METHODS.map((value) => ({ value, label: methodLabel(value) }));
  const query = useRoomServiceOrder(card.id);
  const [requestId] = useState(() => crypto.randomUUID());
  const [payments, setPayments] = useState([]);
  const [chargeRemainder, setChargeRemainder] = useState(true);
  const [tendered, setTendered] = useState('');
  const [errors, setErrors] = useState({});
  const action = useRoomServiceAction({ onDone });
  const order = query.data;
  const busy = action.isPending;

  if (!order) {
    return (
      <FormDialog id="rs-deliver" title={t('pos.rsDialogs.deliverTitle', { room: card.roomNumber })} busy={false} onClose={onClose} submitLabel={t('pos.deliveryStatus.DELIVERED')} icon="checkCheck" onSubmit={(event) => event.preventDefault()}>
        {query.isPending && <Spinner className="py-6" label={t('pos.deliveryDialogs.loadingBill')} />}
        {query.isError && <Alert tone="danger" title={t('pos.deliveryDialogs.orderFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>{query.error.message}</Alert>}
      </FormDialog>
    );
  }

  const balance = order.check?.balance ?? '0.00';
  // Harcamaya kapalı odada kalan folyoya yazılamaz (paket B): tamamı kapıda ödenir.
  const chargeable = order.stayActive && !order.chargesBlocked;
  const canCharge = chargeable && chargeRemainder;
  const preview = deliveryPreview({ balance, payments, chargeRemainder: canCharge });
  const cash = payments.find((payment) => payment.method === 'CASH');
  const change = cash && tendered ? changeDue(tendered, cash.amount || '0') : null;
  const set = (index, key) => (event) => setPayments((current) => current.map((payment, at) => (at === index ? { ...payment, [key]: event.target.value } : payment)));

  function submit(event) {
    event.preventDefault();
    const body = { requestId, expectedUpdatedAt: order.updatedAt, payments: payments.map((payment) => ({ method: payment.method, amount: payment.amount, reference: payment.method === 'CARD' ? payment.reference : null })), chargeRemainder: canCharge };
    const checked = validateWith(deliverRoomServiceOrderSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (preview.error) return setErrors({ payments: preview.error });
    if (cash && tendered && change === null) return setErrors({ tendered: t('pos.deliveryDialogs.tenderedShort') });
    setErrors({});
    action.mutate(
      {
        orderId: order.id,
        path: 'deliver',
        body: checked.data,
        message: (updated) =>
          `${t('pos.deliveryDialogs.delivered', { number: updated.number })}${Number(preview.remainder) > 0 ? t('pos.rsDialogs.chargedToRoom', { amount: formatMoney(preview.remainder, order.currency) }) : ''}${change && Number(change) > 0 ? t('pos.check.changeGiven', { amount: formatMoney(change, order.currency) }) : ''}`,
      },
      { onError: fieldErrors(setErrors) },
    );
  }

  return (
    <FormDialog id="rs-deliver" title={t('pos.rsDialogs.deliverTitleFull', { room: order.movedTo ?? order.roomNumber, number: order.number })} busy={busy} onClose={onClose} submitLabel={t('pos.deliveryStatus.DELIVERED')} icon="checkCheck" onSubmit={submit} size="md">
      <p className="text-sm text-ink-soft">
        {t('pos.print.bill')} <strong className="tabular-nums text-ink">{formatMoney(order.check?.grandTotal ?? '0', order.currency)}</strong>
        {Number(order.check?.paidTotal ?? 0) + Number(order.check?.roomChargeTotal ?? 0) > 0 && <> · {t('pos.rsDialogs.taken', { amount: formatMoney((Number(order.check.paidTotal) + Number(order.check.roomChargeTotal)).toFixed(2), order.currency) })}</>} · {t('pos.deliveryDialogs.remaining')}{' '}
        <strong className="tabular-nums text-ink">{formatMoney(balance, order.currency)}</strong>
      </p>
      {!order.stayActive && <Alert tone="warning" title={t('pos.rsDialogs.stayEnded')}>{t('pos.rsDialogs.stayEndedHint')}</Alert>}
      {order.stayActive && order.chargesBlocked && <Alert tone="warning" title={t('pos.rsDialogs.blocked')}>{t('pos.rsDialogs.blockedHint', { reason: order.chargesBlocked })}</Alert>}
      {payments.length === 0 && Number(balance) > 0 && chargeable && <p className="text-sm">{t('pos.rsDialogs.allToFolio')}</p>}
      {payments.map((payment, index) => (
        <div key={payment.key} className="grid grid-cols-1 gap-2 rounded-item border border-line p-3 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end">
          <ChoiceChips label={t('pos.deliveryDialogs.paymentNo', { number: index + 1 })} required options={methodOptions} value={payment.method} onChange={(method) => setPayments((current) => current.map((row, at) => (at === index ? { ...row, method } : row)))} disabled={busy} />
          <Input label={t('banquet.payments.amountLabel', { currency: order.currency })} name={`rs-pay-amount-${index}`} inputMode="decimal" value={payment.amount} onChange={set(index, 'amount')} error={errors[`payments.${index}.amount`]} required disabled={busy} />
          {payment.method === 'CARD' ? (
            <Input label={t('folio.paymentReference.CARD')} name={`rs-pay-ref-${index}`} value={payment.reference} onChange={set(index, 'reference')} error={errors[`payments.${index}.reference`]} required disabled={busy} placeholder={t('pos.deliveryDialogs.slip')} />
          ) : (
            <span />
          )}
          <Button type="button" variant="ghost" size="sm" icon="trash" aria-label={t('pos.deliveryDialogs.removePayment', { number: index + 1 })} onClick={() => setPayments((current) => current.filter((_, at) => at !== index))} disabled={busy} />
        </div>
      ))}
      {payments.length < MAX_DOOR_PAYMENTS && Number(balance) > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          icon="plus"
          onClick={() => setPayments((current) => [...current, { key: crypto.randomUUID(), method: 'CASH', amount: deliveryPreview({ balance, payments: current, chargeRemainder: true }).remainder, reference: '' }])}
          disabled={busy || Number(preview.remainder) === 0}
        >
          {t('pos.rsDialogs.addDoorPayment')}
        </Button>
      )}
      {cash && <Input label={t('pos.checkDialogs.tendered')} name="rs-pay-tendered" inputMode="decimal" value={tendered} onChange={(event) => setTendered(event.target.value)} error={errors.tendered} disabled={busy} />}
      {change !== null && <p className="rounded-item bg-success-soft px-3 py-2 text-sm font-semibold text-success-ink">{t('pos.checkDialogs.change')} {formatMoney(change, order.currency)}</p>}
      {Number(preview.remainder) > 0 && chargeable && (
        <Switch label={t('pos.rsDialogs.chargeRemainder', { amount: formatMoney(preview.remainder, order.currency) })} showLabel checked={chargeRemainder} onChange={setChargeRemainder} disabled={busy} />
      )}
      <div className="rounded-item bg-surface-muted p-3 text-sm">
        {t('pos.door.atDoor')} <strong className="tabular-nums">{formatMoney(preview.paid, order.currency)}</strong> · {t('pos.rsDialogs.toRoom')} <strong className="tabular-nums">{formatMoney(canCharge ? preview.remainder : '0', order.currency)}</strong>
      </div>
      {(preview.error || errors.payments || errors.chargeRemainder) && <Alert tone="danger" title={t('pos.deliveryDialogs.cannotDeliver')}>{errors.payments ?? errors.chargeRemainder ?? preview.error}</Alert>}
    </FormDialog>
  );
}

/* ══════════════════ İptal ══════════════════ */

/**
 * İptal: mutfak başladıysa kalemler zayi sayılır (şef garson); planlı sipariş adisyonsuz düşer.
 * @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props
 */
export function CancelDialog({ order, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [waste, setWaste] = useState(true);
  const [errors, setErrors] = useState({});
  const action = useRoomServiceAction({ onDone });
  const started = kitchenStarted(order.status);

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(cancelRoomServiceOrderSchema, { expectedUpdatedAt: order.updatedAt, reason, waste: started && waste });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    action.mutate({ orderId: order.id, path: 'cancel', body: checked.data, message: t('stock.count.cancelled', { number: order.number }) }, { onError: fieldErrors(setErrors) });
  }

  const busy = action.isPending;
  return (
    <FormDialog id="rs-cancel" title={t('pos.rsDialogs.cancelTitle', { number: order.number })} busy={busy} onClose={onClose} submitLabel={t('stock.count.cancel')} icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        {order.status === 'SCHEDULED' ? t('pos.rsDialogs.cancelScheduledHint') : t('pos.rsDialogs.cancelHint')}
      </p>
      <ChoiceChips label={t('pos.onlineOrder.presetReasons')} options={CANCEL_REASONS.map((key) => t(`pos.rsDialogs.cancelReason.${key}`)).map((value) => ({ value, label: value }))} value={reason} onChange={(value) => setReason(value || '')} disabled={busy} />
      <Textarea label={t('stock.count.reason')} name="rs-cancel-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={busy} />
      {started && <Checkbox label={t('pos.onlineOrder.waste')} checked={waste} onChange={(event) => setWaste(event.target.checked)} disabled={busy} />}
    </FormDialog>
  );
}

