import { Prisma } from '@prisma/client';
import { createAdapter, executeCommand } from '@hotelos/device-bridge';
import {
  DEVICE_ACTION_LABELS,
  DEVICE_BRIDGE_OFFLINE_AFTER_MS,
  DEVICE_MANUAL_TASK_MODULE,
  DEVICE_PROVIDERS,
  DEVICE_SENT_STALE_MS,
  deviceConfigWithDefaults,
  deviceProvider,
  manualTaskPermission,
  utcToZonedWallTime,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS } from '../../lib/permissions.js';
import { startRecurringJobs } from '../../lib/recurring.js';
import { SQL_NOW } from '../../lib/sql-time.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { commandSubject, manualInstruction, outcomeTransition } from './rules.js';
import { logDevice, openSecrets, prisma, prismaUnfiltered } from './shared.js';
import { onCloudQueued } from './signals.js';

/**
 * Donanım komutlarının gönderimi (modül 62).
 *
 * - **Üstlenme:** sırası gelen bekleyen komutlar tek SQL ile "cihazda"ya alınır (`FOR UPDATE SKIP LOCKED`). Aynı cihaz +
 *   konaklamanın önceki komutu bitmeden sonraki üstlenilmez (yeni kart → iptal sırası bozulmasın). Kapalı cihazın komutu
 *   üstlenilmez (bağlantı denemesi hariç). Köprü kendi cihazlarını, bulut çalıştırıcısı köprüsüz (Test) cihazları üstlenir.
 * - **Sonuç:** tamam → "tamam" (açık görevi varsa kapanır); geçici hata → 15 sn / 1 dk / 5 dk sonra yeniden; kalıcı hata ya
 *   da hak bitti → "yapılamadı" + **manuel görev** ("Kapı kartı elle kodlanmalı…") + zil. Bağlantı denemesinin sonucu cihazın
 *   durumunu yazar, görev açmaz.
 * - **Takılı kalan:** köprüye gidip 5 dk'da sonucu gelmeyen (köprü kapandı) komut geçici hata sayılır.
 * - **Köprü sessiz:** 90 sn haber vermeyen köprü çevrim dışı; cihazlı köprüyse zil (durum değişince bir kez).
 */

const CLOUD_BATCH = 5;
const BRIDGE_BATCH = 10;
const MAX_ROUNDS = 100;
const KICK_DEBOUNCE_MS = 100;
const SYSTEM = 'system';

/** Köprüsüz çalışabilen sağlayıcılar (bulut çalıştırıcısı). */
const CLOUD_PROVIDERS = DEVICE_PROVIDERS.filter((provider) => provider.runsIn.includes('CLOUD')).map((provider) => provider.code);

/**
 * @param {import('@prisma/client').Prisma.Sql} scope cihaz koşulu (d. takma adıyla)
 * @param {string | null} bridgeId @param {number} limit
 */
function claim(scope, bridgeId, limit) {
  return prismaUnfiltered.$queryRaw`
    UPDATE "DeviceCommand" c
    SET "status" = 'SENT', "sentAt" = ${SQL_NOW}, "sentToBridgeId" = ${bridgeId}, "attempts" = c."attempts" + 1, "updatedAt" = ${SQL_NOW}
    WHERE c."id" IN (
      SELECT k."id" FROM "DeviceCommand" k
      JOIN "Device" d ON d."id" = k."deviceId" AND d."deletedAt" IS NULL
      WHERE k."status" = 'PENDING' AND k."nextAttemptAt" <= ${SQL_NOW}
        AND (d."isEnabled" OR k."action" = 'TEST_CONNECTION')
        AND ${scope}
        AND NOT EXISTS (
          SELECT 1 FROM "DeviceCommand" e
          WHERE e."deviceId" = k."deviceId" AND k."reservationId" IS NOT NULL AND e."reservationId" = k."reservationId"
            AND e."status" IN ('PENDING', 'SENT') AND (e."createdAt", e."id") < (k."createdAt", k."id")
        )
      ORDER BY k."createdAt", k."id"
      LIMIT ${limit}
      FOR UPDATE OF k SKIP LOCKED
    )
    RETURNING c."id", c."hotelId", c."deviceId", c."reservationId", c."action", c."payload", c."attempts", c."roomNumber", c."previousRoomNumber"`;
}

/** Köprünün sırası gelen komutları. @param {string} bridgeId @param {number} [limit] */
export function claimForBridge(bridgeId, limit = BRIDGE_BATCH) {
  return /** @type {Promise<any[]>} */ (claim(Prisma.sql`d."bridgeId" = ${bridgeId}`, bridgeId, limit));
}

/** Köprüsüz (bulutta çalışan) cihazların sırası gelen komutları. @param {number} [limit] */
export function claimForCloud(limit = CLOUD_BATCH) {
  return /** @type {Promise<any[]>} */ (claim(Prisma.sql`d."bridgeId" IS NULL AND d."provider" IN (${Prisma.join(CLOUD_PROVIDERS)})`, null, limit));
}

/**
 * Yapılamayan komut için manuel görev + zil (aynı işlemde).
 * @param {any} tx @param {Function} stage @param {any} row komut @param {string} message
 */
async function openManualTask(tx, stage, row, message) {
  const subject = commandSubject(row);
  const reservation = row.reservationId ? await tx.reservation.findFirst({ where: { id: row.reservationId }, select: { confirmationCode: true } }) : null;
  const title = `${subject}${reservation ? ` — ${reservation.confirmationCode}` : ''}: elle yapılmalı`.slice(0, 200);
  const task = await tx.manualTask.create({
    data: {
      hotelId: row.hotelId,
      module: DEVICE_MANUAL_TASK_MODULE,
      title,
      description: `${message}\n\n${manualInstruction(row)}`.slice(0, 2000),
      originalEvent: { id: row.id, name: 'device.command.changed', payload: { hotelId: row.hotelId, commandId: row.id, deviceId: row.deviceId, reservationId: row.reservationId, action: row.action } },
      actorName: 'device-queue',
    },
    select: { id: true },
  });
  await stage('manual_task.created', { hotelId: row.hotelId, taskId: task.id, module: DEVICE_MANUAL_TASK_MODULE, actorName: 'device-queue' });
  await raiseStaffAlert(tx, stage, {
    hotelId: row.hotelId,
    kind: 'DEVICE',
    severity: 'WARNING',
    title,
    body: `${message} Donanım → Komutlar'dan tekrar deneyin ya da elle yapıp işaretleyin.`,
    link: `/donanim/komutlar?komut=${row.id}`,
    permission: manualTaskPermission(DEVICE_MANUAL_TASK_MODULE),
    entityType: 'DeviceCommand',
    entityId: row.id,
    dedupeKey: `device:${row.id}:failed`,
  });
  return task.id;
}

/** Komut tamamlandı / elle yapıldı: bağlı açık görev kapanır. @param {any} tx @param {Function} stage @param {any} row @param {string} resolution @param {string} by */
export async function closeLinkedTask(tx, stage, row, resolution, by) {
  if (!row.manualTaskId) return;
  const now = new Date();
  const { count } = await tx.manualTask.updateMany({ where: { id: row.manualTaskId, closedAt: null }, data: { status: 'DONE', completedAt: now, closedAt: now, resolvedBy: by, resolution } });
  if (count > 0) await stage('manual_task.updated', { hotelId: row.hotelId, taskId: row.manualTaskId, module: DEVICE_MANUAL_TASK_MODULE, status: 'DONE' });
}

/**
 * Cihaz durumunu yazar (değiştiyse): günlük, olay; çevrim içiyken düşerse zil.
 * @param {any} tx @param {Function} stage @param {any} device @param {'ONLINE' | 'OFFLINE' | 'ERROR' | 'UNKNOWN'} status @param {string} message @param {string} actor
 */
export async function setDeviceStatus(tx, stage, device, status, message, actor) {
  const now = new Date();
  if (device.status === status) {
    if (device.statusMessage !== message) await tx.device.update({ where: { id: device.id }, data: { statusMessage: message.slice(0, 300), statusAt: now, updatedAt: device.updatedAt } });
    return false;
  }
  // updatedAt korunur: durum değişimi köprünün ayar sürümünü değiştirmesin (adaptör yeniden başlamasın).
  await tx.device.update({ where: { id: device.id }, data: { status, statusMessage: message.slice(0, 300), statusAt: now, updatedAt: device.updatedAt } });
  await logDevice(tx, { hotelId: device.hotelId, deviceId: device.id, kind: 'DEVICE_STATUS', fromState: device.status, toState: status, message, actor });
  await stage('device.status.changed', { hotelId: device.hotelId, deviceId: device.id, status, previousStatus: device.status });
  if (device.isEnabled && device.status === 'ONLINE' && status !== 'ONLINE') {
    await raiseStaffAlert(tx, stage, {
      hotelId: device.hotelId,
      kind: 'DEVICE',
      severity: 'WARNING',
      title: `${device.name} bağlantısı koptu`.slice(0, 200),
      body: `${message} Kart / hat komutları sırada bekler; bağlantı gelince gider.`,
      link: '/donanim/cihazlar',
      permission: PERMISSIONS.DEVICES_OPERATE,
      entityType: 'Device',
      entityId: device.id,
      dedupeKey: `device:${device.id}:down`,
    });
  }
  return true;
}

/**
 * Cihazın sonucunu yazar — komut hâlâ "cihazda"ysa (köprü verildiyse yalnız o köprüden gelen).
 * @param {string} commandId
 * @param {{ ok: true, message: string, data?: any } | { ok: false, code: string, message: string, retryable: boolean }} outcome
 * @param {{ bridgeId?: string | null, now?: Date, actor?: string }} [options]
 * @returns {Promise<{ applied: boolean, status?: string }>}
 */
export async function completeCommand(commandId, outcome, { bridgeId = null, now = new Date(), actor = SYSTEM } = {}) {
  return writeWithEvents(async (tx, stage) => {
    const [locked] = await tx.$queryRaw`SELECT "id" FROM "DeviceCommand" WHERE "id" = ${commandId} AND "status" = 'SENT' FOR UPDATE`;
    if (!locked) return { applied: false };
    const row = await tx.deviceCommand.findUnique({ where: { id: commandId }, include: { device: true } });
    if (bridgeId && row.sentToBridgeId !== bridgeId) return { applied: false };
    const next = outcomeTransition(outcome, row.attempts, now);
    const failure = outcome.ok ? null : outcome;
    const data = {
      status: next.status,
      nextAttemptAt: next.nextAttemptAt,
      completedAt: next.status === 'PENDING' ? null : now,
      result: outcome.ok ? { message: outcome.message, ...(outcome.data ? { data: outcome.data } : {}) } : undefined,
      errorCode: failure?.code ?? null,
      errorMessage: failure?.message?.slice(0, 500) ?? null,
    };
    await tx.deviceCommand.update({ where: { id: commandId }, data });
    const label = DEVICE_ACTION_LABELS[row.action] ?? row.action;
    const logMessage = outcome.ok
      ? outcome.message
      : next.status === 'PENDING'
        ? `${outcome.message} · ${row.attempts}. deneme; sıradaki ${next.nextAttemptAt.toISOString()}`
        : `${outcome.message} (${outcome.code})`;
    await logDevice(tx, { hotelId: row.hotelId, deviceId: row.deviceId, bridgeId: row.sentToBridgeId, commandId, kind: 'COMMAND', fromState: 'SENT', toState: next.status, message: `${label}: ${logMessage}`, actor });
    await stage('device.command.changed', { hotelId: row.hotelId, commandId, deviceId: row.deviceId, reservationId: row.reservationId, action: row.action, status: next.status });

    if (row.action === 'TEST_CONNECTION') {
      if (next.status !== 'PENDING') await setDeviceStatus(tx, stage, row.device, outcome.ok ? 'ONLINE' : 'ERROR', outcome.message, actor);
      return { applied: true, status: next.status };
    }
    if (next.status === 'DONE') await closeLinkedTask(tx, stage, row, `Cihaz tamamladı: ${outcome.message}`.slice(0, 500), actor);
    if (next.status === 'FAILED' && !row.manualTaskId) {
      const taskId = await openManualTask(tx, stage, row, `${label} yapılamadı: ${failure?.message ?? ''}`);
      await tx.deviceCommand.update({ where: { id: commandId }, data: { manualTaskId: taskId } });
    }
    return { applied: true, status: next.status };
  });
}

/* ═══════════════ Bulut çalıştırıcısı (köprüsüz Test cihazları) ═══════════════ */

/** @param {any} command üstlenilmiş satır */
async function runInCloud(command) {
  const device = await prisma.device.findFirst({ where: { id: command.deviceId }, include: { hotel: { select: { timezone: true } } } });
  const provider = device ? deviceProvider(device.provider) : null;
  if (!device || !provider?.adapter || !provider.runsIn.includes('CLOUD')) {
    return completeCommand(command.id, { ok: false, code: 'NO_ADAPTER', message: 'Bu cihaz köprüsüz çalışamaz; bir köprü seçin', retryable: false });
  }
  let outcome;
  try {
    const adapter = createAdapter(provider.adapter, { config: deviceConfigWithDefaults(device.provider, device.config ?? {}), secrets: openSecrets(device.secretsSealed) });
    outcome = await executeCommand(adapter, command, { now: () => `${utcToZonedWallTime(new Date(), device.hotel.timezone)}:00` });
  } catch (error) {
    outcome = { ok: false, code: 'CLOUD_ERROR', message: String(/** @type {Error} */ (error).message), retryable: false };
  }
  return completeCommand(command.id, outcome);
}

/** Sırası gelen bulut komutlarını çalıştırır. @param {{ error?: Function }} [logger] */
export async function dispatchCloudCommands(logger) {
  let processed = 0;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const rows = await claimForCloud();
    if (rows.length === 0) break;
    for (const row of rows) {
      try {
        await runInCloud(row);
      } catch (error) {
        logger?.error?.({ err: error, commandId: row.id }, 'Donanım komutunun sonucu yazılamadı');
      }
    }
    processed += rows.length;
  }
  return processed;
}

/* ═══════════════ Bakım işleri ═══════════════ */

/** Köprüye gidip sonucu gelmeyen komutlar geçici hata sayılır. @param {Date} [now] */
export async function recoverStaleCommands(now = new Date()) {
  const cut = new Date(now.getTime() - DEVICE_SENT_STALE_MS);
  const rows = await prisma.deviceCommand.findMany({ where: { status: 'SENT', sentAt: { lt: cut } }, select: { id: true }, take: 200 });
  for (const row of rows) await completeCommand(row.id, { ok: false, code: 'NO_RESULT', message: 'Köprüden sonuç gelmedi (köprü kapandı ya da bağlantı koptu)', retryable: true }, { now });
  return rows.length;
}

/** Sessiz kalan köprüleri çevrim dışı işaretler (durum değişince bir kez). @param {Date} [now] */
export async function markSilentBridges(now = new Date()) {
  const cut = new Date(now.getTime() - DEVICE_BRIDGE_OFFLINE_AFTER_MS);
  const rows = await prisma.deviceBridge.findMany({ where: { status: 'ONLINE', revokedAt: null, lastSeenAt: { lt: cut } }, include: { _count: { select: { devices: { where: { deletedAt: null, isEnabled: true } } } } }, take: 200 });
  for (const bridge of rows) {
    await writeWithEvents(async (tx, stage) => {
      const { count } = await tx.deviceBridge.updateMany({ where: { id: bridge.id, status: 'ONLINE', lastSeenAt: { lt: cut } }, data: { status: 'OFFLINE' } });
      if (count === 0) return;
      await logDevice(tx, { hotelId: bridge.hotelId, bridgeId: bridge.id, kind: 'BRIDGE_STATUS', fromState: 'ONLINE', toState: 'OFFLINE', message: `Köprü ${Math.round(DEVICE_BRIDGE_OFFLINE_AFTER_MS / 1000)} sn'dir haber vermiyor`, actor: SYSTEM });
      await stage('device.bridge.changed', { hotelId: bridge.hotelId, bridgeId: bridge.id, status: 'OFFLINE', change: 'OFFLINE' });
      if (bridge._count.devices > 0) {
        await raiseStaffAlert(tx, stage, {
          hotelId: bridge.hotelId,
          kind: 'DEVICE',
          severity: 'CRITICAL',
          title: `Donanım köprüsü çevrim dışı: ${bridge.name}`.slice(0, 200),
          body: `Köprünün çalıştığı bilgisayar (${bridge.hostname ?? 'bilinmiyor'}) kapalı ya da internete çıkamıyor. Kart ve santral komutları sırada bekler; uzun sürerse kartları kilit sisteminin kendi programından kodlayın.`,
          link: '/donanim/kopruler',
          permission: PERMISSIONS.DEVICES_OPERATE,
          entityType: 'DeviceBridge',
          entityId: bridge.id,
          dedupeKey: `device-bridge:${bridge.id}:offline`,
        });
      }
    });
  }
  return rows.length;
}

/* ═══════════════ Tetikleme ve zamanlama ═══════════════ */

let kickTimer = null;
let running = false;
let rerun = false;
let autoKick = true;
/** @type {{ error?: Function } | undefined} */
let kickLogger;

/** Bulut cihazına komut girdi: kısa bekleme sonra çalıştır. */
export function kickCloudDispatcher() {
  if (!autoKick || kickTimer) return;
  kickTimer = setTimeout(async () => {
    kickTimer = null;
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    try {
      do {
        rerun = false;
        await dispatchCloudCommands(kickLogger);
      } while (rerun);
    } catch (error) {
      kickLogger?.error?.({ err: error }, 'Donanım bulut çalıştırıcısı turu başarısız');
    } finally {
      running = false;
    }
  }, KICK_DEBOUNCE_MS);
  kickTimer.unref?.();
}
onCloudQueued(kickCloudDispatcher);

/** Testler: kendiliğinden çalıştırmayı kapat / aç. @param {boolean} value */
export function setDeviceAutoKick(value) {
  autoKick = value;
  if (!value && kickTimer) {
    clearTimeout(kickTimer);
    kickTimer = null;
  }
}

/** @param {{ info: Function, error: Function }} logger */
export function startDeviceJobs(logger) {
  kickLogger = logger;
  return startRecurringJobs(logger, [
    {
      name: 'device-cloud-dispatch',
      intervalMs: 15_000,
      run: async () => {
        if (running) return 0;
        running = true;
        try {
          return await dispatchCloudCommands(logger);
        } finally {
          running = false;
        }
      },
    },
    { name: 'device-recover', intervalMs: 60_000, run: () => recoverStaleCommands() },
    { name: 'device-bridge-silence', intervalMs: 30_000, run: () => markSilentBridges() },
  ]);
}

