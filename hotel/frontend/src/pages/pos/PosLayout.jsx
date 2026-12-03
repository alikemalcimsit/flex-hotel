import { Navigate, Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { DELIVERY_PATH } from '../../lib/delivery.js';
import { KDS_PATH } from '../../lib/kds.js';
import { usePosLive } from '../../lib/pos.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Restoran sayfasının kabuğu (modül 39): başlık ve yetkiye göre sekmeler — terminal (masa
 * planı), mutfak ekranı (modül 40; kabuksuz tam genişlik), oda servisi (modül 41), paket servis
 * (modül 42), adisyonlar, vardiyalar, satış raporu, tanımlar. Kanal burada dinlenir: alt sekmelerin
 * hepsi `['pos', ...]` anahtarındadır.
 */
export function PosLayout() {
  const t = useT();
  const can = useCan();
  const { isLive } = usePosLive();
  const operate = can(PERMISSIONS.POS_OPERATE);
  const report = can(PERMISSIONS.POS_REPORT);
  const tabs = [
    operate && { to: '/pos/masalar', label: t('pos.layout.tables'), icon: 'utensils' },
    operate && { to: KDS_PATH, label: t('pos.layout.kds'), icon: 'bell' },
    (operate || report) && { to: '/pos/oda-servisi', label: t('pos.outletKind.ROOM_SERVICE'), icon: 'bed' },
    (operate || report) && { to: DELIVERY_PATH, label: t('pos.outletKind.DELIVERY'), icon: 'truck' },
    (operate || report) && { to: '/pos/adisyonlar', label: t('pos.layout.checks'), icon: 'list' },
    (operate || report) && { to: '/pos/vardiyalar', label: t('pos.layout.shifts'), icon: 'clock' },
    report && { to: '/pos/rapor', label: t('pos.layout.sales'), icon: 'chart' },
    can(PERMISSIONS.POS_SETUP) && { to: '/pos/tanimlar', label: t('pos.layout.setup'), icon: 'settings' },
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('pos.layout.title')}
        description={t('pos.layout.description')}
      />
      <TabNav label={t('pos.layout.tabs')} tabs={tabs} />
      <Outlet context={{ isLive }} />
    </div>
  );
}

/** `/pos`: yetkiye göre ilk sekme (garson masa planı, raporcu adisyonlar, tanımcı tanımlar). */
export function PosHome() {
  const can = useCan();
  const to = can(PERMISSIONS.POS_OPERATE) ? 'masalar' : can(PERMISSIONS.POS_REPORT) ? 'adisyonlar' : 'tanimlar';
  return <Navigate to={to} replace />;
}
