import { currentActor } from '@hotelos/core';
import { DORM_MEAL_TYPES, mondayOf, weekDays } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertDormitory, dayDate, isoOfDate, prisma, stageDormChange } from './shared.js';

/**
 * Haftalık yemek listesi (modül 65): günün kahvaltı / öğle / akşam menüsü. Hafta pazartesi başlar. Boş kalem listesi
 * öğünü siler. "Geçen haftayı kopyala" hedef haftanın boş öğünlerini doldurur (istenirse üzerine yazar).
 */

/** @param {any} row */
const toMealDto = (row) => ({
  date: isoOfDate(row.date),
  meal: row.meal,
  items: row.items,
  calories: row.calories,
  note: row.note,
  updatedBy: row.updatedBy,
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * Bir haftanın menüsü (gün gün, öğün öğün; boş öğün `null`).
 * @param {string} hotelId @param {{ weekStart: string }} query
 */
export async function getMealWeek(hotelId, { weekStart }) {
  await assertDormitory(hotelId);
  const monday = mondayOf(weekStart);
  const days = weekDays(monday);
  const rows = await prisma.dormMeal.findMany({
    where: { hotelId, date: { gte: dayDate(days[0]), lte: dayDate(days[6]) } },
    orderBy: [{ date: 'asc' }],
  });
  const byKey = new Map(rows.map((row) => [`${isoOfDate(row.date)}|${row.meal}`, toMealDto(row)]));
  return {
    weekStart: monday,
    days: days.map((date) => ({ date, meals: Object.fromEntries(DORM_MEAL_TYPES.map((meal) => [meal, byKey.get(`${date}|${meal}`) ?? null])) })),
  };
}

/**
 * Bir öğünü yazar ya da (boş liste) siler.
 * @param {string} hotelId @param {{ date: string, meal: string, items: string[], calories?: number, note?: string | null }} input
 */
export async function upsertMeal(hotelId, input) {
  await assertDormitory(hotelId);
  const actor = currentActor();
  await writeWithEvents(async (tx, stage) => {
    const key = { hotelId_date_meal: { hotelId, date: dayDate(input.date), meal: input.meal } };
    const before = await tx.dormMeal.findUnique({ where: key });
    if (input.expectedUpdatedAt !== undefined) {
      const seen = input.expectedUpdatedAt?.getTime() ?? null;
      if ((before?.updatedAt.getTime() ?? null) !== seen) throw new StaleWriteError();
    }
    if (input.items.length === 0) {
      if (!before) return;
      await tx.dormMeal.delete({ where: key });
      await recordAudit(tx, { hotelId, entity: 'DormMeal', entityId: before.id, action: 'DELETE', before: toMealDto(before) });
    } else {
      const data = { items: input.items, calories: input.calories ?? null, note: input.note ?? null, updatedBy: actor };
      const after = await tx.dormMeal.upsert({ where: key, create: { hotelId, date: dayDate(input.date), meal: input.meal, ...data }, update: data });
      await recordAudit(tx, {
        hotelId,
        entity: 'DormMeal',
        entityId: after.id,
        action: before ? 'UPDATE' : 'CREATE',
        before: before ? toMealDto(before) : null,
        after: toMealDto(after),
      });
    }
    await stageDormChange(stage, hotelId, 'MEAL');
  });
  return getMealWeek(hotelId, { weekStart: input.date });
}

/**
 * Bir haftayı başka haftaya kopyalar (gün gün aynı öğünler).
 * @param {string} hotelId @param {{ fromWeekStart: string, toWeekStart: string, overwrite: boolean }} input
 * @returns {Promise<{ copied: number, skipped: number, week: Awaited<ReturnType<typeof getMealWeek>> }>}
 */
export async function copyMealWeek(hotelId, { fromWeekStart, toWeekStart, overwrite }) {
  await assertDormitory(hotelId);
  const actor = currentActor();
  const from = weekDays(fromWeekStart);
  const to = weekDays(toWeekStart);
  const result = await writeWithEvents(async (tx, stage) => {
    const [source, target] = await Promise.all([
      tx.dormMeal.findMany({ where: { hotelId, date: { gte: dayDate(from[0]), lte: dayDate(from[6]) } } }),
      tx.dormMeal.findMany({ where: { hotelId, date: { gte: dayDate(to[0]), lte: dayDate(to[6]) } }, select: { date: true, meal: true } }),
    ]);
    const filled = new Set(target.map((row) => `${isoOfDate(row.date)}|${row.meal}`));
    let copied = 0;
    let skipped = 0;
    for (const row of source) {
      const date = to[from.indexOf(isoOfDate(row.date))];
      if (filled.has(`${date}|${row.meal}`) && !overwrite) {
        skipped += 1;
        continue;
      }
      const data = { items: row.items, calories: row.calories, note: row.note, updatedBy: actor };
      await tx.dormMeal.upsert({
        where: { hotelId_date_meal: { hotelId, date: dayDate(date), meal: row.meal } },
        create: { hotelId, date: dayDate(date), meal: row.meal, ...data },
        update: data,
      });
      copied += 1;
    }
    await recordAudit(tx, { hotelId, entity: 'DormMeal', entityId: hotelId, action: 'UPDATE', after: { copiedWeek: { from: fromWeekStart, to: toWeekStart, overwrite, copied, skipped } } });
    if (copied > 0) await stageDormChange(stage, hotelId, 'MEAL');
    return { copied, skipped };
  });
  return { ...result, week: await getMealWeek(hotelId, { weekStart: toWeekStart }) };
}
