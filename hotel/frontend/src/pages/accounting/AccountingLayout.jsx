import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useAccountingLive } from '../../lib/accounting.js';

/**
 * Ön muhasebe sayfalarının kabuğu (modül 47): cariler, yaşlandırma, kasa / banka, çek / senet, fişler, ayarlar.
 * Hepsi `accounting.view` ile görünür; yazma düğmeleri izne göre sayfalarda gizlenir.
 */
export function AccountingLayout() {
  const t = useT();
  useAccountingLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('accounting.layout.title')}
        description={t('accounting.layout.description')}
      />
      <TabNav
        label={t('accounting.layout.tabs')}
        tabs={[
          { to: '/muhasebe/cariler', label: t('accounting.layout.tabAccounts'), icon: 'users' },
          { to: '/muhasebe/yaslandirma', label: t('accounting.layout.tabAging'), icon: 'clock' },
          { to: '/muhasebe/kasa-banka', label: t('accounting.layout.tabTreasury'), icon: 'wallet' },
          { to: '/muhasebe/cek-senet', label: t('accounting.layout.tabInstruments'), icon: 'fileText' },
          { to: '/muhasebe/fisler', label: t('accounting.layout.tabVouchers'), icon: 'clipboard' },
          { to: '/muhasebe/ayarlar', label: t('accounting.layout.tabSettings'), icon: 'settings' },
        ]}
      />
      <Outlet />
    </div>
  );
}
