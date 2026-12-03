import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useRecipesLive } from '../../lib/kitchen.js';

/**
 * Mutfak sayfalarının kabuğu (modül 38'in reçete kısmı — modül 43): reçeteler (maliyet ve
 * kâr marjı tablosu) ve malzeme kartları. Banket menüleri, malzeme ihtiyacı ve üretim planı
 * reçeteden hesaplanır.
 */
export function KitchenLayout() {
  const t = useT();
  useRecipesLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('kitchen.page.title')} description={t('kitchen.page.description')} />
      <TabNav
        label={t('kitchen.page.tabs')}
        tabs={[
          { to: '/mutfak', label: t('kitchen.page.recipes'), icon: 'bookOpen', end: true },
          { to: '/mutfak/malzemeler', label: t('kitchen.page.stockItems'), icon: 'package' },
        ]}
      />
      <Outlet />
    </div>
  );
}
