import {
  timeshareAllocateSchema,
  timeshareCalendarQuerySchema,
  timeshareDuesGenerateSchema,
  timeshareDuesListQuerySchema,
  timeshareIdParamsSchema,
  timeshareOwnerCreateSchema,
  timeshareOwnerUpdateSchema,
  timesharePointsAdjustSchema,
  timesharePointsBookingSchema,
  timesharePointsCancelSchema,
  timesharePointsQuoteSchema,
  timeshareSettingsSchema,
  timeshareShareCreateSchema,
  timeshareShareUpdateSchema,
  timeshareSwapCreateSchema,
  timeshareSwapDecisionSchema,
  timeshareSwapListQuerySchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as allocation from './allocation.js';
import { rightsCalendar } from './calendar.js';
import * as dues from './dues.js';
import * as owners from './owners.js';
import * as points from './points.js';
import { settleRental } from './rental.js';
import * as settings from './settings.js';
import * as shares from './shares.js';
import * as swaps from './swaps.js';

/**
 * Devremülk — personel route'ları (modül 66), `/timeshare` altında. Her uç tesisin türünü denetler (devremülk değilse 409
 * `NOT_TIMESHARE`).
 *
 * - `timeshare.view`: malikler, hisseler, haklar takvimi, takaslar, puanlı konaklamalar, aidatlar, ayar.
 * - `timeshare.operate`: malik / hisse kaydı, haftayı kiraya ver / geri al, takas talebi + karşı malik cevabı + vazgeçme,
 *   puanla konaklama ve iptali.
 * - `timeshare.manage`: takas onayı / reddi, yıllık dağıtım (hafta + puan), kiralama payı hesabı, aidat tahakkuku, puan
 *   düzeltmesi, ayar.
 *
 * Giriş / çıkış, folyo ve tahsilat çekirdeğin ekranlarında (malik kullanımı = 0 TL rezervasyon; aidat tahsilatı ön muhasebede).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function timeshareRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.TIMESHARE_VIEW);
  const operate = guard(PERMISSIONS.TIMESHARE_OPERATE);
  const manage = guard(PERMISSIONS.TIMESHARE_MANAGE);
  const ok = (data) => ({ success: true, data });
  const created = (reply, data) => reply.status(201).send(ok(data));
  const byId = { params: timeshareIdParamsSchema };

  app.get('/owners', view, async (req) => ok(await owners.listOwners(req.hotelId, { search: req.query?.search })));
  app.get('/owners/:id', { ...view, schema: byId }, async (req) => ok(await owners.getOwner(req.hotelId, req.params.id)));
  app.post('/owners', { ...operate, schema: { body: timeshareOwnerCreateSchema } }, async (req, reply) => created(reply, await owners.createOwner(req.hotelId, req.body)));
  app.put('/owners/:id', { ...operate, schema: { ...byId, body: timeshareOwnerUpdateSchema } }, async (req) => ok(await owners.updateOwner(req.hotelId, req.params.id, req.body)));
  app.post('/owners/:id/points/adjust', { ...manage, schema: { ...byId, body: timesharePointsAdjustSchema } }, async (req) => ok(await points.adjustPoints(req.hotelId, req.params.id, req.body)));

  app.get('/shares', view, async (req) => ok(await shares.listShares(req.hotelId, { roomId: req.query?.roomId, ownerId: req.query?.ownerId })));
  app.post('/shares', { ...operate, schema: { body: timeshareShareCreateSchema } }, async (req, reply) => created(reply, await shares.createShare(req.hotelId, req.body)));
  app.put('/shares/:id', { ...operate, schema: { ...byId, body: timeshareShareUpdateSchema } }, async (req) => ok(await shares.updateShare(req.hotelId, req.params.id, req.body)));

  app.get('/calendar', { ...view, schema: { querystring: timeshareCalendarQuerySchema } }, async (req) => ok(await rightsCalendar(req.hotelId, req.query.year)));
  app.post('/allocations', { ...manage, schema: { body: timeshareAllocateSchema } }, async (req) => ok(await allocation.allocateYear(req.hotelId, req.body.year)));
  app.get('/usages/:id', { ...view, schema: byId }, async (req) => ok(await allocation.usageView(req.hotelId, req.params.id)));
  app.post('/usages/:id/release', { ...operate, schema: byId }, async (req) => ok(await allocation.releaseUsage(req.hotelId, req.params.id)));
  app.post('/usages/:id/reclaim', { ...operate, schema: byId }, async (req) => ok(await allocation.reclaimUsage(req.hotelId, req.params.id)));
  app.post('/usages/:id/settle', { ...manage, schema: byId }, async (req) => ok(await settleRental(req.hotelId, req.params.id)));

  app.get('/swaps', { ...view, schema: { querystring: timeshareSwapListQuerySchema } }, async (req) => ok(await swaps.listSwaps(req.hotelId, req.query)));
  app.post('/swaps', { ...operate, schema: { body: timeshareSwapCreateSchema } }, async (req, reply) => created(reply, await swaps.createSwap(req.hotelId, req.body)));
  app.post('/swaps/:id/accept', { ...operate, schema: byId }, async (req) => ok(await swaps.acceptSwap(req.hotelId, req.params.id)));
  app.post('/swaps/:id/decline', { ...operate, schema: { ...byId, body: timeshareSwapDecisionSchema } }, async (req) => ok(await swaps.declineSwap(req.hotelId, req.params.id, req.body.reason ?? null)));
  app.post('/swaps/:id/cancel', { ...operate, schema: { ...byId, body: timeshareSwapDecisionSchema } }, async (req) => ok(await swaps.cancelSwap(req.hotelId, req.params.id, req.body.reason ?? null)));
  app.post('/swaps/:id/approve', { ...manage, schema: byId }, async (req) => ok(await swaps.approveSwap(req.hotelId, req.params.id)));
  app.post('/swaps/:id/reject', { ...manage, schema: { ...byId, body: timeshareSwapDecisionSchema } }, async (req) => ok(await swaps.rejectSwap(req.hotelId, req.params.id, req.body.reason ?? null)));

  app.get('/points/bookings', view, async (req) => ok(await points.listBookings(req.hotelId, { status: req.query?.status === 'ACTIVE' || req.query?.status === 'CANCELLED' ? req.query.status : undefined })));
  app.get('/points/quote', { ...view, schema: { querystring: timesharePointsQuoteSchema } }, async (req) => ok(await points.quotePoints(req.hotelId, req.query)));
  app.post('/points/bookings', { ...operate, schema: { body: timesharePointsBookingSchema } }, async (req, reply) => created(reply, await points.bookWithPoints(req.hotelId, req.body)));
  app.post('/points/bookings/:id/cancel', { ...operate, schema: { ...byId, body: timesharePointsCancelSchema } }, async (req) => ok(await points.cancelPointsBooking(req.hotelId, req.params.id, req.body)));
  app.post('/points/allocate', { ...manage, schema: { body: timeshareAllocateSchema } }, async (req) => ok(await points.allocatePoints(req.hotelId, req.body.year)));

  app.get('/dues', { ...view, schema: { querystring: timeshareDuesListQuerySchema } }, async (req) => ok(await dues.listDues(req.hotelId, req.query)));
  app.post('/dues/generate', { ...manage, schema: { body: timeshareDuesGenerateSchema } }, async (req) => ok(await dues.generateDues(req.hotelId, req.body)));

  app.get('/settings', view, async (req) => ok(await settings.getSettings(req.hotelId)));
  app.put('/settings', { ...manage, schema: { body: timeshareSettingsSchema } }, async (req) => ok(await settings.saveSettings(req.hotelId, req.body)));
}
