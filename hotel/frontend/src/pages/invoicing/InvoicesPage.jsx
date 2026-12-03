import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EDOC_RESENDABLE_STATES,
  EDOC_STATES,
  INVOICE_DOCUMENT_TYPES,
  INVOICE_SOURCES,
  MAX_BULK_INVOICES,
} from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { BulkResultAlert, useBatchRunner, useRowSelection } from '../../components/BulkSelection.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { EDOC_STATE_TONES, INVOICE_STATUS_TONES, invoiceKeys } from '../../lib/invoicing.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ManualInvoiceDialog } from './ManualInvoiceDialog.jsx';

const PAGE_SIZE = 25;
/** Taslaklar bir iş kuyruğu: sayfa toplu kesimin sınırı kadar (bir sayfa tek turda kesilir). */
const DRAFT_PAGE_SIZE = MAX_BULK_INVOICES;
const itemId = (item) => item.id;

/** Seçilenlerin toplamı, para birimi başına ("12.400,00 ₺ · 300,00 €"). @param {any[]} rows */
const totalsOf = (rows) => {
  const sums = new Map();
  for (const row of rows) sums.set(row.currency, (sums.get(row.currency) ?? 0) + Number(row.total));
  return [...sums].map(([currency, sum]) => formatMoney(sum.toFixed(2), currency)).join(' · ');
};

/**
 * Faturalar (modül 16 / 49): kesilenler (varsayılan) ya da taslaklar. Kesilenlerde belge türü, GİB durumu, kaynak,
 * dönem ve arama süzgeci; dikkat isteyen e-belgeler üstte sayılır (gönderilemedi / reddedildi / bekleyen).
 * Gönderilemeyen ya da reddedilen e-belge satırdan yeniden gönderilir. Taslaklarda toplu kesim: alıcısı tamam
 * taslaklar seçilip birlikte kesilir (her biri tek kesimin kuralıyla, açılış sırasıyla; süre dolunca kalanlar
 * kendiliğinden yeniden gönderilir).
 *
 * @param {{ drafts?: boolean }} props
 */
export function InvoicesPage({ drafts = false }) {
  const t = useT();
  const can = useCan();
  const canIssue = can(PERMISSIONS.INVOICES_ISSUE);
  const canManage = can(PERMISSIONS.INVOICES_MANAGE);
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [documentType, setDocumentType] = useState('');
  const [edocState, setEdocState] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [manual, setManual] = useState(false);
  useEffect(() => setPage(1), [search, documentType, edocState, status, source, period.from, period.to, drafts]);

  const filters = drafts
    ? { status: 'DRAFT', search: search || undefined, source: source || undefined, page, pageSize: DRAFT_PAGE_SIZE }
    : {
        status: status || undefined,
        documentType: documentType || undefined,
        edocState: edocState || undefined,
        source: source || undefined,
        from: period.from || undefined,
        to: period.to || undefined,
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      };
  const list = useQuery({ queryKey: invoiceKeys.list(filters), queryFn: () => api(withQuery('/invoices', filters)), placeholderData: keepPreviousData });
  const counts = list.data?.counts;
  const rows = list.data?.items ?? [];

  // Toplu kesim (taslaklar): yalnız alıcısı kesime yeten taslak seçilir; seçim sayfa / süzgeç değişince temizlenir.
  const selection = useRowSelection();
  const { clear } = selection;
  useEffect(() => clear(), [search, source, page, drafts, clear]);
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [issueResult, setIssueResult] = useState(null);
  const issuable = (row) => row.status === 'DRAFT' && (row.buyerProblems?.length ?? 0) === 0;
  const selectedRows = rows.filter((row) => selection.selected.has(row.id)).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const sendIssue = useCallback((items) => apiPost('/invoices/batch-issue', { items }), []);
  const issueRunner = useBatchRunner(sendIssue, itemId);
  const bulkIssue = useMutation({
    mutationFn: async (picked) => {
      const labels = new Map(picked.map((row) => [row.id, `${row.buyerName ?? t('invoices.list.noBuyerDraft')} · ${formatMoney(row.total, row.currency)}`]));
      const result = await issueRunner.run(picked.map((row) => ({ id: row.id, expectedUpdatedAt: row.updatedAt })));
      return { ...result, labels };
    },
    onSuccess: (data) => {
      setIssueResult(data);
      setConfirmIssue(false);
      clear();
    },
    onError: (error) => toastError(error.message),
    // Yarıda kesilse de kesilenler kalıcıdır: liste her durumda tazelenir.
    onSettled: () => queryClient.invalidateQueries({ queryKey: invoiceKeys.all }),
  });

  const resend = useMutation({
    mutationFn: (row) => apiPost(`/invoices/${row.id}/resend`, {}),
    onSuccess: (_data, row) => {
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
      toastSuccess(t('invoices.list.resendQueued', { number: row.number }));
    },
    onError: (error) => toastError(error.message),
  });

  const columns = [
    ...(drafts && canIssue ? [selection.column(rows, issuable, t('invoices.list.buyerMissingSelect'))] : []),
    {
      key: 'number',
      header: drafts ? t('invoices.list.draft') : t('invoices.list.invoice'),
      render: (row) => (
        <Link to={`/faturalar/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.number ?? t('invoices.list.draft')}</span>
          <span className="block text-xs text-ink-muted">
            {t(`invoices.source.${row.source}`)}
            {row.documentType ? ` · ${t(`invoices.documentType.${row.documentType}`)}` : ''}
          </span>
        </Link>
      ),
    },
    { key: 'date', header: drafts ? t('invoices.list.opened') : t('invoices.list.date'), className: 'whitespace-nowrap', render: (row) => formatDate(drafts ? row.createdAt : row.issueDate) },
    {
      key: 'buyer',
      header: t('invoices.common.buyer'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.buyerName ?? '—'}</span>
          {row.buyerTaxNumber && <span className="block text-xs text-ink-muted tabular-nums">{row.buyerTaxNumber}</span>}
          {row.buyerProblems?.length > 0 && (
            <span className="mt-1 block" title={row.buyerProblems.join(' · ')}>
              <Badge tone="warning">
                {t('invoices.list.buyerMissing', { problem: row.buyerProblems[0] })}
                {row.buyerProblems.length > 1 ? ` +${row.buyerProblems.length - 1}` : ''}
              </Badge>
            </span>
          )}
        </span>
      ),
    },
    { key: 'total', header: t('invoices.common.amount'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.total, row.currency) },
    ...(drafts
      ? []
      : [
          {
            key: 'status',
            header: t('invoices.common.status'),
            render: (row) => <Badge tone={INVOICE_STATUS_TONES[row.status]}>{t(`invoices.status.${row.status}`)}</Badge>,
          },
          {
            key: 'edoc',
            header: t('invoices.list.edoc'),
            render: (row) =>
              row.edocState ? (
                <span className="flex flex-col items-start gap-1">
                  <Badge tone={EDOC_STATE_TONES[row.edocState]}>{t(`invoices.edocState.${row.edocState}`)}</Badge>
                  {(row.edocState === 'FAILED' || row.edocState === 'REJECTED') && row.edocMessage && <span className="max-w-56 text-xs text-sec-strong line-clamp-2">{row.edocMessage}</span>}
                  {row.edocState === 'QUEUED' && row.edocAttempts > 0 && <span className="text-xs text-ink-muted">{t('invoices.list.attemptWaiting', { count: row.edocAttempts })}</span>}
                </span>
              ) : (
                '—'
              ),
          },
          {
            key: 'action',
            header: '',
            className: 'text-right',
            render: (row) =>
              canIssue && row.status === 'ISSUED' && EDOC_RESENDABLE_STATES.includes(row.edocState) ? (
                <Button type="button" size="sm" variant="outline" icon="send" disabled={resend.isPending} onClick={() => resend.mutate(row)}>
                  {t('invoices.common.resend')}
                </Button>
              ) : null,
          },
        ]),
  ];

  const tile = (state, label, hint, icon, tone) => (
    <SummaryTile label={label} value={counts?.[state.count]} hint={hint} icon={icon} tone={tone} selected={edocState === state.filter} onClick={() => setEdocState((current) => (current === state.filter ? '' : state.filter))} />
  );

  return (
    <div className="flex flex-col gap-4">
      {!drafts && counts && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tile({ count: 'failed', filter: 'FAILED' }, t('invoices.list.failed'), t('invoices.list.failedHint'), 'alertTriangle', counts.failed ? 'danger' : 'neutral')}
          {tile({ count: 'rejected', filter: 'REJECTED' }, t('invoices.list.rejected'), t('invoices.list.rejectedHint'), 'alertCircle', counts.rejected ? 'danger' : 'neutral')}
          <SummaryTile label={t('invoices.list.pending')} value={counts.pending} hint={t('invoices.list.pendingHint')} icon="clock" />
          <SummaryTile label={t('invoices.list.cancelPending')} value={counts.cancelPending} hint={t('invoices.list.cancelPendingHint')} icon="rotateCcw" tone={counts.cancelPending ? 'warning' : 'neutral'} selected={status === 'CANCEL_PENDING'} onClick={() => setStatus((current) => (current === 'CANCEL_PENDING' ? '' : 'CANCEL_PENDING'))} />
        </div>
      )}
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setManual(true)}>
              {t('invoices.manual.title')}
            </Button>
          )
        }
      >
        <Input label={t('invoices.common.search')} name="invoice-search" placeholder={t('invoices.list.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-52" />
        <Select label={t('invoices.common.source')} options={[{ value: '', label: t('invoices.common.all') }, ...INVOICE_SOURCES.map((value) => ({ value, label: t(`invoices.source.${value}`) }))]} value={source} onChange={(event) => setSource(event.target.value)} className="w-full sm:w-36" />
        {!drafts && (
          <>
            <Select label={t('invoices.list.document')} options={[{ value: '', label: t('invoices.common.all') }, ...INVOICE_DOCUMENT_TYPES.map((value) => ({ value, label: t(`invoices.documentType.${value}`) }))]} value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="w-full sm:w-32" />
            <Select label={t('invoices.list.edoc')} options={[{ value: '', label: t('invoices.common.all') }, ...EDOC_STATES.map((value) => ({ value, label: t(`invoices.edocState.${value}`) }))]} value={edocState} onChange={(event) => setEdocState(event.target.value)} className="w-full sm:w-40" />
            <Input label={t('invoices.common.from')} type="date" value={period.from} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} className="w-full sm:w-36" />
            <Input label={t('invoices.common.to')} type="date" value={period.to} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} className="w-full sm:w-36" />
          </>
        )}
      </Toolbar>
      {drafts && issueResult && (
        <BulkResultAlert
          title={t('invoices.list.bulkIssueTitle')}
          result={issueResult}
          labelOf={(id) => issueResult.labels.get(id) ?? id}
          hint={t('invoices.list.bulkIssueHint')}
          onClose={() => setIssueResult(null)}
        >
          {issueResult.succeeded > 0 && <p className="mt-1 text-xs">{t('invoices.list.bulkIssueDone')}</p>}
        </BulkResultAlert>
      )}
      {drafts && canIssue && selection.count > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-ink-muted">
            {t('invoices.list.selectedDrafts', { count: selection.count, totals: totalsOf(selectedRows) })}
          </span>
          <Button type="button" icon="send" disabled={bulkIssue.isPending || selection.count > MAX_BULK_INVOICES} onClick={() => setConfirmIssue(true)}>
            {t('invoices.list.issueSelected', { count: selection.count })}
          </Button>
        </div>
      )}
      {drafts && canIssue && selection.count === 0 && rows.length > 0 && (
        <p className="text-xs text-ink-muted">
          {t('invoices.list.bulkIssueInfo', { issuable: rows.filter(issuable).length, total: rows.length })}
        </p>
      )}
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={drafts ? t('invoices.list.emptyDrafts') : search || documentType || edocState || status || source ? t('invoices.list.emptyFiltered') : t('invoices.list.emptyIssued')}
        emptyHint={drafts ? t('invoices.list.emptyDraftsHint') : undefined}
      />
      {manual && <ManualInvoiceDialog onClose={() => setManual(false)} />}
      <ConfirmDialog
        open={confirmIssue}
        title={t('invoices.list.confirmTitle', { count: selection.count })}
        message={t('invoices.list.confirmMessage', { totals: totalsOf(selectedRows) })}
        confirmLabel={issueRunner.progress ? t('invoices.list.issuingProgress', { done: issueRunner.progress.done, total: issueRunner.progress.total }) : t('invoices.list.confirmLabel')}
        confirmVariant="primary"
        confirmIcon="send"
        isPending={bulkIssue.isPending}
        onConfirm={() => bulkIssue.mutate(selectedRows)}
        onClose={() => !bulkIssue.isPending && setConfirmIssue(false)}
      />
    </div>
  );
}

/** Taslaklar sekmesi. */
export function InvoiceDraftsPage() {
  return <InvoicesPage drafts />;
}
