import { Navigate, Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { ASSETS_PATH, ASSET_COUNTS_PATH, ASSET_DEFINITIONS_PATH, ASSET_DEPRECIATION_PATH, ASSET_WARRANTY_PATH } from '../../lib/assets.js';
import { useAssetsLive } from '../../lib/assetQueries.js';
import { useAssetAccess } from './AssetFields.jsx';

/**
 * Demirbaş sayfalarının kabuğu (modül 46): liste, sayım, amortisman (VUK yıllık doğrusal), garanti ve tanımlar.
 * Yalnız sayım yetkilisi (etiket okutan personel) sayım sekmesini görür.
 */
export function AssetsLayout() {
  const t = useT();
  useAssetsLive();
  const access = useAssetAccess();
  const tabs = [
    access.view && { to: ASSETS_PATH, label: t('assets.tabs.list'), icon: 'package', end: true },
    access.count && { to: ASSET_COUNTS_PATH, label: t('assets.tabs.counts'), icon: 'clipboard' },
    access.view && { to: ASSET_DEPRECIATION_PATH, label: t('assets.tabs.depreciation'), icon: 'chart' },
    access.view && { to: ASSET_WARRANTY_PATH, label: t('assets.tabs.warranty'), icon: 'alarm' },
    access.view && { to: ASSET_DEFINITIONS_PATH, label: t('assets.tabs.definitions'), icon: 'settings' },
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('assets.page.title')}
        description={t('assets.page.description')}
      />
      <TabNav label={t('assets.page.tabs')} tabs={tabs} />
      <Outlet />
    </div>
  );
}

/**
 * Bölümün açılış sayfası: demirbaşları gören listeyi, yalnız sayım yetkilisi (etiket okutan personel) sayımları görür.
 * @param {{ children: React.ReactNode }} props
 */
export function AssetsHome({ children }) {
  const access = useAssetAccess();
  return access.view ? children : <Navigate to={ASSET_COUNTS_PATH} replace />;
}
