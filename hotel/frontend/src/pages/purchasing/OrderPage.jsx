import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiBlob, apiPost } from '../../lib/api.js';
import { dayText } from '../../lib/banquet.js';
import { formatDate, formatMoney, formatPercent } from '../../lib/format.js';
import { purchasingKeys, usePurchasingLive } from '../../lib/kitchen.js';
import { quantityText, unitText } from '../../lib/kitchenFormat.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { ORDER_STATUS_TONES } from '../../lib/purchasingFormat.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ReasonDialog } from './ReasonDialog.jsx';
import { ReceiveDialog } from './ReceiveDialog.jsx';

/** PDF bağlantısı bu kadar sonra bırakılır (sekme açılmış olur). */
const PDF_URL_TTL_MS = 60_000;

/**
 * Satın alma siparişi (modül 45): tedarikçi, beklenen teslim, vade, onay durumu, satırlar (sipariş /
 * alınan / kalan, seçim gerekçesi), mal kabuller. Eylemler: PDF, mal kabul (`purchasing.receive`),
 * iptal (onaylı, teslim alınmamış) ve eksik kapatma (kısmen teslim) — `purchasing.manage`.
 */
export function OrderPage() {
  const t = useT();
  const { orderId } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  usePurchasingLive();
  const [receiving, setReceiving] = useState(false);
  const [action, setAction] = useState(null);
  const [opening, setOpening] = useState(false);
  const query = useQuery({ queryKey: purchasingKeys.order(orderId), queryFn: () => api(`/purchasing/orders/${orderId}`) });
  const order = query.data;

  const act = useMutation({
    mutationFn: ({ kind, reason }) => apiPost(`/purchasing/orders/${orderId}/${kind}`, { expectedUpdatedAt: order.updatedAt, reason }),
    onSuccess: (result, { kind }) => {
      queryClient.setQueryData(purchasingKeys.order(orderId), result);
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      setAction(null);
      toastSuccess(kind === 'cancel' ? t('purchasing.order.cancelled', { number: result.number }) : t('purchasing.order.closed', { number: result.number }));
    },
    onError: (error) => {
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: purchasingKeys.order(orderId) });
      toastError(error.code === 'STALE_WRITE' ? t('purchasing.order.stale') : error.message);
    },
  });

  async function openPdf() {
    setOpening(true);
    // Sekme tıklamayla açılır (açılır pencere engeline takılmasın); PDF gelince adresi verilir.
    const tab = window.open('', '_blank');
    try {
      const blob = await apiBlob(`/purchasing/orders/${orderId}/pdf`);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else {
        const link = window.document.createElement('a');
        link.href = url;
        link.download = `${order.number}.pdf`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), PDF_URL_TTL_MS);
    } catch (error) {
      tab?.close();
      toastError(error.message);
    } finally {
      setOpening(false);
    }
  }

  const back = (
    <Link to="/satin-alma/siparisler" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
      <Icon name="arrowLeft" className="size-4" /> {t('purchasing.page.orders')}
    </Link>
  );
  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <QueryFallback query={query} errorTitle={t('purchasing.order.loadFailed')} />
      </div>
    );
  }

  const currency = order.currency;
  const canManage = can(PERMISSIONS.PURCHASING_MANAGE);
  const canReceive = can(PERMISSIONS.PURCHASING_RECEIVE) && order.receivable;
  return (
    <div className="flex flex-col gap-6">
      {back}
      <PageHeader
        title={`${order.number} · ${order.supplierName}`}
        description={[`${order.createdBy} · ${formatDate(order.createdAt)}`, order.round ? t('purchasing.order.roundMeta', { number: order.round.number }) : null, t('purchasing.order.expectedMeta', { date: dayText(order.expectedOn) }), t('purchasing.order.termMeta', { days: order.paymentTermDays })].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ORDER_STATUS_TONES[order.status]}>{t(`purchasing.orderStatus.${order.status}`)}</Badge>
            {order.late && <Badge tone="danger">{t('purchasing.common.late')}</Badge>}
            <Button type="button" variant="outline" icon="fileText" onClick={openPdf} disabled={opening}>
              {opening ? t('stock.counts.opening') : 'PDF'}
            </Button>
            {canReceive && (
              <Button type="button" icon="package" onClick={() => setReceiving(true)}>
                {t('purchasing.page.receipts')}
              </Button>
            )}
            {canManage && order.status === 'APPROVED' && (
              <Button type="button" variant="dangerSoft" icon="close" onClick={() => setAction('cancel')}>
                {t('stock.count.cancel')}
              </Button>
            )}
            {canManage && order.status === 'PARTIALLY_RECEIVED' && (
              <Button type="button" variant="outline" icon="checkCheck" onClick={() => setAction('close')}>
                {t('purchasing.order.closeShort')}
              </Button>
            )}
          </div>
        }
      />

      {order.status === 'PENDING_APPROVAL' && (
        <Alert tone="warning" title={t('purchasing.orderStatus.PENDING_APPROVAL')}>
          {t('purchasing.order.pendingText')}
          {order.approval?.expiresAt && t('purchasing.order.deadline', { date: formatDate(order.approval.expiresAt) })}
        </Alert>
      )}
      {order.status === 'REJECTED' && (
        <Alert tone="danger" title={order.approval?.status === 'EXPIRED' ? t('purchasing.order.expired') : t('purchasing.order.rejected')}>
          {order.approval?.decidedBy ? `${order.approval.decidedBy} · ${formatDate(order.approval.decidedAt)} · ` : ''}
          {order.approval?.note ?? ''} {t('purchasing.order.linesBack')}
        </Alert>
      )}
      {order.status === 'CANCELLED' && (
        <Alert tone="info" title={t('purchasing.order.cancelledTitle')}>
          {order.cancelledBy} · {formatDate(order.cancelledAt)} · {order.cancelReason}
        </Alert>
      )}
      {order.status === 'CLOSED' && (
        <Alert tone="info" title={t('purchasing.order.closedTitle')}>
          {order.closedBy} · {formatDate(order.closedAt)} · {order.closeReason}
        </Alert>
      )}
      {order.approval && order.approval.status === 'GRANTED' && (
        <p className="text-sm text-ink-soft">
          {t('purchasing.order.approvedBy')} <strong>{order.approvedBy}</strong> · {formatDate(order.approvedAt)}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title={t('purchasing.common.supplier')} className="lg:col-span-1">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {[
              [t('purchasing.supplier.title'), order.supplier.name],
              [t('purchasing.supplier.contact'), order.supplier.contactName],
              [t('purchasing.supplier.phone'), order.supplier.phone],
              [t('purchasing.supplier.email'), order.supplier.email],
              [t('purchasing.supplier.tax'), [order.supplier.taxOffice, order.supplier.taxNumber].filter(Boolean).join(' / ')],
            ]
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className="text-ink">{value}</dd>
                </div>
              ))}
          </dl>
        </Card>
        <Card title={t('stock.movements.total')} className="lg:col-span-2">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-ink-muted">{t('purchasing.common.exclVat')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatMoney(order.netTotal, currency)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">{t('purchasing.common.vat')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatMoney(order.taxTotal, currency)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">{t('purchasing.common.grandTotal')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatMoney(order.grandTotal, currency)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">{t('purchasing.common.received')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatMoney(order.receivedTotal, currency)}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card title={t('purchasing.common.lineCount', { count: order.lines.length })} description={t('purchasing.order.linesHint')}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2 pr-2">{t('kitchen.stockItems.colItem')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.order')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.order.colReceived')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.order.colRemaining')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.unitPrice')}</th>
                <th className="py-2 pr-2 text-right">{t('purchasing.common.vat')}</th>
                <th className="py-2 text-right">{t('stock.movements.total')}</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((line) => (
                <tr key={line.id} className="border-b border-line align-top last:border-0">
                  <td className="py-2 pr-2">
                    <span className="block font-semibold text-ink">{line.name}</span>
                    <span className="block text-xs text-ink-muted">{[line.code, line.neededBy ? t('purchasing.common.neededOn', { date: dayText(line.neededBy) }) : null].filter(Boolean).join(' · ')}</span>
                    {line.awardReason && <span className="block text-xs italic text-ink-soft">{t('purchasing.order.awardReason', { reason: line.awardReason })}</span>}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{quantityText(line.quantity, line.unit)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{quantityText(line.receivedQuantity, line.unit)}</td>
                  <td className={`py-2 pr-2 text-right tabular-nums ${line.remaining !== '0' ? 'font-semibold text-warning-ink' : 'text-ink-muted'}`}>{quantityText(line.remaining, line.unit)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {formatMoney(line.unitPrice, currency)}/{unitText(line.unit)}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatPercent(line.taxRatePct)}</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(line.total, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t('purchasing.order.receipts')} description={t('purchasing.order.receiptsHint')}>
        {order.receiptList.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('purchasing.order.noReceipts')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {order.receiptList.map((receipt) => (
              <li key={receipt.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Link to={`/satin-alma/mal-kabul/${receipt.id}`} className="font-mono font-semibold text-ink hover:underline">
                    {receipt.number}
                  </Link>{' '}
                  <span className="text-ink-muted">
                    · {t('purchasing.common.waybillNo', { number: receipt.waybillNumber })} · {dayText(receipt.receivedOn)} · {receipt.warehouseName} · {receipt.receivedBy}
                  </span>
                  {receipt.closedShort && (
                    <Badge tone="neutral" className="ml-1.5">
                      {t('purchasing.order.closedShortBadge')}
                    </Badge>
                  )}
                </span>
                <span className="font-semibold tabular-nums">{formatMoney(receipt.grandTotal, currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {receiving && <ReceiveDialog order={order} onClose={() => setReceiving(false)} />}
      {action === 'cancel' && (
        <ReasonDialog
          title={t('purchasing.order.cancelTitle')}
          message={t('purchasing.order.cancelMessage')}
          confirmLabel={t('stock.count.cancel')}
          busy={act.isPending}
          onConfirm={(reason) => act.mutate({ kind: 'cancel', reason })}
          onClose={() => setAction(null)}
        />
      )}
      {action === 'close' && (
        <ReasonDialog
          title={t('purchasing.order.closeTitle')}
          message={t('purchasing.order.closeMessage')}
          confirmLabel={t('purchasing.order.closeShort')}
          confirmVariant="primary"
          confirmIcon="checkCheck"
          busy={act.isPending}
          onConfirm={(reason) => act.mutate({ kind: 'close', reason })}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  );
}
