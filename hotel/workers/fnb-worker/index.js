import { BaseWorker } from '@hotelos/actor-kit';
import { fnbWorkerManifest } from './manifest.js';

/**
 * İş kuralı hatası (vardiya yok, sipariş iptal, toplam tutmadı) tekrar denemekle düzelmez: servisin tipli hataları
 * 4xx taşır; beklemeden personelin önüne düşsün.
 * @param {unknown} error
 */
function markBusinessErrorsFinal(error) {
  const status = /** @type {{ statusCode?: number }} */ (error)?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    /** @type {{ retryable?: boolean }} */ (error).retryable = false;
  }
  return error;
}

/**
 * Restoran aktörü (fnb-worker).
 *
 * Servisi dışarıdan alır (Prisma / HTTP bilmez; sahte servisle test edilir). Kararlar serviste (hangi vardiya,
 * toplam denetimi, iptal edilmişse iade uyarısı); aktör olayı işe çevirir, sonucu okunur yazar. Aynı olay iki kez
 * gelse de bir kez işlenir (olay kimliği, `ProcessedEvent`); servis de aynı siparişi ikinci kez düşürmez.
 */
class FnbWorker extends BaseWorker {
  /**
   * @param {{
   *   releasePaidOnlineOrder: (hotelId: string, payload: object) => Promise<{ released: boolean, already?: boolean, refundNeeded?: boolean, message: string, deliveryOrderId?: string | null }>,
   * }} service
   * @param {object} deps BaseWorker bağımlılıkları
   */
  constructor(service, deps) {
    super(
      fnbWorkerManifest,
      {
        /** Sanal POS ödemesi doğrulandı: mutfağa düşür. */
        'fnb.online_order.paid': async (payload) => {
          try {
            const result = await service.releasePaidOnlineOrder(payload.hotelId, payload);
            return {
              message: result.message,
              meta: { onlineOrderId: payload.onlineOrderId, number: payload.number, released: result.released, already: Boolean(result.already), refundNeeded: Boolean(result.refundNeeded), deliveryOrderId: result.deliveryOrderId ?? null },
            };
          } catch (error) {
            throw markBusinessErrorsFinal(error);
          }
        },
      },
      deps,
    );
  }

  /** Ödenmiş siparişin numarası ve tutarı görevin başlığında (garson panodan "Mutfağa gönder" der). */
  describeFallback(eventName, payload) {
    if (eventName === 'fnb.online_order.paid') return `Online sipariş ${payload.number} ödendi (${payload.amount} ${payload.currency}); mutfağa gönderin`;
    return super.describeFallback(eventName, payload);
  }
}

/**
 * @param {ConstructorParameters<typeof FnbWorker>[0]} service
 * @param {ConstructorParameters<typeof FnbWorker>[1]} deps
 */
export function createFnbWorker(service, deps) {
  return new FnbWorker(service, deps);
}

export { fnbWorkerManifest };
