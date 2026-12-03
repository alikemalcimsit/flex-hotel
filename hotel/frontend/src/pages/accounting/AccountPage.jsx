import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { AGING_BUCKETS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { accountingKeys, balanceLabel, useAccountingLive, yearStart } from '../../lib/accounting.js';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { AccountDialog } from './AccountDialog.jsx';
import { OpeningDialog } from './OpeningDialog.jsx';
import { VoucherDialog } from './VoucherDialog.jsx';

const STATEMENT_PAGE = 100;

/**
 * Cari kartı (modül 47): bilgiler, bakiye, FIFO yaşlandırma, açık çek / senetler ve ekstre — dönem başı devir,
 * belge günü sırasıyla hareketler, yürüyen bakiye, dönem toplamları ("daha fazla" imleçle). Tahsilat / ödeme
 * fişi buradan cari seçili açılır.
 */
export function AccountPage() {
  const t = useT();
  useAccountingLive();
  const { accountId } = useParams();
  const can = useCan();
  const canManage = can(PERMISSIONS.ACCOUNTING_MANAGE);
  const canSetup = can(PERMISSIONS.ACCOUNTING_SETUP);
  const { today } = useHotelToday();
  const [period, setPeriod] = useState(() => ({ from: yearStart(today), to: today }));
  const [dialog, setDialog] = useState(null);
  const card = useQuery({ queryKey: accountingKeys.account(accountId), queryFn: () => api(`/accounting/accounts/${accountId}`) });
  const statement = useInfiniteQuery({
    queryKey: accountingKeys.statement(accountId, period),
    queryFn: ({ pageParam }) => api(withQuery(`/accounting/accounts/${accountId}/statement`, { ...period, limit: STATEMENT_PAGE, cursor: pageParam ?? undefined })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(period.from && period.to && period.from <= period.to),
  });

  const fallback = <QueryFallback query={card} errorTitle={t('accounting.account.loadFailed')} />;
  if (!card.data) return fallback;
  const { account, currency, aging, openInstruments, opening } = card.data;
  const balance = balanceLabel(account.balance, currency);
  const first = statement.data?.pages[0];
  const rows = statement.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={account.name}
        description={`${account.code} · ${t(`accounting.accountType.${account.type}`)}${account.taxNumber ? ` · ${t('accounting.account.taxNo', { number: account.taxNumber })}` : ''} · ${t('accounting.account.termLine', { term: account.paymentTermDays ? t('accounting.common.days', { days: account.paymentTermDays }) : t('accounting.account.cashTerm') })}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/muhasebe/cariler" className="text-sm font-semibold text-ink-soft hover:underline">
              {t('accounting.account.back')}
            </Link>
            {canManage && account.isActive && (
              <>
                <Button type="button" icon="wallet" onClick={() => setDialog('COLLECTION')}>
                  {t('accounting.common.collection')}
                </Button>
                <Button type="button" variant="outline" icon="coins" onClick={() => setDialog('PAYMENT')}>
                  {t('accounting.common.payment')}
                </Button>
              </>
            )}
            {canManage && (
              <Button type="button" variant="ghost" icon="pencil" onClick={() => setDialog('edit')}>
                {t('accounting.common.edit')}
              </Button>
            )}
            {canSetup && !opening && (
              <Button type="button" variant="ghost" icon="layers" onClick={() => setDialog('opening')}>
                {t('accounting.account.openingBalance')}
              </Button>
            )}
          </div>
        }
      />
      {!account.isActive && <Alert tone="warning" title={t('accounting.account.retiredTitle')}>{t('accounting.account.retiredBody')}</Alert>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title={t('accounting.common.balance')} description={t('accounting.account.balanceHint')}>
          <p className={`text-3xl font-bold tabular-nums ${balance.side === 'CREDIT' ? 'text-warning-ink' : 'text-ink'}`}>{balance.text}</p>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <dt className="text-ink-muted">{t('accounting.account.totalDebit')}</dt>
            <dd className="text-right tabular-nums">{formatMoney(account.debitTotal, currency)}</dd>
            <dt className="text-ink-muted">{t('accounting.account.totalCredit')}</dt>
            <dd className="text-right tabular-nums">{formatMoney(account.creditTotal, currency)}</dd>
            <dt className="text-ink-muted">{t('accounting.common.lastEntry')}</dt>
            <dd className="text-right">{account.lastEntryOn ? formatDate(account.lastEntryOn) : '—'}</dd>
            {opening && (
              <>
                <dt className="text-ink-muted">{t('accounting.common.opening')}</dt>
                <dd className="text-right tabular-nums">
                  <Link to={`/muhasebe/fisler/${opening.voucherId}`} className="hover:underline">
                    {formatMoney(opening.amount, currency)} {opening.side === 'DEBIT' ? t('accounting.balance.debitMark') : t('accounting.balance.creditMark')}
                  </Link>
                </dd>
              </>
            )}
          </dl>
        </Card>
        <Card title={t('accounting.account.aging')} description={aging.side ? (aging.side === 'DEBIT' ? t('accounting.account.agingReceivable') : t('accounting.account.agingPayable')) : t('accounting.account.noBalance')}>
          {aging.side ? (
            <div className="flex flex-col gap-1.5 text-sm">
              {AGING_BUCKETS.map((bucket) => (
                <div key={bucket.key} className="flex items-center justify-between gap-3">
                  <span className={bucket.key === 'NOT_DUE' ? 'text-ink-muted' : 'text-ink'}>{t(`accounting.agingBucket.${bucket.key}`)}</span>
                  <span className={`tabular-nums ${bucket.key !== 'NOT_DUE' && Number(aging.buckets[bucket.key]) > 0 ? 'font-semibold text-sec-strong' : ''}`}>{formatMoney(aging.buckets[bucket.key], currency)}</span>
                </div>
              ))}
              {aging.oldestDueDate && <p className="mt-1 text-xs text-ink-muted">{t('accounting.account.oldestDue', { date: formatDate(aging.oldestDueDate) })}</p>}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">{t('accounting.account.closed')}</p>
          )}
        </Card>
        <Card title={t('accounting.account.openInstruments')} description={t('accounting.account.openInstrumentsHint')}>
          {openInstruments.length ? (
            <ul className="flex flex-col gap-1.5 text-sm">
              {openInstruments.map((group) => (
                <li key={`${group.direction}-${group.status}`} className="flex justify-between gap-3">
                  <span>
                    {t(`accounting.instrumentDirection.${group.direction}`)} · {t(`accounting.instrumentStatus.${group.status}`)} ({group.count})
                  </span>
                  <span className="tabular-nums">{formatMoney(group.amount, currency)}</span>
                </li>
              ))}
              <li>
                <Link to={`/muhasebe/cek-senet?ledgerAccountId=${account.id}`} className="text-xs font-semibold text-ink-soft hover:underline">
                  {t('accounting.account.showInPortfolio')}
                </Link>
              </li>
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">{t('accounting.account.noOpenInstruments')}</p>
          )}
        </Card>
      </div>

      <Card
        title={t('accounting.account.statement')}
        description={t('accounting.account.statementHint')}
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <Input label={t('accounting.common.from')} type="date" value={period.from} max={period.to} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} />
            <Input label={t('accounting.common.to')} type="date" value={period.to} min={period.from} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} />
          </div>
        }
      >
        {statement.isPending ? (
          <Spinner className="py-8" />
        ) : statement.isError ? (
          <Alert tone="danger" title={t('accounting.account.statementFailed')} action={<Button size="sm" variant="outline" onClick={() => statement.refetch()}>{t('common.retry')}</Button>}>
            {statement.error.message}
          </Alert>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="px-3 py-2">{t('accounting.common.date')}</th>
                  <th className="px-3 py-2">{t('accounting.common.description')}</th>
                  <th className="px-3 py-2">{t('accounting.common.due')}</th>
                  <th className="px-3 py-2 text-right">{t('accounting.common.debit')}</th>
                  <th className="px-3 py-2 text-right">{t('accounting.common.credit')}</th>
                  <th className="px-3 py-2 text-right">{t('accounting.common.balance')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line bg-surface-muted">
                  <td className="px-3 py-2">{formatDate(first.from)}</td>
                  <td className="px-3 py-2 font-semibold" colSpan={4}>
                    {t('accounting.common.carryOver')}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{balanceLabel(first.opening, currency).text}</td>
                </tr>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-ink-muted">
                      {t('accounting.common.noMovements')}
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.id} className={`border-b border-line ${row.reversed || row.reversalOfId ? 'text-ink-muted' : ''}`}>
                    <td className="whitespace-nowrap px-3 py-2">{formatDate(row.date)}</td>
                    <td className="px-3 py-2">
                      <span className="block">{row.description}</span>
                      <span className="block text-xs text-ink-muted">
                        {t(`accounting.ledgerSource.${row.sourceType}`)}
                        {row.voucherNumber && (
                          <>
                            {' · '}
                            <Link to={`/muhasebe/fisler/${row.voucherId}`} className="hover:underline">
                              {row.voucherNumber}
                            </Link>
                          </>
                        )}
                        {row.reference ? ` · ${row.reference}` : ''}
                        {row.reversed && <Badge tone="neutral" className="ml-1">{t('accounting.common.voided')}</Badge>}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{row.dueDate ? formatDate(row.dueDate) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{Number(row.debit) ? formatMoney(row.debit) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{Number(row.credit) ? formatMoney(row.credit) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{balanceLabel(row.balance, '').text}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-line-strong font-semibold">
                <tr>
                  <td className="px-3 py-2" colSpan={3}>
                    {t('accounting.account.periodTotal', { count: first.totals.count })}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(first.totals.debit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(first.totals.credit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{balanceLabel(first.closing, currency).text}</td>
                </tr>
              </tfoot>
            </table>
            {statement.hasNextPage && (
              <div className="mt-3 flex justify-center">
                <Button type="button" variant="outline" onClick={() => statement.fetchNextPage()} disabled={statement.isFetchingNextPage}>
                  {statement.isFetchingNextPage ? t('common.loading') : t('accounting.common.showMore')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {(dialog === 'COLLECTION' || dialog === 'PAYMENT') && <VoucherDialog type={dialog} account={{ ...account, balance: account.balance }} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <AccountDialog account={account} onClose={() => setDialog(null)} />}
      {dialog === 'opening' && <OpeningDialog target={{ kind: 'ledger', id: account.id, name: account.name }} onClose={() => setDialog(null)} />}
    </div>
  );
}
