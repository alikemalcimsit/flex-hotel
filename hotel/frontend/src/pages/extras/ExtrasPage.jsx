import { Navigate, Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { childrenOf } from '../../layout/navigation.js';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Minibar & çamaşırhane bölümünün kabuğu (modül 19).
 */
export function ExtrasPage() {
  const t = useT();
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const nav = useNavText();
  const tabs = nav.tabs('/ek-hizmetler', childrenOf('/ek-hizmetler', role, permissions));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('extras.page.title')}
        description={t('extras.page.description')}
      />
      {tabs.length > 1 && <TabNav label={t('extras.page.tabs')} tabs={tabs} />}
      <Outlet />
    </div>
  );
}

/** `/ek-hizmetler` → kişinin görebildiği ilk sekme (kat görevlisi için minibar girişi). */
export function ExtrasIndex() {
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const first = childrenOf('/ek-hizmetler', role, permissions)[0];
  return <Navigate to={first?.to ?? '/'} replace />;
}
