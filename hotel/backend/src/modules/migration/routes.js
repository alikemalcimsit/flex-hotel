import {
  migrationEntityParamSchema,
  migrationMappingSaveSchema,
  migrationProjectCreateSchema,
  migrationProjectParamSchema,
  migrationRowListQuerySchema,
  migrationRowsUploadSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import { refreshReconciliation, requestCommit } from './commit.js';
import { closeProject, cutoverState, endCutover, startCutover } from './cutover.js';
import { registerMigrationJobs, startProjectJob } from './jobs.js';
import { getMappings, saveMappings } from './mappings.js';
import * as service from './service.js';

/**
 * Göç sihirbazı uçları (modül 69). Yalnız ayar yöneticisi (otelin bütün verisini yazar).
 *
 * - `GET /migration/projects`, `POST /migration/projects`, `GET /migration/projects/:projectId`
 * - `POST /migration/projects/:projectId/rows/:entity` — satır partisi (`replace` ilk partide eskileri siler)
 * - `GET /migration/projects/:projectId/rows?entity&status&page&pageSize` — satır / hata raporu
 * - `GET|PUT /migration/projects/:projectId/mappings`
 * - `POST /migration/projects/:projectId/validate` · `/import` — uzun iş başlatır (`jobId` döner)
 * - `POST /migration/projects/:projectId/reconcile` — mutabakatı yeniden hesaplar
 * - `POST /migration/projects/:projectId/commit` — canlıya alma onayı ister (dört göz)
 * - `POST /migration/projects/:projectId/cutover` · `/cutover/end` — kesme günü: senkrondaki kanalları durdur / geri aç
 *   (kanal yöneticisi yetkisi de gerekir; açılan kanal tam senkronlanır)
 * - `POST /migration/projects/:projectId/cancel` — projeyi kapatır, kesmede durdurulan kanalları açar
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function migrationRoutes(app) {
  registerMigrationJobs();
  const manage = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.SETTINGS_MANAGE)] };
  const channels = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.SETTINGS_MANAGE), requirePermission(PERMISSIONS.CHANNEL_MANAGER_MANAGE)] };
  const params = { params: migrationProjectParamSchema };
  const ok = (data) => ({ success: true, data });

  app.get('/projects', manage, async (request) => ok(await service.listProjects(request.hotelId)));
  app.post('/projects', { ...manage, schema: { body: migrationProjectCreateSchema } }, async (request, reply) => {
    reply.status(201);
    return ok(await service.createProject(request.hotelId, request.body));
  });
  app.get('/projects/:projectId', { ...manage, schema: params }, async (request) => {
    const project = await service.getProject(request.hotelId, request.params.projectId);
    return ok({ ...project, cutover: await cutoverState(request.hotelId, project.cutover) });
  });
  // Parti başına 2000 satır: gövde sınırı genişletilir.
  app.post('/projects/:projectId/rows/:entity', { ...manage, bodyLimit: 8 * 1024 * 1024, schema: { params: migrationEntityParamSchema, body: migrationRowsUploadSchema } }, async (request) =>
    ok(await service.uploadRows(request.hotelId, request.params.projectId, request.params.entity, request.body)),
  );
  app.get('/projects/:projectId/rows', { ...manage, schema: { ...params, querystring: migrationRowListQuerySchema } }, async (request) =>
    ok(await service.listRows(request.hotelId, request.params.projectId, request.query)),
  );
  app.get('/projects/:projectId/mappings', { ...manage, schema: params }, async (request) => ok(await getMappings(request.hotelId, request.params.projectId)));
  app.put('/projects/:projectId/mappings', { ...manage, schema: { ...params, body: migrationMappingSaveSchema } }, async (request) =>
    ok(await saveMappings(request.hotelId, request.params.projectId, request.body)),
  );
  app.post('/projects/:projectId/validate', { ...manage, schema: params }, async (request) => ok(await startProjectJob(request.hotelId, request.params.projectId, 'VALIDATE')));
  app.post('/projects/:projectId/import', { ...manage, schema: params }, async (request) => ok(await startProjectJob(request.hotelId, request.params.projectId, 'IMPORT')));
  app.post('/projects/:projectId/reconcile', { ...manage, schema: params }, async (request) => ok(await refreshReconciliation(request.hotelId, request.params.projectId)));
  app.post('/projects/:projectId/commit', { ...manage, schema: params }, async (request) => ok(await requestCommit(request.hotelId, request.params.projectId)));
  app.post('/projects/:projectId/cutover', { ...channels, schema: params }, async (request) => ok(await startCutover(request.hotelId, request.params.projectId)));
  app.post('/projects/:projectId/cutover/end', { ...channels, schema: params }, async (request) => ok(await endCutover(request.hotelId, request.params.projectId)));
  app.post('/projects/:projectId/cancel', { ...manage, schema: params }, async (request) => ok(await closeProject(request.hotelId, request.params.projectId)));
}
