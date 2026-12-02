import { APARTMENT_LAYOUTS, APARTMENT_METER_KIND_LABELS, APARTMENT_METER_UNITS, LEASE_PERIOD_STATUS_LABELS, LEASE_STATE_LABELS } from '@hotelos/hotel-contracts';
import { APARTMENT_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Apart / rezidansın (modül 64) ortak ön yüz parçaları: sorgu anahtarları, canlı tazeleme, rozet tonları, dönem / sayaç metni.
 */

export { formatMoney } from './format.js';
export { formatDay, formatStamp, newRequestId } from './vertical.js';

export const apartmentKeys = Object.freeze({
  all: ['apartment'],
  units: (filters) => ['apartment', 'units', filters ?? {}],
  unit: (id) => ['apartment', 'unit', id],
  leases: (filters) => ['apartment', 'leases', filters],
  lease: (id) => ['apartment', 'lease', id],
  readings: (filters) => ['apartment', 'readings', filters ?? {}],
  settings: () => ['apartment', 'settings'],
});

/** Apart ekranları kanaldan gelen her değişiklikte apart sorgularını tazeler (kopukken periyodik). */
export function useApartmentLive() {
  return useLiveChannel(APARTMENT_CHANNEL, { queryKeys: [apartmentKeys.all] });
}

export const LEASE_STATE_TONES = Object.freeze({ UPCOMING: 'info', ACTIVE: 'success', ENDED: 'neutral', CANCELLED: 'neutral' });
/** Dönem durumu: `OPEN` sunucuda satırı olmayan (henüz işlenmemiş) dönem. */
export const PERIOD_STATUS_TONES = Object.freeze({ OPEN: 'neutral', DONE: 'success', FAILED: 'danger' });
const PERIOD_OPEN_LABEL = 'Sürüyor / bekliyor';

export const leaseStateLabel = (state) => LEASE_STATE_LABELS[state] ?? state;
export const periodStatusLabel = (status) => (status === 'OPEN' ? PERIOD_OPEN_LABEL : (LEASE_PERIOD_STATUS_LABELS[status] ?? status));
export const meterKindLabel = (kind) => APARTMENT_METER_KIND_LABELS[kind] ?? kind;
export const meterUnit = (kind) => APARTMENT_METER_UNITS[kind] ?? '';
export const LAYOUT_OPTIONS = Object.freeze([{ value: '', label: 'Seçilmedi' }, ...APARTMENT_LAYOUTS.map((value) => ({ value, label: value }))]);

/** "2026-12" → "Aralık 2026". */
const periodFormatter = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const formatPeriod = (period) => (period ? periodFormatter.format(new Date(`${period}-01T00:00:00Z`)) : '—');

/** Sayaç değeri / tüketim ("1.234,5"). */
export const formatReading = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 2 }));

/** Sayaç birim fiyatı 4 ondalığa kadar (3,2000 → "3,20"; 0,4550 → "0,455"). */
export const formatUnitPrice = (value) => Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** "1234.50" → "1234,50" (formda ondalık virgül; boşsa ""). */
export const comma = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));

/** Tutar metni ("1234,50" de olur) → "1234.50"; geçersiz / boşsa null. */
export function toAmount(text) {
  const clean = String(text ?? '').trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}
