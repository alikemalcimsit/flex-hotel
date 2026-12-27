import { randomUUID } from 'node:crypto';

/**
 * Demo: folyo ve çıkış (paket B) — müşteri hesapları (firma, spa üyesi), grup ana hesabı (içeride olan ve gelecek grup),
 * planlı hizmetler, misafir adına ödeme, bölünmüş kalem, harcamaya kapalı oda (en sonda, `blockChargesDemo`).
 *
 * Kayıtlar ekranın kullandığı servislerle açılır: kurallar, vergiler ve toplamlar gerçek akışla aynıdır. Restoran
 * demosundan sonra, ön muhasebeden önce çalışır (muhasebe bu ödeme ve gelirleri de işler).
 */

const COMPANY = Object.freeze({ name: 'Kaya Mimarlık Ltd. Şti.', phone: '+90 242 555 01 40', email: 'muhasebe@kayamimarlik.example', note: 'Hafta içi öğle yemeği anlaşması; ay sonunda havaleyle öder.' });
const MEMBER = Object.freeze({ name: 'Nermin Soylu', phone: '+90 532 555 01 41', email: 'nermin.soylu@example.com', note: 'Yıllık spa üyesi; aldığı hizmetleri ay sonunda kartla öder.' });
/** Firmanın öğle yemekleri: kaç gün önce, kaç kişi. */
const LUNCHES = Object.freeze([[17, 4], [16, 5], [13, 4], [11, 6], [9, 3], [6, 5], [4, 4], [2, 5]]);
const LUNCH_PRICE = 420;
const MEMBER_CHARGES = Object.freeze([['SPA', 'Klasik masaj (60 dk)', 1850, 12], ['SPA', 'Cilt bakımı', 1400, 7], ['FNB', 'Vitamin bar', 265, 7], ['SPA', 'Klasik masaj (60 dk)', 1850, 3]]);
const IN_HOUSE_GROUP = 'Bursa Tekstil Bayi Buluşması';
const IN_HOUSE_ROOMS = 4;
const COMING_GROUP = 'Anadolu Kardiyoloji Kongresi';
/** Katılımcılar kendi adıyla; son iki oda çift kişilik. */
const COMING_GUESTS = Object.freeze([
  ['Dr. Ayhan', 'Tekin', 1], ['Dr. Burcu', 'Sönmez', 1], ['Dr. Cem', 'Aydın', 1], ['Dr. Derya', 'Polat', 1], ['Dr. Emrah', 'Güneş', 1], ['Dr. Figen', 'Uslu', 1], ['Prof. Dr. Gürkan', 'Ateş', 2], ['Prof. Dr. Hale', 'Yücel', 2],
]);
/** Kongrenin deneneceği başlangıçlar (bugünden gün): ilk yeri olan alınır. */
const COMING_STARTS = Object.freeze([12, 16, 19, 23, 27, 33, 40, 47, 54]);
const COMING_NIGHTS = 3;
const PAID_OUTS = Object.freeze([['Havalimanı taksisi', '780', 'TKS-4417'], ['Odaya çiçek (doğum günü)', '950', 'CCK-0092']]);

/**
 * @param {{ prisma: any, core: any, contracts: any, hotelId: string, today: string, actor: string, codePrefix: string, addDays: (day: string, n: number) => string }} input
 */
export async function seedCheckoutDemo({ prisma, core, contracts, hotelId, today, actor, codePrefix, addDays }) {
  const accounts = await import('../src/modules/house-accounts/service.js');
  const groups = await import('../src/modules/house-accounts/group.js');
  const folios = await import('../src/modules/folios/service.js');
  const extras = await import('../src/modules/folios/stay-extras.js');
  const splitting = await import('../src/modules/folios/split.js');
  const payments = await import('../src/modules/payments/service.js');
  const reservations = await import('../src/modules/reservations/service.js');
  const as = (fn) => core.runWithContext({ correlationId: randomUUID(), actor }, fn);
  const dayOf = (iso) => new Date(`${iso}T00:00:00.000Z`);
  const skipped = [];

  const openFolio = (where) => prisma.folio.findFirst({ where: { hotelId, status: 'OPEN', payerAgencyId: null, ...where }, orderBy: { window: 'asc' }, select: { id: true, balance: true } });
  /** Harcamayı servis yazar; geçmiş güne ait demo kaydının günü sonradan geri alınır. */
  const charge = async (folioId, { type, description, amount, quantity = 1, daysAgo }) => {
    const requestId = randomUUID();
    await as(() => folios.postCharge(hotelId, folioId, contracts.postChargeSchema.parse({ requestId, type, description, amount: String(amount), quantity })));
    const day = addDays(today, -daysAgo);
    await prisma.folioItem.updateMany({ where: { hotelId, sourceKey: `manual:${requestId}` }, data: { serviceDate: dayOf(day), postedAt: new Date(`${day}T11:30:00.000Z`) } });
  };
  const pay = (folioId, body) => as(() => payments.receivePayment(hotelId, folioId, contracts.receivePaymentSchema.parse({ requestId: randomUUID(), ...body })));
  const createAccount = (kind, data) => as(() => accounts.createAccount(hotelId, contracts.createHouseAccountSchema.parse({ requestId: randomUUID(), kind, ...data })));

  // ── Müşteri hesapları ──
  const company = await createAccount('COMPANY', COMPANY);
  const companyFolio = await openFolio({ houseAccountId: company.account.id });
  for (const [daysAgo, people] of LUNCHES) await charge(companyFolio.id, { type: 'FNB', description: 'Öğle yemeği (anlaşmalı menü)', amount: LUNCH_PRICE, quantity: people, daysAgo });
  const member = await createAccount('PERSON', MEMBER);
  const memberFolio = await openFolio({ houseAccountId: member.account.id });
  for (const [type, description, amount, daysAgo] of MEMBER_CHARGES) await charge(memberFolio.id, { type, description, amount, daysAgo });
  await pay(memberFolio.id, { method: 'CARD', amount: '2000', reference: 'SLP730114' });

  // ── İçerideki konaklamalar: acentesiz, ödemesi alınmamış olanlar gruba; diğerleri tek tek örneklere ──
  const inHouse = await prisma.reservation.findMany({
    where: { hotelId, status: 'CHECKED_IN', confirmationCode: { startsWith: codePrefix }, agencyId: null, groupId: null, checkOut: { gt: dayOf(today) }, roomId: { not: null } },
    orderBy: [{ checkOut: 'desc' }, { confirmationCode: 'asc' }],
    select: { id: true, checkIn: true, checkOut: true, source: true, folios: { where: { status: 'OPEN' }, select: { id: true, balance: true, paymentsTotal: true } } },
  });
  const used = new Set();
  const take = (accept) => {
    const found = inHouse.find((stay) => !used.has(stay.id) && stay.folios.length === 1 && accept(stay));
    if (found) used.add(found.id);
    return found;
  };
  const nightsLeft = (stay) => Math.round((stay.checkOut.getTime() - dayOf(today).getTime()) / 86_400_000);

  // ── Grup ana hesabı: içerideki grup (oda ücretleri ana hesapta), ekstralar odalarda ──
  // Grup birlikte çıkar: aynı gün çıkacak uygun konaklaması en çok olan gün seçilir.
  const byDeparture = new Map();
  for (const stay of inHouse) {
    if (stay.folios.length !== 1 || Number(stay.folios[0].paymentsTotal) !== 0 || stay.source === 'OTA') continue;
    const day = core.toIsoDay(stay.checkOut);
    byDeparture.set(day, [...(byDeparture.get(day) ?? []), stay]);
  }
  const members = ([...byDeparture.values()].sort((a, b) => b.length - a.length)[0] ?? []).slice(0, IN_HOUSE_ROOMS);
  for (const stay of members) used.add(stay.id);
  let groupRooms = 0;
  if (members.length >= 2) {
    const group = await prisma.reservationGroup.create({ data: { hotelId, code: `${codePrefix}GRP1`, name: IN_HOUSE_GROUP, createdBy: actor }, select: { id: true } });
    const ids = members.map((stay) => stay.id);
    await prisma.reservation.updateMany({ where: { id: { in: ids } }, data: { groupId: group.id, marketSegment: 'GROUP' } });
    await as(() => groups.setGroupAccount(hotelId, group.id, { routeTypes: ['ROOM'] }));
    const master = await openFolio({ houseAccount: { groupId: group.id } });
    const nights = await prisma.folioItem.findMany({ where: { hotelId, type: 'ROOM', reservationId: { in: ids }, folioId: { in: members.map((stay) => stay.folios[0].id) } }, select: { id: true, folioId: true } });
    for (const { folios: [own] } of members) {
      const itemIds = nights.filter((item) => item.folioId === own.id).map((item) => item.id);
      if (itemIds.length) await as(() => folios.transferItems(hotelId, own.id, { itemIds, targetFolioId: master.id }));
    }
    await pay(master.id, { method: 'TRANSFER', amount: '25000', reference: 'EFT-20418', note: 'Grup ön ödemesi' });
    groupRooms = members.length;
  } else skipped.push('içerideki grup');

  // ── Gelecek kongre: ana hesap rezervasyonla açılır, odaları resepsiyon toplu verir ──
  const roomType = await prisma.roomType.findFirst({ where: { hotelId, deletedAt: null }, orderBy: { basePrice: 'asc' }, select: { id: true } });
  let coming = null;
  for (const offset of COMING_STARTS) {
    const checkIn = addDays(today, offset);
    try {
      coming = await as(() =>
        reservations.createGroupReservation(
          hotelId,
          contracts.createGroupReservationSchema.parse({
            requestId: randomUUID(),
            guest: { firstName: 'Elif', lastName: 'Aksoy', phone: '+905325550142', email: 'elif.aksoy@example.com', nationality: 'TR' },
            groupName: COMING_GROUP,
            checkIn,
            checkOut: addDays(checkIn, COMING_NIGHTS),
            source: 'PHONE',
            status: 'CONFIRMED',
            marketSegment: 'CONGRESS',
            masterAccount: { routeTypes: ['ROOM', 'FNB'] },
            lines: COMING_GUESTS.map(([firstName, lastName, adults]) => ({ roomTypeId: roomType.id, boardType: 'BB', quantity: 1, adults, children: 0, guest: { firstName, lastName, nationality: 'TR' } })),
          }),
          { approvalAllowed: false },
        ),
      );
      break;
    } catch (error) {
      if (error.code !== 'NO_AVAILABILITY') throw error;
    }
  }
  let congressRooms = 0;
  if (coming) {
    const groupId = coming.reservation.group.id;
    const rows = await prisma.reservation.findMany({ where: { hotelId, groupId }, orderBy: { confirmationCode: 'asc' }, select: { id: true, guestId: true } });
    // Demo kayıtları bu önekle tanınır ve sıfırlanır.
    for (const [index, row] of rows.entries()) await prisma.reservation.update({ where: { id: row.id }, data: { confirmationCode: `${codePrefix}K${String(index + 1).padStart(5, '0')}` } });
    await prisma.reservationGroup.update({ where: { id: groupId }, data: { code: `${codePrefix}GRP2` } });
    await prisma.guest.updateMany({ where: { id: { in: rows.map((row) => row.guestId) }, NOT: { tags: { has: 'demo' } } }, data: { tags: { push: 'demo' } } });
    congressRooms = rows.length;
  } else skipped.push('kongre (yer yok)');

  // ── Planlı hizmetler ──
  let services = 0;
  const plan = async (stay, data) => {
    if (!stay) return;
    const toDate = core.toIsoDay(new Date(stay.checkOut.getTime() - 86_400_000));
    await as(() => extras.createStayService(hotelId, stay.id, contracts.createStayServiceSchema.parse({ requestId: randomUUID(), fromDate: today, toDate, ...data })));
    services += 1;
  };
  await plan(take((row) => nightsLeft(row) >= 2), { type: 'OTHER', description: 'Otopark (vale)', amount: '350' });
  await plan(take((row) => nightsLeft(row) >= 4), { type: 'OTHER', description: 'Bebek bakıcısı (3 saat)', amount: '1200', weekdays: weekdaysFrom(today, contracts) });

  // ── Misafir adına ödeme ──
  let paidOuts = 0;
  for (const [note, amount, reference] of PAID_OUTS) {
    const stay = take(() => true);
    if (!stay) continue;
    await as(() => payments.recordPaidOut(hotelId, stay.folios[0].id, contracts.paidOutSchema.parse({ requestId: randomUUID(), amount, reference, note })));
    paidOuts += 1;
  }

  // ── Bölünmüş kalem: yemeğin yarısı arkadaşının hesabında ──
  const shared = take((row) => Number(row.folios[0].balance) > 0);
  const meal = shared && (await prisma.folioItem.findFirst({ where: { folioId: shared.folios[0].id, type: 'FNB', voidedAt: null }, orderBy: { total: 'desc' }, select: { id: true } }));
  if (meal) {
    await as(() =>
      splitting.splitItem(hotelId, shared.folios[0].id, meal.id, contracts.splitItemSchema.parse({ requestId: randomUUID(), share: { mode: 'PERCENT', percent: '50' }, newFolio: true, payerName: 'Can Er' })),
    );
  }

  return { accounts: 2, groupRooms, congressRooms, services, paidOuts, skipped };
}

/**
 * Harcamaya kapalı oda: içerideki en yüksek bakiye. Oda hesabına yazan bütün demo adımlarından (oda servisi, spa…)
 * **sonra** çağrılır; kapalı odaya onlar da yazamaz.
 *
 * @param {{ prisma: any, core: any, hotelId: string, actor: string, codePrefix: string }} input
 * @returns {Promise<string | null>} oda numarası
 */
export async function blockChargesDemo({ prisma, core, hotelId, actor, codePrefix }) {
  const extras = await import('../src/modules/folios/stay-extras.js');
  const folio = await prisma.folio.findFirst({
    where: { hotelId, status: 'OPEN', payerAgencyId: null, balance: { gt: 0 }, reservation: { status: 'CHECKED_IN', groupId: null, roomId: { not: null }, confirmationCode: { startsWith: codePrefix } } },
    orderBy: { balance: 'desc' },
    select: { reservationId: true, reservation: { select: { room: { select: { number: true } } } } },
  });
  if (!folio) return null;
  await core.runWithContext({ correlationId: randomUUID(), actor }, () => extras.setChargeBlock(hotelId, folio.reservationId, { blocked: true, reason: 'Yüksek bakiye' }));
  return folio.reservation.room.number;
}

/** Bebek bakıcısının geleceği iki gün: yarın ve üç gün sonra (hafta günü olarak). */
function weekdaysFrom(today, contracts) {
  const base = new Date(`${today}T00:00:00.000Z`).getTime();
  return [1, 3].map((offset) => contracts.isoWeekday(new Date(base + offset * 86_400_000).toISOString().slice(0, 10)));
}

/**
 * Demo hesapları ve grupları siler. Personelin açtığı hesap durur; yalnızca silinecek demo misafirle bağı çözülür.
 * Rezervasyon ve folyo silmelerinden **önce** çağrılır.
 *
 * @param {any} tx @param {string} hotelId @param {string} actor @param {string} codePrefix
 */
export async function resetCheckoutDemo(tx, hotelId, actor, codePrefix) {
  const run = (sql) => tx.$executeRawUnsafe(sql, hotelId, actor);
  const stays = `(SELECT "id" FROM "Reservation" WHERE "hotelId" = $1 AND "confirmationCode" LIKE '${codePrefix}%')`;
  const groups = `(SELECT "id" FROM "ReservationGroup" WHERE "hotelId" = $1 AND "createdBy" = $2)`;
  const accounts = `(SELECT "id" FROM "HouseAccount" WHERE "hotelId" = $1 AND ("createdBy" = $2 OR "groupId" IN ${groups}))`;
  const folios = `(SELECT "id" FROM "Folio" WHERE "houseAccountId" IN ${accounts})`;
  const guests = `(SELECT "id" FROM "Guest" WHERE "hotelId" = $1 AND 'demo' = ANY("tags"))`;
  await run(`DELETE FROM "StayService" WHERE "hotelId" = $1 AND ("createdBy" = $2 OR "reservationId" IN ${stays})`);
  // Bölünen kalemin payı aslına kısıtlı bağlı: silme sırası önemsiz kalsın.
  await run(`UPDATE "FolioItem" SET "splitFromId" = NULL WHERE "splitFromId" IS NOT NULL AND ("folioId" IN ${folios} OR ("hotelId" = $1 AND "reservationId" IN ${stays}))`);
  await run(`DELETE FROM "PosRoomCharge" WHERE "houseAccountId" IN ${accounts}`);
  await run(`DELETE FROM "FolioRoute" WHERE "folioId" IN ${folios}`);
  await run(`DELETE FROM "Invoice" WHERE "folioId" IN ${folios}`);
  await run(`DELETE FROM "Payment" WHERE "folioId" IN ${folios} AND "reversalOfId" IS NOT NULL`);
  await run(`DELETE FROM "Payment" WHERE "folioId" IN ${folios}`);
  await run(`UPDATE "FolioItem" SET "transferredFromFolioId" = NULL WHERE "transferredFromFolioId" IN ${folios}`);
  await run(`DELETE FROM "FolioItem" WHERE "folioId" IN ${folios} AND "reversalOfId" IS NOT NULL`);
  await run(`DELETE FROM "FolioItem" WHERE "folioId" IN ${folios}`);
  await run(`UPDATE "Folio" SET "mergedIntoId" = NULL WHERE "mergedIntoId" IN ${folios}`);
  await run(`DELETE FROM "Folio" WHERE "id" IN ${folios}`);
  await run(`DELETE FROM "HouseAccount" WHERE "id" IN ${accounts}`);
  await run(`DELETE FROM "ReservationGroup" WHERE "id" IN ${groups}`);
  await run(`UPDATE "Folio" SET "guestId" = NULL WHERE "hotelId" = $1 AND "houseAccountId" IS NOT NULL AND "guestId" IN ${guests} AND $2::text IS NOT NULL`);
  await run(`UPDATE "HouseAccount" SET "guestId" = NULL WHERE "hotelId" = $1 AND "guestId" IN ${guests} AND $2::text IS NOT NULL`);
}
