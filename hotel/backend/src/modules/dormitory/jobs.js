import { randomUUID } from 'node:crypto';
import { runWithContext } from '@hotelos/core';
import { PERMISSIONS, latestCurfewAt } from '@hotelos/hotel-contracts';
import { startRecurringJobs } from '../../lib/recurring.js';
import { sqlTimestamp } from '../../lib/sql-time.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { overdueSummary } from './installments.js';
import { rollCallRows } from './leaves.js';
import { DORM_SYSTEM_ACTOR, calendarToday, loadDormSettings, prisma } from './shared.js';
import { licensedHotels } from '../licensing/service.js';

/**
 * Yurdun zamanlanmış işleri (yalnız sunucu sürecinde, modül 65).
 *
 * | İş                 | Sıklık | Neden |
 * |--------------------|--------|-------|
 * | Yoklama zili       | 5 dk   | Giriş saati sınırı geçince yurtta yerleşik olup içeride olmayan, izinsiz öğrenci varsa zil (bir kez) |
 * | Gecikmiş taksit    | 30 dk  | Günde bir kez: vadesi geçmiş ve ödenmemiş taksiti olan kayıt varsa zil |
 *
 * Her iş otel başına **sahiplenir** (ayar satırındaki son tarih koşullu yazılır; zil aynı transaction'da): iki süreç
 * aynı anda çalışsa da tek zil çalar, zil yazılamazsa sahiplenme de geri alınır. Sunucu sınırdan çok sonra açıldıysa
 * (`CURFEW_ALERT_WINDOW_MS`) bayat yoklama zili çalınmaz, yalnız işaretlenir.
 */

const CURFEW_INTERVAL_MS = 5 * 60_000;
const OVERDUE_INTERVAL_MS = 30 * 60_000;
/** Sınırdan bu kadar sonrasına kadar yoklama zili çalar. */
export const CURFEW_ALERT_WINDOW_MS = 2 * 3_600_000;
/** Zilde adı yazılan en fazla öğrenci. */
const NAMES_IN_ALERT = 5;

/** Yurt türündeki tesisler. */
const dormHotels = async () => licensedHotels(await prisma.hotel.findMany({ where: { vertical: 'DORMITORY' }, select: { id: true, timezone: true } }), 'dormitory');

/**
 * Bir tesisin yoklama zili (sınır geçtiyse, bu sınır için çalmadıysa).
 * @param {{ id: string, timezone: string }} hotel @param {{ now?: Date }} [options]
 * @returns {Promise<number>} eksik öğrenci sayısı (zil çalmadıysa 0)
 */
export async function runCurfewCheck(hotel, { now = new Date() } = {}) {
  const settings = await loadDormSettings(prisma, hotel.id);
  if (!settings.curfewAlert) return 0;
  const curfewAt = latestCurfewAt(now, settings.curfewTime, hotel.timezone);
  if (settings.lastCurfewAt && settings.lastCurfewAt.getTime() >= curfewAt.getTime()) return 0;
  return writeWithEvents(async (tx, stage) => {
    await tx.dormSettings.upsert({ where: { hotelId: hotel.id }, create: { hotelId: hotel.id }, update: {} });
    const claimed = await tx.$executeRaw`
      UPDATE "DormSettings" SET "lastCurfewAt" = ${sqlTimestamp(curfewAt)}
      WHERE "hotelId" = ${hotel.id} AND ("lastCurfewAt" IS NULL OR "lastCurfewAt" < ${sqlTimestamp(curfewAt)})`;
    if (!claimed) return 0;
    if (now.getTime() - curfewAt.getTime() > CURFEW_ALERT_WINDOW_MS) return 0;
    const missing = (await rollCallRows(tx, hotel.id, now)).filter((row) => row.status === 'MISSING');
    if (missing.length === 0) return 0;
    const names = missing.slice(0, NAMES_IN_ALERT).map((row) => (row.bed ? `${row.name} (${row.bed})` : row.name));
    await raiseStaffAlert(tx, stage, {
      hotelId: hotel.id,
      kind: 'DORMITORY',
      severity: 'WARNING',
      title: `Yoklama: ${missing.length} öğrenci giriş saatinden (${settings.curfewTime}) sonra yurtta değil`,
      body: `${names.join(', ')}${missing.length > names.length ? ` ve ${missing.length - names.length} kişi daha` : ''}. İzinli olanlar sayılmadı.`,
      link: '/yurt/kapi/yoklama',
      permission: PERMISSIONS.DORM_VIEW,
      entityType: 'DormRollCall',
      dedupeKey: `dorm-curfew:${curfewAt.toISOString()}`,
    });
    return missing.length;
  });
}

/**
 * Bir tesisin gecikmiş taksit zili (günde bir kez).
 * @param {{ id: string, timezone: string }} hotel @param {{ now?: Date }} [options]
 * @returns {Promise<number>} gecikmiş kayıt sayısı (zil çalmadıysa 0)
 */
export async function runOverdueCheck(hotel, { now = new Date() } = {}) {
  const settings = await loadDormSettings(prisma, hotel.id);
  if (!settings.overdueAlert) return 0;
  const today = calendarToday(hotel, now);
  if (settings.lastOverdueDay && settings.lastOverdueDay >= today) return 0;
  return writeWithEvents(async (tx, stage) => {
    await tx.dormSettings.upsert({ where: { hotelId: hotel.id }, create: { hotelId: hotel.id }, update: {} });
    const claimed = await tx.$executeRaw`
      UPDATE "DormSettings" SET "lastOverdueDay" = ${today}::date
      WHERE "hotelId" = ${hotel.id} AND ("lastOverdueDay" IS NULL OR "lastOverdueDay" < ${today}::date)`;
    if (!claimed) return 0;
    const summary = await overdueSummary(tx, hotel.id, today);
    if (summary.count === 0) return 0;
    await raiseStaffAlert(tx, stage, {
      hotelId: hotel.id,
      kind: 'DORMITORY',
      severity: 'WARNING',
      title: `Gecikmiş taksit: ${summary.count} öğrenci, toplam ${summary.amount}`,
      body: `${summary.names.join(', ')}${summary.count > summary.names.length ? ` ve ${summary.count - summary.names.length} kişi daha` : ''}.`,
      link: '/yurt/kayit/taksitler',
      permission: PERMISSIONS.DORM_VIEW,
      entityType: 'DormInstallment',
      dedupeKey: `dorm-overdue:${today}`,
    });
    return summary.count;
  });
}

/**
 * Bütün yurtlar; bir tesisin hatası diğerlerini durdurmaz.
 * @param {(hotel: { id: string, timezone: string }) => Promise<number>} check @param {any} logger @param {string} label
 */
async function eachDorm(check, logger, label) {
  let total = 0;
  for (const hotel of await dormHotels()) {
    try {
      total += await runWithContext({ correlationId: randomUUID(), actor: DORM_SYSTEM_ACTOR }, () => check(hotel));
    } catch (error) {
      logger.error?.({ err: error, hotelId: hotel.id }, label);
    }
  }
  return total;
}

/**
 * @param {{ info: Function, warn: Function, error: Function }} logger
 * @returns {() => void}
 */
export function startDormitoryJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'dormitory-curfew',
      intervalMs: CURFEW_INTERVAL_MS,
      run: async () => {
        const missing = await eachDorm(runCurfewCheck, logger, 'Yurt yoklama zili çalınamadı');
        if (missing > 0) logger.info({ missing }, 'Yurt yoklaması: eksik öğrenci zili');
      },
    },
    {
      name: 'dormitory-overdue',
      intervalMs: OVERDUE_INTERVAL_MS,
      run: async () => {
        const overdue = await eachDorm(runOverdueCheck, logger, 'Yurt gecikmiş taksit zili çalınamadı');
        if (overdue > 0) logger.info({ overdue }, 'Yurt: gecikmiş taksit zili');
      },
    },
  ]);
}
