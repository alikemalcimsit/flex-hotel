import {
  EDEFTER_BERAT_BODY_LIMIT,
  edefterBeratUploadSchema,
  edefterFileParamSchema,
  edefterFileQuerySchema,
  edefterGenerateSchema,
  edefterPeriodParamSchema,
  edefterSendSchema,
  edefterSettingsSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as delivery from './delivery.js';
import * as periods from './periods.js';
import * as settings from './settings.js';

/**
 * e-Defter route'ları (modül 49), `/edefter` altında. Genel muhasebenin izinleri:
 *
 * - Görmek, kontrol raporu, dosya / arşiv indirmek: `ledger.view`.
 * - Defter oluşturmak, göndermek, durum sormak, GİB onaylı berat yüklemek: `ledger.manage`.
 * - Sağlayıcı, kimlik bilgileri, defter sahibi, başlangıç ayı; bağlantı testi: `ledger.setup`.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function edefterRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.LEDGER_VIEW);
  const manage = guard(PERMISSIONS.LEDGER_MANAGE);
  const setup = guard(PERMISSIONS.LEDGER_SETUP);
  const ok = (data) => ({ success: true, data });
  const byPeriod = { params: edefterPeriodParamSchema };

  app.get('/settings', view, async (req) => ok(await settings.getEdefterSettings(req.hotelId)));
  app.put('/settings', { ...setup, schema: { body: edefterSettingsSchema } }, async (req) => ok(await settings.saveEdefterSettings(req.hotelId, req.body)));
  app.post('/settings/test', setup, async (req) => ok(await settings.testEdefterConnection(req.hotelId)));

  app.get('/periods', view, async (req) => ok(await periods.listPeriods(req.hotelId)));
  app.get('/periods/:period', { ...view, schema: byPeriod }, async (req) => ok(await periods.getPeriod(req.hotelId, req.params.period)));
  app.post('/periods/:period/generate', { ...manage, schema: { ...byPeriod, body: edefterGenerateSchema } }, async (req) => ok(await periods.generatePeriod(req.hotelId, req.params.period, req.body)));
  app.post('/periods/:period/send', { ...manage, schema: { ...byPeriod, body: edefterSendSchema } }, async (req) => ok(await delivery.sendPeriod(req.hotelId, req.params.period, req.body)));
  app.post('/periods/:period/refresh', { ...manage, schema: byPeriod }, async (req) => ok(await delivery.refreshPeriod(req.hotelId, req.params.period)));
  app.post('/periods/:period/berat', { ...manage, bodyLimit: EDEFTER_BERAT_BODY_LIMIT, schema: { ...byPeriod, body: edefterBeratUploadSchema } }, async (req) =>
    ok(await delivery.uploadBerat(req.hotelId, req.params.period, req.body)),
  );

  app.get('/periods/:period/files/:fileName', { ...view, schema: { params: edefterFileParamSchema, querystring: edefterFileQuerySchema } }, async (req, reply) => {
    const file = await delivery.openPeriodFile(req.hotelId, req.params.period, req.params.fileName, req.query.variant);
    reply
      .type('application/xml; charset=utf-8')
      .header('content-length', file.size)
      .header('content-disposition', `attachment; filename="${file.name}"`)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff');
    return reply.send(file.stream);
  });
  app.get('/periods/:period/archive', { ...view, schema: byPeriod }, async (req, reply) => {
    const archive = await delivery.periodArchive(req.hotelId, req.params.period);
    reply
      .type('application/zip')
      .header('content-length', archive.buffer.length)
      .header('content-disposition', `attachment; filename="${archive.fileName}"`)
      .header('cache-control', 'private, no-store');
    return reply.send(archive.buffer);
  });
}
