import { z } from 'zod';
import {
  cancelGroupSchema,
  cancelReservationSchema,
  closeWaitlistSchema,
  createGroupReservationSchema,
  createReservationSchema,
  createSharerSchema,
  createWaitlistSchema,
  guestSearchQuerySchema,
  leaveShareSchema,
  linkSharerSchema,
  listQuerySchema,
  noShowBatchSchema,
  noShowReservationSchema,
  reservationAlertParamSchema,
  reservationAlertSchema,
  reservationGroupParamSchema,
  reservationListQuerySchema,
  reservationParamSchema,
  reservationQuoteSchema,
  reservationUpdatePreviewSchema,
  reservationVersionSchema,
  shareCandidatesQuerySchema,
  sharerPreviewSchema,
  updateReservationSchema,
  waitlistListQuerySchema,
  waitlistParamSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, assertRequestPermission, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import { getHotelSettings } from '../settings/service.js';
import { searchGuests } from './guests.js';
import * as alerts from './alerts.js';
import * as groups from './groups.js';
import * as service from './service.js';
import * as share from './share.js';
import * as waitlist from './waitlist.js';

/**
 * Rezervasyon route'ları (modül 4).
 *
 * Görüntüleme `reservations.view`; açma, düzenleme, iptal, gelmedi ve bekleme
 * listesi `reservations.manage`. Elle fiyat ayrıca `reservations.price_override`
 * ister; gövdeye bağlı olduğu için handler içinde denetlenir
 * (`assertRequestPermission`).
 *
 * Açma cevabının durum kodu sonucu söyler: `201` açıldı, `200` aynı istek
 * daha önce açılmıştı, `202` yer yok ve yönetici onayına gönderildi.
 */

const OUTCOME_STATUS = Object.freeze({ CREATED: 201, EXISTING: 200, APPROVAL_REQUESTED: 202, APPROVAL_PENDING: 202 });

const historyQuerySchema = z.object({ cursor: z.string().max(200, 'Geçersiz imleç').optional() });

const PRICE_OVERRIDE_DENIED = 'Fiyatı elle değiştirme yetkiniz yok; sistem fiyatıyla devam edin ya da yöneticiye başvurun.';

/**
 * @param {import('fastify').FastifyInstance} app
 */
export async function reservationRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.RESERVATIONS_VIEW)] };
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.RESERVATIONS_MANAGE)] };

  /** @param {import('fastify').FastifyRequest} request */
  const priceOverride = (request) => {
    assertRequestPermission(request, PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE, PRICE_OVERRIDE_DENIED);
    return true;
  };

  /* ── Liste, önizleme, misafir ── */

  app.get('/', { ...view, schema: { querystring: reservationListQuerySchema } }, async (request) => ({
    success: true,
    data: await service.listReservations(request.hotelId, request.query),
  }));

  // Gövdeli okuma: satır listesi sorgu dizesine sığmaz.
  app.post('/quote', { ...view, schema: { body: reservationQuoteSchema } }, async (request) => ({
    success: true,
    data: await service.quoteReservation(request.hotelId, request.body),
  }));

  app.get('/guests', { ...view, schema: { querystring: guestSearchQuerySchema } }, async (request) => ({
    success: true,
    data: await searchGuests(request.hotelId, request.query.q, await getHotelSettings(request.hotelId)),
  }));

  /* ── Bekleme listesi ── */

  app.get('/waitlist', { ...view, schema: { querystring: waitlistListQuerySchema } }, async (request) => ({
    success: true,
    data: await waitlist.listWaitlist(request.hotelId, request.query),
  }));

  app.post('/waitlist', { ...manage, schema: { body: createWaitlistSchema } }, async (request, reply) => {
    reply.status(201);
    return { success: true, data: await waitlist.createWaitlistEntry(request.hotelId, request.body) };
  });

  app.get('/waitlist/:waitlistId', { ...view, schema: { params: waitlistParamSchema } }, async (request) => ({
    success: true,
    data: await waitlist.getWaitlistEntry(request.hotelId, request.params.waitlistId),
  }));

  app.post(
    '/waitlist/:waitlistId/close',
    { ...manage, schema: { params: waitlistParamSchema, body: closeWaitlistSchema } },
    async (request) => ({
      success: true,
      data: await waitlist.closeWaitlistEntry(request.hotelId, request.params.waitlistId, request.body),
    }),
  );

  /* ── Açma ── */

  app.post('/', { ...manage, schema: { body: createReservationSchema } }, async (request, reply) => {
    const canOverridePrice = request.body.manualTotal != null ? priceOverride(request) : false;
    const result = await service.createReservation(request.hotelId, request.body, { canOverridePrice });
    reply.status(OUTCOME_STATUS[result.outcome] ?? 200);
    return { success: true, data: result };
  });

  app.post('/groups', { ...manage, schema: { body: createGroupReservationSchema } }, async (request, reply) => {
    const result = await service.createGroupReservation(request.hotelId, request.body);
    reply.status(OUTCOME_STATUS[result.outcome] ?? 200);
    return { success: true, data: result };
  });

  /* ── Grup dosyası (modül 30) ── */

  app.get('/groups', { ...view, schema: { querystring: listQuerySchema } }, async (request) => ({
    success: true,
    data: await groups.listGroups(request.hotelId, request.query),
  }));

  app.get('/groups/:groupId', { ...view, schema: { params: reservationGroupParamSchema } }, async (request) => ({
    success: true,
    data: await groups.getGroupFile(request.hotelId, request.params.groupId),
  }));

  app.post(
    '/groups/:groupId/cancel',
    { ...manage, schema: { params: reservationGroupParamSchema, body: cancelGroupSchema } },
    async (request) => ({
      success: true,
      data: await service.cancelGroup(request.hotelId, request.params.groupId, request.body),
    }),
  );

  /* ── Tek rezervasyon ── */

  /* ── Oda paylaşımı (107, paket C) ── */

  app.get('/:reservationId/share', { ...view, schema: { params: reservationParamSchema } }, async (request) => ({
    success: true,
    data: await share.getRoomShare(request.hotelId, request.params.reservationId),
  }));

  app.get('/:reservationId/share/candidates', { ...view, schema: { params: reservationParamSchema, querystring: shareCandidatesQuerySchema } }, async (request) => ({
    success: true,
    data: await share.listShareCandidates(request.hotelId, request.params.reservationId, request.query),
  }));

  app.post('/:reservationId/share/preview', { ...manage, schema: { params: reservationParamSchema, body: sharerPreviewSchema } }, async (request) => {
    const canOverridePrice = request.body.manualTotal != null ? priceOverride(request) : false;
    return { success: true, data: await share.previewSharer(request.hotelId, request.params.reservationId, request.body, { canOverridePrice }) };
  });

  app.post('/:reservationId/share', { ...manage, schema: { params: reservationParamSchema, body: createSharerSchema } }, async (request, reply) => {
    const canOverridePrice = request.body.manualTotal != null ? priceOverride(request) : false;
    const data = await share.addSharer(request.hotelId, request.params.reservationId, request.body, { canOverridePrice });
    return reply.status(OUTCOME_STATUS[data.outcome]).send({ success: true, data });
  });

  app.post('/:reservationId/share/link', { ...manage, schema: { params: reservationParamSchema, body: linkSharerSchema } }, async (request) => ({
    success: true,
    data: await share.linkSharer(request.hotelId, request.params.reservationId, request.body),
  }));

  app.post('/:reservationId/share/leave', { ...manage, schema: { params: reservationParamSchema, body: leaveShareSchema } }, async (request) => ({
    success: true,
    data: await share.leaveShare(request.hotelId, request.params.reservationId, request.body),
  }));

  app.get('/:reservationId', { ...view, schema: { params: reservationParamSchema } }, async (request) => ({
    success: true,
    data: await service.getReservation(request.hotelId, request.params.reservationId),
  }));

  app.get(
    '/:reservationId/history',
    { ...view, schema: { params: reservationParamSchema, querystring: historyQuerySchema } },
    async (request) => ({
      success: true,
      data: await service.getReservationHistory(request.hotelId, request.params.reservationId, request.query),
    }),
  );

  /* ── Uyarılar (paket A) ── */

  // Açık uyarılar ve misafirin işaretleri; sorunlu işaretinin sebebi yalnız misafir kartını görebilene.
  app.get('/:reservationId/attention', { ...view, schema: { params: reservationParamSchema } }, async (request) => ({
    success: true,
    data: await alerts.getReservationAttention(request.hotelId, request.params.reservationId, {
      canSeeReason: request.auth.permissions.includes(PERMISSIONS.GUESTS_VIEW),
    }),
  }));

  app.post(
    '/:reservationId/alerts',
    { ...manage, schema: { params: reservationParamSchema, body: reservationAlertSchema } },
    async (request, reply) => {
      reply.status(201);
      return { success: true, data: await alerts.createReservationAlert(request.hotelId, request.params.reservationId, request.body) };
    },
  );

  app.patch(
    '/:reservationId/alerts/:alertId',
    { ...manage, schema: { params: reservationAlertParamSchema, body: reservationAlertSchema } },
    async (request) => ({
      success: true,
      data: await alerts.updateReservationAlert(request.hotelId, request.params.reservationId, request.params.alertId, request.body),
    }),
  );

  app.post(
    '/:reservationId/alerts/:alertId/close',
    { ...manage, schema: { params: reservationAlertParamSchema } },
    async (request) => ({
      success: true,
      data: await alerts.closeReservationAlert(request.hotelId, request.params.reservationId, request.params.alertId),
    }),
  );

  app.patch(
    '/:reservationId',
    { ...manage, schema: { params: reservationParamSchema, body: updateReservationSchema } },
    async (request) => {
      const canOverridePrice = request.body.price?.mode === 'MANUAL' ? priceOverride(request) : false;
      return {
        success: true,
        data: await service.updateReservation(request.hotelId, request.params.reservationId, request.body, { canOverridePrice }),
      };
    },
  );

  // Düzenlemenin fiyat önizlemesi (yazmaz): yeni toplam ve indirimin ne olacağı (modül 31).
  app.post(
    '/:reservationId/preview',
    { ...manage, schema: { params: reservationParamSchema, body: reservationUpdatePreviewSchema } },
    async (request) => {
      const canOverridePrice = request.body.price?.mode === 'MANUAL' ? priceOverride(request) : false;
      return {
        success: true,
        data: await service.previewReservationUpdate(request.hotelId, request.params.reservationId, request.body, { canOverridePrice }),
      };
    },
  );

  app.post(
    '/:reservationId/confirm',
    { ...manage, schema: { params: reservationParamSchema, body: reservationVersionSchema } },
    async (request) => ({
      success: true,
      data: await service.confirmReservation(request.hotelId, request.params.reservationId, request.body),
    }),
  );

  app.post(
    '/:reservationId/cancel',
    { ...manage, schema: { params: reservationParamSchema, body: cancelReservationSchema } },
    async (request) => ({
      success: true,
      data: await service.cancelReservation(request.hotelId, request.params.reservationId, request.body),
    }),
  );

  /* Toplu gelmedi (seçilenler; tek tek işlemin kuralıyla, biri başarısızsa diğerleri sürer). */
  app.post('/no-show-batch', { ...manage, schema: { body: noShowBatchSchema } }, async (request) => ({
    success: true,
    data: await service.markNoShowBatch(request.hotelId, request.body.items, { waiveFee: request.body.waiveFee }),
  }));

  app.post(
    '/:reservationId/no-show',
    { ...manage, schema: { params: reservationParamSchema, body: noShowReservationSchema } },
    async (request) => ({
      success: true,
      data: await service.markNoShow(request.hotelId, request.params.reservationId, request.body),
    }),
  );

  app.post(
    '/:reservationId/reinstate',
    { ...manage, schema: { params: reservationParamSchema, body: reservationVersionSchema } },
    async (request) => ({
      success: true,
      data: await service.reinstateReservation(request.hotelId, request.params.reservationId, request.body),
    }),
  );
}
