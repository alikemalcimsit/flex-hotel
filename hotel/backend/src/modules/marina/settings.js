import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertMarina, loadMarinaSettings, prisma, stageMarinaChange } from './shared.js';

/**
 * Marina ayarı (modül 67): elektrik / su birim fiyatı (okuma anında okumaya yazılır), boy yuvarlaması (sözleşme ve
 * metre başına hizmet), bitecek sözleşme zilinin gün sayısı. Satır yoksa varsayılan (`MARINA_DEFAULT_SETTINGS`).
 */

/** @param {string} hotelId */
export async function getMarinaSettings(hotelId) {
  const hotel = await assertMarina(hotelId);
  const { lastAlertDay, ...settings } = await loadMarinaSettings(prisma, hotelId);
  return { ...settings, lastAlertDay, currency: hotel.currency };
}

/**
 * @param {string} hotelId
 * @param {{ electricityPrice: string, waterPrice: string, lengthRounding: string, expiryAlertDays: number }} input
 */
export async function saveMarinaSettings(hotelId, input) {
  await assertMarina(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await loadMarinaSettings(tx, hotelId);
    const data = { ...input, updatedBy: actor };
    await tx.marinaSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, {
      hotelId,
      entity: 'MarinaSettings',
      entityId: hotelId,
      action: before.updatedAt ? 'UPDATE' : 'CREATE',
      before: { electricityPrice: before.electricityPrice, waterPrice: before.waterPrice, lengthRounding: before.lengthRounding, expiryAlertDays: before.expiryAlertDays },
      after: input,
    });
    await stageMarinaChange(stage, hotelId, 'SETTINGS');
  });
  return getMarinaSettings(hotelId);
}
