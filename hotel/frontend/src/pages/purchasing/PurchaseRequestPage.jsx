import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_REQUEST_REASON_LENGTH, cancelPurchaseRequestSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Icon, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { banquetKeys, dayText, eventPath } from '../../lib/banquet.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { purchasingKeys, usePurchasingLive } from '../../lib/kitchen.js';
import { quantityText } from '../../lib/kitchenFormat.js';
import { printDocument, purchaseRequestHtml } from '../../lib/kitchenPrint.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { ORDER_STATUS_TONES, REQUEST_STATUS_TONES } from '../../lib/purchasingFormat.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Satın alma talebi ekranı: malzeme başına toplam miktar, talep anındaki tahmini birim maliyet ve
 * tutar, etkinlik dökümü (hangi etkinliğin hangi gün ihtiyacı) ve zincir (teklif turu, sipariş).
 * Açık talep gerekçeyle iptal edilir (`purchasing.request`); A4 çıktı.
 */
export function PurchaseRequestPage() {
  const t = useT();
  const { requestId } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  const { data: hotel } = useHotelContext();
  usePurchasingLive();
  const [cancelling, setCancelling] = useState(false);
  const query = useQuery({ queryKey: purchasingKeys.detail(requestId), queryFn: () => api(`/purchasing/requests/${requestId}`) });

  const cancel = useMutation({
    mutationFn: (body) => apiPost(`/purchasing/requests/${requestId}/cancel`, body),
    onSuccess: (result) => {
      queryClient.setQueryData(purchasingKeys.detail(requestId), result);
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      setCancelling(false);
      toastSuccess(result.source === 'BANQUET' ? t('purchasing.request.cancelledBanquet', { number: result.number }) : t('stock.count.cancelled', { number: result.number }));
    },
    onError: (error) => {
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: purchasingKeys.detail(requestId) });
      toastError(error.code === 'STALE_WRITE' ? t('purchasing.request.stale') : error.message);
    },
  });

  const back = (
    <Link to="/satin-alma/talepler" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
      <Icon name="arrowLeft" className="size-4" /> {t('purchasing.page.requests')}
    </Link>
  );
  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <QueryFallback query={query} errorTitle={t('purchasing.request.loadFailed')} />
      </div>
    );
  }
  const request = query.data;
  const currency = hotel?.currency;

  function print() {
    if (!printDocument(purchaseRequestHtml(request, { hotelName: hotel?.name ?? '' }))) toastError(t('purchasing.common.printBlocked'));
  }

  return (
    <div className="flex flex-col gap-6">
      {back}
      <PageHeader
        title={request.number}
        description={`${t(`purchasing.requestSource.${request.source}`)} · ${request.requestedBy} · ${formatDate(request.createdAt)} · ${t('purchasing.common.neededOn', { date: dayText(request.neededBy) })}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={REQUEST_STATUS_TONES[request.status]}>{t(`purchasing.requestStatus.${request.status}`)}</Badge>
            <Button type="button" variant="outline" icon="fileText" onClick={print}>
              {t('purchasing.common.print')}
            </Button>
            {can(PERMISSIONS.PURCHASING_REQUEST) && request.status === 'OPEN' && (
              <Button type="button" variant="dangerSoft" icon="close" onClick={() => setCancelling(true)}>
                {t('stock.count.cancel')}
              </Button>
            )}
          </div>
        }
      />
      {request.status === 'CANCELLED' && (
        <Alert tone="info" title={t('purchasing.request.cancelledTitle')}>
          {request.cancelledBy} · {formatDate(request.cancelledAt)} · {request.cancelReason}
        </Alert>
      )}
      {request.note && <Alert tone="info">{t('kitchen.print.note', { note: request.note })}</Alert>}
      <Card title={request.events ? t('purchasing.common.itemsEvents', { items: request.items.length, events: request.events }) : t('purchasing.common.items', { count: request.items.length })} description={t('purchasing.request.costHint')}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2 pr-2">{t('kitchen.stockItems.colItem')}</th>
                <th className="py-2 pr-2 text-right">{t('kitchen.print.colQuantity')}</th>
                <th className="py-2 pr-2 text-right">{t('kitchen.print.colEstUnit')}</th>
                <th className="py-2 pr-2 text-right">{t('kitchen.print.colEstAmount')}</th>
                <th className="py-2 pr-2">{t('kitchen.print.colNeed')}</th>
                <th className="py-2 pr-2">{t('kitchen.print.colEventBreakdown')}</th>
                <th className="py-2">{t('purchasing.request.colChain')}</th>
              </tr>
            </thead>
            <tbody>
              {request.items.map((item) => (
                <tr key={item.stockItemId} className="border-b border-line align-top last:border-0">
                  <td className="py-2 pr-2">
                    <span className="block font-semibold text-ink">{item.name}</span>
                    <span className="block text-xs text-ink-muted">{[item.code, t(`kitchen.stockGroup.${item.group}`)].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{quantityText(item.quantity, item.unit)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatMoney(item.unitCost, currency)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatMoney(item.cost, currency)}</td>
                  <td className="py-2 pr-2">{dayText(item.neededBy)}</td>
                  <td className="py-2 text-xs">
                    <ul className="flex flex-col gap-0.5">
                      {item.events.map((entry) => (
                        <li key={`${entry.eventId}-${entry.neededBy}`}>
                          {entry.eventId ? (
                            <Link to={eventPath(entry.eventId, 'menu')} className="font-semibold text-ink hover:underline">
                              {entry.code}
                            </Link>
                          ) : (
                            '—'
                          )}{' '}
                          {entry.name} · {quantityText(entry.quantity, item.unit)} · {dayText(entry.neededBy)}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="py-2 text-xs">
                    {item.rounds.length === 0 && item.orders.length === 0 ? (
                      <span className="text-ink-muted">{t('purchasing.request.notInRound')}</span>
                    ) : (
                      <ul className="flex flex-col gap-1">
                        {item.rounds.map((round) => (
                          <li key={round.id}>
                            <Link to={`/satin-alma/teklif-turlari/${round.id}`} className="font-mono font-semibold text-ink hover:underline">
                              {round.number}
                            </Link>
                          </li>
                        ))}
                        {item.orders.map((order) => (
                          <li key={order.id} className="flex items-center gap-1.5">
                            <Link to={`/satin-alma/siparisler/${order.id}`} className="font-mono font-semibold text-ink hover:underline">
                              {order.number}
                            </Link>
                            <Badge tone={ORDER_STATUS_TONES[order.status]}>{t(`purchasing.orderStatus.${order.status}`)}</Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-right text-sm">
          {t('purchasing.request.estTotal')} <strong className="tabular-nums">{formatMoney(request.estimatedTotal, currency)}</strong>
        </p>
      </Card>
      {cancelling && <CancelDialog source={request.source} busy={cancel.isPending} onConfirm={(reason) => cancel.mutate({ expectedUpdatedAt: request.updatedAt, reason })} onClose={() => setCancelling(false)} />}
    </div>
  );
}

/** @param {{ source: string, busy: boolean, onConfirm: (reason: string) => void, onClose: () => void }} props */
function CancelDialog({ source, busy, onConfirm, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(cancelPurchaseRequestSchema, { expectedUpdatedAt: new Date().toISOString(), reason });
    if (!checked.ok) return setError(checked.errors.reason ?? t('purchasing.reason.invalid'));
    setError(null);
    onConfirm(reason.trim());
  }
  return (
    <Modal
      open
      size="sm"
      title={t('purchasing.request.cancelTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="request-cancel-form" variant="danger" icon="close" disabled={busy}>
            {busy ? t('stock.count.cancelling') : t('stock.count.cancel')}
          </Button>
        </>
      }
    >
      <form id="request-cancel-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">{source === 'BANQUET' ? t('purchasing.request.cancelBanquetHint') : t('purchasing.request.cancelHint')}</p>
        <Textarea label={t('purchasing.reason.label')} name="request-cancel-reason" rows={3} maxLength={MAX_REQUEST_REASON_LENGTH} value={reason} onChange={(event) => setReason(event.target.value)} error={error ?? undefined} required disabled={busy} />
      </form>
    </Modal>
  );
}
