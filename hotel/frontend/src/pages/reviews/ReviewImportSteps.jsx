import { useState } from 'react';
import { REVIEW_IMPORT_FIELDS } from '@hotelos/hotel-contracts';
import { Badge, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { tNow } from '../../i18n/translate.js';
import { sampleValues } from '../../lib/dataImport.js';
import { formatDate } from '../../lib/format.js';

/** Yorum yükleme sihirbazının (modül 54) parçaları: sütun eşleştirme ve önizleme / sonuç tablosu. */

const STATUS = Object.freeze({ OK: { tone: 'success', key: 'reviews.steps.ready' }, SKIP: { tone: 'warning', key: 'reviews.steps.exists' }, ERROR: { tone: 'danger', key: 'reviews.steps.error' } });
const FILTERS = [
  { value: 'ALL', key: 'reviews.steps.all' },
  { value: 'ERROR', key: 'reviews.steps.error' },
  { value: 'SKIP', key: 'reviews.steps.exists' },
  { value: 'OK', key: 'reviews.steps.ready' },
];
/** Tabloda en fazla satır (sayılar ayrıca). */
const MAX_RESULT_ROWS = 300;
const TH = 'px-3 py-2 text-left font-semibold';

/**
 * Alan → dosya sütunu (başlıklardan önerilir, elle değişir); yanında dosyadan örnekler.
 * @param {{ headers: string[], rows: unknown[][], mapping: Record<string, number | null>, onChange: (mapping: Record<string, number | null>) => void, disabled?: boolean }} props
 */
export function ReviewMappingTable({ headers, rows, mapping, onChange, disabled = false }) {
  const t = useT();
  const options = [{ value: '', label: t('reviews.steps.noMapping') }, ...headers.map((header, index) => ({ value: String(index), label: header }))];
  return (
    <div className="max-h-[22rem] overflow-auto rounded-card border border-line">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th scope="col" className={TH}>{t('reviews.steps.field')}</th>
            <th scope="col" className={TH}>{t('reviews.steps.column')}</th>
            <th scope="col" className={TH}>{t('reviews.steps.sample')}</th>
          </tr>
        </thead>
        <tbody>
          {REVIEW_IMPORT_FIELDS.map((field) => {
            const index = mapping[field.key];
            const samples = sampleValues(rows, index, 2);
            return (
              <tr key={field.key} className="border-t border-line align-top">
                <th scope="row" className="px-3 py-2 text-left font-semibold">
                  {t(`reviews.importField.${field.key}`, field.label)}
                  {field.required && <span className="ml-1 text-sec-strong">*</span>}
                  {field.hint && <span className="block text-xs font-normal text-ink-muted">{t(`reviews.importHint.${field.key}`, field.hint)}</span>}
                </th>
                <td className="px-3 py-2">
                  <Select
                    compact
                    name={`review-map-${field.key}`}
                    aria-label={t('reviews.steps.columnLabel', { field: t(`reviews.importField.${field.key}`, field.label) })}
                    value={index === null || index === undefined ? '' : String(index)}
                    options={options}
                    disabled={disabled}
                    onChange={(event) => onChange({ ...mapping, [field.key]: event.target.value === '' ? null : Number(event.target.value) })}
                    className="min-w-44"
                  />
                </td>
                <td className="max-w-56 px-3 py-2 text-xs text-ink-muted">
                  <span className="line-clamp-2">{samples.length ? samples.join(' · ') : '—'}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** @param {any} preview */
function previewText(preview) {
  if (!preview) return '—';
  return [formatDate(preview.reviewedAt), preview.rating !== null ? tNow('reviews.steps.rating', { value: Number(preview.rating).toLocaleString(getIntlLocale()) }) : null, preview.authorName, preview.text].filter(Boolean).join(' · ');
}

/**
 * Önizleme / yükleme sonucu: sayılar, süzgeç, satır satır durum (dosya satır numarasıyla; başlık 1. satır).
 * @param {{ result: { summary?: { total: number, ok: number, skipped: number, errors: number }, rows: any[] } }} props
 */
export function ReviewResultTable({ result }) {
  const t = useT();
  const hasErrors = result.rows.some((row) => row.status === 'ERROR');
  const [filter, setFilter] = useState(hasErrors ? 'ERROR' : 'ALL');
  const rows = filter === 'ALL' ? result.rows : result.rows.filter((row) => row.status === filter);
  return (
    <div className="flex flex-col gap-3">
      {result.summary && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="neutral">{t('reviews.steps.rows', { count: result.summary.total })}</Badge>
          <Badge tone="success">{t('reviews.steps.readyCount', { count: result.summary.ok })}</Badge>
          <Badge tone="warning">{t('reviews.steps.existsCount', { count: result.summary.skipped })}</Badge>
          <Badge tone={result.summary.errors ? 'danger' : 'neutral'}>{t('reviews.steps.errorCount', { count: result.summary.errors })}</Badge>
        </div>
      )}
      <ChoiceChips label={t('reviews.steps.show')} options={FILTERS.map((option) => ({ value: option.value, label: t(option.key) }))} value={filter} onChange={(value) => value && setFilter(value)} />
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('reviews.steps.noRows')}</p>
      ) : (
        <div className="max-h-[20rem] overflow-auto rounded-card border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className={TH}>{t('reviews.steps.row')}</th>
                <th scope="col" className={TH}>{t('reviews.steps.status')}</th>
                <th scope="col" className={TH}>{t('reviews.steps.detail')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, MAX_RESULT_ROWS).map((row) => (
                <tr key={row.row} className="border-t border-line align-top">
                  <td className="px-3 py-2 tabular-nums text-ink-muted">{row.row + 1}</td>
                  <td className="px-3 py-2">
                    <Badge tone={STATUS[row.status]?.tone ?? 'neutral'}>{STATUS[row.status] ? t(STATUS[row.status].key) : row.status}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    {row.status !== 'ERROR' && <span className="line-clamp-2 text-ink-soft">{previewText(row.preview)}</span>}
                    {row.errors?.length > 0 && <span className={`block text-xs ${row.status === 'ERROR' ? 'text-sec-strong' : 'text-ink-muted'}`}>{row.errors.join(' · ')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > MAX_RESULT_ROWS && <p className="text-xs text-ink-muted">{t('reviews.steps.firstRows', { count: MAX_RESULT_ROWS })}</p>}
    </div>
  );
}
