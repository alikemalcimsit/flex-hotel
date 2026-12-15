import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

/**
 * Göç sihirbazının büyük veride süresi (modül 69; ölçüm aracı, üretimde çalışmaz).
 *
 *   DATABASE_URL=postgresql://.../hotelos_perf node scripts/perf-migration.mjs
 *
 * Tek projede 300 bin misafir, 50 bin gelecek rezervasyon ve 100 acentenin kontratı (4000 fiyat satırı). Sunucunun iş
 * çalıştırıcısıyla aynı yol (`drainJobs`, tur bütçesi, imleç); ölçülen:
 * 1. Yükleme: ekranın gönderdiği 2000'lik partiler (`uploadRows`).
 * 2. Prova: bütün satırlar (şema, eşleme, dosyada tekrar, mevcut misafir, kapasite takvimi).
 * 3. Aktarım: önce birkaç turda durdurulur, sonra kaldığı yerden sürdürülür (kesinti); misafir ve kontratın tamamı,
 *    rezervasyonların `PERF_COMMIT_STAYS` kadarı (varsayılan tamamı) yazılır. Bitince çift kayıt olmadığı sayılarla denetlenir.
 * 4. Mutabakat (aktarım sonunda) ve kesme günü: aynı dosyalar yeniden yüklenip prova edilir — hepsi "daha önce aktarıldı".
 * 5. Hata listesi derin sayfa, sorgu planları.
 *
 * Oda yoksa 2500 kişilik otel kurulur (800 oda). Kaynak numaraları çalıştırmaya özeldir; her çalıştırma veritabanını büyütür.
 */

const url = process.env.DATABASE_URL ?? '';
if (!/hotelos_perf/.test(url)) {
  console.error('Bu betik yalnızca hotelos_perf veritabanında çalışır.');
  process.exit(1);
}

const GUESTS = Number(process.env.PERF_GUESTS ?? 300_000);
const STAYS = Number(process.env.PERF_STAYS ?? 50_000);
const COMMIT_STAYS = Math.min(STAYS, Number(process.env.PERF_COMMIT_STAYS ?? STAYS));
const AGENCIES = 100;
const CONTRACT_LINES = 40;
const ROOM_PLAN = [['STD', 500], ['DLX', 250], ['SUIT', 50]];
const HORIZON_DAYS = 360;
const ACTOR = 'perf@goc.local';

const core = await import('@hotelos/core');
const contracts = await import('@hotelos/hotel-contracts');
const { prisma } = await import('../src/db.js');
const { resolveHotelId } = await import('../src/lib/tenant.js');
const { getBusinessDate } = await import('../src/lib/business-date.js');
const runner = await import('../src/modules/jobs/runner.js');
const { registerMigrationJobs, startProjectJob } = await import('../src/modules/migration/jobs.js');
const service = await import('../src/modules/migration/service.js');
const mappings = await import('../src/modules/migration/mappings.js');

registerMigrationJobs();
const hotelId = await resolveHotelId();
const today = core.toIsoDay(await getBusinessDate(hotelId));
const as = (fn) => core.runWithContext({ correlationId: randomUUID(), actor: ACTOR }, fn);
const run = `P${Date.now().toString(36).toUpperCase()}`;
const results = [];

/** @param {string} name @param {() => Promise<any>} fn @param {number | null} [rows] */
async function step(name, fn, rows = null) {
  const started = performance.now();
  const value = await fn();
  const seconds = (performance.now() - started) / 1000;
  results.push({ adım: name, saniye: Number(seconds.toFixed(1)), 'satır/sn': rows ? Math.round(rows / seconds) : '' });
  console.log(`${name}: ${seconds.toFixed(1)} sn`);
  return value;
}

const dotted = (offset) => core.toIsoDay(core.addDays(new Date(`${today}T00:00:00.000Z`), offset)).split('-').reverse().join('.');

/** Geçerli T.C. kimlik no. @param {number} seed */
function tckn(seed) {
  const nine = String(100_000_000 + (seed % 899_999_999)).slice(0, 9);
  const d = nine.split('').map(Number);
  const tenth = ((((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10) + 10) % 10;
  const eleventh = (d.reduce((sum, value) => sum + value, 0) + tenth) % 10;
  return `${nine}${tenth}${eleventh}`;
}

const FIRST = ['Ayşe', 'Mehmet', 'Elif', 'Can', 'Zeynep', 'Mustafa', 'Hans', 'Anna', 'John', 'Olga'];
const LAST = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Müller', 'Schmidt', 'Smith', 'Ivanova', 'Öztürk'];
const NATIONS = ['TR', 'TR', 'TR', 'DE', 'GB', 'RU', 'NL'];

/* ── Otel: 2500 kişilik (800 oda), 100 acente ── */

const types = Object.fromEntries((await prisma.roomType.findMany({ where: { hotelId }, select: { id: true, code: true } })).map((type) => [type.code, type.id]));
for (const [code] of ROOM_PLAN) {
  if (!types[code]) throw new Error(`Oda tipi ${code} yok (önce seed)`);
}
if ((await prisma.room.count({ where: { hotelId } })) < 800) {
  await step('kurulum: 800 oda', async () => {
    const existing = new Set((await prisma.room.findMany({ where: { hotelId }, select: { number: true } })).map((room) => room.number));
    const data = [];
    let floor = 1;
    for (const [code, count] of ROOM_PLAN) {
      for (let index = 0; index < count; index += 1) {
        const number = `${floor + Math.floor(index / 50)}${String(index % 50).padStart(2, '0')}`;
        if (!existing.has(number)) data.push({ hotelId, number, roomTypeId: types[code], housekeepingStatus: 'CLEAN' });
      }
      floor += Math.ceil(count / 50);
    }
    await prisma.room.createMany({ data, skipDuplicates: true });
  });
}
const agencies = [];
for (let index = 0; index < AGENCIES; index += 1) {
  // Her çalıştırmanın kendi acenteleri: önceki çalıştırmanın aktif kontratlarıyla dönem çakışmasın (acente başına tek aktif kontrat).
  const code = `${run.slice(-6)}${String(index).padStart(3, '0')}`;
  agencies.push(await prisma.agency.upsert({ where: { hotelId_code: { hotelId, code } }, update: {}, create: { hotelId, code, name: `Ölçüm ${run} Acente ${index}`, createdBy: ACTOR } }));
}

/* ── Dosyalar (bellekte) ── */

const guestRow = (index) => ({
  sourceRef: `${run}-G${index}`,
  firstName: FIRST[index % FIRST.length],
  lastName: LAST[Math.floor(index / FIRST.length) % LAST.length],
  nationality: index % 3 === 0 ? 'TR' : NATIONS[index % NATIONS.length],
  ...(index % 3 === 0 ? { idType: 'TC kimlik', idNumber: tckn(index * 7919 + Date.now() % 1000) } : {}),
  ...(index % 3 === 1 ? { email: `${run.toLowerCase()}.g${index}@perf.local` } : {}),
  ...(index % 3 === 2 ? { phone: `+90532${String(index).padStart(7, '0')}` } : {}),
});
// Rezervasyonlar ufka eşit yayılır: oda tipi başına günlük doluluk kapasitenin altında kalsın (yer yoksa aktarılamaz).
const stayPlan = ROOM_PLAN.map(([code, rooms]) => ({ code, share: rooms / 800 }));
const stayRow = (index) => {
  const pick = index % 16 < 10 ? stayPlan[0] : index % 16 < 15 ? stayPlan[1] : stayPlan[2];
  const nights = 1 + (index % 4);
  const start = 1 + Math.floor((index / STAYS) * (HORIZON_DAYS - 6));
  const agency = index % 3 === 0 ? '' : agencies[index % AGENCIES].code;
  return {
    sourceRef: `${run}-R${index}`,
    firstName: FIRST[index % FIRST.length],
    lastName: LAST[(index * 3) % LAST.length],
    email: `${run.toLowerCase()}.r${index}@perf.local`,
    roomType: pick.code,
    board: index % 2 ? 'BB' : 'HB',
    checkIn: dotted(start),
    checkOut: dotted(start + nights),
    adults: '2',
    total: `${(nights * 2_450).toLocaleString('tr-TR')},00`,
    agency,
  };
};
const contractRows = [];
for (const agency of agencies) {
  for (let line = 0; line < CONTRACT_LINES; line += 1) {
    const roomType = ROOM_PLAN[line % 3][0];
    const board = line % 2 ? 'BB' : 'HB';
    const period = Math.floor(line / 6);
    contractRows.push({
      sourceRef: `${run}-K${agency.code}`,
      agency: agency.code,
      name: `${agency.name} 2027`,
      startDate: dotted(1),
      endDate: dotted(HORIZON_DAYS),
      roomType,
      board,
      rateStart: dotted(1 + period * 50),
      rateEnd: dotted(Math.min(HORIZON_DAYS, period * 50 + 50)),
      price: `${2000 + line * 10},00`,
    });
  }
}
// 40 satır: 3 oda tipi × 2 pansiyon = 6 kombinasyon, 7 dönem → aynı kombinasyonda dönem çakışmaz.

const project = await as(() => service.createProject(hotelId, { name: `Ölçüm ${run}`, source: 'GENERIC' }));

/** @param {string} entity @param {number} total @param {(index: number) => object} make */
async function upload(entity, total, make) {
  for (let offset = 0; offset < total; offset += contracts.MIGRATION_UPLOAD_BATCH) {
    const rows = [];
    for (let index = offset; index < Math.min(total, offset + contracts.MIGRATION_UPLOAD_BATCH); index += 1) rows.push(make(index));
    await as(() => service.uploadRows(hotelId, project.id, entity, { fileName: `${entity.toLowerCase()}.xlsx`, replace: offset === 0, offset, rows }));
  }
}
const uploadAll = async () => {
  await upload('CONTRACTS', contractRows.length, (index) => contractRows[index]);
  await upload('GUESTS', GUESTS, guestRow);
  await upload('RESERVATIONS', STAYS, stayRow);
};

await step(`yükleme: ${GUESTS} misafir + ${STAYS} rezervasyon + ${contractRows.length} kontrat satırı`, uploadAll, GUESTS + STAYS + contractRows.length);
await as(() =>
  mappings.saveMappings(hotelId, project.id, {
    mappings: [
      ...ROOM_PLAN.map(([code]) => ({ domain: 'ROOM_TYPE', sourceCode: code, target: types[code] })),
      { domain: 'BOARD', sourceCode: 'BB', target: 'BB' },
      { domain: 'BOARD', sourceCode: 'HB', target: 'HB' },
      ...agencies.map((agency) => ({ domain: 'AGENCY', sourceCode: agency.code, target: agency.id })),
    ],
  }),
);

/** İşi sürdürür; `maxTurns` verilirse o kadar turda keser (kesinti). */
const drain = (maxTurns) => runner.drainJobs({ maxTurns: maxTurns ?? 100_000 });
const projectRow = () => prisma.migrationProject.findUnique({ where: { id: project.id } });

await step('prova', async () => {
  await as(() => startProjectJob(hotelId, project.id, 'VALIDATE'));
  await drain();
}, GUESTS + STAYS + contractRows.length);
let current = await projectRow();
console.log('prova sayıları', JSON.stringify(current.report?.counts));
if (current.status !== 'VALIDATED') throw new Error(`prova bitmedi: ${current.status}`);
const errors = Object.values(current.report.counts).reduce((sum, bucket) => sum + bucket.ERROR, 0);
if (errors > 0) {
  const sample = await prisma.migrationRow.findMany({ where: { projectId: project.id, status: 'ERROR' }, take: 5, select: { entity: true, sourceRef: true, errors: true } });
  throw new Error(`provada ${errors} hata: ${JSON.stringify(sample)}`);
}

// Aktarılmayacak rezervasyonlar (yalnız aktarım hızı ölçülecekse) prova sonrası atlanır.
if (COMMIT_STAYS < STAYS) {
  await prisma.migrationRow.updateMany({ where: { projectId: project.id, entity: 'RESERVATIONS', rowIndex: { gte: COMMIT_STAYS } }, data: { status: 'SKIP', note: 'ölçüm dışı' } });
}

await step('aktarım: ilk 3 tur, sonra kesinti', async () => {
  await as(() => startProjectJob(hotelId, project.id, 'IMPORT'));
  await drain(3);
});
const midway = await prisma.migrationRow.count({ where: { projectId: project.id, status: 'IMPORTED' } });
console.log(`kesintide aktarılmış satır: ${midway}`);
await step('aktarım: kaldığı yerden sonuna', () => drain(), GUESTS + COMMIT_STAYS + contractRows.length - midway);
current = await projectRow();
if (current.status !== 'IMPORTED') throw new Error(`aktarım bitmedi: ${current.status}`);

const records = await prisma.migrationRecord.groupBy({ by: ['entity'], where: { projectId: project.id }, _count: { _all: true } });
const failed = await prisma.migrationRow.count({ where: { projectId: project.id, status: 'FAILED' } });
console.log('kayıtlar', JSON.stringify(records), 'aktarılamayan', failed);
const byEntity = Object.fromEntries(records.map((row) => [row.entity, row._count._all]));
const doubles = await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM (SELECT "entity", "sourceRef" FROM "MigrationRecord" WHERE "projectId" = ${project.id} GROUP BY 1, 2 HAVING COUNT(*) > 1) d`;
if (doubles[0].n > 0) throw new Error('çift kayıt');
console.log('mutabakat dengede:', current.reconciliation?.balanced, JSON.stringify(current.reconciliation?.reservations ?? {}));

await step('mutabakat yeniden', async () => {
  const commit = await import('../src/modules/migration/commit.js');
  await as(() => commit.refreshReconciliation(hotelId, project.id));
});

// Kesme günü: aynı dosyalar yeniden yüklenir, prova hepsini "daha önce aktarıldı" bulur.
await step('kesme günü: yeniden yükleme', uploadAll, GUESTS + STAYS + contractRows.length);
await step('kesme günü: prova (delta)', async () => {
  await as(() => startProjectJob(hotelId, project.id, 'VALIDATE'));
  await drain();
}, GUESTS + STAYS + contractRows.length);
current = await projectRow();
console.log('delta sayıları', JSON.stringify(current.report?.counts), 'eksik', current.report?.missing?.count);

await step('hata listesi: derin sayfa', () => as(() => service.listRows(hotelId, project.id, { entity: 'GUESTS', status: 'IMPORTED', page: 140, pageSize: 100 })));

const plans = [
  ['satır sayıları', prisma.$queryRawUnsafe(`EXPLAIN ANALYZE SELECT "entity", "status", COUNT(*) FROM "MigrationRow" WHERE "projectId" = '${project.id}' GROUP BY 1, 2`)],
  ['kayıt arama (ref)', prisma.$queryRawUnsafe(`EXPLAIN ANALYZE SELECT "targetId" FROM "MigrationRecord" WHERE "projectId" = '${project.id}' AND "entity" = 'RESERVATIONS' AND "sourceRef" = '${run}-R10'`)],
];
for (const [name, query] of plans) {
  const rows = await query;
  console.log(`\n${name}:\n${rows.map((row) => Object.values(row)[0]).join('\n')}`);
}

console.log(`\nKayıt: ${JSON.stringify(byEntity)} · aktarılamayan ${failed}`);
console.table(results);
await prisma.$disconnect();
