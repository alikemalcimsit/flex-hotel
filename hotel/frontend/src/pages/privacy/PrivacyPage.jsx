import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { PRIVACY_PATH, usePrivacyLive } from '../../lib/privacy.js';

/** Kişisel veriler (KVKK, modül 71): misafirin başvurusu, saklama süreleri ve silme tutanakları. */
export function PrivacyPage() {
  const t = useT();
  usePrivacyLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('privacy.page.title')} description={t('privacy.page.description')} />
      <TabNav
        label={t('privacy.tabs.label')}
        tabs={[
          { to: PRIVACY_PATH, end: true, label: t('privacy.tabs.requests'), icon: 'inbox' },
          { to: `${PRIVACY_PATH}/saklama`, label: t('privacy.tabs.retention'), icon: 'clock' },
          { to: `${PRIVACY_PATH}/tutanaklar`, label: t('privacy.tabs.records'), icon: 'clipboard' },
        ]}
      />
      <Outlet />
    </div>
  );
}
