import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AGING_BUCKETS, LEDGER_ACCOUNT_TYPES } from '@hotelos/hotel-contracts';
import { Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { accountingKeys } from '../../lib/accounting.js';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';

const PAGE_SIZE = 25;
/** @param {(key: string) => string} t */
const sideOptions = (t) => [
  { value: 'DEBIT', label: t('accounting.aging.sideDebit') },
  { value: 'CREDIT', label: t('accounting.aging.sideCredit') },
];
/** @param {(key: string) => string} t */
const typeOptions = (t) => [{ value: '', label: t('accounting.common.allTypes') }, ...LEDGER_ACCOUNT_TYPES.map((value) => ({ value, label: t(`accounting.accountType.${value}`) }))];

/**
 * Yaşlandırma raporu (modül 47): açık bakiye vadesine göre dilimlere ayrılır — en eski borç önce kapanmış sayılır
 * (FIFO). Gecikmesi en büyük cari üstte; dip satırı süzgece göre toplam.
 */
export function AgingPage() {
  const t = useT();
  const [side, setSide] = useState('DEBIT');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [side, type]);
  const filters = { side, type: type || undefined, page, pageSize: PAGE_SIZE };
  const report = useQuery({ queryKey: accountingKeys.aging(filters), queryFn: () => api(withQuery('/accounting/accounts/aging', filters)), placeholderData: keepPreviousData });
  const currency = report.data?.currency ?? '';
  const totals = report.data?.totals;

  const columns = [
    {
      key: 'name',
      header: t('accounting.common.account'),
      render: (row) => (
        <Link to={`/muhasebe/cariler/${row.accountId}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">
            {row.code} · {t(`accounting.accountType.${row.type}`)} · {t('accounting.aging.oldestDue', { date: formatDate(row.oldestDue) })}
          </span>
        </Link>
      ),
    },
    { key: 'open', header: t('accounting.aging.open'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.open) },
    ...AGING_BUCKETS.map((bucket) => ({
      key: bucket.key,
      header: t(`accounting.agingBucket.${bucket.key}`),
      className: 'text-right tabular-nums',
      render: (row) => {
        const value = Number(row.buckets[bucket.key]);
        return <span className={bucket.key !== 'NOT_DUE' && value > 0 ? 'font-semibold text-sec-strong' : value ? '' : 'text-ink-muted'}>{value ? formatMoney(row.buckets[bucket.key]) : '—'}</span>;
      },
    })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Select label={t('accounting.aging.side')} name="aging-side" options={sideOptions(t)} value={side} onChange={(event) => setSide(event.target.value)} className="w-full sm:w-72" />
        <Select label={t('accounting.common.type')} name="aging-type" options={typeOptions(t)} value={type} onChange={(event) => setType(event.target.value)} className="w-full sm:w-40" />
      </Toolbar>
      {totals && Number(totals.open) > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <div className="rounded-card bg-surface p-4 shadow-soft">
            <span className="block text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('accounting.aging.totalOpen')}</span>
            <span className="mt-1 block text-xl font-bold tabular-nums">{formatMoney(totals.open, currency)}</span>
          </div>
          {AGING_BUCKETS.map((bucket) => (
            <div key={bucket.key} className="rounded-card bg-surface p-4 shadow-soft">
              <span className="block text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t(`accounting.agingBucket.${bucket.key}`)}</span>
              <span className={`mt-1 block text-xl font-bold tabular-nums ${bucket.key !== 'NOT_DUE' && Number(totals.buckets[bucket.key]) > 0 ? 'text-sec-strong' : ''}`}>{formatMoney(totals.buckets[bucket.key], currency)}</span>
            </div>
          ))}
        </div>
      )}
      <DataTable
        columns={columns}
        rows={report.data?.items}
        meta={report.data?.meta}
        isLoading={report.isPending}
        isFetching={report.isFetching}
        error={report.isError ? report.error : null}
        onRetry={() => report.refetch()}
        onPageChange={setPage}
        emptyTitle={side === 'DEBIT' ? t('accounting.aging.emptyReceivable') : t('accounting.aging.emptyPayable')}
        emptyHint={t('accounting.aging.emptyHint')}
      />
    </div>
  );
}
