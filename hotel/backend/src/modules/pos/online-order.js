import { randomUUID } from 'node:crypto';
import { currentActor, runWithContext, toDecimal, toMoneyString } from '@hotelos/core';
import {
  DELIVERY_ACTIVE_STATUSES,
  MAX_ONLINE_ORDER_BOARD,
  ONLINE_ORDER_DOOR_METHOD,
  ONLINE_ORDER_PAYMENT_LABELS,
  ONLINE_ORDER_PENDING_STATUSES,
  ONLINE_ORDER_STATUS_LABELS,
  kitchenStarted,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { AppError, ConflictError, NotFoundError, StaleWriteError } from '../../lib/errors.js';
import { lockDeliveryOrders, lockPosShifts } from '../../lib/locks.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { requestGatewayRefund } from '../payment-gateway/refunds.js';
import { logLinkEvent } from '../payment-gateway/shared.js';
import { lockedCheck } from './checks.js';
import { fireDelivery } from './delivery.js';
import { takePayment } from './payments.js';
import { voidCheckLines } from './room-service.js';
import { pickOnlineShift } from './online-order-rules.js';
import { dateOnly, hotelContext, iso, loadPosSettings, money, prisma, recomputeCheckPayments } from './shared.js';

/**
 * Online paket siparişin personel ve aktör tarafı (modül 42'nin public sayfası; aktör modül 39'un fnb-worker'ı).
 *
 * ### Mutfağa düşme (`releaseOnlineOrder`)
 *
 * - **Kapıda ödemeli** sipariş personel onayı bekler: garson müşteriyi arar, "Onayla" der → mutfağa düşer.
 * - **Online ödemeli** sipariş Sanal POS ödemesi doğrulanınca "ödendi" olur; `fnb.online_order.paid` olayıyla restoran
 *   aktörü (fnb-worker) mutfağa düşürür. Aktör kapalıysa iş "Restoran" manuel görevine, panoda "Mutfağa gönder"e düşer.
 *
 * Düşüş tek transaction: paket servis noktasının vardiyasında masasız adisyon + tur (kalemler **sipariş anındaki**
 * fiyatla, bölgenin paket ücretiyle; toplam müşterinin gördüğüyle birebir — tutmazsa düşmez), aynı numarayla paket
 * sipariş (kaynak "Web / platform"), online ödemede adisyona `VIRTUAL_POS` ön ödemesi (para bankada; büyük ödeme
 * onayına gitmez, vardiyanın nakdine sayılmaz). Aynı sipariş ikinci kez düşmez.
 *
 * ### İptal
 *
 * - Mutfağa düşmeden: müşteri (ödeme / onay öncesi), personel (gerekçeli ret) ya da süre dolumu (iş). Ödeme sürerken
 *   de iptal edilir; sonradan gelen ödeme mutfağa düşmez, iade zili çalar.
 * - Ödenmiş ve mutfağa düşmüş: "İptal et ve karta iade et" (şef garson) — Sanal POS ön ödemesi ters kayıtla düşer,
 *   paket sipariş iptal (mutfak başladıysa zayi), adisyon sıfırla kapanır; karta iade dört gözle onaya gider.
 *
 * Kilit sırası: online sipariş → vardiya (paylaşımlı) → adisyon → paket sipariş.
 */

const ORDER_SELECT = Object.freeze({
  id: true,
  hotelId: true,
  outletId: true,
  number: true,
  status: true,
  payment: true,
  customerName: true,
  phone: true,
  address: true,
  addressNote: true,
  note: true,
  zoneCode: true,
  zoneName: true,
  items: true,
  itemsTotal: true,
  deliveryFee: true,
  grandTotal: true,
  currency: true,
  changeFor: true,
  targetMinutes: true,
  expiresAt: true,
  paidAt: true,
  deliveryOrderId: true,
  releasedAt: true,
  releasedBy: true,
  cancelledAt: true,
  cancelledBy: true,
  cancelReason: true,
  createdAt: true,
  updatedAt: true,
});

/** Müşteri iptali ve süre dolumunun `cancelledBy` değerleri (personelde e-posta). */
export const CANCELLED_BY_CUSTOMER = 'müşteri';
export const CANCELLED_BY_EXPIRY = 'sistem: süre doldu';

/** @param {Function} stage @param {{ hotelId: string, id: string }} order @param {string} status @param {string} change */
export const publishOnline = (stage, order, status, change) => stage('pos.online_order.changed', { hotelId: order.hotelId, onlineOrderId: order.id, status, change });

/**
 * Kilitli online sipariş (sürüm verildiyse denetlenir).
 * @param {any} tx @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt?: Date | null }} [options]
 */
export async function lockedOnlineOrder(tx, hotelId, id, { expectedUpdatedAt = null } = {}) {
  const rows = await tx.$queryRaw`SELECT "id" FROM "OnlineOrder" WHERE "id" = ${id} AND "hotelId" = ${hotelId} FOR UPDATE`;
  if (!rows.length) throw new NotFoundError('Online sipariş bulunamadı');
  const order = await tx.onlineOrder.findFirst({ where: { id }, select: { ...ORDER_SELECT, paymentLink: { select: { id: true, status: true, providerPaymentId: true, paidAmount: true, cardBrand: true, cardLast4: true } } } });
  if (expectedUpdatedAt && order.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new StaleWriteError('Sipariş siz bakarken değişti; ekran yenilendi, tekrar deneyin.');
  return order;
}

/* ══════════════════ Görünüm ══════════════════ */

/** @param {any} row */
export function toOnlineOrderDto(row) {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    statusLabel: ONLINE_ORDER_STATUS_LABELS[row.status],
    payment: row.payment,
    paymentLabel: ONLINE_ORDER_PAYMENT_LABELS[row.payment],
    customerName: row.customerName,
    phone: row.phone,
    address: row.address,
    addressNote: row.addressNote,
    note: row.note,
    zoneName: row.zoneName,
    items: (Array.isArray(row.items) ? row.items : []).map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: item.unitPrice, note: item.note ?? null })),
    itemsTotal: money(row.itemsTotal),
    deliveryFee: money(row.deliveryFee),
    grandTotal: money(row.grandTotal),
    currency: row.currency,
    changeFor: row.changeFor === null ? null : money(row.changeFor),
    expiresAt: iso(row.expiresAt),
    paidAt: iso(row.paidAt),
    linkStatus: row.paymentLink?.status ?? null,
    card: row.paymentLink?.cardLast4 ? { brand: row.paymentLink.cardBrand, last4: row.paymentLink.cardLast4 } : null,
    deliveryOrderId: row.deliveryOrderId,
    releasedAt: iso(row.releasedAt),
    releasedBy: row.releasedBy,
    cancelledAt: iso(row.cancelledAt),
    cancelledBy: row.cancelledBy,
    cancelReason: row.cancelReason,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/**
 * Panodaki bekleyen online siparişler (onay bekleyen, ödeme bekleyen, ödenmiş ama mutfağa düşmemiş) — en eski önde.
 * @param {string} hotelId @param {{ outletId?: string }} [query]
 */
export async function listPendingOnlineOrders(hotelId, { outletId } = {}) {
  const where = { hotelId, status: { in: [...ONLINE_ORDER_PENDING_STATUSES] }, ...(outletId ? { outletId } : {}) };
  const [rows, total] = await Promise.all([
    prisma.onlineOrder.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: MAX_ONLINE_ORDER_BOARD, select: { ...ORDER_SELECT, paymentLink: { select: { status: true, cardBrand: true, cardLast4: true } } } }),
    prisma.onlineOrder.count({ where }),
  ]);
  return { items: rows.map(toOnlineOrderDto), total };
}

/** Sipariş ekranı. @param {string} hotelId @param {string} id */
export async function getOnlineOrder(hotelId, id) {
  const row = await prisma.onlineOrder.findFirst({ where: { id, hotelId }, select: { ...ORDER_SELECT, paymentLink: { select: { id: true, status: true, cardBrand: true, cardLast4: true, refundedAmount: true } } } });
  if (!row) throw new NotFoundError('Online sipariş bulunamadı');
  return { ...toOnlineOrderDto(row), paymentLinkId: row.paymentLink?.id ?? null, refundedAmount: row.paymentLink ? money(row.paymentLink.refundedAmount) : null };
}

/** Paket siparişin online kaynağı (sipariş ekranı için; yoksa boş). @param {string} hotelId @param {string} deliveryOrderId */
export async function onlineOrderOfDelivery(hotelId, deliveryOrderId) {
  const row = await prisma.onlineOrder.findFirst({ where: { hotelId, deliveryOrderId }, select: { ...ORDER_SELECT, paymentLink: { select: { id: true, status: true, cardBrand: true, cardLast4: true, refundedAmount: true } } } });
  return row ? { ...toOnlineOrderDto(row), paymentLinkId: row.paymentLink?.id ?? null, refundedAmount: row.paymentLink ? money(row.paymentLink.refundedAmount) : null } : null;
}

/* ══════════════════ Mutfağa düşme ══════════════════ */

/**
 * Online siparişi mutfağa düşürür (transaction içinde; sipariş kilitli). Zaten düştüyse paket siparişin kimliği döner.
 * @param {any} tx @param {Function} stage
 * @param {{ hotelId: string, order: any, actor: string, staffEmail: string | null }} input
 * @returns {Promise<{ deliveryOrderId: string, already: boolean }>}
 */
async function releaseInTx(tx, stage, { hotelId, order, actor, staffEmail }) {
  if (order.status === 'RELEASED') return { deliveryOrderId: order.deliveryOrderId, already: true };
  if (order.status === 'CANCELLED') throw new ConflictError(`Sipariş ${order.number} iptal edilmiş; mutfağa gönderilemez.`, 'ONLINE_ORDER_CANCELLED');
  if (order.payment === 'ONLINE' && order.status !== 'PAID') throw new ConflictError(`Sipariş ${order.number} henüz ödenmedi; ödeme gelince mutfağa düşer.`, 'NOT_PAID');

  const { hotel, today } = await hotelContext(hotelId);
  const [outlet, settings, openShifts] = await Promise.all([
    tx.posOutlet.findFirst({ where: { id: order.outletId, hotelId }, select: { id: true, kind: true, isActive: true } }),
    loadPosSettings(tx, hotelId),
    tx.posShift.findMany({ where: { hotelId, status: 'OPEN' }, orderBy: [{ openedAt: 'asc' }, { id: 'asc' }], take: 500, select: { id: true, waiterEmail: true, outletId: true, openedAt: true } }),
  ]);
  if (!outlet?.isActive || outlet.kind !== 'DELIVERY') throw new ConflictError('Paket servis noktası kapalı; tanımlardan açın ya da siparişi iptal edin.', 'OUTLET_INACTIVE');
  const picked = pickOnlineShift(openShifts, { outletId: order.outletId, staffEmail });
  if (!picked) throw new ConflictError('Açık garson vardiyası yok; sipariş vardiya açılınca mutfağa gönderilir.', 'NO_SHIFT');
  await lockPosShifts(tx, hotelId, [picked.id], { shared: true });
  const shift = await tx.posShift.findFirst({ where: { id: picked.id }, select: { id: true, status: true, waiterEmail: true, outletId: true } });
  if (shift.status !== 'OPEN') throw new ConflictError('Vardiya az önce kapandı; tekrar deneyin.', 'NO_SHIFT');

  const deliveryOrderId = randomUUID();
  const pricedLines = /** @type {any[]} */ (order.items).map((item) => ({ menuItemId: item.menuItemId, name: item.name, unitPrice: item.unitPrice, quantity: item.quantity, taxCategory: item.taxCategory, station: item.station, note: item.note ?? null }));
  const checkId = await fireDelivery(tx, stage, {
    hotelId,
    today,
    outletId: order.outletId,
    shift,
    settings,
    order: { id: deliveryOrderId, number: order.number, customerName: order.customerName },
    lines: [],
    pricedLines,
    fee: money(order.deliveryFee),
  });
  const check = await lockedCheck(tx, hotelId, checkId);
  // Vergi ayarı sipariş verildikten sonra değiştiyse müşterinin gördüğü toplam tutmaz: düşmez, personel karar verir.
  if (money(check.grandTotal) !== money(order.grandTotal)) {
    throw new ConflictError(`Sipariş ${order.number}: adisyon toplamı (${money(check.grandTotal)}) siparişin toplamından (${money(order.grandTotal)}) farklı (vergi ayarı değişmiş olabilir). Siparişi iptal edip müşteriyle görüşün.`, 'TOTAL_CHANGED');
  }
  const now = new Date();
  await tx.deliveryOrder.create({
    data: {
      id: deliveryOrderId,
      hotelId,
      outletId: order.outletId,
      number: order.number,
      checkId,
      source: 'ONLINE',
      customerName: order.customerName,
      phone: order.phone,
      address: order.zoneName ? `${order.address} (${order.zoneName})`.slice(0, 300) : order.address,
      addressNote: order.addressNote,
      note: order.note,
      doorMethod: ONLINE_ORDER_DOOR_METHOD[order.payment],
      changeFor: order.changeFor,
      dueAt: new Date(now.getTime() + order.targetMinutes * 60_000),
      sourceKey: `online:${order.id}`,
      createdBy: actor,
    },
  });
  if (order.payment === 'ONLINE') {
    const link = order.paymentLink;
    if (!link || link.status !== 'PAID') throw new ConflictError(`Sipariş ${order.number}: ödeme kaydı bulunamadı.`, 'NOT_PAID');
    const { paymentId } = await takePayment(tx, stage, {
      hotelId,
      hotel,
      today,
      shift,
      check,
      input: { method: 'VIRTUAL_POS', amount: money(order.grandTotal), reference: `Sanal POS ${String(link.providerPaymentId ?? '').slice(0, 40)}`.trim() },
      sourceKey: `gateway:${link.id}:${link.providerPaymentId}`,
      settled: true,
    });
    await tx.paymentLink.update({ where: { id: link.id }, data: { paymentId } });
  }
  await tx.onlineOrder.update({ where: { id: order.id }, data: { status: 'RELEASED', deliveryOrderId, releasedAt: now, releasedBy: actor } });
  await recordAudit(tx, { hotelId, entity: 'OnlineOrder', entityId: order.id, action: 'UPDATE', before: { status: order.status }, after: { status: 'RELEASED', deliveryOrder: order.number, shift: shift.waiterEmail, by: actor } });
  await stage('pos.delivery.changed', { hotelId, orderId: deliveryOrderId, outletId: order.outletId, status: 'RECEIVED', change: 'CREATED' });
  await publishOnline(stage, order, 'RELEASED', 'RELEASED');
  await raiseStaffAlert(tx, stage, {
    hotelId,
    kind: 'POS',
    title: `Online sipariş ${order.number} mutfakta`,
    body: `${order.customerName} · ${ONLINE_ORDER_PAYMENT_LABELS[order.payment]} · ${money(order.grandTotal)} ${order.currency}`,
    link: `/pos/paket/siparis/${deliveryOrderId}`,
    permission: PERMISSIONS.POS_OPERATE,
    entityType: 'DeliveryOrder',
    entityId: deliveryOrderId,
    dedupeKey: `online-order:${order.id}:released`,
  });
  return { deliveryOrderId, already: false };
}

/**
 * Personel: kapıda ödemeli siparişi onayla ya da ödenmiş siparişi (aktör kapalı / takıldı) mutfağa gönder. Onaylayanın
 * açık vardiyası varsa adisyon onda açılır.
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date }} input
 */
export async function releaseOnlineOrder(hotelId, id, input) {
  const actor = currentActor();
  const result = await writeWithEvents(async (tx, stage) => {
    const order = await lockedOnlineOrder(tx, hotelId, id, { expectedUpdatedAt: input.expectedUpdatedAt });
    return releaseInTx(tx, stage, { hotelId, order, actor, staffEmail: actor });
  });
  return { ...(await getOnlineOrder(hotelId, id)), deliveryOrderId: result.deliveryOrderId };
}

/**
 * Restoran aktörünün işi (fnb-worker, `fnb.online_order.paid`): ödenmiş siparişi mutfağa düşürür. Sipariş bu arada
 * iptal edildiyse (müşteri eski sekmeden ödedi) düşmez; iade için kritik zil çalar. İş kuralı hataları (vardiya yok,
 * toplam tuttu­rulamadı) 4xx'tir: aktör tekrar denemez, "Restoran" manuel görevine düşürür.
 *
 * @param {string} hotelId @param {{ onlineOrderId: string, linkId: string, number: string, amount: string, currency: string }} payload
 * @returns {Promise<{ released: boolean, already?: boolean, refundNeeded?: boolean, message: string, deliveryOrderId?: string | null }>}
 */
export async function releasePaidOnlineOrder(hotelId, payload) {
  return runWithContext({ correlationId: randomUUID(), actor: 'fnb-worker' }, () =>
    writeWithEvents(async (tx, stage) => {
      const order = await lockedOnlineOrder(tx, hotelId, payload.onlineOrderId);
      if (order.status === 'CANCELLED') {
        await raiseStaffAlert(tx, stage, {
          hotelId,
          kind: 'PAYMENT_GATEWAY',
          severity: 'CRITICAL',
          title: `İptal edilmiş online siparişe ödeme: ${payload.amount} ${payload.currency}`,
          body: `Sipariş ${order.number} (${order.customerName}) iptal edilmişken ödeme geldi. Mutfağa gönderilmedi; Sanal POS → link → İade ile müşteriye iade edin.`,
          link: `/sanal-pos/linkler/${payload.linkId}`,
          permission: PERMISSIONS.PAYMENT_GATEWAY_SEND,
          entityType: 'PaymentLink',
          entityId: payload.linkId,
          dedupeKey: `online-order:${order.id}:paid-cancelled`,
        });
        return { released: false, refundNeeded: true, message: `Sipariş ${order.number} iptal edilmişti; ödeme iadesi için zil çalındı`, deliveryOrderId: null };
      }
      const { deliveryOrderId, already } = await releaseInTx(tx, stage, { hotelId, order, actor: 'fnb-worker', staffEmail: null });
      return { released: !already, already, message: already ? `Sipariş ${order.number} zaten mutfakta` : `Online sipariş ${order.number} mutfağa düştü (${payload.amount} ${payload.currency} ön ödeme)`, deliveryOrderId };
    }),
  );
}

/* ══════════════════ Mutfağa düşmeden iptal ══════════════════ */

/**
 * Bekleyen siparişi iptal eder (sipariş kilitli). Ödenmişse iptal yok (ödenmiş sipariş mutfağa düşer; sonra "iptal et
 * ve iade et"). Açık ya da ödemesi süren link de iptal edilir; geç gelen ödeme iade zili çaldırır.
 * @param {any} tx @param {Function} stage @param {any} order @param {{ by: string, reason: string }} input
 */
export async function cancelPendingInTx(tx, stage, order, { by, reason }) {
  if (!['PENDING_PAYMENT', 'PENDING_CONFIRMATION'].includes(order.status)) {
    const why = order.status === 'PAID' ? 'ödendi; mutfağa gönderilip "iptal et ve iade et" ile iptal edilir' : ONLINE_ORDER_STATUS_LABELS[order.status].toLocaleLowerCase('tr-TR');
    throw new ConflictError(`Sipariş ${order.number} ${why}.`, 'INVALID_TRANSITION');
  }
  if (order.paymentLink) {
    const link = await tx.paymentLink.findFirst({ where: { id: order.paymentLink.id } });
    // Ödeme sürüyorsa da iptal edilir (müşteri ödeme sayfasından geri döndü): sonradan ödeme gelirse sipariş mutfağa
    // düşmez, restoran aktörü iade zili çalar (`releasePaidOnlineOrder`).
    if (link.status === 'PAID') throw new ConflictError(`Sipariş ${order.number} ödendi; iptal edilemez (mutfağa düşecek).`, 'INVALID_TRANSITION');
    const { count } = await tx.paymentLink.updateMany({ where: { id: link.id, status: { in: ['OPEN', 'PROCESSING'] } }, data: { status: 'CANCELLED' } });
    if (count) await logLinkEvent(tx, stage, link, { kind: 'CANCELLED', ok: true, message: `Online sipariş iptal: ${reason}`.slice(0, 300), actor: by, status: 'CANCELLED' });
  }
  await tx.onlineOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: by, cancelReason: reason.slice(0, 300) } });
  await recordAudit(tx, { hotelId: order.hotelId, entity: 'OnlineOrder', entityId: order.id, action: 'UPDATE', before: { status: order.status }, after: { status: 'CANCELLED', by, reason } });
  await publishOnline(stage, order, 'CANCELLED', 'CANCELLED');
}

/**
 * Personel: onay bekleyeni reddet ya da ödenmemiş siparişi iptal et (gerekçeli).
 * @param {string} hotelId @param {string} id @param {{ expectedUpdatedAt: Date, reason: string }} input
 */
export async function rejectOnlineOrder(hotelId, id, input) {
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const order = await lockedOnlineOrder(tx, hotelId, id, { expectedUpdatedAt: input.expectedUpdatedAt });
    await cancelPendingInTx(tx, stage, order, { by: actor, reason: input.reason });
  });
  return getOnlineOrder(hotelId, id);
}

/* ══════════════════ Ödenmiş siparişin iptali + karta iade ══════════════════ */

/**
 * "İptal et ve karta iade et" (şef garson): ödenmiş ve mutfağa düşmüş, teslim edilmemiş online sipariş. Tek transaction:
 * Sanal POS ön ödemesinin ters kaydı (aynı vardiyaya; para bankada, kasa sayımını etkilemez), paket siparişin iptali,
 * kalemlerin iptali (mutfak başladıysa zayi) ve adisyonun sıfırla kapanması. Ardından karta iade isteği dört gözle onaya
 * gider (Sanal POS'un iade akışı); istek açılamazsa kritik zil.
 *
 * @param {string} hotelId @param {string} id @param {{ reason: string, waste: boolean }} input
 */
export async function refundOnlineOrder(hotelId, id, input) {
  const actor = currentActor();
  const { today } = await hotelContext(hotelId);
  const plan = await writeWithEvents(async (tx, stage) => {
    const order = await lockedOnlineOrder(tx, hotelId, id);
    if (order.payment !== 'ONLINE' || order.status !== 'RELEASED' || !order.paymentLink) throw new ConflictError('Yalnız online ödenmiş ve mutfağa düşmüş sipariş iade edilerek iptal edilir; ödenmemiş siparişi reddedin.', 'INVALID_TRANSITION');
    const delivery = await tx.deliveryOrder.findFirst({ where: { id: order.deliveryOrderId }, select: { id: true, checkId: true, status: true, outletId: true } });
    if (!DELIVERY_ACTIVE_STATUSES.includes(delivery.status)) {
      throw new ConflictError(delivery.status === 'DELIVERED' ? 'Sipariş teslim edilmiş; iade Sanal POS → link → İade ile yapılır (muhasebe kaydı ayrıca düzeltilir).' : 'Sipariş zaten iptal.', 'INVALID_TRANSITION');
    }
    const check = await lockedCheck(tx, hotelId, delivery.checkId, { open: false });
    await lockDeliveryOrders(tx, hotelId, [delivery.id]);
    const payment = await tx.posPayment.findFirst({ where: { checkId: check.id, method: 'VIRTUAL_POS', kind: 'PAYMENT', status: 'POSTED', voidedAt: null } });
    if (!payment) throw new ConflictError('Adisyonda online ön ödeme bulunamadı.', 'NOT_PAID');
    const now = new Date();
    await tx.posPayment.create({
      data: {
        hotelId,
        checkId: check.id,
        shiftId: payment.shiftId,
        kind: 'REVERSAL',
        status: 'POSTED',
        method: 'VIRTUAL_POS',
        amount: toMoneyString(toDecimal(money(payment.amount)).negated()),
        currency: payment.currency,
        businessDate: dateOnly(today),
        reference: payment.reference,
        sourceKey: `online-refund:${payment.id}`,
        receivedBy: actor,
        receivedAt: now,
        postedAt: now,
        reversalOfId: payment.id,
      },
    });
    await tx.posPayment.update({ where: { id: payment.id }, data: { voidedAt: now, voidedBy: actor, voidReason: `Online sipariş iptali (karta iade): ${input.reason}`.slice(0, 300) } });
    await recomputeCheckPayments(tx, check.id);
    await stage('pos.payment.changed', { hotelId, checkId: check.id, paymentId: payment.id, change: 'VOIDED' });
    const started = kitchenStarted(delivery.status);
    // Önce iptal: sipariş bitince adisyon sıfır bakiyeyle kapanabilir.
    await tx.deliveryOrder.update({ where: { id: delivery.id }, data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: actor, cancelReason: `Online sipariş iptali (karta iade): ${input.reason}`.slice(0, 300) } });
    const voided = await voidCheckLines(tx, stage, { hotelId, check, today, reason: `Online sipariş iptali: ${input.reason}`, waste: started && input.waste });
    await stage('pos.delivery.changed', { hotelId, orderId: delivery.id, outletId: delivery.outletId, status: 'CANCELLED', change: 'CANCELLED' });
    await tx.onlineOrder.update({ where: { id: order.id }, data: { cancelledAt: now, cancelledBy: actor, cancelReason: input.reason.slice(0, 300) } });
    await recordAudit(tx, { hotelId, entity: 'OnlineOrder', entityId: order.id, action: 'UPDATE', before: { delivery: delivery.status }, after: { delivery: 'CANCELLED', refund: money(payment.amount), waste: started && input.waste, voided, by: actor } });
    await publishOnline(stage, order, 'RELEASED', 'CANCELLED');
    return { linkId: order.paymentLink.id, amount: money(order.grandTotal), number: order.number, orderId: order.id };
  });
  try {
    await requestGatewayRefund(hotelId, plan.linkId, { requestId: plan.orderId, amount: plan.amount, reason: `Online sipariş ${plan.number} iptali: ${input.reason}`.slice(0, 300) });
  } catch (error) {
    await writeWithEvents(async (tx, stage) => {
      await raiseStaffAlert(tx, stage, {
        hotelId,
        kind: 'PAYMENT_GATEWAY',
        severity: 'CRITICAL',
        title: `Online sipariş ${plan.number}: karta iade isteği açılamadı`,
        body: `Sipariş iptal edildi ama ${plan.amount} iade isteği açılamadı (${/** @type {Error} */ (error).message}). Sanal POS → link → İade ile isteyin.`,
        link: `/sanal-pos/linkler/${plan.linkId}`,
        permission: PERMISSIONS.PAYMENT_GATEWAY_SEND,
        entityType: 'PaymentLink',
        entityId: plan.linkId,
        dedupeKey: `online-order:${plan.orderId}:refund-request`,
      });
    });
    if (!(error instanceof AppError)) throw error;
  }
  return getOnlineOrder(hotelId, id);
}

/* ══════════════════ Süre dolumu (iş) ══════════════════ */

const EXPIRE_BATCH = 100;

/**
 * Ödemesi / onayı süresinde gelmeyen siparişleri iptal eder (dakikalık iş). Süre dolduktan sonra gelen ödeme mutfağa
 * düşmez; restoran aktörü iade zili çalar.
 * @param {Date} [now]
 * @returns {Promise<number>} iptal edilen
 */
export async function expireOnlineOrders(now = new Date()) {
  const rows = await prisma.onlineOrder.findMany({ where: { status: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION'] }, expiresAt: { lte: now } }, orderBy: { expiresAt: 'asc' }, take: EXPIRE_BATCH, select: { id: true, hotelId: true } });
  let cancelled = 0;
  for (const row of rows) {
    try {
      await runWithContext({ correlationId: randomUUID(), actor: CANCELLED_BY_EXPIRY }, () =>
        writeWithEvents(async (tx, stage) => {
          const order = await lockedOnlineOrder(tx, row.hotelId, row.id);
          if (!['PENDING_PAYMENT', 'PENDING_CONFIRMATION'].includes(order.status) || order.expiresAt > now) return;
          const reason = order.status === 'PENDING_PAYMENT' ? 'Ödeme süresinde yapılmadı' : 'Restoran süresinde onaylamadı';
          await cancelPendingInTx(tx, stage, order, { by: CANCELLED_BY_EXPIRY, reason });
          if (order.status === 'PENDING_CONFIRMATION') {
            await raiseStaffAlert(tx, stage, { hotelId: row.hotelId, kind: 'POS', title: `Online sipariş ${order.number} onaylanmadan düştü`, body: `${order.customerName} · ${order.phone}: süresinde onaylanmadığı için iptal edildi; müşteriyi arayın.`, link: '/pos/paket', permission: PERMISSIONS.POS_OPERATE, entityType: 'OnlineOrder', entityId: order.id, dedupeKey: `online-order:${order.id}:expired` });
          }
          cancelled += 1;
        }),
      );
    } catch {
      // Ödeme sürüyor (sonuç bekleniyor) ya da yarış: sonraki tur.
    }
  }
  return cancelled;
}
