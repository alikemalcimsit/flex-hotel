/**
 * Platform kullanıcısı (FlexAI ekibi) açar ya da şifresini sıfırlar (modül 72).
 *
 *   node --env-file-if-exists=../../.env scripts/create-platform-user.mjs ali@flexai.example "Ali Kemal"
 *   node --env-file-if-exists=../../.env scripts/create-platform-user.mjs ali@flexai.example --reset
 *
 * Şifre komut satırında VERİLMEZ (kabuk geçmişine düşer): `PLATFORM_USER_PASSWORD` ortam değişkeninden (otomasyon) ya da
 * yazarken ekrana basılmadan sorulur (iki kez). Şifre ne depoya ne log'a yazılır; yalnız bcrypt özeti saklanır.
 * Kendi kendine kayıt yoktur: platform kullanıcısı yalnız bu betikle açılır.
 */
import { createInterface } from 'node:readline';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const MIN_PASSWORD_LENGTH = 12;
const BCRYPT_COST = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Ekrana yazılanı göstermeden satır okur. @param {string} label */
function promptHidden(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new Error('Şifre için etkileşimli terminal yok; PLATFORM_USER_PASSWORD verin'));
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // readline yazılan karakterleri çıktıya basar; basmasını engelle (başlık hariç).
    rl._writeToOutput = (text) => {
      if (text.includes(label)) process.stdout.write(text);
    };
    rl.question(label, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function readPassword() {
  const fromEnv = process.env.PLATFORM_USER_PASSWORD;
  if (fromEnv) return fromEnv;
  const first = await promptHidden('Şifre: ');
  const second = await promptHidden('Şifre (tekrar): ');
  if (first !== second) throw new Error('Şifreler aynı değil');
  return first;
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const reset = process.argv.includes('--reset');
  const email = (args[0] ?? '').trim().toLowerCase();
  const name = (args[1] ?? '').trim() || email.split('@')[0];
  if (!EMAIL_PATTERN.test(email)) throw new Error('Kullanım: create-platform-user.mjs <e-posta> [ad] [--reset]');

  const password = await readPassword();
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı`);

  const prisma = new PrismaClient();
  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const existing = await prisma.platformUser.findFirst({ where: { email } });
    if (existing && !reset) throw new Error(`Bu e-posta zaten kayıtlı (şifreyi sıfırlamak için --reset): ${email}`);
    if (!existing && reset) throw new Error(`Sıfırlanacak kullanıcı yok: ${email}`);
    if (existing) {
      await prisma.platformUser.update({ where: { id: existing.id }, data: { passwordHash, isActive: true, failedLogins: 0, lockedUntil: null } });
      console.log(`Platform kullanıcısının şifresi sıfırlandı: ${email}`);
    } else {
      await prisma.platformUser.create({ data: { email, name, passwordHash } });
      console.log(`Platform kullanıcısı açıldı: ${email}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
