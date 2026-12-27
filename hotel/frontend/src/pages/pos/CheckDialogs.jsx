import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  POS_PAYMENT_METHODS,
  equalShares,
  posAdjustmentSchema,
  posPaymentSchema,
  posRoomChargeSchema,
  reopenPosCheckSchema,
  updatePosCheckSchema,
  voidPosPaymentSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, EmptyState, Input, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { formatAmountInput, parseAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';
import { methodLabel } from '../../lib/payments.js';
import { posKeys, useDebounced } from '../../lib/pos.js';
import { cashSuggestions, changeDue } from '../../lib/posCart.js';
import { validateWith } from '../../lib/validate.js';
import { toastError } from '../../store/toast.js';

/**
 * Adisyon ekranının diyalogları (modül 39): ödeme (nakit / kart, para üstü), odaya yaz,
 * hatalı ödemenin iptali, ikram / iptal / indirim, yeniden açma ve kişi / not düzeltme.
 * Hepsi sunucunun şemasıyla önceden doğrulanır; sunucu hatası alanın altına ve bildirime düşer.
 */

/** Hazır gerekçeler sözlükte: `pos.checkDialogs.reason.<tür>.<anahtar>` (seçilen metin gerekçe alanına yazılır). */
const ADJUSTMENT_REASONS = Object.freeze({
  COMP: ['late', 'satisfaction', 'birthday', 'manager'],
  VOID: ['wrongEntry', 'changedMind', 'wrongTable', 'notPrepared'],
  DISCOUNT: ['loyalty', 'staff', 'gesture', 'group'],
});

/** Sunucu hatasının alanlarını forma işler. @param {(errors: any) => void} setErrors */
export const onFailure = (setErrors) => (error) => {
  if (error.fields) setErrors(error.fields);
  toastError(error.message);
};

/** @param {{ id: string, title: string, busy: boolean, onClose: () => void, submitLabel: string, icon?: string, variant?: 'primary' | 'danger', children: React.ReactNode, onSubmit: (event: any) => void, size?: 'sm' | 'md' }} props */
export function FormDialog({ id, title, busy, onClose, submitLabel, icon = 'check', variant = 'primary', children, onSubmit, size = 'sm' }) {
  const t = useT();
  return (
    <Modal
      open
      size={size}
      title={title}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={id} icon={icon} variant={variant} disabled={busy}>
            {busy ? t('purchasing.common.processing') : submitLabel}
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {children}
      </form>
    </Modal>
  );
}

/* ══════════════════ Ödeme ══════════════════ */

/**
 * Nakit / kart ödeme: varsayılan tutar kalan; kişi başı paylar; nakitte verilen para ve
 * para üstü (kasaya alınan tutar yazılır). İstek kimliği diyalogla bir kez üretilir.
 * @param {{ check: any, onClose: () => void, onDone: (result: any, change: string | null) => void }} props
 */
export function PaymentDialog({ check, onClose, onDone }) {
  const t = useT();
  const methodOptions = POS_PAYMENT_METHODS.map((value) => ({ value, label: methodLabel(value) }));
  const [requestId] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState({ method: 'CASH', amount: formatAmountInput(check.balance, getCurrentLocale()), reference: '', tendered: '' });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const pay = useMutation({ mutationFn: (body) => apiPost(`/pos/checks/${check.id}/payments`, body), onError: onFailure(setErrors) });
  const shares = check.covers > 1 ? equalShares(check.balance, check.covers) : [];
  const cash = values.method === 'CASH';
  // Kanonik tutar ("1250.50"): Türkçe yazım ("1.250,50") da okunur; para üstü ve kişi başı payı bununla karşılaştırılır.
  const amountText = parseAmountInput(values.amount) ?? '';
  const change = cash && values.tendered ? changeDue(values.tendered, amountText) : null;

  function submit(event) {
    event.preventDefault();
    const body = { requestId, method: values.method, amount: values.amount, reference: cash ? null : values.reference };
    const checked = validateWith(posPaymentSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (Number(checked.data.amount) > Number(check.balance)) return setErrors({ amount: t('pos.checkDialogs.maxBalance', { amount: formatMoney(check.balance, check.currency) }) });
    if (cash && values.tendered && change === null) return setErrors({ tendered: t('pos.checkDialogs.tenderedShort') });
    setErrors({});
    pay.mutate(checked.data, { onSuccess: (result) => onDone(result, change) });
  }

  const busy = pay.isPending;
  return (
    <FormDialog id="pos-payment" title={t('pos.checkDialogs.paymentTitle', { amount: formatMoney(check.balance, check.currency) })} busy={busy} onClose={onClose} submitLabel={t('pos.checkDialogs.takePayment')} icon="banknote" onSubmit={submit}>
      <ChoiceChips label={t('banquet.payments.method')} required options={methodOptions} value={values.method} onChange={(method) => setValues((current) => ({ ...current, method }))} disabled={busy} />
      <Input label={t('pos.checkDialogs.amountToTake', { currency: check.currency })} name="pos-pay-amount" inputMode="decimal" value={values.amount} onChange={set('amount')} error={errors.amount} required disabled={busy} />
      {shares.length > 0 && (
        <ChoiceChips
          label={t('banquet.items.perPerson')}
          options={[...new Set(shares)].map((share) => ({ value: share, label: t('pos.checkDialogs.perPerson', { amount: formatMoney(share) }) }))}
          value={shares.includes(amountText) ? amountText : ''}
          onChange={(share) => setValues((current) => ({ ...current, amount: formatAmountInput(share || check.balance, getCurrentLocale()) }))}
          disabled={busy}
        />
      )}
      {cash ? (
        <>
          <Input label={t('pos.checkDialogs.tendered')} name="pos-pay-tendered" inputMode="decimal" value={values.tendered} onChange={set('tendered')} error={errors.tendered} disabled={busy} />
          <ChoiceChips
            label={t('pos.checkDialogs.quickCash')}
            options={cashSuggestions(Number(amountText) > 0 ? amountText : '0').map((value) => ({ value, label: formatMoney(value) }))}
            value={values.tendered}
            onChange={(tendered) => setValues((current) => ({ ...current, tendered }))}
            disabled={busy}
          />
          {change !== null && (
            <p className="rounded-item bg-success-soft px-3 py-2 text-sm font-semibold text-success-ink">
              {t('pos.checkDialogs.change')} <span className="text-lg tabular-nums">{formatMoney(change, check.currency)}</span>
            </p>
          )}
        </>
      ) : (
        <Input label={t('folio.paymentReference.CARD')} name="pos-pay-reference" value={values.reference} onChange={set('reference')} error={errors.reference} required disabled={busy} placeholder={t('pos.checkDialogs.slipPlaceholder')} />
      )}
    </FormDialog>
  );
}

/* ══════════════════ Odaya yaz ══════════════════ */

/**
 * Odaya ya da müşteri hesabına yaz: oda numarası / soyadıyla içerideki misafir, ya da otelde kalmayan müşterinin
 * hesabı seçilir (paket B); tutar varsayılan kalan. Harcamaya kapatılmış oda listede sebebiyle görünür, seçilemez. Folyo vergi kuruşu yüzünden tutar birebir yazılamıyorsa sunucunun önerdiği en
 * yakın tutarlar tek dokunuşla seçilir.
 * @param {{ check: any, onClose: () => void, onDone: (check: any) => void }} props
 */
export function RoomChargeDialog({ check, onClose, onDone }) {
  const t = useT();
  const [requestId] = useState(() => crypto.randomUUID());
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [target, setTarget] = useState('STAY');
  const account = target === 'ACCOUNT';
  const [picked, setPicked] = useState(null);
  const [amount, setAmount] = useState(check.balance);
  const [errors, setErrors] = useState({});
  const [nearest, setNearest] = useState([]);
  const stays = useQuery({
    queryKey: posKeys.inHouse(search),
    queryFn: () => api(withQuery('/pos/in-house', { search })),
    enabled: !account && search.length > 0,
  });
  const accounts = useQuery({
    queryKey: posKeys.accounts(search),
    queryFn: () => api(withQuery('/pos/accounts', { search })),
    enabled: account && search.length > 0,
  });
  const results = account ? accounts : stays;
  /** Oda ve hesap aynı satırla gösterilir. */
  const rows = account
    ? (accounts.data?.accounts ?? []).map((row) => ({ id: row.id, title: row.name, detail: `${row.code} · ${t(`houseAccount.kind.${row.kind}`)}`, blocked: null }))
    : (stays.data?.stays ?? []).map((row) => ({
        id: row.id,
        title: `${t('pos.print.room')} ${row.roomNumber}`,
        name: row.guestName,
        detail: `${row.confirmationCode} · ${t('pos.checkDialogs.checkOut', { date: formatDate(row.checkOut) })}`,
        blocked: row.chargesBlocked,
      }));
  const charge = useMutation({
    mutationFn: (body) => apiPost(`/pos/checks/${check.id}/room-charge`, body),
    onSuccess: onDone,
    onError: (error) => {
      setNearest(error.details?.nearest ?? []);
      onFailure(setErrors)(error);
    },
  });

  function submit(event) {
    event.preventDefault();
    if (!picked) return setErrors({ reservationId: t(account ? 'pos.checkDialogs.pickAccount' : 'pos.checkDialogs.pickRoom') });
    const body = { requestId, ...(account ? { houseAccountId: picked } : { reservationId: picked }), amount };
    const checked = validateWith(posRoomChargeSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (Number(checked.data.amount) > Number(check.balance)) return setErrors({ amount: t('pos.checkDialogs.maxBalance', { amount: formatMoney(check.balance, check.currency) }) });
    setErrors({});
    setNearest([]);
    charge.mutate(checked.data);
  }

  const busy = charge.isPending;
  return (
    <FormDialog id="pos-room-charge" title={t('pos.checkDialogs.roomCharge')} busy={busy} onClose={onClose} submitLabel={t('pos.checkDialogs.postToFolio')} icon="bed" onSubmit={submit} size="md">
      <ChoiceChips
        label={t('pos.checkDialogs.target')}
        options={[
          { value: 'STAY', label: t('pos.checkDialogs.targetRoom') },
          { value: 'ACCOUNT', label: t('pos.checkDialogs.targetAccount') },
        ]}
        value={target}
        onChange={(value) => {
          setTarget(value || 'STAY');
          setPicked(null);
          setSearchText('');
          setErrors({});
        }}
        disabled={busy}
        required
      />
      <Input
        label={t(account ? 'pos.checkDialogs.accountSearch' : 'pos.checkDialogs.roomSearch')}
        name="pos-room-search"
        value={searchText}
        onChange={(event) => {
          setSearchText(event.target.value);
          setPicked(null);
        }}
        disabled={busy}
        placeholder={t(account ? 'pos.checkDialogs.accountSearchPlaceholder' : 'pos.checkDialogs.roomSearchPlaceholder')}
      />
      {search.length > 0 && (
        <div role="radiogroup" aria-label={t(account ? 'pos.checkDialogs.targetAccount' : 'pos.checkDialogs.inHouse')} className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
          {results.isPending && <Spinner className="py-3" />}
          {results.isError && <Alert tone="danger" title={t('pos.checkDialogs.searchFailed')}>{results.error.message}</Alert>}
          {results.isSuccess && rows.length === 0 && (
            <EmptyState
              icon={account ? 'clipboard' : 'bed'}
              title={t(account ? 'pos.checkDialogs.noAccount' : 'pos.checkDialogs.noStay')}
              description={t(account ? 'pos.checkDialogs.noAccountHint' : 'pos.checkDialogs.noStayHint')}
            />
          )}
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              role="radio"
              aria-checked={picked === row.id}
              disabled={busy || Boolean(row.blocked)}
              onClick={() => setPicked(row.id)}
              className={`flex items-center justify-between gap-3 rounded-item border px-3 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-70 ${picked === row.id ? 'border-ink bg-surface-muted' : 'border-line enabled:hover:border-ink'}`}
            >
              <span>
                <strong>{row.title}</strong>
                {row.name ? ` · ${row.name}` : ''}
                {row.blocked && <span className="mt-0.5 block text-xs font-semibold text-warning-ink">{t('pos.checkDialogs.roomBlocked', { reason: row.blocked })}</span>}
              </span>
              <span className="text-xs text-ink-muted">
                {row.detail}
              </span>
            </button>
          ))}
        </div>
      )}
      {(errors.reservationId || errors.houseAccountId) && <p className="text-xs font-semibold text-sec-strong">{errors.reservationId ?? errors.houseAccountId}</p>}
      <Input label={t('banquet.payments.amountLabel', { currency: check.currency })} name="pos-room-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} required disabled={busy} />
      {nearest.length > 0 && (
        <ChoiceChips label={t('pos.checkDialogs.nearest')} options={nearest.map((value) => ({ value, label: t('pos.checkDialogs.postAmount', { amount: formatMoney(value) }) }))} value="" onChange={(value) => value && setAmount(value)} disabled={busy} />
      )}
      {!check.outlet.allowRoomCharge && <Alert tone="warning" title={t('pos.checkDialogs.noRoomCharge')}>{t('pos.checkDialogs.noRoomChargeHint')}</Alert>}
    </FormDialog>
  );
}

/* ══════════════════ Hatalı ödeme ══════════════════ */

/** @param {{ check: any, payment: any, onClose: () => void, onDone: (check: any) => void }} props */
export function PaymentVoidDialog({ check, payment, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const request = useMutation({ mutationFn: (body) => apiPost(`/pos/checks/${check.id}/payments/${payment.id}/void`, body), onSuccess: onDone, onError: onFailure(setErrors) });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(voidPosPaymentSchema, { reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    request.mutate(checked.data);
  }

  return (
    <FormDialog id="pos-payment-void" title={t('pos.checkDialogs.voidTitle')} busy={request.isPending} onClose={onClose} submitLabel={t('banquet.payments.sendApproval')} icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        <strong>
          {methodLabel(payment.method)} {formatMoney(payment.amount, check.currency)}
        </strong>{' '}
        {t('pos.checkDialogs.voidHint')}
      </p>
      <Textarea label={t('purchasing.reason.label')} name="pos-void-reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={request.isPending} />
    </FormDialog>
  );
}

/* ══════════════════ Düzeltme ══════════════════ */

/**
 * İkram / iptal (kalemin bir kısmı) ya da adisyona indirim. Değer politikadaki eşiğe eşit ya
 * da üstündeyse dört göz onaya gider; ekran bunu önceden söyler.
 * @param {{ check: any, kind: 'COMP' | 'VOID' | 'DISCOUNT', line?: any, threshold: string, onClose: () => void, onDone: (check: any) => void }} props
 */
export function AdjustmentDialog({ check, kind, line = null, threshold, onClose, onDone }) {
  const t = useT();
  const [values, setValues] = useState({ quantity: line ? String(Math.min(1, line.freeQuantity)) : '', waste: false, discountMode: 'PCT', discount: '', reason: '' });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const request = useMutation({ mutationFn: (body) => apiPost(`/pos/checks/${check.id}/adjustments`, body), onSuccess: onDone, onError: onFailure(setErrors) });

  const discount = Number(values.discount.replace(',', '.')) || 0;
  const value =
    kind === 'DISCOUNT'
      ? values.discountMode === 'PCT'
        ? (Number(check.totals.subtotal) * discount) / 100
        : Math.min(discount, Number(check.totals.subtotal))
      : Number(line?.unitPrice ?? 0) * (Number(values.quantity) || 0);
  const needsApproval = Number(threshold) > 0 && value >= Number(threshold);

  function submit(event) {
    event.preventDefault();
    const body =
      kind === 'DISCOUNT'
        ? { kind, reason: values.reason, ...(values.discountMode === 'PCT' ? { discountPct: values.discount } : { discountAmount: values.discount }) }
        : { kind, lineId: line.id, quantity: values.quantity, waste: kind === 'VOID' ? values.waste : false, reason: values.reason };
    const checked = validateWith(posAdjustmentSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (line && checked.data.quantity > line.freeQuantity) return setErrors({ quantity: t('pos.checkDialogs.maxQuantity', { count: line.freeQuantity }) });
    setErrors({});
    request.mutate(checked.data);
  }

  const busy = request.isPending;
  const title = line ? `${t(`pos.adjustmentKind.${kind}`)}: ${line.name}` : t('pos.checkDialogs.discountTitle');
  return (
    <FormDialog id="pos-adjustment" title={title} busy={busy} onClose={onClose} submitLabel={needsApproval ? t('banquet.payments.sendApproval') : t('pos.checkDialogs.apply')} icon={kind === 'VOID' ? 'close' : 'check'} variant={kind === 'VOID' ? 'danger' : 'primary'} onSubmit={submit}>
      {line ? (
        <>
          <Input label={t('pos.checkDialogs.quantityLabel', { max: line.freeQuantity })} name="pos-adj-quantity" type="number" min={1} max={line.freeQuantity} value={values.quantity} onChange={set('quantity')} error={errors.quantity} required disabled={busy} />
          {kind === 'VOID' && (
            <Checkbox
              label={t('pos.checkDialogs.waste')}
              hint={t('pos.checkDialogs.wasteHint')}
              checked={values.waste}
              onChange={(event) => setValues((current) => ({ ...current, waste: event.target.checked }))}
              disabled={busy}
            />
          )}
        </>
      ) : (
        <>
          <ChoiceChips
            label={t('pos.checkDialogs.discountType')}
            required
            options={[
              { value: 'PCT', label: t('pos.checkDialogs.percent') },
              { value: 'AMOUNT', label: t('banquet.payments.amountLabel', { currency: check.currency }) },
            ]}
            value={values.discountMode}
            onChange={(discountMode) => setValues((current) => ({ ...current, discountMode }))}
            disabled={busy}
          />
          <Input
            label={values.discountMode === 'PCT' ? t('pos.checkDialogs.discountPct') : t('pos.checkDialogs.discountAmount', { currency: check.currency })}
            name="pos-adj-discount"
            inputMode="decimal"
            value={values.discount}
            onChange={set('discount')}
            error={errors.discountPct ?? errors.discountAmount}
            required
            disabled={busy}
          />
          {check.totals.discountTotal !== '0.00' && <p className="text-xs text-ink-muted">{t('pos.checkDialogs.replacesDiscount', { amount: formatMoney(check.totals.discountTotal, check.currency) })}</p>}
        </>
      )}
      <ChoiceChips label={t('pos.checkDialogs.presetReason')} options={ADJUSTMENT_REASONS[kind].map((key) => t(`pos.checkDialogs.reason.${kind}.${key}`)).map((reason) => ({ value: reason, label: reason }))} value={values.reason} onChange={(reason) => setValues((current) => ({ ...current, reason }))} disabled={busy} />
      <Textarea label={t('purchasing.reason.label')} name="pos-adj-reason" rows={2} value={values.reason} onChange={set('reason')} error={errors.reason} required disabled={busy} />
      <p className={`rounded-item px-3 py-2 text-sm ${needsApproval ? 'bg-warning-soft font-semibold text-warning-ink' : 'bg-surface-muted text-ink-soft'}`}>
        {t('pos.checkDialogs.value', { amount: formatMoney(value.toFixed(2), check.currency) })}
        {needsApproval ? t('pos.checkDialogs.needsApproval', { threshold: formatMoney(threshold, check.currency) }) : t('pos.checkDialogs.immediate')}
      </p>
    </FormDialog>
  );
}

/* ══════════════════ Yeniden açma, düzeltme ══════════════════ */

/** @param {{ check: any, onClose: () => void, onDone: (check: any) => void }} props */
export function ReopenDialog({ check, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const reopen = useMutation({ mutationFn: (body) => apiPost(`/pos/checks/${check.id}/reopen`, body), onSuccess: onDone, onError: onFailure(setErrors) });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(reopenPosCheckSchema, { reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    reopen.mutate(checked.data);
  }

  return (
    <FormDialog id="pos-reopen" title={t('pos.checkDialogs.reopenTitle')} busy={reopen.isPending} onClose={onClose} submitLabel={t('banquet.menu.reopen')} icon="rotateCcw" onSubmit={submit}>
      <p className="text-sm text-ink-soft">
        {t('pos.checkDialogs.reopenHint')}
      </p>
      <Textarea label={t('purchasing.reason.label')} name="pos-reopen-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} required disabled={reopen.isPending} />
    </FormDialog>
  );
}

/** Kişi sayısı ve not (sürüm damgasıyla). @param {{ check: any, onClose: () => void, onDone: (check: any) => void }} props */
export function EditCheckDialog({ check, onClose, onDone }) {
  const t = useT();
  const [values, setValues] = useState({ covers: String(check.covers), note: check.note ?? '' });
  const [errors, setErrors] = useState({});
  const save = useMutation({ mutationFn: (body) => apiPut(`/pos/checks/${check.id}`, body), onSuccess: onDone, onError: onFailure(setErrors) });

  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: check.updatedAt, covers: values.covers, note: values.note };
    const checked = validateWith(updatePosCheckSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }

  return (
    <FormDialog id="pos-edit-check" title={t('pos.checkDialogs.editTitle')} busy={save.isPending} onClose={onClose} submitLabel={t('common.save')} onSubmit={submit}>
      <Input label={t('banquet.courses.guests')} name="pos-edit-covers" type="number" min={1} value={values.covers} onChange={(event) => setValues((current) => ({ ...current, covers: event.target.value }))} error={errors.covers} required disabled={save.isPending} />
      <Input label={t('kitchen.editor.colNote')} name="pos-edit-note" value={values.note} onChange={(event) => setValues((current) => ({ ...current, note: event.target.value }))} error={errors.note} disabled={save.isPending} />
    </FormDialog>
  );
}
