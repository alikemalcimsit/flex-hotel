import { apartmentIdParamsSchema, apartmentMeterReadingSchema, apartmentMeterUndoSchema, apartmentSettingsSchema, apartmentUnitSchema, leaseCreateSchema, leaseListQuerySchema } from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import { runLeaseBilling } from './billing.js';
import * as leases from './leases.js';
import * as meters from './meters.js';
import * as settings from './settings.js';
import * as units from './units.js';

/**
 * Apart / rezidans — personel route'ları (modül 64), `/apartment` altında. Her uç tesisin türünü denetler (apart değilse 409
 * `NOT_APARTMENT`).
 *
 * - `apartment.view`: daireler, kira sözleşmeleri (dönemler, folyolar, faturalar), sayaç okumaları, ayar.
 * - `apartment.lease`: kira sözleşmesi açma, sayaç okuma.
 * - `apartment.manage`: daire bilgileri, ayar, son okumayı geri alma, döngüyü elle çalıştırma.
 *
 * Giriş / çıkış, ödeme, folyo ve fatura çekirdeğin ekranlarında (sözleşme = rezervasyon).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function apartmentRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.APARTMENT_VIEW);
  const lease = guard(PERMISSIONS.APARTMENT_LEASE);
  const manage = guard(PERMISSIONS.APARTMENT_MANAGE);
  // Varsayılan kira dışında kira: apart yönetimi ya da rezervasyon fiyat yetkisi.
  const canSetRent = (req) => req.auth.permissions.includes(PERMISSIONS.APARTMENT_MANAGE) || req.auth.permissions.includes(PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE);
  const ok = (data) => ({ success: true, data });
  const created = (reply, data) => reply.status(201).send(ok(data));

  app.get('/units', view, async (req) => ok(await units.listUnits(req.hotelId, { search: req.query?.search })));
  app.get('/units/:id', { ...view, schema: { params: apartmentIdParamsSchema } }, async (req) => ok(await units.getUnit(req.hotelId, req.params.id)));
  app.put('/units/:id', { ...manage, schema: { params: apartmentIdParamsSchema, body: apartmentUnitSchema } }, async (req) => ok(await units.saveUnit(req.hotelId, req.params.id, req.body)));

  app.get('/leases', { ...view, schema: { querystring: leaseListQuerySchema } }, async (req) => ok(await leases.listLeases(req.hotelId, req.query)));
  app.get('/leases/:id', { ...view, schema: { params: apartmentIdParamsSchema } }, async (req) => ok(await leases.getLease(req.hotelId, req.params.id)));
  app.post('/leases', { ...lease, schema: { body: leaseCreateSchema } }, async (req, reply) => created(reply, await leases.createLease(req.hotelId, req.body, { canSetRent: canSetRent(req) })));
  app.post('/leases/:id/billing', { ...manage, schema: { params: apartmentIdParamsSchema } }, async (req) => {
    const result = await runLeaseBilling(req.hotelId, req.params.id);
    return ok({ ...result, lease: await leases.getLease(req.hotelId, req.params.id) });
  });

  app.get('/meters/readings', view, async (req) => ok(await meters.listReadings(req.hotelId, { unitId: req.query?.unitId, kind: req.query?.kind })));
  app.post('/meters/readings', { ...lease, schema: { body: apartmentMeterReadingSchema } }, async (req, reply) => created(reply, await meters.recordReading(req.hotelId, req.body)));
  app.post('/meters/readings/:id/undo', { ...manage, schema: { params: apartmentIdParamsSchema, body: apartmentMeterUndoSchema } }, async (req) => {
    await meters.undoReading(req.hotelId, req.params.id, req.body);
    return ok({ undone: true });
  });

  app.get('/settings', view, async (req) => ok(await settings.getSettings(req.hotelId)));
  app.put('/settings', { ...manage, schema: { body: apartmentSettingsSchema } }, async (req) => ok(await settings.saveSettings(req.hotelId, req.body)));
}
