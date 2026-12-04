import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MIGRATION_FIELDS, suggestMigrationColumns } from '@hotelos/hotel-contracts';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { migrationKeys, missingMigrationFields, readMigrationFile, uploadBatches } from '../../lib/migration.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { MappingTable } from '../data-import/ImportSteps.jsx';

/**
 * Bir veri türünün dosyası (modül 69): seç → oku (tarayıcıda) → sütunları eşleştir → 2000'lik partilerle yükle.
 * @param {{ project: any, entity: string, editable: boolean }} props
 */
export function MigrationUploadCard({ project, entity, editable }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [file, setFile] = useState(/** @type {{ name: string, headers: string[], rows: unknown[][] } | null} */ (null));
  const [mapping, setMapping] = useState(/** @type {Record<string, number | null>} */ ({}));
  const [state, setState] = useState(/** @type {{ phase: 'idle' | 'reading' | 'uploading', done?: number, total?: number, error?: string }} */ ({ phase: 'idle' }));
  const uploaded = project.files.filter((row) => row.entity === entity);
  const count = project.counts[entity]?.total ?? 0;
  const missing = file ? missingMigrationFields(entity, mapping) : [];

  async function pick(event) {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    setState({ phase: 'reading' });
    try {
      const sheet = await readMigrationFile(chosen);
      if (sheet.errors.length) {
        setFile(null);
        setState({ phase: 'idle', error: sheet.errors.join(' ') });
        return;
      }
      setFile({ name: chosen.name, headers: sheet.headers, rows: sheet.rows });
      setMapping(suggestMigrationColumns(entity, sheet.headers));
      setState({ phase: 'idle' });
    } catch (error) {
      setState({ phase: 'idle', error: error.message });
    }
  }

  async function upload() {
    const batches = uploadBatches(file.rows, mapping, file.name);
    setState({ phase: 'uploading', done: 0, total: file.rows.length });
    try {
      for (const batch of batches) {
        await apiPost(`/migration/projects/${project.id}/rows/${entity}`, batch);
        setState({ phase: 'uploading', done: batch.offset + batch.rows.length, total: file.rows.length });
      }
      toastSuccess(t('migration.upload.done', { count: file.rows.length }));
      setFile(null);
      setState({ phase: 'idle' });
    } catch (error) {
      toastError(error.message);
      setState({ phase: 'idle', error: error.message });
    } finally {
      queryClient.invalidateQueries({ queryKey: migrationKeys.project(project.id) });
      queryClient.invalidateQueries({ queryKey: migrationKeys.mappings(project.id) });
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-card border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-ink">{t(`migration.entity.${entity}`)}</h3>
        <span className="text-sm text-ink-muted">
          {count ? t('migration.upload.current', { count, file: uploaded.map((row) => row.fileName).filter(Boolean).join(', ') || '—' }) : t('migration.upload.none')}
        </span>
      </div>
      {editable ? (
        <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-item border border-line px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-muted">
          <input type="file" accept=".xlsx,.csv,.txt" className="sr-only" onChange={pick} disabled={state.phase !== 'idle'} />
          {state.phase === 'reading' ? t('migration.upload.reading') : t('migration.upload.pick')}
        </label>
      ) : (
        <p className="text-sm text-ink-muted">{t('migration.upload.locked')}</p>
      )}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {file && (
        <>
          <p className="text-sm text-ink-soft">
            {file.name} · {t('migration.upload.rows', { count: file.rows.length })}
          </p>
          <MappingTable kind={entity} headers={file.headers} rows={file.rows} mapping={mapping} onChange={setMapping} fields={MIGRATION_FIELDS[entity]} labelPrefix="migration" />
          {missing.length > 0 && <Alert tone="warning">{t('migration.upload.missing', { fields: missing.join(', ') })}</Alert>}
          <div className="flex items-center gap-3">
            <Button icon="upload" onClick={upload} disabled={missing.length > 0 || state.phase === 'uploading'}>
              {t('migration.upload.submit')}
            </Button>
            {state.phase === 'uploading' && <span className="text-sm text-ink-muted">{t('migration.upload.progress', { done: state.done, total: state.total })}</span>}
          </div>
        </>
      )}
    </section>
  );
}
