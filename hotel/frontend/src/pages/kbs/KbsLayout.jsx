import { Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { kbsKeys, useKbsLive } from '../../lib/kbs.js';
import { KbsStatusStrip } from './KbsStatusStrip.jsx';

/**
 * KBS kabuğu (modül 58): bildirimler, mutabakat, ayarlar. `kbs.view` ile görünür; yazma düğmeleri (`kbs.send`,
 * `kbs.manage`) sayfalarda gizlenir. Üstteki şerit KBS kapalı / test ortamı uyarısını her sekmede gösterir.
 */
export function KbsLayout() {
  const t = useT();
  useKbsLive();
  const settings = useQuery({ queryKey: kbsKeys.settings, queryFn: () => api('/kbs/settings') });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('kbs.page.title')} description={t('kbs.page.description')} />
      {settings.data && <KbsStatusStrip data={settings.data} />}
      <TabNav
        label={t('kbs.page.tabs')}
        tabs={[
          { to: '/kbs/bildirimler', label: t('kbs.page.notifications'), icon: 'send' },
          { to: '/kbs/mutabakat', label: t('kbs.page.reconciliation'), icon: 'checkCheck' },
          { to: '/kbs/ayarlar', label: t('kbs.page.settings'), icon: 'settings' },
        ]}
      />
      <Outlet />
    </div>
  );
}
