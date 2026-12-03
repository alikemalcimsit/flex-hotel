import { Link } from 'react-router-dom';
import { Button } from '@hotelos/ui';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { DELIVERY_HISTORY_PATH, DELIVERY_PATH, NEW_DELIVERY_PATH } from '../../lib/delivery.js';
import { ONLINE_ORDER_SETTINGS_PATH } from '../../lib/onlineOrder.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Paket servis sayfalarının alt sekmeleri (modül 42): pano ve geçmiş; yeni sipariş düğmesi yalnızca garsona
 * (`pos.operate`; sunucu da reddeder).
 */
export function DeliveryTabs() {
  const t = useT();
  const operate = useCan()(PERMISSIONS.POS_OPERATE);
  const tabs = [
    { to: DELIVERY_PATH, label: t('pos.delivery.board'), icon: 'dashboard', end: true },
    { to: DELIVERY_HISTORY_PATH, label: t('pos.delivery.history'), icon: 'list' },
    // Online sipariş sayfasının ayarı ve bağlantısı (modül 42'nin public sayfası).
    { to: ONLINE_ORDER_SETTINGS_PATH, label: t('pos.delivery.online'), icon: 'globe' },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <TabNav label={t('pos.delivery.tabs')} tabs={tabs} />
      {operate && (
        <Link to={NEW_DELIVERY_PATH}>
          <Button type="button" icon="plus">
            {t('pos.delivery.new')}
          </Button>
        </Link>
      )}
    </div>
  );
}
