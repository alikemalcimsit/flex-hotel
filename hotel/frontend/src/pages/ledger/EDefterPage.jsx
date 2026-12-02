import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EDEFTER_FILE_KIND_LABELS, EDEFTER_PERIOD_STATUS_LABELS, EDEFTER_PROVIDER_LABELS, edefterBeratUploadSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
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
  const [params, setParams] = useSearchParams();
  const query = useQuery({ queryKey: edefterKeys.periods, queryFn: () => api('/edefter/periods') });
  if (!query.data) return <QueryFallback query={query} errorTitle="e-Defter ayları yüklenemedi" />;
  const data = query.data;
  const selected = params.get('ay') ?? data.items.find((row) => row.status !== 'BERAT_RECEIVED' && !row.beforeStart)?.period ?? data.items[0]?.period ?? null;
  return (
    <div className="flex flex-col gap-4">
      <Card
        title="e-Defter"
        description="Aylık yevmiye ve büyük defter (XBRL-GL), berat taslakları ve defter raporu genel muhasebenin yevmiye fişlerinden üretilir. Ay dönem kilidiyle kapanmalı; ay atlanmaz."
        actions={
          <Link to="/genel-muhasebe/e-defter/ayarlar">
            <Button type="button" size="sm" variant="outline" icon="settings">
              e-Defter ayarları
            </Button>
          </Link>
        }
      >
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">Sağlayıcı</dt>
            <dd className="font-semibold">{EDEFTER_PROVIDER_LABELS[data.provider]}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Başlangıç ayı</dt>
            <dd className="font-semibold">{data.startPeriod ?? 'Seçilmedi'}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Dönem kilidi</dt>
            <dd className="font-semibold">{data.lockedThrough ? `${formatDate(data.lockedThrough)} gününe kadar` : 'Kilit yok'}</dd>
          </div>
        </dl>
        {!data.startPeriod && (
          <Alert tone="info" title="Başlangıç ayı seçilmedi" className="mt-4">
            e-Defter ayarlarından ilk ayı, defter sahibi bilgilerini ve SM / SMMM bilgisini girin.
          </Alert>
        )}
      </Card>
      <div className="overflow-x-auto rounded-card bg-surface shadow-card">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
            <tr>
              <th className="px-5 py-3.5 font-bold">Ay</th>
              <th className="px-5 py-3.5 font-bold">Durum</th>
              <th className="px-5 py-3.5 font-bold">Kilit</th>
              <th className="px-5 py-3.5 text-right font-bold">Madde</th>
              <th className="px-5 py-3.5 text-right font-bold">Parça</th>
              <th className="px-5 py-3.5 font-bold">Berat</th>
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
                <td className="px-5 py-2.5">{row.beforeStart ? <span className="text-xs">Başlangıçtan önce</span> : <Badge tone={EDEFTER_STATUS_TONES[row.status]}>{EDEFTER_PERIOD_STATUS_LABELS[row.status]}</Badge>}</td>
                <td className="px-5 py-2.5">{row.isLocked ? 'Kilitli' : 'Açık'}</td>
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
      toastSuccess(`Defter oluşturuldu: ${result.record.entryCount} madde, ${result.record.parts.length} parça`);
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
  if (!query.data) return <QueryFallback query={query} errorTitle="Ay yüklenemedi" />;
  const data = query.data;
  const record = data.record;
  const report = failedReport ?? data.check;
  const busy = generate.isPending || send.isPending || status.isPending;
  return (
    <Card
      title={`${data.label} e-Defteri`}
      description={record ? `${EDEFTER_PERIOD_STATUS_LABELS[record.status]} · ${EDEFTER_PROVIDER_LABELS[record.provider]}` : 'Henüz oluşturulmadı'}
      actions={
        record && (
          <Button type="button" size="sm" variant="outline" icon="download" onClick={() => downloadEdefterFile(`/edefter/periods/${period}/archive`, `e-defter-${record.taxNumber}-${period}.zip`)}>
            Arşivi indir (zip)
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {record && <RecordSummary record={record} />}
        {record?.lastError && (
          <Alert tone="danger" title="Son gönderim başarısız">
            {record.lastError}
          </Alert>
        )}
        {data.sourceChanged && (
          <Alert tone="warning" title="Fişler değişmiş">
            Defter oluşturulduktan sonra bu ayın yevmiye fişleri değişti. {data.canGenerate ? 'Göndermeden önce yeniden oluşturun.' : 'Defter GİB\'e gönderilmiş; dönem kilidini ve fişleri kontrol edin.'}
          </Alert>
        )}
        {data.canGenerate && <CheckReport report={report} preview={data.preview} />}
        {canManage && (
          <div className="flex flex-wrap items-end gap-3">
            {data.canGenerate && (
              <>
                <Input label="Bölme sınırı (MB, isteğe bağlı)" type="number" min={1} max={199} value={maxPart} onChange={(event) => setMaxPart(event.target.value)} className="w-56" disabled={busy} />
                <Button type="button" icon="fileText" disabled={busy || !report.ok} onClick={() => generate.mutate({ expectedUpdatedAt: record?.updatedAt ?? null, maxPartMegabytes: maxPart ? Number(maxPart) : null })}>
                  {generate.isPending ? 'Oluşturuluyor…' : record ? 'Yeniden oluştur' : 'Oluştur'}
                </Button>
              </>
            )}
            {data.canSend && !data.sourceChanged && (
              <Button type="button" variant="outline" icon="send" disabled={busy} onClick={() => send.mutate({ expectedUpdatedAt: record.updatedAt })}>
                {send.isPending ? 'Gönderiliyor…' : `${EDEFTER_PROVIDER_LABELS[data.provider]} ile gönder`}
              </Button>
            )}
            {record?.status === 'SENT' && (
              <Button type="button" variant="outline" icon="refresh" disabled={busy} onClick={() => status.mutate()}>
                {status.isPending ? 'Soruluyor…' : 'Berat durumunu sor'}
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
  const cells = [
    ['Yevmiye madde no', `${record.entryCounterFrom} – ${record.entryCounterTo}`],
    ['Satır no', `${record.lineCounterFrom} – ${record.lineCounterTo}`],
    ['Belge kontrol no', record.parts.map((part) => part.uniqueIds.Y).join(', ')],
    ['Borç = alacak', formatMoney(record.totalDebit, 'TRY')],
    ['Oluşturma günü', formatDate(record.creationDate)],
    ['Berat', record.beratReceivedAt ? formatDateTime(record.beratReceivedAt) : '—'],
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
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">
        Bu ayda {preview.entryCount} yevmiye maddesi, {preview.lineCount} satır. Numaralar {preview.startsAt.entry}. maddeden, {preview.startsAt.line}. satırdan, belge sıra no{' '}
        {preview.startsAt.documentSequence}'den başlar.
      </p>
      {report.ok ? (
        <Alert tone="success" title="Kontrol raporu: hata yok">
          Defter oluşturulabilir.
        </Alert>
      ) : (
        <Alert tone="danger" title={`Kontrol raporu: ${report.errors.length} hata`}>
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
        <Alert tone="warning" title={`${report.warnings.length} uyarı`}>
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
  const rows = [];
  for (const part of record.parts) {
    for (const file of part.files) rows.push({ part: part.part, file, variant: 'draft', label: 'Taslak (imzasız)' });
    for (const file of part.signed) rows.push({ part: part.part, file, variant: 'signed', label: record.provider === 'TEST' ? 'İmzalı (TEST — geçersiz)' : 'İmzalı' });
    for (const file of part.gib) rows.push({ part: part.part, file, variant: 'draft', label: 'GİB onaylı berat' });
  }
  for (const file of record.report.file) rows.push({ part: '000000', file, variant: 'draft', label: 'Taslak (imzasız)' });
  for (const file of record.report.signed) rows.push({ part: '000000', file, variant: 'signed', label: 'İmzalı' });
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
          <tr>
            <th className="px-3 py-2 font-bold">Parça</th>
            <th className="px-3 py-2 font-bold">Belge</th>
            <th className="px-3 py-2 font-bold">Dosya</th>
            <th className="px-3 py-2 font-bold">Tür</th>
            <th className="px-3 py-2 text-right font-bold">Boyut</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(({ part, file, variant, label }) => (
            <tr key={`${variant}-${file.name}-${label}`}>
              <td className="px-3 py-2 tabular-nums">{part}</td>
              <td className="px-3 py-2">{EDEFTER_FILE_KIND_LABELS[file.kind] ?? file.kind}</td>
              <td className="px-3 py-2 font-mono text-xs">{file.name}</td>
              <td className="px-3 py-2">{label}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fileSizeText(file.size)}</td>
              <td className="px-3 py-2 text-right">
                <Button type="button" size="sm" variant="ghost" icon="download" onClick={() => downloadEdefterFile(`/edefter/periods/${period}/files/${file.name}?variant=${variant}`, file.name)}>
                  İndir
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
  const queryClient = useQueryClient();
  const [error, setError] = useState(null);
  const upload = useMutation({
    mutationFn: (body) => apiPost(`/edefter/periods/${period}/berat`, body),
    onSuccess: (result) => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(result.complete ? 'Bütün beratlar alındı; ay kapandı' : `Berat yüklendi. Eksik: ${result.missing.join(', ')}`);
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
      <p className="text-sm font-semibold">GİB onaylı beratı yükle</p>
      <p className="text-xs text-ink-muted">
        GİB e-Defter uygulamasından indirdiğiniz "GIB-" önekli berat dosyaları. Beklenen: {missing.join(', ')}. Dosyanın bu ayın bu parçasına ait olduğu ve GİB onayı taşıdığı denetlenir; imza doğrulaması yapılmaz.
      </p>
      <input type="file" accept=".xml,application/xml,text/xml" onChange={choose} disabled={upload.isPending} className="text-sm" aria-label="GİB onaylı berat dosyası" />
      {error && (
        <Alert tone="danger" title="Yüklenmedi">
          {error}
        </Alert>
      )}
    </div>
  );
}
