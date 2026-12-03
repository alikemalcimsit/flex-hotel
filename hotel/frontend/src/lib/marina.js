import { getIntlLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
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
/** Sigorta durumu metni (etkin dilde). @param {string} status */
export const insuranceLabel = (status) => tNow(`marina.insurance.${status}`, status);

export const contractStateLabel = (state) => tNow(`marina.contractState.${state}`, state);
export const contractKindLabel = (kind) => tNow(`marina.contractKind.${kind}`, kind);
export const boatTypeLabel = (type) => tNow(`marina.boatType.${type}`, type);
export const meterKindLabel = (kind) => tNow(`marina.meterKind.${kind}`, kind);
export const orderStatusLabel = (status) => tNow(`marina.orderStatus.${status}`, status);
export const serviceUnitLabel = (unit) => tNow(`marina.serviceUnit.${unit}`, unit);

/** Etkin dilde ondalık sayı (en çok 2 hane). */
const formatDecimal = (value) => Number(value).toLocaleString(getIntlLocale(), { maximumFractionDigits: 2 });

/** "12.40" → "12,4 m" (boşsa "—"). */
export function formatMeters(value) {
  if (value === null || value === undefined || value === '') return '—';
  return `${formatDecimal(value)} m`;
}

/** Tekne ölçüsü özeti: "12,4 × 3,9 m · 1,9 m su çekimi". */
export function formatBoatSize(boat) {
  const size = `${formatDecimal(boat.length)} × ${formatMeters(boat.beam)}`;
  return boat.draft ? tNow('marina.boatSize.withDraft', { size, draft: formatMeters(boat.draft) }) : size;
}

/** Sayaç değeri / tüketim ("1.234,5"). */
export const formatReading = (value) => (value === null || value === undefined ? '—' : formatDecimal(value));
