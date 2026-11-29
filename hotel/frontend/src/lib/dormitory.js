import {
  DORM_ENROLLMENT_STATE_LABELS,
  DORM_INSTALLMENT_STATUS_LABELS,
  DORM_PRESENCE_LABELS,
  DORM_ROLL_CALL_STATUS_LABELS,
} from '@hotelos/hotel-contracts';
import { DORMITORY_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Öğrenci yurdunun (modül 65) ortak ön yüz parçaları: sorgu anahtarları, canlı tazeleme, rozet tonları.
 */

export const dormKeys = Object.freeze({
  all: ['dormitory'],
  rooms: (filters) => ['dormitory', 'rooms', filters],
  room: (id) => ['dormitory', 'room', id],
  students: (filters) => ['dormitory', 'students', filters],
  student: (id) => ['dormitory', 'student', id],
  terms: (filters) => ['dormitory', 'terms', filters ?? {}],
  enrollments: (filters) => ['dormitory', 'enrollments', filters],
  enrollment: (id) => ['dormitory', 'enrollment', id],
  bedOptions: (filters) => ['dormitory', 'bed-options', filters],
  installments: (filters) => ['dormitory', 'installments', filters],
  access: (filters) => ['dormitory', 'access', filters],
  rollCall: (filters) => ['dormitory', 'roll-call', filters],
  leaves: (filters) => ['dormitory', 'leaves', filters],
  meals: (weekStart) => ['dormitory', 'meals', weekStart],
  settings: () => ['dormitory', 'settings'],
});

/** Yurt ekranları kanaldan gelen her değişiklikte yurt sorgularını tazeler (kopukken periyodik). */
export function useDormLive() {
  return useLiveChannel(DORMITORY_CHANNEL, { queryKeys: [dormKeys.all] });
}

/** Taksit / kayıt özet durumunun rozet tonu. */
export const INSTALLMENT_TONES = Object.freeze({ PAID: 'success', PARTIAL: 'info', OVERDUE: 'danger', DUE: 'warning', UPCOMING: 'neutral' });
export const ENROLLMENT_STATE_TONES = Object.freeze({ UPCOMING: 'info', IN_HOUSE: 'success', ENDED: 'neutral', CANCELLED: 'neutral' });
export const PRESENCE_TONES = Object.freeze({ IN: 'success', OUT: 'warning', UNKNOWN: 'neutral' });
export const ROLL_CALL_TONES = Object.freeze({ MISSING: 'danger', ON_LEAVE: 'info', IN: 'success' });

export const installmentLabel = (status) => DORM_INSTALLMENT_STATUS_LABELS[status] ?? status;
export const enrollmentStateLabel = (state) => DORM_ENROLLMENT_STATE_LABELS[state] ?? state;
export const presenceLabel = (presence) => DORM_PRESENCE_LABELS[presence] ?? presence;
export const rollCallLabel = (status) => DORM_ROLL_CALL_STATUS_LABELS[status] ?? status;

/** "2026-11-27" → "27 Kas 2026" (gün, saat dilimsiz). */
const dayFormatter = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const formatDay = (isoDay) => (isoDay ? dayFormatter.format(new Date(`${isoDay}T00:00:00Z`)) : '—');

/** Otelin saat diliminde tarih + saat. @param {string | null} iso @param {string} [timeZone] */
export function formatStamp(iso, timeZone) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
}

/** Otelin saat diliminde yalnız saat. */
export function formatClock(iso, timeZone) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone }).format(new Date(iso));
}

/** Yeni istek kimliği (UUID v4, form açılışında; çift gönderim ikinci kayıt açmasın). */
export function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
