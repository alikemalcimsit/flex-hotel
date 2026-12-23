import { PASSWORD_RESET_TTL_MINUTES } from '@hotelos/hotel-contracts';
import { panelUrl } from '../../lib/panel-url.js';

/**
 * "Şifremi unuttum" postaları (modül 71): bağlantı ve "şifreniz yenilendi" haberi. Kişinin panel dilinde yazılır.
 */

/** @typedef {{ name: string, email: string, locale?: string | null }} Recipient */

/** Belirteç adresin `#` parçasındadır: sunucuya, yönlendirme başlığına ve ara sunucu günlüğüne gitmez. @param {string} token */
export const resetUrl = (token) => `${panelUrl()}/sifre-yenile#token=${token}`;

const TEXTS = Object.freeze({
  tr: {
    link: (name, url) => ({
      subject: 'FlexHotel şifrenizi yenileyin',
      text: `Merhaba ${name},\n\nFlexHotel şifrenizi unuttuğunuzu söylediniz. Yeni şifrenizi bu bağlantıdan belirleyin:\n\n${url}\n\nBağlantı ${PASSWORD_RESET_TTL_MINUTES} dakika geçerlidir ve bir kez çalışır.\n\nBunu siz istemediyseniz bir şey yapmanıza gerek yok: şifreniz değişmedi. Bağlantıyı kimseyle paylaşmayın.\n\nFlexHotel`,
    }),
    changed: (name) => ({
      subject: 'FlexHotel şifreniz yenilendi',
      text: `Merhaba ${name},\n\nFlexHotel şifreniz az önce e-postanıza gelen bağlantıyla yenilendi. Açık oturumlarınız kapatıldı; yeni şifrenizle girebilirsiniz.\n\nBunu siz yapmadıysanız e-posta hesabınıza başkası girmiş olabilir: e-posta şifrenizi hemen değiştirin ve otelinizin yöneticisine haber verin.\n\nFlexHotel`,
    }),
  },
  en: {
    link: (name, url) => ({
      subject: 'Reset your FlexHotel password',
      text: `Hello ${name},\n\nYou told us you forgot your FlexHotel password. Choose a new one here:\n\n${url}\n\nThe link is valid for ${PASSWORD_RESET_TTL_MINUTES} minutes and works once.\n\nIf you didn't ask for this, there is nothing to do: your password has not changed. Don't share the link with anyone.\n\nFlexHotel`,
    }),
    changed: (name) => ({
      subject: 'Your FlexHotel password was reset',
      text: `Hello ${name},\n\nYour FlexHotel password was just reset with a link sent to your email. Your open sessions were closed; you can sign in with the new password.\n\nIf this wasn't you, someone may have access to your email: change your email password right away and tell your hotel's administrator.\n\nFlexHotel`,
    }),
  },
});

const textsFor = (locale) => TEXTS[locale] ?? TEXTS.tr;

/** @param {Recipient} user @param {string} token */
export const resetLinkMail = (user, token) => ({ to: user.email, ...textsFor(user.locale).link(user.name, resetUrl(token)) });

/** @param {Recipient} user */
export const passwordResetDoneMail = (user) => ({ to: user.email, ...textsFor(user.locale).changed(user.name) });
