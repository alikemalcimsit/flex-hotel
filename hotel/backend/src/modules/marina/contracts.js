import { currentActor } from '@hotelos/core';
import {
  MARINA_CONTRACT_FILTERS,
  MARINA_CONTRACT_KIND_LABELS,
  boatFitProblems,
  createReservationSchema,
  marinaBilledLength,
  marinaContractPeriod,
  marinaContractState,
  marinaContractTotal,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { decodeCursor, encodeCursor, olderThan } from '../../lib/cursor.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { createReservation } from '../reservations/service.js';
import { overlapsDays } from '../../lib/vertical.js';
import { lockBoat } from './boats.js';
import { LIVE_STATUSES, assertMarina, businessToday, dayDate, fullName, isoOfDate, loadMarinaSettings, meters, money, prisma, stageMarinaChange } from './shared.js';

/**
 * Bağlama sözleşmesi (modül 67) = teknenin bir bağlama yerine günlük / aylık / sezonluk bağlanması. Çekirdeğin
 * rezervasyonu açılır (bağlama yeri oda olarak atanır, sahip misafirdir, elle fiyat = tarife tutarı − indirim, gecelere
 * dağılır; "bağlandı / ayrıldı / iptal", ödeme ve folyo ön büroda) ve AYNI transaction'da sözleşme yazılır
 * (`createReservation` `onCreated` kancası).
 *
 * Fiyat: metre fiyatı × faturalanan boy (tekne boyu yukarı yuvarlanır, tarifenin en küçük boyundan az değil) × birim
 * (gün / ay / sezon). Sözleşme anının metre fiyatı, boyu ve tutarı sözleşmeye yazılır.
 *
 * Kurallar: tarife etkin, bağlama sınıfı tarifeye uygun; tekne yere sığar (boy, en, su çekimi — kilit altında yeniden
 * denetlenir); teknenin aynı tarihlerde süren başka sözleşmesi yok (tekne satırı kilitli); indirim yetkili ve gerekçeli,
 * tutarı aşamaz. Yer doluysa / arızadaysa çekirdeğin oda kuralı reddeder (`ROOM_NOT_FREE`).
 */

const SEASON = (tariff) => (tariff.seasonStart && tariff.seasonEnd ? { start: isoOfDate(tariff.seasonStart), end: isoOfDate(tariff.seasonEnd) } : null);
const size = (boat) => ({ length: meters(boat.length), beam: meters(boat.beam), draft: meters(boat.draft) });
const limits = (berth) => ({ maxLength: meters(berth.maxLength), maxBeam: meters(berth.maxBeam), maxDraft: meters(berth.maxDraft) });

/** Kuruş farkı (iki ondalıklı metinler). */
const minus = (a, b) => ((Math.round(Number(a) * 100) - Math.round(Number(b) * 100)) / 100).toFixed(2);

/**
 * Tarife + tekne + tarihler → dönem, faturalanan boy, tutar. Hatalı girdi 422.
 * @param {{ tariff: any, boat: any, settings: any, startDate: string, endDate?: string | null, months?: number | null, today: string }} input
 */
function quote({ tariff, boat, settings, startDate, endDate, months, today }) {
  const season = SEASON(tariff);
  if (tariff.kind === 'DAILY' && !endDate) throw new ValidationError('Günlük sözleşmede ayrılış gününü girin', { field: 'endDate' });
  if (tariff.kind === 'SEASONAL' && startDate >= season.end) throw new ValidationError(`Sezon ${season.end} günü bitiyor; başlangıç sezon içinde olmalı`, { field: 'startDate' });
  const period = marinaContractPeriod({ kind: tariff.kind, startDate, endDate, months: months ?? 1, season });
  if (period.startDate < today) throw new ValidationError('Sözleşme bugünden önce başlayamaz', { field: 'startDate' });
  if (period.nights < 1) throw new ValidationError('Sözleşme en az bir gece olmalı', { field: 'endDate' });
  const billedLength = marinaBilledLength(meters(boat.length), { rounding: settings.lengthRounding, minLength: meters(tariff.minLength) });
  const { total, suggestedProRata } = marinaContractTotal({
    kind: tariff.kind,
    ratePerMeter: money(tariff.ratePerMeter),
    billedLength,
    units: period.units,
    season,
    startDate: period.startDate,
  });
  return { period, billedLength, total, suggestedProRata };
}

async function loadQuoteInputs(hotelId, { boatId, tariffId }) {
  const [boat, tariff, settings, today] = await Promise.all([
    prisma.marinaBoat.findFirst({ where: { id: boatId, hotelId }, include: { owner: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.marinaTariff.findFirst({ where: { id: tariffId, hotelId } }),
    loadMarinaSettings(prisma, hotelId),
    businessToday(hotelId),
  ]);
  if (!boat) throw new NotFoundError('Tekne bulunamadı');
  if (!tariff) throw new NotFoundError('Tarife bulunamadı');
  if (!tariff.active) throw new ConflictError(`"${tariff.name}" tarifesi pasif; etkin bir tarife seçin`, 'TARIFF_INACTIVE');
  return { boat, tariff, settings, today };
}

/**
 * Sözleşme formu: tekneye uygun (boy / en / su çekimi), tarifenin sınıfında, tarihlerde boş ve arızada olmayan
 * bağlama yerleri — en küçük uygun yer önce (büyük yerler büyük teknelere kalsın). Teklif (dönem, boy, tutar) da döner.
 * @param {string} hotelId @param {any} query `marinaBerthOptionsQuerySchema` çıktısı
 */
export async function listBerthOptions(hotelId, { boatId, tariffId, startDate, endDate, months, pierId, limit }) {
  const hotel = await assertMarina(hotelId);
  const { boat, tariff, settings, today } = await loadQuoteInputs(hotelId, { boatId, tariffId });
  const offer = quote({ tariff, boat, settings, startDate, endDate, months, today });
  const from = dayDate(offer.period.startDate);
  const to = dayDate(offer.period.endDate);
  const and = [
    { hotelId },
    { room: { deletedAt: null } },
    { maxLength: { gte: meters(boat.length) } },
    { maxBeam: { gte: meters(boat.beam) } },
    // İlişki süzgecinde silinmiş satırlar elle dışarıda (üst düzey süzgeç ilişkiye uygulanmaz).
    { room: { reservations: { none: { deletedAt: null, status: { in: [...LIVE_STATUSES] }, ...overlapsDays(offer.period.startDate, offer.period.endDate) } } } },
    { room: { blocks: { none: { deletedAt: null, startDate: { lt: to }, OR: [{ endDate: null }, { endDate: { gt: from } }] } } } },
  ];
  if (boat.draft) and.push({ OR: [{ maxDraft: null }, { maxDraft: { gte: meters(boat.draft) } }] });
  if (tariff.roomTypeId) and.push({ room: { roomTypeId: tariff.roomTypeId } });
  if (pierId) and.push({ pierId });
  const rows = await prisma.marinaBerth.findMany({
    where: { AND: and },
    select: {
      roomId: true,
      maxLength: true,
      maxBeam: true,
      maxDraft: true,
      powerAmps: true,
      hasWater: true,
      pier: { select: { code: true, name: true } },
      room: { select: { number: true, roomTypeId: true, roomType: { select: { name: true } } } },
    },
    orderBy: [{ maxLength: 'asc' }, { maxBeam: 'asc' }, { sortKey: 'asc' }],
    take: limit,
  });
  return {
    period: offer.period,
    billedLength: offer.billedLength,
    ratePerMeter: money(tariff.ratePerMeter),
    total: offer.total,
    suggestedProRata: offer.suggestedProRata,
    currency: hotel.currency,
    items: rows.map((row) => ({
      berthId: row.roomId,
      number: row.room.number,
      pierCode: row.pier.code,
      pierName: row.pier.name,
      roomTypeId: row.room.roomTypeId,
      roomTypeName: row.room.roomType.name,
      maxLength: meters(row.maxLength),
      maxBeam: meters(row.maxBeam),
      maxDraft: meters(row.maxDraft),
      powerAmps: row.powerAmps,
      hasWater: row.hasWater,
      spareLength: minus(meters(row.maxLength), meters(boat.length)),
    })),
  };
}

/**
 * Sözleşmeyi açar.
 * @param {string} hotelId @param {any} input `marinaContractCreateSchema` çıktısı
 * @param {{ canDiscount: boolean }} options indirim yetkisi (`marina.manage`)
 */
export async function createContract(hotelId, input, { canDiscount }) {
  await assertMarina(hotelId);
  const prior = await prisma.marinaContract.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true } });
  if (prior) return getContract(hotelId, prior.id);

  const { boat, tariff, settings, today } = await loadQuoteInputs(hotelId, input);
  const berth = await prisma.marinaBerth.findFirst({
    where: { roomId: input.berthId, hotelId, room: { deletedAt: null } },
    select: { roomId: true, maxLength: true, maxBeam: true, maxDraft: true, room: { select: { number: true, roomTypeId: true } } },
  });
  if (!berth) throw new NotFoundError('Bağlama yeri bulunamadı');
  if (tariff.roomTypeId && tariff.roomTypeId !== berth.room.roomTypeId) {
    throw new ValidationError(`"${tariff.name}" tarifesi bu bağlama yerinin sınıfı için değil`, { field: 'tariffId' });
  }
  const problems = boatFitProblems(size(boat), limits(berth));
  if (problems.length > 0) throw new ValidationError(`${boat.name} ${berth.room.number} yerine sığmıyor: ${problems.join(', ')}`, { field: 'berthId' });

  const offer = quote({ tariff, boat, settings, startDate: input.startDate, endDate: input.endDate, months: input.months, today });
  const discount = input.discountAmount ?? '0';
  if (Number(discount) > 0 && !canDiscount) throw new ForbiddenError('İndirim için marina yönetimi yetkisi gerekir');
  if (Number(discount) > Number(offer.total)) throw new ValidationError('İndirim tutarı aşamaz', { field: 'discountAmount' });
  const finalTotal = minus(offer.total, discount);
  const kindLabel = MARINA_CONTRACT_KIND_LABELS[tariff.kind];
  const priceNote = `${kindLabel} bağlama: ${money(tariff.ratePerMeter)} × ${offer.billedLength} m × ${offer.period.units}${Number(discount) > 0 ? ` − indirim (${input.discountReason})` : ''}`;

  const reservationInput = createReservationSchema.parse({
    guestId: boat.ownerGuestId,
    roomTypeId: berth.room.roomTypeId,
    adults: 1,
    children: 0,
    boardType: 'RO',
    checkIn: offer.period.startDate,
    checkOut: offer.period.endDate,
    status: 'CONFIRMED',
    source: 'UI',
    notes: `Bağlama sözleşmesi (${kindLabel}): ${boat.name}${input.notes ? ` — ${input.notes}` : ''}`.slice(0, 1000),
    requestId: input.requestId,
    roomId: berth.roomId,
    manualTotal: finalTotal,
    marketSegment: 'LONG_STAY',
    priceNote: priceNote.slice(0, 200),
  });

  const actor = currentActor();
  const result = await createReservation(hotelId, reservationInput, {
    canOverridePrice: true,
    approvalAllowed: false,
    assignReason: 'Bağlama sözleşmesi',
    onCreated: async (tx, stage, reservationId) => {
      // Tekne kilitli: aynı tekneye eşzamanlı iki sözleşme açılamaz, kartın ölçüsü bu arada değişemez.
      await lockBoat(tx, hotelId, boat.id);
      const [lockedBoat, lockedBerth] = await Promise.all([
        tx.marinaBoat.findFirst({ where: { id: boat.id, hotelId }, select: { name: true, length: true, beam: true, draft: true } }),
        tx.marinaBerth.findFirst({ where: { roomId: berth.roomId, hotelId }, select: { maxLength: true, maxBeam: true, maxDraft: true } }),
      ]);
      const stillFits = boatFitProblems(size(lockedBoat), limits(lockedBerth));
      if (stillFits.length > 0) throw new ConflictError(`${lockedBoat.name} ${berth.room.number} yerine artık sığmıyor: ${stillFits.join(', ')}`, 'BOAT_DOES_NOT_FIT');
      const clash = await tx.marinaContract.findFirst({
        where: {
          hotelId,
          boatId: boat.id,
          reservationId: { not: reservationId },
          reservation: { deletedAt: null, status: { in: [...LIVE_STATUSES] }, ...overlapsDays(offer.period.startDate, offer.period.endDate) },
        },
        select: { reservation: { select: { checkIn: true, checkOut: true, room: { select: { number: true } } } } },
      });
      if (clash) {
        const where = clash.reservation.room?.number ?? 'yeri atanmamış';
        throw new ConflictError(`${lockedBoat.name} bu tarihlerde zaten sözleşmeli (${where}, ${isoOfDate(clash.reservation.checkIn)} – ${isoOfDate(clash.reservation.checkOut)}).`, 'BOAT_ALREADY_CONTRACTED');
      }
      const contract = await tx.marinaContract.create({
        data: {
          hotelId,
          boatId: boat.id,
          reservationId,
          tariffId: tariff.id,
          kind: tariff.kind,
          ratePerMeter: money(tariff.ratePerMeter),
          billedLength: offer.billedLength,
          units: offer.period.units,
          listTotal: offer.total,
          discountAmount: discount,
          discountReason: Number(discount) > 0 ? input.discountReason : null,
          requestId: input.requestId,
          notes: input.notes ?? null,
          createdBy: actor,
        },
      });
      await recordAudit(tx, {
        hotelId,
        entity: 'MarinaContract',
        entityId: contract.id,
        action: 'CREATE',
        after: {
          boat: lockedBoat.name,
          owner: fullName(boat.owner),
          berth: berth.room.number,
          tariff: tariff.name,
          kind: tariff.kind,
          start: offer.period.startDate,
          end: offer.period.endDate,
          units: offer.period.units,
          ratePerMeter: money(tariff.ratePerMeter),
          billedLength: offer.billedLength,
          listTotal: offer.total,
          discount,
          discountReason: input.discountReason ?? null,
        },
      });
      await stageMarinaChange(stage, hotelId, 'CONTRACT', contract.id);
    },
  });
  if (!result.reservationId) throw new ConflictError('Sözleşme açılamadı', 'NOT_CREATED');
  const contract = await prisma.marinaContract.findFirst({ where: { hotelId, reservationId: result.reservationId }, select: { id: true } });
  if (!contract) throw new ConflictError('Bu istek kimliğiyle marina dışı bir rezervasyon açılmış; formu yenileyip tekrar deneyin', 'REQUEST_ID_IN_USE');
  return getContract(hotelId, contract.id);
}

const LIST_SELECT = {
  id: true,
  kind: true,
  billedLength: true,
  createdAt: true,
  boat: { select: { id: true, name: true, length: true, owner: { select: { firstName: true, lastName: true } } } },
  tariff: { select: { name: true } },
  reservation: { select: { id: true, status: true, checkIn: true, checkOut: true, totalPrice: true, room: { select: { id: true, number: true } }, folios: { where: { deletedAt: null, status: { not: 'TRANSFERRED' } }, select: { balance: true } } } },
};

/** @param {any} row */
function toListItem(row) {
  return {
    id: row.id,
    kind: row.kind,
    reservationId: row.reservation.id,
    state: marinaContractState(row.reservation.status),
    boatId: row.boat.id,
    boatName: row.boat.name,
    boatLength: meters(row.boat.length),
    ownerName: fullName(row.boat.owner),
    berthId: row.reservation.room?.id ?? null,
    berth: row.reservation.room?.number ?? null,
    tariffName: row.tariff.name,
    startDate: isoOfDate(row.reservation.checkIn),
    endDate: isoOfDate(row.reservation.checkOut),
    billedLength: meters(row.billedLength),
    total: money(row.reservation.totalPrice),
    balance: money(row.reservation.folios.reduce((sum, folio) => sum + Math.round(Number(folio.balance) * 100), 0) / 100),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Sözleşmeler (en yeni önce).
 * @param {string} hotelId @param {{ filter: string, kind?: string, pierId?: string, search?: string, cursor?: string, limit: number }} query
 */
export async function listContracts(hotelId, { filter, kind, pierId, search, cursor, limit }) {
  await assertMarina(hotelId);
  const after = decodeCursor(cursor);
  if (cursor && !after) throw new ValidationError('Sayfa imleci geçersiz', { field: 'cursor' });
  const and = [{ hotelId }, { reservation: { deletedAt: null } }];
  if (filter !== 'ALL') and.push({ reservation: { status: { in: [...MARINA_CONTRACT_FILTERS[filter]] } } });
  if (kind) and.push({ kind });
  if (pierId) and.push({ reservation: { room: { marinaBerth: { pierId } } } });
  if (search) {
    for (const word of search.split(/\s+/).filter(Boolean).slice(0, 3)) {
      and.push({
        OR: [
          { boat: { name: { contains: word, mode: 'insensitive' } } },
          { boat: { owner: { firstName: { contains: word, mode: 'insensitive' } } } },
          { boat: { owner: { lastName: { contains: word, mode: 'insensitive' } } } },
          { reservation: { room: { number: { startsWith: word.toUpperCase() } } } },
        ],
      });
    }
  }
  if (after) and.push(olderThan('createdAt', after));
  const rows = await prisma.marinaContract.findMany({ where: { AND: and }, select: LIST_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1 });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map(toListItem), nextCursor: rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null };
}

/**
 * Sözleşme ayrıntısı: tekne, yer, fiyat dökümü, folyolar, son sayaç okumaları ve kara hizmetleri.
 * @param {string} hotelId @param {string} contractId
 */
export async function getContract(hotelId, contractId) {
  const hotel = await assertMarina(hotelId);
  const row = await prisma.marinaContract.findFirst({
    where: { id: contractId, hotelId },
    select: {
      ...LIST_SELECT,
      ratePerMeter: true,
      units: true,
      listTotal: true,
      discountAmount: true,
      discountReason: true,
      notes: true,
      createdBy: true,
      updatedAt: true,
      boat: { select: { id: true, name: true, type: true, length: true, beam: true, draft: true, flag: true, owner: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } } } },
      tariff: { select: { id: true, name: true, seasonStart: true, seasonEnd: true } },
      reservation: {
        select: {
          id: true,
          status: true,
          checkIn: true,
          checkOut: true,
          totalPrice: true,
          confirmationCode: true,
          room: { select: { id: true, number: true } },
          folios: { where: { deletedAt: null, status: { not: 'TRANSFERRED' } }, select: { id: true, window: true, status: true, balance: true, chargesTotal: true, paymentsTotal: true } },
        },
      },
      readings: { orderBy: [{ readAt: 'desc' }], take: 12, select: { id: true, kind: true, value: true, consumption: true, unitPrice: true, amount: true, readAt: true } },
      orders: { orderBy: [{ plannedFor: 'desc' }], take: 12, select: { id: true, status: true, plannedFor: true, quantity: true, amount: true, service: { select: { name: true } } } },
    },
  });
  if (!row) throw new NotFoundError('Sözleşme bulunamadı');
  const reservation = row.reservation;
  return {
    ...toListItem({ ...row, boat: { ...row.boat }, tariff: row.tariff }),
    confirmationCode: reservation.confirmationCode ?? null,
    reservationStatus: reservation.status,
    boat: { id: row.boat.id, name: row.boat.name, type: row.boat.type, length: meters(row.boat.length), beam: meters(row.boat.beam), draft: meters(row.boat.draft), flag: row.boat.flag },
    owner: { id: row.boat.owner.id, name: fullName(row.boat.owner), phone: row.boat.owner.phone, email: row.boat.owner.email },
    tariff: { id: row.tariff.id, name: row.tariff.name, seasonStart: row.tariff.seasonStart ? isoOfDate(row.tariff.seasonStart) : null, seasonEnd: row.tariff.seasonEnd ? isoOfDate(row.tariff.seasonEnd) : null },
    ratePerMeter: money(row.ratePerMeter),
    units: row.units,
    listTotal: money(row.listTotal),
    discount: money(row.discountAmount),
    discountReason: row.discountReason,
    notes: row.notes,
    createdBy: row.createdBy,
    folios: reservation.folios.map((folio) => ({ id: folio.id, window: folio.window, status: folio.status, balance: money(folio.balance), charges: money(folio.chargesTotal), payments: money(folio.paymentsTotal) })),
    readings: row.readings.map((reading) => ({
      id: reading.id,
      kind: reading.kind,
      value: money(reading.value),
      consumption: money(reading.consumption),
      unitPrice: reading.unitPrice.toFixed(4),
      amount: money(reading.amount),
      readAt: reading.readAt.toISOString(),
    })),
    orders: row.orders.map((order) => ({ id: order.id, status: order.status, serviceName: order.service.name, plannedFor: isoOfDate(order.plannedFor), quantity: money(order.quantity), amount: money(order.amount) })),
    currency: hotel.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}
