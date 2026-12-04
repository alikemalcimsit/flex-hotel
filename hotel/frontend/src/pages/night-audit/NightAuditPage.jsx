import { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Card, Checkbox, Input, Textarea } from '@hotelos/ui';
import { JobProgress } from '../../components/JobProgress.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { parseAmountInput } from '../../lib/amountInput.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { fetchClosure, openShiftReportPdf, useCloseDay, useNightAuditStatus } from '../../lib/nightAudit.js';
import { methodLabel } from '../../lib/payments.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { HOTEL_CONTEXT_KEY } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClosureSummary } from './ClosureSummary.jsx';

const STEPS = Object.freeze(['departures', 'noShows', 'roomCharges', 'cashCount', 'variance', 'close']);

/** "1050.00" − "1000.00" gösterim için (sunucu asıl hesabı yapar). */
const variance = (counted, expected) => (Number(counted || 0) - Number(expected || 0)).toFixed(2);

/**
 * Sayılan tutarlar sunucu biçiminde ("11496.25"); boş yöntem 0 sayılır. Kullanıcı Türkçe yazar ("11.496,25"), Number() bunu
 * okuyamaz. Okunamayan yöntemler `invalid`'de.
 * @param {Array<{ method: string }>} methods @param {Record<string, string>} counted
 */
function parseCounts(methods, counted) {
  const amounts = /** @type {Record<string, string>} */ ({});
  const invalid = [];
  for (const { method } of methods) {
    const parsed = parseAmountInput(counted[method]);
    if (parsed === null) invalid.push(method);
    amounts[method] = parsed || '0.00';
  }
  return { amounts, invalid };
}

/**
 * Gün kapanış sihirbazı (modül 18): gecikmiş çıkışlar → gelmeyenler → oda ücretleri →
 * kasa sayımı → fark → kapat. Çıkışı yapılmamış konaklama varken ilerlenemez (sunucu da kapatmaz). Önizleme adımları veriyi yazmaz; yalnız "Günü kapat" işler.
 */
export function NightAuditPage() {
  const t = useT();
  const can = useCan();
  const canClose = can(PERMISSIONS.NIGHT_AUDIT_CLOSE);
  const statusQuery = useNightAuditStatus();
  const closeDay = useCloseDay();

  const [step, setStep] = useState(0);
  const [counted, setCounted] = useState(/** @type {Record<string, string>} */ ({}));
  const [note, setNote] = useState('');
  const [waiveNoShowFees, setWaiveNoShowFees] = useState(false);
  const [closed, setClosed] = useState(/** @type {any} */ (null));
  const [startedJobId, setStartedJobId] = useState(/** @type {string | null} */ (null));

  const status = statusQuery.data;
  const currency = status?.currency ?? '';

  /** Sayım satırları: beklenen kasası olan yöntemler + nakit hep gösterilir. */
  const methods = useMemo(() => {
    const expected = new Map((status?.expectedCash ?? []).map((row) => [row.method, row.expected]));
    if (!expected.has('CASH')) expected.set('CASH', '0.00');
    return [...expected.entries()].map(([method, exp]) => ({ method, expected: exp }));
  }, [status]);

  // Kapanış işi: bu sayfada başlatılan ya da (sayfa yenilendiyse) sürmekte olan.
  const jobId = startedJobId ?? status?.closeJobId ?? null;
  const day = status?.businessDay;
  const queryClient = useQueryClient();
  const onJobFinished = useCallback(
    async (job) => {
      setStartedJobId(null);
      if (job.status !== 'SUCCEEDED') {
        statusQuery.refetch();
        return;
      }
      // İş günü ilerledi: otel bağlamı (iş günü) ekranlarda tazelensin.
      queryClient.invalidateQueries({ queryKey: HOTEL_CONTEXT_KEY });
      try {
        const closure = await fetchClosure(job.result?.day ?? day);
        setClosed({ ...closure, noShowFailures: job.result?.noShowFailures ?? 0 });
        toastSuccess(t('nightAudit.closedToast', { day: closure.day }));
      } catch (error) {
        toastError(/** @type {Error} */ (error).message);
      }
    },
    [day, queryClient, statusQuery, t],
  );

  if (statusQuery.isPending || statusQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('nightAudit.title')} description={t('nightAudit.description')} />
        <QueryFallback query={statusQuery} errorTitle={t('nightAudit.statusFailed')} />
      </div>
    );
  }

  const { amounts, invalid } = parseCounts(methods, counted);
  const overdue = status.overdueDepartures ?? [];
  const blocked =
    (step === STEPS.indexOf('departures') && overdue.length > 0) || (step === STEPS.indexOf('cashCount') && invalid.length > 0);
  const submit = async () => {
    try {
      const body = {
        counts: methods.map((row) => ({ method: row.method, counted: amounts[row.method] })),
        note: note.trim() || undefined,
        waiveNoShowFees,
      };
      const result = await closeDay.mutateAsync(body);
      setStartedJobId(result.jobId);
    } catch (error) {
      toastError(/** @type {Error} */ (error).message);
    }
  };

  if (closed) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('nightAudit.closedTitle')} description={t('nightAudit.closedDescription', { day: closed.day })} />
        <Card title={t('nightAudit.dailySummary')}>
          <ClosureSummary stats={closed.stats} noShowCount={closed.noShowCount} />
        </Card>
        <div className="flex flex-wrap gap-3">
          <Button icon="fileText" onClick={() => openShiftReportPdf(closed.day)}>
            {t('nightAudit.shiftReportPdf')}
          </Button>
          <Link to="/gun-kapanis/gecmis">
            <Button variant="outline" icon="list">
              {t('nightAudit.history.title')}
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nightAudit.title')}
        description={t('nightAudit.dayToClose', { day: status.businessDay })}
        actions={status.status === 'IN_PROGRESS' ? <Badge tone="warning">{t('nightAudit.inProgress')}{status.startedBy ? ` · ${status.startedBy}` : ''}</Badge> : null}
      />

      {!canClose && <Alert tone="info" title={t('nightAudit.viewOnlyTitle')} >{t('nightAudit.viewOnly')}</Alert>}

      {jobId && (
        <Card>
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">{t('nightAudit.runningHint')}</p>
            <JobProgress jobId={jobId} cancellable={false} onFinished={onJobFinished} />
          </div>
        </Card>
      )}

      <Stepper step={step} />

      <Card>
        {step === 0 && <DeparturesStep overdue={overdue} refreshing={statusQuery.isFetching} onRefresh={() => statusQuery.refetch()} />}
        {step === 1 && <NoShowStep noShows={status.noShows} />}
        {step === 2 && <RoomChargeStep inHouse={status.inHouse} businessDay={status.businessDay} />}
        {step === 3 && <CashCountStep methods={methods} counted={counted} invalid={invalid} setCounted={setCounted} currency={currency} />}
        {step === 4 && <VarianceStep methods={methods} amounts={amounts} currency={currency} />}
        {step === 5 && (
          <CloseStep
            status={status}
            note={note}
            setNote={setNote}
            waiveNoShowFees={waiveNoShowFees}
            setWaiveNoShowFees={setWaiveNoShowFees}
            currency={currency}
            methods={methods}
            amounts={amounts}
          />
        )}
      </Card>

      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" icon="arrowLeft" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
          {t('nightAudit.back')}
        </Button>
        {step < STEPS.length - 1 ? (
          <Button icon="arrowRight" disabled={blocked} onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
            {t('nightAudit.next')}
          </Button>
        ) : (
          <Button icon="checkCircle" disabled={!canClose || closeDay.isPending || Boolean(jobId)} onClick={submit}>
            {closeDay.isPending || jobId ? t('nightAudit.closing') : t('nightAudit.closeDay')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Adım göstergesi. @param {{ step: number }} props */
function Stepper({ step }) {
  const t = useT();
  return (
    <ol className="flex flex-wrap gap-2">
      {STEPS.map((id, index) => (
        <li
          key={id}
          className={`flex items-center gap-2 rounded-item border px-3 py-1.5 text-sm ${
            index === step ? 'border-ink bg-surface font-semibold text-ink' : index < step ? 'border-transparent bg-surface text-ink-muted' : 'border-transparent bg-surface/60 text-ink-muted'
          }`}
        >
          <span className="grid size-5 place-items-center rounded-full bg-line text-xs font-bold text-ink">{index + 1}</span>
          {t(`nightAudit.step.${id}`)}
        </li>
      ))}
    </ol>
  );
}

/**
 * Çıkış günü gelmiş ama çıkışı yapılmamış konaklamalar: her satır rezervasyona gider (çıkış ya da uzatma orada).
 * @param {{ overdue: Array<{ id: string, confirmationCode: string, checkOut: string, roomNumber: string | null, guestName: string }>, refreshing: boolean, onRefresh: () => void }} props
 */
function DeparturesStep({ overdue, refreshing, onRefresh }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">{t('nightAudit.step.departures')}</h2>
        <Button variant="outline" size="sm" icon="rotateCcw" disabled={refreshing} onClick={onRefresh}>
          {t('nightAudit.departures.refresh')}
        </Button>
      </div>
      {overdue.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('nightAudit.departures.none')}</p>
      ) : (
        <>
          <Alert tone="warning">{t('nightAudit.departures.blocked', { count: overdue.length })}</Alert>
          <ul className="divide-y divide-line rounded-card border border-line">
            {overdue.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span>
                  <span className="font-medium text-ink">{row.confirmationCode}</span>{' '}
                  <span className="text-ink-muted">
                    {t('nightAudit.departures.row', { room: row.roomNumber ?? '—', guest: row.guestName, date: formatDate(row.checkOut) })}
                  </span>
                </span>
                <Link to={`/rezervasyonlar/${row.id}`} className="font-semibold text-ink underline-offset-2 hover:underline">
                  {t('nightAudit.departures.open')}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** @param {{ noShows: Array<{ id: string, confirmationCode: string, checkIn: string }> }} props */
function NoShowStep({ noShows }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold text-ink">{t('nightAudit.step.noShows')}</h2>
      {noShows.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('nightAudit.noShow.none')}</p>
      ) : (
        <>
          <p className="text-sm text-ink-muted">{t('nightAudit.noShow.willMark', { count: noShows.length })}</p>
          <ul className="divide-y divide-line rounded-card border border-line">
            {noShows.map((row) => (
              <li key={row.id} className="flex items-center justify-between px-4 py-2 text-sm">
                <span className="font-medium text-ink">{row.confirmationCode}</span>
                <span className="text-ink-muted">{t('nightAudit.noShow.checkIn', { date: formatDate(row.checkIn) })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** @param {{ inHouse: number, businessDay: string }} props */
function RoomChargeStep({ inHouse, businessDay }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold text-ink">{t('nightAudit.step.roomCharges')}</h2>
      <p className="text-sm text-ink-muted">{t('nightAudit.roomCharge.hint', { count: inHouse, day: businessDay })}</p>
    </div>
  );
}

/** @param {{ methods: Array<{ method: string, expected: string }>, counted: Record<string, string>, invalid: string[], setCounted: Function, currency: string }} props */
function CashCountStep({ methods, counted, invalid, setCounted, currency }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold text-ink">{t('nightAudit.step.cashCount')}</h2>
      <p className="text-sm text-ink-muted">{t('nightAudit.cashCount.hint')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {methods.map((row) => (
          <Input
            key={row.method}
            label={t('nightAudit.cashCount.label', { method: methodLabel(row.method), expected: formatMoney(row.expected, currency) })}
            inputMode="decimal"
            placeholder={row.expected}
            value={counted[row.method] ?? ''}
            error={invalid.includes(row.method) ? t('nightAudit.cashCount.invalid') : undefined}
            onChange={(event) => setCounted((prev) => ({ ...prev, [row.method]: event.target.value }))}
          />
        ))}
      </div>
    </div>
  );
}

/** @param {{ methods: Array<{ method: string, expected: string }>, amounts: Record<string, string>, currency: string }} props */
function VarianceStep({ methods, amounts, currency }) {
  const rows = methods.map((row) => ({ ...row, counted: amounts[row.method], diff: variance(amounts[row.method], row.expected) }));
  const total = rows.reduce((acc, row) => acc + Number(row.diff), 0).toFixed(2);
  const t = useT();
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold text-ink">{t('nightAudit.step.variance')}</h2>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-ink-muted">
            <th className="py-2">{t('nightAudit.variance.method')}</th>
            <th className="py-2 text-right">{t('nightAudit.variance.expected')}</th>
            <th className="py-2 text-right">{t('nightAudit.variance.counted')}</th>
            <th className="py-2 text-right">{t('nightAudit.step.variance')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.method} className="border-b border-line/60">
              <td className="py-2">{methodLabel(row.method)}</td>
              <td className="py-2 text-right tabular-nums">{formatMoney(row.expected, currency)}</td>
              <td className="py-2 text-right tabular-nums">{formatMoney(row.counted, currency)}</td>
              <td className={`py-2 text-right tabular-nums font-semibold ${Number(row.diff) < 0 ? 'text-sec-strong' : Number(row.diff) > 0 ? 'text-ink' : 'text-ink-muted'}`}>
                {formatMoney(row.diff, currency)}
              </td>
            </tr>
          ))}
          <tr className="font-bold text-ink">
            <td className="py-2">{t('nightAudit.variance.total')}</td>
            <td />
            <td />
            <td className="py-2 text-right tabular-nums">{formatMoney(total, currency)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** @param {any} props */
function CloseStep({ status, note, setNote, waiveNoShowFees, setWaiveNoShowFees, currency, methods, amounts }) {
  const total = methods.reduce((acc, row) => acc + Number(amounts[row.method]), 0).toFixed(2);
  const t = useT();
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-ink">{t('nightAudit.closeDay')}</h2>
      <ul className="space-y-1 text-sm text-ink-muted">
        <li>{t('nightAudit.close.businessDay')} <strong className="text-ink">{status.businessDay}</strong></li>
        <li>{t('nightAudit.close.noShows')} <strong className="text-ink">{status.noShows.length}</strong></li>
        <li>{t('nightAudit.close.roomCharges')} <strong className="text-ink">{t('nightAudit.close.rooms', { count: status.inHouse })}</strong></li>
        <li>{t('nightAudit.close.countedTotal')} <strong className="text-ink">{formatMoney(total, currency)}</strong></li>
      </ul>
      {status.noShows.length > 0 && (
        <Checkbox
          label={t('nightAudit.close.waive')}
          hint={t('nightAudit.close.waiveHint')}
          checked={waiveNoShowFees}
          onChange={(event) => setWaiveNoShowFees(event.target.checked)}
        />
      )}
      <Textarea label={t('nightAudit.close.note')} rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder={t('nightAudit.close.notePlaceholder')} />
      <Alert tone="warning" title={t('nightAudit.close.warningTitle')}>{t('nightAudit.close.warning')}</Alert>
    </div>
  );
}
