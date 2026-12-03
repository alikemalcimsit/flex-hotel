import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IMPORT_FIELDS, suggestImportMapping } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, EmptyState } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDateTime } from '../../lib/format.js';
import { IMPORT_TARGET_LINKS, downloadImportTemplate, importKindsFor, mapImportRows, missingRequired, readImportFile } from '../../lib/dataImport.js';
import { useImportHistory, useRunImport } from '../../lib/dataImportQueries.js';
import { useCan } from '../../lib/permissions.js';
import { toastError } from '../../store/toast.js';
import { MappingTable, ResultTable } from './ImportSteps.jsx';

/**
 * Excel'den yükle (modül 26): misafir listesi ya da fiyat planı. Sihirbaz: tür → şablon / dosya → sütun eşleştirme →
 * denetle (sunucu satır satır doğrular; sistemde olan misafir "zaten var" diye atlanır, çakışan fiyat planı hatadır)
 * → hatasızsa içe aktar. Denetim ve yükleme aynı yükleme kimliğini taşır: çift tıklama ikinci kez yazmaz.
 */
export function DataImportPage() {
  const t = useT();
  const can = useCan();
  const kinds = importKindsFor(can);
  const [kind, setKind] = useState(kinds[0] ?? 'GUESTS');
  const history = useImportHistory({ enabled: kinds.length > 0 });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('dataImport.page.title')}
        description={t('dataImport.page.description')}
      />
      {kinds.length === 0 ? (
        <Card>
          <EmptyState icon="upload" title={t('dataImport.page.noPermissionTitle')} description={t('dataImport.page.noPermissionDescription')} />
        </Card>
      ) : (
        <>
          <ChoiceChips label={t('dataImport.page.whatToImport')} options={kinds.map((value) => ({ value, label: t(`dataImport.kind.${value}`) }))} value={kind} onChange={(value) => value && setKind(value)} />
          <ImportWizard key={kind} kind={kind} />
          <ImportHistory query={history} />
        </>
      )}
    </div>
  );
}

/** @param {{ kind: string }} props */
function ImportWizard({ kind }) {
  const t = useT();
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [file, setFile] = useState(/** @type {{ name: string, headers: string[], rows: unknown[][] } | null} */ (null));
  const [fileErrors, setFileErrors] = useState(/** @type {string[]} */ ([]));
  const [mapping, setMapping] = useState(/** @type {Record<string, number | null>} */ ({}));
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [checked, setChecked] = useState(/** @type {any} */ (null));
  const [done, setDone] = useState(/** @type {any} */ (null));
  const [reading, setReading] = useState(false);
  const runImport = useRunImport();
  const missing = file ? missingRequired(kind, mapping) : [];
  const missingLabels = IMPORT_FIELDS[kind].filter((field) => missing.includes(field.label)).map((field) => t(`dataImport.field.${kind}.${field.key}`, field.label));

  async function pickFile(event) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setReading(true);
    try {
      const parsed = await readImportFile(picked);
      setFileErrors(parsed.errors);
      setFile(parsed.errors.length ? null : { name: picked.name, headers: parsed.headers, rows: parsed.rows });
      setMapping(parsed.errors.length ? {} : suggestImportMapping(kind, parsed.headers));
      setRequestId(crypto.randomUUID());
      setChecked(null);
      setDone(null);
    } catch (failure) {
      setFileErrors([t('dataImport.wizard.readFailed', { message: failure.message })]);
      setFile(null);
    } finally {
      setReading(false);
    }
  }

  function changeMapping(next) {
    setMapping(next);
    setChecked(null);
  }

  function send(dryRun) {
    const body = { requestId, dryRun, fileName: file.name, rows: mapImportRows(file.rows, mapping) };
    runImport.mutate(
      { kind, body },
      {
        onSuccess: (result) => (dryRun ? setChecked(result) : setDone(result)),
        onError: (error) => toastError(error.message),
      },
    );
  }

  async function template() {
    try {
      await downloadImportTemplate(kind);
    } catch (failure) {
      toastError(t('dataImport.wizard.templateFailed', { message: failure.message }));
    }
  }

  function restart() {
    setFile(null);
    setMapping({});
    setChecked(null);
    setDone(null);
    setFileErrors([]);
    setRequestId(crypto.randomUUID());
  }

  if (done) {
    const target = IMPORT_TARGET_LINKS[kind];
    return (
      <Card>
        <div className="flex flex-col gap-4">
          <Alert tone="success" title={t('dataImport.wizard.importedTitle', { count: done.created })}>
            {done.skipped > 0 ? t('dataImport.wizard.skipped', { count: done.skipped }) : t('dataImport.wizard.noneSkipped')}
            {done.replayed ? t('dataImport.wizard.replayed') : ''}
          </Alert>
          <ResultTable kind={kind} result={done} />
          <div className="flex flex-wrap gap-3">
            <Link to={target.to} className="text-sm font-semibold text-info-ink underline-offset-2 hover:underline">
              {t(`dataImport.target.${kind}`, target.label)}
            </Link>
            <Button size="sm" variant="outline" icon="upload" onClick={restart}>
              {t('dataImport.wizard.newFile')}
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-bold">{t('dataImport.wizard.stepFile')}</h2>
          <p className="text-sm text-ink-muted">{t('dataImport.wizard.fileHint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" icon="download" onClick={template}>
              {t('dataImport.wizard.downloadTemplate')}
            </Button>
            <Button icon="upload" onClick={() => inputRef.current?.click()} disabled={reading}>
              {reading ? t('dataImport.wizard.reading') : file ? t('dataImport.wizard.pickAnother') : t('dataImport.wizard.pickFile')}
            </Button>
            <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={pickFile} aria-label={t('dataImport.wizard.fileInput')} />
            {file && (
              <span className="text-sm text-ink-muted">
                {t('dataImport.wizard.fileRows', { name: file.name, count: file.rows.length })}
              </span>
            )}
          </div>
          {fileErrors.length > 0 && <Alert tone="danger">{fileErrors.join(' ')}</Alert>}
        </section>

        {file && (
          <section className="flex flex-col gap-2 border-t border-line pt-4">
            <h2 className="text-base font-bold">{t('dataImport.wizard.stepMapping')}</h2>
            <p className="text-sm text-ink-muted">{t('dataImport.wizard.mappingHint')}</p>
            <MappingTable kind={kind} headers={file.headers} rows={file.rows} mapping={mapping} onChange={changeMapping} />
            {missing.length > 0 && <Alert tone="warning">{t('dataImport.wizard.missingRequired', { fields: missingLabels.join(', ') })}</Alert>}
            <div>
              <Button icon="checkCircle" onClick={() => send(true)} disabled={missing.length > 0 || runImport.isPending}>
                {runImport.isPending && !checked ? t('dataImport.wizard.checking') : t('dataImport.wizard.check')}
              </Button>
            </div>
          </section>
        )}

        {file && checked && (
          <section className="flex flex-col gap-3 border-t border-line pt-4">
            <h2 className="text-base font-bold">{t('dataImport.wizard.stepResult')}</h2>
            <ResultTable kind={kind} result={checked} />
            {checked.summary.errors > 0 && <Alert tone="danger">{t('dataImport.wizard.hasErrors')}</Alert>}
            <div>
              <Button icon="upload" onClick={() => send(false)} disabled={checked.summary.errors > 0 || checked.summary.ok === 0 || runImport.isPending}>
                {runImport.isPending ? t('dataImport.wizard.importing') : t('dataImport.wizard.import', { count: checked.summary.ok })}
              </Button>
            </div>
          </section>
        )}
      </div>
    </Card>
  );
}

/** @param {{ query: any }} props */
function ImportHistory({ query }) {
  const t = useT();
  const items = query.data?.items ?? [];
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <h2 className="text-base font-bold">{t('dataImport.history.title')}</h2>
        {query.isPending || query.isError ? (
          <QueryFallback query={query} errorTitle={t('dataImport.history.loadFailed')} />
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('dataImport.history.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-semibold">{t(`dataImport.kind.${item.kind}`, item.kind)}</span>
                  {item.fileName ? ` · ${item.fileName}` : ''}
                </span>
                <span className="text-xs text-ink-muted">
                  {t('dataImport.history.line', { created: item.created, skipped: item.skipped, total: item.total, user: item.createdBy, time: formatDateTime(item.createdAt) })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
