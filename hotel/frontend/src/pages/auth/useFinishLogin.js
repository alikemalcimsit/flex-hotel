import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n/index.jsx';
import { savePreferences } from '../../i18n/preferences.js';
import { localePick } from '../../layout/AuthLayout.jsx';
import { safeReturnTo } from '../../lib/returnTo.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Girişin son adımı (şifre, telefondaki kod ve kurumsal hesap aynı): oturum saklanır, kişi kaldığı sayfaya döner.
 * @returns {(session: { user?: { locale?: string } }, from?: unknown) => void}
 */
export function useFinishLogin() {
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const { locale } = useI18n();
  return (session, from) => {
    setSession(session);
    // Best-effort: kaydedilemezse kullanıcının kayıtlı dili geçerli kalır (savePreferences geri alır).
    if (localePick.isPicked && session.user && session.user.locale !== locale) savePreferences({ locale }).catch(() => {});
    navigate(safeReturnTo(from), { replace: true });
  };
}
