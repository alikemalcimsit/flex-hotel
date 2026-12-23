import { securityPolicySchema } from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as policy from './policy.js';

/**
 * Otelin güvenlik kuralı (modül 71). Kişinin kendi güvenliği `/auth` altında, başkasınınki `/users/:id` altındadır.
 * @param {import('fastify').FastifyInstance} app
 */
export async function securityRoutes(app) {
  app.get('/policy', { preValidation: [withHotelContext, requirePermission(PERMISSIONS.USERS_VIEW)] }, async (request) => ({
    success: true,
    data: await policy.getSecurityOverview(request.hotelId),
  }));

  app.put(
    '/policy',
    { preValidation: [withHotelContext, requirePermission(PERMISSIONS.USERS_MANAGE), requireRecentAuth], schema: { body: securityPolicySchema } },
    async (request) => ({ success: true, data: await policy.savePolicy(request.hotelId, request.body, request.auth) }),
  );
}
