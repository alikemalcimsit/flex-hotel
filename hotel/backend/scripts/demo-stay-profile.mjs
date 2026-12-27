import * as contracts from '@hotelos/hotel-contracts';

/**
 * Demo: misafir tanıma ve rezervasyon kartı alanları (paket A) — VIP, sadık ve sorunlu misafir, konuşulan dil, üyelik,
 * walk-in ve pazar bölümü, voucher, ödeme şekli, tahmini saatler, ücretsiz oda, uyarılar, oda ücretini acentenin ödediği
 * konaklamaların ikinci penceresi.
 *
 * Rezervasyonlar yazıldıktan sonra, onlara bağlanan diğer demolardan önce çalışır. Kendi rastgele üretecini kullanır:
 * `demo-data.mjs`'nin ürettiği konaklama, fiyat ve misafirler değişmez.
 */

const LANGUAGE_OF = Object.freeze({ TR: 'tr', DE: 'de', GB: 'en', RU: 'ru', FR: 'fr', NL: 'nl', IT: 'it', SE: 'sv', PL: 'pl' });
const MEMBERSHIPS = Object.freeze([['Hilton Honors', 'HH'], ['Marriott Bonvoy', 'MB'], ['Miles&Smiles', 'TK'], ['World of Hyatt', 'WH']]);
/** VIP oranları (yüzde): 1 en üst seviye. */
const VIP_SHARES = Object.freeze([[1, 0.6], [2, 1.6], [3, 3]]);
const LOYAL_MIN_STAYS = 7;
/** Oda ücretini cariden ödeyen demo acente sayısı (diğerlerinin misafiri otelde öder). */
const ACCOUNT_AGENCIES = 3;
/** Saat ve ödeme şekli yakın konaklamalarda dolar; uzak tarihli rezervasyonda misafir henüz söylememiştir. */
const DETAIL_DAYS = 21;
const PROBLEM_REASONS = Object.freeze(['Geçen konaklamada odada sigara içti, 2 kez uyarıldı.', 'Minibar harcamasını çıkışta kabul etmedi, 1.150 TL silindi.']);
const ALERTS = Object.freeze([
  ['Depozitoyu nakit bırakacak, girişte isteyin.', ['CHECK_IN']],
  ['Evlilik yıl dönümü: odaya çiçek ve pasta gidecek.', ['CHECK_IN', 'IN_HOUSE']],
  ['Glütensiz kahvaltı istiyor, mutfağa haber verin.', ['CHECK_IN', 'IN_HOUSE']],
  ['Faturayı şirket adına kesin, bilgiler e-postada.', ['CHECK_OUT']],
  ['Tarih değişikliğini yalnız rezervasyon sahibi isteyebilir.', ['RESERVATION']],
  ['Bebek yatağı kiralandı, çıkışta geri alın.', ['IN_HOUSE', 'CHECK_OUT']],
]);
const DAY_MS = 86_400_000;

/** @param {{ prisma: any, hotelId: string, today: string, actor: string, codePrefix: string, seed: number }} input */
export async function seedStayProfileDemo({ prisma, hotelId, today, actor, codePrefix, seed }) {
  let state = seed;
  const rand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const day = (offset) => new Date(new Date(`${today}T00:00:00.000Z`).getTime() + offset * DAY_MS);
  const demoStay = { hotelId, confirmationCode: { startsWith: codePrefix } };

  // ── Misafirler: dil, ülke, üyelik, VIP, sadık ──
  const guests = await prisma.guest.findMany({
    where: { hotelId, tags: { has: 'demo' } },
    orderBy: { email: 'asc' },
    select: { id: true, nationality: true, _count: { select: { reservations: { where: { status: 'CHECKED_OUT' } } } } },
  });
  /** Aynı alanları alan misafirler tek sorguda yazılır. @type {Map<string, { data: object, ids: string[] }>} */
  const updates = new Map();
  const queue = (id, data) => {
    const key = JSON.stringify(data);
    if (!updates.has(key)) updates.set(key, { data, ids: [] });
    updates.get(key).ids.push(id);
  };
  const loyal = [];
  for (const [index, guest] of guests.entries()) {
    // Yurt dışında yaşayan Türk misafir: ülkesi farklı, dili Türkçe.
    const abroad = guest.nationality === 'TR' && rand() < 0.04;
    queue(guest.id, { language: LANGUAGE_OF[guest.nationality] ?? 'en', residenceCountry: abroad ? 'DE' : guest.nationality });
    let roll = rand() * 100;
    const vip = VIP_SHARES.find(([, share]) => (roll -= share) < 0);
    if (vip) queue(guest.id, { vipLevel: vip[0] });
    if (rand() < 0.03) {
      const [program, prefix] = pick(MEMBERSHIPS);
      queue(guest.id, { memberships: [{ program, number: `${prefix}${String(40_010_000 + index * 137)}` }] });
    }
    if (guest._count.reservations >= LOYAL_MIN_STAYS) loyal.push(guest.id);
  }
  for (const { data, ids } of updates.values()) await prisma.guest.updateMany({ where: { id: { in: ids } }, data });
  await prisma.guest.updateMany({ where: { id: { in: loyal } }, data: { tags: { push: contracts.LOYAL_GUEST_TAG } } });

  // ── Kaynak ve pazar bölümü ──
  const code = `${codePrefix}%`;
  // Geldiği gün açılan, ileri tarihe ait olmayan resepsiyon rezervasyonu: kapıdan gelen misafir.
  await prisma.$executeRaw`
    UPDATE "Reservation" SET "source" = 'WALK_IN', "marketSegment" = 'WALK_IN'
    WHERE "hotelId" = ${hotelId} AND "confirmationCode" LIKE ${code} AND "source" IN ('UI', 'PHONE') AND "promotionId" IS NULL
      AND "status" IN ('CHECKED_IN', 'CHECKED_OUT') AND "createdAt"::date = "checkIn"::date`;
  // Kalanı, rezervasyon servisinin kendiliğinden verdiği bölümle aynı (`defaultMarketSegment`).
  await prisma.$executeRaw`UPDATE "Reservation" SET "marketSegment" = 'ONLINE' WHERE "hotelId" = ${hotelId} AND "confirmationCode" LIKE ${code} AND "source" IN ('OTA', 'WIDGET')`;
  await prisma.$executeRaw`UPDATE "Reservation" SET "marketSegment" = 'GROUP' WHERE "hotelId" = ${hotelId} AND "confirmationCode" LIKE ${code} AND "groupId" IS NOT NULL`;
  await prisma.$executeRaw`UPDATE "Reservation" SET "marketSegment" = 'TOUR' WHERE "hotelId" = ${hotelId} AND "confirmationCode" LIKE ${code} AND "source" = 'AGENCY'`;
  await prisma.$executeRaw`
    UPDATE "Reservation" r SET "marketSegment" = 'CORPORATE' FROM "Guest" g
    WHERE g."id" = r."guestId" AND r."hotelId" = ${hotelId} AND r."confirmationCode" LIKE ${code} AND r."source" IN ('EMAIL', 'PHONE', 'UI')
      AND g."nationality" = 'TR' AND r."adults" = 1 AND r."checkOut"::date - r."checkIn"::date <= 3`;

  // ── Acente: voucher, acentenin numarası, oda ücretini kim öder ──
  // İçeride misafiri olan acenteler önce: folyodaki acente penceresi ve çıkıştaki cari aktarım ekranda görünsün.
  const allAgencies = await prisma.agency.findMany({
    where: { hotelId, createdBy: actor },
    orderBy: { code: 'asc' },
    select: { id: true, name: true, _count: { select: { reservations: { where: { status: 'CHECKED_IN' } } } } },
  });
  const agencies = allAgencies.sort((a, b) => b._count.reservations - a._count.reservations).slice(0, ACCOUNT_AGENCIES);
  await prisma.agency.updateMany({ where: { id: { in: agencies.map((agency) => agency.id) } }, data: { paysRoomOnAccount: true } });
  const agencyStays = await prisma.reservation.findMany({
    where: { ...demoStay, agencyId: { not: null }, checkOut: { gte: day(-60) } },
    select: { id: true, status: true, guestId: true, currency: true, agencyId: true, confirmationCode: true, createdAt: true, agency: { select: { code: true, name: true, paysRoomOnAccount: true } } },
  });
  const accountInHouse = [];
  for (const stay of agencyStays) {
    const number = stay.confirmationCode.replace(/\D/g, '');
    const voucherNo = `${stay.agency.code} ${stay.createdAt.getUTCFullYear()}/${number}`;
    const open = stay.status !== 'CHECKED_OUT';
    const onAccount = open && stay.agency.paysRoomOnAccount;
    await prisma.reservation.update({
      where: { id: stay.id },
      data: {
        voucherNo,
        voucherKey: contracts.normalizeVoucher(voucherNo),
        agencyReservationNo: `R-${Number(number) + 70_000}`,
        ...(open ? { plannedPayment: onAccount ? 'AGENCY' : 'CARD' } : {}),
      },
    });
    if (onAccount && stay.status === 'CHECKED_IN') accountInHouse.push(stay);
  }
  for (const stay of accountInHouse) await splitAgencyFolio(prisma, { hotelId, stay, actor });

  // ── Yakın konaklamalar: ödeme şekli ve saatler ──
  const near = await prisma.reservation.findMany({
    where: { ...demoStay, OR: [{ status: 'CHECKED_IN' }, { status: { in: ['CONFIRMED', 'PENDING'] }, checkIn: { gte: day(0), lt: day(DETAIL_DAYS) } }] },
    orderBy: [{ checkIn: 'asc' }, { confirmationCode: 'asc' }],
    select: { id: true, status: true, source: true, agencyId: true, guestId: true, roomId: true, promotionId: true, checkIn: true, guest: { select: { vipLevel: true, tags: true } } },
  });
  const half = (from, to) => `${String(from + Math.floor(rand() * (to - from))).padStart(2, '0')}:${rand() < 0.5 ? '00' : '30'}`;
  for (const stay of near) {
    const data = {
      ...(rand() < 0.6 ? { expectedArrivalTime: half(12, 23) } : {}),
      ...(rand() < 0.4 ? { expectedDepartureTime: half(7, 13) } : {}),
      ...(!stay.agencyId && rand() < 0.8 ? { plannedPayment: rand() < 0.7 ? 'CARD' : pick(['CASH', 'TRANSFER']) } : {}),
    };
    if (Object.keys(data).length) await prisma.reservation.update({ where: { id: stay.id }, data });
  }

  // ── Ücretsiz odalar: yaklaşan, promosyonsuz, doğrudan rezervasyonlar ──
  const upcoming = near.filter((stay) => stay.status === 'CONFIRMED');
  const direct = upcoming.filter((stay) => !stay.agencyId && !stay.promotionId && ['UI', 'PHONE', 'EMAIL'].includes(stay.source));
  const FREE = [['COMPLIMENTARY', 'Yönetim misafiri'], ['COMPLIMENTARY', 'Basın konaklaması'], ['HOUSE_USE', 'Personel konaklaması']];
  const free = FREE.map((entry, index) => [direct[index * 3], ...entry]).filter(([stay]) => stay);
  for (const [stay, marketSegment, priceNote] of free) {
    await prisma.reservationNight.updateMany({ where: { reservationId: stay.id }, data: { amount: '0.00' } });
    await prisma.reservation.update({ where: { id: stay.id }, data: { marketSegment, totalPrice: '0.00', priceMode: 'MANUAL', priceNote, plannedPayment: null } });
  }

  // ── Bu konaklamaya özel VIP, sorunlu misafir, uyarılar ──
  const used = new Set(free.map(([stay]) => stay.id));
  const take = (list, accept = () => true) => {
    const found = list.find((stay) => !used.has(stay.id) && accept(stay));
    if (found) used.add(found.id);
    return found;
  };
  const inHouse = near.filter((stay) => stay.status === 'CHECKED_IN');
  for (const vipLevel of [1, 2]) {
    const stay = take(upcoming, (row) => !row.guest.vipLevel);
    if (stay) await prisma.reservation.update({ where: { id: stay.id }, data: { vipLevel } });
  }
  for (const [index, list] of [upcoming, inHouse].entries()) {
    const stay = take(list, (row) => row.roomId && !row.guest.vipLevel && !row.guest.tags.includes(contracts.LOYAL_GUEST_TAG));
    if (stay) await prisma.guest.update({ where: { id: stay.guestId }, data: { problemAt: day(-40), problemBy: actor, problemReason: PROBLEM_REASONS[index] } });
  }
  let alerts = 0;
  for (const [index, [message, stages]] of ALERTS.entries()) {
    const stay = take(index % 2 === 0 ? upcoming : inHouse);
    if (!stay) continue;
    await prisma.reservationAlert.create({ data: { hotelId, reservationId: stay.id, message, stages, createdBy: actor } });
    alerts += 1;
  }
  return { vip: guests.length ? await prisma.guest.count({ where: { hotelId, vipLevel: { not: null } } }) : 0, loyal: loyal.length, agencyWindows: accountInHouse.length, free: free.length, alerts };
}

/** İçerideki acente misafirinin işlenmiş gecelerini acentenin penceresine ayırır (`folios/agency.js` ile aynı sonuç). */
async function splitAgencyFolio(prisma, { hotelId, stay, actor }) {
  const own = await prisma.folio.findFirst({ where: { hotelId, reservationId: stay.id, status: 'OPEN' }, select: { id: true, window: true, createdAt: true } });
  if (!own) return;
  await prisma.$transaction(async (tx) => {
    const agencyFolio = await tx.folio.create({
      data: { hotelId, reservationId: stay.id, guestId: stay.guestId, window: own.window + 1, payerName: stay.agency.name, payerAgencyId: stay.agencyId, currency: stay.currency, openedBy: actor, createdAt: own.createdAt },
      select: { id: true },
    });
    await tx.folioItem.updateMany({ where: { folioId: own.id, type: 'ROOM' }, data: { folioId: agencyFolio.id } });
    await tx.folioRoute.create({ data: { hotelId, reservationId: stay.id, type: 'ROOM', folioId: agencyFolio.id, createdBy: actor } });
    for (const id of [own.id, agencyFolio.id]) {
      await tx.$executeRaw`
        UPDATE "Folio" f SET "chargesTotal" = t."total", "balance" = t."total" - f."paymentsTotal"
        FROM (SELECT COALESCE(sum("total"), 0) AS "total" FROM "FolioItem" WHERE "folioId" = ${id}) t WHERE f."id" = ${id}`;
    }
  });
}
