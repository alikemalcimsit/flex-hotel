import {
  deliveryBoardQuerySchema,
  onlineOrderDeliveryParamSchema,
  onlineOrderParamSchema,
  onlineOrderSettingsSchema,
  onlineOrderShopParamSchema,
  onlineOrderTrackParamSchema,
  publicOnlineOrderSchema,
  refundOnlineOrderSchema,
  rejectOnlineOrderSchema,
  releaseOnlineOrderSchema,
} from '@hotelos/hotel-contracts';
import { guestLinkLimit } from '../../lib/guest-rate-limit.js';
import { PERMISSIONS, requireAnyPermission, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as service from './online-order.js';
import * as publicService from './online-order-public.js';
import * as settings from './online-order-settings.js';

/**
 * Online paket sipariş (modül 42'nin public sayfası) — personel uçları, `/pos/online-orders` altında.
 *
 * - **Garson** (`pos.operate`): bekleyenler (pano şeridi), sipariş ekranı, onayla / mutfağa gönder, reddet.
 * - **Şef garson** (`pos.supervise`): ödenmiş siparişi iptal et + karta iade iste (iade ayrıca dört göz).
 * - **Tanım** (`pos.setup`): ayar (okuma `pos.operate` da görür: sayfa adresi panoda).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function onlineOrderRoutes(app) {
  const operate = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.POS_OPERATE)] };
  const supervise = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.POS_SUPERVISE)] };
  const setup = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.POS_SETUP)] };
  const view = { preValidation: [withHotelContext, requireAnyPermission(PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT, PERMISSIONS.POS_SETUP)] };
  const ok = (data) => ({ success: true, data });

  app.get('/settings', view, async (request) => ok(await settings.getOnlineOrderSettings(request.hotelId)));
  app.put('/settings', { ...setup, schema: { body: onlineOrderSettingsSchema } }, async (request) => ok(await settings.updateOnlineOrderSettings(request.hotelId, request.body)));

  app.get('/pending', { ...view, schema: { querystring: deliveryBoardQuerySchema } }, async (request) => ok(await service.listPendingOnlineOrders(request.hotelId, request.query)));
  app.get('/by-delivery/:deliveryOrderId', { ...view, schema: { params: onlineOrderDeliveryParamSchema } }, async (request) =>
    ok(await service.onlineOrderOfDelivery(request.hotelId, request.params.deliveryOrderId)),
  );
  app.get('/:onlineOrderId', { ...view, schema: { params: onlineOrderParamSchema } }, async (request) => ok(await service.getOnlineOrder(request.hotelId, request.params.onlineOrderId)));
  app.post('/:onlineOrderId/release', { ...operate, schema: { params: onlineOrderParamSchema, body: releaseOnlineOrderSchema } }, async (request) =>
    ok(await service.releaseOnlineOrder(request.hotelId, request.params.onlineOrderId, request.body)),
  );
  app.post('/:onlineOrderId/reject', { ...operate, schema: { params: onlineOrderParamSchema, body: rejectOnlineOrderSchema } }, async (request) =>
    ok(await service.rejectOnlineOrder(request.hotelId, request.params.onlineOrderId, request.body)),
  );
  app.post('/:onlineOrderId/refund', { ...supervise, schema: { params: onlineOrderParamSchema, body: refundOnlineOrderSchema } }, async (request) =>
    ok(await service.refundOnlineOrder(request.hotelId, request.params.onlineOrderId, request.body)),
  );
}

/** Dakikada en fazla (IP başına; takipte bağlantı başına). Üstünde misafir kapsamının IP tavanı. */
const LIMITS = Object.freeze({ shop: 60, order: 5, track: 120, write: 10 });

/**
 * Müşterinin oturumsuz uçları, `/public/online-order` altında (misafir kapsamı: ortak IP tavanı). Yanıt önbelleğe
 * alınmaz; yönlendirmede bağlantı sızmaz. Sipariş yazımı IP başına dakikada 5.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function publicOnlineOrderRoutes(app) {
  const ok = (data) => ({ success: true, data });
  app.addHook('onSend', async (_request, reply) => {
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').header('x-content-type-options', 'nosniff');
  });
  /** @param {any} request */
  const meta = (request) => ({ ip: request.ip, locale: String(request.headers['accept-language'] ?? 'tr').slice(0, 2) });

  app.get('/track/:token', { ...guestLinkLimit(LIMITS.track), schema: { params: onlineOrderTrackParamSchema } }, async (request) => ok(await publicService.getTracking(request.params.token)));
  app.post('/track/:token/pay', { ...guestLinkLimit(LIMITS.write), schema: { params: onlineOrderTrackParamSchema } }, async (request) => ok(await publicService.payOrder(request.params.token, meta(request))));
  app.post('/track/:token/cancel', { ...guestLinkLimit(LIMITS.write), schema: { params: onlineOrderTrackParamSchema } }, async (request) => ok(await publicService.cancelByCustomer(request.params.token)));

  app.get('/:hotelCode', { ...guestLinkLimit(LIMITS.shop), schema: { params: onlineOrderShopParamSchema } }, async (request) => ok(await publicService.getShop(request.params.hotelCode)));
  app.post('/:hotelCode/orders', { ...guestLinkLimit(LIMITS.order), schema: { params: onlineOrderShopParamSchema, body: publicOnlineOrderSchema } }, async (request, reply) =>
    reply.status(201).send(ok(await publicService.placeOrder(request.params.hotelCode, request.body, meta(request)))),
  );
}
