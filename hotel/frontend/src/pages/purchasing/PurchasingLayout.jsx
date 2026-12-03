import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { usePurchasingLive } from '../../lib/kitchen.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Satın alma sayfalarının kabuğu (modül 45): talep → teklif karşılaştırma → sipariş → mal kabul
 * zinciri sekmelerde. Öneriler talep açan / yöneten içindir; diğerleri `purchasing.view` ile görünür.
 */
export function PurchasingLayout() {
  const t = useT();
  usePurchasingLive();
  const can = useCan();
  const canSuggest = can(PERMISSIONS.PURCHASING_REQUEST) || can(PERMISSIONS.PURCHASING_MANAGE);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.page.title')}
        description={t('purchasing.page.description')}
      />
      <TabNav
        label={t('purchasing.page.tabs')}
        tabs={[
          { to: '/satin-alma/talepler', label: t('purchasing.page.requests'), icon: 'clipboard' },
          ...(canSuggest ? [{ to: '/satin-alma/oneriler', label: t('purchasing.page.suggestions'), icon: 'alertTriangle' }] : []),
          { to: '/satin-alma/acik-satirlar', label: t('purchasing.page.openLines'), icon: 'list' },
          { to: '/satin-alma/teklif-turlari', label: t('purchasing.page.rounds'), icon: 'layers' },
          { to: '/satin-alma/siparisler', label: t('purchasing.page.orders'), icon: 'truck' },
          { to: '/satin-alma/mal-kabul', label: t('purchasing.page.receipts'), icon: 'package' },
          { to: '/satin-alma/tedarikciler', label: t('purchasing.page.suppliers'), icon: 'users' },
        ]}
      />
      <Outlet />
    </div>
  );
}
