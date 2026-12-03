import { useCallback, useEffect, useState } from 'react';
import { MAX_BULK_INVOICES } from '@hotelos/hotel-contracts';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { BulkResultAlert, useBatchRunner, useRowSelection } from '../../components/BulkSelection.jsx';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { invoiceKeys } from '../../lib/invoicing.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { toastError } from '../../store/toast.js';

/** Kuyruk sayfası toplu taslağın sınırı kadar (bir sayfa tek turda taslağa çevrilir). */
const PAGE_SIZE = MAX_BULK_INVOICES;
/** @param {(key: string) => string} t */
const windowOptions = (t) => [
  { value: '7', label: t('invoices.invoiceables.last7') },
  { value: '30', label: t('invoices.invoiceables.last30') },
  { value: '90', label: t('invoices.invoiceables.last90') },
  { value: '366', label: t('invoices.invoiceables.lastYear') },
];

/** Yasal sürenin rozeti: kalan gün ya da gecikme. @param {{ daysLeft: number | null, overdue: boolean }} row */
function DeadlineBadge({ row }) {
  const t = useT();
  if (row.daysLeft === null) return <span className="text-ink-muted">—</span>;
  if (row.overdue) return <Badge tone="danger">{t('invoices.invoiceables.overdue', { days: -row.daysLeft })}</Badge>;
  return <Badge tone={row.daysLeft <= 2 ? 'warning' : 'neutral'}>{row.daysLeft === 0 ? t('invoices.invoiceables.lastDayToday') : t('invoices.invoiceables.daysLeft', { days: row.daysLeft })}</Badge>;
}

/**
 * Faturalanacaklar (modül 16 / 49): kapanan folyolar ve faturaya hazır etkinlikler — geçerli faturası olmayanlar,
 * en eski önce. Yasal süre (hizmetten sonra 7 gün) satırda; taslağı olan taslağa, olmayan için taslak açılır —
 * tek tek ya da seçilenlere toplu (kesim Taslaklar'da, alıcı kontrol edildikten sonra).
 */
export function InvoiceablesPage() {
  const t = useT();
  const can = useCan();
  const canIssue = can(PERMISSIONS.INVOICES_ISSUE) || can(PERMISSIONS.INVOICES_MANAGE);
  const canSetup = can(PERMISSIONS.INVOICES_SETUP);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState('FOLIO');
  const [days, setDays] = useState('30');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [kind, days, overdueOnly, search]);

  const filters = { kind, days, overdueOnly: overdueOnly ? 'true' : undefined, search: search || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: invoiceKeys.invoiceables(filters), queryFn: () => api(withQuery('/invoices/invoiceables', filters)), placeholderData: keepPreviousData });

  // Toplu taslak: taslağı olmayanlar seçilir; seçim süzgeç / sayfa değişince temizlenir.
  const rows = list.data?.items ?? [];
  const selection = useRowSelection();
  const { clear } = selection;
  useEffect(() => clear(), [kind, days, overdueOnly, search, page, clear]);
  const [draftResult, setDraftResult] = useState(null);
  const sendDrafts = useCallback((ids) => apiPost('/invoices/batch-drafts', { kind, ids }), [kind]);
  const draftRunner = useBatchRunner(sendDrafts, (id) => id);
  const bulkDrafts = useMutation({
    mutationFn: async (ids) => {
      const labels = new Map(rows.filter((row) => ids.includes(row.id)).map((row) => [row.id, `${row.label} · ${formatMoney(row.amount, row.currency)}`]));
      const result = await draftRunner.run(ids);
      return { ...result, labels, needsBuyer: result.results.filter((row) => row.buyerProblems?.length).length };
    },
    onSuccess: (data) => {
      setDraftResult(data);
      clear();
    },
    onError: (error) => toastError(error.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: invoiceKeys.all }),
  });

  const open = useMutation({
    mutationFn: (row) => apiPost('/invoices', row.kind === 'FOLIO' ? { source: 'FOLIO', folioId: row.id } : { source: 'EVENT', eventId: row.id }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
      navigate(`/faturalar/${data.invoice.id}`);
    },
    onError: (error) => toastError(error.message),
  });

  const columns = [
    ...(canIssue ? [selection.column(rows, (row) => !row.draftId, t('invoices.invoiceables.hasDraft'))] : []),
    {
      key: 'label',
      header: kind === 'FOLIO' ? t('invoices.invoiceables.roomGuest') : t('invoices.invoiceables.event'),
      render: (row) => (
        <span className="block">
          <span className="block font-semibold text-ink">{row.label}</span>
          <span className="block text-xs text-ink-muted">
            {row.party}
            {row.cancellation ? ` · ${t('invoices.invoiceables.cancellationFee')}` : ''}
          </span>
        </span>
      ),
    },
    { key: 'closedAt', header: kind === 'FOLIO' ? t('invoices.invoiceables.closed') : t('invoices.invoiceables.heldOrCancelled'), render: (row) => formatDate(row.closedAt) },
    { key: 'deadline', header: t('invoices.invoiceables.deadline'), render: (row) => <DeadlineBadge row={row} /> },
    { key: 'amount', header: t('invoices.common.amount'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.amount, row.currency) },
    {
      key: 'action',
      header: '',
      className: 'text-right',
      render: (row) =>
        row.draftId ? (
          <Button type="button" size="sm" variant="outline" icon="pencil" onClick={() => navigate(`/faturalar/${row.draftId}`)}>
            {t('invoices.invoiceables.goToDraft')}
          </Button>
        ) : (
          canIssue && (
            <Button type="button" size="sm" icon="plus" disabled={open.isPending} onClick={() => open.mutate(row)}>
              {t('invoices.common.openDraft')}
            </Button>
          )
        ),
    },
  ];

  const notStarted = list.data && list.data.startDate === null;
  const [bulkDoneBefore, bulkDoneAfter = ''] = t('invoices.invoiceables.bulkDone').split('{link}');

  return (
    <div className="flex flex-col gap-4">
      {notStarted && (
        <Alert tone="info" title={t('invoices.common.notStarted')}>
          {t('invoices.invoiceables.notStartedText')}{' '}
          {canSetup ? (
            <Link to="/faturalar/ayarlar" className="font-semibold hover:underline">
              {t('invoices.invoiceables.settingsLink')}
            </Link>
          ) : (
            t('invoices.invoiceables.settingsByAdmin')
          )}
        </Alert>
      )}
      <Toolbar>
        <ChoiceChips
          label={t('invoices.common.source')}
          options={[
            { value: 'FOLIO', label: t('invoices.invoiceables.kindFolio') },
            { value: 'EVENT', label: t('invoices.invoiceables.kindEvent') },
          ]}
          value={kind}
          onChange={(value) => value && setKind(value)}
        />
        <Select label={t('invoices.invoiceables.closed')} options={windowOptions(t)} value={days} onChange={(event) => setDays(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('invoices.common.search')} name="invoiceable-search" placeholder={kind === 'FOLIO' ? t('invoices.invoiceables.searchFolio') : t('invoices.invoiceables.searchEvent')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-60" />
        <Checkbox name="invoiceable-overdue" label={t('invoices.invoiceables.overdueOnly')} checked={overdueOnly} onChange={(event) => setOverdueOnly(event.target.checked)} />
      </Toolbar>
      {draftResult && (
        <BulkResultAlert
          title={t('invoices.invoiceables.bulkTitle')}
          result={draftResult}
          labelOf={(id) => draftResult.labels.get(id) ?? id}
          hint={t('invoices.invoiceables.bulkHint')}
          onClose={() => setDraftResult(null)}
        >
          {draftResult.succeeded > 0 && (
            <p className="mt-1 text-xs">
              {bulkDoneBefore}
              <Link to="/faturalar/taslaklar" className="font-semibold hover:underline">
                {t('invoices.layout.tabDrafts')}
              </Link>
              {bulkDoneAfter}
              {draftResult.needsBuyer > 0 && ` ${t('invoices.invoiceables.bulkNeedsBuyer', { count: draftResult.needsBuyer })}`}
            </p>
          )}
        </BulkResultAlert>
      )}
      {canIssue && selection.count > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-ink-muted">{t('invoices.invoiceables.selectedCount', { count: selection.count })}</span>
          <Button type="button" icon="plus" disabled={bulkDrafts.isPending || selection.count > MAX_BULK_INVOICES} onClick={() => bulkDrafts.mutate(selection.ids)}>
            {draftRunner.progress
              ? t('invoices.invoiceables.bulkProgress', { done: draftRunner.progress.done, total: draftRunner.progress.total })
              : t('invoices.invoiceables.bulkOpen', { count: selection.count })}
          </Button>
        </div>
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
        emptyTitle={notStarted ? t('invoices.common.notStarted') : search || overdueOnly ? t('invoices.invoiceables.emptyFiltered') : t('invoices.invoiceables.emptyTitle')}
        emptyHint={
          !notStarted && !search && !overdueOnly
            ? kind === 'FOLIO'
              ? t('invoices.invoiceables.emptyHintFolio')
              : t('invoices.invoiceables.emptyHintEvent')
            : undefined
        }
      />
      {list.data?.startDate && <p className="text-xs text-ink-muted">{t('invoices.invoiceables.startNote', { date: formatDate(list.data.startDate) })}</p>}
    </div>
  );
}
