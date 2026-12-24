import { securityEventsQuerySchema, securityPolicySchema, supportAccessListQuerySchema, supportAccessLogQuerySchema, supportAccessParamSchema } from '@hotelos/hotel-contracts';
import { ForbiddenError } from '../../lib/errors.js';
import { PERMISSIONS, markAuthGuard, requirePermission } from '../../lib/permissions.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { withHotelContext } from '../../lib/tenant.js';
import { listSecurityEvents } from './events.js';
import * as policy from './policy.js';
import * as support from './support-access.js';

/** Otelin verisini dışarıya açan kararı yalnız yönetici verir; rol izinleri değiştirilerek başkasına geçirilemez. */
const requireAdmin = markAuthGuard(async function adminGuard(request) {
  if (request.auth?.role !== 'ADMIN') throw new ForbiddenError('Destek erişimini yalnız yönetici onaylayabilir');
});

/**
 * Otelin güvenliği (modül 71): kural, güvenlik olayları, destek erişimi. Kişinin kendi güvenliği `/auth` altında, başkasınınki
 * `/users/:id` altındadır.
 *
 * - `GET|PUT /policy`
 * - `GET /events` — giriş, iki adımlı giriş, yetki, dosya indirme, destek erişimi
 * - `GET /support-access`, `GET /support-access/open`, `GET /support-access/:accessId/log`
 * - `POST /support-access/:accessId/approve` (yönetici + şifre), `/deny`, `/end` (şifresiz: kesmek hızlı olmalı)
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function securityRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.USERS_VIEW)] };
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.USERS_MANAGE)] };
  const ok = (data) => ({ success: true, data });

  app.get('/policy', view, async (request) => ok(await policy.getSecurityOverview(request.hotelId)));

  app.put(
    '/policy',
    { preValidation: [...manage.preValidation, requireRecentAuth], schema: { body: securityPolicySchema } },
    async (request) => ok(await policy.savePolicy(request.hotelId, request.body, request.auth)),
  );

  app.get(
    '/events',
    { preValidation: [withHotelContext, requirePermission(PERMISSIONS.AUDIT_VIEW)], schema: { querystring: securityEventsQuerySchema } },
    async (request) => ok(await listSecurityEvents(request.hotelId, request.query)),
  );

  app.get('/support-access', { ...view, schema: { querystring: supportAccessListQuerySchema } }, async (request) => ok(await support.listAccess(request.hotelId, request.query)));

  app.get('/support-access/open', view, async (request) => ok(await support.listOpenAccess(request.hotelId)));

  app.get('/support-access/:accessId/log', { ...view, schema: { params: supportAccessParamSchema, querystring: supportAccessLogQuerySchema } }, async (request) =>
    ok(await support.getAccessLog(request.hotelId, request.params.accessId, request.query)),
  );

  app.post(
    '/support-access/:accessId/approve',
    { preValidation: [...manage.preValidation, requireAdmin, requireRecentAuth], schema: { params: supportAccessParamSchema } },
    async (request) => ok(await support.approveAccess(request.hotelId, request.params.accessId, request.auth)),
  );

  app.post('/support-access/:accessId/deny', { ...manage, schema: { params: supportAccessParamSchema } }, async (request) =>
    ok(await support.denyAccess(request.hotelId, request.params.accessId, request.auth)),
  );

  app.post('/support-access/:accessId/end', { ...manage, schema: { params: supportAccessParamSchema } }, async (request) =>
    ok(await support.endAccessByHotel(request.hotelId, request.params.accessId, request.auth)),
  );
}
