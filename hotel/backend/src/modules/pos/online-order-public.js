import { randomUUID } from 'node:crypto';
import { getContext, runWithContext } from '@hotelos/core';
import {
  DELIVERY_ACTIVE_STATUSES,
  ONLINE_ORDER_PENDING_STATUSES,
  internationalPhone,
  onlineCustomerStatus,
  onlineMinimumError,
  onlineSlotStart,
  resolveOnlineZone,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { needsLargePaymentApproval } from '../payments/rules.js';
import { startPayment } from '../payment-gateway/checkout.js';
import { loadGatewaySettings, logLinkEvent, newLinkCode } from '../payment-gateway/shared.js';
import { getActiveTaxes, getHotelSettings } from '../settings/service.js';
import { nextDeliveryNumber } from './delivery.js';
import { outletPublicMenu } from './menu-public.js';
import { issueChallenge, newTrackingNonce, trackingOrderId, trackingToken, verifyChallenge, verifyTrackingToken } from './online-order-links.js';
import { cancelPendingInTx, CANCELLED_BY_CUSTOMER, CANCELLED_BY_EXPIRY, lockedOnlineOrder, publishOnline } from './online-order.js';
import { closedReason, onlineOrderTotals } from './online-order-rules.js';
import { loadOnlineOrderSettings, onlinePaymentReadiness } from './online-order-settings.js';
import { quoteLines } from './room-service.js';
import { iso, loadPosSettings, money, prisma } from './shared.js';

/**
 * Online paket sipariş sayfasının oturumsuz uçları (modül 42'nin public sayfası; misafir uygulaması).
 *
 * - **Dükkân** (`GET /:hotelCode`): ayar kapalıysa / satış noktası yoksa 404 (otelin varlığı da söylenmez). Menü paket
 *   servis noktasında satılan gruplardır (QR menünün biçimi); bölgeler, ödeme seçenekleri (online ödeme yalnız Sanal POS
 *   hazırken), şu an açık mı (saat / açık vardiya), işlem sorusu.
 * - **Sipariş** (`POST /:hotelCode/orders`): her şey sunucuda yeniden hesaplanır (fiyat, bölge ücreti, vergi, en az
 *   tutar). Tuzak alanı dolu, soru çözülmemiş / kullanılmış, saat dışı, dilim dolu ya da telefonun açık sipariş sınırı
 *   aşıldıysa alınmaz. İstek kimliği aynıysa aynı sipariş döner. Online ödemede Sanal POS linki siparişle aynı
 *   transaction'da açılır, sonra müşteri sağlayıcının sayfasına yönlenir.
 * - **Takip** (`/track/:token`): imzalı bağlantı; durum, kalemler, toplam; ödeme (yeniden dene) ve iptal (ödeme /
 *   onay öncesi). Kimlik tutmazsa "bulunamadı" (neyin tutmadığı söylenmez).
 */

const CUSTOMER_ACTOR = 'müşteri · online sipariş';
/** Telefon başına açık sipariş sayılırken bakılan pencere (index'li tarih aralığı). */
const ACTIVE_LOOKBACK_MS = 24 * 3_600_000;

/** @param {string} label */
const setActor = (label) => {
  const context = getContext();
  if (context) context.actor = label;
};

/**
 * Açık online siparişi olan otel ve ayarı; yoksa 404.
 * @param {string} hotelCode büyük harf
 */
async function resolveShop(hotelCode) {
  const row = await prisma.hotel.findFirst({ where: { code: hotelCode }, select: { id: true } });
  if (!row) throw new NotFoundError('Sipariş sayfası bulunamadı');
  const settings = await loadOnlineOrderSettings(prisma, row.id);
  if (!settings.isEnabled || !settings.outletId) throw new NotFoundError('Sipariş sayfası bulunamadı');
  const outlet = await prisma.posOutlet.findFirst({ where: { id: settings.outletId, hotelId: row.id, kind: 'DELIVERY', isActive: true }, select: { id: true, code: true, name: true } });
  if (!outlet) throw new NotFoundError('Sipariş sayfası bulunamadı');
  return { hotelId: row.id, settings, outlet, hotel: await getHotelSettings(row.id) };
}

/** Siparişi pişirip götürecek açık vardiya var mı (noktanın ya da noktasız). @param {any} client @param {string} hotelId @param {string} outletId */
const hasOpenShift = async (client, hotelId, outletId) => (await client.posShift.count({ where: { hotelId, status: 'OPEN', OR: [{ outletId }, { outletId: null }] } })) > 0;

/** Bölgesizken paket politikası. @param {any} posSettings */
const fallbackZone = (posSettings) => ({ fee: money(posSettings.deliveryFee), minOrder: money(posSettings.deliveryMinOrder), minutes: posSettings.deliveryOrderMinutes });

/** Müşteriye açık ödeme seçenekleri. @param {any} settings @param {boolean} onlineReady */
const paymentOptions = (settings, onlineReady) =>
  [settings.allowDoorCash && 'DOOR_CASH', settings.allowDoorCard && 'DOOR_CARD', settings.allowOnlinePay && onlineReady && 'ONLINE'].filter(Boolean);

/* ══════════════════ Dükkân ══════════════════ */

/** @param {string} hotelCode */
export async function getShop(hotelCode) {
  const { hotelId, settings, outlet, hotel } = await resolveShop(hotelCode);
  const [menu, posSettings, readiness, shiftOpen] = await Promise.all([
    outletPublicMenu(hotelId, hotel, outlet),
    loadPosSettings(prisma, hotelId),
    onlinePaymentReadiness(hotelId),
    hasOpenShift(prisma, hotelId, outlet.id),
  ]);
  const reason = closedReason({ hours: settings.hours, now: new Date(), timeZone: hotel.timezone, hasShift: shiftOpen });
  return {
    hotel: { name: hotel.name, phone: hotel.phone ?? null, currency: hotel.currency, timezone: hotel.timezone },
    outlet: { name: outlet.name },
    open: !reason,
    closedReason: reason,
    hours: settings.hours,
    zones: settings.zones.map(({ code, name, fee, minOrder, minutes }) => ({ code, name, fee, minOrder, minutes })),
    defaults: fallbackZone(posSettings),
    payments: paymentOptions(settings, readiness.ready),
    testPayment: readiness.ready && settings.allowOnlinePay && readiness.provider === 'TEST',
    notice: settings.notice,
    categories: menu.categories,
    challenge: issueChallenge(hotel.code),
  };
}

/* ══════════════════ Sipariş ══════════════════ */

/**
 * @param {string} hotelCode
 * @param {any} input `publicOnlineOrderSchema`
 * @param {{ ip?: string | null, locale?: string | null }} [meta]
 * @returns {Promise<{ token: string, number: string, status: string, redirectUrl: string | null, duplicate: boolean }>}
 */
export async function placeOrder(hotelCode, input, meta = {}) {
  setActor(CUSTOMER_ACTOR);
  const { hotelId, settings, outlet, hotel } = await resolveShop(hotelCode);
  // İnsan doldurmaz (görünmez alan): bota neyin tuttuğu söylenmez.
  if (input.website) throw new ConflictError('Sipariş alınamadı; sayfayı yenileyip tekrar deneyin.', 'ORDER_REJECTED');
  const existing = await prisma.onlineOrder.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true, trackingNonce: true, number: true, status: true } });
  if (existing) return { token: trackingToken(existing), number: existing.number, status: existing.status, redirectUrl: null, duplicate: true };

  const challenge = verifyChallenge(hotel.code, input.challenge);
  if (!challenge.ok) throw new ConflictError('Güvenlik doğrulaması geçmedi ya da süresi doldu; sayfayı yenileyip tekrar deneyin.', 'CHALLENGE_FAILED');
  const phone = internationalPhone(input.phone, hotel.phoneCountryCode);
  if (!phone) throw new ValidationError('Telefon geçersiz', { field: 'phone' });
  const readiness = await onlinePaymentReadiness(hotelId);
  if (!paymentOptions(settings, readiness.ready).includes(input.payment)) throw new ValidationError('Bu ödeme yöntemi şu an kullanılamıyor', { field: 'payment' });

  const now = new Date();
  let created;
  try {
    created = await writeWithEvents(async (tx, stage) => {
      // Otel başına sıra: dilim ve telefon sınırı eşzamanlı siparişte aşılmasın.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`online-order:${hotelId}`}, 0))`;
      const again = await tx.onlineOrder.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true, trackingNonce: true, number: true, status: true } });
      if (again) return { order: again, link: null, duplicate: true };
      const reason = closedReason({ hours: settings.hours, now, timeZone: hotel.timezone, hasShift: await hasOpenShift(tx, hotelId, outlet.id) });
      if (reason) throw new ConflictError(reason === 'HOURS' ? 'Şu an sipariş saatleri dışındayız.' : 'Restoran şu an sipariş almıyor.', 'SHOP_CLOSED');
      const slotStart = onlineSlotStart(now, settings.slotMinutes);
      if (settings.maxOrdersPerSlot > 0) {
        const inSlot = await tx.onlineOrder.count({ where: { hotelId, slotStart, status: { not: 'CANCELLED' } } });
        if (inSlot >= settings.maxOrdersPerSlot) throw new ConflictError('Bu saat dilimi doldu; birkaç dakika sonra tekrar deneyin.', 'SLOT_FULL');
      }
      const active = await tx.onlineOrder.count({
        where: {
          hotelId,
          phone,
          createdAt: { gte: new Date(now.getTime() - ACTIVE_LOOKBACK_MS) },
          OR: [{ status: { in: [...ONLINE_ORDER_PENDING_STATUSES] } }, { status: 'RELEASED', deliveryOrder: { status: { in: [...DELIVERY_ACTIVE_STATUSES] } } }],
        },
      });
      if (active >= settings.maxActivePerPhone) throw new ConflictError('Bu telefonla açık siparişiniz var; teslim edildikten sonra yeni sipariş verebilirsiniz.', 'PHONE_LIMIT');

      const posSettings = await loadPosSettings(tx, hotelId);
      const { zone, error: zoneError } = resolveOnlineZone(settings.zones, input.zoneCode, fallbackZone(posSettings));
      if (zoneError) throw new ValidationError(zoneError, { field: 'zoneCode' });
      const quote = await quoteLines(tx, hotelId, outlet.id, input.lines);
      const tooSmall = onlineMinimumError(quote.itemsTotal, zone.minOrder);
      if (tooSmall) throw new ValidationError(tooSmall, { field: 'lines' });
      const totals = onlineOrderTotals({ items: quote.items, fee: zone.fee, taxes: await getActiveTaxes(hotelId) });
      if (input.changeFor && Number(input.changeFor) < Number(totals.grandTotal)) throw new ValidationError(`Vereceğiniz tutar (${input.changeFor}) sipariş toplamından (${totals.grandTotal}) az.`, { field: 'changeFor' });

      let gateway = null;
      if (input.payment === 'ONLINE') {
        gateway = await loadGatewaySettings(tx, hotelId);
        // Test ortamında para gerçek değil: büyük ödeme eşiğini aşan sipariş alınmaz (dört göz atlatılmasın).
        if (gateway.provider === 'TEST' && needsLargePaymentApproval(totals.grandTotal, String(hotel.largePaymentThreshold ?? 0))) {
          throw new ConflictError('Test ortamında bu tutarda online ödeme alınmaz; kapıda ödemeyi seçin.', 'TEST_LIMIT');
        }
      }
      const minutes = input.payment === 'ONLINE' ? settings.paymentMinutes : settings.confirmMinutes;
      const id = randomUUID();
      const order = await tx.onlineOrder.create({
        data: {
          id,
          hotelId,
          outletId: outlet.id,
          number: await nextDeliveryNumber(tx, hotelId, Number(now.toISOString().slice(0, 4))),
          status: input.payment === 'ONLINE' ? 'PENDING_PAYMENT' : 'PENDING_CONFIRMATION',
          payment: input.payment,
          customerName: input.customerName,
          phone,
          address: input.address,
          addressNote: input.addressNote,
          note: input.note,
          zoneCode: zone.code,
          zoneName: zone.name,
          items: quote.items,
          itemsTotal: totals.itemsTotal,
          deliveryFee: totals.deliveryFee,
          grandTotal: totals.grandTotal,
          currency: hotel.currency,
          changeFor: input.changeFor,
          targetMinutes: zone.minutes,
          requestId: input.requestId,
          challengeKey: challenge.key,
          trackingNonce: newTrackingNonce(),
          slotStart,
          expiresAt: new Date(now.getTime() + minutes * 60_000),
        },
        select: { id: true, hotelId: true, number: true, status: true, trackingNonce: true, grandTotal: true, expiresAt: true, customerName: true },
      });
      let link = null;
      if (gateway) {
        link = await tx.paymentLink.create({
          data: {
            hotelId,
            onlineOrderId: id,
            code: newLinkCode(),
            requestId: `online-order:${id}`,
            purpose: 'OTHER',
            origin: 'ONLINE_ORDER',
            amount: money(order.grandTotal),
            currency: hotel.currency,
            description: `Online sipariş ${order.number}`,
            expiresAt: order.expiresAt,
            provider: gateway.provider,
            environment: gateway.environment,
            createdBy: CUSTOMER_ACTOR,
          },
        });
        await logLinkEvent(tx, stage, link, { kind: 'CREATED', ok: true, message: `${link.amount} ${link.currency} · online sipariş ${order.number}`, actor: CUSTOMER_ACTOR });
      }
      await recordAudit(tx, { hotelId, entity: 'OnlineOrder', entityId: id, action: 'CREATE', after: { number: order.number, payment: input.payment, zone: zone.code, total: totals.grandTotal, items: quote.items.map((item) => `${item.quantity} × ${item.name}`).slice(0, 30) } });
      await publishOnline(stage, order, order.status, 'CREATED');
      if (input.payment !== 'ONLINE') {
        await raiseStaffAlert(tx, stage, {
          hotelId,
          kind: 'POS',
          severity: 'WARNING',
          title: `Yeni online sipariş ${order.number}: onay bekliyor`,
          body: `${input.customerName} · ${totals.grandTotal} ${hotel.currency} · müşteriyi arayıp onaylayın (${settings.confirmMinutes} dk içinde).`,
          link: '/pos/paket',
          permission: PERMISSIONS.POS_OPERATE,
          entityType: 'OnlineOrder',
          entityId: id,
          dedupeKey: `online-order:${id}:new`,
        });
      }
      return { order, link, duplicate: false };
    });
  } catch (error) {
    // Aynı istek aynı anda iki kez geldi: kazananın siparişi. Aynı soru başka istekle: doğrulama geçmez.
    if (error?.code === 'P2002') {
      const winner = await prisma.onlineOrder.findFirst({ where: { hotelId, requestId: input.requestId }, select: { id: true, trackingNonce: true, number: true, status: true } });
      if (winner) return { token: trackingToken(winner), number: winner.number, status: winner.status, redirectUrl: null, duplicate: true };
      if (String(error.meta?.target ?? '').includes('challengeKey')) throw new ConflictError('Güvenlik doğrulaması geçmedi ya da süresi doldu; sayfayı yenileyip tekrar deneyin.', 'CHALLENGE_FAILED');
    }
    rethrowPrismaError(error);
  }
  const { order, link, duplicate } = created;
  const token = trackingToken(order);
  if (!link) return { token, number: order.number, status: order.status, redirectUrl: null, duplicate };
  // Ödeme sayfası açılamazsa sipariş "ödeme bekleniyor"da kalır; müşteri takip sayfasından yeniden dener.
  const redirectUrl = await startPayment(link.code, meta).then((started) => started.redirectUrl, () => null);
  return { token, number: order.number, status: order.status, redirectUrl, duplicate: false };
}

/* ══════════════════ Takip ══════════════════ */

/**
 * İmzalı bağlantının siparişi; tutmazsa 404.
 * @param {string} token
 */
async function orderByToken(token) {
  const id = trackingOrderId(token);
  const row = await prisma.onlineOrder.findFirst({
    where: { id },
    select: {
      id: true,
      hotelId: true,
      trackingNonce: true,
      number: true,
      status: true,
      payment: true,
      customerName: true,
      address: true,
      addressNote: true,
      zoneName: true,
      items: true,
      itemsTotal: true,
      deliveryFee: true,
      grandTotal: true,
      currency: true,
      expiresAt: true,
      createdAt: true,
      cancelledBy: true,
      cancelledAt: true,
      paymentLink: { select: { id: true, code: true, status: true, failureCode: true, expiresAt: true } },
      deliveryOrder: { select: { status: true, dueAt: true, dispatchedAt: true, deliveredAt: true, cancelledAt: true } },
    },
  });
  if (!row || !verifyTrackingToken(token, row)) throw new NotFoundError('Sipariş bulunamadı');
  return row;
}

/** İptalin müşteriye görünen türü (personelin gerekçesi gösterilmez). @param {any} row */
function cancelKind(row) {
  if (row.cancelledBy === CANCELLED_BY_CUSTOMER) return 'CUSTOMER';
  if (row.cancelledBy === CANCELLED_BY_EXPIRY) return row.payment === 'ONLINE' ? 'PAYMENT_EXPIRED' : 'NOT_CONFIRMED';
  return 'RESTAURANT';
}

/** @param {string} token */
export async function getTracking(token) {
  const row = await orderByToken(token);
  const hotel = await getHotelSettings(row.hotelId);
  const status = onlineCustomerStatus(row.status, row.deliveryOrder?.status ?? null);
  const pending = ['PENDING_PAYMENT', 'PENDING_CONFIRMATION'].includes(row.status);
  const linkOpen = row.paymentLink && row.paymentLink.status === 'OPEN' && row.paymentLink.expiresAt > new Date();
  return {
    hotel: { name: hotel.name, phone: hotel.phone ?? null, timezone: hotel.timezone },
    number: row.number,
    status,
    payment: row.payment,
    paymentState: row.paymentLink?.status ?? null,
    paymentFailed: Boolean(row.paymentLink?.status === 'OPEN' && row.paymentLink.failureCode),
    canPay: row.status === 'PENDING_PAYMENT' && Boolean(linkOpen),
    canCancel: pending,
    cancelKind: status === 'CANCELLED' ? cancelKind(row) : null,
    customerName: row.customerName,
    address: row.address,
    addressNote: row.addressNote,
    zoneName: row.zoneName,
    items: /** @type {any[]} */ (row.items).map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: item.unitPrice, note: item.note ?? null })),
    itemsTotal: money(row.itemsTotal),
    deliveryFee: money(row.deliveryFee),
    grandTotal: money(row.grandTotal),
    currency: row.currency,
    placedAt: iso(row.createdAt),
    expiresAt: pending ? iso(row.expiresAt) : null,
    dueAt: iso(row.deliveryOrder?.dueAt ?? null),
    dispatchedAt: iso(row.deliveryOrder?.dispatchedAt ?? null),
    deliveredAt: iso(row.deliveryOrder?.deliveredAt ?? null),
  };
}

/**
 * Ödemeyi (yeniden) başlatır: sağlayıcının sayfasının adresi.
 * @param {string} token @param {{ ip?: string | null, locale?: string | null }} meta
 */
export async function payOrder(token, meta) {
  setActor(CUSTOMER_ACTOR);
  const row = await orderByToken(token);
  if (row.status !== 'PENDING_PAYMENT' || !row.paymentLink) throw new ConflictError(row.status === 'PAID' || row.status === 'RELEASED' ? 'Siparişiniz ödendi.' : 'Bu sipariş için ödeme alınamıyor.', 'NOT_PAYABLE');
  return runWithContext({ correlationId: randomUUID(), actor: CUSTOMER_ACTOR }, () => startPayment(row.paymentLink.code, meta));
}

/** Müşteri iptali (ödeme / onay öncesi). @param {string} token */
export async function cancelByCustomer(token) {
  setActor(CUSTOMER_ACTOR);
  const row = await orderByToken(token);
  await writeWithEvents(async (tx, stage) => {
    const order = await lockedOnlineOrder(tx, row.hotelId, row.id);
    await cancelPendingInTx(tx, stage, order, { by: CANCELLED_BY_CUSTOMER, reason: 'Müşteri iptal etti' });
  });
  return getTracking(token);
}
