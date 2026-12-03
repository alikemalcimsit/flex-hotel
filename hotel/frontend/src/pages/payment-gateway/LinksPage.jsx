import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PAYMENT_LINK_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { GATEWAY_PAGE_SIZE, cardText, gatewayKeys, linkStatusTone, linkWarning, originLabel } from '../../lib/paymentGateway.js';
import { useDebounced } from '../../lib/pos.js';

/** @param {(key: string, vars?: object) => string} t */
const statusOptions = (t) => [{ value: '', label: t('paymentGateway.links.all') }, ...PAYMENT_LINK_STATUSES.map((value) => ({ value, label: t(`paymentGateway.status.${value}`) }))];

const detailPath = (row) => `/sanal-pos/linkler/${row.id}`;

/** @param {(key: string, fallbackOrVars?: any) => string} t */
const columns = (t) => [
  {
    key: 'createdAt',
    header: t('paymentGateway.col.createdAt'),
    className: 'whitespace-nowrap text-xs',
    render: (row) => (
      <Link to={detailPath(row)} className="font-semibold text-ink hover:underline">
        {formatDateTime(row.createdAt)}
      </Link>
    ),
  },
  {
    key: 'reservation',
    header: t('paymentGateway.col.reservation'),
    className: 'whitespace-nowrap',
    render: (row) =>
      row.confirmationCode ? (
        <Link to={`/rezervasyonlar/${row.reservationId}`} className="font-mono text-xs font-semibold text-ink hover:underline">
          {row.confirmationCode}
        </Link>
      ) : row.onlineOrderNumber ? (
        <span className="font-mono text-xs font-semibold text-ink">{t('paymentGateway.links.onlineShort', { number: row.onlineOrderNumber })}</span>
      ) : (
        '—'
      ),
  },
  { key: 'guest', header: t('paymentGateway.col.guest'), render: (row) => row.guestName ?? '—' },
  { key: 'amount', header: t('paymentGateway.col.amount'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => formatMoney(row.amount, row.currency) },
  {
    key: 'status',
    header: t('paymentGateway.col.status'),
    render: (row) => {
      const warning = linkWarning(row);
      return (
        <span className="block">
          <Badge tone={linkStatusTone(row.status)}>{t(`paymentGateway.status.${row.status}`, row.status)}</Badge>
          {warning && <span className={`mt-1 block text-xs ${warning.tone === 'danger' ? 'text-danger-ink' : 'text-warning-ink'}`}>{warning.title}</span>}
        </span>
      );
    },
  },
  { key: 'card', header: t('paymentGateway.col.card'), className: 'whitespace-nowrap font-mono text-xs', render: cardText },
  { key: 'origin', header: t('paymentGateway.col.origin'), className: 'whitespace-nowrap text-xs', render: (row) => originLabel(row.origin) },
  {
    key: 'refunded',
    header: t('paymentGateway.col.refunded'),
    className: 'whitespace-nowrap text-right tabular-nums',
    render: (row) => (Number(row.refundedAmount) > 0 ? formatMoney(row.refundedAmount, row.currency) : '—'),
  },
];

/**
 * Sanal POS işlemleri (modül 50): özet (bekleyen link, ödenen, iade), durum / tarih / arama süzgeçli ödeme linkleri.
 * Satır ayrıntıya, rezervasyon kodu rezervasyona gider.
 */
export function LinksPage() {
  const t = useT();
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [status, from, to, search]);

  const filters = { status: status || undefined, from: from || undefined, to: to || undefined, search: search || undefined, page, pageSize: GATEWAY_PAGE_SIZE };
  const list = useQuery({ queryKey: gatewayKeys.links(filters), queryFn: () => api(withQuery('/payment-gateway/links', filters)), placeholderData: keepPreviousData });
  const summary = list.data?.summary;
  /** Özet kutusu süzgeç düğmesi: aynısına yeniden basınca kaldırır. @param {string} next */
  const pickStatus = (next) => setStatus((current) => (current === next ? '' : next));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label={t('paymentGateway.links.openTile')} value={summary?.open} hint={t('paymentGateway.links.openHint')} icon="clock" selected={status === 'OPEN'} onClick={() => pickStatus('OPEN')} />
        <SummaryTile label={t('paymentGateway.links.paidTile')} value={summary?.paid} hint={summary ? t('paymentGateway.links.paidTotal', { amount: formatMoney(summary.paidAmount) }) : t('paymentGateway.links.paidHint')} icon="checkCircle" selected={status === 'PAID'} onClick={() => pickStatus('PAID')} />
        <SummaryTile label={t('paymentGateway.link.refund')} value={summary ? formatMoney(summary.refundedAmount) : undefined} hint={t('paymentGateway.links.refundedHint')} icon="rotateCcw" />
      </div>
      <Toolbar>
        <Select label={t('paymentGateway.col.status')} name="pg-status" options={statusOptions(t)} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-44" />
        <Input label={t('paymentGateway.links.from')} name="pg-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('paymentGateway.links.to')} name="pg-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('paymentGateway.links.search')} name="pg-search" placeholder={t('paymentGateway.links.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-64" />
      </Toolbar>
      <DataTable
        columns={columns(t)}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={t('paymentGateway.links.emptyTitle')}
        emptyHint={status || from || to || search ? t('paymentGateway.links.emptyFiltered') : t('paymentGateway.links.emptyHint')}
        rowActions={(row) => (
          <Link to={detailPath(row)} className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-black/[0.04] hover:text-ink">
            {t('paymentGateway.links.detail')}
          </Link>
        )}
      />
    </div>
  );
}
