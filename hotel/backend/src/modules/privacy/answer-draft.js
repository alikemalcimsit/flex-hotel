/**
 * Başvuruya verilecek cevabın taslağı (KVKK, modül 71) — saf. Personel düzenler, kendi kanalından gönderir.
 *
 * Tebliğ md. 6'nın istediği içerik: veri sorumlusu, başvuran, konu, açıklama; ret ise gerekçe. Şikâyet yolu Kanun md. 14.
 */

const date = (day, language) => new Date(`${day}T00:00:00.000Z`).toLocaleDateString(language === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

const TEXT = Object.freeze({
  tr: {
    greeting: (name) => `Sayın ${name},`,
    received: (on, reference) => `${on} tarihinde bize ulaşan ${reference} numaralı kişisel veri başvurunuzu inceledik.`,
    ACCESS: 'Hakkınızda tuttuğumuz bilgilerin dökümünü bu yazının ekinde bulabilirsiniz. Dökümde hangi bilginin hangi amaçla, ne kadar süre tutulduğu ve kimlerle paylaşıldığı da yazıyor.',
    ERASED_FULL: 'İsteğiniz üzerine size ait kişisel verileri sistemimizden sildik.',
    ERASED_LIMITED: 'İletişim bilgilerinizi, mesajlarınızı, tercih ve notlarınızı, yorumlarınızı ve pasaport fotoğraflarınızı sildik.',
    STAY_RECORD: (until) => `Adınız, kimlik bilginiz ve konaklama tarihleriniz 1774 sayılı Kimlik Bildirme Kanunu gereği ${until} tarihine kadar saklanmak zorunda; bu tarihten sonra onları da sileceğiz.`,
    CLINIC_FILE: 'Klinik dosyanız sağlık mevzuatındaki süre boyunca saklanmak zorunda.',
    INVOICES: 'Adınıza kesilen faturalar vergi ve ticaret mevzuatı gereği 10 yıl saklanıyor.',
    SHARED: 'Silme işlemini, verinizi aktardığımız kuruluşlara da bildiriyoruz.',
    NOT_ERASED: 'Şu anda verilerinizi silemiyoruz. Sebebi: ',
    CORRECT: 'Bilgilerinizi bildirdiğiniz şekilde düzelttik.',
    OBJECT: 'İtirazınızı değerlendirdik. Sonuç: ',
    complaint: 'Cevabımızı yetersiz bulursanız, öğrendiğiniz tarihten itibaren 30 gün içinde Kişisel Verileri Koruma Kurulu\'na şikâyette bulunabilirsiniz.',
    regards: 'Saygılarımızla,',
  },
  en: {
    greeting: (name) => `Dear ${name},`,
    received: (on, reference) => `We have reviewed your personal data request ${reference}, received on ${on}.`,
    ACCESS: 'A summary of the information we hold about you is attached. It also lists why we hold each item, for how long and with whom it is shared.',
    ERASED_FULL: 'As you asked, we have erased your personal data from our system.',
    ERASED_LIMITED: 'We have erased your contact details, messages, preferences and notes, comments and passport photos.',
    STAY_RECORD: (until) => `Under Turkish Law No. 1774 we must keep your name, ID details and stay dates until ${until}. We will erase them after that date.`,
    CLINIC_FILE: 'Your clinic file must be kept for the period set by health legislation.',
    INVOICES: 'Invoices issued to you are kept for 10 years under tax and commercial law.',
    SHARED: 'We are also informing the organisations we shared your data with.',
    NOT_ERASED: 'We cannot erase your data at the moment. The reason is: ',
    CORRECT: 'We have corrected your information as you asked.',
    OBJECT: 'We have considered your objection. Outcome: ',
    complaint: 'If you are not satisfied with our answer, you may complain to the Turkish Personal Data Protection Authority within 30 days of receiving it.',
    regards: 'Kind regards,',
  },
});

/** Cevabın dili: Türkçe başvuruya Türkçe, diğerlerine İngilizce. @param {string} language */
export const answerLanguage = (language) => (language === 'tr' ? 'tr' : 'en');

/**
 * @param {{
 *   request: { reference: string, kind: string, name: string, receivedOn: string, language: string, eraseLevel: string | null },
 *   hotel: { title: string, address: string | null, email: string | null, phone: string | null },
 *   preview: { kept: Array<{ key: string, until: string | null }>, sharedWith: string[] } | null,
 * }} input
 * @returns {string}
 */
export function draftAnswer({ request, hotel, preview }) {
  const language = answerLanguage(request.language);
  const text = TEXT[language];
  const lines = [text.greeting(request.name), '', text.received(date(request.receivedOn, language), request.reference), ''];
  if (request.kind === 'ERASE') {
    if (request.eraseLevel) {
      lines.push(request.eraseLevel === 'FULL' ? text.ERASED_FULL : text.ERASED_LIMITED);
      for (const item of preview?.kept ?? []) lines.push(typeof text[item.key] === 'function' ? text[item.key](date(item.until, language)) : text[item.key]);
      if (preview?.sharedWith.length) lines.push(text.SHARED);
    } else lines.push(text.NOT_ERASED);
  } else lines.push(text[request.kind]);
  lines.push('', text.complaint, '', text.regards, hotel.title);
  if (hotel.address) lines.push(hotel.address);
  const contact = [hotel.phone, hotel.email].filter(Boolean).join(' · ');
  if (contact) lines.push(contact);
  return lines.join('\n');
}
