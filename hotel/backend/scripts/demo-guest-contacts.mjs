/**
 * Demo: misafirin adresleri, ek telefon / e-postası ve kontak kişiler (paket C). Şirketi adına görüşülen altı misafir
 * satış ekibinin listesinde; birkaç misafirin ev ya da fatura adresi kayıtlı, bugün çıkacak birinin ikisi de.
 *
 * Rezervasyonlardan sonra, faturalardan önce çalışır: demo faturaları misafirin kayıtlı adresini alır.
 */

const DAY_MS = 86_400_000;
/** Vergi noları denetim haneli uydurma numaralardır (`demoVkn`). */
const COMPANIES = Object.freeze([
  ['Anka Yazılım', 'Anka Yazılım ve Danışmanlık A.Ş.', 'Satın alma müdürü', 'Çankaya', 'Üniversiteler Mah. 1597. Cad. 3', 'Çankaya', 'Ankara', '06800'],
  ['Bosfor Tekstil', 'Bosfor Tekstil San. ve Tic. Ltd. Şti.', 'Genel müdür yardımcısı', 'Merter', 'Fatih Cad. 41', 'Güngören', 'İstanbul', '34169'],
  ['Ege Medikal', 'Ege Medikal Ürünler A.Ş.', 'Etkinlik sorumlusu', 'Bornova', 'Ankara Asfaltı 118', 'Bornova', 'İzmir', '35100'],
  ['Kuzey Enerji', 'Kuzey Enerji Yatırımları A.Ş.', 'İnsan kaynakları müdürü', 'Ostim', '1230. Sokak 14', 'Yenimahalle', 'Ankara', '06374'],
  ['Marmara İlaç', 'Marmara İlaç Pazarlama A.Ş.', 'Bölge müdürü', 'Kozyatağı', 'İnönü Cad. 72', 'Kadıköy', 'İstanbul', '34742'],
  ['Toros Gıda', 'Toros Gıda Dağıtım Ltd. Şti.', 'Satış direktörü', 'Seyhan', 'Turhan Cemal Beriker Blv. 210', 'Seyhan', 'Adana', '01120'],
]);
const HOMES = Object.freeze([
  ['Lale Sokak 3/8', 'Kadıköy', 'İstanbul', '34710'], ['Gül Sokak 14', 'Çankaya', 'Ankara', '06540'], ['1382. Sokak 27/5', 'Konak', 'İzmir', '35220'],
  ['Zübeyde Hanım Cad. 9', 'Nilüfer', 'Bursa', '16110'], ['Kıbrıs Şehitleri Cad. 55', 'Muratpaşa', 'Antalya', '07100'], ['Barbaros Mah. 12. Sokak 6', 'Ataşehir', 'İstanbul', '34746'],
]);
const HOMES_SHARE = 5;

/** Geçerli denetim haneli demo vergi no. @param {number} seed */
export function demoVkn(seed) {
  const digits = [...String(100_000_000 + ((seed * 3_141_593) % 899_999_999)).slice(0, 9)].map(Number);
  let total = 0;
  for (let index = 0; index < 9; index += 1) {
    const shifted = (digits[index] + 10 - (index + 1)) % 10;
    total += shifted === 9 ? 9 : (shifted * 2 ** (10 - (index + 1))) % 9;
  }
  return [...digits, (10 - (total % 10)) % 10].join('');
}

/** @param {{ prisma: any, contracts: any, hotelId: string, today: string, actor: string, codePrefix: string }} input */
export async function seedGuestContactsDemo({ prisma, contracts, hotelId, today, actor, codePrefix }) {
  const day = (offset) => new Date(new Date(`${today}T00:00:00.000Z`).getTime() + offset * DAY_MS);
  const company = (index) => {
    const [, companyName, , taxOffice, street, district, city, postalCode] = COMPANIES[index];
    return { kind: 'BILLING', companyName, taxOffice, taxNumber: demoVkn(index + 11), street, district, city, postalCode, country: 'TR' };
  };
  const home = (index) => {
    const [street, district, city, postalCode] = HOMES[index % HOMES.length];
    return { kind: 'HOME', street, district, city, postalCode, country: 'TR' };
  };
  /** @type {any[]} */
  const addresses = [];
  const add = (guestId, rows) => rows.forEach((row, position) => addresses.push({ hotelId, guestId, position, createdBy: actor, ...row }));

  // ── Kontak kişiler: kendi rezervasyonunu yapan, en az bir kez kalmış iş misafirleri ──
  const business = await prisma.guest.findMany({
    where: {
      hotelId, tags: { has: 'demo' }, nationality: 'TR', phone: { not: null }, problemAt: null,
      reservations: { some: { marketSegment: 'CORPORATE', status: 'CHECKED_OUT' } },
    },
    orderBy: { email: 'asc' },
    take: COMPANIES.length,
    select: { id: true, email: true },
  });
  for (const [index, guest] of business.entries()) {
    const [name, , jobTitle] = COMPANIES[index];
    await prisma.guest.update({ where: { id: guest.id }, data: { isContactPerson: true, company: name, jobTitle } });
    add(guest.id, index % 2 === 0 ? [company(index), home(index)] : [company(index)]);
    const work = `+90312555${String(4100 + index * 7)}`;
    await prisma.guestContact.create({ data: { hotelId, guestId: guest.id, kind: 'PHONE', position: 0, value: work, matchKey: work.slice(-7), label: 'İş', createdBy: actor } });
  }

  // ── Bugün ve yarın çıkacaklar: çıkış ekranında adres seçilir; bir kısmının yalnız ev adresi var ──
  const taken = new Set(business.map((guest) => guest.id));
  const leaving = await prisma.reservation.findMany({
    where: { hotelId, confirmationCode: { startsWith: codePrefix }, status: 'CHECKED_IN', agencyId: null, checkOut: { gte: day(0), lt: day(3) }, guest: { nationality: 'TR', tags: { has: 'demo' } } },
    orderBy: [{ checkOut: 'asc' }, { confirmationCode: 'asc' }],
    select: { guestId: true },
  });
  let both = 0;
  for (const [index, { guestId }] of leaving.entries()) {
    if (taken.has(guestId)) continue;
    taken.add(guestId);
    if (both < 2) add(guestId, [home(index), company(COMPANIES.length - 1 - both++)]);
    else add(guestId, [home(index)]);
  }
  const others = await prisma.guest.findMany({
    where: { hotelId, tags: { has: 'demo' }, nationality: 'TR', id: { notIn: [...taken] }, reservations: { some: { status: 'CHECKED_OUT', checkOut: { gte: day(-10) } } } },
    orderBy: { email: 'asc' },
    select: { id: true },
  });
  others.filter((_, index) => index % HOMES_SHARE === 0).forEach((guest, index) => add(guest.id, [home(index)]));

  for (const row of addresses) contracts.guestAddressSchema.parse(row);
  await prisma.guestAddress.createMany({ data: addresses });
  return { contactPersons: business.length, addresses: addresses.length };
}
