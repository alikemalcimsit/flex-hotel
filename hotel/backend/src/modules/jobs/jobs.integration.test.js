import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * Uzun iş çerçevesi (modül 69) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: parti parti bitirme ve ilerleme; süre bütçesi dolunca sıraya geri bırakma; kirası dolan işin (çöken süreç)
 * başka süreçte kaldığı imleçten sürmesi; iki sürecin aynı işi kapmaması; geçici hatada imleç korunarak yeniden deneme,
 * kalıcı hatada başarısız; sıradaki / çalışan işi iptal; aynı işin iki kez açık olmaması; olaylar; türün izniyle görünürlük;
 * uygulama ile veritabanı saati farklıyken "hemen" işin beklememesi, planlı işin ve süren kiranın zamanına uyulması.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'parola-12345';
const BATCH = 3;
/** Uygulama saati veritabanından bu kadar ileri gösterilir (ms). */
const CLOCK_AHEAD_MS = 5_000;
const HOUR_MS = 3_600_000;

/** Oturumun saat dilimi bilerek UTC değil: ham sorguda çıplak `now()` kalırsa planlı işler 3 saat erken çalışır, burada görünür. */
function nonUtcSession(databaseUrl) {
  const url = new URL(databaseUrl);
  url.searchParams.set('options', [url.searchParams.get('options'), '-c TimeZone=Europe/Istanbul'].filter(Boolean).join(' '));
  return url.toString();
}

describe('uzun iş çerçevesi (modül 69, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let registry;
  /** @type {any} */ let queue;
  /** @type {any} */ let runner;
  /** @type {any} */ let errors;
  /** @type {any} */ let write;
  /** @type {any} */ let sqlTime;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  let adminEmail;
  let deskEmail;
  /** Türün her çağrısı: hangi imleçle çağrıldı (aynı partinin iki kez işlenip işlenmediğini görmek için). */
  let calls;
  /** Sonraki çağrıda fırlatılacak hata (bir kez). */
  let failNext;

  before(async () => {
    process.env.DATABASE_URL = nonUtcSession(TEST_DB);
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    registry = await import('./registry.js');
    queue = await import('./queue.js');
    runner = await import('./runner.js');
    errors = await import('../../lib/errors.js');
    write = await import('../../lib/write.js');
    sqlTime = await import('../../lib/sql-time.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    registry.clearJobKinds();
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(db);
    calls = [];
    failNext = null;
    registry.clearJobKinds();
    // Sayaç işi: input.total öğeyi BATCH'lik partilerle "işler"; imleç işlenen öğe sayısı.
    registry.registerJobKind({
      kind: 'test.count',
      permission: 'settings.manage',
      maxAttempts: 3,
      run: async ({ input, cursor }) => {
        const from = cursor?.next ?? 0;
        calls.push(from);
        if (failNext) {
          const error = failNext;
          failNext = null;
          throw error;
        }
        const next = Math.min(input.total, from + BATCH);
        return { cursor: { next }, progress: { done: next, total: input.total }, done: next >= input.total, result: next >= input.total ? { counted: next } : undefined };
      },
      onFinished: async (tx, _stage, { job, status }) => {
        await tx.auditLog.create({ data: { hotelId: job.hotelId, actor: 'test', action: 'JOB_FINISHED', entity: 'BackgroundJob', entityId: job.id, after: { status }, correlationId: job.id } });
      },
    });
    registry.registerJobKind({ kind: 'test.secret', permission: 'payroll.manage', run: async () => ({ done: true }) });
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    adminEmail = `admin-${suffix.toLowerCase()}@test.local`;
    deskEmail = `desk-${suffix.toLowerCase()}@test.local`;
    hotelId = (await db.hotel.create({ data: { name: 'İş Otel', code: `J${suffix}` } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: adminEmail, name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: deskEmail, name: 'Resepsiyon', role: 'FRONT_DESK', passwordHash },
      ],
    });
  });

  const as = (fn) => core.runWithContext({ correlationId: randomUUID(), actor: adminEmail }, fn);
  const start = (spec = {}) => as(() => queue.startJob({ hotelId, kind: 'test.count', input: { total: 10 }, ...spec }));
  const row = (id) => db.backgroundJob.findUnique({ where: { id } });
  const login = async (email) => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data.accessToken;
  };

  it('parti parti biter: ilerleme, sonuç, olaylar, tür kancası', async () => {
    const { job, created } = await start();
    assert.equal(created, true);
    assert.equal(await runner.drainJobs({ budgetMs: 60_000 }), 1);
    const done = await row(job.id);
    assert.deepEqual([done.status, done.progress, done.result, done.lockedBy], ['SUCCEEDED', { done: 10, total: 10 }, { counted: 10 }, null]);
    assert.deepEqual(calls, [0, 3, 6, 9]);
    const events = await db.eventLog.findMany({ where: { hotelId, name: 'job.changed' }, orderBy: { occurredAt: 'asc' } });
    assert.deepEqual([events[0].payload.status, events.at(-1).payload.status], ['QUEUED', 'SUCCEEDED']);
    assert.equal(await db.auditLog.count({ where: { hotelId, action: 'JOB_FINISHED' } }), 1);
  });

  it('süre bütçesi dolunca sıraya döner, sonraki turda imleçten sürer', async () => {
    const { job } = await start();
    const claimed = await runner.claimNextJob();
    assert.equal(await runner.runClaimedJob(claimed, { budgetMs: 0 }), 'YIELDED');
    const yielded = await row(job.id);
    assert.deepEqual([yielded.status, yielded.cursor, yielded.lockedBy], ['QUEUED', { next: 3 }, null]);
    await runner.drainJobs({ budgetMs: 60_000 });
    assert.equal((await row(job.id)).status, 'SUCCEEDED');
    assert.deepEqual(calls, [0, 3, 6, 9], 'hiçbir parti iki kez işlenmedi');
  });

  it('çöken sürecin işi kira dolunca başka süreçte kaldığı yerden sürer; iki süreç aynı işi kapmaz', async () => {
    const { job } = await start();
    const other = await start({ dedupeKey: 'ikinci' });
    const first = await runner.claimNextJob({ instanceId: 'A' });
    const second = await runner.claimNextJob({ instanceId: 'B' });
    assert.notEqual(first.id, second.id, 'SKIP LOCKED: ikinci süreç başka işi aldı');
    assert.equal(await runner.claimNextJob({ instanceId: 'C' }), null);
    await runner.runClaimedJob(second, { instanceId: 'B', budgetMs: 60_000 });

    // A bir parti işleyip "çöktü": imleç 3'te kaldı, kira geçmişte.
    const crashed = first.id === job.id ? first : second;
    await db.backgroundJob.update({ where: { id: crashed.id }, data: { cursor: { next: 3 }, leaseUntil: new Date(Date.now() - 1_000) } });
    const taken = await runner.claimNextJob({ instanceId: 'D' });
    assert.equal(taken.id, crashed.id);
    assert.equal(await runner.runClaimedJob(taken, { instanceId: 'D', budgetMs: 60_000 }), 'SUCCEEDED');
    assert.equal((await row(job.id)).status, 'SUCCEEDED');
    assert.equal((await row(other.job.id)).status, 'SUCCEEDED');
    // Eski süreç geri gelirse yazamaz.
    assert.equal(await runner.runClaimedJob(first, { instanceId: 'A', budgetMs: 60_000 }), 'LOST');
  });

  it('geçici hata imleç korunarak yeniden denenir; hak bitince ya da kalıcı hatada başarısız', async () => {
    const { job } = await start();
    const claimed = await runner.claimNextJob();
    // İlk parti geçer, ikincide hata.
    const original = registry.jobKind('test.count');
    let turns = 0;
    registry.registerJobKind({ ...original, run: async (context) => (turns++ === 1 ? Promise.reject(new Error('bağlantı koptu')) : original.run(context)) });
    assert.equal(await runner.runClaimedJob(claimed, { budgetMs: 60_000 }), 'RETRY');
    const retrying = await row(job.id);
    assert.deepEqual([retrying.status, retrying.attempts, retrying.cursor, retrying.lastError], ['QUEUED', 1, { next: 3 }, 'bağlantı koptu']);
    assert.ok(retrying.runAfter > new Date(), 'beklemeyle sıraya döndü');
    assert.equal(await runner.claimNextJob(), null, 'zamanı gelmeden alınmaz');

    // Zamanı gelince kaldığı yerden sürer.
    await db.backgroundJob.update({ where: { id: job.id }, data: { runAfter: new Date(Date.now() - HOUR_MS) } });
    registry.registerJobKind(original);
    await runner.drainJobs({ budgetMs: 60_000 });
    assert.equal((await row(job.id)).status, 'SUCCEEDED');
    assert.equal(calls[1], 3, 'yeniden deneme 3. öğeden başladı (ilk parti tekrar işlenmedi)');

    // Kalıcı hata (4xx) hemen başarısız.
    const permanent = await start({ dedupeKey: 'kalici' });
    failNext = new errors.ValidationError('Dosya bozuk');
    await runner.drainJobs({ budgetMs: 60_000 });
    const failed = await row(permanent.job.id);
    assert.deepEqual([failed.status, failed.lastError, failed.attempts], ['FAILED', 'Dosya bozuk', 1]);

    // Hak biten geçici hata da başarısız (maxAttempts 3).
    const flaky = await start({ dedupeKey: 'hakbitti' });
    registry.registerJobKind({ ...original, run: async () => Promise.reject(new Error('hep düşüyor')) });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await db.backgroundJob.update({ where: { id: flaky.job.id }, data: { runAfter: new Date(Date.now() - HOUR_MS) } });
      await runner.drainJobs({ budgetMs: 60_000 });
    }
    assert.deepEqual([(await row(flaky.job.id)).status, (await row(flaky.job.id)).attempts], ['FAILED', 3]);
  });

  it('uygulama saati veritabanından ileriyken: hemen sıraya alınan ve bütçesi dolup sıraya dönen iş beklemeden alınır', async (t) => {
    // Sıraya alma: runAfter uygulama saatinden gelseydi transaction'ın veritabanı anından sonraya düşerdi.
    const { job, startedAt } = await as(() => write.writeWithEvents(async (tx, stage) => {
      const [{ now }] = await tx.$queryRaw`SELECT ${sqlTime.SQL_NOW} AS now`;
      await delay(200);
      const queued = await queue.enqueueJob(tx, stage, { hotelId, kind: 'test.count', input: { total: 10 } });
      return { job: queued.job, startedAt: now };
    }));
    assert.ok(job.runAfter <= startedAt, `runAfter veritabanı saatinden: ${job.runAfter.toISOString()} <= ${startedAt.toISOString()}`);

    // Her tur tek parti: iş üç kez sıraya döner, aynı çağrıda bitmeli.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + CLOCK_AHEAD_MS });
    assert.equal(await runner.drainJobs({ budgetMs: 0 }), 4);
    t.mock.timers.reset();
    assert.equal((await row(job.id)).status, 'SUCCEEDED');
    assert.deepEqual(calls, [0, 3, 6, 9]);
  });

  it('planlı iş zamanından önce alınmaz, zamanı gelince alınır; kirası süren iş başka sürece geçmez', async () => {
    const runAfter = new Date(Date.now() + HOUR_MS);
    const { job } = await start({ runAfter });
    assert.deepEqual(job.runAfter, runAfter, 'verilen zaman aynen yazılır');
    assert.equal(await runner.drainJobs({ budgetMs: 60_000 }), 0);
    assert.equal((await row(job.id)).status, 'QUEUED');

    await db.backgroundJob.update({ where: { id: job.id }, data: { runAfter: new Date(Date.now() - HOUR_MS) } });
    const claimed = await runner.claimNextJob({ instanceId: 'A', leaseMs: HOUR_MS });
    assert.equal(claimed.id, job.id);
    const leaseLeft = (await row(job.id)).leaseUntil.getTime() - Date.now();
    assert.ok(Math.abs(leaseLeft - HOUR_MS) < 60_000, `kira UTC yazılır (kalan ${leaseLeft} ms)`);
    // Çalıştırıcının parti sonunda yazdığı kira (Prisma ile, UTC).
    await db.backgroundJob.update({ where: { id: job.id }, data: { leaseUntil: new Date(Date.now() + HOUR_MS) } });
    assert.equal(await runner.claimNextJob({ instanceId: 'B' }), null, 'kira sürerken başka süreç alamaz');
    assert.equal(await runner.runClaimedJob(claimed, { instanceId: 'A', budgetMs: 60_000 }), 'SUCCEEDED');
  });

  it('iptal: sıradaki hemen, çalışan parti sınırında; aynı iş iki kez açılmaz; uçlar türün iznine göre', async () => {
    const first = await start({ dedupeKey: 'tek' });
    const again = await start({ dedupeKey: 'tek' });
    assert.deepEqual([again.created, again.job.id], [false, first.job.id], 'açık iş varken aynısı açılmaz');

    const adminToken = await login(adminEmail);
    const deskToken = await login(deskEmail);
    const get = (token, url) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
    assert.equal((await get(adminToken, `/jobs/${first.job.id}`)).json().data.status, 'QUEUED');
    assert.equal((await get(deskToken, `/jobs/${first.job.id}`)).statusCode, 404, 'izni olmayan türün işi görünmez');
    assert.equal((await get(deskToken, '/jobs')).json().data.total, 0);
    const secret = await as(() => queue.startJob({ hotelId, kind: 'test.secret' }));
    const listed = (await get(adminToken, '/jobs?open=true')).json().data;
    assert.ok(listed.items.some((item) => item.id === first.job.id) && listed.items.some((item) => item.id === secret.job.id));

    const cancelled = await app.inject({ method: 'POST', url: `/jobs/${first.job.id}/cancel`, headers: { authorization: `Bearer ${adminToken}` } });
    assert.equal(cancelled.statusCode, 200, cancelled.body);
    assert.equal(cancelled.json().data.status, 'CANCELLED');
    assert.equal((await app.inject({ method: 'POST', url: `/jobs/${first.job.id}/cancel`, headers: { authorization: `Bearer ${adminToken}` } })).statusCode, 409);
    const reopened = await start({ dedupeKey: 'tek' });
    assert.equal(reopened.created, true, 'biten işin yerine yenisi açılabilir');

    // Çalışan iş: iptal isteği parti sınırında uygulanır.
    await db.backgroundJob.update({ where: { id: secret.job.id }, data: { status: 'CANCELLED' } });
    const claimed = await runner.claimNextJob();
    await as(() => queue.cancelJob(hotelId, claimed.id, ['settings.manage']));
    assert.equal((await row(claimed.id)).status, 'RUNNING');
    assert.equal(await runner.runClaimedJob(claimed, { budgetMs: 60_000 }), 'CANCELLED');
    assert.equal((await row(claimed.id)).status, 'CANCELLED');
    assert.equal(calls.length, 0, 'iptal edilen işten parti işlenmedi');
  });
});
