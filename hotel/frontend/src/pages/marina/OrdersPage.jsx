import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MARINA_ORDER_STATUSES, marinaOrderCreateSchema, marinaServiceCharge, normalizeDecimalInput } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { ORDER_STATUS_TONES, formatDay, formatMeters, formatMoney, formatReading, marinaKeys, newRequestId, orderStatusLabel, serviceUnitLabel } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { BoatLink, BoatPicker, MarinaGuard, MoreButton, Tag } from './MarinaShared.jsx';

const PAGE_SIZE = 50;

/**
 * Kara hizmetleri (modül 67): çekme, indirme, yıkama, karada bekleme … Sipariş planlanır; "yapıldı" denince tutar
 * teknenin bugünkü sözleşmesinin folyosuna yazılır. Planlanmış sipariş iptal edilir; yapılmışın iptali marina
 * yönetiminde (kalem ters kayıtla düşer).
 */
export function OrdersPage() {
  const t = useT();
  const can = useCan();
  const statusOptions = [...MARINA_ORDER_STATUSES.map((value) => ({ value, label: orderStatusLabel(value) })), { value: '', label: t('common.all') }];
  const hotel = useHotelContext();
  const [status, setStatus] = useState('PLANNED');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [creating, setCreating] = useState(false);
  const [acting, setActing] = useState(null);
  const list = useInfiniteQuery({
    queryKey: marinaKeys.orders({ status, from, to }),
    queryFn: ({ pageParam }) => api(withQuery('/marina/orders', { status: status || undefined, from: from || undefined, to: to || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const canOperate = can(PERMISSIONS.MARINA_OPERATE);
  const canManage = can(PERMISSIONS.MARINA_MANAGE);
  const currency = hotel.data?.currency;
  const today = hotel.data?.today;

  const columns = [
    {
      key: 'plannedFor',
      header: t('marina.orders.day'),
      render: (row) => <span className={`whitespace-nowrap ${row.status === 'PLANNED' && today && row.plannedFor < today ? 'font-semibold text-warning-ink' : ''}`}>{formatDay(row.plannedFor)}</span>,
    },
    {
      key: 'service',
      header: t('marina.def.service'),
      render: (row) => (
        <div>
          <span className="font-semibold">{row.serviceName}</span>
          <span className="block text-xs text-ink-muted">{serviceUnitLabel(row.unit)}{Number(row.quantity) !== 1 ? ` · × ${formatReading(row.quantity)}` : ''}</span>
        </div>
      ),
    },
    {
      key: 'boat',
      header: t('marina.boats.colBoat'),
      render: (row) => (
        <div>
          <BoatLink id={row.boatId} name={row.boatName} />
          {row.berth && <span className="block whitespace-nowrap text-xs text-ink-muted">{row.berth}</span>}
        </div>
      ),
    },
    { key: 'status', header: t('marina.common.status'), render: (row) => <Tag tone={ORDER_STATUS_TONES[row.status]}>{orderStatusLabel(row.status)}</Tag> },
    {
      key: 'amount',
      header: t('marina.common.amount'),
      className: 'text-right',
      render: (row) =>
        row.amount ? (
          <span>
            <MoneyText value={row.amount} currency={currency} />
            {row.billedLength && <span className="block text-xs text-ink-muted">{formatMeters(row.billedLength)}</span>}
          </span>
        ) : (
          <span className="text-xs text-ink-muted"><MoneyText value={row.unitPrice} currency={currency} />{row.unit === 'PER_METER' ? ' / m' : ` / ${t('marina.orders.perPiece')}`}</span>
        ),
    },
  ];

  const actionsOf = (row) => {
    if (row.status === 'PLANNED' && canOperate) {
      return (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="outline" icon="check" onClick={() => setActing({ order: row, action: 'COMPLETE' })}>{t('marina.orders.done')}</Button>
          <Button size="sm" variant="ghost" icon="close" onClick={() => setActing({ order: row, action: 'CANCEL' })} aria-label={t('marina.orders.cancelAria', { service: row.serviceName })} />
        </div>
      );
    }
    if (row.status === 'DONE' && canManage) {
      return <Button size="sm" variant="ghost" icon="rotateCcw" onClick={() => setActing({ order: row, action: 'CANCEL' })}>{t('marina.orders.cancel')}</Button>;
    }
    return null;
  };

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('marina.boat.landServices')}
          description={t('marina.orders.description')}
          actions={canOperate ? <Button icon="plus" onClick={() => setCreating(true)}>{t('marina.orders.newOrder')}</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label={t('marina.common.status')} options={statusOptions} value={status} onChange={setStatus} />
          <div className="flex flex-wrap items-end gap-3">
            <Input label={t('marina.contractDialog.start')} type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-44" />
            <Input label={t('marina.boat.expires')} type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="w-44" />
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={t('marina.orders.emptyFilter')}
          emptyHint={canOperate ? t('marina.orders.emptyHint') : undefined}
          rowActions={canOperate || canManage ? actionsOf : undefined}
        />
        <MoreButton query={list} />
      </div>
      {creating && <OrderDialog onClose={() => setCreating(false)} />}
      {acting && <OrderActionDialog {...acting} currency={currency} onClose={() => setActing(null)} />}
    </MarinaGuard>
  );
}

/** Yeni sipariş. @param {{ onClose: () => void }} props */
function OrderDialog({ onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const [requestId] = useState(newRequestId);
  const [boat, setBoat] = useState(null);
  const [serviceId, setServiceId] = useState('');
  const [plannedInput, setPlannedFor] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const plannedFor = plannedInput || hotel.data?.today || '';
  const services = useQuery({ queryKey: marinaKeys.services({ active: true }), queryFn: () => api(withQuery('/marina/services', { limit: 200 })) });
  const service = services.data?.find((row) => row.id === serviceId) ?? null;
  let estimate = null;
  const quantityText = normalizeDecimalInput(quantity);
  if (service && boat && /^\d+(\.\d{1,2})?$/.test(quantityText)) {
    try {
      // Tahmin: kartın boyuyla (kesin tutar "yapıldı"da sözleşmenin faturalanan boyuyla hesaplanır).
      estimate = marinaServiceCharge({ unit: service.unit, price: service.price, quantity: Number(quantityText).toFixed(2), billedLength: Number(boat.length).toFixed(2) });
    } catch {
      estimate = null;
    }
  }
  const create = useMutation({
    mutationFn: (body) => apiPost('/marina/orders', body),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(t('marina.orders.planned', { boat: order.boatName, service: order.serviceName, date: formatDay(order.plannedFor) }));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { requestId, boatId: boat?.id, serviceId, plannedFor, quantity, note };
    const checked = validateWith(marinaOrderCreateSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    create.mutate(checked.data);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t('marina.orders.dialogTitle')}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">{estimate ? <>{t('marina.orders.estimate')} <MoneyText value={estimate} currency={hotel.data?.currency} /></> : ' '}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="marina-order-form" icon="check" disabled={create.isPending}>{create.isPending ? t('common.saving') : t('marina.orders.plan')}</Button>
          </div>
        </div>
      }
    >
      <form id="marina-order-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {boat ? (
            <p className="flex items-center gap-2 text-sm">
              <span className="font-semibold">{boat.name}</span>
              <span className="text-ink-muted">{formatMeters(boat.length)}{boat.current?.berth ? ` · ${boat.current.berth}` : ` · ${t('marina.orders.noContractLower')}`}</span>
              <Button size="sm" variant="ghost" onClick={() => setBoat(null)}>{t('marina.contractDialog.change')}</Button>
            </p>
          ) : (
            <BoatPicker onPick={(picked) => { setBoat(picked); setErrors({}); }} error={errors.boatId} />
          )}
        </div>
        {services.isPending ? (
          <Spinner label={t('marina.orders.servicesLoading')} />
        ) : services.isError ? (
          <Alert tone="danger" title={t('marina.orders.servicesFailed')}>{services.error.message}</Alert>
        ) : services.data.length === 0 ? (
          <Alert tone="warning" title={t('marina.def.noServices')} className="sm:col-span-2">{t('marina.orders.noServicesBody')}</Alert>
        ) : (
          <Select
            label={t('marina.def.service')}
            value={serviceId}
            onChange={(event) => setServiceId(event.target.value)}
            options={[{ value: '', label: t('marina.common.choose') }, ...services.data.map((row) => ({ value: row.id, label: `${row.name} · ${formatMoney(row.price, hotel.data?.currency)}${row.unit === 'PER_METER' ? ' / m' : ''}` }))]}
            error={errors.serviceId}
          />
        )}
        <Input label={t('marina.orders.day')} type="date" value={plannedFor} min={hotel.data?.today} onChange={(event) => setPlannedFor(event.target.value)} error={errors.plannedFor} required />
        <Input label={t('marina.orders.quantity')} inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} error={errors.quantity} placeholder="1" />
        <Textarea label={t('marina.common.note')} value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} rows={2} className="sm:col-span-2" />
      </form>
    </Modal>
  );
}

/** "Yapıldı" onayı ya da gerekçeli iptal. */
function OrderActionDialog({ order, action, currency, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const run = useMutation({
    mutationFn: () => apiPost(`/marina/orders/${order.id}/action`, { action, reason: action === 'CANCEL' ? reason : null, expectedUpdatedAt: order.updatedAt }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      const service = saved.serviceName;
      const message =
        action === 'COMPLETE'
          ? saved.charged
            ? t('marina.orders.completedCharged', { service, amount: formatMoney(saved.amount, currency) })
            : t('marina.orders.completed', { service })
          : order.status === 'DONE' && order.charged
            ? t('marina.orders.cancelledReversed', { service })
            : t('marina.orders.cancelled', { service });
      toastSuccess(message);
      onClose();
    },
    onError: (failure) => setError(failure.fields?.reason ?? failure.message),
  });
  const done = order.status === 'DONE';
  return (
    <Modal
      open
      onClose={onClose}
      title={action === 'COMPLETE' ? t('marina.orders.completeTitle', { service: order.serviceName }) : t('marina.orders.cancelTitle', { service: order.serviceName })}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant={action === 'COMPLETE' ? 'primary' : 'danger'}
            icon={action === 'COMPLETE' ? 'check' : 'close'}
            disabled={run.isPending || (action === 'CANCEL' && reason.trim().length < 3)}
            onClick={() => run.mutate()}
          >
            {run.isPending ? t('common.saving') : action === 'COMPLETE' ? t('marina.orders.completeSubmit') : t('marina.orders.cancelSubmit')}
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-muted">
        {order.boatName} · {formatDay(order.plannedFor)}.{' '}
        {action === 'COMPLETE'
          ? t('marina.orders.completeHint')
          : done
            ? t('marina.orders.cancelDoneHint')
            : t('marina.orders.cancelPlannedHint')}
      </p>
      {action === 'CANCEL' && <Input label={t('marina.meter.reason')} value={reason} onChange={(event) => { setReason(event.target.value); setError(''); }} error={error || undefined} required />}
      {action === 'COMPLETE' && error && <Alert tone="danger" title={t('marina.orders.postFailed')}>{error}</Alert>}
    </Modal>
  );
}
