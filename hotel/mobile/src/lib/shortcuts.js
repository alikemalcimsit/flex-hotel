import { navKey } from '../../../frontend/src/i18n/keys.js';

/**
 * Ana ekrandaki kısayollar: rolün gün içinde en çok açtığı ekranlar. Yalnız kişinin menüsünde olanlar çizilir (izin, lisans,
 * tesis türü); eksilen yer menünün başından tamamlanır. Alt sayfa da olabilir.
 */
const ROLE_PATHS = Object.freeze({
  ADMIN: ['/', '/onaylar', '/oda-plani', '/rezervasyonlar', '/mesajlar', '/raporlar'],
  MANAGER: ['/', '/onaylar', '/oda-plani', '/rezervasyonlar', '/mesajlar', '/raporlar'],
  FRONT_DESK: ['/on-buro', '/oda-plani', '/rezervasyonlar', '/mesajlar', '/istekler', '/misafirler'],
  HOUSEKEEPING: ['/kat-hizmetleri/gorevlerim', '/kat-hizmetleri', '/teknik-servis', '/kayip-esya', '/ek-hizmetler', '/istekler'],
  ACCOUNTING: ['/kasa', '/faturalar', '/muhasebe', '/onaylar', '/folyolar', '/raporlar'],
  FNB: ['/pos', '/mutfak', '/stok', '/etkinlikler', '/satin-alma', '/istekler'],
});

const SHORTCUT_COUNT = 6;

/**
 * @param {string | undefined} role
 * @param {ReadonlyArray<{ items: ReadonlyArray<{ to: string, label: string, icon: string, children?: ReadonlyArray<any> }> }>} sections kişinin görebildiği menü
 */
export function shortcutsFor(role, sections) {
  const items = sections.flatMap((section) => section.items);
  const pages = items.flatMap((item) => [item, ...(item.children ?? [])]);
  const wanted = (ROLE_PATHS[/** @type {keyof typeof ROLE_PATHS} */ (role)] ?? []).map((path) => pages.find((page) => page.to === path)).filter(Boolean);
  return [...new Set([...wanted, ...items])].slice(0, SHORTCUT_COUNT);
}

/** Türkçe büyük/küçük harfe takılmadan arama. @param {string} text */
const plain = (text) => text.toLocaleLowerCase('tr');

/**
 * Menüde arama: alt sayfalar da bulunur ("vergi" → Ayarlar › Vergiler).
 * @param {ReadonlyArray<any>} sections @param {string} term @param {(key: string, fallback: string) => string} t
 */
export function searchMenu(sections, term, t) {
  const wanted = plain(term.trim());
  if (!wanted) return [];
  return sections.flatMap((section) =>
    section.items.flatMap((item) => {
      const parent = t(navKey(item), item.label);
      const own = { to: item.to, icon: item.icon, label: parent, parent: null };
      const children = (item.children ?? []).map((child) => ({ to: child.to, icon: child.icon ?? item.icon, label: t(navKey(child, item), child.label), parent }));
      return [own, ...children].filter((entry) => plain(entry.label).includes(wanted));
    }),
  );
}
