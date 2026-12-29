import { resolveRetention } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { countDue, hotelClock } from './retention.js';

/**
 * Otelin saklama süreleri ve otomatik silme anahtarı (KVKK, modül 71). Anahtar kapalı gelir: yıllardır biriken veriyi ilk gece
 * silmeden önce yönetici ne kadarının gideceğini görmeli.
 */

const toView = (row) => ({
  autoErase: row?.autoErase ?? false,
  retention: resolveRetention(row?.retention),
  lastRunOn: row?.lastRunOn?.toISOString().slice(0, 10) ?? null,
  updatedAt: row?.updatedAt.toISOString() ?? null,
  updatedBy: row?.updatedBy ?? null,
});

/** @param {string} hotelId */
export async function getPolicy(hotelId) {
  const policy = toView(await prisma.hotelPrivacyPolicy.findUnique({ where: { hotelId } }));
  return { policy, due: await countDue(hotelId, policy.retention, await hotelClock(prisma, hotelId)) };
}

/** Kaydetmeden: bu sürelerle şimdi kaç kayıt silinirdi. @param {string} hotelId @param {Record<string, number>} retention */
export async function previewPolicy(hotelId, retention) {
  return countDue(hotelId, retention, await hotelClock(prisma, hotelId));
}

/** @param {string} hotelId @param {{ autoErase: boolean, retention: Record<string, number>, expectedUpdatedAt: Date | null }} input @param {{ email: string }} actor */
export async function savePolicy(hotelId, { expectedUpdatedAt, ...input }, actor) {
  await writeWithEvents(async (tx, stage) => {
    const before = toView(await tx.hotelPrivacyPolicy.findUnique({ where: { hotelId } }));
    const data = { ...input, updatedBy: actor.email };
    const { count } = expectedUpdatedAt
      ? await tx.hotelPrivacyPolicy.updateMany({ where: { hotelId, updatedAt: expectedUpdatedAt }, data })
      : await tx.hotelPrivacyPolicy.createMany({ data: { hotelId, ...data }, skipDuplicates: true });
    if (count === 0) throw new StaleWriteError();
    await recordAudit(tx, {
      hotelId,
      entity: 'HotelPrivacyPolicy',
      entityId: hotelId,
      action: 'UPDATE',
      before: { autoErase: before.autoErase, ...before.retention },
      after: { autoErase: input.autoErase, ...input.retention },
    });
    await stage('privacy.policy.updated', { hotelId, autoErase: input.autoErase });
  });
  return getPolicy(hotelId);
}

/** Silme tutanakları. @param {string} hotelId @param {{ page: number, pageSize: number }} query */
export async function listRecords(hotelId, query) {
  const where = { hotelId };
  const [rows, total] = await Promise.all([
    prisma.dataErasureRecord.findMany({ where, orderBy: [{ performedAt: 'desc' }, { id: 'desc' }], include: { request: { select: { id: true, reference: true } } }, ...toSkipTake(query) }),
    prisma.dataErasureRecord.count({ where }),
  ]);
  return buildPage(
    rows.map((row) => ({
      id: row.id,
      trigger: row.trigger,
      request: row.request,
      category: row.category,
      action: row.action,
      cutoff: row.cutoff?.toISOString().slice(0, 10) ?? null,
      records: row.records,
      details: row.details,
      performedBy: row.performedBy,
      performedAt: row.performedAt.toISOString(),
    })),
    total,
    query,
  );
}
