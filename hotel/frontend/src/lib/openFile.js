import { toastError } from '../store/toast.js';
import { apiBlob } from './api.js';

/** Açılan sekmenin dosyayı okumasına yetecek süre; sonra bellek geri verilir. */
const REVOKE_AFTER_MS = 60_000;

/**
 * Oturumla inen dosyayı yeni sekmede açar (`<a href>` oturum başlığı gönderemez). Sekme baştan açılır ki tarayıcı engellemesin;
 * sunucu şifre ya da onay isterse kapanır, çünkü pencere bu sekmede açılır ve arkada kalırdı. Sekme açılamıyorsa dosya iner.
 *
 * @param {string} path @param {string} fileName uzantısıyla
 */
export async function openFileInTab(path, fileName) {
  let tab = window.open('', '_blank');
  const closeTab = () => {
    tab?.close();
    tab = null;
  };
  try {
    const url = URL.createObjectURL(await apiBlob(path, { onPrompt: closeTab }));
    if (tab) tab.location.href = url;
    else if (!window.open(url, '_blank')) {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  } catch (error) {
    closeTab();
    toastError(/** @type {Error} */ (error).message);
  }
}
