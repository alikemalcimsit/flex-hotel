import { LICENSE_ALERT_DAYS, licenseState } from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../../db.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { startRecurringJobs } from '../../lib/recurring.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { recordUsageForAllHotels } from './usage.js';

/**
 * Lisans modülünün zamanlanmış işleri (modül 72; yalnızca sunucu sürecinde).
 *
 * | İş                  | Sıklık | Neden |
 * |---------------------|--------|-------|
 * | Lisans bitiş zili   | 6 saat | Deneme / dönem bitimine 7 / 3 / 1 gün kala, bitince ve askıdaki otel için ayar yöneticisine zil |
 * | Kullanım ölçümü     | 6 saat | Bulunan ayın oda / kullanıcı / LLM / SMS / WhatsApp satırı (aynı satır güncellenir) |
 *
 * Zil idempotent: `dedupeKey` (abonelik + bitiş anı + eşik) aynı uyarıyı tekrar açmaz; bitiş tarihi uzatılınca yeni anahtar.
 */

const SWEEP_INTERVAL_MS = 6 * 60 * 60_000;

/** @param {number} daysLeft @returns {number | null} bu gün sayısına karşılık gelen en küçük eşik (7 / 3 / 1) */
export function alertBucket(daysLeft) {
  const sorted = [...LICENSE_ALERT_DAYS].sort((a, b) => a - b);
  return sorted.find((days) => daysLeft <= days) ?? null;
}

/**
 * Bir aboneliğin şu an göndermesi gereken uyarı; yoksa `null`. Saf (veritabanına dokunmaz).
 *
 * @param {{ id: string, status: string, trialEndsAt: Date | null, validFrom: Date, validTo: Date | null, updatedAt: Date }} subscription
 * @param {Date} now
 * @returns {{ title: string, body: string, severity: 'INFO' | 'WARNING' | 'CRITICAL', dedupeKey: string } | null}
 */
export function dueAlert(subscription, now = new Date()) {
  const state = licenseState(subscription, now);
  const label = subscription.status === 'TRIAL' ? 'Deneme süreniz' : 'Aboneliğiniz';
  const endKey = state.endsAt ?? 'open';
  const base = `license:${subscription.id}:${endKey}`;
  if (state.state === 'SUSPENDED') {
    return {
      title: 'Aboneliğiniz askıda',
      body: 'Yalnız temel modüller kullanılabilir. Paketinizi yenilemek için FlexAI ekibiyle görüşün.',
      severity: 'CRITICAL',
      dedupeKey: `license:suspended:${subscription.id}:${subscription.updatedAt.getTime()}`,
    };
  }
  if (state.state === 'EXPIRED') {
    return {
      title: `${label} sona erdi`,
      body: 'Yalnız temel modüller kullanılabilir; diğer modüller yenilenene kadar kapalı.',
      severity: 'CRITICAL',
      dedupeKey: `${base}:expired`,
    };
  }
  if (state.full && state.daysLeft !== null) {
    const bucket = alertBucket(state.daysLeft);
    if (bucket !== null) {
      return {
        title: `${label} ${state.daysLeft <= 1 ? 'yarın' : `${state.daysLeft} gün sonra`} bitiyor`,
        body: 'Bittiğinde yalnız temel modüller kullanılabilir. Yenilemek için FlexAI ekibiyle görüşün.',
        severity: bucket === 1 ? 'CRITICAL' : 'WARNING',
        dedupeKey: `${base}:d${bucket}`,
      };
    }
  }
  return null;
}

/**
 * Bütün abonelikleri tarar; gereken uyarıları açar (idempotent).
 * @param {{ info: Function, error: Function }} logger
 * @param {{ now?: Date }} [options]
 */
export async function sweepLicenseAlerts(logger, { now = new Date() } = {}) {
  const subscriptions = await prismaUnfiltered.hotelSubscription.findMany({
    where: { status: { in: ['TRIAL', 'ACTIVE', 'SUSPENDED'] }, hotel: { deletedAt: null } },
    select: { id: true, hotelId: true, status: true, trialEndsAt: true, validFrom: true, validTo: true, updatedAt: true },
  });
  let alerted = 0;
  for (const subscription of subscriptions) {
    const alert = dueAlert(subscription, now);
    if (!alert) continue;
    try {
      await writeWithEvents((tx, stage) =>
        raiseStaffAlert(tx, stage, {
          hotelId: subscription.hotelId,
          kind: 'LICENSE',
          severity: alert.severity,
          title: alert.title,
          body: alert.body,
          link: '/ayarlar/paketim',
          permission: PERMISSIONS.SETTINGS_MANAGE,
          entityType: 'HotelSubscription',
          entityId: subscription.id,
          dedupeKey: alert.dedupeKey,
        }),
      );
      alerted += 1;
    } catch (error) {
      logger.error({ err: error, hotelId: subscription.hotelId }, 'Lisans zili açılamadı');
    }
  }
  return { checked: subscriptions.length, alerted };
}

/**
 * @param {{ info: Function, warn: Function, error: Function }} logger
 * @returns {() => void}
 */
export function startLicenseJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'license-alert-sweep',
      intervalMs: SWEEP_INTERVAL_MS,
      run: async () => {
        const result = await sweepLicenseAlerts(logger);
        if (result.alerted > 0) logger.info(result, 'Lisans zili: bitişe yaklaşan / biten abonelikler');
      },
    },
    {
      name: 'license-usage-measure',
      intervalMs: SWEEP_INTERVAL_MS,
      run: async () => {
        const result = await recordUsageForAllHotels(logger);
        logger.info(result, 'Kullanım ölçümü güncellendi');
      },
    },
  ]);
}

