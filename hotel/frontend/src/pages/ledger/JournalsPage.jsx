import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { JOURNAL_ENTRY_STATUSES, JOURNAL_ENTRY_TYPES, JOURNAL_PAGE_SIZE, JOURNAL_SOURCES } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { JOURNAL_STATUS_TONES, ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { GlAccountField } from './GlAccountField.jsx';
import { JournalDialog } from './JournalDialog.jsx';

/** @param {readonly string[]} values @param {(value: string) => string} labelOf @param {string} all */
const withAll = (values, labelOf, all) => [{ value: '', label: all }, ...values.map((value) => ({ value, label: labelOf(value) }))];

/**
 * Yevmiye (modül 48): fiş listesi — dönem, tür (otomatik / elle), durum, kaynak, hesap ve arama süzgeci;
 * sayfalı. "Fiş gir" (`ledger.manage`) elle fiş penceresini açar; satır fiş sayfasına gider.
 */
export function JournalsPage() {
  const t = useT();
  const typeOptions = withAll(JOURNAL_ENTRY_TYPES, (value) => t(`ledger.entryType.${value}`), t('ledger.journals.all'));
  const statusOptions = withAll(JOURNAL_ENTRY_STATUSES, (value) => t(`ledger.entryStatus.${value}`), t('ledger.journals.all'));
  const sourceOptions = withAll(JOURNAL_SOURCES, (value) => t(`ledger.source.${value}`), t('ledger.journals.allSources'));
  const can = useCan();
  const canManage = can(PERMISSIONS.LEDGER_MANAGE);
  const { data: hotel } = useHotelContext();
  const currency = hotel?.currency ?? '';
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [account, setAccount] = useState(null);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  useEffect(() => setPage(1), [search, type, status, source, account?.id, period.from, period.to]);

  const filters = {
    search: search || undefined,
    type: type || undefined,
    status: status || undefined,
    source: source || undefined,
    accountId: account?.id,
    from: period.from || undefined,
    to: period.to || undefined,
    page,
    pageSize: JOURNAL_PAGE_SIZE,
  };
  const list = useQuery({ queryKey: ledgerKeys.journals(filters), queryFn: () => api(withQuery('/ledger/journals', filters)), placeholderData: keepPreviousData });
  const hasFilter = Boolean(search || type || status || source || account || period.from || period.to);

  const columns = [
    {
      key: 'number',
      header: t('ledger.common.voucher'),
      render: (row) => (
        <Link to={`/genel-muhasebe/yevmiye/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">
            {t('ledger.journals.typeLines', { type: t(`ledger.entryType.${row.type}`), count: row.lineCount })}
          </span>
        </Link>
      ),
    },
    { key: 'date', header: t('ledger.common.date'), className: 'whitespace-nowrap', render: (row) => formatDate(row.date) },
    { key: 'source', header: t('ledger.common.source'), render: (row) => <span className="text-ink-soft">{t(`ledger.source.${row.source}`, row.source)}</span> },
    {
      key: 'description',
      header: t('ledger.common.description'),
      render: (row) => (
        <span className="block">
          <span className="line-clamp-2 text-ink-soft">{row.description}</span>
          {row.reference && <span className="block text-xs text-ink-muted">{t('ledger.journals.reference', { reference: row.reference })}</span>}
        </span>
      ),
    },
    { key: 'total', header: t('ledger.journals.amount'), className: 'text-right tabular-nums font-semibold whitespace-nowrap', render: (row) => formatMoney(row.total, currency) },
    {
      key: 'status',
      header: t('ledger.common.status'),
      render: (row) => (
        <span className="flex flex-col items-start gap-1">
          <Badge tone={JOURNAL_STATUS_TONES[row.status]}>{t(`ledger.entryStatus.${row.status}`)}</Badge>
          {row.reversal && (
            <Link to={`/genel-muhasebe/yevmiye/${row.reversal.id}`} className="text-xs text-ink-muted hover:underline">
              {t('ledger.journals.reversal', { number: row.reversal.number })}
            </Link>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setCreating(true)}>
              {t('ledger.journals.newEntry')}
            </Button>
          )
        }
      >
        <Input label={t('ledger.common.search')} name="journal-search" placeholder={t('ledger.journals.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-56" />
        <Input label={t('ledger.common.from')} type="date" value={period.from} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} className="w-full sm:w-40" />
        <Input label={t('ledger.common.to')} type="date" value={period.to} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} className="w-full sm:w-40" />
        <Select label={t('ledger.common.type')} options={typeOptions} value={type} onChange={(event) => setType(event.target.value)} className="w-full sm:w-36" />
        <Select label={t('ledger.common.status')} options={statusOptions} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-36" />
        <Select label={t('ledger.common.source')} options={sourceOptions} value={source} onChange={(event) => setSource(event.target.value)} className="w-full sm:w-52" />
        <div className="w-full sm:w-72">
          <GlAccountField label={t('ledger.common.account')} value={account} onChange={setAccount} compact />
        </div>
      </Toolbar>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={hasFilter ? t('ledger.journals.emptyFiltered') : t('ledger.journals.empty')}
        emptyHint={hasFilter ? undefined : t('ledger.journals.emptyHint')}
      />
      {creating && <JournalDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
