import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ForbiddenError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { DemoExpiredError, demoStateOf } from '../demo/guard.js';
import { ssoAllowed } from '../security/sso-settings.js';
import { exchangeCode } from './sso-providers.js';

/**
 * Kurumsal hesapla giriş (modül 71). Kişi panelde önceden açılmış olmalı; sağlayıcı yalnız kim olduğunu söyler, rol ve izin
 * panelden gelir. Eşleşme e-postayladır; ilk girişte sağlayıcının değişmeyen kimliği de sabitlenir.
 */

/** Hesap yok, pasif ya da otelde bu yöntem kapalı: kişiye hangisi olduğu söylenmez. */
export class SsoNotAllowedError extends ForbiddenError {
  /** @param {'GOOGLE' | 'MICROSOFT'} provider @param {string | null} email */
  constructor(provider, email) {
    super(
      `${email ?? 'Bu hesap'} ile girilemiyor. Otelinizde ${SSO_PROVIDER_LABELS[provider]} ile giriş açık olmayabilir ya da panelde bu e-postayla bir kullanıcı yoktur. Şifrenizle girin ya da yöneticinize sorun.`,
    );
    this.code = 'SSO_NOT_ALLOWED';
    this.details = { provider, email };
  }
}

/** E-posta aynı ama hesap başka: adres sonradan başka birine verilmiş olabilir. */
export class SsoAccountMismatchError extends ForbiddenError {
  /** @param {'GOOGLE' | 'MICROSOFT'} provider */
  constructor(provider) {
    super(`Bu kullanıcı daha önce başka bir ${SSO_PROVIDER_LABELS[provider]} hesabıyla girmiş. Yöneticiniz kullanıcının Güvenlik penceresinden eşleşmeyi kaldırsın, sonra yeniden deneyin.`);
    this.code = 'SSO_ACCOUNT_MISMATCH';
    this.details = { provider };
  }
}

/** @param {string[]} emails sağlayıcının verdiği sırayla */
async function findUser(emails) {
  const users = await prisma.user.findMany({ where: { email: { in: emails }, isActive: true } });
  return emails.map((email) => users.find((user) => user.email === email)).find(Boolean) ?? null;
}

/**
 * Hesabı kişiye bağlar ya da bağlı hesapla aynı olduğunu doğrular.
 * @param {import('@prisma/client').User} user @param {import('./sso-providers.js').SsoAccount} account
 * @returns {Promise<boolean>} false: kişi başka bir hesaba bağlı ya da bu hesap başka bir kişinin
 */
async function linkAccount(user, { provider, subject, emails }, now) {
  return writeWithEvents(async (tx) => {
    const { count } = await tx.userSsoIdentity.updateMany({ where: { userId: user.id, provider, subject }, data: { email: user.email, lastLoginAt: now } });
    if (count > 0) return true;
    // Aynı anda iki ilk giriş ya da başkasına bağlı hesap: satır eklenmez, karar aşağıda.
    const added = await tx.userSsoIdentity.createMany({ data: { userId: user.id, provider, subject, email: user.email, lastLoginAt: now }, skipDuplicates: true });
    if (added.count === 0) return Boolean(await tx.userSsoIdentity.findFirst({ where: { userId: user.id, provider, subject }, select: { id: true } }));
    await recordAudit(tx, { hotelId: user.hotelId, entity: 'User', entityId: user.id, action: 'UPDATE', before: { ssoAccount: null }, after: { ssoAccount: `${SSO_PROVIDER_LABELS[provider]}: ${emails[0]}` } });
    return true;
  });
}

/**
 * Sağlayıcıdan dönen kişiyi panelin kullanıcısına çevirir. İkinci adım ve oturum route'un işidir.
 * @param {{ provider: 'GOOGLE' | 'MICROSOFT', nonce: string, verifier: string }} flow @param {string} code
 * @param {{ info: Function, warn: Function, error: Function }} logger
 */
export async function completeSso(flow, code, logger) {
  const { provider } = flow;
  let account;
  try {
    account = await exchangeCode(flow, code);
  } catch (error) {
    // Kişiye kısa metin gider; yanlış sır gibi ayar hatası yalnız burada görünür.
    logger.warn({ provider, reason: error.reason }, 'Kurumsal hesapla giriş tamamlanamadı');
    throw error;
  }
  const user = await findUser(account.emails);
  if (!user || !(await ssoAllowed(prisma, user, account))) {
    logger.info({ provider, userId: user?.id ?? null, tenantId: account.tenantId, reason: user ? 'NOT_ENABLED' : 'NO_USER' }, 'Kurumsal hesapla giriş reddedildi');
    throw new SsoNotAllowedError(provider, account.emails[0] ?? null);
  }
  if ((await demoStateOf(user.hotelId)).expired) throw new DemoExpiredError();
  if (!(await linkAccount(user, account, new Date()))) {
    await writeWithEvents((_tx, stage) => stage('security.login.failed', { hotelId: user.hotelId, userId: user.id, step: 'SSO', failures: 1, locked: false }));
    throw new SsoAccountMismatchError(provider);
  }
  return user;
}
