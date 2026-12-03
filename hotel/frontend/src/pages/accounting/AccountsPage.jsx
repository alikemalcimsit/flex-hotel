import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LEDGER_ACCOUNT_TYPES } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { accountingKeys, balanceLabel } from '../../lib/accounting.js';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { AccountDialog } from './AccountDialog.jsx';

const PAGE_SIZE = 25;
/** @param {(key: string) => string} t */
const typeOptions = (t) => [{ value: '', label: t('accounting.common.allTypes') }, ...LEDGER_ACCOUNT_TYPES.map((value) => ({ value, label: t(`accounting.accountType.${value}`) }))];
/** @param {(key: string) => string} t */
const balanceOptions = (t) => [
  { value: '', label: t('accounting.common.all') },
  { value: 'DEBIT', label: t('accounting.accounts.balanceDebit') },
  { value: 'CREDIT', label: t('accounting.accounts.balanceCredit') },
  { value: 'ANY', label: t('accounting.accounts.balanceAny') },
];
/** @param {(key: string) => string} t */
const activeOptions = (t) => [
  { value: 'true', label: t('accounting.common.inUse') },
  { value: 'false', label: t('accounting.common.retired') },
  { value: 'all', label: t('accounting.common.all') },
];
/** @param {(key: string) => string} t */
const sortOptions = (t) => [
  { value: 'name', label: t('accounting.accounts.sortName') },
  { value: 'balance', label: t('accounting.accounts.sortBalance') },
  { value: 'code', label: t('accounting.accounts.sortCode') },
];

/**
 * Cariler (modül 47): acente ve tedarikçi carileri kartlarından, etkinlik müşterisi ilk kaydında, şirket / şahıs
 * elle açılır. Bakiye borç − alacak: (B) cari bize borçlu, (A) biz cariye borçluyuz. Toplam alacak / borç üstte.
 */
export function AccountsPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.ACCOUNTING_MANAGE);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [type, setType] = useState('');
  const [balance, setBalance] = useState('');
  const [active, setActive] = useState('true');
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  useEffect(() => setPage(1), [search, type, balance, active, sort]);

  const filters = { search: search || undefined, type: type || undefined, balance: balance || undefined, active, sort, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: accountingKeys.accounts(filters), queryFn: () => api(withQuery('/accounting/accounts', filters)), placeholderData: keepPreviousData });
  const currency = list.data?.currency ?? '';

  const columns = [
    {
      key: 'name',
      header: t('accounting.common.account'),
      render: (row) => (
        <Link to={`/muhasebe/cariler/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">{[row.code, row.taxNumber, row.contactName].filter(Boolean).join(' · ')}</span>
        </Link>
      ),
    },
    { key: 'type', header: t('accounting.common.type'), render: (row) => <Badge tone={row.type === 'AGENCY' ? 'sky' : row.type === 'SUPPLIER' ? 'violet' : 'neutral'}>{t(`accounting.accountType.${row.type}`)}</Badge> },
    { key: 'term', header: t('accounting.common.due'), render: (row) => (row.paymentTermDays ? t('accounting.common.days', { days: row.paymentTermDays }) : t('accounting.accounts.cashTerm')) },
    { key: 'last', header: t('accounting.common.lastEntry'), render: (row) => (row.lastEntryOn ? formatDate(row.lastEntryOn) : '—') },
    {
      key: 'balance',
      header: t('accounting.common.balance'),
      className: 'text-right tabular-nums',
      render: (row) => {
        const label = balanceLabel(row.balance, currency);
        return <span className={label.side === 'DEBIT' ? 'font-semibold text-ink' : label.side === 'CREDIT' ? 'font-semibold text-warning-ink' : 'text-ink-muted'}>{label.text}</span>;
      },
    },
    ...(active === 'true' ? [] : [{ key: 'status', header: t('accounting.common.status'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? t('accounting.common.inUse') : t('accounting.accounts.retiredShort')}</Badge> }]),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SummaryTile
          label={t('accounting.accounts.receivable')}
          value={list.data ? formatMoney(list.data.totals.receivable, currency) : undefined}
          hint={t('accounting.accounts.receivableHint')}
          icon="wallet"
          selected={balance === 'DEBIT'}
          onClick={() => setBalance(balance === 'DEBIT' ? '' : 'DEBIT')}
        />
        <SummaryTile
          label={t('accounting.accounts.payable')}
          value={list.data ? formatMoney(list.data.totals.payable, currency) : undefined}
          hint={t('accounting.accounts.payableHint')}
          icon="coins"
          tone="warning"
          selected={balance === 'CREDIT'}
          onClick={() => setBalance(balance === 'CREDIT' ? '' : 'CREDIT')}
        />
      </div>
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setCreating(true)}>
              {t('accounting.accounts.create')}
            </Button>
          )
        }
      >
        <Input label={t('accounting.common.search')} name="account-search" placeholder={t('accounting.accounts.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-64" />
        <Select label={t('accounting.common.type')} name="account-type" options={typeOptions(t)} value={type} onChange={(event) => setType(event.target.value)} className="w-full sm:w-40" />
        <Select label={t('accounting.common.balance')} name="account-balance" options={balanceOptions(t)} value={balance} onChange={(event) => setBalance(event.target.value)} className="w-full sm:w-52" />
        <Select label={t('accounting.common.status')} name="account-active" options={activeOptions(t)} value={active} onChange={(event) => setActive(event.target.value)} className="w-full sm:w-48" />
        <Select label={t('accounting.accounts.sort')} name="account-sort" options={sortOptions(t)} value={sort} onChange={(event) => setSort(event.target.value)} className="w-full sm:w-52" />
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
        emptyTitle={search || type || balance ? t('accounting.field.empty') : t('accounting.accounts.empty')}
        emptyHint={!search && !type && !balance ? t('accounting.accounts.emptyHint') : undefined}
      />
      {creating && <AccountDialog account={null} onClose={() => setCreating(false)} />}
    </div>
  );
}
