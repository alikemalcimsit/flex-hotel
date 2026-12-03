import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { edefterBeratUploadSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { EDEFTER_STATUS_TONES, downloadEdefterFile, edefterKeys, fileSizeText } from '../../lib/edefter.js';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * e-Defter (modül 49): aylar (durum, kilit, madde sayısı) ve seçili ayın paneli — kontrol raporu, oluştur / yeniden oluştur
 * (`ledger.manage`), sağlayıcıyla gönder, durum sor, GİB onaylı beratı yükle, dosyaları ve arşivi indir (`ledger.view`).
 */
export function EDefterPage() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const query = useQuery({ queryKey: edefterKeys.periods, queryFn: () => api('/edefter/periods') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('ledger.edefter.loadFailed')} />;
  const data = query.data;
  const selected = params.get('ay') ?? data.items.find((row) => row.status !== 'BERAT_RECEIVED' && !row.beforeStart)?.period ?? data.items[0]?.period ?? null;
  return (
    <div className="flex flex-col gap-4">
      <Card
        title={t('ledger.tabs.edefter')}
        description={t('ledger.edefter.description')}
        actions={
          <Link to="/genel-muhasebe/e-defter/ayarlar">
            <Button type="button" size="sm" variant="outline" icon="settings">
              {t('ledger.edefter.settings')}
            </Button>
          </Link>
        }
      >
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">{t('ledger.edefter.provider')}</dt>
            <dd className="font-semibold">{t(`ledger.edefterProvider.${data.provider}`)}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t('ledger.edefter.startPeriod')}</dt>
            <dd className="font-semibold">{data.startPeriod ?? t('ledger.edefter.notSelected')}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t('ledger.settings.lockTitle')}</dt>
            <dd className="font-semibold">{data.lockedThrough ? t('ledger.common.lockedUntil', { date: formatDate(data.lockedThrough) }) : t('ledger.common.noLock')}</dd>
          </div>
        </dl>
        {!data.startPeriod && (
          <Alert tone="info" title={t('ledger.edefter.noStartTitle')} className="mt-4">
            {t('ledger.edefter.noStartBody')}
          </Alert>
        )}
      </Card>
      <div className="overflow-x-auto rounded-card bg-surface shadow-card">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
            <tr>
              <th className="px-5 py-3.5 font-bold">{t('ledger.edefter.month')}</th>
              <th className="px-5 py-3.5 font-bold">{t('ledger.common.status')}</th>
              <th className="px-5 py-3.5 font-bold">{t('ledger.edefter.lock')}</th>
              <th className="px-5 py-3.5 text-right font-bold">{t('ledger.edefter.entries')}</th>
              <th className="px-5 py-3.5 text-right font-bold">{t('ledger.edefter.parts')}</th>
              <th className="px-5 py-3.5 font-bold">{t('ledger.edefter.berat')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.items.map((row) => (
              <tr
                key={row.period}
                className={`cursor-pointer transition-colors hover:bg-surface-muted ${row.period === selected ? 'bg-surface-muted font-semibold' : ''} ${row.beforeStart ? 'text-ink-muted' : ''}`}
                onClick={() => setParams({ ay: row.period })}
              >
                <td className="whitespace-nowrap px-5 py-2.5">{row.label}</td>
                <td className="px-5 py-2.5">{row.beforeStart ? <span className="text-xs">{t('ledger.edefter.beforeStart')}</span> : <Badge tone={EDEFTER_STATUS_TONES[row.status]}>{t(`ledger.edefterStatus.${row.status}`)}</Badge>}</td>
                <td className="px-5 py-2.5">{row.isLocked ? t('ledger.edefter.locked') : t('ledger.edefter.open')}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">{row.entryCount ?? '—'}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">{row.partCount ?? '—'}</td>
                <td className="whitespace-nowrap px-5 py-2.5">{row.beratReceivedAt ? formatDateTime(row.beratReceivedAt) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && <PeriodPanel key={selected} period={selected} />}
    </div>
  );
}

/** Seçili ay. @param {{ period: string }} props */
function PeriodPanel({ period }) {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.LEDGER_MANAGE);
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: edefterKeys.period(period), queryFn: () => api(`/edefter/periods/${period}`) });
  const [maxPart, setMaxPart] = useState('');
  const [failedReport, setFailedReport] = useState(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
  const generate = useMutation({
    mutationFn: (body) => apiPost(`/edefter/periods/${period}/generate`, body),
    onSuccess: (result) => {
      setFailedReport(null);
      refresh();
      toastSuccess(t('ledger.edefter.generated', { entries: result.record.entryCount, parts: result.record.parts.length }));
    },
    onError: (error) => {
      setFailedReport(error.details?.report ?? null);
      toastError(error.message);
    },
  });
  const send = useMutation({
    mutationFn: (body) => apiPost(`/edefter/periods/${period}/send`, body),
    onSuccess: (result) => {
      refresh();
      toastSuccess(result.message);
    },
    onError: (error) => {
      refresh();
      toastError(error.message);
    },
  });
  const status = useMutation({
    mutationFn: () => apiPost(`/edefter/periods/${period}/refresh`, {}),
    onSuccess: (result) => {
      refresh();
      toastSuccess(result.message);
    },
    onError: (error) => toastError(error.message),
  });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('ledger.edefter.periodLoadFailed')} />;
  const data = query.data;
  const record = data.record;
  const report = failedReport ?? data.check;
  const busy = generate.isPending || send.isPending || status.isPending;
  return (
    <Card
      title={t('ledger.edefter.periodTitle', { label: data.label })}
      description={record ? `${t(`ledger.edefterStatus.${record.status}`)} · ${t(`ledger.edefterProvider.${record.provider}`)}` : t('ledger.edefter.notGenerated')}
      actions={
        record && (
          <Button type="button" size="sm" variant="outline" icon="download" onClick={() => downloadEdefterFile(`/edefter/periods/${period}/archive`, `e-defter-${record.taxNumber}-${period}.zip`)}>
            {t('ledger.edefter.downloadArchive')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {record && <RecordSummary record={record} />}
        {record?.lastError && (
          <Alert tone="danger" title={t('ledger.edefter.lastSendFailed')}>
            {record.lastError}
          </Alert>
        )}
        {data.sourceChanged && (
          <Alert tone="warning" title={t('ledger.edefter.sourceChangedTitle')}>
            {t('ledger.edefter.sourceChangedBody')} {data.canGenerate ? t('ledger.edefter.sourceChangedRegenerate') : t('ledger.edefter.sourceChangedSent')}
          </Alert>
        )}
        {data.canGenerate && <CheckReport report={report} preview={data.preview} />}
        {canManage && (
          <div className="flex flex-wrap items-end gap-3">
            {data.canGenerate && (
              <>
                <Input label={t('ledger.edefter.maxPart')} type="number" min={1} max={199} value={maxPart} onChange={(event) => setMaxPart(event.target.value)} className="w-56" disabled={busy} />
                <Button type="button" icon="fileText" disabled={busy || !report.ok} onClick={() => generate.mutate({ expectedUpdatedAt: record?.updatedAt ?? null, maxPartMegabytes: maxPart ? Number(maxPart) : null })}>
                  {generate.isPending ? t('ledger.edefter.generating') : record ? t('ledger.edefter.regenerate') : t('ledger.edefter.generate')}
                </Button>
              </>
            )}
            {data.canSend && !data.sourceChanged && (
              <Button type="button" variant="outline" icon="send" disabled={busy} onClick={() => send.mutate({ expectedUpdatedAt: record.updatedAt })}>
                {send.isPending ? t('ledger.edefter.sending') : t('ledger.edefter.sendWith', { provider: t(`ledger.edefterProvider.${data.provider}`) })}
              </Button>
            )}
            {record?.status === 'SENT' && (
              <Button type="button" variant="outline" icon="refresh" disabled={busy} onClick={() => status.mutate()}>
                {status.isPending ? t('ledger.edefter.asking') : t('ledger.edefter.askStatus')}
              </Button>
            )}
          </div>
        )}
        {record && <FilesTable period={period} record={record} />}
        {record && canManage && record.status !== 'BERAT_RECEIVED' && record.status !== 'SENDING' && <BeratUpload period={period} record={record} />}
      </div>
    </Card>
  );
}

/** @param {{ record: any }} props */
function RecordSummary({ record }) {
  const t = useT();
  const cells = [
    [t('ledger.edefter.entryNumbers'), `${record.entryCounterFrom} – ${record.entryCounterTo}`],
    [t('ledger.edefter.lineNumbers'), `${record.lineCounterFrom} – ${record.lineCounterTo}`],
    [t('ledger.edefter.documentNumbers'), record.parts.map((part) => part.uniqueIds.Y).join(', ')],
    [t('ledger.edefter.debitEqualsCredit'), formatMoney(record.totalDebit, 'TRY')],
    [t('ledger.edefter.creationDate'), formatDate(record.creationDate)],
    [t('ledger.edefter.berat'), record.beratReceivedAt ? formatDateTime(record.beratReceivedAt) : '—'],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
      {cells.map(([label, value]) => (
        <div key={label}>
          <dt className="text-ink-muted">{label}</dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Kontrol raporu. @param {{ report: { ok: boolean, errors: any[], warnings: any[] }, preview: any }} props */
function CheckReport({ report, preview }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">
        {t('ledger.edefter.preview', { entries: preview.entryCount, lines: preview.lineCount, entry: preview.startsAt.entry, line: preview.startsAt.line, document: preview.startsAt.documentSequence })}
      </p>
      {report.ok ? (
        <Alert tone="success" title={t('ledger.edefter.checkOk')}>
          {t('ledger.edefter.checkOkBody')}
        </Alert>
      ) : (
        <Alert tone="danger" title={t('ledger.edefter.checkErrors', { count: report.errors.length })}>
          <ul className="list-disc pl-5">
            {report.errors.map((item, index) => (
              <li key={`${item.code}-${index}`}>
                {item.message}
                {item.hint && <span className="text-ink-muted"> — {item.hint}</span>}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {report.warnings.length > 0 && (
        <Alert tone="warning" title={t('ledger.edefter.checkWarnings', { count: report.warnings.length })}>
          <ul className="list-disc pl-5">
            {report.warnings.map((item, index) => (
              <li key={`${item.code}-${index}`}>
                {item.message}
                {item.hint && <span className="text-ink-muted"> — {item.hint}</span>}
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}

/** Parçalar ve dosyaları. @param {{ period: string, record: any }} props */
function FilesTable({ period, record }) {
  const t = useT();
  const rows = [];
  for (const part of record.parts) {
    for (const file of part.files) rows.push({ part: part.part, file, variant: 'draft', label: t('ledger.edefter.fileDraft') });
    for (const file of part.signed) rows.push({ part: part.part, file, variant: 'signed', label: record.provider === 'TEST' ? t('ledger.edefter.fileSignedTest') : t('ledger.edefter.fileSigned') });
    for (const file of part.gib) rows.push({ part: part.part, file, variant: 'draft', label: t('ledger.edefter.fileGib') });
  }
  for (const file of record.report.file) rows.push({ part: '000000', file, variant: 'draft', label: t('ledger.edefter.fileDraft') });
  for (const file of record.report.signed) rows.push({ part: '000000', file, variant: 'signed', label: t('ledger.edefter.fileSigned') });
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
          <tr>
            <th className="px-3 py-2 font-bold">{t('ledger.edefter.part')}</th>
            <th className="px-3 py-2 font-bold">{t('ledger.edefter.document')}</th>
            <th className="px-3 py-2 font-bold">{t('ledger.edefter.file')}</th>
            <th className="px-3 py-2 font-bold">{t('ledger.common.type')}</th>
            <th className="px-3 py-2 text-right font-bold">{t('ledger.edefter.size')}</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(({ part, file, variant, label }) => (
            <tr key={`${variant}-${file.name}-${label}`}>
              <td className="px-3 py-2 tabular-nums">{part}</td>
              <td className="px-3 py-2">{t(`ledger.edefterFileKind.${file.kind}`, file.kind)}</td>
              <td className="px-3 py-2 font-mono text-xs">{file.name}</td>
              <td className="px-3 py-2">{label}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fileSizeText(file.size)}</td>
              <td className="px-3 py-2 text-right">
                <Button type="button" size="sm" variant="ghost" icon="download" onClick={() => downloadEdefterFile(`/edefter/periods/${period}/files/${file.name}?variant=${variant}`, file.name)}>
                  {t('ledger.edefter.download')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** GİB onaylı beratın geri yüklenmesi (GIB-…-YB / KB). @param {{ period: string, record: any }} props */
function BeratUpload({ period, record }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [error, setError] = useState(null);
  const upload = useMutation({
    mutationFn: (body) => apiPost(`/edefter/periods/${period}/berat`, body),
    onSuccess: (result) => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(result.complete ? t('ledger.edefter.beratComplete') : t('ledger.edefter.beratUploaded', { missing: result.missing.join(', ') }));
    },
    onError: (failure) => setError(failure.message),
  });
  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const body = { fileName: file.name, content: await file.text() };
    const checked = validateWith(edefterBeratUploadSchema, body);
    if (!checked.ok) return setError(Object.values(checked.errors)[0]);
    upload.mutate(body);
  }
  const missing = record.parts.flatMap((part) => ['YB', 'KB'].filter((kind) => !part.gib.some((file) => file.kind === kind)).map((kind) => `GIB-${record.taxNumber}-${period.replace('-', '')}-${kind}-${part.part}.xml`));
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
      <p className="text-sm font-semibold">{t('ledger.edefter.uploadTitle')}</p>
      <p className="text-xs text-ink-muted">
        {t('ledger.edefter.uploadHint', { expected: missing.join(', ') })}
      </p>
      <input type="file" accept=".xml,application/xml,text/xml" onChange={choose} disabled={upload.isPending} className="text-sm" aria-label={t('ledger.edefter.uploadFile')} />
      {error && (
        <Alert tone="danger" title={t('ledger.edefter.uploadFailed')}>
          {error}
        </Alert>
      )}
    </div>
  );
}
