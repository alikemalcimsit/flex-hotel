import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MIGRATION_ENTITIES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { jobKeys, useJob } from '../../lib/jobs.js';
import { downloadProblemRows, migrationErrorText, migrationKeys } from '../../lib/migration.js';
import { Link } from 'react-router-dom';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * İşin ilerleme çubuğu (modül 69): yüzde bilinmiyorsa belirsiz. Bitince çağırana haber verir.
 * @param {{ jobId: string | null, onFinished: () => void }} props
 */
function JobProgress({ jobId, onFinished }) {
  const t = useT();
  const { job, isOpen, percent } = useJob(jobId);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) wasOpen.current = true;
    else if (wasOpen.current && job) {
      wasOpen.current = false;
      onFinished();
    }
  }, [isOpen, job, onFinished]);
  const cancel = useMutation({ mutationFn: () => apiPost(`/jobs/${jobId}/cancel`), onError: (error) => toastError(error.message) });
  if (!job) return null;
  if (job.status === 'FAILED') return <Alert tone="danger">{t('migration.run.failed', { error: job.lastError ?? '—' })}</Alert>;
  if (!isOpen) return null;
  return (
    <div className="flex flex-col gap-2" role="status">
      <div className="flex items-center justify-between gap-3 text-sm text-ink-soft">
        <span>{job.progress?.label ? t('migration.run.progress', { label: job.progress.label, done: job.progress.done ?? 0, total: job.progress.total ?? '?' }) : t('migration.run.starting')}</span>
        <Button size="sm" variant="ghost" onClick={() => cancel.mutate()} disabled={cancel.isPending || job.cancelRequested}>{t('migration.run.cancelJob')}</Button>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
        <div className={`h-full bg-sec transition-all ${percent === null ? 'w-1/3 animate-pulse' : ''}`} style={percent === null ? undefined : { width: `${percent}%` }} />
      </div>
    </div>
  );
}

const EXPORT_PAGE = 200;

/** Bütün sorunlu satırlar (sayfa sayfa) → Excel. @param {string} projectId @param {string} entity @param {string} status */
async function exportProblemRows(projectId, entity, status) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const result = await api(withQuery(`/migration/projects/${projectId}/rows`, { entity, status, page, pageSize: EXPORT_PAGE }));
    rows.push(...result.items);
    if (rows.length >= result.total || result.items.length === 0) break;
  }
  await downloadProblemRows(entity, rows, `gecis-${status === 'ERROR' ? 'hatali' : 'aktarilamayan'}-${entity === 'GUESTS' ? 'misafir' : 'rezervasyon'}.xlsx`);
}

/** Satır listesi (hatalı / aktarılamayan). @param {{ projectId: string, status: string }} props */
function ProblemRows({ projectId, status }) {
  const t = useT();
  const [entity, setEntity] = useState('RESERVATIONS');
  const [exporting, setExporting] = useState(false);
  async function exportAll() {
    setExporting(true);
    try {
      await exportProblemRows(projectId, entity, status);
    } catch (error) {
      toastError(error.message);
    } finally {
      setExporting(false);
    }
  }
  const query = { entity, status, page: 1, pageSize: 100 };
  const rows = useQuery({ queryKey: migrationKeys.rows(projectId, query), queryFn: () => api(withQuery(`/migration/projects/${projectId}/rows`, query)) });
  const columns = [
    { key: 'rowIndex', header: t('migration.run.row'), render: (row) => row.rowIndex + 2 },
    { key: 'sourceRef', header: t('migration.run.ref'), render: (row) => row.sourceRef ?? '—' },
    { key: 'problem', header: t('migration.run.problem'), render: (row) => migrationErrorText(entity, row) || row.note || '—' },
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
      <ChoiceChips
        label={t('migration.run.errorsTitle')}
        required
        value={entity}
        onChange={setEntity}
        options={MIGRATION_ENTITIES.map((value) => ({ value, label: t(`migration.entity.${value}`) }))}
      />
        <Button size="sm" variant="outline" icon="download" onClick={exportAll} disabled={exporting || !rows.data?.total}>{t('migration.run.export')}</Button>
      </div>
      <DataTable columns={columns} rows={(rows.data?.items ?? []).map((row) => ({ ...row, id: `${entity}-${row.rowIndex}` }))} isLoading={rows.isPending} error={rows.error} onRetry={() => rows.refetch()} emptyTitle="—" />
    </div>
  );
}

/** @param {{ reconciliation: any, currency: string | undefined }} props */
function Reconciliation({ reconciliation, currency }) {
  const t = useT();
  const { source, target, diff } = reconciliation.reservations;
  const lines = [
    [t('migration.reconcile.count'), source.count, target.count, diff.count],
    [t('migration.reconcile.nights'), source.nights, target.nights, diff.nights],
    [t('migration.reconcile.total'), formatMoney(source.total, currency), formatMoney(target.total, currency), formatMoney(diff.totalMinor / 100, currency)],
    [t('migration.reconcile.guests'), reconciliation.guests.planned, reconciliation.guests.created, reconciliation.guests.created - reconciliation.guests.planned],
  ];
  const inHouse = reconciliation.inHouse;
  if (inHouse) {
    lines.push(
      [t('migration.reconcile.inHouseCount'), inHouse.source.count, inHouse.target.count, inHouse.diff.count],
      [t('migration.reconcile.inHouseNights'), inHouse.source.nights, inHouse.target.nights, inHouse.diff.nights],
      [t('migration.reconcile.inHouseTotal'), formatMoney(inHouse.source.total, currency), formatMoney(inHouse.target.total, currency), formatMoney(inHouse.diff.totalMinor / 100, currency)],
      [t('migration.reconcile.inHouseBalance'), formatMoney(inHouse.source.balance, currency), formatMoney(inHouse.target.balance, currency), formatMoney(inHouse.diff.balanceMinor / 100, currency)],
    );
  }
  for (const [direction, row] of Object.entries(reconciliation.instruments ?? {})) {
    lines.push(
      [t(`migration.reconcile.instruments.${direction}`), row.source.count, row.target.count, row.diff.count],
      [t(`migration.reconcile.instrumentsTotal.${direction}`), formatMoney(row.source.total, currency), formatMoney(row.target.total, currency), formatMoney(row.diff.totalMinor / 100, currency)],
    );
  }
  const agencies = reconciliation.agencyBalances;
  if (agencies) {
    lines.push(
      [t('migration.reconcile.agencyCount'), agencies.source.count, agencies.target.count, agencies.diff.count],
      [t('migration.reconcile.agencyTotal'), formatMoney(agencies.source.total, currency), formatMoney(agencies.target.total, currency), formatMoney(agencies.diff.totalMinor / 100, currency)],
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h4 className="text-sm font-semibold text-ink">{t('migration.reconcile.title')}</h4>
        <Badge tone={reconciliation.balanced ? 'success' : 'danger'}>{reconciliation.balanced ? t('migration.reconcile.balanced') : t('migration.reconcile.unbalanced')}</Badge>
      </div>
      <div className="overflow-x-auto rounded-card border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              {['metric', 'source', 'target', 'diff'].map((key) => (
                <th key={key} scope="col" className="px-3 py-2 text-left font-semibold">{t(`migration.reconcile.${key}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([label, ...values]) => (
              <tr key={label} className="border-t border-line">
                <th scope="row" className="px-3 py-2 text-left font-semibold">{label}</th>
                {values.map((value, index) => <td key={index} className="px-3 py-2 tabular-nums">{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {reconciliation.failed > 0 && <Alert tone="warning">{t('migration.reconcile.failed', { count: reconciliation.failed })}</Alert>}
    </div>
  );
}

/**
 * Prova ve aktarım (modül 69): başlat, ilerleme, rapor, mutabakat, sorunlu satırlar.
 * @param {{ project: any, currency: string | undefined }} props
 */
export function MigrationRunCard({ project, currency }) {
  const t = useT();
  const queryClient = useQueryClient();
  const reconcile = useMutation({
    mutationFn: () => apiPost(`/migration/projects/${project.id}/reconcile`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: migrationKeys.project(project.id) }),
    onError: (error) => toastError(error.message),
  });
  const commit = useMutation({
    mutationFn: () => apiPost(`/migration/projects/${project.id}/commit`),
    onSuccess: () => {
      toastSuccess(t('migration.commit.requested'));
      queryClient.invalidateQueries({ queryKey: migrationKeys.project(project.id) });
    },
    onError: (error) => toastError(error.message),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: migrationKeys.project(project.id) });
    queryClient.invalidateQueries({ queryKey: ['migration', 'rows', project.id] });
  };
  const start = useMutation({
    mutationFn: (what) => apiPost(`/migration/projects/${project.id}/${what}`),
    onSuccess: (result) => {
      toastSuccess(t('migration.run.started'));
      queryClient.invalidateQueries({ queryKey: jobKeys.one(result.jobId) });
      refresh();
    },
    onError: (error) => toastError(error.message),
  });
  const running = ['VALIDATING', 'IMPORTING'].includes(project.status);
  const report = project.report;
  const errorCount = MIGRATION_ENTITIES.reduce((sum, entity) => sum + (report?.counts?.[entity]?.ERROR ?? 0), 0);
  const canValidate = ['DRAFT', 'VALIDATED'].includes(project.status) && MIGRATION_ENTITIES.some((entity) => project.counts[entity]?.total > 0);
  const canImport = project.status === 'VALIDATED' && errorCount === 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button icon="search" variant="outline" onClick={() => start.mutate('validate')} disabled={!canValidate || start.isPending}>{t('migration.run.validate')}</Button>
        <Button icon="upload" onClick={() => start.mutate('import')} disabled={!canImport || start.isPending}>{t('migration.run.import')}</Button>
      </div>
      {project.status === 'VALIDATED' && errorCount > 0 && <p className="text-sm text-ink-muted">{t('migration.run.importBlocked')}</p>}
      {(running || project.jobId) && <JobProgress jobId={project.jobId} onFinished={refresh} />}

      {report && (
        <div className="flex flex-col gap-2">
          {MIGRATION_ENTITIES.map((entity) => (
            <p key={entity} className="text-sm text-ink-soft">
              {t('migration.run.counts', { entity: t(`migration.entity.${entity}`), ok: report.counts[entity].OK, skip: report.counts[entity].SKIP, error: report.counts[entity].ERROR })}
            </p>
          ))}
          {report.warnings?.map((warning) => <Alert key={warning} tone="warning">{warning}</Alert>)}
          {report.capacity?.length > 0 && (
            <Alert tone="warning" title={t('migration.run.capacityTitle')}>
              <p className="mb-1">{t('migration.run.capacityHint')}</p>
              <ul className="list-disc pl-5">
                {report.capacity.slice(0, 10).map((row) => <li key={`${row.roomType}-${row.day}`}>{t('migration.run.capacity', row)}</li>)}
              </ul>
            </Alert>
          )}
          {errorCount > 0 && (
            <>
              <h4 className="text-sm font-semibold text-ink">{t('migration.run.errorsTitle')}</h4>
              <p className="text-sm text-ink-muted">{t('migration.run.errorsHint')}</p>
              <ProblemRows projectId={project.id} status="ERROR" />
            </>
          )}
        </div>
      )}

      {project.reconciliation && (
        <>
          <Reconciliation reconciliation={project.reconciliation} currency={currency} />
          {project.status === 'IMPORTED' && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" icon="refresh" onClick={() => reconcile.mutate()} disabled={reconcile.isPending}>{t('migration.commit.recompute')}</Button>
              {project.pendingCommitApprovalId ? (
                <Link to={`/onaylar/bekleyen?onay=${project.pendingCommitApprovalId}`} className="text-sm font-semibold text-ink underline">{t('migration.commit.pending')}</Link>
              ) : (
                <Button size="sm" icon="check" onClick={() => commit.mutate()} disabled={commit.isPending || !project.reconciliation.balanced}>{t('migration.commit.request')}</Button>
              )}
            </div>
          )}
          {project.status === 'IMPORTED' && <p className="text-sm text-ink-muted">{t('migration.commit.hint')}</p>}
          {project.status === 'COMMITTED' && <Alert tone="success">{t('migration.commit.done', { by: project.committedBy ?? '—' })}</Alert>}
          {project.reconciliation.failed > 0 && (
            <>
              <h4 className="text-sm font-semibold text-ink">{t('migration.run.failedRows')}</h4>
              <ProblemRows projectId={project.id} status="FAILED" />
            </>
          )}
        </>
      )}
    </div>
  );
}
