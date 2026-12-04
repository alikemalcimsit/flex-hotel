import { normalizeDecimalInput } from '@hotelos/hotel-contracts';
import { tNow } from '../i18n/translate.js';
import { CLINIC_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Kliniğin (modül 68) ortak ön yüz parçaları: sorgu anahtarları, canlı tazeleme, durum adları ve tonları, saat yardımcıları.
 */

export { formatMoney } from './format.js';
export { formatDay, formatStamp, newRequestId } from './vertical.js';

export const clinicKeys = Object.freeze({
  all: ['clinic'],
  settings: () => ['clinic', 'settings'],
  setup: () => ['clinic', 'setup'],
  calendar: (day, doctorId) => ['clinic', 'calendar', day, doctorId ?? null],
  availability: (params) => ['clinic', 'availability', params],
  appointment: (id) => ['clinic', 'appointment', id],
  appointments: (filters) => ['clinic', 'appointments', filters],
  patients: (filters) => ['clinic', 'patients', filters],
  patient: (id) => ['clinic', 'patient', id],
  clinical: (id) => ['clinic', 'clinical', id],
  accessLog: (id) => ['clinic', 'access-log', id],
  plans: (filters) => ['clinic', 'plans', filters],
  plan: (id) => ['clinic', 'plan', id],
  exceptions: (doctorId) => ['clinic', 'exceptions', doctorId],
  retention: () => ['clinic', 'retention'],
});

/**
 * Klinik ekranları kanaldan gelen her değişiklikte klinik sorgularını tazeler. Klinik bilgi sorgusu kendiliğinden tazelenmez
 * (her okuma erişim izine yazılır; personel "Yenile" ile okur).
 */
export function useClinicLive() {
  return useLiveChannel(CLINIC_CHANNEL, {
    queryKeys: [['clinic', 'calendar'], ['clinic', 'appointment'], ['clinic', 'appointments'], ['clinic', 'patients'], ['clinic', 'patient'], ['clinic', 'plans'], ['clinic', 'plan'], ['clinic', 'setup'], ['clinic', 'settings'], ['clinic', 'exceptions']],
  });
}

export const APPOINTMENT_STATUS_TONES = Object.freeze({ PLANNED: 'neutral', CONFIRMED: 'info', ARRIVED: 'warning', IN_PROGRESS: 'warning', DONE: 'success', NO_SHOW: 'danger', CANCELLED: 'neutral' });
export const PLAN_STATUS_TONES = Object.freeze({ DRAFT: 'neutral', QUOTED: 'info', ACCEPTED: 'warning', COMPLETED: 'success', CANCELLED: 'neutral' });
export const SESSION_STATUS_TONES = Object.freeze({ PLANNED: 'neutral', DONE: 'success', CANCELLED: 'neutral' });

// Etiketler etkin dilde (sözlük: i18n/<dil>/clinic.js; Türkçesi sözleşmedeki tablolardan). Bilinmeyen kod olduğu gibi.
export const appointmentStatusLabel = (status) => tNow(`clinic.appointmentStatus.${status}`, status);
export const planStatusLabel = (status) => tNow(`clinic.planStatus.${status}`, status);
export const sessionStatusLabel = (status) => tNow(`clinic.sessionStatus.${status}`, status);
export const consentKindLabel = (kind) => tNow(`clinic.consentKind.${kind}`, kind);
export const consentMethodLabel = (method) => tNow(`clinic.consentMethod.${method}`, method);
export const transferDirectionLabel = (direction) => tNow(`clinic.transferDirection.${direction}`, direction);
export const transferStatusLabel = (status) => tNow(`clinic.transferStatus.${status}`, status);
export const accessActionLabel = (action) => tNow(`clinic.accessAction.${action}`, action);
export const genderLabel = (gender) => tNow(`clinic.gender.${gender}`, gender);
export const exceptionKindLabel = (kind) => tNow(`clinic.exceptionKind.${kind}`, kind);

/** Randevunun personelin seçebileceği sonraki durumları (sunucudaki geçişlerle aynı). */
export const NEXT_STATUSES = Object.freeze({
  PLANNED: ['CONFIRMED', 'ARRIVED', 'NO_SHOW', 'CANCELLED'],
  CONFIRMED: ['ARRIVED', 'NO_SHOW', 'CANCELLED'],
  ARRIVED: ['IN_PROGRESS', 'DONE', 'CANCELLED'],
  IN_PROGRESS: ['DONE'],
});

/** "09:30" → 570. */
export const minuteOf = (time) => (time === '24:00' ? 1440 : Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
/** 570 → "09:30". */
export const timeOf = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
/** "YYYY-AA-GG" + n gün. */
export const addDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

/** ISO gün (1 = pazartesi … 7 = pazar) adı, etkin dilde. @param {number} weekday */
export const weekdayLabel = (weekday) => tNow(`clinic.weekday.${weekday}`);

/** "1234,50" → "1234.50"; geçersiz / boşsa null. */
export function toAmount(text) {
  const clean = normalizeDecimalInput(text);
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean).toFixed(2) : null;
}
