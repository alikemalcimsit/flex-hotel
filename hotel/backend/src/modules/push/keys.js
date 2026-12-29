import { prismaUnfiltered } from '../../db.js';
import { panelUrl } from '../../lib/panel-url.js';
import { openSecret, sealSecret } from '../../lib/secret-box.js';
import { createSigningKeys } from './web-push.js';

/**
 * Sunucunun bildirim imza anahtarı (modül 73). İlk ihtiyaçta kendisi üretir ve şifreli saklar: kurulumda elle anahtar girmek
 * gerekmez. `SETTINGS_SECRET_KEY` değiştiyse eski anahtar açılamaz; yenisi üretilir, telefonlar uygulama açılınca yeni anahtarla
 * kendiliğinden yeniden kaydolur.
 */

const KEY_NAME = 'web-push';

/** @type {{ publicKey: string, privateKey: string } | null} */
let cached = null;

/** @param {{ publicKey: string, sealedPrivateKey: string }} row */
function open(row) {
  try {
    return { publicKey: row.publicKey, privateKey: openSecret(row.sealedPrivateKey) };
  } catch (error) {
    // Şifreleme anahtarı sunucuda hiç yoksa yenisini üretmek de işe yaramaz.
    if (/** @type {{ code?: string }} */ (error).code === 'SECRET_KEY_MISSING') throw error;
    return null;
  }
}

const read = () => prismaUnfiltered.serverKey.findUnique({ where: { name: KEY_NAME }, select: { publicKey: true, sealedPrivateKey: true } });

async function loadOrCreate() {
  const existing = await read();
  const opened = existing && open(existing);
  if (opened) return opened;

  const fresh = createSigningKeys();
  const data = { publicKey: fresh.publicKey, sealedPrivateKey: sealSecret(fresh.privateKey) };
  // İki süreç aynı anda üretirse ilk yazan kazanır, ikisi de onu okur.
  if (existing) await prismaUnfiltered.serverKey.updateMany({ where: { name: KEY_NAME, publicKey: existing.publicKey }, data });
  else await prismaUnfiltered.serverKey.createMany({ data: [{ name: KEY_NAME, ...data }], skipDuplicates: true });
  return open(/** @type {any} */ (await read()));
}

/** @returns {Promise<{ publicKey: string, privateKey: string, subject: string }>} */
export async function pushSigner() {
  cached ??= await loadOrCreate();
  if (!cached) throw new Error('Bildirim imza anahtarı açılamadı');
  return { ...cached, subject: panelUrl() };
}

/** Testler için. */
export function clearPushSigner() {
  cached = null;
}
