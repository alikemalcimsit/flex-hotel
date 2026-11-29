/**
 * Öğrenci yurdu (modül 65) demo verisi.
 *
 *   DATABASE_URL=postgresql://... DEMO_CONFIRM=DEMO node scripts/demo-dorm.mjs [--reset]
 *
 * "Flex Öğrenci Yurdu (örnek)" (`DEMO-YRT`) tesisini yoksa DEMO otelinden yeni otel sihirbazının servisiyle açar
 * (genel parametreler ve rol matrisi kopyalanır; oda tipleri, sezonlar ve vergiler yurda özgü yazılır), türünü yurt
 * yapar, DEMO'nun zinciri varsa ona katar ve DEMO'nun yöneticileri / müdürlerine aynı rolle erişim verir. Sonra:
 * 28 oda / 76 yatak (A Blok kız, B Blok erkek), üç dönem (geçen bahar bitti, bu güz sürüyor, gelecek bahar kayıtta),
 * 64 öğrenci (geçerli T.C. kimlik no, veliler, giriş kartı), dönemlik kayıtlar (gecelik tahakkuk folyoda, taksit planına
 * göre ödemeler; bir kısmı gecikmiş), son iki haftanın kapı kayıtları (geç girişler, reddedilen kart), izinler, üç
 * haftalık yemek listesi.
 *
 * Veri varsa `--reset` ister: yalnız DEMO-YRT'nin verisi silinip yeniden yazılır (DEMO'ya dokunulmaz). Gerçek kişiye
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
const CHUNK = 2000;
const DORM = Object.freeze({
  code: 'DEMO-YRT',
  name: 'Flex Öğrenci Yurdu (örnek)',
  address: 'Ziya Gökalp Cad. No: 27, 06420 Çankaya / Ankara',
  phone: '+90 312 555 27 27',
  email: 'yurt@flexotelleri.example',
});
const SHARED_ROLES = Object.freeze(['ADMIN', 'MANAGER']);
const RESET = process.argv.includes('--reset');

/* ─────────────── Belirli rastgelelik (aynı tohum aynı veri) ─────────────── */

let seed = 6_520_265;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];

/** Geçerli T.C. kimlik no. */
function tckn() {
  const digits = [1 + Math.floor(rand() * 9), ...Array.from({ length: 8 }, () => Math.floor(rand() * 10))];
  const odd = digits[0] + digits[2] + digits[4] + digits[6] + digits[8];
  const even = digits[1] + digits[3] + digits[5] + digits[7];
  digits.push((((odd * 7 - even) % 10) + 10) % 10);
  digits.push(digits.reduce((sum, digit) => sum + digit, 0) % 10);
  return digits.join('');
}
const phone = () => `+905${pick(['30', '32', '33', '35', '36', '42', '43', '44', '45', '52', '53', '54', '55'])}${String(int(1_000_000, 9_999_999))}`;
const cardUid = () => Array.from({ length: 8 }, () => '0123456789ABCDEF'[int(0, 15)]).join('');
const money = (value) => (Math.round(value * 100) / 100).toFixed(2);

/* ─────────────── Tesis ─────────────── */

const demo = await prisma.hotel.findFirst({ where: { code: 'DEMO' } });
if (!demo) {
  console.error('DEMO oteli yok; önce `npm run seed` ve `demo-data.mjs`.');
  process.exit(1);
}

const setup = await writeWithEvents(async (tx) => {
  let dorm = await tx.hotel.findFirst({ where: { code: DORM.code } });
  let created = false;
  if (!dorm) {
    const result = await createHotelFromTemplate(tx, {
      identity: { name: DORM.name, code: DORM.code, timezone: demo.timezone, currency: demo.currency, address: DORM.address, phone: DORM.phone, email: DORM.email },
      source: demo,
      copy: ['GENERAL', 'ROLE_MATRIX'],
      groupId: demo.groupId ?? null,
    });
    dorm = result.hotel;
    created = true;
    await recordAudit(tx, { hotelId: dorm.id, entity: 'Hotel', entityId: dorm.id, action: 'CREATE', after: { name: dorm.name, code: dorm.code, sourceHotelId: demo.id, copied: result.copied } });
  }
  // Yurt: giriş öğlen, çıkış sabah; varsayılan yarım pansiyon (kahvaltı + akşam).
  dorm = await tx.hotel.update({ where: { id: dorm.id }, data: { vertical: 'DORMITORY', defaultBoardType: 'HB', checkInTime: '12:00', checkOutTime: '11:00', groupId: demo.groupId ?? dorm.groupId } });
  const people = await tx.user.findMany({ where: { hotelId: demo.id, isActive: true, role: { in: SHARED_ROLES } }, select: { id: true, role: true } });
  for (const person of people) {
    await tx.userHotel.upsert({
      where: { userId_hotelId: { userId: person.id, hotelId: dorm.id } },
      create: { userId: person.id, hotelId: dorm.id, role: person.role, createdBy: ACTOR },
      update: { role: person.role, updatedBy: ACTOR },
    });
  }
  return { dorm, created, memberships: people.length };
});
const hotel = setup.dorm;
const hotelId = hotel.id;
const tz = hotel.timezone;
const today = core.toIsoDay(core.calendarDateInTimeZone(tz));
const midnight = (iso) => new Date(`${iso}T00:00:00.000Z`);
const addDays = (iso, n) => core.toIsoDay(new Date(midnight(iso).getTime() + n * 86_400_000));
/** Otelin saatinde gün + saat:dakika → an. */
const at = (iso, hour, minute = 0) => contracts.zonedWallTimeToUtc(`${iso}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, tz);

/* ─────────────── Sıfırlama ─────────────── */

const existing = await prisma.dormStudent.count({ where: { hotelId } });
if (existing > 0 && !RESET) {
  console.log(`${DORM.code}: yurt verisi zaten var (${existing} öğrenci). Yenilemek için --reset.`);
  await prisma.$disconnect();
  process.exit(0);
}
if (RESET) {
  const purge = (sql) => prisma.$executeRawUnsafe(sql, hotelId);
  // Sıra: bağımlılardan bağlılara (RESTRICT yabancı anahtarlar).
  for (const sql of [
    'DELETE FROM "DormAccessLog" WHERE "hotelId" = $1',
    'DELETE FROM "DormLeave" WHERE "hotelId" = $1',
    'DELETE FROM "DormMeal" WHERE "hotelId" = $1',
    'DELETE FROM "DormInstallment" WHERE "hotelId" = $1',
    'DELETE FROM "DormEnrollment" WHERE "hotelId" = $1',
    'DELETE FROM "DormGuardian" WHERE "hotelId" = $1',
    'DELETE FROM "DormStudent" WHERE "hotelId" = $1',
    'DELETE FROM "DormSettings" WHERE "hotelId" = $1',
    'DELETE FROM "StaffAlert" WHERE "hotelId" = $1 AND "kind" = \'DORMITORY\'',
    'DELETE FROM "Payment" WHERE "hotelId" = $1 AND "reversalOfId" IS NOT NULL',
    'DELETE FROM "Payment" WHERE "hotelId" = $1',
    'DELETE FROM "FolioItem" WHERE "hotelId" = $1',
    'DELETE FROM "Folio" WHERE "hotelId" = $1',
    'DELETE FROM "ReservationNight" WHERE "hotelId" = $1',
    'DELETE FROM "RoomStaySegment" WHERE "hotelId" = $1',
    'DELETE FROM "ReservationGuest" WHERE "hotelId" = $1',
    'DELETE FROM "HousekeepingTask" WHERE "hotelId" = $1',
    'DELETE FROM "KbsNotification" WHERE "hotelId" = $1',
    'DELETE FROM "Reservation" WHERE "hotelId" = $1',
    'DELETE FROM "Guest" WHERE "hotelId" = $1',
    'DELETE FROM "Room" WHERE "hotelId" = $1',
    'DELETE FROM "DormRoom" WHERE "hotelId" = $1',
    'DELETE FROM "DormTerm" WHERE "hotelId" = $1',
  ]) {
    await purge(sql);
  }
  console.log('Önceki yurt demo verisi silindi.');
}

/* ─────────────── Ayar, vergiler, yatak tipleri ─────────────── */

await prisma.dormSettings.upsert({
  where: { hotelId },
  create: { hotelId, curfewTime: '23:00', lateGraceMinutes: 10, curfewAlert: true, overdueAlert: true, updatedBy: ACTOR },
  update: { curfewTime: '23:00', lateGraceMinutes: 10, curfewAlert: true, overdueAlert: true, updatedBy: ACTOR, lastCurfewAt: null, lastOverdueDay: null },
});
// Konaklama KDV'si (%10, fiyata dahil). Tesisin vergi ayarını muhasebecisi teyit eder (Ayarlar → Vergiler).
if (!(await prisma.tax.findFirst({ where: { hotelId } }))) {
  await prisma.tax.create({ data: { hotelId, name: 'KDV %10', rate: '10', isIncluded: true, appliesTo: ['ROOM', 'FNB'] } });
}
const BED_TYPES = [
  { code: 'Y4', name: '4 kişilik oda yatağı', description: 'Ortak çalışma masası, kişisel dolap' },
  { code: 'Y2', name: '2 kişilik oda yatağı', description: 'Odada lavabo, kişisel dolap ve çalışma masası' },
  { code: 'Y1', name: 'Tek kişilik oda', description: 'Banyolu tek kişilik oda' },
];
const typeByCode = {};
for (const type of BED_TYPES) {
  const found = await prisma.roomType.findFirst({ where: { hotelId, code: type.code } });
  typeByCode[type.code] = found ?? (await prisma.roomType.create({ data: { hotelId, code: type.code, name: type.name, description: type.description, basePrice: '0', capacityAdults: 1, capacityChildren: 0 } }));
}

/* ─────────────── Odalar ve yataklar ─────────────── */

const ROOM_PLAN = [];
for (const [block, gender, base] of [['A Blok', 'FEMALE', 100], ['B Blok', 'MALE', 200]]) {
  for (let index = 1; index <= 6; index += 1) ROOM_PLAN.push({ number: String(base + index), floor: 1, block, gender, type: 'Y4', beds: 4 });
  for (let index = 7; index <= 12; index += 1) ROOM_PLAN.push({ number: String(base + index), floor: 2, block, gender, type: 'Y2', beds: 2 });
  for (let index = 13; index <= 14; index += 1) ROOM_PLAN.push({ number: String(base + index), floor: 2, block, gender, type: 'Y1', beds: 1 });
}
const beds = [];
for (const plan of ROOM_PLAN) {
  const room = await prisma.dormRoom.create({ data: { hotelId, number: plan.number, floor: plan.floor, block: plan.block, gender: plan.gender, createdBy: ACTOR } });
  for (const label of contracts.bedLabels(plan.beds)) {
    const bed = await prisma.room.create({
      data: { hotelId, number: contracts.bedNumber(plan.number, label), floor: plan.floor, roomTypeId: typeByCode[plan.type].id, dormRoomId: room.id, bedLabel: label },
    });
    beds.push({ id: bed.id, number: bed.number, gender: plan.gender, type: plan.type, roomTypeId: typeByCode[plan.type].id });
  }
}

/* ─────────────── Dönemler ─────────────── */

// Dönemler bugüne göre: geçen bahar bitti, bu güz sürüyor, gelecek bahar kayıtta.
const fallStart = `${Number(today.slice(0, 4)) - (today.slice(5) < '09-01' ? 1 : 0)}-09-14`;
const fallYear = Number(fallStart.slice(0, 4));
const TERMS = [
  { key: 'pastSpring', name: `${fallYear - 1}-${fallYear} Bahar`, startDate: `${fallYear}-02-16`, endDate: `${fallYear}-06-27`, status: 'CLOSED', fees: { Y4: 38000, Y2: 49000, Y1: 65000 } },
  { key: 'fall', name: `${fallYear}-${fallYear + 1} Güz`, startDate: fallStart, endDate: `${fallYear + 1}-01-30`, status: 'OPEN', fees: { Y4: 42000, Y2: 54000, Y1: 72000 } },
  { key: 'spring', name: `${fallYear}-${fallYear + 1} Bahar`, startDate: `${fallYear + 1}-02-15`, endDate: `${fallYear + 1}-06-26`, status: 'OPEN', fees: { Y4: 44000, Y2: 56500, Y1: 75000 } },
];
const terms = {};
for (const term of TERMS) {
  const firstDueDate = addDays(term.startDate, -4);
  terms[term.key] = {
    ...term,
    firstDueDate,
    row: await prisma.dormTerm.create({
      data: {
        hotelId,
        name: term.name,
        startDate: midnight(term.startDate),
        endDate: midnight(term.endDate),
        boardType: 'HB',
        installmentCount: 5,
        firstDueDate: midnight(firstDueDate),
        intervalMonths: 1,
        status: term.status,
        createdBy: ACTOR,
        fees: { create: Object.entries(term.fees).map(([code, amount]) => ({ roomTypeId: typeByCode[code].id, amount: String(amount) })) },
      },
    }),
  };
}

/* ─────────────── Öğrenciler ─────────────── */

const FEMALE = ['Elif', 'Zeynep', 'Defne', 'Ecrin', 'Azra', 'Nehir', 'Ela', 'Duru', 'Asel', 'Ayşe', 'Meryem', 'İrem', 'Sude', 'Buse', 'Melis', 'Derin', 'Esila', 'Nisa', 'Yağmur', 'Ceren', 'Ilgın', 'Beren', 'Selin', 'Damla', 'Simge', 'Gizem', 'Pelin', 'Özge', 'Ezgi', 'Berra', 'Hira', 'Lina'];
const MALE = ['Yusuf', 'Eymen', 'Ömer', 'Mustafa', 'Kerem', 'Emir', 'Aras', 'Mert', 'Efe', 'Burak', 'Can', 'Kaan', 'Arda', 'Berk', 'Deniz', 'Onur', 'Tolga', 'Emre', 'Batuhan', 'Furkan', 'Oğuz', 'Serkan', 'Umut', 'Alp', 'Eren', 'Doruk', 'Yiğit', 'Barış', 'Cem', 'Taha', 'Ali', 'Hakan'];
const SURNAMES = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Yıldırım', 'Öztürk', 'Aydın', 'Özdemir', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt', 'Özkan', 'Şimşek', 'Polat', 'Erdoğan', 'Güneş', 'Aksoy', 'Turan', 'Korkmaz', 'Bulut', 'Keskin', 'Ünal', 'Tekin'];
const SCHOOLS = [
  ['Ankara Üniversitesi', ['Hukuk', 'Tıp', 'Siyasal Bilgiler', 'Dil ve Tarih-Coğrafya']],
  ['Orta Doğu Teknik Üniversitesi', ['Bilgisayar Mühendisliği', 'Makine Mühendisliği', 'İktisat', 'Mimarlık']],
  ['Hacettepe Üniversitesi', ['Hemşirelik', 'Eczacılık', 'Psikoloji', 'İstatistik']],
  ['Gazi Üniversitesi', ['Elektrik-Elektronik Mühendisliği', 'Endüstri Mühendisliği', 'İşletme']],
  ['Bilkent Üniversitesi', ['Uluslararası İlişkiler', 'Matematik', 'Grafik Tasarım']],
  ['TOBB ETÜ', ['Yazılım Mühendisliği', 'Tarih']],
];
const CLASS_YEARS = ['PREP', 'Y1', 'Y1', 'Y2', 'Y2', 'Y3', 'Y4', 'MASTERS'];
const DIET = [null, null, null, null, null, null, 'Vejetaryen', 'Çölyak (glütensiz)', 'Fıstık alerjisi', 'Laktozsuz'];

const guests = [];
const students = [];
const guardians = [];
const usedCards = new Set();
const usedNames = new Set();
for (let index = 0; index < 64; index += 1) {
  const gender = index % 2 === 0 ? 'FEMALE' : 'MALE';
  let firstName;
  let lastName;
  do {
    firstName = pick(gender === 'FEMALE' ? FEMALE : MALE);
    lastName = pick(SURNAMES);
  } while (usedNames.has(`${firstName} ${lastName}`));
  usedNames.add(`${firstName} ${lastName}`);
  const [school, departments] = pick(SCHOOLS);
  const birthYear = fallYear - int(17, 24);
  const guestId = randomUUID();
  guests.push({
    id: guestId,
    hotelId,
    firstName,
    lastName,
    phone: phone(),
    email: `${firstName}.${lastName}`.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z.]/g, '') + `${int(1, 99)}@ogrenci.example`,
    nationality: 'TR',
    idType: 'NATIONAL_ID',
    idNumber: tckn(),
    birthDate: midnight(`${birthYear}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`),
    gender,
    birthPlace: pick(['Ankara', 'Konya', 'Kayseri', 'Eskişehir', 'Sivas', 'Çorum', 'Yozgat', 'Kırıkkale', 'Samsun', 'Trabzon']),
    fatherName: pick(MALE),
    motherName: pick(FEMALE),
  });
  let card;
  do card = cardUid();
  while (usedCards.has(card));
  usedCards.add(card);
  const studentId = randomUUID();
  students.push({
    id: studentId,
    hotelId,
    guestId,
    gender,
    name: `${firstName} ${lastName}`,
    school,
    department: pick(departments),
    studentNo: `${fallYear - int(0, 3)}${String(int(10000, 99999))}`,
    classYear: pick(CLASS_YEARS),
    cardUid: index % 16 === 15 ? null : card,
    dietNote: pick(DIET),
    createdBy: ACTOR,
    createdAt: at(addDays(fallStart, -int(20, 60)), 10),
  });
  guardians.push({ id: randomUUID(), hotelId, studentId, name: `${pick(FEMALE)} ${lastName}`, relation: 'MOTHER', phone: phone(), isPrimary: true });
  if (rand() < 0.6) guardians.push({ id: randomUUID(), hotelId, studentId, name: `${pick(MALE)} ${lastName}`, relation: 'FATHER', phone: phone(), isPrimary: false });
}
await prisma.guest.createMany({ data: guests });
await prisma.dormStudent.createMany({ data: students.map(({ gender, name, ...row }) => row) });
await prisma.dormGuardian.createMany({ data: guardians });

/* ─────────────── Kayıtlar: rezervasyon, geceler, folyo, ödemeler ─────────────── */

const hotelTaxes = (await prisma.tax.findMany({ where: { hotelId }, select: { id: true, name: true, rate: true, isIncluded: true, appliesTo: true } })).map((tax) => ({ ...tax, rate: String(tax.rate) }));
const reservations = [];
const nights = [];
const enrollments = [];
const installments = [];
const folios = [];
const items = [];
const payments = [];
let sequence = 0;
const takenBeds = { pastSpring: new Set(), fall: new Set(), spring: new Set() };

/**
 * @param {{ student: any, termKey: string, startDate?: string, discount?: number, discountReason?: string, status: string, payMode: string }} plan
 */
function enroll({ student, termKey, startDate, discount = 0, discountReason = null, status, payMode }) {
  const term = terms[termKey];
  const free = beds.filter((row) => row.gender === student.gender && !takenBeds[termKey].has(row.id));
  if (free.length === 0) return null;
  const bed = pick(free);
  takenBeds[termKey].add(bed.id);
  const checkIn = startDate ?? term.startDate;
  const checkOut = term.endDate;
  const fee = term.fees[bed.type];
  const total = fee - discount;
  const reservationId = randomUUID();
  sequence += 1;
  const createdAt = at(addDays(checkIn, -int(10, 40)), 11);
  const row = {
    id: reservationId,
    hotelId,
    guestId: student.guestId,
    roomTypeId: bed.roomTypeId,
    roomId: bed.id,
    checkIn: midnight(checkIn),
    checkOut: midnight(checkOut),
    adults: 1,
    children: 0,
    status,
    source: 'UI',
    totalPrice: money(total),
    currency: 'TRY',
    boardType: 'HB',
    confirmationCode: `DYR${String(sequence).padStart(6, '0')}`,
    priceMode: 'MANUAL',
    priceNote: discount > 0 ? `Yurt dönem ücreti (${term.name}) − indirim: ${discountReason}` : `Yurt dönem ücreti (${term.name})`,
    notes: `Yurt kaydı: ${term.name}`,
    createdBy: ACTOR,
    createdAt,
    confirmedAt: createdAt,
    ...(status === 'CHECKED_IN' || status === 'CHECKED_OUT' ? { checkedInAt: at(checkIn, 14), checkedInBy: ACTOR } : {}),
    ...(status === 'CHECKED_OUT' ? { checkedOutAt: at(checkOut, 10), checkedOutBy: ACTOR } : {}),
  };
  reservations.push(row);
  // Geceler: toplam eşit, kuruş artığı son geceye.
  const count = contracts.nightsBetween(checkIn, checkOut);
  const base = Math.floor((total * 100) / count) / 100;
  const nightRows = Array.from({ length: count }, (_, index) => ({ id: randomUUID(), hotelId, reservationId, date: midnight(addDays(checkIn, index)), amount: money(index === count - 1 ? total - base * (count - 1) : base) }));
  nights.push(...nightRows);

  const enrollmentId = randomUUID();
  enrollments.push({ id: enrollmentId, hotelId, termId: term.row.id, studentId: student.id, reservationId, requestId: randomUUID(), feeAmount: money(fee), discountAmount: money(discount), discountReason, createdBy: ACTOR, createdAt });
  const plan = contracts.buildInstallmentPlan({ total: money(total), count: 5, firstDueDate: term.firstDueDate, intervalMonths: 1, today: core.toIsoDay(createdAt) > term.firstDueDate ? core.toIsoDay(createdAt) : null });
  for (const entry of plan) installments.push({ id: randomUUID(), hotelId, enrollmentId, seq: entry.seq, dueDate: midnight(entry.dueDate), amount: entry.amount });

  // Folyo: geçmiş gecelerin oda ücreti tahakkuku + taksit vadelerine göre ödemeler.
  if (status === 'CHECKED_IN' || status === 'CHECKED_OUT' || plan.some((entry) => entry.dueDate < today)) {
    const folio = { id: randomUUID(), charges: 0, paid: 0 };
    for (const night of nightRows) {
      const day = core.toIsoDay(night.date);
      if (day >= today || status === 'CONFIRMED') continue;
      const line = chargeLine({ amount: night.amount, quantity: 1, taxCategory: 'ROOM', taxes: hotelTaxes });
      items.push({
        id: randomUUID(), hotelId, folioId: folio.id, reservationId, quantity: 1, postedBy: ACTOR, postedAt: at(addDays(day, 1), 3), sourceKey: `demo:${randomUUID()}`,
        type: 'ROOM', source: 'ROOM_NIGHT', description: `Yurt ücreti · ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)} gecesi`, serviceDate: midnight(day),
        amount: line.amount, netAmount: line.netAmount, taxAmount: line.taxAmount, total: line.total, taxLines: line.taxLines,
      });
      folio.charges += Number(line.total);
    }
    for (const entry of plan) {
      if (entry.dueDate >= today) break;
      // payMode: PAID → her vade zamanında; LATE → son vade ödenmedi; BEHIND → son iki vade ödenmedi; PARTIAL → son vadenin yarısı.
      const last = plan.filter((row) => row.dueDate < today).at(-1);
      const beforeLast = plan.filter((row) => row.dueDate < today).at(-2);
      if (payMode === 'LATE' && entry === last) continue;
      if (payMode === 'BEHIND' && (entry === last || entry === beforeLast)) continue;
      const amount = payMode === 'PARTIAL' && entry === last ? Math.round(Number(entry.amount) / 2) : Number(entry.amount);
      const day = entry.dueDate < core.toIsoDay(createdAt) ? core.toIsoDay(createdAt) : addDays(entry.dueDate, -int(0, 3));
      payments.push({
        id: randomUUID(), hotelId, folioId: folio.id, reservationId, method: pick(['TRANSFER', 'TRANSFER', 'CARD', 'CASH']), amount: money(amount), folioAmount: money(amount),
        businessDate: midnight(day), receivedBy: ACTOR, receivedAt: at(day, 11), postedAt: at(day, 11), sourceKey: `demo:${randomUUID()}`,
      });
      folio.paid += amount;
    }
    if (status === 'CHECKED_OUT' && folio.charges - folio.paid > 0.004) {
      const rest = Math.round((folio.charges - folio.paid) * 100) / 100;
      payments.push({ id: randomUUID(), hotelId, folioId: folio.id, reservationId, method: 'TRANSFER', amount: money(rest), folioAmount: money(rest), businessDate: midnight(checkOut), receivedBy: ACTOR, receivedAt: at(checkOut, 9), postedAt: at(checkOut, 9), sourceKey: `demo:${randomUUID()}` });
      folio.paid += rest;
    }
    const closed = status === 'CHECKED_OUT';
    folios.push({
      id: folio.id, hotelId, reservationId, guestId: student.guestId, status: closed ? 'CLOSED' : 'OPEN',
      chargesTotal: money(folio.charges), paymentsTotal: money(folio.paid), balance: money(folio.charges - folio.paid), openedBy: ACTOR,
      closedAt: closed ? at(checkOut, 10) : null, closedBy: closed ? ACTOR : null,
    });
  }
  return { reservationId, bed };
}

const fallStarted = today >= fallStart;
const inHouse = [];
students.forEach((student, index) => {
  // Geçen bahar: ilk 24 öğrenci kaldı ve ayrıldı (tamamı ödendi).
  if (index < 24 && terms.pastSpring.endDate < today) enroll({ student, termKey: 'pastSpring', status: 'CHECKED_OUT', payMode: 'PAID' });
  // Bu güz: 58 öğrenci; 5'i geç geldi (kalan gece kadar indirim), 3'ü burslu (%50).
  if (index < 58) {
    const late = index >= 50 && index < 55 && fallStarted;
    const startDate = late ? addDays(fallStart, int(20, 40)) : undefined;
    let discount = 0;
    let discountReason = null;
    if (late) {
      discount = Number(contracts.proRataFee({ fee: '42000', termStart: fallStart, termEnd: terms.fall.endDate, from: startDate }).discount);
      discountReason = 'Dönem başladıktan sonra kayıt (kalan gece)';
    } else if (index % 19 === 3) {
      discount = 21000;
      discountReason = 'Başarı bursu (%50)';
    }
    const payMode = index % 9 === 4 ? 'LATE' : index % 23 === 7 ? 'BEHIND' : index % 13 === 6 ? 'PARTIAL' : 'PAID';
    const result = enroll({ student, termKey: 'fall', startDate, discount, discountReason, status: fallStarted ? 'CHECKED_IN' : 'CONFIRMED', payMode });
    if (result && fallStarted) inHouse.push({ student, bed: result.bed });
  }
  // Gelecek bahar: erken kayıt yaptıran 6 öğrenci.
  if (index >= 40 && index < 46) enroll({ student, termKey: 'spring', status: 'CONFIRMED', payMode: 'PAID' });
});

const insertChunks = async (model, data) => {
  for (let from = 0; from < data.length; from += CHUNK) await prisma[model].createMany({ data: data.slice(from, from + CHUNK) });
};
await insertChunks('reservation', reservations);
await insertChunks('reservationNight', nights);
await insertChunks('dormEnrollment', enrollments);
await insertChunks('dormInstallment', installments);
await insertChunks('folio', folios);
await insertChunks('folioItem', items);
await insertChunks('payment', payments);
// Yurtta kalanların yatakları dolu (ön büro girişi bunu yapar; demo doğrudan yazdığı için burada).
await prisma.room.updateMany({ where: { hotelId, id: { in: inHouse.map((row) => row.bed.id) } }, data: { occupancy: 'OCCUPIED' } });

/* ─────────────── Kapı kayıtları, izinler ─────────────── */

const now = new Date();
const logs = [];
const leaves = [];
const presence = new Map();
const lastWeekend = (() => {
  let day = today;
  while (new Date(`${day}T00:00:00Z`).getUTCDay() !== 5) day = addDays(day, -1);
  return day;
})();
inHouse.forEach(({ student }, index) => {
  if (!student.cardUid && index % 2 === 0) return;
  // Geçen hafta sonu ailesine giden öğrenciler (cuma 17:00 – pazar 20:00).
  const away = index % 7 === 2;
  if (away) {
    leaves.push({ id: randomUUID(), hotelId, studentId: student.id, startsAt: at(lastWeekend, 17), endsAt: at(addDays(lastWeekend, 2), 20), reason: 'Hafta sonu aile ziyareti', destination: pick(['Konya', 'Kayseri', 'Eskişehir', 'Çorum']), guardianInformed: true, createdBy: ACTOR, createdAt: at(addDays(lastWeekend, -1), 15) });
  }
  let state = 'UNKNOWN';
  let stateAt = null;
  for (let back = 14; back >= 0; back -= 1) {
    const day = addDays(today, -back);
    const onLeave = away && day >= lastWeekend && day <= addDays(lastWeekend, 2);
    if (onLeave && day !== lastWeekend) continue;
    const out = at(day, int(7, 9), int(0, 59));
    const lateNight = rand() < 0.05;
    const back_ = lateNight ? at(day, 23, int(15, 55)) : at(day, int(16, 22), int(0, 59));
    for (const [direction, when] of [['OUT', out], ['IN', onLeave ? null : back_]]) {
      if (!when || when > now) continue;
      logs.push({ id: randomUUID(), hotelId, studentId: student.id, direction, result: 'ALLOWED', method: student.cardUid ? 'CARD' : 'MANUAL', cardUid: student.cardUid, gate: 'Ana kapı', late: direction === 'IN' && lateNight, at: when, recordedBy: student.cardUid ? 'onburo@hotel.local' : ACTOR });
      state = direction;
      stateAt = when;
    }
  }
  presence.set(student.id, { presence: state, presenceAt: stateAt });
});
// Reddedilen denemeler: tanımsız kart ve ayrılmış öğrencinin eski kartı.
for (let index = 0; index < 4; index += 1) {
  logs.push({ id: randomUUID(), hotelId, studentId: null, direction: null, result: 'DENIED', denyReason: 'UNKNOWN_CARD', method: 'CARD', cardUid: cardUid(), gate: 'Ana kapı', late: false, at: at(addDays(today, -int(1, 10)), int(9, 21), int(0, 59)), recordedBy: 'onburo@hotel.local' });
}
// Şu an süren izin: iki öğrenci bu hafta sonu evde.
for (const { student } of inHouse.slice(3, 5)) {
  leaves.push({ id: randomUUID(), hotelId, studentId: student.id, startsAt: new Date(now.getTime() - 5 * 3_600_000), endsAt: new Date(now.getTime() + 40 * 3_600_000), reason: pick(['Ailesinin yanına gitti', 'Staj görüşmesi (İstanbul)']), destination: pick(['İstanbul', 'Bursa']), guardianInformed: true, createdBy: ACTOR, createdAt: new Date(now.getTime() - 26 * 3_600_000) });
  logs.push({ id: randomUUID(), hotelId, studentId: student.id, direction: 'OUT', result: 'ALLOWED', method: 'CARD', cardUid: student.cardUid, gate: 'Ana kapı', late: false, at: new Date(now.getTime() - 5 * 3_600_000 + 600_000), recordedBy: 'onburo@hotel.local' });
  presence.set(student.id, { presence: 'OUT', presenceAt: new Date(now.getTime() - 5 * 3_600_000 + 600_000) });
}
await insertChunks('dormAccessLog', logs.filter((log) => log.at <= now));
await insertChunks('dormLeave', leaves);
for (const [studentId, state] of presence) {
  if (state.presence !== 'UNKNOWN') await prisma.dormStudent.update({ where: { id: studentId }, data: state });
}

/* ─────────────── Yemek listesi (geçen, bu, gelecek hafta) ─────────────── */

const BREAKFAST = [
  ['Beyaz peynir', 'Zeytin', 'Domates, salatalık', 'Haşlanmış yumurta', 'Bal, tereyağı', 'Çay'],
  ['Kaşar peyniri', 'Menemen', 'Zeytin', 'Reçel', 'Simit', 'Çay'],
  ['Tulum peyniri', 'Sucuklu yumurta', 'Söğüş', 'Tahin pekmez', 'Çay'],
  ['Peynir tabağı', 'Omlet', 'Zeytin', 'Fındık ezmesi', 'Poğaça', 'Çay'],
  ['Lor peyniri', 'Patates kızartması', 'Zeytin', 'Domates', 'Bal', 'Çay'],
];
const DINNER = [
  ['Mercimek çorbası', 'Tavuk sote', 'Pirinç pilavı', 'Ayran'],
  ['Ezogelin çorbası', 'Etli kuru fasulye', 'Bulgur pilavı', 'Turşu'],
  ['Tarhana çorbası', 'Fırında köfte, patates', 'Çoban salata', 'Sütlaç'],
  ['Yayla çorbası', 'Tavuk şiş', 'Şehriyeli pilav', 'Mevsim salata'],
  ['Domates çorbası', 'Etli nohut', 'Pirinç pilavı', 'Cacık'],
  ['Sebze çorbası', 'Fırın makarna', 'Yoğurt', 'Meyve'],
  ['Mantar çorbası', 'Etli türlü', 'Bulgur pilavı', 'Revani'],
];
const LUNCH = [['Tavuk dürüm', 'Ayran'], ['Mercimek köftesi', 'Ayran'], ['Kaşarlı tost', 'Çorba', 'Ayran'], ['Nohutlu pilav', 'Ayran']];
const meals = [];
const week0 = contracts.mondayOf(today);
for (const weekStart of [contracts.dormShiftDay(week0, -7), week0, contracts.dormShiftDay(week0, 7)]) {
  contracts.weekDays(weekStart).forEach((date, index) => {
    meals.push({ id: randomUUID(), hotelId, date: midnight(date), meal: 'BREAKFAST', items: BREAKFAST[(index + date.length) % BREAKFAST.length], calories: int(600, 780), updatedBy: ACTOR });
    // Hafta içi öğle (yarım pansiyon dışı, isteğe bağlı paket öğle); hafta sonu yok.
    if (index < 5) meals.push({ id: randomUUID(), hotelId, date: midnight(date), meal: 'LUNCH', items: LUNCH[index % LUNCH.length], calories: int(550, 700), note: 'Paket öğle (isteyene)', updatedBy: ACTOR });
    meals.push({ id: randomUUID(), hotelId, date: midnight(date), meal: 'DINNER', items: DINNER[(index + Number(weekStart.slice(8))) % DINNER.length], calories: int(850, 1100), note: index === 2 ? 'Vejetaryen seçenek: sebzeli güveç' : null, updatedBy: ACTOR });
  });
}
await insertChunks('dormMeal', meals);

console.log(
  `Yurt demo: ${DORM.code} ${setup.created ? 'kuruldu' : 'vardı'} (${setup.memberships} kişiye erişim) · ${ROOM_PLAN.length} oda, ${beds.length} yatak · ` +
    `${students.length} öğrenci, ${guardians.length} veli · ${enrollments.length} kayıt (${inHouse.length} yurtta) · ${nights.length} gece, ` +
    `${items.length} folyo kalemi, ${payments.length} ödeme · ${logs.length} kapı kaydı, ${leaves.length} izin · ${meals.length} öğün.`,
);
await prisma.$disconnect();
