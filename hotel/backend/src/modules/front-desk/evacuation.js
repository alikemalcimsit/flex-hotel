import { toIsoDay } from '@hotelos/core';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { guestFullName } from '../reservations/guests.js';
import { GUEST_DETAIL_PERMISSIONS } from './rules.js';

/**
 * Acil durum tahliye listesi (modül 70): içerideki her konaklama — oda, kat, odadaki herkes, yetişkin / çocuk, özel
 * ihtiyaç (erişilebilirlik ve alerji tercihleri, "Engelli erişimi" etiketi). Kat ve oda sırasıyla; tek sayfada, sayfalama
 * yok (yangında "sonraki sayfa" olmaz).
 */

/** Tahliyede gösterilen tercih kategorileri. */
const NEED_CATEGORIES = Object.freeze(['ACCESSIBILITY', 'ALLERGY']);
/** Özel ihtiyaç sayılan misafir etiketleri (küçük harfle karşılaştırılır). */
const NEED_TAGS = Object.freeze(['engelli erişimi']);
/** Bir otelde aynı anda içeride olabilecek konaklamanın üst sınırı (koruma). */
const MAX_STAYS = 5_000;

const byRoom = (a, b) => {
  if (!a.room || !b.room) return a.room ? -1 : b.room ? 1 : 0;
  return a.room.floor - b.room.floor || a.room.number.localeCompare(b.room.number, 'tr', { numeric: true });
};

/** @param {any} guest */
function needsOf(guest) {
  const name = guestFullName(guest);
  const preferences = (guest.preferenceEntries ?? [])
    .filter((entry) => !entry.deletedAt && NEED_CATEGORIES.includes(entry.category))
    .sort((a, b) => NEED_CATEGORIES.indexOf(a.category) - NEED_CATEGORIES.indexOf(b.category))
    .map((entry) => ({ kind: entry.category, value: entry.value, guest: name }));
  const tags = (guest.tags ?? []).filter((tag) => NEED_TAGS.includes(tag.toLocaleLowerCase('tr'))).map((tag) => ({ kind: 'TAG', value: tag, guest: name }));
  return [...preferences, ...tags];
}

/** @param {any} stay */
function rowOf(stay) {
  const companions = (stay.reservationGuests ?? []).map((link) => link.guest).filter((guest) => guest.id !== stay.guest.id);
  const everyone = [stay.guest, ...companions];
  return {
    reservationId: stay.id,
    roomNumber: stay.room?.number ?? null,
    floor: stay.room?.floor ?? null,
    roomType: stay.room?.roomType?.name ?? null,
    guests: everyone.map((guest, index) => ({ name: guestFullName(guest), isPrimary: index === 0 })),
    adults: stay.adults,
    children: stay.children,
    people: stay.adults + stay.children,
    phone: stay.guest.phone ?? null,
    checkOut: toIsoDay(stay.checkOut),
    specialNeeds: everyone.flatMap(needsOf),
  };
}

/**
 * @param {any[]} stays içerideki konaklamalar (oda, ana misafir, eşlik edenler ve tercihleriyle)
 */
export function buildEvacuationList(stays) {
  const rows = [...stays].sort(byRoom).map(rowOf);
  const floors = [];
  for (const row of rows) {
    if (row.floor == null) continue;
    const last = floors.at(-1);
    if (last?.floor === row.floor) floors[floors.length - 1] = { ...last, rooms: last.rooms + 1, people: last.people + row.people };
    else floors.push({ floor: row.floor, rooms: 1, people: row.people });
  }
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return {
    rows,
    floors,
    totals: { rooms: rows.length, people: sum('people'), adults: sum('adults'), children: sum('children'), withSpecialNeeds: rows.filter((row) => row.specialNeeds.length > 0).length },
  };
}

const guestSelect = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
  tags: true,
  preferenceEntries: { where: { deletedAt: null, category: { in: [...NEED_CATEGORIES] } }, select: { category: true, value: true, deletedAt: true } },
};

/**
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function getEvacuationList(hotelId, { now = new Date() } = {}) {
  const [hotel, businessDate, stays] = await Promise.all([
    prisma.hotel.findUnique({ where: { id: hotelId }, select: { name: true } }),
    getBusinessDate(hotelId),
    prisma.reservation.findMany({
      where: { hotelId, status: 'CHECKED_IN' },
      take: MAX_STAYS,
      select: {
        id: true,
        adults: true,
        children: true,
        checkOut: true,
        room: { select: { number: true, floor: true, roomType: { select: { name: true } } } },
        guest: { select: guestSelect },
        reservationGuests: { where: { deletedAt: null }, select: { isPrimary: true, guest: { select: guestSelect } } },
      },
    }),
  ]);
  return { hotelName: hotel?.name ?? '', businessDate: toIsoDay(businessDate), generatedAt: now.toISOString(), ...buildEvacuationList(stays) };
}

/**
 * Telefon, misafir ayrıntısı izni olmayana gizli (diğer listelerle aynı kural).
 * @param {Awaited<ReturnType<typeof getEvacuationList>>} list
 * @param {readonly string[]} permissions
 */
export function redactEvacuation(list, permissions) {
  if (GUEST_DETAIL_PERMISSIONS.some((permission) => permissions.includes(permission))) return list;
  return { ...list, rows: list.rows.map((row) => ({ ...row, phone: null })) };
}
