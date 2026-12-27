import { toDecimal, toIsoDay, toMoneyString } from '@hotelos/core';
import { FOLIO_ITEM_TYPE_LABELS, PAYMENT_KIND_LABELS, PAYMENT_METHOD_LABELS } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError } from '../../lib/errors.js';
import { dotted, formFields, letterhead, printedNow } from '../../lib/pdf-letterhead.js';
import { COLOR, SIZE, renderPdf, writePageFooters } from '../../lib/pdf-writer.js';
import { guestFullName } from '../reservations/guests.js';
import { getHotelSettings } from '../settings/service.js';
import { money } from './posting.js';
import { getFolio } from './service.js';

/**
 * Hesap dökümü (paket B): misafire verilen, "neye ne kadar" sorusunun cevabı olan yazılı folyo. Fatura değildir
 * (belgede yazar). İptal edilmiş kalem ve ödemeler ile ters kayıtları varsayılan olarak basılmaz: misafir
 * düzeltilmiş hatayı görüp soru sormasın; toplam iki durumda da aynıdır. Muhasebe isterse hepsi basılır.
 */

/** Tek dökümde en çok satır (büyük grubun ana hesabı bile sığar; sınırsız belge sunucuyu kilitlerdi). */
const MAX_ROWS = 5000;

const BLOCK_HEADING_HEIGHT = 26;
const BLOCK_LINE_HEIGHT = 15;

const LABELS = Object.freeze({
  tr: Object.freeze({
    title: 'HESAP DÖKÜMÜ', folio: 'Folyo', printed: 'Yazdırma', notInvoice: 'Bu belge bilgi amaçlıdır, fatura yerine geçmez.',
    guest: 'Misafir', account: 'Hesap', room: 'Oda', checkIn: 'Giriş', checkOut: 'Çıkış', reservation: 'Rezervasyon', payer: 'Ödeyen',
    charges: 'Harcamalar', payments: 'Ödemeler', none: 'Kayıt yok', date: 'Tarih', description: 'Açıklama', quantity: 'Adet', price: 'Birim fiyat', amount: 'Tutar', method: 'Yöntem', note: 'Açıklama',
    voided: 'iptal edildi', byType: 'Türüne göre', total: 'Toplam harcama', net: 'Vergisiz tutar', paid: 'Ödenen', paidOut: 'Misafir adına ödenen', balance: 'Kalan borç', credit: 'Misafirin alacağı', settled: 'Bakiye',
    pageOf: (page, total) => `Sayfa ${page} / ${total}`,
    types: FOLIO_ITEM_TYPE_LABELS, methods: PAYMENT_METHOD_LABELS, kinds: PAYMENT_KIND_LABELS, sources: Object.freeze({}),
  }),
  en: Object.freeze({
    title: 'GUEST FOLIO', folio: 'Folio', printed: 'Printed', notInvoice: 'This statement is for information only and does not replace an invoice.',
    guest: 'Guest', account: 'Account', room: 'Room', checkIn: 'Arrival', checkOut: 'Departure', reservation: 'Reservation', payer: 'Payer',
    charges: 'Charges', payments: 'Payments', none: 'No entries', date: 'Date', description: 'Description', quantity: 'Qty', price: 'Unit price', amount: 'Amount', method: 'Method', note: 'Details',
    voided: 'cancelled', byType: 'By category', total: 'Total charges', net: 'Net of tax', paid: 'Paid', paidOut: 'Paid out on your behalf', balance: 'Balance due', credit: 'Credit balance', settled: 'Balance',
    pageOf: (page, total) => `Page ${page} / ${total}`,
    types: Object.freeze({ ROOM: 'Accommodation', FNB: 'Restaurant', MINIBAR: 'Minibar', LAUNDRY: 'Laundry', SPA: 'Spa', OTHER: 'Other', DISCOUNT: 'Discount' }),
    methods: Object.freeze({ CASH: 'Cash', CARD: 'Credit card', TRANSFER: 'Bank transfer', VIRTUAL_POS: 'Online card payment', AGENCY: 'City ledger', VOUCHER: 'Voucher' }),
    kinds: Object.freeze({ PAYMENT: 'Payment', REFUND: 'Refund', REVERSAL: 'Reversal', PAID_OUT: 'Paid out on your behalf' }),
    // Sistemin Türkçe yazdığı sabit kalemlerin İngilizcesi; elle yazılan açıklama olduğu gibi kalır.
    sources: Object.freeze({ ROOM_NIGHT: 'Room charge', EARLY_CHECK_IN: 'Early check-in', LATE_CHECK_OUT: 'Late check-out', CANCELLATION: 'Cancellation fee', NO_SHOW: 'No-show fee', MIGRATION: 'Balance brought forward' }),
  }),
});

const LOCALES = Object.freeze({ tr: 'tr-TR', en: 'en-GB' });
/** Verginin adında oran zaten yazıyorsa ("KDV %10") bir daha eklenmez. @param {{ name: string, rate: string }} tax */
const taxLabel = (tax) => (tax.name.includes('%') ? tax.name : `${tax.name} %${Number(tax.rate)}`);

/**
 * @param {string} hotelId @param {string} folioId
 * @param {{ lang: 'tr' | 'en', includeVoided: boolean }} query
 * @returns {Promise<{ buffer: Buffer, fileName: string }>}
 */
export async function renderFolioStatement(hotelId, folioId, { lang, includeVoided }) {
  const detail = await getFolio(hotelId, folioId);
  const [hotel, items, payments] = await Promise.all([
    getHotelSettings(hotelId),
    prisma.folioItem.findMany({
      where: { hotelId, folioId, ...(includeVoided ? {} : { voidedAt: null, source: { not: 'REVERSAL' } }) },
      select: {
        reservationId: true, type: true, source: true, description: true, amount: true, quantity: true, total: true, serviceDate: true, voidedAt: true,
        reservation: { select: { room: { select: { number: true } }, guest: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: [{ serviceDate: 'asc' }, { postedAt: 'asc' }, { id: 'asc' }],
      take: MAX_ROWS + 1,
    }),
    prisma.payment.findMany({
      where: { hotelId, folioId, status: 'POSTED', ...(includeVoided ? {} : { voidedAt: null, kind: { not: 'REVERSAL' } }) },
      select: { kind: true, method: true, amount: true, currency: true, folioAmount: true, exchangeRate: true, businessDate: true, reference: true, note: true, voidedAt: true },
      orderBy: [{ businessDate: 'asc' }, { receivedAt: 'asc' }, { id: 'asc' }],
      take: MAX_ROWS + 1,
    }),
  ]);
  if (items.length > MAX_ROWS || payments.length > MAX_ROWS) throw new ConflictError(`Folyoda ${MAX_ROWS} satırdan fazla kayıt var; dökümü almak için hesabı bölün.`, 'STATEMENT_TOO_LONG');

  const { folio, stay, account } = detail;
  const t = LABELS[lang];
  const code = `${account?.code ?? stay.confirmationCode}-${folio.window}`;
  const format = new Intl.NumberFormat(LOCALES[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  /** @param {string} amount @param {string} [currency] */
  const priced = (amount, currency = folio.currency) => `${format.format(Number(amount))} ${currency}`;
  const printedAt = printedNow(hotel.timezone);

  const buffer = await renderPdf({
    info: { Title: `${t.title} ${code}`, Author: hotel.name },
    draw: (w) => {
      letterhead(w, { hotel, title: t.title, meta: [[t.folio, code], [t.printed, printedAt]] });
      formFields(
        w,
        [
          ...(stay
            ? [
                [t.guest, stay.guest.name],
                [t.room, [stay.room?.number, stay.roomType?.name].filter(Boolean).join(' · ')],
                [t.checkIn, dotted(stay.checkIn)],
                [t.checkOut, dotted(stay.checkOut)],
                [t.reservation, stay.confirmationCode],
              ]
            : [[t.account, `${account.code} · ${account.name}`]]),
          [t.payer, folio.payerName],
        ].filter(([, value]) => value),
      );
      w.gap(6);

      w.heading(t.charges);
      if (items.length === 0) w.paragraph(t.none, { color: COLOR.muted });
      else {
        w.table(
          [{ label: t.date, width: 17 }, { label: t.description, width: 68 }, { label: t.quantity, width: 10, align: 'right' }, { label: t.price, width: 24, align: 'right' }, { label: t.amount, width: 26, align: 'right' }],
          items.map((item) => [
            dotted(toIsoDay(item.serviceDate)),
            describe(item, { t, own: folio.reservationId }),
            String(item.quantity),
            format.format(Number(money(item.amount))),
            format.format(Number(money(item.total))),
          ]),
        );
      }
      w.gap(8);

      w.heading(t.payments);
      if (payments.length === 0) w.paragraph(t.none, { color: COLOR.muted });
      else {
        w.table(
          [{ label: t.date, width: 17 }, { label: t.method, width: 44 }, { label: t.note, width: 58 }, { label: t.amount, width: 26, align: 'right' }],
          payments.map((payment) => [
            dotted(toIsoDay(payment.businessDate)),
            [payment.kind === 'PAYMENT' ? null : t.kinds[payment.kind], t.methods[payment.method] ?? payment.method].filter(Boolean).join(' · '),
            [
              payment.currency === folio.currency ? null : `${priced(money(payment.amount), payment.currency)} × ${Number(payment.exchangeRate)}`,
              payment.reference,
              // Misafir adına ödemede neye ödendiği nottadır; öbür notlar personelin kendi notudur, misafire basılmaz.
              payment.kind === 'PAID_OUT' ? payment.note : null,
              payment.voidedAt ? t.voided : null,
            ].filter(Boolean).join(' · '),
            format.format(Number(money(payment.folioAmount))),
          ]),
        );
      }
      w.gap(8);

      if (detail.typeTotals.length > 1) {
        // Başlık ile satırları iki sayfaya bölünmesin.
        w.ensure(BLOCK_HEADING_HEIGHT + Math.ceil(detail.typeTotals.length / 2) * BLOCK_LINE_HEIGHT);
        w.heading(t.byType);
        w.pairs(detail.typeTotals.map((row) => [t.types[row.type], priced(row.total)]));
        w.gap(6);
      }
      const balance = toDecimal(folio.balance);
      const balanceLine = balance.greaterThan(0) ? [t.balance, balance] : balance.lessThan(0) ? [t.credit, balance.negated()] : [t.settled, balance];
      w.totals([
        { label: t.net, value: priced(detail.netTotal) },
        ...detail.taxSummary.map((tax) => ({ label: taxLabel(tax), value: priced(tax.amount) })),
        { label: t.total, value: priced(folio.chargesTotal) },
        ...(Number(detail.paidOutTotal) > 0 ? [{ label: t.paidOut, value: priced(detail.paidOutTotal) }] : []),
        { label: t.paid, value: priced(detail.receivedTotal) },
        { label: balanceLine[0], value: priced(toMoneyString(balanceLine[1])), strong: true },
      ]);
      w.gap(10);
      w.paragraph(t.notInvoice, { size: SIZE.small, color: COLOR.muted });
    },
    footer: (doc) => writePageFooters(doc, (page, total) => `${hotel.name} · ${code} · ${t.pageOf(page, total)}`),
  });
  return { buffer, fileName: `hesap-dokumu-${code}.pdf` };
}

/**
 * Kalemin adı; başka odanın kalemiyse (grup hesabı, birleştirilmiş folyo) başına oda ve misafir yazılır.
 * @param {any} item @param {{ t: any, own: string | null }} context
 */
function describe(item, { t, own }) {
  const text = t.sources[item.source] ?? item.description;
  const from = item.reservation && item.reservationId !== own ? [item.reservation.room ? `${t.room} ${item.reservation.room.number}` : null, guestFullName(item.reservation.guest)].filter(Boolean).join(' ') : null;
  return [from, text, item.voidedAt ? t.voided : null].filter(Boolean).join(' · ');
}
