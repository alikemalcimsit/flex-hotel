import { createHash } from 'node:crypto';
import { REAUTH_WINDOW_MINUTES } from '@hotelos/hotel-contracts';
import { prisma, prismaUnfiltered } from '../db.js';
import { AppError, UnauthorizedError } from './errors.js';
import { membershipRole } from './memberships.js';
import { markAuthGuard } from './permissions.js';
import { createReadCache } from './read-cache.js';
import { sqlTimestamp } from './sql-time.js';
import { supportIdentity } from './support-session.js';

/**
 * Oturum denetimi (modül 71).
 *
 * Erişim token'ı 15 dakika geçerlidir ve oturumun kimliğini (`sid`) taşır. Her istekte oturumun hâlâ açık, kişinin hâlâ etkin
 * olduğuna bakılır (kısa önbellekli): oturum kapatılınca, kişi pasife alınınca ya da rolü değişince token'ın süresi
 * beklenmez. HTTP isteği (`app.js`) ve soket bağlantısı (`server.js`) aynı çözümü (`tokenIdentity`) kullanır.
 *
 * Önbellek süreç içidir: değişiklik aynı süreçte hemen, başka süreçte en geç `SESSION_TTL_MS` sonra görülür.
 */

const SESSION_TTL_MS = 30_000;
const SESSION_MAX_ENTRIES = 20_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Erişim token'ının ömrü. Kısa: iptal (pasife alma, rol değişimi) çabuk etkili olsun. */
export const ACCESS_TOKEN_MINUTES = 15;
/** Kilit denetiminin payı: istemcinin saati ve ağ gecikmesi yüzünden açık uygulama kilitli sayılmasın. */
const LOCK_SLACK_MINUTES = 1;

/** Kapanmış / süresi dolmuş oturum kaydının (cihaz, IP) saklandığı gün. */
export const SESSION_RETENTION_DAYS = 90;
/**
 * Döndürülmüş yenileme anahtarının saklandığı gün. Oturumun o oteldeki SON anahtarı süresi dolana kadar kalır: lisans
 * kullanım ölçümü (etkin kullanıcı) onu sayar.
 */
export const ROTATED_TOKEN_RETENTION_DAYS = 2;
const PURGE_BATCH = 5_000;

const sessionCache = createReadCache({ ttlMs: SESSION_TTL_MS, maxEntries: SESSION_MAX_ENTRIES });

/** Kurulum süresi dolmuş kişinin token'ındaki işaret: yalnız `/auth` uçları açılır. */
export const TWO_FACTOR_SETUP_LIMIT = '2fa-setup';

/** Yenileme anahtarının veritabanındaki hali. 384 bit rastgele olduğu için tuzsuz özet yeterlidir. @param {string} token */
export const hashRefreshToken = (token) => createHash('sha256').update(token).digest('hex');

/**
 * Açık oturumun sahibi; oturum kapandıysa, süresi dolduysa ya da kişi pasifse null.
 * @param {string} sessionId
 * @returns {Promise<{ userId: string, homeHotelId: string, homeRole: string } | null>}
 */
function openSession(sessionId) {
  return sessionCache.get(sessionId, async () => {
    const row = await prisma.userSession.findFirst({
      where: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true, deletedAt: null } },
      select: { userId: true, user: { select: { hotelId: true, role: true } } },
    });
    return row ? { userId: row.userId, homeHotelId: row.user.hotelId, homeRole: row.user.role } : null;
  });
}

/**
 * Doğrulanmış erişim token'ından kimlik. Ana otelde rol kişinin kaydından, başka otelde (zincir) o oteldeki erişimden okunur;
 * ikisi de token'dan değil veritabanından. Oturumsuz token (modülden önce verilmiş, en çok 15 dakika yaşar) rolünü
 * taşımaya devam eder ama hassas işlem yapamaz (`requireRecentAuth`). Destek token'ı (`support`) kullanıcı oturumu değildir:
 * kimliğini otelin onayladığı erişimden alır ve izinlerini kendi taşır (`support-session.js`).
 *
 * @param {{ userId: string, email: string, hotelId: string, homeHotelId?: string, role: string, sid?: string, lim?: string, support?: string }} payload
 * @returns {Promise<{ userId: string, email: string, hotelId: string, homeHotelId: string, sessionId: string | null, role: string, limited: boolean, permissions?: string[], support?: { accessId: string } } | null>}
 */
export async function tokenIdentity(payload) {
  if (payload.support) return supportIdentity(/** @type {any} */ (payload));
  let homeHotelId = payload.homeHotelId ?? payload.hotelId;
  let homeRole = payload.role;
  if (payload.sid) {
    const session = await openSession(payload.sid);
    if (!session || session.userId !== payload.userId) return null;
    ({ homeHotelId, homeRole } = session);
  }
  const role = homeHotelId === payload.hotelId ? homeRole : await membershipRole(payload.userId, payload.hotelId);
  if (!role) return null;
  return {
    userId: payload.userId,
    email: payload.email,
    hotelId: payload.hotelId,
    homeHotelId,
    sessionId: payload.sid ?? null,
    role,
    limited: payload.lim === TWO_FACTOR_SETUP_LIMIT,
  };
}

/* ─────────────── Uygulama kilidi (modül 73) ─────────────── */

/** Kilitli oturum yenilenmez; oturum kapanmaz, yüz / parmak izi ya da şifreyle açılır (`/auth/unlock`). */
export class SessionLockedError extends AppError {
  constructor() {
    super('Uygulama kilitlendi. Yüzünüzle, parmak izinizle ya da şifrenizle açın.', { statusCode: 423, code: 'SESSION_LOCKED' });
  }
}

/**
 * Oturum kilitlenmiş mi? Açık uygulama anahtarını token'ı dolunca yeniler; son yenilemenin üstünden token ömrü + kilit süresi
 * geçtiyse uygulama en az kilit süresi kadar kapalı kalmıştır. Ekrandaki kilit dakikasında kapanır, bu kural onu arkadan tutar.
 * @param {{ passkeyId: string | null, lockMinutes: number | null, lastSeenAt: Date }} session @param {Date} [now]
 */
export function isSessionLocked({ passkeyId, lockMinutes, lastSeenAt }, now = new Date()) {
  if (!passkeyId || !lockMinutes) return false;
  return now.getTime() - lastSeenAt.getTime() > (ACCESS_TOKEN_MINUTES + lockMinutes + LOCK_SLACK_MINUTES) * MINUTE_MS;
}

/* ─────────────── Kapatma ─────────────── */

/**
 * Bu sebeplerle kapanan oturumun yüz / parmak izi kaydı da silinir: kaybolan telefon uzaktan kapatılınca yeniden giremesin. Kişinin
 * kendi çıkışında ve anahtar kopyalanmasında kayıt kalır (kopyalanan yenileme anahtarıdır, cihazın anahtarı değil).
 */
const FORGET_PASSKEY_REASONS = new Set(['USER', 'ADMIN', 'PASSWORD_CHANGED', 'DEACTIVATED', 'TWO_FACTOR_RESET']);

/** Tek oturum kapatılıyorsa onun kaydı; hepsi kapatılıyorsa (bu cihaz dışında) kişinin bütün kayıtları. */
async function forgetPasskeys(tx, { userId, sessionId, exceptSessionId }) {
  const only = sessionId ?? exceptSessionId;
  const session = only ? await tx.userSession.findFirst({ where: { id: only, userId }, select: { passkeyId: true } }) : null;
  if (sessionId && !session?.passkeyId) return;
  await tx.userPasskey.deleteMany({ where: { userId, ...(sessionId ? { id: session.passkeyId } : session?.passkeyId ? { id: { not: session.passkeyId } } : {}) } });
}

/** @type {Set<(sessionIds: string[]) => void>} */
const closeListeners = new Set();

/**
 * Oturum kapanınca çağrılır (sunucu süreci: o oturumun soketlerini keser).
 * @param {(sessionIds: string[]) => void} listener
 * @returns {() => void} dinlemeyi bırakır
 */
export function onSessionsClosed(listener) {
  closeListeners.add(listener);
  return () => closeListeners.delete(listener);
}

/** Kişinin rolü / durumu değişti: önbellekteki oturumları düşer. @param {string[]} sessionIds */
export function forgetSessions(sessionIds) {
  for (const id of sessionIds) sessionCache.delete(id);
}

/** Commit'ten sonra: önbellekten düşer, soketleri kestirir. @param {string[]} sessionIds */
export function announceClosed(sessionIds) {
  if (sessionIds.length === 0) return;
  forgetSessions(sessionIds);
  for (const listener of closeListeners) listener(sessionIds);
}

/** Kişinin açık oturumlarının kimlikleri. @param {any} client @param {string} userId @returns {Promise<string[]>} */
export async function openSessionIds(client, userId) {
  const rows = await client.userSession.findMany({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } });
  return rows.map((row) => row.id);
}

/**
 * Oturumları kapatır ve yenileme anahtarlarını iptal eder. `writeWithEvents` içinde çağrılır; önbellek ve soket işi commit'ten
 * sonra çalışır. Kullanıcının kendi çıkışı (`LOGOUT`) dışında her kapatma olay üretir.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<unknown>} stage
 * @param {(fn: () => void) => void} afterCommit
 * @param {{ userId: string, hotelId: string, reason: string, by?: string | null, sessionId?: string, exceptSessionId?: string | null }} input
 *   `hotelId`: olayın yazılacağı otel (kişinin ana oteli)
 * @returns {Promise<string[]>} kapanan oturumlar
 */
export async function closeSessions(tx, stage, afterCommit, { userId, hotelId, reason, by = null, sessionId, exceptSessionId }) {
  const now = new Date();
  // Açık oturum kalmamış olsa da: çıkış yapılmış cihazın kaydı duruyor olabilir.
  if (FORGET_PASSKEY_REASONS.has(reason)) await forgetPasskeys(tx, { userId, sessionId, exceptSessionId });
  const rows = await tx.$queryRaw`
    UPDATE "UserSession"
    SET "revokedAt" = ${sqlTimestamp(now)}, "revokedReason" = ${reason}::"SessionRevokeReason", "revokedBy" = ${by}
    WHERE "userId" = ${userId} AND "revokedAt" IS NULL
      AND (${sessionId ?? null}::text IS NULL OR "id" = ${sessionId ?? null}::text)
      AND (${exceptSessionId ?? null}::text IS NULL OR "id" <> ${exceptSessionId ?? null}::text)
    RETURNING "id"`;
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return ids;
  await tx.refreshToken.updateMany({ where: { sessionId: { in: ids } }, data: { deletedAt: now } });
  // Kapanan oturumun telefonuna uyarı gitmesin (modül 73).
  await tx.pushSubscription.deleteMany({ where: { sessionId: { in: ids } } });
  if (reason !== 'LOGOUT') await stage('security.session.revoked', { hotelId, userId, sessionIds: ids, reason });
  afterCommit(() => announceClosed(ids));
  return ids;
}

/* ─────────────── Hassas işlem ─────────────── */

export class ReauthRequiredError extends AppError {
  constructor() {
    super('Bu işlem için şifrenizi yeniden girin', { statusCode: 403, code: 'REAUTH_REQUIRED' });
  }
}

/**
 * Hassas işlem kapısı: şifre son `REAUTH_WINDOW_MINUTES` dakikada doğrulanmış olmalı (giriş de sayılır). İzin guard'ından SONRA
 * yazılır: yetkisi olmayan kişiye şifre sorulmaz. Önbelleksiz okunur (seyrek ve kesin olmalı).
 * @param {import('fastify').FastifyRequest} request
 */
export const requireRecentAuth = markAuthGuard(async function recentAuthGuard(request) {
  if (!request.auth) throw new UnauthorizedError();
  const { sessionId, userId } = request.auth;
  const since = new Date(Date.now() - REAUTH_WINDOW_MINUTES * MINUTE_MS);
  const recent = sessionId && (await prisma.userSession.findFirst({ where: { id: sessionId, userId, revokedAt: null, reauthAt: { gte: since } }, select: { id: true } }));
  if (!recent) throw new ReauthRequiredError();
});

/* ─────────────── Bakım ─────────────── */

/** @param {() => Promise<number>} deleteBatch */
async function inBatches(deleteBatch) {
  let total = 0;
  for (;;) {
    const deleted = await deleteBatch();
    total += deleted;
    if (deleted < PURGE_BATCH) return total;
  }
}

/**
 * Eski giriş kayıtlarını siler: döndürülmüş anahtarlar, saklama süresi dolan oturumlar (cihaz ve IP kişisel veridir), eski
 * deneme sayaçları, süresi dolmuş şifre yenileme bağlantıları, kullanılmış yüz / parmak izi soruları, yarım kalmış iki adımlı giriş kurulumları.
 * @param {Date} [now]
 */
export async function purgeLoginRecords(now = new Date()) {
  const at = sqlTimestamp(now);
  const rotatedCut = sqlTimestamp(new Date(now.getTime() - ROTATED_TOKEN_RETENTION_DAYS * DAY_MS));
  const sessionCut = sqlTimestamp(new Date(now.getTime() - SESSION_RETENTION_DAYS * DAY_MS));
  const throttleCut = sqlTimestamp(new Date(now.getTime() - ROTATED_TOKEN_RETENTION_DAYS * DAY_MS));

  const tokens = await inBatches(() => prismaUnfiltered.$executeRaw`
    DELETE FROM "RefreshToken" WHERE "id" IN (
      SELECT t."id" FROM "RefreshToken" t
      WHERE t."expiresAt" < ${at}
         OR (t."deletedAt" < ${rotatedCut} AND EXISTS (
              SELECT 1 FROM "RefreshToken" n
              WHERE n."sessionId" = t."sessionId" AND n."hotelId" = t."hotelId" AND n."createdAt" > t."createdAt"))
      LIMIT ${PURGE_BATCH})`);
  const sessions = await inBatches(() => prismaUnfiltered.$executeRaw`
    DELETE FROM "UserSession" WHERE "id" IN (
      SELECT "id" FROM "UserSession" WHERE "expiresAt" < ${sessionCut} OR "revokedAt" < ${sessionCut} LIMIT ${PURGE_BATCH})`);
  const throttles = await inBatches(() => prismaUnfiltered.$executeRaw`
    DELETE FROM "LoginThrottle" WHERE "key" IN (
      SELECT "key" FROM "LoginThrottle" WHERE "lastFailureAt" < ${throttleCut} LIMIT ${PURGE_BATCH})`);
  const resets = await inBatches(() => prismaUnfiltered.$executeRaw`
    DELETE FROM "PasswordReset" WHERE "id" IN (
      SELECT "id" FROM "PasswordReset" WHERE "expiresAt" < ${throttleCut} LIMIT ${PURGE_BATCH})`);
  const { count: challenges } = await prismaUnfiltered.passkeyChallengeUse.deleteMany({ where: { expiresAt: { lt: now } } });
  const abandoned = { where: { pendingAt: { lt: new Date(now.getTime() - DAY_MS) } }, data: { pendingSecret: null, pendingAt: null } };
  const [{ count: userSetups }, { count: platformSetups }] = await Promise.all([
    prismaUnfiltered.userTwoFactor.updateMany(abandoned),
    prismaUnfiltered.platformTwoFactor.updateMany(abandoned),
  ]);
  return { tokens, sessions, throttles, resets, challenges, setups: userSetups + platformSetups };
}

/** Testler için. */
export function clearSessionCache() {
  sessionCache.clear();
}
