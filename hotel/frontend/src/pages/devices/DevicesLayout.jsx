import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useDevicesLive } from '../../lib/devices.js';

/**
 * Donanım kabuğu (modül 62): cihazlar, köprüler, komutlar. `devices.view` ile görünür; tanım düğmeleri `devices.manage`,
 * tekrar dene / elle yapıldı `devices.operate` ile. Komut, cihaz ve köprü değişince sekmeler canlı tazelenir.
 */
export function DevicesLayout() {
  const t = useT();
  useDevicesLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('devices.page.title')}
        description={t('devices.page.description')}
      />
      <TabNav
        label={t('devices.page.tabs')}
        tabs={[
          { to: '/donanim/cihazlar', label: t('devices.page.devices'), icon: 'key' },
          { to: '/donanim/kopruler', label: t('devices.page.bridges'), icon: 'server' },
          { to: '/donanim/komutlar', label: t('devices.page.commands'), icon: 'list' },
        ]}
      />
      <Outlet />
    </div>
  );
}
