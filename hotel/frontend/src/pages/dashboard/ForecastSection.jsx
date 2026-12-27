import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FORECAST_ALERT_LABELS,
  FORECAST_DAYS,
  FORECAST_THRESHOLD_MAX_PCT,
  FORECAST_THRESHOLD_MIN_GAP_PCT,
  FORECAST_THRESHOLD_MIN_PCT,
  forecastSettingsSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Input, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPut } from '../../lib/api.js';
import { dashboardKeys, longDay } from '../../lib/dashboard.js';
import { ALERT_HINTS, ALERT_STYLE, forecastKeys, signedNights, useForecast } from '../../lib/forecast.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { formatChange, formatPct } from '../../lib/reports.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { QueryError } from '../activity/shared.jsx';
import { ForecastChart, ForecastTable } from './ForecastChart.jsx';

/**
 * Önümüzdeki 30 gün (modül 25): doluluk tahmini grafiği (eldeki + tahmin),
 * gelir tahmini, kritik günler. Günlük durum ekranının bir bölümü; kendi
 * sorgusuyla yüklenir (bugünün kartlarını bekletmez), günlük durumun canlı
 * kanalıyla tazelenir. Tanımlar `contracts/forecast.js`.
 */
export function ForecastSection() {
  const t = useT();
  const can = useCan();
  const query = useForecast({ enabled: true });
  const [showTable, setShowTable] = useState(false);
  const [editing, setEditing] = useState(false);
  const data = query.data;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card
          title={t('dashboard.forecast.title', { days: data?.days ?? FORECAST_DAYS })}
          description={t('dashboard.forecast.description')}
          actions={
            <>
              {can(PERMISSIONS.FORECAST_MANAGE) && (
                <Button variant="ghost" size="sm" icon="settings" onClick={() => setEditing(true)}>
                  {t('dashboard.forecast.thresholds')}
                </Button>
              )}
              <Button variant="outline" size="sm" icon={showTable ? 'chart' : 'list'} onClick={() => setShowTable((value) => !value)} aria-pressed={showTable}>
                {showTable ? t('dashboard.forecast.chart') : t('dashboard.forecast.table')}
              </Button>
            </>
          }
        >
          {query.isPending && <Spinner label={t('dashboard.forecast.calculating')} className="py-12" />}
          {query.isError && <QueryError query={query} title={t('dashboard.forecast.loadFailed')} />}
          {data && (
            <div className={`flex flex-col gap-3 transition-opacity duration-200 ${query.isFetching && !query.isPending ? 'opacity-60' : ''}`}>
              <BasisNote forecast={data} />
              {data.otherCurrencyNights > 0 && (
                <Alert tone="warning" title={t('dashboard.forecast.otherCurrencyTitle', { count: data.otherCurrencyNights })}>
                  {t('dashboard.forecast.otherCurrencyBody', { currency: data.currency })}
                </Alert>
              )}
              {showTable ? <ForecastTable forecast={data} /> : <ForecastChart forecast={data} />}
            </div>
          )}
        </Card>
        <div className="flex flex-col gap-5">
          <RevenueForecast query={query} />
          <CriticalDays query={query} canOpenPlan={can(PERMISSIONS.ROOMS_VIEW)} />
        </div>
      </div>
      {editing && data && <ThresholdDialog initial={data.settings} onClose={() => setEditing(false)} />}
    </div>
  );
}

/**
 * Tahminin neye dayandığı: güvenilirliği okuyan görsün.
 * @param {{ forecast: any }} props
 */
function BasisNote({ forecast }) {
  const t = useT();
  const { LAST_YEAR: lastYear, RECENT: recent, NONE: none } = forecast.basisCounts;
  if (none === forecast.days) {
    return (
      <p className="rounded-control bg-surface-muted px-3 py-2 text-sm text-ink-soft">
        {t('dashboard.forecast.noBasis')}
      </p>
    );
  }
  const parts = [
    lastYear > 0 && t('dashboard.forecast.basisLastYear', { count: lastYear }),
    recent > 0 && t('dashboard.forecast.basisRecent', { count: recent }),
    none > 0 && t('dashboard.forecast.basisNone', { count: none }),
  ].filter(Boolean);
  return <p className="text-xs text-ink-muted">{t('dashboard.forecast.basis', { parts: parts.join(' · ') })}</p>;
}

/** @param {{ query: import('@tanstack/react-query').UseQueryResult<any> }} props */
function RevenueForecast({ query }) {
  const t = useT();
  const data = query.data;
  return (
    <Card title={t('dashboard.forecast.revenueTitle')} description={t('dashboard.forecast.revenueDescription')}>
      {query.isPending && <Spinner label={t('dashboard.forecast.calculatingShort')} className="py-6" />}
      {query.isError && <p className="text-sm text-danger-ink">{t('dashboard.forecast.loadFailedSentence')}</p>}
      {data && <RevenueFigures forecast={data} />}
    </Card>
  );
}

/** @param {{ forecast: any }} props */
function RevenueFigures({ forecast }) {
  const t = useT();
  const { totals, currency } = forecast;
  const money = (value) => formatMoney(value, currency);
  const expected = totals.forecast.pickupRevenue;
  const negative = expected.startsWith('-');
  const revenueChange = formatChange(totals.change.revenue, 'pct');
  const occupancyChange = formatChange(totals.change.occupancyPts, 'pts');
  return (
    <dl className="flex flex-col gap-3 text-sm">
      <div>
        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">{t('dashboard.forecast.forecastRevenue')}</dt>
        <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{money(totals.forecast.revenue)}</dd>
        <dd className="mt-0.5 text-ink-soft">
          {negative
            ? t('dashboard.forecast.revenueBreakdownNegative', { onBooks: money(totals.onBooks.revenue), amount: money(expected.slice(1)) })
            : t('dashboard.forecast.revenueBreakdown', { onBooks: money(totals.onBooks.revenue), amount: money(expected) })}
        </dd>
      </div>
      <div className="flex justify-between gap-3 border-t border-line pt-3">
        <dt className="text-ink-soft">{t('dashboard.forecast.lastYearSamePeriod')}</dt>
        <dd className="text-right tabular-nums">
          {money(totals.lastYear.revenue)} <span className="text-ink-muted">· {revenueChange.text}</span>
        </dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-ink-soft">{t('dashboard.forecast.forecastOccupancy')}</dt>
        <dd className="text-right tabular-nums">
          {formatPct(totals.forecast.occupancyPct)} <span className="text-ink-muted">· {t('dashboard.forecast.onBooksShort', { value: formatPct(totals.onBooks.occupancyPct) })}</span>
        </dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-ink-soft">{t('dashboard.forecast.lastYearOccupancy')}</dt>
        <dd className="text-right tabular-nums">
          {formatPct(totals.lastYear.occupancyPct)} <span className="text-ink-muted">· {occupancyChange.text}</span>
        </dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-ink-soft">{t('dashboard.forecast.forecastAdr')}</dt>
        <dd className="text-right tabular-nums">{totals.forecast.adr === null ? '—' : money(totals.forecast.adr)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-ink-soft">{t('dashboard.forecast.expectedPickup')}</dt>
        <dd className="text-right tabular-nums">{t('dashboard.forecast.roomNights', { value: signedNights(totals.forecast.pickup) })}</dd>
      </div>
    </dl>
  );
}

/** @param {{ query: import('@tanstack/react-query').UseQueryResult<any>, canOpenPlan: boolean }} props */
function CriticalDays({ query, canOpenPlan }) {
  const t = useT();
  const data = query.data;
  return (
    <Card
      title={t('dashboard.critical.title')}
      description={
        data
          ? t('dashboard.critical.description', { high: data.settings.highPct, low: data.settings.lowPct })
          : undefined
      }
    >
      {query.isPending && <Spinner label={t('dashboard.forecast.calculatingShort')} className="py-6" />}
      {query.isError && <p className="text-sm text-danger-ink">{t('dashboard.forecast.loadFailedSentence')}</p>}
      {data && data.alerts.length === 0 && (
        <EmptyState
          icon="check"
          title={t('dashboard.critical.emptyTitle')}
          description={
            data.basisCounts.NONE === data.days
              ? t('dashboard.critical.emptyNoBasis')
              : t('dashboard.critical.emptyWithin', { days: data.days })
          }
        />
      )}
      {data && data.alerts.length > 0 && (
        <ul className="flex max-h-[26rem] flex-col divide-y divide-line overflow-y-auto">
          {data.alerts.map((alert) => (
            <li key={alert.date} className="flex flex-col gap-1 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">{longDay(alert.date)}</span>
                <Badge tone={ALERT_STYLE[alert.alert].tone}>
                  <span aria-hidden="true">{ALERT_STYLE[alert.alert].glyph}</span> {t(`dashboard.forecastAlert.${alert.alert}`, FORECAST_ALERT_LABELS[alert.alert])}
                </Badge>
              </div>
              <p className="text-sm tabular-nums text-ink-soft">
                {t('dashboard.critical.line', {
                  onBooks: formatPct(alert.onBooks.occupancyPct),
                  sold: alert.onBooks.sold,
                  sellable: alert.sellable,
                  forecast: formatPct(alert.forecast.occupancyPct),
                })}
              </p>
              <p className="text-xs text-ink-muted">
                {ALERT_HINTS[alert.alert]}
                {canOpenPlan && (
                  <>
                    {' '}
                    <Link to={`/oda-plani?from=${alert.date}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">
                      {t('dashboard.critical.openPlan')}
                    </Link>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** @param {{ initial: { lowPct: number, highPct: number, updatedAt: string }, onClose: () => void }} props */
function ThresholdDialog({ initial, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ lowPct: String(initial.lowPct), highPct: String(initial.highPct) });
  const [errors, setErrors] = useState({});
  const mutation = useMutation({
    mutationFn: (body) => apiPut('/forecast/settings', body),
    onSuccess: async () => {
      // Tahmin ve bugünün doluluk kartı aynı eşikle renklenir: ikisi de tazelensin.
      await refresh();
      toastSuccess(t('dashboard.thresholds.saved'));
      onClose();
    },
    // Başkası bu arada değiştirdiyse ekrandaki değerler eskidir: yenisi gelsin.
    onError: (error) => (error?.code === 'STALE_WRITE' ? refresh() : undefined),
  });

  function refresh() {
    return Promise.all([queryClient.invalidateQueries({ queryKey: forecastKeys.all }), queryClient.invalidateQueries({ queryKey: dashboardKeys.today })]);
  }

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(forecastSettingsSchema, { ...values, expectedUpdatedAt: initial.updatedAt });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    mutation.mutate(checked.data);
  }

  return (
    <Modal open size="sm" title={t('dashboard.thresholds.title')} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {mutation.error && (
          <Alert tone="danger" title={t('dashboard.thresholds.saveFailed')}>
            {mutation.error.code === 'STALE_WRITE' ? t('dashboard.thresholds.stale') : mutation.error.message}
          </Alert>
        )}
        <p className="text-sm text-ink-soft">
          {t('dashboard.thresholds.hint', { min: FORECAST_THRESHOLD_MIN_PCT, max: FORECAST_THRESHOLD_MAX_PCT, gap: FORECAST_THRESHOLD_MIN_GAP_PCT })}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('dashboard.thresholds.low')} inputMode="numeric" value={values.lowPct} onChange={(event) => setValues({ ...values, lowPct: event.target.value })} error={errors.lowPct} />
          <Input label={t('dashboard.thresholds.high')} inputMode="numeric" value={values.highPct} onChange={(event) => setValues({ ...values, highPct: event.target.value })} error={errors.highPct} />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" icon="check" disabled={mutation.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
