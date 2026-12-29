import {
  erasureRecordListQuerySchema,
  privacyEraseSchema,
  privacyGuestSearchSchema,
  privacyPolicySchema,
  privacyRequestAnswerSchema,
  privacyRequestCreateSchema,
  privacyRequestLinkSchema,
  privacyRequestListQuerySchema,
  privacyRequestParamSchema,
  privacyRequestVerifySchema,
  privacyRequestWithdrawSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as policy from './policy.js';
import { buildAccessReport } from './report.js';
import * as requests from './requests.js';

/**
 * Kişisel veriler (KVKK, modül 71), `/privacy` altında.
 *
 * - `privacy.view`: başvurular, saklama süreleri, silme tutanakları.
 * - `privacy.manage`: başvuruyu yürüt; kişisel dökümü indir, veriyi sil ve saklama kuralını değiştir (üçü şifreyi yeniden sorar).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function privacyRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.PRIVACY_VIEW)] };
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.PRIVACY_MANAGE)] };
  const sensitive = { preValidation: [...manage.preValidation, requireRecentAuth] };
  const params = { params: privacyRequestParamSchema };
  const ok = (data) => ({ success: true, data });

  app.get('/policy', view, async (req) => ok(await policy.getPolicy(req.hotelId)));
  app.post('/policy/preview', { ...manage, schema: { body: privacyPolicySchema.pick({ retention: true }) } }, async (req) => ok(await policy.previewPolicy(req.hotelId, req.body.retention)));
  app.put('/policy', { ...sensitive, schema: { body: privacyPolicySchema } }, async (req) => ok(await policy.savePolicy(req.hotelId, req.body, req.auth)));
  app.get('/records', { ...view, schema: { querystring: erasureRecordListQuerySchema } }, async (req) => ok(await policy.listRecords(req.hotelId, req.query)));

  app.get('/guests', { ...manage, schema: { querystring: privacyGuestSearchSchema } }, async (req) => ok(await requests.findGuests(req.hotelId, req.query.q)));
  app.get('/requests', { ...view, schema: { querystring: privacyRequestListQuerySchema } }, async (req) => ok(await requests.listRequests(req.hotelId, req.query)));
  app.post('/requests', { ...manage, schema: { body: privacyRequestCreateSchema } }, async (req, reply) => reply.code(201).send(ok(await requests.createRequest(req.hotelId, req.body))));
  app.get('/requests/:requestId', { ...view, schema: params }, async (req) => ok(await requests.getRequest(req.hotelId, req.params.requestId)));
  app.put('/requests/:requestId/guest', { ...manage, schema: { ...params, body: privacyRequestLinkSchema } }, async (req) => ok(await requests.linkGuest(req.hotelId, req.params.requestId, req.body)));
  app.post('/requests/:requestId/verify', { ...manage, schema: { ...params, body: privacyRequestVerifySchema } }, async (req) => ok(await requests.verifyRequest(req.hotelId, req.params.requestId, req.body)));
  app.get('/requests/:requestId/report.pdf', { ...sensitive, schema: params }, async (req, reply) => {
    const { buffer, filename } = await buildAccessReport(req.hotelId, req.params.requestId);
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `attachment; filename="${filename}"`).header('Cache-Control', 'private, no-store').send(buffer);
  });
  app.post('/requests/:requestId/erase', { ...sensitive, schema: { ...params, body: privacyEraseSchema } }, async (req) => ok(await requests.eraseForRequest(req.hotelId, req.params.requestId, req.body, req.log)));
  app.post('/requests/:requestId/answer', { ...manage, schema: { ...params, body: privacyRequestAnswerSchema } }, async (req) => ok(await requests.answerRequest(req.hotelId, req.params.requestId, req.body)));
  app.post('/requests/:requestId/withdraw', { ...manage, schema: { ...params, body: privacyRequestWithdrawSchema } }, async (req) => ok(await requests.withdrawRequest(req.hotelId, req.params.requestId, req.body)));
}
