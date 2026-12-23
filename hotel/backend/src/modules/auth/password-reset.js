import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { currentCorrelationId, runWithContext } from '@hotelos/core';
import { PASSWORD_IS_EMAIL_MESSAGE, PASSWORD_RESET_MAX_PER_HOUR, PASSWORD_RESET_TTL_MINUTES, passwordMatchesEmail } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { AppError, ConflictError, ValidationError } from '../../lib/errors.js';
import { clearAttempts, loginThrottleKey, passwordThrottleKey } from '../../lib/login-throttle.js';
import { closeSessions } from '../../lib/sessions.js';
import { writeWithEvents } from '../../lib/write.js';
import { platformMailConfigured, sendPlatformMail } from '../demo/mailer.js';
import { assertPasswordLength, rulesFor } from '../security/policy.js';
import { passwordResetDoneMail, resetLinkMail } from './password-reset-mail.js';
import { BCRYPT_ROUNDS } from './service.js';

/**
 * "Şifremi unuttum" (modül 71): kişi e-postasına gelen tek kullanımlık bağlantıyla yeni şifre belirler.
 *
 * Yanıt hesabın var olup olmadığını söylemez: aynı metin, aynı süre (asıl iş yanıttan sonra yapılır). Bağlantı yalnız şifreyi
 * değiştirir, oturum açmaz; iki adımlı giriş yerinde kalır ve telefon kodunun deneme sayacı sıfırlanmaz. E-postayı ele
 * geçiren biri böylece ikinci adımda durur.
 */

const TOKEN_BYTES = 32;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** 256 bit rastgele olduğu için tuzsuz özet yeterlidir. @param {string} token */
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export class ResetLinkInvalidError extends AppError {
  constructor() {
    super('Bu bağlantı geçersiz, kullanılmış ya da süresi dolmuş. Yeni bir bağlantı isteyin.', { statusCode: 410, code: 'RESET_LINK_INVALID' });
  }
}

/**
 * Posta gidemeyecekse "gönderdik" denmez. Bilgi sunucunun ayarıdır, hesaba bağlı değildir. Canlıda `PANEL_URL` de gerekir:
 * yoksa bağlantı geliştirici bilgisayarının adresiyle giderdi.
 */
export function assertResetMailAvailable() {
  const hasPanelUrl = Boolean(process.env.PANEL_URL) || process.env.NODE_ENV !== 'production';
  if (!platformMailConfigured() || !hasPanelUrl) {
    throw new ConflictError('Bu sunucuda e-posta gönderimi kapalı. Otelinizin yöneticisinden yeni şifre isteyin.', 'MAIL_NOT_CONFIGURED');
  }
}

/**
 * Bağlantı kaydı açar. Hesap yoksa, pasifse ya da son bir saatte yeterince bağlantı gittiyse null (posta kutusu doldurulamasın).
 * @param {string} email @param {Date} now
 */
async function issueToken(email, now) {
  const user = await prisma.user.findFirst({ where: { email, isActive: true }, select: { id: true, hotelId: true, email: true, name: true, locale: true } });
  if (!user) return null;
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  return writeWithEvents(async (tx, stage) => {
    // Aynı anda gelen istekler sıraya girsin: sınır aşılmasın.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR NO KEY UPDATE`;
    const recent = await tx.passwordReset.count({ where: { userId: user.id, createdAt: { gt: new Date(now.getTime() - HOUR_MS) } } });
    if (recent >= PASSWORD_RESET_MAX_PER_HOUR) return null;
    const { id } = await tx.passwordReset.create({
      data: { userId: user.id, email: user.email, tokenHash: hashToken(token), createdAt: now, expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * MINUTE_MS) },
      select: { id: true },
    });
    await stage('security.password.reset', { hotelId: user.hotelId, userId: user.id, step: 'REQUESTED' });
    return { id, user, token };
  });
}

/**
 * Hesap varsa bağlantıyı gönderir. Uç bunu BEKLEMEZ; sonuç kişiye söylenmez.
 * @param {string} email @param {{ error: Function }} logger @param {Date} [now]
 */
export async function sendResetLink(email, logger, now = new Date()) {
  const issued = await issueToken(email, now);
  if (!issued) return;
  const status = await sendPlatformMail(resetLinkMail(issued.user, issued.token), logger);
  // Gitmeyen posta saatlik hakkı yemesin: kişi hemen yeniden deneyebilir.
  if (status !== 'SENT') await prisma.passwordReset.deleteMany({ where: { id: issued.id } });
}

/**
 * Geçerli bağlantının sahibi. Bağlantı gönderildikten sonra kişinin e-postası ya da şifresi değiştiyse, hesap kapandıysa bağlantı
 * ölür: eski posta kutusunda duran bağlantı işe yaramasın.
 * @param {string} token @param {Date} now
 */
async function findReset(token, now) {
  const row = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  const isUsable =
    row &&
    !row.usedAt &&
    row.expiresAt > now &&
    row.user.isActive &&
    !row.user.deletedAt &&
    row.user.email === row.email &&
    !(row.user.passwordChangedAt && row.user.passwordChangedAt >= row.createdAt);
  if (!isUsable) throw new ResetLinkInvalidError();
  return { id: row.id, user: row.user };
}

/** Ekran açılınca: bağlantı sağlam mı, kimin hesabı, en kısa şifre kaç karakter. @param {string} token @param {Date} [now] */
export async function checkResetLink(token, now = new Date()) {
  const { user } = await findReset(token, now);
  return { email: user.email, minPasswordLength: (await rulesFor(prisma, user)).minPasswordLength };
}

/**
 * Yeni şifreyi yazar, bağlantıyı tüketir, kişinin bütün oturumlarını kapatır ve şifre kilidini açar.
 * @param {{ token: string, password: string }} input @param {{ error: Function }} logger @param {Date} [now]
 */
export async function completeReset({ token, password }, logger, now = new Date()) {
  const { id, user } = await findReset(token, now);
  if (passwordMatchesEmail(password, user.email)) throw new ValidationError(PASSWORD_IS_EMAIL_MESSAGE, { field: 'password' });
  assertPasswordLength((await rulesFor(prisma, user)).minPasswordLength, password);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  // Oturum yok; denetim izinde işlemi yapan, bağlantının sahibidir.
  await runWithContext({ correlationId: currentCorrelationId(), actor: user.email }, () =>
    writeWithEvents(async (tx, stage, afterCommit) => {
      const used = await tx.passwordReset.updateMany({ where: { id, usedAt: null }, data: { usedAt: now } });
      if (used.count === 0) throw new ResetLinkInvalidError();
      // Bağlantıya bakıldığından beri şifre ya da e-posta değiştiyse yeni değer ezilmesin.
      const changed = await tx.user.updateMany({
        where: { id: user.id, isActive: true, email: user.email, passwordHash: user.passwordHash },
        data: { passwordHash, passwordChangedAt: now },
      });
      if (changed.count === 0) throw new ResetLinkInvalidError();
      await closeSessions(tx, stage, afterCommit, { userId: user.id, hotelId: user.hotelId, reason: 'PASSWORD_CHANGED', by: user.email });
      await recordAudit(tx, { hotelId: user.hotelId, entity: 'User', entityId: user.id, action: 'UPDATE', before: { passwordReset: false }, after: { passwordReset: true } });
      await stage('security.password.reset', { hotelId: user.hotelId, userId: user.id, step: 'COMPLETED' });
    }),
  );
  await clearAttempts(loginThrottleKey(user.email), passwordThrottleKey(user.id));
  // Haber postası yanıtı bekletmez; gitmezse şifre yine değişmiştir (hata günlüğe düşer).
  void sendPlatformMail(passwordResetDoneMail(user), logger);
  return { email: user.email };
}
