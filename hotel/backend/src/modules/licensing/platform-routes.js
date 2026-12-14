import {
  hotelParamSchema,
  licensePackageInputSchema,
  licensePackageParamSchema,
  licensePackageUpdateSchema,
  platformHotelListQuerySchema,
  platformLoginSchema,
  subscriptionInputSchema,
  usageQuerySchema,
} from '@hotelos/hotel-contracts';
import { authenticatePlatformUser, registerPlatformJwt, requirePlatformUser } from './platform-auth.js';
import { registerPlatformDemoRoutes } from '../demo/routes.js';
import * as platform from './platform-service.js';
import { getSystemHealth } from '../system-health/service.js';

/**
 * Platform alanı (modül 72) — FlexAI ekibi: paket tasarımı, otel abonelikleri, kullanım. Ayrı kimlik (bkz. `platform-auth.js`);
 * otel token'ı kabul edilmez. Yazma işlemleri `PlatformAudit`'e yazılır.
 *
 * Uçlar (`/platform` altında):
 * - `POST /auth/login` → `{ accessToken, expiresInSeconds, user }`
 * - `GET /me`
 * - `GET /catalog`
 * - `GET /packages`, `POST /packages`, `GET /packages/:packageId`, `PUT /packages/:packageId`
 * - `GET /hotels`, `GET|PUT /hotels/:hotelId/subscription`
 * - `GET /hotels/:hotelId/usage`, `POST /hotels/:hotelId/usage/recompute`
 * - `GET /system-health` — yedek / WAL arşivi / tatbikat / disk (modül 70)
 *
 * @param {import('fastify').FastifyInstance} app
 */

/** Girişe özel sıkı hız sınırı (IP başına dakikada). */
const PLATFORM_LOGIN_RATE_LIMIT = { rateLimit: { max: Number(process.env.PLATFORM_LOGIN_RATE_LIMIT_MAX ?? 5), timeWindow: '1 minute' } };
const ACCESS_TOKEN_SECONDS = 4 * 60 * 60;

export async function platformRoutes(app) {
  await registerPlatformJwt(app);
  const guarded = { preValidation: [requirePlatformUser] };
  const ok = (data) => ({ success: true, data });

  app.post('/auth/login', { schema: { body: platformLoginSchema }, config: PLATFORM_LOGIN_RATE_LIMIT }, async (request) => {
    const user = await authenticatePlatformUser(request.body.email, request.body.password);
    const accessToken = await app.jwt.platform.sign({ platformUserId: user.id, email: user.email });
    return ok({ accessToken, expiresInSeconds: ACCESS_TOKEN_SECONDS, user: { id: user.id, email: user.email, name: user.name } });
  });

  app.get('/me', guarded, async (request) => ok({ user: request.platformUser }));

  app.get('/catalog', guarded, async () => ok(platform.platformCatalog()));

  app.get('/system-health', guarded, async () => ok(await getSystemHealth()));

  app.get('/packages', guarded, async () => ok(await platform.listPackages()));
  app.get('/packages/:packageId', { ...guarded, schema: { params: licensePackageParamSchema } }, async (request) =>
    ok(await platform.getPackage(request.params.packageId)),
  );
  app.post('/packages', { ...guarded, schema: { body: licensePackageInputSchema } }, async (request, reply) =>
    reply.status(201).send(ok(await platform.createPackage(request.body, { who: request.platformUser.email }))),
  );
  app.put('/packages/:packageId', { ...guarded, schema: { params: licensePackageParamSchema, body: licensePackageUpdateSchema } }, async (request) =>
    ok(await platform.updatePackage(request.params.packageId, request.body, { who: request.platformUser.email })),
  );

  app.get('/hotels', { ...guarded, schema: { querystring: platformHotelListQuerySchema } }, async (request) =>
    ok(await platform.listPlatformHotels(request.query)),
  );
  app.get('/hotels/:hotelId/subscription', { ...guarded, schema: { params: hotelParamSchema } }, async (request) =>
    ok(await platform.getHotelSubscription(request.params.hotelId)),
  );
  app.put('/hotels/:hotelId/subscription', { ...guarded, schema: { params: hotelParamSchema, body: subscriptionInputSchema } }, async (request) =>
    ok(await platform.saveHotelSubscription(request.params.hotelId, request.body, { who: request.platformUser.email })),
  );
  app.get('/hotels/:hotelId/usage', { ...guarded, schema: { params: hotelParamSchema, querystring: usageQuerySchema } }, async (request) =>
    ok(await platform.getHotelUsage(request.params.hotelId, request.query.months)),
  );
  // Self-servis demo talepleri (modül 105): satış ekibi.
  registerPlatformDemoRoutes(app, guarded);

  app.post('/hotels/:hotelId/usage/recompute', { ...guarded, schema: { params: hotelParamSchema } }, async (request) =>
    ok(await platform.recomputeHotelUsage(request.params.hotelId, { who: request.platformUser.email })),
  );
}
