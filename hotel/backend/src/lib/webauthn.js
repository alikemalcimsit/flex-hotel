import { createHash, createPublicKey, verify } from 'node:crypto';

/**
 * Yüz / parmak iziyle girişin imza denetimi (WebAuthn Level 2, §7.1 ve §7.2). Saf: veritabanı ve ağ bilmez.
 *
 * Cihazın markası ve modeli kanıtlatılmaz (`attestation: none`): kayıt zaten şifresini doğrulamış kişinin oturumunda yapılır, anahtarı
 * kimin ürettiği değil kimin elinde olduğu önemlidir. Açık anahtarı tarayıcı SPKI olarak verir (`getPublicKey()`), bu yüzden CBOR
 * okunmaz.
 */

/** Kabul edilen imzalar (COSE): ES256 (Apple, Google), EdDSA, RS256 (eski Windows Hello). */
export const PASSKEY_ALGORITHMS = Object.freeze([-7, -8, -257]);
const MIN_RSA_BITS = 2048;

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_BACKED_UP = 0x10;
const FLAG_HAS_CREDENTIAL = 0x40;

/** authenticatorData: alan adının özeti (32) + bayraklar (1) + imza sayacı (4) + [cihaz türü (16) + kimlik uzunluğu (2) + kimlik + anahtar]. */
const FLAGS_AT = 32;
const COUNT_AT = 33;
const HEADER_LENGTH = 37;
const CREDENTIAL_LENGTH_AT = 53;
const CREDENTIAL_AT = 55;

export class WebAuthnError extends Error {}

const sha256 = (value) => createHash('sha256').update(value).digest();
const bytes = (value) => Buffer.from(value, 'base64url');

/** @param {string} encoded @param {{ type: string, challenge: string, origins: readonly string[] }} expected */
function checkClientData(encoded, { type, challenge, origins }) {
  let data;
  try {
    data = JSON.parse(bytes(encoded).toString('utf8'));
  } catch {
    throw new WebAuthnError('clientData okunamadı');
  }
  if (data?.type !== type) throw new WebAuthnError('işlem türü farklı');
  if (data.challenge !== challenge) throw new WebAuthnError('soru farklı');
  if (!origins.includes(data.origin)) throw new WebAuthnError(`sayfa adresi farklı: ${String(data.origin).slice(0, 100)}`);
  if (data.crossOrigin === true) throw new WebAuthnError('sayfa başka bir sitenin içinde açılmış');
}

/** @param {Buffer} data @param {string} rpId */
function readAuthenticatorData(data, rpId) {
  if (data.length < HEADER_LENGTH) throw new WebAuthnError('cihaz verisi kısa');
  if (!data.subarray(0, FLAGS_AT).equals(sha256(rpId))) throw new WebAuthnError('alan adı farklı');
  const flags = data[FLAGS_AT];
  if (!(flags & FLAG_USER_PRESENT) || !(flags & FLAG_USER_VERIFIED)) throw new WebAuthnError('cihaz kişiyi doğrulamamış');
  return { signCount: data.readUInt32BE(COUNT_AT), isSynced: Boolean(flags & FLAG_BACKED_UP), hasCredential: Boolean(flags & FLAG_HAS_CREDENTIAL) };
}

/** Yalnız beklenen türde ve boyda anahtar. @param {Buffer} der */
function readPublicKey(der) {
  let key;
  try {
    key = createPublicKey({ key: der, format: 'der', type: 'spki' });
  } catch {
    throw new WebAuthnError('açık anahtar okunamadı');
  }
  const { asymmetricKeyType: type, asymmetricKeyDetails: details } = key;
  const isAccepted = (type === 'ec' && details?.namedCurve === 'prime256v1') || type === 'ed25519' || (type === 'rsa' && (details?.modulusLength ?? 0) >= MIN_RSA_BITS);
  if (!isAccepted) throw new WebAuthnError(`anahtar türü kabul edilmiyor: ${type}`);
  return key;
}

/**
 * Yeni cihaz kaydı.
 * @param {{ id: string, clientDataJSON: string, authenticatorData: string, publicKey: string }} credential
 * @param {{ challenge: string, origins: readonly string[], rpId: string }} expected
 */
export function verifyRegistration(credential, expected) {
  checkClientData(credential.clientDataJSON, { ...expected, type: 'webauthn.create' });
  const data = bytes(credential.authenticatorData);
  const { signCount, isSynced, hasCredential } = readAuthenticatorData(data, expected.rpId);
  if (!hasCredential || data.length < CREDENTIAL_AT) throw new WebAuthnError('cihaz anahtar göndermemiş');
  const credentialId = data.subarray(CREDENTIAL_AT, CREDENTIAL_AT + data.readUInt16BE(CREDENTIAL_LENGTH_AT));
  if (credentialId.length === 0 || credentialId.toString('base64url') !== credential.id) throw new WebAuthnError('anahtar kimliği farklı');
  const publicKey = bytes(credential.publicKey);
  readPublicKey(publicKey);
  return { credentialId: credential.id, publicKey, signCount, isSynced };
}

/**
 * Cihazın imzası.
 * @param {{ clientDataJSON: string, authenticatorData: string, signature: string }} credential
 * @param {{ challenge: string, origins: readonly string[], rpId: string, publicKey: Uint8Array }} expected
 */
export function verifyAssertion(credential, { publicKey, ...expected }) {
  checkClientData(credential.clientDataJSON, { ...expected, type: 'webauthn.get' });
  const data = bytes(credential.authenticatorData);
  const { signCount, isSynced } = readAuthenticatorData(data, expected.rpId);
  const key = readPublicKey(Buffer.from(publicKey));
  const signed = Buffer.concat([data, sha256(bytes(credential.clientDataJSON))]);
  let isValid = false;
  try {
    isValid = verify(key.asymmetricKeyType === 'ed25519' ? null : 'sha256', signed, key, bytes(credential.signature));
  } catch {
    // Biçimi bozuk imza: geçersiz sayılır.
  }
  if (!isValid) throw new WebAuthnError('imza geçersiz');
  return { signCount, isSynced };
}
