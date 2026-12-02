import { addDays } from './planTheme.js';

/**
 * Oda planında sürükle-bırakla **tarih** değiştirme — saf kurallar (modül 5).
 *
 * İki hareket var:
 *
 * - **Kaydırma** (`SHIFT`): bar aynı satırda yatay sürüklenir; giriş ve çıkış
 *   aynı sayıda gece kayar, konaklama uzunluğu değişmez. Barın hangi gecesinden
 *   tutulduğu (`grabIndex`) sürükleme başında kaydedilir; bırakılan sütunla farkı
 *   kaç gece kayacağını verir. İçerideki misafirde giriş tarihi kilitlidir
 *   (sunucu da reddeder), bitmiş konaklama hiç taşınmaz.
 * - **Uzatma / kısaltma** (`RESIZE`): barın sağ kenarındaki tutamaç; yalnızca
 *   çıkış değişir. Bırakılan sütun **son gece** olur, çıkış onun ertesi günüdür.
 *   Gelecek ve içerideki konaklamada açık; çıkış max(giriş, otelin bugünü)
 *   sonrasında kalmalıdır.
 *
 * Başka satıra bırakmak oda değişikliğidir (eski davranış). Başka satıra **ve**
 * başka güne bırakmak reddedilir: oda ve tarih aynı sürüklemede değişmez —
 * iki ayrı kararı tek harekete sığdırmak kazara değişikliğe kapı açar.
 *
 * Buradaki kararlar ekrandaki veriyle verilen **ön** kararlardır; kesin karar
 * (müsaitlik, fiyat, kira sözleşmesi) sunucunundur.
 */

/** Tarihi sürüklenebilen (kaydırılabilen ya da uzatılabilen) durumlar. */
const DATE_EDITABLE_STATUSES = new Set(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

const DAY_MS = 86_400_000;

/** İki `YYYY-MM-DD` arasındaki gece sayısı. @param {string} from @param {string} to */
export function nightsBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * Fare konumunun düştüğü gece sütunu. Gece sütunları eşit genişliktedir
 * (`minmax(54px, 1fr)`); oda sütunu sabit genişlikte soldadır.
 *
 * @param {{ clientX: number, rowLeft: number, rowWidth: number, roomColumnPx: number, dayCount: number }} input
 * @returns {number | null} 0..dayCount-1; oda sütununun üstündeyse `null`
 */
export function dayIndexAt({ clientX, rowLeft, rowWidth, roomColumnPx, dayCount }) {
  if (dayCount <= 0) return null;
  const cellWidth = (rowWidth - roomColumnPx) / dayCount;
  if (!(cellWidth > 0)) return null;
  const offset = clientX - rowLeft - roomColumnPx;
  if (offset < 0) return null;
  return Math.min(dayCount - 1, Math.floor(offset / cellWidth));
}

/**
 * Bir barın tarihi sürüklenebilir mi? (taşınmış eski dilim geçmiştir)
 * @param {{ status: string, movedOut?: boolean }} bar
 */
export function isDateDraggable(bar) {
  return !bar.movedOut && DATE_EDITABLE_STATUSES.has(bar.status);
}

/**
 * Uzatma tutamacı gösterilir mi? Bar pencerenin sağından taşıyorsa görünen
 * kenar gerçek çıkış değildir; tutamaç yanıltmasın diye gizlenir.
 * @param {{ status: string, movedOut?: boolean, continuesAfter?: boolean }} bar
 */
export function canResize(bar) {
  return isDateDraggable(bar) && !bar.continuesAfter;
}

/**
 * Bırakma kararı.
 *
 * @param {{
 *   payload: { mode?: 'MOVE' | 'RESIZE', roomId: string | null, checkIn: string, checkOut: string, status: string, grabIndex?: number | null },
 *   roomId: string,
 *   dropIndex: number | null,
 *   dates: string[],
 *   today: string,
 * }} input
 * @returns {(
 *   | { type: 'NONE' }
 *   | { type: 'ROOM' }
 *   | { type: 'DATES', mode: 'SHIFT' | 'RESIZE', checkIn: string, checkOut: string }
 *   | { type: 'REFUSED', reason: 'ROOM_AND_DATES' | 'IN_HOUSE_SHIFT' | 'ENDED' | 'PAST_ARRIVAL' | 'CHECKOUT_TOO_EARLY' | 'OTHER_ROOM_RESIZE', minCheckOut?: string }
 * )}
 */
export function decideDrop({ payload, roomId, dropIndex, dates, today }) {
  if (payload.mode === 'RESIZE') return decideResize({ payload, roomId, dropIndex, dates, today });

  const sameRoom = payload.roomId === roomId;
  const delta = payload.grabIndex == null || dropIndex == null ? 0 : dropIndex - payload.grabIndex;
  if (delta === 0) return sameRoom ? { type: 'NONE' } : { type: 'ROOM' };
  if (!sameRoom) return payload.roomId === null ? { type: 'ROOM' } : { type: 'REFUSED', reason: 'ROOM_AND_DATES' };

  if (!DATE_EDITABLE_STATUSES.has(payload.status)) return { type: 'REFUSED', reason: 'ENDED' };
  if (payload.status === 'CHECKED_IN') return { type: 'REFUSED', reason: 'IN_HOUSE_SHIFT' };
  const checkIn = addDays(payload.checkIn, delta);
  if (checkIn < today) return { type: 'REFUSED', reason: 'PAST_ARRIVAL' };
  return { type: 'DATES', mode: 'SHIFT', checkIn, checkOut: addDays(payload.checkOut, delta) };
}

/** @param {Parameters<typeof decideDrop>[0]} input */
function decideResize({ payload, roomId, dropIndex, dates, today }) {
  if (payload.roomId !== roomId) return { type: 'REFUSED', reason: 'OTHER_ROOM_RESIZE' };
  if (dropIndex == null || !dates[dropIndex]) return { type: 'NONE' };
  if (!DATE_EDITABLE_STATUSES.has(payload.status)) return { type: 'REFUSED', reason: 'ENDED' };
  const checkOut = addDays(dates[dropIndex], 1);
  if (checkOut === payload.checkOut) return { type: 'NONE' };
  const minCheckOut = minimumCheckOut(payload, today);
  if (checkOut < minCheckOut) return { type: 'REFUSED', reason: 'CHECKOUT_TOO_EARLY', minCheckOut };
  return { type: 'DATES', mode: 'RESIZE', checkIn: payload.checkIn, checkOut };
}

/**
 * En erken çıkış: girişten ve otelin bugününden sonraki gün. (İçerideki
 * misafiri bugün çıkarmak check-out işidir, tarih düzenlemesi değil.)
 * @param {{ checkIn: string }} stay @param {string} today
 */
export function minimumCheckOut(stay, today) {
  return addDays(stay.checkIn > today ? stay.checkIn : today, 1);
}

/**
 * Sürüklerken hedef satırda gösterilecek hayalet bar (pencereye kırpılmış).
 * Geçerli bir tarih değişikliği değilse `null`.
 *
 * @param {Parameters<typeof decideDrop>[0]} input
 * @returns {{ startIndex: number, span: number, checkIn: string, checkOut: string } | null}
 */
export function ghostFor(input) {
  const decision = decideDrop(input);
  if (decision.type !== 'DATES') return null;
  const { dates } = input;
  const first = dates[0];
  const end = addDays(dates[dates.length - 1], 1);
  const from = decision.checkIn > first ? decision.checkIn : first;
  const to = decision.checkOut < end ? decision.checkOut : end;
  if (from >= to) return null;
  return { startIndex: nightsBetween(first, from), span: nightsBetween(from, to), checkIn: decision.checkIn, checkOut: decision.checkOut };
}
