import { Alert, Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

/**
 * Konaklama değişince fiyat kararı: **anlaşılanı koru** (yalnızca eklenen
 * geceler güncel fiyatla), **yeniden hesapla** (sistem ya da acente kontratı)
 * ya da yetkiliyse **elle**. Elle fiyatlı rezervasyonda konaklama değişirse
 * sunucu karar ister (422 `PRICE_DECISION_REQUIRED`) — o zaman uyarı görünür
 * ve "koru" seçeneği anlamını yitirir (`allowKeep=false`).
 *
 * Rezervasyon düzenleme penceresi ve oda planındaki sürükle-bırak tarih
 * değişikliği aynı alanı kullanır: kural tek yerde anlatılır.
 *
 * @param {{
 *   priceMode: 'KEEP' | 'CALCULATED' | 'MANUAL' | null,
 *   onModeChange: (mode: 'KEEP' | 'CALCULATED' | 'MANUAL') => void,
 *   manual: { total: string, note: string },
 *   onManualChange: (manual: { total: string, note: string }) => void,
 *   currency: string,
 *   errors: Record<string, string | undefined>,
 *   disabled: boolean,
 *   decisionRequired: boolean,
 *   canOverridePrice: boolean,
 *   inHouse: boolean,
 *   agency: { name: string } | null,
 *   sourceChanged?: boolean,
 *   allowKeep?: boolean,
 * }} props `sourceChanged`: acente ya da (acentede) pansiyon değişti — "koru" ipucu değişir.
 */
export function PriceDecisionFields({
  priceMode,
  onModeChange,
  manual,
  onManualChange,
  currency,
  errors,
  disabled,
  decisionRequired,
  canOverridePrice,
  inHouse,
  agency,
  sourceChanged = false,
  allowKeep = true,
}) {
  const t = useT();
  const recalcHint = inHouse
    ? t('reservations.edit.recalcInHouseHint')
    : agency
      ? t('reservations.edit.recalcContractHint', { agency: agency.name })
      : t('reservations.edit.recalcSystemHint');
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-bold text-ink">{t('reservations.detail.priceCard')}</legend>
      {decisionRequired && (
        <Alert tone="warning" title={t('reservations.edit.decisionTitle')}>
          {t('reservations.edit.decisionText')}
        </Alert>
      )}
      {allowKeep && (
        <PriceOption
          checked={priceMode === 'KEEP'}
          onChange={() => onModeChange('KEEP')}
          disabled={disabled}
          label={t('reservations.edit.keepPrice')}
          hint={sourceChanged ? t('reservations.edit.keepPriceAgencyHint') : t('reservations.edit.keepPriceHint')}
        />
      )}
      <PriceOption
        checked={priceMode === 'CALCULATED'}
        onChange={() => onModeChange('CALCULATED')}
        disabled={disabled}
        label={agency ? t('reservations.edit.recalcContract') : t('reservations.edit.recalcSystem')}
        hint={recalcHint}
      />
      {canOverridePrice && (
        <PriceOption
          checked={priceMode === 'MANUAL'}
          onChange={() => onModeChange('MANUAL')}
          disabled={disabled}
          label={t('reservations.edit.manualPrice')}
          hint={t('reservations.edit.manualPriceHint')}
        />
      )}
      {priceMode === 'MANUAL' && (
        <div className="flex flex-wrap gap-3 pl-6">
          <Input
            label={t('reservations.form.totalWithCurrency', { currency })}
            inputMode="decimal"
            value={manual.total}
            onChange={(event) => onManualChange({ ...manual, total: event.target.value })}
            error={errors['price.total']}
            disabled={disabled}
            className="w-40"
          />
          <Input
            label={t('reservations.form.justification')}
            value={manual.note}
            onChange={(event) => onManualChange({ ...manual, note: event.target.value })}
            error={errors['price.note']}
            disabled={disabled}
            className="w-full sm:w-72"
          />
        </div>
      )}
    </fieldset>
  );
}

/**
 * Fiyat kararından gövdeye yazılacak alan (`KEEP` → alan yok).
 * @param {'KEEP' | 'CALCULATED' | 'MANUAL' | null} priceMode @param {{ total: string, note: string }} manual
 */
export function priceBody(priceMode, manual) {
  if (priceMode === 'CALCULATED') return { price: { mode: 'CALCULATED' } };
  if (priceMode === 'MANUAL') return { price: { mode: 'MANUAL', total: manual.total, note: manual.note } };
  return {};
}

/** @param {{ checked: boolean, onChange: () => void, disabled: boolean, label: string, hint: string }} props */
function PriceOption({ checked, onChange, disabled, label, hint }) {
  return (
    <label className={`flex cursor-pointer items-start gap-2 rounded-item border p-2.5 ${checked ? 'border-ink' : 'border-line'}`}>
      <input type="radio" name="price-mode" className="mt-1" checked={checked} onChange={onChange} disabled={disabled} />
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-ink">{label}</span>
        <span className="text-xs text-ink-muted">{hint}</span>
      </span>
    </label>
  );
}
