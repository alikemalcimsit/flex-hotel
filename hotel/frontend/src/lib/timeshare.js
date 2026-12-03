import { timeshareParseDuesPeriod } from '@hotelos/hotel-contracts';
import { getIntlLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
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
/** Takvim hücre türleri (lejant sırası). */
export const CELL_KINDS = Object.freeze(Object.keys(CELL_STYLES));
export const cellLabel = (kind) => tNow(`timeshare.cell.${kind}`, kind);
export const USAGE_TONES = Object.freeze({ RESERVED: 'success', RENTAL: 'warning', BLOCKED: 'danger', CONFLICT: 'danger', SKIPPED: 'neutral' });
export const SWAP_TONES = Object.freeze({ PENDING_OWNER: 'info', PENDING_APPROVAL: 'warning', APPROVED: 'success', REJECTED: 'danger', DECLINED: 'neutral', CANCELLED: 'neutral' });
export const DUES_TONES = Object.freeze({ PAID: 'success', UNPAID: 'info', OVERDUE: 'danger' });
export const duesStateLabel = (state) => tNow(`timeshare.duesState.${state}`, state);

export const seasonLabel = (season) => tNow(`timeshare.season.${season}`, season);
export const usageLabel = (status) => tNow(`timeshare.usageStatus.${status}`, status);
export const swapStatusLabel = (status) => tNow(`timeshare.swapStatus.${status}`, status);
export const swapKindLabel = (kind) => tNow(`timeshare.swapKind.${kind}`, kind);
export const modeLabel = (mode) => tNow(`timeshare.mode.${mode}`, mode);
export const frequencyLabel = (value) => tNow(`timeshare.duesFrequency.${value}`, value);
export const weekdayLabel = (day) => tNow(`timeshare.weekday.${day}`, String(day));
export const pointsKindLabel = (kind) => tNow(`timeshare.pointsKind.${kind}`, kind);
/** "A-12 · 27. hafta" */
export const weekText = (unit, week) => tNow('timeshare.weekText', { unit: unit ?? '—', week });
/** "2027" → "2027", "2027-H1" → "2027 1. yarı", "2027-Q3" → "2027 3. çeyrek". @param {string} period */
export function duesPeriodLabel(period) {
  const parsed = timeshareParseDuesPeriod(period);
  if (!parsed || parsed.count === 1) return period;
  return tNow(parsed.count === 2 ? 'timeshare.duesPeriod.half' : 'timeshare.duesPeriod.quarter', { year: parsed.year, index: parsed.index + 1 });
}
/** Etkin dilde sayı (binlik ayracı). @param {number | string} value */
export const formatCount = (value) => Number(value).toLocaleString(getIntlLocale());
/** Etkin dilde küçük harf (cümle içi etiket). @param {string} text */
export const lowerText = (text) => text.toLocaleLowerCase(getIntlLocale());
