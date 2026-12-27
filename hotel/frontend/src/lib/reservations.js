/**
 * Rezervasyon yönetimi (modül 4): sorgu anahtarları ve ortak yardımcılar.
 *
 * Anahtar öneki: `['reservations', ...]`. Canlı kanal (`reservations.changed`)
 * bir rezervasyon ya da bekleme listesi kaydı değişince ilgili anahtarları
 * tazeler.
 */

export const reservationKeys = Object.freeze({
  all: ['reservations'],
  lists: ['reservations', 'list'],
  /** @param {object} filters */
  list: (filters) => ['reservations', 'list', filters],
  /** @param {string} id */
  detail: (id) => ['reservations', 'detail', id],
  /** Açık uyarılar ve sorunlu misafir işareti (paket A). @param {string} id */
  attention: (id) => ['reservations', 'attention', id],
  /** Oda paylaşımı (paket C). @param {string} id */
  share: (id) => ['reservations', 'share', id],
  /** @param {string} id @param {string} search */
  shareCandidates: (id, search) => ['reservations', 'share', id, 'candidates', search],
  /** @param {string} id @param {object} input */
  sharePreview: (id, input) => ['reservations', 'share', id, 'preview', input],
  /** @param {string} id */
  history: (id) => ['reservations', 'history', id],
  /** Bütün fiyat önizlemeleri (kontrat / stop-sale değişince hepsi bayatlar). */
  quotes: ['reservations', 'quote'],
  /** @param {object} input */
  quote: (input) => ['reservations', 'quote', input],
  /**
   * Düzenlemenin fiyat önizlemesi (modül 31). `quotes` önekinin altında: promosyon /
   * kontrat değişince açık düzenleme penceresinin önizlemesi de bayatlar.
   * @param {string} id @param {object} changes
   */
  updatePreview: (id, changes) => ['reservations', 'quote', 'update', id, changes],
  /** @param {string} query */
  guests: (query) => ['reservations', 'guests', query],
  waitlists: ['reservations', 'waitlist'],
  /** @param {object} filters */
  waitlist: (filters) => ['reservations', 'waitlist', filters],
  /** @param {string} id */
  waitlistEntry: (id) => ['reservations', 'waitlist-entry', id],
  /** Yayındaki paketler (modül 28): rezervasyon formu seçici. */
  activePackages: ['reservations', 'active-packages'],
  /** Grup dosyaları (modül 30). */
  groups: ['reservations', 'groups'],
  /** @param {object} filters */
  groupList: (filters) => ['reservations', 'groups', 'list', filters],
  /** @param {string} id */
  group: (id) => ['reservations', 'groups', 'detail', id],
});

/** Durum → rozet tonu. */
export const RESERVATION_STATUS_TONES = Object.freeze({
  PENDING: 'warning',
  CONFIRMED: 'info',
  CHECKED_IN: 'success',
  CHECKED_OUT: 'neutral',
  CANCELLED: 'danger',
  NO_SHOW: 'danger',
});

/** Bekleme listesi durumu → rozet tonu. */
export const WAITLIST_STATUS_TONES = Object.freeze({
  WAITING: 'warning',
  AVAILABLE: 'success',
  CONVERTED: 'info',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
});

/**
 * Form açılırken üretilen tekil istek kimliği: aynı form ikinci kez
 * gönderilirse (çift tık, ağ tekrarı) sunucu ikinci rezervasyon açmaz.
 */
export function newRequestId() {
  return globalThis.crypto.randomUUID();
}

/**
 * "YYYY-MM-DD" + gün.
 * @param {string} isoDay
 * @param {number} days
 */
export function addDaysIso(isoDay, days) {
  const date = new Date(`${isoDay}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
