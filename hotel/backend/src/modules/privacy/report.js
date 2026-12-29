import { DATA_INVENTORY, INVENTORY_TEXTS, RETENTION_RULES, resolveRetention } from '@hotelos/hotel-contracts';
import { currentActor } from '@hotelos/core';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { NotFoundError } from '../../lib/errors.js';
import { COLOR, SIZE, renderPdf, writePageFooters } from '../../lib/pdf-writer.js';
import { getHotelSettings } from '../settings/service.js';
import { answerLanguage } from './answer-draft.js';
import { assertIdentified } from './requests.js';
import { hotelClock } from './retention.js';

/**
 * Kişiye verilen döküm (Kanun md. 11: hangi veri, hangi amaçla, kime aktarıldı). Yalnız kimliği doğrulanmış başvuruda üretilir;
 * her indirme denetim izine düşer. Başkasına ait bilgi (refakatçi, oda arkadaşı, şirketin ya da acentenin hesabı) yazılmaz.
 */

const MAX_STAYS = 300;
const MAX_MESSAGES = 500;
const MAX_CHARGES = 500;
const TITLE_GAP = 6;

const TEXT = Object.freeze({
  tr: {
    title: 'Hakkınızda tuttuğumuz kişisel veriler',
    prepared: (on, reference) => `${on} · Başvuru ${reference}`,
    identity: 'Kimlik ve iletişim',
    name: 'Ad soyad', phone: 'Telefon', email: 'E-posta', nationality: 'Uyruk', idNumber: 'Belge no', birthDate: 'Doğum tarihi', birthPlace: 'Doğum yeri', fatherName: 'Baba adı', motherName: 'Anne adı', gender: 'Cinsiyet',
    residence: 'Yaşadığı ülke', spoken: 'Konuştuğu dil', company: 'Şirket ve görev', memberships: 'Üyelikler', vip: 'VIP seviyesi',
    otherPhones: 'Diğer telefonlar', otherEmails: 'Diğer e-postalar', addresses: 'Adresler', addressKinds: { HOME: 'Ev', WORK: 'İş', BILLING: 'Fatura', OTHER: 'Diğer' },
    accounts: 'Müşteri hesabı', problem: (reason) => `Dikkat notu: ${reason ?? 'sebep yazılmamış'}`, blocked: (reason) => `Odaya harcama yazılması kapatıldı: ${reason}`,
    genders: { MALE: 'Erkek', FEMALE: 'Kadın' },
    stays: 'Konaklamalar', code: 'Kod', from: 'Giriş', to: 'Çıkış', room: 'Oda',
    notes: 'Tercihler ve notlar', messages: 'Yazışmalar', at: 'Tarih', direction: 'Kimden', text: 'Metin', you: 'Siz', us: 'Otel',
    invoices: 'Faturalar', number: 'No', total: 'Tutar',
    charges: 'Harcamalar', item: 'Açıklama', requests: 'Otelden istekleriniz', spa: 'Spa randevuları', lostItems: 'Kayıp eşya',
    surveys: 'Anket yorumları', loyalty: 'Sadakat hesabı', points: (balance) => `${balance} puan`,
    photos: 'Belge fotoğrafı', photoCount: (count) => `${count} adet, çıkıştan kısa süre sonra silinir`,
    why: 'Verinizi neden ve ne kadar tutuyoruz', group: 'Veri', purpose: 'Amaç', basis: 'Hukuki sebep', period: 'Süre', months: (value) => `${value} ay`, other: 'Mevzuattaki süre',
    shared: 'Kimlerle paylaşıldı',
    sharedLines: { KBS: 'Kimlik Bildirme Sistemi (Emniyet / Jandarma): kimlik ve giriş çıkış bilgisi', INVOICE: 'Gelir İdaresi: adınıza kesilen e-belgeler', CHANNEL: 'Rezervasyon yaptığınız kanal: rezervasyonun durumu', WEBHOOK: 'Otelin kullandığı bağlı uygulamalar: rezervasyon ve misafir bilgisi', DELIVERY: 'Mesaj iletim hizmeti (e-posta, SMS, WhatsApp): size giden ve sizden gelen mesajlar, telefon ya da e-posta adresiniz', AI: 'Yapay zekâ hizmeti: cevap hazırlamak için otelle yazışmanız', SOFTWARE: 'Otel yazılımı sağlayıcımız (FlexHotel): kayıtlarımızın durduğu sistem; yalnız bizim adımıza çalışır' },
    rights: 'Haklarınız',
    rightsText: 'Bilgilerinizin düzeltilmesini, silinmesini isteyebilir, kullanılmasına itiraz edebilirsiniz (6698 sayılı Kanun md. 11).',
    page: (page, total) => `Sayfa ${page} / ${total}`,
    truncated: (count) => `İlk ${count} kayıt gösteriliyor; tamamını isterseniz bize yazın.`,
  },
  en: {
    title: 'Personal data we hold about you',
    prepared: (on, reference) => `${on} · Request ${reference}`,
    identity: 'Identity and contact',
    name: 'Full name', phone: 'Phone', email: 'Email', nationality: 'Nationality', idNumber: 'Document no.', birthDate: 'Date of birth', birthPlace: 'Place of birth', fatherName: 'Father\'s name', motherName: 'Mother\'s name', gender: 'Gender',
    residence: 'Country of residence', spoken: 'Language', company: 'Company and position', memberships: 'Memberships', vip: 'VIP level',
    otherPhones: 'Other phone numbers', otherEmails: 'Other emails', addresses: 'Addresses', addressKinds: { HOME: 'Home', WORK: 'Work', BILLING: 'Billing', OTHER: 'Other' },
    accounts: 'Customer account', problem: (reason) => `Attention note: ${reason ?? 'no reason given'}`, blocked: (reason) => `Charging to the room was blocked: ${reason}`,
    genders: { MALE: 'Male', FEMALE: 'Female' },
    stays: 'Stays', code: 'Code', from: 'Check-in', to: 'Check-out', room: 'Room',
    notes: 'Preferences and notes', messages: 'Messages', at: 'Date', direction: 'From', text: 'Text', you: 'You', us: 'Hotel',
    invoices: 'Invoices', number: 'No.', total: 'Amount',
    charges: 'Charges', item: 'Description', requests: 'Your requests to the hotel', spa: 'Spa appointments', lostItems: 'Lost property',
    surveys: 'Survey comments', loyalty: 'Loyalty account', points: (balance) => `${balance} points`,
    photos: 'Document photos', photoCount: (count) => `${count}, deleted shortly after check-out`,
    why: 'Why we hold your data and for how long', group: 'Data', purpose: 'Purpose', basis: 'Legal basis', period: 'Period', months: (value) => `${value} months`, other: 'As set by law',
    shared: 'Who it was shared with',
    sharedLines: { KBS: 'Identity Reporting System (police / gendarmerie): ID details and arrival / departure', INVOICE: 'Turkish Revenue Administration: e-documents issued to you', CHANNEL: 'The channel you booked through: booking status', WEBHOOK: 'Connected apps the hotel uses: booking and guest details', DELIVERY: 'Message delivery service (email, SMS, WhatsApp): messages to and from you, your phone number or email address', AI: 'AI service: your messages with the hotel, to prepare replies', SOFTWARE: 'Our hotel software provider (FlexHotel): the system that holds our records; it works only on our behalf' },
    rights: 'Your rights',
    rightsText: 'You may ask us to correct or erase your data, or object to its use (Article 11 of Law No. 6698).',
    page: (page, total) => `Page ${page} / ${total}`,
    truncated: (count) => `The first ${count} records are shown; write to us for the rest.`,
  },
});

/** Ülke ve dil kodunun okunan adı; tanınmayan kod olduğu gibi yazılır. @param {'region' | 'language'} type @param {string} language @param {string | null} code */
function codeName(type, language, code) {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([language], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Adres tek satırda. @param {any} row @param {any} text @param {string} language */
const addressLine = (row, text, language) =>
  `${text.addressKinds[row.kind]}: ${[row.companyName, [row.taxOffice, row.taxNumber].filter(Boolean).join(' '), row.street, [row.postalCode, row.district, row.city].filter(Boolean).join(' '), codeName('region', language, row.country)].filter(Boolean).join(', ')}`;

/** @param {string} hotelId @param {string} requestId */
async function loadReport(hotelId, requestId) {
  const request = await prisma.privacyRequest.findFirst({ where: { id: requestId, hotelId } });
  if (!request) throw new NotFoundError('Başvuru bulunamadı');
  assertIdentified(request);
  const guestId = request.guestId;
  const [guest, clock, hotel, policy] = await Promise.all([
    prisma.guest.findFirst({ where: { id: guestId, hotelId } }),
    hotelClock(prisma, hotelId),
    getHotelSettings(hotelId),
    prisma.hotelPrivacyPolicy.findUnique({ where: { hotelId }, select: { retention: true } }),
  ]);
  if (!guest) throw new NotFoundError('Misafir kartı bulunamadı');
  const stays = await prisma.reservation.findMany({
    where: { hotelId, deletedAt: null, OR: [{ guestId }, { reservationGuests: { some: { guestId, deletedAt: null } } }] },
    orderBy: { checkIn: 'desc' },
    take: MAX_STAYS + 1,
    select: { id: true, confirmationCode: true, checkIn: true, checkOut: true, guestId: true, channelBookingId: true, chargesBlockedReason: true, room: { select: { number: true } } },
  });
  const own = stays.filter((row) => row.guestId === guestId).map((row) => row.id);
  const mine = { hotelId, guestId };
  const [preferences, notes, messages, invoices, surveys, loyalty, photos, reported, charges, requests, spa, lostItems, aiReplies, deliveries, webhooks, checkins, clinicFiles, roomService, addresses, contacts, alerts, accounts] = await Promise.all([
    prisma.guestPreference.findMany({ where: { hotelId, guestId, deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { value: true } }),
    prisma.guestNote.findMany({ where: { hotelId, guestId, deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { body: true } }),
    // Otelin iç notları (`internal`) yazışma değildir.
    prisma.message.findMany({ where: { hotelId, internal: false, conversation: { hotelId, guestId } }, orderBy: { createdAt: 'desc' }, take: MAX_MESSAGES + 1, select: { createdAt: true, direction: true, text: true } }),
    prisma.invoice.findMany({ where: { hotelId, guestId, status: { not: 'DRAFT' } }, orderBy: { issueDate: 'desc' }, take: MAX_STAYS, select: { number: true, issueDate: true, total: true, currency: true, edocState: true } }),
    prisma.surveyResponse.findMany({ where: { hotelId, guestId, commentText: { not: null } }, orderBy: { submittedAt: 'desc' }, take: MAX_STAYS, select: { submittedAt: true, commentText: true } }),
    prisma.loyaltyAccount.findUnique({ where: { guestId }, select: { number: true, balance: true, status: true } }),
    prisma.onlineCheckinDocument.count({ where: { hotelId, reservationId: { in: own }, purgedAt: null } }),
    prisma.kbsNotification.count({ where: { hotelId, guestId, state: { in: ['SENT', 'MANUAL'] } } }),
    prisma.folioItem.findMany({
      // Başka ödeyenin (şirket, acente) hesabındaki kalem onun ticari bilgisidir; iptal edilen kalem ve ters kaydı harcama değildir.
      where: {
        hotelId, deletedAt: null, voidedAt: null, reversalOfId: null,
        folio: { ...mine, deletedAt: null, payerAgencyId: null, AND: [{ OR: [{ payerName: null }, { payerName: `${guest.firstName} ${guest.lastName}` }] }, { OR: [{ houseAccountId: null }, { houseAccount: { kind: 'PERSON' } }] }] },
      },
      orderBy: [{ serviceDate: 'desc' }, { createdAt: 'desc' }],
      take: MAX_CHARGES + 1,
      select: { serviceDate: true, description: true, total: true, folio: { select: { currency: true } } },
    }),
    prisma.guestRequest.findMany({ where: { ...mine, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: MAX_STAYS, select: { createdAt: true, title: true } }),
    prisma.spaAppointment.findMany({ where: mine, orderBy: { startsAt: 'desc' }, take: MAX_STAYS, select: { startsAt: true, serviceName: true, note: true } }),
    prisma.lostItem.findMany({ where: { ...mine, deletedAt: null }, orderBy: { foundAt: 'desc' }, take: MAX_STAYS, select: { foundAt: true, description: true, shippingAddress: true } }),
    prisma.message.count({ where: { hotelId, author: 'AI', conversation: mine } }),
    prisma.notification.count({ where: { ...mine, status: { in: ['SENT', 'DELIVERED'] } } }),
    prisma.webhookSubscription.count({ where: { hotelId, status: 'ACTIVE', deletedAt: null } }),
    prisma.onlineCheckin.count({ where: { hotelId, reservationId: { in: own } } }),
    prisma.clinicPatient.count({ where: { ...mine, purgedAt: null } }),
    prisma.roomServiceOrder.count({ where: { hotelId, reservationId: { in: own } } }),
    prisma.guestAddress.findMany({ where: mine, orderBy: { position: 'asc' }, select: { kind: true, companyName: true, taxOffice: true, taxNumber: true, street: true, district: true, city: true, postalCode: true, country: true } }),
    prisma.guestContact.findMany({ where: mine, orderBy: { position: 'asc' }, select: { kind: true, value: true } }),
    prisma.reservationAlert.findMany({ where: { hotelId, reservationId: { in: own } }, orderBy: { createdAt: 'asc' }, take: MAX_STAYS, select: { message: true } }),
    prisma.houseAccount.findMany({ where: { ...mine, kind: 'PERSON', deletedAt: null }, orderBy: { number: 'asc' }, select: { code: true, name: true, phone: true, email: true, note: true } }),
  ]);
  const shared = [...(reported ? ['KBS'] : []), ...(invoices.some((row) => row.edocState) ? ['INVOICE'] : []), ...(stays.some((row) => row.channelBookingId && row.guestId === guestId) ? ['CHANNEL'] : []), ...(webhooks ? ['WEBHOOK'] : []), ...(deliveries || messages.length ? ['DELIVERY'] : []), ...(aiReplies ? ['AI'] : []), 'SOFTWARE'];
  return { request, guest, clock, hotel, stays, preferences, notes, messages, invoices, surveys, loyalty, photos, charges, requests, spa, lostItems, shared, hasMessages: messages.length + requests.length + deliveries > 0, checkins, clinicFiles, roomService, addresses, contacts, alerts, accounts, blockedReasons: stays.filter((row) => row.guestId === guestId && row.chargesBlockedReason).map((row) => row.chargesBlockedReason), retention: resolveRetention(policy?.retention) };
}

/** Kişinin verisinde karşılığı olan envanter satırları. @param {any} data */
function heldGroups(data) {
  const present = {
    GUEST_CARD: true,
    MESSAGES: data.hasMessages,
    CHECKIN_FORM: data.checkins > 0,
    CHECKIN_PHOTO: data.photos > 0,
    ORDERS: data.spa.length + data.roomService + data.accounts.length > 0,
    FEEDBACK: data.surveys.length > 0,
    LOST_ITEM: data.lostItems.length > 0,
    CHANNEL: data.shared.includes('CHANNEL'),
    CLINIC: data.clinicFiles > 0,
    INVOICE: data.invoices.length > 0,
    AUDIT: true,
    REQUESTS: true,
  };
  return DATA_INVENTORY.filter((row) => present[row.key]);
}

/**
 * @param {string} hotelId @param {string} requestId
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
export async function buildAccessReport(hotelId, requestId) {
  const data = await loadReport(hotelId, requestId);
  const language = answerLanguage(data.request.language);
  const text = TEXT[language];
  const inventory = INVENTORY_TEXTS[language];
  const locale = language === 'tr' ? 'tr-TR' : 'en-GB';
  const dayOf = (value) => value.toLocaleDateString(locale, { timeZone: 'UTC' });
  const localDay = (value) => value.toLocaleDateString(locale, { timeZone: data.clock.timezone });
  const money = (value, currency) => `${Number(value).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  const { guest } = data;
  const others = (kind) => data.contacts.filter((row) => row.kind === kind).map((row) => row.value).join(', ') || null;

  const buffer = await renderPdf({
    info: { Title: text.title, Author: data.hotel.name },
    draw: (writer) => {
      writer.paragraph(data.hotel.name, { bold: true, color: COLOR.accent });
      writer.paragraph(text.title, { size: SIZE.title, bold: true });
      writer.paragraph(text.prepared(dayOf(new Date(`${data.clock.today}T00:00:00.000Z`)), data.request.reference), { color: COLOR.muted });
      writer.gap();

      writer.heading(text.identity);
      writer.pairs([
        [text.name, `${guest.firstName} ${guest.lastName}`],
        [text.phone, guest.phone],
        [text.otherPhones, others('PHONE')],
        [text.email, guest.email],
        [text.otherEmails, others('EMAIL')],
        [text.nationality, codeName('region', language, guest.nationality)],
        [text.residence, codeName('region', language, guest.residenceCountry)],
        [text.spoken, codeName('language', language, guest.language)],
        [text.company, [guest.company, guest.jobTitle].filter(Boolean).join(' · ') || null],
        [text.idNumber, guest.idNumber],
        [text.birthDate, guest.birthDate ? dayOf(guest.birthDate) : null],
        [text.birthPlace, guest.birthPlace],
        [text.fatherName, guest.fatherName],
        [text.motherName, guest.motherName],
        [text.gender, guest.gender ? (text.genders[guest.gender] ?? null) : null],
        [text.loyalty, data.loyalty ? `${data.loyalty.number} · ${text.points(data.loyalty.balance)}` : null],
        [text.memberships, guest.memberships.map((row) => [row.program, row.number].filter(Boolean).join(' ')).join(', ') || null],
        [text.vip, guest.vipLevel ? String(guest.vipLevel) : null],
        [text.photos, data.photos ? text.photoCount(data.photos) : null],
      ]);
      writer.gap(TITLE_GAP);

      if (data.addresses.length) {
        writer.heading(text.addresses);
        for (const row of data.addresses) writer.paragraph(`• ${addressLine(row, text, language)}`);
        writer.gap(TITLE_GAP);
      }

      if (data.accounts.length) {
        writer.heading(text.accounts);
        for (const row of data.accounts) writer.paragraph(`• ${[row.code, row.name, row.phone, row.email, row.note].filter(Boolean).join(' · ')}`);
        writer.gap(TITLE_GAP);
      }

      if (data.stays.length) {
        writer.heading(text.stays);
        writer.table(
          [{ label: text.code, width: 90 }, { label: text.from, width: 90 }, { label: text.to, width: 90 }, { label: text.room, width: 60 }],
          data.stays.slice(0, MAX_STAYS).map((row) => [row.confirmationCode, localDay(row.checkIn), localDay(row.checkOut), row.room?.number ?? '—']),
        );
        if (data.stays.length > MAX_STAYS) writer.paragraph(text.truncated(MAX_STAYS), { color: COLOR.muted });
        writer.gap(TITLE_GAP);
      }

      const remarks = [...guest.tags, guest.notes, ...data.preferences.map((row) => row.value), ...data.notes.map((row) => row.body), ...(guest.problemAt ? [text.problem(guest.problemReason)] : []), ...data.alerts.map((row) => row.message), ...data.blockedReasons.map(text.blocked)].filter(Boolean);
      if (remarks.length) {
        writer.heading(text.notes);
        for (const remark of remarks) writer.paragraph(`• ${remark}`);
        writer.gap(TITLE_GAP);
      }

      if (data.invoices.length) {
        writer.heading(text.invoices);
        writer.table(
          [{ label: text.number, width: 130 }, { label: text.at, width: 90 }, { label: text.total, width: 90, align: 'right' }],
          data.invoices.map((row) => [row.number ?? '—', row.issueDate ? dayOf(row.issueDate) : '—', money(row.total, row.currency)]),
        );
        writer.gap(TITLE_GAP);
      }

      if (data.charges.length) {
        writer.heading(text.charges);
        writer.table(
          [{ label: text.at, width: 70 }, { label: text.item, width: 300 }, { label: text.total, width: 90, align: 'right' }],
          data.charges.slice(0, MAX_CHARGES).map((row) => [dayOf(row.serviceDate), row.description, money(row.total, row.folio.currency)]),
        );
        if (data.charges.length > MAX_CHARGES) writer.paragraph(text.truncated(MAX_CHARGES), { color: COLOR.muted });
        writer.gap(TITLE_GAP);
      }

      const dated = [
        [text.requests, data.requests.map((row) => [row.createdAt, row.title])],
        [text.spa, data.spa.map((row) => [row.startsAt, [row.serviceName, row.note].filter(Boolean).join(' · ')])],
        [text.lostItems, data.lostItems.map((row) => [row.foundAt, [row.description, row.shippingAddress].filter(Boolean).join(' · ')])],
      ];
      for (const [title, rows] of dated) {
        if (!rows.length) continue;
        writer.heading(title);
        for (const [at, line] of rows) writer.paragraph(`${localDay(at)}: ${line}`);
        writer.gap(TITLE_GAP);
      }

      if (data.surveys.length) {
        writer.heading(text.surveys);
        for (const row of data.surveys) writer.paragraph(`${localDay(row.submittedAt)}: ${row.commentText}`);
        writer.gap(TITLE_GAP);
      }

      if (data.messages.length) {
        writer.heading(text.messages);
        writer.table(
          [{ label: text.at, width: 60 }, { label: text.direction, width: 45 }, { label: text.text, width: 380 }],
          data.messages.slice(0, MAX_MESSAGES).map((row) => [localDay(row.createdAt), row.direction === 'IN' ? text.you : text.us, row.text]),
        );
        if (data.messages.length > MAX_MESSAGES) writer.paragraph(text.truncated(MAX_MESSAGES), { color: COLOR.muted });
        writer.gap(TITLE_GAP);
      }

      writer.heading(text.why);
      writer.table(
        [{ label: text.group, width: 140 }, { label: text.purpose, width: 160 }, { label: text.basis, width: 130 }, { label: text.period, width: 80 }],
        heldGroups(data).map((row) => [inventory[row.key].title, inventory[row.key].purpose, inventory[row.key].basis, row.rule && RETENTION_RULES[row.rule] ? text.months(data.retention[row.rule]) : text.other]),
      );
      writer.gap(TITLE_GAP);

      writer.heading(text.shared);
      for (const key of data.shared) writer.paragraph(`• ${text.sharedLines[key]}`);
      writer.gap(TITLE_GAP);
      writer.heading(text.rights);
      writer.paragraph(text.rightsText);
    },
    footer: (doc) => writePageFooters(doc, (page, total) => `${data.hotel.name} · ${text.page(page, total)}`),
  });

  await prisma.$transaction((tx) => recordAudit(tx, { hotelId, entity: 'PrivacyRequest', entityId: requestId, action: 'UPDATE', before: { reportBy: null }, after: { reportBy: currentActor() } }));
  return { buffer, filename: `${data.request.reference}.pdf` };
}
