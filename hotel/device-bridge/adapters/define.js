import { DeviceAdapterError } from './errors.js';

/**
 * Adaptör kalıbı (modül 62).
 *
 * @typedef {{ message: string, data?: Record<string, unknown> }} AdapterResult
 * @typedef {{
 *   capabilities: readonly string[],
 *   supports: (capability: string) => boolean,
 *   start: () => Promise<unknown>,
 *   stop: () => Promise<unknown>,
 *   status: () => { status: 'ONLINE' | 'OFFLINE' | 'ERROR', message: string } | null,
 *   execute: (capability: string, payload?: Record<string, any>) => Promise<AdapterResult>,
 * }} DeviceAdapter
 *
 * `status` kalıcı bağlantılı adaptörlerde (FIAS) bağlantının durumunu verir; köprü değişince arka uca bildirir. Bağlantısız
 * (istek başına bağlanan) adaptörlerde `null`.
 */

/**
 * @param {{
 *   capabilities: string[],
 *   handlers: Record<string, (payload: Record<string, any>) => Promise<AdapterResult>>,
 *   testConnection: () => Promise<AdapterResult>,
 *   start?: () => Promise<unknown>, stop?: () => Promise<unknown>,
 *   status?: () => { status: 'ONLINE' | 'OFFLINE' | 'ERROR', message: string } | null,
 * }} spec
 * @returns {DeviceAdapter}
 */
export function defineAdapter({ capabilities, handlers, testConnection, start, stop, status }) {
  const caps = Object.freeze([...new Set(['testConnection', ...capabilities])]);
  for (const capability of caps) {
    if (capability !== 'testConnection' && capability !== 'callRecords' && typeof handlers[capability] !== 'function') throw new Error(`Adaptörde "${capability}" işleyicisi yok`);
  }
  return Object.freeze({
    capabilities: caps,
    supports: (capability) => caps.includes(capability),
    start: start ?? (async () => undefined),
    stop: stop ?? (async () => undefined),
    status: status ?? (() => null),
    async execute(capability, payload = {}) {
      if (!caps.includes(capability) || capability === 'callRecords') throw new DeviceAdapterError(`Bu cihaz "${capability}" işlemini desteklemiyor`, { code: 'UNSUPPORTED' });
      if (capability === 'testConnection') return testConnection();
      return handlers[capability](payload);
    },
  });
}

/** Zorunlu yük alanı. @param {Record<string, any>} payload @param {string} key */
export function required(payload, key) {
  const value = payload[key];
  if (value === null || value === undefined || value === '') throw new DeviceAdapterError(`Komutta "${key}" eksik`, { code: 'BAD_PAYLOAD' });
  return value;
}
