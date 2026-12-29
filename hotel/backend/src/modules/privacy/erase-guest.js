import { Prisma } from '@prisma/client';
import { calendarDateInTimeZone, toIsoDay } from '@hotelos/core';
import { ERASED_FIRST_NAME, ERASED_LAST_NAME, ERASED_NAME, ERASE_BLOCKERS, RETENTION_RULES, retentionLastDay } from '@hotelos/hotel-contracts';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { documentKeys } from '../guest-portal/documents.js';
import { photoKeys } from '../lost-items/rules.js';
import { personTokens, phoneTail, REDACTED, REDACTED_ADDRESS, REDACTED_PHONE, redactJson } from './redact.js';

/**
 * Bir misafirin verisini silme (KVKK, modül 71). İki kapsam:
 *
 * - `LIMITED` — konaklama kaydının yasal süresi (5 takvim yılı) sürüyor ya da klinik dosyası var: iletişim, mesajlar, notlar,
 *   tercihler, fotoğraflar, yorumlar, pazarlama ve sadakat silinir; ad, kimlik ve konaklama tarihleri kalır.
 * - `FULL` — tutma sebebi kalmadı (ya da hiç konaklamadı): kişi bütün tablolarda "Silinmiş Misafir" olur. Rezervasyon, gece ve
 *   tutar satırları kalır; raporlar değişmez.
 *
 * Fatura kaydı (10 yıl) iki kapsamda da kalır. Dosyalar (fotoğraf, imza) işlem commit olduktan sonra diskten silinir.
 */

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/** Kaydı baştan sona kişisel olan denetim satırları: içerik gider, kim / ne zaman / hangi alan kalır. */
const PERSONAL_AUDIT_ENTITIES = Object.freeze(['Guest', 'GuestNote', 'GuestPreference', 'Lead', 'CallLog', 'WaitlistEntry', 'OnlineCheckin', 'Conversation', 'DormStudent', 'DormGuardian']);
/** Yalnız bu alanları kişisel olan denetim satırları: alan gider, işin kendisi (tutar, durum) kalır. */
const PERSONAL_AUDIT_KEYS = Object.freeze({
  Reservation: Object.freeze(['notes', 'alert', 'vehiclePlate']),
  Quote: Object.freeze(['notes']),
  Notification: Object.freeze(['recipient', 'recipientName']),
  GuestRequest: Object.freeze(['title', 'description', 'resolutionNote']),
  SpaAppointment: Object.freeze(['customer', 'note']),
  DeliveryOrder: Object.freeze(['customer']),
  HouseAccount: Object.freeze(['phone', 'email', 'note']),
});
const AUDIT_BATCH = 500;
/** Kişisel metin taşıyan olaylar (katalogda ad / iletişim alanı olanlar). */
export const PERSONAL_EVENTS = Object.freeze(['reservation.requested', 'guest.message.reply']);

const ids = (rows) => rows.map((row) => row.id);

/** Misafirin konaklaması: rezervasyon sahibi ya da refakatçi. @param {Prisma.Sql} guest @param {Prisma.Sql} condition `r` rezervasyon */
const stayExists = (guest, condition) => Prisma.sql`(
  EXISTS (SELECT 1 FROM "Reservation" r WHERE r."guestId" = ${guest} AND r."deletedAt" IS NULL AND ${condition})
  OR EXISTS (SELECT 1 FROM "ReservationGuest" rg JOIN "Reservation" r ON r."id" = rg."reservationId"
             WHERE rg."guestId" = ${guest} AND rg."deletedAt" IS NULL AND r."deletedAt" IS NULL AND ${condition}))`;

/** Gerçekten konaklamış (çıkış yapmış). @param {Prisma.Sql} guest */
export const hasStayed = (guest) => stayExists(guest, Prisma.sql`r."status" = 'CHECKED_OUT'`);
/** Bu andan sonra çıkış yapmış. @param {Prisma.Sql} guest @param {Prisma.Sql} at */
export const stayedAfter = (guest, at) => stayExists(guest, Prisma.sql`r."status" = 'CHECKED_OUT' AND r."checkOut" >= ${at}`);
/** Silinmemiş klinik dosyası: kimlik o dosyanın parçası. @param {Prisma.Sql} guest */
export const hasClinicFile = (guest) => Prisma.sql`EXISTS (SELECT 1 FROM "ClinicPatient" c WHERE c."guestId" = ${guest} AND c."purgedAt" IS NULL)`;

/**
 * Silmeden önce bitirilmesi gereken işler (`ERASE_BLOCKERS`), tek misafir ve toplu tarama için aynı koşullar.
 * @param {Prisma.Sql} guest misafir kimliği ifadesi
 * @returns {Record<string, Prisma.Sql>}
 */
function blockerConditions(guest) {
  return {
    STAY: stayExists(guest, Prisma.sql`r."status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN')`),
    BALANCE: Prisma.sql`(
      EXISTS (SELECT 1 FROM "Folio" f LEFT JOIN "Reservation" r ON r."id" = f."reservationId"
              WHERE (f."guestId" = ${guest} OR r."guestId" = ${guest}) AND f."deletedAt" IS NULL AND f."status" <> 'TRANSFERRED' AND f."balance" <> 0)
      OR EXISTS (SELECT 1 FROM "SpaAppointment" s WHERE s."guestId" = ${guest} AND (s."balance" <> 0 OR s."status" IN ('BOOKED', 'WAITLISTED'))))`,
    KBS: Prisma.sql`EXISTS (SELECT 1 FROM "KbsNotification" k WHERE k."guestId" = ${guest} AND k."state" IN ('PENDING', 'SENDING', 'FAILED'))`,
    INVOICE: Prisma.sql`EXISTS (SELECT 1 FROM "Invoice" i WHERE i."guestId" = ${guest} AND (i."status" IN ('DRAFT', 'CANCEL_PENDING') OR i."edocState" IN ('QUEUED', 'SENDING', 'SENT', 'FAILED')))`,
    LOST_ITEM: Prisma.sql`EXISTS (SELECT 1 FROM "LostItem" l WHERE l."guestId" = ${guest} AND l."deletedAt" IS NULL AND l."status" IN ('STORED', 'MATCHED'))`,
    // Şirketin hesabı engel değildir: kişi orada yalnız görüşülen kişidir, bağı ve iletişimi silinir.
    HOUSE_ACCOUNT: Prisma.sql`EXISTS (SELECT 1 FROM "HouseAccount" h WHERE h."guestId" = ${guest} AND h."kind" = 'PERSON' AND h."isActive" AND h."deletedAt" IS NULL)`,
    OWNERSHIP: Prisma.sql`EXISTS (
      SELECT 1 FROM "TimeshareOwner" o JOIN "LedgerAccount" a ON a."id" = o."ledgerAccountId"
      WHERE o."guestId" = ${guest} AND (a."balance" <> 0 OR EXISTS (
        SELECT 1 FROM "TimeshareShare" h WHERE h."ownerId" = o."id" AND (h."endYear" IS NULL OR h."endYear" >= extract(year FROM now())))))`,
  };
}

/** Toplu taramada: engeli olmayan. @param {Prisma.Sql} guest */
export function notBlocked(guest) {
  const conditions = blockerConditions(guest);
  return Prisma.sql`NOT (${Prisma.join(ERASE_BLOCKERS.map((key) => conditions[key]), ' OR ')})`;
}

/** @param {any} client @param {string} guestId @returns {Promise<string[]>} */
async function findBlockers(client, guestId) {
  const conditions = blockerConditions(Prisma.sql`${guestId}`);
  const [row] = await client.$queryRaw`SELECT ${Prisma.join(ERASE_BLOCKERS.map((key) => Prisma.sql`${conditions[key]} AS ${Prisma.raw(`"${key}"`)}`))}`;
  return ERASE_BLOCKERS.filter((key) => row[key]);
}

/**
 * Engelin hangi kayıttan geldiği: pencere doğrudan oraya bağlantı verir, personel aramaz. Bulunamayan engelin (spa, devre mülk,
 * refakatçi konaklaması) bağlantısı olmaz. BALANCE ve STAY rezervasyonun, diğerleri kaydın kendi kimliğidir.
 *
 * @param {any} client @param {string} hotelId @param {string} guestId @param {string[]} blockers
 * @returns {Promise<Record<string, string>>}
 */
async function blockerRefs(client, hotelId, guestId, blockers) {
  const select = { id: true };
  const oldest = { createdAt: 'asc' };
  const find = {
    STAY: () => client.reservation.findFirst({ where: { hotelId, guestId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } }, orderBy: { checkIn: 'asc' }, select }),
    BALANCE: () =>
      client.folio
        .findFirst({ where: { hotelId, deletedAt: null, status: { not: 'TRANSFERRED' }, balance: { not: 0 }, OR: [{ guestId }, { reservation: { guestId } }] }, orderBy: oldest, select: { reservationId: true } })
        .then((folio) => (folio?.reservationId ? { id: folio.reservationId } : null)),
    KBS: () => client.kbsNotification.findFirst({ where: { hotelId, guestId, state: { in: ['PENDING', 'SENDING', 'FAILED'] } }, orderBy: oldest, select }),
    INVOICE: () =>
      client.invoice.findFirst({ where: { hotelId, guestId, OR: [{ status: { in: ['DRAFT', 'CANCEL_PENDING'] } }, { edocState: { in: ['QUEUED', 'SENDING', 'SENT', 'FAILED'] } }] }, orderBy: oldest, select }),
    LOST_ITEM: () => client.lostItem.findFirst({ where: { hotelId, guestId, deletedAt: null, status: { in: ['STORED', 'MATCHED'] } }, orderBy: oldest, select }),
    HOUSE_ACCOUNT: () => client.houseAccount.findFirst({ where: { hotelId, guestId, kind: 'PERSON', isActive: true, deletedAt: null }, orderBy: oldest, select }),
  };
  const rows = await Promise.all(blockers.map(async (key) => [key, (await find[key]?.())?.id]));
  return Object.fromEntries(rows.filter(([, id]) => id));
}

/**
 * Silmenin kapsamı: en son konaklamanın yasal süresi doldu mu, klinik dosyası var mı. Başvuruda otelin seçtiği süre değil YASAL
 * alt sınır geçerlidir (otel "10 yıl tutayım" demişse kişi 5 yıl sonra sildirebilir).
 *
 * @param {any} client @param {string} guestId @param {{ today: string, timezone: string }} context
 * @returns {Promise<{ level: 'LIMITED' | 'FULL', lastStayOn: string | null, keepUntil: string | null, clinic: boolean }>}
 */
async function eraseScope(client, guestId, { today, timezone }) {
  const [row] = await client.$queryRaw`
    SELECT ${hasClinicFile(Prisma.sql`${guestId}`)} AS "clinic",
           (SELECT max(r."checkOut") FROM "Reservation" r
             WHERE r."status" = 'CHECKED_OUT' AND r."deletedAt" IS NULL
               AND (r."guestId" = ${guestId} OR r."id" IN (SELECT rg."reservationId" FROM "ReservationGuest" rg WHERE rg."guestId" = ${guestId} AND rg."deletedAt" IS NULL))) AS "lastStay"`;
  const lastStayOn = row.lastStay ? toIsoDay(calendarDateInTimeZone(timezone, row.lastStay)) : null;
  const keepUntil = lastStayOn ? retentionLastDay('GUEST_CARD', RETENTION_RULES.GUEST_CARD.min, lastStayOn) : null;
  const held = keepUntil !== null && today <= keepUntil;
  return { level: held || row.clinic ? 'LIMITED' : 'FULL', lastStayOn, keepUntil: held ? keepUntil : null, clinic: row.clinic };
}

/** Kişinin bütün numaraları ve e-postaları: asıl olanlar ve karttaki ekler. @param {any} guest @param {Array<{ kind: string, value: string }>} contacts */
function contactKeys(guest, contacts) {
  const values = (kind, main) => [main, ...contacts.filter((row) => row.kind === kind).map((row) => row.value)].map((value) => value?.trim()).filter(Boolean);
  const phones = values('PHONE', guest.phone);
  const emails = values('EMAIL', guest.email);
  return { phones, emails, tails: [...new Set(phones.map(phoneTail).filter(Boolean))], lowerEmails: [...new Set(emails.map((value) => value.toLowerCase()))] };
}

/** @param {any} client @param {string} hotelId @param {string} guestId */
const guestContacts = (client, hotelId, guestId) => client.guestContact.findMany({ where: { hotelId, guestId }, select: { kind: true, value: true } });

/**
 * Misafire ait kayıtların kimlikleri. Telefon ve e-posta, karta bağlanmamış talep / bekleme / paket siparişini de bulur.
 * @param {any} client @param {string} hotelId @param {any} guest @param {ReturnType<typeof contactKeys>} keys
 */
async function collect(client, hotelId, guest, { tails, lowerEmails }) {
  const guestId = guest.id;
  const samePhone = (column) => (tails.length ? Prisma.sql`right(regexp_replace(COALESCE(${column}, ''), '[^0-9]', '', 'g'), 10) IN (${Prisma.join(tails)})` : Prisma.sql`FALSE`);
  const sameEmail = lowerEmails.length ? Prisma.sql`lower(x."email") IN (${Prisma.join(lowerEmails)})` : Prisma.sql`FALSE`;
  const phoneColumn = Prisma.sql`x."phone"`;

  const [stays, companionOf] = await Promise.all([
    client.reservation.findMany({ where: { hotelId, guestId }, select: { id: true, channelBookingId: true, status: true } }),
    client.reservationGuest.findMany({ where: { hotelId, guestId, reservation: { guestId: { not: guestId } } }, select: { reservationId: true } }),
  ]);
  const stayIds = ids(stays);
  const mine = { hotelId, OR: [{ guestId }, { reservationId: { in: stayIds } }] };
  const raw = (query) => client.$queryRaw(query).then(ids);
  return {
    stayIds,
    companionStayIds: companionOf.map((row) => row.reservationId),
    channelBookingIds: [...new Set(stays.map((row) => row.channelBookingId).filter(Boolean))],
    folioIds: ids(await client.folio.findMany({ where: { hotelId, OR: [{ guestId }, { reservationId: { in: stayIds } }] }, select: { id: true } })),
    conversationIds: ids(await client.conversation.findMany({ where: mine, select: { id: true } })),
    notificationIds: ids(await client.notification.findMany({ where: mine, select: { id: true } })),
    requestIds: ids(await client.guestRequest.findMany({ where: mine, select: { id: true } })),
    surveyIds: ids(await client.surveyResponse.findMany({ where: { hotelId, guestId }, select: { id: true } })),
    spaIds: ids(await client.spaAppointment.findMany({ where: { hotelId, guestId }, select: { id: true } })),
    kbsIds: ids(await client.kbsNotification.findMany({ where: { hotelId, guestId }, select: { id: true } })),
    lostItemIds: ids(await client.lostItem.findMany({ where: { hotelId, guestId, closedAt: { not: null } }, select: { id: true } })),
    checkinIds: ids(await client.onlineCheckin.findMany({ where: { hotelId, reservationId: { in: stayIds } }, select: { id: true } })),
    leadIds: await raw(Prisma.sql`SELECT x."id" FROM "Lead" x WHERE x."hotelId" = ${hotelId} AND (x."guestId" = ${guestId} OR ${samePhone(phoneColumn)} OR ${sameEmail})`),
    waitlistIds: await raw(Prisma.sql`SELECT x."id" FROM "WaitlistEntry" x WHERE x."hotelId" = ${hotelId} AND (x."guestId" = ${guestId} OR ${samePhone(phoneColumn)} OR ${sameEmail})`),
    deliveryIds: tails.length ? await raw(Prisma.sql`SELECT x."id" FROM "DeliveryOrder" x WHERE x."hotelId" = ${hotelId} AND x."status" IN ('DELIVERED', 'CANCELLED') AND ${samePhone(phoneColumn)}`) : [],
    onlineOrderIds: tails.length ? await raw(Prisma.sql`SELECT x."id" FROM "OnlineOrder" x WHERE x."hotelId" = ${hotelId} AND x."status" IN ('RELEASED', 'CANCELLED') AND ${samePhone(phoneColumn)}`) : [],
    // Kapatılmış kişi hesabı; süren hesap silmeye engeldir (`HOUSE_ACCOUNT`).
    houseAccountIds: await raw(Prisma.sql`SELECT x."id" FROM "HouseAccount" x WHERE x."hotelId" = ${hotelId} AND x."kind" = 'PERSON' AND NOT x."isActive" AND (x."guestId" = ${guestId} OR ${samePhone(phoneColumn)} OR ${sameEmail})`),
    // Şirket hesabında görüşülen kişi: hesap şirketindir, yalnız kişinin izi silinir.
    companyAccountIds: await raw(Prisma.sql`SELECT x."id" FROM "HouseAccount" x WHERE x."hotelId" = ${hotelId} AND x."kind" <> 'PERSON' AND (x."guestId" = ${guestId} OR ${samePhone(phoneColumn)} OR ${sameEmail})`),
  };
}

/** Birleştirilmiş (kaynak) kartlar: kaydı hedefe taşınmış ama adı, telefonu kartta kalmıştır. @param {any} client @param {string} hotelId @param {string} guestId */
async function mergedCardIds(client, hotelId, guestId) {
  const rows = await client.$queryRaw`
    SELECT DISTINCT a."after"->>'mergedFrom' AS "id" FROM "AuditLog" a
    WHERE a."hotelId" = ${hotelId} AND a."entity" = 'Guest' AND a."entityId" = ${guestId} AND a."after"->>'mergedFrom' IS NOT NULL`;
  return ids(rows);
}

/** Aynı kişi olabilecek başka kartlar (telefon, e-posta ya da belge numarası aynı): personel onları ayrıca silmeli. */
async function similarCards(client, hotelId, guest, { tails, lowerEmails }) {
  const phoneTails = tails.length ? tails : ['-'];
  const emails = lowerEmails.length ? lowerEmails : ['-'];
  const rows = await client.$queryRaw`
    SELECT g."id", g."firstName", g."lastName" FROM "Guest" g
    WHERE g."hotelId" = ${hotelId} AND g."id" <> ${guest.id} AND g."deletedAt" IS NULL AND g."privacyState" IS NULL
      AND (g."idNumber" = ${guest.idNumber ?? ''} OR lower(g."email") IN (${Prisma.join(emails)})
        OR right(regexp_replace(COALESCE(g."phone", ''), '[^0-9]', '', 'g'), 10) IN (${Prisma.join(phoneTails)})
        OR EXISTS (SELECT 1 FROM "GuestContact" c WHERE c."guestId" = g."id" AND (lower(c."value") IN (${Prisma.join(emails)}) OR (c."kind" = 'PHONE' AND right(regexp_replace(c."value", '[^0-9]', '', 'g'), 10) IN (${Prisma.join(phoneTails)})))))
    ORDER BY g."createdAt" LIMIT 10`;
  return rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}` }));
}

/**
 * Silmeden önceki tablo: kapsam, engeller, ne silinecek, ne kalacak, başka kart var mı, veri kimlere gitti.
 * @param {any} client @param {string} hotelId @param {string} guestId @param {{ today: string, timezone: string }} context
 */
export async function previewGuestErasure(client, hotelId, guestId, context) {
  const guest = await client.guest.findFirst({ where: { id: guestId, hotelId } });
  if (!guest) throw new NotFoundError('Misafir bulunamadı');
  if (guest.privacyState === 'ERASED') return { state: 'ERASED', level: 'FULL', blockers: [], erased: [], kept: [], similar: [], sharedWith: [] };

  const contacts = await guestContacts(client, hotelId, guestId);
  const keys = contactKeys(guest, contacts);
  const [scope, blockers, scopeIds, similar] = await Promise.all([
    eraseScope(client, guestId, context),
    findBlockers(client, guestId),
    collect(client, hotelId, guest, keys),
    similarCards(client, hotelId, guest, keys),
  ]);
  const [addresses, alerts, notes, preferences, photos, invoices, loyalty, webhooks] = await Promise.all([
    client.guestAddress.count({ where: { hotelId, guestId } }),
    client.reservationAlert.count({ where: { hotelId, reservationId: { in: scopeIds.stayIds } } }),
    client.guestNote.count({ where: { hotelId, guestId } }),
    client.guestPreference.count({ where: { hotelId, guestId } }),
    client.onlineCheckinDocument.count({ where: { hotelId, reservationId: { in: scopeIds.stayIds }, purgedAt: null } }),
    client.invoice.count({ where: { hotelId, guestId, status: { not: 'DRAFT' } } }),
    client.loyaltyAccount.findUnique({ where: { guestId }, select: { status: true, balance: true } }),
    client.webhookSubscription.count({ where: { hotelId, status: 'ACTIVE' } }),
  ]);
  const items = [
    ['CONTACT', [guest.phone, guest.email].filter(Boolean).length + contacts.length + addresses],
    ['CONVERSATIONS', scopeIds.conversationIds.length],
    ['NOTIFICATIONS', scopeIds.notificationIds.length],
    ['REQUESTS', scopeIds.requestIds.length],
    ['NOTES', notes + preferences + alerts + guest.tags.length + guest.memberships.length + [guest.notes, guest.vipLevel, guest.problemAt].filter(Boolean).length],
    ['PHOTOS', photos],
    ['CHECKIN_FORMS', scopeIds.checkinIds.length],
    ['SURVEYS', scopeIds.surveyIds.length],
    ['SPA', scopeIds.spaIds.length],
    ['ORDERS', scopeIds.deliveryIds.length + scopeIds.onlineOrderIds.length],
    ['HOUSE_ACCOUNTS', scopeIds.houseAccountIds.length],
    ['LEADS', scopeIds.leadIds.length + scopeIds.waitlistIds.length],
    ['LOST_ITEMS', scopeIds.lostItemIds.length],
    ['LOYALTY', loyalty?.status === 'ACTIVE' ? 1 : 0],
    ['IDENTITY', scope.level === 'FULL' ? 1 : 0],
  ];
  const kept = [];
  if (scope.keepUntil) kept.push({ key: 'STAY_RECORD', until: scope.keepUntil });
  if (scope.clinic) kept.push({ key: 'CLINIC_FILE', until: null });
  if (invoices > 0) kept.push({ key: 'INVOICES', count: invoices, until: null });
  return {
    state: guest.privacyState,
    level: scope.level,
    lastStayOn: scope.lastStayOn,
    blockers,
    blockerRefs: await blockerRefs(client, hotelId, guestId, blockers),
    erased: items.filter(([, count]) => count > 0).map(([key, count]) => ({ key, count })),
    loyaltyPoints: loyalty?.status === 'ACTIVE' ? loyalty.balance : 0,
    kept,
    similar,
    // Kanun md. 7 ve Yönetmelik md. 12: aktarılan üçüncü kişiye de bildirilir. Polise bildirim yasal zorunluluktur, geri çekilmez.
    sharedWith: [...(scopeIds.channelBookingIds.length ? ['CHANNEL'] : []), ...(webhooks > 0 ? ['WEBHOOK'] : [])],
  };
}

/**
 * Bir kaydın denetim izindeki kişisel içerik. Kaydın kendisi silinince iz de silinir (gecelik iş ve başvuru aynı kural).
 * @param {Tx} tx @param {string} hotelId @param {string} entity @param {string[]} entityIds @param {string[]} [extraKeys] bu silmede ayrıca giden alanlar
 */
export async function clearAuditContent(tx, hotelId, entity, entityIds, extraKeys = []) {
  if (!entityIds.length) return 0;
  if (PERSONAL_AUDIT_ENTITIES.includes(entity)) {
    return (await tx.auditLog.updateMany({ where: { hotelId, entity, entityId: { in: entityIds } }, data: { before: Prisma.DbNull, after: { erased: true } } })).count;
  }
  const keys = [...(PERSONAL_AUDIT_KEYS[entity] ?? []), ...extraKeys];
  if (!keys.length) return 0;
  const without = (column) => Prisma.sql`CASE WHEN jsonb_typeof(${column}) = 'object' THEN ${column} - ${keys}::text[] ELSE ${column} END`;
  const before = Prisma.sql`"before"`;
  const after = Prisma.sql`"after"`;
  return tx.$executeRaw`
    UPDATE "AuditLog" SET "before" = ${without(before)}, "after" = ${without(after)}
    WHERE "hotelId" = ${hotelId} AND "entity" = ${entity} AND "entityId" IN (${Prisma.join(entityIds)})
      AND ("before" ?| ${keys}::text[] OR "after" ?| ${keys}::text[])`;
}

/** @param {any} value @param {readonly string[]} keys */
const withoutKeys = (value, keys) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) : value);

/** İzdeki metinlerde geçen ad ve iletişim; alanlar durur. @param {Tx} tx @param {string} hotelId @param {string} entity @param {string[]} entityIds @param {string[]} tokens */
async function redactMentions(tx, hotelId, entity, entityIds, tokens) {
  return redactRows(tx, { hotelId, entity, entityId: { in: entityIds } }, (value) => redactJson(value, tokens));
}

/** @param {Tx} tx @param {any} where @param {(value: any) => any} clean */
async function redactRows(tx, where, clean) {
  let changed = 0;
  for (let cursor = null; ; ) {
    const rows = await tx.auditLog.findMany({ where, orderBy: { id: 'asc' }, take: AUDIT_BATCH, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, before: true, after: true } });
    for (const row of rows) {
      const before = clean(row.before);
      const after = clean(row.after);
      if (JSON.stringify([before, after]) === JSON.stringify([row.before, row.after])) continue;
      await tx.auditLog.update({ where: { id: row.id }, data: { before: before ?? undefined, after: after ?? undefined } });
      changed += 1;
    }
    if (rows.length < AUDIT_BATCH) return changed;
    cursor = rows.at(-1).id;
  }
}

/**
 * Denetim kayıtları: baştan sona kişisel olanların içeriği, diğerlerinde kişisel alanlar ile metinde geçen ad ve iletişim silinir.
 * @param {Tx} tx @param {string} hotelId @param {Record<string, string[]>} entities @param {string[]} tokens @param {Record<string, string[]>} extraKeys
 */
async function redactAudit(tx, hotelId, entities, tokens, extraKeys = {}) {
  let changed = 0;
  for (const [entity, entityIds] of Object.entries(entities)) {
    if (!entityIds.length) continue;
    if (PERSONAL_AUDIT_ENTITIES.includes(entity)) {
      changed += await clearAuditContent(tx, hotelId, entity, entityIds);
      continue;
    }
    const keys = [...(PERSONAL_AUDIT_KEYS[entity] ?? []), ...(extraKeys[entity] ?? [])];
    if (!tokens.length && !keys.length) continue;
    changed += await redactRows(tx, { hotelId, entity, entityId: { in: entityIds } }, (value) => redactJson(withoutKeys(value, keys), tokens));
  }
  return changed;
}

/**
 * Personelin gördüğü iş metinlerinde geçen ad ve iletişim: onay, elle yapılacak iş, kat ve teknik servis notu, zil uyarısı.
 * Metnin kalanı durur. @param {Tx} tx @param {string} hotelId @param {{ requestIds: string[], entityIds: string[], alerts: boolean }} scope @param {string[]} tokens
 */
async function redactWork(tx, hotelId, { requestIds, entityIds, alerts }, tokens) {
  if (!tokens.length) return;
  const mentions = (fields) => ({ OR: fields.flatMap((field) => tokens.map((token) => ({ [field]: { contains: token, mode: 'insensitive' } }))) });
  const sources = [
    ['approval', { entityId: { in: entityIds } }, ['summary', 'reason', 'data']],
    ['manualTask', mentions(['title', 'description', 'resolution']), ['title', 'description', 'resolution', 'originalEvent']],
    ['housekeepingTask', { guestRequestId: { in: requestIds } }, ['notes', 'completionNote', 'issueNote']],
    ['maintenanceTicket', { guestRequestId: { in: requestIds } }, ['title', 'description', 'resolutionNote']],
    ...(alerts ? [['staffAlert', mentions(['title', 'body']), ['title', 'body']]] : []),
  ];
  for (const [model, where, fields] of sources) {
    const rows = await tx[model].findMany({ where: { hotelId, ...where }, select: Object.fromEntries(['id', ...fields].map((field) => [field, true])) });
    for (const row of rows) {
      const changed = Object.fromEntries(fields.map((field) => [field, redactJson(row[field], tokens)]).filter(([field, value]) => value !== null && JSON.stringify(value) !== JSON.stringify(row[field])));
      if (Object.keys(changed).length) await tx[model].update({ where: { id: row.id }, data: changed });
    }
  }
}

/** Kişisel olay içeriği: kimlikler kalır, metinler gider. @param {Tx} tx @param {string} hotelId @param {string[]} tokens */
async function redactEvents(tx, hotelId, tokens) {
  const rows = await tx.eventLog.findMany({
    where: { hotelId, name: { in: [...PERSONAL_EVENTS] }, publishedAt: { not: null } },
    select: { id: true, payload: true },
  });
  for (const row of rows) {
    const payload = redactJson(row.payload, tokens);
    if (JSON.stringify(payload) !== JSON.stringify(row.payload)) await tx.eventLog.update({ where: { id: row.id }, data: { payload } });
  }
}

/**
 * Konuşmalar: mesajlar, yapay zekâ durumu ve konuşmanın kendisi silinir; istek kaydı bağlantısız kalır.
 * @param {Tx} tx @param {string[]} conversationIds
 */
export async function deleteConversations(tx, conversationIds) {
  if (!conversationIds.length) return 0;
  const where = { conversationId: { in: conversationIds } };
  await tx.conversationAiState.deleteMany({ where });
  await tx.message.deleteMany({ where });
  const { count } = await tx.conversation.deleteMany({ where: { id: { in: conversationIds } } });
  return count;
}

/** Bildirimler: gönderilmemişse iptal edilir; alıcı ve metin gider, durum ve zaman (istatistik, tekrar gönderme koruması) kalır. */
export async function redactNotifications(tx, notificationIds) {
  if (!notificationIds.length) return 0;
  const where = { id: { in: notificationIds } };
  await tx.notification.updateMany({ where: { ...where, status: { in: ['PENDING', 'SENDING'] } }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'Kişisel veri silindi', nextAttemptAt: null, lockedAt: null } });
  const { count } = await tx.notification.updateMany({ where, data: { recipient: REDACTED, recipientName: null, subject: null, body: REDACTED, params: {}, attachment: Prisma.DbNull } });
  return count;
}

/** @param {Tx} tx @param {string[]} requestIds */
export async function redactGuestRequests(tx, requestIds) {
  if (!requestIds.length) return 0;
  const { count } = await tx.guestRequest.updateMany({ where: { id: { in: requestIds } }, data: { title: REDACTED, description: null, resolutionNote: null } });
  return count;
}

/** @param {Tx} tx @param {string[]} responseIds */
export async function redactSurveys(tx, responseIds) {
  if (!responseIds.length) return 0;
  const inResponse = { responseId: { in: responseIds } };
  await tx.surveyAnswer.updateMany({ where: { ...inResponse, text: { not: null } }, data: { text: null } });
  await tx.surveyFollowUpNote.updateMany({ where: { followUp: inResponse }, data: { text: REDACTED } });
  await tx.surveyFollowUp.updateMany({ where: { ...inResponse, resolution: { not: null } }, data: { resolution: REDACTED } });
  const { count } = await tx.surveyResponse.updateMany({ where: { id: { in: responseIds } }, data: { commentText: null, searchText: '', aiSummary: null } });
  return count;
}

/** @param {Tx} tx @param {string[]} appointmentIds */
export async function redactSpa(tx, appointmentIds) {
  if (!appointmentIds.length) return 0;
  const { count } = await tx.spaAppointment.updateMany({ where: { id: { in: appointmentIds } }, data: { customerName: ERASED_NAME, customerPhone: null, note: null } });
  return count;
}

const ORDER_REDACTED = Object.freeze({ customerName: ERASED_NAME, phone: REDACTED_PHONE, address: REDACTED_ADDRESS, addressNote: null, note: null });

/** @param {Tx} tx @param {'deliveryOrder' | 'onlineOrder'} model @param {string[]} orderIds */
export async function redactOrders(tx, model, orderIds) {
  if (!orderIds.length) return 0;
  const { count } = await tx[model].updateMany({ where: { id: { in: orderIds } }, data: { ...ORDER_REDACTED } });
  return count;
}

/** @param {Tx} tx @param {string[]} leadIds */
export async function redactLeads(tx, leadIds) {
  if (!leadIds.length) return 0;
  await tx.callLog.updateMany({ where: { leadId: { in: leadIds } }, data: { phone: null, recordingRef: null, summary: REDACTED } });
  await tx.quote.updateMany({ where: { leadId: { in: leadIds } }, data: { notes: null } });
  const { count } = await tx.lead.updateMany({ where: { id: { in: leadIds } }, data: { name: ERASED_NAME, phone: REDACTED_PHONE, email: null, notes: null } });
  return count;
}

/** @param {Tx} tx @param {string[]} entryIds */
export async function redactWaitlist(tx, entryIds) {
  if (!entryIds.length) return 0;
  const { count } = await tx.waitlistEntry.updateMany({ where: { id: { in: entryIds } }, data: { firstName: ERASED_FIRST_NAME, lastName: ERASED_LAST_NAME, phone: null, email: null, notes: null } });
  return count;
}

/**
 * Kapatılmış kişi hesabı. Harcama, ödeme ve faturası kalır; ad yalnız tam silmede gider.
 * @param {Tx} tx @param {string[]} accountIds @param {{ keepName?: boolean }} [options]
 */
export async function redactHouseAccounts(tx, accountIds, { keepName = false } = {}) {
  if (!accountIds.length) return 0;
  if (!keepName) {
    await tx.posRoomCharge.updateMany({ where: { houseAccountId: { in: accountIds } }, data: { guestName: ERASED_NAME } });
    await tx.folio.updateMany({ where: { houseAccountId: { in: accountIds }, payerName: { not: null } }, data: { payerName: null } });
  }
  const { count } = await tx.houseAccount.updateMany({ where: { id: { in: accountIds } }, data: { phone: null, email: null, note: null, ...(keepName ? {} : { name: ERASED_NAME }) } });
  return count;
}

/** Şirket ve grup hesabında görüşülen kişinin izi: kart bağı, telefonu, e-postası, nottaki adı. @param {Tx} tx @param {string[]} accountIds @param {ReturnType<typeof contactKeys>} keys @param {string[]} tokens */
async function unlinkCompanyAccounts(tx, accountIds, { tails, lowerEmails }, tokens) {
  if (!accountIds.length) return;
  const rows = await tx.houseAccount.findMany({ where: { id: { in: accountIds } }, select: { id: true, phone: true, email: true, note: true } });
  for (const row of rows) {
    await tx.houseAccount.update({
      where: { id: row.id },
      data: {
        guestId: null,
        phone: tails.includes(phoneTail(row.phone)) ? null : row.phone,
        email: lowerEmails.includes(row.email?.trim().toLowerCase()) ? null : row.email,
        note: row.note === null ? null : redactJson(row.note, tokens),
      },
    });
  }
}

/** Kapanmış kayıp eşya: teslim alan, adres, görüşme notu, fotoğraf. @param {Tx} tx @param {string[]} itemIds @param {string[]} files */
export async function redactLostItems(tx, itemIds, files) {
  if (!itemIds.length) return 0;
  const photos = await tx.lostItemPhoto.findMany({ where: { itemId: { in: itemIds } }, select: { id: true, hotelId: true, contentType: true } });
  files.push(...photos.flatMap((photo) => Object.values(photoKeys(photo))));
  await tx.lostItemPhoto.deleteMany({ where: { itemId: { in: itemIds } } });
  await tx.lostItemNote.deleteMany({ where: { itemId: { in: itemIds } } });
  await tx.lostItem.updateMany({ where: { id: { in: itemIds }, receiverName: { not: null } }, data: { receiverName: ERASED_NAME } });
  await tx.lostItem.updateMany({ where: { id: { in: itemIds }, shippingAddress: { not: null } }, data: { shippingAddress: REDACTED_ADDRESS } });
  const { count } = await tx.lostItem.updateMany({ where: { id: { in: itemIds } }, data: { returnNote: null, photosPurgedAt: new Date() } });
  return count;
}

/** Online check-in formu, imzası ve belge fotoğrafları. @param {Tx} tx @param {string[]} checkinIds @param {string[]} files */
export async function deleteCheckins(tx, checkinIds, files) {
  if (!checkinIds.length) return 0;
  const rows = await tx.onlineCheckin.findMany({ where: { id: { in: checkinIds } }, select: { signatureKey: true, documents: { select: { id: true, hotelId: true, contentType: true } } } });
  files.push(...rows.flatMap((row) => [row.signatureKey, ...row.documents.flatMap((doc) => Object.values(documentKeys(doc)))]));
  await tx.onlineCheckinDocument.deleteMany({ where: { onlineCheckinId: { in: checkinIds } } });
  const { count } = await tx.onlineCheckin.deleteMany({ where: { id: { in: checkinIds } } });
  return count;
}

/** Belge fotoğrafları (formu kalan ya da forma hiç bağlanmamış). @param {Tx} tx @param {string[]} stayIds @param {string[]} files */
async function deletePhotos(tx, stayIds, files) {
  const photos = await tx.onlineCheckinDocument.findMany({ where: { reservationId: { in: stayIds }, purgedAt: null }, select: { id: true, hotelId: true, contentType: true } });
  if (!photos.length) return 0;
  files.push(...photos.flatMap((doc) => Object.values(documentKeys(doc))));
  await tx.onlineCheckinDocument.updateMany({ where: { id: { in: ids(photos) } }, data: { purgedAt: new Date() } });
  return photos.length;
}

/** Başkasının formundaki refakatçi satırı (tam silmede). @param {Tx} tx @param {string[]} stayIds @param {any} guest */
async function redactCompanionRows(tx, stayIds, guest) {
  if (!stayIds.length) return;
  const rows = await tx.onlineCheckin.findMany({ where: { reservationId: { in: stayIds } }, select: { id: true, companions: true } });
  const isGuest = (person) => (guest.idNumber && person.idNumber === guest.idNumber) || (person.firstName === guest.firstName && person.lastName === guest.lastName);
  for (const row of rows) {
    const companions = Array.isArray(row.companions) ? row.companions : [];
    if (!companions.some(isGuest)) continue;
    const next = companions.map((person) => (isGuest(person) ? { firstName: ERASED_FIRST_NAME, lastName: ERASED_LAST_NAME, isChild: Boolean(person.isChild), idType: null, idNumber: null, nationality: null, birthDate: null } : person));
    await tx.onlineCheckin.update({ where: { id: row.id }, data: { companions: next } });
  }
}

const IDENTITY_CLEARED = Object.freeze({
  firstName: ERASED_FIRST_NAME,
  lastName: ERASED_LAST_NAME,
  nationality: null,
  idType: null,
  idNumber: null,
  birthDate: null,
  idReadAt: null,
  idReadBy: null,
  idReadVia: null,
  gender: null,
  birthPlace: null,
  fatherName: null,
  motherName: null,
});
const CONTACT_CLEARED = Object.freeze({
  phone: null,
  email: null,
  notes: null,
  preferences: {},
  tags: [],
  residenceCountry: null,
  language: null,
  vipLevel: null,
  memberships: [],
  problemAt: null,
  problemBy: null,
  problemReason: null,
  isContactPerson: false,
  company: null,
  jobTitle: null,
});
/** Rezervasyondaki kişiye özel notlar; konaklamanın kendisi (tarih, oda, tutar) kalır. */
const STAY_CLEARED = Object.freeze({ notes: null, vehiclePlate: null, vipLevel: null, chargesBlockedAt: null, chargesBlockedBy: null, chargesBlockedReason: null });

/** Kart, konaklama ve dikey kayıtlardaki ad ve kimlik (yalnız tam silme). @param {Tx} tx @param {string} hotelId @param {any} guest @param {any} scope @param {string[]} files */
async function eraseIdentity(tx, hotelId, guest, scope, files) {
  const guestId = guest.id;
  const inStays = { hotelId, reservationId: { in: scope.stayIds } };
  await tx.kbsNotification.updateMany({ where: { id: { in: scope.kbsIds } }, data: { guestName: ERASED_NAME, documentMasked: null, nationality: null, lastMessage: null } });
  await tx.kbsLog.updateMany({ where: { notificationId: { in: scope.kbsIds } }, data: { message: null } });
  await tx.posRoomCharge.updateMany({ where: inStays, data: { guestName: ERASED_NAME } });
  await tx.spaRoomCharge.updateMany({ where: inStays, data: { guestName: ERASED_NAME } });
  await tx.roomServiceOrder.updateMany({ where: inStays, data: { guestName: ERASED_NAME, note: null } });
  await tx.folio.updateMany({ where: { id: { in: scope.folioIds }, payerName: { not: null } }, data: { payerName: null } });
  await tx.channelBooking.updateMany({ where: { id: { in: scope.channelBookingIds } }, data: { guestName: null } });
  await tx.channelBookingRevision.updateMany({ where: { bookingId: { in: scope.channelBookingIds }, processedAt: { not: null } }, data: { payload: {} } });
  await redactCompanionRows(tx, scope.companionStayIds, guest);

  const student = await tx.dormStudent.findUnique({ where: { guestId }, select: { id: true } });
  if (student) {
    const mine = { studentId: student.id };
    await tx.dormGuardian.deleteMany({ where: mine });
    await tx.dormAccessLog.updateMany({ where: mine, data: { cardUid: null, note: null } });
    await tx.dormLeave.updateMany({ where: mine, data: { reason: REDACTED, destination: null } });
    await tx.dormStudent.update({ where: { id: student.id }, data: { studentNo: null, cardUid: null, dietNote: null, notes: null } });
  }
  await tx.marinaBoat.updateMany({ where: { hotelId, ownerGuestId: guestId }, data: { registrationNo: null, captainName: null, captainPhone: null, insurancePolicyNo: null, notes: null } });
  await tx.timeshareOwner.updateMany({ where: { guestId }, data: { notes: null } });
  await tx.lease.updateMany({ where: { hotelId, guestId }, data: { notes: null } });
  // Klinik dosyası bu kapsamda ya yoktur ya da klinik ekranından silinmiştir (`eraseScope`); kalan künye bilgisi de gider.
  await tx.clinicPatient.updateMany({ where: { guestId, purgedAt: { not: null } }, data: { birthDate: null, gender: null, adminNote: null } });
  return { student: student?.id ?? null, files };
}

/**
 * Misafirin verisini siler. Çağıranın işleminde çalışır; dönen `files` commit'ten sonra diskten silinir.
 *
 * @param {Tx} tx
 * @param {string} hotelId
 * @param {string} guestId
 * @param {{ today: string, timezone: string, expectedLevel?: 'LIMITED' | 'FULL', onlyFull?: boolean, deep?: boolean }} options
 *   `expectedLevel`: ekranda onaylanan kapsam; değiştiyse durur. `onlyFull`: gecelik iş, sınırlı silme yapmaz.
 *   `deep`: olay kaydını da tarar (başvuruda; gecelik işte olay kaydı kendi süresiyle temizlenir).
 * @returns {Promise<{ level: 'LIMITED' | 'FULL', details: Record<string, number>, files: string[] } | null>} `null`: atlandı (gecelik iş)
 */
export async function eraseGuest(tx, hotelId, guestId, options) {
  // Kilit: aynı anda yeni rezervasyon açılması ya da ikinci silme bu satırda bekler.
  const [locked] = await tx.$queryRaw`SELECT "id" FROM "Guest" WHERE "id" = ${guestId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  if (!locked) throw new NotFoundError('Misafir bulunamadı');
  const guest = await tx.guest.findUnique({ where: { id: guestId } });
  if (guest.privacyState === 'ERASED') {
    if (options.onlyFull) return null;
    throw new ConflictError('Bu misafirin verisi zaten silinmiş.', 'ALREADY_ERASED');
  }
  const [{ level }, blockers] = await Promise.all([eraseScope(tx, guestId, options), findBlockers(tx, guestId)]);
  if (options.onlyFull && (level !== 'FULL' || blockers.length)) return null;
  if (blockers.length) throw new ConflictError('Bu misafirin bitmemiş bir işi var; önce o kapanmalı.', 'ERASE_BLOCKED', { blockers });
  if (options.expectedLevel && options.expectedLevel !== level) {
    throw new ConflictError('Siz bakarken silmenin kapsamı değişti. Sayfayı yenileyip yeniden kontrol edin.', 'ERASE_SCOPE_CHANGED');
  }

  const full = level === 'FULL';
  const files = [];
  const merged = await mergedCardIds(tx, hotelId, guestId);
  const cardIds = [guestId, ...merged];
  const contacts = await tx.guestContact.findMany({ where: { hotelId, guestId: { in: cardIds } }, select: { kind: true, value: true } });
  const keys = contactKeys(guest, contacts);
  const scope = await collect(tx, hotelId, guest, keys);
  const [noteIds, preferenceIds, account] = await Promise.all([
    tx.guestNote.findMany({ where: { hotelId, guestId }, select: { id: true } }).then(ids),
    tx.guestPreference.findMany({ where: { hotelId, guestId }, select: { id: true } }).then(ids),
    tx.loyaltyAccount.findUnique({ where: { guestId }, select: { id: true } }),
  ]);
  const fullName = `${guest.firstName} ${guest.lastName}`;
  const stays = { hotelId, id: { in: scope.stayIds } };
  const [stayTexts, accountNames, callIds, quoteIds] = await Promise.all([
    tx.reservation.findMany({ where: stays, select: { chargesBlockedReason: true, vehiclePlate: true } }),
    tx.houseAccount.findMany({ where: { id: { in: scope.houseAccountIds } }, select: { name: true } }),
    tx.callLog.findMany({ where: { leadId: { in: scope.leadIds } }, select: { id: true } }).then(ids),
    tx.quote.findMany({ where: { leadId: { in: scope.leadIds } }, select: { id: true } }).then(ids),
  ]);
  const tokens = personTokens([...keys.phones, ...keys.emails, ...(full ? [fullName, guest.idNumber, ...accountNames.map((row) => row.name)] : [])]);
  // Rezervasyonun izinde serbest metin olarak geçenler (harcama engelinin sebebi, plaka).
  const stayTokens = personTokens([...tokens, ...stayTexts.flatMap((row) => [row.chargesBlockedReason, row.vehiclePlate])]);

  const details = {
    Conversation: await deleteConversations(tx, scope.conversationIds),
    Notification: await redactNotifications(tx, scope.notificationIds),
    GuestRequest: await redactGuestRequests(tx, scope.requestIds),
    SurveyResponse: await redactSurveys(tx, scope.surveyIds),
    SpaAppointment: await redactSpa(tx, scope.spaIds),
    Lead: await redactLeads(tx, scope.leadIds),
    WaitlistEntry: await redactWaitlist(tx, scope.waitlistIds),
    DeliveryOrder: await redactOrders(tx, 'deliveryOrder', scope.deliveryIds),
    OnlineOrder: await redactOrders(tx, 'onlineOrder', scope.onlineOrderIds),
    LostItem: await redactLostItems(tx, scope.lostItemIds, files),
    GuestNote: (await tx.guestNote.deleteMany({ where: { hotelId, guestId } })).count,
    GuestPreference: (await tx.guestPreference.deleteMany({ where: { hotelId, guestId } })).count,
    GuestAddress: (await tx.guestAddress.deleteMany({ where: { hotelId, guestId: { in: cardIds } } })).count,
    GuestContact: (await tx.guestContact.deleteMany({ where: { hotelId, guestId: { in: cardIds } } })).count,
    ReservationAlert: (await tx.reservationAlert.deleteMany({ where: { hotelId, reservationId: { in: scope.stayIds } } })).count,
    HouseAccount: await redactHouseAccounts(tx, scope.houseAccountIds, { keepName: !full }),
  };
  await unlinkCompanyAccounts(tx, scope.companyAccountIds, keys, tokens);
  if (full) details.OnlineCheckin = await deleteCheckins(tx, scope.checkinIds, files);
  else await tx.onlineCheckin.updateMany({ where: { id: { in: scope.checkinIds } }, data: { note: null, vehiclePlate: null } });
  details.OnlineCheckinDocument = await deletePhotos(tx, scope.stayIds, files);

  if (account) {
    await tx.loyaltyAccount.update({ where: { id: account.id }, data: { status: 'CLOSED', balance: 0, lifetimePoints: 0, qualifyingPoints: 0 } });
    details.LoyaltyAccount = 1;
  }
  const personalStay = Object.keys(STAY_CLEARED).map((field) => ({ [field]: { not: null } }));
  details.Reservation = (await tx.reservation.updateMany({ where: { ...stays, OR: personalStay }, data: { ...STAY_CLEARED } })).count;
  const now = new Date();
  await tx.guestPortalLink.updateMany({ where: { hotelId, reservationId: { in: scope.stayIds }, revokedAt: null }, data: { revokedAt: now, revokedBy: 'KVKK' } });
  await tx.roomServiceLink.updateMany({ where: { hotelId, reservationId: { in: scope.stayIds }, revokedAt: null }, data: { revokedAt: now, revokedBy: 'KVKK' } });

  const identity = full ? await eraseIdentity(tx, hotelId, guest, scope, files) : null;
  await tx.guest.update({
    where: { id: guestId },
    data: { ...CONTACT_CLEARED, ...(full ? { ...IDENTITY_CLEARED, deletedAt: guest.deletedAt ?? now } : {}), privacyState: full ? 'ERASED' : 'LIMITED', privacyAt: now },
  });
  if (merged.length) await tx.guest.updateMany({ where: { hotelId, id: { in: merged }, deletedAt: { not: null } }, data: { ...CONTACT_CLEARED, ...IDENTITY_CLEARED, privacyState: 'ERASED', privacyAt: now } });
  details.Guest = 1 + merged.length;

  const related = [...scope.stayIds, ...scope.folioIds, ...scope.spaIds, ...scope.kbsIds];
  details.AuditLog = await redactAudit(
    tx,
    hotelId,
    {
      Guest: [guestId, ...merged],
      GuestNote: noteIds,
      GuestPreference: preferenceIds,
      Lead: scope.leadIds,
      CallLog: callIds,
      Quote: quoteIds,
      WaitlistEntry: scope.waitlistIds,
      Notification: scope.notificationIds,
      HouseAccount: scope.houseAccountIds,
      OnlineCheckin: scope.checkinIds,
      Conversation: scope.conversationIds,
      DormStudent: identity?.student ? [identity.student] : [],
      GuestRequest: scope.requestIds,
      Reservation: [...scope.stayIds, ...(full ? scope.companionStayIds : [])],
      Folio: scope.folioIds,
      SpaAppointment: scope.spaIds,
      LostItem: scope.lostItemIds,
      LoyaltyAccount: account ? [account.id] : [],
      DeliveryOrder: scope.deliveryIds,
      OnlineOrder: scope.onlineOrderIds,
    },
    stayTokens,
    full ? { HouseAccount: ['name'] } : {},
  );
  // Şirketin hesabında yalnız kişinin izi: hesabın adı ve başka kişinin bilgisi durur.
  details.AuditLog += await redactMentions(tx, hotelId, 'HouseAccount', scope.companyAccountIds, tokens);
  // Zil uyarısı 30 günde kendiliğinden silinir; gecelik iş (yıllar öncesi) ona bakmaz.
  await redactWork(tx, hotelId, { requestIds: scope.requestIds, entityIds: related, alerts: Boolean(options.deep) }, tokens);
  if (options.deep && tokens.length) await redactEvents(tx, hotelId, tokens);

  return { level, details: Object.fromEntries(Object.entries(details).filter(([, count]) => count > 0)), files };
}
