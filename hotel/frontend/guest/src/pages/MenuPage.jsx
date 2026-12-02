import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Icon, Spinner } from '@hotelos/ui';
import { assetUrl, publicMenuPath } from '../api.js';
import { FullPageMessage, LanguageSwitch } from '../App.jsx';
import { useI18n } from '../i18n.jsx';
import { useLoad } from '../useLoad.js';

/** Tükendi / fiyat değişikliği sayfa açıkken bu aralıkla tazelenir. */
const REFRESH_MS = 60_000;

/**
 * QR menü (modül 38'in kalanı): masadaki QR ya da otelin web sitesi açar. Oturumsuz, salt okunur — sipariş alınmaz
 * (oda servisi siparişi kendi bağlantısıyla, modül 41). Adres `/misafir/menu/<otel kodu>?nokta=<satış noktası>`:
 * nokta verilirse yalnızca orada satılan gruplar. Ürün görseli, vergi dahil fiyat, tükendi ve reçeteden alerjenler.
 * Ürün adları otelin girdiği dildedir; sayfanın metinleri misafirin dilinde.
 */
export function MenuPage() {
  const { hotelCode } = useParams();
  const [params, setParams] = useSearchParams();
  const outletCode = params.get('nokta') || null;
  const { t, fmt } = useI18n();
  const menu = useLoad(publicMenuPath(hotelCode, outletCode), { intervalMs: REFRESH_MS });
  const [viewing, setViewing] = useState(null);
  const data = menu.data;
  useEffect(() => {
    if (data?.hotelName) document.title = `${data.hotelName} · ${t('menu.title')}`;
  }, [data?.hotelName, t]);

  if (menu.loading && !data) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner label={t('common.loading')} />
      </main>
    );
  }
  if (menu.error && !data) return <FullPageMessage code={menu.error.code} error={menu.error} onRetry={['NETWORK', 'RATE_LIMIT', 'UNKNOWN'].includes(menu.error.code) ? () => menu.reload() : null} />;

  const chooseOutlet = (code) => setParams(code ? { nokta: code } : {}, { replace: true });
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="flex items-center justify-between gap-3 px-5 py-3">
          <span className="min-w-0">
            <span className="block truncate font-brand text-lg font-bold text-ink">{data.hotelName}</span>
            <span className="block text-xs text-ink-muted">{data.outlet ? `${t('menu.title')} · ${data.outlet.name}` : t('menu.title')}</span>
          </span>
          <LanguageSwitch />
        </div>
        {data.categories.length > 1 && (
          <nav aria-label={t('menu.categories')} className="flex gap-2 overflow-x-auto px-5 pb-3">
            {data.categories.map((category) => (
              <a key={category.id} href={`#grup-${category.id}`} className="shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink-soft">
                {category.name}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main className="flex flex-1 flex-col gap-6 px-5 py-5">
        {data.outlets.length > 1 && (
          <div className="flex gap-2 overflow-x-auto" role="group" aria-label={t('menu.outlets')}>
            <Button type="button" size="sm" variant={data.outlet ? 'outline' : 'primary'} onClick={() => chooseOutlet(null)}>
              {t('menu.all')}
            </Button>
            {data.outlets.map((row) => (
              <Button key={row.code} type="button" size="sm" variant={data.outlet?.code === row.code ? 'primary' : 'outline'} onClick={() => chooseOutlet(row.code)}>
                {row.name}
              </Button>
            ))}
          </div>
        )}
        {data.categories.length === 0 && <p className="text-sm text-ink-muted">{t('menu.empty')}</p>}
        {data.categories.map((category) => (
          <section key={category.id} id={`grup-${category.id}`} className="scroll-mt-28">
            <h2 className="mb-3 font-brand text-lg font-bold text-ink">{category.name}</h2>
            <ul className="flex flex-col gap-3">
              {category.items.map((item) => (
                <MenuItemCard key={item.id} item={item} price={fmt.money(item.price, data.currency)} onZoom={() => setViewing(item)} />
              ))}
            </ul>
          </section>
        ))}
        <footer className="flex flex-col gap-1 border-t border-line pt-4 text-xs text-ink-muted">
          <p>{t('menu.taxNote')}</p>
          <p>{t('menu.allergenNote')}</p>
        </footer>
      </main>
      {viewing && <ImageViewer item={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** @param {{ item: any, price: string, onZoom: () => void }} props */
function MenuItemCard({ item, price, onZoom }) {
  const { t } = useI18n();
  return (
    <li className={`flex gap-3 rounded-panel border border-line bg-surface p-3 ${item.soldOut ? 'opacity-60' : ''}`}>
      {item.image && (
        <button type="button" onClick={onZoom} className="size-20 shrink-0 overflow-hidden rounded-item bg-surface-muted" aria-label={t('menu.zoom', { name: item.name })}>
          <img src={assetUrl(item.image.thumb)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        </button>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <span className="font-semibold text-ink">{item.name}</span>
          <span className="shrink-0 font-semibold tabular-nums text-ink">{price}</span>
        </div>
        {item.description && <p className="text-xs text-ink-soft">{item.description}</p>}
        <div className="flex flex-wrap items-center gap-1">
          {item.soldOut && <Badge tone="danger">{t('menu.soldOut')}</Badge>}
          {item.allergens?.map((allergen) => (
            <span key={allergen} className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-ink">
              {t(`allergen.${allergen}`)}
            </span>
          ))}
        </div>
      </div>
    </li>
  );
}

/** Büyük görsel (dokununca ya da kapat ile kapanır). @param {{ item: any, onClose: () => void }} props */
function ImageViewer({ item, onClose }) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={item.name} className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-4" onClick={onClose}>
      <img src={assetUrl(item.image.full)} alt={item.name} className="max-h-[80dvh] max-w-full rounded-item object-contain" />
      <span className="text-center text-sm font-semibold text-white">{item.name}</span>
      <Button type="button" size="sm" variant="outline" onClick={onClose}>
        <Icon name="close" className="size-4" /> {t('menu.close')}
      </Button>
    </div>
  );
}
