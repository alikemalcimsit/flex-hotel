import { currentActor } from '@hotelos/core';
import { MARINA_INSURANCE_WARN_DAYS, boatFitProblems, marinaContractState } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { resolveGuest } from '../reservations/guests.js';
import { LIVE_STATUSES, assertMarina, calendarToday, dayDate, decodeKeyCursor, encodeKeyCursor, fullName, isoOfDate, meters, money, prisma, stageMarinaChange } from './shared.js';

/**
 * Tekne kartı (modül 67). Sahibi misafir kartıdır (`Guest`: iletişim, kimlik, KBS ve folyo çekirdekte); tekne ölçüleri,
 * bayrak, ruhsat, kaptan ve sigorta burada. Sözleşme tekneye bağlanır (bir teknenin aynı tarihlerde tek sözleşmesi).
 */

const OWNER_SELECT = { id: true, firstName: true, lastName: true, phone: true, email: true, nationality: true };

/** Süren / gelecek sözleşme (listede tek satır). Rezervasyon ilişki süzgecinde silinmişler elle dışarıda. */
const CURRENT_CONTRACT = {
  where: { reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] } } },
  orderBy: [{ createdAt: 'desc' }],
  take: 1,
  select: {
    id: true,
    kind: true,
    reservation: { select: { id: true, status: true, checkIn: true, checkOut: true, room: { select: { id: true, number: true } } } },
  },
};

/** Sigortanın durumu: yok / bitmiş / yakında bitecek / geçerli. */
function insuranceState(expiresOn, today) {
  if (!expiresOn) return 'MISSING';
  const day = isoOfDate(expiresOn);
  if (day < today) return 'EXPIRED';
  const warn = new Date(`${today}T00:00:00.000Z`);
  warn.setUTCDate(warn.getUTCDate() + MARINA_INSURANCE_WARN_DAYS);
  return day <= isoOfDate(warn) ? 'EXPIRING' : 'VALID';
}

/** @param {any} contract */
const toCurrentDto = (contract) =>
  contract
    ? {
        contractId: contract.id,
        kind: contract.kind,
        reservationId: contract.reservation.id,
        state: marinaContractState(contract.reservation.status),
        berthId: contract.reservation.room?.id ?? null,
        berth: contract.reservation.room?.number ?? null,
        startDate: isoOfDate(contract.reservation.checkIn),
        endDate: isoOfDate(contract.reservation.checkOut),
      }
    : null;

/** @param {any} row @param {string} today */
function toListItem(row, today) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    length: meters(row.length),
    beam: meters(row.beam),
    draft: meters(row.draft),
    flag: row.flag,
    registrationNo: row.registrationNo,
    ownerGuestId: row.ownerGuestId,
    ownerName: fullName(row.owner),
    ownerPhone: row.owner.phone,
    insuranceExpiresOn: row.insuranceExpiresOn ? isoOfDate(row.insuranceExpiresOn) : null,
    insurance: insuranceState(row.insuranceExpiresOn, today),
    current: toCurrentDto(row.contracts[0] ?? null),
  };
}

/** @param {string | undefined} search */
function searchWhere(search) {
  if (!search) return [];
  return search
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((word) => ({
      OR: [
        { name: { contains: word, mode: 'insensitive' } },
        { registrationNo: { startsWith: word, mode: 'insensitive' } },
        { owner: { firstName: { contains: word, mode: 'insensitive' } } },
        { owner: { lastName: { contains: word, mode: 'insensitive' } } },
      ],
    }));
}

/**
 * Tekneler (ada göre; anahtar imleç).
 * @param {string} hotelId @param {{ search?: string, filter: string, cursor?: string, limit: number }} query
 */
export async function listBoats(hotelId, { search, filter, cursor, limit }) {
  const hotel = await assertMarina(hotelId);
  const today = calendarToday(hotel);
  const after = decodeKeyCursor(cursor);
  const and = [{ hotelId }, ...searchWhere(search)];
  const live = { reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] } } };
  if (filter === 'BERTHED') and.push({ contracts: { some: { reservation: { deletedAt: null, status: 'CHECKED_IN' } } } });
  if (filter === 'ACTIVE') and.push({ contracts: { some: live } });
  if (filter === 'NO_CONTRACT') and.push({ contracts: { none: live } });
  if (filter === 'INSURANCE') {
    const warn = new Date(`${today}T00:00:00.000Z`);
    warn.setUTCDate(warn.getUTCDate() + MARINA_INSURANCE_WARN_DAYS);
    and.push({ OR: [{ insuranceExpiresOn: null }, { insuranceExpiresOn: { lte: warn } }] });
  }
  if (after) and.push({ OR: [{ name: { gt: after.key } }, { name: after.key, id: { gt: after.id } }] });
  const rows = await prisma.marinaBoat.findMany({
    where: { AND: and },
    include: { owner: { select: OWNER_SELECT }, contracts: CURRENT_CONTRACT },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map((row) => toListItem(row, today)), nextCursor: rows.length > limit && last ? encodeKeyCursor(last.name, last.id) : null };
}

/**
 * Tekne ayrıntısı: kart, sahip, sözleşmeler (son 20), kara hizmetleri (son 20).
 * @param {string} hotelId @param {string} boatId
 */
export async function getBoat(hotelId, boatId) {
  const hotel = await assertMarina(hotelId);
  const today = calendarToday(hotel);
  const row = await prisma.marinaBoat.findFirst({
    where: { id: boatId, hotelId },
    include: {
      owner: { select: OWNER_SELECT },
      contracts: {
        where: { reservation: { deletedAt: null } },
        orderBy: [{ createdAt: 'desc' }],
        take: 20,
        select: {
          id: true,
          kind: true,
          billedLength: true,
          listTotal: true,
          discountAmount: true,
          tariff: { select: { name: true } },
          reservation: { select: { id: true, status: true, checkIn: true, checkOut: true, totalPrice: true, room: { select: { id: true, number: true } } } },
        },
      },
      orders: {
        orderBy: [{ plannedFor: 'desc' }, { createdAt: 'desc' }],
        take: 20,
        select: { id: true, status: true, plannedFor: true, quantity: true, amount: true, service: { select: { name: true } } },
      },
    },
  });
  if (!row) throw new NotFoundError('Tekne bulunamadı');
  const current = row.contracts.find((contract) => LIVE_STATUSES.includes(contract.reservation.status)) ?? null;
  return {
    ...toListItem({ ...row, contracts: current ? [current] : [] }, today),
    homePort: row.homePort,
    captainName: row.captainName,
    captainPhone: row.captainPhone,
    insuranceCompany: row.insuranceCompany,
    insurancePolicyNo: row.insurancePolicyNo,
    notes: row.notes,
    owner: { id: row.owner.id, name: fullName(row.owner), phone: row.owner.phone, email: row.owner.email, nationality: row.owner.nationality },
    contracts: row.contracts.map((contract) => ({
      id: contract.id,
      kind: contract.kind,
      tariffName: contract.tariff.name,
      reservationId: contract.reservation.id,
      state: marinaContractState(contract.reservation.status),
      berthId: contract.reservation.room?.id ?? null,
      berth: contract.reservation.room?.number ?? null,
      startDate: isoOfDate(contract.reservation.checkIn),
      endDate: isoOfDate(contract.reservation.checkOut),
      billedLength: meters(contract.billedLength),
      total: money(contract.reservation.totalPrice),
    })),
    orders: row.orders.map((order) => ({
      id: order.id,
      status: order.status,
      serviceName: order.service.name,
      plannedFor: isoOfDate(order.plannedFor),
      quantity: money(order.quantity),
      amount: money(order.amount),
    })),
    currency: hotel.currency,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** @param {any} input */
const boatData = (input) => ({
  name: input.name,
  type: input.type,
  length: input.length,
  beam: input.beam,
  draft: input.draft ?? null,
  flag: input.flag,
  registrationNo: input.registrationNo ?? null,
  homePort: input.homePort ?? null,
  captainName: input.captainName ?? null,
  captainPhone: input.captainPhone ?? null,
  insuranceCompany: input.insuranceCompany ?? null,
  insurancePolicyNo: input.insurancePolicyNo ?? null,
  insuranceExpiresOn: input.insuranceExpiresOn ? dayDate(input.insuranceExpiresOn) : null,
  notes: input.notes ?? null,
});

/** Denetim kaydı için kartın özeti. */
const boatSnapshot = (row) => ({
  name: row.name,
  type: row.type,
  length: typeof row.length === 'string' ? row.length : meters(row.length),
  beam: typeof row.beam === 'string' ? row.beam : meters(row.beam),
  draft: row.draft === null || typeof row.draft === 'string' ? row.draft : meters(row.draft),
  flag: row.flag,
  registrationNo: row.registrationNo,
  insuranceExpiresOn: row.insuranceExpiresOn instanceof Date ? isoOfDate(row.insuranceExpiresOn) : row.insuranceExpiresOn ?? null,
});

/**
 * Tekne kartı açar. Sahip var olan misafir kartı ya da yeni kart (aynı telefon / e-postada başka ada kart varsa
 * çekirdeğin `GUEST_MATCH` kuralı).
 * @param {string} hotelId @param {any} input `marinaBoatCreateSchema` çıktısı
 */
export async function createBoat(hotelId, input) {
  const hotel = await assertMarina(hotelId);
  const actor = currentActor();
  const id = await writeWithEvents(async (tx, stage) => {
    const { guest } = await resolveGuest(tx, hotelId, { guestId: input.ownerGuestId, guest: input.owner, forceNewGuest: input.forceNewGuest }, hotel);
    const boat = await tx.marinaBoat.create({ data: { hotelId, ownerGuestId: guest.id, createdBy: actor, ...boatData(input) } });
    await recordAudit(tx, { hotelId, entity: 'MarinaBoat', entityId: boat.id, action: 'CREATE', after: { owner: fullName(guest), ownerGuestId: guest.id, ...boatSnapshot(input) } });
    await stageMarinaChange(stage, hotelId, 'BOAT', boat.id);
    return boat.id;
  });
  return getBoat(hotelId, id);
}

/**
 * Tekne satırını kilitler: kartın ölçüsü ile yeni sözleşme (ve iki eşzamanlı sözleşme) sıraya girer.
 * @param {any} tx @param {string} hotelId @param {string} boatId
 */
export async function lockBoat(tx, hotelId, boatId) {
  const rows = await tx.$queryRaw`SELECT id FROM "MarinaBoat" WHERE id = ${boatId} AND "hotelId" = ${hotelId} AND "deletedAt" IS NULL FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError('Tekne bulunamadı');
}

/**
 * Kartı düzenler. Ölçü büyürse bağlı olduğu / sözleşmeli olduğu yere sığmalı (sığmıyorsa önce yeri değiştirilir).
 * Sözleşmenin faturalanan boyu sözleşme anının değeridir; kart değişince eski sözleşme değişmez.
 * @param {string} hotelId @param {string} boatId @param {any} input
 */
export async function updateBoat(hotelId, boatId, input) {
  await assertMarina(hotelId);
  const { expectedUpdatedAt, ...data } = input;
  await writeWithEvents(async (tx, stage) => {
    await lockBoat(tx, hotelId, boatId);
    const before = await tx.marinaBoat.findFirst({ where: { id: boatId, hotelId } });
    if (!before) throw new NotFoundError('Tekne bulunamadı');
    const live = await tx.marinaContract.findMany({
      where: { hotelId, boatId, reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] } } },
      select: { reservation: { select: { room: { select: { number: true, marinaBerth: { select: { maxLength: true, maxBeam: true, maxDraft: true } } } } } } },
      take: 20,
    });
    for (const contract of live) {
      const berth = contract.reservation.room?.marinaBerth;
      if (!berth) continue;
      const problems = boatFitProblems(
        { length: data.length, beam: data.beam, draft: data.draft ?? null },
        { maxLength: meters(berth.maxLength), maxBeam: meters(berth.maxBeam), maxDraft: meters(berth.maxDraft) },
      );
      if (problems.length > 0) {
        throw new ConflictError(`Yeni ölçüler sözleşmeli olduğu ${contract.reservation.room.number} yerine sığmıyor (${problems.join(', ')}); önce yerini değiştirin.`, 'BOAT_DOES_NOT_FIT', { field: 'length' });
      }
    }
    await updateWithVersionCheck(tx, 'marinaBoat', { id: boatId, hotelId }, expectedUpdatedAt, boatData(data), 'Tekne bulunamadı');
    await recordAudit(tx, { hotelId, entity: 'MarinaBoat', entityId: boatId, action: 'UPDATE', before: boatSnapshot(before), after: boatSnapshot(data) });
    await stageMarinaChange(stage, hotelId, 'BOAT', boatId);
  });
  return getBoat(hotelId, boatId);
}

/**
 * Kartı siler (silinmiş işaretler; geçmiş sözleşmeler ve okumalar durur). Süren / gelecek sözleşmesi ya da planlanmış
 * kara hizmeti olan tekne silinmez.
 * @param {string} hotelId @param {string} boatId
 */
export async function deleteBoat(hotelId, boatId) {
  await assertMarina(hotelId);
  await writeWithEvents(async (tx, stage) => {
    await lockBoat(tx, hotelId, boatId);
    const boat = await tx.marinaBoat.findFirst({ where: { id: boatId, hotelId }, select: { name: true, ownerGuestId: true } });
    const [contracts, orders] = await Promise.all([
      tx.marinaContract.count({ where: { hotelId, boatId, reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] } } } }),
      tx.marinaServiceOrder.count({ where: { hotelId, boatId, status: 'PLANNED' } }),
    ]);
    if (contracts > 0) throw new ConflictError('Teknenin süren ya da başlayacak sözleşmesi var; önce sözleşmeyi bitirin / iptal edin', 'BOAT_IN_USE');
    if (orders > 0) throw new ConflictError(`Teknenin ${orders} planlanmış kara hizmeti var; önce onları tamamlayın / iptal edin`, 'BOAT_IN_USE');
    await tx.marinaBoat.update({ where: { id: boatId }, data: { deletedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'MarinaBoat', entityId: boatId, action: 'DELETE', before: { name: boat.name, ownerGuestId: boat.ownerGuestId } });
    await stageMarinaChange(stage, hotelId, 'BOAT', boatId);
  });
}
