import { eventBus } from '../../lib/events.js';
import { invalidateLicense } from './service.js';

/**
 * Lisans önbelleği: `license.changed` olayı o otelin etkin modül listesini hemen temizler (bkz. `service.js`).
 * İdempotent: ikinci çağrıda önceki abonelik kapatılır.
 */
let unsubscribe = () => {};

export function registerLicenseSubscribers() {
  unsubscribe();
  unsubscribe = eventBus.subscribe('license.changed', 'license-cache', (payload) => {
    invalidateLicense(payload.hotelId);
  });
}
