import { ROLES } from '@hotelos/hotel-contracts';
import { prisma, prismaUnfiltered } from '../../db.js';
import { eventBus } from '../../lib/events.js';
import { startRecurringJobs } from '../../lib/recurring.js';
import { secretKeyConfigured } from '../../lib/secret-box.js';
import { sqlTimestamp } from '../../lib/sql-time.js';
import { peopleInHotelWhere } from '../../lib/staff.js';
import { resolveEffectivePermissions } from '../roles/service.js';
import { getHotelSettings } from '../settings/service.js';
import { pushSigner } from './keys.js';
import { PUSH_TTL_MS, isDeviceGone, nextPushAttempt, pushPayload, shouldPush } from './rules.js';
import { PREFERENCE_SELECT, preferencesOf } from './service.js';
import { sendPush } from './web-push.js';

/**
 * Zile düşen uyarıyı telefonlara ulaştırır (modül 73).
 *
 * 1. `staff.alert.raised` gelince uyarıyı alacak cihazlar seçilir ve kuyruğa yazılır. Sorgu personelden değil kayıtlı
 *    cihazlardan başlar: 2500 kişilik otelde de yalnız bildirimi açmış olanlara bakılır.
 * 2. Gönderici kuyruktan üstlenir (`SKIP LOCKED`), geçici hatada artan aralıkla yeniden dener. Uyarıyı açan işlem beklemez.
 *
 * Aktör değildir: kapatılan aktörün işi manuel göreve düşer, manuel görev de zile uyarı açar; kapalı bir "bildirim aktörü" kendi
 * uyarısını doğururdu. Kişi kendi telefonunu tercihlerden susturur.
 */

const BATCH = 50;
const CONCURRENCY = 10;
/** "Gönderiliyor"da bu kadar kalan kayıt, süreç o sırada kapandığı için takılmıştır. */
const STALE_MS = 2 * 60_000;
const DISPATCH_INTERVAL_MS = 15_000;
const PURGE_INTERVAL_MS = 60 * 60_000;
const DELIVERY_RETENTION_DAYS = 7;
const MAX_ERROR_LENGTH = 120;

/** İzne giden uyarıyı görebilen roller. @param {string} hotelId @param {string} permission */
async function rolesWith(hotelId, permission) {
  const permissions = await Promise.all(ROLES.map((role) => resolveEffectivePermissions(hotelId, role)));
  return ROLES.filter((_, index) => permissions[index].includes(permission));
}

/** Uyarıyı görebilen kişiler (Prisma `where`): zilin kuralıyla aynı. @param {{ hotelId: string, userId: string | null, permission: string | null }} alert */
async function audienceWhere({ hotelId, userId, permission }) {
  if (userId) return { id: userId, ...peopleInHotelWhere(hotelId) };
  const role = { in: await rolesWith(hotelId, /** @type {string} */ (permission)) };
  return { OR: [{ hotelId, role }, { hotels: { some: { hotelId, role } } }] };
}

/**
 * Uyarıyı alacak cihazlar için gönderim kaydı açar. Aynı tetiklenme iki kez işlenirse (olay yeniden dağıtıldı) ikinci kayıt açılmaz.
 * @param {string} alertId
 * @param {Date} [now]
 * @returns {Promise<number>} açılan kayıt
 */
export async function enqueueAlertPushes(alertId, now = new Date()) {
  const alert = await prisma.staffAlert.findUnique({
    where: { id: alertId },
    select: { id: true, hotelId: true, kind: true, severity: true, userId: true, permission: true, occurredAt: true, count: true },
  });
  if (!alert || now.getTime() - alert.occurredAt.getTime() > PUSH_TTL_MS) return 0;

  const devices = await prisma.pushSubscription.findMany({
    where: { session: { revokedAt: null, expiresAt: { gt: now } }, user: { isActive: true, deletedAt: null, ...(await audienceWhere(alert)) } },
    select: { id: true, user: { select: { staffAlertState: { select: PREFERENCE_SELECT } } } },
  });
  if (devices.length === 0) return 0;

  const { timezone } = await getHotelSettings(alert.hotelId);
  const chosen = devices.filter(({ user }) => {
    const state = user.staffAlertState;
    return shouldPush(alert, { ...preferencesOf(state), mutedKinds: state?.mutedKinds ?? [] }, { now, timeZone: timezone });
  });
  const { count } = await prisma.pushDelivery.createMany({
    data: chosen.map(({ id }) => ({ alertId, subscriptionId: id, occurrence: alert.count, nextAttemptAt: now })),
    skipDuplicates: true,
  });
  return count;
}

/** @returns {Promise<Array<{ id: string, attempts: number }>>} */
const claimDue = (now) => prismaUnfiltered.$queryRaw`
  UPDATE "PushDelivery" SET "status" = 'SENDING', "lockedAt" = ${sqlTimestamp(now)}, "attempts" = "attempts" + 1
  WHERE "id" IN (
    SELECT "id" FROM "PushDelivery"
    WHERE ("status" = 'PENDING' AND "nextAttemptAt" <= ${sqlTimestamp(now)})
       OR ("status" = 'SENDING' AND "lockedAt" < ${sqlTimestamp(new Date(now.getTime() - STALE_MS))})
    ORDER BY "nextAttemptAt"
    LIMIT ${BATCH}
    FOR UPDATE SKIP LOCKED)
  RETURNING "id", "attempts"`;

const DELIVERY_SELECT = Object.freeze({
  id: true,
  attempts: true,
  subscriptionId: true,
  alert: { select: { id: true, hotelId: true, kind: true, severity: true, title: true, body: true, occurredAt: true, hotel: { select: { name: true } } } },
  subscription: {
    select: {
      endpoint: true, p256dh: true, auth: true,
      user: { select: { locale: true, staffAlertState: { select: PREFERENCE_SELECT }, _count: { select: { hotels: true } } } },
    },
  },
});

/** @param {any} row @param {any} signer @param {Date} now */
async function deliver({ id, attempts, subscriptionId, alert, subscription }, signer, now) {
  const { user, ...device } = subscription;
  const payload = pushPayload(alert, {
    hideDetails: preferencesOf(user.staffAlertState).hideDetails,
    locale: user.locale,
    hotelName: user._count.hotels > 0 ? alert.hotel.name : null,
  });
  const { outcome, status, retryAfterMs } = await sendPush(device, payload, signer, {
    ttlSeconds: PUSH_TTL_MS / 1000,
    urgent: payload.urgent,
    topic: alert.id.replaceAll('-', ''),
  });

  if (outcome === 'SENT') {
    await prisma.$transaction([
      prisma.pushDelivery.updateMany({ where: { id }, data: { status: 'SENT', sentAt: now, lockedAt: null, nextAttemptAt: null, error: null } }),
      prisma.pushSubscription.updateMany({ where: { id: subscriptionId }, data: { lastSentAt: now } }),
    ]);
    return outcome;
  }
  if (isDeviceGone(outcome, attempts)) {
    // Bekleyen öteki gönderimleri de birlikte silinir.
    await prisma.pushSubscription.deleteMany({ where: { id: subscriptionId } });
    return 'GONE';
  }
  const nextAttemptAt = outcome !== 'REJECTED' ? nextPushAttempt({ attempts, occurredAt: alert.occurredAt, now, retryAfterMs }) : null;
  const error = (status ? `HTTP ${status}` : 'Bildirim servisine ulaşılamadı').slice(0, MAX_ERROR_LENGTH);
  await prisma.pushDelivery.updateMany({ where: { id }, data: { status: nextAttemptAt ? 'PENDING' : 'FAILED', nextAttemptAt, lockedAt: null, error } });
  return nextAttemptAt ? 'RETRY' : 'FAILED';
}

/**
 * Sırası gelenleri gönderir.
 * @param {Date} [now]
 * @returns {Promise<Record<string, number>>} sonuç → adet
 */
export async function dispatchDuePushes(now = new Date()) {
  /** @type {Record<string, number>} */
  const totals = {};
  if (!secretKeyConfigured()) return totals;
  for (;;) {
    const claimed = await claimDue(now);
    if (claimed.length === 0) return totals;
    const [signer, rows] = await Promise.all([
      pushSigner(),
      prisma.pushDelivery.findMany({ where: { id: { in: claimed.map((row) => row.id) } }, select: DELIVERY_SELECT }),
    ]);
    for (let index = 0; index < rows.length; index += CONCURRENCY) {
      const outcomes = await Promise.all(rows.slice(index, index + CONCURRENCY).map((row) => deliver(row, signer, now)));
      for (const outcome of outcomes) totals[outcome] = (totals[outcome] ?? 0) + 1;
    }
    if (claimed.length < BATCH) return totals;
  }
}

/** Biten gönderim kayıtlarını siler. @param {Date} [now] */
export async function purgePushDeliveries(now = new Date()) {
  const { count } = await prisma.pushDelivery.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - DELIVERY_RETENTION_DAYS * 24 * 60 * 60_000) } },
  });
  return count;
}

/* ─────────────── Tetikleme ─────────────── */

/** Yalnız sunucu süreci gönderir; testler ve betikler `dispatchDuePushes`'ı kendisi çağırır. @type {{ error: Function } | null} */
let activeLogger = null;
/** @type {Promise<unknown> | null} */
let running = null;
let rerun = false;

/** Aynı süreçte tek tur döner; sürerken gelen haber bir tur daha çalıştırır. */
function kick() {
  if (!activeLogger) return;
  if (running) {
    rerun = true;
    return;
  }
  running = (async () => {
    do {
      rerun = false;
      await dispatchDuePushes();
    } while (rerun);
  })()
    .catch((error) => activeLogger?.error({ err: error }, 'Anlık bildirim turu başarısız'))
    .finally(() => {
      running = null;
    });
}

/** @type {(() => void) | null} */
let unsubscribe = null;

/** Uyarı açılınca kuyruğa yazan dinleyici (idempotent). */
export function registerPushSubscribers() {
  unsubscribe?.();
  unsubscribe = eventBus.subscribe('staff.alert.raised', 'push:staff-alert', async ({ alertId }) => {
    // Gönderim beklenmez: uyarıyı açan istek telefon servisini beklememeli.
    if ((await enqueueAlertPushes(alertId)) > 0) kick();
  });
}

/** @param {{ info: Function, error: Function }} logger @returns {() => void} işleri durdurur */
export function startPushJobs(logger) {
  activeLogger = logger;
  const stop = startRecurringJobs(logger, [
    // Yeniden denemeler ve yarım kalanlar; yeni uyarı zaten anında tetikler.
    { name: 'push-dispatch', intervalMs: DISPATCH_INTERVAL_MS, run: async () => kick() },
    { name: 'push-purge', intervalMs: PURGE_INTERVAL_MS, run: () => purgePushDeliveries() },
  ]);
  return () => {
    stop();
    activeLogger = null;
  };
}
