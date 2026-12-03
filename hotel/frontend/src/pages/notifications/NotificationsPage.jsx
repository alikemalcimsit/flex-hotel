import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { childrenOf } from '../../layout/navigation.js';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Bildirimler bölümünün kabuğu (modül 9). Ön büro yalnızca gönderim
 * geçmişini görür; şablon ve kanal sekmeleri yönetime açıktır.
 */
export function NotificationsPage() {
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const t = useT();
  const nav = useNavText();
  const tabs = nav.tabs('/bildirimler', childrenOf('/bildirimler', role, permissions));

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('notifications.page.title')}
        description={t('notifications.page.description')}
      />
      {tabs.length > 1 && <TabNav label={t('notifications.page.tabs')} tabs={tabs} />}
      <Outlet />
    </div>
  );
}
