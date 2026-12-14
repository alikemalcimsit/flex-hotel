import { MAX_PAGE_SIZE } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { getEvacuationList, redactEvacuation } from './evacuation.js';
import { redactStayRow } from './rules.js';
import { listArrivals, listDepartures, listInHouse } from './service.js';

/**
 * Çevrimdışı ön büro (modül 70): tarayıcının 5 dakikada bir aldığı "acil durum anlık görüntüsü" — bugünün gelenleri,
 * gidenleri, konaklayanlar, oda durumu ve tahliye listesi. Tarayıcı şifreli saklar; bağlantı kesilince salt okunur
 * gösterir ve yazdırır. Satırlar görenin izinlerine göre (telefon / bakiye) gizlenir ve ön büronun gereğine indirilir.
 */

/** Liste başına en fazla sayfa (200 × 25 = 5 000 konaklama). */
const MAX_PAGES = 25;

const byRoomNumber = (a, b) => a.floor - b.floor || a.number.localeCompare(b.number, 'tr', { numeric: true });

/** @param {Array<{ number: string, floor: number }>} rooms */
export function sortRooms(rooms) {
  return [...rooms].sort(byRoomNumber);
}

/**
 * Liste satırından yalnız ön büronun çevrimdışı gördüğü alanlar (kimlik maskesi, plaka, toplam tutar yok).
 * @param {any} row `stayRow` çıktısı (izne göre gizlenmiş)
 */
export function compactStay(row) {
  return {
    id: row.id,
    code: row.confirmationCode,
    guest: row.guest.name,
    phone: row.guest.phone ?? null,
    roomNumber: row.room?.number ?? null,
    roomType: row.roomType.name,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    nights: row.nights,
    adults: row.adults,
    children: row.children,
    boardType: row.boardType,
    balance: row.balance ?? null,
    currency: row.currency,
    group: row.group?.name ?? null,
    notes: row.notes ?? null,
  };
}

/** Sayfalı listenin tamamı. */
async function everyPage(list, hotelId, query, now) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await list(hotelId, { ...query, page, pageSize: MAX_PAGE_SIZE }, { now });
    items.push(...result.items);
    if (page >= result.meta.totalPages) break;
  }
  return items;
}

/**
 * @param {string} hotelId
 * @param {readonly string[]} permissions görenin izinleri
 * @param {{ now?: Date }} [options]
 */
export async function getOfflineSnapshot(hotelId, permissions, { now = new Date() } = {}) {
  const [arrivals, departures, inHouse, rooms, evacuation] = await Promise.all([
    everyPage(listArrivals, hotelId, { view: 'EXPECTED' }, now),
    everyPage(listDepartures, hotelId, { view: 'EXPECTED' }, now),
    everyPage(listInHouse, hotelId, { sort: 'ROOM_ASC' }, now),
    prisma.room.findMany({
      where: { hotelId, deletedAt: null },
      select: { number: true, floor: true, housekeepingStatus: true, roomType: { select: { name: true } } },
    }),
    getEvacuationList(hotelId, { now }),
  ]);
  const view = (rows) => rows.map((row) => compactStay(redactStayRow(row, permissions)));
  // Doluluk içerideki konaklamadan (oda durumu sütunu girişten sonra aktörle, gecikmeli yazılır).
  const occupied = new Set(inHouse.map((row) => row.room?.number).filter(Boolean));
  return {
    generatedAt: now.toISOString(),
    hotelName: evacuation.hotelName,
    businessDate: evacuation.businessDate,
    arrivals: view(arrivals),
    departures: view(departures),
    inHouse: view(inHouse),
    rooms: sortRooms(rooms).map((room) => ({
      number: room.number,
      floor: room.floor,
      roomType: room.roomType.name,
      occupied: occupied.has(room.number),
      housekeepingStatus: room.housekeepingStatus,
    })),
    evacuation: redactEvacuation(evacuation, permissions),
  };
}
