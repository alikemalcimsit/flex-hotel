import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { TWO_FACTOR_CODE_LENGTH } from '@hotelos/hotel-contracts';

/**
 * Zamana bağlı tek kullanımlık kod (TOTP, RFC 6238) — modül 71.
 *
 * Google Authenticator, Microsoft Authenticator, 1Password gibi uygulamaların hepsinin desteklediği ortak ayar kullanılır:
 * HMAC-SHA1, 6 hane, 30 saniye. SHA-1 burada imza değil HMAC içindedir; bilinen çakışma saldırıları bunu etkilemez.
 * Saf fonksiyonlardır; sırrın saklanması ve kodun ikinci kez kullanılmaması `modules/security/two-factor.js`'in işidir.
 */

export const TOTP_STEP_SECONDS = 30;
/** Telefon ile sunucu saati arasındaki kabul edilen sapma: bir önceki ve bir sonraki kod da geçerli. */
export const TOTP_WINDOW = 1;
/** Uygulamada görünen sağlayıcı adı. */
export const TOTP_ISSUER = 'FlexHotel';

const SECRET_BYTES = 20;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** @param {Buffer} buffer @returns {string} dolgusuz base32 */
export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

/** @param {string} text @returns {Buffer} */
export function base32Decode(text) {
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Geçersiz base32 karakteri');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(bytes);
}

/** Yeni sır (160 bit), base32. */
export const newTotpSecret = () => base32Encode(randomBytes(SECRET_BYTES));

/** @param {Date} now @returns {number} 30 saniyelik dilimin sırası */
export const totpStep = (now) => Math.floor(now.getTime() / 1000 / TOTP_STEP_SECONDS);

/**
 * Bir zaman diliminin kodu.
 * @param {string} secret base32
 * @param {number} step
 */
export function totpCode(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** TWO_FACTOR_CODE_LENGTH;
  return String(number).padStart(TWO_FACTOR_CODE_LENGTH, '0');
}

/**
 * Kodun ait olduğu zaman dilimi; hiçbir kabul edilen dilime uymuyorsa null. Bütün dilimler her seferinde denenir
 * (karşılaştırma süresi hangi dilimin tuttuğunu söylemesin).
 * @param {string} secret @param {string} code @param {Date} [now]
 * @returns {number | null}
 */
export function matchTotpStep(secret, code, now = new Date()) {
  const current = totpStep(now);
  const given = Buffer.from(String(code));
  let matched = null;
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step += 1) {
    const expected = Buffer.from(totpCode(secret, step));
    if (given.length === expected.length && timingSafeEqual(given, expected)) matched = step;
  }
  return matched;
}

/** Doğrulama uygulamasının okuduğu adres (QR kod bunu taşır). @param {string} secret @param {string} account e-posta */
export function totpUri(secret, account) {
  const label = `${encodeURIComponent(TOTP_ISSUER)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(TOTP_ISSUER)}&algorithm=SHA1&digits=${TWO_FACTOR_CODE_LENGTH}&period=${TOTP_STEP_SECONDS}`;
}
