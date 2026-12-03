import { Outlet } from 'react-router-dom';
import { Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { API_DOCS_PATH } from '../../lib/integrations.js';

/**
 * Entegrasyon (modül 61): otele bağlanan dış sistemler (uygulamalar, API anahtarları, webhook abonelikleri) ve
 * webhook teslimat logu. API dokümanı (Swagger UI) yeni sekmede açılır.
 */
export function IntegrationsPage() {
  const t = useT();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('integrations.page.title')}
        description={t('integrations.page.description')}
        actions={
          <a
            href={API_DOCS_PATH}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-2 rounded-control border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:border-ink"
          >
            <Icon name="bookOpen" className="size-4" />
            {t('integrations.page.docs')}
          </a>
        }
      />
      <TabNav
        label={t('integrations.page.tabs')}
        tabs={[
          { to: '/entegrasyonlar/uygulamalar', label: t('integrations.page.clients'), icon: 'server' },
          { to: '/entegrasyonlar/teslimatlar', label: t('integrations.page.deliveries'), icon: 'send' },
        ]}
      />
      <Outlet />
    </div>
  );
}
