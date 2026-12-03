import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { childrenOf } from '../../layout/navigation.js';
import { useT } from '../../i18n/index.jsx';
import { useNavText } from '../../i18n/useNavText.js';

/** Ayarlar bölümünün kabuğu; sekmeler alt route'lara karşılık gelir. */
export function SettingsPage() {
  const t = useT();
  const nav = useNavText();
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('settings.page.title')}
        description={t('settings.page.description')}
      />
      <TabNav label={t('settings.page.tabs')} tabs={nav.tabs('/ayarlar', childrenOf('/ayarlar'))} />
      <Outlet />
    </div>
  );
}
