import { equalShares, utcToZonedWallTime } from '@hotelos/hotel-contracts';
import { getCurrentLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
import { dateTimeFormat, numberFormat } from './intlCached.js';

/**
 * POS fişleri (modül 39): hesap (bilgi) fişi ve mutfak fişi. Fiş ayrı bir pencerede 80 mm
 * rulo genişliğinde çizilip yazdırılır; uygulamanın sayfa düzenine yazdırma kuralı
 * eklenmez. Ürün adı, not ve gerekçe kullanıcı girdisidir: her metin kaçışlanır.
 *
 * Mali fiş (ÖKC / yazar kasa) bu modülün kapsamında değildir: hesap fişi "bilgi fişidir"
 * notunu taşır.
 */

const ESCAPES = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });
/** @param {unknown} value */
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);

const MONEY = numberFormat('slipMoney', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** @param {string | number} value */
const amount = (value) => MONEY().format(Number(value));
const STAMP_FORMAT = dateTimeFormat('slipStamp', { dateStyle: 'short', timeStyle: 'short' });
/** @param {Date} date */
const stamp = (date) => STAMP_FORMAT().format(date);
/** Fiş metni (etkin dilde); değişkenler çağıran tarafta kaçışlanır. @param {string} key @param {Record<string, unknown>} [vars] */
const text = (key, vars) => tNow(`pos.print.${key}`, vars);

const STYLE = `
  * { box-sizing: border-box; }
  body { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; width: 72mm; margin: 0 auto; padding: 4mm 0; color: #000; }
  h1 { font-size: 15px; text-align: center; margin: 0 0 2mm; }
  h2 { font-size: 13px; margin: 3mm 0 1mm; border-bottom: 1px dashed #000; }
  p { margin: 0 0 1mm; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 0.5mm 0; vertical-align: top; }
  td.r { text-align: right; white-space: nowrap; }
  .muted { color: #444; font-size: 11px; }
  .big { font-size: 15px; font-weight: bold; }
  .rule { border-top: 1px dashed #000; margin: 2mm 0; }
  .note { font-style: italic; padding-left: 4mm; }
  .center { text-align: center; }
`;

/** @param {string} title @param {string} body */
const documentOf = (title, body) =>
  `<!doctype html><html lang="${getCurrentLocale()}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;

/** @param {any} check */
const headerOf = (check) =>
  `<h1>${escapeHtml(check.outlet.name)}</h1>` +
  `<p>${check.table ? `${text('table')} <strong>${escapeHtml(check.table.name)}</strong> · ` : ''}${escapeHtml(check.number)}</p>` +
  `<p class="muted">${escapeHtml(stamp(new Date()))} · ${escapeHtml(check.waiterEmail)} · ${escapeHtml(text('covers', { count: check.covers }))}</p>`;

/**
 * Hesap fişi: faturalanan kalemler (ikram / iptal düşülmüş), indirim, vergi dökümü, toplam,
 * alınan / odaya yazılan, kalan ve kişi başı öneri.
 * @param {any} check `GET /pos/checks/:id` yanıtı
 */
export function billSlipHtml(check) {
  const rows = check.lines
    .map((line) => {
      const billable = line.quantity - line.voidedQuantity - line.compedQuantity;
      const extra = [line.compedQuantity ? text('comped', { count: line.compedQuantity }) : '', line.voidedQuantity ? text('voided', { count: line.voidedQuantity }) : ''].filter(Boolean).join(', ');
      if (billable <= 0 && !extra) return '';
      return `<tr><td>${billable} × ${escapeHtml(line.name)}${extra ? `<div class="muted">(${escapeHtml(extra)})</div>` : ''}</td><td class="r">${amount(line.total)}</td></tr>`;
    })
    .join('');
  const totals = check.totals;
  const taxes = totals.taxes.map((tax) => `<tr><td class="muted">${escapeHtml(text(tax.included ? 'taxIncluded' : 'tax', { name: tax.name, rate: tax.rate }))}</td><td class="r muted">${amount(tax.amount)}</td></tr>`).join('');
  const settled = Number(check.paidTotal) + Number(check.roomChargeTotal);
  const shares = check.covers > 1 && Number(check.balance) > 0 ? equalShares(check.balance, check.covers) : [];
  const body =
    headerOf(check) +
    `<h2>${text('bill')}</h2>` +
    `<table>${rows}</table><div class="rule"></div><table>` +
    `<tr><td>${text('subtotal')}</td><td class="r">${amount(totals.subtotal)}</td></tr>` +
    (Number(totals.discountTotal) ? `<tr><td>${text('discount')}</td><td class="r">−${amount(totals.discountTotal)}</td></tr>` : '') +
    taxes +
    `<tr><td class="big">${text('total')}</td><td class="r big">${amount(totals.grandTotal)} ${escapeHtml(check.currency)}</td></tr>` +
    (settled ? `<tr><td>${text('settled')}</td><td class="r">−${amount(settled)}</td></tr><tr><td class="big">${text('balance')}</td><td class="r big">${amount(check.balance)}</td></tr>` : '') +
    '</table>' +
    (shares.length ? `<p class="muted">${text('perPerson', { count: check.covers, shares: shares.map(amount).join(' / ') })}</p>` : '') +
    `<div class="rule"></div><p class="center muted">${text('notFiscal')}</p>`;
  return documentOf(text('billTitle', { number: check.number }), body);
}

/**
 * Mutfak fişi: bir sipariş turunun kalemleri istasyona göre (mutfağa gitmeyenler hariç),
 * notlarıyla.
 * @param {any} check @param {string} orderId tur
 */
export function kitchenSlipHtml(check, orderId) {
  const order = check.orders.find((entry) => entry.id === orderId);
  const seq = order?.seq ?? '';
  const lines = check.lines.filter((line) => line.orderId === orderId && line.station !== 'NONE');
  const stations = [...new Set(lines.map((line) => line.station))];
  const body =
    headerOf(check) +
    `<p class="big">${text('round', { seq })}${order ? ` · ${escapeHtml(stamp(new Date(order.sentAt)))}` : ''}</p>` +
    stations
      .map(
        (station) =>
          `<h2>${escapeHtml(tNow(`pos.station.${station}`, station))}</h2><table>` +
          lines
            .filter((line) => line.station === station)
            .map((line) => `<tr><td class="big">${line.quantity} × ${escapeHtml(line.name)}${line.note ? `<div class="note">${escapeHtml(line.note)}</div>` : ''}</td></tr>`)
            .join('') +
          '</table>',
      )
      .join('') +
    (lines.length ? '' : `<p>${text('noKitchenLines')}</p>`);
  return documentOf(text('kitchenTitle', { number: check.number, seq }), body);
}

/**
 * Garson vardiya fişi (gün sonu): kasa (avans, nakit, beklenen, sayılan, fark), yöntem
 * bazında tahsilat, satış, indirim / ikram / iptal / zayi, odaya yazılan, en çok satanlar.
 * @param {any} report `GET /pos/shifts/:id/report` yanıtı
 * @param {Record<string, string>} methodLabels yöntem adları
 */
export function shiftSlipHtml(report, methodLabels) {
  const { shift, sales, currency } = report;
  const line = (label, value) => `<tr><td>${escapeHtml(label)}</td><td class="r">${value}</td></tr>`;
  const body =
    `<h1>${text('shiftReport')}</h1><p>${escapeHtml(shift.waiterEmail)}${shift.outletName ? ` · ${escapeHtml(shift.outletName)}` : ''}</p>` +
    `<p class="muted">${escapeHtml(stamp(new Date(shift.openedAt)))} – ${shift.closedAt ? escapeHtml(stamp(new Date(shift.closedAt))) : text('open')}</p>` +
    `<h2>${text('cash')}</h2><table>` +
    line(text('float'), amount(shift.cash.openingFloat)) +
    line(text('cashNet'), amount(shift.cash.cashNet)) +
    line(text('expectedCash'), amount(shift.cash.expectedCash)) +
    (shift.countedCash !== null ? line(text('counted'), amount(shift.countedCash)) + `<tr><td class="big">${text('variance')}</td><td class="r big">${amount(shift.variance)}</td></tr>` : '') +
    `</table><h2>${text('collections')}</h2><table>` +
    shift.payments.map((row) => line(methodLabels[row.method] ?? row.method, amount(row.net))).join('') +
    line(text('roomCharged'), amount(report.roomCharges.amount)) +
    `</table><h2>${text('sales')}</h2><table>` +
    line(text('checksCovers'), `${sales.checks} / ${sales.covers}`) +
    line(text('discount'), amount(sales.discountTotal)) +
    line(text('comp'), amount(sales.compTotal)) +
    line(text('void'), amount(sales.voidTotal)) +
    line(text('waste', { count: sales.wasteCount }), amount(sales.wasteTotal)) +
    `<tr><td class="big">${text('total')}</td><td class="r big">${amount(sales.grandTotal)} ${escapeHtml(currency)}</td></tr>` +
    '</table>' +
    (report.topItems.length ? `<h2>${text('topItems')}</h2><table>` + report.topItems.map((item) => line(`${item.quantity} × ${item.name}`, amount(item.amount))).join('') + '</table>' : '');
  return documentOf(text('shiftTitle', { waiter: shift.waiterEmail }), body);
}

/** Otelin saati "26.10 07:30". @param {string | null} value @param {string} timeZone */
const hotelClock = (value, timeZone) => {
  if (!value) return '—';
  const wall = utcToZonedWallTime(value, timeZone);
  return `${wall.slice(8, 10)}.${wall.slice(5, 7)} ${wall.slice(11, 16)}`;
};

/**
 * Oda servisi teslim fişi (modül 41): götürenin tepsideki fişi — oda, misafir, sipariş no, istenen / hedef saat,
 * kalemler (notlarıyla), misafirin notu, tutar. Saatler otelin saatiyle.
 * @param {any} order `GET /pos/room-service/orders/:id` yanıtı
 * @param {string} timeZone
 */
export function roomServiceSlipHtml(order, timeZone) {
  const room = order.movedTo ?? order.roomNumber;
  const items = order.items
    .map((item) => `<tr><td>${item.quantity} × ${escapeHtml(item.name)}${item.note ? `<div class="note">${escapeHtml(item.note)}</div>` : ''}</td><td class="r">${amount(Number(item.unitPrice) * item.quantity)}</td></tr>`)
    .join('');
  const body =
    `<h1>${text('room')} ${escapeHtml(room)}</h1>` +
    `<p class="center big">${escapeHtml(order.guestName)}</p>` +
    `<p>${escapeHtml(order.number)} · ${escapeHtml(order.outletName ?? '')} · ${escapeHtml(text('covers', { count: order.covers }))}</p>` +
    `<p class="muted">${escapeHtml(order.source ? tNow(`pos.rsSource.${order.source}`, '') : '')} · ${escapeHtml(text('orderedAt', { time: hotelClock(order.createdAt, timeZone) }))}</p>` +
    `<p class="big">${escapeHtml(order.deliverAt ? text('deliverAt', { time: hotelClock(order.deliverAt, timeZone) }) : text('dueAt', { time: hotelClock(order.dueAt, timeZone) }))}</p>` +
    (order.movedTo ? `<p>${escapeHtml(text('movedFrom', { room: order.roomNumber }))}</p>` : '') +
    '<div class="rule"></div>' +
    `<table>${items}</table>` +
    (order.note ? `<div class="rule"></div><p class="note">${escapeHtml(order.note)}</p>` : '') +
    '<div class="rule"></div>' +
    `<table><tr><td>${text('bill')}</td><td class="r big">${amount(order.check?.grandTotal ?? order.itemsTotal)}</td></tr></table>` +
    `<p class="muted">${text(order.trayExpected ? 'trayExpected' : 'noTray')}</p>`;
  return documentOf(text('roomServiceTitle', { number: order.number }), body);
}

/**
 * Hazırlık listesi (kahvaltı kartı): günün üretim toplamı ve teslim saati aralıkları — her aralıkta ürün toplamı ve
 * odalar (kalemleri, notlarıyla).
 * @param {any} prep `GET /pos/room-service/prep` yanıtı
 */
export function prepListHtml(prep) {
  const totals = (items) => items.map((item) => `<tr><td>${escapeHtml(item.name)}${item.note ? ` <span class="muted">(${escapeHtml(item.note)})</span>` : ''}</td><td class="r big">${item.quantity}</td></tr>`).join('');
  const slots = prep.slots
    .map(
      (slot) =>
        `<h2>${escapeHtml(slot.time)} · ${escapeHtml(text('rooms', { count: slot.orders.length }))}</h2><table>${totals(slot.items)}</table>` +
        slot.orders
          .map(
            (order) =>
              `<p><strong>${text('room')} ${escapeHtml(order.movedTo ?? order.roomNumber)}</strong> · ${escapeHtml(utcToZonedWallTime(order.deliverAt, prep.timezone).slice(11, 16))} · ${escapeHtml(text('covers', { count: order.covers }))}</p>` +
              order.items.map((item) => `<p class="note">${item.quantity} × ${escapeHtml(item.name)}${item.note ? ` — ${escapeHtml(item.note)}` : ''}</p>`).join('') +
              (order.note ? `<p class="note muted">${escapeHtml(order.note)}</p>` : ''),
          )
          .join(''),
    )
    .join('');
  const body =
    `<h1>${text('prepList')}</h1><p class="center">${escapeHtml(prep.date)} · ${escapeHtml(text('orders', { count: prep.total }))}</p>` +
    `<h2>${text('dayTotal')}</h2><table>${totals(prep.items)}</table>` +
    slots +
    (prep.truncated ? `<p class="big">${text('truncated')}</p>` : '');
  return documentOf(text('prepTitle', { date: prep.date }), body);
}

/**
 * Fişi ayrı pencerede açıp yazdırır (tıklama içinde çağrılmalı; açılır pencere engelinden
 * geçer). Pencere açılamazsa `false`.
 * @param {string} html
 */
export function printHtml(html) {
  const view = window.open('', '_blank', 'width=420,height=680');
  if (!view) return false;
  view.document.open();
  view.document.write(html);
  view.document.close();
  view.focus();
  view.print();
  return true;
}
