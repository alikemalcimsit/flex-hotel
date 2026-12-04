import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { GL_DEPARTMENTS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Checkbox, Icon, Input, Select, Spinner } from '@hotelos/ui';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { monthStart } from '../../lib/accounting.js';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { ledgerPeriodEnd } from '../../lib/ledgerPeriod.js';
import { closingSides, onlyActiveRows, parentIdsOf, signedBalanceText, toggleCollapsed, visibleTreeRows } from '../../lib/ledgerTree.js';
import { useHotelToday } from '../../lib/useHotel.js';

const INDENT_REM = 1.1;

/**
 * Mizan (modül 48): dönemdeki hesap toplamları ağaç görünümünde — devir, borç, alacak, borç / alacak kalanı;
 * üst hesaplar çocuklarının toplamı, daraltılabilir. "Yalnız hareketliler" varsayılan açık. Dip toplam, denge
 * rozeti ve fişlenmemiş hareket uyarısı; hesap satırı dönemi koruyarak ekstreye gider.
 */
export function TrialBalancePage() {
  const t = useT();
  const departmentOptions = [{ value: '', label: t('ledger.trial.allDepartments') }, ...GL_DEPARTMENTS.map((value) => ({ value, label: t(`ledger.department.${value}`) }))];
  const { today, businessDate } = useHotelToday();
  const periodEnd = ledgerPeriodEnd(today, businessDate);
  // Kullanıcı tarih seçene kadar dönem varsayılandan türer: iş günü bağlamla sonradan gelir.
  const [chosenPeriod, setPeriod] = useState(null);
  const period = chosenPeriod ?? { from: monthStart(periodEnd), to: periodEnd };
  const [onlyActive, setOnlyActive] = useState(true);
  const [department, setDepartment] = useState('');
  const [collapsed, setCollapsed] = useState(() => new Set());
  const filters = { ...period, onlyActive: onlyActive || undefined, department: department || undefined };
  const query = useQuery({
    queryKey: ledgerKeys.trialBalance(filters),
    queryFn: () => api(withQuery('/ledger/trial-balance', filters)),
    enabled: Boolean(period.from && period.to && period.from <= period.to),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    return visibleTreeRows(onlyActive ? onlyActiveRows(all) : all, collapsed);
  }, [data, onlyActive, collapsed]);
  const parents = useMemo(() => parentIdsOf(data?.rows ?? []), [data]);
  const currency = data?.currency ?? '';
  const periodQuery = `?from=${period.from}&to=${period.to}`;
  const unposted = (data?.unposted?.ledgerEntries ?? 0) + (data?.unposted?.treasuryMovements ?? 0);
  const money = (value) => (Number(value) ? formatMoney(value) : '');

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          data && (
            <Badge tone={data.balanced ? 'success' : 'danger'}>{data.balanced ? t('ledger.trial.balanced') : t('ledger.trial.unbalanced')}</Badge>
          )
        }
      >
        <Input label={t('ledger.common.from')} type="date" value={period.from} max={period.to} onChange={(event) => setPeriod({ ...period, from: event.target.value })} className="w-full sm:w-40" />
        <Input label={t('ledger.common.to')} type="date" value={period.to} min={period.from} onChange={(event) => setPeriod({ ...period, to: event.target.value })} className="w-full sm:w-40" />
        <Select label={t('ledger.common.department')} options={departmentOptions} value={department} onChange={(event) => setDepartment(event.target.value)} className="w-full sm:w-52" />
        <Checkbox label={t('ledger.trial.onlyActive')} name="trial-only-active" checked={onlyActive} onChange={(event) => setOnlyActive(event.target.checked)} className="pb-2.5" />
      </Toolbar>

      {unposted > 0 && (
        <Alert tone="warning" title={t('ledger.trial.unpostedTitle')}>
          {t('ledger.trial.unpostedBody', { entries: data.unposted.ledgerEntries, movements: data.unposted.treasuryMovements })}{' '}
          <Link to="/genel-muhasebe/ayarlar" className="font-semibold hover:underline">
            {t('ledger.common.syncLink')}
          </Link>
        </Alert>
      )}

      {query.isPending ? (
        <Spinner className="py-8" />
      ) : query.isError ? (
        <Alert tone="danger" title={t('ledger.trial.loadFailed')}>
          {query.error.message}
        </Alert>
      ) : (
        <div className={`overflow-hidden rounded-card bg-surface shadow-card transition-opacity ${query.isFetching ? 'opacity-60' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 font-bold">{t('ledger.common.code')}</th>
                  <th className="px-5 py-3.5 font-bold">{t('ledger.common.account')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right font-bold">{t('ledger.common.opening')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right font-bold">{t('ledger.common.debit')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right font-bold">{t('ledger.common.credit')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right font-bold">{t('ledger.trial.debitBalance')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right font-bold">{t('ledger.trial.creditBalance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-ink-muted">
                      {onlyActive ? t('ledger.trial.emptyActive') : t('ledger.trial.emptyChart')}
                    </td>
                  </tr>
                )}
                {rows.map((row) => {
                  const sides = closingSides(row.closing);
                  const isParent = parents.has(row.id);
                  return (
                    <tr key={row.id} className={`transition-colors hover:bg-surface-muted ${row.isPostable ? '' : 'font-semibold'}`}>
                      <td className="whitespace-nowrap px-5 py-2.5 tabular-nums">
                        <span className="inline-flex items-center gap-1" style={{ paddingLeft: `${row.depth * INDENT_REM}rem` }}>
                          {isParent ? (
                            <button type="button" aria-label={collapsed.has(row.id) ? t('ledger.common.expand') : t('ledger.common.collapse')} aria-expanded={!collapsed.has(row.id)} onClick={() => setCollapsed((current) => toggleCollapsed(current, row.id))} className="grid size-5 place-items-center rounded text-ink-muted hover:bg-black/[0.06] hover:text-ink">
                              <Icon name={collapsed.has(row.id) ? 'chevronRight' : 'chevronDown'} className="size-3.5" />
                            </button>
                          ) : (
                            <span className="inline-block size-5" />
                          )}
                          {row.code}
                        </span>
                      </td>
                      <td className="px-5 py-2.5">
                        <Link to={`/genel-muhasebe/hesaplar/${row.id}${periodQuery}`} className="hover:underline">
                          {row.name}
                        </Link>
                        {row.department && <span className="ml-2 text-xs font-normal text-ink-muted">{t(`ledger.department.${row.department}`)}</span>}
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{signedBalanceText(row.opening, (value) => formatMoney(value))}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{money(row.debit)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{money(row.credit)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{money(sides.debit)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{money(sides.credit)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {data && (
                <tfoot className="border-t-2 border-line-strong font-semibold">
                  <tr>
                    <td className="px-5 py-3" colSpan={2}>
                      {t('ledger.trial.totalLine', { from: formatDate(data.from), to: formatDate(data.to) })}
                      {currency ? ` · ${currency}` : ''}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{signedBalanceText(data.totals.opening, (value) => formatMoney(value))}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{formatMoney(data.totals.debit)}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{formatMoney(data.totals.credit)}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{money(closingSides(data.totals.closing).debit)}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums">{money(closingSides(data.totals.closing).credit)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
