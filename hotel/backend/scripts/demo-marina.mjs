/**
 * Marina (modül 67) demo verisi.
 *
 *   DATABASE_URL=postgresql://... DEMO_CONFIRM=DEMO node scripts/demo-marina.mjs [--reset]
 *
 * "Flex Yalıkavak Marina (örnek)" (`DEMO-MRN`) tesisini yoksa DEMO otelinden yeni otel sihirbazının servisiyle açar
 * (genel parametreler ve rol matrisi kopyalanır; bağlama sınıfları ve vergiler marinaya özgü yazılır), türünü marina
 * yapar, DEMO'nun zinciri varsa ona katar ve DEMO'nun yöneticileri / müdürlerine aynı rolle erişim verir. Sonra:
 * 4 iskele / 76 bağlama yeri (A 10 m, B 14 m, C 20 m, D mega yat), tarifeler (günlük, aylık, yaz sezonu — bitti,
 * kışlama — sürüyor, mega yat aylık), kara hizmeti listesi, 62 tekne (sahipler misafir kartı: geçerli T.C. kimlik no ya
 * da pasaport, sigorta — bir kısmı bitmek üzere / bitmiş), sözleşmeler (geçen yaz sezonu ayrıldı; kışlama, aylık ve
 * günlük bağlı; gelecek günlük ziyaretler; bir iptal), gecelik tahakkuk ve ödemeler, elektrik / su okumaları (folyoya),
 * kara hizmetleri (yapıldı / planlandı / iptal), bir yerde ponton bakımı.
 *
 * Veri varsa `--reset` ister: yalnız DEMO-MRN'nin verisi silinip yeniden yazılır (DEMO'ya dokunulmaz). Gerçek kişiye
 * ait veri yok (adlar, numaralar, e-postalar uydurma; e-posta alanı `example`).
 */
import { randomUUID } from 'node:crypto';

if (process.env.DEMO_CONFIRM !== 'DEMO') {
  console.error('Güvenlik: DEMO_CONFIRM=DEMO verilmeden çalışmaz.');
  process.exit(1);
}

const core = await import('@hotelos/core');
const contracts = await import('@hotelos/hotel-contracts');
const { prisma } = await import('../src/db.js');
const { createHotelFromTemplate } = await import('../src/modules/chain/hotels.js');
const { recordAudit } = await import('../src/lib/audit.js');
const { writeWithEvents } = await import('../src/lib/write.js');
const { chargeLine } = await import('../src/modules/folios/rules.js');

const ACTOR = 'demo@hotel.local';
const CREW = 'marinero@hotel.local';
const CHUNK = 2000;
const MARINA = Object.freeze({
  code: 'DEMO-MRN',
  name: 'Flex Yalıkavak Marina (örnek)',
  address: 'Merkez Mah. Çökertme Cad. No: 31, 48990 Yalıkavak, Bodrum / Muğla',
  phone: '+90 252 555 31 31',
  email: 'marina@flexotelleri.example',
});
const SHARED_ROLES = Object.freeze(['ADMIN', 'MANAGER']);
const RESET = process.argv.includes('--reset');

/* ─────────────── Belirli rastgelelik (aynı tohum aynı veri) ─────────────── */

let seed = 6_720_267;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (min, max, step = 0.1) => Math.round((min + rand() * (max - min)) / step) * step;

/** Geçerli T.C. kimlik no. */
function tckn() {
  const digits = [1 + Math.floor(rand() * 9), ...Array.from({ length: 8 }, () => Math.floor(rand() * 10))];
  const odd = digits[0] + digits[2] + digits[4] + digits[6] + digits[8];
  const even = digits[1] + digits[3] + digits[5] + digits[7];
  digits.push((((odd * 7 - even) % 10) + 10) % 10);
  digits.push(digits.reduce((sum, digit) => sum + digit, 0) % 10);
  return digits.join('');
}
const passportNo = () => `${pick(['C', 'P', 'X', 'Y', 'U'])}${String(int(10_000_000, 99_999_999))}`;
const money = (value) => (Math.round(value * 100) / 100).toFixed(2);
const m2 = (value) => (Math.round(value * 100) / 100).toFixed(2);

/* ─────────────── Tesis ─────────────── */

const demo = await prisma.hotel.findFirst({ where: { code: 'DEMO' } });
if (!demo) {
  console.error('DEMO oteli yok; önce `npm run seed` ve `demo-data.mjs`.');
  process.exit(1);
}

const setup = await writeWithEvents(async (tx) => {
  let marina = await tx.hotel.findFirst({ where: { code: MARINA.code } });
  let created = false;
  if (!marina) {
    const result = await createHotelFromTemplate(tx, {
      identity: { name: MARINA.name, code: MARINA.code, timezone: demo.timezone, currency: 'EUR', address: MARINA.address, phone: MARINA.phone, email: MARINA.email },
      source: demo,
      copy: ['GENERAL', 'ROLE_MATRIX'],
      groupId: demo.groupId ?? null,
    });
    marina = result.hotel;
    created = true;
    await recordAudit(tx, { hotelId: marina.id, entity: 'Hotel', entityId: marina.id, action: 'CREATE', after: { name: marina.name, code: marina.code, sourceHotelId: demo.id, copied: result.copied } });
  }
  // Marina: bağlanma öğleden sonra, ayrılış öğlen; yalnız oda (bağlama yeri) — yemek yok. Fiyatlar avro.
  marina = await tx.hotel.update({ where: { id: marina.id }, data: { vertical: 'MARINA', currency: 'EUR', defaultBoardType: 'RO', checkInTime: '14:00', checkOutTime: '12:00', groupId: demo.groupId ?? marina.groupId } });
  const people = await tx.user.findMany({ where: { hotelId: demo.id, isActive: true, role: { in: SHARED_ROLES } }, select: { id: true, role: true } });
  for (const person of people) {
    await tx.userHotel.upsert({
      where: { userId_hotelId: { userId: person.id, hotelId: marina.id } },
      create: { userId: person.id, hotelId: marina.id, role: person.role, createdBy: ACTOR },
      update: { role: person.role, updatedBy: ACTOR },
    });
  }
  return { marina, created, memberships: people.length };
});
const hotel = setup.marina;
const hotelId = hotel.id;
const tz = hotel.timezone;
const today = core.toIsoDay(core.calendarDateInTimeZone(tz));
const midnight = (iso) => new Date(`${iso}T00:00:00.000Z`);
const addDays = (iso, n) => core.toIsoDay(new Date(midnight(iso).getTime() + n * 86_400_000));
const nightsOf = (from, to) => contracts.nightsBetween(from, to);
/** Otelin saatinde gün + saat:dakika → an. */
const at = (iso, hour, minute = 0) => contracts.zonedWallTimeToUtc(`${iso}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, tz);

/* ─────────────── Sıfırlama ─────────────── */

const existing = await prisma.marinaBoat.count({ where: { hotelId } });
if (existing > 0 && !RESET) {
  console.log(`${MARINA.code}: marina verisi zaten var (${existing} tekne). Yenilemek için --reset.`);
  await prisma.$disconnect();
  process.exit(0);
}
if (RESET) {
  const purge = (sql) => prisma.$executeRawUnsafe(sql, hotelId);
  // Sıra: bağımlılardan bağlılara (RESTRICT yabancı anahtarlar).
  for (const sql of [
    'DELETE FROM "MarinaServiceOrder" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaMeterReading" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaContract" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaService" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaTariff" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaSettings" WHERE "hotelId" = $1',
    'DELETE FROM "StaffAlert" WHERE "hotelId" = $1 AND "kind" = \'MARINA\'',
    'DELETE FROM "Payment" WHERE "hotelId" = $1 AND "reversalOfId" IS NOT NULL',
    'DELETE FROM "Payment" WHERE "hotelId" = $1',
    'DELETE FROM "FolioItem" WHERE "hotelId" = $1 AND "reversalOfId" IS NOT NULL',
    'DELETE FROM "FolioItem" WHERE "hotelId" = $1',
    'DELETE FROM "Folio" WHERE "hotelId" = $1',
    'DELETE FROM "ReservationNight" WHERE "hotelId" = $1',
    'DELETE FROM "RoomStaySegment" WHERE "hotelId" = $1',
    'DELETE FROM "ReservationGuest" WHERE "hotelId" = $1',
    'DELETE FROM "HousekeepingTask" WHERE "hotelId" = $1',
    'DELETE FROM "KbsNotification" WHERE "hotelId" = $1',
    'DELETE FROM "RoomBlock" WHERE "hotelId" = $1',
    'DELETE FROM "Reservation" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaBoat" WHERE "hotelId" = $1',
    'DELETE FROM "Guest" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaBerth" WHERE "hotelId" = $1',
    'DELETE FROM "Room" WHERE "hotelId" = $1',
    'DELETE FROM "MarinaPier" WHERE "hotelId" = $1',
  ]) {
    await purge(sql);
  }
  console.log('Önceki marina demo verisi silindi.');
}

/* ─────────────── Ayar, vergiler, bağlama sınıfları ─────────────── */

await prisma.marinaSettings.upsert({
  where: { hotelId },
  create: { hotelId, electricityPrice: '0.4550', waterPrice: '4.8000', lengthRounding: 'WHOLE_METER', expiryAlertDays: 7, updatedBy: ACTOR },
  update: { electricityPrice: '0.4550', waterPrice: '4.8000', lengthRounding: 'WHOLE_METER', expiryAlertDays: 7, updatedBy: ACTOR, lastAlertDay: null },
});
// Bağlama ve marina hizmetleri KDV %20 (fiyata dahil). Konaklama vergisi bağlamaya uygulanmaz. Tesisin vergi ayarını
// muhasebecisi teyit eder (Ayarlar → Vergiler).
if (!(await prisma.tax.findFirst({ where: { hotelId } }))) {
  await prisma.tax.create({ data: { hotelId, name: 'KDV %20', rate: '20', isIncluded: true, appliesTo: ['ROOM', 'OTHER'] } });
}
const CLASSES = [
  { code: 'B10', name: '10 m\'ye kadar', description: 'Yüzer ponton, 16 A elektrik, su' },
  { code: 'B14', name: '14 m\'ye kadar', description: 'Yüzer ponton, 32 A elektrik, su' },
  { code: 'B20', name: '20 m\'ye kadar', description: 'Beton iskele, 63 A elektrik, su' },
  { code: 'B30', name: 'Mega yat (30 m\'ye kadar)', description: 'Rıhtım, 125 A trifaze elektrik, su, yakıt hattı' },
];
const classByCode = {};
for (const type of CLASSES) {
  const found = await prisma.roomType.findFirst({ where: { hotelId, code: type.code } });
  classByCode[type.code] = found ?? (await prisma.roomType.create({ data: { hotelId, code: type.code, name: type.name, description: type.description, basePrice: '0', capacityAdults: 1, capacityChildren: 0 } }));
}

/* ─────────────── İskeleler ve bağlama yerleri ─────────────── */

const PIERS = [
  { code: 'A', name: 'A iskelesi (küçük tekne)', cls: 'B10', count: 24, maxLength: 10.5, maxBeam: 3.8, maxDraft: 2.5, amps: 16 },
  { code: 'B', name: 'B iskelesi', cls: 'B14', count: 24, maxLength: 14.5, maxBeam: 4.8, maxDraft: 3.0, amps: 32 },
  { code: 'C', name: 'C iskelesi', cls: 'B20', count: 20, maxLength: 20.5, maxBeam: 6.2, maxDraft: 3.5, amps: 63 },
  { code: 'D', name: 'D rıhtımı (mega yat)', cls: 'B30', count: 8, maxLength: 30, maxBeam: 8.5, maxDraft: 4.5, amps: 125 },
];
const berths = [];
for (const plan of PIERS) {
  const pier = await prisma.marinaPier.create({ data: { hotelId, code: plan.code, name: plan.name, createdBy: ACTOR } });
  for (let index = 1; index <= plan.count; index += 1) {
    const number = contracts.berthNumber(plan.code, String(index));
    const room = await prisma.room.create({ data: { hotelId, number, floor: 0, roomTypeId: classByCode[plan.cls].id } });
    // İskele sonundaki birkaç yer biraz daha geniş (köşe).
    const wide = index > plan.count - 2;
    const hasWater = !(plan.code === 'A' && index % 6 === 0);
    await prisma.marinaBerth.create({
      data: {
        roomId: room.id,
        hotelId,
        pierId: pier.id,
        number: String(index),
        sortKey: contracts.berthSortKey(plan.code, String(index)),
        maxLength: m2(plan.maxLength),
        maxBeam: m2(wide ? plan.maxBeam + 0.6 : plan.maxBeam),
        maxDraft: m2(plan.maxDraft),
        powerAmps: plan.amps,
        hasWater,
        electricMeterNo: `E-${plan.code}${String(index).padStart(2, '0')}`,
        waterMeterNo: hasWater ? `S-${plan.code}${String(index).padStart(2, '0')}` : null,
      },
    });
    berths.push({ id: room.id, number, pier: plan.code, cls: plan.cls, roomTypeId: classByCode[plan.cls].id, maxLength: plan.maxLength, maxBeam: wide ? plan.maxBeam + 0.6 : plan.maxBeam, maxDraft: plan.maxDraft, hasWater, amps: plan.amps });
  }
}

/* ─────────────── Sezonlar, tarifeler, hizmetler ─────────────── */

// Sezonlar bugüne göre: yaz (1 Mayıs – 31 Ekim) ve kışlama (1 Kasım – 30 Nisan).
const year = Number(today.slice(0, 4));
const month = Number(today.slice(5, 7));
const summerYear = month >= 5 ? year : year - 1;
const summer = { start: `${summerYear}-05-01`, end: `${summerYear}-10-31` };
const winter = { start: `${summerYear}-11-01`, end: `${summerYear + 1}-04-30` };
const winterStarted = today >= winter.start;

const TARIFFS = [
  { key: 'daily', name: 'Günlük bağlama', kind: 'DAILY', rate: 6.5, minLength: 8, active: true },
  { key: 'monthly', name: 'Aylık bağlama', kind: 'MONTHLY', rate: 95, minLength: 8, active: true },
  { key: 'mega', name: 'Mega yat aylık (D rıhtımı)', kind: 'MONTHLY', rate: 140, minLength: 20, cls: 'B30', active: true },
  { key: 'summer', name: `Yaz sezonu ${summerYear}`, kind: 'SEASONAL', rate: 780, minLength: 8, season: summer, active: false },
  { key: 'winter', name: `Kışlama ${summerYear}-${String(summerYear + 1).slice(2)}`, kind: 'SEASONAL', rate: 520, minLength: 8, season: winter, active: true },
];
const tariffs = {};
for (const row of TARIFFS) {
  tariffs[row.key] = {
    ...row,
    row: await prisma.marinaTariff.create({
      data: {
        hotelId,
        name: row.name,
        kind: row.kind,
        roomTypeId: row.cls ? classByCode[row.cls].id : null,
        ratePerMeter: money(row.rate),
        minLength: m2(row.minLength),
        seasonStart: row.season ? midnight(row.season.start) : null,
        seasonEnd: row.season ? midnight(row.season.end) : null,
        active: row.active,
        createdBy: ACTOR,
        createdAt: at(addDays(row.season?.start ?? summer.start, -45), 10),
      },
    }),
  };
}
const SERVICES = [
  { key: 'lift', name: 'Karaya alma (travel lift)', unit: 'PER_METER', price: 18.5 },
  { key: 'launch', name: 'Denize indirme (travel lift)', unit: 'PER_METER', price: 18.5 },
  { key: 'wash', name: 'Basınçlı karina yıkama', unit: 'PER_METER', price: 6 },
  { key: 'yard', name: 'Karada bekleme (gün)', unit: 'PER_METER', price: 1.2 },
  { key: 'antifouling', name: 'Zehirli boya (antifouling) uygulaması', unit: 'PER_METER', price: 32 },
  { key: 'mooring', name: 'Bağlama yardımı (marinero botu)', unit: 'FIXED', price: 25 },
  { key: 'pumpout', name: 'Pis su tankı boşaltma', unit: 'FIXED', price: 15 },
  { key: 'cradle', name: 'Kızak / takoz kiralama (gün)', unit: 'FIXED', price: 8 },
];
const services = {};
for (const row of SERVICES) {
  services[row.key] = { ...row, row: await prisma.marinaService.create({ data: { hotelId, name: row.name, unit: row.unit, price: money(row.price), createdBy: ACTOR } }) };
}

/* ─────────────── Tekneler ve sahipleri ─────────────── */

const OWNERS = {
  TR: { first: ['Kerem', 'Selim', 'Murat', 'Ayşe', 'Zeynep', 'Hakan', 'Ece', 'Cem', 'Levent', 'Deniz', 'Tolga', 'Nil'], last: ['Aksoy', 'Erdem', 'Kaptanoğlu', 'Denizci', 'Yalçın', 'Sezer', 'Oral', 'Tuna', 'Gürsoy', 'Bayraktar'], code: '+90 532' },
  DE: { first: ['Klaus', 'Jürgen', 'Anja', 'Stefan', 'Petra', 'Michael'], last: ['Schmidt', 'Becker', 'Hoffmann', 'Krüger', 'Wagner', 'Neumann'], code: '+49 171' },
  GB: { first: ['James', 'Oliver', 'Charlotte', 'Henry', 'Emily'], last: ['Thompson', 'Harrison', 'Clarke', 'Whitfield', 'Barnes'], code: '+44 7700' },
  NL: { first: ['Daan', 'Sanne', 'Bram', 'Lotte'], last: ['de Vries', 'van Dijk', 'Bakker', 'Visser'], code: '+31 6' },
  CH: { first: ['Lukas', 'Martina', 'Reto'], last: ['Meier', 'Keller', 'Brunner'], code: '+41 79' },
  AT: { first: ['Florian', 'Katharina'], last: ['Gruber', 'Huber'], code: '+43 664' },
  FR: { first: ['Antoine', 'Camille', 'Julien'], last: ['Lefèvre', 'Moreau', 'Laurent'], code: '+33 6' },
  IT: { first: ['Marco', 'Giulia', 'Paolo'], last: ['Rossi', 'Bianchi', 'Ferrari'], code: '+39 347' },
};
const NATION_WEIGHTS = ['TR', 'TR', 'TR', 'TR', 'TR', 'DE', 'DE', 'DE', 'GB', 'GB', 'NL', 'CH', 'AT', 'FR', 'IT'];
const BOAT_NAMES = [
  'Mavi Rüya', 'Poyraz', 'Meltem', 'Lodos', 'Yakamoz', 'Gün Batımı', 'Deniz Kızı', 'Kara Ali', 'Sirocco', 'Nautilus',
  'Aurora', 'Kismet', 'Bella Vita', 'Sea Breeze', 'Blue Horizon', 'Windrose', 'Seeadler', 'Morgenrot', 'Albatros', 'Halcyon',
  'Serenity', 'Odyssey', 'Calypso', 'Libertad', 'Fortuna', 'Zephyr', 'Marlin', 'Pelikan', 'Ikarus', 'Neptun',
  'Aegean Star', 'Turquoise', 'Saltair', 'Wanderlust', 'Second Wind', 'Free Spirit', 'Mistral', 'Tramontana', 'Alize', 'Gülizar',
  'Eda', 'Sultan', 'Bodrum Rüzgârı', 'Gökova', 'Karia', 'Halikarnas', 'Myndos', 'Kos Express', 'Leros', 'Datça',
  'Selene', 'Thalassa', 'Ariadne', 'Nereid', 'Hermes', 'Artemis', 'Bluebird', 'Silver Fox', 'Tarçın', 'Lavanta', 'Begonvil', 'İnci',
];
const CLASS_LENGTH = { B10: [8.2, 10.4], B14: [10.6, 14.3], B20: [14.6, 20.2], B30: [21, 29.5] };
const CLASS_PLAN = [...Array(18).fill('B10'), ...Array(22).fill('B14'), ...Array(16).fill('B20'), ...Array(6).fill('B30')];
const INSURERS = ['Allianz Sigorta', 'Axa Sigorta', 'Pantaenius', 'Anadolu Sigorta', 'Generali', 'Sompo Sigorta'];
const PORTS = { TR: ['Bodrum', 'Yalıkavak', 'Göcek', 'Marmaris', 'İstanbul'], DE: ['Hamburg', 'Kiel'], GB: ['Southampton', 'Portsmouth'], NL: ['Amsterdam'], CH: ['Zürich'], AT: ['Wien'], FR: ['Antibes'], IT: ['Genova'] };

const guests = [];
const boats = [];
const usedNames = new Set();
CLASS_PLAN.forEach((cls, index) => {
  const nation = pick(NATION_WEIGHTS);
  const pool = OWNERS[nation];
  let firstName;
  let lastName;
  do {
    firstName = pick(pool.first);
    lastName = pick(pool.last);
  } while (usedNames.has(`${firstName} ${lastName}`));
  usedNames.add(`${firstName} ${lastName}`);
  const guestId = randomUUID();
  const ascii = `${firstName}.${lastName}`.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z.]/g, '');
  guests.push({
    id: guestId,
    hotelId,
    firstName,
    lastName,
    phone: `${pool.code} ${String(int(100, 999))} ${String(int(1000, 9999))}`.replace(/\s+/g, ' '),
    email: `${ascii}${int(1, 99)}@yat.example`,
    nationality: nation,
    idType: nation === 'TR' ? 'NATIONAL_ID' : 'PASSPORT',
    idNumber: nation === 'TR' ? tckn() : passportNo(),
    birthDate: midnight(`${year - int(35, 72)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`),
    gender: ['Ayşe', 'Zeynep', 'Ece', 'Nil', 'Anja', 'Petra', 'Charlotte', 'Emily', 'Sanne', 'Lotte', 'Martina', 'Katharina', 'Camille', 'Giulia'].includes(firstName) ? 'FEMALE' : 'MALE',
  });
  const [min, max] = CLASS_LENGTH[cls];
  const length = between(min, max);
  const type = cls === 'B30' ? pick(['MOTORBOAT', 'MOTORBOAT', 'GULET']) : cls === 'B20' ? pick(['SAILBOAT', 'MOTORBOAT', 'GULET', 'CATAMARAN']) : pick(['SAILBOAT', 'SAILBOAT', 'MOTORBOAT', 'CATAMARAN']);
  const berth = PIERS.find((plan) => plan.cls === cls);
  const beam = Math.min(type === 'CATAMARAN' ? length * 0.45 : length * between(0.3, 0.34, 0.01), berth.maxBeam - 0.1);
  const draft = type === 'SAILBOAT' ? Math.min(length * 0.17, berth.maxDraft - 0.2) : type === 'CATAMARAN' ? 1.2 : Math.min(length * between(0.07, 0.1, 0.005), berth.maxDraft - 0.2);
  // Sigorta: çoğu geçerli; birkaçı 30 gün içinde bitiyor, ikisi bitmiş, biri girilmemiş.
  const insurance = index % 17 === 5 ? null : index % 13 === 4 ? addDays(today, -int(5, 40)) : index % 9 === 2 ? addDays(today, int(5, 28)) : addDays(today, int(60, 330));
  boats.push({
    id: randomUUID(),
    hotelId,
    ownerGuestId: guestId,
    name: BOAT_NAMES[index % BOAT_NAMES.length],
    type,
    length: m2(length),
    beam: m2(beam),
    draft: m2(draft),
    flag: index % 11 === 3 ? 'MT' : nation,
    registrationNo: nation === 'TR' ? `BDR-${int(1000, 9999)}` : `${nation}-${int(100000, 999999)}`,
    homePort: pick(PORTS[nation]),
    captainName: cls === 'B30' || cls === 'B20' ? `${pick(['Hasan', 'İsmail', 'Recep', 'Mehmet', 'Yusuf'])} ${pick(['Reis', 'Kaptan', 'Kılıç', 'Çakır'])}` : null,
    captainPhone: cls === 'B30' || cls === 'B20' ? `+90 53${int(0, 9)} ${int(100, 999)} ${int(10, 99)} ${int(10, 99)}` : null,
    insuranceCompany: insurance ? pick(INSURERS) : null,
    insurancePolicyNo: insurance ? `POL-${int(100000, 999999)}` : null,
    insuranceExpiresOn: insurance ? midnight(insurance) : null,
    createdBy: ACTOR,
    createdAt: at(addDays(summer.start, -int(10, 90)), 11),
    cls,
  });
});
await prisma.guest.createMany({ data: guests });
await prisma.marinaBoat.createMany({ data: boats.map(({ cls, ...row }) => row) });

/* ─────────────── Sözleşmeler: rezervasyon, geceler, folyo, ödemeler ─────────────── */

const hotelTaxes = (await prisma.tax.findMany({ where: { hotelId }, select: { id: true, name: true, rate: true, isIncluded: true, appliesTo: true } })).map((tax) => ({ ...tax, rate: String(tax.rate) }));
const reservations = [];
const nights = [];
const marinaContracts = [];
const folios = new Map();
const items = [];
const payments = [];
const occupied = [];
let sequence = 0;
/** Yer başına dolu gece aralıkları (çakışma yok). */
const taken = new Map(berths.map((berth) => [berth.id, []]));
const free = (berth, from, to) => taken.get(berth.id).every(([a, b]) => to <= a || from >= b);

function placeFor(boat, from, to) {
  const fits = berths.filter((berth) => berth.cls === boat.cls && Number(boat.length) <= berth.maxLength && Number(boat.beam) <= berth.maxBeam && free(berth, from, to));
  return fits.length ? pick(fits) : null;
}

/** Folyoya kalem (gece, sayaç, hizmet); folyo yoksa açılır. */
function post(reservationId, guestId, { type, source, taxCategory, description, amount, day, postedAt, sourceKey }) {
  let folio = folios.get(reservationId);
  if (!folio) {
    folio = { id: randomUUID(), reservationId, guestId, charges: 0, paid: 0, closed: false };
    folios.set(reservationId, folio);
  }
  const line = chargeLine({ amount: money(amount), quantity: 1, taxCategory, taxes: hotelTaxes });
  const id = randomUUID();
  items.push({
    id, hotelId, folioId: folio.id, reservationId, quantity: 1, postedBy: ACTOR, postedAt, sourceKey: sourceKey ?? `demo:${randomUUID()}`,
    type, source, taxCategory, description, serviceDate: midnight(day),
    amount: line.amount, netAmount: line.netAmount, taxAmount: line.taxAmount, total: line.total, taxLines: line.taxLines,
  });
  folio.charges += Number(line.total);
  return { id, folio };
}
function pay(reservationId, amount, day, method = pick(['TRANSFER', 'TRANSFER', 'CARD', 'CARD', 'CASH'])) {
  const folio = folios.get(reservationId);
  payments.push({
    id: randomUUID(), hotelId, folioId: folio.id, reservationId, method, amount: money(amount), currency: 'EUR', folioAmount: money(amount),
    businessDate: midnight(day), receivedBy: ACTOR, receivedAt: at(day, 11), postedAt: at(day, 11), sourceKey: `demo:${randomUUID()}`,
  });
  folio.paid += amount;
}

/**
 * @param {{ boat: any, tariffKey: string, startDate: string, endDate?: string, months?: number, status: string, discount?: number, discountReason?: string | null, payMode?: string }} plan
 */
function contract({ boat, tariffKey, startDate, endDate, months = 1, status, discount = 0, discountReason = null, payMode = 'FULL' }) {
  const tariff = tariffs[tariffKey];
  const period = contracts.marinaContractPeriod({ kind: tariff.kind, startDate, endDate, months, season: tariff.season ?? null });
  const berth = placeFor(boat, period.startDate, period.endDate);
  if (!berth) return null;
  taken.get(berth.id).push([period.startDate, period.endDate]);
  const billedLength = contracts.marinaBilledLength(boat.length, { rounding: 'WHOLE_METER', minLength: m2(tariff.minLength) });
  const { total: listTotal } = contracts.marinaContractTotal({ kind: tariff.kind, ratePerMeter: money(tariff.rate), billedLength, units: period.units, season: tariff.season ?? null, startDate: period.startDate });
  const total = Number(listTotal) - discount;
  const reservationId = randomUUID();
  sequence += 1;
  const createdAt = at(addDays(period.startDate, -int(3, 30)), 10);
  const kindLabel = contracts.MARINA_CONTRACT_KIND_LABELS[tariff.kind];
  const checkedIn = status === 'CHECKED_IN' || status === 'CHECKED_OUT';
  reservations.push({
    id: reservationId,
    hotelId,
    guestId: boat.ownerGuestId,
    roomTypeId: berth.roomTypeId,
    roomId: berth.id,
    checkIn: midnight(period.startDate),
    checkOut: midnight(period.endDate),
    adults: 1,
    children: 0,
    status,
    source: 'UI',
    totalPrice: money(total),
    currency: 'EUR',
    boardType: 'RO',
    confirmationCode: `MRN${String(sequence).padStart(6, '0')}`,
    priceMode: 'MANUAL',
    priceNote: `${kindLabel} bağlama: ${money(tariff.rate)} × ${billedLength} m × ${period.units}${discount > 0 ? ` − indirim (${discountReason})` : ''}`.slice(0, 200),
    notes: `Bağlama sözleşmesi (${kindLabel}): ${boat.name}`,
    createdBy: ACTOR,
    createdAt,
    confirmedAt: createdAt,
    ...(status === 'CANCELLED' ? { cancelledAt: at(addDays(period.startDate, -2), 9), cancelledBy: ACTOR, cancelReason: 'Sahibi planını değiştirdi' } : {}),
    ...(checkedIn ? { checkedInAt: at(period.startDate, int(14, 18)), checkedInBy: ACTOR } : {}),
    ...(status === 'CHECKED_OUT' ? { checkedOutAt: at(period.endDate, int(9, 12)), checkedOutBy: ACTOR } : {}),
  });
  // Geceler: toplam eşit, kuruş artığı son geceye.
  const count = nightsOf(period.startDate, period.endDate);
  const base = Math.floor((total * 100) / count) / 100;
  const nightRows = Array.from({ length: count }, (_, index) => ({ id: randomUUID(), hotelId, reservationId, date: midnight(addDays(period.startDate, index)), amount: money(index === count - 1 ? total - base * (count - 1) : base) }));
  nights.push(...nightRows);
  const contractId = randomUUID();
  marinaContracts.push({
    id: contractId, hotelId, boatId: boat.id, reservationId, tariffId: tariff.row.id, kind: tariff.kind, ratePerMeter: money(tariff.rate), billedLength, units: period.units,
    listTotal, discountAmount: money(discount), discountReason, requestId: randomUUID(), createdBy: ACTOR, createdAt,
  });
  // Geçmiş gecelerin bağlama ücreti tahakkuku (gün kapanışı yazar; demo doğrudan).
  if (checkedIn) {
    for (const night of nightRows) {
      const day = core.toIsoDay(night.date);
      if (day >= today) break;
      post(reservationId, boat.ownerGuestId, { type: 'ROOM', source: 'ROOM_NIGHT', taxCategory: 'ROOM', description: `Bağlama ücreti · ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)} gecesi`, amount: Number(night.amount), day, postedAt: at(addDays(day, 1), 3) });
    }
    // Ödeme: sezonluk / aylık peşin (çoğu tam, bir kısmı yarım, birkaçı ödemedi); günlük ayrılışta.
    const paidOn = period.startDate < today ? period.startDate : today;
    if (tariff.kind !== 'DAILY') {
      if (payMode === 'FULL') pay(reservationId, total, paidOn);
      else if (payMode === 'HALF') pay(reservationId, Math.round(total / 2), paidOn);
    }
  }
  if (checkedIn) occupied.push({ berth, boat, reservationId, contractId, start: period.startDate, end: period.endDate, status });
  return { reservationId, contractId, berth, period };
}

const queue = [...boats].sort(() => rand() - 0.5);
// Geçen yaz sezonu: 24 tekne sezonu tamamladı ve ayrıldı.
for (const boat of queue.slice(0, 24)) contract({ boat, tariffKey: 'summer', startDate: summer.start, status: today > summer.end ? 'CHECKED_OUT' : 'CHECKED_IN' });
// Kışlama: 30 tekne; çoğu sezon başında, 5'i geç geldi (kalan geceye indirim), 2'si sadık müşteri indirimi.
let wintered = 0;
for (const [index, boat] of queue.slice(4, 40).entries()) {
  if (wintered >= 30 || !winterStarted) break;
  if (boat.cls === 'B30') continue;
  const late = index % 7 === 3;
  const startDate = late ? addDays(winter.start, int(6, 20)) : addDays(winter.start, int(0, 2));
  if (startDate >= today) continue;
  let discount = 0;
  let discountReason = null;
  const billed = contracts.marinaBilledLength(boat.length, { rounding: 'WHOLE_METER', minLength: '8.00' });
  const list = contracts.marinaContractTotal({ kind: 'SEASONAL', ratePerMeter: '520.00', billedLength: billed, units: 1, season: winter, startDate });
  if (list.suggestedProRata && Number(list.suggestedProRata.discount) > 0) {
    discount = Number(list.suggestedProRata.discount);
    discountReason = 'Sezon başladıktan sonra sözleşme (kalan gece)';
  } else if (index % 11 === 5) {
    discount = Math.round(Number(list.total) * 0.1);
    discountReason = 'Sadık müşteri (%10)';
  }
  const result = contract({ boat, tariffKey: 'winter', startDate, status: 'CHECKED_IN', discount, discountReason, payMode: index % 10 === 7 ? 'NONE' : index % 6 === 1 ? 'HALF' : 'FULL' });
  if (result) wintered += 1;
}
// Aylık: 8 tekne (ikisi bir hafta içinde bitiyor — yenileme zili), mega yatlar aylık (D rıhtımı).
const monthlyBoats = queue.filter((boat) => !occupied.some((row) => row.boat.id === boat.id && row.end > today) && boat.cls !== 'B30').slice(0, 8);
monthlyBoats.forEach((boat, index) => {
  const startDate = index < 2 ? addDays(today, -int(24, 27)) : addDays(today, -int(3, 20));
  contract({ boat, tariffKey: 'monthly', startDate, months: index < 2 ? 1 : int(1, 3), status: 'CHECKED_IN', payMode: index === 5 ? 'NONE' : 'FULL' });
});
for (const boat of boats.filter((row) => row.cls === 'B30').slice(0, 4)) {
  contract({ boat, tariffKey: 'mega', startDate: addDays(today, -int(5, 25)), months: int(2, 4), status: 'CHECKED_IN', payMode: 'FULL' });
}
// Günlük: üç ziyaretçi bağlı (biri yarın ayrılıyor), dördü gelecek; bir iptal.
const visitors = boats.filter((boat) => !occupied.some((row) => row.boat.id === boat.id && row.end > today) && boat.cls !== 'B30');
visitors.slice(0, 3).forEach((boat, index) => contract({ boat, tariffKey: 'daily', startDate: addDays(today, -int(1, 4)), endDate: addDays(today, index === 0 ? 1 : int(2, 6)), status: 'CHECKED_IN' }));
visitors.slice(3, 7).forEach((boat) => {
  const start = addDays(today, int(3, 12));
  contract({ boat, tariffKey: 'daily', startDate: start, endDate: addDays(start, int(2, 7)), status: 'CONFIRMED' });
});
if (visitors[7]) {
  const start = addDays(today, 6);
  contract({ boat: visitors[7], tariffKey: 'daily', startDate: start, endDate: addDays(start, 4), status: 'CANCELLED' });
}

/* ─────────────── Sayaç okumaları ─────────────── */

const settings = { ELECTRICITY: '0.4550', WATER: '4.8000' };
const readings = [];
const readingKey = new Set();
/** Günlük tüketim (kWh / m³): sınıfa göre; kışın daha az. */
const DAILY_USE = { ELECTRICITY: { B10: [2, 5], B14: [4, 9], B20: [9, 18], B30: [35, 70] }, WATER: { B10: [0.05, 0.2], B14: [0.1, 0.35], B20: [0.2, 0.6], B30: [0.8, 2.2] } };
for (const berth of berths) {
  const stays = occupied.filter((row) => row.berth.id === berth.id).sort((a, b) => (a.start < b.start ? -1 : 1));
  for (const kind of ['ELECTRICITY', 'WATER']) {
    if (kind === 'WATER' && !berth.hasWater) continue;
    let value = between(kind === 'ELECTRICITY' ? 2000 : 50, kind === 'ELECTRICITY' ? 60000 : 900, 0.1);
    // Yaz sezonu öncesi başlangıç değeri (yer boş).
    let previous = null;
    const push = (day, hour, contract) => {
      const consumption = previous === null ? 0 : value - previous;
      const unitPrice = settings[kind];
      const amount = contract && previous !== null ? Math.round(consumption * Number(unitPrice) * 100) / 100 : 0;
      const id = randomUUID();
      let folioItemId = null;
      if (contract && amount > 0) {
        const posted = post(contract.reservationId, contract.boat.ownerGuestId, {
          type: 'OTHER', source: 'MARINA', taxCategory: 'OTHER',
          description: `${contracts.MARINA_METER_KIND_LABELS[kind]} ${berth.number}: ${String(m2(consumption)).replace('.', ',')} ${contracts.MARINA_METER_UNITS[kind]} × ${unitPrice.replace('.', ',')} (${String(m2(previous)).replace('.', ',')} → ${String(m2(value)).replace('.', ',')})`,
          amount, day, postedAt: at(day, hour, 20), sourceKey: `marina-meter:${id}`,
        });
        folioItemId = posted.id;
      }
      readings.push({
        id, hotelId, berthId: berth.id, kind, value: m2(value), previousValue: previous === null ? null : m2(previous), consumption: m2(consumption), unitPrice,
        amount: m2(amount), meterReplaced: false, contractId: contract?.contractId ?? null, folioItemId, requestId: randomUUID(), readAt: at(day, hour, int(0, 40)), recordedBy: CREW,
      });
      previous = value;
    };
    push(addDays(summer.start, -3), 9, null);
    for (const stay of stays) {
      // Tekne gelince (bağlanmadan önce) yer boşken okunur: başlangıç değeri, kimseye yazılmaz. Boş günlerde yer
      // yalnız aydınlatma kadar çeker.
      value += between(0, 3, 0.01);
      push(stay.start, 13, null);
      // Ayın ortasında / sonunda tur; ayrılışta son okuma.
      let day = addDays(stay.start, int(12, 20));
      while (day < today && day < stay.end) {
        value += between(...DAILY_USE[kind][berth.cls], 0.01) * nightsOf(core.toIsoDay(readings.at(-1).readAt), day);
        push(day, 10, stay);
        day = addDays(day, 30);
      }
      if (stay.status === 'CHECKED_OUT') {
        value += between(...DAILY_USE[kind][berth.cls], 0.01) * 5;
        push(stay.end, 9, stay);
      }
    }
    readingKey.add(`${berth.id}:${kind}`);
  }
}

/* ─────────────── Kara hizmetleri ─────────────── */

const orders = [];
const berthedNow = occupied.filter((row) => row.status === 'CHECKED_IN' && row.end > today);
function order(stay, serviceKey, plannedFor, { status, quantity = 1, note = null }) {
  const service = services[serviceKey];
  const billed = marinaContracts.find((row) => row.id === stay.contractId).billedLength;
  const id = randomUUID();
  const amount = status === 'DONE' ? contracts.marinaServiceCharge({ unit: service.unit, price: money(service.price), quantity: m2(quantity), billedLength: billed }) : null;
  let folioItemId = null;
  if (status === 'DONE' && Number(amount) > 0) {
    folioItemId = post(stay.reservationId, stay.boat.ownerGuestId, {
      type: 'OTHER', source: 'MARINA', taxCategory: 'OTHER',
      description: `${service.name} — ${stay.boat.name}${service.unit === 'PER_METER' ? ` (${billed.replace('.', ',')} m)` : ''}${quantity !== 1 ? ` × ${quantity}` : ''}`,
      amount: Number(amount), day: plannedFor, postedAt: at(plannedFor, 16), sourceKey: `marina-order:${id}`,
    }).id;
  }
  orders.push({
    id, hotelId, boatId: stay.boat.id, serviceId: service.row.id, contractId: status === 'DONE' ? stay.contractId : null, plannedFor: midnight(plannedFor), status,
    quantity: m2(quantity), billedLength: status === 'DONE' && service.unit === 'PER_METER' ? billed : null, unitPrice: money(service.price), amount, folioItemId,
    requestId: randomUUID(), note, doneAt: status === 'DONE' ? at(plannedFor, 15) : null, doneBy: status === 'DONE' ? CREW : null,
    cancelledAt: status === 'CANCELLED' ? at(addDays(plannedFor, -1), 17) : null, cancelledBy: status === 'CANCELLED' ? ACTOR : null, cancelReason: status === 'CANCELLED' ? 'Hava muhalefeti; sahibi yeni gün bildirecek' : null,
    createdBy: ACTOR, createdAt: at(addDays(plannedFor, -int(2, 8)), 10),
  });
}
const seasonalNow = berthedNow.filter((row) => marinaContracts.find((c) => c.id === row.contractId)?.kind === 'SEASONAL' && nightsOf(row.start, today) >= 8);
const maintained = new Set(seasonalNow.slice(0, 4).map((row) => row.contractId));
berthedNow.forEach((stay, index) => {
  const since = stay.start;
  if (index % 3 === 0 && !maintained.has(stay.contractId)) order(stay, 'wash', addDays(since, int(2, 6)) < today ? addDays(since, int(2, 6)) : since, { status: 'DONE' });
  if (index % 5 === 1) order(stay, 'mooring', since, { status: 'DONE' });
  if (index % 8 === 2) order(stay, 'pumpout', addDays(today, -int(1, 6)) > since ? addDays(today, -int(1, 6)) : since, { status: 'DONE' });
});
// Kışlama başında karina bakımı: tekne birkaç günlüğüne karaya alınır (zehirli boya), sonra denize indirilir; iskeledeki
// yeri sözleşmeyle korunur. İki teknede bakım bitti; ikisi şu an karada (indirme planlı).
seasonalNow.slice(0, 2).forEach((stay) => {
  const liftDay = addDays(stay.start, int(2, 4));
  const days = int(3, 4);
  order(stay, 'lift', liftDay, { status: 'DONE' });
  order(stay, 'wash', liftDay, { status: 'DONE' });
  order(stay, 'antifouling', addDays(liftDay, 1), { status: 'DONE' });
  order(stay, 'yard', addDays(liftDay, days), { status: 'DONE', quantity: days, note: 'Karada bekleme (gün sayısı)' });
  order(stay, 'launch', addDays(liftDay, days), { status: 'DONE' });
});
seasonalNow.slice(2, 4).forEach((stay) => {
  const liftDay = addDays(today, -2);
  const launchDay = addDays(today, int(1, 3));
  order(stay, 'lift', liftDay, { status: 'DONE' });
  order(stay, 'wash', liftDay, { status: 'DONE' });
  order(stay, 'antifouling', addDays(liftDay, 1), { status: 'DONE' });
  order(stay, 'yard', launchDay, { status: 'PLANNED', quantity: nightsOf(liftDay, launchDay), note: 'Karada bekleme (gün sayısı); indirmede yapıldı' });
  order(stay, 'launch', launchDay, { status: 'PLANNED', note: 'Sahibi ile teyitli' });
});
// Planlanmış ve iptal edilmiş birkaç sipariş.
berthedNow.slice(0, 5).forEach((stay, index) => order(stay, index % 2 === 0 ? 'wash' : 'pumpout', addDays(today, index), { status: 'PLANNED' }));
if (berthedNow[6]) order(berthedNow[6], 'lift', addDays(today, 2), { status: 'CANCELLED' });

/* ─────────────── Yazma ─────────────── */

// Ayrılmış sözleşmelerin folyosu kapanır; bakiye son gün ödenir.
for (const stay of occupied.filter((row) => row.status === 'CHECKED_OUT')) {
  const folio = folios.get(stay.reservationId);
  if (!folio) continue;
  const rest = Math.round((folio.charges - folio.paid) * 100) / 100;
  if (rest > 0.004) pay(stay.reservationId, rest, stay.end, 'TRANSFER');
  folio.closed = true;
  folio.closedAt = at(stay.end, 12);
}
const insertChunks = async (model, data) => {
  for (let from = 0; from < data.length; from += CHUNK) await prisma[model].createMany({ data: data.slice(from, from + CHUNK) });
};
await insertChunks('reservation', reservations);
await insertChunks('reservationNight', nights);
await insertChunks('marinaContract', marinaContracts);
await insertChunks('folio', [...folios.values()].map((folio) => ({
  id: folio.id, hotelId, reservationId: folio.reservationId, guestId: folio.guestId, currency: 'EUR', status: folio.closed ? 'CLOSED' : 'OPEN',
  chargesTotal: money(folio.charges), paymentsTotal: money(folio.paid), balance: money(folio.charges - folio.paid), openedBy: ACTOR,
  closedAt: folio.closed ? folio.closedAt : null, closedBy: folio.closed ? ACTOR : null,
})));
await insertChunks('folioItem', items);
await insertChunks('payment', payments);
await insertChunks('marinaMeterReading', readings);
await insertChunks('marinaServiceOrder', orders);
// Yerdeki tekneler: yer dolu (ön büro girişi bunu yapar; demo doğrudan yazdığı için burada).
await prisma.room.updateMany({ where: { hotelId, id: { in: berthedNow.map((row) => row.berth.id) } }, data: { occupancy: 'OCCUPIED' } });
// Bir yerde ponton bakımı (arızada), sezon sonu ayrılan yerlerin kontrolü yapıldı (temiz).
const maintenance = berths.find((berth) => berth.pier === 'B' && !berthedNow.some((row) => row.berth.id === berth.id) && free(berth, addDays(today, -2), addDays(today, 6)));
if (maintenance) {
  await prisma.roomBlock.create({ data: { hotelId, roomId: maintenance.id, type: 'OUT_OF_ORDER', startDate: midnight(addDays(today, -2)), endDate: midnight(addDays(today, 6)), reason: 'Ponton bağlantı bakımı', createdBy: ACTOR } });
}

console.log(
  `Marina demo: ${MARINA.code} ${setup.created ? 'kuruldu' : 'vardı'} (${setup.memberships} kişiye erişim) · ${PIERS.length} iskele, ${berths.length} bağlama yeri · ` +
    `${boats.length} tekne · ${marinaContracts.length} sözleşme (${berthedNow.length} bağlı) · ${nights.length} gece, ${items.length} folyo kalemi, ${payments.length} ödeme · ` +
    `${readings.length} sayaç okuması · ${orders.length} kara hizmeti.`,
);
await prisma.$disconnect();
