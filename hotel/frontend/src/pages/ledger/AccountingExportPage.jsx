import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accountingExportBatchCancelSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { EXPORT_READINESS_TONES, EXPORT_STATUS_TONES, accountingExportKeys, exportPollInterval } from '../../lib/accountingExport.js';
import { api, apiPost } from '../../lib/api.js';
import { downloadEdefterFile } from '../../lib/edefter.js';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { newRequestId } from '../../lib/reservations.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Dış muhasebe aktarımı (modül 96): hedef program, aktarılmayı bekleyen fiş sayısı, yeni parti (kesim günü), partiler —
 * dosyayı indir, yeniden üret (eşleme düzeltilince), geri al (dosya karşı programa yüklenmediyse).
 */
export function AccountingExportPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.LEDGER_MANAGE);
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const settings = useQuery({ queryKey: accountingExportKeys.settings, queryFn: () => api('/accounting-export/settings') });
  const batches = useQuery({ queryKey: accountingExportKeys.batches, queryFn: () => api('/accounting-export/batches?pageSize=50'), refetchInterval: (query) => exportPollInterval(query.state.data) });
  const [cutoff, setCutoff] = useState('');
  const [requestId, setRequestId] = useState(newRequestId);
  const [cancelling, setCancelling] = useState(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ledgerKeys.all });

  const create = useMutation({
    mutationFn: () => apiPost('/accounting-export/batches', { requestId, cutoff: cutoff || today }),
    onSuccess: (batch) => {
      setRequestId(newRequestId());
      refresh();
      toastSuccess(t('ledger.export.queued', { number: batch.number }));
    },
    onError: (error) => toastError(error.message),
  });
  const regenerate = useMutation({
    mutationFn: (batch) => apiPost(`/accounting-export/batches/${batch.id}/regenerate`, { expectedUpdatedAt: batch.updatedAt }),
    onSuccess: (batch) => {
      refresh();
      toastSuccess(t('ledger.export.regenerated', { number: batch.number }));
    },
    onError: (error) => toastError(error.message),
  });

  if (!settings.data || !batches.data) return <QueryFallback query={settings.data ? batches : settings} errorTitle={t('ledger.export.loadFailed')} />;
  const target = settings.data.targets.find((row) => row.code === settings.data.settings.target);
  const busy = batches.data.items.some((row) => row.status === 'QUEUED' || row.status === 'RUNNING');

  return (
    <div className="flex flex-col gap-4">
      <Card
        title={t('ledger.export.title')}
        description={t('ledger.export.description')}
        actions={
          <Link to="/genel-muhasebe/dis-aktarim/ayarlar">
            <Button type="button" size="sm" variant="outline" icon="settings">
              {t('ledger.export.settings')}
            </Button>
          </Link>
        }
      >
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">{t('ledger.export.target')}</dt>
            <dd className="flex flex-wrap items-center gap-2 font-semibold">
              {t(`ledger.exportTarget.${target.code}`)}
              <Badge tone={EXPORT_READINESS_TONES[target.readiness]}>{t(`ledger.exportReadiness.${target.readiness}`)}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t('ledger.export.auto')}</dt>
            <dd className="font-semibold">{settings.data.settings.autoAfterNightAudit ? t('ledger.export.autoOn') : t('ledger.export.autoOff')}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t('ledger.export.pending')}</dt>
            <dd className="font-semibold tabular-nums">{batches.data.pendingEntries}</dd>
          </div>
        </dl>
        {target.readiness === 'CHECK' && (
          <Alert tone="info" title={t('ledger.export.checkTitle')} className="mt-4">
            {t(`ledger.exportHowTo.${target.code}`)}
          </Alert>
        )}
        {canManage && (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Input label={t('ledger.export.cutoff')} type="date" name="export-cutoff" max={today} value={cutoff || today} onChange={(event) => setCutoff(event.target.value)} className="w-full sm:w-48" />
            <Button type="button" icon="download" disabled={create.isPending || busy || batches.data.pendingEntries === 0} onClick={() => create.mutate()}>
              {create.isPending ? t('ledger.export.creating') : t('ledger.export.create')}
            </Button>
            <p className="text-xs text-ink-muted">{busy ? t('ledger.export.busy') : t('ledger.export.cutoffHint')}</p>
          </div>
        )}
      </Card>

      <div className="overflow-x-auto rounded-card bg-surface shadow-card">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
            <tr>
              <th className="px-5 py-3.5 font-bold">{t('ledger.export.batch')}</th>
              <th className="px-5 py-3.5 font-bold">{t('ledger.common.status')}</th>
              <th className="px-5 py-3.5 font-bold">{t('ledger.export.dates')}</th>
              <th className="px-5 py-3.5 text-right font-bold">{t('ledger.export.entries')}</th>
              <th className="px-5 py-3.5 text-right font-bold">{t('ledger.export.total')}</th>
              <th className="px-5 py-3.5 font-bold">{t('ledger.export.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {batches.data.items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-6 text-center text-ink-muted">
                  {t('ledger.export.empty')}
                </td>
              </tr>
            )}
            {batches.data.items.map((row) => (
              <tr key={row.id} className="align-top">
                <td className="whitespace-nowrap px-5 py-2.5">
                  <span className="font-semibold">{row.number}</span>
                  <span className="block text-xs text-ink-muted">
                    {t(`ledger.exportTarget.${row.target}`)} · {row.trigger === 'AUTO' ? t('ledger.export.triggerAuto') : row.createdBy} · {formatDateTime(row.createdAt)}
                  </span>
                </td>
                <td className="px-5 py-2.5">
                  <Badge tone={EXPORT_STATUS_TONES[row.status]}>{t(`ledger.exportStatus.${row.status}`)}</Badge>
                  {row.error && <span className="mt-1 block max-w-xs text-xs text-danger-ink">{row.error}</span>}
                  {row.cancelReason && <span className="mt-1 block max-w-xs text-xs text-ink-muted">{row.cancelReason}</span>}
                </td>
                <td className="whitespace-nowrap px-5 py-2.5">
                  {row.firstDate ? `${formatDate(row.firstDate)} – ${formatDate(row.lastDate)}` : '—'}
                  <span className="block text-xs text-ink-muted">{t('ledger.export.cutoffShort', { date: formatDate(row.cutoff) })}</span>
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">
                  {row.entryCount}
                  {row.skippedCount > 0 && <span className="block text-xs text-ink-muted">{t('ledger.export.skipped', { count: row.skippedCount })}</span>}
                  {row.leftOver > 0 && row.status === 'READY' && <span className="block text-xs text-ink-muted">{t('ledger.export.leftOver', { count: row.leftOver })}</span>}
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">{row.status === 'READY' ? formatMoney(row.sourceTotal) : '—'}</td>
                <td className="px-5 py-2.5">
                  <span className="flex flex-wrap gap-1.5">
                    {row.status === 'READY' && row.hasFile && (
                      <Button type="button" size="sm" variant="outline" icon="download" onClick={() => downloadEdefterFile(`/accounting-export/batches/${row.id}/file`, row.fileName)}>
                        {t('ledger.export.download')}
                      </Button>
                    )}
                    {canManage && row.status === 'READY' && row.hasFile && (
                      <Button type="button" size="sm" variant="outline" icon="refresh" disabled={regenerate.isPending} onClick={() => regenerate.mutate(row)}>
                        {t('ledger.export.regenerate')}
                      </Button>
                    )}
                    {canManage && (row.status === 'READY' || row.status === 'FAILED') && (
                      <Button type="button" size="sm" variant="outline" icon="rotateCcw" onClick={() => setCancelling(row)}>
                        {t('ledger.export.cancel')}
                      </Button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cancelling && <CancelDialog batch={cancelling} onClose={() => setCancelling(null)} onDone={refresh} />}
    </div>
  );
}

/** Partiyi geri alma: gerekçe zorunlu; fişler serbest kalır. @param {{ batch: any, onClose: () => void, onDone: () => void }} props */
function CancelDialog({ batch, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const cancel = useMutation({
    mutationFn: (body) => apiPost(`/accounting-export/batches/${batch.id}/cancel`, body),
    onSuccess: () => {
      onDone();
      toastSuccess(t('ledger.export.cancelled', { number: batch.number }));
      onClose();
    },
    onError: (error) => toastError(error.message),
  });
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: batch.updatedAt, reason };
    const checked = validateWith(accountingExportBatchCancelSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    cancel.mutate(body);
  }
  return (
    <Modal open title={t('ledger.export.cancelTitle', { number: batch.number })} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <p className="text-sm text-ink-soft">{t('ledger.export.cancelBody', { count: batch.entryCount })}</p>
        <Textarea label={t('ledger.export.cancelReason')} name="export-cancel-reason" value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} rows={3} required />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="danger" disabled={cancel.isPending}>
            {t('ledger.export.cancelConfirm')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
