import {
  MARINA_BOAT_TYPE_LABELS,
  MARINA_CONTRACT_KIND_LABELS,
  MARINA_CONTRACT_STATE_LABELS,
  MARINA_METER_KIND_LABELS,
  MARINA_ORDER_STATUS_LABELS,
  MARINA_SERVICE_UNIT_LABELS,
} from '@hotelos/hotel-contracts';
import { MARINA_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Marinanın (modül 67) ortak ön yüz parçaları: sorgu anahtarları, canlı tazeleme, rozet tonları, ölçü / para metni.
 */

export { formatMoney } from './format.js';
export { formatDay, formatStamp, newRequestId } from './vertical.js';

export const marinaKeys = Object.freeze({
  all: ['marina'],
  plan: (filters) => ['marina', 'plan', filters],
  piers: () => ['marina', 'piers'],
  berths: (filters) => ['marina', 'berths', filters],
  berth: (id) => ['marina', 'berth', id],
  boats: (filters) => ['marina', 'boats', filters],
  boat: (id) => ['marina', 'boat', id],
  tariffs: (filters) => ['marina', 'tariffs', filters ?? {}],
  services: (filters) => ['marina', 'services', filters ?? {}],
  berthOptions: (filters) => ['marina', 'berth-options', filters],
  contracts: (filters) => ['marina', 'contracts', filters],
  contract: (id) => ['marina', 'contract', id],
  meterRound: (filters) => ['marina', 'meter-round', filters],
  readings: (filters) => ['marina', 'readings', filters],
  orders: (filters) => ['marina', 'orders', filters],
  settings: () => ['marina', 'settings'],
});

/** Marina ekranları kanaldan gelen her değişiklikte marina sorgularını tazeler (kopukken periyodik). */
export function useMarinaLive() {
  return useLiveChannel(MARINA_CHANNEL, { queryKeys: [marinaKeys.all] });
}

export const CONTRACT_STATE_TONES = Object.freeze({ UPCOMING: 'info', BERTHED: 'success', ENDED: 'neutral', CANCELLED: 'neutral' });
export const ORDER_STATUS_TONES = Object.freeze({ PLANNED: 'info', DONE: 'success', CANCELLED: 'neutral' });
export const INSURANCE_TONES = Object.freeze({ VALID: 'success', EXPIRING: 'warning', EXPIRED: 'danger', MISSING: 'warning' });
export const INSURANCE_LABELS = Object.freeze({ VALID: 'Sigorta geçerli', EXPIRING: 'Sigorta bitiyor', EXPIRED: 'Sigorta bitmiş', MISSING: 'Sigorta girilmemiş' });

export const contractStateLabel = (state) => MARINA_CONTRACT_STATE_LABELS[state] ?? state;
export const contractKindLabel = (kind) => MARINA_CONTRACT_KIND_LABELS[kind] ?? kind;
export const boatTypeLabel = (type) => MARINA_BOAT_TYPE_LABELS[type] ?? type;
export const meterKindLabel = (kind) => MARINA_METER_KIND_LABELS[kind] ?? kind;
export const orderStatusLabel = (status) => MARINA_ORDER_STATUS_LABELS[status] ?? status;
export const serviceUnitLabel = (unit) => MARINA_SERVICE_UNIT_LABELS[unit] ?? unit;

/** "12.40" → "12,4 m" (boşsa "—"). */
export function formatMeters(value) {
  if (value === null || value === undefined || value === '') return '—';
  return `${Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} m`;
}

/** Tekne ölçüsü özeti: "12,4 × 3,9 m · 1,9 m su çekimi". */
export function formatBoatSize(boat) {
  const size = `${Number(boat.length).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} × ${formatMeters(boat.beam)}`;
  return boat.draft ? `${size} · ${formatMeters(boat.draft)} su çekimi` : size;
}

/** Sayaç değeri / tüketim ("1.234,5"). */
export const formatReading = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 2 }));
