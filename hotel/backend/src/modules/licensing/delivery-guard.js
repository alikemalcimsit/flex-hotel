import { isCoreModule, subscriberOwner } from '@hotelos/hotel-contracts';
import { hasModuleOrOpen } from './service.js';

/**
 * Olay dağıtımının lisans denetimi (modül 72): `InMemoryEventBus`'a `shouldDeliver` olarak verilir.
 *
 * Bir olay, sahibi lisanssız bir modül olan dinleyiciye / aktöre verilmez. Bu tek geçit hem aktörleri (`fnb-worker`...)
 * hem süreç içi dinleyicileri (`devices:check-in`...) kapsar; sahibi katalogda `actors` / `subscribers` ile bildirilir
 * (bildirilmemiş dinleyici çekirdek altyapı sayılır, her otelde çalışır). Atlanan olay için **manuel görev açılmaz**
 * (aktörün "kapalı" olmasından farkı: iş o otelde hiç tanımlı değil). Hatada olay verilir (fail-open).
 */

/** @type {Map<string, string | null>} */
const ownerCache = new Map();

/** @param {string} subscriber */
function ownerOf(subscriber) {
  if (!ownerCache.has(subscriber)) ownerCache.set(subscriber, subscriberOwner(subscriber));
  return ownerCache.get(subscriber);
}

/**
 * @param {string} subscriber
 * @param {{ hotelId?: string } | null | undefined} payload
 * @returns {Promise<boolean>}
 */
export async function licenseDeliveryGuard(subscriber, payload) {
  const moduleKey = ownerOf(subscriber);
  if (!moduleKey || isCoreModule(moduleKey)) return true;
  const hotelId = payload?.hotelId;
  if (!hotelId) return true;
  return hasModuleOrOpen(hotelId, moduleKey);
}
