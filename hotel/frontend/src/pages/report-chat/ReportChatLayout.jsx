import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { REPORT_CHAT_PATH, REVENUE_REPORT_PATH, SAVED_REPORTS_PATH } from '../../lib/reportChat.js';
import { useReportChatLive } from '../../lib/reportChatQueries.js';
import { REPORT_DESIGNER_PATH } from '../../lib/reportDesigner.js';

/**
 * Raporların kabuğu: rapor asistanı (modül 24), rapor tasarımcısı (modül 26), kayıtlı raporlar (ikisi birlikte).
 * Soru sormak AI bütçesi harcar (`reports.ask`); tasarlamak, kayıtlı raporu görmek / çalıştırmak harcamaz
 * (`reports.view`; tasarımcıda kaynağın kendi yetkisi de).
 */
export function ReportChatLayout() {
  const t = useT();
  useReportChatLive();
  const can = useCan();
  const tabs = [
    can(PERMISSIONS.REPORTS_ASK) && { to: REPORT_CHAT_PATH, label: t('reportChat.layout.assistant'), icon: 'sparkles' },
    can(PERMISSIONS.REPORTS_VIEW) && { to: REPORT_DESIGNER_PATH, label: t('reportChat.layout.designer'), icon: 'sliders' },
    can(PERMISSIONS.REPORTS_VIEW) && { to: SAVED_REPORTS_PATH, label: t('reportChat.layout.saved'), icon: 'fileText' },
    can(PERMISSIONS.REPORTS_VIEW) && { to: REVENUE_REPORT_PATH, label: t('reportChat.layout.revenue'), icon: 'chart' },
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('reportChat.layout.title')}
        description={t('reportChat.layout.description')}
      />
      <TabNav label={t('reportChat.layout.tabs')} tabs={tabs} />
      <Outlet />
    </div>
  );
}
