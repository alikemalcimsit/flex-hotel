import { ACTIVE_USER_WINDOW_DAYS } from '@hotelos/hotel-contracts';
import { prismaUnfiltered } from '../../db.js';

/**
 * Kullanım ölçümü (modül 72): otel başına aylık satır (`HotelUsage`), paket fiyatının girdisi. Günlük iş içinde BULUNAN ay
 * yeniden hesaplanır (idempotent: aynı satır güncellenir); geçmiş aylar dondurulur.
 *
 * Tanımlar:
 * - **Oda**: silinmemiş oda sayısı (ay sonu anı değil, hesaplanan an).
 * - **Etkin kullanıcı**: pasife alınmamış / silinmemiş ve son `ACTIVE_USER_WINDOW_DAYS` günde oturum açmış (giriş ve
 *   yenileme `RefreshToken` satırı yazar) kullanıcı; o otelde oturum açan ana-otel kullanıcıları ve zincir erişimi olanlar dahil.
 * - **LLM harcaması**: `LlmUsageDaily.costUsd` toplamı (ay içindeki günler).
 * - **SMS / WhatsApp**: ay içinde gönderilmiş (`SENT` / `DELIVERED`) bildirim adedi.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** @param {Date} date @returns {string} "YYYY-MM" (UTC) */
export function monthKey(date) {
  return date.toISOString().slice(0, 7);
}

/** @param {string} month "YYYY-MM" @returns {{ from: Date, to: Date }} [from, to) UTC */
export function monthRange(month) {
  const [year, number] = month.split('-').map(Number);
  return { from: new Date(Date.UTC(year, number - 1, 1)), to: new Date(Date.UTC(year, number, 1)) };
}

/**
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function measureUsage(hotelId, { now = new Date() } = {}) {
  const month = monthKey(now);
  const { from, to } = monthRange(month);
  const activeSince = new Date(now.getTime() - ACTIVE_USER_WINDOW_DAYS * DAY_MS);

  const [rooms, activeRows, llm, sent] = await Promise.all([
    prismaUnfiltered.room.count({ where: { hotelId, deletedAt: null } }),
    prismaUnfiltered.refreshToken.findMany({
      where: { hotelId, createdAt: { gte: activeSince }, user: { isActive: true, deletedAt: null } },
      distinct: ['userId'],
      select: { userId: true },
    }),
    prismaUnfiltered.llmUsageDaily.aggregate({ where: { hotelId, date: { gte: from, lt: to } }, _sum: { costUsd: true } }),
    prismaUnfiltered.notification.groupBy({
      by: ['channel'],
      where: { hotelId, channel: { in: ['SMS', 'WHATSAPP'] }, status: { in: ['SENT', 'DELIVERED'] }, sentAt: { gte: from, lt: to } },
      _count: { _all: true },
    }),
  ]);
  const countOf = (channel) => sent.find((row) => row.channel === channel)?._count._all ?? 0;
  return {
    month,
    rooms,
    activeUsers: activeRows.length,
    llmCostUsd: llm._sum.costUsd ?? 0,
    smsCount: countOf('SMS'),
    whatsappCount: countOf('WHATSAPP'),
  };
}

/**
 * Bulunan ayın satırını yazar (yoksa açar).
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function recordUsage(hotelId, options = {}) {
  const { month, ...values } = await measureUsage(hotelId, options);
  return prismaUnfiltered.hotelUsage.upsert({
    where: { hotelId_month: { hotelId, month } },
    create: { hotelId, month, ...values },
    update: { ...values, computedAt: new Date() },
  });
}

/** Tüm (silinmemiş) otellerin bulunan ay satırı; bir otelin hatası diğerlerini durdurmaz. */
export async function recordUsageForAllHotels(logger, options = {}) {
  const hotels = await prismaUnfiltered.hotel.findMany({ where: { deletedAt: null }, select: { id: true } });
  let recorded = 0;
  for (const hotel of hotels) {
    try {
      await recordUsage(hotel.id, options);
      recorded += 1;
    } catch (error) {
      logger.error({ err: error, hotelId: hotel.id }, 'Kullanım ölçümü başarısız');
    }
  }
  return { hotels: hotels.length, recorded };
}

/** @param {{ month: string, rooms: number, activeUsers: number, llmCostUsd: unknown, smsCount: number, whatsappCount: number, computedAt: Date }} row */
export function usageDto(row) {
  return {
    month: row.month,
    rooms: row.rooms,
    activeUsers: row.activeUsers,
    llmCostUsd: Number(row.llmCostUsd),
    smsCount: row.smsCount,
    whatsappCount: row.whatsappCount,
    computedAt: row.computedAt.toISOString(),
  };
}
