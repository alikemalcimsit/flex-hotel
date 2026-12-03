import { ONLINE_ORDER_SLOT_MINUTES } from '@hotelos/hotel-contracts';
import { tNow } from '../i18n/translate.js';

/**
 * Online paket sipariş sayfasının (modül 42'nin public sayfası) personel ekranları: sorgu anahtarları, yollar ve saf
 * yardımcılar (sorgu kancaları `onlineOrderQueries.js`'te: bu dosya tarayıcısız test edilir).
 *
 * Anahtarlar `['pos', 'online-orders', ...]` altındadır: restoranın `pos.changed` kanalı (`pos.online_order.changed`
 * dahil) POS anahtarlarının hepsini tazeler — yeni online sipariş panoya kendiliğinden düşer.
 */

export const onlineOrderKeys = Object.freeze({
  all: ['pos', 'online-orders'],
  settings: ['pos', 'online-orders', 'settings'],
  /** @param {object} filters */
  pending: (filters) => ['pos', 'online-orders', 'pending', filters],
  /** @param {string} deliveryOrderId */
  byDelivery: (deliveryOrderId) => ['pos', 'online-orders', 'by-delivery', deliveryOrderId],
});

export const ONLINE_ORDER_SETTINGS_PATH = '/pos/paket/online';

export const ONLINE_ORDER_STATUS_TONES = Object.freeze({
  PENDING_PAYMENT: 'neutral',
  PAID: 'success',
  PENDING_CONFIRMATION: 'warning',
  RELEASED: 'info',
  CANCELLED: 'neutral',
});

/** Gün adları sözlükte: `pos.weekday.<1-7>`, kısası `pos.weekdayShort.<1-7>`. @param {number} day */
export const weekdayShort = (day) => tNow(`pos.weekdayShort.${day}`);
/** Zaman dilimi seçenekleri (etkin dilde). */
export const slotOptions = () => ONLINE_ORDER_SLOT_MINUTES.map((value) => ({ value: String(value), label: tNow('pos.slotMinutes', { minutes: value }) }));

/**
 * Bekleyen online siparişin panodaki işlemleri (sunucu kuralının karşılığı; sunucu yine denetler): kapıda ödemeli
 * sipariş onaylanır ya da reddedilir; ödenmiş sipariş (aktör kapalı / takıldı) mutfağa gönderilir; ödeme bekleyen
 * iptal edilebilir (ödeme sürerken de: geç gelen ödeme mutfağa düşmez, iade zili çalar).
 *
 * @param {{ status: string, linkStatus: string | null }} order
 * @param {{ canOperate: boolean }} access
 * @returns {string[]} 'confirm' | 'send' | 'reject'
 */
export function onlineOrderActions(order, { canOperate }) {
  if (!canOperate) return [];
  if (order.status === 'PENDING_CONFIRMATION') return ['confirm', 'reject'];
  if (order.status === 'PAID') return ['send'];
  if (order.status === 'PENDING_PAYMENT') return ['reject'];
  return [];
}

/**
 * Süre dolumuna kalan (dakika; geçtiyse 0) — kartta "12 dk içinde onaylayın".
 * @param {string | null} expiresAt @param {number} now
 */
export function minutesLeft(expiresAt, now) {
  if (!expiresAt) return null;
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 60_000));
}

/**
 * Haftalık saatlerin özeti: aynı saat aralığı olan günler birleşir ("Pzt–Cuma 11:00–22:00 · Cmt 12:00–23:00").
 * Boşsa "Açık vardiya varken her zaman".
 * @param {Array<{ day: number, from: string, to: string }>} hours
 */
export function hoursSummary(hours) {
  if (!hours?.length) return tNow('pos.hoursAlways');
  const byRange = new Map();
  for (const range of [...hours].sort((a, b) => a.day - b.day || a.from.localeCompare(b.from))) {
    const key = `${range.from}–${range.to}`;
    byRange.set(key, [...(byRange.get(key) ?? []), range.day]);
  }
  const short = weekdayShort;
  return [...byRange.entries()]
    .map(([range, days]) => {
      const consecutive = days.every((day, index) => index === 0 || day === days[index - 1] + 1);
      const label = days.length > 2 && consecutive ? `${short(days[0])}–${short(days.at(-1))}` : days.map(short).join(', ');
      return `${label} ${range}`;
    })
    .join(' · ');
}

/**
 * Formdaki saat satırlarını ayar biçimine çevirir: işaretli her gün için aynı aralık (basit mod: "hafta içi /
 * hafta sonu" gibi iki satır yeter).
 * @param {Array<{ days: number[], from: string, to: string }>} rows
 */
export function expandHours(rows) {
  return rows.flatMap((row) => row.days.map((day) => ({ day, from: row.from, to: row.to })));
}

/**
 * Ayardaki saatleri form satırlarına toplar (aynı aralık = tek satır).
 * @param {Array<{ day: number, from: string, to: string }>} hours
 */
export function groupHours(hours) {
  const rows = new Map();
  for (const range of hours ?? []) {
    const key = `${range.from}|${range.to}`;
    const row = rows.get(key) ?? { days: [], from: range.from, to: range.to };
    rows.set(key, { ...row, days: [...row.days, range.day].sort((a, b) => a - b) });
  }
  return [...rows.values()];
}
