import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useInvoicesLive } from '../../lib/invoicing.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Fatura sayfalarının kabuğu (modül 16 çekirdeği + 49): faturalanacaklar, taslaklar, faturalar, ayarlar.
 * Hepsi `invoices.view` ile görünür; yazma düğmeleri izne göre sayfalarda gizlenir.
 */
export function InvoicingLayout() {
  const t = useT();
  useInvoicesLive();
  const can = useCan();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('invoices.layout.title')}
        description={t('invoices.layout.description')}
      />
      <TabNav
        label={t('invoices.layout.tabs')}
        tabs={[
          { to: '/faturalar/faturalanacaklar', label: t('invoices.layout.tabInvoiceables'), icon: 'inbox' },
          { to: '/faturalar/taslaklar', label: t('invoices.layout.tabDrafts'), icon: 'pencil' },
          { to: '/faturalar/liste', label: t('invoices.layout.tabIssued'), icon: 'fileText' },
          ...(can(PERMISSIONS.INVOICES_SETUP) ? [{ to: '/faturalar/ayarlar', label: t('invoices.layout.tabSettings'), icon: 'settings' }] : []),
        ]}
      />
      <Outlet />
    </div>
  );
}
