/**
 * Arka plan betiğinin saf kararları (modül 73): bildirimin metni ve hangi isteğin önbellekten karşılanacağı.
 */

const TEXTS = Object.freeze({
  tr: { fallback: 'Yeni uyarı', open: 'Ayrıntı için dokunun' },
  en: { fallback: 'New alert', open: 'Tap for details' },
});

/**
 * Sunucudan gelen içerik → telefonda görünen bildirim. Metin gizliyse (`title` boş) yalnız uyarının türü yazar.
 *
 * @param {{ title?: string | null, body?: string | null, kind?: string | null, hotelName?: string | null, locale?: string, urgent?: boolean, tag?: string, url?: string } | null} payload
 * @param {Record<string, Record<string, string>>} labels dil → uyarı türü → etiket
 * @returns {{ title: string, options: NotificationOptions & { renotify?: boolean } }}
 */
export function noticeOf(payload, labels) {
  const locale = payload?.locale === 'en' ? 'en' : 'tr';
  const text = TEXTS[locale];
  const isHidden = !payload?.title;
  const body = [payload?.hotelName, isHidden ? text.open : payload.body].filter(Boolean).join(' · ');
  return {
    title: isHidden ? labels[locale]?.[payload?.kind ?? ''] ?? text.fallback : payload.title,
    options: {
      body,
      lang: locale,
      icon: '/mobil/simge/simge-192.png',
      badge: '/mobil/simge/rozet-96.png',
      ...(payload?.tag ? { tag: payload.tag, renotify: true } : {}),
      requireInteraction: payload?.urgent === true,
      data: { url: appUrlOf(payload?.url) },
    },
  };
}

/** Bildirimden yalnız uygulamanın kendi sayfası açılır. @param {unknown} url */
export const appUrlOf = (url) => (typeof url === 'string' && url.startsWith('/mobil/') ? url : '/mobil/uyarilar');

/**
 * İstek nereden karşılanır: uygulamanın sayfaları her zaman önbellekteki kabuktan açılır (bağlantı yokken de), sürümlü dosyalar
 * önbellekten, gerisi (sunucu istekleri dahil) hiç karışmadan ağdan.
 *
 * @param {{ mode: string, method: string, url: string }} request
 * @param {string} origin
 * @param {readonly string[]} precached
 * @returns {'SHELL' | 'CACHE' | null}
 */
export function sourceOf(request, origin, precached) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== origin) return null;
  if (request.mode === 'navigate') return url.pathname.startsWith('/mobil/') ? 'SHELL' : null;
  return precached.includes(url.pathname) ? 'CACHE' : null;
}
