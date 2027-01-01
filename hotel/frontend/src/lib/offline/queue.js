import { OFFLINE_MAX_AGE_MS } from '@hotelos/hotel-contracts';

/**
 * Gönderilmeyi bekleyen işlerin sırası (modül 73). Tarayıcıya bağlı değildir: depo, kilit ve gönderim dışarıdan verilir.
 *
 * - İşler yapıldığı sırayla gider. Bir iş geri çevrilirse aynı kaydın (aynı görevin) sonraki işleri bekler, ötekiler gider.
 * - Aynı kayda art arda yapılan işlerde sonraki iş, öncekinin ürettiği sürümle gönderilir.
 * - Bağlantı koparsa sıra durur; iş numarası sayesinde yeniden göndermek zararsızdır.
 * - Geri çevrilen iş kendiliğinden silinmez: ne olacağına kişi karar verir.
 *
 * @typedef {{ userId: string, hotelId: string }} Owner
 * `version`: kaydın şimdiki sürümü (biliniyorsa); `canRetry`: kişi isterse yeniden gönderilebilir mi, yoksa yalnız kaldırılır mı.
 * @typedef {{ code: string, message: string, version: string | null, canRetry: boolean }} Problem
 * @typedef {{
 *   requestId: string, action: string, entityId: string, title: string, body: Record<string, any>, at: number,
 *   problem: Problem | null, attempts: number, isForced: boolean,
 * }} WorkItem
 */

const CHANGE_LOCK = 'hotelos.work.change';
const SEND_LOCK = 'hotelos.work.send';
const PREFIX = 'work:';
/** Sunucu hatası veren iş bu kadar denemeden sonra sırayı tıkamaz, kişiye gösterilir. */
export const MAX_ATTEMPTS = 5;
/** Sırada en çok bu kadar iş durur. */
export const MAX_ITEMS = 500;
/** Bu cihazda artık girmeyen kişinin bekleyen işi bu kadar durur. */
export const ABANDONED_AFTER_MS = 7 * 24 * 60 * 60_000;

/** İşin kendisiyle ilgisi olmayan geri çevirmeler: oturum yenilenince ya da kilit açılınca geçer. */
const WAIT_CODES = Object.freeze(['NETWORK', 'TIMEOUT', 'UNAUTHORIZED', 'SESSION_LOCKED', 'REQUEST_IN_PROGRESS', 'TWO_FACTOR_SETUP_REQUIRED']);
const WAIT_STATUSES = Object.freeze([401, 408, 423, 429, 502, 503, 504]);

/** @param {any} error */
export const isWorthWaiting = (error) => WAIT_CODES.includes(error?.code) || WAIT_STATUSES.includes(error?.status);

const nameOf = ({ userId, hotelId }) => `${PREFIX}${userId}:${hotelId}`;

const namesOf = async (store, userId) => (await store.names()).filter((/** @type {string} */ name) => name.startsWith(`${PREFIX}${userId}:`));

/** @param {WorkItem} item @param {string} version */
const withVersion = (item, version) => (item.body.expectedUpdatedAt === undefined ? item : { ...item, body: { ...item.body, expectedUpdatedAt: version } });

/**
 * @param {{
 *   store: { read: (name: string) => Promise<any>, write: (name: string, data: unknown) => Promise<void>, remove: (name: string) => Promise<void>, names: () => Promise<string[]> },
 *   lock: <T>(name: string, work: () => Promise<T>) => Promise<T>,
 *   send: (item: WorkItem) => Promise<{ updatedAt?: string } | null>,
 *   isCurrent?: (owner: Owner) => boolean,
 *   onChange?: () => void | Promise<void>,
 *   onSettled?: (item: WorkItem, outcome: { data?: any, error?: any }) => void,
 *   now?: () => number,
 * }} deps
 */
export function createWorkQueue({ store, lock, send, isCurrent = () => true, onChange = () => {}, onSettled = () => {}, now = Date.now }) {
  /**
   * Az önce gönderdiğimiz işlerle eskiyen sürümler ve son sürüm: ekran tazelenmeden yapılan sonraki iş eski sürümle takılmasın.
   * @type {Map<string, { old: Set<string>, last: string }>}
   */
  const versions = new Map();
  /** @param {string} entityId @param {string} from @param {string} to */
  const noteVersion = (entityId, from, to) => versions.set(entityId, { old: new Set([...(versions.get(entityId)?.old ?? []), from]), last: to });
  /** @type {Promise<void> | null} */
  let running = null;
  /** @type {Owner | null} sırası gönderilecek kişi */
  let wanted = null;

  /** @param {Owner} owner @returns {Promise<WorkItem[]>} */
  const list = async (owner) => (await store.read(nameOf(owner))) ?? [];

  /** @param {Owner} owner @param {(items: WorkItem[]) => WorkItem[]} update */
  const change = async (owner, update) => {
    await lock(CHANGE_LOCK, async () => {
      const next = update(await list(owner));
      if (next.length > 0) await store.write(nameOf(owner), next);
      else await store.remove(nameOf(owner));
    });
    await onChange();
  };

  /** Sıradaki iş: kaydının daha önceki işi takılmamış, en eski iş. @param {WorkItem[]} items */
  const nextOf = (items) => {
    const stuck = new Set();
    for (const item of items) {
      if (item.problem) stuck.add(item.entityId);
      else if (!stuck.has(item.entityId)) return item;
    }
    return null;
  };

  /** @param {Owner} owner @param {WorkItem} item @param {Problem} problem @param {any} error */
  const refuse = async (owner, item, problem, error) => {
    await change(owner, (items) => items.map((entry) => (entry.requestId === item.requestId ? { ...entry, problem } : entry)));
    onSettled(item, { error });
  };

  /** @param {Owner} owner @returns {Promise<boolean>} sıra devam etsin mi */
  const step = async (owner) => {
    const item = nextOf(await list(owner));
    if (!item || !isCurrent(owner)) return false;
    if (!item.isForced && now() - item.at > OFFLINE_MAX_AGE_MS) {
      await refuse(owner, item, { code: 'TOO_OLD', message: '', version: null, canRetry: true }, null);
      return true;
    }
    let data;
    try {
      data = await send(item);
    } catch (error) {
      if (isWorthWaiting(error)) return false;
      const attempts = item.attempts + 1;
      const isServerFault = error?.status === undefined || error.status >= 500;
      if (isServerFault && attempts < MAX_ATTEMPTS) {
        await change(owner, (items) => items.map((entry) => (entry.requestId === item.requestId ? { ...entry, attempts } : entry)));
        return false;
      }
      const version = error?.details?.currentUpdatedAt ?? null;
      await refuse(owner, item, { code: isServerFault ? 'SERVER' : (error.code ?? 'ERROR'), message: error?.message ?? '', version, canRetry: isServerFault || version !== null }, error);
      return true;
    }
    const version = data?.updatedAt ?? null;
    if (version && item.body.expectedUpdatedAt !== undefined) noteVersion(item.entityId, item.body.expectedUpdatedAt, version);
    await change(owner, (items) =>
      items.filter((entry) => entry.requestId !== item.requestId).map((entry) => (version && entry.entityId === item.entityId ? withVersion(entry, version) : entry)),
    );
    onSettled(item, { data });
    return true;
  };

  /** @param {Owner} owner */
  const drainOnce = (owner) =>
    lock(SEND_LOCK, async () => {
      while (await step(owner));
    });

  return {
    list,

    /** @param {Owner} owner @param {Pick<WorkItem, 'requestId' | 'action' | 'entityId' | 'title' | 'body'>} input @returns {Promise<WorkItem>} */
    async add(owner, input) {
      const item = { ...input, at: now(), problem: null, attempts: 0, isForced: false };
      await change(owner, (items) => {
        if (items.length >= MAX_ITEMS) throw new Error('WORK_QUEUE_FULL');
        const known = versions.get(item.entityId);
        return [...items, known?.old.has(item.body.expectedUpdatedAt) ? withVersion(item, known.last) : item];
      });
      return item;
    },

    /** Sırayı gönderir; zaten gönderiliyorsa o bitince bir tur daha bakar. @param {Owner} owner @returns {Promise<void>} */
    drain(owner) {
      wanted = owner;
      running ??= (async () => {
        try {
          while (wanted) {
            const current = wanted;
            wanted = null;
            await drainOnce(current);
          }
        } finally {
          running = null;
        }
      })();
      return running;
    },

    /**
     * Daha gönderilmemiş işi ve aynı kaydın ondan sonraki işlerini geri alır. İş şu an gönderiliyor olabilir: gönderimin bitmesi
     * beklenir. Geri çevrilmiş iş zaten gönderilmez, beklenmez.
     * @param {Owner} owner @param {string} requestId @returns {Promise<boolean>} iş hâlâ sırada mıydı
     */
    async withdraw(owner, requestId) {
      const find = (/** @type {WorkItem[]} */ items) => items.findIndex((item) => item.requestId === requestId);
      const remove = async () => {
        let isFound = false;
        await change(owner, (items) => {
          const index = find(items);
          isFound = index >= 0;
          return isFound ? items.filter((item, at) => at < index || item.entityId !== items[index].entityId) : items;
        });
        return isFound;
      };
      const items = await list(owner);
      return items[find(items)]?.problem ? remove() : lock(SEND_LOCK, remove);
    },

    /** Takılan işi yine de göndermek: kaydın şimdiki sürümüyle, yaşına bakılmadan. @param {Owner} owner @param {string} entityId */
    retry: (owner, entityId) =>
      change(owner, (items) =>
        items.map((item) => {
          if (item.entityId !== entityId || !item.problem) return item;
          const next = { ...item, problem: null, attempts: 0, isForced: true };
          return item.problem.version ? withVersion(next, item.problem.version) : next;
        }),
      ),

    /** Kişinin bütün otellerindeki bekleyen iş sayısı. @param {string} userId */
    async count(userId) {
      const lists = await Promise.all((await namesOf(store, userId)).map((name) => store.read(name)));
      return lists.reduce((total, items) => total + (items?.length ?? 0), 0);
    },

    /** Bu cihazda artık girmeyen kişilerin eski işleri. @param {string} userId şu anki kişi */
    async forgetAbandoned(userId) {
      for (const name of (await store.names()).filter((entry) => entry.startsWith(PREFIX) && !entry.startsWith(`${PREFIX}${userId}:`))) {
        const items = await store.read(name);
        if (!items || items.every((/** @type {WorkItem} */ item) => now() - item.at > ABANDONED_AFTER_MS)) await store.remove(name);
      }
    },
  };
}
