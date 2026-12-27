import { utcToZonedWallTime } from '@hotelos/hotel-contracts';
import { COLOR, SIZE } from './pdf-writer.js';

/**
 * Misafire verilen belgelerin (konaklama belgesi, hesap dökümü) ortak başlığı: solda otelin adı ve iletişimi,
 * sağda belgenin adı ve kısa künyesi.
 */

const RIGHT_WIDTH = 200;

/** "2026-12-27" → "27.12.2026" @param {string} day */
export const dotted = (day) => day.split('-').reverse().join('.');

/** Yazdırma anı, otelin saatiyle: "27.12.2026 16:37" @param {string} timezone */
export function printedNow(timezone) {
  const [day, time] = utcToZonedWallTime(new Date(), timezone).split('T');
  return `${dotted(day)} ${time}`;
}

/**
 * @param {import('./pdf-writer.js').Writer} w
 * @param {{ hotel: { name: string, address?: string | null, phone?: string | null, email?: string | null }, title: string, meta: Array<[string, string]> }} input
 */
export function letterhead(w, { hotel, title, meta }) {
  const { doc } = w;
  const top = w.y;
  const leftWidth = w.width - RIGHT_WIDTH - 16;
  w.bold(SIZE.title - 2, COLOR.accent);
  doc.text(hotel.name, w.left, top, { width: leftWidth });
  let leftY = top + doc.heightOfString(hotel.name, { width: leftWidth }) + 3;
  w.regular(SIZE.small, COLOR.muted);
  for (const line of [hotel.address, [hotel.phone, hotel.email].filter(Boolean).join(' · ')].filter(Boolean)) {
    doc.text(line, w.left, leftY, { width: leftWidth });
    leftY += doc.heightOfString(line, { width: leftWidth }) + 1;
  }
  const rightX = w.left + w.width - RIGHT_WIDTH;
  w.bold(SIZE.title - 3, COLOR.text);
  doc.text(title, rightX, top, { width: RIGHT_WIDTH, align: 'right' });
  let rightY = top + doc.heightOfString(title, { width: RIGHT_WIDTH }) + 3;
  w.regular(SIZE.small, COLOR.text);
  for (const [label, value] of meta) {
    const line = `${label}: ${value}`;
    doc.text(line, rightX, rightY, { width: RIGHT_WIDTH, align: 'right' });
    rightY += doc.heightOfString(line, { width: RIGHT_WIDTH }) + 1;
  }
  w.y = Math.max(leftY, rightY) + 6;
  doc.moveTo(w.left, w.y).lineTo(w.left + w.width, w.y).lineWidth(1).strokeColor(COLOR.accent).stroke();
  w.y += 10;
}

const FIELD_HEIGHT = 17;
const FIELD_LABEL_WIDTH = 96;

/**
 * İki sütunlu alanlar; değeri olmayanın yerine elle yazılacak çizgi çizilir (misafir eksiğini kalemle doldurur).
 * @param {import('./pdf-writer.js').Writer} w @param {Array<[string, string | null | undefined]>} fields
 */
export function formFields(w, fields) {
  const { doc } = w;
  const half = w.width / 2;
  const valueWidth = half - FIELD_LABEL_WIDTH - 10;
  for (let index = 0; index < fields.length; index += 2) {
    const row = fields.slice(index, index + 2);
    w.regular();
    const height = Math.max(FIELD_HEIGHT, ...row.map(([, value]) => (value ? doc.heightOfString(value, { width: valueWidth }) + 6 : 0)));
    w.ensure(height);
    row.forEach(([label, value], column) => {
      const x = w.left + column * half;
      w.regular(SIZE.small, COLOR.muted);
      doc.text(label, x, w.y + 1, { width: FIELD_LABEL_WIDTH });
      if (value) {
        w.regular();
        doc.text(value, x + FIELD_LABEL_WIDTH, w.y, { width: valueWidth });
      } else {
        const lineY = w.y + SIZE.body + 3;
        doc.moveTo(x + FIELD_LABEL_WIDTH, lineY).lineTo(x + FIELD_LABEL_WIDTH + valueWidth, lineY).lineWidth(0.5).strokeColor(COLOR.muted).stroke();
      }
    });
    w.y += height;
  }
}

/**
 * Yan yana imza yerleri.
 * @param {import('./pdf-writer.js').Writer} w @param {Array<{ label: string, name?: string | null }>} slots
 */
export function signatures(w, slots) {
  const { doc } = w;
  const height = 58;
  w.ensure(height);
  const width = w.width / slots.length;
  slots.forEach((slot, index) => {
    const x = w.left + index * width;
    w.regular(SIZE.small, COLOR.muted);
    doc.text(slot.label, x, w.y, { width: width - 16 });
    if (slot.name) {
      w.regular(SIZE.body, COLOR.text);
      doc.text(slot.name, x, w.y + 11, { width: width - 16 });
    }
    doc.moveTo(x, w.y + height - 8).lineTo(x + width - 16, w.y + height - 8).lineWidth(0.6).strokeColor(COLOR.muted).stroke();
  });
  w.y += height;
}

/** Ülke kodu → adı ("DE" → "Almanya"); bilinmeyen kod olduğu gibi. @param {string | null | undefined} code @param {string} lang */
export function regionName(code, lang) {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
