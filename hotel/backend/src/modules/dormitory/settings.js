import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertDormitory, loadDormSettings, prisma, stageDormChange } from './shared.js';

/**
 * Yurt ayarı (modül 65): giriş saati sınırı (yoklama ve geç giriş), geç giriş hoşgörüsü, yoklama ve gecikmiş taksit
 * zilleri. Satır yoksa varsayılan (`DORM_DEFAULT_SETTINGS`).
 */

/** @param {string} hotelId */
export async function getDormSettings(hotelId) {
  await assertDormitory(hotelId);
  const { lastCurfewAt, lastOverdueDay, ...settings } = await loadDormSettings(prisma, hotelId);
  return { ...settings, lastCurfewAt: lastCurfewAt?.toISOString() ?? null, lastOverdueDay };
}

/**
 * @param {string} hotelId
 * @param {{ curfewTime: string, lateGraceMinutes: number, curfewAlert: boolean, overdueAlert: boolean }} input
 */
export async function saveDormSettings(hotelId, input) {
  await assertDormitory(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await loadDormSettings(tx, hotelId);
    const data = { ...input, updatedBy: actor };
    await tx.dormSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, {
      hotelId,
      entity: 'DormSettings',
      entityId: hotelId,
      action: before.updatedAt ? 'UPDATE' : 'CREATE',
      before: { curfewTime: before.curfewTime, lateGraceMinutes: before.lateGraceMinutes, curfewAlert: before.curfewAlert, overdueAlert: before.overdueAlert },
      after: input,
    });
    await stageDormChange(stage, hotelId, 'SETTINGS');
  });
  return getDormSettings(hotelId);
}
