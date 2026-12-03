import { randomBytes } from 'node:crypto';
import { currentActor } from '@hotelos/core';
import { DEVICE_BRIDGE_MAX_WAIT_SECONDS, DEVICE_EVENT_TYPE_LABELS, deviceConfigWithDefaults, deviceProvider, parseBridgeToken } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, UnauthorizedError } from '../../lib/errors.js';
import { hashApiKey, sameHash } from '../../lib/webhook-signature.js';
import { writeWithEvents } from '../../lib/write.js';
import { publishCallCharges } from './call-charges.js';
import { claimForBridge, completeCommand, setDeviceStatus } from './dispatcher.js';
import { bridgeView, configVersionOf, logDevice, openSecrets, prisma } from './shared.js';
import { wakeBridge, waitForWork } from './signals.js';

/**
 * Donanım köprüleri (modül 62): tanım, anahtar ve köprünün kendi uçları (ayar, uzun bekleme, sonuç).
 *
 * Anahtar `fdb_<önek>_<sır>`: veritabanında önek (tekil) ve bütün anahtarın SHA-256 özeti; karşılaştırma sabit sürede.
 * Anahtar oluşturulunca / yenilenince **bir kez** döner. İptal edilen köprünün anahtarı 401 alır; komutları üstlenilmez.
 */

const SYSTEM = 'system';
/** Uzun beklemede yeniden denetim aralığı (başka sunucu örneğinde sıraya giren iş için). */
const POLL_RECHECK_MS = 5_000;
/** Bir olay gövdesinde saklanan en fazla alan / uzunluk (köprüden gelen veri dışarıdan sayılır). */
const MAX_EVENT_FIELDS = 15;

/** @returns {{ token: string, prefix: string, hash: string }} */
function newToken() {
  const prefix = randomBytes(6).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(8, '0').slice(0, 8);
  const token = `fdb_${prefix}_${randomBytes(32).toString('base64url')}`;
  return { token, prefix, hash: hashApiKey(token) };
}

const COUNT_DEVICES = { _count: { select: { devices: { where: { deletedAt: null } } } } };

/** @param {string} hotelId */
export async function listBridges(hotelId) {
  const rows = await prisma.deviceBridge.findMany({ where: { hotelId }, include: COUNT_DEVICES, orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }] });
  return { items: rows.map((row) => bridgeView(row)) };
}

/** @param {string} hotelId @param {string} bridgeId */
async function findBridge(client, hotelId, bridgeId) {
  const row = await client.deviceBridge.findFirst({ where: { id: bridgeId, hotelId }, include: COUNT_DEVICES });
  if (!row) throw new NotFoundError('Köprü bulunamadı');
  return row;
}

/** Yeni köprü: anahtar bir kez döner. @param {string} hotelId @param {{ name: string }} input */
export async function createBridge(hotelId, input) {
  const actor = currentActor();
  const { token, prefix, hash } = newToken();
  const row = await writeWithEvents(async (tx, stage) => {
    const created = await tx.deviceBridge.create({ data: { hotelId, name: input.name, tokenPrefix: prefix, tokenHash: hash, createdBy: actor }, include: COUNT_DEVICES });
    await recordAudit(tx, { hotelId, entity: 'DeviceBridge', entityId: created.id, action: 'CREATE', after: { name: input.name, tokenPrefix: prefix } });
    await logDevice(tx, { hotelId, bridgeId: created.id, kind: 'BRIDGE_STATUS', toState: 'NEW', message: `Köprü tanımlandı: ${input.name}`, actor });
    await stage('device.bridge.changed', { hotelId, bridgeId: created.id, status: 'NEW', change: 'CREATED' });
    return created;
  });
  return { bridge: bridgeView(row), token };
}

/** @param {string} hotelId @param {string} bridgeId @param {{ name: string, expectedUpdatedAt: Date }} input */
export async function renameBridge(hotelId, bridgeId, input) {
  const row = await writeWithEvents(async (tx, stage) => {
    const current = await findBridge(tx, hotelId, bridgeId);
    if (current.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError('Köprü bu arada değişti; yenileyip tekrar deneyin');
    const updated = await tx.deviceBridge.update({ where: { id: bridgeId }, data: { name: input.name }, include: COUNT_DEVICES });
    await recordAudit(tx, { hotelId, entity: 'DeviceBridge', entityId: bridgeId, action: 'UPDATE', before: { name: current.name }, after: { name: input.name } });
    await stage('device.bridge.changed', { hotelId, bridgeId, status: bridgeView(updated).status, change: 'RENAMED' });
    return updated;
  });
  return { bridge: bridgeView(row) };
}

/** Anahtarı yeniler (eski anahtar hemen geçersiz). @param {string} hotelId @param {string} bridgeId */
export async function rotateBridgeToken(hotelId, bridgeId) {
  const actor = currentActor();
  const { token, prefix, hash } = newToken();
  const row = await writeWithEvents(async (tx, stage) => {
    const current = await findBridge(tx, hotelId, bridgeId);
    if (current.revokedAt) throw new ConflictError('İptal edilmiş köprünün anahtarı yenilenemez; yeni köprü tanımlayın', 'BRIDGE_REVOKED');
    const updated = await tx.deviceBridge.update({ where: { id: bridgeId }, data: { tokenPrefix: prefix, tokenHash: hash }, include: COUNT_DEVICES });
    await recordAudit(tx, { hotelId, entity: 'DeviceBridge', entityId: bridgeId, action: 'UPDATE', before: { tokenPrefix: current.tokenPrefix }, after: { tokenPrefix: prefix } });
    await logDevice(tx, { hotelId, bridgeId, kind: 'BRIDGE_STATUS', message: 'Köprü anahtarı yenilendi; eski anahtar geçersiz', actor });
    await stage('device.bridge.changed', { hotelId, bridgeId, status: bridgeView(updated).status, change: 'TOKEN_ROTATED' });
    return updated;
  });
  wakeBridge(bridgeId);
  return { bridge: bridgeView(row), token };
}

/** Köprüyü iptal eder: anahtar geçersiz, komutları üstlenilmez; cihazlar başka köprüye atanabilir. @param {string} hotelId @param {string} bridgeId */
export async function revokeBridge(hotelId, bridgeId) {
  const actor = currentActor();
  const row = await writeWithEvents(async (tx, stage) => {
    const current = await findBridge(tx, hotelId, bridgeId);
    if (current.revokedAt) return current;
    const updated = await tx.deviceBridge.update({ where: { id: bridgeId }, data: { revokedAt: new Date(), status: 'REVOKED' }, include: COUNT_DEVICES });
    await recordAudit(tx, { hotelId, entity: 'DeviceBridge', entityId: bridgeId, action: 'UPDATE', before: { revokedAt: null }, after: { revokedAt: updated.revokedAt } });
    await logDevice(tx, { hotelId, bridgeId, kind: 'BRIDGE_STATUS', fromState: current.status, toState: 'REVOKED', message: 'Köprü iptal edildi', actor });
    await stage('device.bridge.changed', { hotelId, bridgeId, status: 'REVOKED', change: 'REVOKED' });
    return updated;
  });
  wakeBridge(bridgeId);
  return { bridge: bridgeView(row) };
}

/* ═══════════════ Köprünün uçları ═══════════════ */

/**
 * `Authorization: Bearer fdb_…` doğrulaması. Biçimi bozuk anahtar veritabanına gitmez.
 * @param {string | undefined} header
 */
export async function authenticateBridge(header) {
  const token = typeof header === 'string' && /^Bearer\s+/i.test(header) ? header.replace(/^Bearer\s+/i, '').trim() : null;
  const parsed = token ? parseBridgeToken(token) : null;
  if (!parsed) throw new UnauthorizedError('Köprü anahtarı gerekli: "Authorization: Bearer fdb_…"');
  const row = await prisma.deviceBridge.findFirst({ where: { tokenPrefix: parsed.prefix } });
  if (!row || !sameHash(row.tokenHash, hashApiKey(token))) throw new UnauthorizedError('Köprü anahtarı geçersiz');
  if (row.revokedAt) throw new UnauthorizedError('Köprü iptal edilmiş; FlexHotel → Donanım → Köprüler ekranından yeni köprü tanımlayın');
  return row;
}

/** Köprünün cihazları (adaptörü olanlar; kapalılar da — bağlantı denemesi açmadan yapılabilsin). @param {any} bridge */
async function bridgeDevices(bridge) {
  const rows = await prisma.device.findMany({ where: { hotelId: bridge.hotelId, bridgeId: bridge.id, deletedAt: null }, orderBy: { createdAt: 'asc' } });
  return rows.filter((row) => deviceProvider(row.provider)?.adapter);
}

/** Köprüye ayar: cihazlar, adaptör, bağlantı alanları (sırlar açılmış). @param {any} bridge */
export async function bridgeConfig(bridge) {
  const devices = await bridgeDevices(bridge);
  return {
    configVersion: configVersionOf(devices),
    devices: devices.map((device) => {
      let secrets = {};
      try {
        secrets = openSecrets(device.secretsSealed);
      } catch {
        secrets = {};
      }
      return { id: device.id, name: device.name, category: device.category, provider: device.provider, adapter: deviceProvider(device.provider).adapter, isEnabled: device.isEnabled, config: deviceConfigWithDefaults(device.provider, device.config ?? {}), secrets };
    }),
  };
}

/**
 * Kalp atışı: son görülme, sürüm, bilgisayar adı. Köprü çevrim dışı / yeni idiyse çevrim içi olur (günlük + olay).
 * @param {any} bridge @param {{ version: string, hostname?: string | null, ip: string }} info
 */
async function touchBridge(bridge, info) {
  const now = new Date();
  const data = { lastSeenAt: now, lastIp: String(info.ip ?? '').slice(0, 64), version: info.version.slice(0, 40), hostname: info.hostname?.slice(0, 120) ?? bridge.hostname };
  if (bridge.status === 'ONLINE') {
    await prisma.deviceBridge.updateMany({ where: { id: bridge.id }, data });
    return;
  }
  await writeWithEvents(async (tx, stage) => {
    const { count } = await tx.deviceBridge.updateMany({ where: { id: bridge.id, revokedAt: null, status: { not: 'ONLINE' } }, data: { ...data, status: 'ONLINE' } });
    if (count === 0) return;
    await logDevice(tx, { hotelId: bridge.hotelId, bridgeId: bridge.id, kind: 'BRIDGE_STATUS', fromState: bridge.status, toState: 'ONLINE', message: `Köprü bağlandı (${data.hostname ?? 'bilgisayar adı yok'}, sürüm ${data.version})`, actor: SYSTEM });
    await stage('device.bridge.changed', { hotelId: bridge.hotelId, bridgeId: bridge.id, status: 'ONLINE', change: 'ONLINE' });
  });
}

/** Köprünün bildirdiği cihaz durumları (değişenler). @param {any} bridge @param {Array<{ deviceId: string, status: string, message: string }>} statuses */
async function applyStatuses(bridge, statuses) {
  if (statuses.length === 0) return;
  const devices = await prisma.device.findMany({ where: { id: { in: statuses.map((row) => row.deviceId) }, hotelId: bridge.hotelId, bridgeId: bridge.id, deletedAt: null } });
  for (const device of devices) {
    const reported = statuses.find((row) => row.deviceId === device.id);
    await writeWithEvents((tx, stage) => setDeviceStatus(tx, stage, device, /** @type {any} */ (reported.status), reported.message || reported.status, `köprü:${bridge.name}`));
  }
}

/** Cihazdan gelen olaylar (konuşma kaydı, uyandırma sonucu, oda durumu) günlüğe; ücretli konuşmalar folyoya (bkz. `call-charges.js`). @param {any} bridge @param {any[]} events */
async function recordEvents(bridge, events) {
  if (events.length === 0) return;
  const devices = await prisma.device.findMany({ where: { hotelId: bridge.hotelId, bridgeId: bridge.id, deletedAt: null }, select: { id: true, category: true, options: true } });
  const ids = new Set(devices.map((row) => row.id));
  const rows = events
    .filter((event) => ids.has(event.deviceId))
    .map((event) => {
      const data = Object.fromEntries(
        Object.entries(event)
          .filter(([key, value]) => key !== 'deviceId' && (value === null || ['string', 'number', 'boolean'].includes(typeof value)))
          .slice(0, MAX_EVENT_FIELDS)
          .map(([key, value]) => [key.slice(0, 40), typeof value === 'string' ? value.slice(0, 120) : value]),
      );
      return {
        hotelId: bridge.hotelId,
        deviceId: event.deviceId,
        bridgeId: bridge.id,
        kind: 'DEVICE_EVENT',
        toState: event.type,
        message: `${DEVICE_EVENT_TYPE_LABELS[event.type] ?? event.type}${event.roomNumber ? ` — oda ${String(event.roomNumber).slice(0, 20)}` : ''}`,
        data,
        actor: `köprü:${bridge.name}`.slice(0, 120),
      };
    });
  if (rows.length) await prisma.deviceLog.createMany({ data: rows });
  await publishCallCharges(bridge, devices, events.filter((event) => ids.has(event.deviceId)));
}

/**
 * Köprünün turu: kalp atışı, durumlar, olaylar; sırası gelen komutlar (yoksa `wait` sn'ye kadar bekler).
 * @param {any} bridge @param {any} body `deviceBridgePollSchema` çıktısı @param {{ ip: string, signal?: AbortSignal }} context
 */
export async function pollBridge(bridge, body, { ip, signal }) {
  await touchBridge(bridge, { version: body.version, hostname: body.hostname, ip });
  await applyStatuses(bridge, body.statuses);
  await recordEvents(bridge, body.events);
  const deadline = Date.now() + Math.min(body.wait, DEVICE_BRIDGE_MAX_WAIT_SECONDS) * 1000;
  let commands = await claimForBridge(bridge.id);
  while (commands.length === 0 && Date.now() < deadline && !signal?.aborted) {
    await waitForWork(bridge.id, Math.min(POLL_RECHECK_MS, deadline - Date.now()));
    const fresh = await prisma.deviceBridge.findUnique({ where: { id: bridge.id }, select: { revokedAt: true } });
    if (fresh?.revokedAt) throw new UnauthorizedError('Köprü iptal edildi');
    // Köprü bekleme sırasında ayrıldıysa iş üstlenilmez (cevabı kimse okumaz; komut "cihazda" takılı kalmasın).
    if (signal?.aborted) break;
    commands = await claimForBridge(bridge.id);
  }
  // Bağlantı bu arada koptuysa üstlenilen komutlar "takılı" olarak kurtarılır (5 dk); burada ayrıca geri koymaya gerek yok.
  const devices = await bridgeDevices(bridge);
  return {
    configVersion: configVersionOf(devices),
    commands: commands.map((row) => ({ id: row.id, deviceId: row.deviceId, action: row.action, payload: row.payload, attempt: row.attempts })),
  };
}

/**
 * Köprünün komut sonucu. Komut bu köprüye gitmemişse ya da artık "cihazda" değilse yok sayılır (geç gelen ikinci sonuç).
 * @param {any} bridge @param {string} commandId @param {any} outcome `deviceCommandResultSchema` çıktısı
 */
export async function reportCommandResult(bridge, commandId, outcome) {
  const row = await prisma.deviceCommand.findFirst({ where: { id: commandId, hotelId: bridge.hotelId }, select: { id: true } });
  if (!row) throw new NotFoundError('Komut bulunamadı');
  const result = await completeCommand(commandId, outcome, { bridgeId: bridge.id, actor: `köprü:${bridge.name}`.slice(0, 120) });
  return { applied: result.applied, status: result.status ?? null };
}
