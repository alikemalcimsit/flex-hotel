/**
 * Kamera görüntüsünden kare kod / barkod okuma. Tarayıcının kendi okuyucusu (`BarcodeDetector`, Android) istenen
 * türleri tanıyorsa o kullanılır; yoksa (iPhone, Windows) `codeDecoder.js` yüklenir. İkisi de cihazda okur, görüntü
 * dışarı gitmez. Ekran `components/CodeScanner.jsx`.
 */

/** Etiketlerimiz ve bağlantılar. */
export const QR_FORMATS = Object.freeze(['qr_code']);
/** Ürün, minibar ve depo barkodları. */
export const PRODUCT_FORMATS = Object.freeze(['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf']);

/** Tarayıcının tür adı → çözücünün tür adı. */
export const DECODER_FORMATS = Object.freeze({ qr_code: 'QRCode', ean_13: 'EAN13', ean_8: 'EAN8', upc_a: 'UPCA', upc_e: 'UPCE', code_128: 'Code128', code_39: 'Code39', itf: 'ITF' });

/** Aynı kod görüntüden bu kadar süre çıkmadan yeniden bildirilmez. */
const REPEAT_MS = 2_500;

/**
 * Etiket kamerada dururken aynı kod bir kez bildirilir; görüntüden çıkıp yeniden girince bir daha.
 * @returns {(value: string, now: number) => boolean} bildirilsin mi
 */
export function createRepeatGuard() {
  let last = { value: '', seenAt: -Infinity };
  return (value, now) => {
    const isNew = value !== last.value || now - last.seenAt > REPEAT_MS;
    last = { value, seenAt: now };
    return isNew;
  };
}

/** @param {readonly string[]} formats @returns {Promise<((video: HTMLVideoElement) => Promise<string | null>) | null>} */
async function openBuiltIn(formats) {
  const Detector = /** @type {any} */ (globalThis).BarcodeDetector;
  const known = (await Detector?.getSupportedFormats().catch(() => [])) ?? [];
  if (!formats.every((format) => known.includes(format))) return null;
  const detector = new Detector({ formats });
  return async (video) => (await detector.detect(video))[0]?.rawValue || null;
}

/**
 * Okuyucuyu hazırlar. Dönen işlev görüntünün o anki karesine bakar; kod yoksa ya da kare hazır değilse `null`.
 * @param {readonly string[]} formats
 * @returns {Promise<(video: HTMLVideoElement | null) => Promise<string | null>>} çözücü indirilemezse hata
 */
export async function openCodeReader(formats) {
  const read = (await openBuiltIn(formats)) ?? (await (await import('./codeDecoder.js')).openDecoder(formats.map((format) => DECODER_FORMATS[format])));
  return async (video) => {
    if (!video?.videoWidth) return null;
    try {
      return await read(video);
    } catch {
      return null;
    }
  };
}
