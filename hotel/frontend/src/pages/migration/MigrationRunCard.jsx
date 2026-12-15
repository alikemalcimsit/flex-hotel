import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MIGRATION_EDITABLE_STATUSES, MIGRATION_ENTITIES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { JobProgress } from '../../components/JobProgress.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { jobKeys } from '../../lib/jobs.js';
import { MIGRATION_FILE_SLUGS, downloadProblemRows, migrationErrorText, migrationKeys, reportCounts } from '../../lib/migration.js';
import { Link } from 'react-router-dom';
import { toastError, toastSuccess } from '../../store/toast.js';

const EXPORT_PAGE = 200;

/** Bütün sorunlu satırlar (sayfa sayfa) → Excel. @param {string} projectId @param {string} entity @param {string} status */
async function exportProblemRows(projectId, entity, status) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const result = await api(withQuery(`/migration/projects/${projectId}/rows`, { entity, status, page, pageSize: EXPORT_PAGE }));
    rows.push(...result.items);
    if (rows.length >= result.total || result.items.length === 0) break;
  }
  await downloadProblemRows(entity, rows, `gecis-${status === 'ERROR' ? 'hatali' : 'aktarilamayan'}-${MIGRATION_FILE_SLUGS[entity]}.xlsx`);
}

/**
 * Satır listesi (hatalı / aktarılamayan). İlk gösterilen tür, sorunu olan ilk tür.
 * @param {{ projectId: string, status: string, initial?: string }} props
 */
function ProblemRows({ projectId, status, initial = 'RESERVATIONS' }) {
  const t = useT();
  const [entity, setEntity] = useState(initial);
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

/**
 * Daha önce aktarılıp son dosyalarda olmayan, bizde hâlâ açık konaklamalar (kesme günü delta).
 * @param {{ missing: { count: number, items: Array<{ entity: string, sourceRef: string, status: string }> } }} props
 */
function MissingRecords({ missing }) {
  const t = useT();
  return (
    <Alert tone="warning" title={t('migration.missing.title', { count: missing.count })}>
      <p className="mb-1">{t('migration.missing.hint')}</p>
      <ul className="list-disc pl-5">
        {missing.items.slice(0, 20).map((item) => (
          <li key={`${item.entity}-${item.sourceRef}`}>{t('migration.missing.item', { ref: item.sourceRef, entity: t(`migration.entity.${item.entity}`) })}</li>
        ))}
      </ul>
      {missing.count > 20 && <p className="mt-1">{t('migration.missing.more', { count: missing.count - 20 })}</p>}
    </Alert>
  );
}

/** @param {{ reconciliation: any, currency: string | undefined }} props */
function Reconciliation({ reconciliation, currency }) {
  const t = useT();
  const { source, target, diff } = reconciliation.reservations;
  const lines = [];
  const contracts = reconciliation.contracts;
  if (contracts && (contracts.source.count || contracts.target.count)) {
    lines.push(
      [t('migration.reconcile.contracts'), contracts.source.count, contracts.target.count, contracts.diff.count],
      [t('migration.reconcile.contractRates'), contracts.source.rates, contracts.target.rates, contracts.diff.rates],
      [t('migration.reconcile.contractTotal'), formatMoney(contracts.source.total, currency), formatMoney(contracts.target.total, currency), formatMoney(contracts.diff.totalMinor / 100, currency)],
    );
  }
  lines.push(
    [t('migration.reconcile.count'), source.count, target.count, diff.count],
    [t('migration.reconcile.nights'), source.nights, target.nights, diff.nights],
    [t('migration.reconcile.total'), formatMoney(source.total, currency), formatMoney(target.total, currency), formatMoney(diff.totalMinor / 100, currency)],
    [t('migration.reconcile.guests'), reconciliation.guests.planned, reconciliation.guests.created, reconciliation.guests.created - reconciliation.guests.planned],
  );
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
      {reconciliation.missing?.count > 0 && <MissingRecords missing={reconciliation.missing} />}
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
  const canValidate = MIGRATION_EDITABLE_STATUSES.includes(project.status) && !project.pendingCommitApprovalId && MIGRATION_ENTITIES.some((entity) => project.counts[entity]?.total > 0);
  const firstWith = (status, counts) => MIGRATION_ENTITIES.find((entity) => (counts?.[entity]?.[status] ?? 0) > 0);
  const channelsActive = (project.cutover?.activeChannels?.length ?? 0) > 0;
  const canImport = project.status === 'VALIDATED' && errorCount === 0 && !channelsActive;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button icon="search" variant="outline" onClick={() => start.mutate('validate')} disabled={!canValidate || start.isPending}>{t('migration.run.validate')}</Button>
        <Button icon="upload" onClick={() => start.mutate('import')} disabled={!canImport || start.isPending}>{t('migration.run.import')}</Button>
      </div>
      {project.status === 'VALIDATED' && errorCount > 0 && <p className="text-sm text-ink-muted">{t('migration.run.importBlocked')}</p>}
      {project.status === 'VALIDATED' && errorCount === 0 && channelsActive && <p className="text-sm text-ink-muted">{t('migration.run.channelsBlocked')}</p>}
      {(running || project.jobId) && <JobProgress jobId={project.jobId} onFinished={refresh} />}

      {report && (
        <div className="flex flex-col gap-2">
          {reportCounts(report, MIGRATION_ENTITIES).map((row) => (
            <p key={row.entity} className="text-sm text-ink-soft">
              {t(row.imported ? 'migration.run.countsImported' : 'migration.run.counts', { entity: t(`migration.entity.${row.entity}`), ok: row.ok, skip: row.skip, error: row.error, imported: row.imported })}
            </p>
          ))}
          {report.warnings?.map((warning) => <Alert key={warning} tone="warning">{warning}</Alert>)}
          {report.missing?.count > 0 && <MissingRecords missing={report.missing} />}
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
              <ProblemRows projectId={project.id} status="ERROR" initial={firstWith('ERROR', report.counts)} />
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
              <ProblemRows projectId={project.id} status="FAILED" initial={firstWith('FAILED', project.counts)} />
            </>
          )}
        </>
      )}
    </div>
  );
}
