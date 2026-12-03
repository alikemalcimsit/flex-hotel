import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { childrenOf } from '../../layout/navigation.js';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Aktivite bölümünün kabuğu (modül 10): canlı akış, olaylar, denetim kaydı.
 * İşlem zinciri ve bir kaydın zincirleri ayrı sayfalar (`/aktivite/zincir/…`,
 * `/aktivite/kayit/…`): akıştan, olaydan, denetimden ve rezervasyondan açılır.
 */
export function ActivityPage() {
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const t = useT();
  const nav = useNavText();
  const tabs = nav.tabs('/aktivite', childrenOf('/aktivite', role, permissions));

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('activity.page.title')}
        description={t('activity.page.description')}
      />
      {tabs.length > 1 && <TabNav label={t('activity.page.tabs')} tabs={tabs} />}
      <Outlet />
    </div>
  );
}
