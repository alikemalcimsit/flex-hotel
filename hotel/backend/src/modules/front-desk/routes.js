import {
  arrivalsQuerySchema,
  checkInSchema,
  checkOutSchema,
  departuresQuerySchema,
  identityMatchQuerySchema,
  inHouseQuerySchema,
  registrationCardQuerySchema,
  revertStaySchema,
  stayParamSchema,
  checkInBatchSchema,
  checkOutBatchSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, assertRequestPermission, requirePermission } from '../../lib/permissions.js';
import { sendPdf } from '../../lib/pdf-response.js';
import { withHotelContext } from '../../lib/tenant.js';
import { findIdentityMatches } from '../guests/service.js';
import * as service from './service.js';
import { renderRegistrationCards } from './registration-card.js';
import { redactStayRow } from './rules.js';
import { getEvacuationList, redactEvacuation } from './evacuation.js';
import { getOfflineSnapshot } from './offline-snapshot.js';

/**
 * Ön büro route'ları (modül 6).
 *
 * Listeler ve özet `stays.view` (kat hizmetleri de gidecekleri görür); giriş,
 * çıkış, önizlemeler ve geri alma `stays.manage`. Giriş önizlemesi kimlik
 * numarasının tamamını döndürdüğü için görüntüleme izniyle açılmaz.
 * Gövdeye bağlı ek yetkiler: girişte oda seçmek `rooms.operate` (oda ataması),
 * bakiyeyle çıkış `stays.checkout_open_balance`.
 */

const OPEN_BALANCE_DENIED = 'Bakiyesi kapanmadan çıkış yapma yetkiniz yok; tahsilatı tamamlayın ya da yöneticiye başvurun.';
const ROOM_ASSIGN_DENIED = 'Oda atama yetkiniz yok; misafirin odası oda planından atanmalı.';

/**
 * @param {import('fastify').FastifyInstance} app
 */
/** Liste satırları görenin izinlerine göre ayıklanır (kat görevlisi telefon / tutar görmez). @param {{ items: object[] }} page @param {any} request */
const forViewer = (page, request) => ({ ...page, items: page.items.map((row) => redactStayRow(row, request.auth?.permissions ?? [])) });

export async function frontDeskRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.STAYS_VIEW)] };
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.STAYS_MANAGE)] };
  const params = { params: stayParamSchema };

  app.get('/summary', view, async (request) => ({
    success: true,
    data: await service.getFrontDeskSummary(request.hotelId),
  }));

  // Modül 70: acil durum tahliye listesi (tek sayfa). Telefon, misafir ayrıntısı izni olmayana gizli.
  app.get('/evacuation', view, async (request) => ({
    success: true,
    data: redactEvacuation(await getEvacuationList(request.hotelId), request.auth?.permissions ?? []),
  }));

  // Modül 70: çevrimdışı ön büronun anlık görüntüsü (tarayıcı 5 dakikada bir alır, şifreli saklar).
  app.get('/offline-snapshot', view, async (request) => ({
    success: true,
    data: await getOfflineSnapshot(request.hotelId, request.auth?.permissions ?? []),
  }));

  app.get('/arrivals', { ...view, schema: { querystring: arrivalsQuerySchema } }, async (request) => ({
    success: true,
    data: forViewer(await service.listArrivals(request.hotelId, request.query), request),
  }));

  app.get('/departures', { ...view, schema: { querystring: departuresQuerySchema } }, async (request) => ({
    success: true,
    data: forViewer(await service.listDepartures(request.hotelId, request.query), request),
  }));

  app.get('/in-house', { ...view, schema: { querystring: inHouseQuerySchema } }, async (request) => ({
    success: true,
    data: forViewer(await service.listInHouse(request.hotelId, request.query), request),
  }));

  // Kimlik okununca / yazılınca aynı belge başka kartta mı (modül 59). Numara gövdede.
  app.post('/identity-matches', { ...manage, schema: { body: identityMatchQuerySchema } }, async (request) => ({
    success: true,
    data: await findIdentityMatches(request.hotelId, request.body),
  }));
  // Misafirin imzaladığı konaklama belgesi; kimlik numarası içerdiği için giriş ekranıyla aynı yetki.
  app.get('/registration-cards', { ...manage, schema: { querystring: registrationCardQuerySchema } }, async (request, reply) => {
    const file = await renderRegistrationCards(request.hotelId, request.query);
    return sendPdf(reply, file);
  });

  app.get('/stays/:reservationId/check-in', { ...manage, schema: params }, async (request) => ({
    success: true,
    data: await service.getCheckInPreview(request.hotelId, request.params.reservationId, {
      canSeeReason: request.auth.permissions.includes(PERMISSIONS.GUESTS_VIEW),
    }),
  }));

  app.post('/stays/:reservationId/check-in', { ...manage, schema: { ...params, body: checkInSchema } }, async (request) => {
    // Girişte oda seçmek bir oda atamasıdır: atama izni de gerekir (matris ayrı verebilir).
    if (request.body.roomId) assertRequestPermission(request, PERMISSIONS.ROOMS_OPERATE, ROOM_ASSIGN_DENIED);
    return { success: true, data: await service.checkIn(request.hotelId, request.params.reservationId, request.body) };
  });

  app.get('/stays/:reservationId/check-out', { ...manage, schema: params }, async (request) => ({
    success: true,
    data: await service.getCheckOutPreview(request.hotelId, request.params.reservationId, {
      // Kayıp eşya uyarısı (modül 21) yalnızca kayıp eşyaları görebilene: açıklama ve saklandığı yer taşır.
      includeLostItems: request.auth.permissions.includes(PERMISSIONS.LOST_ITEMS_VIEW),
      canSeeReason: request.auth.permissions.includes(PERMISSIONS.GUESTS_VIEW),
    }),
  }));

  /* Toplu çıkış: yalnız bakiyesi kapalı ve onay / gerekçe gerektirmeyen konaklamalar; diğerleri atlanır. */
  app.post('/stays/check-out-batch', { ...manage, schema: { body: checkOutBatchSchema } }, async (request) => ({
    success: true,
    data: await service.checkOutBatch(request.hotelId, request.body.items),
  }));

  /* Toplu giriş (modül 30, grup dosyası): odası atanmış, ayrıntı gerektirmeyen rezervasyonlar; diğerleri sebebiyle atlanır. */
  app.post('/stays/check-in-batch', { ...manage, schema: { body: checkInBatchSchema } }, async (request) => ({
    success: true,
    data: await service.checkInBatch(request.hotelId, request.body.items),
  }));

  app.post('/stays/:reservationId/check-out', { ...manage, schema: { ...params, body: checkOutSchema } }, async (request) => {
    if (request.body.allowOpenBalance) {
      assertRequestPermission(request, PERMISSIONS.STAYS_OPEN_BALANCE, OPEN_BALANCE_DENIED);
    }
    return {
      success: true,
      data: await service.checkOut(request.hotelId, request.params.reservationId, request.body, {
        canAllowOpenBalance: request.body.allowOpenBalance,
      }),
    };
  });

  app.post('/stays/:reservationId/check-in/revert', { ...manage, schema: { ...params, body: revertStaySchema } }, async (request) => ({
    success: true,
    data: await service.revertCheckIn(request.hotelId, request.params.reservationId, request.body),
  }));

  app.post('/stays/:reservationId/check-out/revert', { ...manage, schema: { ...params, body: revertStaySchema } }, async (request) => ({
    success: true,
    data: await service.revertCheckOut(request.hotelId, request.params.reservationId, request.body),
  }));
}
