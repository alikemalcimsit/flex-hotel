import { currentActor, toIsoDay, toMoneyString } from '@hotelos/core';
import { LOYAL_GUEST_TAG, MAX_IDENTITY_MATCHES, effectiveVipLevel, identityNumberError, maskIdNumber, mergeMemberships } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { identityReadFields, sameIdentity } from '../../lib/id-read.js';
import { buildPage, toSkipTake } from '../../lib/pagination.js';
import { writeWithEvents } from '../../lib/write.js';
import { guestFullName, searchGuests, storablePhone, toGuestDto } from '../reservations/guests.js';
import { getHotelSettings } from '../settings/service.js';
import { mergeLoyaltyAccounts } from '../loyalty/accounts.js';
import { mergeGuestContacts, toAddressDto, toContactDto } from './contacts.js';
import { GUEST_STANDING_SELECT, guestStandingReader } from './standing.js';
import { GUEST_OWNER_FIELDS, GUEST_REASSIGN_MODELS, mergeTags } from './rules.js';

/* ───────────────────────── Özet (konaklama / harcama) ───────────────────────── */

/**
 * Bir grup misafirin özeti: tamamlanmış konaklama sayısı, toplam harcama
 * (folyo borçları), ilk / son konaklama. Tek sorgu seti (liste için).
 *
 * @param {string} hotelId @param {string[]} ids
 * @returns {Promise<Map<string, { stayCount: number, totalSpend: string, lastStay: any, firstStayOn: string | null }>>}
 */
async function summarize(hotelId, ids) {
  if (ids.length === 0) return new Map();
  const [stays, spend] = await Promise.all([
    prisma.$queryRaw`
      SELECT r."guestId",
             count(*) FILTER (WHERE r."status" = 'CHECKED_OUT')::int AS "stayCount",
             min(r."checkIn") AS "firstStay",
             (array_agg(r."checkIn" ORDER BY r."checkIn" DESC))[1] AS "lastCheckIn",
             (array_agg(r."checkOut" ORDER BY r."checkIn" DESC))[1] AS "lastCheckOut",
             (array_agg(r."status"::text ORDER BY r."checkIn" DESC))[1] AS "lastStatus",
             (array_agg(r."confirmationCode" ORDER BY r."checkIn" DESC))[1] AS "lastCode"
        FROM "Reservation" r
       WHERE r."hotelId" = ${hotelId} AND r."deletedAt" IS NULL AND r."guestId" = ANY(${ids}::text[])
       GROUP BY r."guestId"`,
    prisma.$queryRaw`
      SELECT f."guestId", COALESCE(sum(f."chargesTotal"), 0) AS "totalSpend"
        FROM "Folio" f
       WHERE f."hotelId" = ${hotelId} AND f."deletedAt" IS NULL AND f."status" <> 'TRANSFERRED' AND f."guestId" = ANY(${ids}::text[])
       GROUP BY f."guestId"`,
  ]);
  const spendByGuest = new Map(spend.map((row) => [row.guestId, toMoneyString(row.totalSpend)]));
  const map = new Map();
  for (const row of stays) {
    map.set(row.guestId, {
      stayCount: Number(row.stayCount),
      totalSpend: spendByGuest.get(row.guestId) ?? '0.00',
      firstStayOn: row.firstStay ? toIsoDay(row.firstStay) : null,
      lastStay: row.lastCheckIn
        ? { checkIn: row.lastCheckIn.toISOString(), checkOut: row.lastCheckOut.toISOString(), status: row.lastStatus, confirmationCode: row.lastCode }
        : null,
    });
  }
  // Konaklaması yok ama folyosu olan (nadir) için de harcamayı göster.
  for (const [guestId, totalSpend] of spendByGuest) {
    if (!map.has(guestId)) map.set(guestId, { stayCount: 0, totalSpend, firstStayOn: null, lastStay: null });
  }
  return map;
}

const emptySummary = () => ({ stayCount: 0, totalSpend: '0.00', firstStayOn: null, lastStay: null });

/* ───────────────────────── Liste / arama ───────────────────────── */

const GUEST_SELECT = { id: true, firstName: true, lastName: true, phone: true, email: true, nationality: true, isContactPerson: true, company: true, jobTitle: true, updatedAt: true, ...GUEST_STANDING_SELECT };
/** @param {any} row */
const contactPersonOf = (row) => ({ isContactPerson: row?.isContactPerson ?? false, company: row?.company ?? null, jobTitle: row?.jobTitle ?? null });

/** Misafir türü süzgeci (paket A). "Sadık" etikete bakar; program seviyesi kartta görünür ama süzgeçte aranmaz. */
const STANDING_FILTERS = Object.freeze({
  VIP: { vipLevel: { not: null } },
  PROBLEM: { problemAt: { not: null } },
  LOYAL: { tags: { has: LOYAL_GUEST_TAG } },
  CONTACT_PERSON: { isContactPerson: true },
});

/**
 * Misafir listesi: arama (ad / telefon / e-posta) ya da etikete göre sayfalı
 * döküm; her kartta konaklama sayısı, toplam harcama, son konaklama.
 *
 * @param {string} hotelId @param {{ q?: string, tag?: string, standing?: string, page?: number, pageSize?: number }} query
 */
export async function listGuests(hotelId, query) {
  const standingOf = await guestStandingReader(hotelId);
  if (query.q) {
    const hotel = await getHotelSettings(hotelId);
    const rows = await searchGuests(hotelId, query.q, hotel);
    const [map, cards] = await Promise.all([
      summarize(hotelId, rows.map((r) => r.id)),
      prisma.guest.findMany({ where: { hotelId, id: { in: rows.map((r) => r.id) } }, select: GUEST_SELECT }),
    ]);
    const cardById = new Map(cards.map((card) => [card.id, card]));
    const items = rows.map((r) => ({ ...r, tags: cardById.get(r.id)?.tags ?? [], standing: standingOf(cardById.get(r.id)), ...contactPersonOf(cardById.get(r.id)), ...(map.get(r.id) ?? emptySummary()) }));
    // Arama tek sayfa döner; sayfalama dalıyla aynı zarf (buildPage).
    return buildPage(items, items.length, { page: 1, pageSize: Math.max(items.length, 1) });
  }

  const { skip, take } = toSkipTake(query);
  const where = { hotelId, deletedAt: null };
  if (query.standing) Object.assign(where, STANDING_FILTERS[query.standing]);
  // "Sadık" süzgeci de etikete bakar: ikisi birlikte seçilirse ikisi de aranır.
  if (query.tag) where.tags = { hasEvery: [query.tag, ...(query.standing === 'LOYAL' ? [LOYAL_GUEST_TAG] : [])] };
  const [rows, total] = await Promise.all([
    prisma.guest.findMany({ where, select: GUEST_SELECT, orderBy: { updatedAt: 'desc' }, skip, take }),
    prisma.guest.count({ where }),
  ]);
  const map = await summarize(hotelId, rows.map((r) => r.id));
  const items = rows.map((r) => ({ ...toGuestDto(r), tags: r.tags, standing: standingOf(r), ...contactPersonOf(r), ...(map.get(r.id) ?? emptySummary()) }));
  return buildPage(items, total, query);
}

/**
 * Rezervasyon formu önizlemesi: arama sonuçlarına tercih özeti ve etiket ekler.
 * @param {string} hotelId @param {string} q
 */
export async function searchGuestCards(hotelId, q) {
  const hotel = await getHotelSettings(hotelId);
  const rows = await searchGuests(hotelId, q, hotel);
  if (rows.length === 0) return [];
  const [prefs, full, standingOf] = await Promise.all([
    prisma.guestPreference.findMany({ where: { hotelId, guestId: { in: rows.map((r) => r.id) }, deletedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.guest.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, language: true, problemReason: true, ...GUEST_STANDING_SELECT } }),
    guestStandingReader(hotelId),
  ]);
  const prefsByGuest = new Map();
  for (const p of prefs) prefsByGuest.set(p.guestId, [...(prefsByGuest.get(p.guestId) ?? []), toPreferenceDto(p)]);
  const cardById = new Map(full.map((g) => [g.id, g]));
  return rows.map((r) => {
    const card = cardById.get(r.id);
    return { ...r, tags: card?.tags ?? [], standing: standingOf(card), problemReason: card?.problemReason ?? null, language: card?.language ?? null, preferences: prefsByGuest.get(r.id) ?? [] };
  });
}

/* ───────────────────────── Kart ───────────────────────── */

async function loadGuest(hotelId, guestId, include = undefined) {
  const guest = await prisma.guest.findFirst({ where: { id: guestId, hotelId, deletedAt: null }, ...(include ? { include } : {}) });
  if (!guest) throw new NotFoundError('Misafir kartı bulunamadı');
  return guest;
}

/** @param {string} hotelId @param {string} guestId */
export async function getGuestCard(hotelId, guestId) {
  const guest = await loadGuest(hotelId, guestId, {
    loyaltyAccount: GUEST_STANDING_SELECT.loyaltyAccount,
    addresses: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
    contacts: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
  });
  const [prefs, notes, summaryMap, standingOf] = await Promise.all([
    prisma.guestPreference.findMany({ where: { hotelId, guestId, deletedAt: null }, orderBy: [{ category: 'asc' }, { createdAt: 'asc' }] }),
    prisma.guestNote.findMany({ where: { hotelId, guestId, deletedAt: null }, orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }] }),
    summarize(hotelId, [guestId]),
    guestStandingReader(hotelId),
  ]);
  return {
    ...toGuestDto(guest),
    birthDate: guest.birthDate ? toIsoDay(guest.birthDate) : null,
    idType: guest.idType,
    idNumber: guest.idNumber,
    idRead: guest.idReadAt ? { at: guest.idReadAt.toISOString(), by: guest.idReadBy, via: guest.idReadVia } : null,
    // KBS ek alanları (modül 58).
    gender: guest.gender ?? null,
    birthPlace: guest.birthPlace ?? null,
    fatherName: guest.fatherName ?? null,
    motherName: guest.motherName ?? null,
    tags: guest.tags,
    // KVKK (modül 71): `LIMITED` = misafirin isteğiyle iletişimi ve içeriği silindi, yasal kayıt duruyor.
    privacyState: guest.privacyState,
    // Tanıma alanları (paket A).
    residenceCountry: guest.residenceCountry,
    language: guest.language,
    vipLevel: guest.vipLevel,
    memberships: guest.memberships,
    problem: guest.problemAt ? { at: guest.problemAt.toISOString(), by: guest.problemBy, reason: guest.problemReason } : null,
    standing: standingOf(guest),
    // İletişim ve adresler (paket C).
    ...contactPersonOf(guest),
    // Asıl numara başka ekrandan (giriş, düzenleme) ek numaraya çevrilmiş olabilir: iki kez gösterilmez.
    phones: guest.contacts.filter((row) => row.kind === 'PHONE' && row.value !== guest.phone).map(toContactDto),
    emails: guest.contacts.filter((row) => row.kind === 'EMAIL' && row.value !== guest.email?.toLowerCase()).map(toContactDto),
    addresses: guest.addresses.map(toAddressDto),
    updatedAt: guest.updatedAt.toISOString(),
    summary: summaryMap.get(guestId) ?? emptySummary(),
    preferences: prefs.map(toPreferenceDto),
    notes: notes.map(toNoteDto),
  };
}

/** Konaklama geçmişi (sayfalı). */
export async function getStayHistory(hotelId, guestId, query) {
  await loadGuest(hotelId, guestId);
  const { skip, take } = toSkipTake(query);
  const where = { hotelId, guestId, deletedAt: null };
  const [rows, total] = await Promise.all([
    prisma.reservation.findMany({ where, select: { id: true, confirmationCode: true, checkIn: true, checkOut: true, status: true, roomId: true, totalPrice: true }, orderBy: { checkIn: 'desc' }, skip, take }),
    prisma.reservation.count({ where }),
  ]);
  return buildPage(
    rows.map((r) => ({ id: r.id, confirmationCode: r.confirmationCode, checkIn: toIsoDay(r.checkIn), checkOut: toIsoDay(r.checkOut), status: r.status, totalPrice: toMoneyString(r.totalPrice) })),
    total,
    query,
  );
}

/** Harcama geçmişi: misafirin folyoları (borç, ödeme, bakiye). */
export async function getSpendHistory(hotelId, guestId) {
  await loadGuest(hotelId, guestId);
  const folios = await prisma.folio.findMany({
    where: { hotelId, guestId, deletedAt: null, status: { not: 'TRANSFERRED' } },
    select: { id: true, reservationId: true, status: true, chargesTotal: true, paymentsTotal: true, balance: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  return folios.map((f) => ({
    id: f.id, reservationId: f.reservationId, status: f.status,
    chargesTotal: toMoneyString(f.chargesTotal), paymentsTotal: toMoneyString(f.paymentsTotal), balance: toMoneyString(f.balance),
    createdAt: f.createdAt.toISOString(),
  }));
}

/**
 * Kart düzenleme: iletişim, kimlik, etiketler, doğum tarihi, VIP seviyesi, sorunlu işareti (sebebiyle), geldiği ülke,
 * dil, üyelikler. Kimlik girişteki kurallarla denetlenmiş gelir
 * (sözleşme); belge okuması (modül 59) varsa MRZ yeniden sağlanır ve "kimlikten okundu" işareti yazılır, kimlik
 * elle değişirse işaret silinir. Denetim izinde belge numarası maskelidir.
 */
export async function updateGuestCard(hotelId, guestId, input) {
  const [hotel, businessDate] = await Promise.all([getHotelSettings(hotelId), getBusinessDate(hotelId)]);
  const actor = currentActor();
  const now = new Date();
  const guest = await writeWithEvents(async (tx, stage) => {
    const current = await tx.guest.findFirst({ where: { id: guestId, hotelId, deletedAt: null } });
    if (!current) throw new NotFoundError('Misafir kartı bulunamadı');
    const data = {};
    for (const field of ['firstName', 'lastName']) {
      if (input[field] !== undefined) data[field] = input[field];
    }
    if (input.phone !== undefined) data.phone = input.phone ? storablePhone(input.phone, hotel.phoneCountryCode) : null;
    if (input.email !== undefined) data.email = input.email ? input.email.toLowerCase() : null;
    if (input.tags !== undefined) data.tags = [...new Set(input.tags)];
    for (const field of ['gender', 'birthPlace', 'fatherName', 'motherName', 'residenceCountry', 'language', 'vipLevel']) {
      if (input[field] !== undefined) data[field] = input[field] ?? null;
    }
    if (input.memberships !== undefined) data.memberships = input.memberships;
    if (input.problem !== undefined) Object.assign(data, problemData(current, input.problem, { actor, now }));
    const identityTouched = ['idType', 'idNumber', 'nationality', 'birthDate'].some((field) => input[field] !== undefined);
    if (identityTouched || input.documentRead) {
      const next = {
        idType: input.idType !== undefined ? input.idType ?? null : current.idType,
        idNumber: input.idNumber !== undefined ? input.idNumber ?? null : current.idNumber,
        nationality: input.nationality !== undefined ? input.nationality ?? null : current.nationality,
        birthDate: input.birthDate !== undefined ? input.birthDate ?? null : current.birthDate,
      };
      // Yalnız uyruk gönderilmiş olabilir: karttaki belgeyle birlikte de geçerli kalmalı.
      const nationalityChanged = next.nationality !== current.nationality;
      if (nationalityChanged && next.idNumber) {
        const problem = next.nationality ? identityNumberError(next) : 'Belgesi olan kartta uyruk boş bırakılamaz';
        if (problem) throw new ValidationError(problem, { field: next.nationality ? 'idNumber' : 'nationality' });
      }
      Object.assign(data, next, identityReadFields({ current, next, documentRead: input.documentRead, today: toIsoDay(businessDate), actor, now, field: 'documentRead' }));
    }
    const updated = await tx.guest.update({ where: { id: guestId }, data });
    const audited = { ...data, ...(data.idNumber !== undefined ? { idNumber: maskIdNumber(data.idNumber) } : {}), ...(input.documentRead ? { readFromDocument: input.documentRead.via } : {}) };
    await recordAudit(tx, { hotelId, entity: 'Guest', entityId: guestId, action: 'UPDATE', after: audited });
    await stage('guest.card.updated', { hotelId, guestId });
    return updated;
  });
  return getGuestCard(hotelId, guest.id);
}

/**
 * Sorunlu işaretinin yazılacak alanları. Sebep düzeltilince işaretin tarihi ve koyanı değişmez; sebebi hiç yazılmamış
 * (eski etiketten gelen) işarette sebebi yazan kişi işareti üstlenir.
 * @param {{ problemAt: Date | null, problemReason: string | null }} current @param {{ reason: string } | null} problem
 * @param {{ actor: string, now: Date }} write
 */
function problemData(current, problem, { actor, now }) {
  if (!problem) return { problemAt: null, problemBy: null, problemReason: null };
  if (current.problemAt && current.problemReason) return { problemReason: problem.reason };
  return { problemAt: current.problemAt ?? now, problemBy: actor, problemReason: problem.reason };
}

/* ───────────────────────── Tercihler ───────────────────────── */

function toPreferenceDto(p) {
  return { id: p.id, category: p.category, value: p.value, source: p.source, confidence: p.confidence, lastConfirmedAt: p.lastConfirmedAt?.toISOString() ?? null, createdAt: p.createdAt.toISOString() };
}

export async function addPreference(hotelId, guestId, input) {
  await loadGuest(hotelId, guestId);
  const pref = await writeWithEvents(async (tx, stage) => {
    const created = await tx.guestPreference.create({
      data: { hotelId, guestId, category: input.category, value: input.value, source: input.source ?? 'STAFF', confidence: input.confidence ?? 'MEDIUM', lastConfirmedAt: new Date(), createdBy: currentActor() },
    });
    await recordAudit(tx, { hotelId, entity: 'GuestPreference', entityId: created.id, action: 'CREATE', after: { category: created.category, value: created.value } });
    await stage('guest.preference.updated', { hotelId, guestId });
    return created;
  });
  return toPreferenceDto(pref);
}

export async function updatePreference(hotelId, guestId, prefId, input) {
  const pref = await writeWithEvents(async (tx, stage) => {
    const current = await tx.guestPreference.findFirst({ where: { id: prefId, guestId, hotelId, deletedAt: null } });
    if (!current) throw new NotFoundError('Tercih bulunamadı');
    const data = {};
    for (const field of ['category', 'value', 'source', 'confidence']) if (input[field] !== undefined) data[field] = input[field];
    data.lastConfirmedAt = new Date();
    const updated = await tx.guestPreference.update({ where: { id: prefId }, data });
    await recordAudit(tx, { hotelId, entity: 'GuestPreference', entityId: prefId, action: 'UPDATE', after: data });
    await stage('guest.preference.updated', { hotelId, guestId });
    return updated;
  });
  return toPreferenceDto(pref);
}

export async function deletePreference(hotelId, guestId, prefId) {
  await writeWithEvents(async (tx, stage) => {
    const current = await tx.guestPreference.findFirst({ where: { id: prefId, guestId, hotelId, deletedAt: null } });
    if (!current) throw new NotFoundError('Tercih bulunamadı');
    await tx.guestPreference.update({ where: { id: prefId }, data: { deletedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'GuestPreference', entityId: prefId, action: 'DELETE' });
    await stage('guest.preference.updated', { hotelId, guestId });
  });
  return { id: prefId };
}

/* ───────────────────────── Notlar ───────────────────────── */

function toNoteDto(n) {
  return { id: n.id, body: n.body, pinned: n.pinned, createdBy: n.createdBy, createdAt: n.createdAt.toISOString() };
}

export async function addNote(hotelId, guestId, input) {
  await loadGuest(hotelId, guestId);
  const note = await writeWithEvents(async (tx, stage) => {
    const created = await tx.guestNote.create({ data: { hotelId, guestId, body: input.body, pinned: input.pinned ?? false, createdBy: currentActor() } });
    await recordAudit(tx, { hotelId, entity: 'GuestNote', entityId: created.id, action: 'CREATE' });
    await stage('guest.note.added', { hotelId, guestId });
    return created;
  });
  return toNoteDto(note);
}

export async function updateNote(hotelId, guestId, noteId, input) {
  const note = await writeWithEvents(async (tx) => {
    const current = await tx.guestNote.findFirst({ where: { id: noteId, guestId, hotelId, deletedAt: null } });
    if (!current) throw new NotFoundError('Not bulunamadı');
    const data = {};
    if (input.body !== undefined) data.body = input.body;
    if (input.pinned !== undefined) data.pinned = input.pinned;
    const updated = await tx.guestNote.update({ where: { id: noteId }, data });
    await recordAudit(tx, { hotelId, entity: 'GuestNote', entityId: noteId, action: 'UPDATE', after: data });
    return updated;
  });
  return toNoteDto(note);
}

export async function deleteNote(hotelId, guestId, noteId) {
  await writeWithEvents(async (tx) => {
    const current = await tx.guestNote.findFirst({ where: { id: noteId, guestId, hotelId, deletedAt: null } });
    if (!current) throw new NotFoundError('Not bulunamadı');
    await tx.guestNote.update({ where: { id: noteId }, data: { deletedAt: new Date() } });
    await recordAudit(tx, { hotelId, entity: 'GuestNote', entityId: noteId, action: 'DELETE' });
  });
  return { id: noteId };
}

/* ───────────────────────── Birleştirme ───────────────────────── */

/**
 * İki misafir kartını birleştirir: kaynağın bütün bağlı kayıtları (rezervasyon,
 * folyo, konuşma, istek, kayıp eşya, fatura, bekleme, bildirim, tercih, not)
 * hedefe taşınır; etiketler birleşir; `keep` ile seçilen alanlar hedefe yazılır;
 * kaynak kart silinir (soft-delete). Modül 69 (göç) de bu kuralı kullanır.
 *
 * @param {string} hotelId
 * @param {{ sourceId: string, targetId: string, keep?: object }} input
 */
export async function mergeGuests(hotelId, input) {
  const { sourceId, targetId, keep = {} } = input;
  if (sourceId === targetId) throw new ValidationError('Bir kaydı kendisiyle birleştiremezsiniz', { field: 'sourceId' });

  await writeWithEvents(async (tx, stage) => {
    const [source, target] = await Promise.all([
      tx.guest.findFirst({ where: { id: sourceId, hotelId, deletedAt: null } }),
      tx.guest.findFirst({ where: { id: targetId, hotelId, deletedAt: null } }),
    ]);
    if (!source) throw new NotFoundError('Birleştirilecek (kaynak) misafir bulunamadı');
    if (!target) throw new NotFoundError('Hedef misafir bulunamadı');

    // Öğrenci kartı (modül 65): misafir başına bir kart. İkisinde de varsa iki ayrı yurt geçmişi (veli, kayıt, kapı)
    // kendiliğinden birleştirilemez.
    const students = await tx.dormStudent.findMany({ where: { hotelId, guestId: { in: [sourceId, targetId] } }, select: { guestId: true } });
    if (students.length === 2) {
      throw new ConflictError('İki misafirin de öğrenci kartı var: yurt geçmişleri (veli, kayıt, kapı) kendiliğinden birleştirilemez; bu iki kartı birleştirmeyin.', 'DORM_STUDENT_CONFLICT');
    }
    if (students.length === 1 && students[0].guestId === sourceId) {
      await tx.dormStudent.updateMany({ where: { hotelId, guestId: sourceId }, data: { guestId: targetId } });
    }

    // Devremülk malik kartı (modül 66): misafir başına bir kart; ikisinde de varsa hisseler, puan ve cari ayrı — birleştirilmez.
    const owners = await tx.timeshareOwner.findMany({ where: { hotelId, guestId: { in: [sourceId, targetId] } }, select: { guestId: true } });
    if (owners.length === 2) {
      throw new ConflictError('İki misafirin de devremülk malik kartı var: hisseleri, puanları ve carileri kendiliğinden birleştirilemez; bu iki kartı birleştirmeyin.', 'TIMESHARE_OWNER_CONFLICT');
    }
    if (owners.length === 1 && owners[0].guestId === sourceId) {
      await tx.timeshareOwner.updateMany({ where: { hotelId, guestId: sourceId }, data: { guestId: targetId } });
    }

    // Hasta kartı (modül 68): misafir başına bir kart; ikisinde de varsa iki ayrı dosya (klinik veri, onay, plan) birleştirilmez.
    const clinicPatients = await tx.clinicPatient.findMany({ where: { hotelId, guestId: { in: [sourceId, targetId] } }, select: { guestId: true } });
    if (clinicPatients.length === 2) {
      throw new ConflictError('İki misafirin de hasta kartı (klinik dosyası) var: klinik veri, onay ve planlar kendiliğinden birleştirilemez; bu iki kartı birleştirmeyin.', 'CLINIC_PATIENT_CONFLICT');
    }
    if (clinicPatients.length === 1 && clinicPatients[0].guestId === sourceId) {
      await tx.clinicPatient.updateMany({ where: { hotelId, guestId: sourceId }, data: { guestId: targetId } });
    }

    // ReservationGuest: aynı rezervasyonda hedef zaten varsa kaynağın satırı çakışır → sil, kalanı taşı.
    await tx.$executeRaw`
      DELETE FROM "ReservationGuest" sg
       WHERE sg."hotelId" = ${hotelId} AND sg."guestId" = ${sourceId}
         AND EXISTS (SELECT 1 FROM "ReservationGuest" tg WHERE tg."reservationId" = sg."reservationId" AND tg."guestId" = ${targetId})`;
    await tx.reservationGuest.updateMany({ where: { hotelId, guestId: sourceId }, data: { guestId: targetId } });

    // Diğer tablolar: doğrudan taşınır.
    for (const model of GUEST_REASSIGN_MODELS) {
      await tx[model].updateMany({ where: { hotelId, guestId: sourceId }, data: { guestId: targetId } });
    }
    for (const [model, field] of Object.entries(GUEST_OWNER_FIELDS)) {
      await tx[model].updateMany({ where: { hotelId, [field]: sourceId }, data: { [field]: targetId } });
    }

    // Hedef alanları: keep'teki değerler + etiket birleşimi.
    const data = { tags: mergeTags(target.tags, source.tags) };
    for (const field of ['firstName', 'lastName', 'phone', 'email', 'nationality', 'idType', 'idNumber']) {
      if (keep[field] !== undefined) data[field] = keep[field];
    }
    // KBS ek alanları (modül 58): hedefte boşsa kaynaktaki kalır (bekleyen bildirim eksik bilgiye düşmesin).
    for (const field of ['gender', 'birthPlace', 'fatherName', 'motherName']) {
      if (!target[field] && source[field]) data[field] = source[field];
    }
    // Tanıma alanları (paket A): boş olan kaynaktan dolar; VIP'te üst seviye, sorunlu işareti hangi karttaysa kalır
    // (işaretli kartı temiz kartla birleştirmek işareti silmesin).
    for (const field of ['residenceCountry', 'language']) {
      if (!target[field] && source[field]) data[field] = source[field];
    }
    data.vipLevel = effectiveVipLevel(target.vipLevel, source.vipLevel);
    data.memberships = mergeMemberships(target.memberships, source.memberships);
    if (!target.problemAt && source.problemAt) Object.assign(data, { problemAt: source.problemAt, problemBy: source.problemBy, problemReason: source.problemReason });
    if (keep.birthDate !== undefined) data.birthDate = keep.birthDate ? new Date(`${keep.birthDate}T00:00:00.000Z`) : null;
    // "Kimlikten okundu" (modül 59) kalan kimlikle gider: kimlik hedefinki gibi kalırsa onun işareti, kaynağınki
    // seçildiyse kaynağın işareti; ikisine de uymayan karışık kimlik elle girilmiş sayılır.
    const finalIdentity = { idType: target.idType, idNumber: target.idNumber, nationality: target.nationality, birthDate: target.birthDate, ...data };
    const readOf = (row) => ({ idReadAt: row.idReadAt, idReadBy: row.idReadBy, idReadVia: row.idReadVia });
    if (!sameIdentity(finalIdentity, target)) {
      Object.assign(data, sameIdentity(finalIdentity, source) ? readOf(source) : { idReadAt: null, idReadBy: null, idReadVia: null });
    }
    // Kontak kişi (paket C): işaret hangi karttaysa kalır, boş alan kaynaktan dolar.
    data.isContactPerson = target.isContactPerson || source.isContactPerson;
    for (const field of ['company', 'jobTitle']) {
      if (!target[field] && source[field]) data[field] = source[field];
    }
    const merged = await tx.guest.update({ where: { id: targetId }, data });
    // Adresler ve ek iletişim taşınır; seçilmeyen telefon / e-posta da ek olarak kalır.
    await mergeGuestContacts(tx, hotelId, { source, target, merged });

    // Sadakat hesabı (modül 56): hedefte yoksa taşınır, varsa hareketler ve bakiye aktarılır.
    await mergeLoyaltyAccounts(tx, hotelId, sourceId, targetId);

    // Kaynağı sil.
    await tx.guest.update({ where: { id: sourceId }, data: { deletedAt: new Date() } });

    await recordAudit(tx, { hotelId, entity: 'Guest', entityId: targetId, action: 'UPDATE', after: { mergedFrom: sourceId, name: guestFullName({ firstName: data.firstName ?? target.firstName, lastName: data.lastName ?? target.lastName }) } });
    await stage('guest.card.merged', { hotelId, sourceId, targetId });
  });

  return getGuestCard(hotelId, targetId);
}

/**
 * Aynı belge numarasını taşıyan diğer kartlar (modül 59): kimlik okununca ya da yazılınca "bu belge başka kartta
 * kayıtlı" uyarısı. Uyruğu boş kart da eşleşir (girişteki refakatçi kuralı). İndeks: (hotelId, idNumber).
 * @param {string} hotelId @param {{ idNumber: string, nationality?: string | null, excludeGuestIds: string[] }} query
 */
export async function findIdentityMatches(hotelId, { idNumber, nationality, excludeGuestIds }) {
  const rows = await prisma.guest.findMany({
    where: {
      hotelId,
      deletedAt: null,
      idNumber,
      ...(excludeGuestIds.length ? { id: { notIn: excludeGuestIds } } : {}),
      ...(nationality ? { OR: [{ nationality }, { nationality: null }] } : {}),
    },
    orderBy: { createdAt: 'asc' },
    take: MAX_IDENTITY_MATCHES,
    select: { id: true, firstName: true, lastName: true, nationality: true, idType: true, idNumber: true, idReadAt: true },
  });
  return {
    items: rows.map((row) => ({
      id: row.id,
      name: guestFullName(row),
      nationality: row.nationality,
      idType: row.idType,
      idNumber: maskIdNumber(row.idNumber),
      readFromDocument: Boolean(row.idReadAt),
    })),
  };
}
