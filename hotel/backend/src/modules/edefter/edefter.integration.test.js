import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * e-Defter (modül 49) — gerçek PostgreSQL gerektirir.
 *
 * Sınanan: ayar (doküman bekleyen entegratör canlıda seçilemez, kimlik bilgisi yalnız yazılır, bağlantı testi); kontrol
 * raporu (kilitsiz ay, ay atlama, eksik defter sahibi); ayın oluşturulması (madde / satır / belge numaraları, devreden
 * numaralar, dosyalar, arşiv); Test sağlayıcısıyla gönderim → berat; gönderilmiş ay yeniden oluşturulamaz ve kilidi
 * indirilemez; sonraki ay numaraları devam eder; fiş değişince gönderim reddi; Elle yüklemede GİB onaylı berat geri
 * yükleme; izinler.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';

const ZONE = 'Europe/Istanbul';
const PASSWORD = 'parola-12345';
const MANAGER = 'mudur@test.local';
const ACCOUNTING = 'muhasebe@test.local';
const DESK = 'onburo@test.local';
const VKN = '1234567808';

describe('e-Defter (entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let core;
  /** @type {any} */ let contracts;
  /** @type {any} */ let seal;
  /** @type {any} */ let cache;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  let hotelId;
  /** @type {Map<string, string>} */ let tokens;

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    process.env.SETTINGS_SECRET_KEY ||= Buffer.alloc(32, 7).toString('base64');
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    core = await import('@hotelos/core');
    contracts = await import('@hotelos/hotel-contracts');
    seal = await import('./test-seal.js');
    cache = await import('../../lib/cache.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const today = () => core.toIsoDay(core.calendarDateInTimeZone(ZONE));
  /** Bugünden `offset` ay önceki ay ("YYYY-AA"). */
  const monthAgo = (offset) => contracts.edefterShiftPeriod(today().slice(0, 7), -offset);
  const bounds = (period) => contracts.edefterMonthBounds(period);

  beforeEach(async () => {
    await resetDatabase(db);
    cache.cache.invalidatePrefix('settings:');
    tokens = new Map();
    hotelId = (await db.hotel.create({ data: { name: 'Deniz Oteli', code: `E${randomUUID().slice(0, 5).toUpperCase()}`, timezone: ZONE, currency: 'TRY' } })).id;
    const passwordHash = await (await import('bcryptjs')).default.hash(PASSWORD, 4);
    await db.user.createMany({
      data: [
        { hotelId, email: MANAGER, name: 'Müdür', role: 'MANAGER', passwordHash },
        { hotelId, email: ACCOUNTING, name: 'Ayşe Muhasebe', role: 'ACCOUNTING', passwordHash },
        { hotelId, email: DESK, name: 'Ön Büro', role: 'FRONT_DESK', passwordHash },
      ],
    });
    // Hesap planı ilk genel muhasebe kullanımında yüklenir.
    const chart = await call('GET', '/ledger/chart', ACCOUNTING);
    assert.equal(chart.statusCode, 200, chart.body);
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

  const account = (code) => db.glAccount.findFirst({ where: { hotelId, code } });
  let sequence = 0;
  /** Yevmiye fişi (doğrudan; dönem kilidinin arkasındaki geçmiş aya). @param {string} date @param {Array<[string, string, string]>} lines kod, borç, alacak */
  async function journal(date, description, lines, extra = {}) {
    sequence += 1;
    const rows = [];
    for (const [index, [code, debit, credit]] of lines.entries()) rows.push({ hotelId, sortOrder: index + 1, accountId: (await account(code)).id, date: new Date(`${date}T00:00:00.000Z`), debit, credit });
    const total = lines.reduce((sum, [, debit]) => sum + Number(debit), 0).toFixed(2);
    return db.journalEntry.create({
      data: { hotelId, number: `YEV-${date.slice(0, 4)}-${String(sequence).padStart(5, '0')}`, type: 'MANUAL', source: 'MANUAL', date: new Date(`${date}T00:00:00.000Z`), description, total, lineCount: lines.length, createdBy: ACCOUNTING, lines: { create: rows }, ...extra },
    });
  }
  /** Ayın üç fişi: nakit tahsilat, gelir + KDV, faturalı alım. @param {string} period */
  async function seedMonth(period) {
    const { first, last } = bounds(period);
    await journal(first, 'Ön büro nakit tahsilatı', [['121', '1100.00', '0'], ['120.01', '0', '1100.00']]);
    await journal(first, 'Günlük gelir', [['120.01', '1100.00', '0'], ['600.01', '0', '1000.00'], ['391', '0', '100.00']]);
    await journal(last, 'Malzeme alımı', [['150', '500.00', '0'], ['191', '50.00', '0'], ['320', '0', '550.00']], { reference: 'AKD2026000000123' });
  }
  const lockThrough = (day) => db.accountingSettings.update({ where: { hotelId }, data: { glLockedThrough: new Date(`${day}T00:00:00.000Z`) } });

  async function saveSettings(overrides = {}) {
    const current = (await call('GET', '/edefter/settings', MANAGER)).json().data;
    const body = {
      expectedUpdatedAt: current.settings.updatedAt,
      provider: 'TEST',
      environment: 'TEST',
      taxNumber: VKN,
      title: 'Deniz Turizm Otelcilik Anonim Şirketi',
      buildingNumber: '12',
      street: 'Konyaaltı Caddesi',
      city: 'Antalya',
      postalCode: '07070',
      country: 'Türkiye',
      phone: '02421234567',
      email: 'muhasebe@denizotel.com.tr',
      website: 'www.denizotel.com.tr',
      naceCode: '55.10.02',
      creatorName: 'Ayşe Muhasebe',
      startPeriod: monthAgo(2),
      ...(bounds(monthAgo(2)).month === 1 ? {} : { carryEntryCounter: 100, carryLineCounter: 400, carryDocumentSequence: 3 }),
      accountants: [{ name: 'SMMM Ali Can', engagement: 'SMMM sözleşmesi, 2026-01-01, M10120', city: 'Antalya', country: 'Türkiye' }],
      ...overrides,
    };
    const response = await call('PUT', '/edefter/settings', MANAGER, body);
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  }

  it('ayar: doküman bekleyen entegratör canlıda seçilemez; kimlik bilgisi yalnız yazılır; bağlantı testi', async () => {
    const initial = await call('GET', '/edefter/settings', ACCOUNTING);
    assert.equal(initial.statusCode, 200, initial.body);
    const data = initial.json().data;
    assert.equal(data.settings.provider, 'TEST');
    assert.deepEqual(data.providers.filter((row) => row.status === 'DOCS_PENDING').map((row) => row.code), ['TURKCELL', 'UYUMSOFT', 'IZIBIZ', 'LOGO', 'SOVOS', 'EDM']);
    const live = await call('PUT', '/edefter/settings', MANAGER, { expectedUpdatedAt: null, provider: 'IZIBIZ', environment: 'LIVE' });
    assert.equal(live.statusCode, 400, live.body);
    assert.match(live.body, /doküman/);
    const saved = await saveSettings({ provider: 'IZIBIZ', username: 'deniz-otel', password: 'gizli-parola' });
    assert.equal(saved.settings.hasCredentials, true);
    assert.ok(!JSON.stringify(saved).includes('gizli-parola'), 'parola ekrana dönmez');
    const sealed = await db.eDefterSettings.findUnique({ where: { hotelId } });
    assert.ok(sealed.credentialsSealed.startsWith('v1:') && !sealed.credentialsSealed.includes('gizli'));
    const test = await call('POST', '/edefter/settings/test', MANAGER);
    assert.deepEqual([test.json().data.ok, /doküman/.test(test.json().data.message)], [false, true]);
    await saveSettings({ provider: 'TEST', clearCredentials: true });
    const ok = await call('POST', '/edefter/settings/test', MANAGER);
    assert.equal(ok.json().data.ok, true);
  });

  it('kontrol raporu → oluştur → Test ile gönder → berat; sonraki ay numaraları sürer; gönderilmiş ay korunur', async () => {
    const first = monthAgo(2);
    const second = monthAgo(1);
    await seedMonth(first);
    await seedMonth(second);
    await saveSettings();

    // Kilitsiz ay: hata raporuyla 422, dosya yok.
    const unlocked = await call('POST', `/edefter/periods/${first}/generate`, ACCOUNTING, {});
    assert.equal(unlocked.statusCode, 422, unlocked.body);
    assert.ok(unlocked.json().details.report.errors.some((row) => row.code === 'PERIOD_NOT_LOCKED'));
    await lockThrough(bounds(second).last);

    // İkinci ay ilkinin beratı olmadan oluşturulamaz.
    const skipped = await call('POST', `/edefter/periods/${second}/generate`, ACCOUNTING, {});
    assert.equal(skipped.statusCode, 422);
    assert.ok(skipped.json().details.report.errors.some((row) => row.code === 'PREVIOUS_MONTH'));

    const list = (await call('GET', '/edefter/periods', ACCOUNTING)).json().data;
    assert.deepEqual(list.items.slice(-2).map((row) => [row.period, row.status, row.isLocked]), [
      [second, 'NOT_GENERATED', true],
      [first, 'NOT_GENERATED', true],
    ]);

    const generated = await call('POST', `/edefter/periods/${first}/generate`, ACCOUNTING, {});
    assert.equal(generated.statusCode, 200, generated.body);
    const record = generated.json().data.record;
    const carry = bounds(first).month === 1 ? { entry: 0, line: 0, doc: 0 } : { entry: 100, line: 400, doc: 3 };
    assert.deepEqual(
      [record.status, record.entryCount, record.lineCount, record.entryCounterFrom, record.entryCounterTo, record.lineCounterFrom, record.lineCounterTo, record.documentSequenceFrom, record.totalDebit],
      ['GENERATED', 3, 8, carry.entry + 1, carry.entry + 3, carry.line + 1, carry.line + 8, carry.doc + 1, '2750.00'],
    );
    assert.equal(record.parts.length, 1);
    assert.equal(record.parts[0].uniqueIds.Y, `YEV${bounds(first).compact}${String(carry.doc + 1).padStart(6, '0')}`);
    assert.deepEqual(record.parts[0].tax.map((row) => [row.code, row.debit, row.credit]).slice(0, 3), [['391', '0.00', '100.00'], ['191', '50.00', '0.00'], ['600', '0.00', '1000.00']]);

    const yName = `${VKN}-${bounds(first).compact}-Y-000000.xml`;
    const file = await call('GET', `/edefter/periods/${first}/files/${yName}`, ACCOUNTING);
    assert.equal(file.statusCode, 200, file.body);
    assert.match(file.body, /<gl-cor:entryComment contextRef="journal_context">Ön büro nakit tahsilatı</);
    assert.match(file.body, /<gl-cor:enteredBy contextRef="journal_context">Ayşe Muhasebe</);
    assert.match(file.body, /<gl-cor:documentType contextRef="journal_context">other<\/gl-cor:documentType><gl-cor:documentTypeDescription contextRef="journal_context">Elle fiş belgesi/);
    const signedMissing = await call('GET', `/edefter/periods/${first}/files/${yName}?variant=signed`, ACCOUNTING);
    assert.equal(signedMissing.statusCode, 404);

    // Test sağlayıcısıyla gönderim: imzalı kopyalar, GİB onaylı beratlar, ay kapanır.
    const sent = await call('POST', `/edefter/periods/${first}/send`, ACCOUNTING, { expectedUpdatedAt: record.updatedAt });
    assert.equal(sent.statusCode, 200, sent.body);
    const done = sent.json().data.record;
    assert.equal(done.status, 'BERAT_RECEIVED');
    assert.deepEqual(done.parts[0].gib.map((row) => row.name).sort(), [`GIB-${VKN}-${bounds(first).compact}-KB-000000.xml`, `GIB-${VKN}-${bounds(first).compact}-YB-000000.xml`]);
    const signed = await call('GET', `/edefter/periods/${first}/files/${yName}?variant=signed`, ACCOUNTING);
    assert.match(signed.body, /<ds:Signature Id=/);
    const archive = await call('GET', `/edefter/periods/${first}/archive`, ACCOUNTING);
    assert.equal(archive.statusCode, 200);
    assert.equal(archive.rawPayload.readUInt32LE(0), 0x04034b50);
    assert.ok(archive.rawPayload.includes(Buffer.from(`yukleme/${VKN}-${bounds(first).compact}-YB-000000.zip`)));

    // Gönderilmiş ay yeniden oluşturulamaz; dönem kilidi o ayın altına inemez.
    const again = await call('POST', `/edefter/periods/${first}/generate`, ACCOUNTING, {});
    assert.ok(again.json().details.report.errors.some((row) => row.code === 'ALREADY_SENT'));
    const ledgerSettings = (await call('GET', '/ledger/settings', MANAGER)).json().data;
    const lower = await call('PUT', '/ledger/settings', MANAGER, { expectedUpdatedAt: ledgerSettings.settings.updatedAt, glLockedThrough: bounds(first).first });
    assert.equal(lower.statusCode, 422, lower.body);
    assert.match(lower.body, /e-Defter/);

    // Başlangıç ayı defter oluştuktan sonra değişmez.
    const current = (await call('GET', '/edefter/settings', MANAGER)).json().data;
    const moved = await call('PUT', '/edefter/settings', MANAGER, { ...current.settings, expectedUpdatedAt: current.settings.updatedAt, startPeriod: second, carryEntryCounter: 0, carryLineCounter: 0, carryDocumentSequence: 0 });
    assert.equal(moved.statusCode, 422, moved.body);

    // Sonraki ay: numaralar devam eder (yeni yıl değilse).
    const next = await call('POST', `/edefter/periods/${second}/generate`, ACCOUNTING, {});
    assert.equal(next.statusCode, 200, next.body);
    const nextRecord = next.json().data.record;
    const newYear = bounds(second).month === 1;
    assert.equal(nextRecord.entryCounterFrom, newYear ? 1 : done.entryCounterTo + 1);
    assert.equal(nextRecord.lineCounterFrom, newYear ? 1 : done.lineCounterTo + 1);
    assert.equal(nextRecord.documentSequenceFrom, newYear ? 1 : done.documentSequenceTo + 1);
  });

  it('oluşturma günü gerçek gün: gün kapanışı gecikse de belgeye bugünün tarihi yazılır', async () => {
    const period = monthAgo(2);
    await seedMonth(period);
    await saveSettings({ startPeriod: period });
    await lockThrough(bounds(period).last);
    // Gün kapanışı üç gün geride: iş günü bugünden önce.
    const behind = core.toIsoDay(core.addDays(core.calendarDateInTimeZone(ZONE), -3));
    await db.nightAudit.create({ data: { hotelId, date: new Date(`${behind}T00:00:00.000Z`), status: 'CLOSED', startedBy: MANAGER, closedAt: new Date(), closedBy: MANAGER } });
    // Gün kapanışının yaptığı gibi iş günü önbelleği tazelenir.
    (await import('../../lib/business-date.js')).invalidateBusinessDate(hotelId);
    const generated = await call('POST', `/edefter/periods/${period}/generate`, ACCOUNTING, {});
    assert.equal(generated.statusCode, 200, generated.body);
    assert.equal(generated.json().data.record.creationDate, today());
  });

  it('Elle yükleme: gönderim yok; fiş değişirse uyarı; GİB onaylı YB ve KB yüklenince ay kapanır', async () => {
    const period = monthAgo(1);
    await seedMonth(period);
    await saveSettings({ provider: 'MANUAL', environment: 'LIVE', startPeriod: period, carryEntryCounter: 0, carryLineCounter: 0, carryDocumentSequence: 0 });
    await lockThrough(bounds(period).last);
    const generated = await call('POST', `/edefter/periods/${period}/generate`, ACCOUNTING, {});
    assert.equal(generated.statusCode, 200, generated.body);
    const record = generated.json().data.record;
    const send = await call('POST', `/edefter/periods/${period}/send`, ACCOUNTING, { expectedUpdatedAt: record.updatedAt });
    assert.equal(send.statusCode, 409);
    assert.equal(send.json().code, 'EDEFTER_MANUAL');

    // Kilit arkasına fiş düşerse (ör. kilit kaldırılıp girildi) ekran uyarır.
    const extra = await journal(bounds(period).last, 'Sonradan', [['770', '10.00', '0'], ['121', '0', '10.00']]);
    assert.equal((await call('GET', `/edefter/periods/${period}`, ACCOUNTING)).json().data.sourceChanged, true);
    await db.journalEntry.delete({ where: { id: extra.id } });

    // Mali müşavir taslağı imzalayıp GİB'e yükler; GİB onaylı beratlar geri yüklenir (burada test mührüyle taklit).
    const compact = bounds(period).compact;
    const options = { signingTime: new Date().toISOString(), subject: 'CN=Deniz Turizm' };
    const gibBerat = async (kind) => {
      const defter = (await call('GET', `/edefter/periods/${period}/files/${VKN}-${compact}-${kind}-000000.xml`, ACCOUNTING)).body;
      const draft = (await call('GET', `/edefter/periods/${period}/files/${VKN}-${compact}-${kind}B-000000.xml`, ACCOUNTING)).body;
      const signedDefter = seal.testSeal(defter, 'defter', options);
      const withValue = draft.replace('</xbrli:xbrl></edefter:berat>', `</xbrli:xbrl><ds:SignatureValue>${signedDefter.signatureValue}</ds:SignatureValue></edefter:berat>`);
      return seal.testGibCounterSeal(seal.testSeal(withValue, 'berat', options).xml, options);
    };
    const wrong = await call('POST', `/edefter/periods/${period}/berat`, ACCOUNTING, { fileName: `GIB-${VKN}-${compact}-YB-000000.xml`, content: await gibBerat('K') });
    assert.equal(wrong.statusCode, 422, wrong.body);
    const yb = await call('POST', `/edefter/periods/${period}/berat`, ACCOUNTING, { fileName: `GIB-${VKN}-${compact}-YB-000000.xml`, content: await gibBerat('Y') });
    assert.equal(yb.statusCode, 200, yb.body);
    assert.deepEqual([yb.json().data.complete, yb.json().data.missing], [false, ['KB-000000']]);
    const kb = await call('POST', `/edefter/periods/${period}/berat`, ACCOUNTING, { fileName: `GIB-${VKN}-${compact}-KB-000000.xml`, content: await gibBerat('K') });
    assert.equal(kb.statusCode, 200, kb.body);
    assert.equal(kb.json().data.record.status, 'BERAT_RECEIVED');
    assert.ok(kb.json().data.record.sentAt);
  });

  it('izinler: ön büro göremez; muhasebe oluşturur', async () => {
    assert.equal((await call('GET', '/edefter/periods', DESK)).statusCode, 403);
    assert.equal((await call('GET', '/edefter/settings', DESK)).statusCode, 403);
    assert.equal((await call('POST', `/edefter/periods/${monthAgo(1)}/generate`, DESK, {})).statusCode, 403);
    assert.equal((await call('GET', '/edefter/periods', ACCOUNTING)).statusCode, 200);
    assert.equal((await call('GET', '/edefter/periods/2026-13', ACCOUNTING)).statusCode, 400);
  });
});
