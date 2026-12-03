import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiPost, apiPut, withQuery } from './api.js';
import { onlineOrderKeys } from './onlineOrder.js';
import { tNow } from '../i18n/translate.js';
import { toastError, toastSuccess } from '../store/toast.js';

/**
 * Online paket sipariş (modül 42'nin public sayfası) sorgu ve işlem kancaları. `pos.changed` kanalı açıkken yeni
 * sipariş / ödeme panoya kendiliğinden düşer; kanal kopukken pano aralıkla okunur.
 */

const REFRESH_CODES = Object.freeze(['STALE_WRITE', 'INVALID_TRANSITION', 'NO_SHIFT', 'NOT_PAID', 'PAYMENT_PROCESSING', 'ONLINE_ORDER_CANCELLED']);

export function useOnlineOrderSettings() {
  return useQuery({ queryKey: onlineOrderKeys.settings, queryFn: () => api('/pos/online-orders/settings') });
}

export function useSaveOnlineOrderSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => apiPut('/pos/online-orders/settings', body),
    onSuccess: (data) => {
      queryClient.setQueryData(onlineOrderKeys.settings, data);
      toastSuccess(tNow('pos.onlineSettings.saved'));
    },
  });
}

/** @param {{ outletId?: string }} filters @param {{ refetchInterval?: number | false }} [options] */
export function usePendingOnlineOrders(filters, { refetchInterval = false } = {}) {
  return useQuery({
    queryKey: onlineOrderKeys.pending(filters),
    queryFn: () => api(withQuery('/pos/online-orders/pending', { outletId: filters.outletId || undefined })),
    refetchInterval,
  });
}

/** Paket siparişin online kaynağı (yoksa boş). @param {string} deliveryOrderId @param {{ enabled?: boolean }} [options] */
export function useOnlineOrderOfDelivery(deliveryOrderId, { enabled = true } = {}) {
  return useQuery({ queryKey: onlineOrderKeys.byDelivery(deliveryOrderId), queryFn: () => api(`/pos/online-orders/by-delivery/${deliveryOrderId}`), enabled });
}

/**
 * Online siparişe işlem (onayla / mutfağa gönder, reddet, iptal et + iade): POS anahtarlarının hepsi tazelenir.
 * @param {{ onDone?: (order: any) => void }} [options]
 */
export function useOnlineOrderAction({ onDone } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, path, body }) => apiPost(`/pos/online-orders/${id}/${path}`, body),
    onSuccess: (order, { message }) => {
      queryClient.invalidateQueries({ queryKey: ['pos'] });
      if (message) toastSuccess(typeof message === 'function' ? message(order) : message);
      onDone?.(order);
    },
    onError: (error) => {
      if (REFRESH_CODES.includes(error.code)) queryClient.invalidateQueries({ queryKey: onlineOrderKeys.all });
      toastError(error.message);
    },
  });
}
