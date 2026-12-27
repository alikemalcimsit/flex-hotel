import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { PAYMENT_NOTE_MAX, PAYMENT_REFERENCE_MAX, paidOutSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { absolute } from '../../lib/payments.js';
import { newRequestId } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/** Sık ödenenler; metin `folio.paidOut.quick.<anahtar>` sözlükte. */
const QUICK_NOTES = Object.freeze(['taxi', 'flowers', 'pharmacy', 'ticket']);

/**
 * Misafir adına ödeme (paket B): taksi, çiçekçi, eczane… Para kasadan nakit çıkar, misafirin hesabına borç yazılır;
 * otelin geliri değildir, vergi hesaplanmaz.
 * @param {{ folio: object, onClose: () => void, onDone: () => void }} props
 */
export function PaidOutDialog({ folio, onClose, onDone }) {
  const t = useT();
  const [requestId] = useState(newRequestId);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/payments/folios/${folio.id}/paid-out`, body),
    onSuccess: (result) => {
      toastSuccess(
        !result.created
          ? t('folio.payment.duplicate')
          : result.payment.status === 'PENDING'
            ? t('folio.paidOut.sentForApproval')
            : t('folio.paidOut.done', { amount: formatMoney(absolute(result.payment.folioAmount), folio.currency) }),
      );
      onDone();
      onClose();
    },
    onError: (error) => {
      setFailure(error.message);
      if (error.fields) setErrors(error.fields);
    },
  });
  const busy = mutation.isPending;

  function submit(event) {
    event.preventDefault();
    setFailure('');
    const body = { requestId, amount, note, reference: reference || null };
    const result = validateWith(paidOutSchema, body);
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) mutation.mutate(body);
  }

  return (
    <Modal
      open
      size="sm"
      title={t('folio.paidOut.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="paid-out-form" icon="banknote" disabled={busy}>{busy ? t('common.saving') : t('folio.paidOut.submit')}</Button>
        </>
      }
    >
      <form id="paid-out-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure && <Alert tone="danger" title={t('common.notSaved')}>{failure}</Alert>}
        <p className="text-sm text-ink-soft">{t('folio.paidOut.hint', { folio: folio.name })}</p>
        <ChoiceChips
          label={t('folio.paidOut.quick')}
          options={QUICK_NOTES.map((key) => t(`folio.paidOut.quick.${key}`)).map((value) => ({ value, label: value }))}
          value={note}
          onChange={setNote}
          disabled={busy}
        />
        <Input label={t('folio.paidOut.note')} value={note} maxLength={PAYMENT_NOTE_MAX} onChange={(event) => setNote(event.target.value)} error={errors.note} disabled={busy} required />
        <Input label={t('folio.paidOut.amount', { currency: folio.currency })} inputMode="decimal" placeholder={t('folio.payment.amountPlaceholder')} value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} disabled={busy} required />
        <Input label={t('folio.paidOut.reference')} value={reference} maxLength={PAYMENT_REFERENCE_MAX} onChange={(event) => setReference(event.target.value)} error={errors.reference} disabled={busy} />
      </form>
    </Modal>
  );
}
