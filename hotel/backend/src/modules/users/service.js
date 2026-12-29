import bcrypt from 'bcryptjs';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { PASSWORD_IS_EMAIL_MESSAGE, passwordMatchesEmail } from '@hotelos/hotel-contracts';
import { NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { clearAttempts, loginThrottleKey, passwordThrottleKey } from '../../lib/login-throttle.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { closeSessions, forgetSessions, openSessionIds } from '../../lib/sessions.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertPasswordLength, hotelMinPasswordLength, rulesFor } from '../security/policy.js';
import { assertMayGrant, assertMayManage, securityColumns } from './security.js';

/**
 * Kullanıcı yönetimi (modül 2). Ayarlar modülünün CRUD deseniyle aynı: liste
 * sayfalı, güncelleme optimistic lock'lu, her yazma denetim izine geçer.
 *
 * Parola hash'i asla DTO'ya ya da denetim izine yazılmaz. Yazma işlemleri `actor` alır (`{ email, role }`): yönetici hesabına
 * yalnız yönetici dokunur (modül 71).
 */

const BCRYPT_ROUNDS = 10;
const ADMIN_ROLE = 'ADMIN';
const DUPLICATE_EMAIL_MESSAGE = 'Bu e-posta ile bir kullanıcı zaten var';

const iso = (value) => (value ? value.toISOString() : null);

/** @param {import('@prisma/client').User} user */
export function toUserDto(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
  };
}

/**
 * @param {string} hotelId
 * @param {{ page: number, pageSize: number, search?: string }} query
 */
export async function listUsers(hotelId, { page, pageSize, search }) {
  const where = {
    hotelId,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  // Liste ve sayım aynı transaction'da: sayfa ile toplam tutarlı olsun.
  const [rows, total] = await prisma.$transaction([
    prisma.user.findMany({ where, orderBy: [{ name: 'asc' }], ...toSkipTake({ page, pageSize }) }),
    prisma.user.count({ where }),
  ]);

  const security = await securityColumns(rows);
  return buildPage(rows.map((row) => ({ ...toUserDto(row), ...security.get(row.id) })), total, { page, pageSize });
}

/**
 * @param {string} hotelId
 * @param {{ email: string, name: string, role: string, password: string, isActive?: boolean }} input
 * @param {{ role: string }} actor
 */
export async function createUser(hotelId, { email, name, role, password, isActive = true }, actor) {
  assertMayGrant(actor, role);
  assertPasswordLength(await hotelMinPasswordLength(prisma, hotelId), password);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  return writeWithEvents(async (tx, stage) => {
    let created;
    try {
      created = await tx.user.create({ data: { hotelId, email, name, role, isActive, passwordHash } });
    } catch (error) {
      rethrowPrismaError(error, { uniqueMessage: DUPLICATE_EMAIL_MESSAGE });
    }
    const dto = toUserDto(created);
    await recordAudit(tx, { hotelId, entity: 'User', entityId: created.id, action: 'CREATE', after: dto });
    await stage('security.permission.changed', { hotelId, change: 'USER_CREATED', userId: created.id, role, previousRole: null });
    return dto;
  });
}

/**
 * Son aktif yöneticiyi pasife almak / rolünü düşürmek panele kimsenin
 * girememesine yol açar; engelle.
 */
async function assertNotLastAdmin(tx, hotelId, before, nextRole, nextActive) {
  const losesAdmin = before.role === ADMIN_ROLE && (!nextActive || nextRole !== ADMIN_ROLE);
  if (!losesAdmin) return;
  // Zincirde erişimle yönetici olanlar da sayılır (modül 63): sihirbazla açılan otelin yöneticisi erişimle gelir.
  const otherAdmins = await tx.user.count({
    where: { isActive: true, id: { not: before.id }, OR: [{ hotelId, role: ADMIN_ROLE }, { hotels: { some: { hotelId, role: ADMIN_ROLE } } }] },
  });
  if (otherAdmins === 0) {
    throw new ValidationError('Son aktif yöneticiyi pasife alamaz ya da rolünü değiştiremezsiniz', { field: 'role' });
  }
}

/**
 * Pasife alınan kişi zincirde başka otellerin (erişimle) yöneticisi olabilir: pasife alma bütün erişimlerini de kapatır.
 * O otellerden birinde başka aktif yönetici yoksa otel yöneticisiz kalırdı (sihirbazla açılan otelin ilk yöneticisi
 * erişimle gelir) → reddedilir. İki toplu sorgu, otel başına sorgu yok.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} userId
 */
async function assertNotLastChainAdmin(tx, userId) {
  const adminOf = await tx.userHotel.findMany({ where: { userId, role: ADMIN_ROLE, hotel: { deletedAt: null } }, select: { hotelId: true, hotel: { select: { name: true } } } });
  if (adminOf.length === 0) return;
  const hotelIds = adminOf.map((row) => row.hotelId);
  const [home, viaAccess] = await Promise.all([
    tx.user.groupBy({ by: ['hotelId'], where: { hotelId: { in: hotelIds }, role: ADMIN_ROLE, isActive: true, id: { not: userId } }, _count: { _all: true } }),
    tx.userHotel.groupBy({ by: ['hotelId'], where: { hotelId: { in: hotelIds }, role: ADMIN_ROLE, userId: { not: userId }, user: { isActive: true } }, _count: { _all: true } }),
  ]);
  const covered = new Set([...home, ...viaAccess].filter((row) => row._count._all > 0).map((row) => row.hotelId));
  const orphaned = adminOf.filter((row) => !covered.has(row.hotelId)).map((row) => row.hotel.name);
  if (orphaned.length > 0) {
    throw new ValidationError(`Bu kişi ${orphaned.join(', ')} otelinin tek yöneticisi (zincir erişimiyle); önce oraya başka bir yönetici atayın`, { field: 'isActive' });
  }
}

/**
 * @param {string} hotelId
 * @param {string} id
 * @param {{ email: string, name: string, role: string, isActive: boolean, expectedUpdatedAt: Date }} input
 * @param {{ email: string, role: string }} actor
 */
export async function updateUser(hotelId, id, { email, name, role, isActive, expectedUpdatedAt }, actor) {
  return writeWithEvents(async (tx, stage, afterCommit) => {
    const before = await tx.user.findFirst({ where: { id, hotelId } });
    if (!before) throw new NotFoundError('Kullanıcı bulunamadı');
    await assertMayManage(tx, actor, before, role);

    await assertNotLastAdmin(tx, hotelId, before, role, isActive);
    if (before.isActive && !isActive) await assertNotLastChainAdmin(tx, id);

    try {
      await updateWithVersionCheck(
        tx,
        'user',
        { id, hotelId },
        expectedUpdatedAt,
        { email, name, role, isActive },
        'Kullanıcı bulunamadı',
      );
    } catch (error) {
      rethrowPrismaError(error, { uniqueMessage: DUPLICATE_EMAIL_MESSAGE });
    }

    // E-posta değişti ya da kişi pasife alındı: adres başka birine verilmiş olabilir. Google / Microsoft eşleşmesi sonraki girişte baştan kurulur.
    if (before.email !== email || !isActive) await tx.userSsoIdentity.deleteMany({ where: { userId: id } });

    // Pasife alındıysa açık oturumlar kapanır; rolü değiştiyse açık oturumlar yeni rolle hemen devam eder.
    if (before.isActive && !isActive) {
      await closeSessions(tx, stage, afterCommit, { userId: id, hotelId, reason: 'DEACTIVATED', by: actor.email });
    } else if (before.role !== role) {
      const open = await openSessionIds(tx, id);
      afterCommit(() => forgetSessions(open));
    }

    const after = await tx.user.findFirst({ where: { id, hotelId } });
    const beforeDto = toUserDto(before);
    const afterDto = toUserDto(after);
    await recordAudit(tx, { hotelId, entity: 'User', entityId: id, action: 'UPDATE', before: beforeDto, after: afterDto });
    if (before.role !== role) await stage('security.permission.changed', { hotelId, change: 'ROLE_CHANGED', userId: id, role, previousRole: before.role });
    if (before.isActive !== isActive) await stage('security.permission.changed', { hotelId, change: isActive ? 'ACTIVATED' : 'DEACTIVATED', userId: id, role, previousRole: null });
    return { user: afterDto, roleChanged: before.role !== role };
  });
}

/**
 * Şifre sıfırlama: yeni hash yazılır, kullanıcının tüm açık oturumları iptal
 * edilir (yeni şifreyle yeniden girmeli). Denetim izine hash yazılmaz.
 * @param {string} hotelId
 * @param {string} id
 * @param {string} password
 * @param {{ email: string, role: string }} actor
 */
export async function resetPassword(hotelId, id, password, actor) {
  const user = await prisma.user.findFirst({ where: { id, hotelId } });
  if (!user) throw new NotFoundError('Kullanıcı bulunamadı');
  if (passwordMatchesEmail(password, user.email)) throw new ValidationError(PASSWORD_IS_EMAIL_MESSAGE, { field: 'password' });
  assertPasswordLength((await rulesFor(prisma, user)).minPasswordLength, password);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const result = await writeWithEvents(async (tx, stage, afterCommit) => {
    const existing = await tx.user.findFirst({ where: { id, hotelId }, select: { id: true, role: true } });
    if (!existing) throw new NotFoundError('Kullanıcı bulunamadı');
    await assertMayManage(tx, actor, existing);

    await tx.user.update({ where: { id }, data: { passwordHash, passwordChangedAt: new Date() } });
    await closeSessions(tx, stage, afterCommit, { userId: id, hotelId, reason: 'PASSWORD_CHANGED', by: actor.email });

    await recordAudit(tx, {
      hotelId,
      entity: 'User',
      entityId: id,
      action: 'UPDATE',
      before: { passwordReset: false },
      after: { passwordReset: true },
    });
    return { id };
  });
  // Şifresini unutup kilitlenen kişi yeni şifreyle hemen girebilsin.
  await clearAttempts(loginThrottleKey(user.email), passwordThrottleKey(id));
  return result;
}
