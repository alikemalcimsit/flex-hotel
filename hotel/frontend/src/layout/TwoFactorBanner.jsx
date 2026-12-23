import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { graceDaysLeft } from '@hotelos/hotel-contracts';
import { Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { countText } from '../lib/security.js';
import { useAuthStore } from '../store/auth.js';

/** Son günlerde uyarı kapatılamaz: süre bitince panel yerine kurulum ekranı açılır. */
const URGENT_DAYS = 3;
const DISMISS_KEY = 'hotelos.twoFactorBanner';

function readDismissed(userId) {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === userId;
  } catch {
    return false;
  }
}

/** Rolü için iki adımlı giriş zorunlu olan ama henüz kurmamış kişiye kalan günü söyler (modül 71). */
export function TwoFactorBanner() {
  const t = useT();
  const { pathname } = useLocation();
  const userId = useAuthStore((s) => s.user?.id);
  const graceUntil = useAuthStore((s) => s.security?.twoFactor?.graceUntil ?? null);
  const [isDismissed, setIsDismissed] = useState(() => readDismissed(userId));
  const days = graceUntil ? graceDaysLeft(graceUntil) : 0;
  const isUrgent = days <= URGENT_DAYS;

  // Kurulumun yapıldığı sayfada kart zaten aynı şeyi söylüyor.
  if (!graceUntil || pathname === '/hesabim' || (isDismissed && !isUrgent)) return null;

  function dismiss() {
    setIsDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, userId);
    } catch {
      // Depo kapalı: uyarı yalnız bu sayfa açıkken gizli kalır.
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-warning-line bg-warning-soft px-5 py-2.5 text-sm font-semibold text-warning-ink sm:px-8 xl:px-10 print:hidden">
      <span className="inline-flex items-center gap-2">
        <Icon name="lock" className="size-4 shrink-0" />
        {countText(t, 'layout.twoFactor.message', days)}
      </span>
      <Link to="/hesabim" className="underline underline-offset-2">
        {t('layout.twoFactor.setUp')}
      </Link>
      {!isUrgent && (
        <button type="button" onClick={dismiss} className="ml-auto rounded-item px-2 py-1 text-xs hover:bg-black/[0.05]">
          {t('layout.twoFactor.later')}
        </button>
      )}
    </div>
  );
}
