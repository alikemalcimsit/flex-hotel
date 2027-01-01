/**
 * İmza çizgileri: her çizgi ekran pikseliyle nokta dizisi. Çizimin kendisi `SignaturePad.jsx`'te; burada tuvalden
 * bağımsız kurallar (imza sayılır mı, ekran dönünce nereye oturur).
 *
 * @typedef {{ x: number, y: number }} Point
 */

/** Bundan kısa çizim imza sayılmaz: yanlışlıkla dokunan parmak belgeyi imzalamasın. */
const MIN_INK_PX = 30;

/** @param {Point[][]} strokes çizilen toplam yol */
function inkLength(strokes) {
  let total = 0;
  for (const stroke of strokes) for (let i = 1; i < stroke.length; i += 1) total += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
  return total;
}

/** @param {Point[][]} strokes */
export function isSigned(strokes) {
  return inkLength(strokes) >= MIN_INK_PX;
}

/**
 * Alan daralınca (telefon çevrilince) imza sığacak kadar küçülür; oranı bozulmaz, genişleyince büyütülmez.
 * @param {Point[][]} strokes @param {{ width: number, height: number }} from @param {{ width: number, height: number }} to
 */
export function refit(strokes, from, to) {
  const scale = Math.min(1, to.width / from.width, to.height / from.height);
  return scale === 1 ? strokes : strokes.map((stroke) => stroke.map((point) => ({ x: point.x * scale, y: point.y * scale })));
}
