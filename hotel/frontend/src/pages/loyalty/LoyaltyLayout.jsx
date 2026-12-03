import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useLoyaltyLive } from '../../lib/loyalty.js';

/**
 * Sadakat programı kabuğu (modül 56): üyeler ve ayarlar. `loyalty.view` ile görünür; yazma düğmeleri
 * (`loyalty.manage`) sayfalarda gizlenir. Hesap sayfası (`/sadakat/uyeler/:accountId`) kabuğun dışında.
 */
export function LoyaltyLayout() {
  const t = useT();
  useLoyaltyLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('loyalty.layout.title')} description={t('loyalty.layout.description')} />
      <TabNav
        label={t('loyalty.layout.tabs')}
        tabs={[
          { to: '/sadakat/uyeler', label: t('loyalty.layout.tabMembers'), icon: 'users' },
          { to: '/sadakat/ayarlar', label: t('loyalty.layout.tabSettings'), icon: 'settings' },
        ]}
      />
      <Outlet />
    </div>
  );
}
