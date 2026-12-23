import { createHmac } from 'node:crypto';
import jwt from '@fastify/jwt';
import {
  changePasswordSchema,
  loginSchema,
  loginSessionParamSchema,
  myHotelsQuerySchema,
  passwordResetCheckSchema,
  passwordResetCompleteSchema,
  passwordResetRequestSchema,
  reauthenticateSchema,
  refreshSchema,
  switchHotelSchema,
  twoFactorConfirmSchema,
  twoFactorLoginSchema,
  userPreferencesSchema,
} from '@hotelos/hotel-contracts';
import { UnauthorizedError } from '../../lib/errors.js';
import { resolveJwtSecret } from '../../lib/http-security.js';
import { requireAuth } from '../../lib/permissions.js';
import { TWO_FACTOR_SETUP_LIMIT, requireRecentAuth } from '../../lib/sessions.js';
import { getLicense } from '../licensing/service.js';
import { resolveEffectivePermissions } from '../roles/service.js';
import * as sessions from '../security/sessions.js';
import * as twoFactor from '../security/two-factor.js';
import * as passwordReset from './password-reset.js';
import * as service from './service.js';

/**
 * Kimlik doğrulama route'ları (modül 2; otel geçişi modül 63; oturumlar ve iki adımlı giriş modül 71).
 *
 * `/login`, `/login/two-factor`, `/password-reset*`, `/refresh` ve `/logout` **herkese açık** (erişim token'ı
 * yok ya da süresi dolmuş) — bu yüzden `withHotelContext`/`requirePermission` yok. IP başına
 * hız sınırı uygulanır; tek hesaba yönelen deneme ayrıca hesap başına artan beklemeyle
 * yavaşlar (`lib/login-throttle.js`). Ötekiler geçerli bir erişim token'ı ister.
 *
 * İki adımlı girişi açık kişide `/login` oturum yerine beş dakikalık bir ara token verir;
 * oturum ancak `/login/two-factor` ile açılır. Rolü için zorunlu olup kurulum süresi biten
 * kişinin token'ı sınırlıdır: yalnız bu dosyadaki uçları açar (`modules/security/gate.js`).
 *
 * Oturum bir OTELDE açılır: token'da `hotelId` (açık otel), `homeHotelId` (ana otel)
 * ve o oteldeki `role` taşınır. Giriş ana otele açılır; zincirde erişimi olan kişi
 * `/switch-hotel` ile başka otele geçer. Ana otel dışındaki otelin token'ı her
 * istekte erişimle yeniden doğrulanır (`app.js`).
 *
 * @param {import('fastify').FastifyInstance} app
 */

/** Erişim token'ı ömrü. Kısa: iptal (pasife alma, rol değişimi) çabuk etkili olsun. */
const ACCESS_TOKEN_TTL = '15m';

/**
 * Girişe özel sıkı hız sınırı (global sınır cömerttir; burada IP başına dar). Vardiya başında aynı ağdan onlarca kişi girer;
 * tek hesaba kaba kuvveti hesap kilidi durdurur, bu sınır tek adresten çok hesap denemeyi yavaşlatır.
 */
const LOGIN_RATE_LIMIT = { rateLimit: { max: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 30), timeWindow: '1 minute' } };
/**
 * Yenileme: her panel 15 dakikada bir çağırır ve büyük otelin bütün panelleri tek IP'den çıkar. Anahtar 384 bit rastgeledir,
 * denemeyle bulunamaz; sınır yalnız taşkına karşıdır.
 */
const REFRESH_RATE_LIMIT = { rateLimit: { max: Number(process.env.AUTH_REFRESH_RATE_LIMIT_MAX ?? 600), timeWindow: '1 minute' } };

/** Şifre adımı ile kod adımı arasındaki ara token: ayrı anahtar ve hedef kitle; erişim token'ı yerine geçemez. */
const CHALLENGE_TTL = '5m';
const CHALLENGE_AUDIENCE = 'login-challenge';
const CHALLENGE_SECRET_CONTEXT = 'hotelos:login-challenge:v1';

/** Oturum yanıtındaki kısa lisans özeti (ayrıntı `GET /license/me`). */
function licenseSummary({ legacy, state, package: pkg, endsAt, daysLeft }) {
  return { legacy, state, packageName: pkg?.name ?? null, endsAt, daysLeft };
}

export async function authRoutes(app) {
  await app.register(jwt, {
    secret: createHmac('sha256', resolveJwtSecret(app.log)).update(CHALLENGE_SECRET_CONTEXT).digest('hex'),
    namespace: 'loginChallenge',
    jwtVerify: 'loginChallengeVerify',
    jwtSign: 'loginChallengeSign',
    sign: { aud: CHALLENGE_AUDIENCE, expiresIn: CHALLENGE_TTL },
    verify: { allowedAud: CHALLENGE_AUDIENCE },
  });

  /** Kurulum süresi bitmiş kişinin token'ı sınırlıdır. */
  const signAccessToken = ({ user, hotelId, role, sessionId, twoFactor: state }) =>
    app.jwt.sign(
      { userId: user.id, email: user.email, hotelId, homeHotelId: user.hotelId, role, sid: sessionId, ...(state.setupRequired ? { lim: TWO_FACTOR_SETUP_LIMIT } : {}) },
      { expiresIn: ACCESS_TOKEN_TTL },
    );

  /**
   * Giriş / yenileme / geçiş sonrası panelin ihtiyaç duyduğu her şey.
   * @param {{ user: import('@prisma/client').User, hotelId: string, role: string, sessionId: string, token: string, twoFactor: ReturnType<typeof import('@hotelos/hotel-contracts').twoFactorState> }} session
   */
  async function buildSession(session) {
    const { user, hotelId, role, twoFactor: state } = session;
    const [permissions, hotel, hotelCount, license] = await Promise.all([
      state.setupRequired ? [] : resolveEffectivePermissions(hotelId, role),
      service.sessionHotel(hotelId),
      service.countUserHotels(user.id),
      getLicense(hotelId),
    ]);
    // `modules`: otelin açık modül anahtarları (modül 72) — menü bununla süzülür; `license`: özet (paket, durum, kalan gün).
    return {
      user: service.toUserDto({ ...user, role }),
      permissions,
      hotel,
      hotelCount,
      modules: license.modules,
      license: licenseSummary(license),
      security: { sessionId: session.sessionId, twoFactor: state },
      accessToken: signAccessToken(session),
      refreshToken: session.token,
    };
  }

  /** Kurulumda gösterilen sır ve yedek kodlar hiçbir ara katmanda saklanmasın. @param {import('fastify').FastifyReply} reply */
  const noStore = (reply) => reply.header('cache-control', 'no-store');
  const authenticated = { preValidation: [requireAuth] };
  const recentlyAuthenticated = { preValidation: [requireAuth, requireRecentAuth] };

  app.post('/login', { schema: { body: loginSchema }, config: LOGIN_RATE_LIMIT }, async (request) => {
    const { email, password } = request.body;
    const user = await service.authenticate(email, password, request.log);
    if (await twoFactor.twoFactorEnabled(user.id)) {
      const challengeToken = app.jwt.loginChallenge.sign({ userId: user.id, pw: service.passwordFingerprint(user) });
      return { success: true, data: { twoFactorRequired: true, challengeToken } };
    }
    return { success: true, data: await buildSession(await service.openLoginSession(user, service.clientOf(request))) };
  });

  app.post('/login/two-factor', { schema: { body: twoFactorLoginSchema }, config: LOGIN_RATE_LIMIT }, async (request) => {
    let challenge;
    try {
      challenge = app.jwt.loginChallenge.verify(request.body.challengeToken);
    } catch {
      throw new UnauthorizedError('Giriş süresi doldu; şifrenizi yeniden girin');
    }
    const user = await service.authenticateSecondFactor(challenge, request.body.code, request.log);
    return { success: true, data: await buildSession(await service.openLoginSession(user, service.clientOf(request))) };
  });

  /* ─────────────── Şifremi unuttum (modül 71) ─────────────── */

  /** Yanıt hep aynıdır; hesap aranması ve posta yanıttan sonra yürür (süre farkı da hesabı ele vermesin). */
  app.post('/password-reset', { schema: { body: passwordResetRequestSchema }, config: LOGIN_RATE_LIMIT }, async (request) => {
    passwordReset.assertResetMailAvailable();
    passwordReset.sendResetLink(request.body.email, request.log).catch((error) => request.log.error({ err: error }, 'Şifre yenileme bağlantısı gönderilemedi'));
    return { success: true, data: { accepted: true } };
  });

  // Belirteç adreste değil gövdede gelir: sunucu günlüğüne düşmesin.
  app.post('/password-reset/check', { schema: { body: passwordResetCheckSchema }, config: LOGIN_RATE_LIMIT }, async (request) => ({
    success: true,
    data: await passwordReset.checkResetLink(request.body.token),
  }));

  app.post('/password-reset/complete', { schema: { body: passwordResetCompleteSchema }, config: LOGIN_RATE_LIMIT }, async (request) => ({
    success: true,
    data: await passwordReset.completeReset(request.body, request.log),
  }));

  app.post('/refresh', { schema: { body: refreshSchema }, config: REFRESH_RATE_LIMIT }, async (request) => ({
    success: true,
    data: await buildSession(await service.rotateRefreshToken(request.body.refreshToken, service.clientOf(request))),
  }));

  app.post('/logout', { schema: { body: refreshSchema }, config: REFRESH_RATE_LIMIT }, async (request) => {
    await service.logout(request.body.refreshToken);
    return { success: true, data: { ok: true } };
  });

  app.get('/me', { preValidation: [requireAuth] }, async (request) => {
    const user = await service.findSessionUser(request.auth.hotelId, request.auth.userId);
    const license = await getLicense(request.auth.hotelId);
    return {
      success: true,
      data: { user: service.toUserDto(user), permissions: request.auth.permissions, modules: license.modules, license: licenseSummary(license) },
    };
  });

  /** Kişinin erişebildiği oteller (otel seçici): ana otel + erişimler, ada göre. */
  app.get('/hotels', { preValidation: [requireAuth], schema: { querystring: myHotelsQuerySchema } }, async (request) => ({
    success: true,
    data: await service.listUserHotels(request.auth.userId, request.auth.hotelId, request.query),
  }));

  /** Başka otele geçiş: oturum aynı kalır, o otelin kimliği ve rolüyle yeni token verilir. */
  // Oturum ister ve yenileme token'ı kişinin kendisinin olmalı: girişin dar IP sınırı gerekmez (resepsiyonun ortak
  // IP'sinde geçişler girişleri boğmasın); genel sınır geçerli.
  app.post('/switch-hotel', { preValidation: [requireAuth], schema: { body: switchHotelSchema } }, async (request) => {
    return { success: true, data: await buildSession(await service.switchHotel(request.auth.userId, request.body, service.clientOf(request))) };
  });

  // Arayüz dili ve gösterim para birimi (modül 60): kullanıcının kendi tercihi.
  app.patch('/me/preferences', { preValidation: [requireAuth], schema: { body: userPreferencesSchema } }, async (request) => ({
    success: true,
    data: { user: await service.updatePreferences(request.auth.hotelId, request.auth.userId, request.body) },
  }));

  /* ─────────────── Hesabım: şifre, iki adımlı giriş, oturumlar (modül 71) ─────────────── */

  app.get('/security', authenticated, async (request) => ({ success: true, data: await service.getOwnSecurity(request.auth) }));

  /** Hassas işlem öncesi şifre sorusu; doğruysa oturum bir süre yeniden sormaz. */
  app.post('/reauthenticate', { ...authenticated, schema: { body: reauthenticateSchema } }, async (request) => {
    await service.reauthenticate(request.auth, request.body.password);
    return { success: true, data: { ok: true } };
  });

  app.post('/password', { ...authenticated, schema: { body: changePasswordSchema } }, async (request) => ({
    success: true,
    data: await service.changeOwnPassword(request.auth, request.body),
  }));

  app.post('/two-factor/setup', recentlyAuthenticated, async (request, reply) => {
    noStore(reply);
    return { success: true, data: await twoFactor.startSetup(request.auth.userId) };
  });

  app.post('/two-factor/confirm', { ...authenticated, schema: { body: twoFactorConfirmSchema } }, async (request, reply) => {
    noStore(reply);
    return { success: true, data: await twoFactor.confirmSetup(request.auth.userId, request.body.code) };
  });

  app.post('/two-factor/recovery-codes', recentlyAuthenticated, async (request, reply) => {
    noStore(reply);
    return { success: true, data: await twoFactor.regenerateRecoveryCodes(request.auth.userId) };
  });

  app.post('/two-factor/disable', recentlyAuthenticated, async (request) => {
    await twoFactor.disableTwoFactor(request.auth.userId);
    return { success: true, data: { ok: true } };
  });

  app.get('/sessions', authenticated, async (request) => ({
    success: true,
    data: await sessions.listSessions(request.auth.userId, request.auth.sessionId),
  }));

  app.delete('/sessions/:sessionId', { ...authenticated, schema: { params: loginSessionParamSchema } }, async (request) => ({
    success: true,
    data: await sessions.closeOwnSessions(request.auth, { sessionId: request.params.sessionId }),
  }));

  app.post('/sessions/close-others', authenticated, async (request) => ({
    success: true,
    data: await sessions.closeOwnSessions(request.auth, { exceptSessionId: request.auth.sessionId }),
  }));
}
