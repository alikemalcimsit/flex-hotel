import { useEffect } from 'react';
import { useOnlineStatus } from '../../lib/onlineStatus.js';
import { openWork, sendWork, useWork } from '../../lib/offline/workQueue.js';
import { useIsLocked } from '../../store/appLock.js';
import { useAuthStore } from '../../store/auth.js';

/** Sunucu "şimdi olmaz" dediyse (yoğunluk, oturum yenileniyor) bu aralıkla yeniden denenir. */
const RETRY_MS = 30_000;

const send = () => {
  if (document.visibilityState === 'visible') sendWork().catch(() => {});
};

/** Bekleyen işleri gönderir: uygulama açılınca, bağlantı gelince, kilit açılınca ve kişi uygulamaya dönünce. */
export function useWorkSender() {
  const owner = useAuthStore((s) => `${s.user?.id ?? ''}|${s.hotel?.id ?? ''}|${s.support ? 'support' : ''}`);
  const isOnline = useOnlineStatus();
  const isLocked = useIsLocked();
  const hasWork = useWork((s) => s.items.some((item) => !item.problem));

  useEffect(() => {
    openWork().catch(() => {});
  }, [owner]);

  const canSend = isOnline && !isLocked && hasWork;
  useEffect(() => {
    if (!canSend) return undefined;
    send();
    const timer = setInterval(send, RETRY_MS);
    document.addEventListener('visibilitychange', send);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', send);
    };
  }, [canSend, owner]);
}
