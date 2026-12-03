import { Outlet, useNavigate } from 'react-router-dom';
import { Button } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Promosyonlar sayfasının kabuğu (modül 31): başlık ve sekmeler (liste,
 * kullanım raporu). Promosyon açmak `promotions.manage` ister.
 */
export function PromotionsLayout() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('promotions.layout.title')}
        description={t('promotions.layout.description')}
        actions={
          can(PERMISSIONS.PROMOTIONS_MANAGE) && (
            <Button icon="plus" onClick={() => navigate('/promosyonlar/yeni')}>
              {t('promotions.layout.new')}
            </Button>
          )
        }
      />
      <TabNav
        label={t('promotions.layout.tabs')}
        tabs={[
          { to: '/promosyonlar', label: t('promotions.layout.tabList'), icon: 'percent', end: true },
          { to: '/promosyonlar/rapor', label: t('promotions.layout.tabReport'), icon: 'chart' },
        ]}
      />
      <Outlet />
    </div>
  );
}
