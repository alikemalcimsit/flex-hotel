import { createHash, randomUUID } from 'node:crypto';
import { currentActor } from '@hotelos/core';
import { MIGRATION_BATCH, MIGRATION_CONTRACT_GROUPS, MIGRATION_NEW_AGENCY, MIGRATION_RESERVATION_BATCH, createAgencySchema, createReservationSchema, newAgencyCard, inHouseRemaining, parseMigrationRow, voucherCreateSchema } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { activateContract, createAgency, createContract, deleteContract, saveContractRates } from '../agencies/service.js';
import { advanceCursor, cursorEntity, firstCursor } from './cursor.js';
import { saveRowResults } from './row-results.js';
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
  // Toplu yazım (kart, kayıt, satır sonucu birer sorgu): 300 bin misafirde satır başına sorgu saatler sürerdi.
  const results = rows.filter((item) => done.has(item.sourceRef)).map((row) => ({ id: row.id, status: 'IMPORTED', targetId: done.get(row.sourceRef) }));
  const guests = [];
  const records = [];
  for (const [index, row] of pending.entries()) {
    const result = checked[index];
    if (result.status === 'ERROR') results.push({ id: row.id, status: 'FAILED', errors: result.errors });
    else if (result.status === 'SKIP') results.push({ id: row.id, status: 'SKIP', note: result.note });
    else {
      const id = randomUUID();
      guests.push({ id, ...guestRowData(hotelId, result.data) });
      records.push({ projectId, entity: 'GUESTS', sourceRef: row.sourceRef, targetId: id });
      results.push({ id: row.id, status: 'IMPORTED', targetId: id });
    }
  }
  await prisma.$transaction(async (tx) => {
    if (guests.length) await tx.guest.createMany({ data: guests });
    if (records.length) await tx.migrationRecord.createMany({ data: records });
    await saveRowResults(tx, results);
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
    // Pazar bölümü açıkça yazılır: kalanı 0 olan (önceden ödenmiş) konaklama "ücretsiz oda" değildir.
    const result = await createReservation(hotelId, { ...input, source: agencyId ? 'AGENCY' : 'MIGRATION', marketSegment: agencyId ? 'TOUR' : 'INDIVIDUAL' }, {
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

/** "YYYY-AA-GG" → gün başı Date (Prisma @db.Date). @param {string} day */
const dayDate = (day) => new Date(`${day}T00:00:00Z`);

/** Göçle açılan kontratın notu: tekrar çalıştırmada (kayıt yazılamadan kesilen tur) aynı kontrat bulunur. */
const contractMarker = (projectId, ref) => `Eski sistemden aktarıldı · kontrat no ${ref} · geçiş ${projectId.slice(0, 8)}`;

/**
 * Bir kontrat (aynı kontrat no'lu satırlar): kontrat ekranının servisleriyle taslak açılır, fiyat satırları yazılır, satışa
 * açılır (dönem / çakışma / acente kuralları orada da denetlenir). Kesintide yarım kalan taslak notundan bulunup sürdürülür;
 * açılmış ama kaydı yazılamamış kontrat yeniden açılmaz. İş kuralı hatasında taslak silinir, satırlar "aktarılamadı".
 * @param {string} hotelId @param {string} projectId @param {string} ref @param {any[]} rows @param {Map<string, string | null>} mappings
 */
async function importContract(hotelId, projectId, ref, rows, mappings) {
  const done = await prisma.migrationRecord.findUnique({ where: { projectId_entity_sourceRef: { projectId, entity: 'CONTRACTS', sourceRef: ref } } });
  if (done) {
    await prisma.migrationRow.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { status: 'IMPORTED', targetId: done.targetId } });
    return;
  }
  const lines = rows.map((row) => parseMigrationRow('CONTRACTS', row.data).data);
  const head = lines[0];
  const agencyId = mappings.get(`AGENCY:${mappingKey('AGENCY', head.agency)}`);
  const notes = contractMarker(projectId, ref);
  const header = { name: (head.name ?? `Kontrat ${ref}`).slice(0, 120), startDate: dayDate(head.startDate), endDate: dayDate(head.endDate), notes };
  let contractId = null;
  try {
    const earlier = await prisma.contract.findFirst({ where: { hotelId, agencyId, notes, status: { in: ['DRAFT', 'ACTIVE'] } }, select: { id: true } });
    contractId = earlier?.id ?? (await createContract(hotelId, agencyId, header)).id;
    let current = await prisma.contract.findFirst({ where: { id: contractId, hotelId }, select: { status: true, updatedAt: true } });
    if (current.status === 'DRAFT') {
      await saveContractRates(hotelId, contractId, {
        expectedUpdatedAt: current.updatedAt,
        rates: lines.map((line) => ({
          roomTypeId: mappings.get(`ROOM_TYPE:${mappingKey('ROOM_TYPE', line.roomType)}`),
          boardType: mappings.get(`BOARD:${mappingKey('BOARD', line.board)}`),
          startDate: dayDate(line.rateStart),
          endDate: dayDate(line.rateEnd),
          price: line.price,
        })),
      });
      current = await prisma.contract.findFirst({ where: { id: contractId, hotelId }, select: { status: true, updatedAt: true } });
      await activateContract(hotelId, contractId, { expectedUpdatedAt: current.updatedAt });
    }
    await prisma.$transaction([
      prisma.migrationRecord.upsert({
        where: { projectId_entity_sourceRef: { projectId, entity: 'CONTRACTS', sourceRef: ref } },
        create: { projectId, entity: 'CONTRACTS', sourceRef: ref, targetId: contractId },
        update: {},
      }),
      prisma.migrationRow.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { status: 'IMPORTED', targetId: contractId } }),
    ]);
  } catch (error) {
    if (!isRowError(error)) throw error;
    // Satışa açılamayan taslak bırakılmaz (dosya düzeltilip yeniden denenince yeniden açılır).
    if (contractId) {
      const draft = await prisma.contract.findFirst({ where: { id: contractId, hotelId, status: 'DRAFT' }, select: { updatedAt: true } });
      // Silinemezse (bu arada değişti) zarar yok: yeniden denemede notundan bulunup sürdürülür.
      if (draft) await deleteContract(hotelId, contractId, { expectedUpdatedAt: draft.updatedAt }).catch(() => {});
    }
    const message = String(error.message).slice(0, 300);
    await prisma.migrationRow.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { status: 'FAILED', errors: [{ field: '', message }] } });
  }
}

/**
 * Kontrat partisi: sıradaki kontrat no'ları (provada OK çıkan), her biri bütün satırlarıyla.
 * @param {string} hotelId @param {string} projectId @param {any} state
 * @returns {Promise<any | null>} yeni imleç; kontrat kalmadıysa null
 */
async function importContracts(hotelId, projectId, state) {
  const refs = (
    await prisma.$queryRaw`
      SELECT DISTINCT "sourceRef" AS ref FROM "MigrationRow"
       WHERE "projectId" = ${projectId} AND "entity" = 'CONTRACTS' AND "status" = 'OK' AND "sourceRef" IS NOT NULL
         AND (${state.ref}::text IS NULL OR "sourceRef" > ${state.ref}::text)
       ORDER BY 1 LIMIT ${MIGRATION_CONTRACT_GROUPS}`
  ).map((row) => row.ref);
  if (refs.length === 0) return null;
  const [rows, mappings] = await Promise.all([
    prisma.migrationRow.findMany({ where: { projectId, entity: 'CONTRACTS', sourceRef: { in: refs }, status: 'OK' }, orderBy: [{ sourceRef: 'asc' }, { rowIndex: 'asc' }], select: { id: true, rowIndex: true, sourceRef: true, data: true } }),
    mappingTable(projectId),
  ]);
  for (const ref of refs) await importContract(hotelId, projectId, ref, rows.filter((row) => row.sourceRef === ref), mappings);
  return { ...state, ref: refs.at(-1), processed: state.processed + rows.length };
}

/**
 * Eşlemede "yeni acente" seçilen kodlar için acente kartı açılır ve eşleme karta bağlanır (kontrat, rezervasyon, cari
 * bakiye bu karta yazılır). Aynı kodlu ya da adlı acente varsa (yarıda kalan deneme ya da bu arada elle açıldı) o kullanılır.
 * @param {string} hotelId @param {string} projectId
 */
async function openNewAgencies(hotelId, projectId) {
  const pending = await prisma.migrationMapping.findMany({ where: { projectId, domain: 'AGENCY', target: MIGRATION_NEW_AGENCY }, orderBy: { sourceCode: 'asc' } });
  for (const mapping of pending) {
    const card = newAgencyCard(mapping.sourceCode);
    // Ad büyük-küçük harf duyarsız ve tam eşleşme (ILIKE değil: "%" / "_" joker sayılmasın).
    const [existing] = await prisma.$queryRaw`
      SELECT "id" FROM "Agency" WHERE "hotelId" = ${hotelId} AND ("code" = ${card.code} OR lower("name") = lower(${card.name})) ORDER BY ("code" = ${card.code}) DESC LIMIT 1`;
    const agencyId =
      existing?.id ??
      (
        await createAgency(
          hotelId,
          createAgencySchema.parse({ code: card.code, name: card.name, notes: `Eski sistemden geçişte açıldı (kaynak: ${mapping.sourceCode}). Vergi, komisyon ve iletişim bilgilerini tamamlayın.` }),
        )
      ).id;
    await writeWithEvents(async (tx) => {
      await tx.migrationMapping.update({ where: { id: mapping.id }, data: { target: agencyId } });
      await recordAudit(tx, { hotelId, entity: 'MigrationProject', entityId: projectId, action: 'UPDATE', after: { mapping: { domain: 'AGENCY', sourceCode: mapping.sourceCode, target: agencyId, created: !existing } } });
    });
  }
}

/**
 * Uzun iş partisi. Kesme günü (`input.cutover`) aktarım başlarken sabitlenir: iş gece yarısını geçse de içerideki
 * konaklamaların kalan geceleri aynı güne göre hesaplanır.
 * @param {{ hotelId: string, input: { projectId: string, cutover?: string }, cursor: any }} context
 */
export async function runImport({ hotelId, input, cursor }) {
  const { projectId } = input;
  const state = cursor ?? firstCursor();
  // İlerleme imleçte (satır başına 350 bin satırı yeniden saymamak için): toplam aktarılacak satır bir kez sayılır.
  state.total ??= await prisma.migrationRow.count({ where: { projectId, status: 'OK' } });
  state.processed ??= 0;
  const entity = cursorEntity(state);
  const progress = { done: Math.min(state.processed, state.total), total: state.total, label: 'Aktarım' };
  if (!entity) return { cursor: state, progress, done: true };
  if (!state.agenciesOpened) {
    await openNewAgencies(hotelId, projectId);
    return { cursor: { ...state, agenciesOpened: true }, progress, done: false };
  }

  if (entity === 'CONTRACTS') {
    const next = await importContracts(hotelId, projectId, state);
    return { cursor: next ?? advanceCursor(state, entity), progress, done: false };
  }

  const rows = await prisma.migrationRow.findMany({
    // Yalnız aktarılacaklar: daha önce aktarılmışlar (kesme günü delta'sı) okunmaz.
    where: { projectId, entity, rowIndex: { gt: state.after }, status: 'OK' },
    orderBy: { rowIndex: 'asc' },
    take: entity === 'GUESTS' ? MIGRATION_BATCH : MIGRATION_RESERVATION_BATCH,
    select: { id: true, rowIndex: true, sourceRef: true, data: true, status: true },
  });
  if (rows.length === 0) return { cursor: advanceCursor(state, entity), progress, done: false };
  const next = { ...state, after: rows.at(-1).rowIndex, processed: state.processed + rows.length };

  if (entity === 'GUESTS') await importGuests(hotelId, projectId, rows);
  else {
    const mappings = await mappingTable(projectId);
    const cutover = input.cutover ?? (await getBusinessDate(hotelId)).toISOString().slice(0, 10);
    if (entity === 'AGENCY_BALANCES' || entity === 'INSTRUMENTS') {
      const importer = entity === 'AGENCY_BALANCES' ? importAgencyBalance : importInstrument;
      for (const row of rows) await importer(hotelId, projectId, row, mappings, cutover);
      return { cursor: next, progress, done: false };
    }
    const rooms = entity === 'IN_HOUSE' ? new Map((await prisma.room.findMany({ where: { hotelId, deletedAt: null }, select: { id: true, number: true } })).map((room) => [room.number, room])) : new Map();
    for (const row of rows) await importStay(entity, hotelId, projectId, row, mappings, cutover, rooms);
  }
  return { cursor: next, progress, done: false };
}
