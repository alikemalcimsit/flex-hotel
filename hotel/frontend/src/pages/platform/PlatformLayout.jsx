import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { APP_LOCALES, APP_LOCALE_LABELS } from '@hotelos/hotel-contracts';
import { Button } from '@hotelos/ui';
import { useI18n } from '../../i18n/index.jsx';
import { usePlatformAuthStore } from '../../store/platformAuth.js';

const NAV = [
  { to: '/platform/oteller', key: 'platform.nav.hotels' },
  { to: '/platform/paketler', key: 'platform.nav.packages' },
  { to: '/platform/demo', key: 'platform.nav.demo' },
  { to: '/platform/katalog', key: 'platform.nav.catalog' },
  { to: '/platform/sistem', key: 'platform.nav.health' },
  { to: '/platform/hesabim', key: 'platform.nav.account' },
];

/** Dil seçici (platform girişi ve kabuk); tercih yalnız bu cihazda. */
export function PlatformLanguageSwitch() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="group" aria-label={t('platform.language')} className="flex gap-1 text-xs font-bold">
      {APP_LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={locale === code}
          onClick={() => setLocale(code)}
          className={`rounded-item px-2.5 py-1 transition-colors duration-150 ${locale === code ? 'bg-ink text-white' : 'text-ink-muted hover:bg-black/[0.05] hover:text-ink'}`}
        >
          {APP_LOCALE_LABELS[code]}
        </button>
      ))}
    </div>
  );
}

/**
 * Platform (FlexAI ekibi) kabuğu: otel yan menüsü YOK; üstte küçük bir menü. Otel menüsünden bağlantı verilmez.
 */
export function PlatformLayout() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = usePlatformAuthStore((state) => state.user);

  function signOut() {
    usePlatformAuthStore.getState().logout();
    queryClient.clear();
    navigate('/platform/giris', { replace: true });
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            <span className="font-brand text-lg font-bold text-ink">
              <span className="text-sec">Flex</span>AI <span className="font-medium text-ink-muted">{t('platform.brand')}</span>
            </span>
            <nav aria-label={t('platform.nav.label')} className="flex flex-wrap gap-1">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `rounded-item px-3 py-1.5 text-sm font-semibold transition-colors ${isActive ? 'bg-ink text-white' : 'text-ink-muted hover:bg-black/[0.05] hover:text-ink'}`
                  }
                >
                  {t(item.key)}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <PlatformLanguageSwitch />
            <span className="text-sm text-ink-muted">{user?.name || user?.email}</span>
            <Button variant="outline" size="sm" icon="logout" onClick={signOut}>
              {t('platform.signOut')}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
