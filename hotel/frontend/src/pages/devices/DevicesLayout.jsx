import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useDevicesLive } from '../../lib/devices.js';

/**
 * Donanım kabuğu (modül 62): cihazlar, köprüler, komutlar. `devices.view` ile görünür; tanım düğmeleri `devices.manage`,
 * tekrar dene / elle yapıldı `devices.operate` ile. Komut, cihaz ve köprü değişince sekmeler canlı tazelenir.
 */
export function DevicesLayout() {
  useDevicesLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Donanım"
        description="Kapı kilidi, santral ve POS cihazı. Girişte kart kodlanır, oda telefonu açılır; çıkışta kapanır. Otelin ağındaki sistemlere köprü üzerinden bağlanılır."
      />
      <TabNav
        label="Donanım sayfaları"
        tabs={[
          { to: '/donanim/cihazlar', label: 'Cihazlar', icon: 'key' },
          { to: '/donanim/kopruler', label: 'Köprüler', icon: 'server' },
          { to: '/donanim/komutlar', label: 'Komutlar', icon: 'list' },
        ]}
      />
      <Outlet />
    </div>
  );
}
