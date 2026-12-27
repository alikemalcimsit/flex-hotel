import { currentActor, toIsoDay } from '@hotelos/core';
import { folioDisplayName, folioItemActionError, splitItemTotals } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError, rethrowPrismaError } from '../../lib/errors.js';
import { lockFolios } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertAccountPostable, folioOwnerIds, folioOwnerOf, lockFolioOwner } from './owner.js';
import { itemRow, money, refreshFolioTotals } from './posting.js';
import { splitLine } from './rules.js';
import { assertFolio, findFolio, itemAudit, openSiblingFolio } from './service.js';

/**
 * Kalem bölme (paket B): "yemeğin yarısını ben, yarısını arkadaşım ödeyecek". Kalemin bir payı (yüzde ya da
 * tutar) aynı bilgilerle yeni kaleme ayrılır, asıl kalemde kalanı durur. İki parçanın toplamı ve vergisi asıl
 * kaleme eşittir; gelir, gün ve muhasebe değişmez, yalnızca kimin ödeyeceği değişir.
 */

const SPLIT_SELECT = Object.freeze({
  id: true,
  folioId: true,
  reservationId: true,
  type: true,
  source: true,
  description: true,
  amount: true,
  quantity: true,
  taxCategory: true,
  netAmount: true,
  taxAmount: true,
  total: true,
  taxLines: true,
  serviceDate: true,
  splitFromId: true,
  voidedAt: true,
  voidRequestedAt: true,
});

/**
 * @param {string} hotelId
 * @param {string} folioId
 * @param {string} itemId
 * @param {{ requestId: string, share: { mode: 'PERCENT', percent: string } | { mode: 'AMOUNT', amount: string }, targetFolioId?: string | null, newFolio: boolean, payerName: string | null }} input
 * @returns {Promise<{ itemId: string, folioId: string, created: boolean }>} ayrılan pay
 */
export async function splitItem(hotelId, folioId, itemId, input) {
  const sourceKey = `split:${input.requestId}`;
  const replay = async (client) => {
    const existing = await client.folioItem.findFirst({ where: { hotelId, sourceKey }, select: { id: true, folioId: true } });
    return existing ? { itemId: existing.id, folioId: existing.folioId, created: false } : null;
  };
  const prior = await replay(prisma);
  if (prior) return prior;
  const owner = await folioOwnerOf(hotelId, folioId);
  const actor = currentActor();
  const targetFolioId = input.targetFolioId ?? null;
  if (!input.newFolio && (!targetFolioId || targetFolioId === folioId)) {
    throw new ValidationError('Ayrılan payın yazılacağı folyoyu seçin', { field: 'targetFolioId' });
  }
  try {
    return await writeWithEvents(async (tx, stage) => {
      await lockFolioOwner(tx, hotelId, owner);
      const ids = targetFolioId ? [folioId, targetFolioId] : [folioId];
      const locked = await lockFolios(tx, hotelId, ids);
      if (locked.size !== ids.length) throw new NotFoundError('Folyo bulunamadı');
      const done = await replay(tx);
      if (done) return done;

      const source = await findFolio(hotelId, folioId, tx);
      assertFolio(source, 'transfer');
      const item = await tx.folioItem.findFirst({ where: { id: itemId, folioId, hotelId }, select: SPLIT_SELECT });
      if (!item) throw new ConflictError('Kalem artık bu folyoda değil; ekranı yenileyin.', 'ITEMS_CHANGED');
      const blocked = folioItemActionError({ ...item, voidPending: Boolean(item.voidRequestedAt) }, 'split');
      if (blocked) throw new ConflictError(blocked, 'ITEM_RULE');
      const totals = splitItemTotals(money(item.total), input.share);
      if (totals.error) throw new ValidationError(totals.error, { field: 'share' });

      const opened = input.newFolio ? await openSiblingFolio(tx, stage, { hotelId, source, payerName: input.payerName }) : null;
      const targetId = opened?.id ?? /** @type {string} */ (targetFolioId);
      const target = await findFolio(hotelId, targetId, tx);
      assertFolio(target, 'post');
      assertAccountPostable(target);
      if (source.currency !== target.currency) throw new ConflictError('Folyoların para birimi farklı; bölünemez.', 'CURRENCY_MISMATCH');

      const before = { ...item, amount: money(item.amount), netAmount: money(item.netAmount), taxAmount: money(item.taxAmount), total: money(item.total) };
      const { part, rest } = splitLine(before, totals.part);
      const piece = await tx.folioItem.create({
        data: {
          ...itemRow({
            hotelId,
            folioId: targetId,
            spec: {
              reservationId: item.reservationId,
              type: item.type,
              source: item.source,
              description: item.description,
              taxCategory: item.taxCategory,
              serviceDate: toIsoDay(item.serviceDate),
              sourceKey,
            },
            line: part,
            actor,
          }),
          // Bölünen bölünürse de kök hep ilk kalemdir: kaynağı geri alınınca bütün parçalar bulunur.
          splitFromId: item.splitFromId ?? item.id,
          transferredFromFolioId: folioId,
          transferredAt: new Date(),
          transferredBy: actor,
        },
        select: { id: true, description: true, type: true, total: true, quantity: true, source: true },
      });
      await tx.folioItem.update({ where: { id: item.id }, data: rest });
      await refreshFolioTotals(tx, [folioId, targetId]);
      await recordAudit(tx, {
        hotelId,
        entity: 'FolioItem',
        entityId: item.id,
        action: 'UPDATE',
        before: { total: before.total },
        after: { total: rest.total, split: part.total, toFolio: folioDisplayName(target), partId: piece.id },
      });
      await recordAudit(tx, { hotelId, entity: 'FolioItem', entityId: piece.id, action: 'CREATE', after: { ...itemAudit(piece), splitFromId: item.id, folioId: targetId } });
      await stage('folio.item.split', { hotelId, folioId, ...folioOwnerIds(source), itemId: item.id, partId: piece.id, toFolioId: targetId });
      // Hedef başka konaklamanın ya da hesabınsa onun ekranı da tazelensin.
      if (target.reservationId !== source.reservationId || target.houseAccountId !== source.houseAccountId) {
        await stage('folio.updated', { hotelId, folioId: targetId, ...folioOwnerIds(target) });
      }
      return { itemId: piece.id, folioId: targetId, created: true };
    });
  } catch (error) {
    rethrowPrismaError(error);
  }
}
