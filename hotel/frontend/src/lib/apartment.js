import { APARTMENT_LAYOUTS, APARTMENT_METER_KIND_LABELS, APARTMENT_METER_UNITS, LEASE_PERIOD_STATUS_LABELS, LEASE_STATE_LABELS, normalizeDecimalInput } from '@hotelos/hotel-contracts';
import { getIntlLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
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
export const leaseStateLabel = (state) => (state in LEASE_STATE_LABELS ? tNow(`apartment.leaseState.${state}`) : state);
export const periodStatusLabel = (status) => (status === 'OPEN' || status in LEASE_PERIOD_STATUS_LABELS ? tNow(`apartment.periodStatus.${status}`) : status);
export const meterKindLabel = (kind) => (kind in APARTMENT_METER_KIND_LABELS ? tNow(`apartment.meterKind.${kind}`) : kind);
export const meterUnit = (kind) => (kind in APARTMENT_METER_UNITS ? tNow(`apartment.meterUnit.${kind}`) : '');
/** Daire tipi seçenekleri (etkin dilde; çizimde çağrılır). */
export const layoutOptions = () => [{ value: '', label: tNow('apartment.layout.none') }, ...APARTMENT_LAYOUTS.map((value) => ({ value, label: value }))];

/** "2026-12" → "Aralık 2026" (etkin dilde). */
export const formatPeriod = (period) => (period ? new Intl.DateTimeFormat(getIntlLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${period}-01T00:00:00Z`)) : '—');

/** Sayaç değeri / tüketim ("1.234,5"). */
export const formatReading = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString(getIntlLocale(), { maximumFractionDigits: 2 }));

/** Sayaç birim fiyatı 4 ondalığa kadar (3,2000 → "3,20"; 0,4550 → "0,455"). */
export const formatUnitPrice = (value) => Number(value).toLocaleString(getIntlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** "1234.50" → "1234,50" (formda ondalık virgül; boşsa ""). */
export const comma = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));

/** Tutar metni ("1234,50" de olur) → "1234.50"; geçersiz / boşsa null. */
export function toAmount(text) {
  const clean = normalizeDecimalInput(text);
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}
