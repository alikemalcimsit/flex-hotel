import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { NotFoundError, StaleWriteError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { LIVE_STATUSES, assertApartment, fullName, isoOfDate, money, prisma, stageApartmentChange } from './shared.js';

/**
 * Daireler (modül 64): çekirdeğin odaları + daire bilgileri (blok, kat, tip, m², eşya, sayaç numaraları, varsayılan kira / aidat)
 * ve dairedeki güncel / sıradaki sözleşme. Odanın kendisi (numara, tip, kapatma) çekirdeğin "Daireler" (oda) ekranında.
 */

/** @param {any} unit */
const unitView = (unit) =>
  unit
    ? {
        block: unit.block,
        floor: unit.floor,
        layout: unit.layout,
        grossM2: unit.grossM2 === null ? null : Number(unit.grossM2),
        netM2: unit.netM2 === null ? null : Number(unit.netM2),
        furnished: unit.furnished,
        meterNumbers: unit.meterNumbers ?? {},
        defaultRent: money(unit.defaultRent),
        defaultDues: money(unit.defaultDues),
        notes: unit.notes,
        updatedAt: unit.updatedAt.toISOString(),
      }
    : null;

/** @param {string} hotelId @param {{ search?: string }} [query] */
export async function listUnits(hotelId, query = {}) {
  await assertApartment(hotelId);
  const rooms = await prisma.room.findMany({
    where: { hotelId, deletedAt: null, ...(query.search ? { number: { contains: query.search, mode: 'insensitive' } } : {}) },
    orderBy: { number: 'asc' },
    select: {
      id: true,
      number: true,
      roomType: { select: { id: true, name: true } },
      apartmentUnit: true,
      reservations: {
        where: { deletedAt: null, status: { in: [...LIVE_STATUSES] }, lease: { isNot: null } },
        orderBy: { checkIn: 'asc' },
        take: 2,
        select: { id: true, status: true, checkIn: true, checkOut: true, guest: { select: { firstName: true, lastName: true } }, lease: { select: { id: true, monthlyRent: true } } },
      },
    },
  });
  return rooms.map((room) => {
    const current = room.reservations.find((row) => row.status === 'CHECKED_IN') ?? null;
    const next = room.reservations.find((row) => row.status !== 'CHECKED_IN') ?? null;
    const lease = (row) => (row ? { leaseId: row.lease.id, reservationId: row.id, tenant: fullName(row.guest), startDate: isoOfDate(row.checkIn), endDate: isoOfDate(row.checkOut), monthlyRent: money(row.lease.monthlyRent) } : null);
    return { id: room.id, number: room.number, roomType: room.roomType, unit: unitView(room.apartmentUnit), current: lease(current), next: lease(next) };
  });
}

/** @param {string} hotelId @param {string} roomId */
export async function getUnit(hotelId, roomId) {
  await assertApartment(hotelId);
  const room = await prisma.room.findFirst({ where: { id: roomId, hotelId, deletedAt: null }, select: { id: true, number: true, roomType: { select: { id: true, name: true } }, apartmentUnit: true } });
  if (!room) throw new NotFoundError('Daire bulunamadı');
  return { id: room.id, number: room.number, roomType: room.roomType, unit: unitView(room.apartmentUnit) };
}

/** @param {string} hotelId @param {string} roomId @param {any} input `apartmentUnitSchema` çıktısı */
export async function saveUnit(hotelId, roomId, input) {
  await assertApartment(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const room = await tx.room.findFirst({ where: { id: roomId, hotelId, deletedAt: null }, select: { id: true, number: true, apartmentUnit: { select: { updatedAt: true } } } });
    if (!room) throw new NotFoundError('Daire bulunamadı');
    if (input.expectedUpdatedAt && room.apartmentUnit && room.apartmentUnit.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) throw new StaleWriteError();
    const { expectedUpdatedAt, ...rest } = input;
    const data = { ...rest, grossM2: rest.grossM2 ?? null, netM2: rest.netM2 ?? null, floor: rest.floor ?? null, defaultRent: rest.defaultRent ?? null, defaultDues: rest.defaultDues ?? null, updatedBy: actor };
    await tx.apartmentUnit.upsert({ where: { roomId }, create: { roomId, hotelId, ...data }, update: data });
    await recordAudit(tx, { hotelId, entity: 'ApartmentUnit', entityId: roomId, action: room.apartmentUnit ? 'UPDATE' : 'CREATE', after: { number: room.number, ...rest } });
    await stageApartmentChange(stage, hotelId, 'UNIT', roomId);
  });
  return getUnit(hotelId, roomId);
}
