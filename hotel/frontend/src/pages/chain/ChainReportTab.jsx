import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { chainReportQuerySchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { api, withQuery } from '../../lib/api.js';
import { CHANGE_TONES, chainKeys, withHotelRowIds } from '../../lib/chain.js';
import { formatMoney } from '../../lib/format.js';
import { downloadReportExcel } from '../../lib/reportChat.js';
import { formatChange, formatPct, fullDate, localDay, reportPresets } from '../../lib/reports.js';
import { validateWith } from '../../lib/validate.js';
import { toastError } from '../../store/toast.js';

/** Rapor ağır sorgudur (otel başına gelir raporu): aynı aralık bir dakika yeniden istenmez. */
const REPORT_STALE_MS = 60_000;

/** @param {{ value: number | null, unit?: 'pct' | 'pts' }} props */
function Change({ value, unit = 'pct' }) {
  const change = formatChange(value, unit);
  return <span className={`block text-xs ${CHANGE_TONES[change.direction]}`}>{change.text}</span>;
}

/**
 * Zincir raporu: seçilen aralıkta oteller karşılaştırmalı — doluluk, satılan / satılabilir oda, oda ve toplam gelir,
 * ADR, RevPAR; geçen yılın aynı dönemiyle (haftanın aynı günü). Rakamlar her otelin gelir raporundan (modül 23).
 * Para birimine göre toplam; Excel'e aktarılır.
 */
export function ChainReportTab() {
  const t = useT();
  const today = useMemo(() => localDay(), []);
  const presets = useMemo(() => reportPresets(today), [today]);
  const [preset, setPreset] = useState('THIS_MONTH');
  const [draft, setDraft] = useState({ from: presets[0].from, to: presets[0].to });
  const [params, setParams] = useState(draft);
  const [errors, setErrors] = useState({});
  const [exporting, setExporting] = useState(false);

  const report = useQuery({
    queryKey: chainKeys.report(params.from, params.to),
    queryFn: () => api(withQuery('/chain/report', params)),
    select: withHotelRowIds,
    staleTime: REPORT_STALE_MS,
    placeholderData: (previous) => previous,
  });

  function apply(next) {
    const checked = validateWith(chainReportQuerySchema, next);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setParams(checked.data);
  }

  function choosePreset(key) {
    const chosen = presets.find((item) => item.key === key);
    setPreset(key);
    const next = { from: chosen.from, to: chosen.to };
    setDraft(next);
    apply(next);
  }

  const data = report.data;

  async function exportExcel() {
    if (!data) return;
    setExporting(true);
    try {
      const rows = data.hotels.filter((row) => !row.error);
      await downloadReportExcel({
        title: t('chain.report.excelTitle', { group: data.group.name }),
        periodLabel: `${fullDate(data.from)} – ${fullDate(data.to)}`,
        dataset: {
          columns: [
            { key: 'name', label: t('chain.common.hotel'), kind: 'text' },
            { key: 'code', label: t('chain.report.code'), kind: 'text' },
            { key: 'currency', label: t('chain.common.currency'), kind: 'text' },
            { key: 'occupancyPct', label: t('chain.report.occupancyPct'), kind: 'percent' },
            { key: 'lyOccupancyPct', label: t('chain.report.lyOccupancyPct'), kind: 'percent' },
            { key: 'sold', label: t('chain.report.sold'), kind: 'number' },
            { key: 'sellable', label: t('chain.report.sellable'), kind: 'number' },
            { key: 'roomRevenue', label: t('chain.common.roomRevenue'), kind: 'money' },
            { key: 'lyRoomRevenue', label: t('chain.report.lyRoomRevenue'), kind: 'money' },
            { key: 'totalRevenue', label: t('chain.report.totalRevenue'), kind: 'money' },
            { key: 'adr', label: 'ADR', kind: 'money' },
            { key: 'revpar', label: 'RevPAR', kind: 'money' },
          ],
          rows: [
            ...rows.map((row) => ({ ...row, lyOccupancyPct: row.lastYear.occupancyPct, lyRoomRevenue: row.lastYear.roomRevenue })),
            ...data.totals.map((total) => ({
              ...total,
              name: t('chain.report.totalRow', { count: total.hotels }),
              code: '',
              lyOccupancyPct: total.lastYear.occupancyPct,
              lyRoomRevenue: total.lastYear.roomRevenue,
            })),
          ],
          notes: [
            t('chain.report.excelNote'),
            ...(data.hiddenHotels > 0 ? [t('chain.report.excelHidden', { count: data.hiddenHotels })] : []),
            ...(data.failedHotels > 0 ? [t('chain.report.excelFailed', { count: data.failedHotels })] : []),
          ],
        },
      });
    } catch (error) {
      toastError(t('chain.report.excelFailedToast', { message: error.message }));
    } finally {
      setExporting(false);
    }
  }

  const columns = [
    {
      key: 'name',
      header: t('chain.common.hotel'),
      render: (row) => (
        <div className="min-w-0">
          <span className="block truncate font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{row.code}</span>
        </div>
      ),
    },
    {
      key: 'occupancy',
      header: t('chain.common.occupancy'),
      className: 'whitespace-nowrap text-right tabular-nums',
      render: (row) => (row.error ? '—' : <><span className="font-semibold">{formatPct(row.occupancyPct)}</span><Change value={row.change.occupancyPts} unit="pts" /></>),
    },
    { key: 'sold', header: t('chain.report.soldSellable'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : `${row.sold.toLocaleString(getIntlLocale())} / ${row.sellable.toLocaleString(getIntlLocale())}`) },
    {
      key: 'roomRevenue',
      header: t('chain.common.roomRevenue'),
      className: 'whitespace-nowrap text-right tabular-nums',
      render: (row) => (row.error ? '—' : <>{formatMoney(row.roomRevenue, row.currency)}<Change value={row.change.roomRevenue} /></>),
    },
    { key: 'totalRevenue', header: t('chain.report.totalRevenue'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : formatMoney(row.totalRevenue, row.currency)) },
    { key: 'adr', header: 'ADR', className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : <>{formatMoney(row.adr, row.currency)}<Change value={row.change.adr} /></>) },
    { key: 'revpar', header: 'RevPAR', className: 'whitespace-nowrap text-right tabular-nums', render: (row) => (row.error ? '—' : <>{formatMoney(row.revpar, row.currency)}<Change value={row.change.revpar} /></>) },
    { key: 'state', header: '', render: (row) => (row.error ? <Badge tone="danger">{row.error}</Badge> : null) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setPreset('CUSTOM');
            apply(draft);
          }}
          noValidate
        >
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('chain.report.presets')}>
            {presets.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={preset === item.key}
                onClick={() => choosePreset(item.key)}
                className={`rounded-full border px-3 py-1 text-sm font-semibold ${preset === item.key ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-soft hover:border-ink'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Input label={t('chain.common.from')} type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} error={errors.from} className="w-44" />
            <Input label={t('chain.common.to')} type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} error={errors.to} className="w-44" />
            <Button type="submit" icon="refresh" disabled={report.isFetching}>{t('chain.report.run')}</Button>
            <Button variant="outline" icon="download" onClick={exportExcel} disabled={!data || exporting || report.isFetching}>
              {exporting ? t('chain.report.preparing') : t('chain.report.export')}
            </Button>
          </div>
        </form>
      </Card>

      {data && data.totals.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.totals.map((total) => (
            <Card key={total.currency}>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('chain.report.totalHeading', { count: total.hotels, currency: total.currency })}</p>
              <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-ink-muted">{t('chain.common.occupancy')}</p>
                  <p className="text-2xl font-bold tabular-nums text-ink">{formatPct(total.occupancyPct)}</p>
                  <Change value={total.change.occupancyPts} unit="pts" />
                </div>
                <div>
                  <p className="text-xs text-ink-muted">{t('chain.common.roomRevenue')}</p>
                  <p className="text-lg font-bold tabular-nums text-ink">{formatMoney(total.roomRevenue, total.currency)}</p>
                  <Change value={total.change.roomRevenue} />
                </div>
                <div>
                  <p className="text-xs text-ink-muted">ADR</p>
                  <p className="font-semibold tabular-nums text-ink">{formatMoney(total.adr, total.currency)}</p>
                </div>
                <div>
                  <p className="text-xs text-ink-muted">RevPAR</p>
                  <p className="font-semibold tabular-nums text-ink">{formatMoney(total.revpar, total.currency)}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {data?.hiddenHotels > 0 && <Alert tone="info">{t('chain.report.hidden', { count: data.hiddenHotels })}</Alert>}
      {data?.failedHotels > 0 && (
        <Alert tone="warning" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => report.refetch()}>{t('common.retry')}</Button>}>
          {t('chain.report.failed', { count: data.failedHotels })}
        </Alert>
      )}

      <div className={report.isFetching && data ? 'opacity-60 transition-opacity' : ''}>
        <DataTable
          columns={columns}
          rows={data?.hotels}
          isLoading={report.isPending}
          isFetching={report.isFetching}
          error={report.isError ? report.error : null}
          onRetry={() => report.refetch()}
          emptyTitle={t('chain.common.noHotelsTitle')}
          emptyHint={t('chain.common.noHotelsHint')}
        />
      </div>
      {data && (
        <p className="text-xs text-ink-muted">
          {t('chain.report.footnote', { from: fullDate(data.from), to: fullDate(data.to) })}
        </p>
      )}
    </div>
  );
}
