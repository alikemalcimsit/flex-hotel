import { useState } from 'react';
import { FOLIO_DISCOUNT_CATEGORIES, loyaltyRedeemSchema, pointsValue } from '@hotelos/hotel-contracts';
import { Input, Select } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { folioKeys } from '../../lib/folios.js';
import { formatMoney } from '../../lib/format.js';
import { pointsText } from '../../lib/loyalty.js';
import { newRequestId } from '../../lib/reservations.js';
import { LoyaltyFormDialog, useLoyaltySubmit } from './LoyaltyFormDialog.jsx';

/**
 * Puan kullan (modül 56, `loyalty.redeem`): konaklamanın açık folyosuna puan × puan değeri tutarında indirim kalemi.
 * İstek kimliği pencere açılırken üretilir: çift tıklama / yeniden deneme ikinci indirim yazmaz.
 * @param {{
 *   reservationId: string, folio: { id: string, window: number, chargesTotal: string, maxPoints: number, maxAmount: string },
 *   program: { pointValue: string, minRedeemPoints: number, maxRedeemPct: number }, balance: number, currency: string, onClose: () => void,
 * }} props
 */
export function RedeemDialog({ reservationId, folio, program, balance, currency, onClose }) {
  const t = useT();
  const categoryOptions = FOLIO_DISCOUNT_CATEGORIES.map((value) => ({ value, label: t(`folio.itemType.${value}`, value) }));
  const [requestId] = useState(newRequestId);
  const [values, setValues] = useState({ points: String(folio.maxPoints), category: 'ROOM' });
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const points = Math.trunc(Number(values.points.replace(/\D/g, ''))) || 0;
  const tooMany = points > folio.maxPoints;
  const tooFew = points > 0 && points < program.minRedeemPoints;
  const { submit, errors, serverError, busy } = useLoyaltySubmit({
    schema: loyaltyRedeemSchema,
    request: (body) => apiPost(`/loyalty/reservations/${reservationId}/redeem`, body),
    success: (result) =>
      result.created === false
        ? t('loyalty.redeem.alreadyDone')
        : t('loyalty.redeem.done', { points: pointsText(points), amount: formatMoney(pointsValue(points, program.pointValue), currency) }),
    invalidate: [folioKeys.all],
    onClose,
  });
  const pointsError = errors.points ?? (tooMany ? t('loyalty.redeem.tooMany', { points: pointsText(folio.maxPoints) }) : tooFew ? t('loyalty.redeem.tooFew', { points: pointsText(program.minRedeemPoints) }) : undefined);

  return (
    <LoyaltyFormDialog title={t('loyalty.redeem.title', { window: folio.window })} formId="loyalty-redeem-form" busy={busy} onClose={onClose} submitLabel={t('loyalty.redeem.submit')} submitIcon="star" serverError={serverError} submitDisabled={points <= 0 || tooMany || tooFew}>
      <form
        id="loyalty-redeem-form"
        noValidate
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit({ requestId, points, category: values.category, folioId: folio.id });
        }}
      >
        <Input label={t('loyalty.redeem.points')} name="loyalty-redeem-points" inputMode="numeric" value={values.points} onChange={set('points')} error={pointsError} disabled={busy} />
        <Select label={t('loyalty.redeem.category')} name="loyalty-redeem-category" options={categoryOptions} value={values.category} onChange={set('category')} error={errors.category} disabled={busy} />
        <p className="rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft sm:col-span-2">
          {t('loyalty.redeem.discount')} <span className="font-bold tabular-nums text-ink">{formatMoney(pointsValue(points, program.pointValue), currency)}</span>
        </p>
        <p className="text-xs text-ink-muted sm:col-span-2">
          {t('loyalty.redeem.hint', {
            balance: pointsText(balance),
            spend: formatMoney(folio.chargesTotal, currency),
            pct: program.maxRedeemPct,
            maxPoints: pointsText(folio.maxPoints),
            maxAmount: formatMoney(folio.maxAmount, currency),
            minPoints: pointsText(program.minRedeemPoints),
          })}
        </p>
      </form>
    </LoyaltyFormDialog>
  );
}
