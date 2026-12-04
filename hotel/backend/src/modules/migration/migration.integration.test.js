import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Göç sihirbazı (modül 69) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: proje + satır partileri; kod eşleme önerisi ve kaydı; prova (satır şeması, eksik eşleme, dosyada tekrar eden
 * kaynak no, geçmiş tarih, mevcut misafir "atlanacak", kapasite uyarısı); hatalıyken aktarım kapalı; düzeltilmiş dosyayla
 * aktarım (misafir kartı, rezervasyon servisi üzerinden, kaynak tutarıyla, acente / iletişimsiz misafir, yer yoksa
 * "aktarılamadı"); mutabakat; aynı satır yeniden işlenince çift kayıt yok; yetki.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'parola-12345';
const ZONE = 'Europe/Istanbul';

describe('göç sihirbazı (modül 69, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let runner;
  /** @type {any} */ let importer;
  /** @type {any} */ let cache;
  /** @type {any} */ let reservations;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  let adminToken;
  let deskToken;
  let secondToken;
  let types;
  let agency;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    runner = await import('../jobs/runner.js');
    importer = await import('./import.js');
    cache = await import('../../lib/cache.js');
    reservations = await import('../reservations/service.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const day = (offset) => core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), offset));
  const dotted = (offset) => day(offset).split('-').reverse().join('.');
  const login = async (email) => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data.accessToken;
  };
  const call = (method, url, payload, token = adminToken) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
  const data = (response) => {
    assert.ok(response.statusCode < 300, `${response.statusCode} ${response.body}`);
    return response.json().data;
  };

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.clear();
    reservations.clearReservationCache();
    const suffix = randomUUID().slice(0, 5).toUpperCase();
    hotelId = (await db.hotel.create({ data: { name: 'Göç Otel', code: `M${suffix}`, timezone: ZONE, phoneCountryCode: '90', currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: `admin-${suffix}@test.local`.toLowerCase(), name: 'Yönetici', role: 'ADMIN', passwordHash },
        { hotelId, email: `desk-${suffix}@test.local`.toLowerCase(), name: 'Resepsiyon', role: 'FRONT_DESK', passwordHash },
        { hotelId, email: `mudur-${suffix}@test.local`.toLowerCase(), name: 'Müdür', role: 'ADMIN', passwordHash },
      ],
    });
    types = {
      std: await db.roomType.create({ data: { hotelId, code: 'STD', name: 'Standart', basePrice: '2000', capacityAdults: 3, capacityChildren: 1 } }),
      dlx: await db.roomType.create({ data: { hotelId, code: 'DLX', name: 'Deluxe', basePrice: '3000', capacityAdults: 3, capacityChildren: 1 } }),
    };
    await db.room.createMany({
      data: [
        { hotelId, number: '101', roomTypeId: types.std.id, housekeepingStatus: 'CLEAN' },
        { hotelId, number: '102', roomTypeId: types.std.id, housekeepingStatus: 'CLEAN' },
        { hotelId, number: '201', roomTypeId: types.dlx.id, housekeepingStatus: 'CLEAN' },
      ],
    });
    agency = await db.agency.create({ data: { hotelId, code: 'TUI', name: 'TUI Türkiye', createdBy: 'test' } });
    await db.guest.create({ data: { hotelId, firstName: 'Var', lastName: 'Olan', email: 'var@olan.test' } });
    adminToken = await login(`admin-${suffix}@test.local`.toLowerCase());
    deskToken = await login(`desk-${suffix}@test.local`.toLowerCase());
    secondToken = await login(`mudur-${suffix}@test.local`.toLowerCase());
  });

  const guestRows = [
    { sourceRef: 'G1', firstName: 'Ayşe', lastName: 'Kaya', email: 'ayse@test.local', nationality: 'TR' },
    { sourceRef: 'G2', firstName: 'Var', lastName: 'Olan', email: 'var@olan.test' },
    { sourceRef: 'G3', firstName: 'Hans', lastName: 'Müller', phone: '+491701234567', nationality: 'DE' },
  ];
  const reservation = (patch) => ({ firstName: 'Anna', lastName: 'Schmidt', email: 'anna@test.local', roomType: 'std', board: 'Oda kahvaltı', checkIn: dotted(10), checkOut: dotted(13), adults: '2', total: '6.000,00', ...patch });

  it('prova hataları yakalar; düzeltilmiş dosyayla aktarım, mutabakat ve tekrar çalıştırmada çift kayıt yok', async () => {
    assert.equal((await call('GET', '/migration/projects', undefined, deskToken)).statusCode, 403);
    const project = data(await call('POST', '/migration/projects', { name: 'Elektra geçişi' }));
    const base = `/migration/projects/${project.id}`;

    data(await call('POST', `${base}/rows/GUESTS`, { fileName: 'misafir.xlsx', replace: true, offset: 0, rows: [...guestRows, { sourceRef: 'G1', firstName: 'Tekrar', lastName: 'Satır', email: 'x@y.test' }] }));
    data(await call('POST', `${base}/rows/RESERVATIONS`, {
      fileName: 'rez.xlsx',
      replace: true,
      offset: 0,
      rows: [
        reservation({ sourceRef: 'R1' }),
        reservation({ sourceRef: 'R2', roomType: 'SUIT' }),
        reservation({ sourceRef: 'R3', checkIn: dotted(-3), checkOut: dotted(1) }),
        reservation({ sourceRef: 'R4', total: 'yok' }),
      ],
    }));

    // Eşleme önerisi: STD → Standart, pansiyon → BB, SUIT önerisiz.
    const mappings = data(await call('GET', `${base}/mappings`));
    const roomDomain = mappings.domains.find((domain) => domain.domain === 'ROOM_TYPE');
    assert.deepEqual(roomDomain.rows.map((row) => [row.sourceCode, row.target]), [['STD', types.std.id], ['SUIT', null]]);
    assert.equal(mappings.domains.find((domain) => domain.domain === 'BOARD').rows[0].target, 'BB');
    data(await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'ROOM_TYPE', sourceCode: 'STD', target: types.std.id }, { domain: 'BOARD', sourceCode: 'ODA_KAHVALTI', target: 'BB' }] }));
    assert.equal((await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'ROOM_TYPE', sourceCode: 'X', target: randomUUID() }] })).statusCode, 422, 'başka otelin oda tipi yazılamaz');

    const started = data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    let current = data(await call('GET', base));
    assert.equal(current.status, 'VALIDATED');
    assert.deepEqual(current.report.counts.GUESTS, { OK: 1, SKIP: 1, ERROR: 2 }, 'G1 iki kez (ikisi de hata), G2 zaten kayıtlı');
    assert.deepEqual(current.report.counts.RESERVATIONS, { OK: 1, SKIP: 0, ERROR: 3 });
    const errors = data(await call('GET', `${base}/rows?entity=RESERVATIONS&status=ERROR`)).items;
    assert.deepEqual(errors.map((row) => [row.sourceRef, row.errors[0].field]), [['R2', 'roomType'], ['R3', 'checkIn'], ['R4', 'total']]);
    assert.equal(data(await call('GET', `/jobs/${started.jobId}`)).status, 'SUCCEEDED');
    assert.equal((await call('POST', `${base}/import`)).statusCode, 409, 'hatalı satır varken aktarım kapalı');

    // Düzeltilmiş dosyalar: acente, iletişimsiz misafir, Deluxe'te kapasiteyi aşan üç rezervasyon (1 oda).
    data(await call('POST', `${base}/rows/GUESTS`, { fileName: 'misafir2.xlsx', replace: true, offset: 0, rows: guestRows }));
    data(await call('POST', `${base}/rows/RESERVATIONS`, {
      fileName: 'rez2.xlsx',
      replace: true,
      offset: 0,
      rows: [
        reservation({ sourceRef: 'R1' }),
        reservation({ sourceRef: 'R5', agency: 'tui türkiye', email: '', total: '4500' }),
        reservation({ sourceRef: 'D1', roomType: 'DLX', total: '9000' }),
        reservation({ sourceRef: 'D2', roomType: 'DLX', total: '9000' }),
        reservation({ sourceRef: 'D3', roomType: 'DLX', total: '9000' }),
      ],
    }));
    const agencyRow = data(await call('GET', `${base}/mappings`)).domains.find((domain) => domain.domain === 'AGENCY').rows[0];
    assert.deepEqual([agencyRow.sourceCode, agencyRow.target], ['tui türkiye', agency.id], 'acente adla önerildi');
    data(await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'AGENCY', sourceCode: 'tui türkiye', target: agency.id }, { domain: 'ROOM_TYPE', sourceCode: 'DLX', target: types.dlx.id }] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    current = data(await call('GET', base));
    assert.deepEqual(current.report.counts.RESERVATIONS, { OK: 5, SKIP: 0, ERROR: 0 });
    assert.ok(current.report.capacity.some((warning) => warning.roomType === 'DLX' && warning.demand === 3 && warning.rooms === 1), 'kapasite uyarısı');

    data(await call('POST', `${base}/import`));
    await runner.drainJobs({ budgetMs: 120_000 });
    current = data(await call('GET', base));
    assert.equal(current.status, 'IMPORTED');
    assert.deepEqual([current.counts.GUESTS.IMPORTED, current.counts.GUESTS.SKIP], [2, 1]);
    assert.deepEqual([current.counts.RESERVATIONS.IMPORTED, current.counts.RESERVATIONS.FAILED], [3, 2], 'Deluxe tek oda: ikisi yer yok');
    const failed = data(await call('GET', `${base}/rows?entity=RESERVATIONS&status=FAILED`)).items;
    assert.deepEqual(failed.map((row) => row.sourceRef), ['D2', 'D3']);

    const migrated = await db.reservation.findMany({ where: { hotelId }, orderBy: { totalPrice: 'asc' }, include: { guest: true } });
    assert.deepEqual(migrated.map((row) => [row.source, Number(row.totalPrice), row.boardType]), [['AGENCY', 4500, 'BB'], ['MIGRATION', 6000, 'BB'], ['MIGRATION', 9000, 'BB']]);
    assert.equal(migrated[0].agencyId, agency.id);
    assert.equal(migrated[0].guest.email, null, 'iletişimsiz misafir kartı açıldı');
    assert.equal(await db.guest.count({ where: { hotelId, email: 'ayse@test.local' } }), 1);

    const { reconciliation } = current;
    assert.deepEqual(reconciliation.reservations.source, { count: 5, nights: 15, total: '37500.00' });
    assert.deepEqual(reconciliation.reservations.target, { count: 3, nights: 9, total: '19500.00' });
    assert.equal(reconciliation.balanced, false, 'aktarılamayan satır varken dengesiz');

    // Aynı satır yeniden işlenirse (parti yarıda kesildi) çift kayıt açılmaz.
    await db.migrationRow.updateMany({ where: { projectId: project.id, sourceRef: { in: ['R1', 'R5', 'G1'] } }, data: { status: 'OK' } });
    const before = await Promise.all([db.reservation.count({ where: { hotelId } }), db.guest.count({ where: { hotelId } })]);
    let cursor = null;
    for (let turn = 0; turn < 10; turn += 1) {
      const step = await core.runWithContext({ correlationId: randomUUID(), actor: 'test' }, () => importer.runImport({ hotelId, input: { projectId: project.id }, cursor }));
      cursor = step.cursor;
      if (step.done) break;
    }
    assert.deepEqual(await Promise.all([db.reservation.count({ where: { hotelId } }), db.guest.count({ where: { hotelId } })]), before);
    assert.equal(await db.migrationRow.count({ where: { projectId: project.id, sourceRef: { in: ['R1', 'R5', 'G1'] }, status: 'IMPORTED' } }), 3);
  });

  it('canlıya alma: mutabakat tutmalı, dört göz; onaylanınca proje kapanır; saklama süresi dolunca satırlar silinir', async () => {
    const project = data(await call('POST', '/migration/projects', { name: 'Temiz geçiş' }));
    const base = `/migration/projects/${project.id}`;
    data(await call('POST', `${base}/rows/GUESTS`, { fileName: 'm.csv', replace: true, offset: 0, rows: [guestRows[0]] }));
    data(await call('POST', `${base}/rows/RESERVATIONS`, { fileName: 'r.csv', replace: true, offset: 0, rows: [reservation({ sourceRef: 'C1' }), reservation({ sourceRef: 'C2', roomType: 'DLX', total: '9000' })] }));
    data(await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'ROOM_TYPE', sourceCode: 'STD', target: types.std.id }, { domain: 'ROOM_TYPE', sourceCode: 'DLX', target: types.dlx.id }, { domain: 'BOARD', sourceCode: 'ODA_KAHVALTI', target: 'BB' }] }));
    assert.equal((await call('POST', `${base}/commit`)).statusCode, 409, 'aktarılmadan canlıya alınmaz');
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    data(await call('POST', `${base}/import`));
    await runner.drainJobs({ budgetMs: 120_000 });
    assert.equal(data(await call('GET', base)).reconciliation.balanced, true);

    const requested = data(await call('POST', `${base}/commit`));
    assert.equal(requested.created, true);
    assert.equal(data(await call('POST', `${base}/commit`)).approvalId, requested.approvalId, 'açık istek varken ikincisi açılmaz');
    assert.equal(data(await call('GET', base)).pendingCommitApprovalId, requested.approvalId);
    const decide = (token) => call('POST', `/approvals/${requested.approvalId}/grant`, { note: 'Kontrol edildi' }, token);
    assert.equal((await decide(adminToken)).statusCode, 409, 'isteyen kendi isteğini onaylayamaz');
    data(await decide(secondToken));
    let current;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      current = data(await call('GET', base));
      if (current.status === 'COMMITTED') break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(current.status, 'COMMITTED');
    assert.ok(current.closedAt && current.committedBy);
    assert.equal((await call('POST', `${base}/rows/GUESTS`, { replace: true, offset: 0, rows: [guestRows[1]] })).statusCode, 409, 'canlıdaki proje değişmez');

    const { purgeExpiredRows } = await import('./commit.js');
    assert.deepEqual(await purgeExpiredRows(), { projects: 0, deleted: 0 }, 'süre dolmadan silinmez');
    await db.migrationProject.update({ where: { id: project.id }, data: { closedAt: new Date(Date.now() - 31 * 86_400_000) } });
    assert.deepEqual(await purgeExpiredRows(), { projects: 1, deleted: 3 });
    assert.equal(await db.migrationRecord.count({ where: { projectId: project.id } }), 3, 'aktarım kayıtları kalır');
  });
});
