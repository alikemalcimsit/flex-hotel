/**
 * Tarayıcının tanıtım metninden (User-Agent) kısa cihaz adı: "Chrome · Windows" (modül 71, oturum listesi). Tanınmazsa null;
 * ekran "Bilinmeyen cihaz" der. Yalnız gösterim içindir: metni istemci yazar, güvenlik kararı buna dayanmaz.
 */

/** Sıra önemli: Edge ve Opera kendini Chrome, Chrome da kendini Safari diye tanıtır. */
const BROWSERS = [
  [/\bEdgA?\/|EdgiOS\//, 'Edge'],
  [/\bOPR\/|\bOpera\b/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/\bFirefox\/|FxiOS\//, 'Firefox'],
  [/\bChrome\/|CriOS\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

const SYSTEMS = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Mac OS X|Macintosh/, 'Mac'],
  [/Linux/, 'Linux'],
];

const nameOf = (table, text) => table.find(([pattern]) => pattern.test(text))?.[1] ?? null;

/** @param {string | null | undefined} userAgent @returns {string | null} */
export function deviceLabel(userAgent) {
  if (!userAgent) return null;
  const parts = [nameOf(BROWSERS, userAgent), nameOf(SYSTEMS, userAgent)].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}
