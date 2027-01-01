import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Icon } from '@hotelos/ui';
import { Logo } from '@panel/components/Logo.jsx';
import { WorkBar } from '@panel/components/work/WorkBar.jsx';
import { useT } from '@panel/i18n/index.jsx';
import { HotelSwitcher } from '@panel/layout/HotelSwitcher.jsx';
import { TwoFactorBanner } from '@panel/layout/TwoFactorBanner.jsx';
import { useStaffAlertBell } from '@panel/lib/notifications.js';
import { useOnlineStatus } from '@panel/lib/onlineStatus.js';
import { useAuthStore } from '@panel/store/auth.js';
import { activate, useVersionStore } from '../lib/appVersion.js';
import { usePushRenewal } from '../lib/push.js';

const TABS = Object.freeze([
  { to: '/', icon: 'dashboard', key: 'home', end: true },
  { to: '/uyarilar', icon: 'bell', key: 'alerts' },
  { to: '/menu', icon: 'menu', key: 'menu' },
  { to: '/ayarlar', icon: 'settings', key: 'settings' },
]);

/** Uygulamanın kabuğu: üstte otel, altta başparmağın yetiştiği dört sekme. Zilin durumu sayfalara `useOutletContext` ile iner. */
export function Shell() {
  const t = useT();
  const { pathname } = useLocation();
  const hotel = useAuthStore((s) => s.hotel);
  const hotelCount = useAuthStore((s) => s.hotelCount);
  const isOnline = useOnlineStatus();
  const waiting = useVersionStore((s) => s.waiting);
  const bell = useStaffAlertBell();
  usePushRenewal();

  // Uygulama simgesindeki sayı zilin rozetiyle aynı kalsın (destekleyen telefonlarda).
  const { unseenCount } = bell;
  useEffect(() => {
    const done = unseenCount > 0 ? navigator.setAppBadge?.(unseenCount) : navigator.clearAppBadge?.();
    done?.catch(() => {});
  }, [unseenCount]);

  // Süslü parantez şart: yeni Chrome'da `scrollTo` bir söz döndürür, React onu temizlik fonksiyonu sanıp çöker.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-20 border-b border-black/5 bg-canvas/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-2xl items-center justify-between gap-4 px-4">
          <Logo className="text-[1.45rem]" />
          {hotelCount > 1 ? <HotelSwitcher /> : <p className="min-w-0 truncate text-sm font-semibold text-ink-muted">{hotel?.name}</p>}
        </div>
      </header>
      {!isOnline && (
        <p role="alert" className="flex items-center gap-2 bg-sec-strong px-4 py-2.5 text-sm font-semibold text-white">
          <Icon name="alertTriangle" className="size-4 shrink-0" />
          {t('mobile.offline')}
        </p>
      )}
      <WorkBar />
      <TwoFactorBanner />
      {waiting && (
        <button type="button" onClick={() => activate(waiting)} className="flex min-h-11 items-center gap-2 bg-ink px-4 text-left text-sm font-semibold text-white">
          <Icon name="refresh" className="size-4 shrink-0" />
          {t('mobile.update')}
        </button>
      )}

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5">
        <Outlet context={bell} />
      </main>

      <nav aria-label={t('mobile.tabs.label')} className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto grid max-w-2xl grid-cols-4">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-1 text-[0.7rem] font-bold ${isActive ? 'text-sec-strong' : 'text-ink-muted'}`}
              >
                <span className="relative">
                  <Icon name={tab.icon} className="size-6" />
                  {tab.key === 'alerts' && unseenCount > 0 && (
                    <span className="absolute -right-3 -top-1.5 min-w-5 rounded-full bg-sec-strong px-1 text-center text-[0.68rem] font-bold leading-5 text-white ring-2 ring-surface tabular-nums">
                      {bell.capped ? '99+' : unseenCount}
                      <span className="sr-only"> {t('mobile.tabs.unseen')}</span>
                    </span>
                  )}
                </span>
                {t(`mobile.tabs.${tab.key}`)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
