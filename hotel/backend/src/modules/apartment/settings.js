import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertApartment, loadApartmentSettings, prisma, stageApartmentChange } from './shared.js';

/** Apart ayarı (modül 64): sayaç birim fiyatları, otomatik aylık döngü. */

/** @param {string} hotelId */
export async function getSettings(hotelId) {
  await assertApartment(hotelId);
  return loadApartmentSettings(prisma, hotelId);
}

/** @param {string} hotelId @param {any} input `apartmentSettingsSchema` çıktısı */
export async function saveSettings(hotelId, input) {
  await assertApartment(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.apartmentSettings.findUnique({ where: { hotelId } });
    if (input.expectedUpdatedAt && before && before.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) throw new StaleWriteError();
    const data = { autoBilling: input.autoBilling, meterPrices: input.meterPrices, updatedBy: actor };
    await tx.apartmentSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, { hotelId, entity: 'ApartmentSettings', entityId: hotelId, action: before ? 'UPDATE' : 'CREATE', after: { autoBilling: input.autoBilling, meterPrices: input.meterPrices } });
    await stageApartmentChange(stage, hotelId, 'SETTINGS', null);
  });
  return getSettings(hotelId);
}
