import { toastError } from '../store/toast.js';
import { apiBlob } from './api.js';

const REVOKE_AFTER_MS = 60_000;

/**
 * Sunucunun ürettiği PDF'i yeni sekmede açar. Sekme tıklama anında açılır ki tarayıcının açılır pencere engeline
 * takılmasın; yine de engellendiyse dosya indirilir.
 * @param {string} path @param {string} fileName uzantısız
 */
export async function openPdf(path, fileName) {
  const tab = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await apiBlob(path));
    if (tab) tab.location.href = url;
    else {
      const link = window.document.createElement('a');
      link.href = url;
      link.download = `${fileName}.pdf`;
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  } catch (error) {
    tab?.close();
    toastError(/** @type {Error} */ (error).message);
  }
}
