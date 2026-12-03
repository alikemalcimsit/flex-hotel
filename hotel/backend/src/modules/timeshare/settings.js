import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertTimeshare, loadTimeshareSettings, prisma, stageTimeshareChange } from './shared.js';

/** Devremülk ayarı (modül 66): hak modeli, hafta giriş günü, sezon takvimi, puan tablosu ve kuralları, kiralama payı, aidat. */

/** @param {string} hotelId */
export async function getSettings(hotelId) {
  await assertTimeshare(hotelId);
  const [settings, roomTypes] = await Promise.all([
    loadTimeshareSettings(prisma, hotelId),
    prisma.roomType.findMany({ where: { hotelId, deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true } }),
  ]);
  return { ...settings, roomTypes };
}

/** @param {string} hotelId @param {any} input `timeshareSettingsSchema` çıktısı */
export async function saveSettings(hotelId, input) {
  await assertTimeshare(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const before = await tx.timeshareSettings.findUnique({ where: { hotelId } });
    if (input.expectedUpdatedAt && before && before.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()) throw new StaleWriteError();
    const typeIds = Object.keys(input.pointsChart);
    if (typeIds.length) {
      const known = await tx.roomType.count({ where: { hotelId, id: { in: typeIds }, deletedAt: null } });
      if (known !== typeIds.length) throw new ValidationError('Puan tablosunda bu tesiste olmayan daire tipi var', { field: 'pointsChart' });
    }
    const { expectedUpdatedAt, ...rest } = input;
    const data = { ...rest, updatedBy: actor };
    await tx.timeshareSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, { hotelId, entity: 'TimeshareSettings', entityId: hotelId, action: before ? 'UPDATE' : 'CREATE', after: rest });
    await stageTimeshareChange(stage, hotelId, 'SETTINGS', null);
  });
  return getSettings(hotelId);
}
