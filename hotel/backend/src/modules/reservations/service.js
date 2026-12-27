import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { addDays, currentActor, eachNight, toDecimal, toIsoDay, toMoneyString, toUtcDayStart } from '@hotelos/core';
import {
  APPROVAL_DEFAULT_TTL_MS,
  MAX_GROUP_ROOMS,
  MAX_ROOM_SHARERS,
  RESERVATION_COUNT_CAP,
  RESERVATION_STATUS_LABELS,
  WAITLIST_OPEN_STATUSES,
  allowedReservationActions,
  couponCodeField,
  normalizeVoucher,
  reservationActionError,
} from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { encodeCursor, olderThan, parseCursor } from '../../lib/cursor.js';
import { AppError, bulkItemFailure, ConflictError, NotFoundError, StaleWriteError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { LIVE_SCOPES, liveVersion } from '../../lib/live-version.js';
import { lockAgencies, lockHouseAccounts, lockReservationGroup, lockRoomTypes, lockWaitlistEntries } from '../../lib/locks.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { createReadCache } from '../../lib/read-cache.js';
import { containsText, isFuzzyToken, MATCH_NOTHING, matchGuestIds, matchRoomIdsByNumber, searchTokens } from '../../lib/search.js';
import { writeWithEvents } from '../../lib/write.js';
import { AgencySaleError, loadAgencySale, stayDays } from '../agencies/sale.js';
import { holdsForSale } from '../agencies/allotments.js';
import { requestApproval } from '../approvals/service.js';
import { applyOffer, discountLabel, evaluatePromotion } from '../promotions/rules.js';
import { PromotionError, loadPromotionSale, readCoupon } from '../promotions/sale.js';
import { PHONE_MATCH_DIGITS } from '../messaging/rules.js';
import { availabilityForStay, buildAvailabilityCalendar, findNewOverbooking, fitsCapacity } from '../rooms/rules.js';
import { assignRoomInTransaction, getAvailabilityCalendar, loadInventorySnapshot, roomConflictForStay } from '../rooms/service.js';
import { isSplitPrice } from './share-pricing.js';
import { assertSharersFit, countRooms, liveSharers, lockWithSharers, settleShare, shareCapacity, sharerNamesReader, syncShareNights } from '../rooms/share.js';
import { GUEST_STANDING_SELECT, guestStandingReader, vipStayCondition } from '../guests/standing.js';
import { enrollGroupStays, setGroupAccountInTx } from '../house-accounts/group.js';
import { getActiveRoomTypes, getActiveSeasons, getActiveTaxes, getHotelSettings } from '../settings/service.js';
import { getActiveRatePlans } from '../pricing/service.js';
import { getActiveAdjustments } from '../pricing/yield-service.js';
import { GROUP_LIVE_STATUSES } from './groups.js';
import { findGuestsByContact, guestFullName, resolveGuest, toGuestDto } from './guests.js';
import { STAY_PROFILE_SELECT, assertVoucherUnused, assertWalkInToday, newStayProfile, nextStayProfile, stayProfileDto } from './profile.js';
import {
  cancellationTerms,
  changedReservationFields,
  distributeTotal,
  expandGroupLines,
  generateConfirmationCode,
  minStayShortfall,
  noShowFee,
  priceStay,
  pricePackageStay,
  roomTaxBreakdown,
  stayChanged,
  totalOf,
} from './rules.js';

/**
 * Rezervasyon yönetimi servisi (modül 4).
 *
 * ### Envanter güvenliği
 *
 * Envanteri tüketen her yazma (açma, grup, tarih/tip düzenleme, iptali geri
 * alma) aynı sırayla ilerler: **rezervasyon kilidi → oda tipi kilidi → oda
 * kilidi**, sonra aynı transaction'ın kendi bağlantısıyla (`tx`) müsaitlik
 * okunur. Son odaya aynı saniyede gelen iki istekten ikincisi birincinin
 * kaydını görerek karar verir; veritabanı kısıtları (çifte rezervasyon,
 * arızalı oda) son savunma hattıdır.
 *
 * Kapasite kuralı modül 3'ün kuralıdır: değişiklik **yeni** overbooking
 * yaratmamalı (`findNewOverbooking`). Yer yoksa otelin politikasına göre
 * reddedilir ya da (yalnızca yeni rezervasyon ve grup için) yönetici onayına
 * gider (modül 11); onaylanınca aynı istek kapasite aşılarak açılır.
 *
 * ### Fiyat
 *
 * Gece gece: oda tipinin taban fiyatı × o gecenin sezon çarpanı
 * (`ReservationNight`). Yetkili personel toplamı elle girebilir (gerekçesiyle,
 * geceler eşit bölünür). Konaklama değişince anlaşılan geceler anlaşılan
 * fiyatında kalır, yalnızca eklenen geceler güncel fiyatla hesaplanır.
 *
 * Promosyon (modül 31): doğrudan satışta liste fiyatının üstüne tek indirim
 * (uygun otomatik promosyonlar ve girilen kupon arasından en avantajlısı);
 * geceler indirimli yazılır (`ReservationNight.discount`), promosyon koşullarıyla
 * rezervasyona kopyalanır. Konaklama değişince kopyadaki koşullar yeniden
 * denetlenir; şart bozulursa indirim kalkar.
 *
 * ### Tekrar gönderim
 *
 * Form açılırken istemci bir istek kimliği üretir (`requestId`). Aynı kimlikle
 * ikinci gönderim yeni kayıt açmaz: ilki döner (çift tık, ağ tekrarı, onay
 * sonrası yeniden deneme). Kimlik otel başına tekildir (kısmi index).
 */

const DAY_MS = 86_400_000;

/** Onay kodu üretiminde en fazla deneme (çakışma olasılığı yok denecek kadar az). */
const CODE_ATTEMPTS = 5;

/** Durum geçmişinde bir seferde gelen kayıt. */
const HISTORY_PAGE_SIZE = 20;

/** Aramasız liste önbelleği (resepsiyonun "bugün gelecek" gibi sık görünümleri). */
const LIST_CACHE_TTL_MS = 15_000;
const LIST_CACHE_MAX_ENTRIES = 2000;
const listCache = createReadCache({ ttlMs: LIST_CACHE_TTL_MS, maxEntries: LIST_CACHE_MAX_ENTRIES });

/** Onay isteğinde kapasite aşımının gösterilen en fazla gecesi. */
const SHORTFALL_SAMPLE = 5;

/** Onay isteğindeki ham rezervasyon isteğinin anahtarı (ekranda gösterilmez). */
export const APPROVAL_REQUEST_KEY = '_request';

/** Rezervasyon isteği onaylarında ilgili kayıt türü. */
export const RESERVATION_REQUEST_ENTITY = 'ReservationRequest';

export const RESERVATION_SELECT = Object.freeze({
  id: true,
  hotelId: true,
  confirmationCode: true,
  status: true,
  source: true,
  guestId: true,
  roomTypeId: true,
  roomId: true,
  roomSince: true,
  checkIn: true,
  checkOut: true,
  adults: true,
  children: true,
  boardType: true,
  packageId: true,
  totalPrice: true,
  currency: true,
  priceMode: true,
  priceNote: true,
  notes: true,
  groupId: true,
  agencyId: true,
  promotionId: true,
  couponId: true,
  promotionTerms: true,
  discountTotal: true,
  channelBookingId: true,
  channelRoomIndex: true,
  requestId: true,
  shareId: true,
  createdBy: true,
  confirmedAt: true,
  cancelledAt: true,
  cancelledBy: true,
  cancelReason: true,
  cancellationFee: true,
  noShowAt: true,
  noShowFee: true,
  checkedInAt: true,
  checkedInBy: true,
  checkedOutAt: true,
  checkedOutBy: true,
  earlyCheckInFee: true,
  lateCheckOutFee: true,
  checkoutOpenBalance: true,
  openBalanceReason: true,
  createdAt: true,
  updatedAt: true,
  ...STAY_PROFILE_SELECT,
  guest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, nationality: true, ...GUEST_STANDING_SELECT } },
  _count: { select: { alerts: { where: { closedAt: null } } } },
  roomType: { select: { id: true, code: true, name: true } },
  room: { select: { id: true, number: true } },
  group: { select: { id: true, code: true, name: true } },
  agency: { select: { id: true, code: true, name: true } },
  package: { select: { id: true, code: true, name: true, boardType: true } },
  promotion: { select: { id: true, name: true } },
  coupon: { select: { id: true, code: true } },
});

export const NIGHT_SELECT = Object.freeze({ date: true, amount: true, baseRate: true, multiplier: true, seasonName: true, discount: true });

/** Prisma Decimal → "1234.50" (para yardımcısıyla; `Number()` ile değil). */
const money = (value) => (value === null || value === undefined ? null : toMoneyString(String(value)));
/** Çarpan: "1.500" (üç hane, şemadaki Decimal(6,3) ile hizalı). */
const multiplierText = (value) => (value === null || value === undefined ? null : toDecimal(String(value)).toFixed(3));
/** @param {Date | null | undefined} value */
const iso = (value) => (value ? value.toISOString() : null);

/**
 * @param {any} row `RESERVATION_SELECT`
 * @param {Awaited<ReturnType<typeof guestStandingReader>>} standingOf
 * @param {(row: any) => string[]} [sharersOf] oda arkadaşlarının adları (yalnız listelerde)
 */
function toListDto(row, standingOf, sharersOf = () => []) {
  return {
    id: row.id,
    confirmationCode: row.confirmationCode,
    status: row.status,
    source: row.source,
    guest: row.guest ? { id: row.guest.id, name: guestFullName(row.guest), phone: row.guest.phone, email: row.guest.email } : null,
    roomType: row.roomType,
    room: row.room ? { id: row.room.id, number: row.room.number } : null,
    // Oda paylaşımı (paket C): aynı odadaki öbür misafirler.
    sharers: sharersOf(row),
    checkIn: toIsoDay(row.checkIn),
    checkOut: toIsoDay(row.checkOut),
    nights: Math.round((toUtcDayStart(row.checkOut) - toUtcDayStart(row.checkIn)) / DAY_MS),
    adults: row.adults,
    children: row.children,
    boardType: row.boardType,
    totalPrice: money(row.totalPrice),
    currency: row.currency,
    priceMode: row.priceMode,
    group: row.group ? { id: row.group.id, code: row.group.code, name: row.group.name } : null,
    agency: row.agency ? { id: row.agency.id, code: row.agency.code, name: row.agency.name } : null,
    // Paket (modül 28): seçiliyse pansiyon ve fiyat paketten.
    package: row.package ? { id: row.package.id, code: row.package.code, name: row.package.name, boardType: row.package.boardType } : null,
    // İndirim (modül 31): uygulanan promosyon, kuponla geldiyse kupon kodu.
    promotion: row.promotion ? { id: row.promotion.id, name: row.promotion.name, couponCode: row.coupon?.code ?? null } : null,
    discountTotal: money(row.discountTotal),
    // Kart alanları (paket A): `vipLevel` yalnız bu konaklamanın; ekranda işaretlenen seviye `standing.vipLevel`.
    ...stayProfileDto(row),
    standing: standingOf(row.guest, row.vipLevel),
    alertCount: row._count.alerts,
    createdBy: row.createdBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** Denetim izine yazılan alanlar. */
export function snapshot(row) {
  return {
    status: row.status,
    guestId: row.guestId,
    roomTypeId: row.roomTypeId,
    roomId: row.roomId,
    checkIn: toIsoDay(row.checkIn),
    checkOut: toIsoDay(row.checkOut),
    adults: row.adults,
    children: row.children,
    boardType: row.boardType,
    packageId: row.packageId ?? null,
    totalPrice: money(row.totalPrice),
    priceMode: row.priceMode,
    priceNote: row.priceNote ?? null,
    notes: row.notes ?? null,
    source: row.source,
    groupId: row.groupId ?? null,
    agencyId: row.agencyId ?? null,
    promotionId: row.promotionId ?? null,
    couponId: row.couponId ?? null,
    discountTotal: money(row.discountTotal),
    ...stayProfileDto(row),
    cancelReason: row.cancelReason ?? null,
    cancellationFee: money(row.cancellationFee),
    noShowFee: money(row.noShowFee),
  };
}

/** Olay gövdesi: kimlik ve envanter etkisi. */
export const stayPayload = (row) => ({
  hotelId: row.hotelId,
  reservationId: row.id,
  roomTypeId: row.roomTypeId,
  checkIn: row.checkIn,
  checkOut: row.checkOut,
});

/** @param {Date | string} value */
const dotted = (value) => {
  const [year, month, day] = toIsoDay(value).split('-');
  return `${day}.${month}.${year}`;
};

/* ══════════════════ Ortak yardımcılar ══════════════════ */

/**
 * @param {string} hotelId
 */
export async function loadContext(hotelId) {
  const [hotel, businessDate, seasons, roomTypes, ratePlans, adjustments] = await Promise.all([
    getHotelSettings(hotelId),
    getBusinessDate(hotelId),
    getActiveSeasons(hotelId),
    getActiveRoomTypes(hotelId),
    getActiveRatePlans(hotelId),
    getActiveAdjustments(hotelId),
  ]);
  return { hotel, businessDate, seasons, ratePlans, adjustments, roomTypes, typeById: new Map(roomTypes.map((type) => [type.id, type])) };
}

/**
 * Oda tipi var mı, kişi sayısı sığıyor mu?
 * @param {Map<string, { id: string, code: string, name: string, capacityAdults: number, capacityChildren: number }>} typeById
 * @param {{ roomTypeId: string, adults: number, children: number }} line
 * @param {string} field hata alanı
 */
function assertLineFits(typeById, line, field = 'roomTypeId') {
  const type = typeById.get(line.roomTypeId);
  if (!type) throw new ValidationError('Seçilen oda tipi bulunamadı ya da silinmiş', { field });
  if (!fitsCapacity(line, type)) {
    throw new ValidationError(
      `${type.name} en fazla ${type.capacityAdults} yetişkin ve ${type.capacityChildren} çocuk alır; ` +
        `${line.adults} yetişkin, ${line.children} çocuk sığmaz. Başka tip seçin ya da odayı bölün.`,
      { field: 'adults' },
    );
  }
  return type;
}

/**
 * Acente adına satış (modül 29): acenteyi **paylaşımlı** kilitler ve kontrat /
 * stop-sale durumunu kilit altında okur. Oda tipi kilidinden sonra çağrılır
 * (kilit sırası: rezervasyon → oda tipi → acente). Acente yoksa `null`.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {{ currency: string }} hotel
 * @param {string | null | undefined} agencyId
 * @param {{ checkIn: Date | string, checkOut: Date | string }} stay
 */
export async function agencySaleFor(tx, hotelId, hotel, agencyId, stay) {
  if (!agencyId) return null;
  if (!(await lockAgencies(tx, hotelId, [agencyId], { shared: true })).has(agencyId)) {
    throw new AgencySaleError('Acente bulunamadı', 'AGENCY_NOT_FOUND');
  }
  return loadAgencySale(tx, hotelId, agencyId, { checkIn: stay.checkIn, checkOut: stay.checkOut, hotelCurrency: hotel.currency });
}

/**
 * Bir oda satırının gece fiyatları: elle fiyat (dağıtılır), acente kontratı ya da
 * otelin sistem fiyatı. Acente satırında stop-sale elle fiyatla da aşılmaz;
 * kontrat / pansiyon fiyatı yokluğu yalnızca sistem fiyatında engeldir.
 *
 * @param {object} args
 * @param {{ basePrice: string, name: string }} args.type
 * @param {{ roomTypeId: string, boardType: string, adults?: number, children?: number }} args.room
 * @param {{ checkIn: Date, checkOut: Date }} args.stay
 * @param {Array<{ name: string, startDate: Date | string, endDate: Date | string, multiplier: string }>} args.seasons
 * @param {Array<object>} [args.ratePlans] oda tipi × pansiyon × dönem fiyat planları (modül 28)
 * @param {{ total: string } | null} args.manual
 * @param {Awaited<ReturnType<typeof agencySaleFor>>} args.agencySale
 * @param {{ nightlyPrice: string, name: string } | null} [args.pkg] seçilen paket (modül 28)
 * @returns {{ nights: ReturnType<typeof priceStay>['nights'], total: string }}
 */
function priceRoomLine({ type, room, stay, seasons, ratePlans = [], adjustments = null, manual, agencySale, pkg = null }) {
  const days = agencySale ? stayDays(stay.checkIn, stay.checkOut) : [];
  const line = { roomTypeId: room.roomTypeId, roomTypeName: type.name, boardType: room.boardType, days };
  if (manual) {
    agencySale?.assertSellable({ ...line, requireRate: false });
    return { nights: distributeTotal(manual.total, eachNight(stay.checkIn, stay.checkOut)), total: manual.total };
  }
  if (agencySale) {
    const nights = agencySale.price(line);
    return { nights, total: totalOf(nights) };
  }
  // Paket (modül 28): oda gece fiyatı paketin sabit gecelik fiyatı; pansiyon paketten.
  if (pkg) {
    return pricePackageStay(pkg, stay.checkIn, stay.checkOut);
  }
  // Standart: fiyat planı (varsa) sezon çarpanının yerine geçer; kişi başı ek dahil.
  return priceStay({
    basePrice: type.basePrice,
    seasons,
    ratePlans,
    adjustments,
    roomTypeId: room.roomTypeId,
    boardType: room.boardType,
    occupancy: { adults: room.adults, children: room.children },
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
  });
}

/**
 * Promosyonlu satış bağlamı (modül 31): acente satışında ve elle fiyatta yok
 * (kontrat fiyatı ve elle fiyat nettir). Kupon kilitli okunur (kilit sırası:
 * rezervasyon → oda tipi → acente → kupon); kullanılamayan kupon (yok, kapalı,
 * dolmuş, promosyonu yayında değil) yer aramadan önce reddedilir.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {{ businessDate: Date, couponCode?: string | null, agencySale: object | null, manual: object | null }} context
 */
export async function promotionSaleFor(tx, hotelId, { businessDate, couponCode, agencySale, manual }) {
  if (agencySale || manual) {
    if (couponCode) {
      throw agencySale
        ? new PromotionError('Acente satışında kupon kullanılmaz (kontrat fiyatı nettir)', 'PROMO_AGENCY')
        : new PromotionError('Elle fiyat girilen rezervasyonda kupon kullanılmaz', 'PROMO_MANUAL_PRICE');
    }
    return null;
  }
  const sale = await loadPromotionSale(tx, hotelId, { bookedOn: toIsoDay(businessDate), couponCode: couponCode ?? null, lock: true });
  sale.assertCouponUsable();
  return sale;
}

/** Kanaldan gelen (satılmış) ve eski sistemden aktarılan rezervasyon en az geceye takılmaz. */
const MIN_STAY_EXEMPT_SOURCES = new Set(['OTA', 'MIGRATION']);

/**
 * Fiyat planının en az gecesinden kısa konaklama reddedilir (web sitesi, API, resepsiyon); resepsiyon fiyatı elle
 * belirleyerek (yetki + gerekçe) geçer.
 * @param {Parameters<typeof minStayShortfall>[0]} ratePlans @param {{ roomTypeId: string, boardType: string }} room
 * @param {{ checkIn: Date | string, checkOut: Date | string }} stay @param {string | undefined} source
 */
function assertMinStay(ratePlans, room, stay, source) {
  if (source && MIN_STAY_EXEMPT_SOURCES.has(source)) return;
  const shortfall = minStayShortfall(ratePlans, { roomTypeId: room.roomTypeId, boardType: room.boardType, checkIn: stay.checkIn, checkOut: stay.checkOut });
  if (!shortfall) return;
  const plan = shortfall.planName ? ` ("${shortfall.planName}" fiyat planı)` : '';
  throw new ValidationError(`Bu tarihlerde en az ${shortfall.minStay} gece konaklama gerekir${plan}; seçilen ${shortfall.nights} gece.`, { field: 'checkOut', minStay: shortfall.minStay });
}

/**
 * Oda satırlarının fiyatı ve indirimi (satırlarla aynı sırada). Kupon girildiyse
 * en az bir odaya uymalı (uymuyorsa sebebiyle reddedilir; daha avantajlı bir
 * promosyon yüzünden kullanılmıyorsa red değildir) ve kullanıldığı oda sayısı
 * kadar hakkı olmalı.
 *
 * @param {object} args `minStayExempt`: oda arkadaşı (paket C) — oda zaten satıldı, onun kaç gece kaldığı en az geceye takılmaz
 * @returns {Array<{ nights: Array<object & { discount: string }>, total: string, offer: import('../promotions/rules.js').Offer | null }>}
 */
export function priceRooms({ rooms, typeById, stay, seasons, ratePlans, adjustments, manual, agencySale, promo, source, minStayExempt = false }) {
  const priced = rooms.map((room) => {
    // Standart satışta fiyat planının en az gecesi (modül 28); elle fiyat (yetki + gerekçe) bunu aşar.
    if (!manual && !agencySale && !room.pkg && !minStayExempt) assertMinStay(ratePlans, room, stay, source);
    const listed = priceRoomLine({ type: typeById.get(room.roomTypeId), room, stay, seasons, ratePlans, adjustments, manual, agencySale, pkg: room.pkg ?? null });
    // Paketli oda net demet fiyatıdır: promosyon / kupon uygulanmaz (acente ve elle fiyat gibi).
    if (!promo || room.pkg) return { nights: applyOffer(listed.nights, null), total: listed.total, offer: null, coupon: null };
    const plan = promo.offerFor({ roomTypeId: room.roomTypeId, boardType: room.boardType, source, checkIn: toIsoDay(stay.checkIn), nights: listed.nights });
    const nights = applyOffer(listed.nights, plan.offer);
    return { nights, total: totalOf(nights), offer: plan.offer, coupon: plan.coupon };
  });
  if (promo?.coupon) {
    const using = priced.filter((room) => room.offer?.couponId).length;
    const unfit = priced.find((room) => room.coupon?.status === 'NOT_APPLICABLE');
    if (using === 0 && unfit && !priced.some((room) => room.coupon?.status === 'NOT_BETTER')) {
      throw new PromotionError(unfit.coupon.issue.message, unfit.coupon.issue.code);
    }
    promo.assertCouponCapacity(using);
  }
  return priced.map(({ coupon, ...room }) => room);
}

/**
 * Rezervasyonun promosyon alanları. Teklif yoksa alanlar boşalır.
 * @param {import('../promotions/rules.js').Offer | null} offer
 * @param {string | null} bookedOn teklifin satış günü (kopyada; erken rezervasyon günü buna göre)
 */
function promotionData(offer, bookedOn) {
  if (!offer) return { promotionId: null, couponId: null, promotionTerms: Prisma.DbNull, discountTotal: '0.00' };
  return { promotionId: offer.terms.id, couponId: offer.couponId, promotionTerms: { ...offer.terms, bookedOn }, discountTotal: offer.total };
}

/**
 * Gecelerin liste fiyatı (indirimsiz): `amount + discount`.
 * @param {Array<{ date: Date, amount: unknown, discount?: unknown, baseRate: unknown, multiplier: unknown, seasonName: string | null }>} nights
 */
export function listedNights(nights) {
  return nights.map((night) => ({
    date: toIsoDay(night.date),
    amount: toMoneyString(toDecimal(String(night.amount)).plus(toDecimal(String(night.discount ?? 0)))),
    baseRate: night.baseRate === null ? null : money(night.baseRate),
    multiplier: multiplierText(night.multiplier),
    seasonName: night.seasonName,
  }));
}

/**
 * Gelmedi ücreti: ilk gecenin fiyatı. Promosyonlu rezervasyonda gelmeyen
 * misafirin konaklaması tek geceye iner: kopyadaki koşullar (en az gece,
 * "X kal Y öde"…) o tek gece için yeniden denetlenir; tutmuyorsa gecenin liste
 * fiyatı (modül 31 kararı: kısalınca indirim geri alınır).
 *
 * @param {{ promotionTerms: any, roomTypeId: string, boardType: string, source: string }} row
 * @param {Array<{ date: Date | string, amount: unknown, discount?: unknown }>} nights
 */
function noShowCharge(row, nights) {
  const plain = nights.map((night) => ({ date: toIsoDay(night.date), amount: money(night.amount) }));
  if (!row.promotionTerms || nights.length === 0) return noShowFee(plain);
  const first = [...nights].sort((a, b) => toUtcDayStart(a.date) - toUtcDayStart(b.date))[0];
  const date = toIsoDay(first.date);
  const gross = toMoneyString(toDecimal(String(first.amount)).plus(toDecimal(String(first.discount ?? 0))));
  const terms = row.promotionTerms;
  const result = evaluatePromotion(
    terms,
    { bookedOn: terms.bookedOn, checkIn: date, days: [date], roomTypeId: row.roomTypeId, boardType: row.boardType, source: row.source },
    [{ date, gross }],
  );
  return result.issue ? gross : toMoneyString(toDecimal(gross).minus(toDecimal(result.total)));
}

/**
 * Değişikliğin yeni overbooking yaratıp yaratmadığı (çağıranın transaction'ında,
 * oda tipleri kilitliyken).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {{ roomTypeIds: string[], from: Date, to: Date, apply: (reservations: object[]) => object[] }} change
 */
export async function overbookingViolations(tx, hotelId, { roomTypeIds, from, to, apply, agencyId = null, businessDate }) {
  const snap = await loadInventorySnapshot(tx, hotelId, from, to, { roomTypeIds });
  const before = buildAvailabilityCalendar({ ...snap, from, to, roomTypeIds });
  const after = buildAvailabilityCalendar({ ...snap, reservations: apply(snap.reservations), from, to, roomTypeIds });
  // Allotment (modül 30): başka acentelere tutulan (release edilmemiş,
  // kullanılmamış) kota bu satışa kapalı sayılır. Satışı yapan acentenin kendi
  // kotası düşülmez; kota dolunca acente genel havuzdan devam eder (garanti,
  // tavan değil). Kullanım anlık görüntüdeki acenteli rezervasyonlardan türetilir.
  const holds = await holdsForSale(tx, hotelId, {
    from,
    to,
    days: after.days,
    roomTypeIds,
    saleAgencyId: agencyId,
    today: businessDate ?? (await getBusinessDate(hotelId)),
    agencyStays: snap.reservations,
  });
  return findNewOverbooking(before, after, roomTypeIds, holds);
}

/**
 * Yer yok hatası: hangi tipte, hangi gecede, kaç oda eksik.
 * @param {ReturnType<typeof findNewOverbooking>} violations
 * @param {Map<string, { code: string, name: string }>} typeById
 */
export function noAvailabilityError(violations, typeById) {
  const first = violations[0];
  const type = typeById.get(first.roomTypeId);
  const nights = new Set(violations.map((violation) => violation.day)).size;
  return new ConflictError(
    `${type?.name ?? 'Seçilen tip'} için ${dotted(first.day)} gecesi${nights > 1 ? ` (ve ${nights - 1} gece daha)` : ''} yer yok: ` +
      `${first.sellable} satılabilir odanın hepsi dolu` +
      // Allotment (modül 30): fiziksel oda var ama başka acenteye tutulu.
      `${first.held > 0 ? ` (${first.held} oda acente kotasında tutulu)` : ''}. ` +
      `Başka tip ya da tarih seçin ya da misafiri bekleme listesine alın.`,
    'NO_AVAILABILITY',
    { shortfall: shortfallDetails(violations, typeById) },
  );
}

/**
 * @param {ReturnType<typeof findNewOverbooking>} violations
 * @param {Map<string, { code: string, name: string }>} typeById
 */
function shortfallDetails(violations, typeById) {
  return violations.slice(0, SHORTFALL_SAMPLE).map((violation) => ({
    day: violation.day,
    roomTypeId: violation.roomTypeId,
    roomTypeCode: typeById.get(violation.roomTypeId)?.code ?? null,
    sellable: violation.sellable,
    demand: violation.demand,
  }));
}

/**
 * Tekil onay kodları (çağıranın transaction'ında). Kod uzayı çok büyük;
 * yine de yazmadan önce denetlenir — tekil kısıt ihlali transaction'ı
 * kullanılamaz hâle getirirdi.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelCode
 * @param {number} count
 */
async function uniqueConfirmationCodes(tx, hotelCode, count) {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const codes = new Set();
    while (codes.size < count) codes.add(generateConfirmationCode(hotelCode, randomBytes));
    const taken = await tx.reservation.findMany({ where: { confirmationCode: { in: [...codes] } }, select: { id: true } });
    const takenGroup = await tx.reservationGroup.findMany({ where: { code: { in: [...codes] } }, select: { id: true } });
    if (taken.length === 0 && takenGroup.length === 0) return [...codes];
  }
  throw new AppError('Onay kodu üretilemedi; lütfen tekrar deneyin', { statusCode: 503, code: 'CODE_EXHAUSTED' });
}

/**
 * Gece satırlarını yazar.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {Array<{ date: string, amount: string, baseRate: string | null, multiplier: string | null, seasonName: string | null, discount?: string }>} nights
 */
export function writeNights(tx, hotelId, reservationId, nights) {
  if (nights.length === 0) return Promise.resolve();
  return tx.reservationNight.createMany({
    data: nights.map((night) => ({
      hotelId,
      reservationId,
      date: new Date(`${night.date}T00:00:00.000Z`),
      amount: night.amount,
      baseRate: night.baseRate,
      multiplier: night.multiplier,
      seasonName: night.seasonName,
      discount: night.discount ?? '0.00',
    })),
  });
}

/** Prisma hatası istek kimliği tekilliğinden mi? */
export function isDuplicateRequest(error) {
  const text = `${error?.message ?? ''} ${JSON.stringify(error?.meta ?? {})}`;
  return error?.code === 'P2002' && text.includes('requestId');
}

/**
 * Rezervasyonu kilitler (oda arkadaşlarıyla birlikte, paket C) ve yükler; sürüm eskiyse 409, yoksa 404.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {Date | undefined} expectedUpdatedAt
 */
export async function lockForWrite(tx, hotelId, reservationId, expectedUpdatedAt) {
  await lockWithSharers(tx, hotelId, reservationId);
  const row = await tx.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: { ...RESERVATION_SELECT, nights: { select: NIGHT_SELECT, orderBy: { date: 'asc' } } },
  });
  if (!row) throw new NotFoundError('Rezervasyon bulunamadı');
  if (expectedUpdatedAt && row.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new StaleWriteError();
  return row;
}

/**
 * @param {'edit' | 'confirm' | 'cancel' | 'noShow' | 'reinstate'} action
 * @param {object} row
 * @param {Date} businessDate
 */
function assertAction(action, row, businessDate) {
  const reason = reservationActionError(action, row, businessDate);
  if (reason) throw new ConflictError(reason, 'INVALID_STATUS', { status: row.status });
}

/* ══════════════════ Açma ══════════════════ */

/**
 * @typedef {{
 *   allowOverbooking?: boolean,
 *   createdBy?: string,
 *   canOverridePrice?: boolean,
 *   approvalAllowed?: boolean,
 *   assignReason?: string,
 *   onCreated?: (tx: import('@prisma/client').Prisma.TransactionClient, stage: Function, reservationId: string) => Promise<void>,
 * }} CreateOptions
 *
 * `approvalAllowed: false`: yer yoksa politika ne olursa olsun reddedilir
 * (kanal istekleri, onaydan dönen istekler).
 *
 * `onCreated`: rezervasyon (ve verildiyse oda ataması) yazıldıktan sonra AYNI transaction'da çağrılır — çekirdeğin
 * üstüne kurulan kayıt (ör. yurtta dönemlik kayıt ve taksit planı, modül 65) rezervasyonla birlikte yazılır ya da
 * hiçbiri yazılmaz. Aynı istek kimliğiyle tekrar gönderimde (var olan rezervasyon döner) çağrılmaz.
 */

/**
 * Aynı istek kimliğiyle açılmış rezervasyon ya da bekleyen kapasite onayı.
 * @param {string} hotelId
 * @param {string} requestId
 */
export async function findPriorOutcome(hotelId, requestId) {
  const existing = await prisma.reservation.findFirst({
    where: { hotelId, requestId: { in: [requestId, `${requestId}:0`] } },
    select: { id: true, groupId: true },
  });
  if (existing) return { outcome: 'EXISTING', reservationId: existing.id, groupId: existing.groupId };
  const approval = await prisma.approval.findFirst({
    where: { hotelId, entityType: RESERVATION_REQUEST_ENTITY, entityId: requestId, status: 'PENDING' },
    select: { id: true },
  });
  if (approval) return { outcome: 'APPROVAL_PENDING', approvalId: approval.id };
  return null;
}

/**
 * Kilit alındıktan sonra aynı istek kimliğinin sonucu (transaction içinden).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {string} requestId
 */
export async function findDuplicateInTransaction(tx, hotelId, requestId) {
  const existing = await tx.reservation.findFirst({
    where: { hotelId, requestId: { in: [requestId, `${requestId}:0`] } },
    select: { id: true, groupId: true },
  });
  if (existing) return { outcome: 'EXISTING', reservationId: existing.id, groupId: existing.groupId };
  const approval = await tx.approval.findFirst({
    where: { hotelId, entityType: RESERVATION_REQUEST_ENTITY, entityId: requestId, status: 'PENDING' },
    select: { id: true },
  });
  return approval ? { outcome: 'APPROVAL_PENDING', approvalId: approval.id } : null;
}

/**
 * Yer yok, politika "onaya gönder": istek onay kuyruğuna yazılır. Misafir
 * kartı bu noktada belirlenmiştir (onayda yeniden eşleştirme yapılmaz).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {object} context
 */
async function sendToApproval(tx, stage, { hotelId, hotel, kind, input, guest, rooms, violations, typeById, total, createdBy }) {
  const typeSummary = [...new Set(rooms.map((room) => typeById.get(room.roomTypeId)?.code ?? '?'))].join(', ');
  const stayText = `${dotted(input.checkIn)} – ${dotted(input.checkOut)}`;
  const nowMs = Date.now();
  const arrivalEnd = toUtcDayStart(input.checkIn) + DAY_MS;
  // Giriş günü geçtikten sonra verilen onay anlamsız: süre en geç girişin bitiminde dolar.
  const expiresInMs = Math.max(60_000, Math.min(APPROVAL_DEFAULT_TTL_MS, arrivalEnd - nowMs));

  const request = {
    kind,
    input: { ...input, guestId: guest.id, guest: null, forceNewGuest: false, checkIn: toIsoDay(input.checkIn), checkOut: toIsoDay(input.checkOut), acceptDuplicateVoucher: true },
    createdBy,
    // Elle fiyat yetkisi istek anında denetlendi; onayda yeniden sorulmaz.
    canOverridePrice: input.manualTotal !== null && input.manualTotal !== undefined,
  };
  const outcome = await requestApproval(tx, stage, {
    hotelId,
    type: 'OVERBOOKING',
    summary: `${guestFullName(guest)} · ${typeSummary} · ${stayText}${rooms.length > 1 ? ` · ${rooms.length} oda` : ''}`.slice(0, 200),
    reason:
      `Kapasite aşımı: ${violations.length} gecede yer yok (ilk gece ${dotted(violations[0].day)}: ` +
      `${violations[0].sellable} satılabilir oda, ${violations[0].demand} rezervasyon). Onaylanırsa rezervasyon kapasite aşılarak açılır.`,
    data: {
      Misafir: guestFullName(guest),
      ...(input.groupName ? { Grup: input.groupName } : {}),
      Konaklama: stayText,
      Oda: rooms.length > 1 ? `${rooms.length} oda (${typeSummary})` : typeSummary,
      Kişi: `${rooms.reduce((sum, room) => sum + room.adults, 0)} yetişkin, ${rooms.reduce((sum, room) => sum + room.children, 0)} çocuk`,
      'Aşılan geceler': shortfallDetails(violations, typeById)
        .map((row) => `${dotted(row.day)} ${row.roomTypeCode}: ${row.sellable} oda / ${row.demand + 1} talep`)
        .join('; '),
      [APPROVAL_REQUEST_KEY]: request,
    },
    amount: total,
    currency: hotel.currency,
    entityType: RESERVATION_REQUEST_ENTITY,
    entityId: input.requestId,
    requestedBy: createdBy,
    expiresInMs,
  });
  return { outcome: 'APPROVAL_REQUESTED', approvalId: outcome.approvalId };
}

/**
 * Rezervasyonları yazar (tek ya da grup): gece fiyatları, denetim izi, olaylar.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {object} context
 * @returns {Promise<string[]>} rezervasyon kimlikleri
 */
export async function insertReservations(tx, stage, { hotelId, hotel, input, guest, rooms, pricing, bookedOn, createdBy, groupId, manual, agencySale, profile, shareId = null }) {
  const codes = await uniqueConfirmationCodes(tx, hotel.code, rooms.length);
  const now = new Date();
  const ids = [];
  for (const [index, room] of rooms.entries()) {
    const priced = pricing[index];
    const row = await tx.reservation.create({
      data: {
        hotelId,
        // Satır misafiri (modül 30, rooming list) varsa oda onun kartına açılır.
        guestId: room.guestRow?.id ?? guest.id,
        roomTypeId: room.roomTypeId,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        adults: room.adults,
        children: room.children,
        boardType: room.boardType,
        packageId: room.packageId ?? null,
        status: input.status,
        // Acente adına açılan rezervasyonun kaynağı her zaman "Acente"dir (raporlar buna dayanır).
        source: agencySale ? 'AGENCY' : input.source,
        agencyId: agencySale?.agency.id ?? null,
        // Açık API ile açıldıysa uygulama (modül 61): yalnız o uygulama değiştirip iptal edebilir.
        apiClientId: input.apiClientId ?? null,
        // Komisyon oranı açılışta kopyalanır: kart sonradan değişse de bu rezervasyon etkilenmez.
        agencyCommissionPct: agencySale?.commissionPct ?? null,
        // Promosyon (modül 31): koşullarıyla kopyalanır; geceler indirimli.
        ...(priced.offer ? promotionData(priced.offer, bookedOn) : {}),
        // Kanaldan geldiyse (modül 33) kanal rezervasyonu ve oradaki oda sırası.
        ...(input.channelBookingId ? { channelBookingId: input.channelBookingId, channelRoomIndex: input.channelRoomIndex ?? index } : {}),
        totalPrice: manual ? manual.total : priced.total,
        currency: hotel.currency,
        priceMode: manual ? 'MANUAL' : 'CALCULATED',
        priceNote: manual ? manual.note : null,
        notes: input.notes ?? null,
        ...profile,
        confirmationCode: codes[index],
        requestId: room.requestId,
        groupId: groupId ?? null,
        shareId,
        createdBy,
        confirmedAt: input.status === 'CONFIRMED' ? now : null,
      },
      select: RESERVATION_SELECT,
    });
    await writeNights(tx, hotelId, row.id, priced.nights);
    await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: row.id, action: 'CREATE', after: snapshot(row) });
    await stage('reservation.created', {
      ...stayPayload(row),
      roomId: room.roomId ?? null,
      groupId: groupId ?? null,
      source: row.source,
      requestId: row.requestId ?? null,
      agencyId: row.agencyId ?? null,
    });
    ids.push(row.id);
  }
  return ids;
}

/**
 * Bekleme listesi kaydını rezervasyona çevrildi olarak kapatır.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {string} hotelId
 * @param {string} waitlistId
 * @param {string} reservationId
 * @param {string} actor
 */
async function convertWaitlistEntry(tx, stage, hotelId, waitlistId, reservationId, actor) {
  if (!(await lockWaitlistEntries(tx, hotelId, [waitlistId])).has(waitlistId)) {
    throw new NotFoundError('Bekleme listesi kaydı bulunamadı');
  }
  const entry = await tx.waitlistEntry.findFirst({ where: { id: waitlistId, hotelId }, select: { id: true, status: true } });
  if (!WAITLIST_OPEN_STATUSES.includes(entry.status)) {
    throw new ConflictError('Bu bekleme listesi kaydı zaten kapanmış', 'WAITLIST_CLOSED');
  }
  await tx.waitlistEntry.update({
    where: { id: waitlistId },
    data: { status: 'CONVERTED', reservationId, closedAt: new Date(), closedBy: actor },
  });
  await recordAudit(tx, {
    hotelId,
    entity: 'WaitlistEntry',
    entityId: waitlistId,
    action: 'UPDATE',
    before: { status: entry.status },
    after: { status: 'CONVERTED', reservationId },
  });
  await stage('waitlist.changed', { hotelId, waitlistId, status: 'CONVERTED' });
}

/**
 * Tek rezervasyon açar.
 *
 * Dönüş `outcome`:
 * - `CREATED` / `EXISTING` (aynı istek kimliği) → `reservation`
 * - `APPROVAL_REQUESTED` / `APPROVAL_PENDING` → `approvalId` (yer yok, politika onay)
 *
 * @param {string} hotelId
 * @param {object} input `createReservationSchema` çıktısı
 * @param {CreateOptions} [options]
 */
export async function createReservation(hotelId, input, options = {}) {
  const prior = await findPriorOutcome(hotelId, input.requestId);
  if (prior) return withReservation(hotelId, prior);

  const context = await loadContext(hotelId);
  const { hotel, businessDate, seasons, ratePlans, adjustments, typeById } = context;
  assertArrivalNotPast(input.checkIn, businessDate);
  assertWalkInToday(input, businessDate);
  assertLineFits(typeById, input);
  const manual = manualPrice(input, options);
  const createdBy = options.createdBy ?? currentActor();

  let result;
  try {
    result = await writeWithEvents(async (tx, stage) => {
      await lockRoomTypes(tx, hotelId, [input.roomTypeId]);
      // Aynı istek kimliğiyle eşzamanlı gelen gönderim kilidi bekledi: ilki bu
      // arada açıldıysa ikinci rezervasyon (ve ikinci misafir kartı) açılmaz.
      const duplicate = await findDuplicateInTransaction(tx, hotelId, input.requestId);
      if (duplicate) return duplicate;
      // Acente satışı (modül 29): pasif acente, stop-sale ve kontratta fiyatı olmayan gece
      // yer aramadan önce reddedilir (yer olmayan satış onaya da gönderilmez).
      const agencySale = await agencySaleFor(tx, hotelId, hotel, input.agencyId, input);
      agencySale?.assertActive();
      const profile = profileFor({ input, agencySale, isGroup: false, manual });
      await assertVoucherUnused(tx, hotelId, { agencyId: agencySale?.agency.id ?? null, voucherKey: profile.voucherKey, accept: input.acceptDuplicateVoucher });
      // Promosyon ve kupon (modül 31): uymayan ya da dolmuş kupon da yer aramadan önce reddedilir.
      const promo = await promotionSaleFor(tx, hotelId, { businessDate, couponCode: input.couponCode, agencySale, manual });
      const rooms = await applyPackages(tx, hotelId, [{ ...pickLine(input), requestId: input.requestId, roomId: input.roomId ?? null }]);
      const pricing = priceRooms({ rooms, typeById, stay: input, seasons, ratePlans, adjustments, manual, agencySale, promo, source: input.source });
      const { guest } = await resolveGuest(tx, hotelId, input, hotel);

      const violations = await overbookingViolations(tx, hotelId, {
        roomTypeIds: [input.roomTypeId],
        from: input.checkIn,
        to: input.checkOut,
        apply: (reservations) => [...reservations, ...placeholders(rooms, input)],
        agencyId: input.agencyId ?? null,
        businessDate,
      });
      if (violations.length > 0 && !options.allowOverbooking) {
        if (input.roomId) throw noAvailabilityError(violations, typeById);
        if (hotel.overbookingPolicy === 'APPROVAL' && options.approvalAllowed !== false) {
          return sendToApproval(tx, stage, { hotelId, hotel, kind: 'single', input, guest, rooms, violations, typeById, total: pricing[0].total, createdBy });
        }
        throw noAvailabilityError(violations, typeById);
      }
      // İzinli kapasite aşımı (onaylanmış istek, kanalda zaten satılmış rezervasyon): çağıran uyarı düşürür.
      const overbooked = violations.length > 0;

      const [reservationId] = await insertReservations(tx, stage, {
        hotelId,
        hotel,
        input,
        guest,
        rooms,
        pricing,
        bookedOn: toIsoDay(businessDate),
        createdBy,
        manual,
        agencySale,
        profile,
      });
      if (input.waitlistId) await convertWaitlistEntry(tx, stage, hotelId, input.waitlistId, reservationId, createdBy);
      if (input.roomId) {
        await assignRoomInTransaction(tx, stage, hotelId, reservationId, input.roomId, { businessDate, reason: options.assignReason ?? 'Oda planından açıldı' });
      }
      if (options.onCreated) await options.onCreated(tx, stage, reservationId);
      return { outcome: 'CREATED', reservationId, overbooked };
    });
  } catch (error) {
    if (isDuplicateRequest(error)) return withReservation(hotelId, await findPriorOutcome(hotelId, input.requestId));
    rethrowPrismaError(error);
  }
  return withReservation(hotelId, result);
}

/**
 * Grup rezervasyonu: bütün odalar tek transaction'da açılır; biri açılamazsa
 * hiçbiri açılmaz. Odalar ayrı rezervasyonlardır (her biri kendi onay
 * koduyla), grup kaydı onları bağlar. Misafir grubun sorumlusudur.
 *
 * `groupId` verilirse (107, paket C) odalar var olan gruba eklenir: aynı
 * müsaitlik, fiyat ve onay yolundan geçer, grubun ana hesabı varsa ona bağlanır.
 *
 * @param {string} hotelId
 * @param {object} input `createGroupReservationSchema` çıktısı
 * @param {CreateOptions} [options]
 */
export async function createGroupReservation(hotelId, input, options = {}) {
  const prior = await findPriorOutcome(hotelId, input.requestId);
  if (prior) return withReservation(hotelId, prior);

  const context = await loadContext(hotelId);
  const { hotel, businessDate, seasons, ratePlans, adjustments, typeById } = context;
  assertArrivalNotPast(input.checkIn, businessDate);
  assertWalkInToday(input, businessDate);
  input.lines.forEach((line, index) => assertLineFits(typeById, line, `lines.${index}.roomTypeId`));
  const rooms = expandGroupLines(input.lines).map((room, index) => ({ ...room, requestId: `${input.requestId}:${index}`, roomId: null }));
  if (rooms.length > MAX_GROUP_ROOMS) throw new ValidationError(`Tek grupta en fazla ${MAX_GROUP_ROOMS} oda açılabilir`, { field: 'lines' });
  const roomTypeIds = [...new Set(rooms.map((room) => room.roomTypeId))];
  const createdBy = options.createdBy ?? currentActor();

  let result;
  try {
    result = await writeWithEvents(async (tx, stage) => {
      const existing = input.groupId ? await lockGrowingGroup(tx, hotelId, input.groupId, rooms.length) : null;
      await lockRoomTypes(tx, hotelId, roomTypeIds);
      const duplicate = await findDuplicateInTransaction(tx, hotelId, input.requestId);
      if (duplicate) return duplicate;
      // Paket seçili satırlarda pansiyon ve fiyat paketten gelir (modül 28).
      const applied = await applyPackages(tx, hotelId, rooms);
      // Acente grubu (modül 29): her oda satırı kendi oda tipi + pansiyonunun kontrat fiyatını alır;
      // biri satılamıyorsa grubun hiçbiri açılmaz.
      const agencySale = await agencySaleFor(tx, hotelId, hotel, input.agencyId, input);
      agencySale?.assertActive();
      const profile = profileFor({ input, agencySale, isGroup: true, manual: null });
      await assertVoucherUnused(tx, hotelId, { agencyId: agencySale?.agency.id ?? null, voucherKey: profile.voucherKey, accept: input.acceptDuplicateVoucher });
      // Promosyon (modül 31): her oda kendi tipi + pansiyonuyla değerlendirilir; kupon her odada bir kullanım.
      const promo = await promotionSaleFor(tx, hotelId, { businessDate, couponCode: input.couponCode, agencySale, manual: null });
      const pricing = priceRooms({ rooms: applied, typeById, stay: input, seasons, ratePlans, adjustments, manual: null, agencySale, promo, source: input.source });
      const { guest } = await resolveGuest(tx, hotelId, input, hotel);
      // Satır misafirleri (modül 30, rooming list): misafiri verilen oda kendi
      // kartına açılır (iletişimsiz kart olabilir; iletişim grup sorumlusunda).
      // `forceNewGuest`: isim çakışması tek odayı değil bütün grubu düşürürdü;
      // aynı ad + iletişim yine mevcut kartı bulur.
      const withGuests = await resolveLineGuests(tx, hotelId, applied, hotel);

      const violations = await overbookingViolations(tx, hotelId, {
        roomTypeIds,
        from: input.checkIn,
        to: input.checkOut,
        apply: (reservations) => [...reservations, ...placeholders(applied, input)],
        agencyId: input.agencyId ?? null,
        businessDate,
      });
      if (violations.length > 0 && !options.allowOverbooking) {
        if (hotel.overbookingPolicy === 'APPROVAL' && options.approvalAllowed !== false) {
          return sendToApproval(tx, stage, {
            hotelId,
            hotel,
            kind: 'group',
            input: existing ? { ...input, groupName: existing.name } : input,
            guest,
            rooms: applied,
            violations,
            typeById,
            total: totalOf(pricing.map((room) => ({ amount: room.total }))),
            createdBy,
          });
        }
        throw noAvailabilityError(violations, typeById);
      }

      const group = existing ?? (await openGroup(tx, { hotelId, hotel, input, createdBy }));
      await recordAudit(tx, {
        hotelId,
        entity: 'ReservationGroup',
        entityId: group.id,
        action: existing ? 'UPDATE' : 'CREATE',
        ...(existing ? { before: { rooms: existing.rooms } } : {}),
        after: { ...(existing ? {} : { code: group.code, name: input.groupName }), rooms: (existing?.rooms ?? 0) + rooms.length, guestId: guest.id },
      });
      const ids = await insertReservations(tx, stage, {
        hotelId,
        hotel,
        input,
        guest,
        rooms: withGuests,
        pricing,
        bookedOn: toIsoDay(businessDate),
        createdBy,
        groupId: group.id,
        manual: null,
        agencySale,
        profile,
      });
      if (existing) {
        await enrollGroupStays(tx, stage, { hotelId, groupId: group.id, reservationIds: ids });
      } else if (input.masterAccount) {
        await setGroupAccountInTx(tx, stage, { hotelId, groupId: group.id, routeTypes: input.masterAccount.routeTypes, reservationIds: ids });
      }
      if (input.waitlistId) await convertWaitlistEntry(tx, stage, hotelId, input.waitlistId, ids[0], createdBy);
      return { outcome: 'CREATED', reservationId: ids[0], groupId: group.id };
    }, { timeout: GROUP_TRANSACTION_TIMEOUT_MS });
  } catch (error) {
    if (isDuplicateRequest(error)) return withReservation(hotelId, await findPriorOutcome(hotelId, input.requestId));
    rethrowPrismaError(error);
  }
  return withReservation(hotelId, result);
}

/**
 * Yeni grup kaydı.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ hotelId: string, hotel: any, input: any, createdBy: string }} args
 */
async function openGroup(tx, { hotelId, hotel, input, createdBy }) {
  const [code] = await uniqueConfirmationCodes(tx, hotel.code, 1);
  return tx.reservationGroup.create({
    data: { hotelId, code, name: input.groupName, notes: input.notes ?? null, createdBy },
    select: { id: true, code: true },
  });
}

/**
 * Oda eklenecek grubu (ve ana hesabını) kilitler. Süren rezervasyonu kalmamış gruba oda eklenmez; grubun toplamı üst
 * sınırı aşamaz. Paylaşılan oda bir oda sayılır.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId @param {string} groupId @param {number} adding
 * @returns {Promise<{ id: string, name: string, rooms: number }>}
 */
async function lockGrowingGroup(tx, hotelId, groupId, adding) {
  await lockReservationGroup(tx, hotelId, groupId);
  const group = await tx.reservationGroup.findFirst({
    where: { id: groupId, hotelId, deletedAt: null },
    select: { id: true, name: true, reservations: { where: { deletedAt: null, status: { in: [...GROUP_LIVE_STATUSES] } }, select: { shareId: true } } },
  });
  if (!group) throw new NotFoundError('Grup bulunamadı');
  if (group.reservations.length === 0) {
    throw new ConflictError(`${group.name} grubunun süren rezervasyonu kalmamış; yeni grup rezervasyonu açın.`, 'GROUP_CLOSED');
  }
  const rooms = countRooms(group.reservations);
  if (rooms + adding > MAX_GROUP_ROOMS) {
    throw new ValidationError(`Tek grupta en fazla ${MAX_GROUP_ROOMS} oda olabilir; bu grupta ${rooms} oda var`, { field: 'lines' });
  }
  const account = await tx.houseAccount.findFirst({ where: { hotelId, groupId, isActive: true }, select: { id: true } });
  if (account) await lockHouseAccounts(tx, hotelId, [account.id]);
  return { id: group.id, name: group.name, rooms };
}

/**
 * Yeni rezervasyonun kart alanları (paket A); grup odalarının hepsinde aynıdır.
 * @param {{ input: any, agencySale: Awaited<ReturnType<typeof agencySaleFor>>, isGroup: boolean, manual: { total: string } | null }} args
 */
const profileFor = ({ input, agencySale, isGroup, manual }) =>
  newStayProfile({ input, source: agencySale ? 'AGENCY' : input.source, agency: agencySale?.agency ?? null, isGroup, manualTotal: manual?.total ?? null });

/** Büyük grupta (50 oda × uzun konaklama) gece satırları için daha uzun süre. */
const GROUP_TRANSACTION_TIMEOUT_MS = 30_000;

/**
 * @param {string} hotelId
 * @param {{ outcome: string, reservationId?: string, groupId?: string | null, approvalId?: string }} result
 */
async function withReservation(hotelId, result) {
  if (!result.reservationId) return result;
  const reservation = await getReservation(hotelId, result.reservationId);
  return { ...result, groupId: result.groupId ?? reservation.group?.id ?? null, reservation };
}

/** @param {{ roomTypeId: string, adults: number, children?: number, boardType: string, packageId?: string | null }} input */
const pickLine = (input) => ({
  roomTypeId: input.roomTypeId,
  adults: input.adults,
  children: input.children ?? 0,
  boardType: input.boardType,
  packageId: input.packageId ?? null,
});

/**
 * Seçilen paketi (modül 28) oda satırına uygular: paket yayındaysa pansiyonu
 * paketin pansiyonu olur ve fiyat paketin gecelik fiyatından hesaplanır.
 * Silinmiş / pasif paket seçilemez. Her oda satırı için `tx` ile kilit altında
 * çağrılır (paket ayarı nadir değişir; cache yerine kesin okuma).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {Array<{ packageId?: string | null, boardType: string }>} rooms
 * @returns {Promise<Array<object>>} pkg ve (gerekirse) pansiyonu güncellenmiş odalar
 */
async function applyPackages(tx, hotelId, rooms) {
  const ids = [...new Set(rooms.map((room) => room.packageId).filter(Boolean))];
  if (ids.length === 0) return rooms;
  const found = await tx.package.findMany({ where: { id: { in: ids }, hotelId, deletedAt: null, isActive: true } });
  const byId = new Map(found.map((pkg) => [pkg.id, pkg]));
  return rooms.map((room) => {
    if (!room.packageId) return room;
    const pkg = byId.get(room.packageId);
    if (!pkg) throw new ValidationError('Seçilen paket bulunamadı ya da yayında değil', { field: 'packageId' });
    return { ...room, boardType: pkg.boardType, pkg: { nightlyPrice: pkg.nightlyPrice.toString(), name: pkg.name } };
  });
}

/**
 * Grup satırlarının misafirlerini çözer (modül 30, rooming list): misafiri
 * verilen satır kendi kartına açılır. İletişimsiz (yalnız ad-soyad) kart
 * doğrudan açılır; iletişimli satırda aynı ad + iletişim mevcut kartı bulur,
 * farklı ada kayıtlı iletişim yeni kart açar (`forceNewGuest` — isim çakışması
 * bütün grubu düşürmesin). Misafirsiz satır grup sorumlusuna kalır.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {Array<{ guest?: object | null }>} rooms
 * @param {{ phoneCountryCode: string }} hotel
 */
async function resolveLineGuests(tx, hotelId, rooms, hotel) {
  const resolved = [];
  for (const room of rooms) {
    if (!room.guest) {
      resolved.push(room);
      continue;
    }
    const { guest } = await resolveGuest(tx, hotelId, { guestId: null, guest: room.guest, forceNewGuest: true }, hotel);
    resolved.push({ ...room, guestRow: guest });
  }
  return resolved;
}

/**
 * Düzenlemede paketi çözer (modül 28). Yeni seçim yayında olmalı; mevcut paket
 * değişmediyse (uzatma gibi) pasifleşmiş paketle de fiyatlanır. Paketsizse `null`.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} db
 * @param {string} hotelId
 * @param {string | null} packageId
 * @param {boolean} packageChanged yeni seçildi / değişti mi
 * @returns {Promise<{ nightlyPrice: string, name: string, boardType: string } | null>}
 */
async function resolvePackageForEdit(db, hotelId, packageId, packageChanged) {
  if (!packageId) return null;
  const row = await db.package.findFirst({ where: { id: packageId, hotelId } });
  if (!row || (packageChanged && (row.deletedAt || !row.isActive))) {
    throw new ValidationError('Seçilen paket bulunamadı ya da yayında değil', { field: 'packageId' });
  }
  return { nightlyPrice: row.nightlyPrice.toString(), name: row.name, boardType: row.boardType };
}

/**
 * Müsaitlik hesabına eklenecek yeni rezervasyonlar (henüz yazılmamış).
 * @param {Array<{ roomTypeId: string, adults: number, children: number }>} rooms
 * @param {{ checkIn: Date, checkOut: Date }} stay
 */
const placeholders = (rooms, stay) =>
  rooms.map((room, index) => ({
    id: `new-${index}`,
    roomId: null,
    roomTypeId: room.roomTypeId,
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    roomSince: null,
    status: 'CONFIRMED',
    adults: room.adults,
    children: room.children,
  }));

/**
 * @param {Date} checkIn
 * @param {Date} businessDate
 */
export function assertArrivalNotPast(checkIn, businessDate) {
  if (toUtcDayStart(checkIn) < businessDate.getTime()) {
    throw new ValidationError(`Geçmiş tarihe rezervasyon açılamaz (otelin bugünü ${dotted(businessDate)})`, { field: 'checkIn' });
  }
}

/**
 * Elle fiyat isteniyorsa yetki denetimiyle birlikte.
 * @param {{ manualTotal?: string | null, priceNote?: string | null }} input
 * @param {CreateOptions} options
 */
export function manualPrice(input, options) {
  if (input.manualTotal === null || input.manualTotal === undefined) return null;
  if (!options.canOverridePrice) {
    throw new AppError('Fiyatı elle değiştirme yetkiniz yok', { statusCode: 403, code: 'FORBIDDEN' });
  }
  return { total: input.manualTotal, note: input.priceNote };
}

/* ══════════════════ Düzenleme ══════════════════ */

/**
 * Rezervasyonu düzenler (bkz. `updateReservationSchema`).
 *
 * - Bekleyen / onaylı: tarih, tip, kişi, pansiyon, not, fiyat, indirim.
 * - İçerideki misafir: çıkış tarihi (uzatma / kısaltma), kişi, pansiyon, not.
 * - Atanmış oda yeni hâle uymuyorsa (tip değişti, yeni gecelerde dolu ya da
 *   arızalı, kişi sığmıyor) atama kaldırılır; oda-worker ya da personel yeniden
 *   atar. İçerideki misafirin odası kaldırılamaz: uzatma o odada mümkün
 *   değilse işlem reddedilir (önce oda değişikliği).
 * - Oda paylaşılıyorsa (paket C) oda tipi değişmez ve oda sessizce kaldırılmaz: arkadaşı aynı odada kalıyor. Kanalda
 *   zaten değişmiş rezervasyon (`allowOverbooking`) bunun yerine paylaşımdan ayrılır.
 * - Promosyon (modül 31): fiyat, konaklama ya da pansiyon değişince kopyadaki
 *   koşullar yeniden denetlenir; şart bozulursa indirim kalkar. Kupon eklenebilir
 *   (mevcut indirimden avantajlıysa) ya da indirim kaldırılabilir.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {object} input
 * @param {{ canOverridePrice?: boolean }} [options]
 */
export async function updateReservation(hotelId, reservationId, input, options = {}) {
  return (await applyReservationUpdate(hotelId, reservationId, input, options)).reservation;
}

/**
 * Düzenlemenin kendisi; sonuçta değişip değişmediği ve (izin verildiyse) kapasitenin
 * aşılıp aşılmadığı da döner. `allowOverbooking`: kanalda zaten değişmiş rezervasyon
 * (modül 33) — yer yoksa da yazılır, çağıran uyarı düşürür.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {object} input `updateReservationSchema` çıktısı (`expectedUpdatedAt` verilmezse sürüm denetlenmez)
 * @param {{ canOverridePrice?: boolean, allowOverbooking?: boolean }} [options]
 * @returns {Promise<{ reservation: Awaited<ReturnType<typeof getReservation>>, changed: boolean, overbooked: boolean }>}
 */
export async function applyReservationUpdate(hotelId, reservationId, input, options = {}) {
  const context = await loadContext(hotelId);
  const { businessDate, typeById } = context;
  assertPriceOverride(input, options);
  let changed = false;
  let overbooked = false;

  try {
    await writeWithEvents(async (tx, stage) => {
      changed = false;
      overbooked = false;
      const current = await lockForWrite(tx, hotelId, reservationId, input.expectedUpdatedAt);
      const plan = await planUpdate(tx, { ...context, hotelId, lock: true }, current, input);
      const { inHouse, nextAgencyId, agencyChanged, changedStay, roomTypeIds, agencySale, priced } = plan;
      // Kaynak acenteyle birlikte döner: acente varsa "Acente"; kaldırılınca resepsiyon.
      const nextSource = agencyChanged ? (nextAgencyId ? 'AGENCY' : current.source === 'AGENCY' ? 'UI' : current.source) : current.source;
      // Kart alanları (paket A): fiyattan ve acenteden sonra (pazar bölümü ve cari ödeme bunlara bağlı).
      const profile = nextStayProfile(current, input, {
        source: nextSource,
        agencyId: nextAgencyId,
        agency: agencySale?.agency ?? null,
        agencyChanged,
        total: priced ? priced.total : money(current.totalPrice),
        priceMode: priced ? priced.mode : current.priceMode,
        inHouse,
      });
      if (profile.voucherKey !== current.voucherKey || agencyChanged) {
        await assertVoucherUnused(tx, hotelId, { agencyId: nextAgencyId, voucherKey: profile.voucherKey, groupId: current.groupId, reservationId: current.id, accept: input.acceptDuplicateVoucher });
      }
      const next = { ...plan.next, ...profile };

      // Atanmış oda yeni hâle uyuyor mu? (yazmadan önce: veritabanı çifte
      // rezervasyonu yazma sırasında reddeder ve transaction bozulur)
      let releaseRoom = false;
      const partyChanged = next.adults !== current.adults || next.children !== current.children;
      const sharers = changedStay || partyChanged ? await liveSharers(tx, hotelId, current) : [];
      const shareProblem = sharers.length > 0 ? await shareConflict(tx, hotelId, current, next, sharers) : null;
      if (shareProblem && !options.allowOverbooking) throw shareProblem;
      let leavesShare = Boolean(shareProblem);
      if (current.roomId && (changedStay || partyChanged)) {
        const candidate = { ...next, id: current.id, roomSince: current.roomSince, status: current.status, shareId: leavesShare ? null : current.shareId };
        const conflict = await roomConflictForStay(tx, hotelId, current.roomId, candidate, {
          stayFrom: inHouse ? new Date(Math.max(businessDate.getTime(), toUtcDayStart(current.checkIn))) : undefined,
        });
        if (conflict) {
          if (inHouse) {
            throw new ConflictError(
              `${conflict.message} Misafir içeride olduğu için oda kaldırılamaz; önce oda planından başka odaya taşıyın.`,
              conflict.code,
              conflict.details,
            );
          }
          if (sharers.length > 0 && !options.allowOverbooking) {
            throw new ConflictError(`${conflict.message} Oda paylaşıldığı için oda kaldırılmaz; önce oda planından ikisini birlikte taşıyın ya da paylaşımdan ayırın.`, conflict.code, conflict.details);
          }
          releaseRoom = true;
          leavesShare = sharers.length > 0;
        }
      }

      if (leavesShare && !changedStay) await lockRoomTypes(tx, hotelId, roomTypeIds);
      if (changedStay || leavesShare) {
        const violations = await overbookingViolations(tx, hotelId, {
          roomTypeIds,
          from: new Date(Math.min(toUtcDayStart(current.checkIn), toUtcDayStart(next.checkIn))),
          to: new Date(Math.max(toUtcDayStart(current.checkOut), toUtcDayStart(next.checkOut))),
          apply: (reservations) =>
            reservations.map((row) =>
              row.id === current.id
                ? { ...row, checkIn: next.checkIn, checkOut: next.checkOut, roomTypeId: next.roomTypeId, roomId: releaseRoom ? null : row.roomId, ...(leavesShare ? { shareId: null } : {}) }
                : row,
            ),
          agencyId: nextAgencyId,
          businessDate,
        });
        if (violations.length > 0) {
          if (!options.allowOverbooking) throw noAvailabilityError(violations, typeById);
          overbooked = true;
        }
      }

      const changedFields = changedReservationFields(
        { ...current, totalPrice: money(current.totalPrice), discountTotal: money(current.discountTotal) },
        {
          ...next,
          agencyId: nextAgencyId,
          totalPrice: priced ? priced.total : money(current.totalPrice),
          priceMode: priced ? priced.mode : current.priceMode,
          ...(priced?.promotion
            ? { promotionId: priced.promotion.promotionId, couponId: priced.promotion.couponId, discountTotal: priced.promotion.discountTotal }
            : {}),
        },
      );
      if (releaseRoom) changedFields.push('roomId');
      if (leavesShare) changedFields.push('shareId');
      if (priced && priced.note !== (current.priceNote ?? null) && !changedFields.includes('priceMode')) changedFields.push('priceNote');
      // Hiçbir şey değişmiyorsa yazılmaz: sürüm (updatedAt) boşuna ilerlemez,
      // denetim izine boş kayıt düşmez.
      if (changedFields.length === 0) return;
      changed = true;

      const updated = await tx.reservation.update({
        where: { id: current.id },
        data: {
          ...next,
          ...(releaseRoom ? { roomId: null } : {}),
          ...(leavesShare ? { shareId: null } : {}),
          ...(priced ? { totalPrice: priced.total, priceMode: priced.mode, priceNote: priced.note, ...(priced.promotion ?? {}) } : {}),
          // Komisyon oranı bu andaki kart oranıdır (acente değişmediyse eski oran korunur).
          ...(agencyChanged
            ? {
                agencyId: nextAgencyId,
                agencyCommissionPct: agencySale?.commissionPct ?? null,
                source: nextSource,
              }
            : {}),
        },
        select: RESERVATION_SELECT,
      });
      if (priced) {
        await tx.reservationNight.deleteMany({ where: { reservationId: current.id, hotelId } });
        await writeNights(tx, hotelId, current.id, priced.nights);
      }
      if (leavesShare) await settleShare(tx, hotelId, current.shareId, current.id);
      else await syncShareNights(tx, hotelId, current.shareId);

      await recordAudit(tx, {
        hotelId,
        entity: 'Reservation',
        entityId: current.id,
        action: 'UPDATE',
        before: snapshot(current),
        after: snapshot(updated),
      });
      if (releaseRoom) {
        await stage('room.unassigned', { hotelId, reservationId: current.id, roomId: current.roomId, roomNumber: current.room?.number ?? '' });
      }
      await stage('reservation.updated', { ...stayPayload(updated), changedFields });
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return { reservation: await getReservation(hotelId, reservationId), changed, overbooked };
}

/**
 * Oda paylaşan rezervasyonun yeni hâli paylaşımı bozuyor mu (paket C): farklı oda tipi ya da odaya sığmayan kişi.
 * @param {any} tx @param {string} hotelId @param {any} current @param {any} next @param {any[]} sharers
 * @returns {Promise<ConflictError | null>}
 */
async function shareConflict(tx, hotelId, current, next, sharers) {
  if (next.roomTypeId !== current.roomTypeId) {
    return new ConflictError('Bu rezervasyon oda paylaşıyor; oda tipi tek başına değişmez. Önce paylaşımdan ayırın.', 'SHARED_ROOM');
  }
  const capacity = await shareCapacity(tx, hotelId, current);
  try {
    assertSharersFit([next, ...sharers], capacity, capacity.label);
    return null;
  } catch (error) {
    if (error instanceof ConflictError) return error;
    throw error;
  }
}

/**
 * Düzenlemenin fiyat önizlemesi (yazmadan, kilitsiz): yeni toplam, indirim ve
 * indirimin ne olacağı (korunur, kalkar, kupon uygulanır, kaldırılır). Kayıtta
 * aynı hesap kilit altında yeniden yapılır.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {object} input `reservationUpdatePreviewSchema` çıktısı
 * @param {{ canOverridePrice?: boolean }} [options]
 */
export async function previewReservationUpdate(hotelId, reservationId, input, options = {}) {
  const context = await loadContext(hotelId);
  assertPriceOverride(input, options);
  const current = await prisma.reservation.findFirst({
    where: { id: reservationId, hotelId },
    select: { ...RESERVATION_SELECT, nights: { select: NIGHT_SELECT, orderBy: { date: 'asc' } } },
  });
  if (!current) throw new NotFoundError('Rezervasyon bulunamadı');
  const { priced, discount } = await planUpdate(prisma, { ...context, hotelId, lock: false }, current, input);

  const currency = current.currency;
  const before = {
    total: money(current.totalPrice),
    discountTotal: money(current.discountTotal),
    promotion: promotionSummary(current.promotionTerms, current.coupon?.code ?? null, currency),
  };
  const after = !priced
    ? before
    : {
        total: priced.total,
        discountTotal: priced.promotion ? priced.promotion.discountTotal : before.discountTotal,
        promotion: discount ? promotionSummary(discount.offer?.terms ?? null, discount.offer?.couponCode ?? null, currency) : before.promotion,
      };
  const nights = priced ? priced.nights : listedNights(current.nights).map((night, index) => ({ ...night, amount: money(current.nights[index].amount), discount: money(current.nights[index].discount) }));
  return {
    changed: Boolean(priced),
    currency,
    before,
    after,
    discount: discount ? { outcome: discount.outcome, message: discountMessage(discount, before.promotion) } : null,
    nights: nights.map((night) => ({ date: night.date, amount: night.amount, discount: night.discount ?? '0.00' })),
  };
}

/**
 * @param {{ price?: { mode: string } }} input
 * @param {{ canOverridePrice?: boolean }} options
 */
function assertPriceOverride(input, options) {
  if (input.price?.mode === 'MANUAL' && !options.canOverridePrice) {
    throw new AppError('Fiyatı elle değiştirme yetkiniz yok', { statusCode: 403, code: 'FORBIDDEN' });
  }
}

/**
 * Düzenlemenin hesabı (yazmadan): kurallar, yeni konaklama, acente satışı, gece
 * fiyatları ve indirim. Düzenleme bunu kilitli transaction'da yapar (`lock`:
 * oda tipi, acente ve kupon kilitlenir), önizleme kilitsiz — ikisi aynı kuralı izler.
 *
 * @param {any} db transaction ya da `prisma`
 * @param {{ hotelId: string, hotel: any, businessDate: Date, seasons: any[], typeById: Map<string, any>, lock: boolean }} context
 * @param {any} current rezervasyon (`RESERVATION_SELECT` + geceler)
 * @param {any} input
 */
async function planUpdate(db, context, current, input) {
  const { hotelId, hotel, businessDate, seasons, ratePlans, adjustments, typeById, lock } = context;
  assertAction('edit', current, businessDate);
  const inHouse = current.status === 'CHECKED_IN';

  // Acente (modül 29): atama / değiştirme / kaldırma yalnızca gelecek konaklamada;
  // içerideki misafirin faturalama tarafı değişmez.
  const nextAgencyId = input.agencyId === undefined ? current.agencyId : input.agencyId;
  const agencyChanged = nextAgencyId !== current.agencyId;
  if (agencyChanged && inHouse) {
    throw new ValidationError('Misafir içeride; acente değiştirilemez', { field: 'agencyId' });
  }

  if (inHouse && input.checkIn && toIsoDay(input.checkIn) !== toIsoDay(current.checkIn)) {
    throw new ValidationError('Misafir içeride; giriş tarihi değiştirilemez', { field: 'checkIn' });
  }
  if (inHouse && input.roomTypeId && input.roomTypeId !== current.roomTypeId) {
    throw new ValidationError('Misafir içeride; oda tipi yerine oda planından oda değiştirin', { field: 'roomTypeId' });
  }

  // Paket (modül 28): verilmezse değişmez, null kaldırır. Seçiliyse pansiyon
  // paketten gelir; acente / elle fiyatla birleşmez.
  const nextPackageId = input.packageId === undefined ? current.packageId : input.packageId;
  const packageChanged = nextPackageId !== current.packageId;
  if (nextPackageId && nextAgencyId) {
    throw new ValidationError('Acente satışında paket seçilemez (fiyat kontrattan gelir)', { field: 'packageId' });
  }
  if (nextPackageId && input.price?.mode === 'MANUAL') {
    throw new ValidationError('Elle fiyat girilen rezervasyonda paket seçilemez', { field: 'packageId' });
  }
  const pkg = await resolvePackageForEdit(db, hotelId, nextPackageId, packageChanged);

  const next = {
    checkIn: input.checkIn ?? current.checkIn,
    checkOut: input.checkOut ?? current.checkOut,
    roomTypeId: input.roomTypeId ?? current.roomTypeId,
    adults: input.adults ?? current.adults,
    children: input.children ?? current.children,
    // Paket seçiliyse pansiyon paketten; değilse girdi ya da mevcut.
    boardType: pkg ? pkg.boardType : input.boardType ?? current.boardType,
    packageId: nextPackageId,
    notes: input.notes === undefined ? current.notes : input.notes,
  };
  if (toUtcDayStart(next.checkOut) <= toUtcDayStart(next.checkIn)) {
    throw new ValidationError('Çıkış tarihi girişten sonra olmalı', { field: 'checkOut' });
  }
  if (toIsoDay(next.checkIn) !== toIsoDay(current.checkIn)) assertArrivalNotPast(next.checkIn, businessDate);
  if (toIsoDay(next.checkOut) !== toIsoDay(current.checkOut) && toUtcDayStart(next.checkOut) < businessDate.getTime()) {
    throw new ValidationError('Çıkış tarihi otelin bugününden önce olamaz', { field: 'checkOut' });
  }
  if (inHouse && current.roomSince && toUtcDayStart(next.checkOut) < toUtcDayStart(current.roomSince)) {
    throw new ValidationError(`Misafir ${dotted(current.roomSince)} tarihinde bu odaya taşındı; çıkış bundan önce olamaz`, { field: 'checkOut' });
  }
  assertLineFits(typeById, next);

  const changedStay = stayChanged(current, next);
  // Kira sözleşmesi (modül 64): kira gecelere ay ay dağıtılmıştır; tarih / tip / fiyat buradan değişirse dağılım bozulur
  // (geçmiş gecelere fark kalemi, faturalanmış dönemlere dokunur). Uzatma yeni ardışık sözleşmeyle, erken bitiş çıkışla.
  if ((changedStay || input.price !== undefined) && (await db.lease.count({ where: { hotelId, reservationId: current.id } })) > 0) {
    throw new ConflictError('Bu rezervasyon bir kira sözleşmesi: tarih, tip ve fiyat Apart → Kira sözleşmeleri ekranından yönetilir (uzatma = yeni ardışık sözleşme, erken bitiş = çıkış).', 'LEASE_MANAGED');
  }
  // Devremülk (modül 66): malik haftası / puanla konaklama — tarih ve hafta takasla, fiyat (0) devremülkten yönetilir.
  if ((changedStay || input.price !== undefined) && (await timeshareManaged(db, hotelId, current.id))) {
    throw new ConflictError('Bu rezervasyon bir devremülk kullanımı: tarih, tip ve fiyat Devremülk ekranlarından yönetilir (hafta değişikliği = takas).', 'TIMESHARE_MANAGED');
  }
  const roomTypeIds = [...new Set([current.roomTypeId, next.roomTypeId])];
  if (changedStay && lock) await lockRoomTypes(db, hotelId, roomTypeIds);

  // Acente satışı: kontrat fiyatı ve stop-sale kilit altında okunur (oda tipinden sonra).
  // Aynı acentede yalnızca yeniden satılan geceler denetlenir; acente değiştiyse yeni
  // acente aktif olmalı.
  const boardChanged = next.boardType !== current.boardType;
  const needsSale = Boolean(nextAgencyId) && (agencyChanged || changedStay || boardChanged || input.price !== undefined);
  let agencySale = null;
  if (needsSale) {
    agencySale = lock
      ? await agencySaleFor(db, hotelId, hotel, nextAgencyId, next)
      : await loadAgencySale(db, hotelId, nextAgencyId, { checkIn: next.checkIn, checkOut: next.checkOut, hotelCurrency: hotel.currency });
  }
  if (agencyChanged) agencySale?.assertActive();

  // Bölünmüş fiyatta eklenen gecede oda arkadaşı da varsa payı personel söyler (paket C).
  const sharers = changedStay && isSplitPrice(current) ? await liveSharers(db, hotelId, current) : [];
  const pricing = repriceFor({ sharers, current, next, input, changedStay, inHouse, businessDate, seasons, ratePlans, adjustments, typeById, agencySale, agencyChanged, pkg, packageChanged });
  const discount = await rediscount(db, { hotelId, businessDate, current, next, input, pricing, nextAgencyId, hasPackage: Boolean(nextPackageId), agencyChanged, boardChanged, lock });
  return { inHouse, next, nextAgencyId, agencyChanged, changedStay, roomTypeIds, agencySale, discount, priced: finalPricing(current, pricing, discount) };
}

/**
 * Yazılacak fiyat: indirim kararı varsa onun geceleri, yoksa yeniden fiyatlanan
 * geceler (indirimsiz); ikisi de yoksa `null` (fiyat ve indirim değişmez).
 *
 * @param {any} current
 * @param {ReturnType<typeof repriceFor>} pricing
 * @param {Awaited<ReturnType<typeof rediscount>>} discount
 */
function finalPricing(current, pricing, discount) {
  if (discount) {
    return {
      mode: pricing?.mode ?? current.priceMode,
      note: pricing ? pricing.note : (current.priceNote ?? null),
      nights: discount.nights,
      total: totalOf(discount.nights),
      promotion: promotionData(discount.offer, discount.bookedOn),
    };
  }
  if (pricing) return { ...pricing, nights: applyOffer(pricing.nights, null), promotion: null };
  return null;
}

/**
 * Düzenlemede indirim kararı (modül 31). `null`: promosyon ve gece indirimleri
 * değişmez.
 *
 * 1. Acente satışı ya da elle fiyat → promosyon kalkar (kontrat ve elle fiyat nettir).
 * 2. "İndirimi kaldır" → kalkar (kupon hakkı geri açılır).
 * 3. Kupon → kuponun promosyonu bu konaklamaya uymalı (bugünün satışı sayılır) ve
 *    mevcut indirimden fazlasını vermeli; kupon kilitli okunur, hakkı sayılır.
 * 4. Fiyat, konaklama ya da pansiyon değiştiyse kopyadaki koşullar (kopyadaki
 *    satış günüyle) yeniden denetlenir: tutuyorsa indirim yeni gecelere göre
 *    yeniden hesaplanır, tutmuyorsa kalkar. İçerideki misafirin geçmiş geceleri
 *    de dahildir; fark folyoya düzeltme olarak işlenir.
 *
 * @param {any} db
 * @param {object} args
 */
async function rediscount(db, { hotelId, businessDate, current, next, input, pricing, nextAgencyId, hasPackage, agencyChanged, boardChanged, lock }) {
  const hadPromotion = Boolean(current.promotionId);
  const request = input.discount;
  const listed = pricing ? pricing.nights : listedNights(current.nights);
  const mode = pricing?.mode ?? current.priceMode;
  const removal = (issue) => ({ offer: null, bookedOn: null, nights: applyOffer(listed, null), outcome: 'REMOVED', issue });

  if (request?.mode === 'COUPON') {
    if (nextAgencyId) throw new PromotionError('Acente satışında kupon kullanılmaz (kontrat fiyatı nettir)', 'PROMO_AGENCY', 'discount.code');
    if (mode === 'MANUAL') throw new PromotionError('Elle fiyat girilen rezervasyonda kupon kullanılmaz', 'PROMO_MANUAL_PRICE', 'discount.code');
    if (hasPackage) throw new PromotionError('Pakette kupon kullanılmaz (paket fiyatı her şey dahildir)', 'PROMO_PACKAGE', 'discount.code');
  }
  if (nextAgencyId || mode === 'MANUAL' || hasPackage) {
    if (!hadPromotion) return null;
    return removal(
      nextAgencyId
        ? { code: 'PROMO_AGENCY', message: 'Acente satışında promosyon uygulanmaz; indirim kalkar' }
        : hasPackage
          ? { code: 'PROMO_PACKAGE', message: 'Pakette promosyon uygulanmaz; indirim kalkar' }
          : { code: 'PROMO_MANUAL_PRICE', message: 'Elle fiyatta promosyon uygulanmaz; indirim kalkar' },
    );
  }
  if (request?.mode === 'REMOVE') return hadPromotion ? removal(null) : null;

  // Acente kaldırıldıysa satış resepsiyonun olur (kaynak birlikte döner).
  const source = agencyChanged && current.source === 'AGENCY' ? 'UI' : current.source;
  const saleOn = (bookedOn) => ({
    bookedOn,
    checkIn: toIsoDay(next.checkIn),
    days: listed.map((night) => night.date),
    roomTypeId: next.roomTypeId,
    boardType: next.boardType,
    source,
  });
  const gross = listed.map((night) => ({ date: night.date, gross: night.amount }));
  const terms = hadPromotion ? current.promotionTerms : null;
  const kept = terms ? evaluatePromotion(terms, saleOn(terms.bookedOn), gross) : null;

  if (request?.mode === 'COUPON' && request.code !== current.coupon?.code) {
    const today = toIsoDay(businessDate);
    const coupon = await readCoupon(db, hotelId, request.code, { lock, excludeReservationId: current.id });
    if (coupon.issue) throw new PromotionError(coupon.issue.message, coupon.issue.code, 'discount.code');
    const result = evaluatePromotion(coupon.terms, saleOn(today), gross);
    if (result.issue) throw new PromotionError(result.issue.message, result.issue.code, 'discount.code');
    if (kept && !kept.issue && toDecimal(kept.total).greaterThanOrEqualTo(toDecimal(result.total))) {
      throw new PromotionError(
        `Mevcut "${terms.name}" promosyonu daha avantajlı (${kept.total} ${current.currency} indirim; kuponla ${result.total}); kupon uygulanmadı`,
        'COUPON_NOT_BETTER',
        'discount.code',
      );
    }
    const offer = { terms: coupon.terms, couponId: coupon.id, couponCode: coupon.code, discounts: result.discounts, total: result.total };
    return { offer, bookedOn: today, nights: applyOffer(listed, offer), outcome: hadPromotion ? 'REPLACED' : 'APPLIED', issue: null };
  }

  if (!hadPromotion) return null;
  const touched = Boolean(pricing) || boardChanged || agencyChanged || request?.mode === 'COUPON';
  if (!touched) return null;
  if (kept.issue) return { offer: null, bookedOn: null, nights: applyOffer(listed, null), outcome: 'REVOKED', issue: kept.issue };
  const offer = { terms, couponId: current.couponId, couponCode: current.coupon?.code ?? null, discounts: kept.discounts, total: kept.total };
  return { offer, bookedOn: terms.bookedOn, nights: applyOffer(listed, offer), outcome: 'KEPT', issue: null };
}

/**
 * Promosyonun ekrandaki özeti.
 * @param {any} terms kopya (ya da `null`)
 * @param {string | null} couponCode
 * @param {string} currency
 */
function promotionSummary(terms, couponCode, currency) {
  return terms ? { id: terms.id, name: terms.name, label: discountLabel(terms, currency), couponCode } : null;
}

/**
 * İndirim kararının personele söylenen hâli.
 * @param {NonNullable<Awaited<ReturnType<typeof rediscount>>>} discount
 * @param {{ name: string } | null} previous
 */
function discountMessage(discount, previous) {
  const name = discount.offer?.terms.name;
  switch (discount.outcome) {
    case 'KEPT':
      return `"${name}" promosyonu korunur; indirim yeni gecelere göre hesaplanır`;
    case 'REVOKED':
      return `"${previous?.name}" promosyonunun şartı artık tutmuyor (${discount.issue?.message}); indirim kalkar`;
    case 'APPLIED':
      return `"${discount.offer?.couponCode}" kuponu uygulanır (${name})`;
    case 'REPLACED':
      return `"${discount.offer?.couponCode}" kuponu uygulanır (${name}); "${previous?.name}" promosyonunun yerine geçer`;
    default:
      return discount.issue?.message ?? `"${previous?.name}" indirimi kaldırılır`;
  }
}

/**
 * Düzenlemede yeni gece fiyatları (liste fiyatıyla, indirimsiz); fiyat değişmiyorsa `null`.
 * @param {object} args
 */
function repriceFor({ sharers = [], current, next, input, changedStay, inHouse, businessDate, seasons, ratePlans = [], adjustments = null, typeById, agencySale, agencyChanged, pkg = null, packageChanged = false }) {
  const dates = () => eachNight(next.checkIn, next.checkOut);
  const days = dates().map(toIsoDay);
  const today = toIsoDay(businessDate);
  // Anlaşılan geceler liste fiyatıyla (indirim ayrıca yeniden hesaplanır: `rediscount`).
  const existing = listedNights(current.nights);
  const existingByDate = new Map(existing.map((night) => [night.date, night]));
  const type = typeById.get(next.roomTypeId);

  // Fiyatın kaynağı değişti mi: oda tipi, acente (ya da kaldırıldı) ya da acente kontratında
  // pansiyon (kontrat fiyatı pansiyona göre). O zaman bütün geceler yeniden fiyatlanır;
  // içerideki misafirin geçmiş geceleri her durumda anlaşılan fiyatında kalır.
  const sourceChanged = next.roomTypeId !== current.roomTypeId || agencyChanged || packageChanged || (Boolean(agencySale) && next.boardType !== current.boardType);
  const pastKept = (date) => inHouse && date < today;
  /** Yeniden satılan geceler: eski fiyatı korunmayanlar (stop-sale ve kontrat fiyatı bunlara bakar). */
  const resold = (keep) => days.filter((date) => !(existingByDate.has(date) && keep(date)));
  const lineFor = (soldDays) => ({ roomTypeId: next.roomTypeId, roomTypeName: type.name, boardType: next.boardType, days: soldDays });

  /** Korunmayan geceler güncel fiyatla yazılır; korunanlar eski fiyatında kalır. */
  const build = (keep) => {
    const sold = resold(keep);
    const soldSet = new Set(sold);
    const fresh = pkg
      ? pricePackageStay(pkg, next.checkIn, next.checkOut).nights.filter((night) => soldSet.has(night.date))
      : agencySale
        ? agencySale.price(lineFor(sold))
        : priceStay({
            basePrice: type.basePrice,
            seasons,
            ratePlans,
            adjustments,
            roomTypeId: next.roomTypeId,
            boardType: next.boardType,
            occupancy: { adults: next.adults, children: next.children },
            checkIn: next.checkIn,
            checkOut: next.checkOut,
          }).nights.filter((night) => soldSet.has(night.date));
    const freshByDate = new Map(fresh.map((night) => [night.date, night]));
    const nights = days.map((date) => {
      const previous = existingByDate.get(date);
      return previous && keep(date) ? { ...previous, amount: toMoneyString(previous.amount) } : freshByDate.get(date);
    });
    return { mode: 'CALCULATED', note: null, total: totalOf(nights), nights };
  };

  if (input.price?.mode === 'MANUAL') {
    // Elle fiyat stop-sale'i aşmaz; kontratta fiyat yokluğu elle fiyatla aşılabilir.
    agencySale?.assertSellable({ ...lineFor(resold(sourceChanged ? pastKept : () => true)), requireRate: false });
    return { mode: 'MANUAL', note: input.price.note, total: input.price.total, nights: distributeTotal(input.price.total, dates()) };
  }
  if (input.price?.mode === 'CALCULATED') {
    // Güncel fiyatlarla baştan; içerideki misafirin geçmiş geceleri değişmez.
    return build(pastKept);
  }
  if (!changedStay && !sourceChanged) return null;
  if (current.priceMode === 'MANUAL') {
    if (changedStay && isSplitPrice(current) && !sourceChanged) {
      const isShared = (date) => sharers.some((row) => toIsoDay(row.checkIn) <= date && date < toIsoDay(row.checkOut));
      const sharedNight = days.find((date) => !existingByDate.has(date) && isShared(date));
      if (!sharedNight) return { ...build(() => true), mode: 'MANUAL', note: current.priceNote };
    }
    if (changedStay) {
      throw new AppError(
        'Bu rezervasyonun fiyatı elle girilmiş. Konaklama değiştiği için yeni fiyatı seçin: sistem fiyatı ya da yeni elle fiyat.',
        { statusCode: 422, code: 'PRICE_DECISION_REQUIRED' },
      );
    }
    // Yalnızca acente / pansiyon değişti: elle girilen fiyat kalır, stop-sale yine denetlenir.
    agencySale?.assertSellable({ ...lineFor(resold(pastKept)), requireRate: false });
    return null;
  }
  // Fiyat kaynağı değiştiyse bütün geceler yeni kaynağın fiyatıyla; değişmediyse anlaşılan geceler korunur.
  return build(sourceChanged ? pastKept : () => true);
}

/* ══════════════════ Durum işlemleri ══════════════════ */

/**
 * Opsiyonlu rezervasyonu kesinleştirir (onay bildirimi bu anda gider).
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ expectedUpdatedAt: Date }} input
 */
export async function confirmReservation(hotelId, reservationId, { expectedUpdatedAt }) {
  const businessDate = await getBusinessDate(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const current = await lockForWrite(tx, hotelId, reservationId, expectedUpdatedAt);
    assertAction('confirm', current, businessDate);
    const updated = await tx.reservation.update({
      where: { id: current.id },
      data: { status: 'CONFIRMED', confirmedAt: new Date() },
      select: RESERVATION_SELECT,
    });
    await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: current.id, action: 'UPDATE', before: snapshot(current), after: snapshot(updated) });
    await stage('reservation.confirmed', { hotelId, reservationId: current.id });
  });
  return getReservation(hotelId, reservationId);
}

/**
 * İptal: politikaya göre ceza hesaplanır (personel gerekçeyle vazgeçebilir).
 * Tahsilat folyo / ödeme modülünde (15, 17). Oda kaydı geçmiş için kalır;
 * iptal edilmiş rezervasyon envanter tüketmez.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ expectedUpdatedAt?: Date, reason: string, waiveFee: boolean }} input
 */
export async function cancelReservation(hotelId, reservationId, input) {
  const [hotel, businessDate] = await Promise.all([getHotelSettings(hotelId), getBusinessDate(hotelId)]);
  // Devremülk (modül 66): malik haftası kiraya verilerek, puanla konaklama puan iadesiyle Devremülk ekranından iptal edilir.
  if (await timeshareManaged(prisma, hotelId, reservationId)) {
    throw new ConflictError('Bu rezervasyon bir devremülk kullanımı: Devremülk ekranından iptal edin (malik haftası "kiraya ver", puanla konaklama "iptal ve puan iadesi").', 'TIMESHARE_MANAGED');
  }
  await writeWithEvents((tx, stage) => cancelLocked(tx, stage, { hotelId, reservationId, input, hotel, businessDate }));
  return getReservation(hotelId, reservationId);
}

/**
 * Devremülk kullanımı mı (modül 66: malik haftası ya da puanla konaklama).
 * @param {any} db @param {string} hotelId @param {string} reservationId
 */
async function timeshareManaged(db, hotelId, reservationId) {
  const [usage, booking] = await Promise.all([
    db.timeshareUsage.count({ where: { hotelId, reservationId } }),
    db.timesharePointsBooking.count({ where: { hotelId, reservationId } }),
  ]);
  return usage + booking > 0;
}

/**
 * İptal, çağıranın transaction'ında (devremülk, modül 66: haftayı kiraya verme, takas, puanlı konaklamanın iptali). Kurallar
 * personelin iptaliyle aynı (durum, ceza — çağıran `waiveFee` verir).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {Function} stage
 * @param {{ hotelId: string, reservationId: string, reason: string, waiveFee: boolean }} input
 */
export async function cancelReservationLocked(tx, stage, { hotelId, reservationId, reason, waiveFee }) {
  const [hotel, businessDate] = await Promise.all([getHotelSettings(hotelId), getBusinessDate(hotelId)]);
  return cancelLocked(tx, stage, { hotelId, reservationId, input: { reason, waiveFee }, hotel, businessDate });
}

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {(name: string, payload: object) => Promise<void>} stage
 * @param {object} context
 */
async function cancelLocked(tx, stage, { hotelId, reservationId, input, hotel, businessDate, alreadyLocked = false }) {
  const current = alreadyLocked
    ? await tx.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { ...RESERVATION_SELECT, nights: { select: NIGHT_SELECT } } })
    : await lockForWrite(tx, hotelId, reservationId, input.expectedUpdatedAt);
  assertAction('cancel', current, businessDate);
  const terms = cancellationTerms({ totalPrice: money(current.totalPrice), checkIn: current.checkIn }, hotel, businessDate);
  const fee = input.waiveFee ? '0.00' : terms.fee;
  const actor = currentActor();
  const updated = await tx.reservation.update({
    where: { id: current.id },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actor, cancelReason: input.reason, cancellationFee: fee },
    select: RESERVATION_SELECT,
  });
  await recordAudit(tx, {
    hotelId,
    entity: 'Reservation',
    entityId: current.id,
    action: 'UPDATE',
    before: snapshot(current),
    after: { ...snapshot(updated), policyFee: terms.fee, feeWaived: input.waiveFee && terms.penaltyApplies },
  });
  // Oda paylaşılıyorsa (paket C) odayı artık kalan arkadaşı sayar.
  await syncShareNights(tx, hotelId, current.shareId);
  await stage('reservation.cancelled', stayPayload(updated));
  return { id: current.id, fee };
}

/**
 * Toplu gelmedi: seçilenler sırayla, tek tek işlemin kuralıyla (durum, giriş günü, sürüm, ücret). Biri başarısız
 * olursa diğerleri sürer; sonuç kayıt kayıt döner.
 *
 * @param {string} hotelId @param {Array<{ id: string, expectedUpdatedAt: Date }>} items @param {{ waiveFee: boolean }} options
 */
export async function markNoShowBatch(hotelId, items, { waiveFee = false } = {}) {
  const results = [];
  for (const item of items) {
    try {
      await markNoShow(hotelId, item.id, { expectedUpdatedAt: item.expectedUpdatedAt, waiveFee });
      results.push({ id: item.id, ok: true, message: null });
    } catch (error) {
      results.push(bulkItemFailure(item.id, error));
    }
  }
  return { results, succeeded: results.filter((row) => row.ok).length, failed: results.filter((row) => !row.ok).length };
}

/**
 * Gelmedi: giriş günü gelmiş ama misafir gelmemiş. Ücret ilk gecedir
 * (personel gerekçeyle vazgeçebilir); envanter serbest kalır.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ expectedUpdatedAt: Date, waiveFee: boolean }} input
 */
export async function markNoShow(hotelId, reservationId, input) {
  const businessDate = await getBusinessDate(hotelId);
  await writeWithEvents(async (tx, stage) => {
    const current = await lockForWrite(tx, hotelId, reservationId, input.expectedUpdatedAt);
    assertAction('noShow', current, businessDate);
    const policyFee = noShowCharge(current, current.nights);
    const fee = input.waiveFee ? '0.00' : policyFee;
    const updated = await tx.reservation.update({
      where: { id: current.id },
      data: { status: 'NO_SHOW', noShowAt: new Date(), noShowFee: fee },
      select: RESERVATION_SELECT,
    });
    await recordAudit(tx, {
      hotelId,
      entity: 'Reservation',
      entityId: current.id,
      action: 'UPDATE',
      before: snapshot(current),
      after: { ...snapshot(updated), policyFee, feeWaived: input.waiveFee },
    });
    await syncShareNights(tx, hotelId, current.shareId);
    await stage('reservation.no_show', stayPayload(updated));
  });
  return getReservation(hotelId, reservationId);
}

/**
 * İptali ya da gelmediyi geri alır: envanter yeniden tüketilir (kilit +
 * kapasite denetimi). Kesinleşmişse onaylı, değilse opsiyonlu döner. Eski
 * oda bu arada başkasına verildiyse atama kaldırılır.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ expectedUpdatedAt: Date }} input
 */
export async function reinstateReservation(hotelId, reservationId, { expectedUpdatedAt }) {
  const { hotel, businessDate, typeById } = await loadContext(hotelId);
  try {
    await writeWithEvents(async (tx, stage) => {
      const current = await lockForWrite(tx, hotelId, reservationId, expectedUpdatedAt);
      assertAction('reinstate', current, businessDate);
      const status = current.confirmedAt ? 'CONFIRMED' : 'PENDING';
      await lockRoomTypes(tx, hotelId, [current.roomTypeId]);

      // Geri alınan konaklama envanteri yeniden tüketir: acente adınaysa yeniden satış sayılır.
      // Pasif acente ya da bu arada eklenen stop-sale (kalan geceler için) engeller; fiyat
      // açıldığı günkü haliyle kalır.
      if (current.agencyId) {
        const sale = await agencySaleFor(tx, hotelId, hotel, current.agencyId, current);
        sale.assertActive();
        const today = toIsoDay(businessDate);
        sale.assertSellable({
          roomTypeId: current.roomTypeId,
          roomTypeName: typeById.get(current.roomTypeId)?.name ?? '',
          boardType: current.boardType,
          days: stayDays(current.checkIn, current.checkOut).filter((day) => day >= today),
          requireRate: false,
        });
      }

      // Kupon (modül 31): iptalde kullanım hakkı geri açılmıştı; geri alınırken kupon
      // kilitlenip yeniden sayılır. Bu arada başkası kullandıysa geri alma reddedilir
      // (indirimli fiyat kupona bağlı). Kuponun kapatılmış olması engel değildir: bu yeni
      // kullanım değil, aynı satışın geri gelmesidir.
      if (current.couponId) {
        const coupon = await readCoupon(tx, hotelId, current.coupon.code, { lock: true, excludeReservationId: current.id });
        if (coupon.maxUses !== null && coupon.used >= coupon.maxUses) {
          throw new ConflictError(
            `"${coupon.code}" kuponu bu arada başka rezervasyonda kullanıldı (${coupon.used}/${coupon.maxUses}); iptal geri alınamaz. Gerekirse yeni rezervasyon açın.`,
            'COUPON_USED_UP',
          );
        }
      }

      // Oda paylaşımı (paket C): arkadaşı hâlâ açıksa onun şimdiki odasına döner; o oda artık uymuyorsa paylaşımdan ayrılır.
      const sharers = await liveSharers(tx, hotelId, current);
      const sharedRoomId = sharers.length > 0 ? sharers[0].roomId : current.roomId;
      let leavesShare = sharers.length > 0 && (sharers[0].roomTypeId !== current.roomTypeId || Boolean(await shareConflict(tx, hotelId, { ...current, roomId: sharedRoomId }, current, sharers)));
      let roomId = leavesShare ? current.roomId : sharedRoomId;
      if (roomId && (await roomConflictForStay(tx, hotelId, roomId, { ...current, status, shareId: leavesShare ? null : current.shareId }))) {
        roomId = null;
        leavesShare = sharers.length > 0;
      }
      const releaseRoom = Boolean(current.roomId) && !roomId;
      const violations = await overbookingViolations(tx, hotelId, {
        roomTypeIds: [current.roomTypeId],
        from: new Date(Math.max(toUtcDayStart(current.checkIn), businessDate.getTime())),
        to: current.checkOut,
        apply: (reservations) => [
          ...reservations,
          { ...current, roomId, status, ...(leavesShare ? { shareId: null } : {}) },
        ],
        agencyId: current.agencyId ?? null,
        businessDate,
      });
      if (violations.length > 0) throw noAvailabilityError(violations, typeById);

      const updated = await tx.reservation.update({
        where: { id: current.id },
        data: {
          status,
          cancelledAt: null,
          cancelledBy: null,
          cancelReason: null,
          cancellationFee: null,
          noShowAt: null,
          noShowFee: null,
          roomId,
          ...(leavesShare ? { shareId: null } : {}),
        },
        select: RESERVATION_SELECT,
      });
      await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: current.id, action: 'UPDATE', before: snapshot(current), after: snapshot(updated) });
      if (releaseRoom) {
        await stage('room.unassigned', { hotelId, reservationId: current.id, roomId: current.roomId, roomNumber: current.room?.number ?? '' });
      }
      if (leavesShare) await settleShare(tx, hotelId, current.shareId, current.id);
      else await syncShareNights(tx, hotelId, current.shareId);
      // Grup odası geri geldi: harcaması yine grubun ana hesabına düşsün (hesap bu arada yenilenmiş olabilir).
      await enrollGroupStays(tx, stage, { hotelId, groupId: current.groupId ?? null, reservationIds: [current.id] });
      await stage('reservation.reinstated', stayPayload(updated));
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
  return getReservation(hotelId, reservationId);
}

/**
 * Grubun açık (bekleyen / onaylı) odalarını birlikte iptal eder. Giriş
 * yapmış ya da kapanmış odalara dokunulmaz; kaçının iptal edildiği döner.
 *
 * @param {string} hotelId
 * @param {string} groupId
 * @param {{ reason: string, waiveFee: boolean }} input
 */
export async function cancelGroup(hotelId, groupId, input) {
  const [hotel, businessDate] = await Promise.all([getHotelSettings(hotelId), getBusinessDate(hotelId)]);
  return writeWithEvents(async (tx, stage) => {
    // Aynı anda oda eklenirken iptal: eklenen odalar da görülsün.
    await lockReservationGroup(tx, hotelId, groupId);
    const group = await tx.reservationGroup.findFirst({ where: { id: groupId, hotelId }, select: { id: true, code: true } });
    if (!group) throw new NotFoundError('Grup bulunamadı');
    // Üst sınır oda sayısındadır (`MAX_GROUP_ROOMS`); paylaşılan odalarla rezervasyon sayısı onu aşabilir, hepsi iptal edilir.
    const members = await tx.reservation.findMany({
      where: { hotelId, groupId, status: { in: ['PENDING', 'CONFIRMED'] } },
      select: { id: true },
    });
    if (members.length > 0) await lockWithSharers(tx, hotelId, members.map((row) => row.id));
    const results = [];
    for (const member of members) {
      results.push(await cancelLocked(tx, stage, { hotelId, reservationId: member.id, input, hotel, businessDate, alreadyLocked: true }));
    }
    return { groupId, cancelled: results.length, fees: results.map((row) => ({ reservationId: row.id, fee: row.fee })) };
  }, { timeout: GROUP_TRANSACTION_TIMEOUT_MS });
}

/* ══════════════════ Okuma ══════════════════ */

/**
 * Rezervasyon listesi (sayfalı, sayım üst sınırlı).
 *
 * @param {string} hotelId
 * @param {object} query `reservationListQuerySchema` çıktısı
 */
export async function listReservations(hotelId, query) {
  const businessDate = await getBusinessDate(hotelId);
  const search = query.search?.trim();
  if (!search) {
    const key = JSON.stringify([hotelId, liveVersion(LIVE_SCOPES.RESERVATIONS, hotelId), toIsoDay(businessDate), query]);
    return listCache.get(key, () => computeList(hotelId, query, businessDate));
  }
  return computeList(hotelId, query, businessDate);
}

/** Sağlık ucu için. */
export function reservationCacheStats() {
  return listCache.stats();
}

/** Testler için. */
export function clearReservationCache() {
  listCache.clear();
}

/**
 * @param {string} hotelId
 * @param {object} query
 * @param {Date} businessDate
 */
async function computeList(hotelId, query, businessDate) {
  const hotel = await getHotelSettings(hotelId);
  const where = await listWhere(hotelId, query, businessDate, hotel);
  const orderBy = listOrder(query);
  const [rows, counted] = await Promise.all([
    prisma.reservation.findMany({ where, orderBy, ...toSkipTake(query), select: RESERVATION_SELECT }),
    // Sınırlı sayım: milyonluk tabloda her sayfada hepsini saymak yerine "2000+".
    prisma.reservation.count({ where, orderBy, take: RESERVATION_COUNT_CAP + 1 }),
  ]);
  const totalCapped = counted > RESERVATION_COUNT_CAP;
  const [standingOf, sharersOf] = await Promise.all([guestStandingReader(hotelId), sharerNamesReader(prisma, hotelId, rows)]);
  const page = buildPage(rows.map((row) => toListDto(row, standingOf, sharersOf)), totalCapped ? RESERVATION_COUNT_CAP : counted, query);
  return { ...page, meta: { ...page.meta, totalCapped, businessDate: toIsoDay(businessDate) } };
}

/** @param {{ view: string, sort?: string }} query */
function listOrder(query) {
  const sort = query.sort ?? (query.view === 'ALL' ? 'CREATED_DESC' : query.view === 'DEPARTURES' ? 'CHECK_OUT_ASC' : 'CHECK_IN_ASC');
  switch (sort) {
    case 'CHECK_IN_DESC':
      return [{ checkIn: 'desc' }, { id: 'desc' }];
    case 'CREATED_DESC':
      return [{ createdAt: 'desc' }, { id: 'desc' }];
    case 'CHECK_OUT_ASC':
      return [{ checkOut: 'asc' }, { id: 'asc' }];
    default:
      return [{ checkIn: 'asc' }, { id: 'asc' }];
  }
}

/**
 * @param {string} hotelId
 * @param {object} query
 * @param {Date} businessDate
 * @param {{ phoneCountryCode: string }} hotel
 */
async function listWhere(hotelId, query, businessDate, hotel) {
  const today = businessDate;
  const tomorrow = new Date(businessDate.getTime() + DAY_MS);
  const and = [];
  switch (query.view) {
    case 'ARRIVALS':
      and.push({ checkIn: { gte: today, lt: tomorrow }, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } });
      break;
    case 'DEPARTURES':
      and.push({ checkOut: { gte: today, lt: tomorrow }, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } });
      break;
    case 'IN_HOUSE':
      and.push({ status: 'CHECKED_IN' });
      break;
    case 'UPCOMING':
      and.push({ checkIn: { gte: tomorrow }, status: { in: ['PENDING', 'CONFIRMED'] } });
      break;
    case 'PENDING':
      and.push({ status: 'PENDING' });
      break;
    default:
      break;
  }
  if (query.status) and.push({ status: query.status });
  if (query.source) and.push({ source: query.source });
  if (query.roomTypeId) and.push({ roomTypeId: query.roomTypeId });
  if (query.groupId) and.push({ groupId: query.groupId });
  if (query.agencyId) and.push({ agencyId: query.agencyId });
  if (query.segment) and.push({ marketSegment: query.segment });
  if (query.vip) and.push(await vipStayCondition(prisma, hotelId));
  // Aralıkta en az bir gecesi olan konaklamalar (iki uç dahil).
  if (query.from) and.push({ checkOut: { gt: query.from } });
  if (query.to) and.push({ checkIn: { lt: addDays(query.to, 1) } });

  and.push(...(await reservationSearchConditions(hotelId, query.search, hotel)));
  return { hotelId, ...(and.length ? { AND: and } : {}) };
}

/**
 * Serbest arama → rezervasyon koşulları (her kelime ayrı koşul, hepsi
 * sağlanmalı): onay kodu, misafir adı, telefon, oda numarası, voucher ya da
 * acentenin rezervasyon numarası. Ön büro
 * listeleri (modül 6) aynı aramayı kullanır.
 *
 * @param {string} hotelId
 * @param {string | undefined} search
 * @param {{ phoneCountryCode: string }} [hotel]
 * @returns {Promise<object[]>} Prisma `AND` öğeleri
 */
export async function reservationSearchConditions(hotelId, search, hotel) {
  const tokens = listSearchTokens(search);
  if (tokens.length === 0) return [];
  const settings = hotel ?? (await getHotelSettings(hotelId));
  const conditions = [];
  for (const token of tokens) conditions.push(await tokenWhere(hotelId, token, settings));
  return conditions;
}

/**
 * Arama kelimeleri. Telefon boşluklu yazılır ("0555 111 22 33"); rakam,
 * boşluk ve telefon işaretlerinden oluşan metin tek kelime sayılır.
 * @param {string | undefined} search
 */
function listSearchTokens(search) {
  const text = String(search ?? '').trim();
  if (/^[\d\s()+-]+$/.test(text) && text.replace(/\D/g, '').length >= PHONE_MATCH_DIGITS) return [text];
  return searchTokens(text);
}

/**
 * Tek arama kelimesi: onay kodu, voucher, acente rezervasyon numarası, misafir adı, telefon ya da oda numarası.
 * @param {string} hotelId
 * @param {string} token
 * @param {{ phoneCountryCode: string }} hotel
 */
async function tokenWhere(hotelId, token, hotel) {
  const or = [];
  const digits = token.replace(/\D/g, '');
  if (isFuzzyToken(token)) {
    or.push({ confirmationCode: containsText(token) }, { agencyReservationNo: containsText(token) });
    // Voucher nasıl yazılmış olursa olsun bulunur: "atl2026145" = "ATL 2026/145".
    const voucher = normalizeVoucher(token);
    if (isFuzzyToken(voucher)) or.push({ voucherKey: containsText(voucher) });
  }
  if (isFuzzyToken(token) && /\p{L}/u.test(token)) {
    const guestIds = await matchGuestIds(prisma, hotelId, token);
    if (guestIds.length) or.push({ guestId: { in: guestIds } });
  }
  if (digits.length >= PHONE_MATCH_DIGITS) {
    const guests = await findGuestsByContact(prisma, hotelId, { phone: token }, hotel.phoneCountryCode);
    if (guests.length) or.push({ guestId: { in: guests.map((guest) => guest.id) } });
  }
  if (/^[\p{L}\d-]{1,10}$/u.test(token)) {
    const roomIds = await matchRoomIdsByNumber(prisma, hotelId, token);
    if (roomIds.length) or.push({ roomId: { in: roomIds } });
  }
  return or.length ? { OR: or } : MATCH_NOTHING;
}

/**
 * Rezervasyonun dökümü: geceler, vergi, izin verilen işlemler, iptal / gelmedi
 * önizlemesi, grup üyeleri.
 *
 * @param {string} hotelId
 * @param {string} reservationId
 */
export async function getReservation(hotelId, reservationId) {
  const [row, businessDate, hotel, taxes, standingOf] = await Promise.all([
    prisma.reservation.findFirst({
      where: { id: reservationId, hotelId },
      select: {
        ...RESERVATION_SELECT,
        nights: { select: NIGHT_SELECT, orderBy: { date: 'asc' } },
        waitlistEntries: { select: { id: true }, take: 1 },
        channelBooking: {
          select: { id: true, channelId: true, externalCode: true, otaName: true, state: true, stateReason: true, channel: { select: { name: true } } },
        },
      },
    }),
    getBusinessDate(hotelId),
    getHotelSettings(hotelId),
    getActiveTaxes(hotelId),
    guestStandingReader(hotelId),
  ]);
  if (!row) throw new NotFoundError('Rezervasyon bulunamadı');

  const actions = allowedReservationActions(row, businessDate);
  const nightlyRates = row.nights.map((night) => ({
    date: toIsoDay(night.date),
    amount: money(night.amount),
    baseRate: night.baseRate === null ? null : money(night.baseRate),
    multiplier: multiplierText(night.multiplier),
    seasonName: night.seasonName,
    discount: money(night.discount),
  }));
  const members = row.groupId
    ? await prisma.reservation.findMany({
        where: { hotelId, groupId: row.groupId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: MAX_GROUP_ROOMS * MAX_ROOM_SHARERS,
        select: {
          id: true,
          confirmationCode: true,
          status: true,
          shareId: true,
          guest: { select: { firstName: true, lastName: true } },
          adults: true,
          children: true,
          totalPrice: true,
          roomType: { select: { code: true, name: true } },
          room: { select: { number: true } },
        },
      })
    : [];

  return {
    ...toListDto(row, standingOf),
    guest: row.guest ? { ...toGuestDto(row.guest), vipLevel: row.guest.vipLevel } : null,
    notes: row.notes,
    priceNote: row.priceNote,
    /** Fiyat oda paylaşımından geliyor: tarih değişince elle fiyat kararı istenmez (paket C). */
    splitPrice: isSplitPrice(row),
    roomSince: row.roomSince ? toIsoDay(row.roomSince) : null,
    confirmedAt: iso(row.confirmedAt),
    cancelledAt: iso(row.cancelledAt),
    cancelledBy: row.cancelledBy,
    cancelReason: row.cancelReason,
    cancellationFee: money(row.cancellationFee),
    noShowAt: iso(row.noShowAt),
    noShowFee: money(row.noShowFee),
    checkedInAt: iso(row.checkedInAt),
    checkedInBy: row.checkedInBy,
    checkedOutAt: iso(row.checkedOutAt),
    checkedOutBy: row.checkedOutBy,
    earlyCheckInFee: money(row.earlyCheckInFee),
    lateCheckOutFee: money(row.lateCheckOutFee),
    checkoutOpenBalance: money(row.checkoutOpenBalance),
    openBalanceReason: row.openBalanceReason,
    nightlyRates,
    // Promosyon (modül 31): kopyadaki ad ve indirim; kuponla geldiyse kod, satış günü.
    promotion: row.promotionTerms
      ? {
          ...promotionSummary(row.promotionTerms, row.coupon?.code ?? null, row.currency),
          bookedOn: row.promotionTerms.bookedOn ?? null,
          listTotal: toMoneyString(toDecimal(String(row.totalPrice)).plus(toDecimal(String(row.discountTotal)))),
        }
      : null,
    taxes: roomTaxBreakdown(money(row.totalPrice), taxes),
    businessDate: toIsoDay(businessDate),
    actions,
    cancellationPreview: actions.includes('cancel')
      ? cancellationTerms({ totalPrice: money(row.totalPrice), checkIn: row.checkIn }, hotel, businessDate)
      : null,
    noShowPreview: actions.includes('noShow') ? { fee: noShowCharge(row, row.nights) } : null,
    fromWaitlist: row.waitlistEntries.length > 0,
    // Kanaldan geldiyse (modül 33): kanal, kanaldaki kod ve bizdeki işlenme durumu.
    channel: row.channelBooking
      ? {
          bookingId: row.channelBooking.id,
          channelId: row.channelBooking.channelId,
          channelName: row.channelBooking.channel?.name ?? null,
          externalCode: row.channelBooking.externalCode,
          otaName: row.channelBooking.otaName,
          state: row.channelBooking.state,
          stateReason: row.channelBooking.stateReason,
          roomIndex: row.channelRoomIndex,
        }
      : null,
    /** Paylaşılan oda bir kez sayılır. */
    groupRooms: countRooms(members),
    groupMembers: members.map((member) => ({
      id: member.id,
      confirmationCode: member.confirmationCode,
      guestName: guestFullName(member.guest),
      status: member.status,
      statusLabel: RESERVATION_STATUS_LABELS[member.status] ?? member.status,
      roomType: member.roomType,
      roomNumber: member.room?.number ?? null,
      adults: member.adults,
      children: member.children,
      totalPrice: money(member.totalPrice),
    })),
  };
}

/**
 * Durum geçmişi: denetim izindeki kayıtlar (en yeni önce, imleçli).
 * @param {string} hotelId
 * @param {string} reservationId
 * @param {{ cursor?: string }} query
 */
export async function getReservationHistory(hotelId, reservationId, query = {}) {
  const cursor = parseCursor(query.cursor);
  const exists = await prisma.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true } });
  if (!exists) throw new NotFoundError('Rezervasyon bulunamadı');
  const rows = await prisma.auditLog.findMany({
    where: { hotelId, entity: 'Reservation', entityId: reservationId, ...(cursor ? olderThan('createdAt', cursor) : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: HISTORY_PAGE_SIZE + 1,
    select: { id: true, action: true, actor: true, before: true, after: true, changedFields: true, createdAt: true },
  });
  const page = rows.slice(0, HISTORY_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      id: row.id,
      action: row.action,
      actor: row.actor,
      at: row.createdAt.toISOString(),
      changedFields: row.changedFields,
      before: row.before,
      after: row.after,
    })),
    nextCursor: rows.length > HISTORY_PAGE_SIZE && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
  };
}

/**
 * Formun fiyat ve müsaitlik önizlemesi: bütün satılabilir tiplerin bu
 * tarihlerdeki boş oda sayısı ve fiyatı, istenen satırların toplamı, vergi
 * dökümü ve iptal koşulu.
 *
 * Müsaitlik envanter sürümüyle önbellekli takvimden okunur (her tuşta
 * yeniden hesaplanmaz). Düzenlenen rezervasyonun kendi tuttuğu yer "boş"
 * sayılır (önbelleksiz, nadir).
 *
 * Önizlemedir: kayıt anında müsaitlik kilitli olarak yeniden denetlenir.
 *
 * @param {string} hotelId
 * @param {object} input `reservationQuoteSchema` çıktısı
 */
export async function quoteReservation(hotelId, input) {
  const { hotel, businessDate, seasons, ratePlans, adjustments, roomTypes, typeById } = await loadContext(hotelId);
  const taxes = await getActiveTaxes(hotelId);
  const excluded = input.excludeReservationId
    ? await prisma.reservation.findFirst({
        where: { id: input.excludeReservationId, hotelId },
        select: { id: true, roomTypeId: true, checkIn: true, checkOut: true, status: true, roomId: true, roomSince: true },
      })
    : null;
  if (!excluded) assertArrivalNotPast(input.checkIn, businessDate);

  // Allotment (modül 30): başka acentelere tutulan kota teklifte de satılabilir
  // görünmesin — form "3 boş" deyip kayıt anında reddetmesin.
  const quoteNights = eachNight(input.checkIn, input.checkOut).map(toIsoDay);
  const holds = await holdsForSale(prisma, hotelId, {
    from: input.checkIn,
    to: input.checkOut,
    days: quoteNights,
    saleAgencyId: input.agencyId ?? null,
    today: businessDate,
  });

  let availability;
  if (excluded) {
    const snap = await loadInventorySnapshot(prisma, hotelId, input.checkIn, input.checkOut);
    const calendar = buildAvailabilityCalendar({
      ...snap,
      reservations: snap.reservations.filter((row) => row.id !== excluded.id),
      from: input.checkIn,
      to: input.checkOut,
      roomTypeIds: roomTypes.map((type) => type.id),
    });
    availability = (typeId) => availabilityForStay(calendar, typeId, input.checkIn, input.checkOut, holds);
  } else {
    const calendar = await getAvailabilityCalendar(hotelId, { from: input.checkIn, to: input.checkOut });
    const byType = new Map(calendar.roomTypes.map((type) => [type.id, type]));
    availability = (typeId) => {
      const entry = byType.get(typeId);
      if (!entry) return 0;
      // Negatif değer korunur (overbooking göstergesi) — yalnızca tutulan kota düşülür.
      const values = quoteNights.map((day) => (entry.days[day]?.free ?? 0) - (holds?.[typeId]?.[day] ?? 0));
      return values.length ? Math.min(...values) : 0;
    };
  }

  // Acente adına fiyatlanıyorsa (modül 29) her oda tipi × pansiyon kontrat fiyatıyla gelir;
  // satılamayanlar (stop-sale, kontratta fiyat yok) sebebiyle işaretlenir, fiyatları yoktur.
  const sale = input.agencyId
    ? await loadAgencySale(prisma, hotelId, input.agencyId, { checkIn: input.checkIn, checkOut: input.checkOut, hotelCurrency: hotel.currency })
    : null;
  const quoteDays = stayDays(input.checkIn, input.checkOut);
  const quoteBoard = input.boardType ?? hotel.defaultBoardType;
  const agencyPreview = (type, boardType) => sale?.preview({ roomTypeId: type.id, roomTypeName: type.name, boardType, days: quoteDays }) ?? null;

  // Promosyon (modül 31): acente fiyatlanmıyorsa liste fiyatının üstüne en avantajlı tek
  // indirim (otomatik promosyonlar + girilen kupon). Kanal koşulu için satış kaynağı.
  const promo = sale
    ? null
    : await loadPromotionSale(prisma, hotelId, {
        bookedOn: toIsoDay(businessDate),
        couponCode: input.couponCode ?? null,
        excludeReservationId: input.excludeReservationId ?? null,
      });
  const source = input.source ?? 'UI';
  const checkInDay = toIsoDay(input.checkIn);
  /** @type {Map<string, ReturnType<typeof priceStay>['nights']>} liste fiyatlı geceler (pansiyondan bağımsız) */
  const listedByType = new Map();
  const offerOn = (typeId, boardType) =>
    promo.offerFor({ roomTypeId: typeId, boardType, source, checkIn: checkInDay, nights: listedByType.get(typeId) });
  const discountOf = (offer) =>
    offer
      ? { amount: offer.total, couponCode: offer.couponCode, promotion: { id: offer.terms.id, name: offer.terms.name, label: discountLabel(offer.terms, hotel.currency) } }
      : null;
  const typePlans = [];

  const types = roomTypes.map((type) => {
    const preview = agencyPreview(type, quoteBoard);
    let priced;
    if (preview) {
      priced = { nights: preview.nights, total: preview.sellable ? totalOf(preview.nights) : null };
    } else {
      const listed = priceStay({ basePrice: type.basePrice, seasons, ratePlans, adjustments, roomTypeId: type.id, boardType: quoteBoard, checkIn: input.checkIn, checkOut: input.checkOut });
      listedByType.set(type.id, listed.nights);
      const plan = offerOn(type.id, quoteBoard);
      typePlans.push(plan);
      const nights = applyOffer(listed.nights, plan.offer);
      priced = { nights, total: totalOf(nights), listTotal: listed.total, discount: discountOf(plan.offer), minStay: minStayShortfall(ratePlans, { roomTypeId: type.id, boardType: quoteBoard, checkIn: input.checkIn, checkOut: input.checkOut }) };
    }
    return {
      id: type.id,
      code: type.code,
      name: type.name,
      capacityAdults: type.capacityAdults,
      capacityChildren: type.capacityChildren,
      available: availability(type.id),
      total: priced.total,
      nights: priced.nights,
      ...(preview ? { agency: { sellable: preview.sellable, issue: preview.issue } } : { listTotal: priced.listTotal, discount: priced.discount, minStay: priced.minStay }),
    };
  });
  const typeQuote = new Map(types.map((type) => [type.id, type]));

  const demand = new Map();
  const linePlans = [];
  let couponRooms = 0;
  const lines = input.lines.map((line) => {
    const type = typeQuote.get(line.roomTypeId);
    if (!type) throw new ValidationError('Seçilen oda tipi bulunamadı ya da silinmiş', { field: 'roomTypeId' });
    demand.set(line.roomTypeId, (demand.get(line.roomTypeId) ?? 0) + line.quantity);
    // Satırın kendi pansiyonu varsa kontrat o pansiyonun fiyatını verir; promosyonun pansiyon koşulu da ona bakar.
    const own = sale ? agencyPreview(typeById.get(line.roomTypeId), line.boardType ?? quoteBoard) : null;
    let unitTotal = type.total;
    let discount = null;
    let minStay = null;
    if (own) {
      unitTotal = own.sellable ? totalOf(own.nights) : null;
    } else {
      // Satır kendi kişi sayısıyla fiyatlanır (modül 28: fiyat planının kişi başı
      // eki satıra yansır; tip kartı taban doluluk fiyatını gösterir). Önizleme
      // kayıttaki fiyatla birebir aynı olsun — misafir X görüp Y ödemesin.
      const lineType = typeById.get(line.roomTypeId);
      const listedLine = priceStay({
        basePrice: lineType.basePrice,
        seasons,
        ratePlans,
        adjustments,
        roomTypeId: line.roomTypeId,
        boardType: line.boardType ?? quoteBoard,
        occupancy: { adults: line.adults, children: line.children },
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });
      const plan = promo.offerFor({
        roomTypeId: line.roomTypeId,
        boardType: line.boardType ?? quoteBoard,
        source,
        checkIn: checkInDay,
        nights: listedLine.nights,
      });
      linePlans.push(plan);
      if (plan.offer?.couponId) couponRooms += line.quantity;
      unitTotal = totalOf(applyOffer(listedLine.nights, plan.offer));
      discount = discountOf(plan.offer);
      minStay = minStayShortfall(ratePlans, { roomTypeId: line.roomTypeId, boardType: line.boardType ?? quoteBoard, checkIn: input.checkIn, checkOut: input.checkOut });
    }
    return {
      roomTypeId: line.roomTypeId,
      quantity: line.quantity,
      fitsCapacity: fitsCapacity(line, typeById.get(line.roomTypeId)),
      unitTotal,
      total: unitTotal === null ? '0.00' : totalOf(Array.from({ length: line.quantity }, () => ({ amount: unitTotal }))),
      ...(own ? { agency: { sellable: own.sellable, issue: own.issue } } : { discount, minStay }),
    };
  });
  const total = totalOf(lines.map((line) => ({ amount: line.total })));
  const shortages = [...demand].filter(([typeId, count]) => (typeQuote.get(typeId)?.available ?? 0) < count).map(([typeId, count]) => ({
    roomTypeId: typeId,
    requested: count,
    available: Math.max(0, typeQuote.get(typeId)?.available ?? 0),
  }));

  return {
    checkIn: toIsoDay(input.checkIn),
    checkOut: toIsoDay(input.checkOut),
    nights: quoteDays.length,
    currency: hotel.currency,
    roomTypes: types,
    lines,
    total,
    // Acente fiyatlanıyorsa kim olduğu ve yeni rezervasyon açılabilir mi (pasif acente açılamaz).
    agency: sale
      ? {
          id: sale.agency.id,
          code: sale.agency.code,
          name: sale.agency.name,
          issue: sale.agency.status === 'ACTIVE' ? null : { code: 'AGENCY_PASSIVE', message: `${sale.agency.name} acentesi pasif; yeni rezervasyon açılamaz` },
        }
      : null,
    // Kupon (modül 31): uygulanıyor mu, neden uygulanmıyor; satırlar varsa satırlara göre.
    coupon: quoteCoupon({
      code: input.couponCode ?? null,
      agency: Boolean(sale),
      promo,
      plans: input.lines.length ? linePlans : typePlans,
      rooms: couponRooms,
      currency: hotel.currency,
    }),
    taxes: roomTaxBreakdown(total, taxes),
    shortages,
    overbookingPolicy: hotel.overbookingPolicy,
    cancellation: cancellationTerms({ totalPrice: total, checkIn: input.checkIn }, hotel, businessDate),
  };
}

/**
 * Önizlemede kuponun durumu (bkz. `COUPON_QUOTE_STATUSES`): uygulanan bir satır
 * varsa `APPLIED` (oda sayısına hakkı yetmiyorsa `INVALID`); yoksa daha
 * avantajlı promosyon yüzünden `NOT_BETTER`; yoksa `NOT_APPLICABLE`.
 *
 * @param {{ code: string | null, agency: boolean, promo: any, plans: Array<ReturnType<import('../promotions/rules.js').planOffer>>, rooms: number, currency: string }} args
 */
function quoteCoupon({ code, agency, promo, plans, rooms, currency }) {
  if (!code) return null;
  if (agency) {
    return { code, status: 'INVALID', issue: { code: 'PROMO_AGENCY', message: 'Acente satışında kupon kullanılmaz (kontrat fiyatı nettir)' }, promotion: null, remainingUses: null };
  }
  const coupon = promo.coupon;
  const remainingUses = coupon.maxUses === null ? null : Math.max(coupon.maxUses - coupon.used, 0);
  const base = { code: coupon.code, promotion: promotionSummary(coupon.terms, null, currency), remainingUses };
  if (coupon.issue) return { ...base, status: 'INVALID', issue: coupon.issue };
  if (plans.some((plan) => plan.coupon?.status === 'APPLIED')) {
    if (remainingUses !== null && rooms > remainingUses) {
      return {
        ...base,
        status: 'INVALID',
        issue: { code: 'COUPON_USED_UP', message: `"${coupon.code}" kuponunun ${remainingUses} kullanım hakkı kaldı; ${rooms} oda için yetmez (her oda bir kullanım)` },
      };
    }
    return { ...base, status: 'APPLIED', issue: null };
  }
  const notBetter = plans.find((plan) => plan.coupon?.status === 'NOT_BETTER');
  if (notBetter) return { ...base, status: 'NOT_BETTER', issue: notBetter.coupon.issue };
  const unfit = plans.find((plan) => plan.coupon?.status === 'NOT_APPLICABLE');
  return { ...base, status: 'NOT_APPLICABLE', issue: unfit?.coupon.issue ?? { code: 'PROMO_NO_DISCOUNT', message: 'Bu konaklamaya uymuyor' } };
}

/**
 * Kanal isteği (reservation-worker): yer yoksa ya da istek geçersizse
 * `reservation.rejected` yayınlanır (hata değil, sonuç). Aynı istek
 * kimliğiyle ikinci kez gelirse ilk sonuç döner. Kanal isteği onaya gitmez;
 * misafir eşleşmesinde ad farklıysa yeni kart açılır (kanal personele soramaz).
 *
 * @param {object} payload `reservation.requested` gövdesi
 * @returns {Promise<{ outcome: 'CREATED' | 'EXISTING' | 'REJECTED', reservationId?: string, confirmationCode?: string, code?: string, reason?: string }>}
 */
export async function createFromChannelRequest(payload) {
  const { hotelId } = payload;
  // Kanal misafiri tanıyorsa (konuşma bir karta bağlı) o kart; yoksa yeni kart.
  const knownGuestId = payload.guestId ?? null;
  const input = {
    guestId: knownGuestId,
    guest: knownGuestId
      ? null
      : {
          firstName: payload.guest.firstName,
          lastName: payload.guest.lastName,
          phone: payload.guest.phone,
          email: payload.guest.email,
          nationality: payload.guest.nationality,
        },
    forceNewGuest: true,
    roomTypeId: payload.roomTypeId,
    adults: payload.adults,
    children: payload.children ?? 0,
    checkIn: new Date(toUtcDayStart(payload.checkIn)),
    checkOut: new Date(toUtcDayStart(payload.checkOut)),
    status: payload.status ?? 'PENDING',
    source: payload.source,
    notes: payload.notes,
    requestId: payload.requestId,
    waitlistId: null,
    roomId: null,
    manualTotal: null,
    priceNote: null,
    couponCode: null,
  };

  const reject = async (code, reason) => {
    await writeWithEvents((tx, stage) => stage('reservation.rejected', { hotelId, requestId: payload.requestId, code, reason }));
    return { outcome: 'REJECTED', code, reason };
  };

  try {
    const hotel = await getHotelSettings(hotelId);
    input.boardType = payload.boardType ?? hotel.defaultBoardType;
    if (!knownGuestId && !input.guest.phone && !input.guest.email) return reject('VALIDATION', 'Misafirin telefonu ya da e-postası yok');
    if (toUtcDayStart(input.checkOut) <= toUtcDayStart(input.checkIn)) return reject('VALIDATION', 'Çıkış tarihi girişten sonra olmalı');
    // Misafirin girdiği kupon (modül 31; web widget'ı): biçimi bozuksa istek reddedilir.
    if (payload.couponCode) {
      const code = couponCodeField.safeParse(payload.couponCode);
      if (!code.success) return reject('COUPON_NOT_FOUND', `"${payload.couponCode}" geçerli bir kupon kodu değil`);
      input.couponCode = code.data;
    }
    // Kanal isteği politikadan bağımsız onaya gitmez: kapasite aşımı misafire
    // söz vermektir; kanaldan gelen istek yalnızca yer varsa açılır.
    const result = await createReservation(hotelId, input, { approvalAllowed: false, createdBy: `kanal:${payload.source}` });
    return { outcome: result.outcome, reservationId: result.reservation.id, confirmationCode: result.reservation.confirmationCode };
  } catch (error) {
    if (error instanceof AppError && error.statusCode >= 400 && error.statusCode < 500) {
      return reject(error.code ?? 'REJECTED', error.message);
    }
    throw error;
  }
}
