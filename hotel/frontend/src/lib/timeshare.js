import {
  TIMESHARE_DUES_FREQUENCY_LABELS,
  TIMESHARE_MODE_LABELS,
  TIMESHARE_SEASON_SHORT,
  TIMESHARE_SWAP_KIND_LABELS,
  TIMESHARE_SWAP_STATUS_LABELS,
  TIMESHARE_USAGE_STATUS_LABELS,
  TIMESHARE_WEEKDAY_LABELS,
} from '@hotelos/hotel-contracts';
import { TIMESHARE_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Devremülkün (modül 66) ortak ön yüz parçaları: sorgu anahtarları, canlı tazeleme, rozet tonları, etiketler.
 */

export { formatMoney } from './format.js';
export { formatDay, formatStamp, newRequestId } from './vertical.js';
export { comma, toAmount } from './apartment.js';

export const timeshareKeys = Object.freeze({
  all: ['timeshare'],
  owners: (search) => ['timeshare', 'owners', search ?? ''],
  owner: (id) => ['timeshare', 'owner', id],
  shares: () => ['timeshare', 'shares'],
  calendar: (year) => ['timeshare', 'calendar', year],
  swaps: (status) => ['timeshare', 'swaps', status],
  bookings: (status) => ['timeshare', 'bookings', status ?? 'ALL'],
  dues: (filters) => ['timeshare', 'dues', filters],
  settings: () => ['timeshare', 'settings'],
});

/** Devremülk ekranları kanaldan gelen her değişiklikte devremülk sorgularını tazeler (kopukken periyodik). */
export function useTimeshareLive() {
  return useLiveChannel(TIMESHARE_CHANNEL, { queryKeys: [timeshareKeys.all] });
}

export const SEASON_TONES = Object.freeze({ RED: 'danger', WHITE: 'neutral', BLUE: 'info' });
/** Takvim hücresinin rengi (sezon şeridi değil, hücre türü). */
export const CELL_STYLES = Object.freeze({
  OWNER: 'bg-ink text-surface',
  RENTAL: 'bg-warning-soft text-warning-ink',
  BLOCKED: 'bg-danger-soft text-danger-ink',
  CONFLICT: 'bg-danger-soft text-danger-ink',
  PENDING: 'bg-line text-ink',
  POINTS: 'bg-info-soft text-info-ink',
  SOLD: 'bg-success-soft text-success-ink',
  FREE: 'bg-surface text-ink-muted',
});
export const CELL_LABELS = Object.freeze({
  OWNER: 'Malik kullanımı',
  RENTAL: 'Kiralama havuzu',
  BLOCKED: 'Aidat engeli',
  CONFLICT: 'Açılamadı',
  PENDING: 'Hisse var, dağıtılmadı',
  POINTS: 'Puanla konaklama',
  SOLD: 'Otelin satışı',
  FREE: 'Boş',
});
export const USAGE_TONES = Object.freeze({ RESERVED: 'success', RENTAL: 'warning', BLOCKED: 'danger', CONFLICT: 'danger', SKIPPED: 'neutral' });
export const SWAP_TONES = Object.freeze({ PENDING_OWNER: 'info', PENDING_APPROVAL: 'warning', APPROVED: 'success', REJECTED: 'danger', DECLINED: 'neutral', CANCELLED: 'neutral' });
export const DUES_TONES = Object.freeze({ PAID: 'success', UNPAID: 'info', OVERDUE: 'danger' });
export const DUES_STATE_LABELS = Object.freeze({ PAID: 'Ödendi', UNPAID: 'Vadesi gelmedi', OVERDUE: 'Gecikmiş' });

export const seasonLabel = (season) => TIMESHARE_SEASON_SHORT[season] ?? season;
export const usageLabel = (status) => TIMESHARE_USAGE_STATUS_LABELS[status] ?? status;
export const swapStatusLabel = (status) => TIMESHARE_SWAP_STATUS_LABELS[status] ?? status;
export const swapKindLabel = (kind) => TIMESHARE_SWAP_KIND_LABELS[kind] ?? kind;
export const modeLabel = (mode) => TIMESHARE_MODE_LABELS[mode] ?? mode;
export const frequencyLabel = (value) => TIMESHARE_DUES_FREQUENCY_LABELS[value] ?? value;
export const weekdayLabel = (day) => TIMESHARE_WEEKDAY_LABELS[day] ?? String(day);
/** "A-12 · 27. hafta" */
export const weekText = (unit, week) => `${unit ?? '—'} · ${week}. hafta`;
