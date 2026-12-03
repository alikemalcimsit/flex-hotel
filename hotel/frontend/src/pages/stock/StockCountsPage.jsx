import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { STOCK_COUNT_STATUSES, createStockCountSchema } from '@hotelos/hotel-contracts';
import { Badge, Button, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { stockKeys, useWarehouses } from '../../lib/kitchen.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const PAGE_SIZE = 25;
export const STOCK_COUNT_STATUS_TONES = Object.freeze({ OPEN: 'info', APPROVED: 'success', CANCELLED: 'neutral' });

/**
 * Stok sayımları (modül 44): depo başına sayım; açılışta mevcutlar dondurulur, sayılan girilir, onayda fark
 * stoğa işler. Depoda aynı anda tek açık sayım. Açmak / saymak / onaylamak `stock.manage`.
 */
export function StockCountsPage() {
  const t = useT();
  const statusOptions = [{ value: '', label: t('kitchen.common.any') }, ...STOCK_COUNT_STATUSES.map((value) => ({ value, label: t(`stock.countStatus.${value}`) }))];
  const can = useCan();
  const canManage = can(PERMISSIONS.STOCK_MANAGE);
  const navigate = useNavigate();
  const { data: hotel } = useHotelContext();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [opening, setOpening] = useState(false);
  useEffect(() => setPage(1), [status]);
  const filters = { status: status || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: stockKeys.counts(filters), queryFn: () => api(withQuery('/stock/counts', filters)), placeholderData: keepPreviousData });

  const columns = [
    {
      key: 'number',
      header: t('stock.counts.colCount'),
      render: (row) => (
        <Link to={`/stok/sayim/${row.id}`} className="block hover:underline">
          <span className="block font-mono text-sm font-semibold text-ink">{row.number}</span>
          <span className="block text-xs text-ink-muted">{row.warehouse.name}</span>
        </Link>
      ),
    },
    {
      key: 'progress',
      header: t('stock.count.lines'),
      className: 'text-right tabular-nums',
      render: (row) => (
        <span className="block">
          <span className="block">
            {t('stock.counts.progress', { counted: row.counted, lines: row.lines })}
          </span>
          <span className="block text-xs text-ink-muted">{t('stock.counts.differing', { count: row.differing })}</span>
        </span>
      ),
    },
    {
      key: 'result',
      header: t('stock.counts.colResult'),
      className: 'text-right tabular-nums',
      render: (row) => (row.status === 'APPROVED' ? (
        <span className="block">
          <span className="block">{t('stock.counts.adjustments', { count: row.adjustedLines })}</span>
          <span className={`block text-xs ${Number(row.adjustedValue) < 0 ? 'text-sec-strong' : 'text-ink-muted'}`}>{formatMoney(row.adjustedValue, hotel?.currency)}</span>
        </span>
      ) : '—'),
    },
    {
      key: 'time',
      header: t('stock.counts.colTime'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block">
            {formatDateTime(row.openedAt)} · {row.openedBy}
          </span>
          <span className="block text-ink-muted">{row.approvedAt ? formatDateTime(row.approvedAt) : row.cancelledAt ? formatDateTime(row.cancelledAt) : '—'}</span>
        </span>
      ),
    },
    { key: 'status', header: t('kitchen.common.status'), render: (row) => <Badge tone={STOCK_COUNT_STATUS_TONES[row.status]}>{t(`stock.countStatus.${row.status}`)}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setOpening(true)}>
              {t('stock.counts.open')}
            </Button>
          )
        }
      >
        <Select label={t('kitchen.common.status')} name="stock-count-status" className="w-full sm:w-56" value={status} onChange={(event) => setStatus(event.target.value)} options={statusOptions} />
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
        emptyTitle={status ? t('stock.counts.emptyFiltered') : t('stock.counts.empty')}
        emptyHint={canManage ? t('stock.counts.emptyHintManage') : t('stock.counts.emptyHint')}
      />
      {opening && <OpenCountDialog onClose={() => setOpening(false)} onDone={(count) => navigate(`/stok/sayim/${count.id}`)} />}
    </div>
  );
}

/** @param {{ onClose: () => void, onDone: (count: any) => void }} props */
function OpenCountDialog({ onClose, onDone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const effective = warehouseId || (warehouses.data ?? []).find((row) => row.isDefault)?.id || '';
  const open = useMutation({
    mutationFn: (body) => apiPost('/stock/counts', body),
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toastSuccess(t('stock.counts.opened', { number: count.number, count: count.lines }));
      onDone(count);
    },
    onError: (failure) => {
      if (failure.fields) setErrors(failure.fields);
      toastError(failure.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { warehouseId: effective || undefined, note: note.trim() || null };
    const checked = validateWith(createStockCountSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    open.mutate(body);
  }
  const busy = open.isPending;
  return (
    <Modal
      open
      size="sm"
      title={t('stock.counts.open')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="open-count-form" icon="check" disabled={busy}>
            {busy ? t('stock.counts.opening') : t('stock.counts.openShort')}
          </Button>
        </>
      }
    >
      <form id="open-count-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-ink-soft">{t('stock.counts.openHint')}</p>
        <Select label={t('stock.manual.warehouse')} name="count-warehouse" options={[{ value: '', label: t('stock.manual.pickWarehouse') }, ...(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))]} value={effective} onChange={(event) => setWarehouseId(event.target.value)} error={errors.warehouseId} disabled={busy} />
        <Textarea label={t('kitchen.editor.colNote')} name="count-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} disabled={busy} />
      </form>
    </Modal>
  );
}
