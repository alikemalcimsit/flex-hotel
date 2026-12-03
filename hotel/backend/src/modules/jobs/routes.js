import { jobListQuerySchema, jobParamSchema } from '@hotelos/hotel-contracts';
import { requireAuth } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as queue from './queue.js';

/**
 * Uzun iş uçları (modül 69). Görünürlük türün izniyle: kullanıcı yalnız izni olan türlerin işlerini görür / iptal eder
 * (göç işi göç yetkilisine, demo kurulumu kimseye — otelsiz). Sıraya alma her modülün kendi ucundan yapılır.
 *
 * - `GET /jobs?kind&status&open&page&pageSize`
 * - `GET /jobs/:jobId`
 * - `POST /jobs/:jobId/cancel`
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function jobRoutes(app) {
  const guarded = { preValidation: [requireAuth, withHotelContext] };
  const ok = (data) => ({ success: true, data });

  app.get('/', { ...guarded, schema: { querystring: jobListQuerySchema } }, async (request) => ok(await queue.listJobs(request.hotelId, request.query, request.auth.permissions)));
  app.get('/:jobId', { ...guarded, schema: { params: jobParamSchema } }, async (request) => ok(await queue.getJob(request.hotelId, request.params.jobId, request.auth.permissions)));
  app.post('/:jobId/cancel', { ...guarded, schema: { params: jobParamSchema } }, async (request) => ok(await queue.cancelJob(request.hotelId, request.params.jobId, request.auth.permissions)));
}
