import { randomUUID } from 'node:crypto';
import { currentActor } from '@hotelos/core';
import {
  DEVICE_COMMAND_OPEN_STATUSES,
  DEVICE_PROVIDERS,
  deviceConfigProblems,
  deviceConfigWithDefaults,
  deviceProvider,
  deviceProviderSelectable,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { secretKeyConfigured } from '../../lib/secret-box.js';
import { writeWithEvents } from '../../lib/write.js';
import { closeLinkedTask } from './dispatcher.js';
import { cancelPendingCommand, enqueueCommand, roomIsOpen } from './queue.js';
import { deviceOptions, stayDeviceState } from './rules.js';
import { COMMAND_INCLUDE, commandView, deviceView, logDevice, openSecrets, prisma, providerView, sealSecrets, secretKeysOf } from './shared.js';
import { signalQueued } from './signals.js';

/**
 * Donanım ekranlarının servisi (modül 62): sağlayıcı kataloğu, cihaz tanımları, bağlantı denemesi, komut listesi /
 * ayrıntısı, tekrar dene / elle yapıldı / iptal, rezervasyonun kart ve hat kartı, girişteki kart seçenekleri.
 */

const TEST_WAIT_MS = 8_000;
const TEST_POLL_MS = 250;
const DEVICE_INCLUDE = Object.freeze({ bridge: { select: { name: true } } });

/** @param {string} hotelId */
export async function listDevices(hotelId) {
  const rows = await prisma.device.findMany({ where: { hotelId }, include: DEVICE_INCLUDE, orderBy: [{ category: 'asc' }, { createdAt: 'asc' }] });
  const open = await prisma.deviceCommand.groupBy({ by: ['deviceId', 'status'], where: { hotelId, status: { in: [...DEVICE_COMMAND_OPEN_STATUSES] } }, _count: { _all: true } });
  return {
    items: rows.map((row) => ({
      ...deviceView(row),
      openCommands: open.filter((entry) => entry.deviceId === row.id && entry.status !== 'FAILED').reduce((sum, entry) => sum + entry._count._all, 0),
      failedCommands: open.find((entry) => entry.deviceId === row.id && entry.status === 'FAILED')?._count._all ?? 0,
    })),
    providers: DEVICE_PROVIDERS.map(providerView),
    secretKeyConfigured: secretKeyConfigured(),
  };
}

/** @param {any} client @param {string} hotelId @param {string} deviceId */
async function findDevice(client, hotelId, deviceId) {
  const row = await client.device.findFirst({ where: { id: deviceId, hotelId }, include: DEVICE_INCLUDE });
  if (!row) throw new NotFoundError('Cihaz bulunamadı');
  return row;
}

/** @param {string} hotelId @param {string} deviceId */
export async function getDevice(hotelId, deviceId) {
  const row = await findDevice(prisma, hotelId, deviceId);
  const logs = await prisma.deviceLog.findMany({ where: { hotelId, deviceId, kind: { in: ['DEVICE_STATUS', 'DEVICE_EVENT'] } }, orderBy: { createdAt: 'desc' }, take: 30 });
  return { device: deviceView(row), logs: logs.map(logView) };
}

/** @param {any} log */
const logView = (log) => ({ id: log.id, kind: log.kind, fromState: log.fromState, toState: log.toState, message: log.message, data: log.data ?? null, actor: log.actor, createdAt: log.createdAt.toISOString() });

/**
 * Kayıt öncesi denetim: köprü otelin ve iptal değil; açıkken alanlar (kayıtlı sırlar sayılarak); sırlar birleştirilir.
 * @param {any} tx @param {string} hotelId @param {any} input `deviceSaveSchema` çıktısı @param {any | null} current
 */
async function prepare(tx, hotelId, input, current) {
  if (input.bridgeId) {
    const bridge = await tx.deviceBridge.findFirst({ where: { id: input.bridgeId, hotelId }, select: { revokedAt: true } });
    if (!bridge) throw new ValidationError('Köprü bulunamadı', { field: 'bridgeId' });
    if (bridge.revokedAt) throw new ValidationError('Bu köprü iptal edilmiş; başka köprü seçin', { field: 'bridgeId' });
  }
  const provider = deviceProvider(input.provider);
  const secretFields = provider.fields.filter((field) => field.secret).map((field) => field.key);
  const sameProvider = current?.provider === input.provider;
  const stored = sameProvider && !input.clearSecrets ? openStoredSecrets(current) : {};
  const incoming = Object.fromEntries(Object.entries(input.secrets).filter(([key, value]) => secretFields.includes(key) && typeof value === 'string' && value !== ''));
  const secrets = { ...stored, ...incoming };
  if (input.isEnabled) {
    if (!deviceProviderSelectable(input.provider)) throw new ValidationError(`${provider.label}: doküman bekleniyor, canlıda kullanılamaz`, { field: 'provider' });
    const problems = deviceConfigProblems(input.provider, input.config, incoming, Object.keys(stored));
    if (Object.keys(problems).length) throw new ValidationError(`Bağlantı bilgileri eksik: ${Object.values(problems).join('; ')}`, { fields: problems });
  }
  const config = deviceConfigWithDefaults(input.provider, input.config);
  return {
    data: {
      name: input.name,
      category: input.category,
      provider: input.provider,
      bridgeId: input.bridgeId,
      isEnabled: input.isEnabled,
      config,
      secretsSealed: Object.keys(secrets).length ? sealSecrets(secrets) : null,
      options: {
        defaultKeyCount: input.defaultKeyCount,
        encoders: input.encoders,
        extensionPattern: input.extensionPattern,
        autoOnStay: input.autoOnStay,
        callCharging: input.callCharging,
        callRatePerMinute: input.callRatePerMinute,
        callMarkupPercent: input.callMarkupPercent,
      },
      updatedBy: currentActor(),
    },
    audit: {
      name: input.name,
      category: input.category,
      provider: input.provider,
      bridgeId: input.bridgeId,
      isEnabled: input.isEnabled,
      config,
      callTariff: { callCharging: input.callCharging, callRatePerMinute: input.callRatePerMinute, callMarkupPercent: input.callMarkupPercent },
      secretsChanged: Object.keys(incoming),
      secretsCleared: input.clearSecrets,
    },
  };
}

/** @param {any} row */
function openStoredSecrets(row) {
  try {
    return openSecrets(row.secretsSealed);
  } catch {
    return {};
  }
}

/** Kategori başına tek açık cihaz (kısmi tekil indeks) → anlaşılır hata. @param {unknown} error */
function rethrowUnique(error) {
  if (/** @type {any} */ (error)?.code === 'P2002') throw new ConflictError('Bu türde açık bir cihaz zaten var; önce onu kapatın (kategori başına tek açık kilit / santral / POS)', 'DEVICE_CATEGORY_TAKEN');
  throw error;
}

/** @param {string} hotelId @param {any} input `deviceSaveSchema` çıktısı */
export async function createDevice(hotelId, input) {
  try {
    const row = await writeWithEvents(async (tx, stage) => {
      const { data, audit } = await prepare(tx, hotelId, input, null);
      const created = await tx.device.create({ data: { hotelId, ...data }, include: DEVICE_INCLUDE });
      await recordAudit(tx, { hotelId, entity: 'Device', entityId: created.id, action: 'CREATE', after: audit });
      await stage('device.settings.changed', { hotelId, deviceId: created.id, change: 'CREATED' });
      return created;
    });
    return { device: deviceView(row) };
  } catch (error) {
    return rethrowUnique(error);
  }
}

/** @param {string} hotelId @param {string} deviceId @param {any} input */
export async function updateDevice(hotelId, deviceId, input) {
  try {
    const row = await writeWithEvents(async (tx, stage) => {
      const current = await findDevice(tx, hotelId, deviceId);
      if (input.expectedUpdatedAt && current.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError('Cihaz bu arada değişti; yenileyip tekrar deneyin');
      if (current.category !== input.category) throw new ValidationError('Cihazın türü değiştirilemez; yeni cihaz tanımlayın', { field: 'category' });
      const { data, audit } = await prepare(tx, hotelId, input, current);
      const changedProvider = current.provider !== input.provider || current.bridgeId !== input.bridgeId;
      const updated = await tx.device.update({ where: { id: deviceId }, data: { ...data, ...(changedProvider ? { status: 'UNKNOWN', statusMessage: null, statusAt: null } : {}) }, include: DEVICE_INCLUDE });
      await recordAudit(tx, { hotelId, entity: 'Device', entityId: deviceId, action: 'UPDATE', before: { name: current.name, provider: current.provider, bridgeId: current.bridgeId, isEnabled: current.isEnabled, config: current.config, secretKeys: secretKeysOf(current.secretsSealed) }, after: audit });
      await stage('device.settings.changed', { hotelId, deviceId, change: 'UPDATED' });
      return updated;
    });
    signalQueued([row]);
    return { device: deviceView(row) };
  } catch (error) {
    return rethrowUnique(error);
  }
}

/** Siler (yumuşak): kapanır, sıradaki komutları iptal olur. @param {string} hotelId @param {string} deviceId */
export async function deleteDevice(hotelId, deviceId) {
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const current = await findDevice(tx, hotelId, deviceId);
    await tx.device.update({ where: { id: deviceId }, data: { deletedAt: new Date(), isEnabled: false, updatedBy: actor } });
    const pending = await tx.deviceCommand.findMany({ where: { hotelId, deviceId, status: 'PENDING' } });
    for (const row of pending) await cancelPendingCommand(tx, stage, row, 'Cihaz silindi', actor);
    await recordAudit(tx, { hotelId, entity: 'Device', entityId: deviceId, action: 'DELETE', before: { name: current.name, provider: current.provider } });
    await stage('device.settings.changed', { hotelId, deviceId, change: 'DELETED' });
  });
  return { deleted: true };
}

/**
 * "Bağlantıyı test et": kayıtlı ayarla cihaza bağlantı denemesi komutu gönderir (köprü varsa köprü, Test cihazında sunucu
 * çalıştırır) ve birkaç saniye sonucu bekler. Gelmezse komut sırada kalır; ekran canlı tazelenir.
 * @param {string} hotelId @param {string} deviceId @param {{ waitMs?: number }} [options]
 */
export async function testDevice(hotelId, deviceId, { waitMs = TEST_WAIT_MS } = {}) {
  const actor = currentActor();
  const { row, device } = await writeWithEvents(async (tx, stage) => {
    const current = await findDevice(tx, hotelId, deviceId);
    const provider = deviceProvider(current.provider);
    if (!provider?.adapter) throw new ConflictError(`${provider?.label ?? current.provider}: doküman bekleniyor; bağlantı denenemez`, 'DOCS_PENDING');
    if (!current.bridgeId && !provider.runsIn.includes('CLOUD')) throw new ConflictError('Bu sistem otelin ağında; önce bir köprü seçip kaydedin', 'BRIDGE_REQUIRED');
    const created = await enqueueCommand(tx, stage, { hotelId, device: current, reservationId: null, action: 'TEST_CONNECTION', payload: {}, key: `test:${randomUUID()}`, requestedBy: actor });
    return { row: created, device: current };
  });
  signalQueued([device]);
  const until = Date.now() + waitMs;
  let command = row;
  while (['PENDING', 'SENT'].includes(command.status) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, TEST_POLL_MS));
    command = await prisma.deviceCommand.findUnique({ where: { id: row.id } });
  }
  const fresh = await findDevice(prisma, hotelId, deviceId);
  return { command: commandView({ ...command, device: fresh }), device: deviceView(fresh), finished: !['PENDING', 'SENT'].includes(command.status) };
}

/* ═══════════════ Komutlar ═══════════════ */

/** @param {string} hotelId @param {any} query `deviceCommandListQuerySchema` çıktısı */
export async function listCommands(hotelId, query) {
  const where = {
    hotelId,
    ...(query.status ? { status: query.status } : query.open === true ? { status: { in: [...DEVICE_COMMAND_OPEN_STATUSES] } } : {}),
    ...(query.deviceId ? { deviceId: query.deviceId } : {}),
    ...(query.reservationId ? { reservationId: query.reservationId } : {}),
    ...(query.action ? { action: query.action } : {}),
  };
  const { skip, take } = toSkipTake(query);
  const [rows, total] = await Promise.all([
    prisma.deviceCommand.findMany({ where, include: COMMAND_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip, take }),
    prisma.deviceCommand.count({ where }),
  ]);
  return buildPage(rows.map(commandView), total, query);
}

/** @param {string} hotelId @param {string} commandId */
export async function getCommand(hotelId, commandId) {
  const row = await prisma.deviceCommand.findFirst({ where: { id: commandId, hotelId }, include: { ...COMMAND_INCLUDE, logs: { orderBy: { createdAt: 'asc' } } } });
  if (!row) throw new NotFoundError('Komut bulunamadı');
  return { command: commandView(row), logs: row.logs.map(logView) };
}

/**
 * Durum geçişi (kilit altında): izin verilen durumlardan değilse çatışma.
 * @param {string} hotelId @param {string} commandId @param {string[]} from @param {(row: any) => any} data @param {string} message
 * @param {(tx: any, stage: Function, row: any) => Promise<void>} [after]
 */
async function transition(hotelId, commandId, from, data, message, after) {
  const actor = currentActor();
  const result = await writeWithEvents(async (tx, stage) => {
    const [locked] = await tx.$queryRaw`SELECT "id" FROM "DeviceCommand" WHERE "id" = ${commandId} AND "hotelId" = ${hotelId} FOR UPDATE`;
    if (!locked) throw new NotFoundError('Komut bulunamadı');
    const row = await tx.deviceCommand.findUnique({ where: { id: commandId }, include: { device: true } });
    if (!from.includes(row.status)) throw new ConflictError(`Bu komut şu an "${row.status}" durumunda; bu işlem yapılamaz`, 'DEVICE_COMMAND_STATE', { status: row.status });
    const next = data(row);
    await tx.deviceCommand.update({ where: { id: commandId }, data: next });
    await logDevice(tx, { hotelId, deviceId: row.deviceId, commandId, kind: 'COMMAND', fromState: row.status, toState: next.status, message, actor });
    await stage('device.command.changed', { hotelId, commandId, deviceId: row.deviceId, reservationId: row.reservationId, action: row.action, status: next.status });
    await after?.(tx, stage, row);
    return row.device;
  });
  return { device: result, view: await getCommand(hotelId, commandId) };
}

/** Yapılamayan komutu yeniden sıraya alır (denemeler sıfırlanır). @param {string} hotelId @param {string} commandId */
export async function retryCommand(hotelId, commandId) {
  const { device, view } = await transition(hotelId, commandId, ['FAILED'], () => ({ status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), completedAt: null, errorCode: null }), 'Personel tekrar denedi');
  // Cihaz kapalıysa komut sırada bekler; cihaz açılınca gider (ekran cihazın kapalı olduğunu gösterir).
  signalQueued([device]);
  return view;
}

/** İş cihazın kendi programından elle yapıldı. @param {string} hotelId @param {string} commandId @param {{ note: string }} input */
export async function markCommandManual(hotelId, commandId, input) {
  const actor = currentActor();
  return (
    await transition(hotelId, commandId, ['PENDING', 'FAILED'], () => ({ status: 'MANUAL', nextAttemptAt: null, completedAt: new Date(), resolvedBy: actor, resolvedNote: input.note }), `Elle yapıldı: ${input.note}`, (tx, stage, row) =>
      closeLinkedTask(tx, stage, row, `Elle yapıldı: ${input.note}`.slice(0, 500), actor),
    )
  ).view;
}

/** Gerek kalmadı (sıradaki ya da yapılamayan komut). @param {string} hotelId @param {string} commandId @param {{ note: string }} input */
export async function cancelCommand(hotelId, commandId, input) {
  const actor = currentActor();
  return (
    await transition(hotelId, commandId, ['PENDING', 'FAILED'], () => ({ status: 'CANCELLED', nextAttemptAt: null, completedAt: new Date(), resolvedBy: actor, resolvedNote: input.note }), `İptal: ${input.note}`, async (tx, stage, row) => {
      if (!row.manualTaskId) return;
      const now = new Date();
      const { count } = await tx.manualTask.updateMany({ where: { id: row.manualTaskId, closedAt: null }, data: { status: 'CANCELLED', closedAt: now, resolvedBy: actor, resolution: `Komut iptal edildi: ${input.note}`.slice(0, 500) } });
      if (count > 0) await stage('manual_task.updated', { hotelId, taskId: row.manualTaskId, module: 'Donanım', status: 'CANCELLED' });
    })
  ).view;
}

/**
 * Görev ekranından "tamamlandı" denen donanım görevi: bağlı yapılamayan komut elle yapıldı sayılır.
 * @param {{ hotelId: string, taskId: string, module: string, status: string }} payload
 */
export async function onManualTaskUpdated(payload) {
  if (payload.module !== 'Donanım' || payload.status !== 'DONE') return { handled: false };
  const task = await prisma.manualTask.findFirst({ where: { id: payload.taskId, hotelId: payload.hotelId }, select: { resolvedBy: true, resolution: true } });
  const commands = await prisma.deviceCommand.findMany({ where: { hotelId: payload.hotelId, manualTaskId: payload.taskId, status: 'FAILED' } });
  for (const row of commands) {
    await writeWithEvents(async (tx, stage) => {
      const note = `Görev ekranından tamamlandı${task?.resolution ? `: ${task.resolution}` : ''}`.slice(0, 300);
      const { count } = await tx.deviceCommand.updateMany({ where: { id: row.id, status: 'FAILED' }, data: { status: 'MANUAL', completedAt: new Date(), resolvedBy: task?.resolvedBy ?? 'system', resolvedNote: note } });
      if (count === 0) return;
      await logDevice(tx, { hotelId: row.hotelId, deviceId: row.deviceId, commandId: row.id, kind: 'COMMAND', fromState: 'FAILED', toState: 'MANUAL', message: note, actor: task?.resolvedBy ?? 'system' });
      await stage('device.command.changed', { hotelId: row.hotelId, commandId: row.id, deviceId: row.deviceId, reservationId: row.reservationId, action: row.action, status: 'MANUAL' });
    });
  }
  return { handled: commands.length > 0 };
}

/* ═══════════════ Rezervasyon ve giriş ═══════════════ */

/**
 * Rezervasyon ayrıntısındaki kart / hat kartı: açık kilit ve santral, konaklamanın bu cihazlardaki durumu, son komutlar.
 * @param {string} hotelId @param {string} reservationId
 */
export async function reservationDevices(hotelId, reservationId) {
  const [stay, devices, commands] = await Promise.all([
    prisma.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { status: true, room: { select: { number: true } } } }),
    prisma.device.findMany({ where: { hotelId, isEnabled: true, deletedAt: null, category: { in: ['LOCK', 'PBX'] } }, include: DEVICE_INCLUDE }),
    prisma.deviceCommand.findMany({ where: { hotelId, reservationId }, include: COMMAND_INCLUDE, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  const part = async (category) => {
    const device = devices.find((row) => row.category === category);
    if (!device) return null;
    const mine = commands.filter((row) => row.deviceId === device.id);
    const state = stayDeviceState(mine, category);
    // Oda paylaşımı (paket C): hat arkadaşının adına açılmış olabilir; çıkan misafirin kartı arkadaşı kalsa da bitmiştir.
    let activeRoom = stay?.status === 'CHECKED_IN' ? state.activeRoom : null;
    if (!activeRoom && category === 'PBX' && stay?.status === 'CHECKED_IN' && stay.room && (await roomIsOpen(prisma, device, stay.room.number))) activeRoom = stay.room.number;
    return { device: deviceView(device), activeRoom, lastStatus: state.last?.status ?? null };
  };
  return { lock: await part('LOCK'), pbx: await part('PBX'), commands: commands.reverse().slice(0, 50).map(commandView) };
}

/** Giriş formu: açık kilit varsa kart sayısı ve kodlayıcı seçenekleri. @param {string} hotelId */
export async function checkInKeyOptions(hotelId) {
  const device = await prisma.device.findFirst({ where: { hotelId, category: 'LOCK', isEnabled: true, deletedAt: null } });
  if (!device || !deviceProviderSelectable(device.provider)) return { lock: null };
  const options = deviceOptions(device.options);
  return {
    lock: {
      deviceId: device.id,
      name: device.name,
      providerLabel: deviceProvider(device.provider)?.label ?? device.provider,
      defaultKeyCount: options.defaultKeyCount,
      encoders: options.encoders,
      autoOnStay: options.autoOnStay,
      status: device.status,
    },
  };
}
