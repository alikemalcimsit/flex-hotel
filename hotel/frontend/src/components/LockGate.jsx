import { useEffect, useState } from 'react';
import { ensureFreshAccessToken } from '../lib/api.js';
import { useIsLocked } from '../store/appLock.js';
import { useAuthStore } from '../store/auth.js';
import { LockScreen } from './LockScreen.jsx';

const KEEP_ALIVE_MS = 60_000;

/** Ekranda açık duran uygulama istek atmasa da oturumunu yeniler: sunucu onu "uzaklaşmış" sayıp kilitlemesin. */
function useKeepAlive(isActive) {
  useEffect(() => {
    if (!isActive) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') ensureFreshAccessToken().catch(() => {});
    }, KEEP_ALIVE_MS);
    return () => clearInterval(timer);
  }, [isActive]);
}

/**
 * Oturum isteyen sayfaların kapısı (modül 73): kilitliyken üstünü kilit ekranı örter. Kilitli açılışta içerik hiç kurulmaz; açıkken
 * kilitlenirse yarım form kaybolmasın diye altta, dokunulamaz halde bekler.
 * @param {{ children: React.ReactNode }} props
 */
export function LockGate({ children }) {
  const isLocked = useIsLocked();
  const hasLock = useAuthStore((s) => Boolean(s.security?.lockMinutes));
  useKeepAlive(hasLock && !isLocked);
  const [isMounted, setIsMounted] = useState(!isLocked);
  if (!isLocked && !isMounted) setIsMounted(true);
  return (
    <>
      {isMounted && (
        <div className="contents" inert={isLocked}>
          {children}
        </div>
      )}
      {isLocked && <LockScreen />}
    </>
  );
}

/** Köktekiler (şifre penceresi, bildirim balonu) kilit ekranının üstüne çıkmasın; kilit açılınca kaldıkları yerden sürer. */
export const UnlockedOnly = ({ children }) => (useIsLocked() ? null : children);
