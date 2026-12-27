import { Link } from 'react-router-dom';
import { Badge, Card, Icon, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { longDay, useDashboardBudget } from '../../lib/dashboard.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { QueryError } from '../activity/shared.jsx';

const TONE_CLASS = Object.freeze({ GOOD: 'text-success-ink', BAD: 'text-danger-ink', NEUTRAL: 'text-ink-muted' });

const number = (value, digits = 0) => new Intl.NumberFormat(getIntlLocale(), { maximumFractionDigits: digits }).format(value);
const signOf = (value) => (value > 0 ? '+' : value < 0 ? '−' : '');

/**
 * Günün bütçe karşılaştırması (107, paket C): dün gece, bu gece ve ay başından düne; her hücrede gerçekleşen, hedef ve
 * fark. Hedef aylık bütçeden günlere bölünür. Bütçe yoksa nereden girileceği söylenir.
 */
export function BudgetCard() {
  const t = useT();
  const can = useCan();
  const query = useDashboardBudget({ enabled: true });
  const data = query.data;
  return (
    <Card
      title={t('dashboard.budget.title')}
      description={data?.basis ? t('dashboard.budget.description') : undefined}
      actions={
        <span className="flex items-center gap-3">
          {data?.basis?.status === 'DRAFT' && <Badge tone="warning" dot={false}>{t('dashboard.budget.draft')}</Badge>}
          <Link to="/butce/sapma" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink hover:underline">
            {t('dashboard.budget.all')} <Icon name="arrowRight" className="size-4" />
          </Link>
        </span>
      }
    >
      {query.isPending && <Spinner label={t('common.loading')} className="py-6" />}
      {query.isError && <QueryError query={query} title={t('dashboard.budget.loadFailed')} />}
      {data && !data.basis && (
        <p className="py-4 text-center text-sm text-ink-muted">
          {t('dashboard.budget.empty', { year: data.businessDate.slice(0, 4) })}{' '}
          {can(PERMISSIONS.BUDGET_MANAGE) && (
            <Link to="/butce/plan" className="font-semibold text-info-ink underline-offset-2 hover:underline">
              {t('dashboard.budget.create')}
            </Link>
          )}
        </p>
      )}
      {data?.basis && <BudgetTable periods={data.periods} currency={data.currency} />}
    </Card>
  );
}

/** @param {{ periods: any[], currency: string }} props */
function BudgetTable({ periods, currency }) {
  const t = useT();
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
        <thead className="text-left text-xs text-ink-muted">
          <tr>
            <th scope="col" className="px-2 py-2 font-bold"><span className="sr-only">{t('dashboard.budget.colMetric')}</span></th>
            {periods.map((period) => (
              <th key={period.key} scope="col" className="px-2 py-2 text-right align-bottom font-bold">
                {t(`dashboard.budget.period.${period.key}`)}
                <span className="block font-normal">{period.key === 'MONTH_TO_DATE' ? t('dashboard.budget.until', { date: longDay(period.to) }) : longDay(period.from)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods[0].metrics.map((metric, index) => (
            <tr key={metric.key} className="border-t border-line align-top">
              <th scope="row" className="px-2 py-2 text-left font-semibold text-ink">{t(`dashboard.budget.metric.${metric.key}`)}</th>
              {periods.map((period) => (
                <td key={period.key} className="px-2 py-2 text-right tabular-nums">
                  <MetricCell metric={period.metrics[index]} currency={currency} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Gerçekleşen, altında hedef ve fark. @param {{ metric: any, currency: string }} props */
function MetricCell({ metric, currency }) {
  const t = useT();
  const show = (value) => {
    if (value === null) return '—';
    if (metric.unit === 'PCT') return t('dashboard.percent', { value: number(value, 1) });
    return metric.unit === 'COUNT' ? number(value) : formatMoney(value, currency);
  };
  const difference = metric.difference === null ? null : Number(metric.difference);
  const change =
    difference === null
      ? null
      : metric.unit === 'PCT'
        ? t('dashboard.budget.points', { value: `${signOf(difference)}${number(Math.abs(difference), 1)}` })
        : metric.differencePct === null
          ? null
          : `${signOf(metric.differencePct)}${t('dashboard.percent', { value: number(Math.abs(metric.differencePct), 1) })}`;
  return (
    <>
      <span className="block font-bold text-ink">{show(metric.actual)}</span>
      <span className="block text-xs text-ink-muted">{metric.plan === null ? t('dashboard.budget.noTarget') : t('dashboard.budget.target', { value: show(metric.plan) })}</span>
      {change && <span className={`block text-xs font-semibold ${TONE_CLASS[metric.tone]}`}>{change}</span>}
    </>
  );
}
