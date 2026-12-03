import { currentActor } from '@hotelos/core';
import { PERMISSIONS, timeshareDuesAmount, timeshareDuesPeriodLabel, timeshareDuesUnpaid, timeshareParseDuesPeriod } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError } from '../../lib/errors.js';
import { lockLedgerAccounts } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { postLedger } from '../accounting/shared.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { assertTimeshare, businessToday, dayDate, ensureAccountingSettings, fullName, isoOfDate, loadTimeshareSettings, money, prisma, stageTimeshareChange } from './shared.js';

/**
 * Aidat (modül 66). Tahakkuk: seçilen dönemde (yıllık "2027", 6 aylık "2027-H1", 3 aylık "2027-Q1") o yıl geçerli her hisseye
 * — tutar hissenin özel yıllık aidatı ya da sezon sınıfının ayardaki yıllık aidatı, dönem sayısına bölünür — `TimeshareDues`
 * satırı ve malikin carisine vadeli borç (`LedgerEntry`, kaynak TIMESHARE; yevmiyede 120 / 600). Aynı hisse + dönem ikinci kez
 * tahakkuk etmez. Tahsilat ön muhasebenin tahsilat fişiyle (cari → kasa / banka). Ödenmemiş kısım cari bakiyesinden
 * (`timeshareDuesUnpaid`: ödemeler en eski aidatı önce kapatır). Vadesi geçen ödenmemiş aidat zil çalar (bir kez) ve ayar açıksa
 * malikin kullanımını, takas ve puanla konaklamasını durdurur.
 */

/**
 * @param {string} hotelId @param {{ period: string, dueDate: string }} input
 * @returns {Promise<{ period: string, created: number, skipped: number, total: string }>}
 */
export async function generateDues(hotelId, input) {
  await assertTimeshare(hotelId);
  const parsed = timeshareParseDuesPeriod(input.period);
  const settings = await loadTimeshareSettings(prisma, hotelId);
  if (parsed.frequency !== settings.duesFrequency) throw new ConflictError(`Ayardaki aidat sıklığı ${settings.duesFrequency}; dönem ${input.period} buna uymuyor`, 'DUES_FREQUENCY');
  const today = await businessToday(hotelId);
  await ensureAccountingSettings(hotelId, today);
  const actor = currentActor();
  const shares = await prisma.timeshareShare.findMany({
    where: { hotelId, startYear: { lte: parsed.year }, OR: [{ endYear: null }, { endYear: { gte: parsed.year } }] },
    select: { id: true, season: true, weekNumber: true, annualDues: true, room: { select: { number: true } }, owner: { select: { id: true, ownerNo: true, ledgerAccountId: true } } },
  });
  let created = 0;
  let skipped = 0;
  let total = 0;
  // Malik başına tek transaction (cari kilidi); çok hisseli malikin aidatları birlikte yazılır.
  const byOwner = new Map();
  for (const share of shares) byOwner.set(share.owner.id, [...(byOwner.get(share.owner.id) ?? []), share]);
  for (const ownerShares of byOwner.values()) {
    const owner = ownerShares[0].owner;
    const result = await writeWithEvents(async (tx, stage) => {
      await lockLedgerAccounts(tx, hotelId, [owner.ledgerAccountId]);
      let made = 0;
      let skip = 0;
      let sum = 0;
      for (const share of ownerShares) {
        const annual = share.annualDues === null ? settings.duesRates[share.season] : Number(share.annualDues).toFixed(2);
        const amount = timeshareDuesAmount(annual, input.period);
        const exists = await tx.timeshareDues.findUnique({ where: { shareId_period: { shareId: share.id, period: input.period } }, select: { id: true } });
        if (exists || Number(amount) <= 0) {
          skip += 1;
          continue;
        }
        const dues = await tx.timeshareDues.create({ data: { hotelId, shareId: share.id, ownerId: owner.id, period: input.period, amount, dueDate: dayDate(input.dueDate), createdBy: actor }, select: { id: true } });
        await postLedger(tx, { hotelId, accountId: owner.ledgerAccountId, date: today, dueDate: input.dueDate, debit: amount, description: `Devremülk aidatı ${timeshareDuesPeriodLabel(input.period)} · ${share.room.number} ${share.weekNumber}. hafta`, reference: owner.ownerNo, sourceType: 'TIMESHARE', sourceId: dues.id, sourceKey: `TIMESHARE_DUES:${dues.id}` });
        await stage('accounting.posted', { hotelId, source: 'TIMESHARE', sourceId: dues.id, ledgerAccountIds: [owner.ledgerAccountId], treasuryAccountIds: [] });
        made += 1;
        sum += Math.round(Number(amount) * 100);
      }
      if (made) {
        await recordAudit(tx, { hotelId, entity: 'TimeshareOwner', entityId: owner.id, action: 'UPDATE', after: { duesPeriod: input.period, dueDate: input.dueDate, shares: made, total: (sum / 100).toFixed(2) } });
        await stageTimeshareChange(stage, hotelId, 'DUES', owner.id);
      }
      return { made, skip, sum };
    });
    created += result.made;
    skipped += result.skip;
    total += result.sum;
  }
  return { period: input.period, created, skipped, total: (total / 100).toFixed(2) };
}

/**
 * Aidat listesi (malik bazında ödenmemiş kısım).
 * @param {string} hotelId @param {{ period?: string, state: string }} query
 */
export async function listDues(hotelId, query) {
  await assertTimeshare(hotelId);
  const today = await businessToday(hotelId);
  const rows = await prisma.timeshareDues.findMany({
    where: { hotelId, ...(query.period ? { period: query.period } : {}) },
    orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
    take: 5000,
    select: { id: true, period: true, amount: true, dueDate: true, ownerId: true, share: { select: { weekNumber: true, season: true, room: { select: { number: true } } } }, owner: { select: { ownerNo: true, guest: { select: { firstName: true, lastName: true, phone: true } }, ledgerAccount: { select: { id: true, code: true, balance: true } } } } },
  });
  const unpaidOf = await unpaidByOwner(hotelId, [...new Set(rows.map((row) => row.ownerId))]);
  const items = rows.map((row) => {
    const dueDate = isoOfDate(row.dueDate);
    const unpaid = unpaidOf.get(row.id) ?? '0.00';
    const open = Number(unpaid) > 0;
    return {
      id: row.id,
      period: row.period,
      periodLabel: timeshareDuesPeriodLabel(row.period),
      unit: row.share.room.number,
      weekNumber: row.share.weekNumber,
      season: row.share.season,
      ownerId: row.ownerId,
      ownerNo: row.owner.ownerNo,
      owner: fullName(row.owner.guest),
      phone: row.owner.guest.phone,
      ledgerAccount: { id: row.owner.ledgerAccount.id, code: row.owner.ledgerAccount.code, balance: money(row.owner.ledgerAccount.balance) },
      amount: money(row.amount),
      dueDate,
      unpaid,
      state: !open ? 'PAID' : dueDate < today ? 'OVERDUE' : 'UNPAID',
      daysLate: open && dueDate < today ? Math.round((Date.parse(today) - Date.parse(dueDate)) / 86_400_000) : 0,
    };
  });
  const filtered = query.state === 'ALL' ? items : items.filter((item) => item.state === query.state);
  const sum = (list, key) => (list.reduce((acc, item) => acc + Math.round(Number(item[key]) * 100), 0) / 100).toFixed(2);
  return { items: filtered, totals: { assessed: sum(items, 'amount'), unpaid: sum(items, 'unpaid'), overdue: sum(items.filter((item) => item.state === 'OVERDUE'), 'unpaid') } };
}

/** Malikler için aidat → ödenmemiş (bütün aidatlarına göre). @param {string} hotelId @param {string[]} ownerIds */
async function unpaidByOwner(hotelId, ownerIds) {
  const result = new Map();
  if (!ownerIds.length) return result;
  const [owners, dues] = await Promise.all([
    prisma.timeshareOwner.findMany({ where: { hotelId, id: { in: ownerIds } }, select: { id: true, ledgerAccount: { select: { balance: true } } } }),
    prisma.timeshareDues.findMany({ where: { hotelId, ownerId: { in: ownerIds } }, select: { id: true, ownerId: true, amount: true, dueDate: true } }),
  ]);
  for (const owner of owners) {
    const mine = dues.filter((row) => row.ownerId === owner.id).map((row) => ({ id: row.id, amount: Number(row.amount).toFixed(2), dueDate: isoOfDate(row.dueDate) }));
    for (const [id, unpaid] of timeshareDuesUnpaid(mine, Number(owner.ledgerAccount.balance).toFixed(2))) result.set(id, unpaid);
  }
  return result;
}

/**
 * Vadesi geçmiş ödenmemiş aidatlar için zil (aidat başına bir kez; `alertedAt`).
 * @param {{ id: string }} hotel @returns {Promise<number>} çalan zil sayısı
 */
export async function raiseOverdueDuesAlerts(hotel) {
  const today = await businessToday(hotel.id);
  const candidates = await prisma.timeshareDues.findMany({ where: { hotelId: hotel.id, alertedAt: null, dueDate: { lt: dayDate(today) } }, select: { ownerId: true } });
  if (!candidates.length) return 0;
  const unpaid = await unpaidByOwner(hotel.id, [...new Set(candidates.map((row) => row.ownerId))]);
  const overdue = await prisma.timeshareDues.findMany({
    where: { hotelId: hotel.id, alertedAt: null, dueDate: { lt: dayDate(today) } },
    select: { id: true, period: true, dueDate: true, ownerId: true, share: { select: { weekNumber: true, room: { select: { number: true } } } }, owner: { select: { ownerNo: true, guest: { select: { firstName: true, lastName: true } } } } },
  });
  let raised = 0;
  for (const row of overdue) {
    const open = unpaid.get(row.id) ?? '0.00';
    if (Number(open) <= 0) continue;
    await writeWithEvents(async (tx, stage) => {
      const claimed = await tx.timeshareDues.updateMany({ where: { id: row.id, alertedAt: null }, data: { alertedAt: new Date() } });
      if (!claimed.count) return;
      await raiseStaffAlert(tx, stage, {
        hotelId: hotel.id,
        kind: 'TIMESHARE',
        severity: 'WARNING',
        title: `Vadesi geçmiş aidat: ${fullName(row.owner.guest)} (${row.owner.ownerNo})`,
        body: `${timeshareDuesPeriodLabel(row.period)} · ${row.share.room.number} ${row.share.weekNumber}. hafta — ödenmemiş ${open}, vade ${isoOfDate(row.dueDate)}`,
        link: '/devremulk/aidat',
        permission: PERMISSIONS.TIMESHARE_VIEW,
        entityType: 'TimeshareDues',
        entityId: row.id,
        dedupeKey: `ts-dues:${row.id}`,
      });
      await stageTimeshareChange(stage, hotel.id, 'DUES', row.id);
    });
    raised += 1;
  }
  return raised;
}
