import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isPathLicensed } from '../layout/navigation.js';
import { useAuthStore } from '../store/auth.js';
import { api } from './api.js';
import { getLicensedModules } from './licensedModules.js';
import { SNAPSHOT_REFRESH_MS, offlineSnapshots } from './offlineSnapshot.js';
import { PERMISSIONS, useCan } from './permissions.js';

/** Çevrimdışıyken sayfa parçası indirilemez: ilk başarılı kayıttan sonra ekranlar önceden yüklenir. */
const preloadOfflinePages = () =>
  Promise.all([import('../pages/front-desk/OfflineDeskPage.jsx'), import('../pages/front-desk/EvacuationPage.jsx')]).catch(() => {});

/** Görüntünün sahibi (oturumdaki kullanıcı ve otel); oturum yoksa `null`. */
export function useSnapshotOwner() {
  const userId = useAuthStore((state) => state.user?.id);
  const hotelId = useAuthStore((state) => state.hotel?.id);
  return userId && hotelId ? { userId, hotelId } : null;
}

/** Bu kullanıcı çevrimdışı ön büroyu kullanabilir mi (izin + lisans + tarayıcı desteği). Destek oturumunda kopya alınmaz. */
export function useOfflineDeskAvailable() {
  const can = useCan();
  const isSupport = useAuthStore((state) => state.support !== null);
  return Boolean(offlineSnapshots) && !isSupport && can(PERMISSIONS.STAYS_VIEW) && isPathLicensed('/on-buro', getLicensedModules());
}

/**
 * Panel açık durdukça 5 dakikada bir anlık görüntü alır ve şifreli saklar (modül 70). Sekme arka plandayken de sürer:
 * kesinti genelde kimse ekrana bakmıyorken başlar.
 */
export function useOfflineSnapshotSync() {
  const owner = useSnapshotOwner();
  const available = useOfflineDeskAvailable();
  useQuery({
    queryKey: ['front-desk', 'offline-snapshot', owner?.hotelId],
    queryFn: async () => {
      const data = await api('/front-desk/offline-snapshot');
      await offlineSnapshots.save(owner, data);
      preloadOfflinePages();
      return data.generatedAt;
    },
    enabled: available && owner !== null,
    refetchInterval: SNAPSHOT_REFRESH_MS,
    refetchIntervalInBackground: true,
    staleTime: SNAPSHOT_REFRESH_MS,
    retry: false,
  });
}

/** Tarayıcının bağlantı durumu (`online` / `offline` olayları). */
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return isOnline;
}

/**
 * Bu tarayıcıdaki son görüntü (yoksa / süresi geçtiyse `null`). Ekran açıkken dakikada bir yeniden okunur.
 * @returns {{ snapshot: { savedAt: string, data: any } | null, isLoading: boolean }}
 */
export function useStoredSnapshot() {
  const owner = useSnapshotOwner();
  const query = useQuery({
    queryKey: ['offline-snapshot-stored', owner?.userId, owner?.hotelId],
    queryFn: () => offlineSnapshots.load(owner),
    enabled: Boolean(offlineSnapshots) && owner !== null,
    refetchInterval: 60_000,
    networkMode: 'always',
    retry: false,
  });
  return { snapshot: query.data ?? null, isLoading: query.isPending && query.fetchStatus !== 'idle' };
}
