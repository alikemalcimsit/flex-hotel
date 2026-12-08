import { useState } from 'react';
import { gatewayRefundSchema } from '@hotelos/hotel-contracts';
import { Alert, Input, Textarea } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { formatAmountInput, parseAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';
import { newRequestId } from '../../lib/reservations.js';
import { toastSuccess } from '../../store/toast.js';
import { GatewayFormDialog, useGatewaySubmit } from './GatewayFormDialog.jsx';

/**
 * Karta iade isteği (modül 50, `payment.refund`): tutar en çok iade edilebilir kadar, gerekçe zorunlu. İstek onaya gider;
 * onaylanınca sağlayıcıdan iade edilir ve folyoya eksi sanal POS ödemesi yazılır. İstek kimliği pencere açılırken üretilir.
 * @param {{ link: { id: string, currency: string }, refundable: string, onClose: () => void }} props
 */
export function RefundDialog({ link, refundable, onClose }) {
  const t = useT();
  const [requestId] = useState(newRequestId);
  const [values, setValues] = useState({ amount: formatAmountInput(refundable, getCurrentLocale()), reason: '' });
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const tooMuch = Number(parseAmountInput(values.amount)) > Number(refundable);
  const { submit, errors, serverError, busy } = useGatewaySubmit({
    schema: gatewayRefundSchema,
    request: (body) => apiPost(`/payment-gateway/links/${link.id}/refund`, body),
    onSuccess: () => {
      toastSuccess(t('paymentGateway.refund.sent'));
      onClose();
    },
  });

  return (
    <GatewayFormDialog title={t('paymentGateway.link.refund')} formId="pg-refund-form" busy={busy} onClose={onClose} submitLabel={t('paymentGateway.refund.submit')} submitIcon="rotateCcw" serverError={serverError} submitDisabled={tooMuch}>
      <form
        id="pg-refund-form"
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit({ requestId, amount: values.amount, reason: values.reason });
        }}
      >
        <Alert tone="info">{t('paymentGateway.refund.info')}</Alert>
        <Input
          label={t('paymentGateway.refund.amount')}
          name="pg-refund-amount"
          inputMode="decimal"
          value={values.amount}
          onChange={set('amount')}
          error={errors.amount ?? (tooMuch ? t('paymentGateway.refund.max', { amount: formatMoney(refundable, link.currency) }) : undefined)}
          disabled={busy}
        />
        <p className="text-xs text-ink-muted">{t('paymentGateway.refund.maxHint', { amount: formatMoney(refundable, link.currency) })}</p>
        <Textarea label={t('paymentGateway.col.reason')} name="pg-refund-reason" rows={2} placeholder={t('paymentGateway.refund.reasonPlaceholder')} value={values.reason} onChange={set('reason')} error={errors.reason} disabled={busy} />
      </form>
    </GatewayFormDialog>
  );
}
