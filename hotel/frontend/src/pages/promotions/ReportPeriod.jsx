import { MAX_PROMOTION_REPORT_DAYS, PROMOTION_REPORT_BASES } from '@hotelos/hotel-contracts';
import { Alert, Input, Select } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';

/**
 * Rapor dönemi geçerli mi (bitiş ≥ başlangıç, en fazla `MAX_PROMOTION_REPORT_DAYS` gün)?
 * @param {{ from: string, to: string }} period
 */
export function periodIssue(period) {
  if (!period.from || !period.to) return tNow('promotions.period.missing');
  if (period.to < period.from) return tNow('promotions.period.reversed');
  const days = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1;
  if (days > MAX_PROMOTION_REPORT_DAYS) return tNow('promotions.period.tooLong', { days: MAX_PROMOTION_REPORT_DAYS });
  return null;
}

/**
 * Kullanım raporunun dönemi ve esası (satış günü / giriş günü). İki uç dahil.
 *
 * @param {{ period: { from: string, to: string, basis: string }, onChange: (period: { from: string, to: string, basis: string }) => void, idPrefix: string }} props
 */
export function ReportPeriod({ period, onChange, idPrefix }) {
  const t = useT();
  const issue = periodIssue(period);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <Input label={t('promotions.period.from')} name={`${idPrefix}-from`} type="date" value={period.from} max={period.to || undefined} onChange={(event) => onChange({ ...period, from: event.target.value })} className="w-full sm:w-44" />
        <Input label={t('promotions.period.to')} name={`${idPrefix}-to`} type="date" value={period.to} min={period.from || undefined} onChange={(event) => onChange({ ...period, to: event.target.value })} className="w-full sm:w-44" />
        <Select label={t('promotions.period.basis')} name={`${idPrefix}-basis`} value={period.basis} onChange={(event) => onChange({ ...period, basis: event.target.value })} options={PROMOTION_REPORT_BASES.map((value) => ({ value, label: t(`promotions.basis.${value}`) }))} className="w-full sm:w-56" />
      </div>
      {issue && <Alert tone="warning" title={t('promotions.period.invalid')}>{issue}</Alert>}
      <p className="text-xs text-ink-muted">
        {period.basis === 'STAY'
          ? t('promotions.period.stayHint')
          : t('promotions.period.bookedHint')}{' '}
        {t('promotions.period.footnote')}
      </p>
    </div>
  );
}

/** @param {{ label: string, value: string, hint?: string }} props */
export function Figure({ label, value, hint }) {
  return (
    <div className="rounded-card bg-surface p-4 shadow-soft sm:p-5">
      <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</p>
      <p className="mt-1 break-words text-xl font-bold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}
