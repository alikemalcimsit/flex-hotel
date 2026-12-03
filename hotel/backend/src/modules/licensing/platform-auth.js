import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from '@fastify/jwt';
import { prismaUnfiltered } from '../../db.js';
import { ForbiddenError, UnauthorizedError } from '../../lib/errors.js';
import { markAuthGuard } from '../../lib/permissions.js';
import { resolveJwtSecret } from '../../lib/http-security.js';

/**
 * Platform kimlik alanı (modül 72 / 71): FlexAI ekibinin otel kullanıcılarından TAMAMEN ayrı girişi.
 *
 * - Ayrı tablo (`PlatformUser`), kendi kendine kayıt yok (`scripts/create-platform-user.mjs`).
 * - Ayrı token: imza anahtarı otel anahtarından türetilir (`PLATFORM_JWT_SECRET` verilirse o) ve `aud: platform`
 *   taşır. Otel token'ı platform anahtarıyla imzalı olmadığı için platform uçlarında; platform token'ı otel anahtarıyla
 *   imzalı olmadığı için otel uçlarında geçersizdir (iki yönde de test edilir).
 * - Giriş: bcrypt, IP başına sıkı hız sınırı (route) + hesap başına artan bekleme (art arda hata → kilit). Kullanıcı yoksa da
 *   sabit hash'le karşılaştırılır (süre farkı kullanıcı varlığını sızdırmasın).
 */

export const PLATFORM_AUDIENCE = 'platform';
const PLATFORM_TOKEN_TTL = '4h';
const PLATFORM_SECRET_CONTEXT = 'hotelos:platform-jwt:v1';
const MIN_PLATFORM_SECRET_LENGTH = 32;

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
 * Platform JWT'sini (ad alanı `platform`) uygulamaya kaydeder: `app.jwt.platform`, `request.platformJwtVerify()`.
 * @param {import('fastify').FastifyInstance} app
 */
export async function registerPlatformJwt(app) {
  await app.register(jwt, {
    secret: resolvePlatformSecret(app.log),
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
      const failures = user.failedLogins + 1;
      const minutes = lockMinutes(failures);
      await prismaUnfiltered.platformUser.update({
        where: { id: user.id },
        data: { failedLogins: failures, lockedUntil: minutes > 0 ? new Date(now.getTime() + minutes * MINUTE_MS) : null },
      });
    }
    throw new UnauthorizedError('E-posta veya şifre hatalı');
  }
  return prismaUnfiltered.platformUser.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now },
  });
}

/**
 * Platform uçlarının kapısı: geçerli platform token'ı + hâlâ etkin kullanıcı. `request.platformUser` dolar.
 * Otel token'ı burada geçersizdir (farklı imza anahtarı ve audience).
 */
export const requirePlatformUser = markAuthGuard(async function platformGuard(request) {
  let payload;
  try {
    payload = await request.platformJwtVerify();
  } catch {
    throw new UnauthorizedError('Platform oturumu gerekli');
  }
  const user = await prismaUnfiltered.platformUser.findFirst({ where: { id: payload.platformUserId, isActive: true } });
  if (!user) throw new UnauthorizedError('Platform oturumu geçersiz');
  if (payload.aud !== PLATFORM_AUDIENCE && !String(payload.aud).includes(PLATFORM_AUDIENCE)) throw new ForbiddenError();
  request.platformUser = { id: user.id, email: user.email, name: user.name };
});
