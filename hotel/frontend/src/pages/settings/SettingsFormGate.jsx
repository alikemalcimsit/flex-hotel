import { Outlet } from 'react-router-dom';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Tanım ve form sekmelerinin kilidi (modül 71): ayarları değiştirme izni olmayan (destek oturumu) sayfayı görür, alanlar ve
 * düğmeler kapalıdır. Yönetici bu sekmelere hep bu izinle girer; sekmelerin kendisi ayrıca denetlemez.
 */
export function SettingsFormGate() {
  const canManage = useCan()(PERMISSIONS.SETTINGS_MANAGE);
  return (
    <fieldset disabled={!canManage} className="contents">
      <Outlet />
    </fieldset>
  );
}
