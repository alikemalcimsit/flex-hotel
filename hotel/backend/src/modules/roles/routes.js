import { matrixUpdateSchema } from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as service from './service.js';

/**
 * Rol → izin matrisi route'ları (modül 2). Yalnızca `roles.manage` izni olan
 * (varsayılanda ADMIN) görür ve düzenler.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function roleRoutes(app) {
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.ROLES_MANAGE)] };

  app.get('/permissions', manage, async (request) => ({
    success: true,
    data: await service.getMatrix(request.hotelId),
  }));

  // Yetki dağıtan işlem: yakın zamanda doğrulanmış şifre ister (modül 71).
  app.put('/permissions', { preValidation: [...manage.preValidation, requireRecentAuth], schema: { body: matrixUpdateSchema } }, async (request) => ({
    success: true,
    data: await service.setMatrix(request.hotelId, request.body),
  }));
}
