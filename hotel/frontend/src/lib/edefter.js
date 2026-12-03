import { getIntlLocale } from '../i18n/current.js';
import { apiBlob } from './api.js';
import { toastError } from '../store/toast.js';

/**
 * e-Defter (modül 49): sorgu anahtarları `ledger` kökünde (genel muhasebenin canlı kanalı `edefter.changed`i de taşır),
 * durum rozeti renkleri, dosya indirme.
 */

export const edefterKeys = Object.freeze({
  periods: ['ledger', 'edefter', 'periods'],
  /** @param {string} period */
  period: (period) => ['ledger', 'edefter', 'period', period],
  settings: ['ledger', 'edefter', 'settings'],
});

export const EDEFTER_STATUS_TONES = Object.freeze({
  NOT_GENERATED: 'neutral',
  GENERATED: 'info',
  SENDING: 'sky',
  SENT: 'warning',
  BERAT_RECEIVED: 'success',
  FAILED: 'danger',
});

export const EDEFTER_PROVIDER_STATUS_TONES = Object.freeze({ READY: 'success', DOCS_PENDING: 'warning' });

/** Bayt → "12,4 KB" / "3,1 MB". @param {number} bytes */
export function fileSizeText(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const locale = getIntlLocale();
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
}

/**
 * Oturumla dosya indirir (`<a href>` yetki başlığı gönderemez). @param {string} path @param {string} fileName
 */
export async function downloadEdefterFile(path, fileName) {
  try {
    const blob = await apiBlob(path);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    toastError(/** @type {Error} */ (error).message);
  }
}
