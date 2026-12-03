import { getIntlLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
import { SPA_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Spa ve spor salonu (modül 57) — personel ekranları: sorgu anahtarları, canlı tazeleme, gün ve saat yardımcıları.
 * Hepsi `spa` kökünde: canlı haber (randevu, ders, ödeme, tanım) tek anahtarla bütün ekranları yeniler.
 */
export const spaKeys = Object.freeze({
  all: ['spa'],
  setup: ['spa', 'setup'],
  settings: ['spa', 'settings'],
  calendar: (day) => ['spa', 'calendar', day],
  availability: (params) => ['spa', 'availability', params],
  appointments: (params) => ['spa', 'appointments', params],
  appointment: (id) => ['spa', 'appointment', id],
  sessions: (params) => ['spa', 'sessions', params],
  session: (id) => ['spa', 'session', id],
  blocks: (params) => ['spa', 'blocks', params],
  report: (params) => ['spa', 'report', params],
  stays: (search) => ['spa', 'stays', search],
});

export function useSpaLive() {
  return useLiveChannel(SPA_CHANNEL, { minIntervalMs: 1_000, queryKeys: [spaKeys.all] });
}

const pad = (value) => String(value).padStart(2, '0');

/** "YYYY-MM-DD" bugünden `offset` gün (tarayıcının günü; süzgeçlerin varsayılanı için yeterli). @param {number} offset */
export function dayFromToday(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** @param {string} day "YYYY-MM-DD" @param {number} count */
export function shiftDay(day, count) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + count * 86_400_000).toISOString().slice(0, 10);
}

const DAY_OPTIONS = Object.freeze({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const SHORT_DAY_OPTIONS = Object.freeze({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** @type {Map<string, Intl.DateTimeFormat>} */
const dayFormats = new Map();

/** Etkin arayüz dilinde (modül 60) gün biçimlendiricisi; dil başına bir kez kurulur. @param {'long' | 'short'} kind */
function dayFormat(kind) {
  const key = `${kind}|${getIntlLocale()}`;
  if (!dayFormats.has(key)) dayFormats.set(key, new Intl.DateTimeFormat(getIntlLocale(), kind === 'long' ? DAY_OPTIONS : SHORT_DAY_OPTIONS));
  return dayFormats.get(key);
}

/** "20 Kasım 2026 Cuma" @param {string} day */
export const dayLabel = (day) => dayFormat('long').format(new Date(`${day}T00:00:00.000Z`));
/** "20 Kas Cum" @param {string} day */
export const shortDayLabel = (day) => dayFormat('short').format(new Date(`${day}T00:00:00.000Z`));
/** "20.11.2026" @param {string} day */
export const dottedDay = (day) => day.split('-').reverse().join('.');

/** 870 → "14:30" @param {number} minute */
export const minuteLabel = (minute) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;

/** Dönem seçeneği; `label` okunduğu anda etkin dilde (`spa.range.<value>`). */
const range = (value, from, to) =>
  Object.freeze({
    value,
    from,
    to,
    get label() {
      return tNow(`spa.range.${value}`);
    },
  });

/** Hazır dönemler (liste ve rapor). `from` / `to` bugüne göre gün farkı. */
export const SPA_RANGES = Object.freeze([range('today', 0, 0), range('week', 0, 6), range('month', 0, 29), range('past7', -6, 0), range('past30', -29, 0), range('past365', -364, 0)]);

/** @param {string} value */
export function rangeOf(value) {
  const found = SPA_RANGES.find((item) => item.value === value) ?? SPA_RANGES[0];
  return { from: dayFromToday(found.from), to: dayFromToday(found.to) };
}

/** Takvim bloğunun rengi (durum / tür). */
export const SPA_BLOCK_CLASSES = Object.freeze({
  BOOKED: 'border-info-line bg-info-soft text-info-ink',
  COMPLETED: 'border-success-line bg-success-soft text-success-ink',
  SESSION: 'border-violet-200 bg-violet-50 text-violet-800',
});

export const appointmentPath = (id) => `/spa/randevular/${id}`;
export const sessionPath = (id) => `/spa/dersler/${id}`;
