import { createHmac } from 'node:crypto';
import jwt from '@fastify/jwt';
import {
  PASSKEY_CHALLENGE_TTL_MINUTES,
  appLockSchema,
  passkeyLoginSchema,
  passkeyParamSchema,
  passkeyReauthSchema,
  passkeyRegisterSchema,
  unlockSchema,
} from '@hotelos/hotel-contracts';
import { resolveJwtSecret } from '../../lib/http-security.js';
import { requireAuth } from '../../lib/permissions.js';
import { requireRecentAuth } from '../../lib/sessions.js';
import { DemoExpiredError, demoStateOf } from '../demo/guard.js';
import * as passkeys from './passkeys.js';
import * as service from './service.js';

/** Sorunun taşıyıcısı: ayrı anahtar ve hedef kitle; erişim token'ı ya da giriş ara token'ı yerine geçemez. */
const CHALLENGE_AUDIENCE = 'passkey';
const CHALLENGE_SECRET_CONTEXT = 'hotelos:passkey:v1';

/**
 * Yüz / parmak iziyle giriş uçları (modül 73, 2. parça); `/auth` altında. Soru, giriş, kilit açma herkese açıktır (oturum yok ya da
 * süresi dolmuş), ötekiler kişinin kendi oturumunu ister.
 *
 * Herkese açık uçların sınırı yenilemeninkidir: vardiya başında otelin bütün telefonları aynı adresten kilidini açar. İmza denemeyle
 * bulunamaz; kilit açmadaki şifre denemesi oturum anahtarı ister ve hesabın bekletmesine sayılır.
 *
 * @param {import('fastify').FastifyInstance} app
 * @param {{ buildSession: (session: any) => Promise<object>, noStore: (reply: any) => any, limit: object }} shared
 */
export async function passkeyRoutes(app, { buildSession, noStore, limit }) {
  await app.register(jwt, {
    secret: createHmac('sha256', resolveJwtSecret(app.log)).update(CHALLENGE_SECRET_CONTEXT).digest('hex'),
    namespace: 'passkey',
    jwtVerify: 'passkeyVerify',
    jwtSign: 'passkeySign',
    sign: { aud: CHALLENGE_AUDIENCE, expiresIn: `${PASSKEY_CHALLENGE_TTL_MINUTES}m` },
    verify: { allowedAud: CHALLENGE_AUDIENCE },
  });
  const authenticated = { preValidation: [requireAuth] };
  const recentlyAuthenticated = { preValidation: [requireAuth, requireRecentAuth] };

  /**
   * Taşıyıcıdaki soru. Kayıt sorusu kişiye bağlıdır, giriş sorusu değildir; biri öbürünün yerine geçmez.
   * @param {string} token @param {string | null} owner
   */
  function challengeOf(token, owner = null) {
    let payload;
    try {
      payload = app.jwt.passkey.verify(token);
    } catch {
      throw new passkeys.PasskeyRejectedError();
    }
    if ((payload.uid ?? null) !== owner) throw new passkeys.PasskeyRejectedError();
    return payload.ch;
  }

  /** Giriş ekranı ve kilit ekranı açılınca önceden istenir: iPhone, dokunuştan hemen sonra sorulmasını ister. */
  app.post('/passkeys/challenge', { config: limit }, async (request, reply) => {
    noStore(reply);
    const { challenge, rpId } = passkeys.newChallenge();
    return { success: true, data: { challenge, rpId, challengeToken: app.jwt.passkey.sign({ ch: challenge }) } };
  });

  app.post('/login/passkey', { schema: { body: passkeyLoginSchema }, config: limit }, async (request) => {
    const { challengeToken, credential, lockMinutes } = request.body;
    const { user, passkey } = await passkeys.provePasskey(challengeOf(challengeToken), credential, request.log);
    if ((await demoStateOf(user.hotelId)).expired) throw new DemoExpiredError();
    return { success: true, data: await buildSession(await service.openLoginSession(user, service.clientOf(request), { passkey, lockMinutes })) };
  });

  app.post('/unlock', { schema: { body: unlockSchema }, config: limit }, async (request) => {
    const { refreshToken, password, challengeToken, credential } = request.body;
    const proof = credential ? { challenge: challengeOf(challengeToken), credential } : { password };
    return { success: true, data: await buildSession(await service.unlockSession(refreshToken, proof, service.clientOf(request), request.log)) };
  });

  app.post('/reauthenticate/passkey', { ...authenticated, schema: { body: passkeyReauthSchema } }, async (request) => {
    const { challengeToken, credential, lockMinutes } = request.body;
    return { success: true, data: await passkeys.reauthenticateWithPasskey(request.auth, { challenge: challengeOf(challengeToken), credential, lockMinutes }, request.log) };
  });

  app.get('/passkeys', authenticated, async (request) => ({ success: true, data: await passkeys.listPasskeys(request.auth) }));

  app.post('/passkeys/options', recentlyAuthenticated, async (request, reply) => {
    noStore(reply);
    const options = await passkeys.registrationOptions(request.auth);
    return { success: true, data: { options, challengeToken: app.jwt.passkey.sign({ ch: options.challenge, uid: request.auth.userId }) } };
  });

  // Şifre `options`'ta soruldu; taşıyıcı kişiye bağlı ve beş dakikalıktır.
  app.post('/passkeys', { ...authenticated, schema: { body: passkeyRegisterSchema } }, async (request) => {
    const { challengeToken, credential, lockMinutes } = request.body;
    const challenge = challengeOf(challengeToken, request.auth.userId);
    return { success: true, data: await passkeys.addPasskey(request.auth, { challenge, credential, lockMinutes }, service.clientOf(request), request.log) };
  });

  // Kaldırmak ve kilidi değiştirmek şifre ister: açık telefonu eline alan biri kilidi kapatamasın.
  app.delete('/passkeys/:passkeyId', { ...recentlyAuthenticated, schema: { params: passkeyParamSchema } }, async (request) => {
    await passkeys.removePasskey(request.auth, request.params.passkeyId);
    return { success: true, data: { ok: true } };
  });

  app.patch('/app-lock', { ...recentlyAuthenticated, schema: { body: appLockSchema } }, async (request) => ({
    success: true,
    data: await passkeys.setAppLock(request.auth, request.body.minutes),
  }));
}
