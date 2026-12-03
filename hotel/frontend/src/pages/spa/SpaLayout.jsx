import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useSpaLive } from '../../lib/spa.js';

/**
 * Spa sayfalarının kabuğu (modül 57): takvim, randevular, dersler, rapor, tanımlar, ayarlar. Hepsi `spa.view` ile
 * görünür; randevu işlemleri `spa.book`, kasa `spa.payment`, fiyat ve bedel kararı `spa.supervise`, tanımlar ve ders
 * programı `spa.setup` ister (düğmeler sayfada gizlenir). Canlı haber bütün spa ekranlarını tazeler.
 */
export function SpaLayout() {
  const t = useT();
  const { isLive } = useSpaLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('spa.layout.title')} description={t('spa.layout.description')} />
      <TabNav
        label={t('spa.layout.tabs')}
        tabs={[
          { to: '/spa', label: t('spa.layout.calendar'), icon: 'calendar', end: true },
          { to: '/spa/randevular', label: t('spa.layout.appointments'), icon: 'list' },
          { to: '/spa/dersler', label: t('spa.layout.sessions'), icon: 'users' },
          { to: '/spa/rapor', label: t('spa.layout.report'), icon: 'chart' },
          { to: '/spa/tanimlar', label: t('spa.layout.setup'), icon: 'sliders' },
          { to: '/spa/ayarlar', label: t('spa.layout.settings'), icon: 'settings' },
        ]}
      />
      <Outlet context={{ isLive }} />
    </div>
  );
}
