import { randomUUID } from 'node:crypto';
import { BOARD_TYPE_LABELS } from '@hotelos/hotel-contracts';
import { ConflictError } from '../../lib/errors.js';

/**
 * Teklifin e-postası (modül 36): kısa bir kapak metni, teklif PDF'i ekte. Şablon sistemi rezervasyona bağlı olduğu
 * için teklif şablonsuzdur; ek gönderim anında üretilir (`notifications/attachments.js`).
 */

const trMoney = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dotted = (day) => (day ? day.split('-').reverse().join('.') : '—');

/**
 * @param {{ quote: any, lead: { name: string }, hotel: { name: string, phone?: string | null } }} snapshot
 * @returns {{ subject: string, body: string }}
 */
export function quoteEmailText({ quote, lead, hotel }) {
  const nights = quote.nights.length;
  const board = BOARD_TYPE_LABELS[quote.boardType] ?? quote.boardType;
  const lines = [
    `Sayın ${lead.name},`,
    '',
    `${dotted(quote.checkIn)} – ${dotted(quote.checkOut)} (${nights} gece) tarihleri için ${quote.roomTypeName ?? 'oda'} · ${board} konaklama teklifimiz ektedir.`,
    '',
    `Toplam: ${trMoney.format(Number(quote.total))} ${quote.currency}${Number(quote.discountTotal) > 0 ? ` (${quote.promotionName} indirimi uygulandı: −${trMoney.format(Number(quote.discountTotal))} ${quote.currency})` : ''}. Teklif ${dotted(quote.validUntil)} tarihine kadar (dahil) geçerlidir; fiyat teklif anında sabitlenmiştir.`,
    '',
    `Onaylamak ya da sorularınız için bu e-postayı yanıtlayabilir${hotel.phone ? ` veya bizi arayabilirsiniz: ${hotel.phone}` : 'siniz'}.`,
    '',
    hotel.name,
  ];
  return { subject: `${hotel.name} — konaklama teklifiniz ${quote.code}`, body: lines.join('\n') };
}

/**
 * Teklif e-postasını kuyruğa yazar (teklifin "gönderildi" olduğu işlemin içinde: ikisi birlikte olur ya da hiç).
 * E-posta kanalı kapalıysa reddeder — personel "gönderildi" sanmasın.
 * @param {any} tx @param {(name: string, payload: object) => Promise<void>} stage
 * @param {{ hotelId: string, quoteId: string, to: string, snapshot: any, guestId: string | null, actor: string | null }} input
 */
export async function enqueueQuoteEmail(tx, stage, { hotelId, quoteId, to, snapshot, guestId, actor }) {
  const channel = await tx.notificationChannelConfig.findFirst({ where: { hotelId, channel: 'EMAIL', enabled: true, deletedAt: null }, select: { channel: true } });
  if (!channel) {
    throw new ConflictError('E-posta kanalı açık değil; Bildirimler → Kanallar\'dan açın ya da teklifi yalnız "gönderildi" işaretleyin.', 'EMAIL_CHANNEL_OFF');
  }
  const { subject, body } = quoteEmailText(snapshot);
  const id = randomUUID();
  await tx.notification.create({
    data: {
      id,
      hotelId,
      channel: 'EMAIL',
      source: 'SALES_QUOTE',
      language: 'tr',
      recipient: to,
      recipientName: snapshot.lead.name,
      subject,
      body,
      params: { teklifKodu: snapshot.quote.code },
      status: 'PENDING',
      nextAttemptAt: new Date(),
      guestId,
      attachment: { kind: 'SALES_QUOTE_PDF', id: quoteId },
      createdBy: actor,
    },
  });
  await stage('notification.send.requested', { hotelId, notificationId: id, channel: 'EMAIL', source: 'SALES_QUOTE' });
  return id;
}
