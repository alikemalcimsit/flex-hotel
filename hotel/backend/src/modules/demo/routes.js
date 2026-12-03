import { demoConvertSchema, demoExtendSchema, demoListQuerySchema, demoParamSchema, demoRequestSchema, demoVerifySchema } from '@hotelos/hotel-contracts';
import * as platform from './platform-service.js';
import * as service from './service.js';

/**
 * Self-servis demo uçları (modül 105).
 *
 * Herkese açık (`/demo`): işlem sorusu, talep, e-posta doğrulama. Hepsi IP başına sıkı hız sınırlı; talepte ayrıca işlem
 * sorusu + tuzak alan + IP başına günlük sınır + açık demo tavanı vardır. Kimlik gerektirmez, otel bağlamı yoktur.
 *
 * Platform (`/platform/demo-requests`): satış ekibi; `registerPlatformDemoRoutes` platform kapsamına bağlanır.
 */

// Sayaç yalnız IP'ye göre: genel anahtardaki `x-actor` başlığı istemci kontrollüdür; her istekte değiştirilip sınır sıfırlanırdı.
const PUBLIC_LIMIT = { rateLimit: { max: () => Number(process.env.DEMO_RATE_LIMIT_MAX ?? 10), timeWindow: '1 minute', keyGenerator: (request) => `demo|${request.ip}` } };
const ok = (data) => ({ success: true, data });

/** @param {import('fastify').FastifyInstance} app */
export async function demoPublicRoutes(app) {
  app.get('/challenge', { config: PUBLIC_LIMIT }, async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return ok(service.demoChallenge());
  });

  app.post('/requests', { schema: { body: demoRequestSchema }, config: PUBLIC_LIMIT }, async (request, reply) => {
    reply.status(202);
    return ok(await service.requestDemo(request.body, { ip: request.ip, logger: request.log }));
  });

  app.post('/verify', { schema: { body: demoVerifySchema }, config: PUBLIC_LIMIT }, async (request, reply) => {
    // Yanıt giriş parolasını taşır: hiçbir ara katman saklamasın.
    reply.header('cache-control', 'no-store');
    return ok(await service.verifyDemo(request.body.token, { logger: request.log }));
  });
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ preValidation: Function[] }} guarded platform kimliği guard'ı
 */
export function registerPlatformDemoRoutes(app, guarded) {
  const params = { params: demoParamSchema };
  const who = (request) => request.platformUser.email;

  app.get('/demo-requests', { ...guarded, schema: { querystring: demoListQuerySchema } }, async (request) => ok(await platform.listDemoRequests(request.query)));
  app.post('/demo-requests/:demoId/extend', { ...guarded, schema: { ...params, body: demoExtendSchema } }, async (request) =>
    ok(await platform.extendDemo(request.params.demoId, request.body.days, who(request))),
  );
  app.post('/demo-requests/:demoId/close', { ...guarded, schema: params }, async (request) => ok(await platform.closeDemo(request.params.demoId, who(request))));
  app.post('/demo-requests/:demoId/convert', { ...guarded, schema: { ...params, body: demoConvertSchema } }, async (request) =>
    ok(await platform.convertDemo(request.params.demoId, request.body, who(request))),
  );
  app.post('/demo-requests/:demoId/lead', { ...guarded, schema: params }, async (request) => ok(await platform.demoToLead(request.params.demoId, who(request))));
  app.post('/demo-requests/:demoId/password', { ...guarded, schema: params }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    return ok(await platform.resetDemoPassword(request.params.demoId, who(request)));
  });
  app.post('/demo-requests/:demoId/reissue', { ...guarded, schema: params }, async (request) =>
    ok(await platform.reissueVerification(request.params.demoId, who(request), request.log)),
  );
}
