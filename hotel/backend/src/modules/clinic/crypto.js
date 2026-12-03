import { openSecret, sealSecret } from '../../lib/secret-box.js';

/**
 * Klinik verinin (KVKK özel nitelikli kişisel veri) şifrelenmesi: alanlar JSON olarak `secret-box` (AES-256-GCM,
 * anahtar sunucu ortamında `SETTINGS_SECRET_KEY`) ile mühürlenir. Veritabanında düz metin yoktur; yedek ya da SQL
 * sızıntısı tanı ve notları açmaz. Anahtar yoksa klinik veri yazılamaz / okunamaz (503 `SECRET_KEY_MISSING`).
 *
 * Mühürde alan adları da şifrelidir; boş alanlar yazılmaz.
 */

/** Hastanın klinik bilgisinin alanları. */
export const CLINICAL_FIELDS = Object.freeze(['bloodType', 'allergies', 'medications', 'chronicConditions', 'notes']);
/** Muayene notunun alanları. */
export const NOTE_FIELDS = Object.freeze(['complaint', 'findings', 'diagnosis', 'icdCode', 'treatment']);

/**
 * @param {Record<string, unknown>} input @param {readonly string[]} fields
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | null} mühür (hiç alan doluysa)
 */
export function sealFields(input, fields, env = process.env) {
  const kept = Object.fromEntries(fields.filter((field) => input[field] !== null && input[field] !== undefined && input[field] !== '').map((field) => [field, String(input[field])]));
  if (Object.keys(kept).length === 0) return null;
  return sealSecret(JSON.stringify(kept), env);
}

/**
 * @param {string | null | undefined} sealed @param {readonly string[]} fields @param {NodeJS.ProcessEnv} [env]
 * @returns {Record<string, string | null>}
 */
export function openFields(sealed, fields, env = process.env) {
  const data = sealed ? JSON.parse(openSecret(sealed, env)) : {};
  return Object.fromEntries(fields.map((field) => [field, typeof data[field] === 'string' ? data[field] : null]));
}
