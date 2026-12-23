/**
 * Kapıda kalan yönetici için (modül 71): telefonunu VE yedek kodlarını kaybeden kişinin iki adımlı girişini sunucudan kaldırır.
 *
 *   node --env-file-if-exists=../../.env scripts/reset-two-factor.mjs yonetici@otel.example
 *
 * Yalnız oteldeki TEK yönetici kapıda kaldığında gerekir; başka bir yönetici varsa bunu Ayarlar → Kullanıcılar → Güvenlik'ten
 * o yapar. Çalıştırmadan önce isteyenin gerçekten o kişi olduğunu bilinen bir telefondan arayarak doğrulayın. Şifreye
 * dokunmaz; açık oturumlar kapanır, giriş kilidi açılır, denetim izi kalır. Kişi şifresiyle girip yeniden kurar.
 */
import { runWithContext } from '@hotelos/core';
import { prisma } from '../src/db.js';
import { resetTwoFactorByEmail } from '../src/modules/users/security.js';

const ACTOR = 'sunucu · reset-two-factor';

try {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!email) throw new Error('Kullanım: reset-two-factor.mjs <e-posta>');
  const { name, closed } = await runWithContext({ actor: ACTOR }, () => resetTwoFactorByEmail(email, ACTOR));
  console.log(`İki adımlı giriş sıfırlandı: ${name} (${email}), kapanan oturum: ${closed}. Şifresiyle girip yeniden kurabilir.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
