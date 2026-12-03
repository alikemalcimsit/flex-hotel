import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { loyaltyAdjustSchema } from '@hotelos/hotel-contracts';
import { Input, Textarea } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { loyaltyKeys, pointsText } from '../../lib/loyalty.js';
import { LoyaltyFormDialog, useLoyaltySubmit } from './LoyaltyFormDialog.jsx';

/**
 * Elle puan düzeltmesi (modül 56, `loyalty.manage`): artı yeni puan lotu açar, eksi en eski puandan düşer.
 * Gerekçe zorunlu; hareketlerde "Elle düzeltme" olarak görünür.
 * @param {{ account: { id: string, number: string, balance: number }, onClose: () => void }} props
 */
export function AdjustDialog({ account, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ points: '', reason: '' });
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const { submit, errors, serverError, busy } = useLoyaltySubmit({
    schema: loyaltyAdjustSchema,
    request: (body) => apiPost(`/loyalty/accounts/${account.id}/adjust`, body),
    success: (result) => t('loyalty.adjust.saved', { points: pointsText(result.account.balance) }),
    onSuccess: (result) => queryClient.setQueryData(loyaltyKeys.account(account.id), result),
    onClose,
  });
  return (
    <LoyaltyFormDialog title={t('loyalty.adjust.title', { number: account.number })} formId="loyalty-adjust-form" busy={busy} onClose={onClose} submitLabel={t('loyalty.adjust.save')} serverError={serverError}>
      <form
        id="loyalty-adjust-form"
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit({ points: values.points.trim().replace('−', '-'), reason: values.reason });
        }}
      >
        <Input label={t('loyalty.adjust.points')} name="loyalty-adjust-points" inputMode="numeric" placeholder={t('loyalty.adjust.pointsPlaceholder')} value={values.points} onChange={set('points')} error={errors.points} disabled={busy} />
        <Textarea label={t('loyalty.adjust.reason')} name="loyalty-adjust-reason" rows={2} placeholder={t('loyalty.adjust.reasonPlaceholder')} value={values.reason} onChange={set('reason')} error={errors.reason} disabled={busy} />
        <p className="text-xs text-ink-muted">{t('loyalty.adjust.hint', { points: pointsText(account.balance) })}</p>
      </form>
    </LoyaltyFormDialog>
  );
}
