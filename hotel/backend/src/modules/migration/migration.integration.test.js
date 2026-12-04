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
    assert.deepEqual(reconciliation.reservations.source, { count: 5, nights: 15, total: '37500.00', balance: '0.00' });
    assert.deepEqual(reconciliation.reservations.target, { count: 3, nights: 9, total: '19500.00', balance: '0.00' });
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

  it('içerideki konaklama: sessiz giriş (olay yok), kalan gece payı, oda dolu, vergisiz devir; prova oda / tarih hataları; mutabakat', async () => {
    const project = data(await call('POST', '/migration/projects', { name: 'İçeridekiler' }));
    const base = `/migration/projects/${project.id}`;
    const stay = (patch) => reservation({ checkIn: dotted(-2), checkOut: dotted(2), total: '4.000,00', roomNumber: '101', balance: '1.250,50', ...patch });
    data(await call('POST', `${base}/rows/IN_HOUSE`, {
      fileName: 'iceride.csv',
      replace: true,
      offset: 0,
      rows: [
        stay({ sourceRef: 'H1' }),
        stay({ sourceRef: 'H2', roomNumber: '102', email: '', balance: '-300', total: '1000' }),
        stay({ sourceRef: 'H3', roomNumber: '999' }),
        stay({ sourceRef: 'H4', roomNumber: '201' }),
        stay({ sourceRef: 'H5', roomNumber: '102', checkIn: dotted(1), checkOut: dotted(3) }),
      ],
    }));
    data(await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'ROOM_TYPE', sourceCode: 'STD', target: types.std.id }, { domain: 'BOARD', sourceCode: 'ODA_KAHVALTI', target: 'BB' }] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    const errors = data(await call('GET', `${base}/rows?entity=IN_HOUSE&status=ERROR`)).items;
    assert.deepEqual(errors.map((row) => [row.sourceRef, row.errors[0].field]), [['H2', 'roomNumber'], ['H3', 'roomNumber'], ['H4', 'roomNumber'], ['H5', 'checkIn']], 'H2 ve H5 aynı oda; 999 yok; 201 Deluxe');

    data(await call('POST', `${base}/rows/IN_HOUSE`, { fileName: 'iceride2.csv', replace: true, offset: 0, rows: [stay({ sourceRef: 'H1' }), stay({ sourceRef: 'H2', roomNumber: '102', email: '', balance: '-300', total: '1000' })] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    data(await call('POST', `${base}/import`));
    await runner.drainJobs({ budgetMs: 120_000 });
    const current = data(await call('GET', base));
    assert.equal(current.status, 'IMPORTED');

    const stays = await db.reservation.findMany({ where: { hotelId }, orderBy: { totalPrice: 'desc' }, include: { room: true, folios: { include: { items: true } } } });
    assert.deepEqual(stays.map((row) => [row.status, core.toIsoDay(row.checkIn), Number(row.totalPrice), row.room.number, row.room.occupancy]), [
      ['CHECKED_IN', day(0), 2000, '101', 'OCCUPIED'],
      ['CHECKED_IN', day(0), 500, '102', 'OCCUPIED'],
    ], 'bizde bugünden: 4 gecenin kalan 2 gecesi');
    assert.match(stays[0].notes, new RegExp(`Eski sistemde giriş: ${dotted(-2).replace(/\./g, '\\.')}`));
    const devir = stays.flatMap((row) => row.folios.flatMap((folio) => folio.items)).filter((item) => item.source === 'MIGRATION');
    assert.deepEqual(devir.map((item) => [Number(item.total), Number(item.taxAmount), item.type]).sort((a, b) => b[0] - a[0]), [[1250.5, 0, 'OTHER'], [-300, 0, 'DISCOUNT']]);
    assert.equal(await db.eventLog.count({ where: { hotelId, name: 'guest.checked_in' } }), 0, 'giriş olayı yok: KBS, kapı, santral, giriş ücreti tetiklenmez');
    assert.equal(await db.deviceCommand.count({ where: { hotelId } }), 0);

    const { inHouse } = current.reconciliation;
    assert.deepEqual(inHouse.source, { count: 2, nights: 4, total: '2500.00', balance: '950.50' });
    assert.deepEqual(inHouse.target, inHouse.source);
    assert.equal(current.reconciliation.balanced, true);
  });

  it('acente cari bakiyeleri: açılış fişi (artı borç, eksi alacak), eşlenmemiş hata, sıfır atlanır, zaten girilmiş açılış hata; mutabakat', async () => {
    const atlas = await db.agency.create({ data: { hotelId, code: 'ATLAS', name: 'Atlas Tur', createdBy: 'test' } });
    const project = data(await call('POST', '/migration/projects', { name: 'Cari devir' }));
    const base = `/migration/projects/${project.id}`;
    data(await call('POST', `${base}/rows/AGENCY_BALANCES`, {
      fileName: 'cari.csv',
      replace: true,
      offset: 0,
      rows: [
        { sourceRef: 'TUI', balance: '12.500,00', dueDate: dotted(30) },
        { sourceRef: 'Atlas Tur', balance: '-2.000' },
        { sourceRef: 'Sıfır Acente', balance: '0' },
        { sourceRef: 'Bilinmeyen', balance: '100' },
      ],
    }));
    const agencyDomain = data(await call('GET', `${base}/mappings`)).domains.find((domain) => domain.domain === 'AGENCY');
    assert.deepEqual(agencyDomain.rows.map((row) => [row.sourceCode, row.target]), [['Atlas Tur', atlas.id], ['Bilinmeyen', null], ['Sıfır Acente', null], ['TUI', agency.id]]);
    data(await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'AGENCY', sourceCode: 'TUI', target: agency.id }, { domain: 'AGENCY', sourceCode: 'Atlas Tur', target: atlas.id }, { domain: 'AGENCY', sourceCode: 'Sıfır Acente', target: atlas.id }] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    let current = data(await call('GET', base));
    assert.deepEqual(current.report.counts.AGENCY_BALANCES, { OK: 2, SKIP: 1, ERROR: 1 });

    data(await call('POST', `${base}/rows/AGENCY_BALANCES`, { fileName: 'cari2.csv', replace: true, offset: 0, rows: [{ sourceRef: 'TUI', balance: '12.500,00', dueDate: dotted(30) }, { sourceRef: 'Atlas Tur', balance: '-2.000' }] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    data(await call('POST', `${base}/import`));
    await runner.drainJobs({ budgetMs: 120_000 });
    current = data(await call('GET', base));
    assert.equal(current.status, 'IMPORTED');
    const vouchers = await db.accountingVoucher.findMany({ where: { hotelId, type: 'OPENING' }, include: { ledgerAccount: true }, orderBy: { amount: 'desc' } });
    assert.deepEqual(vouchers.map((row) => [row.ledgerAccount.agencyId, row.openingSide, Number(row.amount)]), [[agency.id, 'DEBIT', 12500], [atlas.id, 'CREDIT', 2000]]);
    assert.deepEqual(current.reconciliation.agencyBalances, { source: { count: 2, total: '10500.00' }, target: { count: 2, total: '10500.00' }, diff: { count: 0, totalMinor: 0 } });
    assert.equal(current.reconciliation.balanced, true);

    // Aynı acenteye ikinci proje: açılış zaten girilmiş.
    const second = data(await call('POST', '/migration/projects', { name: 'Tekrar' }));
    data(await call('POST', `/migration/projects/${second.id}/rows/AGENCY_BALANCES`, { replace: true, offset: 0, rows: [{ sourceRef: 'TUI', balance: '5' }] }));
    data(await call('PUT', `/migration/projects/${second.id}/mappings`, { mappings: [{ domain: 'AGENCY', sourceCode: 'TUI', target: agency.id }] }));
    data(await call('POST', `/migration/projects/${second.id}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    const errors = data(await call('GET', `/migration/projects/${second.id}/rows?entity=AGENCY_BALANCES&status=ERROR`)).items;
    assert.match(errors[0].errors[0].message, /açılış bakiyesi muhasebede zaten girilmiş/);
  });

  it('çek / senet: portföye normal fişle (onaysız), cari net değişmez, açılış kaydı; eşleme / vade / kayıtlı hataları; mutabakat', async () => {
    const accounting = await import('../accounting/shared.js');
    await accounting.ensureSettings(hotelId, day(0));
    const bank = await db.treasuryAccount.create({ data: { hotelId, kind: 'BANK', code: 'BNK-0001', name: 'Ziraat TL', bankName: 'Ziraat Bankası', currency: 'TRY', createdBy: 'test' } });
    // Ödeme onay eşiği küçük: göçün verilen çeki yine de onaya gitmemeli.
    await db.accountingSettings.update({ where: { hotelId }, data: { paymentApprovalAmount: '100' } });
    const tuiAccount = await db.ledgerAccount.findFirst({ where: { hotelId, agencyId: agency.id } });
    const project = data(await call('POST', '/migration/projects', { name: 'Çekler' }));
    const base = `/migration/projects/${project.id}`;
    const cheque = (patch) => ({ sourceRef: 'C-100', kind: 'Çek', direction: 'Alınan', account: 'TUI', amount: '5.000,00', dueDate: dotted(20), bankName: 'Ziraat', ...patch });
    data(await call('POST', `${base}/rows/INSTRUMENTS`, {
      fileName: 'cekler.csv',
      replace: true,
      offset: 0,
      rows: [
        cheque({}),
        cheque({ sourceRef: 'V-200', direction: 'Verilen', amount: '1.200', treasury: 'Ziraat TL' }),
        cheque({ sourceRef: 'S-300', kind: 'Senet', bankName: '', amount: '800' }),
        cheque({ sourceRef: 'V-201', direction: 'Verilen', dueDate: dotted(-1), treasury: 'Ziraat TL' }),
        cheque({ sourceRef: 'X-1', account: 'Bilinmeyen cari' }),
      ],
    }));
    const accountDomain = data(await call('GET', `${base}/mappings`)).domains.find((domain) => domain.domain === 'ACCOUNT');
    assert.ok(accountDomain.targets.some((target) => target.id === tuiAccount.id), 'ön muhasebedeki cariler hedef');
    data(await call('PUT', `${base}/mappings`, { mappings: [{ domain: 'ACCOUNT', sourceCode: 'TUI', target: tuiAccount.id }, { domain: 'TREASURY', sourceCode: 'Ziraat TL', target: bank.id }] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    const errors = data(await call('GET', `${base}/rows?entity=INSTRUMENTS&status=ERROR`)).items;
    assert.deepEqual(errors.map((row) => [row.sourceRef, row.errors[0].field]), [['V-201', 'dueDate'], ['X-1', 'account']]);

    data(await call('POST', `${base}/rows/INSTRUMENTS`, { fileName: 'cekler2.csv', replace: true, offset: 0, rows: [cheque({}), cheque({ sourceRef: 'V-200', direction: 'Verilen', amount: '1.200', treasury: 'Ziraat TL' }), cheque({ sourceRef: 'S-300', kind: 'Senet', bankName: '', amount: '800' })] }));
    data(await call('POST', `${base}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    data(await call('POST', `${base}/import`));
    await runner.drainJobs({ budgetMs: 120_000 });
    const current = data(await call('GET', base));
    assert.equal(current.status, 'IMPORTED');

    const instruments = await db.instrument.findMany({ where: { hotelId }, orderBy: { amount: 'desc' } });
    assert.deepEqual(instruments.map((row) => [row.number, row.kind, row.direction, row.status, Number(row.amount)]), [
      ['C-100', 'CHEQUE', 'RECEIVED', 'PORTFOLIO', 5000],
      ['V-200', 'CHEQUE', 'ISSUED', 'OUTSTANDING', 1200],
      ['S-300', 'NOTE', 'RECEIVED', 'PORTFOLIO', 800],
    ]);
    const vouchers = await db.accountingVoucher.findMany({ where: { hotelId, type: { in: ['COLLECTION', 'PAYMENT'] } } });
    assert.ok(vouchers.every((row) => row.status === 'POSTED'), 'verilen çek eşiği aşsa da onaya gitmedi');
    assert.equal(Number((await db.ledgerAccount.findUnique({ where: { id: tuiAccount.id } })).balance), 0, 'carinin net bakiyesi değişmedi');
    assert.equal(await db.ledgerEntry.count({ where: { hotelId, sourceType: 'OPENING', sourceKey: { startsWith: 'MIGRATION:INSTRUMENT:' } } }), 3);
    assert.deepEqual(current.reconciliation.instruments, {
      received: { source: { count: 2, total: '5800.00' }, target: { count: 2, total: '5800.00' }, diff: { count: 0, totalMinor: 0 } },
      issued: { source: { count: 1, total: '1200.00' }, target: { count: 1, total: '1200.00' }, diff: { count: 0, totalMinor: 0 } },
    });
    assert.equal(current.reconciliation.balanced, true);

    // Yevmiye: alınan çekin fişi ve açılış kaydı birlikte 101 borç / 500 alacak (cari 120 net sıfır).
    const ledger = await import('../ledger/journalize.js');
    const collection = vouchers.find((row) => row.type === 'COLLECTION' && Number(row.amount) === 5000);
    await core.runWithContext({ correlationId: randomUUID(), actor: 'test' }, () => ledger.journalizeSource(hotelId, collection.id));
    const lines = await db.journalLine.findMany({ where: { hotelId, entry: { sourceId: collection.id } }, include: { account: { select: { code: true } } } });
    const net = new Map();
    for (const line of lines) net.set(line.account.code.slice(0, 3), (net.get(line.account.code.slice(0, 3)) ?? 0) + Number(line.debit) - Number(line.credit));
    assert.deepEqual([net.get('101'), net.get('500'), net.get('120') ?? 0], [5000, -5000, 0]);

    // İkinci proje: aynı çek bizde kayıtlı.
    const second = data(await call('POST', '/migration/projects', { name: 'Tekrar çek' }));
    data(await call('POST', `/migration/projects/${second.id}/rows/INSTRUMENTS`, { replace: true, offset: 0, rows: [cheque({})] }));
    data(await call('PUT', `/migration/projects/${second.id}/mappings`, { mappings: [{ domain: 'ACCOUNT', sourceCode: 'TUI', target: tuiAccount.id }] }));
    data(await call('POST', `/migration/projects/${second.id}/validate`));
    await runner.drainJobs({ budgetMs: 60_000 });
    const again = data(await call('GET', `/migration/projects/${second.id}/rows?entity=INSTRUMENTS&status=ERROR`)).items;
    assert.match(again[0].errors[0].message, /zaten kayıtlı/);
  });
});
