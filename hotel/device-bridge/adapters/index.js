import { createAsteriskAmiAdapter } from './asterisk-ami.js';
import { DeviceAdapterError } from './errors.js';
import { createFiasLockAdapter } from './fias-lock.js';
import { createFiasPbxAdapter } from './fias-pbx.js';
import { createSaltoAdapter } from './salto.js';
import { createTestLockAdapter, createTestPaymentAdapter, createTestPbxAdapter } from './test.js';

/**
 * Adaptör kayıt defteri (modül 62): sağlayıcı kataloğundaki (sözleşme → `DEVICE_PROVIDERS[].adapter`) anahtar → fabrika.
 * "Doküman bekliyor" sağlayıcıların adaptörü yoktur; kataloğa girer ama burada bulunmaz (canlıya seçilemez).
 *
 * @typedef {{ config: Record<string, any>, secrets: Record<string, any>, logger?: any, onEvent?: (event: Record<string, any>) => void }} AdapterOptions
 */

/** @type {Record<string, (options: AdapterOptions) => import('./define.js').DeviceAdapter>} */
export const ADAPTER_FACTORIES = Object.freeze({
  TEST_LOCK: createTestLockAdapter,
  TEST_PBX: createTestPbxAdapter,
  TEST_PAYMENT: createTestPaymentAdapter,
  FIAS_LOCK: createFiasLockAdapter,
  FIAS_PBX: createFiasPbxAdapter,
  SALTO_PMS: createSaltoAdapter,
  ASTERISK_AMI: createAsteriskAmiAdapter,
});

/** @param {string} key @param {AdapterOptions} options */
export function createAdapter(key, options) {
  const factory = ADAPTER_FACTORIES[key];
  if (!factory) throw new DeviceAdapterError(`Bu sistem için adaptör yok (${key}); doküman bekleniyor`, { code: 'NO_ADAPTER' });
  return factory({ ...options, config: options.config ?? {}, secrets: options.secrets ?? {} });
}

export { DeviceAdapterError, asAdapterError } from './errors.js';
