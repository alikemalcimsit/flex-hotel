import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { usePayrollLive } from '../../lib/payroll.js';

/**
 * Bordro sayfalarının kabuğu (modül 51): bordrolar, puantaj ve kalemler, servis payı, ayarlar. Hepsi `payroll.view`
 * ile görünür; yazma düğmeleri izne göre sayfalarda gizlenir.
 */
export function PayrollLayout() {
  usePayrollLive();
  const t = useT();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('payroll.layout.title')} description={t('payroll.layout.description')} />
      <TabNav
        label={t('payroll.layout.tabs')}
        tabs={[
          { to: '/bordro', label: t('payroll.layout.runs'), icon: 'fileText', end: true },
          { to: '/bordro/puantaj', label: t('payroll.layout.attendance'), icon: 'calendar' },
          { to: '/bordro/servis-payi', label: t('payroll.layout.serviceCharge'), icon: 'coins' },
          { to: '/bordro/ayarlar', label: t('payroll.layout.settings'), icon: 'settings' },
        ]}
      />
      <Outlet />
    </div>
  );
}
