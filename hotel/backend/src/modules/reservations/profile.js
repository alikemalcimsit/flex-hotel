import {
  AGENCY_PAYMENT_NEEDS_AGENCY,
  defaultMarketSegment,
  isFreeSegment,
  normalizeVoucher,
} from '@hotelos/hotel-contracts';
import { toDecimal, toIsoDay } from '@hotelos/core';
import { ConflictError, ValidationError } from '../../lib/errors.js';

/**
 * Rezervasyon kartının bilgi alanları (paket A): pazar bölümü, konaklamaya özel VIP, ödeme şekli, voucher, acente
 * rezervasyon numarası, tahmini saatler. Fiyatı ve envanteri etkilemezler; kuralları burada, saf hesapla.
 */

export const STAY_PROFILE_SELECT = Object.freeze({
  marketSegment: true,
  vipLevel: true,
  plannedPayment: true,
  voucherNo: true,
  voucherKey: true,
  agencyReservationNo: true,
  expectedArrivalTime: true,
  expectedDepartureTime: true,
});

/** Denetim izinde ve olayda izlenen alanlar. */
export const STAY_PROFILE_FIELDS = Object.freeze([
  'marketSegment',
  'vipLevel',
  'plannedPayment',
  'voucherNo',
  'agencyReservationNo',
  'expectedArrivalTime',
  'expectedDepartureTime',
]);

/** @param {any} row */
export const stayProfileDto = (row) => Object.fromEntries(STAY_PROFILE_FIELDS.map((field) => [field, row[field] ?? null]));

const FREE_SEGMENT_NEEDS_ZERO = 'Ücretsiz konaklamada fiyat 0 olmalı: fiyatı elle 0 girin ya da başka pazar bölümü seçin';

/** Acente seçilmeden yazılamayan alanlar (açmada sözleşme de denetler). */
const AGENCY_FIELD_LABELS = Object.freeze({ voucherNo: 'Voucher no', agencyReservationNo: 'Acente rezervasyon no' });

/** @param {unknown} total */
const isZero = (total) => total !== null && total !== undefined && toDecimal(String(total)).isZero();

/**
 * Yazılacak pazar bölümü. Personel seçtiyse o; seçmediyse kaynaktan çıkarılır ve kaynak, acente ya da ücretsizlik
 * değişince birlikte değişir. Elle seçilmiş bölüm kendiliğinden değişmez — ücretsiz bölüm hariç: konaklama
 * ücretlendirilince "ücretsiz oda" sayılmaya devam edemez.
 *
 * @param {{ requested: string | null | undefined, current?: string | null, before?: string | null, after: string, isFree: boolean }} args
 *   `before` / `after`: değişiklikten önceki / sonraki hâlin kendiliğinden bölümü
 */
export function resolveSegment({ requested, current = null, before = null, after, isFree }) {
  const chosenByStaff = Boolean(current) && current !== before;
  const keep = requested === undefined && chosenByStaff && (isFree || !isFreeSegment(current));
  const segment = requested ?? (keep ? current : after);
  if (isFreeSegment(segment) && !isFree) throw new ValidationError(FREE_SEGMENT_NEEDS_ZERO, { field: 'marketSegment' });
  return segment;
}

/** @param {string | null | undefined} voucherNo */
const voucherData = (voucherNo) => ({ voucherNo: voucherNo ?? null, voucherKey: voucherNo ? normalizeVoucher(voucherNo) : null });

/**
 * Yeni rezervasyonun kart alanları. Ödeme şekli hiç verilmediyse (`undefined`) ve acentenin kartında "oda ücretini
 * acente öder" işaretliyse "Acente / cari" olur; personel boş bıraktıysa (`null`) boş kalır.
 *
 * @param {{ input: any, source: string, agency: { id: string, paysRoomOnAccount?: boolean } | null, isGroup: boolean, manualTotal: string | null }} args
 */
export function newStayProfile({ input, source, agency, isGroup, manualTotal }) {
  const isFree = isZero(manualTotal);
  if (!agency) assertNoAgencyFields(input);
  return {
    marketSegment: resolveSegment({
      requested: input.marketSegment,
      after: defaultMarketSegment({ source, hasAgency: Boolean(agency), isGroup, isFree }),
      isFree,
    }),
    vipLevel: input.vipLevel ?? null,
    plannedPayment: input.plannedPayment === undefined && agency?.paysRoomOnAccount ? 'AGENCY' : (input.plannedPayment ?? null),
    ...voucherData(input.voucherNo),
    agencyReservationNo: input.agencyReservationNo ?? null,
    expectedArrivalTime: input.expectedArrivalTime ?? null,
    expectedDepartureTime: input.expectedDepartureTime ?? null,
  };
}

/** @param {any} input */
function assertNoAgencyFields(input) {
  for (const [field, label] of Object.entries(AGENCY_FIELD_LABELS)) {
    if (input[field]) throw new ValidationError(`${label} yalnız acente rezervasyonunda yazılır`, { field });
  }
  if (input.plannedPayment === 'AGENCY') throw new ValidationError(AGENCY_PAYMENT_NEEDS_AGENCY, { field: 'plannedPayment' });
}

/**
 * Düzenlemeden sonraki kart alanları. Gönderilmeyen alan değişmez; acente kaldırılınca voucher, acente numarası ve cari
 * ödeme kendiliğinden kalkar.
 *
 * @param {any} current rezervasyon (`STAY_PROFILE_SELECT` + kaynak, acente, grup, fiyat)
 * @param {any} input
 * @param {{ source: string, agencyId: string | null, agency: { paysRoomOnAccount?: boolean } | null, agencyChanged: boolean, total: string, priceMode: string, inHouse: boolean }} next
 */
export function nextStayProfile(current, input, { source, agencyId, agency, agencyChanged, total, priceMode, inHouse }) {
  if (!agencyId) assertNoAgencyFields(input);
  const pick = (field) => (input[field] === undefined ? (current[field] ?? null) : (input[field] ?? null));

  let plannedPayment = pick('plannedPayment');
  if (!agencyId && plannedPayment === 'AGENCY') plannedPayment = null;
  // Yeni acentenin ödeme alışkanlığı: personel ödeme şeklini de değiştirdiyse onunki geçer.
  if (agencyChanged && agencyId && input.plannedPayment === undefined && agency?.paysRoomOnAccount) plannedPayment = 'AGENCY';
  if (inHouse && plannedPayment !== (current.plannedPayment ?? null) && [plannedPayment, current.plannedPayment].includes('AGENCY')) {
    throw new ValidationError(
      'Misafir içeride: oda ücretini acenteye almak ya da misafire geri vermek için folyoda pencere açıp "Yönlendir"i kullanın',
      { field: 'plannedPayment' },
    );
  }

  // Kendiliğinden "ücretsiz" yalnız elle girilen 0'dır; fiyatı girilmemiş oda tipinin 0'ı ücretsiz oda değildir.
  const wasFree = current.priceMode === 'MANUAL' && isZero(current.totalPrice);
  const isFree = priceMode === 'MANUAL' && isZero(total);
  const base = { isGroup: Boolean(current.groupId) };
  return {
    marketSegment: resolveSegment({
      requested: input.marketSegment,
      current: current.marketSegment,
      before: defaultMarketSegment({ ...base, source: current.source, hasAgency: Boolean(current.agencyId), isFree: wasFree }),
      after: defaultMarketSegment({ ...base, source, hasAgency: Boolean(agencyId), isFree }),
      isFree: isZero(total),
    }),
    vipLevel: pick('vipLevel'),
    plannedPayment,
    ...voucherData(agencyId ? pick('voucherNo') : null),
    agencyReservationNo: agencyId ? pick('agencyReservationNo') : null,
    expectedArrivalTime: pick('expectedArrivalTime'),
    expectedDepartureTime: pick('expectedDepartureTime'),
  };
}

/**
 * Walk-in, kapıdan giren misafirdir: yalnız bugün giriş. İleri tarihe yüz yüze yapılan rezervasyon "Resepsiyon"dur;
 * karışırsa walk-in ile münferit istatistikte ayrılmaz.
 * @param {{ source?: string, checkIn: Date }} input @param {Date} businessDate
 */
export function assertWalkInToday(input, businessDate) {
  if (input.source === 'WALK_IN' && toIsoDay(input.checkIn) !== toIsoDay(businessDate)) {
    throw new ValidationError('Walk-in yalnız bugün giriş yapan misafir içindir; ileri tarih için "Resepsiyon" seçin', { field: 'source' });
  }
}

/** Voucher'ı "kullanılmış" sayan rezervasyonlar: iptal ve gelmedi hariç. */
const VOUCHER_USING_STATUSES = Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT']);

/**
 * Aynı acentenin aynı voucher'ı başka rezervasyonda mı? Grup odaları aynı voucher'ı paylaşır. Uyarıdır: personel
 * "yine de kaydet" derse (`accept`) geçer (tek voucher'la iki oda gelebilir).
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} hotelId
 * @param {{ agencyId: string | null, voucherKey: string | null, groupId?: string | null, reservationId?: string | null, accept?: boolean }} args
 */
export async function assertVoucherUnused(tx, hotelId, { agencyId, voucherKey, groupId = null, reservationId = null, accept = false }) {
  if (!agencyId || !voucherKey || accept) return;
  const used = await tx.reservation.findFirst({
    where: {
      hotelId,
      agencyId,
      voucherKey,
      status: { in: [...VOUCHER_USING_STATUSES] },
      ...(reservationId ? { id: { not: reservationId } } : {}),
      ...(groupId ? { OR: [{ groupId: null }, { groupId: { not: groupId } }] } : {}),
    },
    select: { id: true, confirmationCode: true, voucherNo: true, guest: { select: { firstName: true, lastName: true } } },
  });
  if (!used) return;
  throw new ConflictError(
    `Bu voucher ${used.confirmationCode} (${used.guest.firstName} ${used.guest.lastName}) rezervasyonunda da yazılı. Aynı voucher iki kez kullanılıyor olabilir; ` +
      'eminseniz "Yine de kaydet" deyin.',
    'VOUCHER_IN_USE',
    { field: 'voucherNo', reservationId: used.id, confirmationCode: used.confirmationCode },
  );
}
