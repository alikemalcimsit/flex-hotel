import { MOBILE_APP_PATH } from '@hotelos/hotel-contracts';

/** Telefon uygulaması (modül 73) ayrı bir pakettir: panelin yönlendiricisi oraya geçemez, sayfa baştan açılır. @param {string} path */
export const isMobileAppPath = (path) => path.startsWith(MOBILE_APP_PATH);

/**
 * Oturumu düşen kullanıcı girişten sonra kaldığı sayfaya döner. Yalnız site içi yol kabul edilir ("/rezervasyonlar?x=1");
 * dış adres ("//kotu.site", "https://…") ve giriş sayfasının kendisi panele (`/`) düşer (açık yönlendirme açığı olmasın).
 * @param {unknown} from yönlendirmede taşınan yol
 * @returns {string}
 */
export function safeReturnTo(from) {
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || from.startsWith('/\\')) return '/';
  if (from === '/login' || from.startsWith('/login?') || from.startsWith('/platform')) return '/';
  return from;
}
