import {
  SUPPORT_PERMISSIONS,
  hotelParamSchema,
  licensePackageInputSchema,
  licensePackageParamSchema,
  licensePackageUpdateSchema,
  platformHotelListQuerySchema,
  platformLoginSchema,
  platformPasswordSchema,
  platformReauthSchema,
  platformTwoFactorSetupSchema,
  subscriptionInputSchema,
  supportAccessListQuerySchema,
  supportAccessParamSchema,
  supportAccessRequestSchema,
  twoFactorConfirmSchema,
  twoFactorLoginSchema,
  usageQuerySchema,
} from '@hotelos/hotel-contracts';
import { ForbiddenError, UnauthorizedError } from '../../lib/errors.js';
import { prisma } from '../../db.js';
import { credentialStamp, factorStamp, platformFingerprint } from '../../lib/platform-stamp.js';
import { clearSupportCache } from '../../lib/support-session.js';
import { sessionHotel } from '../auth/service.js';
import * as support from '../security/support-access.js';
import * as account from './platform-account.js';
import { authenticatePlatformUser, registerPlatformJwt, requirePlatformUser } from './platform-auth.js';
import { getLicense, licenseSummary } from './service.js';
import { registerPlatformDemoRoutes } from '../demo/routes.js';
import * as platform from './platform-service.js';
import { getSystemHealth } from '../system-health/service.js';

/**
 * Platform alanı (modül 72) — FlexAI ekibi: paket tasarımı, otel abonelikleri, kullanım. Ayrı kimlik (bkz. `platform-auth.js`);
 * otel token'ı kabul edilmez. Yazma işlemleri `PlatformAudit`'e yazılır.
 *
 * Uçlar (`/platform` altında):
 * - `POST /auth/login` → `{ accessToken, expiresInSeconds, user }` ya da `{ twoFactorRequired, challengeToken }`; `POST /auth/login/two-factor`
 * - `GET /me`, `GET /account`, `POST /account/password`, `/account/two-factor/setup|confirm|recovery-codes` (modül 71)
 * - `GET /catalog`
 * - `GET /packages`, `POST /packages`, `GET /packages/:packageId`, `PUT /packages/:packageId`
 * - `GET /hotels`, `GET|PUT /hotels/:hotelId/subscription`
 * - `GET /hotels/:hotelId/usage`, `POST /hotels/:hotelId/usage/recompute`
 * - `GET|POST /hotels/:hotelId/support-access`, `POST /support-access/:accessId/close|open` — süreli destek erişimi (modül 71)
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

  /** Kişinin kendi hesap uçları: iki adımlı girişi kurmadan da açıktır. */
  const own = { ...guarded, config: { platformAccount: true } };
  /** Kurulumda gösterilen sır ve yedek kodlar hiçbir ara katmanda saklanmasın. @param {import('fastify').FastifyReply} reply */
  const noStore = (reply) => reply.header('cache-control', 'no-store');

  /** @param {NonNullable<Awaited<ReturnType<typeof account.loadPlatformSession>>>} user */
  const sessionOf = (user) => ({
    accessToken: app.jwt.platform.sign({ platformUserId: user.id, email: user.email, pw: platformFingerprint(user), tf: factorStamp(user.twoFactor) }),
    expiresInSeconds: ACCESS_TOKEN_SECONDS,
    user: { id: user.id, email: user.email, name: user.name, twoFactor: account.platformTwoFactorState(user.twoFactor) },
  });
  /** Giriş tamamlandı. */
  async function openSession(user) {
    await prisma.$transaction([
      prisma.platformUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
      prisma.platformAudit.create({ data: { who: user.email, action: 'login.succeeded' } }),
    ]);
    return sessionOf(user);
  }
  /** Şifre ya da kurulum değişti: eski token'lar (otele açılmış destek oturumu dahil) düşer, bu ekran yenisiyle sürer. */
  async function renewedSession(id) {
    clearSupportCache();
    const user = await account.loadPlatformSession(id);
    if (!user) throw new UnauthorizedError('Platform oturumu geçersiz');
    return sessionOf(user);
  }

  app.post('/auth/login', { schema: { body: platformLoginSchema }, config: PLATFORM_LOGIN_RATE_LIMIT }, async (request) => {
    const user = await authenticatePlatformUser(request.body.email, request.body.password);
    if (user.twoFactor?.enabledAt) {
      return ok({ twoFactorRequired: true, challengeToken: app.jwt.platformChallenge.sign({ platformUserId: user.id, pw: platformFingerprint(user) }) });
    }
    return ok(await openSession(user));
  });

  app.post('/auth/login/two-factor', { schema: { body: twoFactorLoginSchema }, config: PLATFORM_LOGIN_RATE_LIMIT }, async (request) => {
    let challenge;
    try {
      challenge = app.jwt.platformChallenge.verify(request.body.challengeToken);
    } catch {
      throw new UnauthorizedError('Giriş süresi doldu, şifrenizi yeniden yazın');
    }
    const user = await account.loadPlatformSession(challenge.platformUserId);
    if (!user || platformFingerprint(user) !== challenge.pw) throw new UnauthorizedError('Giriş süresi doldu, şifrenizi yeniden yazın');
    await account.verifyPlatformCode(user, request.body.code);
    return ok(await openSession(user));
  });

  app.get('/me', own, async (request) => ok({ user: request.platformUser }));
  app.get('/account', own, async (request) => ok(await account.getAccount(request.platformUser.id)));
  app.post('/account/password', { ...own, schema: { body: platformPasswordSchema } }, async (request) => {
    await account.changePassword(request.platformUser.id, request.body);
    return ok(await renewedSession(request.platformUser.id));
  });
  app.post('/account/two-factor/setup', { ...own, schema: { body: platformTwoFactorSetupSchema } }, async (request, reply) => {
    noStore(reply);
    return ok(await account.startSetup(request.platformUser.id, request.body));
  });
  app.post('/account/two-factor/confirm', { ...own, schema: { body: twoFactorConfirmSchema } }, async (request, reply) => {
    noStore(reply);
    const { recoveryCodes } = await account.confirmSetup(request.platformUser.id, request.body.code);
    return ok({ recoveryCodes, session: await renewedSession(request.platformUser.id) });
  });
  app.post('/account/two-factor/recovery-codes', { ...own, schema: { body: platformReauthSchema } }, async (request, reply) => {
    noStore(reply);
    return ok(await account.regenerateCodes(request.platformUser.id, request.body));
  });

  /* ── Süreli destek erişimi (modül 71) ── */
  app.get('/hotels/:hotelId/support-access', { ...guarded, schema: { params: hotelParamSchema, querystring: supportAccessListQuerySchema } }, async (request) =>
    ok(await support.listPlatformAccess(request.params.hotelId, request.platformUser, request.query)),
  );
  app.post('/hotels/:hotelId/support-access', { ...guarded, schema: { params: hotelParamSchema, body: supportAccessRequestSchema } }, async (request, reply) =>
    reply.status(201).send(ok(await support.requestAccess(request.params.hotelId, request.platformUser, request.body))),
  );
  app.post('/support-access/:accessId/close', { ...guarded, schema: { params: supportAccessParamSchema } }, async (request) =>
    ok(await support.closeOwnAccess(request.params.accessId, request.platformUser)),
  );
  // Otel panelinin açacağı oturum: `/auth/login` yanıtıyla aynı biçim, yenileme anahtarı yok; token erişimle birlikte biter.
  app.post('/support-access/:accessId/open', { ...guarded, schema: { params: supportAccessParamSchema } }, async (request) => {
    const { platformUser } = request;
    // Şifreleme anahtarı olmayan sunucuda kurulum zorunlu tutulamaz; otelin verisine yine de tek şifreyle girilmez.
    if (!platformUser.twoFactor.enabled) throw new ForbiddenError('Otele girmek için önce iki adımlı girişinizi kurun');
    const { accessId, hotelId, reason, expiresAt } = await support.openAccessSession(request.params.accessId, platformUser);
    const [user, hotel, license] = await Promise.all([account.loadPlatformSession(platformUser.id), sessionHotel(hotelId), getLicense(hotelId)]);
    if (!user) throw new UnauthorizedError('Platform oturumu geçersiz');
    const accessToken = app.jwt.sign(
      { support: accessId, cred: credentialStamp(user), userId: platformUser.id, email: platformUser.email, hotelId, role: 'ADMIN' },
      { expiresIn: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)) },
    );
    return ok({
      user: { id: platformUser.id, email: platformUser.email, name: platformUser.name, role: 'ADMIN', isActive: true, locale: 'tr', displayCurrency: null },
      permissions: SUPPORT_PERMISSIONS,
      hotel,
      hotelCount: 1,
      modules: license.modules,
      license: licenseSummary(license),
      security: null,
      accessToken,
      refreshToken: null,
      support: { accessId, hotelId, reason, expiresAt: expiresAt.toISOString() },
    });
  });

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
