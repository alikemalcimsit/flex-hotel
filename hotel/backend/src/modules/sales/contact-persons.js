import { toIsoDay } from '@hotelos/core';
import { LEAD_OPEN_STATUSES } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { containsText, searchTokens } from '../../lib/search.js';
import { guestFullName } from '../reservations/guests.js';

/**
 * Kontak kişiler (107, paket C): misafir kartında "kontak kişi" işaretli olanlar, şirket adına göre. Satış ekibi oteli
 * zaten tanıyan kişiden potansiyel müşteri çıkarır: ne sıklıkta kaldığı ve açık fırsatı olup olmadığı yanında.
 *
 * @param {string} hotelId @param {{ q?: string, page: number, pageSize: number }} query
 */
export async function listContactPersons(hotelId, query) {
  const tokens = searchTokens(query.q ?? '');
  const where = {
    hotelId,
    deletedAt: null,
    isContactPerson: true,
    AND: tokens.map((token) => ({ OR: ['firstName', 'lastName', 'company', 'jobTitle'].map((field) => ({ [field]: containsText(token) })) })),
  };
  const [rows, total] = await Promise.all([
    prisma.guest.findMany({
      where,
      orderBy: [{ company: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
      select: { id: true, firstName: true, lastName: true, company: true, jobTitle: true, phone: true, email: true },
      ...toSkipTake(query),
    }),
    prisma.guest.count({ where }),
  ]);
  const ids = rows.map((row) => row.id);
  const [stays, leads] = await Promise.all([
    prisma.reservation.groupBy({ by: ['guestId'], where: { hotelId, guestId: { in: ids }, deletedAt: null, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } }, _count: { _all: true }, _max: { checkIn: true } }),
    prisma.lead.findMany({ where: { hotelId, guestId: { in: ids }, deletedAt: null, status: { in: [...LEAD_OPEN_STATUSES] } }, orderBy: { updatedAt: 'asc' }, select: { id: true, guestId: true, status: true } }),
  ]);
  const stayOf = new Map(stays.map((row) => [row.guestId, row]));
  const leadOf = new Map(leads.map((row) => [row.guestId, { id: row.id, status: row.status }]));
  return buildPage(
    rows.map((row) => ({
      id: row.id,
      name: guestFullName(row),
      company: row.company,
      jobTitle: row.jobTitle,
      phone: row.phone,
      email: row.email,
      stayCount: stayOf.get(row.id)?._count._all ?? 0,
      lastStayOn: stayOf.get(row.id) ? toIsoDay(stayOf.get(row.id)._max.checkIn) : null,
      openLead: leadOf.get(row.id) ?? null,
    })),
    total,
    query,
  );
}
