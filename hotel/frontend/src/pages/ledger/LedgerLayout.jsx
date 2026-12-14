import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useLedgerLive } from '../../lib/ledger.js';
import { isPathLicensed } from '../../layout/navigation.js';
import { getLicensedModules } from '../../lib/licensedModules.js';

/**
 * Genel muhasebe sayfalarının kabuğu (modül 48): mizan, yevmiye, hesap planı, kurallar, e-Defter (49), muhasebe aktarımı
 * (96, otelin lisansında varsa), ayarlar. Hepsi `ledger.view` ile görünür; yazma düğmeleri izne göre sayfalarda gizlenir.
 */
export function LedgerLayout() {
  const t = useT();
  useLedgerLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('ledger.page.title')}
        description={t('ledger.page.description')}
      />
      <TabNav
        label={t('ledger.page.tabs')}
        tabs={[
          { to: '/genel-muhasebe/mizan', label: t('ledger.tabs.trialBalance'), icon: 'chart' },
          { to: '/genel-muhasebe/yevmiye', label: t('ledger.tabs.journals'), icon: 'clipboard' },
          { to: '/genel-muhasebe/hesap-plani', label: t('ledger.tabs.chart'), icon: 'list' },
          { to: '/genel-muhasebe/kurallar', label: t('ledger.tabs.rules'), icon: 'sliders' },
          { to: '/genel-muhasebe/e-defter', label: t('ledger.tabs.edefter'), icon: 'fileText' },
          { to: '/genel-muhasebe/dis-aktarim', label: t('ledger.tabs.export'), icon: 'download' },
          { to: '/genel-muhasebe/ayarlar', label: t('ledger.tabs.settings'), icon: 'settings' },
        ].filter((tab) => isPathLicensed(tab.to, getLicensedModules()))}
      />
      <Outlet />
    </div>
  );
}
