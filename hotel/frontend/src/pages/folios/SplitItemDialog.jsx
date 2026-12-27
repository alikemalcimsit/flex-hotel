import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { FOLIO_PAYER_NAME_MAX, splitItemSchema, splitItemTotals } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { newRequestId } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { FolioPicker } from './FolioMoveDialogs.jsx';

/** Sık bölünen paylar: yarısı, üçte biri, dörtte biri. */
const QUICK_PERCENTS = Object.freeze(['50', '33.33', '25']);
const NEW_FOLIO = 'new';
const OTHER = 'other';

/**
 * Tek harcamayı böl (paket B): "yemeğin yarısını arkadaşım ödeyecek". Pay yüzde ya da tutarla ayrılır ve yeni
 * folyoya, konaklamanın başka folyosuna ya da başka bir misafirin folyosuna geçer. İki parçanın tutarı gönderilmeden
 * önce gösterilir (sunucuyla aynı kural); vergisi sunucuda orantılı bölünür.
 *
 * @param {{ folio: object, item: any, siblings: object[], onClose: () => void, onDone: () => void }} props
 */
export function SplitItemDialog({ folio, item, siblings, onClose, onDone }) {
  const t = useT();
  const [requestId] = useState(newRequestId);
  const own = siblings.filter((row) => row.id !== folio.id && row.status === 'OPEN');
  const [mode, setMode] = useState('PERCENT');
  const [percent, setPercent] = useState('50');
  const [amount, setAmount] = useState('');
  const [target, setTarget] = useState(own[0]?.id ?? NEW_FOLIO);
  const [other, setOther] = useState([]);
  const [payerName, setPayerName] = useState('');
  const [errors, setErrors] = useState({});

  const body = {
    requestId,
    share: mode === 'PERCENT' ? { mode, percent } : { mode, amount },
    targetFolioId: target === NEW_FOLIO ? null : target === OTHER ? (other[0] ?? null) : target,
    newFolio: target === NEW_FOLIO,
    payerName: target === NEW_FOLIO ? payerName : null,
  };
  const parsed = splitItemSchema.safeParse(body);
  const parts = parsed.success ? splitItemTotals(item.total, parsed.data.share) : null;

  const mutation = useMutation({
    mutationFn: (payload) => apiPost(`/folios/${folio.id}/items/${item.id}/split`, payload),
    onSuccess: () => {
      toastSuccess(t('folio.itemSplit.done', { amount: formatMoney(parts?.part ?? '0', folio.currency) }));
      onDone();
      onClose();
    },
    onError: (error) => setErrors({ form: error.message }),
  });
  const busy = mutation.isPending;

  function submit(event) {
    event.preventDefault();
    const result = validateWith(splitItemSchema, body);
    if (!result.ok) {
      setErrors({ form: Object.values(result.errors)[0] });
      return;
    }
    if (parts?.error) {
      setErrors({ form: parts.error });
      return;
    }
    if (target === OTHER && other.length === 0) {
      setErrors({ form: t('folio.itemSplit.pickFolio') });
      return;
    }
    setErrors({});
    mutation.mutate(body);
  }

  return (
    <Modal
      open
      size="md"
      title={t('folio.itemSplit.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="split-item-form" icon="layers" disabled={busy}>
            {busy ? t('common.saving') : t('folio.itemSplit.submit')}
          </Button>
        </>
      }
    >
      <form id="split-item-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {errors.form && <Alert tone="danger" title={t('folio.itemSplit.failed')}>{errors.form}</Alert>}
        <p className="flex items-baseline justify-between gap-3 rounded-item bg-surface-muted px-4 py-3 text-sm">
          <span className="font-semibold text-ink">{item.description}</span>
          <span className="font-bold tabular-nums">{formatMoney(item.total, folio.currency)}</span>
        </p>

        <ChoiceChips
          label={t('folio.itemSplit.mode')}
          options={[{ value: 'PERCENT', label: t('folio.itemSplit.percent') }, { value: 'AMOUNT', label: t('folio.itemSplit.amount') }]}
          value={mode}
          onChange={setMode}
          disabled={busy}
          required
        />
        {mode === 'PERCENT' ? (
          <div className="flex flex-wrap items-end gap-3">
            <Input label={t('folio.itemSplit.percentLabel')} inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value)} disabled={busy} className="w-28" autoFocus />
            <ChoiceChips
              label={t('folio.itemSplit.quick')}
              options={QUICK_PERCENTS.map((value) => ({ value, label: t(`folio.itemSplit.quickPercent.${value.split('.')[0]}`) }))}
              value={percent}
              onChange={(value) => value && setPercent(value)}
              disabled={busy}
              className="pb-1.5"
              required
            />
          </div>
        ) : (
          <Input label={t('folio.itemSplit.amountLabel', { currency: folio.currency })} inputMode="decimal" placeholder={t('folio.payment.amountPlaceholder')} value={amount} onChange={(event) => setAmount(event.target.value)} disabled={busy} autoFocus />
        )}

        <Select
          label={t('folio.itemSplit.target')}
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          options={[
            ...own.map((row) => ({ value: row.id, label: t('folio.transfer.targetOption', { name: row.name, balance: formatMoney(row.balance, row.currency) }) })),
            { value: NEW_FOLIO, label: t('folio.itemSplit.newFolio') },
            { value: OTHER, label: t('folio.itemSplit.otherFolio') },
          ]}
          disabled={busy}
        />
        {target === NEW_FOLIO && (
          <Input label={t('folio.split.payer')} placeholder={t('folio.split.payerPlaceholder')} maxLength={FOLIO_PAYER_NAME_MAX} value={payerName} onChange={(event) => setPayerName(event.target.value)} disabled={busy} />
        )}
        {target === OTHER && <FolioPicker excludeIds={[folio.id]} selected={other} onChange={(ids) => setOther(ids)} disabled={busy} />}

        {parts && !parts.error && (
          <dl className="grid grid-cols-2 gap-y-1 rounded-item bg-surface-muted px-4 py-3 text-sm">
            <dt className="text-ink-muted">{t('folio.itemSplit.moves')}</dt>
            <dd className="text-right font-bold tabular-nums">{formatMoney(parts.part, folio.currency)}</dd>
            <dt className="text-ink-muted">{t('folio.itemSplit.stays')}</dt>
            <dd className="text-right font-bold tabular-nums">{formatMoney(parts.rest, folio.currency)}</dd>
          </dl>
        )}
        {parts?.error && <p className="text-xs text-warning-ink">{parts.error}</p>}
      </form>
    </Modal>
  );
}
