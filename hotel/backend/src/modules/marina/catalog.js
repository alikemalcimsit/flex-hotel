import { currentActor } from '@hotelos/core';
import { recordAudit } from '../../lib/audit.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { updateWithVersionCheck } from '../../lib/versioned-update.js';
import { writeWithEvents } from '../../lib/write.js';
import { assertMarina, dayDate, isoOfDate, meters, money, prisma, stageMarinaChange } from './shared.js';

/**
 * Marinanın tanımları (modül 67): bağlama tarifeleri ve kara hizmeti listesi.
 *
 * Tarife değişmez (yalnız etkin / pasif): sözleşme açılırken metre fiyatı, faturalanan boy ve tutar sözleşmeye yazılır;
 * yeni fiyat için yeni tarife açılır, eskisi pasife alınır. Böylece "bu sözleşme hangi fiyatla yapıldı" hep okunur.
 */

/* ─────────────── Tarifeler ─────────────── */

/** @param {any} row */
const toTariffDto = (row) => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  roomTypeId: row.roomTypeId,
  roomTypeName: row.roomType?.name ?? null,
  ratePerMeter: money(row.ratePerMeter),
  minLength: meters(row.minLength),
  seasonStart: row.seasonStart ? isoOfDate(row.seasonStart) : null,
  seasonEnd: row.seasonEnd ? isoOfDate(row.seasonEnd) : null,
  active: row.active,
  contractCount: row._count?.contracts ?? undefined,
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * @param {string} hotelId @param {{ kind?: string, includeInactive?: boolean, limit: number }} query
 */
export async function listTariffs(hotelId, { kind, includeInactive, limit }) {
  await assertMarina(hotelId);
  const rows = await prisma.marinaTariff.findMany({
    where: { hotelId, ...(kind ? { kind } : {}), ...(includeInactive ? {} : { active: true }) },
    include: { roomType: { select: { name: true } }, _count: { select: { contracts: true } } },
    orderBy: [{ active: 'desc' }, { kind: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    take: limit,
  });
  return rows.map(toTariffDto);
}

/** @param {string} hotelId @param {any} input `marinaTariffSchema` çıktısı */
export async function createTariff(hotelId, input) {
  await assertMarina(hotelId);
  const actor = currentActor();
  return writeWithEvents(async (tx, stage) => {
    if (input.roomTypeId) {
      const type = await tx.roomType.findFirst({ where: { id: input.roomTypeId, hotelId }, select: { id: true } });
      if (!type) throw new ValidationError('Seçilen bağlama sınıfı bulunamadı', { field: 'roomTypeId' });
    }
    const row = await tx.marinaTariff.create({
      data: {
        hotelId,
        name: input.name,
        kind: input.kind,
        roomTypeId: input.roomTypeId ?? null,
        ratePerMeter: input.ratePerMeter,
        minLength: input.minLength ?? '0',
        seasonStart: input.seasonStart ? dayDate(input.seasonStart) : null,
        seasonEnd: input.seasonEnd ? dayDate(input.seasonEnd) : null,
        createdBy: actor,
      },
      include: { roomType: { select: { name: true } } },
    });
    await recordAudit(tx, { hotelId, entity: 'MarinaTariff', entityId: row.id, action: 'CREATE', after: toTariffDto(row) });
    await stageMarinaChange(stage, hotelId, 'TARIFF', row.id);
    return toTariffDto({ ...row, _count: { contracts: 0 } });
  });
}

/** Etkin / pasif. @param {string} hotelId @param {string} tariffId @param {{ active: boolean, expectedUpdatedAt: Date }} input */
export async function setTariffActive(hotelId, tariffId, { active, expectedUpdatedAt }) {
  await assertMarina(hotelId);
  return writeWithEvents(async (tx, stage) => {
    const before = await tx.marinaTariff.findFirst({ where: { id: tariffId, hotelId }, select: { active: true } });
    if (!before) throw new NotFoundError('Tarife bulunamadı');
    await updateWithVersionCheck(tx, 'marinaTariff', { id: tariffId, hotelId }, expectedUpdatedAt, { active }, 'Tarife bulunamadı');
    await recordAudit(tx, { hotelId, entity: 'MarinaTariff', entityId: tariffId, action: 'UPDATE', before: { active: before.active }, after: { active } });
    await stageMarinaChange(stage, hotelId, 'TARIFF', tariffId);
    const row = await tx.marinaTariff.findFirst({ where: { id: tariffId, hotelId }, include: { roomType: { select: { name: true } }, _count: { select: { contracts: true } } } });
    return toTariffDto(row);
  });
}

/* ─────────────── Kara hizmetleri ─────────────── */

/** @param {any} row */
const toServiceDto = (row) => ({ id: row.id, name: row.name, unit: row.unit, price: money(row.price), active: row.active, updatedAt: row.updatedAt.toISOString() });

/** @param {string} hotelId @param {{ includeInactive?: boolean, limit: number }} query */
export async function listServices(hotelId, { includeInactive, limit }) {
  await assertMarina(hotelId);
  const rows = await prisma.marinaService.findMany({
    where: { hotelId, ...(includeInactive ? {} : { active: true }) },
    orderBy: [{ active: 'desc' }, { name: 'asc' }, { id: 'asc' }],
    take: limit,
  });
  return rows.map(toServiceDto);
}

/** @param {string} hotelId @param {any} input `marinaServiceSchema` çıktısı */
export async function createService(hotelId, input) {
  await assertMarina(hotelId);
  const actor = currentActor();
  return writeWithEvents(async (tx, stage) => {
    const row = await tx.marinaService.create({ data: { hotelId, name: input.name, unit: input.unit, price: input.price, active: input.active, createdBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'MarinaService', entityId: row.id, action: 'CREATE', after: toServiceDto(row) });
    await stageMarinaChange(stage, hotelId, 'SERVICE', row.id);
    return toServiceDto(row);
  });
}

/**
 * Adı, birimi, fiyatı, durumu. Yeni fiyat yalnız yeni siparişe uygulanır (sipariş açılırken birim fiyat yazılır).
 * @param {string} hotelId @param {string} serviceId @param {any} input
 */
export async function updateService(hotelId, serviceId, input) {
  await assertMarina(hotelId);
  const { expectedUpdatedAt, ...data } = input;
  return writeWithEvents(async (tx, stage) => {
    const before = await tx.marinaService.findFirst({ where: { id: serviceId, hotelId } });
    if (!before) throw new NotFoundError('Hizmet bulunamadı');
    await updateWithVersionCheck(tx, 'marinaService', { id: serviceId, hotelId }, expectedUpdatedAt, { name: data.name, unit: data.unit, price: data.price, active: data.active }, 'Hizmet bulunamadı');
    const after = await tx.marinaService.findFirst({ where: { id: serviceId, hotelId } });
    await recordAudit(tx, { hotelId, entity: 'MarinaService', entityId: serviceId, action: 'UPDATE', before: toServiceDto(before), after: toServiceDto(after) });
    await stageMarinaChange(stage, hotelId, 'SERVICE', serviceId);
    return toServiceDto(after);
  });
}
