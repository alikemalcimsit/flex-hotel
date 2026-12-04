import { useState } from 'react';
import { IMPORT_FIELDS } from '@hotelos/hotel-contracts';
import { Badge, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatMoney } from '../../lib/format.js';
import { IMPORT_RESULT_FILTERS, filterImportRows, rowErrorText, sampleValues } from '../../lib/dataImport.js';

/**
 * Excel yükleme sihirbazının (modül 26) parçaları: sütun eşleştirme tablosu ve denetim sonucu tablosu.
 */

const STATUS_TONES = Object.freeze({ OK: 'success', SKIP: 'warning', ERROR: 'danger' });
/** Sonuç tablosunda en fazla satır (sayılar ayrıca gösterilir). */
const MAX_RESULT_ROWS = 300;

/**
 * Alan → dosya sütunu eşleştirmesi (başlıklardan önerilir, elle değişir); her alanın yanında dosyadan örnek değerler.
 * Göç sihirbazı (modül 69) kendi alan listesini ve çeviri önekini verir.
 * @param {{ kind: string, headers: string[], rows: unknown[][], mapping: Record<string, number | null>, onChange: (mapping: Record<string, number | null>) => void, fields?: ReadonlyArray<{ key: string, label: string, required?: boolean, hint?: string }>, labelPrefix?: string }} props
 */
export function MappingTable({ kind, headers, rows, mapping, onChange, fields = IMPORT_FIELDS[kind], labelPrefix = 'dataImport' }) {
  const t = useT();
  const options = [{ value: '', label: t('dataImport.mapping.none') }, ...headers.map((header, index) => ({ value: String(index), label: header }))];
  return (
    <div className="overflow-x-auto rounded-card border border-line">
      <table className="w-full text-sm">
        <thead className="bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-semibold">
              {t('dataImport.mapping.field')}
            </th>
            <th scope="col" className="px-3 py-2 text-left font-semibold">
              {t('dataImport.mapping.column')}
            </th>
            <th scope="col" className="px-3 py-2 text-left font-semibold">
              {t('dataImport.mapping.samples')}
            </th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => {
            const index = mapping[field.key];
            const samples = sampleValues(rows, index);
            const label = t(`${labelPrefix}.field.${kind}.${field.key}`, field.label);
            return (
              <tr key={field.key} className="border-t border-line align-top">
                <th scope="row" className="px-3 py-2 text-left font-semibold">
                  {label}
                  {field.required && <span className="ml-1 text-sec-strong">*</span>}
                  {field.hint && <span className="block text-xs font-normal text-ink-muted">{t(`${labelPrefix}.fieldHint.${kind}.${field.key}`, field.hint)}</span>}
                </th>
                <td className="px-3 py-2">
                  <Select
                    compact
                    name={`import-map-${field.key}`}
                    aria-label={t('dataImport.mapping.columnAria', { field: label })}
                    value={index === null || index === undefined ? '' : String(index)}
                    options={options}
                    onChange={(event) => onChange({ ...mapping, [field.key]: event.target.value === '' ? null : Number(event.target.value) })}
                    className="min-w-48"
                  />
                </td>
                <td className="px-3 py-2 text-xs text-ink-muted">{samples.length ? samples.join(' · ') : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Satırın kaydı okunur özet. @param {string} kind @param {any} preview */
function previewText(kind, preview) {
  if (!preview) return '—';
  if (kind === 'GUESTS') return [preview.name, preview.phone, preview.email, preview.nationality].filter(Boolean).join(' · ');
  return [preview.roomTypeName, preview.name, preview.boardType, `${formatDate(preview.startDate)} – ${formatDate(preview.endDate)}`, formatMoney(preview.price)].filter(Boolean).join(' · ');
}

/**
 * Denetim / yükleme sonucu: sayılar, süzgeç ve satır satır durum (Excel satır numarasıyla).
 * @param {{ kind: string, result: any }} props
 */
export function ResultTable({ kind, result }) {
  const t = useT();
  const [filter, setFilter] = useState(result.summary.errors > 0 ? 'ERROR' : 'ALL');
  const rows = filterImportRows(result.rows, filter);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="neutral">{t('dataImport.result.total', { count: result.summary.total })}</Badge>
        <Badge tone="success">{t('dataImport.result.ok', { count: result.summary.ok })}</Badge>
        <Badge tone="warning">{t('dataImport.result.skipped', { count: result.summary.skipped })}</Badge>
        <Badge tone={result.summary.errors ? 'danger' : 'neutral'}>{t('dataImport.result.errors', { count: result.summary.errors })}</Badge>
      </div>
      <ChoiceChips
        label={t('dataImport.result.show')}
        options={IMPORT_RESULT_FILTERS.map((option) => ({ ...option, label: t(`dataImport.filter.${option.value}`, option.label) }))} value={filter} onChange={(value) => value && setFilter(value)} />
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('dataImport.result.empty')}</p>
      ) : (
        <div className="max-h-[28rem] overflow-auto rounded-card border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  {t('dataImport.result.excelRow')}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  {t('dataImport.result.status')}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  {t('dataImport.result.record')}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  {t('dataImport.result.note')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, MAX_RESULT_ROWS).map((row) => (
                <tr key={row.index} className="border-t border-line align-top">
                  <td className="px-3 py-2 tabular-nums text-ink-muted">{row.index + 2}</td>
                  <td className="px-3 py-2">
                    <Badge tone={STATUS_TONES[row.status]}>{t(`dataImport.rowStatus.${row.status}`, row.status)}</Badge>
                  </td>
                  <td className="px-3 py-2">{previewText(kind, row.preview)}</td>
                  <td className={`px-3 py-2 text-xs ${row.status === 'ERROR' ? 'text-sec-strong' : 'text-ink-muted'}`}>{row.status === 'ERROR' ? rowErrorText(kind, row) : (row.note ?? '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > MAX_RESULT_ROWS && <p className="text-xs text-ink-muted">{t('dataImport.result.truncated', { count: MAX_RESULT_ROWS })}</p>}
    </div>
  );
}
