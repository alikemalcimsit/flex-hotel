import { useState } from 'react';
import { cancelAssetCountSchema, closeAssetCountSchema } from '@hotelos/hotel-contracts';
import { Alert, Checkbox, Textarea } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { useAssetCountAction } from '../../lib/assetQueries.js';
import { validateWith } from '../../lib/validate.js';
import { AssetDialog } from './AssetFields.jsx';

/**
 * Sayımın kapanış ve iptal diyalogları (modül 46). Kapanışta başka yerde bulunanlar istenirse bulunduğu yere taşınır
 * (her biri karta "yeri değişti" olarak yazılır); eksikler listede kalır — elden çıkarma ayrı ve yetkili işlemdir.
 */

/** @param {{ count: any, onClose: () => void }} props */
export function CloseAssetCountDialog({ count, onClose }) {
  const t = useT();
  const [applyTransfers, setApplyTransfers] = useState(true);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const action = useAssetCountAction(count.id, { onDone: onClose });
  const movable = count.totals.misplaced + count.totals.extra;

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(closeAssetCountSchema, { expectedUpdatedAt: count.updatedAt, applyTransfers, note: note || null });
    if (!checked.ok) return setErrors(checked.errors);
    action.mutate({ path: 'close', body: checked.data, message: t('assets.countClose.done', { number: count.number }) }, { onError: (error) => setErrors(error.fields ?? {}) });
  }

  return (
    <AssetDialog id="asset-count-close" title={t('assets.countClose.title', { number: count.number })} busy={action.isPending} onClose={onClose} submitLabel={t('common.close')} icon="checkCheck" onSubmit={submit}>
      <dl className="grid grid-cols-2 gap-2 rounded-card bg-surface-muted p-3 text-sm">
        <dt className="text-ink-muted">{t('assets.count.expected')}</dt>
        <dd className="text-right tabular-nums">{count.totals.expected}</dd>
        <dt className="text-ink-muted">{t('assets.countItemState.FOUND')}</dt>
        <dd className="text-right tabular-nums">{count.totals.found}</dd>
        <dt className="text-ink-muted">{t('assets.countItemState.MISPLACED')}</dt>
        <dd className="text-right tabular-nums">{count.totals.misplaced}</dd>
        <dt className="text-ink-muted">{t('assets.countClose.extra')}</dt>
        <dd className="text-right tabular-nums">{count.totals.extra}</dd>
        <dt className="font-semibold">{t('assets.countItemState.MISSING')}</dt>
        <dd className={`text-right font-semibold tabular-nums ${count.totals.missing ? 'text-danger-ink' : ''}`}>{count.totals.missing}</dd>
      </dl>
      {movable > 0 && (
        <Checkbox
          label={t('assets.countClose.applyTransfers', { count: movable })}
          checked={applyTransfers}
          onChange={(event) => setApplyTransfers(event.target.checked)}
          disabled={action.isPending}
        />
      )}
      {count.totals.missing > 0 && (
        <Alert tone="warning" title={t('assets.countClose.missingTitle', { count: count.totals.missing })}>
          {t('assets.countClose.missingHint')}
        </Alert>
      )}
      <Textarea label={t('assets.field.noteOptional')} name="asset-count-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} disabled={action.isPending} />
    </AssetDialog>
  );
}

/** @param {{ count: any, onClose: () => void }} props */
export function CancelAssetCountDialog({ count, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const action = useAssetCountAction(count.id, { onDone: onClose });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(cancelAssetCountSchema, { expectedUpdatedAt: count.updatedAt, reason });
    if (!checked.ok) return setErrors(checked.errors);
    action.mutate({ path: 'cancel', body: checked.data, message: t('assets.countCancel.done', { number: count.number }) }, { onError: (error) => setErrors(error.fields ?? {}) });
  }

  return (
    <AssetDialog id="asset-count-cancel" title={t('assets.countCancel.title', { number: count.number })} busy={action.isPending} onClose={onClose} submitLabel={t('assets.countCancel.submit')} icon="close" variant="danger" onSubmit={submit}>
      <p className="text-sm text-ink-soft">{t('assets.countCancel.hint')}</p>
      <Textarea label={t('assets.countCancel.reason')} name="asset-count-cancel-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} disabled={action.isPending} />
    </AssetDialog>
  );
}
