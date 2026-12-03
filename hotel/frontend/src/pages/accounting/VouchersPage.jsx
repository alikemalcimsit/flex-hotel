import { Fragment, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { VOUCHER_STATUSES, VOUCHER_TYPES, voucherVoidSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { accountingKeys, signedMoney, useAccountingLive } from '../../lib/accounting.js';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { VoucherDialog } from './VoucherDialog.jsx';

const PAGE_SIZE = 25;
const STATUS_TONES = { POSTED: 'success', PENDING_APPROVAL: 'warning', DECLINED: 'danger', VOIDED: 'neutral' };

/** Fişin karşı tarafı: cari ya da kasa / banka (virmanda kaynak → hedef). @param {any} row */
const partyOf = (row) =>
  row.ledgerAccount ? (
    <Link to={`/muhasebe/cariler/${row.ledgerAccount.id}`} className="hover:underline">
      {row.ledgerAccount.name}
    </Link>
  ) : (
    [row.treasuryAccount?.name, row.targetTreasury?.name].filter(Boolean).join(' → ')
  );

/**
 * Fişler (modül 47): tahsilat, ödeme, virman, giriş / çıkış ve açılış fişleri; tür, durum, dönem ve arama süzgeci.
 * Onay bekleyen ödeme fişi onay kuyruğundan karara bağlanır.
 */
export function VouchersPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.ACCOUNTING_MANAGE);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(null);
  useEffect(() => setPage(1), [search, type, status, period.from, period.to]);

  const filters = { search: search || undefined, type: type || undefined, status: status || undefined, from: period.from || undefined, to: period.to || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: accountingKeys.vouchers(filters), queryFn: () => api(withQuery('/accounting/vouchers', filters)), placeholderData: keepPreviousData });
  const currency = list.data?.currency ?? '';

  const columns = [
    {
      key: 'number',
      header: t('accounting.vouchers.voucher'),
      render: (row) => (
        <Link to={`/muhasebe/fisler/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">{t(`accounting.voucherType.${row.type}`)}</span>
        </Link>
      ),
    },
    { key: 'date', header: t('accounting.common.date'), render: (row) => formatDate(row.date) },
    { key: 'party', header: t('accounting.vouchers.party'), render: partyOf },
    { key: 'description', header: t('accounting.common.description'), render: (row) => <span className="line-clamp-2 text-ink-soft">{row.description}</span> },
    { key: 'amount', header: t('accounting.common.amount'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.amount, row.treasuryAccount?.currency ?? currency) },
    { key: 'status', header: t('accounting.common.status'), render: (row) => <Badge tone={STATUS_TONES[row.status]}>{t(`accounting.voucherStatus.${row.status}`)}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" icon="wallet" onClick={() => setCreating('COLLECTION')}>
                {t('accounting.common.collection')}
              </Button>
              <Button type="button" variant="outline" icon="coins" onClick={() => setCreating('PAYMENT')}>
                {t('accounting.common.payment')}
              </Button>
              <Button type="button" variant="outline" icon="refresh" onClick={() => setCreating('TRANSFER')}>
                {t('accounting.common.transfer')}
              </Button>
            </div>
          )
        }
      >
        <Input label={t('accounting.common.search')} name="voucher-search" placeholder={t('accounting.vouchers.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-56" />
        <Select label={t('accounting.common.type')} options={[{ value: '', label: t('accounting.common.all') }, ...VOUCHER_TYPES.map((value) => ({ value, label: t(`accounting.voucherType.${value}`) }))]} value={type} onChange={(event) => setType(event.target.value)} className="w-full sm:w-44" />
        <Select label={t('accounting.common.status')} options={[{ value: '', label: t('accounting.common.all') }, ...VOUCHER_STATUSES.map((value) => ({ value, label: t(`accounting.voucherStatus.${value}`) }))]} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('accounting.common.from')} type="date" value={period.from} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} className="w-full sm:w-40" />
        <Input label={t('accounting.common.to')} type="date" value={period.to} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} className="w-full sm:w-40" />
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
        emptyTitle={search || type || status ? t('accounting.vouchers.emptyFiltered') : t('accounting.vouchers.empty')}
        emptyHint={!search && !type && !status ? t('accounting.vouchers.emptyHint') : undefined}
      />
      {creating && <VoucherDialog type={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

/** Fiş ayrıntısı: satırlar, cari / kasa kayıtları, onay ve iptal. */
export function VoucherPage() {
  const t = useT();
  useAccountingLive();
  const { voucherId } = useParams();
  const can = useCan();
  const canSetup = can(PERMISSIONS.ACCOUNTING_SETUP);
  const [voiding, setVoiding] = useState(false);
  const query = useQuery({ queryKey: accountingKeys.voucher(voucherId), queryFn: () => api(`/accounting/vouchers/${voucherId}`) });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('accounting.voucher.loadFailed')} />;
  const { voucher, lines, entries, movements, approval, currency } = query.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${voucher.number} · ${t(`accounting.voucherType.${voucher.type}`)}`}
        description={`${formatDate(voucher.date)} · ${voucher.description}${voucher.reference ? ` · ${t('accounting.voucher.document', { reference: voucher.reference })}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/muhasebe/fisler" className="text-sm font-semibold text-ink-soft hover:underline">
              {t('accounting.voucher.back')}
            </Link>
            <Badge tone={STATUS_TONES[voucher.status]}>{t(`accounting.voucherStatus.${voucher.status}`)}</Badge>
            {canSetup && voucher.status === 'POSTED' && (
              <Button type="button" variant="outline" icon="rotateCcw" onClick={() => setVoiding(true)}>
                {t('accounting.common.voidAction')}
              </Button>
            )}
          </div>
        }
      />
      {voucher.status === 'PENDING_APPROVAL' && (
        <Alert tone="warning" title={t('accounting.voucher.pendingTitle')}>
          {t('accounting.voucher.pendingBody', { expires: approval?.expiresAt ? ` ${t('accounting.voucher.pendingExpires', { date: formatDate(approval.expiresAt) })}` : '' })
            .split('{link}')
            .map((part, index) =>
              index === 0 ? (
                part
              ) : (
                <Fragment key={index}>
                  <Link to={`/onaylar/bekleyen?onay=${voucher.approvalId}`} className="font-semibold hover:underline">
                    {t('accounting.voucher.pendingLink')}
                  </Link>
                  {part}
                </Fragment>
              ),
            )}
        </Alert>
      )}
      {voucher.status === 'DECLINED' && <Alert tone="danger" title={t('accounting.common.notPosted')}>{approval?.note ? `${t('accounting.voucher.declinedNote', { note: approval.note })} ` : ''}{t('accounting.voucher.declinedBody')}</Alert>}
      {voucher.status === 'VOIDED' && (
        <Alert tone="info" title={t('accounting.common.voided')}>
          {t('accounting.voucher.voidedBody', { date: formatDate(voucher.voidedAt), by: voucher.voidedBy, reason: voucher.voidReason })}
        </Alert>
      )}

      <Card title={t('accounting.vouchers.voucher')} description={`${t('accounting.voucher.createdBy', { name: voucher.createdBy })}${voucher.approvedBy ? ` · ${t('accounting.voucher.approvedBy', { name: voucher.approvedBy })}` : ''}`}>
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <dt className="text-ink-muted">{t('accounting.vouchers.party')}</dt>
          <dd>{partyOf(voucher)}</dd>
          <dt className="text-ink-muted">{t('accounting.common.amount')}</dt>
          <dd className="font-semibold tabular-nums">{formatMoney(voucher.amount, voucher.treasuryAccount?.currency ?? currency)}</dd>
        </dl>
        {lines.length > 0 && (
          <table className="mt-4 w-full text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2">{t('accounting.voucher.line')}</th>
                <th className="py-2">{t('accounting.voucher.detail')}</th>
                <th className="py-2 text-right">{t('accounting.common.amount')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-b border-line">
                  <td className="py-2">{t(`accounting.voucherLineKind.${line.kind}`)}</td>
                  <td className="py-2 text-ink-soft">
                    {line.kind === 'TREASURY'
                      ? line.treasury?.name
                      : line.instrument
                        ? `${t(`accounting.instrumentKind.${line.instrument.kind}`)} ${line.instrument.number}${line.instrument.bankName ? ` · ${line.instrument.bankName}` : ''} · ${t('accounting.common.dueOn', { date: formatDate(line.instrument.dueDate) })}`
                        : `${line.instrumentKind ? t(`accounting.instrumentKind.${line.instrumentKind}`) : ''} ${line.number ?? ''}${line.bankName ? ` · ${line.bankName}` : ''}${line.dueDate ? ` · ${t('accounting.common.dueOn', { date: formatDate(line.dueDate) })}` : ''}`}
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(line.amount, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {(entries.length > 0 || movements.length > 0) && (
        <Card title={t('accounting.voucher.entries')} description={t('accounting.voucher.entriesHint')}>
          <ul className="flex flex-col gap-1.5 text-sm">
            {entries.map((entry) => (
              <li key={entry.id} className="flex justify-between gap-3">
                <span>
                  <Link to={`/muhasebe/cariler/${entry.account.id}`} className="font-semibold hover:underline">
                    {entry.account.name}
                  </Link>{' '}
                  · {formatDate(entry.date)}
                  {entry.reversalOfId ? ` · ${t('accounting.common.reversalEntry')}` : ''}
                </span>
                <span className="tabular-nums">{Number(entry.debit) ? `${formatMoney(entry.debit)} ${t('accounting.balance.debitShort')}` : `${formatMoney(entry.credit)} ${t('accounting.balance.creditShort')}`}</span>
              </li>
            ))}
            {movements.map((movement) => (
              <li key={movement.id} className="flex justify-between gap-3">
                <span>
                  <span className="font-semibold">{movement.account.name}</span> · {formatDate(movement.date)}
                  {movement.reversalOfId ? ` · ${t('accounting.common.reversalEntry')}` : ''}
                </span>
                <span className="tabular-nums">{signedMoney(movement.amount, movement.account.currency)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {voiding && <VoidDialog voucher={voucher} onClose={() => setVoiding(false)} />}
    </div>
  );
}

/** Fiş iptali (gerekçeli, ters kayıt). @param {{ voucher: any, onClose: () => void }} props */
function VoidDialog({ voucher, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const save = useMutation({
    mutationFn: (body) => apiPost(`/accounting/vouchers/${voucher.id}/void`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountingKeys.all });
      toastSuccess(t('accounting.voucher.voidedToast', { number: voucher.number }));
      onClose();
    },
    onError: (error) => setServerError(error),
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(voucherVoidSchema, { reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate({ reason });
  }
  const busy = save.isPending;
  return (
    <Modal
      open
      size="md"
      title={t('accounting.voucher.voidTitle', { number: voucher.number })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="voucher-void-form" icon="rotateCcw" disabled={busy}>
            {busy ? t('accounting.voucher.voiding') : t('accounting.common.voidAction')}
          </Button>
        </>
      }
    >
      <form id="voucher-void-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {serverError && (
          <Alert tone="danger" title={t('accounting.voucher.voidFailed')}>
            {serverError.message}
          </Alert>
        )}
        <p className="text-sm text-ink-soft">{t('accounting.voucher.voidIntro')}</p>
        <Textarea label={t('accounting.voucher.reason')} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} disabled={busy} />
      </form>
    </Modal>
  );
}
