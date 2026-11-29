import {
  marinaBerthBulkSchema,
  marinaBerthCreateSchema,
  marinaBerthListQuerySchema,
  marinaBerthOptionsQuerySchema,
  marinaBerthUpdateSchema,
  marinaBoatCreateSchema,
  marinaBoatListQuerySchema,
  marinaBoatUpdateSchema,
  marinaContractCreateSchema,
  marinaContractListQuerySchema,
  marinaMeterListQuerySchema,
  marinaMeterReadingSchema,
  marinaMeterRoundQuerySchema,
  marinaOrderActionSchema,
  marinaOrderCreateSchema,
  marinaOrderListQuerySchema,
  marinaParamSchema,
  marinaPierSchema,
  marinaPierUpdateSchema,
  marinaPlanQuerySchema,
  marinaReadingVoidSchema,
  marinaServiceListQuerySchema,
  marinaServiceSchema,
  marinaServiceUpdateSchema,
  marinaSettingsSchema,
  marinaTariffListQuerySchema,
  marinaTariffSchema,
  marinaTariffUpdateSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as boats from './boats.js';
import * as catalog from './catalog.js';
import * as contracts from './contracts.js';
import * as meters from './meters.js';
import * as orders from './orders.js';
import * as piers from './piers.js';
import { getPlan } from './plan.js';
import * as settings from './settings.js';

/**
 * Marina — personel route'ları (modül 67), `/marina` altında. Her uç tesisin türünü denetler (marina değilse 409
 * `NOT_MARINA`).
 *
 * - `marina.view`: iskele planı, bağlama yerleri, tekneler, sözleşmeler, sayaç okumaları, kara hizmetleri, tanımlar.
 * - `marina.contract`: tekne kartı ve bağlama sözleşmesi (yer önerisiyle).
 * - `marina.operate`: sayaç okuma, kara hizmeti siparişi ve "yapıldı / iptal" (planlanmış).
 * - `marina.manage`: iskele ve bağlama yerleri, tarifeler, hizmet listesi, ayar; tekne silme, indirim (sözleşmede),
 *   son okumayı geri alma, yapılmış hizmetin iptali.
 *
 * Bağlandı / ayrıldı / iptal, ödeme ve folyo çekirdeğin ön büro ekranlarında (sözleşme = rezervasyon).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function marinaRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.MARINA_VIEW);
  const contract = guard(PERMISSIONS.MARINA_CONTRACT);
  const operate = guard(PERMISSIONS.MARINA_OPERATE);
  const manage = guard(PERMISSIONS.MARINA_MANAGE);
  const canManage = (req) => req.auth.permissions.includes(PERMISSIONS.MARINA_MANAGE);
  const ok = (data) => ({ success: true, data });
  const created = (reply, data) => reply.status(201).send(ok(data));
  const deleted = { deleted: true };

  /* ── İskele planı ── */
  app.get('/plan', { ...view, schema: { querystring: marinaPlanQuerySchema } }, async (req) => ok(await getPlan(req.hotelId, req.query)));

  /* ── İskeleler ve bağlama yerleri ── */
  app.get('/piers', view, async (req) => ok(await piers.listPiers(req.hotelId)));
  app.post('/piers', { ...manage, schema: { body: marinaPierSchema } }, async (req, reply) => created(reply, await piers.createPier(req.hotelId, req.body)));
  app.put('/piers/:id', { ...manage, schema: { params: marinaParamSchema, body: marinaPierUpdateSchema } }, async (req) => ok(await piers.updatePier(req.hotelId, req.params.id, req.body)));
  app.delete('/piers/:id', { ...manage, schema: { params: marinaParamSchema } }, async (req) => {
    await piers.deletePier(req.hotelId, req.params.id);
    return ok(deleted);
  });
  app.get('/berths', { ...view, schema: { querystring: marinaBerthListQuerySchema } }, async (req) => ok(await piers.listBerths(req.hotelId, req.query)));
  app.get('/berths/:id', { ...view, schema: { params: marinaParamSchema } }, async (req) => ok(await piers.getBerth(req.hotelId, req.params.id)));
  app.post('/berths', { ...manage, schema: { body: marinaBerthCreateSchema } }, async (req, reply) => created(reply, await piers.createBerth(req.hotelId, req.body)));
  app.post('/berths/bulk', { ...manage, schema: { body: marinaBerthBulkSchema } }, async (req, reply) => created(reply, await piers.createBerthRange(req.hotelId, req.body)));
  app.put('/berths/:id', { ...manage, schema: { params: marinaParamSchema, body: marinaBerthUpdateSchema } }, async (req) => ok(await piers.updateBerth(req.hotelId, req.params.id, req.body)));
  app.delete('/berths/:id', { ...manage, schema: { params: marinaParamSchema } }, async (req) => {
    await piers.deleteBerth(req.hotelId, req.params.id);
    return ok(deleted);
  });

  /* ── Tekneler ── */
  app.get('/boats', { ...view, schema: { querystring: marinaBoatListQuerySchema } }, async (req) => ok(await boats.listBoats(req.hotelId, req.query)));
  app.get('/boats/:id', { ...view, schema: { params: marinaParamSchema } }, async (req) => ok(await boats.getBoat(req.hotelId, req.params.id)));
  app.post('/boats', { ...contract, schema: { body: marinaBoatCreateSchema } }, async (req, reply) => created(reply, await boats.createBoat(req.hotelId, req.body)));
  app.put('/boats/:id', { ...contract, schema: { params: marinaParamSchema, body: marinaBoatUpdateSchema } }, async (req) => ok(await boats.updateBoat(req.hotelId, req.params.id, req.body)));
  app.delete('/boats/:id', { ...manage, schema: { params: marinaParamSchema } }, async (req) => {
    await boats.deleteBoat(req.hotelId, req.params.id);
    return ok(deleted);
  });

  /* ── Tarifeler ve hizmet listesi ── */
  app.get('/tariffs', { ...view, schema: { querystring: marinaTariffListQuerySchema } }, async (req) => ok(await catalog.listTariffs(req.hotelId, req.query)));
  app.post('/tariffs', { ...manage, schema: { body: marinaTariffSchema } }, async (req, reply) => created(reply, await catalog.createTariff(req.hotelId, req.body)));
  app.patch('/tariffs/:id', { ...manage, schema: { params: marinaParamSchema, body: marinaTariffUpdateSchema } }, async (req) => ok(await catalog.setTariffActive(req.hotelId, req.params.id, req.body)));
  app.get('/services', { ...view, schema: { querystring: marinaServiceListQuerySchema } }, async (req) => ok(await catalog.listServices(req.hotelId, req.query)));
  app.post('/services', { ...manage, schema: { body: marinaServiceSchema } }, async (req, reply) => created(reply, await catalog.createService(req.hotelId, req.body)));
  app.put('/services/:id', { ...manage, schema: { params: marinaParamSchema, body: marinaServiceUpdateSchema } }, async (req) => ok(await catalog.updateService(req.hotelId, req.params.id, req.body)));

  /* ── Sözleşmeler ── */
  app.get('/berth-options', { ...contract, schema: { querystring: marinaBerthOptionsQuerySchema } }, async (req) => ok(await contracts.listBerthOptions(req.hotelId, req.query)));
  app.get('/contracts', { ...view, schema: { querystring: marinaContractListQuerySchema } }, async (req) => ok(await contracts.listContracts(req.hotelId, req.query)));
  app.get('/contracts/:id', { ...view, schema: { params: marinaParamSchema } }, async (req) => ok(await contracts.getContract(req.hotelId, req.params.id)));
  app.post('/contracts', { ...contract, schema: { body: marinaContractCreateSchema } }, async (req, reply) =>
    created(reply, await contracts.createContract(req.hotelId, req.body, { canDiscount: canManage(req) })),
  );

  /* ── Sayaç ── */
  app.get('/meters/round', { ...view, schema: { querystring: marinaMeterRoundQuerySchema } }, async (req) => ok(await meters.meterRound(req.hotelId, req.query)));
  app.get('/meters/readings', { ...view, schema: { querystring: marinaMeterListQuerySchema } }, async (req) => ok(await meters.listReadings(req.hotelId, req.query)));
  app.post('/meters/readings', { ...operate, schema: { body: marinaMeterReadingSchema } }, async (req, reply) => created(reply, await meters.recordReading(req.hotelId, req.body)));
  app.post('/meters/readings/:id/void', { ...manage, schema: { params: marinaParamSchema, body: marinaReadingVoidSchema } }, async (req) => {
    await meters.voidReading(req.hotelId, req.params.id, req.body);
    return ok({ voided: true });
  });

  /* ── Kara hizmetleri ── */
  app.get('/orders', { ...view, schema: { querystring: marinaOrderListQuerySchema } }, async (req) => ok(await orders.listOrders(req.hotelId, req.query)));
  app.get('/orders/:id', { ...view, schema: { params: marinaParamSchema } }, async (req) => ok(await orders.getOrder(req.hotelId, req.params.id)));
  app.post('/orders', { ...operate, schema: { body: marinaOrderCreateSchema } }, async (req, reply) => created(reply, await orders.createOrder(req.hotelId, req.body)));
  app.post('/orders/:id/action', { ...operate, schema: { params: marinaParamSchema, body: marinaOrderActionSchema } }, async (req) =>
    ok(await orders.actOnOrder(req.hotelId, req.params.id, req.body, { canManage: canManage(req) })),
  );

  /* ── Ayar ── */
  app.get('/settings', view, async (req) => ok(await settings.getMarinaSettings(req.hotelId)));
  app.put('/settings', { ...manage, schema: { body: marinaSettingsSchema } }, async (req) => ok(await settings.saveMarinaSettings(req.hotelId, req.body)));
}
