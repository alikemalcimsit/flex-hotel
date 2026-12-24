import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from '@fastify/jwt';
import { prismaUnfiltered } from '../../db.js';
import { AppError, ForbiddenError, UnauthorizedError } from '../../lib/errors.js';
import { markAuthGuard } from '../../lib/permissions.js';
import { resolveJwtSecret } from '../../lib/http-security.js';
import { factorStamp, platformFingerprint } from '../../lib/platform-stamp.js';
import { loadPlatformSession, platformTwoFactorState } from './platform-account.js';

/**
 * Platform kimlik alanı (modül 72 / 71): FlexAI ekibinin otel kullanıcılarından TAMAMEN ayrı girişi.
 *
 * - Ayrı tablo (`PlatformUser`), kendi kendine kayıt yok (`scripts/create-platform-user.mjs`).
 * - Ayrı token: imza anahtarı otel anahtarından türetilir (`PLATFORM_JWT_SECRET` verilirse o) ve `aud: platform`
 *   taşır. Otel token'ı platform anahtarıyla imzalı olmadığı için platform uçlarında; platform token'ı otel anahtarıyla
 *   imzalı olmadığı için otel uçlarında geçersizdir (iki yönde de test edilir).
 * - Giriş: bcrypt, IP başına sıkı hız sınırı (route) + hesap başına artan bekleme (art arda hata → kilit). Kullanıcı yoksa da
 *   sabit hash'le karşılaştırılır (süre farkı kullanıcı varlığını sızdırmasın).
 * - İkinci adım (modül 71): şifreden sonra beş dakikalık ara token, sonra uygulamadaki kod. Kurmamış kişi yalnız kendi hesap
 *   uçlarını (`config.platformAccount`) açabilir. Token şifrenin parmak izini ve kurulum anını taşır: şifre ya da kurulum
 *   değişince eski token'lar düşer.
 */

export const PLATFORM_AUDIENCE = 'platform';
const PLATFORM_TOKEN_TTL = '4h';
const PLATFORM_SECRET_CONTEXT = 'hotelos:platform-jwt:v1';
const MIN_PLATFORM_SECRET_LENGTH = 32;

/** Şifre adımı ile kod adımı arasındaki ara token: ayrı anahtar ve hedef kitle; platform token'ı yerine geçemez. */
const CHALLENGE_TTL = '5m';
const CHALLENGE_AUDIENCE = 'platform-challenge';
const CHALLENGE_SECRET_CONTEXT = 'hotelos:platform-challenge:v1';

/** Kilit eşiği: bu kadar art arda hatadan sonra hesap bekler. */
const LOCK_AFTER_FAILURES = 5;
const LOCK_BASE_MINUTES = 1;
const LOCK_MAX_MINUTES = 60;
const MINUTE_MS = 60_000;

const DUMMY_HASH = bcrypt.hashSync('dummy-platform-password-never-matches', 10);

/** @param {{ warn: Function }} logger */
export function resolvePlatformSecret(logger) {
  const explicit = process.env.PLATFORM_JWT_SECRET;
  if (explicit) {
    if (explicit.length < MIN_PLATFORM_SECRET_LENGTH) throw new Error(`PLATFORM_JWT_SECRET en az ${MIN_PLATFORM_SECRET_LENGTH} karakter olmalı`);
    return explicit;
  }
  return createHmac('sha256', resolveJwtSecret(logger)).update(PLATFORM_SECRET_CONTEXT).digest('hex');
}

/**
 * Platform JWT'lerini uygulamaya kaydeder: oturum (`app.jwt.platform`, `request.platformJwtVerify()`) ve girişin ara token'ı
 * (`app.jwt.platformChallenge`).
 * @param {import('fastify').FastifyInstance} app
 */
export async function registerPlatformJwt(app) {
  const secret = resolvePlatformSecret(app.log);
  await app.register(jwt, {
    secret: createHmac('sha256', secret).update(CHALLENGE_SECRET_CONTEXT).digest('hex'),
    namespace: 'platformChallenge',
    jwtVerify: 'platformChallengeVerify',
    jwtSign: 'platformChallengeSign',
    sign: { aud: CHALLENGE_AUDIENCE, expiresIn: CHALLENGE_TTL },
    verify: { allowedAud: CHALLENGE_AUDIENCE },
  });
  await app.register(jwt, {
    secret,
    namespace: 'platform',
    jwtVerify: 'platformJwtVerify',
    jwtSign: 'platformJwtSign',
    sign: { aud: PLATFORM_AUDIENCE, expiresIn: PLATFORM_TOKEN_TTL },
    verify: { allowedAud: PLATFORM_AUDIENCE },
  });
}

/** @param {number} failures */
export function lockMinutes(failures) {
  if (failures < LOCK_AFTER_FAILURES) return 0;
  return Math.min(LOCK_MAX_MINUTES, LOCK_BASE_MINUTES * 2 ** (failures - LOCK_AFTER_FAILURES));
}

/**
 * E-posta + şifreyle platform kullanıcısını doğrular; hatalıysa sayacı artırır, eşiği aşınca kilitler.
 * @param {string} email @param {string} password @param {Date} [now]
 */
export async function authenticatePlatformUser(email, password, now = new Date()) {
  const user = await prismaUnfiltered.platformUser.findFirst({ where: { email: email.toLowerCase(), isActive: true } });
  if (user?.lockedUntil && user.lockedUntil > now) {
    // Kilitliyken de karşılaştırma yapılır (süre sızıntısı olmasın); sonuç ne olursa reddedilir.
    await bcrypt.compare(password, user.passwordHash);
    throw new UnauthorizedError('Çok fazla hatalı deneme; bir süre sonra tekrar deneyin');
  }
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    if (user) {
      // Sayaç veritabanında artar: aynı anda gelen denemeler de tek tek sayılır.
      const { failedLogins } = await prismaUnfiltered.platformUser.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
      const minutes = lockMinutes(failedLogins);
      if (minutes > 0) await prismaUnfiltered.platformUser.update({ where: { id: user.id }, data: { lockedUntil: new Date(now.getTime() + minutes * MINUTE_MS) } });
    }
    throw new UnauthorizedError('E-posta veya şifre hatalı');
  }
  await prismaUnfiltered.platformUser.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  return loadPlatformSession(user.id);
}

export class PlatformTwoFactorRequiredError extends AppError {
  constructor() {
    super('Devam etmek için iki adımlı girişi kurun', { statusCode: 403, code: 'TWO_FACTOR_SETUP_REQUIRED' });
  }
}

/**
 * Platform uçlarının kapısı: geçerli platform token'ı + hâlâ etkin kullanıcı + iki adımlı giriş. `request.platformUser` dolar.
 * Otel token'ı burada geçersizdir (farklı imza anahtarı ve audience).
 */
export const requirePlatformUser = markAuthGuard(async function platformGuard(request) {
  let payload;
  try {
    payload = await request.platformJwtVerify();
  } catch {
    throw new UnauthorizedError('Platform oturumu gerekli');
  }
  const user = await loadPlatformSession(payload.platformUserId);
  if (!user || payload.pw !== platformFingerprint(user) || payload.tf !== factorStamp(user.twoFactor)) throw new UnauthorizedError('Platform oturumu geçersiz');
  if (payload.aud !== PLATFORM_AUDIENCE && !String(payload.aud).includes(PLATFORM_AUDIENCE)) throw new ForbiddenError();
  const twoFactor = platformTwoFactorState(user.twoFactor);
  if (twoFactor.setupRequired && !request.routeOptions?.config?.platformAccount) throw new PlatformTwoFactorRequiredError();
  request.platformUser = { id: user.id, email: user.email, name: user.name, twoFactor };
});
