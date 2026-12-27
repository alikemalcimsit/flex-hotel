import { FOLIO_ITEM_SOURCE_LABELS, FOLIO_ITEM_TYPE_LABELS, FOLIO_STATUS_LABELS, HOUSE_ACCOUNT_KIND_LABELS } from '@hotelos/hotel-contracts';
import { formatPercent } from './format.js';

/**
 * Folyo (modül 15): sorgu anahtarları ve ortak yardımcılar.
 *
 * Anahtar öneki `['folios', ...]`. Canlı kanal `folios.changed`: kalem
 * işlendi, iptal edildi, aktarıldı, folyo kapandı… Haberde yalnızca kimlikler
 * gelir; ekran kendi sorgusunu tazeler.
 */

/** Verginin adında oran zaten yazıyorsa ("KDV %10") bir daha eklenmez. @param {{ name: string, rate: string }} tax */
export const taxLabel = (tax) => (tax.name.includes('%') ? tax.name : `${tax.name} ${formatPercent(tax.rate)}`);

export const folioKeys = Object.freeze({
  all: ['folios'],
  lists: ['folios', 'list'],
  /** @param {object} filters */
  list: (filters) => ['folios', 'list', filters],
  roomCharges: ['folios', 'room-charges'],
  /** @param {string} reservationId */
  stay: (reservationId) => ['folios', 'stay', reservationId],
  /** Planlı hizmetler (paket B). @param {string} reservationId */
  services: (reservationId) => ['folios', 'services', reservationId],
  /** Müşteri hesapları (paket B): canlı kanalı folyolarla ortak, öneki de öyle. @param {object} filters */
  accounts: (filters) => ['folios', 'accounts', filters],
  /** @param {string} accountId @param {string | null} [folioId] adresle gelinen folyo */
  account: (accountId, folioId = null) => ['folios', 'account', accountId, folioId],
  /** @param {string} folioId */
  folio: (folioId) => ['folios', 'folio', folioId],
  /** @param {string} folioId @param {boolean} includeVoided */
  items: (folioId, includeVoided) => ['folios', 'items', folioId, includeVoided],
  /** @param {string} folioId */
  payments: (folioId) => ['folios', 'payments', folioId],
  /** @param {object} input */
  preview: (input) => ['folios', 'preview', input],
  /** @param {string} search */
  search: (search) => ['folios', 'search', search],
});

/** Konaklamanın folyo ekranı (istenirse belirli pencere açık). */
export function folioPath(reservationId, folioId) {
  return folioId ? `/folyolar/${reservationId}?folyo=${folioId}` : `/folyolar/${reservationId}`;
}

export const FOLIO_STATUS_TONES = Object.freeze({ OPEN: 'success', CLOSED: 'neutral', TRANSFERRED: 'info' });

export const folioStatusLabel = (status) => FOLIO_STATUS_LABELS[status] ?? status;
export const itemTypeLabel = (type) => FOLIO_ITEM_TYPE_LABELS[type] ?? type;
export const itemSourceLabel = (source) => FOLIO_ITEM_SOURCE_LABELS[source] ?? source;

export const accountKindLabel = (kind) => HOUSE_ACCOUNT_KIND_LABELS[kind] ?? kind;

/**
 * Folyo satırının sahibi (konaklama ya da müşteri hesabı) listelerde: oda ya da hesap numarası + ad.
 * @param {{ stay?: any, account?: any }} row
 */
export function folioOwnerText(row) {
  if (row.account) return { place: row.account.code, name: row.account.name, code: null };
  return { place: row.stay?.room?.number ?? '—', name: row.stay?.guest.name ?? '', code: row.stay?.confirmationCode ?? null };
}

/** Bakiye tonu: borç kırmızı, iade (eksi) sarı, sıfır yeşil. */
export function balanceTone(balance) {
  const value = Number(balance ?? 0);
  if (value > 0) return 'danger';
  if (value < 0) return 'warning';
  return 'success';
}

/** Tutarın metin rengi (tablo hücresi). */
export function amountClass(value) {
  return Number(value) < 0 ? 'text-warning-ink' : 'text-ink';
}
