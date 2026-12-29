import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { calendarDateInTimeZone, runWithContext, toIsoDay } from '@hotelos/core';
import { ERASED_NAME, RETENTION_KEYS, RETENTION_RULES, resolveRetention, retentionCutoff } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { removeFiles } from '../../lib/file-storage.js';
import { sqlTimestamp } from '../../lib/sql-time.js';
import { writeWithEvents } from '../../lib/write.js';
import {
  clearAuditContent,
  deleteCheckins,
  deleteConversations,
  eraseGuest,
  hasClinicFile,
  hasStayed,
  notBlocked,
  PERSONAL_EVENTS,
  redactGuestRequests,
  redactHouseAccounts,
  redactLeads,
  redactLostItems,
  redactNotifications,
  redactOrders,
  redactSpa,
  redactSurveys,
  redactWaitlist,
  stayedAfter,
} from './erase-guest.js';
import { REDACTED, REDACTED_ADDRESS } from './redact.js';

/**
 * Süresi dolan verinin gecelik silinmesi (KVKK, modül 71).
 *
 * Her grup (`RETENTION_RULES`) bir ya da birkaç adımdır; adım "süresi dolmuş ve henüz silinmemiş" satırların kimliğini veren
 * sorgu ile onları silen işlevden oluşur. Aynı sorgu ekrandaki "bu gece N kayıt silinir" önizlemesini de sayar: gösterilen ile
 * silinen ayrı düşmez. Silinmiş satır sorguya yeniden girmez; yarıda kesilen iş ertesi tur kaldığı yerden sürer.
 */

export const PRIVACY_SYSTEM_ACTOR = 'sistem · KVKK';

/** Bir işlemde silinen satır; misafir kartı onlarca tabloya dokunduğu için küçük. */
const ROW_BATCH = 200;
const GUEST_BATCH = 10;
/** Bir otelin bir turdaki süresi; kalan ertesi tura. */
const HOTEL_BUDGET_MS = 60_000;
/** Aynı oteli iki süreç birden silmesin (süreç çökerse kira bu sürede düşer). */
const LEASE_MS = 10 * 60_000;
const TRANSACTION = Object.freeze({ timeout: 60_000, maxWait: 10_000 });
/** Gecelik iş otelin gününün bu saatinden sonra çalışır (gün sonu bitsin, resepsiyon sakin olsun). */
export const RUN_AFTER_HOUR = 4;

/** Ayrılan personelin adı yerine yazılan. */
const STAFF_FIRST_NAME = 'Silinmiş';
const STAFF_LAST_NAME = 'Personel';

/**
 * @typedef {{ hotelId: string, cut: string, at: Prisma.Sql, today: string, timezone: string }} StepContext
 *   `cut` gün metni (tarih kolonları), `at` o günün otel saatiyle başladığı an (zaman damgası kolonları).
 * @typedef {{ table: string, batch?: number, due: (ctx: StepContext) => Prisma.Sql, erase: (tx: any, ids: string[], ctx: StepContext, files: string[]) => Promise<number> }} Step
 */

/** Tek tablonun satırları. Satırın içeriği silinince denetim izindeki kopyası da silinir. */
const simple = (table, where, erase) => ({
  table,
  due: (ctx) => Prisma.sql`SELECT x."id" FROM ${Prisma.raw(`"${table}"`)} x WHERE x."hotelId" = ${ctx.hotelId} AND ${where(ctx)}`,
  erase: async (tx, rows, ctx, files) => {
    const count = await erase(tx, rows, ctx, files);
    await clearAuditContent(tx, ctx.hotelId, table, rows);
    return count;
  },
});

/** Kontak kişi (şirketi adına görüşülen) iş ilişkisi sürdükçe kalır; işareti kaldırılınca süresi işler. */
const guestStep = (where) => ({
  table: 'Guest',
  batch: GUEST_BATCH,
  due: (ctx) => {
    const guest = Prisma.sql`x."id"`;
    return Prisma.sql`SELECT x."id" FROM "Guest" x
      WHERE x."hotelId" = ${ctx.hotelId} AND x."privacyState" IS DISTINCT FROM 'ERASED' AND NOT x."isContactPerson" AND ${where(guest, ctx)} AND NOT ${hasClinicFile(guest)} AND ${notBlocked(guest)}
        AND NOT EXISTS (SELECT 1 FROM "PrivacyRequest" p WHERE p."guestId" = ${guest} AND p."status" = 'OPEN')`;
  },
  erase: async (tx, guestIds, ctx, files) => {
    let erased = 0;
    for (const guestId of guestIds) {
      const result = await eraseGuest(tx, ctx.hotelId, guestId, { today: ctx.today, timezone: ctx.timezone, onlyFull: true });
      if (!result) continue;
      files.push(...result.files);
      erased += 1;
    }
    return erased;
  },
});

/**
 * Hiç konaklamamış kişinin son hareketi (kart, iptal edilen rezervasyon, konuşma, spa randevusu, fatura). Yurt öğrencisi, tekne sahibi
 * ve devremülk maliki konaklama kaydı olmadan da müşteridir; kartları o ekrandan kapatılana kadar kalır.
 */
const noRecentActivity = (guest, ctx) => Prisma.sql`
  x."updatedAt" < ${ctx.at}
  AND NOT EXISTS (SELECT 1 FROM "Reservation" r WHERE r."guestId" = ${guest} AND r."checkOut" >= ${ctx.at})
  AND NOT EXISTS (SELECT 1 FROM "ReservationGuest" rg JOIN "Reservation" r ON r."id" = rg."reservationId" WHERE rg."guestId" = ${guest} AND r."checkOut" >= ${ctx.at})
  AND NOT EXISTS (SELECT 1 FROM "Conversation" c WHERE c."hotelId" = ${ctx.hotelId} AND c."guestId" = ${guest} AND c."lastMessageAt" >= ${ctx.at})
  AND NOT EXISTS (SELECT 1 FROM "SpaAppointment" s WHERE s."hotelId" = ${ctx.hotelId} AND s."guestId" = ${guest} AND s."startsAt" >= ${ctx.at})
  AND NOT EXISTS (SELECT 1 FROM "Invoice" i WHERE i."guestId" = ${guest} AND i."issueDate" >= ${ctx.cut}::date)
  AND NOT EXISTS (SELECT 1 FROM "HouseAccount" h WHERE h."guestId" = ${guest} AND h."updatedAt" >= ${ctx.at})
  AND NOT EXISTS (SELECT 1 FROM "DormStudent" d WHERE d."guestId" = ${guest} AND d."deletedAt" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "MarinaBoat" b WHERE b."ownerGuestId" = ${guest} AND b."deletedAt" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "TimeshareOwner" o WHERE o."guestId" = ${guest})`;

/** @type {Readonly<Record<string, readonly Step[]>>} */
export const RETENTION_STEPS = Object.freeze({
  GUEST_CARD: [guestStep((guest, ctx) => Prisma.sql`${hasStayed(guest)} AND NOT ${stayedAfter(guest, ctx.at)}`)],
  PROSPECT: [
    guestStep((guest, ctx) => Prisma.sql`NOT ${hasStayed(guest)} AND ${noRecentActivity(guest, ctx)}`),
    simple('Lead', (ctx) => Prisma.sql`x."updatedAt" < ${ctx.at} AND x."name" <> ${ERASED_NAME}`, async (tx, rows, ctx) => {
      const ofLead = { where: { leadId: { in: rows } }, select: { id: true } };
      await clearAuditContent(tx, ctx.hotelId, 'CallLog', (await tx.callLog.findMany(ofLead)).map((row) => row.id));
      await clearAuditContent(tx, ctx.hotelId, 'Quote', (await tx.quote.findMany(ofLead)).map((row) => row.id));
      return redactLeads(tx, rows);
    }),
    simple('WaitlistEntry', (ctx) => Prisma.sql`x."checkOut" < ${ctx.at} AND x."updatedAt" < ${ctx.at} AND (x."firstName" || ' ' || x."lastName") <> ${ERASED_NAME}`, redactWaitlist),
  ],
  MESSAGES: [
    simple('Conversation', (ctx) => Prisma.sql`x."lastMessageAt" < ${ctx.at}`, deleteConversations),
    simple('Notification', (ctx) => Prisma.sql`x."createdAt" < ${ctx.at} AND x."recipient" <> ${REDACTED}`, redactNotifications),
    simple('GuestRequest', (ctx) => Prisma.sql`x."status" IN ('DONE', 'CANCELLED') AND x."updatedAt" < ${ctx.at} AND x."title" <> ${REDACTED}`, redactGuestRequests),
    simple(
      'EventLog',
      (ctx) => Prisma.sql`x."name" IN (${Prisma.join([...PERSONAL_EVENTS])}) AND x."occurredAt" < ${ctx.at} AND x."publishedAt" IS NOT NULL AND NOT (x."payload" ? 'erased')`,
      async (tx, eventIds, ctx) => (await tx.eventLog.updateMany({ where: { id: { in: eventIds } }, data: { payload: { hotelId: ctx.hotelId, erased: true } } })).count,
    ),
  ],
  CHECKIN_FORM: [
    simple(
      'OnlineCheckin',
      (ctx) => Prisma.sql`x."arrivalDate" < ${ctx.cut}::date AND NOT EXISTS (SELECT 1 FROM "Reservation" r WHERE r."id" = x."reservationId" AND r."status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN'))`,
      (tx, rows, _ctx, files) => deleteCheckins(tx, rows, files),
    ),
  ],
  ORDERS: [
    simple('DeliveryOrder', (ctx) => Prisma.sql`x."createdAt" < ${ctx.at} AND x."status" IN ('DELIVERED', 'CANCELLED') AND x."customerName" <> ${ERASED_NAME}`, (tx, rows) => redactOrders(tx, 'deliveryOrder', rows)),
    simple('OnlineOrder', (ctx) => Prisma.sql`x."createdAt" < ${ctx.at} AND x."status" IN ('RELEASED', 'CANCELLED') AND x."customerName" <> ${ERASED_NAME}`, (tx, rows) => redactOrders(tx, 'onlineOrder', rows)),
    simple(
      'RoomServiceOrder',
      (ctx) => Prisma.sql`x."createdAt" < ${ctx.at} AND x."status" IN ('DELIVERED', 'CANCELLED', 'REJECTED') AND x."guestName" <> ${ERASED_NAME}`,
      async (tx, rows) => (await tx.roomServiceOrder.updateMany({ where: { id: { in: rows } }, data: { guestName: ERASED_NAME, note: null } })).count,
    ),
    simple('SpaAppointment', (ctx) => Prisma.sql`x."startsAt" < ${ctx.at} AND x."status" IN ('COMPLETED', 'CANCELLED', 'NO_SHOW') AND x."balance" = 0 AND x."customerName" <> ${ERASED_NAME}`, redactSpa),
    // Kapatılmış kişi hesabı (otelde kalmayan müşteri); süren hesap ve şirket hesabı kalır.
    simple(
      'HouseAccount',
      (ctx) => Prisma.sql`x."kind" = 'PERSON' AND NOT x."isActive" AND x."updatedAt" < ${ctx.at} AND x."name" <> ${ERASED_NAME}
        AND NOT EXISTS (SELECT 1 FROM "Folio" f WHERE f."houseAccountId" = x."id" AND f."deletedAt" IS NULL AND f."balance" <> 0)`,
      async (tx, rows, ctx) => {
        await clearAuditContent(tx, ctx.hotelId, 'HouseAccount', rows, ['name']);
        return redactHouseAccounts(tx, rows);
      },
    ),
  ],
  FEEDBACK: [
    simple('SurveyResponse', (ctx) => Prisma.sql`x."submittedAt" < ${ctx.at} AND x."searchText" <> ''`, redactSurveys),
    simple(
      'Review',
      (ctx) => Prisma.sql`x."reviewedAt" < ${ctx.cut}::date AND (x."authorName" IS NOT NULL OR x."text" IS NOT NULL)`,
      async (tx, rows) => {
        await tx.review.updateMany({ where: { id: { in: rows }, replyText: { not: null } }, data: { replyText: REDACTED } });
        return (await tx.review.updateMany({ where: { id: { in: rows } }, data: { authorName: null, title: null, text: null, url: null, existingReply: null, suggestedReply: null, aiSummary: null } })).count;
      },
    ),
  ],
  LOST_ITEM: [
    simple(
      'LostItem',
      (ctx) => Prisma.sql`x."closedAt" < ${ctx.at} AND (x."receiverName" <> ${ERASED_NAME} OR x."shippingAddress" <> ${REDACTED_ADDRESS}
        OR x."returnNote" IS NOT NULL OR x."photosPurgedAt" IS NULL OR EXISTS (SELECT 1 FROM "LostItemNote" n WHERE n."itemId" = x."id"))`,
      (tx, rows, _ctx, files) => redactLostItems(tx, rows, files),
    ),
  ],
  CHANNEL: [
    simple(
      'ChannelBooking',
      (ctx) => Prisma.sql`COALESCE(x."checkOut", x."createdAt"::date) < ${ctx.cut}::date AND x."state" <> 'PENDING' AND (x."guestName" IS NOT NULL
        OR EXISTS (SELECT 1 FROM "ChannelBookingRevision" v WHERE v."bookingId" = x."id" AND v."processedAt" IS NOT NULL AND v."payload" <> '{}'::jsonb))`,
      async (tx, rows) => {
        await tx.channelBookingRevision.updateMany({ where: { bookingId: { in: rows }, processedAt: { not: null } }, data: { payload: {} } });
        return (await tx.channelBooking.updateMany({ where: { id: { in: rows } }, data: { guestName: null } })).count;
      },
    ),
  ],
  STAFF: [
    simple('Employee', (ctx) => Prisma.sql`x."status" = 'TERMINATED' AND x."terminationDate" < ${ctx.cut}::date AND x."lastName" <> ${STAFF_LAST_NAME}`, async (tx, rows, ctx, files) => {
      const inEmployee = { employeeId: { in: rows } };
      const documents = await tx.employeeDocument.findMany({ where: { ...inEmployee, fileKey: { not: null } }, select: { fileKey: true } });
      files.push(...documents.map((row) => row.fileKey));
      await tx.employeeDocument.deleteMany({ where: inEmployee });
      await tx.payrollEntry.updateMany({ where: inEmployee, data: { employeeName: `${STAFF_FIRST_NAME} ${STAFF_LAST_NAME}`, iban: null } });
      await tx.ledgerAccount.updateMany({ where: inEmployee, data: { name: `${STAFF_FIRST_NAME} ${STAFF_LAST_NAME}`, contactName: null, phone: null, email: null, address: null, taxNumber: null, notes: null } });
      await tx.auditLog.updateMany({ where: { hotelId: ctx.hotelId, entity: 'Employee', entityId: { in: rows } }, data: { before: Prisma.DbNull, after: { erased: true } } });
      return (
        await tx.employee.updateMany({
          where: { id: { in: rows } },
          data: { firstName: STAFF_FIRST_NAME, lastName: STAFF_LAST_NAME, nationalId: '', birthDate: null, phone: null, email: null, address: null, iban: null, disabilityDegree: null, notes: null },
        })
      ).count;
    }),
  ],
  REQUESTS: [
    simple(
      'PrivacyRequest',
      (ctx) => Prisma.sql`x."status" <> 'OPEN' AND x."answeredAt" < ${ctx.at} AND x."name" <> ${REDACTED}`,
      async (tx, rows) => {
        await tx.privacyRequest.updateMany({ where: { id: { in: rows }, answer: { not: null } }, data: { answer: REDACTED } });
        return (await tx.privacyRequest.updateMany({ where: { id: { in: rows } }, data: { name: REDACTED, contact: REDACTED, message: REDACTED, verifyNote: null, guestId: null } })).count;
      },
    ),
  ],
});

/** @param {string} hotelId @param {keyof typeof RETENTION_RULES} key @param {number} months @param {{ today: string, timezone: string }} context @returns {StepContext} */
function stepContext(hotelId, key, months, { today, timezone }) {
  const cut = retentionCutoff(key, months, today);
  return { hotelId, cut, at: Prisma.sql`((${cut}::text::timestamp AT TIME ZONE ${timezone}::text) AT TIME ZONE 'UTC')`, today, timezone };
}

/** Otelin günü ve saat dilimi. @param {any} client @param {string} hotelId @param {Date} [now] */
export async function hotelClock(client, hotelId, now = new Date()) {
  const { timezone } = await client.hotel.findUniqueOrThrow({ where: { id: hotelId }, select: { timezone: true } });
  return { timezone, today: toIsoDay(calendarDateInTimeZone(timezone, now)) };
}

/**
 * Önizleme: bu sürelerle şimdi silinecek kayıtlar.
 * @param {string} hotelId @param {Record<string, number>} retention @param {{ today: string, timezone: string }} context
 * @returns {Promise<Record<string, { cutoff: string, records: number }>>}
 */
export async function countDue(hotelId, retention, context) {
  const result = {};
  // Sırayla: on küsur sayım aynı anda çalışıp bağlantı havuzunu resepsiyondan almasın.
  for (const key of RETENTION_KEYS) {
    const ctx = stepContext(hotelId, key, retention[key], context);
    let records = 0;
    for (const step of RETENTION_STEPS[key]) {
      const [row] = await prisma.$queryRaw`SELECT count(*)::int AS "count" FROM (${step.due(ctx)}) due`;
      records += row.count;
    }
    result[key] = { cutoff: ctx.cut, records };
  }
  return result;
}

/**
 * Bir grubun süresi dolanlarını siler ve tutanağını yazar. Her paket kendi işleminde; tutanak satırı grubun sonunda.
 * @returns {Promise<{ records: number, finished: boolean }>}
 */
async function eraseCategory(key, months, context, hotelId, deadline, logger) {
  const ctx = stepContext(hotelId, key, months, context);
  const details = {};
  let finished = true;
  for (const step of RETENTION_STEPS[key]) {
    const size = step.batch ?? ROW_BATCH;
    // Silinemeyip atlanan satır (o sırada işi açılmış misafir) aynı turda yeniden gelmesin: kimlik sırasıyla ilerlenir.
    for (let last = ''; ; ) {
      if (Date.now() > deadline) {
        finished = false;
        break;
      }
      const files = [];
      const { rows, count } = await writeWithEvents(async (tx) => {
        files.length = 0;
        const due = await tx.$queryRaw`SELECT due."id" FROM (${step.due(ctx)}) due WHERE due."id" > ${last} ORDER BY due."id" LIMIT ${size}`;
        const dueIds = due.map((row) => row.id);
        return { rows: dueIds, count: dueIds.length ? await step.erase(tx, dueIds, ctx, files) : 0 };
      }, TRANSACTION);
      if (files.length) {
        const failed = await removeFiles(files);
        if (failed.length) logger.warn?.({ hotelId, key, failed: failed.length }, 'Silinen kaydın dosyası diskten silinemedi');
      }
      if (count) details[step.table] = (details[step.table] ?? 0) + count;
      if (rows.length < size) break;
      last = rows.at(-1);
    }
    if (!finished) break;
  }
  const records = Object.values(details).reduce((sum, count) => sum + count, 0);
  if (records > 0) {
    await prisma.dataErasureRecord.create({
      data: {
        hotelId,
        trigger: 'SCHEDULE',
        category: key,
        action: RETENTION_RULES[key].action,
        cutoff: new Date(`${ctx.cut}T00:00:00.000Z`),
        runOn: new Date(`${context.today}T00:00:00.000Z`),
        records,
        details,
        performedBy: PRIVACY_SYSTEM_ACTOR,
      },
    });
  }
  return { records, finished };
}

/**
 * Bir otelin süresi dolan verisi. Otomatik silme kapalıysa ya da başka süreç üstlendiyse hiçbir şey yapmaz.
 * @param {string} hotelId @param {{ now?: Date, logger?: any, budgetMs?: number }} [options]
 * @returns {Promise<{ records: number, finished: boolean } | null>}
 */
export async function runRetention(hotelId, { now = new Date(), logger = console, budgetMs = HOTEL_BUDGET_MS } = {}) {
  const context = await hotelClock(prisma, hotelId, now);
  // Ham SQL: `updatedAt` ekrandaki kural formunun sürüm damgasıdır, gecelik iş onu bayatlatmamalı.
  const [policy] = await prisma.$queryRaw`
    UPDATE "HotelPrivacyPolicy" SET "runLeaseUntil" = ${sqlTimestamp(new Date(now.getTime() + LEASE_MS))}
    WHERE "hotelId" = ${hotelId} AND "autoErase" AND ("lastRunOn" IS NULL OR "lastRunOn" < ${context.today}::date)
      AND ("runLeaseUntil" IS NULL OR "runLeaseUntil" < ${sqlTimestamp(now)})
    RETURNING "retention"`;
  if (!policy) return null;

  const retention = resolveRetention(policy.retention);
  const deadline = Date.now() + budgetMs;
  let records = 0;
  // Hata ile kesilen tur bitmiş sayılmaz: sonraki uyanışta kaldığı yerden sürer.
  let finished = false;
  try {
    let complete = true;
    for (const key of RETENTION_KEYS) {
      const result = await eraseCategory(key, retention[key], context, hotelId, deadline, logger);
      records += result.records;
      complete = result.finished;
      if (!complete) break;
    }
    finished = complete;
  } finally {
    await prisma.$executeRaw`UPDATE "HotelPrivacyPolicy" SET "runLeaseUntil" = NULL, "lastRunOn" = CASE WHEN ${finished} THEN ${context.today}::date ELSE "lastRunOn" END WHERE "hotelId" = ${hotelId}`;
  }
  return { records, finished };
}

/** Otelin saatiyle gece işi zamanı gelen oteller. @param {Date} [now] */
export async function runDueHotels(logger = console, now = new Date()) {
  const hotels = await prisma.$queryRaw`
    SELECT p."hotelId" FROM "HotelPrivacyPolicy" p JOIN "Hotel" h ON h."id" = p."hotelId"
    WHERE p."autoErase" AND (p."runLeaseUntil" IS NULL OR p."runLeaseUntil" < ${sqlTimestamp(now)})
      AND (p."lastRunOn" IS NULL OR p."lastRunOn" < ((${sqlTimestamp(now)} AT TIME ZONE 'UTC') AT TIME ZONE h."timezone")::date)
      AND extract(hour FROM ((${sqlTimestamp(now)} AT TIME ZONE 'UTC') AT TIME ZONE h."timezone")) >= ${RUN_AFTER_HOUR}::int
    ORDER BY p."lastRunOn" NULLS FIRST, p."hotelId"`;
  let records = 0;
  for (const { hotelId } of hotels) {
    try {
      const result = await runWithContext({ correlationId: randomUUID(), actor: PRIVACY_SYSTEM_ACTOR }, () => runRetention(hotelId, { logger, now }));
      records += result?.records ?? 0;
    } catch (error) {
      logger.error?.({ err: error, hotelId }, 'Süresi dolan kişisel veriler silinemedi');
    }
  }
  return records;
}
