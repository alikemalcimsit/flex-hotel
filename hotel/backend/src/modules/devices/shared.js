import { createHash } from 'node:crypto';
import { DEVICE_BRIDGE_OFFLINE_AFTER_MS, DEVICE_PROVIDER_STATUS_LABELS, deviceConfigWithDefaults, deviceProvider } from '@hotelos/hotel-contracts';
import { prisma, prismaUnfiltered } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { openSecret, sealSecret } from '../../lib/secret-box.js';
import { deviceOptions, iso } from './rules.js';

/**
 * Donanımın ortak parçaları (modül 62): görünümler, sır kutusu, günlük ve olay yazımı. Sırlar (AMI şifresi…) hiçbir
 * görünüme girmez (`secretKeys`: hangi sırların kayıtlı olduğu).
 */

export { prisma, prismaUnfiltered, iso };

/** Günlük satırı (yalnız durum değişimi). @param {any} tx @param {{ hotelId: string, deviceId?: string | null, bridgeId?: string | null, commandId?: string | null, kind: string, fromState?: string | null, toState?: string | null, message?: string | null, data?: any, actor: string }} entry */
export function logDevice(tx, entry) {
  return tx.deviceLog.create({
    data: {
      hotelId: entry.hotelId,
      deviceId: entry.deviceId ?? null,
      bridgeId: entry.bridgeId ?? null,
      commandId: entry.commandId ?? null,
      kind: entry.kind,
      fromState: entry.fromState ?? null,
      toState: entry.toState ?? null,
      message: entry.message ? String(entry.message).slice(0, 500) : null,
      data: entry.data ?? undefined,
      actor: entry.actor,
    },
  });
}

/** Sırları şifreli JSON olarak saklar; boşsa null. @param {Record<string, string>} secrets */
export function sealSecrets(secrets) {
  const clean = Object.fromEntries(Object.entries(secrets).filter(([, value]) => typeof value === 'string' && value !== ''));
  return Object.keys(clean).length ? sealSecret(JSON.stringify(clean)) : null;
}

/** @param {string | null} sealed @returns {Record<string, string>} */
export function openSecrets(sealed) {
  if (!sealed) return {};
  const parsed = JSON.parse(openSecret(sealed));
  if (!parsed || typeof parsed !== 'object') throw new AppError('Kayıtlı cihaz sırları okunamadı', { statusCode: 409, code: 'SECRET_UNREADABLE' });
  return parsed;
}

/** Kayıtlı sırların anahtarları (değerleri değil). Açılamıyorsa boş. @param {string | null} sealed */
export function secretKeysOf(sealed) {
  try {
    return Object.keys(openSecrets(sealed));
  } catch {
    return [];
  }
}

/** @param {any} provider */
export const providerView = (provider) => ({ ...provider, statusLabel: DEVICE_PROVIDER_STATUS_LABELS[provider.status] ?? provider.status });

/** @param {any} row Device (+ bridge) */
export function deviceView(row) {
  const provider = deviceProvider(row.provider);
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    provider: row.provider,
    providerLabel: provider?.label ?? row.provider,
    providerStatus: provider?.status ?? 'DOCS_PENDING',
    capabilities: provider?.capabilities ?? [],
    runsInCloud: Boolean(provider?.runsIn.includes('CLOUD') && !row.bridgeId),
    bridgeId: row.bridgeId,
    bridgeName: row.bridge?.name ?? null,
    isEnabled: row.isEnabled,
    config: deviceConfigWithDefaults(row.provider, row.config ?? {}),
    secretKeys: secretKeysOf(row.secretsSealed),
    options: deviceOptions(row.options),
    status: row.status,
    statusMessage: row.statusMessage,
    statusAt: iso(row.statusAt),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Köprünün görünen durumu: haber vermeyi bıraktıysa (iş henüz yazmadıysa da) çevrim dışı. @param {any} row @param {Date} [now] */
export function bridgeStatusOf(row, now = new Date()) {
  if (row.revokedAt) return 'REVOKED';
  if (!row.lastSeenAt) return 'NEW';
  return now.getTime() - row.lastSeenAt.getTime() > DEVICE_BRIDGE_OFFLINE_AFTER_MS ? 'OFFLINE' : 'ONLINE';
}

/** @param {any} row DeviceBridge (+ _count.devices) @param {Date} [now] */
export function bridgeView(row, now = new Date()) {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    status: bridgeStatusOf(row, now),
    lastSeenAt: iso(row.lastSeenAt),
    lastIp: row.lastIp,
    version: row.version,
    hostname: row.hostname,
    revokedAt: iso(row.revokedAt),
    devices: row._count?.devices ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** @param {any} row DeviceCommand (+ device, reservation) */
export function commandView(row) {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  return {
    id: row.id,
    deviceId: row.deviceId,
    deviceName: row.device?.name ?? null,
    category: row.device?.category ?? null,
    reservationId: row.reservationId,
    confirmationCode: row.reservation?.confirmationCode ?? null,
    action: row.action,
    status: row.status,
    roomNumber: row.roomNumber,
    previousRoomNumber: row.previousRoomNumber,
    keyCount: typeof payload.keyCount === 'number' ? payload.keyCount : null,
    encoderCode: payload.encoderCode ?? null,
    guestName: payload.guestName ?? null,
    at: payload.at ?? null,
    attempts: row.attempts,
    nextAttemptAt: iso(row.nextAttemptAt),
    sentAt: iso(row.sentAt),
    completedAt: iso(row.completedAt),
    result: row.result ?? null,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    manualTaskId: row.manualTaskId,
    resolvedBy: row.resolvedBy,
    resolvedNote: row.resolvedNote,
    requestedBy: row.requestedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const COMMAND_INCLUDE = Object.freeze({ device: { select: { name: true, category: true } }, reservation: { select: { confirmationCode: true } } });

/**
 * Köprünün ayar sürümü: köprüye atanmış cihazların kimliği ve son değişikliği. Değişince köprü ayarı yeniden çeker.
 * @param {Array<{ id: string, updatedAt: Date }>} devices
 */
export function configVersionOf(devices) {
  const text = devices.map((device) => `${device.id}:${device.updatedAt.getTime()}`).sort().join('|');
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * Otelin açık cihazı (kategori başına tek).
 * @param {any} client @param {string} hotelId @param {'LOCK' | 'PBX' | 'PAYMENT_TERMINAL'} category
 */
export function enabledDevice(client, hotelId, category) {
  return client.device.findFirst({ where: { hotelId, category, isEnabled: true, deletedAt: null } });
}
