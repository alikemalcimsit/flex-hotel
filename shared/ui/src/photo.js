/**
 * Fotoğrafı yüklemeye hazırlar: uzun kenar sınırına küçültür, JPEG'e çevirir (konum ve cihaz bilgisi — EXIF — bu sırada
 * düşer), önizlemesini üretir. Panel, telefon ve misafir uygulaması aynı kodu kullanır; her ekran kendi sınırını verir.
 * Sunucu türü ve boyutu yeniden denetler.
 */

/** Telefon kamerasının ham dosyası bundan küçüktür; daha büyüğü fotoğraf değildir. */
const MAX_SOURCE_BYTES = 40_000_000;
/** Sıkıştırma kalitesi: önce ilki; sınırı aşarsa adım adım düşer, yetmezse boyut küçülür. */
const QUALITIES = Object.freeze([0.82, 0.72, 0.62, 0.52]);
const THUMB_QUALITIES = Object.freeze([0.7]);
const SHRINK = 0.8;
const MIN_EDGE = 180;

/** Kullanıcıya söylenecek nedenler; metni ekran kendi dilinde yazar. */
export const PHOTO_ERROR = Object.freeze({ NOT_IMAGE: 'notImage', TOO_LARGE: 'tooLarge', UNREADABLE: 'unreadable' });

export class PhotoError extends Error {
  /** @param {string} code `PHOTO_ERROR` değeri */
  constructor(code) {
    super(code);
    this.name = 'PhotoError';
    this.code = code;
  }
}

/**
 * Uzun kenarı sınıra indirir, oranı korur; küçük görüntüyü büyütmez.
 * @param {{ width: number, height: number }} size @param {number} maxEdge
 */
export function fitWithin({ width, height }, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** @param {Blob} file */
async function loadImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Bazı tarayıcılar seçeneği tanımıyor: <img> yolu.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** @param {any} source @param {number} maxEdge @param {number} quality @returns {Promise<Blob>} */
async function encode(source, maxEdge, quality) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, fitWithin(source, maxEdge));
  const context = canvas.getContext('2d');
  // Saydam PNG siyaha dönmesin.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  // iPhone tuval belleğini kendiliğinden geç bırakır; art arda çekimde yer kalmasın diye hemen boşaltılır.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new PhotoError(PHOTO_ERROR.UNREADABLE);
  return blob;
}

/** @param {any} source @param {number} maxEdge @param {number} maxBytes @param {readonly number[]} qualities */
async function encodeWithin(source, maxEdge, maxBytes, qualities) {
  for (let edge = maxEdge; edge >= Math.min(maxEdge, MIN_EDGE); edge = Math.round(edge * SHRINK)) {
    for (const quality of qualities) {
      const blob = await encode(source, edge, quality);
      if (blob.size <= maxBytes) return blob;
    }
  }
  throw new PhotoError(PHOTO_ERROR.TOO_LARGE);
}

/** @param {Blob} blob @returns {Promise<string>} */
function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new PhotoError(PHOTO_ERROR.UNREADABLE));
    reader.readAsDataURL(blob);
  });
}

/**
 * @param {File} file çekilen ya da seçilen dosya
 * @param {{ maxEdge: number, maxBytes: number, thumbEdge: number, thumbBytes: number }} limits
 * @returns {Promise<{ contentType: 'image/jpeg', image: string, thumbnail: string }>}
 * @throws {PhotoError}
 */
export async function preparePhoto(file, limits) {
  if (!file.type.startsWith('image/')) throw new PhotoError(PHOTO_ERROR.NOT_IMAGE);
  if (file.size > MAX_SOURCE_BYTES) throw new PhotoError(PHOTO_ERROR.TOO_LARGE);
  let source;
  try {
    source = await loadImage(file);
  } catch {
    throw new PhotoError(PHOTO_ERROR.UNREADABLE);
  }
  try {
    const image = await encodeWithin(source, limits.maxEdge, limits.maxBytes, QUALITIES);
    const thumbnail = await encodeWithin(source, limits.thumbEdge, limits.thumbBytes, THUMB_QUALITIES);
    return { contentType: 'image/jpeg', image: await toBase64(image), thumbnail: await toBase64(thumbnail) };
  } finally {
    source.close?.();
  }
}
