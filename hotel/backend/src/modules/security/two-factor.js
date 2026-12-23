import { randomInt } from 'node:crypto';
import { RECOVERY_CODE_ALPHABET, RECOVERY_CODE_COUNT, RECOVERY_CODE_LENGTH, formatRecoveryCode, parseSecondFactor } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { AppError, ConflictError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { keyedDigest, openSecret, sealSecret } from '../../lib/secret-box.js';
import { matchTotpStep, newTotpSecret, totpUri } from '../../lib/totp.js';
import { writeWithEvents } from '../../lib/write.js';
import { rulesFor } from './policy.js';

/**
 * İki adımlı giriş (modül 71): kurulum, yedek kodlar, kodun doğrulanması.
 *
 * - Sır şifreli saklanır; kişiye yalnız kurulumda gösterilir. Kurulum uygulamadaki kodla onaylanmadan eski sır geçerli kalır
 *   (telefon değiştirirken yarıda bırakan kişi kapıda kalmaz).
 * - Aynı kod iki kez kullanılamaz: kabul edilen zaman dilimi tek SQL ile ilerletilir, eşzamanlı ikinci istek 0 satır günceller.
 * - Yedek kodların yalnız anahtarlı özeti durur; her biri bir kez kullanılır.
 */

/** Başlatılıp onaylanmayan kurulum bu kadar dakika geçerli. */
const PENDING_SETUP_MINUTES = 15;
const MINUTE_MS = 60_000;
const RECOVERY_CONTEXT = 'recovery-code:v1';

const recoveryHash = (code) => keyedDigest(code, RECOVERY_CONTEXT);

const newRecoveryCode = () => Array.from({ length: RECOVERY_CODE_LENGTH }, () => RECOVERY_CODE_ALPHABET[randomInt(RECOVERY_CODE_ALPHABET.length)]).join('');

/** @param {string} sealed */
function readSecret(sealed) {
  try {
    return openSecret(sealed);
  } catch (error) {
    if (error.code !== 'SECRET_UNREADABLE') throw error;
    throw new AppError('İki adımlı giriş kaydınız bu sunucuda açılamıyor. Yöneticinizden iki adımlı girişinizi sıfırlamasını isteyin.', { statusCode: 409, code: 'TWO_FACTOR_UNREADABLE' });
  }
}

async function activeUser(client, userId) {
  const user = await client.user.findFirst({ where: { id: userId, isActive: true } });
  if (!user) throw new UnauthorizedError();
  return user;
}

/** Eski yedek kodları siler, yenilerini yazar; kodlar yalnız burada düz metin döner. */
async function replaceRecoveryCodes(tx, userId) {
  const codes = new Set();
  while (codes.size < RECOVERY_CODE_COUNT) codes.add(newRecoveryCode());
  await tx.userRecoveryCode.deleteMany({ where: { userId } });
  await tx.userRecoveryCode.createMany({ data: [...codes].map((code) => ({ userId, codeHash: recoveryHash(code) })) });
  return [...codes].map(formatRecoveryCode);
}

async function recordChange(tx, stage, user, change, { hotelId = user.hotelId, before, after }) {
  await recordAudit(tx, { hotelId, entity: 'User', entityId: user.id, action: 'UPDATE', before, after });
  await stage('security.two_factor.changed', { hotelId, userId: user.id, change });
}

/**
 * Kurulumu başlatır (ilk kez ya da telefon değiştirirken). Sır yanıtla bir kez verilir; QR kod tarayıcıda çizilir.
 * @param {string} userId
 */
export async function startSetup(userId, now = new Date()) {
  const user = await activeUser(prisma, userId);
  const secret = newTotpSecret();
  const pending = { pendingSecret: sealSecret(secret), pendingAt: now };
  await prisma.userTwoFactor.upsert({ where: { userId }, create: { userId, ...pending }, update: pending });
  return { secret, uri: totpUri(secret, user.email), expiresInMinutes: PENDING_SETUP_MINUTES };
}

/**
 * Uygulamadaki kodla kurulumu onaylar; yedek kodları döner (bir daha gösterilmez).
 * @param {string} userId @param {string} code
 */
export async function confirmSetup(userId, code, now = new Date()) {
  const user = await activeUser(prisma, userId);
  const record = await prisma.userTwoFactor.findUnique({ where: { userId } });
  if (!record?.pendingSecret || record.pendingAt.getTime() < now.getTime() - PENDING_SETUP_MINUTES * MINUTE_MS) {
    throw new ConflictError('Kurulum süresi doldu; QR kodu yeniden açın', 'TWO_FACTOR_SETUP_EXPIRED');
  }
  const step = matchTotpStep(readSecret(record.pendingSecret), parseSecondFactor(code).code, now);
  if (step === null) throw new ValidationError('Kod tutmadı. Telefonunuzun saati otomatik ayarda mı, bakıp yeni kodu yazın', { field: 'code' });

  const replacing = Boolean(record.enabledAt);
  const recoveryCodes = await writeWithEvents(async (tx, stage) => {
    // Aynı kurulum iki sekmeden onaylanırsa yalnız biri geçer.
    const { count } = await tx.userTwoFactor.updateMany({
      where: { userId, pendingSecret: record.pendingSecret },
      data: { secret: record.pendingSecret, enabledAt: now, lastUsedStep: step, pendingSecret: null, pendingAt: null },
    });
    if (count === 0) throw new ConflictError('Kurulum başka bir pencerede tamamlandı', 'TWO_FACTOR_SETUP_EXPIRED');
    const codes = await replaceRecoveryCodes(tx, userId);
    await recordChange(tx, stage, user, replacing ? 'REPLACED' : 'ENABLED', { before: { twoFactor: replacing ? 'enabled' : 'off' }, after: { twoFactor: replacing ? 'replaced' : 'enabled' } });
    return codes;
  });
  return { recoveryCodes };
}

/** Kişinin kendi isteğiyle kapatması; rolü için zorunluysa kapatılamaz (telefon değiştirmek için yeniden kurulur). */
export async function disableTwoFactor(userId) {
  await writeWithEvents(async (tx, stage) => {
    const user = await activeUser(tx, userId);
    if ((await rulesFor(tx, user)).required) {
      throw new ConflictError('Rolünüz için iki adımlı giriş zorunlu; kapatılamaz. Telefon değiştiriyorsanız yeniden kurun.', 'TWO_FACTOR_REQUIRED');
    }
    const { count } = await tx.userTwoFactor.deleteMany({ where: { userId, enabledAt: { not: null } } });
    if (count === 0) throw new ConflictError('İki adımlı giriş zaten kapalı', 'TWO_FACTOR_OFF');
    await tx.userRecoveryCode.deleteMany({ where: { userId } });
    await recordChange(tx, stage, user, 'DISABLED', { before: { twoFactor: 'enabled' }, after: { twoFactor: 'off' } });
  });
}

/** Yeni yedek kodlar; eskiler geçersiz olur. @param {string} userId */
export async function regenerateRecoveryCodes(userId) {
  const recoveryCodes = await writeWithEvents(async (tx, stage) => {
    const user = await activeUser(tx, userId);
    // Satır kilidi: aynı anda iki istek iki ayrı kod takımı göstermesin (yalnız sonuncusu geçerli olurdu).
    const [record] = await tx.$queryRaw`SELECT "enabledAt" FROM "UserTwoFactor" WHERE "userId" = ${userId} FOR UPDATE`;
    if (!record?.enabledAt) throw new ConflictError('Önce iki adımlı girişi açın', 'TWO_FACTOR_OFF');
    const codes = await replaceRecoveryCodes(tx, userId);
    await recordChange(tx, stage, user, 'CODES_REGENERATED', { before: { recoveryCodes: 'old' }, after: { recoveryCodes: 'regenerated' } });
    return codes;
  });
  return { recoveryCodes };
}

/** @param {string} userId */
export async function twoFactorEnabled(userId) {
  const record = await prisma.userTwoFactor.findUnique({ where: { userId }, select: { enabledAt: true } });
  return Boolean(record?.enabledAt);
}

/** Ekran için ayrıntı. @param {string} userId */
export async function twoFactorDetail(userId) {
  const [record, recoveryCodesLeft] = await Promise.all([
    prisma.userTwoFactor.findUnique({ where: { userId }, select: { enabledAt: true } }),
    prisma.userRecoveryCode.count({ where: { userId, usedAt: null } }),
  ]);
  return { enabledAt: record?.enabledAt?.toISOString() ?? null, recoveryCodesLeft: record?.enabledAt ? recoveryCodesLeft : 0 };
}

/**
 * Girişin ikinci adımı: uygulamadaki kod ya da yedek kod. Doğruysa kod tüketilir.
 * @param {{ id: string, hotelId: string }} user
 * @param {string} input
 * @returns {Promise<boolean>}
 */
export async function verifySecondFactor(user, input, now = new Date()) {
  const parsed = parseSecondFactor(input);
  if (!parsed) return false;

  if (parsed.kind === 'recovery') {
    return writeWithEvents(async (tx, stage) => {
      const { count } = await tx.userRecoveryCode.updateMany({
        where: { userId: user.id, codeHash: recoveryHash(parsed.code), usedAt: null, user: { twoFactor: { is: { enabledAt: { not: null } } } } },
        data: { usedAt: now },
      });
      if (count === 0) return false;
      await recordChange(tx, stage, user, 'RECOVERY_CODE_USED', { before: { recoveryCode: 'unused' }, after: { recoveryCode: 'used' } });
      return true;
    });
  }

  const record = await prisma.userTwoFactor.findUnique({ where: { userId: user.id }, select: { secret: true, enabledAt: true } });
  if (!record?.enabledAt || !record.secret) return false;
  const step = matchTotpStep(readSecret(record.secret), parsed.code, now);
  if (step === null) return false;
  const { count } = await prisma.userTwoFactor.updateMany({
    where: { userId: user.id, secret: record.secret, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
    data: { lastUsedStep: step },
  });
  return count === 1;
}

/**
 * İki adımlı girişi sıfırlar (telefon ve yedek kodlar kayboldu). Zorunlu roldeyse kurulum süresi baştan verilmez: kişi bir
 * sonraki girişte kurar.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<unknown>} stage
 * @param {{ id: string, hotelId: string }} user
 */
export async function resetTwoFactor(tx, stage, user, now = new Date()) {
  const { count } = await tx.userTwoFactor.deleteMany({ where: { userId: user.id } });
  if (count === 0) throw new ConflictError('Bu kişide iki adımlı giriş kurulu değil', 'TWO_FACTOR_OFF');
  await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
  await tx.$executeRaw`UPDATE "User" SET "twoFactorGraceUntil" = ${now.toISOString()}::timestamp WHERE "id" = ${user.id}`;
  await recordChange(tx, stage, user, 'RESET', { before: { twoFactor: 'enabled' }, after: { twoFactor: 'reset' } });
}
