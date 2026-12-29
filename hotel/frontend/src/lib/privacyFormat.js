import { INVENTORY_TEXTS, PRIVACY_REQUEST_WARN_DAYS, RETENTION_KEYS } from '@hotelos/hotel-contracts';

/** Kişisel veriler (KVKK, modül 71) ekranlarının saf parçaları (React ve bağlantı yok; testli). */

/** 1 için `<anahtar>One`. @param {(key: string, vars?: object) => string} t @param {string} key @param {number} count */
const counted = (t, key, count) => t(count === 1 ? `${key}One` : key, { count });

export const REQUEST_STATUS_TONES = Object.freeze({ OPEN: 'warning', ANSWERED: 'success', REJECTED: 'danger', WITHDRAWN: 'neutral' });

/** Kalan gün rozeti. @param {(key: string, vars?: object) => string} t @param {number} daysLeft @returns {{ tone: 'neutral' | 'warning' | 'danger', text: string }} */
export function dueBadge(t, daysLeft) {
  if (daysLeft < 0) return { tone: 'danger', text: counted(t, 'privacy.due.over', -daysLeft) };
  if (daysLeft === 0) return { tone: 'danger', text: t('privacy.due.today') };
  return { tone: daysLeft <= PRIVACY_REQUEST_WARN_DAYS ? 'warning' : 'neutral', text: counted(t, 'privacy.due.left', daysLeft) };
}

/** Veri grubunun ekrandaki adı ve içeriği. @param {string} locale @param {string} key */
export const dataGroup = (locale, key) => (INVENTORY_TEXTS[locale] ?? INVENTORY_TEXTS.en)[key];

/**
 * Karttaki e-posta başvurunun geldiği adresle aynı mı. Dilekçeye herkes istediği adresi yazabilir; yalnız e-posta ve portal kanıttır.
 * @param {{ contact: string, channel: string }} request @param {string | null | undefined} email @returns {boolean | null} karşılaştırılamıyorsa `null`
 */
export function contactMatches({ contact, channel }, email) {
  if (!email || !['EMAIL', 'PORTAL'].includes(channel) || !contact.includes('@')) return null;
  return contact.trim().toLowerCase() === email.trim().toLowerCase();
}

/** E-posta programında açılacak taslak; adres e-posta değilse null. @param {{ contact: string, subject: string, body: string }} mail */
export function mailtoLink({ contact, subject, body }) {
  const address = contact.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return null;
  // Adresin kendisi de kodlanır (`@` hariç): içine `?bcc=` gibi bir ek sıkıştırılamasın.
  return `mailto:${encodeURIComponent(address).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
}

/** Süre formu: sayı kutuları metin taşır. @param {{ autoErase: boolean, retention: Record<string, number> }} policy */
export const policyFormOf = (policy) => ({ autoErase: policy.autoErase, retention: Object.fromEntries(RETENTION_KEYS.map((key) => [key, String(policy.retention[key])])) });

/** Formdaki metin → sunucunun beklediği sayı (boş kutu "Süreyi yazın" hatasına düşsün). @param {Record<string, string>} retention */
export const retentionNumbers = (retention) => Object.fromEntries(Object.entries(retention).map(([key, value]) => [key, value.trim() === '' ? undefined : Number(value)]));

/** Süresi dolmuş kayıtların toplamı. @param {Record<string, { records: number }>} due */
export const dueTotal = (due) => Object.values(due).reduce((sum, item) => sum + item.records, 0);
