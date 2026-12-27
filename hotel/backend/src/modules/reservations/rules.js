import { addDays, eachNight, sum, toDecimal, toIsoDay, toMoneyString, toUtcDayStart } from '@hotelos/core';
import { findSeasonForDate } from '../settings/rules.js';

/**
 * Rezervasyon yönetiminin saf kuralları (modül 4) — veritabanı, HTTP ve saat
 * bilmez; "bugün" dışarıdan verilir. Para hesabı `@hotelos/core/money.js`
 * (decimal) ile yapılır, `Number()` ile çarpılmaz; yuvarlama yalnızca gece
 * tutarı yazılırken yapılır.
 */

const DAY_MS = 86_400_000;

/* ══════════════════ Onay kodu ══════════════════ */

/**
 * Onay kodunda kullanılan harfler: telefonda okunurken karışanlar (0/O, 1/I/L,
 * 2/Z, 5/S, 6/G, 8/B) yok. 25 harf × 6 hane ≈ 244 milyon kod; otel başına
 * önek ayrıca çakışmayı düşürür. Tekillik veritabanında (`confirmationCode`
 * tekil), çakışmada yeniden üretilir.
 */
export const CONFIRMATION_CODE_ALPHABET = 'ACDEFHJKMNPQRTUVWXY347';
export const CONFIRMATION_CODE_LENGTH = 6;
/** Önek (otel kodu) en fazla bu kadar karakter. */
const CONFIRMATION_PREFIX_MAX = 6;

/**
 * Otel kodundan önek: yalnızca harf ve rakam, büyük harf.
 * @param {string} hotelCode
 */
export function confirmationCodePrefix(hotelCode) {
  const cleaned = String(hotelCode ?? '')
    .toLocaleUpperCase('en-US')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CONFIRMATION_PREFIX_MAX);
  return cleaned || 'R';
}

/**
 * @param {string} hotelCode
 * @param {(size: number) => Uint8Array} randomBytes kriptografik rastgele bayt üreticisi
 * @returns {string} ör. "DEMO-K7QXNA"
 */
export function generateConfirmationCode(hotelCode, randomBytes) {
  const alphabet = CONFIRMATION_CODE_ALPHABET;
  // Eşit dağılım için alfabe boyunun katı altındaki baytlar kullanılır
  // (modulo sapması yok).
  const limit = 256 - (256 % alphabet.length);
  let code = '';
  while (code.length < CONFIRMATION_CODE_LENGTH) {
    for (const byte of randomBytes(CONFIRMATION_CODE_LENGTH * 2)) {
      if (byte >= limit) continue;
      code += alphabet[byte % alphabet.length];
      if (code.length === CONFIRMATION_CODE_LENGTH) break;
    }
  }
  return `${confirmationCodePrefix(hotelCode)}-${code}`;
}

/* ══════════════════ Fiyat ══════════════════ */

/**
 * @typedef {{ date: string, amount: string, baseRate: string | null, multiplier: string | null, seasonName: string | null }} PricedNight
 */

/**
 * Bir geceye düşen yayındaki (silinmemiş, aktif) fiyat planı (modül 28):
 * oda tipi + pansiyon eşleşir ve gün planın dönemindedir. Çakışma veritabanı
 * EXCLUDE kısıtıyla engellendiği için en fazla bir plan döner.
 *
 * @param {Array<{ roomTypeId: string, boardType: string, startDate: Date | string, endDate: Date | string, price: string, baseOccupancy?: number, extraAdultRate?: string, childRate?: string, isActive?: boolean, deletedAt?: Date | null, name?: string }>} ratePlans
 * @param {{ roomTypeId: string, boardType: string, date: Date | string }} query
 */
export function findRatePlanForNight(ratePlans, { roomTypeId, boardType, date }) {
  const day = toUtcDayStart(date);
  return (
    ratePlans.find(
      (plan) =>
        plan.roomTypeId === roomTypeId &&
        plan.boardType === boardType &&
        plan.isActive !== false &&
        !plan.deletedAt &&
        toUtcDayStart(plan.startDate) <= day &&
        toUtcDayStart(plan.endDate) >= day,
    ) ?? null
  );
}

/**
 * Fiyat planının "en az konaklama"sı (modül 28): konaklamanın plana düşen gecelerinden biri, toplam geceden büyük en az
 * gece istiyorsa en büyüğü (birden çok plana yayılan konaklamada) döner; yoksa `null`.
 *
 * @param {Array<Parameters<typeof findRatePlanForNight>[0][number] & { minStay?: number | null }>} ratePlans
 * @param {{ roomTypeId: string, boardType: string, checkIn: Date | string, checkOut: Date | string }} stay
 * @returns {{ minStay: number, planName: string | null, nights: number } | null}
 */
export function minStayShortfall(ratePlans, { roomTypeId, boardType, checkIn, checkOut }) {
  const dates = eachNight(checkIn, checkOut);
  let worst = null;
  for (const date of dates) {
    const plan = /** @type {any} */ (findRatePlanForNight(ratePlans, { roomTypeId, boardType, date }));
    if (plan?.minStay && plan.minStay > dates.length && (!worst || plan.minStay > worst.minStay)) {
      worst = { minStay: plan.minStay, planName: plan.name ?? null, nights: dates.length };
    }
  }
  return worst;
}

/**
 * Fiyat planının bir geceye düşen tutarı: plan fiyatı (`baseOccupancy` kişi için)
 * + fazla yetişkin × `extraAdultRate` + çocuk × `childRate`.
 *
 * @param {{ price: string, baseOccupancy?: number, extraAdultRate?: string, childRate?: string }} plan
 * @param {{ adults?: number, children?: number }} occupancy
 * @returns {string}
 */
export function ratePlanNightAmount(plan, occupancy = {}) {
  const base = toDecimal(plan.price);
  const baseOccupancy = plan.baseOccupancy ?? 2;
  const extraAdults = Math.max(0, (occupancy.adults ?? 0) - baseOccupancy);
  const children = Math.max(0, occupancy.children ?? 0);
  const extra = toDecimal(plan.extraAdultRate ?? '0')
    .times(extraAdults)
    .plus(toDecimal(plan.childRate ?? '0').times(children));
  return toMoneyString(base.plus(extra));
}

/**
 * Konaklamanın gece gece fiyatı. Öncelik sırası her gece için:
 * 1. **Fiyat planı (modül 28):** oda tipi + pansiyon + tarihe düşen plan varsa
 *    plan fiyatı (kişi başı ekle); sezon çarpanı uygulanmaz.
 * 2. **Sezon:** plan yoksa oda tipinin taban fiyatı × o geceye düşen çarpan.
 *
 * Üstüne **onaylı dinamik fiyat çarpanı** (modül 34, `adjustments`) uygulanır:
 * yield kuralı ya da fiyat ajanının onaylanmış gece hassasiyetli ayarı — plan
 * ve sezon fiyatının ikisini de ölçekler (acente / paket / elle fiyat bu
 * fonksiyona girmez, etkilenmez).
 *
 * Her gece kuruşa yuvarlanır; toplam yuvarlanmış gecelerin toplamıdır (gece
 * tablosu ile toplam hiçbir zaman ayrışmaz). `ratePlans` / `adjustments`
 * verilmezse davranış eskisiyle birebir aynıdır.
 *
 * @param {{
 *   basePrice: string,
 *   seasons: Array<{ name: string, startDate: Date | string, endDate: Date | string, multiplier: string }>,
 *   checkIn: Date | string,
 *   checkOut: Date | string,
 *   ratePlans?: Parameters<typeof findRatePlanForNight>[0],
 *   roomTypeId?: string,
 *   boardType?: string,
 *   occupancy?: { adults?: number, children?: number },
 *   adjustments?: Record<string, Record<string, string>> | null,
 * }} input
 * @returns {{ nights: PricedNight[], total: string }}
 */
export function priceStay({ basePrice, seasons, checkIn, checkOut, ratePlans = [], roomTypeId, boardType, occupancy, adjustments = null }) {
  const nights = eachNight(checkIn, checkOut).map((date) => {
    const day = toIsoDay(date);
    const adjust = (amount) => {
      const multiplier = roomTypeId ? adjustments?.[roomTypeId]?.[day] : undefined;
      return multiplier ? toMoneyString(toDecimal(amount).times(toDecimal(multiplier))) : amount;
    };
    const plan = ratePlans.length > 0 && roomTypeId ? findRatePlanForNight(ratePlans, { roomTypeId, boardType, date }) : null;
    if (plan) {
      return {
        date: day,
        amount: adjust(ratePlanNightAmount(plan, occupancy)),
        baseRate: toMoneyString(plan.price),
        multiplier: null,
        seasonName: plan.name ?? null,
      };
    }
    const season = findSeasonForDate(seasons, date);
    const multiplier = season?.multiplier ?? '1';
    return {
      date: day,
      amount: adjust(toMoneyString(toDecimal(basePrice).times(toDecimal(multiplier)))),
      baseRate: toMoneyString(basePrice),
      multiplier: toDecimal(multiplier).toFixed(3),
      seasonName: season?.name ?? null,
    };
  });
  return { nights, total: totalOf(nights) };
}

/**
 * Paketli konaklamanın gece fiyatı (modül 28): oda gece fiyatı paketin sabit
 * gecelik fiyatıdır (sezon / plan / kişi farkı uygulanmaz; paket her şey dahil
 * bir demet fiyatıdır). Her gece aynı tutar.
 *
 * @param {{ nightlyPrice: string, name: string }} pkg
 * @param {Date | string} checkIn
 * @param {Date | string} checkOut
 * @returns {{ nights: PricedNight[], total: string }}
 */
export function pricePackageStay(pkg, checkIn, checkOut) {
  const amount = toMoneyString(toDecimal(pkg.nightlyPrice));
  const nights = eachNight(checkIn, checkOut).map((date) => ({
    date: toIsoDay(date),
    amount,
    baseRate: amount,
    multiplier: null,
    seasonName: pkg.name,
  }));
  return { nights, total: totalOf(nights) };
}

/**
 * @param {Array<{ amount: string }>} nights
 * @returns {string}
 */
export function totalOf(nights) {
  return nights.length === 0 ? '0.00' : toMoneyString(sum(...nights.map((night) => night.amount)));
}

/**
 * Elle girilen toplamı gecelere böler: eşit pay, kuruş aşağı yuvarlanır, son
 * gece farkı alır. Gecelerin toplamı her zaman girilen toplama eşittir.
 *
 * @param {string} total
 * @param {Array<Date | string>} dates
 * @returns {PricedNight[]}
 */
export function distributeTotal(total, dates) {
  if (dates.length === 0) return [];
  const cents = toDecimal(total).times(100);
  const share = cents.dividedToIntegerBy(dates.length);
  const last = cents.minus(share.times(dates.length - 1));
  return dates.map((date, index) => ({
    date: toIsoDay(date),
    amount: toMoneyString((index === dates.length - 1 ? last : share).dividedBy(100)),
    baseRate: null,
    multiplier: null,
    seasonName: null,
  }));
}

/**
 * Konaklama değişince gece fiyatlarını birleştirir: `keep(date)` doğru olan
 * ve eski fiyatı bulunan geceler **anlaşılan fiyatında kalır**, diğerleri
 * yeni hesaptan gelir. Böylece uzatma yalnızca eklenen geceyi fiyatlar,
 * içerideki misafirin geçmiş geceleri yeniden yazılmaz.
 *
 * @param {PricedNight[]} existing
 * @param {PricedNight[]} fresh yeni konaklamanın hesaplanmış geceleri
 * @param {(date: string) => boolean} keep
 * @returns {PricedNight[]}
 */
export function mergeNights(existing, fresh, keep) {
  const byDate = new Map(existing.map((night) => [toIsoDay(night.date), night]));
  return fresh.map((night) => {
    const previous = byDate.get(night.date);
    return previous && keep(night.date) ? { ...previous, date: night.date, amount: toMoneyString(previous.amount) } : night;
  });
}

/**
 * Oda ücretine düşen vergilerin dökümü (bilgi amaçlı; tahsilat folyoda).
 *
 * Yalnızca "Oda" kalemine uygulanan vergiler sayılır. Dahil vergiler fiyatın
 * içindedir: net = toplam ÷ (1 + dahil oranların toplamı); her dahil vergi
 * net × oran. Hariç vergiler net üzerine eklenir.
 *
 * @param {string} roomTotal oda fiyatı (rezervasyonun toplamı)
 * @param {Array<{ name: string, rate: string, isIncluded: boolean, appliesTo: string[] }>} taxes
 * @returns {{ net: string, included: Array<{ name: string, rate: string, amount: string }>, added: Array<{ name: string, rate: string, amount: string }>, grandTotal: string }}
 */
export function roomTaxBreakdown(roomTotal, taxes) {
  const roomTaxes = taxes.filter((tax) => (tax.appliesTo ?? []).includes('ROOM'));
  const includedRate = sum('0', ...roomTaxes.filter((tax) => tax.isIncluded).map((tax) => tax.rate));
  const net = toDecimal(roomTotal).dividedBy(toDecimal(1).plus(includedRate.dividedBy(100)));
  const line = (tax) => ({
    name: tax.name,
    rate: toDecimal(tax.rate).toString(),
    amount: toMoneyString(net.times(toDecimal(tax.rate)).dividedBy(100)),
  });
  const included = roomTaxes.filter((tax) => tax.isIncluded).map(line);
  const added = roomTaxes.filter((tax) => !tax.isIncluded).map(line);
  return {
    net: toMoneyString(net),
    included,
    added,
    grandTotal: toMoneyString(sum(roomTotal, ...added.map((tax) => tax.amount))),
  };
}

/* ══════════════════ İptal ve gelmedi ══════════════════ */

/**
 * İptal politikası: girişe `policyDays` günden az kala yapılan iptalde
 * toplamın `penaltyPct` yüzdesi kadar ceza. Politika yoksa (0 gün) ceza yok.
 *
 * "3 gün öncesine kadar ücretsiz": girişi 10'unda olan rezervasyon 7'sinde
 * (dahil) ücretsiz iptal edilir, 8'inde cezalıdır.
 *
 * @param {{ totalPrice: string, checkIn: Date | string }} reservation
 * @param {{ cancellationPolicyDays: number, cancellationPolicyPenaltyPct: string }} policy
 * @param {Date | string} businessDate
 * @returns {{ fee: string, penaltyApplies: boolean, freeUntil: string | null, daysBefore: number }}
 */
export function cancellationTerms(reservation, policy, businessDate) {
  const checkIn = toUtcDayStart(reservation.checkIn);
  const today = toUtcDayStart(businessDate);
  const daysBefore = Math.round((checkIn - today) / DAY_MS);
  const days = Number(policy.cancellationPolicyDays ?? 0);
  if (days <= 0 || toDecimal(policy.cancellationPolicyPenaltyPct ?? '0').isZero()) {
    return { fee: '0.00', penaltyApplies: false, freeUntil: null, daysBefore };
  }
  const freeUntil = toIsoDay(addDays(new Date(checkIn), -days));
  const penaltyApplies = daysBefore < days;
  const fee = penaltyApplies
    ? toMoneyString(toDecimal(reservation.totalPrice).times(toDecimal(policy.cancellationPolicyPenaltyPct)).dividedBy(100))
    : '0.00';
  return { fee, penaltyApplies, freeUntil, daysBefore };
}

/**
 * Gelmedi (no-show) ücreti: ilk gecenin fiyatı. Otel sektöründe yerleşik
 * uygulama (odanın o gece satılamaması); personel gerekçeyle vazgeçebilir.
 *
 * @param {Array<{ date: string | Date, amount: string }>} nights
 * @returns {string}
 */
export function noShowFee(nights) {
  if (nights.length === 0) return '0.00';
  const first = [...nights].sort((a, b) => toUtcDayStart(a.date) - toUtcDayStart(b.date))[0];
  return toMoneyString(first.amount);
}

/* ══════════════════ Grup ══════════════════ */

/**
 * Grup satırlarını tek tek odalara açar (sıra korunur).
 * @template {{ quantity: number }} T
 * @param {T[]} lines
 * @returns {Array<Omit<T, 'quantity'> & { line: number }>}
 */
export function expandGroupLines(lines) {
  return lines.flatMap((line, index) => {
    const { quantity, ...rest } = line;
    return Array.from({ length: quantity }, () => ({ ...rest, line: index }));
  });
}

/**
 * Oda tipi başına istenen oda sayısı.
 * @param {Array<{ roomTypeId: string }>} rooms
 * @returns {Map<string, number>}
 */
export function demandByRoomType(rooms) {
  const demand = new Map();
  for (const room of rooms) demand.set(room.roomTypeId, (demand.get(room.roomTypeId) ?? 0) + 1);
  return demand;
}

/* ══════════════════ Misafir ══════════════════ */

/** @param {string | null | undefined} value */
function normalizeName(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('tr-TR');
}

/**
 * Aynı kişi mi? Ad ve soyad Türkçe büyük/küçük harf duyarsız, boşluklar
 * sadeleştirilerek karşılaştırılır ("AYŞE yılmaz" = "Ayşe Yılmaz"). Aynı
 * telefonda farklı adlı kart ayrı kişi sayılır (aile, şirket telefonu):
 * yanlış karta bağlamak, başkasının geçmişini ve iletişim izinlerini miras
 * bırakır.
 *
 * @param {{ firstName: string, lastName: string }} a
 * @param {{ firstName: string, lastName: string }} b
 */
export function sameGuestName(a, b) {
  return normalizeName(a.firstName) === normalizeName(b.firstName) && normalizeName(a.lastName) === normalizeName(b.lastName);
}

/* ══════════════════ Değişiklik ══════════════════ */

/** Düzenlemede izlenen alanlar (olayda ve denetim izinde `changedFields`). */
const TRACKED_FIELDS = Object.freeze([
  'checkIn',
  'checkOut',
  'roomTypeId',
  'adults',
  'children',
  'boardType',
  'packageId',
  'notes',
  'totalPrice',
  'priceMode',
  'agencyId',
  // Promosyon (modül 31): indirim eklendi, kaldırıldı ya da yeniden hesaplandı.
  'promotionId',
  'couponId',
  'discountTotal',
  // Rezervasyon kartı (paket A).
  'marketSegment',
  'vipLevel',
  'plannedPayment',
  'voucherNo',
  'agencyReservationNo',
  'expectedArrivalTime',
  'expectedDepartureTime',
]);

/**
 * @param {Record<string, unknown>} before
 * @param {Record<string, unknown>} after
 * @returns {string[]}
 */
export function changedReservationFields(before, after) {
  const norm = (value) => (value instanceof Date ? toIsoDay(value) : value === undefined ? null : String(value));
  return TRACKED_FIELDS.filter((field) => field in after && norm(before[field]) !== norm(after[field]));
}

/**
 * Konaklama (fiyatı etkileyen kısım) değişti mi?
 * @param {{ checkIn: Date | string, checkOut: Date | string, roomTypeId: string }} before
 * @param {{ checkIn: Date | string, checkOut: Date | string, roomTypeId: string }} after
 */
export function stayChanged(before, after) {
  return (
    toIsoDay(before.checkIn) !== toIsoDay(after.checkIn) ||
    toIsoDay(before.checkOut) !== toIsoDay(after.checkOut) ||
    before.roomTypeId !== after.roomTypeId
  );
}

/* ══════════════════ Bekleme listesi ══════════════════ */

/** Bekleme listesi taramasında tek envanter okumasının kapsadığı en uzun pencere (gün). */
export const REFRESH_WINDOW_DAYS = 62;

/**
 * Kayıtları giriş tarihine göre pencerelere böler: her pencere en fazla
 * `REFRESH_WINDOW_DAYS` gün (tek kaydın konaklaması daha uzunsa kendi penceresi).
 *
 * @template {{ checkIn: Date, checkOut: Date }} T
 * @param {T[]} entries giriş tarihine göre sıralı
 * @returns {Array<{ from: Date, to: Date, entries: T[] }>}
 */
export function chunkByWindow(entries) {
  const chunks = [];
  let current = null;
  for (const entry of entries) {
    const start = toUtcDayStart(entry.checkIn);
    const end = toUtcDayStart(entry.checkOut);
    if (current && end - current.fromMs <= REFRESH_WINDOW_DAYS * DAY_MS) {
      current.entries.push(entry);
      current.toMs = Math.max(current.toMs, end);
      continue;
    }
    current = { fromMs: start, toMs: end, entries: [entry] };
    chunks.push(current);
  }
  return chunks.map((chunk) => ({ from: new Date(chunk.fromMs), to: new Date(chunk.toMs), entries: chunk.entries }));
}
