import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { childrenOf } from '../../layout/navigation.js';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';
import { useAuthStore } from '../../store/auth.js';

/**
 * Onaylar bölümünün kabuğu (modül 11): bekleyenler ve geçmiş.
 */
export function ApprovalsPage() {
  const role = useAuthStore((state) => state.user?.role);
  const permissions = useAuthStore((state) => state.permissions);
  const t = useT();
  const nav = useNavText();
  const tabs = nav.tabs('/onaylar', childrenOf('/onaylar', role, permissions));

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('approvals.page.title')}
        description={t('approvals.page.description')}
      />
      {tabs.length > 1 && <TabNav label={t('approvals.page.tabs')} tabs={tabs} />}
      <Outlet />
    </div>
  );
}
