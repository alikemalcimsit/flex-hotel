import { getCurrentLocale } from '../i18n/current.js';
import { tNow } from '../i18n/translate.js';
import { dateTimeFormat, numberFormat } from './intlCached.js';
import { policyPctText, quantityText, unitText } from './kitchenFormat.js';
import { escapeHtml } from './posPrint.js';

/**
 * Mutfak çıktıları (modül 43), A4: üretim planı (mutfak duvarı), malzeme ihtiyaç listesi
 * (gruba göre — kasap, manav…) ve satın alma talebi. Ayrı pencerede çizilip yazdırılır;
 * yemek, not, etkinlik adı kullanıcı girdisidir — her metin kaçışlanır.
 */

const MONEY_FORMAT = numberFormat('a4Money', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DAY = dateTimeFormat('a4Day', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
const STAMP = dateTimeFormat('a4Stamp', { dateStyle: 'short', timeStyle: 'short' });
/** @param {string | number} value */
const money = (value) => MONEY_FORMAT().format(Number(value));
/** Belge metni (etkin dilde); değişkenler kaçışlanmadan gelir, çıktı çağıran tarafta kaçışlanır. @param {string} key @param {Record<string, unknown>} [vars] */
const text = (key, vars) => tNow(`kitchen.print.${key}`, vars);

/** "2026-11-14" → "14 Kasım 2026 Cumartesi". @param {string} day */
const dayLong = (day) => DAY().format(new Date(`${day}T00:00:00Z`));
/** "2026-11-14T20:00" → "14.11 20:00". @param {string} wall */
const shortWall = (wall) => `${wall.slice(8, 10)}.${wall.slice(5, 7)} ${wall.slice(11, 16)}`;

const STYLE = `
  * { box-sizing: border-box; }
  @page { size: A4; margin: 12mm; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 11px; color: #111; margin: 0; }
  h1 { font-size: 17px; margin: 0 0 1mm; }
  h2 { font-size: 13px; margin: 5mm 0 1.5mm; padding-bottom: 1mm; border-bottom: 1.5px solid #111; }
  h3 { font-size: 11.5px; margin: 3mm 0 1mm; color: #333; }
  .meta { color: #555; margin: 0 0 3mm; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 1.2mm 1.5mm; border-bottom: 1px solid #ddd; text-align: left; vertical-align: top; }
  th { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: #555; border-bottom: 1px solid #999; }
  td.r, th.r { text-align: right; white-space: nowrap; }
  .muted { color: #666; font-size: 10px; }
  .tag { display: inline-block; padding: 0 1.5mm; border: 1px solid #999; border-radius: 2mm; font-size: 9.5px; margin-right: 1mm; }
  .draft { color: #b45309; font-weight: 600; }
  .box { display: inline-block; width: 4mm; height: 4mm; border: 1px solid #111; }
  tr { page-break-inside: avoid; }
`;

/** @param {string} title @param {string} body */
const documentOf = (title, body) =>
  `<!doctype html><html lang="${getCurrentLocale()}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;

/** @param {string} title @param {string} subtitle */
const header = (title, subtitle) => `<h1>${escapeHtml(title)}</h1><p class="meta">${escapeHtml(subtitle)} · ${escapeHtml(text('printedAt', { stamp: STAMP().format(new Date()) }))}</p>`;

/**
 * Üretim planı: gün → saat → görev (istasyon, yemek / ara ürün, miktar, hazır olacağı an,
 * etkinlik, salon). Kesinleşmemiş menünün görevi "taslak" işaretlidir; işaret kutusu
 * mutfakta elle "yapıldı" için.
 * @param {any} plan `GET /banquet/fnb/production` yanıtı @param {{ hotelName: string, stationLabel?: string }} options
 */
export function productionPlanHtml(plan, { hotelName, stationLabel }) {
  const days = plan.days
    .map((day) => {
      const rows = day.hours
        .flatMap((hour) =>
          hour.tasks.map(
            (task) => `<tr>
              <td><span class="box"></span></td>
              <td>${escapeHtml(task.startLocal.slice(11, 16))}</td>
              <td>${escapeHtml(tNow(`pos.station.${task.station}`, task.station))}</td>
              <td><strong>${escapeHtml(task.name)}</strong>${task.kind === 'PREP' ? ` <span class="tag">${escapeHtml(text('prepTag'))}</span>` : ''}${task.usedBy.length ? `<div class="muted">→ ${escapeHtml(task.usedBy.join(', '))}</div>` : ''}</td>
              <td class="r">${escapeHtml(quantityText(task.quantity, task.unit))}</td>
              <td>${escapeHtml(shortWall(task.readyLocal))}</td>
              <td>${escapeHtml(task.event.code)} · ${escapeHtml(task.event.name)}${task.menu.finalized ? '' : ` <span class="draft">${escapeHtml(text('draftMenu'))}</span>`}<div class="muted">${escapeHtml(task.venueName)} · ${escapeHtml(text('serviceAt', { time: shortWall(task.serveLocal) }))} · ${escapeHtml(text('guests', { count: task.menu.guests }))}</div>${task.menu.notes ? `<div class="muted">${escapeHtml(text('note', { note: task.menu.notes }))}</div>` : ''}</td>
            </tr>`,
          ),
        )
        .join('');
      return `<h2>${escapeHtml(dayLong(day.day))}</h2><table><thead><tr><th></th><th>${text('colStart')}</th><th>${text('colStation')}</th><th>${text('colWhat')}</th><th class="r">${text('colQuantity')}</th><th>${text('colReady')}</th><th>${text('colEvent')}</th></tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join('');
  const scope = `${plan.from === plan.to ? dayLong(plan.from) : `${dayLong(plan.from)} – ${dayLong(plan.to)}`}${stationLabel ? ` · ${stationLabel}` : ''}`;
  const empty = plan.days.length ? '' : `<p>${escapeHtml(text('noTasks'))}</p>`;
  return documentOf(text('productionTitle', { date: plan.from }), `${header(text('productionHeading', { hotel: hotelName }), scope)}${empty}${days}`);
}

/**
 * Malzeme ihtiyaç listesi: gruba göre (kasap, manav…); kesin, talep edilmiş, eksik, ihtiyaç günü.
 * @param {any} needs `GET /banquet/fnb/needs` yanıtı @param {{ hotelName: string }} options
 */
export function needsListHtml(needs, { hotelName }) {
  const groups = new Map();
  for (const row of needs.items) {
    if (!groups.has(row.group)) groups.set(row.group, []);
    groups.get(row.group).push(row);
  }
  const body = [...groups]
    .map(
      ([group, rows]) => `<h3>${escapeHtml(tNow(`kitchen.stockGroup.${group}`, group))}</h3><table><thead><tr><th>${text('colItem')}</th><th class="r">${text('colDefinite')}</th>${needs.includeTentative ? `<th class="r">${text('colTentative')}</th>` : ''}<th class="r">${text('colRequested')}</th><th class="r">${text('colShortfall')}</th><th>${text('colNeedDay')}</th></tr></thead><tbody>${rows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.name)}${row.code ? ` <span class="muted">${escapeHtml(row.code)}</span>` : ''}</td><td class="r">${escapeHtml(quantityText(row.definite, row.unit))}</td>${needs.includeTentative ? `<td class="r">${escapeHtml(quantityText(row.tentative, row.unit))}</td>` : ''}<td class="r">${escapeHtml(quantityText(row.requested, row.unit))}</td><td class="r"><strong>${escapeHtml(quantityText(row.shortfall, row.unit))}</strong></td><td>${escapeHtml(row.needDay ?? '—')}</td></tr>`,
        )
        .join('')}</tbody></table>`,
    )
    .join('');
  const subtitle = text('needsSubtitle', { from: needs.from, to: needs.to, events: needs.events, menus: needs.menus, pct: policyPctText(needs.overproductionPct) });
  return documentOf(text('needsTitle', { date: needs.from }), `${header(text('needsHeading', { hotel: hotelName }), subtitle)}${needs.items.length ? body : `<p>${escapeHtml(text('noNeeds'))}</p>`}`);
}

/**
 * Satın alma talebi: malzeme başına toplam, tahmini birim maliyet ve tutar; altında etkinlik dökümü.
 * @param {any} request `GET /purchasing/requests/:id` yanıtı @param {{ hotelName: string }} options
 */
export function purchaseRequestHtml(request, { hotelName }) {
  const rows = request.items
    .map(
      (item) => `<tr>
        <td><strong>${escapeHtml(item.name)}</strong>${item.code ? ` <span class="muted">${escapeHtml(item.code)}</span>` : ''}<div class="muted">${escapeHtml(tNow(`kitchen.stockGroup.${item.group}`, item.group))}</div></td>
        <td class="r">${escapeHtml(quantityText(item.quantity, item.unit))}</td>
        <td class="r">${money(item.unitCost)} / ${escapeHtml(unitText(item.unit))}</td>
        <td class="r">${money(item.cost)}</td>
        <td>${escapeHtml(item.neededBy)}</td>
        <td class="muted">${item.events.map((entry) => `${escapeHtml(entry.code ?? '—')}: ${escapeHtml(quantityText(entry.quantity, item.unit))} (${escapeHtml(entry.neededBy)})`).join('<br>')}</td>
      </tr>`,
    )
    .join('');
  const subtitle = text('requestSubtitle', { status: tNow(`purchasing.requestStatus.${request.status}`, request.status), neededBy: request.neededBy, requestedBy: request.requestedBy });
  return documentOf(
    request.number,
    `${header(text('requestHeading', { hotel: hotelName, number: request.number }), subtitle)}${request.note ? `<p><strong>${escapeHtml(text('noteLabel'))}</strong> ${escapeHtml(request.note)}</p>` : ''}<table><thead><tr><th>${text('colItem')}</th><th class="r">${text('colQuantity')}</th><th class="r">${text('colEstUnit')}</th><th class="r">${text('colEstAmount')}</th><th>${text('colNeed')}</th><th>${text('colEventBreakdown')}</th></tr></thead><tbody>${rows}</tbody></table><p class="r"><strong>${escapeHtml(text('estTotal', { amount: money(request.estimatedTotal) }))}</strong></p><p class="muted">${escapeHtml(text('requestFootnote'))}</p>`,
  );
}

/**
 * A4 belgeyi ayrı pencerede açıp yazdırır (tıklama içinde çağrılmalı). Açılamazsa `false`.
 * @param {string} html
 */
export function printDocument(html) {
  const view = window.open('', '_blank', 'width=960,height=760');
  if (!view) return false;
  view.document.open();
  view.document.write(html);
  view.document.close();
  view.focus();
  view.print();
  return true;
}
