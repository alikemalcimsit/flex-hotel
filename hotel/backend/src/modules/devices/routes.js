import {
  deviceBridgeCreateSchema,
  deviceBridgeParamsSchema,
  deviceBridgeUpdateSchema,
  deviceCommandListQuerySchema,
  deviceCommandParamsSchema,
  deviceKeyActionSchema,
  deviceManualSchema,
  deviceParamsSchema,
  devicePhoneActionSchema,
  deviceReservationParamsSchema,
  deviceSaveSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requireAnyPermission, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as bridges from './bridges.js';
import { commandView } from './shared.js';
import { phoneAction, requestKeys } from './queue.js';
import * as service from './service.js';

/**
 * Donanım route'ları (modül 62), `/devices` altında (personel paneli).
 *
 * - Görmek (cihazlar, köprüler, komutlar, rezervasyon kartı): `devices.view`.
 * - Kart kopyala / yeniden kodla, rahatsız etmeyin / uyandırma, tekrar dene, elle yapıldı, iptal: `devices.operate`.
 * - Cihaz / köprü tanımı, anahtar, bağlantı denemesi: `devices.manage`.
 * - Girişteki kart seçenekleri: giriş yapabilen (`stays.manage`) ya da donanımı gören.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function deviceRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.DEVICES_VIEW);
  const operate = guard(PERMISSIONS.DEVICES_OPERATE);
  const manage = guard(PERMISSIONS.DEVICES_MANAGE);
  const ok = (data) => ({ success: true, data });

  app.get('/check-in-options', { preValidation: [withHotelContext, requireAnyPermission(PERMISSIONS.STAYS_MANAGE, PERMISSIONS.DEVICES_VIEW)] }, async (req) => ok(await service.checkInKeyOptions(req.hotelId)));

  app.get('/', view, async (req) => ok(await service.listDevices(req.hotelId)));
  app.post('/', { ...manage, schema: { body: deviceSaveSchema } }, async (req, reply) => {
    reply.status(201);
    return ok(await service.createDevice(req.hotelId, req.body));
  });
  app.get('/items/:deviceId', { ...view, schema: { params: deviceParamsSchema } }, async (req) => ok(await service.getDevice(req.hotelId, req.params.deviceId)));
  app.put('/items/:deviceId', { ...manage, schema: { params: deviceParamsSchema, body: deviceSaveSchema } }, async (req) => ok(await service.updateDevice(req.hotelId, req.params.deviceId, req.body)));
  app.delete('/items/:deviceId', { ...manage, schema: { params: deviceParamsSchema } }, async (req) => ok(await service.deleteDevice(req.hotelId, req.params.deviceId)));
  app.post('/items/:deviceId/test', { ...manage, schema: { params: deviceParamsSchema } }, async (req) => ok(await service.testDevice(req.hotelId, req.params.deviceId)));

  app.get('/bridges', view, async (req) => ok(await bridges.listBridges(req.hotelId)));
  app.post('/bridges', { ...manage, schema: { body: deviceBridgeCreateSchema } }, async (req, reply) => {
    reply.status(201);
    reply.header('cache-control', 'no-store');
    return ok(await bridges.createBridge(req.hotelId, req.body));
  });
  app.put('/bridges/:bridgeId', { ...manage, schema: { params: deviceBridgeParamsSchema, body: deviceBridgeUpdateSchema } }, async (req) => ok(await bridges.renameBridge(req.hotelId, req.params.bridgeId, req.body)));
  app.post('/bridges/:bridgeId/rotate', { ...manage, schema: { params: deviceBridgeParamsSchema } }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return ok(await bridges.rotateBridgeToken(req.hotelId, req.params.bridgeId));
  });
  app.post('/bridges/:bridgeId/revoke', { ...manage, schema: { params: deviceBridgeParamsSchema } }, async (req) => ok(await bridges.revokeBridge(req.hotelId, req.params.bridgeId)));

  app.get('/commands', { ...view, schema: { querystring: deviceCommandListQuerySchema } }, async (req) => ok(await service.listCommands(req.hotelId, req.query)));
  app.get('/commands/:commandId', { ...view, schema: { params: deviceCommandParamsSchema } }, async (req) => ok(await service.getCommand(req.hotelId, req.params.commandId)));
  app.post('/commands/:commandId/retry', { ...operate, schema: { params: deviceCommandParamsSchema } }, async (req) => ok(await service.retryCommand(req.hotelId, req.params.commandId)));
  app.post('/commands/:commandId/manual', { ...operate, schema: { params: deviceCommandParamsSchema, body: deviceManualSchema } }, async (req) => ok(await service.markCommandManual(req.hotelId, req.params.commandId, req.body)));
  app.post('/commands/:commandId/cancel', { ...operate, schema: { params: deviceCommandParamsSchema, body: deviceManualSchema } }, async (req) => ok(await service.cancelCommand(req.hotelId, req.params.commandId, req.body)));

  app.get('/reservations/:reservationId', { ...view, schema: { params: deviceReservationParamsSchema } }, async (req) => ok(await service.reservationDevices(req.hotelId, req.params.reservationId)));
  app.post('/reservations/:reservationId/keys', { ...operate, schema: { params: deviceReservationParamsSchema, body: deviceKeyActionSchema } }, async (req, reply) => {
    reply.status(201);
    return ok({ command: commandView(await requestKeys(req.hotelId, req.params.reservationId, req.body)) });
  });
  app.post('/reservations/:reservationId/phone', { ...operate, schema: { params: deviceReservationParamsSchema, body: devicePhoneActionSchema } }, async (req, reply) => {
    reply.status(201);
    return ok({ command: commandView(await phoneAction(req.hotelId, req.params.reservationId, req.body)) });
  });
}
