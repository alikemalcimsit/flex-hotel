import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useHrLive } from '../../lib/hr.js';

/**
 * İK sayfalarının kabuğu (modül 52): izinler, izin bakiyeleri, vardiya, puantaj, belgeler, ayarlar. Hepsi `hr.view`
 * ile görünür; yazma düğmeleri `hr.manage` iznine göre sayfalarda gizlenir. Personelin kendi sayfası (`/ik/benim`) ayrı.
 */
export function HrLayout() {
  useHrLive();
  const t = useT();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('hr.layout.title')} description={t('hr.layout.description')} />
      <TabNav
        label={t('hr.layout.tabs')}
        tabs={[
          { to: '/ik/izinler', label: t('hr.layout.leaves'), icon: 'sun' },
          { to: '/ik/izin-bakiyeleri', label: t('hr.layout.balances'), icon: 'calendar' },
          { to: '/ik/vardiya', label: t('hr.layout.shifts'), icon: 'clock' },
          { to: '/ik/puantaj', label: t('hr.layout.timesheets'), icon: 'checkCheck' },
          { to: '/ik/belgeler', label: t('hr.layout.documents'), icon: 'fileText' },
          { to: '/ik/ayarlar', label: t('hr.layout.settings'), icon: 'settings' },
        ]}
      />
      <Outlet />
    </div>
  );
}
