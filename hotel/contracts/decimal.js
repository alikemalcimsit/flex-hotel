/**
 * Ondalık metin normalizasyonu — hem sunucu hem tarayıcı kullanır.
 *
 * Float'a çevirip geri yazmaz: "12345678901234.99" gibi bir değer `Number()`
 * turundan geçtiğinde hassasiyet kaybeder. Burada yalnızca metin üzerinde
 * çalışılıyor.
 */

/**
 * "05.500" → "5.5", "7." → "7", ".5" → "0.5", "-0.000" → "0"
 * @param {string | number} value
 * @returns {string}
 * @throws {Error} sayı olmayan girdi için
 */
export function normalizeDecimalString(value) {
  const trimmed = String(value).trim();
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(trimmed);
  if (!match || (match[2] === '' && (match[3] ?? '') === '')) {
    throw new Error(`Geçersiz sayı: "${value}"`);
  }
  const sign = match[1] === '-' ? '-' : '';
  const whole = (match[2] ?? '').replace(/^0+(?=\d)/, '') || '0';
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  const signed = `${sign}${fraction ? `${whole}.${fraction}` : whole}`;
  // "-0" ve "-0.000" tek bir sıfıra indirgenir; eksi işaretli sıfır saklamıyoruz.
  return signed === '-0' ? '0' : signed;
}

/** Yalnız binlik noktalı tam sayı ("1.000", "-1.250.000"). */
const THOUSANDS_ONLY = /^-?\d{1,3}(\.\d{3})+$/;

/**
 * Elle yazılan sayıyı makine biçimine çevirir (Türkçe yazım): virgül varsa ondalıktır ve noktalar binlik ayırıcıdır
 * ("1.250,50" → "1250.50"); virgülsüz "1.000" yalnız en fazla 2 ondalık kabul eden alanda binliktir — orada ondalık
 * olarak zaten geçersizdi, yorum kayması olmaz. 3+ ondalıklı alanda (kg, oran) "1.250" olduğu gibi kalır. Doğrulamaz:
 * sayı olmayan girdi olduğu gibi döner, hatayı şemanın kalıbı verir.
 * @param {unknown} value
 * @param {number} [maxDecimals] alanın kabul ettiği en fazla ondalık (varsayılan 2: para)
 * @returns {string}
 */
export function normalizeDecimalInput(value, maxDecimals = 2) {
  const text = String(value ?? '').trim().replace(/\s/g, '');
  if (text.includes(',')) return text.replace(/\./g, '').replace(',', '.');
  if (maxDecimals <= 2 && THOUSANDS_ONLY.test(text)) return text.replace(/\./g, '');
  return text;
}
