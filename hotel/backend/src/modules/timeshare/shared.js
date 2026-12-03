import { LEDGER_ACCOUNT_CODE_PREFIXES, TIMESHARE_DEFAULT_SETTINGS, TIMESHARE_SEASONS, timeshareDuesUnpaid } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError } from '../../lib/errors.js';
import { assertVertical } from '../../lib/vertical.js';
import { accountCode, ensureSettings, nextSequence } from '../accounting/shared.js';

/** Devremülk (modül 66) ortak parçaları: tür denetimi, ayar, ekran olayı, malik carisi, aidat durumu. */

export { prisma };
export { addIsoDays, businessToday, dayDate, fullName, isoOfDate, money, overlapsDays } from '../../lib/vertical.js';

export const TIMESHARE_SYSTEM_ACTOR = 'system:timeshare';
export const LIVE_STATUSES = Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']);
/** Malik numarası sırası (AccountingSequence türü). */
const OWNER_SEQUENCE = 'TS_OWNER';

export const assertTimeshare = (hotelId) => assertVertical(hotelId, 'TIMESHARE', 'NOT_TIMESHARE');

/** Ön muhasebe ayarı (yoksa açılır) — kendi bağlantısıyla yazar, bu yüzden transaction dışında çağrılır. */
export const ensureAccountingSettings = (hotelId, today) => ensureSettings(hotelId, today);

/** @param {any} value @param {number} fallback */
const intOr = (value, fallback) => (Number.isInteger(value) ? value : fallback);

/**
 * Ayar (satır yoksa varsayılanlar).
 * @param {any} client @param {string} hotelId
 */
export async function loadTimeshareSettings(client, hotelId) {
  const row = await client.timeshareSettings.findUnique({ where: { hotelId } });
  const defaults = TIMESHARE_DEFAULT_SETTINGS;
  const seasons = Array.isArray(row?.weekSeasons) && row.weekSeasons.length === defaults.weekSeasons.length ? row.weekSeasons : [...defaults.weekSeasons];
  const rates = /** @type {Record<string, any>} */ (row?.duesRates ?? {});
  return {
    mode: row?.mode ?? defaults.mode,
    weekStartDay: intOr(row?.weekStartDay, defaults.weekStartDay),
    weekSeasons: seasons,
    pointsChart: /** @type {Record<string, Record<string, number>>} */ (row?.pointsChart ?? {}),
    pointsValidityYears: intOr(row?.pointsValidityYears, defaults.pointsValidityYears),
    pointsRefundMinDays: intOr(row?.pointsRefundMinDays, defaults.pointsRefundMinDays),
    rentalSharePercent: row ? Number(row.rentalSharePercent).toFixed(2) : defaults.rentalSharePercent,
    duesRates: Object.fromEntries(TIMESHARE_SEASONS.map((season) => [season, Number(rates[season] ?? defaults.duesRates[season]).toFixed(2)])),
    duesFrequency: row?.duesFrequency ?? defaults.duesFrequency,
    duesBlocksUsage: row?.duesBlocksUsage ?? defaults.duesBlocksUsage,
    autoAllocate: row?.autoAllocate ?? defaults.autoAllocate,
    isDefault: !row,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/** @param {Function} stage @param {string} hotelId @param {'OWNER' | 'SHARE' | 'USAGE' | 'SWAP' | 'POINTS' | 'DUES' | 'SETTINGS'} area @param {string | null} [entityId] */
export const stageTimeshareChange = (stage, hotelId, area, entityId = null) => stage('timeshare.changed', { hotelId, area, entityId });

/**
 * Malik carisi (şahıs; TC kimlik no varsa vergi no) ve malik numarası. Ön muhasebe ayarı çağıran tarafından transaction'dan
 * ÖNCE hazırlanmalı (`ensureAccountingSettings`).
 * @param {any} tx @param {string} hotelId @param {{ firstName: string, lastName: string, phone: string | null, email: string | null, idType: string | null, idNumber: string | null, nationality: string | null }} guest @param {string} actor
 */
export async function openOwnerAccount(tx, hotelId, guest, actor) {
  const prefix = LEDGER_ACCOUNT_CODE_PREFIXES.PERSON;
  const code = accountCode(prefix, await nextSequence(tx, hotelId, prefix, 0));
  const taxNumber = guest.idType === 'NATIONAL_ID' && guest.nationality === 'TR' ? guest.idNumber : null;
  const account = await tx.ledgerAccount.create({
    data: { hotelId, code, name: `${guest.firstName} ${guest.lastName}`.trim(), type: 'PERSON', taxNumber, phone: guest.phone, email: guest.email, paymentTermDays: 0, notes: 'Malik carisi (devremülk)', createdBy: actor },
    select: { id: true },
  });
  const ownerNo = `M-${String(await nextSequence(tx, hotelId, OWNER_SEQUENCE, 0)).padStart(4, '0')}`;
  return { ledgerAccountId: account.id, ownerNo };
}

/**
 * Malikin aidat durumu: her aidatın ödenmemiş kısmı (cari bakiyesinden, en eski aidat önce ödenmiş sayılır) ve vadesi geçmiş borç.
 * @param {any} client @param {string} hotelId @param {string} ownerId @param {string} today
 */
export async function ownerDuesState(client, hotelId, ownerId, today) {
  const [owner, dues] = await Promise.all([
    client.timeshareOwner.findFirst({ where: { id: ownerId, hotelId }, select: { ledgerAccount: { select: { balance: true } } } }),
    client.timeshareDues.findMany({ where: { hotelId, ownerId }, select: { id: true, amount: true, dueDate: true } }),
  ]);
  const balance = owner ? Number(owner.ledgerAccount.balance).toFixed(2) : '0.00';
  const unpaid = timeshareDuesUnpaid(dues.map((row) => ({ id: row.id, amount: Number(row.amount).toFixed(2), dueDate: row.dueDate.toISOString().slice(0, 10) })), balance);
  let overdue = 0;
  let open = 0;
  for (const row of dues) {
    const cents = Math.round(Number(unpaid.get(row.id) ?? 0) * 100);
    open += cents;
    if (row.dueDate.toISOString().slice(0, 10) < today) overdue += cents;
  }
  return { balance, unpaid, open: (open / 100).toFixed(2), overdue: (overdue / 100).toFixed(2) };
}

/**
 * Ayarda "aidat borcu varken kullanım engellensin" açıksa ve malikin vadesi geçmiş aidatı varsa 409.
 * @param {any} client @param {string} hotelId @param {string} ownerId @param {string} today @param {{ duesBlocksUsage: boolean }} settings
 */
export async function assertDuesClear(client, hotelId, ownerId, today, settings) {
  if (!settings.duesBlocksUsage) return;
  const state = await ownerDuesState(client, hotelId, ownerId, today);
  if (Number(state.overdue) > 0) throw new ConflictError(`Malikin vadesi geçmiş ${state.overdue} aidat borcu var; ödenene kadar kullanım / takas / puanla konaklama açılmaz.`, 'DUES_OVERDUE');
}

/** Hisse o yıl geçerli mi. @param {{ startYear: number, endYear: number | null }} share @param {number} year */
export const shareCovers = (share, year) => share.startYear <= year && (share.endYear === null || share.endYear >= year);

/** Hisse satırını kilitler (dağıtım, takas, kiralama aynı hisse yılında sıraya girer). @param {any} tx @param {string[]} shareIds */
export async function lockShares(tx, shareIds) {
  const ids = [...new Set(shareIds)].sort();
  if (ids.length) await tx.$queryRaw`SELECT "id" FROM "TimeshareShare" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
}

/** Malik satırını kilitler (puan harcaması). @param {any} tx @param {string} ownerId */
export async function lockOwner(tx, ownerId) {
  await tx.$queryRaw`SELECT "id" FROM "TimeshareOwner" WHERE "id" = ${ownerId} FOR UPDATE`;
}
