import bcrypt from 'bcryptjs';
import { PASSWORD_IS_EMAIL_MESSAGE, passwordMatchesEmail } from '@hotelos/hotel-contracts';
import { prisma, prismaUnfiltered } from '../../db.js';
import { UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { beginAttempt, clearAttempts, codeThrottleKey, lockErrorOf, passwordThrottleKey } from '../../lib/login-throttle.js';
import { createSecondFactor } from '../../lib/second-factor.js';
import { secretKeyConfigured } from '../../lib/secret-box.js';

/**
 * Platform kullanıcısının kendi hesabı (modül 71): iki adımlı giriş, yedek kodlar, şifre değiştirme.
 *
 * Platform hesabı bütün otellerin aboneliğini yönetir ve onaylı destek erişimi açar; bu yüzden iki adımlı giriş süre tanımadan
 * zorunludur: kurmayan kişi yalnız kurulum ekranını görür. Tek muafiyet, şifreleme anahtarı (`SETTINGS_SECRET_KEY`) olmayan
 * sunucudur (sır saklanamaz) — orada da otele destek girişi yapılamaz.
 *
 * Telefonunu ve yedek kodlarını kaybeden kişi: `scripts/create-platform-user.mjs <e-posta> --reset-2fa`.
 */

const BCRYPT_COST = 12;
const throttleId = (id) => `platform:${id}`;

async function activePlatformUser(client, id) {
  const user = await client.platformUser.findFirst({ where: { id, isActive: true } });
  if (!user) throw new UnauthorizedError('Platform oturumu geçersiz');
  return user;
}

const factor = createSecondFactor({
  factorModel: 'platformTwoFactor',
  codeModel: 'platformRecoveryCode',
  ownerKey: 'platformUserId',
  loadOwner: activePlatformUser,
  lockEnabledAt: async (tx, id) => (await tx.$queryRaw`SELECT "enabledAt" FROM "PlatformTwoFactor" WHERE "platformUserId" = ${id} FOR UPDATE`)[0],
  record: async (tx, _stage, user, change) => {
    await tx.platformAudit.create({ data: { who: user.email, action: `two_factor.${change.toLowerCase()}` } });
  },
  unreadableMessage: 'İki adımlı giriş kaydınız bu sunucuda açılamıyor. Sunucuda create-platform-user.mjs --reset-2fa çalıştırın.',
});

export const confirmSetup = factor.confirmSetup;

/** Kapı ve giriş için kişi + ikinci adım durumu. @param {string} id */
export async function loadPlatformSession(id) {
  return prismaUnfiltered.platformUser.findFirst({ where: { id, isActive: true }, include: { twoFactor: { select: { enabledAt: true } } } });
}

/** @param {{ enabledAt: Date | null } | null} twoFactor */
export const platformTwoFactorState = (twoFactor) => {
  const enabled = Boolean(twoFactor?.enabledAt);
  return { enabled, setupRequired: !enabled && secretKeyConfigured() };
};

/** Girişin ikinci adımı; art arda hatada bekletir. @param {{ id: string, email: string }} user @param {string} code */
export async function verifyPlatformCode(user, code) {
  const key = codeThrottleKey(throttleId(user.id));
  const attempt = await beginAttempt(key);
  if (!(await factor.verify(user, code))) throw lockErrorOf(attempt) ?? new ValidationError('Kod hatalı ya da süresi geçti', { field: 'code' });
  await clearAttempts(key);
}

/** Hassas işlemde şifre sorusu; hatalıysa alan hatası (401 olsaydı ekran oturum bitti sanırdı). */
async function verifyPassword(user, password, field) {
  const key = passwordThrottleKey(throttleId(user.id));
  const attempt = await beginAttempt(key);
  if (!(await bcrypt.compare(password ?? '', user.passwordHash))) throw lockErrorOf(attempt) ?? new ValidationError('Şifre hatalı', { field });
  await clearAttempts(key);
}

/** @param {string} id */
export async function getAccount(id) {
  const user = await activePlatformUser(prisma, id);
  return {
    user: { id: user.id, email: user.email, name: user.name },
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    twoFactor: await factor.detail(id),
    /** Sunucuda şifreleme anahtarı yok: iki adımlı giriş kurulamaz. */
    twoFactorUnavailable: !secretKeyConfigured(),
  };
}

/** İlk kurulumda şifre sorulmaz (kişi az önce girdi); açıkken telefon değiştirmek için sorulur. */
export async function startSetup(id, { password }) {
  const user = await activePlatformUser(prisma, id);
  if (await factor.enabled(id)) await verifyPassword(user, password, 'password');
  return factor.startSetup(id);
}

export async function regenerateCodes(id, { password }) {
  await verifyPassword(await activePlatformUser(prisma, id), password, 'password');
  return factor.regenerateRecoveryCodes(id);
}

/** @param {string} id @param {{ currentPassword: string, newPassword: string }} input */
export async function changePassword(id, { currentPassword, newPassword }) {
  const user = await activePlatformUser(prisma, id);
  await verifyPassword(user, currentPassword, 'currentPassword');
  if (passwordMatchesEmail(newPassword, user.email)) throw new ValidationError(PASSWORD_IS_EMAIL_MESSAGE, { field: 'newPassword' });
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
  await prisma.$transaction([
    prisma.platformUser.update({ where: { id }, data: { passwordHash } }),
    prisma.platformAudit.create({ data: { who: user.email, action: 'password.changed' } }),
  ]);
}
