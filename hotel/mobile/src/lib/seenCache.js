import { approvalKeys } from '@panel/lib/approvals.js';
import { taskKeys } from '@panel/lib/actors.js';
import { inboxKeys, requestKeys } from '@panel/lib/frontOffice.js';
import { staffAlertKeys } from '@panel/lib/notifications.js';
import { cacheStore } from '@panel/lib/offline/stores.js';
import { queryClient } from '@panel/lib/queryClient.js';
import { HOTEL_CONTEXT_KEY } from '@panel/lib/useHotel.js';
import { useAuthStore } from '@panel/store/auth.js';
import { createSeenCache } from './seenRecord.js';

/** Telefonda saklanan bilgiler: ana sayfanın sayıları, görevlerim ve uyarılar. Misafir listesi, folyo gibi kayıtlar saklanmaz. */
const KEPT = [
  ['mobile', 'home'],
  ['housekeeping', 'my-tasks'],
  staffAlertKeys.all,
  HOTEL_CONTEXT_KEY,
  inboxKeys.summary,
  requestKeys.summary,
  approvalKeys.summary,
  taskKeys.summary,
];
/** Depo cevap vermezse uygulama beklemeden açılır (bazı telefonlarda ilk açılışta takılıyor). */
const RESTORE_WAIT_MS = 1_000;

const ownerOf = ({ user, hotel, support }) => (user?.id && hotel?.id && !support ? `${user.id}|${hotel.id}` : null);

/** Uygulama çizilmeden önce bir kez: son görülen bilgiler yerine konur, sonra değiştikçe saklanır. */
export async function startSeenCache() {
  if (!cacheStore) return;
  // Paketin adresi içeriğinin özetini taşır: yeni sürüm, eski sürümün biçimindeki kaydı okumaz.
  const cache = createSeenCache({ store: cacheStore, client: queryClient, build: import.meta.url, kept: KEPT, ownerOf: () => ownerOf(useAuthStore.getState()) });
  await Promise.race([cache.restore().catch(() => {}), new Promise((resolve) => setTimeout(resolve, RESTORE_WAIT_MS))]);
  cache.watch();
}
