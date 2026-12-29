import { pushPreferencesSchema, pushSubscribeSchema } from '@hotelos/hotel-contracts';
import { withHotelContext } from '../../lib/tenant.js';
import * as service from './service.js';

/**
 * Telefon bildirimleri (modül 73). İzin istemez: herkes yalnız kendi cihazını ve kendi tercihini yönetir; hangi uyarıyı
 * göreceğini zilin kuralı belirler.
 */
export async function pushRoutes(app) {
  const own = { preValidation: [withHotelContext] };

  app.get('/', own, async (request) => ({ success: true, data: await service.getPushState(request.auth, request.hotelId) }));

  app.put('/subscription', { ...own, schema: { body: pushSubscribeSchema } }, async (request) => ({
    success: true,
    data: await service.subscribeDevice(request.auth, request.body),
  }));

  app.delete('/subscription', own, async (request) => ({ success: true, data: await service.unsubscribeDevice(request.auth) }));

  app.put('/preferences', { ...own, schema: { body: pushPreferencesSchema } }, async (request) => ({
    success: true,
    data: await service.savePushPreferences(request.auth, request.hotelId, request.body),
  }));

  app.post('/test', own, async (request) => ({ success: true, data: await service.sendTestPush(request.auth) }));
}
