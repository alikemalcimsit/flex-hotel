/**
 * Donanım köprüsü paketi (modül 62): protokol adaptörleri ve köprü istemcisi. Arka uç Test adaptörünü ve yetenek eşlemesini
 * buradan kullanır; otelin bilgisayarında `cli.js` çalışır.
 */
export { ADAPTER_FACTORIES, createAdapter, DeviceAdapterError, asAdapterError } from './adapters/index.js';
export { ACTION_CAPABILITY } from './capabilities.js';
export { BRIDGE_VERSION, createBridge, executeCommand, httpTransport } from './bridge.js';
