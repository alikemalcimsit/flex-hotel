import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { clearAttempts, codeThrottleKey, loginThrottleKey, passwordThrottleKey } from '../../lib/login-throttle.js';
import { closeSessions } from '../../lib/sessions.js';
import { writeWithEvents } from '../../lib/write.js';
import { listSessions } from '../security/sessions.js';
import { SSO_IDENTITY_SELECT, toSsoIdentityDto } from '../security/sso-settings.js';
import { resetTwoFactor } from '../security/two-factor.js';

/**
 * Yöneticinin başkasının hesabı üzerindeki güvenlik işlemleri (modül 71): oturumları görme / kapatma, iki adımlı girişi
 * sıfırlama, giriş kilidini açma. Kişi yalnız ANA otelinden yönetilir (kullanıcı ekranındaki kural).
 */

const ADMIN_ROLE = 'ADMIN';

/**
 * Yönetici hesabına yalnız yönetici dokunur: `users.manage` izni verilmiş başka bir rol, yöneticinin şifresini ya da iki adımlı
 * girişini sıfırlayıp onun yerine geçemesin; kendine ya da başkasına yönetici rolü veremesin.
 * @param {{ role: string }} actor @param {...string} roles verilecek rol
 */
export function assertMayGrant(actor, ...roles) {
  if (actor.role !== ADMIN_ROLE && roles.includes(ADMIN_ROLE)) throw new ForbiddenError('Yönetici hesaplarını yalnız bir yönetici düzenleyebilir');
}

/**
 * Aynı kural var olan bir hesap için. Zincirde kişinin öteki otellerdeki rolleri de sayılır: burada ön büro, öteki otelde
 * yönetici olan kişinin hesabı ele geçirilirse öteki otele yönetici olarak girilir.
 * @param {any} client @param {{ role: string }} actor @param {{ id: string, role: string }} user @param {...string} roles verilecek rol
 */
export async function assertMayManage(client, actor, user, ...roles) {
  if (actor.role === ADMIN_ROLE) return;
  assertMayGrant(actor, user.role, ...roles);
  if (await client.userHotel.findFirst({ where: { userId: user.id, role: ADMIN_ROLE }, select: { id: true } })) assertMayGrant(actor, ADMIN_ROLE);
}

async function findTarget(client, hotelId, id) {
  const user = await client.user.findFirst({ where: { id, hotelId } });
  if (!user) throw new NotFoundError('Kullanıcı bulunamadı');
  return user;
}

const throttleKeys = (user) => [loginThrottleKey(user.email), codeThrottleKey(user.id), passwordThrottleKey(user.id)];

/**
 * Kullanıcı listesinin güvenlik sütunları; sayfadaki kişiler için dört toplu sorgu.
 * @param {Array<{ id: string, email: string }>} users
 * @returns {Promise<Map<string, { twoFactorEnabled: boolean, lockedUntil: string | null, lastSeenAt: string | null, ssoIdentities: Array<object> }>>}
 */
export async function securityColumns(users, now = new Date()) {
  const ids = users.map((user) => user.id);
  const ownerOf = new Map(users.flatMap((user) => throttleKeys(user).map((key) => [key, user.id])));
  const [twoFactor, locks, seen, identities] = await Promise.all([
    prisma.userTwoFactor.findMany({ where: { userId: { in: ids }, enabledAt: { not: null } }, select: { userId: true } }),
    prisma.loginThrottle.findMany({ where: { key: { in: [...ownerOf.keys()] }, lockedUntil: { gt: now } }, select: { key: true, lockedUntil: true } }),
    prisma.userSession.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _max: { lastSeenAt: true } }),
    prisma.userSsoIdentity.findMany({ where: { userId: { in: ids } }, orderBy: { provider: 'asc' }, select: { userId: true, ...SSO_IDENTITY_SELECT } }),
  ]);
  const enabled = new Set(twoFactor.map((row) => row.userId));
  const lastSeen = new Map(seen.map((row) => [row.userId, row._max.lastSeenAt]));
  const lockedUntil = new Map();
  for (const { key, lockedUntil: until } of locks) {
    const userId = ownerOf.get(key);
    if (!lockedUntil.has(userId) || lockedUntil.get(userId) < until) lockedUntil.set(userId, until);
  }
  return new Map(
    ids.map((id) => [id, { twoFactorEnabled: enabled.has(id), lockedUntil: lockedUntil.get(id)?.toISOString() ?? null, lastSeenAt: lastSeen.get(id)?.toISOString() ?? null, ssoIdentities: identities.filter((row) => row.userId === id).map(toSsoIdentityDto) }]),
  );
}

/** @param {string} hotelId @param {string} id @param {string | null} currentSessionId */
export async function listUserSessions(hotelId, id, currentSessionId) {
  await findTarget(prisma, hotelId, id);
  return listSessions(id, currentSessionId);
}

/**
 * Kişinin bir oturumunu ya da hepsini kapatır.
 * @param {string} hotelId @param {string} id @param {string | undefined} sessionId @param {{ email: string, role: string }} actor
 */
export async function closeUserSessions(hotelId, id, sessionId, actor) {
  const closed = await writeWithEvents(async (tx, stage, afterCommit) => {
    const user = await findTarget(tx, hotelId, id);
    await assertMayManage(tx, actor, user);
    const ids = await closeSessions(tx, stage, afterCommit, { userId: id, hotelId, reason: 'ADMIN', by: actor.email, sessionId });
    if (ids.length > 0) await recordAudit(tx, { hotelId, entity: 'User', entityId: id, action: 'UPDATE', before: { openSessions: ids.length }, after: { openSessions: 'closed' } });
    return ids;
  });
  if (sessionId && closed.length === 0) throw new NotFoundError('Oturum bulunamadı ya da zaten kapalı');
  return { closed: closed.length };
}

/**
 * Telefonunu ve yedek kodlarını kaybeden kişi için. Kişinin açık oturumları da kapanır.
 * @param {string} hotelId @param {string} id @param {{ userId: string, email: string, role: string }} actor
 */
export async function resetUserTwoFactor(hotelId, id, actor) {
  if (id === actor.userId) throw new ValidationError('Kendi iki adımlı girişinizi Hesabım ekranından yönetin', { field: 'id' });
  await writeWithEvents(async (tx, stage, afterCommit) => {
    const user = await findTarget(tx, hotelId, id);
    await assertMayManage(tx, actor, user);
    await resetTwoFactor(tx, stage, user);
    await closeSessions(tx, stage, afterCommit, { userId: id, hotelId, reason: 'TWO_FACTOR_RESET', by: actor.email });
  });
  return { id };
}

/**
 * Sunucudan sıfırlama (`scripts/reset-two-factor.mjs`): oteldeki tek yönetici telefonunu ve yedek kodlarını kaybettiğinde.
 * HTTP ucu yoktur; sunucuya erişimi olan yapar. Çalışan sunucu, kapanan oturumu önbelleği dolunca (30 sn) fark eder.
 * @param {string} email @param {string} by denetim izine yazılacak ad
 */
export async function resetTwoFactorByEmail(email, by) {
  const user = await prisma.user.findFirst({ where: { email } });
  if (!user) throw new NotFoundError('Bu e-postayla kullanıcı yok');
  const closed = await writeWithEvents(async (tx, stage, afterCommit) => {
    await resetTwoFactor(tx, stage, user);
    return closeSessions(tx, stage, afterCommit, { userId: user.id, hotelId: user.hotelId, reason: 'TWO_FACTOR_RESET', by });
  });
  await clearAttempts(...throttleKeys(user));
  return { name: user.name, closed: closed.length };
}

/**
 * Kişinin Google / Microsoft eşleşmesini kaldırır (hesabı değişti ya da adres başkasına verildi). Bir sonraki girişte o adresin
 * bugünkü sahibi eşleşir; bu yüzden şifre sıfırlama kadar hassastır.
 * @param {string} hotelId @param {string} id @param {{ role: string }} actor
 */
export async function unlinkUserSso(hotelId, id, actor) {
  await writeWithEvents(async (tx) => {
    const user = await findTarget(tx, hotelId, id);
    await assertMayManage(tx, actor, user);
    const identities = await tx.userSsoIdentity.findMany({ where: { userId: id }, orderBy: { provider: 'asc' }, select: { provider: true, email: true } });
    if (identities.length === 0) throw new ConflictError('Bu kullanıcının eşleşmiş bir kurumsal hesabı yok', 'NOT_LINKED');
    await tx.userSsoIdentity.deleteMany({ where: { userId: id } });
    await recordAudit(tx, { hotelId, entity: 'User', entityId: id, action: 'UPDATE', before: { ssoAccount: identities.map((row) => `${SSO_PROVIDER_LABELS[row.provider]}: ${row.email}`).join(', ') }, after: { ssoAccount: null } });
  });
  return { id };
}

/** Hatalı denemeler yüzünden bekleyen hesabı hemen açar. @param {string} hotelId @param {string} id @param {{ role: string }} actor */
export async function unlockUser(hotelId, id, actor) {
  const user = await findTarget(prisma, hotelId, id);
  await assertMayManage(prisma, actor, user);
  if ((await clearAttempts(...throttleKeys(user))) === 0) throw new ConflictError('Bu hesap kilitli değil', 'NOT_LOCKED');
  await writeWithEvents((tx) => recordAudit(tx, { hotelId, entity: 'User', entityId: id, action: 'UPDATE', before: { loginLocked: true }, after: { loginLocked: false } }));
  return { id };
}
