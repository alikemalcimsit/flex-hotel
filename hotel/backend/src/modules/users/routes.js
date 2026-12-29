import {
  idParamSchema,
  listQuerySchema,
  resetPasswordSchema,
  updateUserSchema,
  userSessionParamSchema,
  userInputSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { userRoom } from '../../lib/realtime.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as security from './security.js';
import * as service from './service.js';

/**
 * Kullanıcı yönetimi route'ları (modül 2). Görüntüleme `users.view`, değişiklik
 * `users.manage` ister (varsayılanda ikisi de ADMIN). Ayarlar modülüyle aynı
 * desen: servis tipli hata fırlatır, merkezi handler HTTP'ye çevirir.
 *
 * Hesabı açan, değiştiren ya da korumasını kaldıran işlemler yakın zamanda doğrulanmış şifre ister (`requireRecentAuth`, modül
 * 71). Oturum kapatma ve kilit açma istemez: birincisi acil durumda hızlı olmalı, ikincisi yetki vermez.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function userRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.USERS_VIEW)] };
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.USERS_MANAGE)] };
  const sensitive = { preValidation: [...manage.preValidation, requireRecentAuth] };

  app.get('/', { ...view, schema: { querystring: listQuerySchema } }, async (request) => ({
    success: true,
    data: await service.listUsers(request.hotelId, request.query),
  }));

  app.post('/', { ...sensitive, schema: { body: userInputSchema } }, async (request, reply) => {
    const created = await service.createUser(request.hotelId, request.body, request.auth);
    reply.status(201);
    return { success: true, data: created };
  });

  app.put('/:id', { ...sensitive, schema: { params: idParamSchema, body: updateUserSchema } }, async (request) => {
    const { user, roleChanged } = await service.updateUser(request.hotelId, request.params.id, request.body, request.auth);
    // Rolü değişen kişinin canlı bağlantısı yeni izinleriyle yeniden kurulsun.
    if (roleChanged) app.io?.in(userRoom(request.hotelId, request.params.id)).disconnectSockets(true);
    return { success: true, data: user };
  });

  app.post(
    '/:id/reset-password',
    { ...sensitive, schema: { params: idParamSchema, body: resetPasswordSchema } },
    async (request) => ({
      success: true,
      data: await service.resetPassword(request.hotelId, request.params.id, request.body.password, request.auth),
    }),
  );

  /* ─────────────── Kişinin güvenliği (modül 71) ─────────────── */

  app.get('/:id/sessions', { ...view, schema: { params: idParamSchema } }, async (request) => ({
    success: true,
    data: await security.listUserSessions(request.hotelId, request.params.id, request.auth.sessionId),
  }));

  app.delete('/:id/sessions', { ...manage, schema: { params: idParamSchema } }, async (request) => ({
    success: true,
    data: await security.closeUserSessions(request.hotelId, request.params.id, undefined, request.auth),
  }));

  app.delete('/:id/sessions/:sessionId', { ...manage, schema: { params: userSessionParamSchema } }, async (request) => ({
    success: true,
    data: await security.closeUserSessions(request.hotelId, request.params.id, request.params.sessionId, request.auth),
  }));

  app.post('/:id/reset-two-factor', { ...sensitive, schema: { params: idParamSchema } }, async (request) => ({
    success: true,
    data: await security.resetUserTwoFactor(request.hotelId, request.params.id, request.auth),
  }));

  app.post('/:id/unlink-sso', { ...sensitive, schema: { params: idParamSchema } }, async (request) => ({
    success: true,
    data: await security.unlinkUserSso(request.hotelId, request.params.id, request.auth),
  }));

  app.post('/:id/unlock', { ...manage, schema: { params: idParamSchema } }, async (request) => ({
    success: true,
    data: await security.unlockUser(request.hotelId, request.params.id, request.auth),
  }));
}
