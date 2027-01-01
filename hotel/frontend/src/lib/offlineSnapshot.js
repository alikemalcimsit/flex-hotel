/**
 * Çevrimdışı ön büro (modül 70): sunucudan 5 dakikada bir alınan "acil durum anlık görüntüsü" tarayıcıda ŞİFRELİ
 * saklanır. Anahtar oturum açıkken tarayıcıda üretilir, dışarı alınamaz (WebCrypto, `extractable: false`) ve yalnız bu
 * tarayıcının IndexedDB'sinde durur; çıkışta anahtar ve görüntüler silinir. Görüntü 24 saat sonra açılmaz ve silinir.
 */

export const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;
export const SNAPSHOT_REFRESH_MS = 5 * 60 * 1000;

const DB_NAME = 'hotelos-offline';
const STORE_NAME = 'kv';
const KEY_ENTRY = 'key';
const IV_BYTES = 12;
const snapshotEntry = (hotelId) => `snapshot:${hotelId}`;

/** @returns {Promise<CryptoKey>} */
export function createSessionKey() {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** @param {CryptoKey} key @param {unknown} data */
export async function sealSnapshot(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  return { iv, data: new Uint8Array(cipher) };
}

/** @param {CryptoKey} key @param {{ iv: Uint8Array, data: Uint8Array }} sealed */
export async function openSnapshot(key, sealed) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.data);
  return JSON.parse(new TextDecoder().decode(plain));
}

/**
 * Anahtar / değer arka ucu: `get`, `put`, `remove`, `names`, `clear`. Tarayıcıda IndexedDB (CryptoKey nesnesi olduğu gibi
 * saklanır), testte bellek.
 * @typedef {{ get: (name: string) => Promise<any>, put: (name: string, value: any) => Promise<void>, remove: (name: string) => Promise<void>, names: () => Promise<string[]>, clear: () => Promise<void> }} SnapshotBackend
 */

/** @returns {SnapshotBackend} */
export function createMemoryBackend() {
  const entries = new Map();
  return {
    get: async (name) => entries.get(name),
    put: async (name, value) => {
      entries.set(name, value);
    },
    remove: async (name) => {
      entries.delete(name);
    },
    names: async () => [...entries.keys()],
    clear: async () => {
      entries.clear();
    },
  };
}

/** @param {string} [dbName] @returns {SnapshotBackend} */
export function createIndexedDbBackend(dbName = DB_NAME) {
  let opening = null;
  const open = () => {
    opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        // Bir sonraki deneme yeniden açsın.
        opening = null;
        reject(request.error);
      };
    });
    return opening;
  };
  const run = async (mode, action) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  };
  return {
    get: (name) => run('readonly', (store) => store.get(name)),
    put: (name, value) => run('readwrite', (store) => store.put(value, name)).then(() => undefined),
    remove: (name) => run('readwrite', (store) => store.delete(name)).then(() => undefined),
    names: () => run('readonly', (store) => store.getAllKeys()),
    clear: () => run('readwrite', (store) => store.clear()).then(() => undefined),
  };
}

/**
 * @param {SnapshotBackend} backend
 */
export function createSnapshotStore(backend) {
  const sessionKey = async () => {
    const existing = await backend.get(KEY_ENTRY);
    if (existing) return existing;
    const key = await createSessionKey();
    await backend.put(KEY_ENTRY, key);
    return key;
  };

  return {
    /**
     * @param {{ userId: string, hotelId: string }} owner
     * @param {unknown} data
     * @param {Date} [now]
     */
    async save(owner, data, now = new Date()) {
      const sealed = await sealSnapshot(await sessionKey(), data);
      await backend.put(snapshotEntry(owner.hotelId), { ...sealed, userId: owner.userId, savedAt: now.toISOString() });
    },

    /**
     * @param {{ userId: string, hotelId: string }} owner
     * @param {Date} [now]
     * @returns {Promise<{ savedAt: string, data: any } | null>}
     */
    async load(owner, now = new Date()) {
      const name = snapshotEntry(owner.hotelId);
      const entry = await backend.get(name);
      if (!entry || entry.userId !== owner.userId) return null;
      if (now.getTime() - new Date(entry.savedAt).getTime() > SNAPSHOT_TTL_MS) {
        await backend.remove(name);
        return null;
      }
      const key = await backend.get(KEY_ENTRY);
      try {
        if (!key) throw new Error('anahtar yok');
        return { savedAt: entry.savedAt, data: await openSnapshot(key, entry) };
      } catch {
        // Anahtar değişmiş (çıkış / yeni oturum) ya da kayıt bozuk: işe yaramaz, silinir.
        await backend.remove(name);
        return null;
      }
    },

    /** Çıkışta: anahtar ve bütün görüntüler. */
    clear: () => backend.clear(),
  };
}

/** Tarayıcının deposu (IndexedDB yoksa — özel pencere, eski tarayıcı — `null`: özellik kapalı). */
export const offlineSnapshots = typeof indexedDB === 'undefined' ? null : createSnapshotStore(createIndexedDbBackend());
