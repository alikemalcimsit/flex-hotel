import {
  DORM_ENROLLMENT_STATE_LABELS,
  DORM_INSTALLMENT_STATUS_LABELS,
  DORM_PRESENCE_LABELS,
  DORM_ROLL_CALL_STATUS_LABELS,
} from '@hotelos/hotel-contracts';
import { tNow } from '../i18n/translate.js';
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

/** Sözleşme tablosundaki kodu etkin dilde yazar (`dormitory.<tablo>.<KOD>`); bilinmeyen kod olduğu gibi döner. */
const labelOf = (table, labels, code) => (code in labels ? tNow(`dormitory.${table}.${code}`) : code);

export const installmentLabel = (status) => labelOf('installment', DORM_INSTALLMENT_STATUS_LABELS, status);
export const enrollmentStateLabel = (state) => labelOf('enrollmentState', DORM_ENROLLMENT_STATE_LABELS, state);
export const presenceLabel = (presence) => labelOf('presence', DORM_PRESENCE_LABELS, presence);
export const rollCallLabel = (status) => labelOf('rollCall', DORM_ROLL_CALL_STATUS_LABELS, status);

/** Gün, tarih-saat ve istek kimliği yardımcıları dikey paketlerin ortak dosyasından (`lib/vertical.js`). */
export { formatClock, formatDay, formatStamp, newRequestId } from './vertical.js';
