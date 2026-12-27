import { Prisma } from '@prisma/client';
import { addDays, currentActor, isZero, toDecimal, toIsoDay, toMoneyString, toUtcDayStart } from '@hotelos/core';
import {
  HOUSEKEEPING_STATUS_LABELS,
  PERMISSIONS,
  RESERVATION_COUNT_CAP,
  maskIdNumber,
  reservationActionError,
  utcToZonedWallTime,
} from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { bulkItemFailure, ConflictError, ForbiddenError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { LIVE_SCOPES, liveVersion } from '../../lib/live-version.js';
import { lockRooms, lockRoomTypes } from '../../lib/locks.js';
import { identityReadFields } from '../../lib/id-read.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { createReadCache } from '../../lib/read-cache.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { GUEST_STANDING_SELECT, guestStandingReader } from '../guests/standing.js';
import { guestFullName } from '../reservations/guests.js';
import { STAY_PROFILE_SELECT, stayProfileDto } from '../reservations/profile.js';
import { assertNothingToRead, getReservationAttention } from '../reservations/alerts.js';
import { sameGuestName } from '../reservations/rules.js';
import { getReservation, reservationSearchConditions } from '../reservations/service.js';
import { assignRoomInTransaction, roomConflictForStay } from '../rooms/service.js';
import { liveSharers, lockWithSharers, settleShare, sharerNamesReader, syncShareNights } from '../rooms/share.js';
import { pendingStayCharges } from '../folios/service.js';
import { reevaluateStay } from '../promotions/rules.js';
import { stayPaymentStatus } from '../payments/service.js';
import { openLaundryForStay } from '../extras/laundry.js';
import { lostItemsForCheckOut } from '../lost-items/service.js';
import { getHotelSettings } from '../settings/service.js';
import { assertKbsFields, loadKbsSettings } from '../kbs/shared.js';
import { hasFolioActivity, lockStayFolios, stayBalances } from './folio.js';
import {
  amountDue,
  departurePlan,
  earlyCheckInCharge,
  hotelClock,
  hotelDayRange,
  identityShortfall,
  lateCheckOutCharge,
  priceAfterRelease,
  roomReadiness,
  sameAmount,
} from './rules.js';

/**
 * Ön büro: check-in / check-out (modül 6).
 *
 * ### Tek tık, ama güvenli
 *
 * Giriş ve çıkış tek işlemdir; kontroller aynı transaction'da, kilitler
 * modül 4'ün sırasıyla (rezervasyon → oda tipi → oda) alınır:
 * - **Giriş:** oda verilmemişse aynı işlemde verilir; odada hâlâ başka misafir
 *   varsa, oda arızalıysa ya da bu gecelerde başkasınaysa giriş olmaz; kirliyse
 *   personel onaylar. Kimlik (KBS) zorunlu, otel politikası isterse bütün
 *   yetişkinlerinki. Erken giriş ücreti otel saatine göre hesaplanır.
 * - **Çıkış:** tarihinden önce ayrılışta kalan geceler envantere ve fiyattan
 *   düşer (personel onayıyla). Geç çıkış ücreti hesaplanır. Folyo bakiyesi
 *   kapanmamışsa çıkış olmaz; yetkili gerekçeyle "bakiyeyle çıkış" yapabilir,
 *   yönetime uyarı düşer.
 *
 * Aynı konaklamaya aynı anda gelen iki giriş (iki resepsiyonist) rezervasyon
 * kilidinde sıraya girer; ikincisi "zaten giriş yapmış" alır. Aynı odaya iki
 * ayrı misafirin girişi oda kilidinde sıraya girer; ikincisi "odada misafir var" alır.
 *
 * ### Oda durumu
 *
 * Odanın doluluğunu bu servis yazmaz: `guest.checked_in` / `guest.checked_out`
 * (ve geri alma olayları) room-worker'a gider; doluluğun tek yazıcısı odur
 * (bkz. modül 3). Aktör kapalıysa iş manuel göreve düşer.
 *
 * ### Ücret ve bakiye
 *
 * Erken giriş / geç çıkış ücreti rezervasyona yazılır ve olay gövdesinde
 * taşınır; folyoya kalem olarak işlenmesi folyo modülünün (15) işidir. Bakiye
 * folyo tablolarından okunur (`folio.js`). Çıkışta ödenecek = folyo bakiyesi +
 * çıkışta işlenecek tutarlar (kalan oda geceleri, geç çıkış ücreti —
 * vergileriyle, `pendingStayCharges`); yönlendirmeyle başka konaklamanın
 * folyosuna (ör. grup hesabı) düşecek tutar misafirin borcuna yazılmaz.
 *
 * ### Geri alma
 *
 * Yanlış giriş ya da çıkış yalnızca aynı gün (otelin günü) geri alınır; sonra
 * yapılacak düzeltme rezervasyon düzenlemesiyle olur. Girişin geri alınması
 * folyoda hareket varsa engellenir.
 *
 * ### Kişisel veri
 *
 * Kimlik numarası listelerde ve denetim izinde maskelidir; tamamı yalnızca
 * giriş formunun önizlemesinde (giriş yetkisiyle) döner.
 */

/**
 * "Konaklama bu geceyi kapsıyor" — gün düzeyinde: giriş günü ≤ bugün < çıkış
 * günü. Tarihler saat taşıyabilir (veritabanı kısıtları da `date_trunc` ile gün
 * karşılaştırır; ör. demo verisi 11:00); gece yarısıyla doğrudan karşılaştırmak
 * bugün 11:00'de girecek misafiri "gelecek" saymaz, bugün 11:00'de çıkacak
 * olanı içeride sayardı. Gün sınırlarıyla yazılır: index'ten okunur.
 *
 * @param {Date} businessDate
 * @returns {[{ checkIn: { lt: Date } }, { checkOut: { gte: Date } }]}
 */
function stayCoversNight(businessDate) {
  const tomorrow = addDays(businessDate, 1);
  return [{ checkIn: { lt: tomorrow } }, { checkOut: { gte: tomorrow } }];
}

/** Özet sayılar önbelleği (sekme rozetleri sık sorar). */
const SUMMARY_TTL_MS = 10_000;
const summaryCache = createReadCache({ ttlMs: SUMMARY_TTL_MS, maxEntries: 2000 });

const NOT_READY_STATUSES = new Set(['DIRTY', 'CLEANING']);

const STAY_SELECT = Object.freeze({
  id: true,
  hotelId: true,
  confirmationCode: true,
  status: true,
  guestId: true,
  roomTypeId: true,
  roomId: true,
  roomSince: true,
  shareId: true,
  checkIn: true,
  checkOut: true,
  adults: true,
  children: true,
  boardType: true,
  totalPrice: true,
  currency: true,
  priceMode: true,
  notes: true,
  confirmedAt: true,
  checkedInAt: true,
  checkedInBy: true,
  checkedOutAt: true,
  checkedOutBy: true,
  earlyCheckInFee: true,
  lateCheckOutFee: true,
  vehiclePlate: true,
  depositMethod: true,
  depositAmount: true,
  depositReference: true,
  checkoutOpenBalance: true,
  openBalanceReason: true,
  // Promosyon (modül 31): erken çıkışta şart yeniden denetlenir.
  source: true,
  promotionId: true,
  promotionTerms: true,
  discountTotal: true,
  promotion: { select: { name: true } },
  updatedAt: true,
  // Rezervasyon kartı (paket A).
  ...STAY_PROFILE_SELECT,
  agency: { select: { id: true, name: true } },
  guest: {
    select: {
      ...GUEST_STANDING_SELECT,
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      nationality: true,
      idType: true,
      idNumber: true,
      birthDate: true,
      idReadAt: true,
      idReadVia: true,
      gender: true,
      birthPlace: true,
      fatherName: true,
      motherName: true,
    },
  },
  roomType: { select: { id: true, code: true, name: true } },
  room: { select: { id: true, number: true, housekeepingStatus: true } },
  group: { select: { id: true, code: true, name: true } },
  _count: { select: { reservationGuests: { where: { isPrimary: false } }, alerts: { where: { closedAt: null } } } },
});

const NIGHTS = Object.freeze({ select: { date: true, amount: true, discount: true }, orderBy: { date: 'asc' } });

/** Prisma Decimal → "1234.50". */
const money = (value) => (value === null || value === undefined ? null : toMoneyString(String(value)));
const iso = (value) => (value ? value.toISOString() : null);
/** @param {Date | string} value */
const dotted = (value) => {
  const [year, month, day] = toIsoDay(value).split('-');
  return `${day}.${month}.${year}`;
};
/** @param {string} amount @param {string} currency */
const priced = (amount, currency) => `${toDecimal(amount).abs().toFixed(2)} ${currency}`;

const hasIdentity = (guest) => Boolean(guest?.idType && guest?.idNumber && guest?.nationality);

/* ══════════════════ Ortak ══════════════════ */

/**
 * Otel ayarı, iş günü ve otelin saati.
 * @param {string} hotelId
 * @param {Date} now
 */
async function loadClock(hotelId, now) {
  const [hotel, businessDate] = await Promise.all([getHotelSettings(hotelId), getBusinessDate(hotelId, now)]);
  return { hotel, businessDate, clock: hotelClock(hotel.timezone, now) };
}

/** @param {{ earlyCheckInFeeMode: string, earlyCheckInFeeValue: string }} hotel */
const earlyPolicy = (hotel) => ({ mode: hotel.earlyCheckInFeeMode, value: hotel.earlyCheckInFeeValue });
/** @param {{ lateCheckOutFeeMode: string, lateCheckOutFeeValue: string }} hotel */
const latePolicy = (hotel) => ({ mode: hotel.lateCheckOutFeeMode, value: hotel.lateCheckOutFeeValue });

/**
 * Rezervasyonu kilitler (oda arkadaşlarıyla birlikte, paket C), sürümünü denetler ve gecelerle okur.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {Date | undefined} expectedUpdatedAt
 */
async function lockStay(tx, hotelId, reservationId, expectedUpdatedAt) {
  await lockWithSharers(tx, hotelId, reservationId);
  const row = await readStay(tx, hotelId, reservationId);
  if (expectedUpdatedAt && row.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new StaleWriteError();
  return row;
}

/**
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} client
 * @param {string} hotelId
 * @param {string} reservationId
 */
async function readStay(client, hotelId, reservationId) {
  const row = await client.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: { ...STAY_SELECT, nights: NIGHTS },
  });
  if (!row) throw new NotFoundError('Rezervasyon bulunamadı');
  return row;
}

/**
 * @param {'checkIn' | 'checkOut'} action
 * @param {object} row
 * @param {Date} businessDate
 */
function assertStayAction(action, row, businessDate) {
  const reason = reservationActionError(action, row, businessDate);
  if (reason) throw new ConflictError(reason, 'INVALID_STATUS', { status: row.status });
}

/** @param {Array<{ date: Date, amount: unknown, discount?: unknown }>} nights */
const nightRows = (nights) =>
  nights.map((night) => ({ date: toIsoDay(night.date), amount: money(night.amount), discount: money(night.discount ?? 0) }));

/**
 * Gecenin liste fiyatı (promosyon indirimi öncesi). Erken giriş / geç çıkış ücreti
 * "gecenin yüzdesi"yse buna bakar: bedava gece ("X kal Y öde") ücreti sıfırlamaz,
 * indirim konaklamanın kendisine verilmiştir (modül 31).
 * @param {{ amount: unknown, discount?: unknown } | undefined} night
 */
const listedAmount = (night) => (night ? toMoneyString(toDecimal(String(night.amount)).plus(toDecimal(String(night.discount ?? 0)))) : null);

/**
 * Erken ayrılışta kalan geceler ve tutar. Promosyonlu konaklamada kopyadaki
 * koşullar kalan gecelerle yeniden denetlenir (modül 31 kararı: kısalınca şart
 * bozulursa indirim geri alınır); fark folyoya düzeltme olarak işlenir.
 *
 * @param {any} stay
 * @param {ReturnType<typeof nightRows>} nights
 * @param {string[]} releasedNights
 */
function departurePricing(stay, nights, releasedNights) {
  const price = priceAfterRelease(nights, releasedNights);
  const kept = nights.filter((night) => !releasedNights.includes(night.date));
  if (!stay.promotionTerms || releasedNights.length === 0) return { price, kept, promotion: null };
  const repriced = reevaluateStay({
    terms: stay.promotionTerms,
    checkIn: toIsoDay(stay.checkIn),
    roomTypeId: stay.roomTypeId,
    boardType: stay.boardType,
    source: stay.source,
    nights: kept,
  });
  return {
    price: { total: repriced.total, released: price.released },
    kept: repriced.nights,
    promotion: {
      name: stay.promotion?.name ?? stay.promotionTerms.name,
      kept: repriced.kept,
      discountBefore: money(stay.discountTotal),
      discountAfter: repriced.discountTotal,
      message: repriced.kept
        ? null
        : `"${stay.promotion?.name ?? stay.promotionTerms.name}" promosyonunun şartı kalan gecelerle tutmuyor (${repriced.issue?.message}); indirim kalkar`,
    },
  };
}

/** Olay gövdesi: kimlik ve envanter etkisi. */
const stayPayload = (row) => ({
  hotelId: row.hotelId,
  reservationId: row.id,
  roomTypeId: row.roomTypeId,
  checkIn: row.checkIn,
  checkOut: row.checkOut,
});

/**
 * Denetim izine yazılan alanlar. Kimlik numarası maskelidir (KVKK); teminat
 * referansı yazılır (kart numarası şemada reddedilir).
 */
function stayAudit(row) {
  return {
    status: row.status,
    roomId: row.roomId,
    checkIn: toIsoDay(row.checkIn),
    checkOut: toIsoDay(row.checkOut),
    totalPrice: money(row.totalPrice),
    checkedInAt: iso(row.checkedInAt),
    checkedOutAt: iso(row.checkedOutAt),
    earlyCheckInFee: money(row.earlyCheckInFee),
    lateCheckOutFee: money(row.lateCheckOutFee),
    vehiclePlate: row.vehiclePlate ?? null,
    depositMethod: row.depositMethod ?? null,
    depositAmount: money(row.depositAmount),
    depositReference: row.depositReference ?? null,
    checkoutOpenBalance: money(row.checkoutOpenBalance),
    openBalanceReason: row.openBalanceReason ?? null,
  };
}

/**
 * Odada başka misafir var mı (girişi yapılmış, çıkışı yapılmamış)? Oda arkadaşı (paket C) engel değildir.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} roomId
 * @param {{ id: string, shareId: string | null }} stay hariç tutulan (kendisi)
 * @returns {Promise<{ stranger: any | null, roommate: any | null }>}
 */
async function findOccupants(tx, hotelId, roomId, stay) {
  const rows = await tx.reservation.findMany({
    where: { hotelId, roomId, status: 'CHECKED_IN', id: { not: stay.id } },
    select: { id: true, shareId: true, confirmationCode: true, guest: { select: { firstName: true, lastName: true } } },
  });
  const isRoommate = (row) => Boolean(stay.shareId) && row.shareId === stay.shareId;
  return { stranger: rows.find((row) => !isRoommate(row)) ?? null, roommate: rows.find(isRoommate) ?? null };
}

/**
 * @param {{ number: string }} room
 * @param {{ confirmationCode: string, guest: { firstName: string, lastName: string } }} occupant
 * @param {string} advice
 */
function occupiedError(room, occupant, advice) {
  return new ConflictError(
    `${room.number} numaralı odada ${guestFullName(occupant.guest)} (${occupant.confirmationCode}) hâlâ içeride. ${advice}`,
    'ROOM_OCCUPIED',
    { confirmationCode: occupant.confirmationCode },
  );
}

/**
 * Oda girişe uygun mu (çağıranın transaction'ında, oda kilitli)?
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {object} stay
 * @param {{ businessDate: Date, acceptRoomNotReady: boolean }} options
 */
async function assertRoomForCheckIn(tx, hotelId, stay, { businessDate, acceptRoomNotReady }) {
  await lockRooms(tx, hotelId, [stay.roomId]);
  const room = await tx.room.findFirst({ where: { id: stay.roomId, hotelId }, select: { id: true, number: true, housekeepingStatus: true } });
  if (!room) throw new NotFoundError('Oda bulunamadı');

  const { stranger, roommate } = await findOccupants(tx, hotelId, room.id, stay);
  if (stranger) throw occupiedError(room, stranger, 'Önce onun çıkışını yapın ya da misafire başka oda verin.');

  // Arıza / hizmet dışı kaydı, başka rezervasyon, kapasite: kalan geceler için.
  const stayFrom = new Date(Math.max(toUtcDayStart(stay.checkIn), businessDate.getTime()));
  const conflict = await roomConflictForStay(tx, hotelId, room.id, stay, { stayFrom });
  if (conflict) throw conflict;

  // Oda arkadaşı zaten odada: kullanılan oda temizlik beklese de ikinci misafirin girişi durmaz.
  if (NOT_READY_STATUSES.has(room.housekeepingStatus) && !acceptRoomNotReady && !roommate) {
    const label = (HOUSEKEEPING_STATUS_LABELS[room.housekeepingStatus] ?? room.housekeepingStatus).toLocaleLowerCase('tr');
    throw new ConflictError(
      `${room.number} numaralı oda henüz hazır değil (${label}). Kat hizmetleri bitmeden giriş yapılacaksa onaylayın ya da başka oda verin.`,
      'ROOM_NOT_READY',
      { housekeepingStatus: room.housekeepingStatus, roomNumber: room.number },
    );
  }
  return room;
}

/**
 * Refakatçileri yazar. Belge numarasıyla kayıtlı misafir varsa (ve adı
 * tutuyorsa) o kart kullanılır; tutmuyorsa numara yanlış yazılmış olabilir,
 * personele söylenir. Konaklamanın eski refakatçi bağlantıları (geri alınıp
 * yeniden yapılan giriş) yenileriyle değişir.
 *
 * Belge okuması (modül 59) varsa kimlik okunanla aynı olmalı; kartın "kimlikten okundu" işareti yazılır.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {object} stay
 * @param {Array<object>} companions
 * @param {{ today: string, actor: string, now: Date }} read
 */
async function saveCompanions(tx, hotelId, stay, companions, read, kbs = null) {
  await tx.reservationGuest.deleteMany({ where: { hotelId, reservationId: stay.id } });
  await tx.reservationGuest.create({ data: { hotelId, reservationId: stay.id, guestId: stay.guestId, isPrimary: true } });
  if (companions.length === 0) return;

  const numbers = companions.map((companion) => companion.idNumber).filter(Boolean);
  const duplicate = numbers.find((number, index) => numbers.indexOf(number) !== index);
  if (duplicate) {
    throw new ValidationError(`${maskIdNumber(duplicate)} numaralı belge iki kez girilmiş`, { field: 'companions' });
  }
  const known = numbers.length
    ? await tx.guest.findMany({
        where: { hotelId, idNumber: { in: numbers }, deletedAt: null },
        select: { id: true, firstName: true, lastName: true, idType: true, idNumber: true, nationality: true, birthDate: true, gender: true, birthPlace: true, fatherName: true, motherName: true },
        orderBy: { createdAt: 'asc' },
      })
    : [];

  const guestIds = [];
  /** KBS'ye gidecek refakatçiler (belgeli yetişkinler ve belgesi girilmiş çocuklar). */
  const reported = [];
  for (const [index, companion] of companions.entries()) {
    const identity = {
      idType: companion.idType ?? null,
      idNumber: companion.idNumber ?? null,
      nationality: companion.nationality ?? null,
      // Boş bırakılan doğum tarihi ve KBS ek alanları kayıtlı olanı silmez.
      ...(companion.birthDate ? { birthDate: companion.birthDate } : {}),
      ...stripNulls(kbsInput(companion)),
    };
    const match = companion.idNumber
      ? known.find((guest) => guest.idNumber === companion.idNumber && (!guest.nationality || guest.nationality === companion.nationality))
      : null;
    const readFields = identityReadFields({
      current: match ?? null,
      next: { ...identity, birthDate: companion.birthDate ?? match?.birthDate ?? null },
      documentRead: companion.documentRead,
      ...read,
      field: `companions.${index}.documentRead`,
    });
    Object.assign(identity, readFields);
    if (match) {
      if (match.id === stay.guestId) {
        throw new ValidationError('Refakatçi, rezervasyon sahibiyle aynı kişi olamaz (aynı belge numarası)', { field: `companions.${index}.idNumber` });
      }
      if (!sameGuestName(match, companion)) {
        throw new ConflictError(
          `${maskIdNumber(companion.idNumber)} numaralı belge ${guestFullName(match)} adına kayıtlı; ` +
            `${guestFullName(companion)} ile eşleşmiyor. Numarayı kontrol edin.`,
          'COMPANION_ID_MISMATCH',
          { index },
        );
      }
      await tx.guest.update({ where: { id: match.id }, data: identity });
      guestIds.push(match.id);
      if (companion.idNumber) reported.push({ path: `companions.${index}`, name: guestFullName(companion), person: { ...match, ...identity } });
    } else {
      const created = await tx.guest.create({
        data: { hotelId, firstName: companion.firstName, lastName: companion.lastName, ...identity },
        select: { id: true },
      });
      guestIds.push(created.id);
      if (companion.idNumber) reported.push({ path: `companions.${index}`, name: guestFullName(companion), person: identity });
    }
  }
  if (kbs) assertKbsFields(kbs, reported);
  await tx.reservationGuest.createMany({
    data: guestIds.map((guestId) => ({ hotelId, reservationId: stay.id, guestId, isPrimary: false })),
    skipDuplicates: true,
  });
}

/** Formdan gelen KBS ek alanları. @param {any} person */
const kbsInput = (person) => ({ gender: person.gender ?? null, birthPlace: person.birthPlace ?? null, fatherName: person.fatherName ?? null, motherName: person.motherName ?? null });
/** Boş bırakılan alan kayıtlı olanı silmez. @param {Record<string, unknown>} value */
const stripNulls = (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined));

/* ══════════════════ Giriş ══════════════════ */

/** KBS ek alanları (modül 58). @param {{ gender?: string | null, birthPlace?: string | null, fatherName?: string | null, motherName?: string | null }} guest */
const kbsExtras = (guest) => ({ gender: guest.gender ?? null, birthPlace: guest.birthPlace ?? null, fatherName: guest.fatherName ?? null, motherName: guest.motherName ?? null });

/** Giriş ve çıkış formunda gösterilen oda arkadaşları (paket C). @param {string} hotelId @param {any} stay `STAY_SELECT` */
const roommatesOf = async (hotelId, stay) => (await liveSharers(prisma, hotelId, stay)).map((row) => ({ id: row.id, name: guestFullName(row.guest), inHouse: row.status === 'CHECKED_IN' }));

/** Kartın "kimlikten okundu" bilgisi (modül 59). @param {{ idReadAt?: Date | null, idReadVia?: string | null }} guest */
const idReadOf = (guest) => (guest?.idReadAt ? { at: guest.idReadAt.toISOString(), via: guest.idReadVia } : null);

/**
 * Giriş formunun önizlemesi: misafirin kimliği (tam), refakatçiler, odanın
 * hazırlığı, erken giriş ücreti, yapılamıyorsa sebebi.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ now?: Date }} [options]
 */
export async function getCheckInPreview(hotelId, reservationId, { now = new Date(), canSeeReason = false } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const stay = await prisma.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: {
      ...STAY_SELECT,
      nights: { ...NIGHTS, take: 1 },
      reservationGuests: {
        where: { isPrimary: false },
        orderBy: { createdAt: 'asc' },
        select: {
          guest: {
            select: { id: true, firstName: true, lastName: true, idType: true, idNumber: true, nationality: true, birthDate: true, idReadAt: true, idReadVia: true, gender: true, birthPlace: true, fatherName: true, motherName: true },
          },
        },
      },
    },
  });
  if (!stay) throw new NotFoundError('Rezervasyon bulunamadı');

  const [[roomState], kbs, attention, standingOf, roommates] = await Promise.all([
    stay.room ? roomStates(hotelId, [stay], businessDate) : [null],
    loadKbsSettings(prisma, hotelId),
    getReservationAttention(hotelId, stay.id, { canSeeReason }),
    guestStandingReader(hotelId),
    roommatesOf(hotelId, stay),
  ]);
  const early = earlyCheckInCharge({
    policy: earlyPolicy(hotel),
    checkInTime: hotel.checkInTime,
    clock,
    arrivalDay: toIsoDay(stay.checkIn),
    firstNightAmount: listedAmount(stay.nights[0]),
  });

  return {
    reservation: stayRow(stay, { businessDate, clock, timezone: hotel.timezone, standingOf }),
    // Girişten önce okunacak uyarılar ve sorunlu misafir işareti (paket A).
    attention,
    // Oda paylaşımı (paket C).
    roommates,
    blocker: reservationActionError('checkIn', stay, businessDate),
    guest: {
      id: stay.guest.id,
      firstName: stay.guest.firstName,
      lastName: stay.guest.lastName,
      phone: stay.guest.phone,
      email: stay.guest.email,
      idType: stay.guest.idType,
      idNumber: stay.guest.idNumber,
      nationality: stay.guest.nationality,
      birthDate: stay.guest.birthDate ? toIsoDay(stay.guest.birthDate) : null,
      ...kbsExtras(stay.guest),
      idRead: idReadOf(stay.guest),
    },
    companions: stay.reservationGuests.map(({ guest }) => ({
      firstName: guest.firstName,
      lastName: guest.lastName,
      idType: guest.idType,
      idNumber: guest.idNumber,
      nationality: guest.nationality,
      birthDate: guest.birthDate ? toIsoDay(guest.birthDate) : null,
      ...kbsExtras(guest),
      idRead: idReadOf(guest),
    })),
    room: roomState,
    // Geçerli politika: KBS açıkken bütün yetişkinler (pencere "yalnız sahibi" yazıp girişte reddetmesin).
    identityPolicy: kbs.isEnabled ? 'ALL_ADULTS' : hotel.checkInIdentityPolicy,
    /** KBS açıksa form ek alanları ister (modül 58). */
    kbs: { isEnabled: kbs.isEnabled, requireGender: kbs.requireGender, requireBirthDate: kbs.requireBirthDate, requireParentNames: kbs.requireParentNames, requireBirthPlace: kbs.requireBirthPlace, citizenIdOnly: kbs.citizenIdOnly },
    earlyCheckIn: { ...early, mode: hotel.earlyCheckInFeeMode, checkInTime: hotel.checkInTime },
    currency: stay.currency,
    businessDate: toIsoDay(businessDate),
  };
}

/**
 * Check-in.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {object} input `checkInSchema` çıktısı
 * @param {{ now?: Date }} [options] `now`: test ve yeniden oynatma için
 */
export async function checkIn(hotelId, reservationId, input, { now = new Date() } = {}) {
  const [{ hotel, businessDate, clock }, kbs] = await Promise.all([loadClock(hotelId, now), loadKbsSettings(prisma, hotelId)]);
  const actor = currentActor();
  try {
    await writeWithEvents(async (tx, stage) => {
      let stay = await lockStay(tx, hotelId, reservationId, input.expectedUpdatedAt);
      assertStayAction('checkIn', stay, businessDate);

      const shortfall = identityShortfall({
        // KBS açıkken her yetişkin bildirilir (modül 58): otelin politikası "yalnız sahibi" olsa da refakatçi yetişkinler istenir.
        policy: kbs.isEnabled ? 'KBS' : hotel.checkInIdentityPolicy,
        adults: stay.adults,
        children: stay.children,
        companions: input.companions,
      });
      if (shortfall) throw new ValidationError(shortfall, { field: 'companions' });

      if (input.roomId && input.roomId !== stay.roomId) {
        await assignRoomInTransaction(tx, stage, hotelId, stay.id, input.roomId, { businessDate, reason: 'Girişte oda verildi' });
        stay = await readStay(tx, hotelId, stay.id);
      }
      if (!stay.roomId) {
        throw new ValidationError('Misafire henüz oda verilmemiş; girişten önce oda seçin.', { field: 'roomId' });
      }
      await assertRoomForCheckIn(tx, hotelId, stay, { businessDate, acceptRoomNotReady: input.acceptRoomNotReady });

      const early = earlyCheckInCharge({
        policy: earlyPolicy(hotel),
        checkInTime: hotel.checkInTime,
        clock,
        arrivalDay: toIsoDay(stay.checkIn),
        firstNightAmount: listedAmount(stay.nights[0]),
      });
      const fee = early.fee && !input.waiveEarlyFee ? early.fee : null;
      if (fee && !sameAmount(fee, input.expectedEarlyFee)) {
        throw new ConflictError(
          `Erken giriş ücreti ${priced(fee, stay.currency)}. Tutarı gördükten sonra yeniden onaylayın ya da ücreti uygulamayın.`,
          'FEE_CHANGED',
          { earlyCheckInFee: fee },
        );
      }

      const { guest } = input;
      const today = toIsoDay(businessDate);
      const card = await tx.guest.findFirst({
        where: { id: stay.guestId, hotelId },
        select: { firstName: true, lastName: true, idType: true, idNumber: true, nationality: true, birthDate: true, gender: true, birthPlace: true, fatherName: true, motherName: true },
      });
      const extras = kbsInput(guest);
      assertKbsFields(kbs, [{ path: 'guest', name: input.guestName ? `${input.guestName.firstName} ${input.guestName.lastName}` : `${card.firstName} ${card.lastName}`, person: { ...kbsExtras(card), birthDate: card.birthDate, ...stripNulls(extras), idType: guest.idType, idNumber: guest.idNumber, nationality: guest.nationality, ...(guest.birthDate ? { birthDate: guest.birthDate } : {}) } }]);
      const readFields = identityReadFields({
        current: card,
        next: { idType: guest.idType, idNumber: guest.idNumber, nationality: guest.nationality, birthDate: guest.birthDate ?? card?.birthDate ?? null },
        documentRead: guest.documentRead,
        today,
        actor,
        now,
        field: 'guest.documentRead',
      });
      // Ad düzeltmesi (modül 59): rezervasyondaki ad belgedekinden farklıysa personel kartı belgedeki gibi yazar.
      const rename = input.guestName && (input.guestName.firstName !== card.firstName || input.guestName.lastName !== card.lastName) ? input.guestName : null;
      await tx.guest.update({
        where: { id: stay.guestId },
        data: {
          idType: guest.idType,
          idNumber: guest.idNumber,
          nationality: guest.nationality,
          birthDate: guest.birthDate ?? undefined,
          ...stripNulls(extras),
          ...readFields,
          ...(rename ? { firstName: rename.firstName, lastName: rename.lastName } : {}),
        },
      });
      if (rename) {
        await recordAudit(tx, {
          hotelId,
          entity: 'Guest',
          entityId: stay.guestId,
          action: 'UPDATE',
          before: { firstName: card.firstName, lastName: card.lastName },
          after: { firstName: rename.firstName, lastName: rename.lastName, reason: 'Girişte belgedeki ada göre düzeltildi' },
        });
      }
      await saveCompanions(tx, hotelId, stay, input.companions, { today, actor, now }, kbs);

      const deposit = input.deposit.method === 'NONE' ? null : input.deposit;
      const updated = await tx.reservation.update({
        where: { id: stay.id },
        data: {
          status: 'CHECKED_IN',
          checkedInAt: now,
          checkedInBy: actor,
          confirmedAt: stay.confirmedAt ?? now,
          earlyCheckInFee: fee,
          vehiclePlate: input.vehiclePlate ?? null,
          depositMethod: deposit?.method ?? null,
          depositAmount: deposit ? toMoneyString(deposit.amount) : null,
          depositReference: deposit?.reference ?? null,
        },
        select: STAY_SELECT,
      });

      await recordAudit(tx, {
        hotelId,
        entity: 'Reservation',
        entityId: stay.id,
        action: 'UPDATE',
        before: stayAudit(stay),
        after: {
          ...stayAudit(updated),
          earlyCheckInPolicyFee: early.fee,
          earlyFeeWaived: Boolean(early.fee && input.waiveEarlyFee),
          roomNotReadyAccepted: input.acceptRoomNotReady,
          guestIdentity: { idType: guest.idType, idNumber: maskIdNumber(guest.idNumber), nationality: guest.nationality, readFromDocument: guest.documentRead?.via ?? null },
          companions: input.companions.length,
          companionsReadFromDocument: input.companions.filter((companion) => companion.documentRead).length,
        },
      });
      await syncShareNights(tx, hotelId, stay.shareId);
      await stage('guest.checked_in', {
        ...stayPayload(updated),
        roomId: updated.roomId,
        guestId: updated.guestId,
        earlyCheckInFee: fee,
        deposit: deposit
          ? { method: deposit.method, amount: toMoneyString(deposit.amount), reference: deposit.reference ?? null }
          : null,
        // Kapı kartı (modül 62): personelin seçtiği kart sayısı / kodlayıcı; yoksa cihazın varsayılanı.
        doorKeys: input.doorKeys ? { count: input.doorKeys.count, encoderCode: input.doorKeys.encoderCode ?? null } : null,
      });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/* ══════════════════ Çıkış ══════════════════ */

/**
 * Çıkış formunun önizlemesi: erken ayrılışın etkisi, geç çıkış ücreti, folyo
 * bakiyesi, alınan teminat (iade hatırlatması), yapılamıyorsa sebebi.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ now?: Date, includeLostItems?: boolean }} [options] `includeLostItems`: kayıp eşya uyarısı (görme izni olana)
 */
export async function getCheckOutPreview(hotelId, reservationId, { now = new Date(), includeLostItems = true, canSeeReason = false } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const stay = await readStay(prisma, hotelId, reservationId);
  const nights = nightRows(stay.nights);
  const plan = departurePlan({ checkIn: stay.checkIn, checkOut: stay.checkOut, businessDate });
  const { price, kept: keptNights, promotion } = departurePricing(stay, nights, plan.releasedNights);
  const late =
    plan.kind === 'ON_TIME'
      ? lateCheckOutCharge({
          policy: latePolicy(hotel),
          checkOutTime: hotel.checkOutTime,
          clock,
          departureDay: toIsoDay(stay.checkOut),
          lastNightAmount: listedAmount(nights.at(-1)),
        })
      : { applies: false, fee: null };
  const [balances, pending, payments, openLaundry, lostItems, leases, standingOf, attention, roommates] = await Promise.all([
    stayBalances(prisma, hotelId, [stay.id]),
    pendingStayCharges(prisma, hotelId, stay, { keptNights, lateFee: late.fee }),
    stayPaymentStatus(prisma, hotelId, stay),
    openLaundryForStay(prisma, hotelId, stay.id),
    includeLostItems ? lostItemsForCheckOut(prisma, hotelId, stay) : null,
    prisma.lease.count({ where: { hotelId, reservationId: stay.id } }),
    guestStandingReader(hotelId),
    getReservationAttention(hotelId, stay.id, { canSeeReason }),
    roommatesOf(hotelId, stay),
  ]);
  const folio = balances.get(stay.id) ?? null;
  const pendingWithoutLateFee = pending.own.filter((line) => line.source !== 'LATE_CHECK_OUT').map((line) => line.total);

  return {
    reservation: stayRow(stay, { businessDate, clock, timezone: hotel.timezone, standingOf }),
    // Çıkıştan önce okunacak uyarılar (paket A).
    attention,
    // Oda paylaşımı (paket C): arkadaşı içerideyse oda dolu kalır, kartı geri alınmalı.
    roommates,
    blocker: reservationActionError('checkOut', stay, businessDate),
    departure: {
      kind: plan.kind,
      plannedCheckOut: toIsoDay(stay.checkOut),
      checkOut: toIsoDay(plan.checkOut),
      releasedNights: plan.releasedNights,
      overdueDays: plan.overdueDays,
      totalPrice: price.total,
      releasedAmount: price.released,
      // Promosyonlu konaklamada erken ayrılışın indirime etkisi (modül 31).
      promotion,
    },
    lateCheckOut: { ...late, mode: hotel.lateCheckOutFeeMode, checkOutTime: hotel.checkOutTime },
    folio,
    // Çıkışta folyoya işlenecekler (vergileriyle) ve başka folyoya düşecekler.
    pendingCharges: pending,
    // Oda ücretini acente ödüyorsa (paket A): çıkışta carisine geçecek tutar; misafirden istenmez.
    agencyTransfer: agencyTransferOf(stay, folio, pending),
    // Geç çıkış ücreti uygulanırsa ödenecek; personel ücreti uygulamazsa `dueWithoutLateFee`.
    due: amountDue(folio, [pending.ownTotal]),
    dueWithoutLateFee: amountDue(folio, pendingWithoutLateFee),
    // `recorded`: nakit / havale teminatı ödeme olarak işlendi mi (modül 17); kart provizyonunda `null`.
    deposit: payments.deposit,
    // Onay bekleyen ödeme / iade (modül 17): bakiyeye henüz girmedi; onaylanınca ödenecek düşer.
    pendingPayments: payments.pendingPayments,
    pendingRefunds: payments.pendingRefunds,
    pendingRefunds: payments.pendingRefunds,
    // Teslim edilmemiş çamaşır siparişleri (modül 19): ücret teslimde folyoya düşer.
    openLaundry,
    // Kayıp eşya (modül 21): misafire eşleşmiş, teslim bekleyen; odasında bulunup henüz eşleşmemiş.
    lostItems,
    // Kira sözleşmesi (modül 64): artı bakiye çıkışı beklemez, aylık döngü kiracının carisine aktarır.
    leaseCarriesBalance: leases > 0,
    currency: stay.currency,
    businessDate: toIsoDay(businessDate),
  };
}

/**
 * Çıkışta acentenin carisine geçecek tutar (acente penceresinin bakiyesi + oraya düşecek geceler).
 * @param {any} stay @param {{ agencyBalance: string } | null} folio @param {{ agencyTotal: string }} pending
 */
function agencyTransferOf(stay, folio, pending) {
  const amount = amountDue({ balance: folio?.agencyBalance ?? '0' }, [pending.agencyTotal]);
  return stay.plannedPayment === 'AGENCY' || !isZero(amount) ? { agencyName: stay.agency?.name ?? null, amount } : null;
}

/**
 * Check-out.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {object} input `checkOutSchema` çıktısı
 * @param {{ now?: Date, canAllowOpenBalance?: boolean }} [options]
 *   `canAllowOpenBalance`: isteği yapanın `stays.checkout_open_balance` izni var (route denetler)
 */
/**
 * Toplu çıkış: yalnız "temiz" çıkışlar — bakiye kapalı, geç çıkış ücreti ya da erken ayrılış onayı gerekmeyen.
 * Her konaklama tek tek çıkışın kuralıyla ve kendi işleminde; gerekçe / onay isteyen atlanır, sebebiyle döner.
 *
 * @param {string} hotelId @param {Array<{ id: string, expectedUpdatedAt: Date }>} items @param {{ now?: Date }} [options]
 */
export async function checkOutBatch(hotelId, items, { now = new Date() } = {}) {
  const results = [];
  for (const item of items) {
    try {
      const input = { expectedUpdatedAt: item.expectedUpdatedAt, confirmEarlyDeparture: false, waiveLateFee: false, expectedLateFee: null, allowOpenBalance: false, openBalanceReason: null };
      await assertNothingToRead(hotelId, item.id, 'CHECK_OUT');
      await checkOut(hotelId, item.id, input, { now });
      results.push({ id: item.id, ok: true, message: null });
    } catch (error) {
      results.push(bulkItemFailure(item.id, error));
    }
  }
  return { results, succeeded: results.filter((row) => row.ok).length, failed: results.filter((row) => !row.ok).length };
}

/**
 * Toplu check-in (modül 30, grup dosyası): her rezervasyon tek girişin aynı
 * servisinden geçer (oda atanmış mı, oda hazır mı, kimlik politikası, erken
 * giriş ücreti). Kimlik ve refakatçiler **karttan okunup geri verilir** —
 * toplu giriş kayıtlı kimliği / refakatçiyi silmez; politika kimlik istiyor ve
 * kartta yoksa o kayıt sebebiyle atlanır (tek tek alınır). Depozito, plaka,
 * erken giriş onayı gibi ayrıntılar toplu girişte sorulmaz.
 *
 * @param {string} hotelId
 * @param {Array<{ id: string, expectedUpdatedAt: Date }>} items
 * @param {{ now?: Date }} [options]
 */
export async function checkInBatch(hotelId, items, { now = new Date() } = {}) {
  const results = [];
  for (const item of items) {
    try {
      const stay = await prisma.reservation.findFirst({
        where: { id: item.id, hotelId, deletedAt: null },
        select: {
          guest: { select: { idType: true, idNumber: true, nationality: true, birthDate: true, gender: true, birthPlace: true, fatherName: true, motherName: true } },
          reservationGuests: {
            where: { isPrimary: false, deletedAt: null },
            select: { guest: { select: { firstName: true, lastName: true, idType: true, idNumber: true, nationality: true, birthDate: true, gender: true, birthPlace: true, fatherName: true, motherName: true } } },
          },
        },
      });
      if (!stay) throw new NotFoundError('Rezervasyon bulunamadı');
      const input = {
        expectedUpdatedAt: item.expectedUpdatedAt,
        roomId: null,
        acceptRoomNotReady: false,
        guest: {
          idType: stay.guest.idType,
          idNumber: stay.guest.idNumber,
          nationality: stay.guest.nationality,
          birthDate: stay.guest.birthDate,
          ...kbsExtras(stay.guest),
        },
        companions: stay.reservationGuests.map(({ guest }) => ({
          firstName: guest.firstName,
          lastName: guest.lastName,
          // Girişte yetişkin refakatçi kimliksiz kaydedilemez (sözleşme): kartında belge numarası olmayan refakatçi
          // çocuk olarak girilmiştir. Hepsini yetişkin saymak çocuklu odaların toplu girişini "fazla yetişkin" diye
          // düşürüyordu.
          isChild: !guest.idNumber,
          idType: guest.idType,
          idNumber: guest.idNumber,
          nationality: guest.nationality,
          birthDate: guest.birthDate,
          ...kbsExtras(guest),
        })),
        vehiclePlate: null,
        deposit: { method: 'NONE' },
        waiveEarlyFee: false,
        expectedEarlyFee: null,
      };
      await assertNothingToRead(hotelId, item.id, 'CHECK_IN');
      await checkIn(hotelId, item.id, input, { now });
      results.push({ id: item.id, ok: true, message: null });
    } catch (error) {
      results.push(bulkItemFailure(item.id, error));
    }
  }
  return { results, succeeded: results.filter((row) => row.ok).length, failed: results.filter((row) => !row.ok).length };
}

export async function checkOut(hotelId, reservationId, input, { now = new Date(), canAllowOpenBalance = false } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const actor = currentActor();
  try {
    await writeWithEvents(async (tx, stage) => {
      const stay = await lockStay(tx, hotelId, reservationId, input.expectedUpdatedAt);
      assertStayAction('checkOut', stay, businessDate);
      if (!stay.roomId) {
        throw new ConflictError('Konaklamanın odası kayıtlı değil; önce oda planından odayı işaretleyin.', 'ROOM_REQUIRED');
      }

      const nights = nightRows(stay.nights);
      const plan = departurePlan({ checkIn: stay.checkIn, checkOut: stay.checkOut, businessDate });
      const early = plan.kind === 'EARLY';
      const { price, kept, promotion } = departurePricing(stay, nights, plan.releasedNights);
      if (early && !input.confirmEarlyDeparture) {
        throw new ConflictError(
          `Misafir ${dotted(stay.checkOut)} yerine ${dotted(businessDate)} ayrılıyor: ${plan.releasedNights.length} gece ` +
            `bırakılır, konaklama tutarı ${priced(price.total, stay.currency)} olur` +
            `${promotion && !promotion.kept ? ` (${promotion.message})` : ''}. Onaylayıp tekrar deneyin.`,
          'EARLY_DEPARTURE',
          { checkOut: toIsoDay(plan.checkOut), releasedNights: plan.releasedNights, totalPrice: price.total, releasedAmount: price.released, promotion },
        );
      }

      const late =
        plan.kind === 'ON_TIME'
          ? lateCheckOutCharge({
              policy: latePolicy(hotel),
              checkOutTime: hotel.checkOutTime,
              clock,
              departureDay: toIsoDay(stay.checkOut),
              lastNightAmount: listedAmount(kept.at(-1)),
            })
          : { applies: false, fee: null };
      const lateFee = late.fee && !input.waiveLateFee ? late.fee : null;
      if (lateFee && !sameAmount(lateFee, input.expectedLateFee)) {
        throw new ConflictError(
          `Geç çıkış ücreti ${priced(lateFee, stay.currency)} oldu (çıkış saati ${hotel.checkOutTime} geçti). Tutarı gördükten sonra yeniden onaylayın ya da ücreti uygulamayın.`,
          'FEE_CHANGED',
          { lateCheckOutFee: lateFee },
        );
      }

      // Kilit sırası: rezervasyon → oda tipi → folyo. Folyolar kilitliyken bakiye
      // okunur: aynı anda işlenen kalem ya da ödeme okumayı kaçırmaz.
      if (early) await lockRoomTypes(tx, hotelId, [stay.roomTypeId]);
      await lockStayFolios(tx, hotelId, stay.id);
      const folio = (await stayBalances(tx, hotelId, [stay.id])).get(stay.id) ?? null;
      const pending = await pendingStayCharges(tx, hotelId, stay, { keptNights: kept, lateFee });
      const due = amountDue(folio, [pending.ownTotal]);
      let openBalance = null;
      // Kira sözleşmesi (modül 64): son dönemin borcu aylık döngüde kiracının carisine aktarılır; çıkışı bekletmez.
      const leaseCarries = !isZero(due) && toDecimal(due).isPositive() && (await tx.lease.count({ where: { hotelId, reservationId: stay.id } })) > 0;
      if (!isZero(due) && !leaseCarries) {
        if (!input.allowOpenBalance) {
          const owes = toDecimal(due).isPositive();
          throw new ConflictError(
            owes
              ? `Folyoda ${priced(due, stay.currency)} ödenmemiş bakiye var. Tahsil edip tekrar deneyin ya da yetkiliyle bakiyeyle çıkış yapın.`
              : `Misafire ${priced(due, stay.currency)} iade edilecek. İadeyi yapıp tekrar deneyin ya da yetkiliyle bakiyeyle çıkış yapın.`,
            'BALANCE_DUE',
            { due, balance: folio?.balance ?? '0.00', pending: pending.ownTotal },
          );
        }
        if (!canAllowOpenBalance) throw new ForbiddenError('Bakiyesi kapanmadan çıkış yapma yetkiniz yok', { permission: PERMISSIONS.STAYS_OPEN_BALANCE });
        openBalance = due;
      }

      if (early) {
        // Bırakılan geceler: envanter oda tipi kilidiyle (yukarıda alındı) döner, fiyattan düşer.
        await tx.reservationNight.deleteMany({ where: { hotelId, reservationId: stay.id, date: { gte: plan.checkOut } } });
        // Promosyon yeniden denetlendiyse kalan gecelerin indirimi değişmiş olabilir (folyo farkı işler).
        if (promotion) {
          const before = new Map(nights.map((night) => [night.date, night]));
          for (const night of kept) {
            const old = before.get(night.date);
            if (old && old.amount === night.amount && old.discount === night.discount) continue;
            await tx.reservationNight.updateMany({
              where: { hotelId, reservationId: stay.id, date: new Date(`${night.date}T00:00:00.000Z`) },
              data: { amount: night.amount, discount: night.discount },
            });
          }
        }
      }
      const updated = await tx.reservation.update({
        where: { id: stay.id },
        data: {
          status: 'CHECKED_OUT',
          checkedOutAt: now,
          checkedOutBy: actor,
          lateCheckOutFee: lateFee,
          checkoutOpenBalance: openBalance,
          openBalanceReason: openBalance ? input.openBalanceReason : null,
          ...(early ? { checkOut: plan.checkOut, totalPrice: price.total } : {}),
          ...(promotion
            ? promotion.kept
              ? { discountTotal: promotion.discountAfter }
              : { discountTotal: '0.00', promotionId: null, couponId: null, promotionTerms: Prisma.DbNull }
            : {}),
        },
        select: STAY_SELECT,
      });

      await recordAudit(tx, {
        hotelId,
        entity: 'Reservation',
        entityId: stay.id,
        action: 'UPDATE',
        before: stayAudit(stay),
        after: {
          ...stayAudit(updated),
          departure: plan.kind,
          releasedNights: plan.releasedNights,
          overdueDays: plan.overdueDays,
          lateCheckOutPolicyFee: late.fee,
          lateFeeWaived: Boolean(late.fee && input.waiveLateFee),
          folioBalance: folio?.balance ?? null,
          pendingCharges: pending.ownTotal,
          ...(promotion ? { promotion: { name: promotion.name, kept: promotion.kept, discountBefore: promotion.discountBefore, discountAfter: promotion.discountAfter } } : {}),
        },
      });
      await syncShareNights(tx, hotelId, stay.shareId);
      await stage('guest.checked_out', {
        ...stayPayload(updated),
        roomId: updated.roomId,
        guestId: updated.guestId,
        lateCheckOutFee: lateFee,
        earlyDeparture: early,
        openBalance,
      });

      if (openBalance) {
        const owes = toDecimal(openBalance).isPositive();
        await raiseStaffAlert(tx, stage, {
          hotelId,
          kind: 'CHECKOUT_OPEN_BALANCE',
          severity: 'WARNING',
          permission: PERMISSIONS.STAYS_OPEN_BALANCE,
          title: `${updated.room?.number ?? '—'} · ${guestFullName(updated.guest)}: bakiyeyle çıkış`,
          body: `${owes ? 'Tahsil edilecek' : 'İade edilecek'} ${priced(openBalance, updated.currency)} — ${input.openBalanceReason} (${actor})`,
          link: `/rezervasyonlar/${updated.id}`,
          entityType: 'Reservation',
          entityId: updated.id,
        });
      }
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/* ══════════════════ Geri alma ══════════════════ */

/**
 * Yanlış girişi geri alır (aynı gün, folyoda hareket yoksa). Rezervasyon
 * onaylıya döner; oda aynı kalır (yeniden giriş aynı odaya yapılabilir),
 * room-worker odayı boş yapar. Kimlik bilgisi misafir kartında kalır.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ expectedUpdatedAt: Date, reason: string }} input
 * @param {{ now?: Date }} [options]
 */
export async function revertCheckIn(hotelId, reservationId, input, { now = new Date() } = {}) {
  const { hotel, clock } = await loadClock(hotelId, now);
  try {
    await writeWithEvents(async (tx, stage) => {
      const stay = await lockStay(tx, hotelId, reservationId, input.expectedUpdatedAt);
      if (stay.status !== 'CHECKED_IN') {
        throw new ConflictError('Yalnızca içerideki misafirin girişi geri alınır', 'INVALID_STATUS', { status: stay.status });
      }
      if (hotelClock(hotel.timezone, stay.checkedInAt).day !== clock.day) {
        throw new ConflictError(
          'Yalnızca bugün yapılan giriş geri alınır. Sonraki düzeltmeler çıkış ya da rezervasyon düzenlemesiyle yapılır.',
          'REVERT_WINDOW_CLOSED',
        );
      }
      if (await hasFolioActivity(tx, hotelId, stay.id)) {
        throw new ConflictError(
          'Folyoya kalem ya da ödeme işlenmiş; giriş geri alınamaz. Önce folyodaki hareketleri düzeltin.',
          'FOLIO_ACTIVITY',
        );
      }

      const updated = await tx.reservation.update({
        where: { id: stay.id },
        data: {
          status: 'CONFIRMED',
          checkedInAt: null,
          checkedInBy: null,
          earlyCheckInFee: null,
          depositMethod: null,
          depositAmount: null,
          depositReference: null,
        },
        select: STAY_SELECT,
      });
      await recordAudit(tx, {
        hotelId,
        entity: 'Reservation',
        entityId: stay.id,
        action: 'UPDATE',
        before: stayAudit(stay),
        after: { ...stayAudit(updated), revertedCheckIn: true, reason: input.reason },
      });
      await syncShareNights(tx, hotelId, stay.shareId);
      await stage('guest.check_in_reverted', { ...stayPayload(updated), roomId: stay.roomId, reason: input.reason });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/**
 * Yanlış çıkışı geri alır (aynı gün): misafir yine içeride. Oda bu arada
 * başka misafire girişle verildiyse geri alınamaz. Erken ayrılışta bırakılan
 * geceler geri gelmez: misafir kalacaksa konaklama düzenlemeyle uzatılır
 * (yeni geceler güncel fiyatla, kapasite denetimiyle).
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ expectedUpdatedAt: Date, reason: string }} input
 * @param {{ now?: Date }} [options]
 */
export async function revertCheckOut(hotelId, reservationId, input, { now = new Date() } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  try {
    await writeWithEvents(async (tx, stage) => {
      const stay = await lockStay(tx, hotelId, reservationId, input.expectedUpdatedAt);
      if (stay.status !== 'CHECKED_OUT') {
        throw new ConflictError('Yalnızca çıkış yapmış misafirin çıkışı geri alınır', 'INVALID_STATUS', { status: stay.status });
      }
      if (hotelClock(hotel.timezone, stay.checkedOutAt).day !== clock.day) {
        throw new ConflictError('Yalnızca bugün yapılan çıkış geri alınır.', 'REVERT_WINDOW_CLOSED');
      }

      if (!stay.roomId) {
        throw new ConflictError('Konaklamanın odası kayıtlı değil; çıkış geri alınamaz.', 'ROOM_REQUIRED');
      }
      await lockRoomTypes(tx, hotelId, [stay.roomTypeId]);
      await lockRooms(tx, hotelId, [stay.roomId]);
      const { stranger } = await findOccupants(tx, hotelId, stay.roomId, stay);
      if (stranger) {
        throw occupiedError(stay.room, stranger, 'Çıkış geri alınamaz; misafiri başka odaya almak için yeni rezervasyon ya da oda değişikliği gerekir.');
      }
      if (toUtcDayStart(stay.checkOut) > businessDate.getTime()) {
        const conflict = await roomConflictForStay(tx, hotelId, stay.roomId, { ...stay, status: 'CHECKED_IN' }, { stayFrom: businessDate });
        if (conflict) throw conflict;
      }
      // Oda arkadaşı (paket C) bu arada başka odaya alındıysa misafir eski odasına yalnız döner.
      const leavesShare = (await liveSharers(tx, hotelId, stay)).some((row) => row.roomId !== stay.roomId);

      const updated = await tx.reservation.update({
        where: { id: stay.id },
        data: {
          status: 'CHECKED_IN',
          checkedOutAt: null,
          checkedOutBy: null,
          lateCheckOutFee: null,
          checkoutOpenBalance: null,
          openBalanceReason: null,
          ...(leavesShare ? { shareId: null } : {}),
        },
        select: STAY_SELECT,
      });
      if (leavesShare) await settleShare(tx, hotelId, stay.shareId, stay.id);
      else await syncShareNights(tx, hotelId, stay.shareId);
      await recordAudit(tx, {
        hotelId,
        entity: 'Reservation',
        entityId: stay.id,
        action: 'UPDATE',
        before: stayAudit(stay),
        after: { ...stayAudit(updated), revertedCheckOut: true, reason: input.reason },
      });
      await stage('guest.check_out_reverted', { ...stayPayload(updated), roomId: stay.roomId, reason: input.reason });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/* ══════════════════ Listeler ══════════════════ */

/**
 * Liste satırı. Kimlik numarası maskeli.
 * @param {object} row `STAY_SELECT`
 * @param {{ businessDate: Date, clock: { day: string }, timezone: string, standingOf: Awaited<ReturnType<typeof guestStandingReader>>, sharersOf?: (row: any) => string[] }} context
 */
function stayRow(row, { businessDate, clock, timezone, standingOf, sharersOf = () => [] }) {
  const today = businessDate.getTime();
  const checkIn = toUtcDayStart(row.checkIn);
  const checkOut = toUtcDayStart(row.checkOut);
  const sameDay = (instant) => Boolean(instant) && hotelClock(timezone, instant).day === clock.day;
  /** Otelin saatiyle "14:32" (ekran tarayıcının diliminde değil otelinkinde gösterir). */
  const wallTime = (instant) => (instant ? utcToZonedWallTime(instant, timezone).slice(11, 16) : null);
  return {
    id: row.id,
    confirmationCode: row.confirmationCode,
    status: row.status,
    updatedAt: iso(row.updatedAt),
    guest: {
      id: row.guest.id,
      name: guestFullName(row.guest),
      phone: row.guest.phone,
      nationality: row.guest.nationality,
      hasIdentity: hasIdentity(row.guest),
      idMasked: maskIdNumber(row.guest.idNumber),
    },
    roomType: { code: row.roomType.code, name: row.roomType.name },
    room: row.room ? { id: row.room.id, number: row.room.number, housekeepingStatus: row.room.housekeepingStatus } : null,
    // Oda paylaşımı (paket C): aynı odadaki öbür misafirler.
    sharers: sharersOf(row),
    checkIn: toIsoDay(row.checkIn),
    checkOut: toIsoDay(row.checkOut),
    nights: Math.round((checkOut - checkIn) / 86_400_000),
    adults: row.adults,
    children: row.children,
    companions: row._count?.reservationGuests ?? 0,
    // İşaretler, ödeme şekli, voucher, tahmini saatler, açık uyarı sayısı (paket A).
    standing: standingOf(row.guest, row.vipLevel),
    ...stayProfileDto(row),
    agency: row.agency,
    alertCount: row._count?.alerts ?? 0,
    boardType: row.boardType,
    totalPrice: money(row.totalPrice),
    currency: row.currency,
    notes: row.notes,
    group: row.group ? { code: row.group.code, name: row.group.name } : null,
    checkedInAt: iso(row.checkedInAt),
    checkedInTime: wallTime(row.checkedInAt),
    checkedInBy: row.checkedInBy,
    checkedOutAt: iso(row.checkedOutAt),
    checkedOutTime: wallTime(row.checkedOutAt),
    checkedOutBy: row.checkedOutBy,
    earlyCheckInFee: money(row.earlyCheckInFee),
    lateCheckOutFee: money(row.lateCheckOutFee),
    vehiclePlate: row.vehiclePlate,
    depositMethod: row.depositMethod,
    depositAmount: money(row.depositAmount),
    checkoutOpenBalance: money(row.checkoutOpenBalance),
    /** Giriş günü geçmiş, hâlâ bekleniyor (geç gelen). */
    lateArrival: ['PENDING', 'CONFIRMED'].includes(row.status) && checkIn < today,
    /** Çıkış günü geçmiş, hâlâ içeride (çıkış yapılmamış). */
    overdue: row.status === 'CHECKED_IN' && checkOut < today,
    departsToday: checkOut === today,
    canRevertCheckIn: row.status === 'CHECKED_IN' && sameDay(row.checkedInAt),
    canRevertCheckOut: row.status === 'CHECKED_OUT' && sameDay(row.checkedOutAt),
  };
}

/**
 * Odaların girişe hazırlığı (tek sorguda: odada kalan misafir ve bugünkü arıza kaydı).
 * @param {string} hotelId
 * @param {Array<{ id: string, room: { id: string, number: string, housekeepingStatus: string } | null }>} stays
 * @param {Date} businessDate
 */
async function roomStates(hotelId, stays, businessDate) {
  const roomIds = [...new Set(stays.map((stay) => stay.room?.id).filter(Boolean))];
  if (roomIds.length === 0) return stays.map(() => null);
  const tomorrow = new Date(businessDate.getTime() + 86_400_000);
  const [occupants, blocks] = await Promise.all([
    prisma.reservation.findMany({
      where: { hotelId, roomId: { in: roomIds }, status: 'CHECKED_IN' },
      select: { id: true, roomId: true, shareId: true, confirmationCode: true, guest: { select: { firstName: true, lastName: true } } },
    }),
    prisma.roomBlock.findMany({
      where: {
        hotelId,
        roomId: { in: roomIds },
        deletedAt: null,
        startDate: { lt: tomorrow },
        OR: [{ endDate: null }, { endDate: { gt: businessDate } }],
      },
      select: { roomId: true, type: true, reason: true, endDate: true },
    }),
  ]);
  return stays.map((stay) => {
    if (!stay.room) return null;
    // Oda arkadaşı (paket C) girişe engel değildir; ekranda ayrıca adı yazar.
    const occupant = occupants.find((row) => row.roomId === stay.room.id && row.id !== stay.id && !(stay.shareId && row.shareId === stay.shareId)) ?? null;
    const block = blocks.find((row) => row.roomId === stay.room.id) ?? null;
    return {
      id: stay.room.id,
      number: stay.room.number,
      housekeepingStatus: stay.room.housekeepingStatus,
      readiness: roomReadiness(stay.room, { occupied: Boolean(occupant), blocked: Boolean(block) }),
      occupant: occupant ? { confirmationCode: occupant.confirmationCode, guestName: guestFullName(occupant.guest) } : null,
      block: block ? { type: block.type, reason: block.reason, until: block.endDate ? toIsoDay(block.endDate) : null } : null,
    };
  });
}

/**
 * Sayfalı liste.
 * @param {object} where
 * @param {object[]} orderBy
 * @param {{ page: number, pageSize: number }} query
 */
async function pageOf(where, orderBy, query) {
  const [rows, counted] = await Promise.all([
    prisma.reservation.findMany({ where, orderBy, ...toSkipTake(query), select: STAY_SELECT }),
    prisma.reservation.count({ where, take: RESERVATION_COUNT_CAP + 1 }),
  ]);
  const totalCapped = counted > RESERVATION_COUNT_CAP;
  return { rows, total: totalCapped ? RESERVATION_COUNT_CAP : counted, totalCapped };
}

/**
 * @param {string} hotelId
 * @param {string | undefined} search
 * @param {object[]} and
 */
async function scoped(hotelId, search, and) {
  const conditions = await reservationSearchConditions(hotelId, search);
  return { hotelId, AND: [...and, ...conditions] };
}

/**
 * Gelecekler. `EXPECTED`: girişi bugün (ya da geçmiş, hâlâ bekleniyor) ve
 * konaklaması sürüyor — geç gelenler üstte. `CHECKED_IN`: bugün giriş yapanlar.
 *
 * @param {string} hotelId
 * @param {{ view: 'EXPECTED' | 'CHECKED_IN', search?: string, page: number, pageSize: number }} query
 * @param {{ now?: Date }} [options]
 */
export async function listArrivals(hotelId, query, { now = new Date() } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const context = { businessDate, clock, timezone: hotel.timezone, standingOf: await guestStandingReader(hotelId) };
  let page;
  if (query.view === 'CHECKED_IN') {
    const { start, end } = hotelDayRange(clock.day, hotel.timezone);
    const where = await scoped(hotelId, query.search, [{ checkedInAt: { gte: start, lt: end } }]);
    page = await pageOf(where, [{ checkedInAt: 'desc' }, { id: 'desc' }], query);
  } else {
    const where = await scoped(hotelId, query.search, [
      { status: { in: ['PENDING', 'CONFIRMED'] } },
      // Klinik hasta hesabı (modül 68) odasız bir folyo taşıyıcısıdır; gelecek misafir değildir.
      { clinicAccount: { is: null } },
      // Gün düzeyinde (saat içeren kayıt da doğru sayılsın): girişi yarından önce, çıkışı yarın ya da sonra.
      ...stayCoversNight(businessDate),
    ]);
    page = await pageOf(where, [{ checkIn: 'asc' }, { id: 'asc' }], query);
  }
  const [rooms, sharersOf] = await Promise.all([
    query.view === 'EXPECTED' ? roomStates(hotelId, page.rows, businessDate) : page.rows.map(() => null),
    sharerNamesReader(prisma, hotelId, page.rows),
  ]);
  const items = page.rows.map((row, index) => ({ ...stayRow(row, { ...context, sharersOf }), roomState: rooms[index] }));
  return withMeta(buildPage(items, page.total, query), page.totalCapped, businessDate);
}

/**
 * Gidecekler. `EXPECTED`: içeride ve çıkışı bugün ya da geçmiş (gecikmiş
 * çıkışlar üstte). `CHECKED_OUT`: bugün çıkış yapanlar. Satırlarda folyo bakiyesi.
 *
 * @param {string} hotelId
 * @param {{ view: 'EXPECTED' | 'CHECKED_OUT', search?: string, page: number, pageSize: number }} query
 * @param {{ now?: Date }} [options]
 */
export async function listDepartures(hotelId, query, { now = new Date() } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const context = { businessDate, clock, timezone: hotel.timezone, standingOf: await guestStandingReader(hotelId) };
  let page;
  if (query.view === 'CHECKED_OUT') {
    const { start, end } = hotelDayRange(clock.day, hotel.timezone);
    const where = await scoped(hotelId, query.search, [{ checkedOutAt: { gte: start, lt: end } }]);
    page = await pageOf(where, [{ checkedOutAt: 'desc' }, { id: 'desc' }], query);
  } else {
    const where = await scoped(hotelId, query.search, [{ status: 'CHECKED_IN' }, { checkOut: { lt: addDays(businessDate, 1) } }]);
    page = await pageOf(where, [{ checkOut: 'asc' }, { id: 'asc' }], query);
  }
  return withBalances(hotelId, page, query, context);
}

/**
 * Konaklayanlar: şu an içeride olan herkes.
 * @param {string} hotelId
 * @param {{ search?: string, sort: string, page: number, pageSize: number }} query
 * @param {{ now?: Date }} [options]
 */
export async function listInHouse(hotelId, query, { now = new Date() } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const context = { businessDate, clock, timezone: hotel.timezone, standingOf: await guestStandingReader(hotelId) };
  const where = await scoped(hotelId, query.search, [{ status: 'CHECKED_IN' }]);
  const orderBy =
    query.sort === 'CHECK_IN_DESC'
      ? [{ checkedInAt: 'desc' }, { id: 'desc' }]
      : query.sort === 'ROOM_ASC'
        ? [{ room: { number: 'asc' } }, { id: 'asc' }]
        : [{ checkOut: 'asc' }, { id: 'asc' }];
  const page = await pageOf(where, orderBy, query);
  return withBalances(hotelId, page, query, context);
}

/**
 * @param {string} hotelId
 * @param {{ rows: object[], total: number, totalCapped: boolean }} page
 * @param {{ page: number, pageSize: number }} query
 * @param {{ businessDate: Date, clock: { day: string }, timezone: string }} context
 */
async function withBalances(hotelId, page, query, context) {
  const [balances, sharersOf] = await Promise.all([stayBalances(prisma, hotelId, page.rows.map((row) => row.id)), sharerNamesReader(prisma, hotelId, page.rows)]);
  const items = page.rows.map((row) => ({ ...stayRow(row, { ...context, sharersOf }), balance: balances.get(row.id)?.balance ?? null }));
  return withMeta(buildPage(items, page.total, query), page.totalCapped, context.businessDate);
}

/**
 * @param {{ items: object[], meta: object }} page
 * @param {boolean} totalCapped
 * @param {Date} businessDate
 */
function withMeta(page, totalCapped, businessDate) {
  return { ...page, meta: { ...page.meta, totalCapped, businessDate: toIsoDay(businessDate) } };
}

/**
 * Sekme rozetleri ve günün özeti: beklenen / yapılan giriş ve çıkış, içeride,
 * gecikmiş çıkış, odası verilmemiş gelecek. Kısa süre önbellekli (canlı sürüm
 * değişince yenilenir).
 *
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function getFrontDeskSummary(hotelId, { now = new Date() } = {}) {
  const { hotel, businessDate, clock } = await loadClock(hotelId, now);
  const key = JSON.stringify([hotelId, liveVersion(LIVE_SCOPES.RESERVATIONS, hotelId), clock.day, toIsoDay(businessDate)]);
  return summaryCache.get(key, async () => {
    const { start, end } = hotelDayRange(clock.day, hotel.timezone);
    const count = (where) => prisma.reservation.count({ where: { hotelId, ...where }, take: RESERVATION_COUNT_CAP + 1 });
    const [coversIn, coversOut] = stayCoversNight(businessDate);
    const expectedArrival = { status: { in: ['PENDING', 'CONFIRMED'] }, clinicAccount: { is: null }, ...coversIn, ...coversOut };
    const [arrivalsExpected, arrivalsUnassigned, checkedInToday, departuresExpected, departuresOverdue, checkedOutToday, inHouse] =
      await Promise.all([
        count(expectedArrival),
        count({ ...expectedArrival, roomId: null }),
        count({ checkedInAt: { gte: start, lt: end } }),
        count({ status: 'CHECKED_IN', checkOut: { lt: addDays(businessDate, 1) } }),
        count({ status: 'CHECKED_IN', checkOut: { lt: businessDate } }),
        count({ checkedOutAt: { gte: start, lt: end } }),
        count({ status: 'CHECKED_IN' }),
      ]);
    return {
      businessDate: toIsoDay(businessDate),
      arrivals: { expected: arrivalsExpected, unassigned: arrivalsUnassigned, checkedIn: checkedInToday },
      departures: { expected: departuresExpected, overdue: departuresOverdue, checkedOut: checkedOutToday },
      inHouse,
      countCap: RESERVATION_COUNT_CAP,
    };
  });
}

/** Sağlık ucu için. */
export function frontDeskCacheStats() {
  return summaryCache.stats();
}

/** Testler için. */
export function clearFrontDeskCache() {
  summaryCache.clear();
}
