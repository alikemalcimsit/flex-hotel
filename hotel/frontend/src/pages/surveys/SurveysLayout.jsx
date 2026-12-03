import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useSurveysLive } from '../../lib/surveys.js';

/**
 * Anket sayfalarının kabuğu (modül 55): rapor, cevaplar, takip, tasarım, ayarlar. Hepsi `surveys.view` ile görünür;
 * tasarım ve ayar düzenlemesi `surveys.setup`, takip işlemleri `surveys.follow_up` ister (düğmeler sayfada gizlenir).
 */
export function SurveysLayout() {
  const t = useT();
  useSurveysLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('surveys.layout.title')}
        description={t('surveys.layout.description')}
      />
      <TabNav
        label={t('surveys.layout.tabs')}
        tabs={[
          { to: '/anketler/rapor', label: t('surveys.layout.tabReport'), icon: 'chart' },
          { to: '/anketler/cevaplar', label: t('surveys.layout.tabResponses'), icon: 'list' },
          { to: '/anketler/takip', label: t('surveys.layout.tabFollowUps'), icon: 'alertCircle' },
          { to: '/anketler/tasarim', label: t('surveys.layout.tabDesign'), icon: 'pencil' },
          { to: '/anketler/ayarlar', label: t('surveys.layout.tabSettings'), icon: 'settings' },
        ]}
      />
      <Outlet />
    </div>
  );
}
