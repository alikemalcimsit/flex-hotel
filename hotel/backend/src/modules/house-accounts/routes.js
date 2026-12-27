import {
  createHouseAccountSchema,
  groupAccountSchema,
  houseAccountDetailQuerySchema,
  houseAccountListQuerySchema,
  houseAccountParamSchema,
  openFolioSchema,
  reservationGroupParamSchema,
  updateHouseAccountSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as groupAccount from './group.js';
import * as service from './service.js';

/**
 * Müşteri hesabı route'ları (paket B). Görmek `folio.view`, açmak ve düzenlemek `folio.post`. Restoranın
 * "hesaba yaz" araması kendi izniyle `/pos/accounts`'tadır.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function houseAccountRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.FOLIO_VIEW)] };
  const post = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.FOLIO_POST)] };
  const params = houseAccountParamSchema;

  app.get('/', { ...view, schema: { querystring: houseAccountListQuerySchema } }, async (request) => ({
    success: true,
    data: await service.listAccounts(request.hotelId, request.query),
  }));

  app.post('/', { ...post, schema: { body: createHouseAccountSchema } }, async (request, reply) => {
    reply.code(201);
    return { success: true, data: await service.createAccount(request.hotelId, request.body) };
  });

  app.get('/:accountId', { ...view, schema: { params, querystring: houseAccountDetailQuerySchema } }, async (request) => ({
    success: true,
    data: await service.getAccount(request.hotelId, request.params.accountId, request.query),
  }));

  app.patch('/:accountId', { ...post, schema: { params, body: updateHouseAccountSchema } }, async (request) => ({
    success: true,
    data: await service.updateAccount(request.hotelId, request.params.accountId, request.body),
  }));

  app.post('/:accountId/folios', { ...post, schema: { params, body: openFolioSchema } }, async (request, reply) => {
    reply.code(201);
    return { success: true, data: await service.openAccountFolio(request.hotelId, request.params.accountId, request.body) };
  });

  /* ── Grubun ana hesabı ── */

  app.put('/groups/:groupId', { ...post, schema: { params: reservationGroupParamSchema, body: groupAccountSchema } }, async (request) => ({
    success: true,
    data: await groupAccount.setGroupAccount(request.hotelId, request.params.groupId, request.body),
  }));

  // Odaların bağını kaldırır; hesap ve içindeki kalemler durur.
  app.delete('/groups/:groupId/routes', { ...post, schema: { params: reservationGroupParamSchema } }, async (request) => ({
    success: true,
    data: await groupAccount.setGroupAccount(request.hotelId, request.params.groupId, { routeTypes: [] }),
  }));
}
