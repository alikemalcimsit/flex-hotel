import { OFFLINE_AGE_HEADER, OFFLINE_REQUEST_HEADER } from '@hotelos/hotel-contracts';
import { create } from 'zustand';
import { tNow } from '../../i18n/translate.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { api } from '../api.js';
import { isConnected } from '../connection.js';
import { queryClient } from '../queryClient.js';
import { OFFLINE_WORK } from './actions.js';
import { createWorkQueue } from './queue.js';
import { tabLock, workStore } from './stores.js';

/**
 * Bu cihazda yapılan işler (modül 73): önce telefona yazılır, sonra gönderilir. Bağlantı varken fark edilmez; yokken iş kaybolmaz,
 * bağlantı gelince sırayla gider. Panel ve telefon uygulaması aynı sırayı kullanır (aynı adres, aynı depo).
 */

/** Cevap bu sürede gelmezse kişi bekletilmez: iş telefonda durur, gönderim arkada sürer. */
const ANSWER_WAIT_MS = 4_000;
const CHANNEL = 'hotelos.work';

/**
 * `items`: sıradaki işler. `sent`: gönderilmiş ama ekranı daha tazelenmemiş işler (kart bir an eski haline dönmesin).
 * `watched`: sonucu şu an ekranda beklenen işler (bekleyen iş şeridinde sayılmaz).
 */
export const useWork = create(() => ({
  /** @type {import('./queue.js').WorkItem[]} */ items: [],
  /** @type {import('./queue.js').WorkItem[]} */ sent: [],
  /** @type {ReadonlySet<string>} */ watched: new Set(),
}));

/** Çalışan kişi ve oteli; destek oturumu iş yapamaz. @returns {import('./queue.js').Owner | null} */
const currentOwner = () => {
  const { user, hotel, support } = useAuthStore.getState();
  return user?.id && hotel?.id && !support ? { userId: user.id, hotelId: hotel.id } : null;
};
const isCurrent = (owner) => {
  const current = currentOwner();
  return current?.userId === owner.userId && current?.hotelId === owner.hotelId;
};

const sendItem = (item) => {
  const { method, path } = OFFLINE_WORK[item.action];
  return api(path(item.entityId), {
    method,
    headers: { [OFFLINE_REQUEST_HEADER]: item.requestId, [OFFLINE_AGE_HEADER]: String(Math.max(0, Date.now() - item.at)) },
    body: JSON.stringify(item.body),
  });
};

/** Sonucu ekranda beklenen işler: numara → haber. @type {Map<string, (outcome: { data?: any, error?: any }) => void>} */
const watchers = new Map();
/** Kişi beklemezken biten işler; sıra bitince tek iletide söylenir. */
let quietly = { sent: 0, refused: 0 };

const channel = workStore && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null;
channel?.addEventListener('message', () => reload());

async function reload() {
  const owner = currentOwner();
  const items = owner ? await workQueue.list(owner) : [];
  // Okurken kişi ya da otel değiştiyse bu liste onun değildir.
  if (!owner || isCurrent(owner)) useWork.setState({ items });
}

/** Ekran tazelenince iş listeden düşer. @param {import('./queue.js').WorkItem} item */
async function refreshAfter(item) {
  useWork.setState(({ sent }) => ({ sent: [...sent, item] }));
  await Promise.allSettled(OFFLINE_WORK[item.action].refreshes.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  useWork.setState(({ sent }) => ({ sent: sent.filter((entry) => entry.requestId !== item.requestId) }));
}

export const workQueue = workStore
  ? createWorkQueue({
      store: workStore,
      lock: tabLock,
      send: sendItem,
      isCurrent,
      onChange: () => {
        channel?.postMessage(null);
        return reload();
      },
      onSettled: (item, outcome) => {
        const isSent = 'data' in outcome;
        if (isSent) refreshAfter(item);
        const tell = watchers.get(item.requestId);
        if (tell) tell(outcome);
        else quietly[isSent ? 'sent' : 'refused'] += 1;
      },
    })
  : null;

function announce() {
  const { sent, refused } = quietly;
  quietly = { sent: 0, refused: 0 };
  if (sent > 0) toastSuccess(tNow('components.work.sentLater', { count: sent }));
  if (refused > 0) toastError(tNow('components.work.refusedLater', { count: refused }));
}

/** Bekleyen işleri gönderir. */
export async function sendWork() {
  const owner = currentOwner();
  if (!workQueue || !owner) return;
  await workQueue.drain(owner);
  announce();
}

/** Oturum açılınca: kişinin bu cihazda bekleyen işleri okunur, artık girmeyenlerin eski işleri silinir. */
export async function openWork() {
  const owner = currentOwner();
  if (!workQueue) return;
  if (owner) await workQueue.forgetAbandoned(owner.userId);
  await reload();
}

const setWatched = (requestId, isWatched) =>
  useWork.setState(({ watched }) => {
    const next = new Set(watched);
    if (isWatched) next.add(requestId);
    else next.delete(requestId);
    return { watched: next };
  });

/**
 * İnternetsiz de yapılabilen işi yapar. Sunucu işi geri çevirirse hata fırlatır (iş sıradan çıkar); cevap gelmezse iş telefonda
 * bekler.
 *
 * @param {string} action `OFFLINE_ACTION`
 * @param {{ entityId: string, title: string, body: Record<string, any> }} input `title`: bekleyen işler listesinde görünen ad ("Oda 204")
 * @returns {Promise<{ isQueued: boolean }>}
 */
export async function doWork(action, { entityId, title, body }) {
  const owner = currentOwner();
  const input = { requestId: crypto.randomUUID(), action, entityId, title, body };
  // Haberci işten önce kurulur: süren bir gönderim yeni işi hemen alabilir.
  const answer = new Promise((resolve) => watchers.set(input.requestId, resolve));
  let isSaved = false;
  if (workQueue && owner) {
    setWatched(input.requestId, true);
    isSaved = await workQueue.add(owner, input).then(
      () => true,
      () => false,
    );
  }
  // Depo kapalı ya da dolu: iş doğrudan gönderilir, bağlantı yoksa kişi hatayı görür.
  if (!isSaved) {
    watchers.delete(input.requestId);
    setWatched(input.requestId, false);
    const item = { ...input, at: Date.now(), problem: null, attempts: 0, isForced: false };
    await sendItem(item);
    refreshAfter(item);
    return { isQueued: false };
  }

  // Sıra bittiği halde cevap yoksa iş gönderilememiştir; bağlantı yoksa hiç beklenmez.
  const giveUp = Promise.race([sendWork().catch(() => {}), new Promise((resolve) => setTimeout(resolve, isConnected() ? ANSWER_WAIT_MS : 0))]);
  const outcome = await Promise.race([answer, giveUp.then(() => null)]);
  watchers.delete(input.requestId);
  const isRefused = outcome !== null && 'error' in outcome;
  if (isRefused) await workQueue.withdraw(owner, input.requestId);
  setWatched(input.requestId, false);
  if (isRefused) throw outcome.error;
  const isQueued = outcome === null;
  // Telefon yer açarken bekleyen işi silmesin.
  if (isQueued) navigator.storage?.persist?.().catch(() => {});
  return { isQueued };
}

/** @param {string} requestId @returns {Promise<boolean>} iş hâlâ sırada mıydı */
export async function withdrawWork(requestId) {
  const owner = currentOwner();
  return owner ? workQueue.withdraw(owner, requestId) : false;
}

/** @param {string} entityId */
export async function retryWork(entityId) {
  const owner = currentOwner();
  if (!owner) return;
  await workQueue.retry(owner, entityId);
  await sendWork();
}

/** Kişinin bu cihazda bekleyen bütün işleri (öteki otellerindekiler dahil). */
export async function countWork() {
  const owner = currentOwner();
  return workQueue && owner ? workQueue.count(owner.userId) : 0;
}
