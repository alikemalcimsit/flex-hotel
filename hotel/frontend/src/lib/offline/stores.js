import { createIndexedDbBackend, createSessionKey, openSnapshot, sealSnapshot } from '../offlineSnapshot.js';

/**
 * Telefonda duran veri (modül 73): son görülen bilgiler ve gönderilmeyi bekleyen işler. İkisi de çevrimdışı ön büro (modül 70)
 * gibi şifreli saklanır; anahtar bu tarayıcıda üretilir, dışarı alınamaz.
 */

const KEY_ENTRY = 'key';

/** @param {import('../offlineSnapshot.js').SnapshotBackend} backend */
export function createSealedStore(backend) {
  const sessionKey = async () => {
    const existing = await backend.get(KEY_ENTRY);
    if (existing) return existing;
    const key = await createSessionKey();
    await backend.put(KEY_ENTRY, key);
    return key;
  };
  return {
    /** Kayıt yoksa ya da okunamıyorsa (anahtar değişmiş, bozuk) `null`. @param {string} name @returns {Promise<any>} */
    async read(name) {
      const sealed = await backend.get(name);
      const key = await backend.get(KEY_ENTRY);
      if (!sealed || !key) return null;
      return openSnapshot(key, sealed).catch(() => null);
    },
    /** @param {string} name @param {unknown} data */
    async write(name, data) {
      await backend.put(name, await sealSnapshot(await sessionKey(), data));
    },
    remove: (name) => backend.remove(name),
    names: async () => (await backend.names()).filter((name) => name !== KEY_ENTRY),
    clear: () => backend.clear(),
  };
}

/** Şifreleme ve sekmeler arası kilit yalnız güvenli bağlantıda (https) var; özel pencerede depo kapalı olabilir. */
const isSupported = typeof indexedDB !== 'undefined' && Boolean(globalThis.crypto?.subtle && globalThis.navigator?.locks);

/** Sekmeler arası sıra. @template T @param {string} name @param {() => Promise<T>} work @returns {Promise<T>} */
export const tabLock = (name, work) => navigator.locks.request(name, work);

/** Son görülen bilgiler; çıkışta silinir. */
export const cacheStore = isSupported ? createSealedStore(createIndexedDbBackend('hotelos-cache')) : null;
/** Gönderilmeyi bekleyen işler. */
export const workStore = isSupported ? createSealedStore(createIndexedDbBackend('hotelos-work')) : null;
