import { edmEdefterProvider, izibizEdefterProvider, logoEdefterProvider, sovosEdefterProvider, turkcellEdefterProvider, uyumsoftEdefterProvider } from './integrators.js';
import { manualEdefterProvider } from './manual.js';
import { testEdefterProvider } from './test.js';

export { EdefterProviderError } from './errors.js';

/**
 * e-Defter sağlayıcıları (modül 49). Servis yalnız bu arayüzü bilir; otel ayardan seçer, kimlik bilgilerini kendisi girer.
 *
 * @typedef {{ hotelId: string, environment: 'TEST' | 'LIVE', credentials: { username: string | null, password: string | null, apiKey: string | null } | null,
 *   entityTitle: string, now: Date }} EdefterContext
 * @typedef {{ name: string, xml: string }} EdefterFile
 * @typedef {{
 *   period: string, taxNumber: string,
 *   parts: Array<{ part: string, files: { Y: EdefterFile, K: EdefterFile, YB: EdefterFile, KB: EdefterFile } }>,
 *   report: EdefterFile,
 *   rebuildBerat: (partIndex: number, kind: 'Y' | 'K', options: { defterBytes: number, signatureValue: string | null }) => string,
 * }} EdefterBundle
 * @typedef {{ ref: string, state: 'SENT' | 'BERAT_RECEIVED', message: string, signed?: EdefterFile[], berats?: EdefterFile[] }} EdefterSendResult
 * @typedef {{
 *   name: string,
 *   testConnection: (context: EdefterContext) => Promise<{ ok: boolean, message: string }>,
 *   send: (context: EdefterContext, bundle: EdefterBundle) => Promise<EdefterSendResult>,
 *   status: (context: EdefterContext, request: { ref: string }) => Promise<{ state: 'SENT' | 'BERAT_RECEIVED', message: string, berats?: EdefterFile[] }>,
 * }} EdefterProvider
 */

/** @type {Record<string, EdefterProvider>} */
const PROVIDERS = Object.freeze({
  TEST: testEdefterProvider,
  MANUAL: manualEdefterProvider,
  TURKCELL: turkcellEdefterProvider,
  UYUMSOFT: uyumsoftEdefterProvider,
  IZIBIZ: izibizEdefterProvider,
  LOGO: logoEdefterProvider,
  SOVOS: sovosEdefterProvider,
  EDM: edmEdefterProvider,
});

/** @param {string} name @returns {EdefterProvider | null} */
export function edefterProviderFor(name) {
  return PROVIDERS[name] ?? null;
}
