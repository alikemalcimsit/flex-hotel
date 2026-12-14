import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

/**
 * Sistem sağlığı (modül 70) — gerçek PostgreSQL gerektirir. Platform ucu yalnız platform oturumuyla; durum dosyaları
 * okunur; alarm yalnız sorun çıkınca / değişince / düzelince gider, aynı sorun için tekrar etmez.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PLATFORM = { email: 'ekip@flexai.test', password: 'platform-parola-12345' };

describe('sistem sağlığı (modül 70, entegrasyon)', { skip }, () => {
  /** @type {any} */ let app;
  /** @type {any} */ let db;
  /** @type {any} */ let service;
  /** @type {any} */ let mailer;
  /** @type {(client: any) => Promise<void>} */ let resetDatabase;
  /** @type {Array<{ to: string, subject: string, text: string }>} */ let mails;
  let root;

  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'hotelos-health-it-'));
    process.env.BACKUP_ROOT = root;
    process.env.DATABASE_URL = TEST_DB;
    process.env.PLATFORM_LOGIN_RATE_LIMIT_MAX = '10000';
    ({ resetDatabase } = await import('../../test-support/reset-database.js'));
    db = (await import('../../db.js')).prismaUnfiltered;
    service = await import('./service.js');
    mailer = await import('../demo/mailer.js');
    app = await (await import('../../app.js')).buildApp({ logger: false, rateLimitMax: 10_000 });
    await app.ready();
  });

  after(async () => {
    mailer?.setPlatformMailer(null);
    await app?.close();
    await db?.$disconnect();
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await resetDatabase(db);
    await rm(join(root, 'status'), { recursive: true, force: true });
    service.resetHealthAlarm();
    mails = [];
    mailer.setPlatformMailer(async (message) => {
      mails.push(message);
      return 'SENT';
    });
    const bcrypt = (await import('bcryptjs')).default;
    await db.platformUser.create({ data: { email: PLATFORM.email, name: 'Ekip', passwordHash: await bcrypt.hash(PLATFORM.password, 4) } });
    await db.platformUser.create({ data: { email: 'eski@flexai.test', name: 'Eski', isActive: false, passwordHash: 'x' } });
  });

  const platformGet = async (url) => {
    const login = await app.inject({ method: 'POST', url: '/platform/auth/login', payload: PLATFORM });
    return app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${login.json().data.accessToken}` } });
  };

  it('uç platform oturumu ister; kurulu değilse NOT_INSTALLED; kuruluysa dosyalar ve WAL durumu döner', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/platform/system-health' })).statusCode, 401);
    assert.equal((await platformGet('/platform/system-health')).json().data.level, 'NOT_INSTALLED');

    await mkdir(join(root, 'status'));
    await writeFile(join(root, 'status', 'backup.json'), JSON.stringify({ ok: true, finishedAt: new Date().toISOString(), totalBytes: 1000 }));
    const response = await platformGet('/platform/system-health');
    assert.equal(response.statusCode, 200, response.body);
    const data = response.json().data;
    assert.deepEqual(data.checks.map((check) => check.key), ['backup', 'wal', 'drill', 'disk']);
    assert.equal(data.checks[0].level, 'OK');
    assert.equal(data.checks[2].level, 'WARN', 'tatbikat yok');
    assert.ok(['on', 'off'].includes(data.state.wal.archiveMode));
    assert.equal(data.state.backup.totalBytes, 1000);
  });

  it('alarm: kurulu değilse yok; sorun çıkınca aktif kullanıcılara; aynı sorun tekrar etmez; düzelince bildirir', async () => {
    const health = (checks) => ({ level: checks.some((check) => check.level === 'CRITICAL') ? 'CRITICAL' : 'OK', checks });
    const now = new Date('2026-12-14T10:00:00Z');
    assert.equal(await service.runHealthAlarm(console, { now, health: { level: 'NOT_INSTALLED', checks: [] } }), 'SKIPPED');
    assert.equal(await service.runHealthAlarm(console, { now, health: health([{ key: 'backup', level: 'OK', message: 'tamam' }]) }), 'SKIPPED');

    const broken = health([{ key: 'backup', level: 'CRITICAL', message: 'Son gecelik yedek başarısız: disk dolu' }]);
    assert.equal(await service.runHealthAlarm(console, { now, health: broken }), 'SENT');
    assert.deepEqual(mails.map((mail) => mail.to), [PLATFORM.email]);
    assert.match(mails[0].subject, /KRİTİK/);
    assert.match(mails[0].text, /disk dolu/);

    assert.equal(await service.runHealthAlarm(console, { now: new Date(now.getTime() + 3600_000), health: broken }), 'SKIPPED');
    assert.equal(await service.runHealthAlarm(console, { now: new Date(now.getTime() + 25 * 3600_000), health: broken }), 'SENT', 'günde bir hatırlatma');
    assert.equal(await service.runHealthAlarm(console, { now: new Date(now.getTime() + 26 * 3600_000), health: health([{ key: 'backup', level: 'OK', message: 'tamam' }]) }), 'RECOVERED');
    assert.match(mails.at(-1).subject, /yeniden sağlıklı/);
    assert.equal(mails.length, 3);
  });

  it('e-posta gönderilemezse durum işlenmiş sayılmaz, sonraki turda yeniden denenir', async () => {
    mailer.setPlatformMailer(async () => 'FAILED');
    const broken = { level: 'CRITICAL', checks: [{ key: 'wal', level: 'CRITICAL', message: 'WAL arşivleme başarısız oluyor' }] };
    const quiet = { error: () => {} };
    assert.equal(await service.runHealthAlarm(quiet, { health: broken }), 'SKIPPED');
    mailer.setPlatformMailer(async (message) => {
      mails.push(message);
      return 'SENT';
    });
    assert.equal(await service.runHealthAlarm(quiet, { health: broken }), 'SENT');
  });
});
