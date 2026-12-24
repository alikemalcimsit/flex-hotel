import { tNow } from '../i18n/translate.js';
import { useAuthStore } from '../store/auth.js';

/**
 * Tarayıcıda üretilen dosyaların kapısı (modül 71): destek oturumu dosya indiremez. Sunucunun verdiği dosyaları
 * `support-gate.js` kapatır; ekrandaki veriden Excel yazan işlevler bunu başta çağırır.
 */
export function assertDownloadAllowed() {
  if (useAuthStore.getState().support) throw new Error(tNow('layout.support.noDownload'));
}
