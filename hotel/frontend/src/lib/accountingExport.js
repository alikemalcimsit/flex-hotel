/**
 * Dış muhasebe aktarımı (modül 96): sorgu anahtarları `ledger` kökünde (genel muhasebenin canlı kanalı
 * `accounting.export.changed`i de taşır, ekran kendiliğinden tazelenir), durum ve hazırlık renkleri.
 */

export const accountingExportKeys = Object.freeze({
  batches: ['ledger', 'export', 'batches'],
  settings: ['ledger', 'export', 'settings'],
  mappings: ['ledger', 'export', 'mappings'],
});

export const EXPORT_STATUS_TONES = Object.freeze({ QUEUED: 'neutral', RUNNING: 'sky', READY: 'success', FAILED: 'danger', CANCELLED: 'warning' });
export const EXPORT_READINESS_TONES = Object.freeze({ READY: 'success', CHECK: 'info', DOCS_PENDING: 'warning' });

/** Hazırlanan parti varken liste sık tazelenir (canlı kanal kopuksa da biter). @param {{ items: Array<{ status: string }> } | undefined} data */
export const exportPollInterval = (data) => (data?.items?.some((row) => row.status === 'QUEUED' || row.status === 'RUNNING') ? 2000 : false);
