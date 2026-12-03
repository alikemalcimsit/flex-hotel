import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Card, Select } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { DEPRECIATION_SOURCE_TONES, assetPath, exportDepreciationExcel, monthlyShare } from '../../lib/assets.js';
import { useDepreciation, useDepreciationAction } from '../../lib/assetQueries.js';
import { formatDate, formatDateTime, formatMoney, formatPercent } from '../../lib/format.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError } from '../../store/toast.js';
import { useAssetAccess } from './AssetFields.jsx';

/** Yıl seçicisinde bu yıldan geriye / ileriye kaç yıl. */
const YEARS_BACK = 8;
const YEARS_AHEAD = 5;

/**
 * Yıllık amortisman tablosu (modül 46, VUK yıllık doğrusal): seçilen yılda defterdeki her demirbaşın dönem başı
 * birikmişi, yıl payı, dönem sonu birikmişi ve net değeri; kategori özetleri. Kaydedilmemiş yıl plandır; "yılı
 * kaydet" payları kilitler (yıllar ardışık), yalnız son kaydedilen yıl geri alınır. Aylık pay (yıllık / 12) yönetim
 * raporları içindir. Excel mali müşavire.
 */
export function AssetDepreciationPage() {
  const t = useT();
  const { today } = useHotelToday();
  const currentYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const query = useDepreciation(year);
  const years = Array.from({ length: YEARS_BACK + YEARS_AHEAD + 1 }, (_, index) => currentYear + YEARS_AHEAD - index);
  return (
    <div className="flex flex-col gap-4">
      <Select
        label={t('assets.dep.year')}
        name="depreciation-year"
        className="w-full sm:w-40"
        value={String(year)}
        onChange={(event) => setYear(Number(event.target.value))}
        options={years.map((value) => ({ value: String(value), label: String(value) }))}
      />
      {query.data ? <DepreciationView table={query.data} isFetching={query.isFetching} /> : <QueryFallback query={query} errorTitle={t('assets.dep.loadFailed')} />}
    </div>
  );
}

/** @param {{ table: any, isFetching: boolean }} props */
function DepreciationView({ table, isFetching }) {
  const t = useT();
  const access = useAssetAccess();
  const action = useDepreciationAction();
  const [confirm, setConfirm] = useState(null);
  const [exporting, setExporting] = useState(false);
  const posted = table.status === 'POSTED';

  function run(path) {
    action.mutate(
      { path, year: table.year, message: path === 'post' ? t('assets.dep.posted', { year: table.year }) : t('assets.dep.reversed', { year: table.year }) },
      { onSettled: () => setConfirm(null) },
    );
  }

  async function exportExcel() {
    setExporting(true);
    try {
      await exportDepreciationExcel(table);
    } catch (failure) {
      toastError(t('assets.dep.excelFailed', { message: failure.message }));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className={`flex flex-col gap-4 transition-opacity ${isFetching ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={posted ? 'success' : 'info'}>{posted ? t('assets.depSource.POSTED') : t('assets.dep.notPosted')}</Badge>
          {table.run && (
            <span className="text-ink-muted">
              {t('assets.dep.runInfo', { date: formatDateTime(table.run.postedAt), user: table.run.postedBy, count: table.run.assetCount })}
            </span>
          )}
          {!posted && table.lastPostedYear && <span className="text-ink-muted">{t('assets.dep.lastPostedYear', { year: table.lastPostedYear })}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" icon="download" onClick={exportExcel} disabled={exporting || table.rows.length === 0}>
            {exporting ? t('assets.dep.preparing') : 'Excel'}
          </Button>
          {access.finance && table.canReverse && (
            <Button type="button" variant="dangerSoft" icon="rotateCcw" onClick={() => setConfirm('reverse')}>
              {t('assets.dep.reverse')}
            </Button>
          )}
          {access.finance && table.canPost && (
            <Button type="button" icon="check" onClick={() => setConfirm('post')}>
              {t('assets.dep.postYear', { year: table.year })}
            </Button>
          )}
        </div>
      </div>
      {!posted && !table.canPost && table.postBlockReason && access.finance && (
        <Alert tone="info" title={t('assets.dep.cannotPost')}>
          {table.postBlockReason}
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Total label={t('assets.col.cost')} value={table.totals.cost} />
        <Total label={t('assets.dep.accumulatedStart')} value={table.totals.accumulatedStart} />
        <Total label={t('assets.dep.yearDepreciation', { year: table.year })} value={table.totals.amount} hint={t('assets.dep.monthlyHint', { amount: formatMoney(monthlyShare(table.totals.amount)) })} strong />
        <Total label={t('assets.dep.bookValueEnd')} value={table.totals.bookValueEnd} />
      </div>

      {table.categories.length > 0 && (
        <Card title={t('assets.dep.categorySummary')}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="px-3 py-2">{t('assets.col.category')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.count')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.col.cost')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.yearShare')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.monthly')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.accumulated')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.col.bookValue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {table.categories.map((row) => (
                  <tr key={row.categoryId}>
                    <td className="px-3 py-2 font-semibold">{row.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{row.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.cost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.amount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{formatMoney(monthlyShare(row.amount))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.accumulatedEnd)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.bookValueEnd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title={t('assets.dep.rowsTitle', { count: table.rows.length })} description={t('assets.dep.rowsHint')}>
        {table.rows.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('assets.dep.noRows')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="px-3 py-2">{t('assets.col.asset')}</th>
                  <th className="px-3 py-2">{t('assets.list.purchase')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.col.cost')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.rate')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.start')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.yearShare')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.dep.end')}</th>
                  <th className="px-3 py-2 text-right">{t('assets.col.bookValue')}</th>
                  <th className="px-3 py-2">{t('assets.col.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {table.rows.map((row) => (
                  <tr key={row.assetId}>
                    <td className="px-3 py-2">
                      <Link to={assetPath(row.assetId)} className="font-semibold hover:underline">
                        {row.name}
                      </Link>
                      <span className="block text-xs text-ink-muted">
                        <span className="font-mono">{row.code}</span> · {row.categoryName}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">{formatDate(row.purchaseDate)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.cost)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-xs tabular-nums">
                      {formatPercent(row.ratePct)} · {t('assets.dep.years', { years: row.usefulLifeYears })}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.accumulatedStart)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatMoney(row.amount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.accumulatedEnd)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(row.bookValueEnd)}</td>
                    <td className="px-3 py-2">
                      {row.disposedOn ? (
                        <span className="text-xs text-ink-muted">{t('assets.dep.disposedOn', { date: formatDate(row.disposedOn) })}</span>
                      ) : (
                        <Badge tone={DEPRECIATION_SOURCE_TONES[row.source]} dot={false}>
                          {row.source === 'NONE' ? t('assets.dep.notDepreciated') : t(`assets.depSource.${row.source}`)}
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirm === 'post'}
        title={t('assets.dep.postTitle', { year: table.year })}
        message={t('assets.dep.postMessage', { count: table.rows.filter((row) => Number(row.amount) > 0).length, amount: formatMoney(table.totals.amount) })}
        confirmLabel={t('common.save')}
        confirmVariant="primary"
        confirmIcon="check"
        onConfirm={() => run('post')}
        onClose={() => setConfirm(null)}
        isPending={action.isPending}
      />
      <ConfirmDialog
        open={confirm === 'reverse'}
        title={t('assets.dep.reverseTitle', { year: table.year })}
        message={t('assets.dep.reverseMessage', { year: table.year })}
        confirmLabel={t('assets.dep.undo')}
        confirmIcon="rotateCcw"
        onConfirm={() => run('reverse')}
        onClose={() => setConfirm(null)}
        isPending={action.isPending}
      />
    </div>
  );
}

/** @param {{ label: string, value: string, hint?: string, strong?: boolean }} props */
function Total({ label, value, hint, strong = false }) {
  return (
    <div className="rounded-card bg-surface p-4 shadow-soft">
      <span className="block text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</span>
      <span className={`mt-1 block tabular-nums ${strong ? 'text-2xl font-bold' : 'text-xl font-semibold'}`}>{formatMoney(value)}</span>
      {hint && <span className="mt-0.5 block text-xs text-ink-muted">{hint}</span>}
    </div>
  );
}
