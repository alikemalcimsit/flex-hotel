import {
  accountingExportBatchCancelSchema,
  accountingExportBatchCreateSchema,
  accountingExportBatchListQuerySchema,
  accountingExportBatchParamSchema,
  accountingExportMappingSchema,
  accountingExportRegenerateSchema,
  accountingExportSettingsSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as batches from './batches.js';
import { registerAccountingExportJobs } from './jobs.js';
import * as settings from './settings.js';

/**
 * Dış muhasebe aktarımı route'ları (modül 96), `/accounting-export` altında.
 *
 * - Görmek ve dosya indirmek: `ledger.view`.
 * - Parti açmak, geri almak, yeniden üretmek: `ledger.manage`.
 * - Hedef program, otomatik parti ve eşleme: `ledger.setup`.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function accountingExportRoutes(app) {
  registerAccountingExportJobs();
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.LEDGER_VIEW);
  const manage = guard(PERMISSIONS.LEDGER_MANAGE);
  const setup = guard(PERMISSIONS.LEDGER_SETUP);
  const ok = (data) => ({ success: true, data });

  app.get('/settings', view, async (request) => ok(await settings.getExportSettings(request.hotelId)));
  app.put('/settings', { ...setup, schema: { body: accountingExportSettingsSchema } }, async (request) => ok(await settings.saveExportSettings(request.hotelId, request.body)));
  app.get('/mappings', view, async (request) => ok(await settings.getExportMappings(request.hotelId)));
  app.put('/mappings', { ...setup, schema: { body: accountingExportMappingSchema } }, async (request) => ok(await settings.saveExportMappings(request.hotelId, request.body)));

  app.get('/batches', { ...view, schema: { querystring: accountingExportBatchListQuerySchema } }, async (request) => ok(await batches.listBatches(request.hotelId, request.query)));
  app.post('/batches', { ...manage, schema: { body: accountingExportBatchCreateSchema } }, async (request, reply) => {
    const result = await batches.createBatch(request.hotelId, request.body);
    return reply.code(result.created ? 201 : 200).send(ok(result.batch));
  });
  app.get('/batches/:id', { ...view, schema: { params: accountingExportBatchParamSchema } }, async (request) => ok(await batches.getBatch(request.hotelId, request.params.id)));
  app.post('/batches/:id/cancel', { ...manage, schema: { params: accountingExportBatchParamSchema, body: accountingExportBatchCancelSchema } }, async (request) =>
    ok(await batches.cancelBatch(request.hotelId, request.params.id, request.body)),
  );
  app.post('/batches/:id/regenerate', { ...manage, schema: { params: accountingExportBatchParamSchema, body: accountingExportRegenerateSchema } }, async (request) =>
    ok(await batches.regenerateBatch(request.hotelId, request.params.id, request.body)),
  );
  app.get('/batches/:id/file', { ...view, schema: { params: accountingExportBatchParamSchema } }, async (request, reply) => {
    const file = await batches.openBatchFile(request.hotelId, request.params.id);
    return reply
      .header('content-type', file.contentType ?? 'application/octet-stream')
      .header('content-length', file.size)
      .header('content-disposition', `attachment; filename="${file.fileName}"`)
      .header('cache-control', 'no-store')
      .send(file.stream);
  });
}
