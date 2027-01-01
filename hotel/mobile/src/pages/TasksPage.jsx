import { Navigate } from 'react-router-dom';
import { useT } from '@panel/i18n/index.jsx';
import { isPathLicensed } from '@panel/layout/navigation.js';
import { PERMISSIONS, useCan } from '@panel/lib/permissions.js';
import { MyHousekeepingTasksTab } from '@panel/pages/housekeeping/MyHousekeepingTasksTab.jsx';
import { useAuthStore } from '@panel/store/auth.js';

/** Kat görevlisinin işleri: panelin aynı ekranı, internetsiz de açılır. */
export function TasksPage() {
  const t = useT();
  const canWork = useCan()(PERMISSIONS.HOUSEKEEPING_OPERATE);
  const isLicensed = isPathLicensed('/kat-hizmetleri', useAuthStore((s) => s.modules));
  if (!canWork || !isLicensed) return <Navigate to="/" replace />;
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[1.6rem] font-bold leading-tight text-ink">{t('mobile.tasks.title')}</h1>
      <MyHousekeepingTasksTab />
    </div>
  );
}
