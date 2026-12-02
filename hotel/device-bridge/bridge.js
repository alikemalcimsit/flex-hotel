import { hostname as osHostname } from 'node:os';
import { createAdapter } from './adapters/index.js';
import { asAdapterError } from './adapters/errors.js';
import { ACTION_CAPABILITY } from './capabilities.js';
import { localWallNow } from './protocols/text.js';

/**
 * Donanım köprüsü istemcisi (modül 62).
 *
 * Otelin yerel ağındaki bir bilgisayarda çalışır; buluta **yalnız dışarı doğru** HTTPS ile bağlanır (otelin güvenlik duvarında
 * kapı açmak gerekmez):
 *
 * 1. `GET /device-bridge/config` — bu köprüye atanmış cihazlar, sağlayıcı adaptörü, bağlantı ayarları (sırlar dahil; yalnız
 *    bellekte tutulur). Ayar sürümü değişince yeniden çekilir; adaptörü değişen cihaz yeniden başlatılır.
 * 2. `POST /device-bridge/poll` (uzun bekleme, en çok ~25 sn) — kalp atışı + değişen cihaz durumları + cihaz olayları
 *    (santralin konuşma kaydı vb.) gider; sırası gelen komutlar gelir.
 * 3. Her komut cihazın adaptöründe yeteneğe göre çalıştırılır; sonuç `POST /device-bridge/commands/:id/result`.
 *
 * Hata: bağlantı koparsa artan bekleme (2 sn → 60 sn) ile yeniden dener; 401 (anahtar iptal) olursa durur.
 *
 * @typedef {(method: 'GET' | 'POST', path: string, body?: unknown) => Promise<any>} BridgeTransport
 */

export const BRIDGE_VERSION = '0.1.0';
const POLL_WAIT_SECONDS = 25;
const MAX_BACKOFF_MS = 60_000;
const MAX_QUEUED_EVENTS = 500;

/**
 * Bir komutu adaptörde çalıştırır; hata fırlatmaz, sonucu döner (köprü ve arka ucun bulut çalıştırıcısı ortak kullanır).
 * @param {import('./adapters/define.js').DeviceAdapter} adapter
 * @param {{ action: string, payload?: Record<string, any> }} command
 * @param {{ now?: () => string }} [options]
 * @returns {Promise<{ ok: true, message: string, data: Record<string, unknown> | null } | { ok: false, code: string, message: string, retryable: boolean }>}
 */
export async function executeCommand(adapter, command, { now = () => localWallNow() } = {}) {
  const capability = ACTION_CAPABILITY[/** @type {keyof typeof ACTION_CAPABILITY} */ (command.action)];
  if (!capability) return { ok: false, code: 'UNKNOWN_ACTION', message: `Bilinmeyen komut: ${command.action}`, retryable: false };
  const payload = command.payload ?? {};
  // Zamanı geçmiş komut (ör. köprü kapalıyken kaçan uyandırma) çalıştırılmaz.
  if (payload.notAfter && now() > String(payload.notAfter)) return { ok: false, code: 'EXPIRED', message: `Komutun süresi geçti (${String(payload.notAfter).replace('T', ' ')}); çalıştırılmadı`, retryable: false };
  try {
    const result = await adapter.execute(capability, payload);
    return { ok: true, message: result.message, data: result.data ?? null };
  } catch (error) {
    const err = asAdapterError(error);
    return { ok: false, code: err.code, message: err.message.slice(0, 500), retryable: err.retryable };
  }
}

/**
 * HTTPS taşıyıcı: arka ucun `{ success, data }` zarfını açar.
 * @param {{ baseUrl: string, token: string, timeoutMs?: number, fetchImpl?: typeof fetch }} options
 * @returns {BridgeTransport}
 */
export function httpTransport({ baseUrl, token, timeoutMs = (POLL_WAIT_SECONDS + 15) * 1000, fetchImpl = fetch }) {
  const root = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return async (method, path, body) => {
    const response = await fetchImpl(new URL(path.replace(/^\//, ''), root), {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': `flexhotel-device-bridge/${BRIDGE_VERSION}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok || !json?.success) throw Object.assign(new Error(json?.error ?? `Sunucu ${response.status} döndü`), { status: response.status, code: json?.code ?? 'HTTP' });
    return json.data;
  };
}

/**
 * @param {{ transport: BridgeTransport, logger?: { info?: Function, warn?: Function, error?: Function }, hostname?: string,
 *   adapterFactory?: typeof createAdapter, sleep?: (ms: number) => Promise<void> }} options
 */
export function createBridge({ transport, logger, hostname = osHostname(), adapterFactory = createAdapter, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  /** @type {Map<string, { fingerprint: string, adapter: import('./adapters/define.js').DeviceAdapter | null, error: string | null, reported: string | null }>} */
  const devices = new Map();
  /** @type {Array<Record<string, unknown>>} */
  let events = [];
  let configVersion = null;
  let running = false;

  /** @param {string} deviceId @returns {(event: Record<string, any>) => void} */
  const eventSink = (deviceId) => (event) => {
    if (events.length >= MAX_QUEUED_EVENTS) events = events.slice(1);
    events.push({ ...event, deviceId, occurredAt: event.at ?? localWallNow() });
  };

  async function syncConfig() {
    const config = await transport('GET', '/device-bridge/config');
    const seen = new Set();
    for (const device of config.devices ?? []) {
      seen.add(device.id);
      const fingerprint = JSON.stringify([device.adapter, device.config, device.secrets]);
      const current = devices.get(device.id);
      if (current?.fingerprint === fingerprint) continue;
      await current?.adapter?.stop().catch(() => undefined);
      try {
        const adapter = adapterFactory(device.adapter, { config: device.config ?? {}, secrets: device.secrets ?? {}, logger, onEvent: eventSink(device.id) });
        await adapter.start();
        devices.set(device.id, { fingerprint, adapter, error: null, reported: null });
        logger?.info?.({ deviceId: device.id, adapter: device.adapter }, `Cihaz hazır: ${device.name}`);
      } catch (error) {
        const message = `Adaptör başlatılamadı: ${/** @type {Error} */ (error).message}`;
        devices.set(device.id, { fingerprint, adapter: null, error: message, reported: null });
        logger?.warn?.({ deviceId: device.id, err: error }, message);
      }
    }
    for (const [id, entry] of devices) {
      if (seen.has(id)) continue;
      await entry.adapter?.stop().catch(() => undefined);
      devices.delete(id);
    }
    configVersion = config.configVersion ?? null;
  }

  /** Değişen cihaz durumları (yalnız değişince gider: "durum değişince yaz, ham akış değil"). */
  function changedStatuses() {
    const statuses = [];
    for (const [deviceId, entry] of devices) {
      const state = entry.adapter ? entry.adapter.status() : { status: 'ERROR', message: entry.error ?? 'Adaptör yok' };
      if (!state) continue;
      const key = `${state.status}|${state.message}`;
      if (entry.reported === key) continue;
      entry.reported = key;
      statuses.push({ deviceId, status: state.status, message: state.message });
    }
    return statuses;
  }

  /** @param {any} command */
  async function runCommand(command) {
    let entry = devices.get(command.deviceId);
    if (!entry) {
      await syncConfig();
      entry = devices.get(command.deviceId);
    }
    const outcome = entry?.adapter
      ? await executeCommand(entry.adapter, command)
      : { ok: false, code: 'NO_ADAPTER', message: entry?.error ?? 'Cihaz bu köprüde tanımlı değil', retryable: true };
    await transport('POST', `/device-bridge/commands/${command.id}/result`, outcome);
    logger?.info?.({ commandId: command.id, action: command.action, ok: outcome.ok }, outcome.message);
    return outcome;
  }

  /**
   * Bir tur: kalp atışı + durumlar + olaylar → komutlar → sonuçlar.
   * @param {{ wait?: number }} [options] `wait`: sunucunun komut beklemesi (sn)
   */
  async function runOnce({ wait = POLL_WAIT_SECONDS } = {}) {
    if (configVersion === null) await syncConfig();
    const outgoing = events;
    events = [];
    let reply;
    try {
      reply = await transport('POST', '/device-bridge/poll', { version: BRIDGE_VERSION, hostname, configVersion, wait, statuses: changedStatuses(), events: outgoing });
    } catch (error) {
      // Gönderilemeyen olaylar kaybolmasın; durumlar bir sonraki turda yeniden gitsin.
      events = [...outgoing, ...events].slice(-MAX_QUEUED_EVENTS);
      for (const entry of devices.values()) entry.reported = null;
      throw error;
    }
    if (reply.configVersion !== configVersion) await syncConfig();
    const results = [];
    for (const command of reply.commands ?? []) results.push(await runCommand(command));
    return results;
  }

  async function start() {
    running = true;
    let backoff = 2_000;
    while (running) {
      try {
        await runOnce();
        backoff = 2_000;
      } catch (error) {
        const err = /** @type {any} */ (error);
        if (err?.status === 401) {
          logger?.error?.({ err }, 'Köprü anahtarı geçersiz ya da iptal edilmiş; FlexHotel → Donanım → Köprüler ekranından yeni anahtar alın');
          running = false;
          break;
        }
        logger?.warn?.({ err }, `Sunucuya ulaşılamadı; ${Math.round(backoff / 1000)} sn sonra tekrar`);
        await sleep(backoff);
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      }
    }
  }

  async function stop() {
    running = false;
    for (const entry of devices.values()) await entry.adapter?.stop().catch(() => undefined);
    devices.clear();
  }

  return { runOnce, start, stop, syncConfig, devices };
}
