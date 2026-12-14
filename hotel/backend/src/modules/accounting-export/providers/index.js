import { genericCsvProvider } from './generic-csv.js';
import { lucaProvider } from './luca.js';
import { netsisProvider } from './netsis.js';
import { logoProvider, mikroProvider } from './pending.js';

export { csvCell, lineText, trAmount, trDay } from './format.js';
export { lucaRows } from './luca.js';

/**
 * Hedef program adaptörleri (modül 96). Ortak arayüz: normalize edilmiş parti → dosya. `readiness`:
 * READY (kendi biçimimiz) | CHECK (belgelenen kurallarla yazıldı; ilk aktarımda örnek dosyayla doğrulanmalı) |
 * DOCS_PENDING (biçim doğrulanamadı; `build` yok, dosya üretilmez). Ayrıntı: `ACCOUNTING_EXPORT_READINESS`.
 *
 * @typedef {{ code: string, name: string, debit: string, credit: string, description: string | null,
 *   cari: { code: string, name: string, taxNumber: string | null } | null }} ExportLine
 * @typedef {{ number: string, date: string, description: string, reference: string | null, lines: ExportLine[] }} ExportEntry
 * @typedef {{ hotel: { name: string, taxNumber: string | null }, currency: string, batch: { number: string, cutoff: string }, entries: ExportEntry[] }} ExportData
 * @typedef {{ target: string, readiness: 'READY' | 'CHECK' | 'DOCS_PENDING', build: ((data: ExportData) => Promise<{ extension: string, contentType: string, body: Buffer }>) | null }} ExportProvider
 */

/** @type {Record<string, ExportProvider>} */
const PROVIDERS = Object.freeze({
  GENERIC_CSV: genericCsvProvider,
  LUCA: lucaProvider,
  NETSIS: netsisProvider,
  LOGO: logoProvider,
  MIKRO: mikroProvider,
});

/** @param {string} target @returns {ExportProvider | null} */
export const exportProvider = (target) => PROVIDERS[target] ?? null;

/** Ekranın hedef listesi: her hedefin hazır olup olmadığı. */
export const providerReadiness = () => Object.fromEntries(Object.entries(PROVIDERS).map(([target, provider]) => [target, provider.readiness]));
