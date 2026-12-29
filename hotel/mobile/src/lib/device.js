/** Cihazın türü (modül 73). iPad kendini masaüstü Mac gibi tanıtır; dokunmatik ekranından ayırt edilir. @param {Navigator} [nav] */
export const isAppleHandheld = (nav = navigator) => /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);

/**
 * Sunucu derin bağlantıyı tanımayınca panelin sayfası kişiyi `/mobil/index.html?p=<yol>` adresine yollar; uygulama asıl yoluna döner.
 * @param {string} search
 */
export function startPath(search) {
  const wanted = new URLSearchParams(search).get('p') ?? '';
  return wanted.startsWith('/mobil/') && !wanted.startsWith('/mobil/index.html') ? wanted : '/mobil/';
}
