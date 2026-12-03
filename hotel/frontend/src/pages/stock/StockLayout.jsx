import { Outlet } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { useStockLive } from '../../lib/kitchen.js';

/**
 * Stok sayfalarının kabuğu (modül 45 çekirdek + modül 44): depo bazında mevcut ve değer (hareketli ortalama
 * maliyet), hareketler (mal kabul girişi, elle çıkış / fire / transfer, satış düşümü, sayım farkı), sayım,
 * maliyet raporu, depolar ve satış noktası → depo eşlemesi.
 */
export function StockLayout() {
  const t = useT();
  useStockLive();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('stock.page.title')} description={t('stock.page.description')} />
      <TabNav
        label={t('stock.page.tabs')}
        tabs={[
          { to: '/stok', label: t('stock.page.levels'), icon: 'package', end: true },
          { to: '/stok/hareketler', label: t('stock.page.movements'), icon: 'list' },
          { to: '/stok/sayim', label: t('stock.page.counts'), icon: 'clipboard' },
          { to: '/stok/maliyet', label: t('stock.page.cost'), icon: 'chart' },
          { to: '/stok/depolar', label: t('stock.page.warehouses'), icon: 'building' },
        ]}
      />
      <Outlet />
    </div>
  );
}
