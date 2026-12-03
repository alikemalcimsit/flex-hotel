import { setupSessionParamSchema, setupStepParamSchema, setupStepSaveSchema } from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as service from './service.js';

/**
 * Kurulum sihirbazı uçları (modül 105). Kiracının kendi kurulumu: seçilen modüller lisansın dışına çıkamaz ve lisans
 * değişmez (`grantModules` yalnız platformun / demo kurulumunun kullandığı servis çağrısıdır, burada açılmaz).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function setupRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.SETTINGS_VIEW)] };
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.SETTINGS_MANAGE)] };
  const actorOf = (request) => ({ email: request.auth.email });

  app.get('/', view, async (request) => ({ success: true, data: await service.getSetupState(request.hotelId) }));

  app.post('/sessions', manage, async (request, reply) => {
    reply.status(201);
    return { success: true, data: await service.startSession(actorOf(request), request.hotelId) };
  });

  app.put('/sessions/:sessionId/steps/:step', { ...manage, schema: { params: setupSessionParamSchema.extend(setupStepParamSchema.shape), body: setupStepSaveSchema } }, async (request) => ({
    success: true,
    data: await service.saveStep(request.hotelId, request.params.sessionId, request.params.step, request.body.data, request.body.expectedUpdatedAt),
  }));

  app.post('/sessions/:sessionId/complete', { ...manage, schema: { params: setupSessionParamSchema } }, async (request, reply) => {
    // Yanıt, kullanıcı adımında üretilen ilk parolaları taşır: hiçbir ara katman saklamasın.
    reply.header('cache-control', 'no-store');
    const canManageUsers = request.auth.permissions.includes(PERMISSIONS.USERS_MANAGE);
    return { success: true, data: await service.completeSession(actorOf(request), request.hotelId, request.params.sessionId, { grantModules: false, canManageUsers }) };
  });

  app.post('/sessions/:sessionId/cancel', { ...manage, schema: { params: setupSessionParamSchema } }, async (request) => ({
    success: true,
    data: await service.cancelSession(request.hotelId, request.params.sessionId),
  }));
}
