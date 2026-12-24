import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { isPlatformSessionExpired, platformSessionRemainingMs } from '../../lib/platformSession.js';
import { usePlatformAuthStore } from '../../store/platformAuth.js';
import { PlatformTwoFactorGate } from './PlatformTwoFactorGate.jsx';

/** setTimeout'un en büyük güvenli gecikmesi (~24 gün); 4 saatlik oturum için fazlasıyla yeterli. */
const MAX_TIMER_MS = 2_147_000_000;

/**
 * Platform rotalarının bekçisi (modül 72): platform oturumu yoksa ya da süresi dolduysa `/platform/giris`. Otel oturumu
 * burada HİÇBİR şey ifade etmez (ayrı depo). Süre dolunca sayfa açıkken de oturum kapanır — bir sonraki istekte 401 beklenmez.
 * İki adımlı girişi kurmamış kişi sayfa yerine kurulum ekranını görür (modül 71).
 */
export function PlatformGuard({ children }) {
  const location = useLocation();
  const accessToken = usePlatformAuthStore((state) => state.accessToken);
  const expiresAt = usePlatformAuthStore((state) => state.expiresAt);
  const setupRequired = usePlatformAuthStore((state) => state.user?.twoFactor?.setupRequired === true);

  useEffect(() => {
    if (!accessToken) return undefined;
    // Süre zaten dolmuşsa (sekme uykudan döndü) kaydı hemen temizle.
    usePlatformAuthStore.getState().isActive();
    const remaining = Math.min(platformSessionRemainingMs({ expiresAt }), MAX_TIMER_MS);
    const timer = setTimeout(() => usePlatformAuthStore.getState().isActive(), remaining + 50);
    return () => clearTimeout(timer);
  }, [accessToken, expiresAt]);

  if (!accessToken || isPlatformSessionExpired({ expiresAt })) {
    return <Navigate to="/platform/giris" replace state={{ from: location.pathname }} />;
  }
  return setupRequired ? <PlatformTwoFactorGate /> : children;
}
