import { recordAudit } from '../../lib/audit.js';
import { ConflictError, UnauthorizedError } from '../../lib/errors.js';
import { createSecondFactor } from '../../lib/second-factor.js';
import { writeWithEvents } from '../../lib/write.js';
import { rulesFor } from './policy.js';

/**
 * Otel kullanıcısının iki adımlı girişi (modül 71). Kurallar ortak çekirdekte (`lib/second-factor.js`); burada kullanıcının
 * tabloları, denetim izi ve otelin zorunluluk kuralı var.
 */

async function activeUser(client, userId) {
  const user = await client.user.findFirst({ where: { id: userId, isActive: true } });
  if (!user) throw new UnauthorizedError();
  return user;
}

async function recordChange(tx, stage, user, change, { before, after }) {
  const { hotelId } = user;
  await recordAudit(tx, { hotelId, entity: 'User', entityId: user.id, action: 'UPDATE', before, after });
  await stage('security.two_factor.changed', { hotelId, userId: user.id, change });
}

const factor = createSecondFactor({
  factorModel: 'userTwoFactor',
  codeModel: 'userRecoveryCode',
  ownerKey: 'userId',
  loadOwner: activeUser,
  lockEnabledAt: async (tx, userId) => (await tx.$queryRaw`SELECT "enabledAt" FROM "UserTwoFactor" WHERE "userId" = ${userId} FOR UPDATE`)[0],
  record: recordChange,
  unreadableMessage: 'İki adımlı giriş kaydınız bu sunucuda açılamıyor. Yöneticinizden iki adımlı girişinizi sıfırlamasını isteyin.',
});

export const startSetup = factor.startSetup;
export const confirmSetup = factor.confirmSetup;
export const regenerateRecoveryCodes = factor.regenerateRecoveryCodes;
export const twoFactorEnabled = factor.enabled;
export const twoFactorDetail = factor.detail;
export const verifySecondFactor = factor.verify;

/** Kişinin kendi isteğiyle kapatması; rolü için zorunluysa kapatılamaz (telefon değiştirmek için yeniden kurulur). */
export async function disableTwoFactor(userId) {
  await writeWithEvents(async (tx, stage) => {
    const user = await activeUser(tx, userId);
    if ((await rulesFor(tx, user)).required) {
      throw new ConflictError('Rolünüz için iki adımlı giriş zorunlu; kapatılamaz. Telefon değiştiriyorsanız yeniden kurun.', 'TWO_FACTOR_REQUIRED');
    }
    await factor.remove(tx, userId, { onlyEnabled: true, emptyMessage: 'İki adımlı giriş zaten kapalı' });
    await recordChange(tx, stage, user, 'DISABLED', { before: { twoFactor: 'enabled' }, after: { twoFactor: 'off' } });
  });
}

/**
 * İki adımlı girişi sıfırlar (telefon ve yedek kodlar kayboldu). Zorunlu roldeyse kurulum süresi baştan verilmez: kişi bir
 * sonraki girişte kurar.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<unknown>} stage
 * @param {{ id: string, hotelId: string }} user
 */
export async function resetTwoFactor(tx, stage, user, now = new Date()) {
  await factor.remove(tx, user.id, { emptyMessage: 'Bu kişide iki adımlı giriş kurulu değil' });
  await tx.$executeRaw`UPDATE "User" SET "twoFactorGraceUntil" = ${now.toISOString()}::timestamp WHERE "id" = ${user.id}`;
  await recordChange(tx, stage, user, 'RESET', { before: { twoFactor: 'enabled' }, after: { twoFactor: 'reset' } });
}
