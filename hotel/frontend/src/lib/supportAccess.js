import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';
import { PERMISSIONS, useCan } from './permissions.js';
import { SUPPORT_ACCESS_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';
import { useAuthStore } from '../store/auth.js';

/** Süreli destek erişimi (modül 71) — otel tarafının sorguları. */
export const supportKeys = Object.freeze({
  all: ['support-access'],
  open: ['support-access', 'open'],
  history: ['support-access', 'history'],
  log: (accessId) => ['support-access', 'log', accessId],
});

/** Açık erişim varken süre ilerler, erişim dolabilir: canlı kanal kopuk olsa da ekran güncel kalsın. */
const OPEN_REFRESH_MS = 30_000;
const IDLE_REFRESH_MS = 5 * 60_000;

/** Bu sekme FlexAI ekibinin destek oturumu mu? */
export const useIsSupportSession = () => useAuthStore((s) => s.support !== null);

/** Bekleyen istekler ve süren erişimler. Kararı yalnız yönetici verir; başkasına sorulmaz. */
export function useOpenSupportAccess() {
  const isSupport = useIsSupportSession();
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const enabled = useCan()(PERMISSIONS.USERS_VIEW) && isAdmin && !isSupport;
  useLiveChannel(SUPPORT_ACCESS_CHANNEL, { enabled, queryKeys: [supportKeys.all] });
  return useQuery({
    queryKey: supportKeys.open,
    queryFn: () => api('/security/support-access/open'),
    enabled,
    refetchInterval: (query) => (query.state.data?.items.length ? OPEN_REFRESH_MS : IDLE_REFRESH_MS),
  });
}
