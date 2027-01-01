import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

/** Okunan karenin uzun kenarı: daha büyüğü telefonu yorar, okumayı iyileştirmez. */
const MAX_EDGE = 1280;

/**
 * Kendi okuyucusu olmayan tarayıcılar için çözücü (zxing). Dosyası kendi sunucumuzdan, yalnız kamera açılınca iner.
 * @param {string[]} formats zxing'in tür adları
 * @returns {Promise<(video: HTMLVideoElement) => Promise<string | null>>}
 */
export async function openDecoder(formats) {
  await prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.drawImage(video, 0, 0, width, height);
    const [code] = await readBarcodes(context.getImageData(0, 0, width, height), { formats: /** @type {any} */ (formats), maxNumberOfSymbols: 1 });
    return code?.text || null;
  };
}
