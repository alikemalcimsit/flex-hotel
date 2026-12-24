import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { childrenOf } from '../../layout/navigation.js';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Ayarlar bölümünün kabuğu; sekmeler alt route'lara karşılık gelir. `children` verilirse (Paketim: ayar görüntüleme izni
 * olan herkese açık, yalnız yönetici sekmeli kabukla görür) `Outlet` yerine o çizilir.
 */
export function SettingsPage({ children }) {
  const t = useT();
  const nav = useNavText();
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('settings.page.title')}
        description={t('settings.page.description')}
      />
      <TabNav label={t('settings.page.tabs')} tabs={nav.tabs('/ayarlar', childrenOf('/ayarlar', role, permissions))} />
      {children ?? <Outlet />}
    </div>
  );
}
