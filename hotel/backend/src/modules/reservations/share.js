import { randomUUID } from 'node:crypto';
import { currentActor, eachNight, toIsoDay, toMoneyString, toUtcDayStart } from '@hotelos/core';
import { MAX_PRICE_NOTE_LENGTH, MAX_ROOM_SHARERS, RESERVATION_MANUAL_SOURCES, isFreeSegment, staysOverlap } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockRoomTypes } from '../../lib/locks.js';
import { containsText, searchTokens } from '../../lib/search.js';
import { writeWithEvents } from '../../lib/write.js';
import { enrollGroupStays } from '../house-accounts/group.js';
import { INVENTORY_CONSUMING_STATUSES } from '../rooms/rules.js';
import { assignRoomInTransaction } from '../rooms/service.js';
import { SHARER_SELECT, assertSharersFit, liveSharers, lockWithSharers, settleShare, shareCapacity, sharerName, syncShareNights } from '../rooms/share.js';
import { guestFullName, resolveGuest } from './guests.js';
import { newStayProfile } from './profile.js';
import {
  NIGHT_SELECT,
  RESERVATION_SELECT,
  agencySaleFor,
  assertArrivalNotPast,
  findDuplicateInTransaction,
  findPriorOutcome,
  getReservation,
  insertReservations,
  isDuplicateRequest,
  listedNights,
  loadContext,
  lockForWrite,
  manualPrice,
  noAvailabilityError,
  overbookingViolations,
  priceRooms,
  promotionSaleFor,
  snapshot,
  stayPayload,
  writeNights,
} from './service.js';
import { SHARE_PRICE_NOTES, daysNeedingOwnPrice, planSharePrices } from './share-pricing.js';

/**
 * Paylaşımlı oda (107, paket C): bir odada birden çok rezervasyon (kongre).
 *
 * Her oda arkadaşının kendi rezervasyonu, tarihi, girişi, çıkışı ve hesabı vardır; oda envanterde bir kez sayılır
 * (`rooms/share.js`). Buradaki üç işlem paylaşımı kurar ve bozar:
 * - `addSharer`: odaya yeni misafir — oda tipi, pansiyon, acente ve grup ev sahibi rezervasyondan gelir.
 * - `linkSharer`: zaten açılmış iki rezervasyonu aynı odada birleştirir; fiyatlara dokunmaz.
 * - `leaveShare`: gelmemiş misafiri ayırır; odası boşalır, kendi odasını saymaya başlar (yer olmalı).
 *
 * Kilit sırası çekirdeğinki: rezervasyonlar (oda arkadaşlarıyla) → oda tipi → acente → oda.
 */

const CANDIDATE_LIMIT = 20;
/** Rezervasyon ekranında gösterilen oda arkadaşı (ayrılan ve iptal edenler dahil). */
const MEMBER_LIMIT = 12;


const HOST_SELECT = Object.freeze({ ...RESERVATION_SELECT, nights: { select: NIGHT_SELECT, orderBy: { date: 'asc' } } });

/** Paylaşıma girebilir mi: açık, bitmemiş ve başka bir ekranın yönettiği kayıt değil. */
async function assertShareable(db, hotelId, row, businessDate) {
  if (!INVENTORY_CONSUMING_STATUSES.includes(row.status)) {
    throw new ConflictError(`${row.confirmationCode} açık bir rezervasyon değil; oda paylaşımı yapılamaz.`, 'INVALID_STATUS', { status: row.status });
  }
  if (toUtcDayStart(row.checkOut) <= businessDate.getTime()) {
    throw new ConflictError(`${row.confirmationCode} konaklamasının tarihleri bitmiş; oda paylaşımı yapılamaz.`, 'STAY_ENDED');
  }
  const where = { hotelId, reservationId: row.id };
  const managed = await Promise.all([
    db.lease.count({ where }),
    db.dormEnrollment.count({ where }),
    db.marinaContract.count({ where }),
    db.timeshareUsage.count({ where }),
    db.timesharePointsBooking.count({ where }),
  ]);
  if (managed.some((count) => count > 0)) {
    throw new ConflictError('Bu konaklama kendi ekranından yönetiliyor (kira, yurt, marina ya da devremülk); oda paylaşımı yapılamaz.', 'SHARE_NOT_ALLOWED');
  }
}

/** @param {any[]} sharers odadaki öbür rezervasyonlar */
function assertRoomForOneMore(sharers) {
  if (sharers.length + 2 > MAX_ROOM_SHARERS) throw new ConflictError(`Bir odayı en fazla ${MAX_ROOM_SHARERS} rezervasyon paylaşabilir.`, 'SHARE_FULL');
}

/** Yeni oda arkadaşı en az bir gece odadakilerden biriyle birlikte kalmalı. */
function assertOverlap(stay, members) {
  if (members.some((member) => staysOverlap(stay, member))) return;
  throw new ValidationError('Tarihler odadaki misafirle hiç çakışmıyor; paylaşılacak gece yok', { field: 'checkIn' });
}

/** Toplamı bölünecek rezervasyonlar: paket ve promosyon fiyatı bölünmez (koşulları tek rezervasyona bağlı). */
function assertSplittable(members) {
  const fixed = members.find((member) => member.packageId || member.promotionId);
  if (!fixed) return;
  throw new ValidationError(
    `${sharerName(fixed)} ${fixed.packageId ? 'paketle' : 'promosyonla'} kalıyor; bu fiyat bölünmez. Yeni misafire kendi fiyatını verin ya da ücretin tamamını diğer misafirde bırakın.`,
    { field: 'priceMode' },
  );
}

/**
 * Yeni oda arkadaşının fiyatı ve odadakilerin yeni fiyatı (yazmadan; önizleme ve kayıt aynı hesabı izler).
 *
 * @param {any} db @param {any} context `loadContext` çıktısı
 * @param {{ hotelId: string, host: any, members: any[], input: any, options: { canOverridePrice?: boolean } }} args
 */
async function planSharerPrice(db, context, { hotelId, host, members, input, options }) {
  const { hotel, businessDate, seasons, ratePlans, adjustments, typeById } = context;
  const manual = manualPrice(input, options);
  if (input.priceMode === 'EQUAL') assertSplittable(members);
  const days = eachNight(input.checkIn, input.checkOut).map(toIsoDay);
  const books = members.map((member) => ({ id: member.id, nights: listedNights(member.nights).map((night, index) => ({ ...night, amount: toMoneyString(String(member.nights[index].amount)) })) }));
  const needed = new Set(daysNeedingOwnPrice({ mode: input.priceMode, days, members: books }));

  let own = [];
  let offer = null;
  const agencySale = await agencySaleFor(db, hotelId, hotel, host.agencyId, input);
  agencySale?.assertActive();
  if (needed.size > 0) {
    const promo = input.priceMode === 'OWN' ? await promotionSaleFor(db, hotelId, { businessDate, couponCode: null, agencySale, manual }) : null;
    const room = { roomTypeId: host.roomTypeId, adults: input.adults, children: input.children, boardType: host.boardType, pkg: null };
    const [priced] = priceRooms({ rooms: [room], typeById, stay: input, seasons, ratePlans, adjustments, manual, agencySale, promo, source: 'UI', minStayExempt: true });
    own = priced.nights.filter((night) => needed.has(night.date));
    offer = priced.offer;
  }
  const plan = planSharePrices({ mode: input.priceMode, days, own, members: books });
  const note = SHARE_PRICE_NOTES[input.priceMode];
  return { ...plan, offer, agencySale, manual: manual ?? (note ? { total: plan.total, note } : null) };
}

/**
 * Odaya yeni misafir ekler (ayrı rezervasyon).
 *
 * @param {string} hotelId @param {string} hostId odada kalan rezervasyon
 * @param {any} input `createSharerSchema` çıktısı
 * @param {{ canOverridePrice?: boolean }} [options]
 */
export async function addSharer(hotelId, hostId, input, options = {}) {
  const prior = await findPriorOutcome(hotelId, input.requestId);
  if (prior?.reservationId) return { outcome: 'EXISTING', reservation: await getReservation(hotelId, prior.reservationId) };

  const context = await loadContext(hotelId);
  const { hotel, businessDate } = context;
  assertArrivalNotPast(input.checkIn, businessDate);
  const createdBy = currentActor();

  let result;
  try {
    result = await writeWithEvents(async (tx, stage) => {
      const host = await lockForWrite(tx, hotelId, hostId, undefined);
      const duplicate = await findDuplicateInTransaction(tx, hotelId, input.requestId);
      if (duplicate?.reservationId) return { outcome: 'EXISTING', reservationId: duplicate.reservationId };
      if (host.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError();
      await assertShareable(tx, hotelId, host, businessDate);
      await lockRoomTypes(tx, hotelId, [host.roomTypeId]);

      const sharers = await liveSharers(tx, hotelId, host);
      assertRoomForOneMore(sharers);
      const members = [host, ...(await tx.reservation.findMany({ where: { hotelId, id: { in: sharers.map((row) => row.id) } }, select: HOST_SELECT }))];
      assertOverlap(input, members);
      const capacity = await shareCapacity(tx, hotelId, host);
      assertSharersFit([...members, input], capacity, capacity.label);

      const { guest } = await resolveGuest(tx, hotelId, input, hotel);
      if (members.some((member) => member.guestId === guest.id)) {
        throw new ConflictError(`${guestFullName(guest)} zaten bu odada kalıyor. Oda arkadaşı için başka bir misafir seçin.`, 'SAME_GUEST');
      }
      const pricing = await planSharerPrice(tx, context, { hotelId, host, members, input, options });

      const shareId = host.shareId ?? randomUUID();
      if (!host.shareId) await tx.reservation.update({ where: { id: host.id }, data: { shareId }, select: { id: true } });

      // Ev sahibinin geceleri yeniden oda istemez; dışarıda kalan geceler ister: yer olmalı.
      const violations = await overbookingViolations(tx, hotelId, {
        roomTypeIds: [host.roomTypeId],
        from: input.checkIn,
        to: input.checkOut,
        apply: (reservations) => [
          ...reservations,
          { id: 'new-sharer', shareId, roomId: host.roomId, roomTypeId: host.roomTypeId, checkIn: input.checkIn, checkOut: input.checkOut, roomSince: null, status: 'CONFIRMED', adults: input.adults, children: input.children },
        ],
        agencyId: host.agencyId ?? null,
        businessDate,
      });
      if (violations.length > 0) throw noAvailabilityError(violations, context.typeById);

      const [reservationId] = await insertReservations(tx, stage, {
        hotelId,
        hotel,
        input: { ...input, status: host.status === 'PENDING' ? 'PENDING' : 'CONFIRMED', source: RESERVATION_MANUAL_SOURCES.includes(host.source) && !['AGENCY', 'WALK_IN'].includes(host.source) ? host.source : 'UI' },
        guest,
        // Oda verilmişse oda-worker ayrı oda aramasın: aşağıda aynı odaya yerleşir.
        rooms: [{ roomTypeId: host.roomTypeId, adults: input.adults, children: input.children, boardType: host.boardType, packageId: null, requestId: input.requestId, roomId: host.roomId }],
        pricing: [{ nights: pricing.nights, total: pricing.total, offer: pricing.offer }],
        bookedOn: toIsoDay(businessDate),
        createdBy,
        groupId: host.groupId,
        manual: pricing.manual,
        agencySale: pricing.agencySale,
        profile: sharerProfile(host, pricing),
        shareId,
      });

      for (const change of pricing.changed) await repriceMember(tx, stage, hotelId, members.find((member) => member.id === change.id), change);
      await syncShareNights(tx, hotelId, shareId);
      if (host.roomId) await assignRoomInTransaction(tx, stage, hotelId, reservationId, host.roomId, { businessDate, reason: `${sharerName(host)} ile aynı oda` });
      await enrollGroupStays(tx, stage, { hotelId, groupId: host.groupId ?? null, reservationIds: [reservationId] });
      await recordShare(tx, stage, hotelId, host, { shareId, with: reservationId });
      return { outcome: 'CREATED', reservationId };
    });
  } catch (error) {
    if (isDuplicateRequest(error)) {
      const again = await findPriorOutcome(hotelId, input.requestId);
      if (again?.reservationId) return { outcome: 'EXISTING', reservation: await getReservation(hotelId, again.reservationId) };
    }
    rethrowPrismaError(error);
  }
  return { outcome: result.outcome, reservation: await getReservation(hotelId, result.reservationId) };
}

/**
 * Kart alanları ev sahibinden gelir. Ücreti oda arkadaşında kalan misafir "ücretsiz konaklama" sayılmaz (oda satılmıştır).
 * @param {any} host @param {{ agencySale: any, total: string }} pricing
 */
function sharerProfile(host, { agencySale }) {
  const agencyFields = agencySale
    ? { voucherNo: host.voucherNo ?? undefined, agencyReservationNo: host.agencyReservationNo ?? undefined, plannedPayment: host.plannedPayment === 'AGENCY' ? 'AGENCY' : undefined }
    : {};
  return newStayProfile({
    input: { marketSegment: isFreeSegment(host.marketSegment) ? undefined : host.marketSegment, ...agencyFields },
    source: agencySale ? 'AGENCY' : 'UI',
    agency: agencySale?.agency ?? null,
    isGroup: Boolean(host.groupId),
    manualTotal: null,
  });
}

/** Odadakinin bölünen fiyatını yazar: geceler ve toplam; folyo farkı `reservation.updated` ile işlenir. */
async function repriceMember(tx, stage, hotelId, member, { nights, total }) {
  const note = [member.priceNote, SHARE_PRICE_NOTES.EQUAL].filter((text, index, all) => text && all.indexOf(text) === index).join(' · ').slice(0, MAX_PRICE_NOTE_LENGTH);
  const updated = await tx.reservation.update({ where: { id: member.id }, data: { totalPrice: total, priceMode: 'MANUAL', priceNote: note }, select: RESERVATION_SELECT });
  await tx.reservationNight.deleteMany({ where: { reservationId: member.id, hotelId } });
  await writeNights(tx, hotelId, member.id, nights);
  await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: member.id, action: 'UPDATE', before: snapshot(member), after: snapshot(updated) });
  await stage('reservation.updated', { ...stayPayload(updated), changedFields: ['totalPrice', 'priceMode'] });
}

/** Paylaşımın kurulduğu / bozulduğu iz. @param {any} change `{ shareId, with }` ya da `{ shareId: null }` */
async function recordShare(tx, stage, hotelId, row, change) {
  await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: row.id, action: 'UPDATE', before: { shareId: row.shareId ?? null }, after: change });
  await stage('reservation.updated', { ...stayPayload(row), changedFields: ['shareId'] });
}

/**
 * Fiyat önizlemesi: yeni misafirin toplamı ve odadakilerin yeni toplamı. Yazmaz.
 * @param {string} hotelId @param {string} hostId @param {any} input `sharerPreviewSchema` çıktısı @param {{ canOverridePrice?: boolean }} [options]
 */
export async function previewSharer(hotelId, hostId, input, options = {}) {
  const context = await loadContext(hotelId);
  assertArrivalNotPast(input.checkIn, context.businessDate);
  // Acente ve promosyon okuması paylaşımlı kilit alır: yazmayan kısa bir transaction yeter.
  return prisma.$transaction(async (tx) => {
    const host = await tx.reservation.findFirst({ where: { id: hostId, hotelId }, select: HOST_SELECT });
    if (!host) throw new NotFoundError('Rezervasyon bulunamadı');
    await assertShareable(tx, hotelId, host, context.businessDate);
    const sharers = await liveSharers(tx, hotelId, host);
    assertRoomForOneMore(sharers);
    const members = [host, ...(await tx.reservation.findMany({ where: { hotelId, id: { in: sharers.map((row) => row.id) } }, select: HOST_SELECT }))];
    assertOverlap(input, members);
    const capacity = await shareCapacity(tx, hotelId, host);
    assertSharersFit([...members, input], capacity, capacity.label);
    const pricing = await planSharerPrice(tx, context, { hotelId, host, members, input, options });
    const changed = new Map(pricing.changed.map((row) => [row.id, row.total]));
    return {
      currency: host.currency,
      total: pricing.total,
      nights: pricing.nights.map((night) => ({ date: night.date, amount: night.amount })),
      members: members.map((member) => ({
        id: member.id,
        name: sharerName(member),
        before: toMoneyString(String(member.totalPrice)),
        after: changed.get(member.id) ?? toMoneyString(String(member.totalPrice)),
      })),
    };
  });
}

/**
 * İki açık rezervasyonu aynı odada birleştirir. İçeride olan varsa oda onundur; yoksa bu rezervasyonun odası (o da yoksa
 * öbürününki) ikisinin olur. Fiyatlar değişmez.
 *
 * @param {string} hotelId @param {string} reservationId @param {{ otherReservationId: string, expectedUpdatedAt: Date }} input
 */
export async function linkSharer(hotelId, reservationId, { otherReservationId, expectedUpdatedAt }) {
  if (otherReservationId === reservationId) throw new ValidationError('Rezervasyon kendisiyle oda paylaşamaz', { field: 'otherReservationId' });
  const { businessDate, typeById } = await loadContext(hotelId);
  try {
    await writeWithEvents(async (tx, stage) => {
      await lockWithSharers(tx, hotelId, [reservationId, otherReservationId]);
      const rows = await tx.reservation.findMany({ where: { hotelId, id: { in: [reservationId, otherReservationId] } }, select: RESERVATION_SELECT });
      const host = rows.find((row) => row.id === reservationId);
      const other = rows.find((row) => row.id === otherReservationId);
      if (!host || !other) throw new NotFoundError('Rezervasyon bulunamadı');
      if (host.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new StaleWriteError();
      await assertShareable(tx, hotelId, host, businessDate);
      await assertShareable(tx, hotelId, other, businessDate);
      if (host.guestId === other.guestId) throw new ConflictError('İki rezervasyon da aynı misafirin; oda arkadaşı başka biri olmalı.', 'SAME_GUEST');
      if (host.roomTypeId !== other.roomTypeId) {
        throw new ConflictError(`Oda tipleri farklı (${host.roomType.name} / ${other.roomType.name}). Önce birinin oda tipini değiştirin.`, 'ROOM_TYPE_MISMATCH');
      }
      if ((await liveSharers(tx, hotelId, other)).length > 0) {
        throw new ConflictError(`${sharerName(other)} zaten başka bir misafirle oda paylaşıyor. Önce o paylaşımdan ayırın.`, 'ALREADY_SHARING');
      }
      const sharers = await liveSharers(tx, hotelId, host);
      assertRoomForOneMore(sharers);
      const members = [host, ...sharers];
      assertOverlap(other, members);
      const inHouse = [...members, other].filter((row) => row.status === 'CHECKED_IN');
      if (new Set(inHouse.map((row) => row.roomId)).size > 1) {
        throw new ConflictError('İki misafir de ayrı odalarda içeride. Birini önce oda planından boşa çıkarmadan aynı odaya alınamaz: gelmemiş rezervasyonları birleştirin.', 'BOTH_IN_HOUSE');
      }
      await lockRoomTypes(tx, hotelId, [host.roomTypeId]);
      const roomId = inHouse[0]?.roomId ?? host.roomId ?? other.roomId;
      const capacity = await shareCapacity(tx, hotelId, { roomId, roomTypeId: host.roomTypeId });
      assertSharersFit([...members, other], capacity, capacity.label);

      const shareId = host.shareId ?? randomUUID();
      const oldShare = other.shareId;
      await tx.reservation.updateMany({ where: { hotelId, id: { in: [host.id, other.id] } }, data: { shareId } });
      // Öbürünün eski arkadaşı çıkmış ya da iptal olmuş: eski paylaşım kapanır.
      if (oldShare && oldShare !== shareId) await settleShare(tx, hotelId, oldShare, other.id);
      await syncShareNights(tx, hotelId, shareId);

      // Farklı tarihli iki konaklama tek odaya iner; boşalan oda satışa döner (yeni kapasite aşımı doğamaz).
      if (roomId) {
        const elsewhere = [...members, other].find((row) => row.roomId !== roomId);
        if (elsewhere) await assignRoomInTransaction(tx, stage, hotelId, elsewhere.id, roomId, { businessDate, reason: 'Oda paylaşımı' });
      }
      await recordShare(tx, stage, hotelId, host, { shareId, with: other.id });
      await recordShare(tx, stage, hotelId, other, { shareId, with: host.id });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/**
 * Misafiri oda paylaşımından ayırır: odası kalkar, geceleri yeniden kendi odasını sayar. İçerideki misafir ayrılırken bir
 * odaya taşınmak zorundadır: oda değişikliğinde "yalnız bu misafir" seçilir.
 *
 * @param {string} hotelId @param {string} reservationId @param {{ expectedUpdatedAt: Date }} input
 */
export async function leaveShare(hotelId, reservationId, { expectedUpdatedAt }) {
  const { businessDate, typeById } = await loadContext(hotelId);
  try {
    await writeWithEvents(async (tx, stage) => {
      const row = await lockForWrite(tx, hotelId, reservationId, expectedUpdatedAt);
      if (!row.shareId) throw new ConflictError('Bu rezervasyon oda paylaşmıyor.', 'NOT_SHARING');
      if (!INVENTORY_CONSUMING_STATUSES.includes(row.status)) {
        throw new ConflictError('Kapanmış rezervasyonun oda paylaşımı değiştirilemez.', 'INVALID_STATUS', { status: row.status });
      }
      const sharers = await liveSharers(tx, hotelId, row);
      const shared = sharers.length > 0;
      if (shared && row.status === 'CHECKED_IN') {
        throw new ConflictError('Misafir içeride: ayırmak için "Oda değiştir" ile başka odaya, yalnız bu misafiri taşıyın.', 'GUEST_IN_ROOM');
      }
      await lockRoomTypes(tx, hotelId, [row.roomTypeId]);
      const releaseRoom = shared && Boolean(row.roomId);
      if (shared) {
        const violations = await overbookingViolations(tx, hotelId, {
          roomTypeIds: [row.roomTypeId],
          from: new Date(Math.max(toUtcDayStart(row.checkIn), businessDate.getTime())),
          to: row.checkOut,
          apply: (reservations) => reservations.map((item) => (item.id === row.id ? { ...item, shareId: null, roomId: null } : item)),
          agencyId: row.agencyId ?? null,
          businessDate,
        });
        if (violations.length > 0) throw noAvailabilityError(violations, typeById);
      }
      await tx.reservation.update({ where: { id: row.id }, data: { shareId: null, ...(releaseRoom ? { roomId: null } : {}) }, select: { id: true } });
      await settleShare(tx, hotelId, row.shareId, row.id);
      if (releaseRoom) await stage('room.unassigned', { hotelId, reservationId: row.id, roomId: row.roomId, roomNumber: row.room?.number ?? '' });
      await recordShare(tx, stage, hotelId, row, { shareId: null, ...(releaseRoom ? { roomId: null } : {}) });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/**
 * Bu odaya alınabilecek açık rezervasyonlar: aynı oda tipi, çakışan tarih, başkasıyla paylaşmayan. Aynı gruptakiler önce.
 * @param {string} hotelId @param {string} reservationId @param {{ search?: string }} query
 */
export async function listShareCandidates(hotelId, reservationId, { search } = {}) {
  const host = await prisma.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, guestId: true, roomTypeId: true, checkIn: true, checkOut: true, groupId: true, shareId: true } });
  if (!host) throw new NotFoundError('Rezervasyon bulunamadı');
  const where = {
    hotelId,
    id: { not: host.id },
    guestId: { not: host.guestId },
    roomTypeId: host.roomTypeId,
    status: { in: [...INVENTORY_CONSUMING_STATUSES] },
    checkIn: { lt: host.checkOut },
    checkOut: { gt: host.checkIn },
    AND: [
      ...(host.shareId ? [{ OR: [{ shareId: null }, { shareId: { not: host.shareId } }] }] : []),
      ...searchTokens(search).map((token) => ({
        OR: [{ confirmationCode: containsText(token) }, { guest: { firstName: containsText(token) } }, { guest: { lastName: containsText(token) } }, { room: { number: containsText(token) } }],
      })),
    ],
  };
  const select = { ...SHARER_SELECT, room: { select: { number: true } }, group: { select: { name: true } } };
  const read = (extra, take) => prisma.reservation.findMany({ where: { ...where, ...extra }, select, orderBy: [{ checkIn: 'asc' }, { id: 'asc' }], take });
  const sameGroup = host.groupId ? await read({ groupId: host.groupId }, CANDIDATE_LIMIT + 1) : [];
  const others = sameGroup.length > CANDIDATE_LIMIT ? [] : await read(host.groupId ? { OR: [{ groupId: null }, { groupId: { not: host.groupId } }] } : {}, CANDIDATE_LIMIT + 1 - sameGroup.length);
  const rows = [...sameGroup, ...others];
  const taken = await sharingIds(hotelId, rows);
  return {
    items: rows.slice(0, CANDIDATE_LIMIT).filter((row) => !taken.has(row.id)).map((row) => ({ ...memberDto(row), groupName: row.group?.name ?? null })),
    hasMore: rows.length > CANDIDATE_LIMIT,
  };
}

/** Şu anda başkasıyla oda paylaşan rezervasyonlar. @param {string} hotelId @param {Array<{ id: string, shareId: string | null }>} rows */
async function sharingIds(hotelId, rows) {
  const shareIds = [...new Set(rows.map((row) => row.shareId).filter(Boolean))];
  if (shareIds.length === 0) return new Set();
  const groups = await prisma.reservation.groupBy({ by: ['shareId'], where: { hotelId, shareId: { in: shareIds }, status: { in: [...INVENTORY_CONSUMING_STATUSES] } }, _count: { _all: true } });
  const busy = new Set(groups.filter((group) => group._count._all > 1).map((group) => group.shareId));
  return new Set(rows.filter((row) => busy.has(row.shareId)).map((row) => row.id));
}

/** @param {any} row `SHARER_SELECT` + oda numarası */
const memberDto = (row) => ({
  id: row.id,
  confirmationCode: row.confirmationCode,
  status: row.status,
  guestName: sharerName(row),
  checkIn: toIsoDay(row.checkIn),
  checkOut: toIsoDay(row.checkOut),
  adults: row.adults,
  children: row.children,
  roomNumber: row.room?.number ?? null,
});

/**
 * Rezervasyon ekranındaki oda arkadaşları; çıkmış ve iptal etmiş olanlar da (fiyat bölünmüşken arkadaşı iptal eden misafirin
 * fiyatına bakılmalı).
 * @param {string} hotelId @param {string} reservationId
 */
export async function getRoomShare(hotelId, reservationId) {
  const row = await prisma.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, shareId: true } });
  if (!row) throw new NotFoundError('Rezervasyon bulunamadı');
  if (!row.shareId) return { members: [], lostRoommate: false };
  const members = await prisma.reservation.findMany({
    where: { hotelId, shareId: row.shareId, id: { not: row.id } },
    select: { ...SHARER_SELECT, room: { select: { number: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: MEMBER_LIMIT,
  });
  const isOpen = (member) => INVENTORY_CONSUMING_STATUSES.includes(member.status);
  return {
    members: members.map(memberDto),
    // Arkadaşı iptal eden / gelmeyen misafir odada tek kaldı: bölünmüş fiyat gözden geçirilmeli.
    lostRoommate: !members.some(isOpen) && members.some((member) => ['CANCELLED', 'NO_SHOW'].includes(member.status)),
  };
}
