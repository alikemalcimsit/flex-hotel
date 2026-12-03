import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Ana sayfa bildirimi (modül 105): tesis henüz kurulmadıysa (oda tipi ve oda yok, tamamlanmış kurulum yok) kurulum
 * sihirbazına yönlendirir. Ayar yönetme izni olmayan kullanıcıya hiç sorulmaz; sorgu hata verirse sessizce gizlenir.
 */
export function SetupNotice() {
  const t = useT();
  const canManage = useCan()(PERMISSIONS.SETTINGS_MANAGE);
  const state = useQuery({ queryKey: ['setup', 'state'], queryFn: () => api('/setup'), enabled: canManage, retry: false });
  if (!canManage || !state.data?.needsSetup) return null;
  return (
    <Alert tone="info" title={t('setup.notice.title')} action={<Link to="/kurulum" className="text-sm font-semibold underline">{t('setup.notice.button')}</Link>}>
      {t('setup.notice.body')}
    </Alert>
  );
}
