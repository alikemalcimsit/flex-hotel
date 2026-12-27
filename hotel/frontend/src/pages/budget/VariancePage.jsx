import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BUDGET_MONTHS, BUDGET_SCOPES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { tNow } from '../../i18n/translate.js';
import { apiPost } from '../../lib/api.js';
import { budgetKeys, useBudgetLive, useCommentary, useVariance } from '../../lib/budget.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError } from '../../store/toast.js';
import { QueryError } from '../activity/shared.jsx';
import { BudgetTabs, YearPicker, useBudgetYearParam } from './BudgetTabs.jsx';

const KIND_ORDER = Object.freeze(['REVENUE', 'KPI', 'CASH', 'EXPENSE']);
const pctFormatter = () => new Intl.NumberFormat(getIntlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Yüzde metni ("%8,6" / "8.6%"). @param {number} value */
const pctText = (value) => tNow('budget.variance.pct', { value: pctFormatter().format(value) });

/** Sapmanın görünümü: olumlu yeşil, olumsuz kırmızı; işaret yazıyla da (yalnız renge dayanmaz). */
const TONE_CLASS = Object.freeze({ GOOD: 'text-success-ink', BAD: 'text-danger-ink', NEUTRAL: 'text-ink-soft' });

/** Farkın işareti (eksi için gerçek eksi işareti). @param {number} value */
const sign = (value) => (value > 0 ? '+' : value < 0 ? '−' : '');

/** İşaretli yüzde: "+%8,6" / "−%96,6" (işaret yüzde işaretinden önce). @param {number | null} value */
const signedPct = (value) => (value === null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${pctText(Math.abs(value))}`);

/**
 * Sapma raporu (modül 27): seçilen ayın ya da yılbaşından o aya kadarın plan /
 * gerçekleşen / fark / fark %'si; gelir, gider ve brüt faaliyet kârı; oda
 * gelirinin doluluk ve fiyat etkisi; AI yorumu.
 */
export function VariancePage() {
  const t = useT();
  const scopeOptions = BUDGET_SCOPES.map((value) => ({ value, label: t(`budget.scope.${value}`) }));
  const monthOptions = Array.from({ length: BUDGET_MONTHS }, (_, index) => ({ value: String(index + 1), label: t(`budget.month.${index}`) }));
  const can = useCan();
  const { year, setYear, currentYear } = useBudgetYearParam();
  const { today } = useHotelToday();
  useBudgetLive();
  // Varsayılan ay: geçmiş yılda Aralık, bu yıl geçen ay (kapanmış son ay), gelecek yılda Ocak.
  const thisMonth = Number((today ?? '').slice(5, 7)) || 1;
  const defaultMonth = year < currentYear ? 12 : year > currentYear ? 1 : Math.max(1, thisMonth - 1);
  const [month, setMonth] = useState(/** @type {number | null} */ (null));
  const [scope, setScope] = useState('MONTH');
  const params = { year, month: month ?? defaultMonth, scope };
  const report = useVariance(params);
  const data = report.data;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t('budget.variance.title')} description={t('budget.variance.description')} />
      <BudgetTabs year={year} />
      <div className="flex flex-wrap items-end gap-3">
        <YearPicker year={year} currentYear={currentYear} onChange={setYear} />
        <Select label={t('budget.variance.month')} compact value={String(params.month)} onChange={(event) => setMonth(Number(event.target.value))} options={monthOptions} className="w-36" />
        <ChoiceChips label={t('budget.variance.scope')} required options={scopeOptions} value={scope} onChange={setScope} />
      </div>

      {report.isPending && <Spinner label={t('budget.variance.preparing')} className="py-12" />}
      {report.isError && <QueryError query={report} title={t('budget.variance.loadFailed')} />}
      {data && !data.basis && (
        <EmptyState icon="wallet" title={t('budget.variance.noBudget', { year })} description={t('budget.variance.noBudgetHint')} action={<Link to={`/butce/plan?yil=${year}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">{t('budget.variance.goToBudget')}</Link>} />
      )}
      {data && data.basis && (
        <div className={`grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] ${report.isFetching && !report.isPending ? 'opacity-70' : ''}`}>
          <Card title={`${data.period.label} · ${t(`budget.scope.${data.scope}`)}`} description={basisNote(data, t)}>
            {data.period.months.length === 0 ? (
              <EmptyState icon="clock" title={t('budget.variance.noActuals')} description={t('budget.variance.noActualsHint')} />
            ) : (
              <VarianceTable data={data} />
            )}
          </Card>
          <div className="flex flex-col gap-5">
            <DriversCard data={data} />
            <CommentaryCard params={params} canRequest={can(PERMISSIONS.BUDGET_MANAGE)} hasData={data.period.months.length > 0} />
          </div>
        </div>
      )}
    </div>
  );
}

/** @param {any} data */
function basisNote(data, t) {
  const parts = [data.basis.status === 'APPROVED' ? t('budget.variance.basisApproved', { version: data.basis.version }) : t('budget.variance.basisDraft', { version: data.basis.version })];
  if (data.period.partial) parts.push(t('budget.variance.partial', { month: t(`budget.month.${data.period.partial.month - 1}`), pct: pctText(data.period.partial.sharePct) }));
  parts.push(t('budget.variance.amounts', { currency: data.currency }));
  return parts.join(' · ');
}

/** Adet: "1.240". @param {number} value */
const countText = (value) => new Intl.NumberFormat(getIntlLocale(), { maximumFractionDigits: 0 }).format(value);

/**
 * Hücre biçimleri (para, yüzde, işaretli fark).
 * @param {string} currency
 */
function formatters(currency) {
  const money = (value) => (value === null ? '—' : formatMoney(value, currency));
  const signedMoney = (value) => (value === null ? '—' : `${sign(Number(value))}${formatMoney(Math.abs(Number(value)).toFixed(2), currency)}`);
  return {
    money,
    show: (row, value) => (value === null ? '—' : row.unit === 'PCT' ? pctText(value) : row.unit === 'COUNT' ? countText(value) : money(value)),
    difference: (row) => {
      if (row.difference === null) return '—';
      const value = Number(row.difference);
      if (row.unit === 'PCT') return `${sign(value)}${tNow('budget.variance.points', { value: pctFormatter().format(Math.abs(value)) })}`;
      if (row.unit === 'COUNT') return `${sign(value)}${countText(Math.abs(value))}`;
      return signedMoney(row.difference);
    },
    signedMoney,
  };
}

/** @param {{ data: any }} props */
function VarianceTable({ data }) {
  const t = useT();
  const format = formatters(data.currency);
  const groups = KIND_ORDER.map((kind) => ({ kind, rows: data.rows.filter((row) => row.kind === kind) })).filter((group) => group.rows.length);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-sm">
        <thead className="text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
          <tr>
            <th scope="col" className="px-2 py-2 font-bold">{t('budget.colItem')}</th>
            <th scope="col" className="px-2 py-2 text-right font-bold">{t('budget.variance.colPlan')}</th>
            <th scope="col" className="px-2 py-2 text-right font-bold">{t('budget.variance.colActual')}</th>
            <th scope="col" className="px-2 py-2 text-right font-bold">{t('budget.variance.colDifference')}</th>
            <th scope="col" className="px-2 py-2 text-right font-bold">{t('budget.variance.colDifferencePct')}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <GroupBlock key={group.kind} group={group} format={format} />
          ))}
          <TotalRow label={t('budget.variance.revenueTotal')} total={data.totals.revenue} format={format} />
          <TotalRow label={t('budget.variance.expenseTotal')} total={data.totals.expense} format={format} incomplete={!data.totals.expense.complete} />
          <TotalRow label={t('budget.variance.gop')} total={data.totals.gop} format={format} incomplete={!data.totals.gop.complete} strong />
        </tbody>
      </table>
      {!data.totals.expense.complete && (
        <p className="mt-3 text-sm text-warning-ink">
          {t('budget.variance.missingActuals')}{' '}
          <Link to={`/butce/gerceklesen?yil=${data.year}`} className="font-semibold underline-offset-2 hover:underline">
            {t('budget.variance.enterActuals')}
          </Link>
        </p>
      )}
    </div>
  );
}

/** @param {{ group: { kind: string, rows: any[] }, format: ReturnType<typeof formatters> }} props */
function GroupBlock({ group, format }) {
  const t = useT();
  return (
    <>
      <tr className="border-t border-line">
        <th colSpan={5} scope="colgroup" className="px-2 pb-1 pt-3 text-left text-xs font-bold uppercase tracking-[0.08em] text-ink-muted">
          {t(`budget.kind.${group.kind}`)}
        </th>
      </tr>
      {group.rows.map((row) => (
        <tr key={row.item} className="border-t border-line/60">
          <th scope="row" className="px-2 py-1.5 text-left font-semibold text-ink">
            {row.label}
            {row.source === 'MANUAL' && !row.complete && (
              <Badge tone="warning" className="ml-2">
                {t('budget.variance.incomplete')}
              </Badge>
            )}
          </th>
          <td className="px-2 py-1.5 whitespace-nowrap text-right tabular-nums">{format.show(row, row.plan)}</td>
          <td className="px-2 py-1.5 whitespace-nowrap text-right tabular-nums">{format.show(row, row.actual)}</td>
          <td className={`px-2 py-1.5 whitespace-nowrap text-right font-semibold tabular-nums ${TONE_CLASS[row.tone]}`}>{format.difference(row)}</td>
          <td className={`px-2 py-1.5 whitespace-nowrap text-right tabular-nums ${TONE_CLASS[row.tone]}`}>
            {signedPct(row.differencePct)}
          </td>
        </tr>
      ))}
    </>
  );
}

/** @param {{ label: string, total: any, format: ReturnType<typeof formatters>, incomplete?: boolean, strong?: boolean }} props */
function TotalRow({ label, total, format, incomplete = false, strong = false }) {
  const t = useT();
  const { money } = format;
  return (
    <tr className={`border-t bg-surface-muted ${strong ? 'border-line-strong font-bold' : 'border-line font-semibold'}`}>
      <th scope="row" className="px-2 py-2 text-left text-ink">
        {label}
        {incomplete && <span className="ml-2 text-xs font-normal text-warning-ink">{t('budget.variance.incompleteParen')}</span>}
      </th>
      <td className="px-2 py-2 whitespace-nowrap text-right tabular-nums">{money(total.plan)}</td>
      <td className="px-2 py-2 whitespace-nowrap text-right tabular-nums">{money(total.actual)}</td>
      <td className={`px-2 py-2 whitespace-nowrap text-right tabular-nums ${TONE_CLASS[total.tone]}`}>{format.signedMoney(total.difference)}</td>
      <td className={`px-2 py-2 whitespace-nowrap text-right tabular-nums ${TONE_CLASS[total.tone]}`}>
        {signedPct(total.differencePct)}
      </td>
    </tr>
  );
}

/** Oda gelirinin doluluk / fiyat etkisi. @param {{ data: any }} props */
function DriversCard({ data }) {
  const t = useT();
  const drivers = data.drivers.room;
  const money = (value) => formatMoney(value, data.currency);
  const signed = (value) => `${Number(value) > 0 ? '+' : ''}${money(value)}`;
  return (
    <Card title={t('budget.variance.driversTitle')} description={t('budget.variance.driversDescription')}>
      {!drivers ? (
        <p className="text-sm text-ink-soft">{t('budget.variance.driversMissing')}</p>
      ) : (
        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-soft">{t('budget.variance.occupancyEffect')}</dt>
            <dd className={`font-semibold tabular-nums ${Number(drivers.occupancyEffect) < 0 ? 'text-danger-ink' : 'text-success-ink'}`}>{signed(drivers.occupancyEffect)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-soft">{t('budget.variance.rateEffect')}</dt>
            <dd className={`font-semibold tabular-nums ${Number(drivers.rateEffect) < 0 ? 'text-danger-ink' : 'text-success-ink'}`}>{signed(drivers.rateEffect)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-line pt-2">
            <dt className="text-ink-soft">{t('budget.variance.nights')}</dt>
            <dd className="tabular-nums">
              {data.nights.sold} / {data.nights.planned ?? '—'}
            </dd>
          </div>
          {drivers.planGap !== null && Number(drivers.planGap) !== 0 && (
            <p className="text-xs text-ink-muted">
              {t(Number(drivers.planGap) > 0 ? 'budget.variance.planGapLow' : 'budget.variance.planGapHigh', { amount: money(Math.abs(Number(drivers.planGap)).toFixed(2)) })}
            </p>
          )}
        </dl>
      )}
    </Card>
  );
}

/** @param {{ params: { year: number, month: number, scope: string }, canRequest: boolean, hasData: boolean }} props */
function CommentaryCard({ params, canRequest, hasData }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useCommentary(params);
  const request = useMutation({
    mutationFn: () => apiPost('/budgets/commentary', params),
    onSuccess: (data) => queryClient.setQueryData(budgetKeys.commentary(params), data),
    onError: (error) => toastError(error.message),
  });
  const data = query.data;
  const commentary = data?.commentary;
  const pending = commentary?.status === 'PENDING';
  return (
    <Card
      title={t('budget.variance.aiTitle')}
      description={t('budget.variance.aiDescription')}
      actions={
        canRequest && data?.available && hasData ? (
          <Button size="sm" icon="sparkles" onClick={() => request.mutate()} disabled={pending || request.isPending}>
            {commentary ? t('budget.variance.recomment') : t('budget.variance.comment')}
          </Button>
        ) : null
      }
    >
      {query.isPending && <Spinner className="py-4" />}
      {query.isError && <p className="text-sm text-danger-ink">{t('budget.variance.aiLoadFailed')}</p>}
      {data && !data.available && <Alert tone="info" title={t('budget.variance.aiUnavailable')}>{t('budget.variance.aiUnavailableBody', { reason: data.reason })}</Alert>}
      {pending && <Spinner label={t('budget.variance.aiWriting')} className="py-4" />}
      {commentary?.status === 'READY' && (
        <div className="flex flex-col gap-2">
          <p className="text-sm leading-6 text-ink">{commentary.text}</p>
          <p className="text-xs text-ink-muted">{t('budget.variance.aiFooter', { model: commentary.model, time: formatDateTime(commentary.completedAt) })}</p>
        </div>
      )}
      {commentary?.status === 'FAILED' && <Alert tone="warning" title={t('budget.variance.aiFailed')}>{commentary.failureReason}</Alert>}
      {data?.available && !commentary && <p className="text-sm text-ink-soft">{hasData ? t('budget.variance.aiNotRequested') : t('budget.variance.aiNoData')}</p>}
    </Card>
  );
}
