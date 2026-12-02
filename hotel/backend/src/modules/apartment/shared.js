import { APARTMENT_DEFAULT_SETTINGS, APARTMENT_METER_KINDS, LEDGER_ACCOUNT_CODE_PREFIXES } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { assertVertical } from '../../lib/vertical.js';
import { accountCode, ensureSettings, nextSequence } from '../accounting/shared.js';

/** Ön muhasebe ayarı (yoksa açılır) — kendi bağlantısıyla yazar, bu yüzden transaction dışında çağrılır. */
export const ensureAccountingSettings = (hotelId, today) => ensureSettings(hotelId, today);
import { hotelContext } from '../banquet/shared.js';
import { postSpecs } from '../folios/posting.js';
import { getActiveTaxes } from '../settings/service.js';

/** Apart / rezidans (modül 64) ortak parçaları: tür denetimi, ayar, ekran olayı, folyoya kalem, kiracı carisi. */

export { prisma, hotelContext };
export { addIsoDays, businessToday, calendarToday, dayDate, fullName, isoOfDate, money, overlapsDays } from '../../lib/vertical.js';

export const APARTMENT_SYSTEM_ACTOR = 'system:apartment';
export const LIVE_STATUSES = Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

export const assertApartment = (hotelId) => assertVertical(hotelId, 'APARTMENT', 'NOT_APARTMENT');

/** @param {any} client @param {string} hotelId */
export async function loadApartmentSettings(client, hotelId) {
  const row = await client.apartmentSettings.findUnique({ where: { hotelId } });
  const prices = /** @type {Record<string, string>} */ (row?.meterPrices ?? {});
  return {
    autoBilling: row?.autoBilling ?? APARTMENT_DEFAULT_SETTINGS.autoBilling,
    meterPrices: Object.fromEntries(APARTMENT_METER_KINDS.map((kind) => [kind, Number(prices[kind] ?? APARTMENT_DEFAULT_SETTINGS.meterPrices[kind]).toFixed(4)])),
    isDefault: !row,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/** @param {Function} stage @param {string} hotelId @param {string} area @param {string | null} [entityId] */
export const stageApartmentChange = (stage, hotelId, area, entityId = null) => stage('apartment.changed', { hotelId, area, entityId });

/**
 * Sözleşmenin (rezervasyonun) folyosuna apart kalemi (aidat, sayaç) — çağıranın transaction'ında. Kalem yönlendirmeye göre açık
 * folyoya, yoksa en küçük pencereli açık folyoya, açık folyo yoksa yenisine. Bitmiş sözleşmenin açık folyosu yoksa yazılmaz.
 * @param {any} tx @param {Function} stage @param {string} hotelId
 * @param {{ reservationId: string, description: string, amount: string, serviceDate: string, sourceKey: string }} charge
 */
export async function postApartmentCharge(tx, stage, hotelId, { reservationId, description, amount, serviceDate, sourceKey }, { allowNewFolio = false } = {}) {
  await lockReservations(tx, hotelId, [reservationId]);
  const stay = await tx.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, guestId: true, currency: true, status: true } });
  if (!stay || ['CANCELLED', 'NO_SHOW'].includes(stay.status)) throw new ConflictError('Sözleşme iptal edilmiş; kalem yazılamaz', 'LEASE_CANCELLED');
  if (!allowNewFolio && stay.status === 'CHECKED_OUT' && (await tx.folio.count({ where: { hotelId, reservationId, status: 'OPEN' } })) === 0) {
    throw new ConflictError('Kiracı çıktı ve folyosu kapalı; folyoyu yeniden açıp kalemi elle işleyin.', 'FOLIO_CLOSED');
  }
  const taxes = await getActiveTaxes(hotelId);
  const { items } = await postSpecs(tx, stage, {
    hotelId,
    specs: [{ reservationId, type: 'OTHER', taxCategory: 'OTHER', description: description.slice(0, 200), amount, quantity: 1, serviceDate, source: 'APARTMENT', sourceKey }],
    stays: new Map([[stay.id, { id: stay.id, guestId: stay.guestId, currency: stay.currency }]]),
    taxes,
  });
  return items[0]?.id ?? null;
}

/**
 * Kiracının carisi: aynı kiracının önceki sözleşmesindeki cari; yoksa şahıs carisi açılır (TC kimlik no varsa vergi no olarak).
 * @param {any} tx @param {string} hotelId @param {{ id: string, firstName: string, lastName: string, phone: string | null, email: string | null, idType: string | null, idNumber: string | null, nationality: string | null }} guest
 * Ön muhasebe ayarı çağıran tarafından transaction'dan ÖNCE hazırlanmalı (`ensureAccountingSettings`).
 * @param {string} actor
 */
export async function ensureTenantAccount(tx, hotelId, guest, actor) {
  const previous = await tx.lease.findFirst({ where: { hotelId, guestId: guest.id }, orderBy: { createdAt: 'desc' }, select: { ledgerAccountId: true } });
  if (previous) return previous.ledgerAccountId;
  const prefix = LEDGER_ACCOUNT_CODE_PREFIXES.PERSON;
  const code = accountCode(prefix, await nextSequence(tx, hotelId, prefix, 0));
  const taxNumber = guest.idType === 'NATIONAL_ID' && guest.nationality === 'TR' ? guest.idNumber : null;
  const created = await tx.ledgerAccount.create({
    data: { hotelId, code, name: `${guest.firstName} ${guest.lastName}`.trim(), type: 'PERSON', taxNumber, phone: guest.phone, email: guest.email, paymentTermDays: 0, notes: 'Kiracı carisi (apart)', createdBy: actor },
    select: { id: true },
  });
  return created.id;
}
