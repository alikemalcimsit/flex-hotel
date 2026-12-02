/**
 * Metin yardımcıları (modül 62): kilit / santral sistemleri çoğunlukla 7 bit ASCII bekler. Türkçe harfler katlanır
 * (ğ → g, İ → I…), denetim karakterleri ve alan ayırıcı atılır; misafir adı karta / ekrana bozuk basılmasın.
 */

const TURKISH_FOLD = Object.freeze({ ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U', â: 'a', Â: 'A', î: 'i', Î: 'I', û: 'u', Û: 'U' });

/** Türkçe harfleri ASCII'ye katlar, kalan ASCII dışı harfleri aksanlarından ayırır. @param {string} text */
export function foldToAscii(text) {
  const folded = String(text ?? '').replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (char) => TURKISH_FOLD[char] ?? char);
  return folded.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');
}

/**
 * Alan değeri: denetim karakterleri (0x00–0x1F, 0x7F) ve verilen ayırıcı atılır, uzunluk kırpılır.
 * @param {unknown} value @param {{ separator?: string, max?: number, ascii?: boolean }} [options]
 */
export function cleanField(value, { separator = '|', max = 200, ascii = true } = {}) {
  const text = ascii ? foldToAscii(String(value ?? '')) : String(value ?? '');
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\x00-\x1f\x7f]/g, '').split(separator).join(' ').slice(0, max);
}

/**
 * Otelin duvar saati ("YYYY-AA-GGTSS:dd") → parçalar. Kilit sistemi otelin yerel saatiyle çalışır; arka uç saati otelin saat
 * diliminde gönderir, köprü çevirmez.
 * @param {string} wallTime
 */
export function wallParts(wallTime) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(wallTime ?? ''));
  if (!match) throw new Error(`Geçersiz tarih / saat: ${wallTime}`);
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;
  return { year, month, day, hour, minute, second };
}

/** Şu anki yerel saat (köprünün bilgisayarı otelin saatindedir) duvar saati biçiminde. @param {Date} [now] */
export function localWallNow(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}
