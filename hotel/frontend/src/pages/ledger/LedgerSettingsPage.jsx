import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_SYNC_DAYS, ledgerSettingsSchema, ledgerSyncSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Input } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { monthStart } from '../../lib/accounting.js';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Dönem kilidi en geç dünü kapsar (bugün kilitlenemez). @param {string} today "YYYY-AA-GG" */
function yesterdayOf(today) {
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Genel muhasebe ayarları (modül 48): dönem kilidi (bu güne kadar fiş girilemez / iptal edilemez; `ledger.setup`),
 * fişlenmemiş cari ve kasa / banka hareket sayıları ve "Eşitle" (dönem seçimi, `ledger.manage`; sonuç özeti ve
 * hata listesi), hesap planı yükleme durumu ve "Tek Düzen'i tamamla".
 */
export function LedgerSettingsPage() {
  const t = useT();
  const can = useCan();
  const canSetup = can(PERMISSIONS.LEDGER_SETUP);
  const canManage = can(PERMISSIONS.LEDGER_MANAGE);
  const query = useQuery({ queryKey: ledgerKeys.settings, queryFn: () => api('/ledger/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('ledger.settings.loadFailed')} />;
  const data = query.data;
  return (
    <div className="flex flex-col gap-4">
      <LockCard data={data} canSetup={canSetup} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SummaryTile label={t('ledger.settings.unpostedEntries')} value={data.unposted.ledgerEntries} hint={t('ledger.settings.unpostedEntriesHint')} icon="users" tone={data.unposted.ledgerEntries ? 'warning' : 'neutral'} />
        <SummaryTile label={t('ledger.settings.unpostedMovements')} value={data.unposted.treasuryMovements} hint={t('ledger.settings.unpostedMovementsHint')} icon="wallet" tone={data.unposted.treasuryMovements ? 'warning' : 'neutral'} />
      </div>
      {canManage && <SyncCard data={data} />}
      <ChartCard data={data} canSetup={canSetup} />
    </div>
  );
}

/** Dönem kilidi. @param {{ data: any, canSetup: boolean }} props */
function LockCard({ data, canSetup }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [lockedThrough, setLockedThrough] = useState(data.settings.glLockedThrough ?? '');
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (body) => apiPut('/ledger/settings', body),
    onSuccess: (result) => {
      queryClient.setQueryData(ledgerKeys.settings, result);
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      setEditing(false);
      toastSuccess(result.settings.glLockedThrough ? t('ledger.settings.locked', { date: formatDate(result.settings.glLockedThrough) }) : t('ledger.settings.unlocked'));
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: ledgerKeys.settings });
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: data.settings.updatedAt ?? null, glLockedThrough: lockedThrough || null };
    const checked = validateWith(ledgerSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }
  return (
    <Card
      title={t('ledger.settings.lockTitle')}
      description={t('ledger.settings.lockDescription')}
      actions={
        canSetup &&
        !editing && (
          <Button type="button" size="sm" variant="outline" icon="pencil" onClick={() => setEditing(true)}>
            {t('ledger.common.edit')}
          </Button>
        )
      }
    >
      {editing ? (
        <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
          <Input label={t('ledger.settings.lockDate')} type="date" max={yesterdayOf(data.today)} min={data.settings.startDate} value={lockedThrough} onChange={(event) => setLockedThrough(event.target.value)} error={errors.glLockedThrough} disabled={save.isPending} />
          <Button type="button" variant="ghost" onClick={() => setLockedThrough('')} disabled={save.isPending || !lockedThrough}>
            {t('ledger.settings.removeLock')}
          </Button>
          <Button type="button" variant="outline" onClick={() => setEditing(false)} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" icon="lock" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </form>
      ) : (
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <dt className="text-ink-muted">{t('ledger.settings.lockedPeriod')}</dt>
          <dd className="font-semibold">{data.settings.glLockedThrough ? t('ledger.common.lockedUntil', { date: formatDate(data.settings.glLockedThrough) }) : t('ledger.common.noLock')}</dd>
          <dt className="text-ink-muted">{t('ledger.settings.startDate')}</dt>
          <dd className="font-semibold">{formatDate(data.settings.startDate)}</dd>
        </dl>
      )}
    </Card>
  );
}

/** Fişlenmemiş hareketleri ve günlük gelir fişlerini dönem için işler. @param {{ data: any }} props */
function SyncCard({ data }) {
  const t = useT();
  const queryClient = useQueryClient();
  const startDate = data.settings.startDate;
  const defaultFrom = monthStart(data.today) < startDate ? startDate : monthStart(data.today);
  const [period, setPeriod] = useState({ from: defaultFrom, to: data.today });
  const [errors, setErrors] = useState({});
  const run = useMutation({
    mutationFn: (body) => apiPost('/ledger/sync', body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(`${t('ledger.settings.syncPosted', { count: result.posted })}${result.failed ? `, ${t('ledger.settings.syncFailedPart', { count: result.failed })}` : ''}${result.remaining ? `, ${t('ledger.settings.syncRemainingPart', { count: result.remaining })}` : ''}`);
    },
    onError: (error) => toastError(error.message),
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(ledgerSyncSchema, period);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    run.mutate(period);
  }
  const report = run.data;
  const cells = report ? [['posted', report.posted], ['skipped', report.skipped], ['failed', report.failed], ['remaining', report.remaining]] : [];
  return (
    <Card title={t('ledger.settings.sync')} description={t('ledger.settings.syncDescription', { days: MAX_SYNC_DAYS })}>
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
        <Input label={t('ledger.common.from')} type="date" min={startDate} max={period.to} value={period.from} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} error={errors.from} disabled={run.isPending} />
        <Input label={t('ledger.common.to')} type="date" min={period.from} max={data.today} value={period.to} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} error={errors.to} disabled={run.isPending} />
        <Button type="submit" icon="refresh" disabled={run.isPending}>
          {run.isPending ? t('ledger.settings.syncing') : t('ledger.settings.sync')}
        </Button>
      </form>
      {report && (
        <div className="mt-4 flex flex-col gap-3">
          <table className="w-full max-w-md text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                {cells.map(([key]) => (
                  <th key={key} className="py-2 pr-3">
                    {t(`ledger.settings.syncCell.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {cells.map(([key, value]) => (
                  <td key={key} className={`py-2 pr-3 text-lg font-bold tabular-nums ${key === 'failed' && value ? 'text-sec-strong' : ''}`}>
                    {value}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-ink-muted">
            {formatDate(report.from)} – {formatDate(report.to)}
            {report.remaining ? ` · ${t('ledger.settings.syncContinue')}` : ''}
          </p>
          {report.errors.length > 0 && (
            <Alert tone="warning" title={t('ledger.settings.failedDocs')}>
              <ul className="list-disc pl-5 text-xs">
                {report.errors.map((error, index) => (
                  <li key={`${error.source}-${error.id ?? index}`}>
                    {error.source ? `${error.source}: ` : ''}
                    {error.message}
                    {error.count > 1 ? ` ${t('ledger.settings.docCount', { count: error.count })}` : ''}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs">
                {t('ledger.settings.missingRuleBefore')}{' '}
                <Link to="/genel-muhasebe/kurallar" className="font-semibold hover:underline">
                  {t('ledger.tabs.rules')}
                </Link>{' '}
                {t('ledger.settings.missingRuleAfter')}
              </p>
            </Alert>
          )}
        </div>
      )}
    </Card>
  );
}

/** Hesap planı durumu ve Tek Düzen yüklemesi. @param {{ data: any, canSetup: boolean }} props */
function ChartCard({ data, canSetup }) {
  const t = useT();
  const queryClient = useQueryClient();
  const seed = useMutation({
    mutationFn: () => apiPost('/ledger/chart/seed', {}),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(t('ledger.common.seeded', { created: result.created, rules: result.rules }));
    },
    onError: (error) => toastError(error.message),
  });
  const seededAt = data.settings.glChartSeededAt;
  return (
    <Card
      title={t('ledger.tabs.chart')}
      description={t('ledger.settings.chartDescription')}
      actions={
        canSetup && (
          <Button type="button" size="sm" variant={seededAt ? 'outline' : 'primary'} icon="download" onClick={() => seed.mutate()} disabled={seed.isPending}>
            {seed.isPending ? t('common.loading') : t('ledger.common.seedChart')}
          </Button>
        )
      }
    >
      {seededAt ? (
        <p className="text-sm text-ink-soft">
          {t('ledger.settings.seededAt', { date: formatDateTime(seededAt) })}{' '}
          <Link to="/genel-muhasebe/hesap-plani" className="font-semibold hover:underline">
            {t('ledger.settings.goToChart')}
          </Link>
        </p>
      ) : (
        <Alert tone="warning" title={t('ledger.settings.notSeededTitle')}>
          {t('ledger.settings.notSeededBody')}
        </Alert>
      )}
    </Card>
  );
}
