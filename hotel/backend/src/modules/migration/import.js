import { createHash, randomUUID } from 'node:crypto';
import { currentActor } from '@hotelos/core';
import { MIGRATION_BATCH, MIGRATION_ENTITIES, MIGRATION_RESERVATION_BATCH, createReservationSchema, inHouseRemaining, parseMigrationRow, voucherCreateSchema } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ensureSettings, openPartnerAccount, postLedger } from '../accounting/shared.js';
import { createOpening, createVoucher } from '../accounting/vouchers.js';
import { lockLedgerAccounts } from '../../lib/locks.js';
import { writeWithEvents } from '../../lib/write.js';
import { postSpecs } from '../folios/posting.js';
import { applySystemRoomStateInTransaction } from '../rooms/service.js';
import { prisma } from '../../db.js';
import { getBusinessDate } from '../../lib/business-date.js';
import { AppError } from '../../lib/errors.js';
import { checkGuests, guestRowData } from '../data-import/guests.js';
import { createReservation } from '../reservations/service.js';
import { mappingKey, mappingTable } from './mappings.js';

/**
 * Aktarım (modül 69): provada OK çıkan satırlar, önce misafirler sonra rezervasyonlar. Uzun işin partisi olarak çalışır;
 * parti yarıda kesilse de tekrar çalıştırmada çift kayıt açılmaz:
 * - misafir: `MigrationRecord` (proje + kaynak no) aynı transaction'da yazılır;
 * - rezervasyon: istek kimliği kaynak nodan türetilir (`createReservation` aynı kimliği ikinci kez açmaz), kayıt
 *   `onCreated` ile aynı transaction'da.
 * Rezervasyon rezervasyon servisinden açılır (envanter kilidi, acente stop-sale, kapasite); fiyat kaynaktaki tutardır
 * (elle fiyat, gerekçe "Göç: <kaynak no>"). Yer yoksa onaya gitmez, satır "aktarılamadı" olur.
 */

/** (proje, kaynak no) → sabit UUID (sürüm 5 biçimi): aynı satır her denemede aynı istek kimliğini taşır. @param {string} seed */
export function stableUuid(seed) {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** İş kuralı hatası mı (satır "aktarılamadı" olur); değilse altyapı hatası (parti yeniden denenir). @param {any} error */
const isRowError = (error) => error instanceof AppError && error.statusCode < 500;

/** @param {string} projectId @param {string} entity @param {string[]} refs */
async function recordsFor(projectId, entity, refs) {
  const rows = await prisma.migrationRecord.findMany({ where: { projectId, entity, sourceRef: { in: refs } }, select: { sourceRef: true, targetId: true } });
  return new Map(rows.map((row) => [row.sourceRef, row.targetId]));
}

/**
 * Misafir partisi: kayıtlı olanlar işaretlenir; kalanlar güncel duruma göre yeniden denetlenir (arada açılan kart
 * çift olmasın) ve tek transaction'da kart + kayıt yazılır.
 * @param {string} hotelId @param {string} projectId @param {any[]} rows
 */
async function importGuests(hotelId, projectId, rows) {
  const done = await recordsFor(projectId, 'GUESTS', rows.map((row) => row.sourceRef));
  const pending = rows.filter((row) => !done.has(row.sourceRef));
  // Ham hücreler (provadaki gibi): `checkGuests` satırı kendi şemasıyla okur.
  const checked = await checkGuests(hotelId, pending.map((row) => row.data));
  await prisma.$transaction(async (tx) => {
    for (const row of rows.filter((item) => done.has(item.sourceRef))) {
      await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: done.get(row.sourceRef) } });
    }
    for (const [index, row] of pending.entries()) {
      const result = checked[index];
      if (result.status === 'ERROR') {
        await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: result.errors } });
        continue;
      }
      if (result.status === 'SKIP') {
        await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'SKIP', note: result.note } });
        continue;
      }
      const id = randomUUID();
      await tx.guest.create({ data: { id, ...guestRowData(hotelId, result.data) } });
      await tx.migrationRecord.create({ data: { projectId, entity: 'GUESTS', sourceRef: row.sourceRef, targetId: id } });
      await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: id } });
    }
  }, { timeout: 60_000 });
}

/**
 * İletişim bilgisi olmayan misafirin kartı (rezervasyon şeması telefon ya da e-posta ister; eski sistemlerde acente
 * misafirinin çoğunda yoktur). Kayıtla birlikte açılır: tekrar çalıştırmada ikinci kart açılmaz.
 * @param {string} hotelId @param {string} projectId @param {string} sourceRef @param {any} data
 */
async function contactlessGuest(hotelId, projectId, sourceRef, data, entity) {
  const key = `${entity === 'IN_HOUSE' ? 'H' : 'R'}:${sourceRef}`;
  const existing = await prisma.migrationRecord.findUnique({ where: { projectId_entity_sourceRef: { projectId, entity: 'GUESTS', sourceRef: key } } });
  if (existing) return existing.targetId;
  return prisma.$transaction(async (tx) => {
    const guest = await tx.guest.create({ data: { hotelId, firstName: data.firstName, lastName: data.lastName, nationality: data.nationality } });
    await tx.migrationRecord.create({ data: { projectId, entity: 'GUESTS', sourceRef: key, targetId: guest.id } });
    return guest.id;
  });
}

/**
 * İçerideki konaklamanın **sessiz girişi** (rezervasyonla aynı transaction'da): konaklama "içeride", oda dolu, folyo eski
 * sistemdeki açık bakiyeyle (vergisiz devir kalemi, gelir değil). `guest.checked_in` YAYINLANMAZ: misafir zaten içeride
 * — KBS bildirimi, kapı kartı, santral hattı, erken giriş ücreti ve teminat eski sistemde / otelde yapıldı.
 * @param {any} tx @param {(name: string, payload: object) => Promise<any>} stage
 * @param {{ hotelId: string, projectId: string, reservationId: string, roomId: string, sourceRef: string, balance: string, cutover: string, arrival: string }} input
 */
async function silentCheckIn(tx, stage, { hotelId, projectId, reservationId, roomId, sourceRef, balance, cutover, arrival }) {
  const now = new Date();
  const stay = await tx.reservation.update({
    where: { id: reservationId },
    data: { status: 'CHECKED_IN', checkedInAt: now, checkedInBy: currentActor(), confirmedAt: now },
    select: { id: true, guestId: true, currency: true },
  });
  await applySystemRoomStateInTransaction(tx, stage, hotelId, roomId, { occupancy: 'OCCUPIED' }, 'Eski sistemden geçiş: içerideki konaklama');
  if (Number(balance) !== 0) {
    await postSpecs(tx, stage, {
      hotelId,
      stays: new Map([[stay.id, stay]]),
      taxes: [],
      specs: [{
        reservationId: stay.id,
        // Fazla ödeme (eksi bakiye) folyoda alacak kalemidir: eksi tutar yalnız indirim türünde olur (FolioItem_amount_sign).
        // Gelir / yevmiye / fatura dışlaması kaynağa (`MIGRATION`) göre, türe göre değil.
        type: Number(balance) < 0 ? 'DISCOUNT' : 'OTHER',
        taxCategory: null,
        description: `Eski sistemden devir bakiyesi (${sourceRef})`.slice(0, 200),
        amount: balance,
        quantity: 1,
        serviceDate: cutover,
        source: 'MIGRATION',
        sourceKey: `migration:${projectId}:${sourceRef}`,
      }],
    });
  }
  await recordAudit(tx, { hotelId, entity: 'Reservation', entityId: stay.id, action: 'UPDATE', after: { status: 'CHECKED_IN', migratedFrom: sourceRef, previousSystemArrival: arrival, openingBalance: balance } });
}

/**
 * Tek rezervasyon / içerideki konaklama satırı. İş kuralı hatası satırı "aktarılamadı" yapar (gerekçeyle); altyapı hatası
 * fırlatılır. İçerideki konaklama bizde kesme gününden başlar (geçmiş geceler eski sistemde ücretlendi); fiyatı kalan
 * gecelere düşen pay.
 * @param {string} entity @param {string} hotelId @param {string} projectId @param {any} row @param {Map<string, string | null>} mappings @param {string} cutover
 * @param {Map<string, { id: string }>} rooms oda no → oda
 */
async function importStay(entity, hotelId, projectId, row, mappings, cutover, rooms) {
  const data = parseMigrationRow(entity, row.data).data;
  const inHouse = entity === 'IN_HOUSE';
  const remaining = inHouse ? inHouseRemaining(data, cutover) : null;
  if (inHouse && (!remaining || !rooms.get(data.roomNumber))) {
    const message = remaining ? `Oda ${data.roomNumber} bizde yok` : `Kesme günü (${cutover}) içeride değil`;
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: [{ field: '', message }] } });
    return;
  }
  const room = inHouse ? rooms.get(data.roomNumber) : null;
  const dotted = (day) => day.split('-').reverse().join('.');
  const agencyId = data.agency ? mappings.get(`AGENCY:${mappingKey('AGENCY', data.agency)}`) ?? null : null;
  const hasContact = Boolean(data.phone || data.email);
  try {
    const input = createReservationSchema.parse({
      guestId: hasContact ? null : await contactlessGuest(hotelId, projectId, row.sourceRef, data, entity),
      guest: hasContact ? { firstName: data.firstName, lastName: data.lastName, phone: data.phone, email: data.email, nationality: data.nationality } : null,
      roomTypeId: mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', data.roomType)}`),
      boardType: mappings.get(`BOARD:${mappingKey('BOARD', data.board)}`),
      adults: data.adults,
      children: data.children,
      checkIn: inHouse ? remaining.checkIn : data.checkIn,
      checkOut: data.checkOut,
      roomId: room?.id ?? null,
      status: 'CONFIRMED',
      source: agencyId ? 'AGENCY' : 'PHONE',
      agencyId,
      notes: inHouse ? [data.notes, `Eski sistemde giriş: ${dotted(data.checkIn)}`].filter(Boolean).join(' · ').slice(0, 500) : data.notes,
      requestId: stableUuid(`${projectId}:${entity}:${row.sourceRef}`),
      manualTotal: inHouse ? remaining.amount : data.total,
      priceNote: (inHouse ? `Göç: ${row.sourceRef} (kalan ${remaining.nights}/${remaining.totalNights} gece)` : `Göç: ${row.sourceRef}`).slice(0, 120),
    });
    // Doğrudan satış "Göç" kaynağıyla (raporlar ayırır); acente satışı acente kaynağında kalır (acente raporları).
    const result = await createReservation(hotelId, { ...input, source: agencyId ? 'AGENCY' : 'MIGRATION' }, {
      approvalAllowed: false,
      canOverridePrice: true,
      assignReason: 'Eski sistemden geçiş: içerideki konaklama',
      onCreated: async (tx, stage, reservationId) => {
        if (inHouse) await silentCheckIn(tx, stage, { hotelId, projectId, reservationId, roomId: room.id, sourceRef: row.sourceRef, balance: data.balance, cutover, arrival: data.checkIn });
        await tx.migrationRecord.create({ data: { projectId, entity, sourceRef: row.sourceRef, targetId: reservationId } });
      },
    });
    const reservationId = result.reservation?.id ?? result.reservationId;
    // Önceki denemede açılmış (aynı istek kimliği): kayıt eksikse tamamlanır.
    await prisma.migrationRecord.upsert({
      where: { projectId_entity_sourceRef: { projectId, entity, sourceRef: row.sourceRef } },
      create: { projectId, entity, sourceRef: row.sourceRef, targetId: reservationId },
      update: {},
    });
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: reservationId } });
  } catch (error) {
    if (!isRowError(error) && error?.name !== 'ZodError') throw error;
    const message = error?.name === 'ZodError' ? error.issues.map((issue) => issue.message).join('; ') : error.message;
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: [{ field: '', message: String(message).slice(0, 300) }] } });
  }
}

/**
 * Acente bakiyesi → muhasebede acentenin cari hesabına açılış fişi (artı: borç / alacağımız, eksi: alacak / borcumuz).
 * Fiş istek kimliğiyle idempotent. Muhasebe başlamamışsa kesme gününden başlar (açılış fişi bir önceki güne düşer);
 * acentenin carisi yoksa açılır.
 * @param {string} hotelId @param {string} projectId @param {any} row @param {Map<string, string | null>} mappings @param {string} cutover
 */
async function importAgencyBalance(hotelId, projectId, row, mappings, cutover) {
  const data = parseMigrationRow('AGENCY_BALANCES', row.data).data;
  const agencyId = mappings.get(`AGENCY:${mappingKey('AGENCY', data.sourceRef)}`);
  try {
    await ensureSettings(hotelId, cutover);
    const { accountId } = await openPartnerAccount(hotelId, { agencyId });
    const { voucher } = await createOpening(hotelId, {
      requestId: stableUuid(`${projectId}:AGENCY_BALANCES:${row.sourceRef}`),
      ledgerAccountId: accountId,
      side: Number(data.balance) > 0 ? 'DEBIT' : 'CREDIT',
      amount: data.balance.replace('-', ''),
      dueDate: data.dueDate,
      description: `Eski sistemden devir: ${data.sourceRef}`.slice(0, 200),
    });
    await prisma.$transaction([
      prisma.migrationRecord.upsert({
        where: { projectId_entity_sourceRef: { projectId, entity: 'AGENCY_BALANCES', sourceRef: row.sourceRef } },
        create: { projectId, entity: 'AGENCY_BALANCES', sourceRef: row.sourceRef, targetId: voucher.id },
        update: {},
      }),
      prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: voucher.id } }),
    ]);
  } catch (error) {
    if (!isRowError(error)) throw error;
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: [{ field: '', message: String(error.message).slice(0, 300) }] } });
  }
}

/** Bir önceki gün. @param {string} day */
const previousDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * Çek / senet → ön muhasebe portföyü. Normal yoldan doğar (alınan: tahsilat fişi, verilen: ödeme fişi — onay eşiğine
 * gitmez, göçün kendi dört göz onayı var); fiş carinin bakiyesini değiştirdiği için aynı tutarda **açılış** kaydı
 * ters yönde yazılır: carinin net bakiyesi değişmez (cari bakiyesi ayrıca aktarılır), yevmiyede alınan çek 101 ↔ 500,
 * verilen çek 500 ↔ 103. Fiş istek kimliğiyle, açılış kaydı kaynak anahtarıyla idempotent.
 * @param {string} hotelId @param {string} projectId @param {any} row @param {Map<string, string | null>} mappings @param {string} cutover
 */
async function importInstrument(hotelId, projectId, row, mappings, cutover) {
  const data = parseMigrationRow('INSTRUMENTS', row.data).data;
  const accountId = mappings.get(`ACCOUNT:${mappingKey('ACCOUNT', data.account)}`);
  const received = data.direction === 'RECEIVED';
  try {
    await ensureSettings(hotelId, cutover);
    const { voucher } = await createVoucher(
      hotelId,
      voucherCreateSchema.parse({
        requestId: stableUuid(`${projectId}:INSTRUMENTS:${row.rowIndex}:${row.sourceRef}`),
        type: received ? 'COLLECTION' : 'PAYMENT',
        date: cutover,
        ledgerAccountId: accountId,
        description: `Eski sistemden devir ${data.kind === 'CHEQUE' ? 'çek' : 'senet'} ${data.sourceRef}`,
        reference: data.sourceRef,
        lines: [{
          kind: received ? 'CHEQUE_IN' : 'CHEQUE_OUT',
          amount: data.amount,
          instrumentKind: data.kind,
          number: data.sourceRef,
          bankName: data.bankName,
          branch: data.branch,
          drawer: data.drawer,
          dueDate: data.dueDate,
          treasuryAccountId: data.treasury ? mappings.get(`TREASURY:${mappingKey('TREASURY', data.treasury)}`) : null,
        }],
      }),
      { skipApproval: true },
    );
    await writeWithEvents(async (tx, stage) => {
      await lockLedgerAccounts(tx, hotelId, [accountId]);
      const opening = await postLedger(tx, {
        hotelId,
        accountId,
        date: previousDay(cutover),
        debit: received ? data.amount : undefined,
        credit: received ? undefined : data.amount,
        description: `Devir ${data.kind === 'CHEQUE' ? 'çek' : 'senet'} ${data.sourceRef} açılışı (eski sistem)`,
        reference: data.sourceRef,
        sourceType: 'OPENING',
        sourceId: voucher.id,
        sourceKey: `MIGRATION:INSTRUMENT:${voucher.id}`,
        voucherId: voucher.id,
      });
      if (opening.created) await stage('accounting.posted', { hotelId, source: 'OPENING', sourceId: voucher.id, ledgerAccountIds: [accountId], treasuryAccountIds: [] });
      await tx.migrationRecord.upsert({
        where: { projectId_entity_sourceRef: { projectId, entity: 'INSTRUMENTS', sourceRef: `${row.rowIndex}:${row.sourceRef}` } },
        create: { projectId, entity: 'INSTRUMENTS', sourceRef: `${row.rowIndex}:${row.sourceRef}`, targetId: voucher.id },
        update: {},
      });
      await tx.migrationRow.update({ where: { id: row.id }, data: { status: 'IMPORTED', targetId: voucher.id } });
    });
  } catch (error) {
    if (!isRowError(error) && error?.name !== 'ZodError') throw error;
    const message = error?.name === 'ZodError' ? error.issues.map((issue) => issue.message).join('; ') : error.message;
    await prisma.migrationRow.update({ where: { id: row.id }, data: { status: 'FAILED', errors: [{ field: '', message: String(message).slice(0, 300) }] } });
  }
}

/**
 * Uzun iş partisi. Kesme günü (`input.cutover`) aktarım başlarken sabitlenir: iş gece yarısını geçse de içerideki
 * konaklamaların kalan geceleri aynı güne göre hesaplanır.
 * @param {{ hotelId: string, input: { projectId: string, cutover?: string }, cursor: any }} context
 */
export async function runImport({ hotelId, input, cursor }) {
  const state = cursor ?? { entityIndex: 0, after: -1 };
  const entity = MIGRATION_ENTITIES[state.entityIndex];
  const { projectId } = input;
  const progress = await importProgress(projectId);
  if (!entity) return { cursor: state, progress, done: true };

  const rows = await prisma.migrationRow.findMany({
    where: { projectId, entity, rowIndex: { gt: state.after }, status: { in: ['OK', 'IMPORTED'] } },
    orderBy: { rowIndex: 'asc' },
    take: entity === 'GUESTS' ? MIGRATION_BATCH : MIGRATION_RESERVATION_BATCH,
    select: { id: true, rowIndex: true, sourceRef: true, data: true, status: true },
  });
  if (rows.length === 0) return { cursor: { entityIndex: state.entityIndex + 1, after: -1 }, progress, done: false };

  if (entity === 'GUESTS') await importGuests(hotelId, projectId, rows.filter((row) => row.status === 'OK'));
  else {
    const mappings = await mappingTable(projectId);
    const cutover = input.cutover ?? (await getBusinessDate(hotelId)).toISOString().slice(0, 10);
    if (entity === 'AGENCY_BALANCES' || entity === 'INSTRUMENTS') {
      const importer = entity === 'AGENCY_BALANCES' ? importAgencyBalance : importInstrument;
      for (const row of rows.filter((item) => item.status === 'OK')) await importer(hotelId, projectId, row, mappings, cutover);
      return { cursor: { ...state, after: rows.at(-1).rowIndex }, progress, done: false };
    }
    const rooms = entity === 'IN_HOUSE' ? new Map((await prisma.room.findMany({ where: { hotelId, deletedAt: null }, select: { id: true, number: true } })).map((room) => [room.number, room])) : new Map();
    for (const row of rows.filter((item) => item.status === 'OK')) await importStay(entity, hotelId, projectId, row, mappings, cutover, rooms);
  }
  return { cursor: { ...state, after: rows.at(-1).rowIndex }, progress, done: false };
}

/** @param {string} projectId */
async function importProgress(projectId) {
  const [total, done] = await Promise.all([
    prisma.migrationRow.count({ where: { projectId, status: { in: ['OK', 'IMPORTED', 'FAILED'] } } }),
    prisma.migrationRow.count({ where: { projectId, status: { in: ['IMPORTED', 'FAILED'] } } }),
  ]);
  return { done, total, label: 'Aktarım' };
}
