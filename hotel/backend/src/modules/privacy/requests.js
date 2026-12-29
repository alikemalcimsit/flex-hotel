import { currentActor } from '@hotelos/core';
import { PRIVACY_REQUEST_KIND_LABELS, PRIVACY_REQUEST_WARN_DAYS, guestPortalLanguageFor, privacyDaysLeft, privacyDueOn } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { removeFiles } from '../../lib/file-storage.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { newReference } from '../../lib/reference.js';
import { writeWithEvents } from '../../lib/write.js';
import { resolvePortalToken, touchPortalLink } from '../guest-portal/links.js';
import { searchGuests } from '../reservations/guests.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { getHotelSettings } from '../settings/service.js';
import { draftAnswer } from './answer-draft.js';
import { eraseGuest, previewGuestErasure } from './erase-guest.js';
import { hotelClock } from './retention.js';

/**
 * Kişinin KVKK başvurusu (modül 71): kaydet → kimliğini doğrula → misafir kartını bağla → dökümü ver ya da sil → cevapla.
 *
 * Kapanan başvuru değişmez. Denetim izine ad, iletişim ve başvuru metni yazılmaz (izin kendisi yeni bir kopya olurdu).
 */

const REFERENCE_PREFIX = 'KV';
const REFERENCE_ATTEMPTS = 5;
const ERASE_TRANSACTION = Object.freeze({ timeout: 120_000, maxWait: 10_000 });
const LINK = '/kvkk';
/** Misafire gösterilen başvurular. */
const PORTAL_LIMIT = 10;

const day = (value) => value.toISOString().slice(0, 10);
const toDate = (value) => new Date(`${value}T00:00:00.000Z`);
const GUEST_SELECT = Object.freeze({ id: true, firstName: true, lastName: true, phone: true, email: true, privacyState: true, privacyAt: true });

/** @param {any} row @param {string} today */
function view(row, today) {
  return {
    id: row.id,
    reference: row.reference,
    kind: row.kind,
    channel: row.channel,
    status: row.status,
    name: row.name,
    contact: row.contact,
    message: row.message,
    language: row.language,
    receivedOn: day(row.receivedOn),
    dueOn: day(row.dueOn),
    daysLeft: row.status === 'OPEN' ? privacyDaysLeft(day(row.dueOn), today) : null,
    // Karttaki iletişim: personel başvurudaki adresle karşılaştırıp kimliği doğrular.
    guest: row.guest ? { id: row.guest.id, name: `${row.guest.firstName} ${row.guest.lastName}`, phone: row.guest.phone, email: row.guest.email, privacyState: row.guest.privacyState } : null,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    verifiedBy: row.verifiedBy,
    verifyNote: row.verifyNote,
    eraseLevel: row.eraseLevel,
    erasedAt: row.erasedAt?.toISOString() ?? null,
    erasedBy: row.erasedBy,
    answer: row.answer,
    answeredAt: row.answeredAt?.toISOString() ?? null,
    answeredBy: row.answeredBy,
    createdBy: row.createdBy,
  };
}

/** @param {string} hotelId @param {{ view: 'OPEN' | 'CLOSED', search?: string, page: number, pageSize: number }} query */
export async function listRequests(hotelId, query) {
  const { today } = await hotelClock(prisma, hotelId);
  const where = {
    hotelId,
    status: query.view === 'OPEN' ? 'OPEN' : { not: 'OPEN' },
    ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { reference: { contains: query.search, mode: 'insensitive' } }, { contact: { contains: query.search, mode: 'insensitive' } }] } : {}),
  };
  const orderBy = query.view === 'OPEN' ? [{ dueOn: 'asc' }, { id: 'asc' }] : [{ answeredAt: 'desc' }, { id: 'desc' }];
  const [rows, total, open, overdue] = await Promise.all([
    prisma.privacyRequest.findMany({ where: /** @type {any} */ (where), orderBy: /** @type {any} */ (orderBy), include: { guest: { select: GUEST_SELECT } }, ...toSkipTake(query) }),
    prisma.privacyRequest.count({ where: /** @type {any} */ (where) }),
    prisma.privacyRequest.count({ where: { hotelId, status: 'OPEN' } }),
    prisma.privacyRequest.count({ where: { hotelId, status: 'OPEN', dueOn: { lt: toDate(today) } } }),
  ]);
  return { ...buildPage(rows.map((row) => view(row, today)), total, query), summary: { open, overdue } };
}

async function hotelIdentity(hotelId) {
  const [hotel, invoicing] = await Promise.all([getHotelSettings(hotelId), prisma.invoiceSettings.findUnique({ where: { hotelId }, select: { legalName: true } })]);
  return { title: invoicing?.legalName || hotel.name, address: hotel.address ?? null, email: hotel.email ?? null, phone: hotel.phone ?? null };
}

/** Başvurunun ayrıntısı: bağlı misafirde neyin silineceği ve cevabın taslağı ile. @param {string} hotelId @param {string} requestId */
export async function getRequest(hotelId, requestId) {
  const row = await prisma.privacyRequest.findFirst({ where: { id: requestId, hotelId }, include: { guest: { select: GUEST_SELECT }, records: { select: { outcome: true }, take: 1 } } });
  if (!row) throw new NotFoundError('Başvuru bulunamadı');
  const clock = await hotelClock(prisma, hotelId);
  const request = view(row, clock.today);
  const open = row.status === 'OPEN';
  // Silindiyse o anki tablo tutanaktan okunur: tam silmede kartla bağ koptuğu için yeniden hesaplanamaz.
  const [erasure, hotel] = await Promise.all([
    row.erasedAt ? (row.records[0]?.outcome ?? null) : open && row.guestId ? previewGuestErasure(prisma, hotelId, row.guestId, clock) : null,
    open ? hotelIdentity(hotelId) : null,
  ]);
  return { request, erasure, draft: hotel ? draftAnswer({ request, hotel, preview: erasure }) : null };
}

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
async function insertRequest(tx, data) {
  for (let attempt = 0; attempt < REFERENCE_ATTEMPTS; attempt += 1) {
    const reference = newReference(REFERENCE_PREFIX);
    if (await tx.privacyRequest.findUnique({ where: { hotelId_reference: { hotelId: data.hotelId, reference } }, select: { id: true } })) continue;
    return tx.privacyRequest.create({ data: { ...data, reference, dueOn: toDate(privacyDueOn(day(data.receivedOn))) } });
  }
  throw new ConflictError('Başvuru numarası üretilemedi, yeniden deneyin.');
}

const auditView = (row) => ({ reference: row.reference, kind: row.kind, channel: row.channel, status: row.status, receivedOn: day(row.receivedOn), dueOn: day(row.dueOn) });

async function requireGuest(client, hotelId, guestId) {
  const guest = await client.guest.findFirst({ where: { id: guestId, hotelId, deletedAt: null }, select: { id: true, nationality: true } });
  if (!guest) throw new NotFoundError('Misafir kartı bulunamadı');
  return guest;
}

/** Personelin kaydettiği başvuru (e-posta, dilekçe, KEP, elden). @param {string} hotelId @param {any} input */
export async function createRequest(hotelId, input) {
  const { today } = await hotelClock(prisma, hotelId);
  if (input.receivedOn > today) throw new ValidationError('Başvuru tarihi ileri bir gün olamaz', { field: 'receivedOn' });
  const id = await writeWithEvents(async (tx, stage) => {
    const guest = input.guestId ? await requireGuest(tx, hotelId, input.guestId) : null;
    const row = await insertRequest(tx, {
      hotelId,
      kind: input.kind,
      channel: input.channel,
      name: input.name,
      contact: input.contact,
      message: input.message,
      guestId: input.guestId,
      language: guest ? guestPortalLanguageFor(guest.nationality) : 'tr',
      receivedOn: toDate(input.receivedOn),
      createdBy: currentActor(),
    });
    await recordAudit(tx, { hotelId, entity: 'PrivacyRequest', entityId: row.id, action: 'CREATE', after: auditView(row) });
    await stage('privacy.request.changed', { hotelId, requestId: row.id, change: 'CREATED' });
    return row.id;
  });
  return getRequest(hotelId, id);
}

/** Açık başvuruyu kilitler. @param {any} tx @param {string} hotelId @param {string} requestId */
async function lockOpen(tx, hotelId, requestId) {
  await tx.$queryRaw`SELECT "id" FROM "PrivacyRequest" WHERE "id" = ${requestId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  const row = await tx.privacyRequest.findFirst({ where: { id: requestId, hotelId } });
  if (!row) throw new NotFoundError('Başvuru bulunamadı');
  if (row.status !== 'OPEN') throw new ConflictError('Bu başvuru kapanmış; değiştirilemez.', 'REQUEST_CLOSED');
  return row;
}

/** @param {string} hotelId @param {string} requestId @param {'LINKED' | 'VERIFIED' | 'ANSWERED' | 'REJECTED' | 'WITHDRAWN'} change @param {(row: any, tx: any) => Promise<any> | any} dataFor */
async function change(hotelId, requestId, change, dataFor) {
  await writeWithEvents(async (tx, stage) => {
    const row = await lockOpen(tx, hotelId, requestId);
    const updated = await tx.privacyRequest.update({ where: { id: row.id }, data: await dataFor(row, tx) });
    await recordAudit(tx, {
      hotelId,
      entity: 'PrivacyRequest',
      entityId: row.id,
      action: 'UPDATE',
      before: { status: row.status, guestLinked: Boolean(row.guestId), verified: Boolean(row.verifiedAt) },
      after: { status: updated.status, guestLinked: Boolean(updated.guestId), verified: Boolean(updated.verifiedAt) },
    });
    await stage('privacy.request.changed', { hotelId, requestId, change });
  });
  return getRequest(hotelId, requestId);
}

/** Misafir kartını bağlar / çözer; kimlik doğrulaması kişiye aitti, kart değişince yeniden istenir. */
export const linkGuest = (hotelId, requestId, { guestId }) =>
  change(hotelId, requestId, 'LINKED', async (row, tx) => {
    if (row.erasedAt) throw new ConflictError('Bu başvuruda veri silindi; kart değiştirilemez.', 'ALREADY_ERASED');
    if (guestId) await requireGuest(tx, hotelId, guestId);
    return { guestId, ...(guestId === row.guestId ? {} : { verifiedAt: null, verifiedBy: null, verifyNote: null }) };
  });

export const verifyRequest = (hotelId, requestId, { note }) => change(hotelId, requestId, 'VERIFIED', () => ({ verifiedAt: new Date(), verifiedBy: currentActor(), verifyNote: note }));

/** Veri silindiyse istek yapılmıştır; reddedildi ya da vazgeçildi diye kapanamaz. */
function assertNotErased(row) {
  if (row.erasedAt) throw new ConflictError('Bu başvuruda veri silindi; ancak cevaplanarak kapanır.', 'ALREADY_ERASED');
}

const closing = (status, answer) => ({ status, answer, answeredAt: new Date(), answeredBy: currentActor() });

export const answerRequest = (hotelId, requestId, { outcome, answer }) =>
  change(hotelId, requestId, outcome, (row) => {
    if (outcome === 'REJECTED') assertNotErased(row);
    if (outcome === 'ANSWERED' && row.kind === 'ERASE' && !row.erasedAt) {
      throw new ConflictError('Veri henüz silinmedi. Önce silin ya da başvuruyu gerekçesiyle reddedin.', 'NOT_ERASED');
    }
    return closing(outcome, answer);
  });

export const withdrawRequest = (hotelId, requestId, { note }) => 
  change(hotelId, requestId, 'WITHDRAWN', (row) => {
    assertNotErased(row);
    return closing('WITHDRAWN', note);
  });

/** Kişiye ait işlemden önce: kart bağlı ve kimlik doğrulanmış mı. @param {any} row */
export function assertIdentified(row) {
  if (!row.guestId) throw new ConflictError('Önce başvuranın misafir kartını seçin.', 'GUEST_REQUIRED');
  if (!row.verifiedAt) throw new ConflictError('Önce başvuranın kimliğini doğrulayın.', 'VERIFY_REQUIRED');
}

/**
 * Misafirin verisini siler. Tam silmede başvurunun kartla bağı da kopar: yoksa başvurudaki ad, anonimleşen konaklamayı yeniden
 * kişiye bağlardı.
 * @param {string} hotelId @param {string} requestId @param {{ level: 'LIMITED' | 'FULL' }} input @param {{ warn?: Function }} [logger]
 */
export async function eraseForRequest(hotelId, requestId, { level }, logger = console) {
  const clock = await hotelClock(prisma, hotelId);
  const files = await writeWithEvents(async (tx, stage) => {
    const row = await lockOpen(tx, hotelId, requestId);
    if (row.kind !== 'ERASE') throw new ConflictError('Bu başvuru silme isteği değil.', 'NOT_ERASE_REQUEST');
    if (row.erasedAt) throw new ConflictError('Bu başvuruda veri zaten silindi.', 'ALREADY_ERASED');
    assertIdentified(row);
    const { kept, sharedWith } = await previewGuestErasure(tx, hotelId, row.guestId, clock);
    const result = await eraseGuest(tx, hotelId, row.guestId, { ...clock, expectedLevel: level, deep: true });
    const records = Object.values(result.details).reduce((sum, count) => sum + count, 0);
    await tx.dataErasureRecord.create({
      data: { hotelId, trigger: 'REQUEST', requestId, category: 'GUEST_CARD', action: result.level === 'FULL' ? 'ANONYMIZE' : 'DELETE', runOn: toDate(clock.today), records, details: result.details, outcome: { kept, sharedWith }, performedBy: currentActor() },
    });
    await tx.privacyRequest.update({ where: { id: row.id }, data: { eraseLevel: result.level, erasedAt: new Date(), erasedBy: currentActor(), ...(result.level === 'FULL' ? { guestId: null } : {}) } });
    await recordAudit(tx, { hotelId, entity: 'PrivacyRequest', entityId: row.id, action: 'UPDATE', before: { erased: null }, after: { erased: result.level, records } });
    await stage('privacy.guest.erased', { hotelId, guestId: row.guestId, level: result.level });
    await stage('privacy.request.changed', { hotelId, requestId, change: 'ERASED' });
    return result.files;
  }, ERASE_TRANSACTION);
  const failed = await removeFiles(files);
  if (failed.length) logger.warn?.({ hotelId, requestId, failed: failed.length }, 'Silinen kaydın dosyası diskten silinemedi');
  return getRequest(hotelId, requestId);
}

/** Başvuru formunda kart arama. @param {string} hotelId @param {string} q */
export async function findGuests(hotelId, q) {
  const rows = await searchGuests(hotelId, q, await getHotelSettings(hotelId));
  return rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}`, phone: row.phone ?? null, email: row.email ?? null }));
}

/* ─────────────── Misafir portalı ─────────────── */

/** @param {string} token */
export async function portalRequests(token) {
  const { link, reservation } = await resolvePortalToken(prisma, token);
  const rows = await prisma.privacyRequest.findMany({
    where: { hotelId: link.hotelId, guestId: reservation.guestId, channel: 'PORTAL' },
    orderBy: { createdAt: 'desc' },
    take: PORTAL_LIMIT,
    select: { reference: true, kind: true, status: true, receivedOn: true, dueOn: true, answeredAt: true },
  });
  return { items: rows.map((row) => ({ ...row, receivedOn: day(row.receivedOn), dueOn: day(row.dueOn), answeredAt: row.answeredAt?.toISOString() ?? null })) };
}

/** Misafirin portaldan başvurusu; aynı türden açık başvurusu varsa ikincisi açılmaz. @param {string} token @param {any} input */
export async function createPortalRequest(token, input) {
  const { link, reservation } = await resolvePortalToken(prisma, token);
  const hotelId = link.hotelId;
  const { today } = await hotelClock(prisma, hotelId);
  const guest = await prisma.guest.findUniqueOrThrow({ where: { id: reservation.guestId }, select: { id: true, firstName: true, lastName: true, nationality: true } });
  await writeWithEvents(async (tx, stage) => {
    // Kart kilidi: iki sekmeden aynı anda gelen başvuru iki kayıt açmasın.
    await tx.$queryRaw`SELECT "id" FROM "Guest" WHERE "id" = ${guest.id} FOR UPDATE`;
    const same = await tx.privacyRequest.findFirst({ where: { hotelId, guestId: guest.id, kind: input.kind, status: 'OPEN' }, select: { id: true } });
    if (same) throw new ConflictError('Bu konuda açık bir başvurunuz var; sonucu size bildireceğiz.', 'PRIVACY_REQUEST_OPEN');
    const row = await insertRequest(tx, {
      hotelId,
      kind: input.kind,
      channel: 'PORTAL',
      name: `${guest.firstName} ${guest.lastName}`,
      contact: input.contact,
      message: input.message ?? PRIVACY_REQUEST_KIND_LABELS[input.kind],
      guestId: guest.id,
      language: guestPortalLanguageFor(guest.nationality),
      receivedOn: toDate(today),
      createdBy: 'misafir · portal',
    });
    await recordAudit(tx, { hotelId, entity: 'PrivacyRequest', entityId: row.id, action: 'CREATE', after: auditView(row) });
    await stage('privacy.request.changed', { hotelId, requestId: row.id, change: 'CREATED' });
    await raiseStaffAlert(tx, stage, {
      hotelId,
      kind: 'PRIVACY',
      severity: 'WARNING',
      title: `Yeni KVKK başvurusu: ${row.reference}`,
      body: `${PRIVACY_REQUEST_KIND_LABELS[input.kind]}. Cevap için son gün ${day(row.dueOn).split('-').reverse().join('.')}.`,
      link: `${LINK}?basvuru=${row.id}`,
      permission: PERMISSIONS.PRIVACY_MANAGE,
      entityType: 'PrivacyRequest',
      entityId: row.id,
    });
  });
  await touchPortalLink(link);
  return portalRequests(token);
}

/* ─────────────── Süre uyarısı ─────────────── */

/** Süresi yaklaşan (7 gün) ve geçen başvurular için zil uyarısı; her aşama bir kez. @param {Date} [now] @returns {Promise<number>} */
export async function warnDueRequests(now = new Date()) {
  const rows = await prisma.$queryRaw`
    SELECT p."id", p."hotelId", p."reference", (p."dueOn" - ((${now.toISOString()}::timestamptz AT TIME ZONE h."timezone")::date)) AS "left"
    FROM "PrivacyRequest" p JOIN "Hotel" h ON h."id" = p."hotelId"
    WHERE p."status" = 'OPEN' AND h."deletedAt" IS NULL AND p."warned" < 2
      AND p."dueOn" - ((${now.toISOString()}::timestamptz AT TIME ZONE h."timezone")::date) <= CASE WHEN p."warned" = 0 THEN ${PRIVACY_REQUEST_WARN_DAYS}::int ELSE -1 END`;
  for (const row of rows) {
    const left = Number(row.left);
    const stageNo = left < 0 ? 2 : 1;
    await writeWithEvents(async (tx, stage) => {
      const { count } = await tx.privacyRequest.updateMany({ where: { id: row.id, status: 'OPEN', warned: { lt: stageNo } }, data: { warned: stageNo } });
      if (count === 0) return;
      await raiseStaffAlert(tx, stage, {
        hotelId: row.hotelId,
        kind: 'PRIVACY',
        severity: left < 0 ? 'CRITICAL' : 'WARNING',
        title: left < 0 ? `KVKK başvurusunun süresi geçti: ${row.reference}` : `KVKK başvurusu cevap bekliyor: ${row.reference}`,
        body: left < 0 ? 'Yasal cevap süresi (30 gün) doldu; hemen cevaplayın.' : left === 0 ? 'Cevap için son gün bugün.' : `Cevap için ${left} gün kaldı.`,
        link: `${LINK}?basvuru=${row.id}`,
        permission: PERMISSIONS.PRIVACY_MANAGE,
        entityType: 'PrivacyRequest',
        entityId: row.id,
        dedupeKey: `privacy-due:${row.id}`,
      });
    });
  }
  return rows.length;
}
