import {
  advanceRoomChargesSchema,
  chargeBlockSchema,
  chargePreviewSchema,
  closeFolioSchema,
  createStayServiceSchema,
  folioItemParamSchema,
  folioItemsQuerySchema,
  folioListQuerySchema,
  folioParamSchema,
  folioPaymentsQuerySchema,
  folioRoutesSchema,
  folioStatementQuerySchema,
  folioStayParamSchema,
  mergeFoliosSchema,
  openFolioSchema,
  postChargeSchema,
  reopenFolioSchema,
  splitFolioSchema,
  splitItemSchema,
  stayServiceParamSchema,
  transferItemsSchema,
  updateFolioSchema,
  updateStayServiceSchema,
  voidRequestSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, assertRequestPermission, requirePermission } from '../../lib/permissions.js';
import { sendPdf } from '../../lib/pdf-response.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as payments from '../payments/service.js';
import * as service from './service.js';
import { renderFolioStatement } from './statement.js';
import { splitItem } from './split.js';
import * as extras from './stay-extras.js';

/**
 * Folyo route'ları (modül 15).
 *
 * Görüntüleme `folio.view` (kat hizmetleri görmez). Harcama işleme, aktarma,
 * bölme, birleştirme, yönlendirme, kapatma ve iptal isteği `folio.post`
 * (iptal onaya gider; karar `approvals.decide` ve isteyen dışında biri).
 * İndirim ve kapanmış folyoyu yeniden açma `folio.adjust`.
 */

const DISCOUNT_DENIED = 'İndirim uygulama yetkiniz yok; yöneticiye ya da muhasebeye başvurun.';

/**
 * @param {import('fastify').FastifyInstance} app
 */
export async function folioRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.FOLIO_VIEW)] };
  const post = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.FOLIO_POST)] };
  const adjust = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.FOLIO_ADJUST)] };

  /* ── Liste ve gece çalışması ── */

  app.get('/', { ...view, schema: { querystring: folioListQuerySchema } }, async (request) => ({
    success: true,
    data: await service.listFolios(request.hotelId, request.query),
  }));

  app.get('/room-charges', view, async (request) => ({
    success: true,
    data: await service.getRoomChargeStatus(request.hotelId),
  }));

  // Aktör kapalıyken (ya da beklemeden) gecenin oda ücretlerini işlemek; tekrar basmak güvenli.
  app.post('/room-charges/run', post, async (request) => ({
    success: true,
    data: await service.runRoomCharges(request.hotelId),
  }));

  app.post('/charges/preview', { ...post, schema: { body: chargePreviewSchema } }, async (request) => ({
    success: true,
    data: await service.previewCharge(request.hotelId, request.body),
  }));

  /* ── Konaklamanın folyoları ── */

  app.get('/stays/:reservationId', { ...view, schema: { params: folioStayParamSchema } }, async (request) => ({
    success: true,
    data: await service.getStayFolios(request.hotelId, request.params.reservationId),
  }));

  app.post(
    '/stays/:reservationId',
    { ...post, schema: { params: folioStayParamSchema, body: openFolioSchema } },
    async (request, reply) => {
      reply.code(201);
      return { success: true, data: await service.openFolio(request.hotelId, request.params.reservationId, request.body) };
    },
  );

  app.put(
    '/stays/:reservationId/routes',
    { ...post, schema: { params: folioStayParamSchema, body: folioRoutesSchema } },
    async (request) => ({
      success: true,
      data: await service.setRoutes(request.hotelId, request.params.reservationId, request.body),
    }),
  );

  app.post('/stays/:reservationId/room-charges', { ...post, schema: { params: folioStayParamSchema } }, async (request) => ({
    success: true,
    data: await service.postStayRoomCharges(request.hotelId, request.params.reservationId),
  }));

  // Peşin: içerideki misafir kalacağı geceleri şimdiden ödeyip faturasını istiyor (paket B).
  app.post(
    '/stays/:reservationId/advance-room-charges',
    { ...post, schema: { params: folioStayParamSchema, body: advanceRoomChargesSchema } },
    async (request) => ({
      success: true,
      data: await service.postAdvanceRoomCharges(request.hotelId, request.params.reservationId, request.body),
    }),
  );

  // Harcamaya kapat / aç: restoran, oda servisi ve spa bu odaya yazamaz.
  app.put('/stays/:reservationId/charge-block', { ...post, schema: { params: folioStayParamSchema, body: chargeBlockSchema } }, async (request) => ({
    success: true,
    data: await extras.setChargeBlock(request.hotelId, request.params.reservationId, request.body),
  }));

  /* ── Planlı hizmetler: günü gelince folyoya kendiliğinden işlenir ── */

  app.get('/stays/:reservationId/services', { ...view, schema: { params: folioStayParamSchema } }, async (request) => ({
    success: true,
    data: await extras.listStayServices(request.hotelId, request.params.reservationId),
  }));

  app.post(
    '/stays/:reservationId/services',
    { ...post, schema: { params: folioStayParamSchema, body: createStayServiceSchema } },
    async (request, reply) => {
      reply.code(201);
      return { success: true, data: await extras.createStayService(request.hotelId, request.params.reservationId, request.body) };
    },
  );

  app.patch(
    '/stays/:reservationId/services/:serviceId',
    { ...post, schema: { params: stayServiceParamSchema, body: updateStayServiceSchema } },
    async (request) => ({
      success: true,
      data: await extras.updateStayService(request.hotelId, request.params.reservationId, request.params.serviceId, request.body),
    }),
  );

  // Durdurulur, silinmez: işlenmiş günleri folyoda kalır.
  app.delete('/stays/:reservationId/services/:serviceId', { ...post, schema: { params: stayServiceParamSchema } }, async (request) => ({
    success: true,
    data: await extras.cancelStayService(request.hotelId, request.params.reservationId, request.params.serviceId),
  }));

  /* ── Tek folyo ── */

  app.get('/:folioId', { ...view, schema: { params: folioParamSchema } }, async (request) => ({
    success: true,
    data: await service.getFolio(request.hotelId, request.params.folioId),
  }));

  // Misafire verilen hesap dökümü (PDF).
  app.get('/:folioId/statement', { ...view, schema: { params: folioParamSchema, querystring: folioStatementQuerySchema } }, async (request, reply) =>
    sendPdf(reply, await renderFolioStatement(request.hotelId, request.params.folioId, request.query)),
  );

  app.get('/:folioId/items', { ...view, schema: { params: folioParamSchema, querystring: folioItemsQuerySchema } }, async (request) => ({
    success: true,
    data: await service.listFolioItems(request.hotelId, request.params.folioId, request.query),
  }));

  // Ödemeler modül 17'nin (yazma uçları `/payments`); folyoyu gören ödemelerini de görür.
  app.get(
    '/:folioId/payments',
    { ...view, schema: { params: folioParamSchema, querystring: folioPaymentsQuerySchema } },
    async (request) => ({
      success: true,
      data: await payments.listFolioPayments(request.hotelId, request.params.folioId, request.query),
    }),
  );

  app.patch('/:folioId', { ...post, schema: { params: folioParamSchema, body: updateFolioSchema } }, async (request) => ({
    success: true,
    data: await service.updateFolio(request.hotelId, request.params.folioId, request.body),
  }));

  app.post(
    '/:folioId/charges',
    { ...post, schema: { params: folioParamSchema, body: postChargeSchema } },
    async (request, reply) => {
      // İndirim gövdeye bağlı ek yetki: matris ayrı verebilir.
      if (request.body.type === 'DISCOUNT') assertRequestPermission(request, PERMISSIONS.FOLIO_ADJUST, DISCOUNT_DENIED);
      const result = await service.postCharge(request.hotelId, request.params.folioId, request.body);
      reply.code(result.created ? 201 : 200);
      return { success: true, data: result };
    },
  );

  app.post(
    '/:folioId/items/:itemId/void',
    { ...post, schema: { params: folioItemParamSchema, body: voidRequestSchema } },
    async (request, reply) => {
      reply.code(202);
      return {
        success: true,
        data: await service.requestVoid(request.hotelId, request.params.folioId, request.params.itemId, request.body),
      };
    },
  );

  // Tek kalemi yüzdeyle ya da tutarla böl; ayrılan pay seçilen (ya da yeni) folyoya geçer.
  app.post(
    '/:folioId/items/:itemId/split',
    { ...post, schema: { params: folioItemParamSchema, body: splitItemSchema } },
    async (request, reply) => {
      const result = await splitItem(request.hotelId, request.params.folioId, request.params.itemId, request.body);
      reply.code(result.created ? 201 : 200);
      return { success: true, data: result };
    },
  );

  app.post('/:folioId/transfer', { ...post, schema: { params: folioParamSchema, body: transferItemsSchema } }, async (request) => ({
    success: true,
    data: await service.transferItems(request.hotelId, request.params.folioId, request.body),
  }));

  app.post('/:folioId/split', { ...post, schema: { params: folioParamSchema, body: splitFolioSchema } }, async (request, reply) => {
    reply.code(201);
    return { success: true, data: await service.splitFolio(request.hotelId, request.params.folioId, request.body) };
  });

  app.post('/:folioId/merge', { ...post, schema: { params: folioParamSchema, body: mergeFoliosSchema } }, async (request) => ({
    success: true,
    data: await service.mergeFolios(request.hotelId, request.params.folioId, request.body),
  }));

  app.post('/:folioId/close', { ...post, schema: { params: folioParamSchema, body: closeFolioSchema } }, async (request) => ({
    success: true,
    data: await service.closeFolio(request.hotelId, request.params.folioId, request.body ?? {}),
  }));

  app.post('/:folioId/reopen', { ...adjust, schema: { params: folioParamSchema, body: reopenFolioSchema } }, async (request) => ({
    success: true,
    data: await service.reopenFolio(request.hotelId, request.params.folioId, request.body),
  }));
}
