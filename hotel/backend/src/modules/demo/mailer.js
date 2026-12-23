import nodemailer from 'nodemailer';

/**
 * Platform e-postası (demo doğrulama, giriş bilgisi, süre hatırlatması, şifre yenileme bağlantısı). Otelin kendi SMTP'sinden
 * bağımsızdır: misafire değil, panele giren kişiye giden postalardır. `PLATFORM_SMTP_URL` (ör. `smtps://kullanici:parola@host:465`) ve
 * `PLATFORM_MAIL_FROM` ayarlı değilse posta GİTMEZ ve durum `NOT_CONFIGURED` döner; satış paneli bağlantıyı gösterir.
 */

/** @typedef {'SENT' | 'NOT_CONFIGURED' | 'FAILED'} MailStatus */

/** @type {null | ((message: { to: string, subject: string, text: string }) => Promise<MailStatus>)} */
let override = null;
let transport = null;
let transportUrl = null;

/** Testler gerçek SMTP yerine yakalayıcı koyar. @param {typeof override} sender */
export function setPlatformMailer(sender) {
  override = sender;
}

/** Posta gönderilebiliyor mu (sunucunun ayarı). */
export const platformMailConfigured = () => Boolean(override || (process.env.PLATFORM_SMTP_URL && process.env.PLATFORM_MAIL_FROM));

/**
 * @param {{ to: string, subject: string, text: string }} message
 * @param {{ error?: Function } | null} [logger]
 * @returns {Promise<MailStatus>}
 */
export async function sendPlatformMail(message, logger = null) {
  if (override) return override(message);
  const url = process.env.PLATFORM_SMTP_URL;
  const from = process.env.PLATFORM_MAIL_FROM;
  if (!url || !from) return 'NOT_CONFIGURED';
  try {
    if (!transport || transportUrl !== url) {
      transport?.close?.();
      transport = nodemailer.createTransport(url);
      transportUrl = url;
    }
    await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
    return 'SENT';
  } catch (error) {
    logger?.error?.({ err: error }, 'Platform e-postası gönderilemedi');
    return 'FAILED';
  }
}
