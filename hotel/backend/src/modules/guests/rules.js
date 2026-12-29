/**
 * CRM'in saf hesapları (modül 22). Veritabanı yok: birim testlenir.
 */

/**
 * guestId taşıyan ve `mergeGuests`'in basitçe (çakışmasız) taşıyacağı tablolar. `ReservationGuest` ayrı ele alınır
 * (aynı rezervasyonda iki satır çakışır). Yeni bir tablo `guestId` alırsa buraya eklenmeli — birim testi şemadan
 * denetler; eksik kalırsa birleştirmeden sonra o kayıtlar silinen karta bağlı kalır (misafir geçmişinden kaybolur).
 */
export const GUEST_REASSIGN_MODELS = Object.freeze([
  'reservation', 'conversation', 'guestRequest', 'folio', 'lostItem', 'invoice', 'waitlistEntry', 'notification',
  'guestPreference', 'guestNote', 'lead', 'surveyInvitation', 'surveyResponse', 'spaAppointment', 'kbsNotification',
  // Kira sözleşmesi (modül 64): kiracı birleştirilince sözleşmeleri kalan karta geçer.
  'lease',
  // KVKK başvurusu (modül 71).
  'privacyRequest',
  // Müşteri hesabı (paket B): karta bağlı hesap kalan karta geçer.
  'houseAccount',
]);
/**
 * `mergeGuests`'in ayrıca (çakışma temizliğiyle) taşıdığı tablolar; sadakat hesabı birleştirilir (modül 56); öğrenci
 * kartı (modül 65), devremülk malik kartı (modül 66) ve hasta kartı (modül 68) hedefte yoksa taşınır, iki kartta da varsa
 * birleştirme reddedilir. Adres ve ek iletişim (paket C) hedefinkilerin ardına eklenir (`contacts.js`).
 */
export const GUEST_MERGE_SPECIAL_MODELS = Object.freeze(['reservationGuest', 'loyaltyAccount', 'dormStudent', 'timeshareOwner', 'clinicPatient', 'guestAddress', 'guestContact']);

/**
 * Misafir kartına `guestId` dışında bir alanla bağlı, çakışmasız taşınan tablolar (tablo → alan). Teknenin sahibi
 * (modül 67): birleştirilen kartın tekneleri kalan karta geçer.
 */
export const GUEST_OWNER_FIELDS = Object.freeze({ marinaBoat: 'ownerGuestId' });

/**
 * İki etiket listesini birleştirir: sıra korunur, tekrarlar (büyük/küçük harf
 * duyarsız) atılır. Hedefin etiketleri önce gelir.
 *
 * @param {string[]} targetTags @param {string[]} sourceTags
 * @returns {string[]}
 */
export function mergeTags(targetTags = [], sourceTags = []) {
  const seen = new Set();
  const result = [];
  for (const tag of [...targetTags, ...sourceTags]) {
    // Düz toLowerCase: "VIP" gibi kısaltmalarda Türkçe I→ı ("vıp") eşleşmeyi bozardı.
    const key = tag.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(tag.trim());
  }
  return result;
}
