import { currentActor } from '@hotelos/core';
import { MARINA_SERVICE_UNITS, marinaBilledLength, marinaServiceCharge } from '@hotelos/hotel-contracts';
import { Prisma } from '@prisma/client';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, ForbiddenError, NotFoundError, StaleWriteError, ValidationError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { reverseItems } from '../folios/posting.js';
import { assertMarina, businessToday, dayDate, decodeKeyCursor, encodeKeyCursor, isoOfDate, liveContractOfBoat, loadMarinaSettings, meters, money, postMarinaCharge, prisma, stageMarinaChange } from './shared.js';

/**
 * Kara hizmetleri (modül 67): çekme (karaya alma), indirme (denize), yıkama, karada bekleme … Sipariş planlanır;
 * "yapıldı" denince tutar hesaplanır ve teknenin o günkü sözleşmesinin folyosuna kalem yazılır. İptal planlanmış
 * siparişi kapatır; yapılmış siparişin iptali (yetkili) kalemi ters kayıtla düşürür.
 *
 * Fiyat: hizmetin birimi "adet" ya da "tekne metresi" (faturalanan boy, sözleşmeden; sözleşmesiz teknede kartın boyu
 * ayarın yuvarlamasıyla) × adet. Birim fiyat sipariş açılırken siparişe yazılır (sonraki fiyat değişikliği etkilemez).
 *
 * Eşzamanlılık: sipariş satırı kilitlenir + sürüm denetimi (iki kişi aynı siparişi aynı anda "yapıldı" diyemez, ikinci
 * kalem yazılmaz). Kilit sırası: sipariş → rezervasyon → folyo.
 */

const ORDER_INCLUDE = {
  boat: {
    select: {
      id: true,
      name: true,
      length: true,
      // Planlanmış siparişte marinero teknenin şu an nerede olduğunu görür (yapılınca sözleşmenin yeri yazılır).
      contracts: {
        where: { reservation: { deletedAt: null, status: 'CHECKED_IN' } },
        orderBy: [{ createdAt: 'desc' }],
        take: 1,
        select: { reservation: { select: { room: { select: { number: true } } } } },
      },
    },
  },
  service: { select: { id: true, name: true, unit: true } },
  contract: { select: { id: true, reservation: { select: { room: { select: { number: true } } } } } },
};

/** @param {any} row */
function toOrderDto(row) {
  return {
    id: row.id,
    boatId: row.boat.id,
    boatName: row.boat.name,
    serviceId: row.service.id,
    serviceName: row.service.name,
    unit: row.service.unit,
    status: row.status,
    plannedFor: isoOfDate(row.plannedFor),
    quantity: money(row.quantity),
    unitPrice: money(row.unitPrice),
    billedLength: meters(row.billedLength),
    amount: money(row.amount),
    contractId: row.contractId,
    berth: row.contract?.reservation?.room?.number ?? row.boat.contracts?.[0]?.reservation.room?.number ?? null,
    charged: Boolean(row.folioItemId),
    note: row.note,
    doneAt: row.doneAt?.toISOString() ?? null,
    doneBy: row.doneBy,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelledBy: row.cancelledBy,
    cancelReason: row.cancelReason,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Siparişler (plan gününe göre, yakın önce; anahtar imleç).
 * @param {string} hotelId @param {{ status?: string, boatId?: string, from?: string, to?: string, cursor?: string, limit: number }} query
 */
export async function listOrders(hotelId, { status, boatId, from, to, cursor, limit }) {
  await assertMarina(hotelId);
  if (from && to && to < from) throw new ValidationError('Bitiş günü başlangıçtan önce olamaz', { field: 'to' });
  const after = decodeKeyCursor(cursor);
  const and = [{ hotelId }];
  if (status) and.push({ status });
  if (boatId) and.push({ boatId });
  if (from) and.push({ plannedFor: { gte: dayDate(from) } });
  if (to) and.push({ plannedFor: { lte: dayDate(to) } });
  if (after) and.push({ OR: [{ plannedFor: { gt: dayDate(after.key) } }, { plannedFor: dayDate(after.key), id: { gt: after.id } }] });
  const rows = await prisma.marinaServiceOrder.findMany({ where: { AND: and }, include: ORDER_INCLUDE, orderBy: [{ plannedFor: 'asc' }, { id: 'asc' }], take: limit + 1 });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map(toOrderDto), nextCursor: rows.length > limit && last ? encodeKeyCursor(isoOfDate(last.plannedFor), last.id) : null };
}

/** @param {string} hotelId @param {string} orderId */
export async function getOrder(hotelId, orderId) {
  await assertMarina(hotelId);
  const row = await prisma.marinaServiceOrder.findFirst({ where: { id: orderId, hotelId }, include: ORDER_INCLUDE });
  if (!row) throw new NotFoundError('Sipariş bulunamadı');
  return toOrderDto(row);
}

/**
 * Sipariş açar (planlandı). Geçmiş güne sipariş açılmaz; hizmet etkin olmalı.
 * @param {string} hotelId @param {any} input `marinaOrderCreateSchema` çıktısı
 */
export async function createOrder(hotelId, input) {
  await assertMarina(hotelId);
  const prior = await prisma.marinaServiceOrder.findFirst({ where: { hotelId, requestId: input.requestId }, include: ORDER_INCLUDE });
  if (prior) return toOrderDto(prior);
  const today = await businessToday(hotelId);
  if (input.plannedFor < today) throw new ValidationError('Plan günü bugünden önce olamaz', { field: 'plannedFor' });
  const actor = currentActor();
  try {
    const id = await writeWithEvents(async (tx, stage) => {
      const [boat, service] = await Promise.all([
        tx.marinaBoat.findFirst({ where: { id: input.boatId, hotelId }, select: { id: true, name: true } }),
        tx.marinaService.findFirst({ where: { id: input.serviceId, hotelId }, select: { id: true, name: true, price: true, active: true } }),
      ]);
      if (!boat) throw new NotFoundError('Tekne bulunamadı');
      if (!service) throw new NotFoundError('Hizmet bulunamadı');
      if (!service.active) throw new ConflictError(`"${service.name}" hizmeti pasif`, 'SERVICE_INACTIVE');
      const order = await tx.marinaServiceOrder.create({
        data: {
          hotelId,
          boatId: boat.id,
          serviceId: service.id,
          plannedFor: dayDate(input.plannedFor),
          quantity: input.quantity,
          unitPrice: money(service.price),
          requestId: input.requestId,
          note: input.note ?? null,
          createdBy: actor,
        },
      });
      await recordAudit(tx, { hotelId, entity: 'MarinaServiceOrder', entityId: order.id, action: 'CREATE', after: { boat: boat.name, service: service.name, plannedFor: input.plannedFor, quantity: input.quantity, unitPrice: money(service.price) } });
      await stageMarinaChange(stage, hotelId, 'ORDER', order.id);
      return order.id;
    });
    return getOrder(hotelId, id);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.marinaServiceOrder.findFirst({ where: { hotelId, requestId: input.requestId }, include: ORDER_INCLUDE });
      if (existing) return toOrderDto(existing);
    }
    throw error;
  }
}

/** Sipariş satırını kilitler. */
async function lockOrder(tx, hotelId, orderId) {
  const rows = await tx.$queryRaw`SELECT id FROM "MarinaServiceOrder" WHERE id = ${orderId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError('Sipariş bulunamadı');
}

/**
 * Siparişi "yapıldı" ya da "iptal" yapar.
 * - Yapıldı: tutar hesaplanır, teknenin o günkü sözleşmesinin folyosuna kalem yazılır (sözleşme yoksa reddedilir).
 * - İptal: planlanmış sipariş kapanır; yapılmış siparişin iptali `marina.manage` ister ve kalemi ters kayıtla düşürür.
 * @param {string} hotelId @param {string} orderId
 * @param {{ action: 'COMPLETE' | 'CANCEL', reason?: string | null, expectedUpdatedAt: Date }} input
 * @param {{ canManage: boolean }} options
 */
export async function actOnOrder(hotelId, orderId, input, { canManage }) {
  await assertMarina(hotelId);
  const [today, settings] = await Promise.all([businessToday(hotelId), loadMarinaSettings(prisma, hotelId)]);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    await lockOrder(tx, hotelId, orderId);
    const order = await tx.marinaServiceOrder.findFirst({ where: { id: orderId, hotelId }, include: { ...ORDER_INCLUDE, boat: { select: { id: true, name: true, length: true } } } });
    if (!order) throw new NotFoundError('Sipariş bulunamadı');
    if (order.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError();

    if (input.action === 'COMPLETE') {
      if (order.status !== 'PLANNED') throw new ConflictError(order.status === 'DONE' ? 'Sipariş zaten yapıldı' : 'İptal edilmiş sipariş yapılamaz', 'ORDER_CLOSED');
      // İş bugün yapıldı (plan günü ne olursa olsun): kalem bugünün sözleşmesine, bugünün tarihiyle yazılır.
      const contract = await liveContractOfBoat(tx, hotelId, order.boatId, today);
      if (!contract) throw new ConflictError(`${order.boat.name} için bugün geçerli bir bağlama sözleşmesi yok; kalem yazılacak folyo yok. Önce sözleşme açın.`, 'NO_CONTRACT');
      if (!MARINA_SERVICE_UNITS.includes(order.service.unit)) throw new Error(`Bilinmeyen hizmet birimi: ${order.service.unit}`);
      const billedLength = contract.billedLength ? meters(contract.billedLength) : marinaBilledLength(meters(order.boat.length), { rounding: settings.lengthRounding });
      const amount = marinaServiceCharge({ unit: order.service.unit, price: money(order.unitPrice), quantity: money(order.quantity), billedLength });
      let folioItemId = null;
      if (Number(amount) > 0) {
        const lengthNote = order.service.unit === 'PER_METER' ? ` (${billedLength.replace('.', ',')} m)` : '';
        folioItemId = await postMarinaCharge(tx, stage, hotelId, {
          reservationId: contract.reservationId,
          description: `${order.service.name} — ${order.boat.name}${lengthNote}${Number(order.quantity) !== 1 ? ` × ${money(order.quantity).replace('.', ',')}` : ''}`,
          amount,
          serviceDate: today,
          sourceKey: `marina-order:${order.id}`,
        });
      }
      await tx.marinaServiceOrder.update({
        where: { id: order.id },
        data: { status: 'DONE', contractId: contract.id, billedLength: order.service.unit === 'PER_METER' ? billedLength : null, amount, folioItemId, doneAt: new Date(), doneBy: actor },
      });
      await recordAudit(tx, { hotelId, entity: 'MarinaServiceOrder', entityId: order.id, action: 'UPDATE', before: { status: 'PLANNED' }, after: { status: 'DONE', amount, contractId: contract.id, folioItemId } });
    } else {
      if (order.status === 'CANCELLED') throw new ConflictError('Sipariş zaten iptal edilmiş', 'ORDER_CLOSED');
      if (!input.reason) throw new ValidationError('İptal gerekçesini yazın', { field: 'reason' });
      if (order.status === 'DONE') {
        if (!canManage) throw new ForbiddenError('Yapılmış siparişin iptali için marina yönetimi yetkisi gerekir');
        if (order.folioItemId) {
          const contract = await tx.marinaContract.findFirst({ where: { id: order.contractId, hotelId }, select: { reservationId: true } });
          await lockReservations(tx, hotelId, [contract.reservationId]);
          await reverseItems(tx, stage, { hotelId, itemIds: [order.folioItemId], withSplits: true, reason: `Kara hizmeti iptal: ${input.reason}`, serviceDate: today });
        }
      }
      await tx.marinaServiceOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actor, cancelReason: input.reason } });
      await recordAudit(tx, { hotelId, entity: 'MarinaServiceOrder', entityId: order.id, action: 'UPDATE', before: { status: order.status }, after: { status: 'CANCELLED', reason: input.reason, reversed: Boolean(order.folioItemId) } });
    }
    await stageMarinaChange(stage, hotelId, 'ORDER', order.id);
  });
  return getOrder(hotelId, orderId);
}
