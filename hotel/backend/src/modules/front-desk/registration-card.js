import { nightCount, toIsoDay, toMoneyString } from '@hotelos/core';
import { guestPortalLanguageOf, guestPortalText } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { dotted, formFields, letterhead, printedNow, regionName, signatures } from '../../lib/pdf-letterhead.js';
import { COLOR, SIZE, renderPdf, writePageFooters } from '../../lib/pdf-writer.js';
import { guestFullName } from '../reservations/guests.js';
import { getHotelSettings } from '../settings/service.js';

/**
 * Konaklama belgesi (paket B): girişte misafirin imzaladığı kâğıt. Rezervasyondaki ve misafir kartındaki bilgiler
 * dolu gelir, misafir yalnız eksiğini yazar ve imzalar; kimliği önceden alınmış misafirin girişi bir imzaya iner.
 *
 * Birden çok rezervasyon tek dosyada, her biri kendi sayfasından başlayarak basılır (grubun, günün gelişleri).
 * Kural ve KVKK metinleri misafir portalının ayarlarındaki metinlerdir; dört dilde hazırdır.
 *
 * Kimlik numarası belgede açık yazılır (belgenin amacı budur): uç, giriş ekranıyla aynı yetkiyi ister.
 */

const LABELS = Object.freeze({
  tr: Object.freeze({
    title: 'KONAKLAMA BELGESİ',
    code: 'Rezervasyon', printed: 'Yazdırma', stay: 'Konaklama', guest: 'Misafir', companions: 'Birlikte kalanlar', rules: 'Konaklama kuralları', privacy: 'Kişisel veriler',
    room: 'Oda', roomType: 'Oda tipi', checkIn: 'Giriş', checkOut: 'Çıkış', nights: 'Gece', people: 'Kişi', board: 'Pansiyon', rate: 'Konaklama ücreti', agency: 'Acente / firma', group: 'Grup',
    name: 'Adı soyadı', nationality: 'Uyruğu', birthDate: 'Doğum tarihi', birthPlace: 'Doğum yeri', idType: 'Belge türü', idNumber: 'Belge no', father: 'Baba adı', mother: 'Ana adı',
    phone: 'Telefon', email: 'E-posta', address: 'Adres', residence: 'Geldiği ülke', plate: 'Araç plakası',
    signature: 'Misafirin imzası', reception: 'Resepsiyon', confirm: 'Yukarıdaki bilgilerin doğru olduğunu ve konaklama kurallarını okuduğumu beyan ederim.',
    people2: (adults, children) => `${adults} yetişkin${children ? `, ${children} çocuk` : ''}`,
    ids: { NATIONAL_ID: 'T.C. kimlik', PASSPORT: 'Pasaport', OTHER: 'Diğer belge' },
    boards: { RO: 'Yalnız oda', BB: 'Oda kahvaltı', HB: 'Yarım pansiyon', FB: 'Tam pansiyon', AI: 'Her şey dahil', UAI: 'Ultra her şey dahil' },
  }),
  en: Object.freeze({
    title: 'REGISTRATION CARD',
    code: 'Reservation', printed: 'Printed', stay: 'Stay', guest: 'Guest', companions: 'Accompanying guests', rules: 'House rules', privacy: 'Personal data',
    room: 'Room', roomType: 'Room type', checkIn: 'Arrival', checkOut: 'Departure', nights: 'Nights', people: 'Guests', board: 'Board', rate: 'Room charge', agency: 'Agency / company', group: 'Group',
    name: 'Full name', nationality: 'Nationality', birthDate: 'Date of birth', birthPlace: 'Place of birth', idType: 'Document', idNumber: 'Document no.', father: "Father's name", mother: "Mother's name",
    phone: 'Phone', email: 'E-mail', address: 'Address', residence: 'Country of residence', plate: 'Vehicle plate',
    signature: 'Guest signature', reception: 'Front desk', confirm: 'I confirm that the details above are correct and that I have read the house rules.',
    people2: (adults, children) => `${adults} adult${adults === 1 ? '' : 's'}${children ? `, ${children} child${children === 1 ? '' : 'ren'}` : ''}`,
    ids: { NATIONAL_ID: 'Turkish ID card', PASSPORT: 'Passport', OTHER: 'Other document' },
    boards: { RO: 'Room only', BB: 'Bed & breakfast', HB: 'Half board', FB: 'Full board', AI: 'All inclusive', UAI: 'Ultra all inclusive' },
  }),
  de: Object.freeze({
    title: 'MELDESCHEIN',
    code: 'Reservierung', printed: 'Gedruckt', stay: 'Aufenthalt', guest: 'Gast', companions: 'Mitreisende', rules: 'Hausordnung', privacy: 'Personenbezogene Daten',
    room: 'Zimmer', roomType: 'Zimmertyp', checkIn: 'Anreise', checkOut: 'Abreise', nights: 'Nächte', people: 'Personen', board: 'Verpflegung', rate: 'Übernachtungspreis', agency: 'Agentur / Firma', group: 'Gruppe',
    name: 'Vor- und Nachname', nationality: 'Staatsangehörigkeit', birthDate: 'Geburtsdatum', birthPlace: 'Geburtsort', idType: 'Dokument', idNumber: 'Dokument-Nr.', father: 'Name des Vaters', mother: 'Name der Mutter',
    phone: 'Telefon', email: 'E-Mail', address: 'Anschrift', residence: 'Wohnsitzland', plate: 'Kfz-Kennzeichen',
    signature: 'Unterschrift des Gastes', reception: 'Rezeption', confirm: 'Ich bestätige die Richtigkeit der Angaben und habe die Hausordnung gelesen.',
    people2: (adults, children) => `${adults} Erwachsene${children ? `, ${children} ${children === 1 ? 'Kind' : 'Kinder'}` : ''}`,
    ids: { NATIONAL_ID: 'Türkischer Ausweis', PASSPORT: 'Reisepass', OTHER: 'Anderes Dokument' },
    boards: { RO: 'Nur Übernachtung', BB: 'Mit Frühstück', HB: 'Halbpension', FB: 'Vollpension', AI: 'All inclusive', UAI: 'Ultra all inclusive' },
  }),
  ru: Object.freeze({
    title: 'РЕГИСТРАЦИОННАЯ КАРТА',
    code: 'Бронирование', printed: 'Напечатано', stay: 'Проживание', guest: 'Гость', companions: 'Проживающие вместе', rules: 'Правила проживания', privacy: 'Персональные данные',
    room: 'Номер', roomType: 'Тип номера', checkIn: 'Заезд', checkOut: 'Выезд', nights: 'Ночей', people: 'Гости', board: 'Питание', rate: 'Стоимость', agency: 'Агентство / фирма', group: 'Группа',
    name: 'Имя и фамилия', nationality: 'Гражданство', birthDate: 'Дата рождения', birthPlace: 'Место рождения', idType: 'Документ', idNumber: 'Номер документа', father: 'Имя отца', mother: 'Имя матери',
    phone: 'Телефон', email: 'Эл. почта', address: 'Адрес', residence: 'Страна проживания', plate: 'Номер автомобиля',
    signature: 'Подпись гостя', reception: 'Ресепшн', confirm: 'Подтверждаю правильность данных и ознакомление с правилами проживания.',
    people2: (adults, children) => `Взрослых: ${adults}${children ? `, детей: ${children}` : ''}`,
    ids: { NATIONAL_ID: 'Удостоверение Турции', PASSPORT: 'Паспорт', OTHER: 'Другой документ' },
    boards: { RO: 'Без питания', BB: 'Завтрак', HB: 'Полупансион', FB: 'Полный пансион', AI: 'Всё включено', UAI: 'Ультра всё включено' },
  }),
});

const GUEST_SELECT = Object.freeze({
  firstName: true, lastName: true, phone: true, email: true, nationality: true, residenceCountry: true, idType: true, idNumber: true, birthDate: true, birthPlace: true, fatherName: true, motherName: true,
});

/** Belgeye yazılacak adres: ev adresi, yoksa ilk sıradaki. @param {any[]} addresses @param {string} lang */
function homeAddress(addresses, lang) {
  const row = addresses.find((entry) => entry.kind === 'HOME') ?? addresses[0];
  return [row.street, row.district, [row.postalCode, row.city].filter(Boolean).join(' '), regionName(row.country, lang)].filter(Boolean).join(', ');
}

const LOCALES = Object.freeze({ tr: 'tr-TR', en: 'en-GB', de: 'de-DE', ru: 'ru-RU' });

/** @param {Date | null} value */
const dateText = (value) => (value ? dotted(toIsoDay(value)) : null);

/**
 * @param {string} hotelId
 * @param {{ ids: string[], lang: 'auto' | 'tr' | 'en' | 'de' | 'ru', showPrice: boolean }} query
 * @returns {Promise<{ buffer: Buffer, fileName: string }>}
 */
export async function renderRegistrationCards(hotelId, { ids, lang, showPrice }) {
  const [hotel, portal, rows] = await Promise.all([
    getHotelSettings(hotelId),
    prisma.guestPortalSettings.findFirst({ where: { hotelId }, select: { texts: true } }),
    prisma.reservation.findMany({
      where: { id: { in: ids }, hotelId },
      select: {
        id: true, confirmationCode: true, status: true, checkIn: true, checkOut: true, adults: true, children: true, boardType: true, totalPrice: true, currency: true, vehiclePlate: true,
        plannedPayment: true,
        guest: { select: { ...GUEST_SELECT, language: true, addresses: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } } },
        room: { select: { number: true } },
        roomType: { select: { name: true } },
        agency: { select: { name: true } },
        group: { select: { name: true, houseAccount: { select: { routeTypes: true, isActive: true } } } },
        reservationGuests: { where: { isPrimary: false, deletedAt: null }, select: { guest: { select: GUEST_SELECT } }, orderBy: { createdAt: 'asc' } },
      },
    }),
  ]);
  if (rows.length !== ids.length) throw new NotFoundError('Rezervasyon bulunamadı');
  if (rows.some((row) => ['CANCELLED', 'NO_SHOW'].includes(row.status))) throw new ConflictError('İptal edilmiş ya da gelmemiş rezervasyonun konaklama belgesi yazdırılmaz.', 'INVALID_STATUS');
  const byId = new Map(rows.map((row) => [row.id, row]));
  const stays = ids.map((id) => byId.get(id));
  /** @param {any} stay */
  const languageOf = (stay) => (lang === 'auto' ? guestPortalLanguageOf(stay.guest) : lang);
  const texts = portal?.texts ?? {};
  const printedAt = printedNow(hotel.timezone);
  /** Sayfa → rezervasyon kodu (altlıkta; dağılan kâğıt hangi odanın bilinsin). */
  const pageCodes = [];
  const buffer = await renderPdf({
    info: { Title: LABELS[languageOf(stays[0])].title, Author: hotel.name },
    draw: (w) => {
      stays.forEach((stay, index) => {
        if (index > 0) {
          w.doc.addPage();
          w.y = w.left;
        }
        const firstPage = w.doc.bufferedPageRange().count - 1;
        drawCard(w, { t: LABELS[languageOf(stay)], lang: languageOf(stay), hotel, stay, texts, printedAt, showPrice });
        const lastPage = w.doc.bufferedPageRange().count - 1;
        for (let page = firstPage; page <= lastPage; page += 1) pageCodes[page] = { code: stay.confirmationCode, page: page - firstPage + 1, total: lastPage - firstPage + 1 };
      });
    },
    footer: (doc) =>
      writePageFooters(doc, (page) => {
        const entry = pageCodes[page - 1];
        return entry ? `${entry.code} · ${entry.page} / ${entry.total}` : '';
      }),
  });
  return { buffer, fileName: stays.length === 1 ? `konaklama-belgesi-${stays[0].confirmationCode}.pdf` : `konaklama-belgeleri-${stays.length}.pdf` };
}

/**
 * Oda ücretini misafir mi ödüyor? Acente ya da grup hesabı ödüyorsa fiyat belgeye yazılmaz (misafir görmemeli).
 * @param {any} stay
 */
const guestPaysRoom = (stay) => !(stay.plannedPayment === 'AGENCY' && stay.agency) && !(stay.group?.houseAccount?.isActive && stay.group.houseAccount.routeTypes.includes('ROOM'));

/** @param {import('../../lib/pdf-writer.js').Writer} w @param {any} input */
function drawCard(w, { t, lang, hotel, stay, texts, printedAt, showPrice }) {
  const money = new Intl.NumberFormat(LOCALES[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const checkIn = toIsoDay(stay.checkIn);
  const checkOut = toIsoDay(stay.checkOut);
  letterhead(w, { hotel, title: t.title, meta: [[t.code, stay.confirmationCode], [t.printed, printedAt]] });

  w.heading(t.stay);
  const details = [
    [t.room, stay.room?.number ?? null],
    [t.roomType, stay.roomType.name],
    [t.checkIn, `${dotted(checkIn)} ${hotel.checkInTime}`],
    [t.checkOut, `${dotted(checkOut)} ${hotel.checkOutTime}`],
    [t.nights, String(nightCount(stay.checkIn, stay.checkOut))],
    [t.people, t.people2(stay.adults, stay.children)],
    [t.board, t.boards[stay.boardType] ?? stay.boardType],
    ...(showPrice && guestPaysRoom(stay) ? [[t.rate, `${money.format(Number(toMoneyString(String(stay.totalPrice))))} ${stay.currency}`]] : []),
    ...(stay.agency ? [[t.agency, stay.agency.name]] : []),
    ...(stay.group ? [[t.group, stay.group.name]] : []),
  ];
  formFields(w, details);
  w.gap(6);

  const guest = stay.guest;
  w.heading(t.guest);
  formFields(w, [
    [t.name, guestFullName(guest)],
    [t.nationality, regionName(guest.nationality, lang)],
    [t.idType, guest.idType ? t.ids[guest.idType] : null],
    [t.idNumber, guest.idNumber],
    [t.birthDate, dateText(guest.birthDate)],
    [t.birthPlace, guest.birthPlace],
    ...(guest.fatherName || guest.motherName ? [[t.father, guest.fatherName], [t.mother, guest.motherName]] : []),
    [t.phone, guest.phone],
    [t.email, guest.email],
    [t.residence, regionName(guest.residenceCountry, lang)],
    ...(guest.addresses?.length ? [[t.address, homeAddress(guest.addresses, lang)]] : []),
    [t.plate, stay.vehiclePlate],
  ]);
  w.gap(6);

  const seats = Math.max(stay.adults + stay.children - 1, stay.reservationGuests.length);
  if (seats > 0) {
    w.heading(t.companions);
    const known = stay.reservationGuests.map(({ guest: person }) => [
      guestFullName(person),
      regionName(person.nationality, lang) ?? '',
      dateText(person.birthDate) ?? '',
      [person.idType ? t.ids[person.idType] : null, person.idNumber].filter(Boolean).join(' '),
    ]);
    // Adı bilinmeyen kişiler için boş satır: misafir kalemle yazar (iki satır yüksekliğinde, yazı sığsın).
    const empty = Array.from({ length: seats - known.length }, () => [' \n ', ' ', ' ', ' ']);
    w.table([{ label: t.name, width: 40 }, { label: t.nationality, width: 24 }, { label: t.birthDate, width: 18 }, { label: `${t.idType} / ${t.idNumber}`, width: 36 }], [...known, ...empty]);
    w.gap(8);
  }

  for (const [heading, key] of [[t.rules, 'houseRules'], [t.privacy, 'privacyNotice']]) {
    const text = guestPortalText(texts, lang, key, hotel);
    if (!text) continue;
    w.heading(heading);
    w.paragraph(text, { size: SIZE.small, color: COLOR.muted });
    w.gap(6);
  }
  w.ensure(90);
  w.paragraph(t.confirm);
  w.gap(6);
  signatures(w, [{ label: t.signature, name: guestFullName(guest) }, { label: t.reception }]);
}
