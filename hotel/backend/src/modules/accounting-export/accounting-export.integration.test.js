import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Dış muhasebe aktarımı (modül 96) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: ayar (doküman bekleyen hedef seçilemez, izin); boş parti; eşleme (hesap ve cari); birbirini götüren iptal
 * çifti dosyaya girmez ama işlenir; mutabakat ve dosya içeriği; bir fiş bir kez (ikinci parti yalnız yeni / geriye tarihli
 * fişi alır); aynı anda tek açık parti; geri alma fişleri serbest bırakır; eşleme değişince yeniden üretme; gün
 * kapanışından sonra otomatik parti.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const MANAGER = 'mudur@test.local';
const ACCOUNTING = 'muhasebe@test.local';
const DESK = 'onburo@test.local';

describe('dış muhasebe aktarımı (entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let runner;
  /** @type {any} */ let batches;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  /** @type {Map<string, string>} */ let tokens;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    runner = await import('../jobs/runner.js');
    batches = await import('./batches.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const D = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelId = (await db.hotel.create({ data: { name: 'Deniz Oteli', code: `X${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: MANAGER, name: 'Müdür', role: 'MANAGER', passwordHash },
        { hotelId, email: ACCOUNTING, name: 'Ayşe Muhasebe', role: 'ACCOUNTING', passwordHash },
        { hotelId, email: DESK, name: 'Ön Büro', role: 'FRONT_DESK', passwordHash },
      ],
    });
    assert.equal((await call('GET', '/ledger/chart', ACCOUNTING)).statusCode, 200);
  });

  const tokenOf = async (email) => {
    if (tokens.has(email)) return tokens.get(email);
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    tokens.set(email, response.json().data.accessToken);
    return tokens.get(email);
  };
  async function call(method, url, email, payload) {
    return app.inject({ method, url, payload, headers: { authorization: `Bearer ${await tokenOf(email)}` } });
  }
  const json = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  };

  const account = (code) => db.glAccount.findFirst({ where: { hotelId, code } });
  let sequence = 0;
  /** Yevmiye fişi (doğrudan). @param {string} date @param {Array<[string, string, string, string?]>} lines kod, borç, alacak, cari */
  async function journal(date, description, lines, extra = {}) {
    sequence += 1;
    const rows = [];
    for (const [index, [code, debit, credit, ledgerAccountId]] of lines.entries()) {
      rows.push({ hotelId, sortOrder: index + 1, accountId: (await account(code)).id, date: new Date(`${date}T00:00:00.000Z`), debit, credit, ledgerAccountId: ledgerAccountId ?? null });
    }
    const total = lines.reduce((sum, [, debit]) => sum + Number(debit), 0).toFixed(2);
    return db.journalEntry.create({
      data: { hotelId, number: `YEV-${date.slice(0, 4)}-${String(sequence).padStart(5, '0')}`, type: 'MANUAL', source: 'MANUAL', date: new Date(`${date}T00:00:00.000Z`), description, total, lineCount: lines.length, createdBy: ACCOUNTING, lines: { create: rows }, ...extra },
    });
  }
  const cari = () => db.ledgerAccount.create({ data: { hotelId, code: 'FRM-0001', name: 'Atlas Tur', type: 'COMPANY', taxNumber: '1234567808', createdBy: ACCOUNTING } });
  const createBatch = (cutoff, email = ACCOUNTING) => call('POST', '/accounting-export/batches', email, { requestId: randomUUID(), cutoff });
  const drain = () => runner.drainJobs({ budgetMs: 60_000 });
  const file = async (batchId) => {
    const response = await call('GET', `/accounting-export/batches/${batchId}/file`, ACCOUNTING);
    assert.equal(response.statusCode, 200, response.body);
    return response.body;
  };

  it('ayar: varsayılan genel tablo; doküman bekleyen hedef seçilemez; izinler', async () => {
    const current = json(await call('GET', '/accounting-export/settings', ACCOUNTING));
    assert.equal(current.settings.target, 'GENERIC_CSV');
    assert.deepEqual(Object.fromEntries(current.targets.map((row) => [row.code, row.readiness])), { LOGO: 'DOCS_PENDING', MIKRO: 'DOCS_PENDING', NETSIS: 'CHECK', LUCA: 'CHECK', GENERIC_CSV: 'READY' });
    const logo = await call('PUT', '/accounting-export/settings', MANAGER, { target: 'LOGO', autoAfterNightAudit: false });
    assert.equal(logo.statusCode, 422);
    assert.match(logo.json().error, /doküman bekliyor/);
    json(await call('PUT', '/accounting-export/settings', MANAGER, { target: 'LUCA', autoAfterNightAudit: true }));
    assert.equal((await call('PUT', '/accounting-export/settings', DESK, { target: 'GENERIC_CSV', autoAfterNightAudit: false })).statusCode, 403);
    assert.equal((await call('GET', '/accounting-export/batches', DESK)).statusCode, 403);
    assert.equal((await createBatch(D(0))).statusCode, 422, 'aktarılacak fiş yok');
  });

  it('parti: eşleme, iptal çifti atlanır, mutabakat, dosya; ikinci parti yalnız yeni ve geriye tarihli fişi alır', async () => {
    const agency = await cari();
    await journal(D(-3), 'Ön büro nakit tahsilatı', [['121', '1100.00', '0'], ['120.01', '0', '1100.00', agency.id]]);
    await journal(D(-2), 'Günlük gelir', [['120.01', '1100.00', '0'], ['600.01', '0', '1000.00'], ['391', '0', '100.00']]);
    const voided = await journal(D(-2), 'Yanlış fiş', [['770', '50.00', '0'], ['100', '0', '50.00']], { status: 'VOIDED', voidedAt: new Date(), voidedBy: ACCOUNTING, voidReason: 'Yanlış hesap' });
    await journal(D(-1), 'İptal: yanlış fiş', [['100', '50.00', '0'], ['770', '0', '50.00']], { reversalOfId: voided.id });
    await journal(D(1), 'Yarının fişi', [['121', '10.00', '0'], ['600.01', '0', '10.00']]);

    json(await call('PUT', '/accounting-export/mappings', MANAGER, {
      mappings: [
        { kind: 'ACCOUNT', sourceId: (await account('600.01')).id, targetCode: '600.01.001' },
        { kind: 'LEDGER', sourceId: agency.id, targetCode: '120.01.005' },
      ],
    }));
    const mappings = json(await call('GET', '/accounting-export/mappings', ACCOUNTING));
    assert.equal(mappings.ledgers.find((row) => row.id === agency.id).targetCode, '120.01.005');

    const queued = json(await createBatch(D(0)), 201);
    assert.equal(queued.status, 'QUEUED');
    assert.equal((await createBatch(D(0))).statusCode, 409, 'aynı anda tek açık parti');
    await drain();
    const ready = json(await call('GET', `/accounting-export/batches/${queued.id}`, ACCOUNTING));
    assert.deepEqual(
      [ready.status, ready.entryCount, ready.skippedCount, ready.lineCount, ready.debitTotal, ready.creditTotal, ready.sourceTotal, ready.leftOver],
      ['READY', 2, 2, 5, '2200.00', '2200.00', '2200.00', 1],
    );
    const csv = (await file(queued.id)).replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(csv.length, 6, 'başlık + 5 satır; iptal çifti yok');
    assert.ok(csv.some((line) => line.includes(';120.01.005;') && line.endsWith(';FRM-0001;Atlas Tur;1234567808')), 'cari alt hesabı ve VKN');
    assert.ok(csv.some((line) => line.includes(';600.01.001;')), 'hesap eşlemesi');
    assert.ok(!csv.some((line) => line.includes('Yanlış fiş')));

    // Geriye tarihli fiş (dünkü güne, partiden sonra yazıldı) ve kesim gününü geçen gün ikinci partide.
    await journal(D(-5), 'Geç gelen gider faturası', [['770', '200.00', '0'], ['320', '0', '200.00']]);
    const second = json(await createBatch(D(1)), 201);
    await drain();
    const secondReady = json(await call('GET', `/accounting-export/batches/${second.id}`, ACCOUNTING));
    assert.deepEqual([secondReady.status, secondReady.entryCount, secondReady.sourceTotal], ['READY', 2, '210.00']);
    assert.equal(await db.accountingExportItem.count({ where: { hotelId } }), 6, 'her fiş bir kez (iptal çifti dahil)');
    assert.equal((await createBatch(D(1))).statusCode, 422, 'aktarılacak fiş kalmadı');
  });

  it('geri alma fişleri serbest bırakır; eşleme değişince dosya yeniden üretilir; Luca Excel', async () => {
    await journal(D(-1), 'Günlük gelir', [['120.01', '1100.00', '0'], ['600.01', '0', '1000.00'], ['391', '0', '100.00']]);
    const first = json(await createBatch(D(0)), 201);
    await drain();
    const ready = json(await call('GET', `/accounting-export/batches/${first.id}`, ACCOUNTING));
    assert.equal((await call('POST', `/accounting-export/batches/${first.id}/cancel`, DESK, { expectedUpdatedAt: ready.updatedAt, reason: 'Dosya yüklenmedi' })).statusCode, 403);
    const cancelled = json(await call('POST', `/accounting-export/batches/${first.id}/cancel`, ACCOUNTING, { expectedUpdatedAt: ready.updatedAt, reason: 'Hesap kodları yanlıştı' }));
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(await db.accountingExportItem.count({ where: { hotelId } }), 0);
    assert.equal((await call('GET', `/accounting-export/batches/${first.id}/file`, ACCOUNTING)).statusCode, 404);

    const again = json(await createBatch(D(0)), 201);
    await drain();
    const againReady = json(await call('GET', `/accounting-export/batches/${again.id}`, ACCOUNTING));
    assert.equal(againReady.entryCount, 1, 'geri alınan fiş yeniden gider');
    assert.ok(!(await file(again.id)).includes('600.01.001'));

    json(await call('PUT', '/accounting-export/mappings', MANAGER, { mappings: [{ kind: 'ACCOUNT', sourceId: (await account('600.01')).id, targetCode: '600.01.001' }] }));
    json(await call('PUT', '/accounting-export/settings', MANAGER, { target: 'LUCA', autoAfterNightAudit: false }));
    const regenerated = json(await call('POST', `/accounting-export/batches/${again.id}/regenerate`, ACCOUNTING, { expectedUpdatedAt: againReady.updatedAt }));
    assert.deepEqual([regenerated.target, regenerated.fileName.endsWith('.xlsx')], ['LUCA', true]);
    const xlsx = await call('GET', `/accounting-export/batches/${again.id}/file`, ACCOUNTING);
    assert.equal(xlsx.statusCode, 200);
    assert.equal(xlsx.rawPayload.subarray(0, 2).toString('latin1'), 'PK', 'xlsx (zip)');
  });

  it('gün kapanışından sonra otomatik parti (açıksa); açık parti varken ikinci açılmaz', async () => {
    await journal(D(-1), 'Günlük gelir', [['120.01', '1100.00', '0'], ['600.01', '0', '1000.00'], ['391', '0', '100.00']]);
    assert.deepEqual(await batches.exportAfterDay(hotelId, D(-1)), { skipped: 'Otomatik muhasebe aktarımı kapalı' });
    json(await call('PUT', '/accounting-export/settings', MANAGER, { target: 'GENERIC_CSV', autoAfterNightAudit: true }));
    const auto = await core.runWithContext({ correlationId: randomUUID(), actor: 'accounting-worker' }, () => batches.exportAfterDay(hotelId, D(-1)));
    assert.equal(auto.posted, true);
    assert.match((await core.runWithContext({ correlationId: randomUUID(), actor: 'accounting-worker' }, () => batches.exportAfterDay(hotelId, D(-1)))).skipped, /hazırlanıyor/);
    await drain();
    const list = json(await call('GET', '/accounting-export/batches', ACCOUNTING));
    assert.deepEqual(list.items.map((row) => [row.trigger, row.status, row.entryCount]), [['AUTO', 'READY', 1]]);
    assert.equal(list.pendingEntries, 0);
    assert.deepEqual(await batches.exportAfterDay(hotelId, D(0)), { skipped: 'Aktarılacak yeni fiş yok' });
  });
});
