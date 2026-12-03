import { BOARD_TYPES, DEFAULT_PROMOTION_SOURCES, PROMOTION_SOURCES } from '@hotelos/hotel-contracts';
import { getIntlLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
import { formatPercent } from './format.js';

/**
 * Promosyon formunun saf dönüşümleri (modül 31): sunucudaki promosyon ↔ form
 * alanları, gönderilecek gövde ve kuralın okunur cümlesi. Tarayıcıya bağlı bir
 * şey içermez (birim test edilir): personelin "ne tanımladım" diye okuduğu
 * cümle ile kaydedilen kuralın aynı olması buna bağlı.
 */

/** Boş form: yüzde indirim, kendiliğinden, doğrudan satış kanalları. */
export const EMPTY_PROMOTION_FORM = Object.freeze({
  name: '',
  notes: '',
  requiresCoupon: false,
  discountType: 'PERCENT',
  discountValue: '',
  stayNights: '',
  payNights: '',
  bookFrom: '',
  bookTo: '',
  stayFrom: '',
  stayTo: '',
  minNights: '',
  maxNights: '',
  minLeadDays: '',
  maxLeadDays: '',
  roomTypeIds: Object.freeze([]),
  boardTypes: Object.freeze([]),
  sources: DEFAULT_PROMOTION_SOURCES,
});

/** @param {unknown} value */
const text = (value) => (value === null || value === undefined ? '' : String(value));

/** Tutar metni: "15.00" → "15", "250.50" → "250,5" (formda Türkçe yazım). @param {string | null} value */
function amountText(value) {
  if (value === null || value === undefined || value === '') return '';
  return String(Number(value)).replace('.', ',');
}

/**
 * Sunucudaki promosyondan form değerleri.
 * @param {any} promotion
 */
export function formOf(promotion) {
  if (!promotion) return { ...EMPTY_PROMOTION_FORM, roomTypeIds: [], boardTypes: [], sources: [...DEFAULT_PROMOTION_SOURCES] };
  return {
    name: promotion.name,
    notes: promotion.notes ?? '',
    requiresCoupon: promotion.requiresCoupon,
    discountType: promotion.discountType,
    discountValue: amountText(promotion.discountValue),
    stayNights: text(promotion.stayNights),
    payNights: text(promotion.payNights),
    bookFrom: promotion.bookFrom ?? '',
    bookTo: promotion.bookTo ?? '',
    stayFrom: promotion.stayFrom ?? '',
    stayTo: promotion.stayTo ?? '',
    minNights: text(promotion.minNights),
    maxNights: text(promotion.maxNights),
    minLeadDays: text(promotion.minLeadDays),
    maxLeadDays: text(promotion.maxLeadDays),
    roomTypeIds: [...promotion.roomTypeIds],
    boardTypes: [...promotion.boardTypes],
    sources: [...promotion.sources],
  };
}

/**
 * Gönderilecek gövde. Boş alanlar boş gider (sözleşme "yok" sayar); türün
 * kullanmadığı alanlar boşaltılır (tür değişince eski değer kalmasın).
 *
 * @param {ReturnType<typeof formOf>} form
 * @param {string | null} [expectedUpdatedAt] düzenlemede sürüm
 */
export function payloadOf(form, expectedUpdatedAt = null) {
  const freeNights = form.discountType === 'FREE_NIGHTS';
  return {
    ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
    name: form.name,
    notes: form.notes,
    requiresCoupon: form.requiresCoupon,
    discountType: form.discountType,
    discountValue: freeNights ? '' : form.discountValue,
    stayNights: freeNights ? form.stayNights : '',
    payNights: freeNights ? form.payNights : '',
    bookFrom: form.bookFrom,
    bookTo: form.bookTo,
    stayFrom: form.stayFrom,
    stayTo: form.stayTo,
    minNights: form.minNights,
    maxNights: form.maxNights,
    minLeadDays: form.minLeadDays,
    maxLeadDays: form.maxLeadDays,
    // Katalog sırası (ekranda ve denetim izinde hep aynı sıra).
    roomTypeIds: [...form.roomTypeIds],
    boardTypes: BOARD_TYPES.filter((board) => form.boardTypes.includes(board)),
    sources: PROMOTION_SOURCES.filter((source) => form.sources.includes(source)),
  };
}

/** "2027-06-01" → "01.06.2027" @param {string} value */
const dotted = (value) => {
  const [year, month, day] = value.split('-');
  return `${day}.${month}.${year}`;
};

/** Satış dönemi: "… arasında", "… ve sonrasında", "en geç …" (açık uçlu dönem doğal okunsun). @param {string} from @param {string} to */
const bookingText = (from, to) =>
  from && to
    ? tNow('promotions.rule.bookingBetween', { from: dotted(from), to: dotted(to) })
    : from
      ? tNow('promotions.rule.bookingFrom', { from: dotted(from) })
      : tNow('promotions.rule.bookingTo', { to: dotted(to) });

/** Konaklama dönemi: "… gecelerine", "… ve sonraki gecelere", "… ve önceki gecelere". @param {string} from @param {string} to */
const stayText = (from, to) =>
  from && to
    ? tNow('promotions.rule.stayBetween', { from: dotted(from), to: dotted(to) })
    : from
      ? tNow('promotions.rule.stayFrom', { from: dotted(from) })
      : tNow('promotions.rule.stayTo', { to: dotted(to) });

/** Para: "500" → "500", "250.5" → "250,50" (formda değil cümlede). @param {string} value */
const moneyText = (value) => {
  const number = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(number)) return String(value);
  return number.toLocaleString(getIntlLocale(), { minimumFractionDigits: Number.isInteger(number) ? 0 : 2, maximumFractionDigits: 2 });
};

/**
 * İndirimin kısa adı: "%15", "500 TRY indirim", "3 gece kal 2 gece öde".
 * @param {{ discountType: string, discountValue: string | number | null, stayNights: string | number | null, payNights: string | number | null }} rule
 * @param {string} currency
 */
export function discountPhrase(rule, currency) {
  if (rule.discountType === 'FREE_NIGHTS') {
    return rule.stayNights && rule.payNights
      ? tNow('promotions.rule.freeNights', { stay: rule.stayNights, pay: rule.payNights })
      : tNow('promotions.rule.freeNightsBlank');
  }
  const value = text(rule.discountValue);
  if (!value) return rule.discountType === 'PERCENT' ? tNow('promotions.rule.percentBlank') : tNow('promotions.rule.amountBlank');
  return rule.discountType === 'PERCENT'
    ? formatPercent(String(Number(value.replace(',', '.'))))
    : tNow('promotions.rule.amount', { amount: moneyText(value), currency });
}

/**
 * Kuralın okunur hâli: başlık (indirim) ve koşullar ayrı satırlar. Formda canlı
 * önizleme, listede ve kartta özet olarak kullanılır.
 *
 * @param {ReturnType<typeof formOf> | any} rule form değerleri ya da sunucudaki promosyon
 * @param {{ currency: string, roomTypeName: (id: string) => string, boardLabel: (board: string) => string }} context
 * @returns {{ headline: string, conditions: string[] }}
 */
export function describeRule(rule, { currency, roomTypeName, boardLabel }) {
  const conditions = [];
  conditions.push(rule.requiresCoupon ? tNow('promotions.rule.couponOnly') : tNow('promotions.rule.auto'));
  if (rule.bookFrom || rule.bookTo) conditions.push(tNow('promotions.rule.booking', { period: bookingText(rule.bookFrom, rule.bookTo) }));
  if (rule.stayFrom || rule.stayTo) conditions.push(tNow('promotions.rule.stay', { period: stayText(rule.stayFrom, rule.stayTo) }));
  const min = text(rule.minNights);
  const max = text(rule.maxNights);
  if (min && max) conditions.push(min === max ? tNow('promotions.rule.exactNights', { nights: min }) : tNow('promotions.rule.nightsRange', { min, max }));
  else if (min) conditions.push(tNow('promotions.rule.minNights', { nights: min }));
  else if (max) conditions.push(tNow('promotions.rule.maxNights', { nights: max }));
  const early = text(rule.minLeadDays);
  const late = text(rule.maxLeadDays);
  if (early && early !== '0') conditions.push(tNow('promotions.rule.earlyBooking', { days: early }));
  if (late) conditions.push(late === '0' ? tNow('promotions.rule.sameDay') : tNow('promotions.rule.lastMinute', { days: late }));
  if (rule.roomTypeIds.length) conditions.push(tNow('promotions.rule.roomTypes', { list: rule.roomTypeIds.map(roomTypeName).join(', ') }));
  if (rule.boardTypes.length) conditions.push(tNow('promotions.rule.boards', { list: rule.boardTypes.map(boardLabel).join(', ') }));
  const sources = PROMOTION_SOURCES.filter((source) => rule.sources.includes(source));
  if (sources.length === 0) conditions.push(tNow('promotions.rule.noChannel'));
  else if (sources.length === PROMOTION_SOURCES.length) conditions.push(tNow('promotions.rule.allChannels'));
  else if (sources.length === DEFAULT_PROMOTION_SOURCES.length && DEFAULT_PROMOTION_SOURCES.every((source) => sources.includes(source))) {
    conditions.push(tNow('promotions.rule.directChannels'));
  } else conditions.push(tNow('promotions.rule.channels', { list: sources.map((source) => tNow(`reservations.source.${source}`, source)).join(', ') }));
  return { headline: discountPhrase(rule, currency), conditions };
}

/**
 * Listede tek tıkla aç / kapa (oda tipi, pansiyon, kanal seçimi).
 * @template T
 * @param {T[]} list
 * @param {T} value
 */
export function toggle(list, value) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}
