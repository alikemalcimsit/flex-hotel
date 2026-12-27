import { addDays, calendarDateInTimeZone, currentActor, sum, toIsoDay, toMoneyString } from '@hotelos/core';
import { JOB_OPEN_STATUSES } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { getBusinessDate, invalidateBusinessDate } from '../../lib/business-date.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { enqueueJob } from '../jobs/queue.js';
import { runRoomCharges } from '../folios/service.js';
import { loadSellable } from '../reports/queries.js';
import { markNoShowBatch } from '../reservations/service.js';
import { getHotelSettings } from '../settings/service.js';
import { adr, occupancyPct, reconcileCash, revpar } from './rules.js';

/* ───────────────────────── Yardımcılar (okuma) ───────────────────────── */

/** Gün başı `Date` (UTC) → Prisma `@db.Date` filtrelerinde kullanılan değer. */
const dayStart = (iso) => new Date(`${iso}T00:00:00.000Z`);

/**
 * İş günü takvim gününden ileri olamaz: gün dönmeden (gece 24:00 geçmeden) o
 * günü kapatıp ertesine geçilemez. İlk kapanıştan sonra iş günü = yarın; bir
 * sonraki kapanış ancak takvim yarına ulaşınca yapılır (çift kapanışı da önler).
 *
 * @param {string} hotelId @param {string} iso iş günü @param {Date} now
 */
async function assertDayArrived(hotelId, iso, now) {
  const { timezone } = await getHotelSettings(hotelId);
  const calendar = toIsoDay(calendarDateInTimeZone(timezone, now));
  if (iso > calendar) throw new ConflictError('Gün henüz gelmedi; kapatılamaz.', 'DAY_NOT_ARRIVED');
}

/**
 * Giriş günü gelmiş ama gelmemiş konaklamalar (gelmedi adayları).
 * @param {string} hotelId @param {Date} businessDate
 */
// Gün karşılaştırmaları gün bazında: giriş / çıkış saatli tutulabilir (14:00 giriş = 11:00Z); "<= 00:00" saatli kaydı kaçırırdı.
const noShowWhere = (hotelId, businessDate) => ({
  hotelId,
  status: { in: ['CONFIRMED', 'PENDING'] },
  checkIn: { lt: addDays(businessDate, 1) },
  deletedAt: null,
  // Klinik hasta hesabı (modül 68): odasız folyo taşıyıcısı, gelmesi beklenen konaklama değil.
  clinicAccount: { is: null },
});

function loadNoShowCandidates(hotelId, businessDate) {
  return prisma.reservation.findMany({
    where: noShowWhere(hotelId, businessDate),
    select: { id: true, confirmationCode: true, checkIn: true, updatedAt: true },
    orderBy: { checkIn: 'asc' },
  });
}

/**
 * Çıkış günü gelmiş (bugün ya da önce) ama çıkışı yapılmamış konaklamalar. Kapanış bunlarda durur: envanter geceyi boş
 * sayar, oda ücreti yazılmaz — misafir gerçekten içerideyse gelir kaçar. Gece görevlisi çıkışı yapar ya da konaklamayı uzatır.
 * @param {string} hotelId @param {Date} businessDate
 */
async function loadOverdueDepartures(hotelId, businessDate) {
  const rows = await prisma.reservation.findMany({
    where: { hotelId, status: 'CHECKED_IN', checkOut: { lt: addDays(businessDate, 1) }, deletedAt: null },
    select: { id: true, confirmationCode: true, checkOut: true, room: { select: { number: true } }, guest: { select: { firstName: true, lastName: true } } },
    orderBy: { checkOut: 'asc' },
  });
  return rows.map((row) => ({
    id: row.id,
    confirmationCode: row.confirmationCode,
    checkOut: toIsoDay(row.checkOut),
    roomNumber: row.room?.number ?? null,
    guestName: `${row.guest.firstName} ${row.guest.lastName}`.trim(),
  }));
}

/** O gece içeride olan (satılan) oda sayısı. */
function countInHouse(hotelId, businessDate) {
  return prisma.reservation.count({
    // O gece içeride: giriş günü bugün ya da önce, çıkış günü yarın ya da sonra (saatli kayıt da gün bazında).
    where: { hotelId, status: 'CHECKED_IN', checkIn: { lt: addDays(businessDate, 1) }, checkOut: { gte: addDays(businessDate, 1) }, deletedAt: null },
  });
}

/** O güne işlenmiş net oda geliri (vergi hariç). */
async function sumRoomRevenue(hotelId, businessDate) {
  const row = await prisma.folioItem.aggregate({
    _sum: { netAmount: true },
    where: { hotelId, source: 'ROOM_NIGHT', serviceDate: businessDate, deletedAt: null },
  });
  return toMoneyString(row._sum.netAmount ?? 0);
}

/**
 * Günün tahsilatı yöntem bazında (kasanın beklediği). İptal edilen ödeme satırı
 * kalır, eksi kaydı (REVERSAL) iptal günü yazılır: ikisi de sayılır ki aynı gün
 * iptal edilen tahsilat sıfırlansın (yalnız eksisi sayılırsa beklenen açık verir).
 */
async function loadExpectedCash(hotelId, businessDate) {
  const rows = await prisma.payment.groupBy({
    by: ['method'],
    where: { hotelId, status: 'POSTED', businessDate, deletedAt: null },
    _sum: { folioAmount: true },
  });
  return rows.map((row) => ({ method: row.method, expected: toMoneyString(row._sum.folioAmount ?? 0) }));
}

/** Satılabilir oda (toplam − arızalı) o gün için. */
async function countSellable(hotelId, iso) {
  const [row] = await loadSellable(prisma, hotelId, iso, iso);
  if (!row) return 0;
  return Number(row.rooms) - Number(row.outOfOrder ?? 0);
}

/* ───────────────────────── Durum / önizleme ───────────────────────── */

/**
 * Gün kapanış ekranının durumu: hangi gün kapatılacak, kapanış başladı mı,
 * ve sihirbazın göstereceği önizlemeler (gelmeyenler, içerideki oda, beklenen
 * kasa, tahsilat).
 *
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function getAuditStatus(hotelId, { now = new Date() } = {}) {
  const businessDate = await getBusinessDate(hotelId, now);
  const iso = toIsoDay(businessDate);
  const [hotel, current, candidates, inHouse, expectedCash, lastClosure, overdueDepartures, closeJob] = await Promise.all([
    getHotelSettings(hotelId),
    prisma.nightAudit.findFirst({ where: { hotelId, date: businessDate, deletedAt: null }, select: { id: true, status: true, startedAt: true, startedBy: true } }),
    loadNoShowCandidates(hotelId, businessDate),
    countInHouse(hotelId, businessDate),
    loadExpectedCash(hotelId, businessDate),
    prisma.nightAudit.findFirst({ where: { hotelId, status: 'CLOSED', deletedAt: null }, orderBy: { date: 'desc' }, select: { date: true, closedAt: true, closedBy: true } }),
    loadOverdueDepartures(hotelId, businessDate),
    // Süren kapanış işi: sayfa yenilense de ilerleme çubuğu kaldığı yerden görünsün.
    prisma.backgroundJob.findFirst({ where: { hotelId, kind: CLOSE_JOB, dedupeKey: iso, status: { in: [...JOB_OPEN_STATUSES] } }, select: { id: true } }),
  ]);

  return {
    businessDay: iso,
    currency: hotel.currency,
    status: current?.status ?? 'OPEN',
    startedAt: current?.startedAt?.toISOString() ?? null,
    startedBy: current?.startedBy ?? null,
    noShows: candidates.map((row) => ({ id: row.id, confirmationCode: row.confirmationCode, checkIn: toIsoDay(row.checkIn) })),
    overdueDepartures,
    closeJobId: closeJob?.id ?? null,
    inHouse,
    expectedCash,
    collections: toMoneyString(sum(...expectedCash.map((row) => row.expected))),
    lastClosure: lastClosure ? { day: toIsoDay(lastClosure.date), closedAt: lastClosure.closedAt?.toISOString() ?? null, closedBy: lastClosure.closedBy } : null,
  };
}

/* ───────────────────────── Kapanış akışı ───────────────────────── */

/**
 * Gün kapanışını başlatır: IN_PROGRESS kaydı (iki görevli aynı anda kapatmasın).
 * İş gününü ilerletmez; yalnızca kapanış kapatınca ilerler.
 *
 * @param {string} hotelId
 * @param {{ now?: Date }} [options]
 */
export async function startNightAudit(hotelId, { now = new Date() } = {}) {
  const businessDate = await getBusinessDate(hotelId, now);
  const iso = toIsoDay(businessDate);
  const actor = currentActor();
  await assertDayArrived(hotelId, iso, now);
  const existing = await prisma.nightAudit.findFirst({ where: { hotelId, date: businessDate, deletedAt: null }, select: { id: true, status: true } });
  if (existing?.status === 'CLOSED') throw new ConflictError('Bu gün zaten kapatıldı.', 'ALREADY_CLOSED');
  if (existing) return getAuditStatus(hotelId, { now });

  await writeWithEvents(async (tx, stage) => {
    const audit = await tx.nightAudit.create({ data: { hotelId, date: businessDate, status: 'IN_PROGRESS', startedBy: actor } });
    await recordAudit(tx, { hotelId, entity: 'NightAudit', entityId: audit.id, action: 'CREATE', after: { date: iso, status: 'IN_PROGRESS' } });
    await stage('night.audit.started', { hotelId, businessDay: iso });
  });
  return getAuditStatus(hotelId, { now });
}

/** Gelmeyenler bir turda bu kadar işlenir (her biri kendi transaction'ı; ilerleme çubuğu partiler arasında ilerler). */
const NO_SHOW_BATCH = 50;

/**
 * Kapanışın ön koşulları: gün gelmiş, kapanmamış, çıkışı yapılmamış konaklama yok.
 * @param {string} hotelId @param {Date} now
 */
async function assertCanClose(hotelId, now) {
  const businessDate = await getBusinessDate(hotelId, now);
  const iso = toIsoDay(businessDate);
  await assertDayArrived(hotelId, iso, now);
  const existing = await prisma.nightAudit.findFirst({ where: { hotelId, date: businessDate, deletedAt: null }, select: { id: true, status: true } });
  if (existing?.status === 'CLOSED') throw new ConflictError('Bu gün zaten kapatıldı.', 'ALREADY_CLOSED');
  const overdue = await loadOverdueDepartures(hotelId, businessDate);
  if (overdue.length > 0) {
    throw new ConflictError(
      `Çıkış günü gelmiş ${overdue.length} konaklamanın çıkışı yapılmadı (${overdue.slice(0, 5).map((row) => row.confirmationCode).join(', ')}${overdue.length > 5 ? '…' : ''}). Çıkışını yapın ya da konaklamayı uzatın; sonra günü kapatın.`,
      'OVERDUE_DEPARTURES',
    );
  }
  return { businessDate, iso };
}

/**
 * Kapanışın bir turu (uzun iş; `closeDay` de aynı turları sırayla çağırır). İmleç aşamayı ve sayaçları taşır:
 *   1. `noShows`: gelmeyenler partiler hâlinde NO_SHOW (her biri kendi kuralıyla; düşmeyen atlanır, kimlik sırasıyla ilerlenir),
 *   2. `charges`: içerideki bütün odalara o gecenin oda ücreti (işlenmiş gece tekrar işlenmez),
 *   3. `finish`: NightAudit CLOSED + ShiftReport + DailyStats + `night.audit.closed`, iş günü ilerler.
 * Tekrar çalıştırılabilir: süreç tur ortasında çökerse aynı imleçle devam eder.
 *
 * @param {string} hotelId
 * @param {{ businessDay: string, counts?: Array<{ method: string, counted: string }>, note?: string | null, waiveNoShowFees?: boolean, actor: string }} input
 * @param {any} cursor
 * @returns {Promise<{ cursor: any, progress: { done: number, total: number | null, label: string }, done: boolean, result?: any }>}
 */
export async function closeDayTurn(hotelId, input, cursor) {
  const businessDate = dayStart(input.businessDay);
  const state = cursor ?? { phase: 'noShows', afterId: null, noShows: 0, noShowFailures: 0, total: null };

  if (state.phase === 'noShows') {
    const total = state.total ?? (await prisma.reservation.count({ where: noShowWhere(hotelId, businessDate) }));
    const batch = await prisma.reservation.findMany({
      where: { ...noShowWhere(hotelId, businessDate), ...(state.afterId ? { id: { gt: state.afterId } } : {}) },
      select: { id: true, updatedAt: true },
      orderBy: { id: 'asc' },
      take: NO_SHOW_BATCH,
    });
    const outcome = batch.length
      ? await markNoShowBatch(hotelId, batch.map((row) => ({ id: row.id, expectedUpdatedAt: row.updatedAt })), { waiveFee: input.waiveNoShowFees ?? false })
      : { succeeded: 0, failed: 0 };
    const next = {
      ...state,
      total,
      afterId: batch.at(-1)?.id ?? state.afterId,
      noShows: state.noShows + outcome.succeeded,
      noShowFailures: state.noShowFailures + outcome.failed,
      phase: batch.length < NO_SHOW_BATCH ? 'charges' : 'noShows',
    };
    return { cursor: next, progress: { done: next.noShows + next.noShowFailures, total: total || null, label: 'Gelmeyenler' }, done: false };
  }

  if (state.phase === 'charges') {
    // Kapanış geceyi "bitti" sayar → allowCurrent.
    const charges = await runRoomCharges(hotelId, { night: input.businessDay, allowCurrent: true });
    return {
      cursor: { ...state, phase: 'finish', chargeStays: charges.stays, chargeTotal: toMoneyString(charges.total) },
      progress: { done: charges.stays, total: charges.stays || null, label: 'Oda ücretleri' },
      done: false,
    };
  }

  await finishClosure(hotelId, businessDate, input, state);
  return { cursor: state, progress: { done: 1, total: 1, label: 'Kapanış' }, done: true, result: { day: input.businessDay, noShowFailures: state.noShowFailures } };
}

/**
 * Kapanış transaction'ı: özet ve kasa okumaları (ücretler işlendikten sonra), NightAudit CLOSED + ShiftReport + DailyStats + olay.
 * @param {string} hotelId @param {Date} businessDate @param {any} input @param {any} state
 */
async function finishClosure(hotelId, businessDate, input, state) {
  const iso = input.businessDay;
  const actor = input.actor;
  const [sellable, sold, roomRevenue, expectedCash, hotel, existing] = await Promise.all([
    countSellable(hotelId, iso),
    countInHouse(hotelId, businessDate),
    sumRoomRevenue(hotelId, businessDate),
    loadExpectedCash(hotelId, businessDate),
    getHotelSettings(hotelId),
    prisma.nightAudit.findFirst({ where: { hotelId, date: businessDate, deletedAt: null }, select: { id: true, status: true } }),
  ]);
  // Tur ortasında çökme sonrası yeniden: kapanış zaten yazıldıysa ikinci kez yazılmaz.
  if (existing?.status === 'CLOSED') return;
  const cash = reconcileCash(expectedCash, input.counts ?? []);
  const collections = cash.countedTotal;
  const closing = { status: 'CLOSED', closedAt: new Date(), closedBy: actor, noShowCount: state.noShows, roomChargeStays: state.chargeStays, roomChargeTotal: state.chargeTotal, notes: input.note ?? null };
  const stats = {
    currency: hotel.currency,
    roomsSellable: sellable,
    roomsSold: sold,
    occupancyPct: occupancyPct(sold, sellable),
    roomRevenue,
    adr: adr(roomRevenue, sold),
    revpar: revpar(roomRevenue, sellable),
    collections,
  };

  await writeWithEvents(async (tx, stage, afterCommit) => {
    const audit = existing
      ? await tx.nightAudit.update({ where: { id: existing.id }, data: closing })
      : await tx.nightAudit.create({ data: { hotelId, date: businessDate, startedBy: actor, ...closing } });

    await tx.shiftReport.create({
      data: {
        hotelId,
        nightAuditId: audit.id,
        date: businessDate,
        counts: cash.counts,
        expectedTotal: cash.expectedTotal,
        countedTotal: cash.countedTotal,
        variance: cash.variance,
        note: input.note ?? null,
        handedOverBy: actor,
      },
    });

    await tx.dailyStats.upsert({
      where: { hotelId_day: { hotelId, day: businessDate } },
      create: { hotelId, day: businessDate, ...stats },
      update: { ...stats, closedAt: new Date() },
    });

    await recordAudit(tx, {
      hotelId,
      entity: 'NightAudit',
      entityId: audit.id,
      action: 'UPDATE',
      after: { date: iso, status: 'CLOSED', noShows: state.noShows, roomChargeStays: state.chargeStays, variance: cash.variance },
    });

    await stage('night.audit.closed', {
      hotelId,
      businessDay: iso,
      noShows: state.noShows,
      roomChargeStays: state.chargeStays,
      roomChargeTotal: state.chargeTotal,
    });

    // İş günü ancak kapanış işlendikten sonra ilerlesin.
    afterCommit(() => invalidateBusinessDate(hotelId));
  });
}

/** @param {any} input @param {string} iso */
const closeInput = (input, iso) => ({ businessDay: iso, counts: input.counts ?? [], note: input.note ?? null, waiveNoShowFees: input.waiveNoShowFees ?? false, actor: currentActor() });

/**
 * Günü bu istekte kapatır (testler ve küçük oteller; ekran `requestCloseDay` ile arka plan işini kullanır). Tekrar
 * çağrılamaz: gün kapandıysa hata verir.
 *
 * @param {string} hotelId
 * @param {{ counts?: Array<{ method: string, counted: string }>, note?: string, waiveNoShowFees?: boolean }} input
 * @param {{ now?: Date }} [options]
 */
export async function closeDay(hotelId, input, { now = new Date() } = {}) {
  const { iso } = await assertCanClose(hotelId, now);
  const job = closeInput(input, iso);
  let step = { cursor: null, done: false };
  while (!step.done) step = await closeDayTurn(hotelId, job, step.cursor);
  return { ...(await getClosure(hotelId, iso)), noShowFailures: step.result.noShowFailures };
}

export const CLOSE_JOB = 'night-audit.close';

/**
 * Kapanışı arka plan işi olarak başlatır (gelmeyen ve içerideki çoksa dakikalar sürer; istek zaman aşımına düşmesin).
 * Kapanış IN_PROGRESS işaretlenir; aynı gün için ikinci istek açık işi döndürür.
 *
 * @param {string} hotelId
 * @param {{ counts?: Array<{ method: string, counted: string }>, note?: string, waiveNoShowFees?: boolean }} input
 * @param {{ now?: Date }} [options]
 * @returns {Promise<{ jobId: string, day: string }>}
 */
export async function requestCloseDay(hotelId, input, { now = new Date() } = {}) {
  const { businessDate, iso } = await assertCanClose(hotelId, now);
  const job = closeInput(input, iso);
  return writeWithEvents(async (tx, stage, afterCommit) => {
    const existing = await tx.nightAudit.findFirst({ where: { hotelId, date: businessDate, deletedAt: null }, select: { id: true } });
    if (!existing) await tx.nightAudit.create({ data: { hotelId, date: businessDate, status: 'IN_PROGRESS', startedBy: job.actor } });
    const { job: queued } = await enqueueJob(tx, stage, { hotelId, kind: CLOSE_JOB, input: job, dedupeKey: iso }, afterCommit);
    return { jobId: queued.id, day: iso };
  });
}

/* ───────────────────────── Geçmiş / ayrıntı ───────────────────────── */

/**
 * Kapanış geçmişi (sayfalı): kapanmış günler, kasa farkı ve özet göstergeler.
 * @param {string} hotelId @param {{ page?: number, pageSize?: number }} query
 */
export async function listClosures(hotelId, query) {
  const { skip, take } = toSkipTake(query);
  const [rows, total] = await Promise.all([
    prisma.nightAudit.findMany({
      where: { hotelId, status: 'CLOSED', deletedAt: null },
      orderBy: { date: 'desc' },
      skip,
      take,
      include: { shiftReport: true },
    }),
    prisma.nightAudit.count({ where: { hotelId, status: 'CLOSED', deletedAt: null } }),
  ]);

  const days = rows.map((row) => toIsoDay(row.date));
  const stats = await prisma.dailyStats.findMany({ where: { hotelId, day: { in: rows.map((row) => row.date) } } });
  const statByDay = new Map(stats.map((row) => [toIsoDay(row.day), row]));

  return buildPage(
    rows.map((row) => toClosureDto(row, statByDay.get(toIsoDay(row.date)))),
    total,
    query,
  );
}

/**
 * Bir kapanışın ayrıntısı (devir raporu PDF'inin kaynağı).
 * @param {string} hotelId @param {string} iso "YYYY-AA-GG"
 */
export async function getClosure(hotelId, iso) {
  const day = dayStart(iso);
  const [audit, stat] = await Promise.all([
    prisma.nightAudit.findFirst({ where: { hotelId, date: day, deletedAt: null }, include: { shiftReport: true } }),
    prisma.dailyStats.findFirst({ where: { hotelId, day } }),
  ]);
  if (!audit) throw new NotFoundError('Kapanış kaydı bulunamadı');
  return toClosureDto(audit, stat);
}

function toClosureDto(audit, stat) {
  return {
    day: toIsoDay(audit.date),
    status: audit.status,
    startedAt: audit.startedAt?.toISOString() ?? null,
    startedBy: audit.startedBy,
    closedAt: audit.closedAt?.toISOString() ?? null,
    closedBy: audit.closedBy,
    noShowCount: audit.noShowCount,
    roomChargeStays: audit.roomChargeStays,
    roomChargeTotal: toMoneyString(audit.roomChargeTotal),
    notes: audit.notes,
    shift: audit.shiftReport
      ? {
          counts: audit.shiftReport.counts,
          expectedTotal: toMoneyString(audit.shiftReport.expectedTotal),
          countedTotal: toMoneyString(audit.shiftReport.countedTotal),
          variance: toMoneyString(audit.shiftReport.variance),
          note: audit.shiftReport.note,
          handedOverBy: audit.shiftReport.handedOverBy,
        }
      : null,
    stats: stat
      ? {
          currency: stat.currency,
          roomsSellable: stat.roomsSellable,
          roomsSold: stat.roomsSold,
          occupancyPct: toMoneyString(stat.occupancyPct),
          roomRevenue: toMoneyString(stat.roomRevenue),
          adr: toMoneyString(stat.adr),
          revpar: toMoneyString(stat.revpar),
          collections: toMoneyString(stat.collections),
        }
      : null,
  };
}
